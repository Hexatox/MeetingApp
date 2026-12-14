import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import { AccessToken } from 'livekit-server-sdk';
import { createRoomStore, MAX_PARTICIPANTS } from './rooms.js';
import { loadConfig } from './config.js';
import https from 'node:https';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

function resolveConfiguredPath(value, fallback) {
  return path.resolve(process.cwd(), value ?? fallback);
}

/**
 * Parse allowed origins from environment configuration.
 * @param {string | undefined} rawOrigin
 * @returns {string[] | '*'}
 */
function parseAllowedOrigins(rawOrigin) {
  if (Array.isArray(rawOrigin)) return rawOrigin;
  if (!rawOrigin || rawOrigin.trim() === '*') {
    return '*';
  }
  return rawOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Create the Express + Socket.IO signaling server.
 * @param {{ clientOrigin?: string, maxParticipants?: number, idleTtlMs?: number, googleClientId?: string }} [config]
 */
export function createMeetingServer(config = {}) {
  const environment = loadConfig();
  const allowedOrigins = parseAllowedOrigins(config.clientOrigin ?? environment.clientOrigin);
  const store = createRoomStore({
    maxParticipants: config.maxParticipants ?? MAX_PARTICIPANTS,
    idleTtlMs: config.idleTtlMs,
  });
  const googleClientId = config.googleClientId ?? environment.googleClientId;
  const livekitApiKey = environment.livekitApiKey;
  const livekitApiSecret = environment.livekitApiSecret;

  async function verifyGoogleCredential(credential) {
    if (!googleClientId) return null;
    if (typeof credential !== 'string' || !credential) return null;
    try {
      const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
      if (!response.ok) return null;
      const profile = await response.json();
      if (profile.aud !== googleClientId || !profile.sub || !profile.email) return null;
      return { id: profile.sub, email: profile.email, name: profile.name || profile.email, picture: profile.picture || null };
    } catch {
      return null;
    }
  }

  const app = express();
  app.use(cors({ origin: allowedOrigins }));
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', activeRooms: store.rooms.size });
  });

  app.post('/api/rooms', async (req, res) => {
    try {
      if (googleClientId && !(await verifyGoogleCredential(req.body?.googleCredential))) {
        res.status(401).json({ error: 'Sign in with Google before creating a meeting.' });
        return;
      }
      const room = store.createRoom();
      if (req.body?.admissionMode === 'auto') room.admissionMode = 'auto';
      res.status(201).json({
        code: room.code,
        maxParticipants: store.maxParticipants,
        admissionMode: room.admissionMode,
      });
    } catch (error) {
      console.error('Failed to create meeting room:', error);
      res.status(500).json({ error: 'Unable to create a meeting right now.' });
    }
  });

  app.get('/api/rooms/:code', (req, res) => {
    const summary = store.getRoomSummary(req.params.code);
    if (!summary) {
      res.status(404).json({
        error: 'Meeting not found. Check the code and try again.',
      });
      return;
    }
    res.json(summary);
  });

  app.post('/api/livekit/token', async (req, res) => {
    const room = store.getRoom(req.body?.roomCode);
    const profile = await verifyGoogleCredential(req.body?.googleCredential);
    if (!room || (googleClientId && !profile)) { res.status(401).json({ error: 'Valid Google sign-in and meeting are required.' }); return; }
    if (!livekitApiKey || !livekitApiSecret || !environment.livekitUrl) { res.status(503).json({ error: 'LiveKit SFU is not configured on the server.' }); return; }
    const identity = profile?.id ?? String(req.body?.userId || `guest-${crypto.randomUUID()}`);
    const token = new AccessToken(livekitApiKey, livekitApiSecret, { identity, name: profile?.name ?? req.body?.name ?? identity });
    token.addGrant({ roomJoin: true, room: room.code, canPublish: true, canSubscribe: true });
    res.json({ token: await token.toJwt(), url: environment.livekitUrl, transport: 'sfu' });
  });

  const clientDistPath = path.resolve(__dirname, '../client/dist');
  const shouldServeClient =
    (process.env.NODE_ENV === 'production' || process.env.SERVE_CLIENT === 'true') &&
    fs.existsSync(clientDistPath);

  if (shouldServeClient) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  const certificatePath = resolveConfiguredPath(
    config.httpsCertFile ?? environment.httpsCertFile,
    '../localhost+2.pem'
  );
  const keyPath = resolveConfiguredPath(
    config.httpsKeyFile ?? environment.httpsKeyFile,
    '../localhost+2-key.pem'
  );
  const httpsEnabled =
    config.https ??
    (isDirectExecution && environment.https && fs.existsSync(certificatePath) && fs.existsSync(keyPath));
  const server = httpsEnabled
    ? https.createServer({ cert: fs.readFileSync(certificatePath), key: fs.readFileSync(keyPath) }, app)
    : http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: allowedOrigins,
      methods: ['GET', 'POST'],
    },
  });

  const cleanupInterval = setInterval(() => {
    store.cleanupExpired();
  }, 60 * 1000);
  cleanupInterval.unref();

  function removeSocketFromRoom(socket) {
    const code = socket.data.roomCode;
    if (!code) return;

    const room = store.getRoom(code);
    socket.leave(code);
    socket.data.roomCode = null;

    if (!room) return;

    const removed = room.participants.delete(socket.id);
    const wasWaiting = room.waiting.delete(socket.id);
    if (!removed && !wasWaiting) return;

    if (room.presenterId === socket.id) {
      room.presenterId = null;
      room.presenterStreamId = null;
      io.to(code).emit('screen-share-stop', { userId: socket.id });
    }

    room.lastActiveAt = Date.now();
    io.to(code).emit('user-left', { userId: socket.id });
    if (room.hostSocketId === socket.id) room.hostSocketId = null;
  }

  function relayToPeer(socket, eventName, payload) {
    const code = socket.data.roomCode;
    if (!code || !payload?.to) return;

    const room = store.getRoom(code);
    if (!room) return;
    if (!room.participants.has(socket.id) || !room.participants.has(payload.to)) {
      return;
    }

    io.to(payload.to).emit(eventName, {
      ...payload,
      from: socket.id,
    });
  }

  io.on('connection', (socket) => {
    socket.on('join-room', (payload, ack) => {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toLowerCase() : '';
      const rawName = typeof payload?.name === 'string' ? payload.name.trim() : '';

      const room = store.getRoom(code);
      if (!room) {
        ack?.({
          ok: false,
          code: 'ROOM_NOT_FOUND',
          error: 'Meeting not found. Check the code and try again.',
        });
        return;
      }

      if (socket.data.roomCode && socket.data.roomCode !== room.code) {
        removeSocketFromRoom(socket);
      }

      const authUser = payload?.googleCredential
        ? verifyGoogleCredential(payload.googleCredential)
        : Promise.resolve(payload?.userId ? { id: payload.userId, email: payload.email || '', name: rawName } : null);
      authUser.then((verifiedUser) => {
        if (googleClientId && !verifiedUser) {
          ack?.({ ok: false, code: 'AUTH_REQUIRED', error: 'Sign in with Google before joining.' });
          return;
        }
        const displayName = verifiedUser?.name?.trim() || rawName;
        if (!displayName || displayName.length > 30) {
          ack?.({
            ok: false,
            code: 'INVALID_NAME',
            error: 'Please enter a name between 1 and 30 characters.',
          });
          return;
        }
        const userId = verifiedUser?.id ?? `anonymous:${socket.id}`;
        const isHost = room.hostUserId === userId || (!room.hostUserId && room.participants.size === 0 && room.waiting.size === 0);
        if (!room.hostUserId && isHost) room.hostUserId = userId;
        const isRejoining = room.participants.has(socket.id);
      if (!isRejoining && room.participants.size >= store.maxParticipants) {
        ack?.({
          ok: false,
          code: 'ROOM_FULL',
          error: 'Room is full (maximum 6 participants).',
        });
        return;
      }

        const participant = {
        id: socket.id,
        name: displayName,
          userId,
          email: verifiedUser?.email ?? null,
          isHost,
        audioEnabled: Boolean(payload?.audioEnabled),
        videoEnabled: Boolean(payload?.videoEnabled),
      };

      const existingUsers = Array.from(room.participants.values()).filter(
        (user) => user.id !== socket.id
      );

        const shouldWait = !isHost && room.admissionMode === 'manual';
        if (shouldWait) {
          room.waiting.set(socket.id, { ...participant, requestedAt: Date.now() });
          socket.data.waiting = true;
          socket.data.userId = userId;
          socket.data.roomCode = room.code;
          socket.join(room.code);
          io.to(room.hostSocketId).emit('join-request', { user: participant });
          socket.emit('waiting-room', { message: 'Ask the host to let you in.' });
          ack?.({ ok: true, waiting: true, selfId: socket.id, isHost: false, admissionMode: room.admissionMode });
          return;
        }
        room.participants.set(socket.id, participant);
        if (isHost) room.hostSocketId = socket.id;
      room.lastActiveAt = Date.now();
        socket.data.userId = userId;
        socket.data.waiting = false;
      socket.data.roomCode = room.code;
      socket.join(room.code);

      socket.emit('room-users', {
        users: existingUsers,
        presenterId: room.presenterId,
        presenterStreamId: room.presenterStreamId,
      });

      socket.to(room.code).emit('user-joined', { user: participant });

      ack?.({
        ok: true,
        selfId: socket.id,
        users: existingUsers,
        presenterId: room.presenterId,
        presenterStreamId: room.presenterStreamId,
        maxParticipants: store.maxParticipants,
          waiting: false,
          isHost,
          admissionMode: room.admissionMode,
      });
      }).catch(() => ack?.({ ok: false, code: 'AUTH_REQUIRED', error: 'Unable to validate Google sign-in.' }));
    });

    socket.on('set-admission-mode', ({ mode }, ack) => {
      const room = store.getRoom(socket.data.roomCode);
      if (!room || room.hostSocketId !== socket.id || !['manual', 'auto'].includes(mode)) {
        ack?.({ ok: false, error: 'Only the host can change admission settings.' });
        return;
      }
      room.admissionMode = mode;
      io.to(room.code).emit('admission-mode-changed', { mode });
      ack?.({ ok: true, mode });
    });

    socket.on('admit-participant', ({ userId, admit }, ack) => {
      const room = store.getRoom(socket.data.roomCode);
      if (!room || room.hostSocketId !== socket.id) { ack?.({ ok: false, error: 'Only the host can admit participants.' }); return; }
      const waiting = room.waiting.get(userId);
      if (!waiting) { ack?.({ ok: false, error: 'Waiting participant not found.' }); return; }
      room.waiting.delete(userId);
      const target = io.sockets.sockets.get(userId);
      if (!admit) { target?.emit('admission-denied'); target?.leave(room.code); ack?.({ ok: true }); return; }
      if (room.participants.size >= store.maxParticipants) { ack?.({ ok: false, error: 'Room is full.' }); return; }
      room.participants.set(userId, waiting);
      if (target) {
        target.data.waiting = false;
        target.emit('room-users', { users: Array.from(room.participants.values()).filter((p) => p.id !== userId), presenterId: room.presenterId, presenterStreamId: room.presenterStreamId });
        target.emit('admitted', { user: waiting });
      }
      io.to(room.code).emit('user-joined', { user: waiting });
      ack?.({ ok: true });
    });

    socket.on('offer', (payload) => relayToPeer(socket, 'offer', payload));
    socket.on('answer', (payload) => relayToPeer(socket, 'answer', payload));
    socket.on('ice-candidate', (payload) => relayToPeer(socket, 'ice-candidate', payload));

    socket.on('media-state', (payload) => {
      const code = socket.data.roomCode;
      if (!code) return;
      const room = store.getRoom(code);
      if (!room) return;
      const participant = room.participants.get(socket.id);
      if (!participant) return;

      if (typeof payload?.audioEnabled === 'boolean') {
        participant.audioEnabled = payload.audioEnabled;
      }
      if (typeof payload?.videoEnabled === 'boolean') {
        participant.videoEnabled = payload.videoEnabled;
      }

      socket.to(code).emit('media-state', {
        userId: socket.id,
        audioEnabled: participant.audioEnabled,
        videoEnabled: participant.videoEnabled,
      });
    });

    socket.on('chat-message', (payload) => {
      const code = socket.data.roomCode;
      const room = code ? store.getRoom(code) : null;
      const participant = room?.participants.get(socket.id);
      const text = typeof payload?.text === 'string' ? payload.text.trim().slice(0, 500) : '';
      if (!room || !participant || !text) return;
      io.to(code).emit('chat-message', {
        id: `${socket.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        userId: socket.id,
        name: participant.name,
        text,
        sentAt: Date.now(),
      });
    });

    socket.on('screen-share-start', (payload, ack) => {
      const code = socket.data.roomCode;
      if (!code) {
        ack?.({ ok: false, error: 'You are not in a meeting room.' });
        return;
      }
      const room = store.getRoom(code);
      if (!room || !room.participants.has(socket.id)) {
        ack?.({ ok: false, error: 'Meeting room unavailable.' });
        return;
      }

      if (room.presenterId && room.presenterId !== socket.id) {
        ack?.({
          ok: false,
          error: 'Someone else is already sharing their screen.',
        });
        return;
      }

      room.presenterId = socket.id;
      room.presenterStreamId = typeof payload?.streamId === 'string' ? payload.streamId : null;

      socket.to(code).emit('screen-share-start', {
        userId: socket.id,
        streamId: room.presenterStreamId,
      });

      ack?.({ ok: true });
    });

    socket.on('screen-share-stop', () => {
      const code = socket.data.roomCode;
      if (!code) return;
      const room = store.getRoom(code);
      if (!room) return;
      if (room.presenterId !== socket.id) return;

      room.presenterId = null;
      room.presenterStreamId = null;
      socket.to(code).emit('screen-share-stop', { userId: socket.id });
    });

    socket.on('leave-room', () => {
      removeSocketFromRoom(socket);
    });

    socket.on('disconnect', () => {
      removeSocketFromRoom(socket);
    });
  });

  function close() {
    clearInterval(cleanupInterval);
    return new Promise((resolve) => {
      io.close(() => {
        server.close(() => resolve());
      });
    });
  }

  return { app, httpServer: server, httpsServer: httpsEnabled ? server : null, io, store, close };
}

// Export the HTTP server so Vercel can preserve the Socket.IO upgrade handler.
// Keep the normal listener below for local/server deployments.
const vercelServer = isDirectExecution ? null : createMeetingServer({ https: false });
export default vercelServer?.httpServer;

if (isDirectExecution) {
  const port = loadConfig().port;
  const { httpServer, httpsServer } = createMeetingServer();
  httpServer.listen(port, () => {
    console.log(`Loomis signaling server listening on ${httpsServer ? 'https' : 'http'}://localhost:${port}`);
  });
}
