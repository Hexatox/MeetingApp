const optionalString = (value: unknown) => typeof value === 'string' ? value.trim() : '';

function optionalUrl(name: string, value: unknown, protocols: string[]) {
  const raw = optionalString(value);
  if (!raw || raw.startsWith('your-')) return '';
  try {
    const parsed = new URL(raw);
    if (!protocols.includes(parsed.protocol)) throw new Error('unsupported protocol');
  } catch {
    throw new Error(`${name} must be a valid ${protocols.join(' or ')} URL.`);
  }
  return raw;
}

/** Validated, client-safe Vite configuration. Secrets must never be VITE_ variables. */
export const env = Object.freeze({
  signalingUrl: optionalUrl('VITE_SIGNALING_URL', import.meta.env.VITE_SIGNALING_URL, ['http:', 'https:']),
  stunUrl: optionalUrl('VITE_STUN_URL', import.meta.env.VITE_STUN_URL, ['stun:', 'stuns:']),
  turnUrl: optionalUrl('VITE_TURN_URL', import.meta.env.VITE_TURN_URL, ['turn:', 'turns:']),
  turnUser: optionalString(import.meta.env.VITE_TURN_USER),
  turnPass: optionalString(import.meta.env.VITE_TURN_PASS),
  googleClientId: optionalString(import.meta.env.VITE_GOOGLE_CLIENT_ID).startsWith('your-') ? '' : optionalString(import.meta.env.VITE_GOOGLE_CLIENT_ID),
  livekitUrl: optionalUrl('VITE_LIVEKIT_URL', import.meta.env.VITE_LIVEKIT_URL, ['ws:', 'wss:']),
});

