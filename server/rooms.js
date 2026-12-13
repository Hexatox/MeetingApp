import crypto from 'node:crypto';

export const MAX_PARTICIPANTS = 6;
export const IDLE_TTL_MS = 15 * 60 * 1000;
export const ROOM_CODE_REGEX = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz';

/**
 * Generate a random segment of lowercase letters using CSPRNG.
 * @param {number} length
 * @returns {string}
 */
function randomLetters(length) {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return out;
}

/**
 * Normalize a room code or URL segment to canonical lowercase abc-defg-hij form.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

/**
 * Create an in-memory room store with idle TTL cleanup.
 * @param {{ maxParticipants?: number, idleTtlMs?: number }} [options]
 */
export function createRoomStore(options = {}) {
  const maxParticipants = options.maxParticipants ?? MAX_PARTICIPANTS;
  const idleTtlMs = options.idleTtlMs ?? IDLE_TTL_MS;
  const rooms = new Map();

  function cleanupExpired() {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.participants.size === 0 && now - room.lastActiveAt > idleTtlMs) {
        rooms.delete(code);
      }
    }
  }

  function generateUniqueCode() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = `${randomLetters(3)}-${randomLetters(4)}-${randomLetters(3)}`;
      if (!rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Failed to generate a unique room code');
  }

  function createRoom() {
    cleanupExpired();
    const code = generateUniqueCode();
    const now = Date.now();
    const room = {
      code,
      createdAt: now,
      lastActiveAt: now,
      presenterId: null,
      presenterStreamId: null,
      admissionMode: 'auto',
      hostUserId: null,
      participants: new Map(),
      waiting: new Map(),
    };
    rooms.set(code, room);
    return room;
  }

  function getRoom(rawCode) {
    cleanupExpired();
    const code = normalizeCode(rawCode);
    if (!ROOM_CODE_REGEX.test(code)) {
      return null;
    }
    return rooms.get(code) ?? null;
  }

  function getRoomSummary(rawCode) {
    const room = getRoom(rawCode);
    if (!room) {
      return null;
    }
    const count = room.participants.size;
    return {
      code: room.code,
      count,
      maxParticipants,
      isFull: count >= maxParticipants,
      admissionMode: room.admissionMode,
      waitingCount: room.waiting.size,
    };
  }

  return {
    rooms,
    maxParticipants,
    createRoom,
    getRoom,
    getRoomSummary,
    cleanupExpired,
  };
}
