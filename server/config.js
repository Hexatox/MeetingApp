const DEFAULT_CLIENT_ORIGIN = 'http://localhost:5173';

function parseBoolean(value, fallback) {
  if (value === undefined || value === '') return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`Expected a boolean value, received "${value}".`);
}

function parsePort(value) {
  const port = Number(value ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535 (received "${value}").`);
  }
  return port;
}

function validateOriginList(value) {
  if (!value || value.trim() === '*') return '*';
  const origins = value.split(',').map((origin) => origin.trim()).filter(Boolean);
  for (const origin of origins) {
    try {
      const parsed = new URL(origin);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('unsupported protocol');
    } catch {
      throw new Error(`CLIENT_ORIGIN contains an invalid origin: "${origin}".`);
    }
  }
  return origins;
}

function optionalUrl(name, value, protocols) {
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (!protocols.includes(parsed.protocol)) throw new Error('unsupported protocol');
  } catch {
    throw new Error(`${name} must be a valid ${protocols.join(' or ')} URL.`);
  }
  return value;
}

/**
 * Read and validate server configuration once at startup.
 * Optional integrations remain disabled when their values are absent, but
 * partially configured integrations fail fast instead of failing per request.
 */
export function loadConfig(env = process.env) {
  const livekitValues = [env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET];
  const livekitConfigured = livekitValues.some(Boolean);
  if (livekitConfigured && livekitValues.some((value) => !value)) {
    throw new Error('LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET must be configured together.');
  }

  return Object.freeze({
    port: parsePort(env.PORT),
    https: parseBoolean(env.HTTPS, true),
    clientOrigin: validateOriginList(env.CLIENT_ORIGIN ?? DEFAULT_CLIENT_ORIGIN),
    googleClientId: env.GOOGLE_CLIENT_ID && !env.GOOGLE_CLIENT_ID.startsWith('your-') ? env.GOOGLE_CLIENT_ID : '',
    livekitUrl: optionalUrl('LIVEKIT_URL', env.LIVEKIT_URL, ['ws:', 'wss:']),
    livekitApiKey: env.LIVEKIT_API_KEY ?? '',
    livekitApiSecret: env.LIVEKIT_API_SECRET ?? '',
    httpsCertFile: env.HTTPS_CERT_FILE ?? '../localhost+2.pem',
    httpsKeyFile: env.HTTPS_KEY_FILE ?? '../localhost+2-key.pem',
  });
}

