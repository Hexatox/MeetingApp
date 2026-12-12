import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import { createRoomStore, MAX_PARTICIPANTS } from './rooms.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Parse allowed origins from environment configuration.
 * @param {string | undefined} rawOrigin
 * @returns {string[] | '*'}
 */
function parseAllowedOrigins(rawOrigin) {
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
 * @param {{ clientOrigin?: string, maxParticipants?: number, idleTtlMs?: number }} [config]
 */
export function createMeetingServer(config = {}) {
  const allowedOrigins = parseAllowedOrigins(
    config.clientOrigin ?? process.env.CLIENT_ORIGIN ?? 'http://localhost:5173'
  );
  const store = createRoomStore({
    maxParticipants: config.maxParticipants ?? MAX_PARTICIPANTS,
    idleTtlMs: config.idleTtlMs,
  });

  const app = express();
  app.use(cors({ origin: allowedOrigins }));
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', activeRooms: store.rooms.size });
  });

  app.post('/api/rooms', (_req, res) => {
    const room = store.createRoom();
    res.status(201).json({
      code: room.code,
      maxParticipants: store.maxParticipants,
    });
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

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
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
    if (!removed) return;

    if (room.presenterId === socket.id) {
      room.presenterId = null;
      room.presenterStreamId = null;
      io.to(code).emit('screen-share-stop', { userId: socket.id });
    }

    room.lastActiveAt = Date.now();
    io.to(code).emit('user-left', { userId: socket.id });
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

      if (!rawName || rawName.length > 30) {
        ack?.({
          ok: false,
          code: 'INVALID_NAME',
          error: 'Please enter a name between 1 and 30 characters.',
        });
        return;
      }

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
        name: rawName,
        audioEnabled: Boolean(payload?.audioEnabled),
        videoEnabled: Boolean(payload?.videoEnabled),
      };

      const existingUsers = Array.from(room.participants.values()).filter(
        (user) => user.id !== socket.id
      );

      room.participants.set(socket.id, participant);
      room.lastActiveAt = Date.now();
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
      });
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
        httpServer.close(() => resolve());
      });
    });
  }

  return { app, httpServer, io, store, close };
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const port = Number(process.env.PORT ?? 3001);
  const { httpServer } = createMeetingServer();
  httpServer.listen(port, () => {
    console.log(`MeetLite signaling server listening on http://localhost:${port}`);
  });
}
