export function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [];

  const stunUrl = String(import.meta.env.VITE_STUN_URL ?? 'stun:stun.l.google.com:19302').trim();
  if (stunUrl) {
    servers.push({
      urls: stunUrl.split(',').map((u: string) => u.trim()).filter(Boolean),
    });
  }

  const turnUrl = String(import.meta.env.VITE_TURN_URL ?? '').trim();
  if (turnUrl) {
    const turnEntry: RTCIceServer = {
      urls: turnUrl.split(',').map((u: string) => u.trim()).filter(Boolean),
    };
    const username = String(import.meta.env.VITE_TURN_USER ?? '').trim();
    const credential = String(import.meta.env.VITE_TURN_PASS ?? '').trim();
    if (username) turnEntry.username = username;
    if (credential) turnEntry.credential = credential;
    servers.push(turnEntry);
  }

  return servers;
}

export function getSignalingBaseUrl(): string {
  const configured = (import.meta.env.VITE_SIGNALING_URL || '').trim();
  return configured;
}
