import { useEffect, useRef } from 'react';
import { MicOff, VideoOff } from 'lucide-react';

const AVATAR_COLORS = [
  '#1a73e8',
  '#1e8e3e',
  '#d93025',
  '#e37400',
  '#9334e6',
  '#00897b',
];

export function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function getInitial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?';
}

interface VideoTileProps {
  name: string;
  stream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  isLocal?: boolean;
  isSpeaking?: boolean;
  compact?: boolean;
  connectionState?: RTCPeerConnectionState | 'new';
}

export function VideoTile({
  name,
  stream,
  audioEnabled,
  videoEnabled,
  isLocal = false,
  isSpeaking = false,
  compact = false,
  connectionState,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
  }, [stream]);

  const hasLiveVideoTrack = Boolean(
    stream?.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const showVideo = videoEnabled && hasLiveVideoTrack;
  const avatarColor = getAvatarColor(name);
  const initial = getInitial(name);

  return (
    <div
      className={`video-tile ${isSpeaking ? 'speaking' : ''} ${compact ? 'compact' : ''}`}
      data-testid="video-tile"
    >
      {/* Keep <video> mounted when stream exists so remote audio keeps playing when camera is off */}
      {stream && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal}
          className={`tile-video ${isLocal ? 'mirrored' : ''} ${showVideo ? '' : 'hidden'}`}
        />
      )}

      {!showVideo && (
        <div className="tile-avatar-layer">
          <div className="avatar-circle" style={{ backgroundColor: avatarColor }}>
            {initial}
          </div>
        </div>
      )}

      {isSpeaking && audioEnabled && (
        <div className="speaking-badge" aria-label="Speaking" title="Speaking">
          <span />
          <span />
          <span />
        </div>
      )}

      <div className="tile-overlay-bottom">
        <span className="tile-name-pill">
          {isLocal ? `${name} (You)` : name}
          {!isLocal && connectionState === 'connecting' && ' · Connecting…'}
          {!isLocal && (connectionState === 'disconnected' || connectionState === 'failed') && ' · Reconnecting…'}
        </span>

        <div className="tile-status-icons">
          {!videoEnabled && (
            <span className="status-dot" title="Camera is off" aria-label="Camera is off">
              <VideoOff size={14} />
            </span>
          )}
          {!audioEnabled && (
            <span className="status-dot" title="Microphone is muted" aria-label="Microphone is muted">
              <MicOff size={14} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
