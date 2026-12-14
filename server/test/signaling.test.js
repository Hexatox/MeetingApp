import assert from 'node:assert/strict';
import test from 'node:test';
import { io } from 'socket.io-client';
import { createMeetingServer } from '../index.js';
import { ROOM_CODE_REGEX } from '../rooms.js';

function connectClient(baseUrl) {
  return new Promise((resolve, reject) => {
    const socket = io(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

function joinRoom(socket, payload) {
  return new Promise((resolve) => {
    socket.emit('join-room', payload, (ack) => resolve(ack));
  });
}

function startShare(socket, streamId) {
  return new Promise((resolve) => {
    socket.emit('screen-share-start', { streamId }, (ack) => resolve(ack));
  });
}

test('Meeting server REST + Socket.IO signaling lifecycle', async (t) => {
  // Disable optional provider auth so this integration test is deterministic
  // when a developer has a real GOOGLE_CLIENT_ID in server/.env.
  const server = createMeetingServer({ clientOrigin: '*', googleClientId: '' });
  await new Promise((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve));
  const address = server.httpServer.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await server.close();
  });

  // 1. Health & room creation
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);

  const createRes = await fetch(`${baseUrl}/api/rooms`, { method: 'POST' });
  assert.equal(createRes.status, 201);
  const { code } = await createRes.json();
  assert.match(code, ROOM_CODE_REGEX);

  // 2. Existing vs non-existing room lookup
  const validRes = await fetch(`${baseUrl}/api/rooms/${code}`);
  assert.equal(validRes.status, 200);
  const summary = await validRes.json();
  assert.equal(summary.count, 0);
  assert.equal(summary.isFull, false);

  const missingRes = await fetch(`${baseUrl}/api/rooms/zzz-zzzz-zzz`);
  assert.equal(missingRes.status, 404);

  // 3. Up to 6 participants join; 7th is rejected
  const clients = [];
  t.after(() => {
    clients.forEach((c) => c.disconnect());
  });

  for (let i = 1; i <= 6; i += 1) {
    const client = await connectClient(baseUrl);
    clients.push(client);
    const ack = await joinRoom(client, {
      code,
      name: `User ${i}`,
      audioEnabled: true,
      videoEnabled: i % 2 === 0,
    });
    assert.equal(ack.ok, true);
    assert.equal(ack.users.length, i - 1);
  }

  const seventh = await connectClient(baseUrl);
  clients.push(seventh);
  const seventhAck = await joinRoom(seventh, {
    code,
    name: 'User 7',
    audioEnabled: true,
    videoEnabled: true,
  });
  assert.equal(seventhAck.ok, false);
  assert.equal(seventhAck.code, 'ROOM_FULL');

  // 4. SDP offer relay & media-state broadcast
  const [c1, c2] = clients;
  const offerPromise = new Promise((resolve) => {
    c2.once('offer', resolve);
  });
  c1.emit('offer', { to: c2.id, sdp: { type: 'offer', sdp: 'v=0' } });
  const relayedOffer = await offerPromise;
  assert.equal(relayedOffer.from, c1.id);
  assert.equal(relayedOffer.sdp.type, 'offer');

  const mediaPromise = new Promise((resolve) => {
    c2.once('media-state', resolve);
  });
  c1.emit('media-state', { audioEnabled: false, videoEnabled: false });
  const mediaEvent = await mediaPromise;
  assert.equal(mediaEvent.userId, c1.id);
  assert.equal(mediaEvent.audioEnabled, false);
  assert.equal(mediaEvent.videoEnabled, false);

  // 5. Single-presenter lock & stop on disconnect
  const shareAck1 = await startShare(c1, 'screen-stream-1');
  assert.equal(shareAck1.ok, true);

  const shareAck2 = await startShare(c2, 'screen-stream-2');
  assert.equal(shareAck2.ok, false);

  const c1Id = c1.id;
  const stopPromise = new Promise((resolve) => {
    c2.once('screen-share-stop', resolve);
  });
  c1.disconnect();
  const stopEvent = await stopPromise;
  assert.equal(stopEvent.userId, c1Id);

  // Now c2 can present
  const shareAck2Retry = await startShare(c2, 'screen-stream-2');
  assert.equal(shareAck2Retry.ok, true);
});
