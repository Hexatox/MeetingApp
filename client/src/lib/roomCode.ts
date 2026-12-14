export const ROOM_CODE_REGEX = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/**
 * Extracts and normalizes a room code from either a raw code ("abc-defg-hij" or "abcdefghij")
 * or a full meeting URL ("https://example.com/room/abc-defg-hij").
 */
export function normalizeRoomCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  let candidate = trimmed;
  const roomMatch = trimmed.match(/\/room\/([a-zA-Z0-9-]+)/i);
  if (roomMatch?.[1]) {
    candidate = roomMatch[1];
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const segments = url.pathname.split('/').filter(Boolean);
      candidate = segments[segments.length - 1] ?? '';
    } catch {
      candidate = trimmed;
    }
  }

  const lower = candidate.toLowerCase();
  if (ROOM_CODE_REGEX.test(lower)) {
    return lower;
  }

  const lettersOnly = lower.replace(/[^a-z]/g, '');
  if (lettersOnly.length === 10) {
    return `${lettersOnly.slice(0, 3)}-${lettersOnly.slice(3, 7)}-${lettersOnly.slice(7, 10)}`;
  }

  return lower;
}

export function buildMeetingUrl(code: string): string {
  const basePath = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL.slice(0, -1)
    : import.meta.env.BASE_URL;
  return `${window.location.origin}${basePath}/room/${encodeURIComponent(code)}`;
}
