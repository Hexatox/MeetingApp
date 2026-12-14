import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Mic, MicOff, RefreshCw, Video, VideoIcon, VideoOff } from 'lucide-react';
import { getAvatarColor, getInitial } from '../components/VideoTile';
import { useMediaContext } from '../context/MediaContext';
import { useMicLevel } from '../hooks/useMicLevel';
import { getSignalingBaseUrl } from '../lib/iceConfig';
import { ROOM_CODE_REGEX } from '../lib/roomCode';
import type { RoomSummary } from '../types/meeting';
import { useAuth } from '../context/AuthContext';

interface PreJoinProps {
  roomCode: string;
  onJoin: (name: string) => void;
}

export function PreJoin({ roomCode, onJoin }: PreJoinProps) {
  const { user } = useAuth();
  const {
    localStream,
    audioEnabled,
    videoEnabled,
    mediaError,
    isInitializing,
    initMedia,
    toggleAudio,
    toggleVideo,
    stopAllTracks,
  } = useMediaContext();

  const [name, setName] = useState(() => user?.name ?? sessionStorage.getItem('loomis_name') ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [roomStatus, setRoomStatus] = useState<'loading' | 'ready' | 'not_found' | 'full' | 'error'>('loading');
  const [roomErrorText, setRoomErrorText] = useState<string>('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const micLevel = useMicLevel(localStream, audioEnabled);
  const isSignedIn = Boolean(user);

  useEffect(() => {
    if (user?.name) setName(user.name);
  }, [user?.name]);

  useEffect(() => {
    let active = true;

    async function verifyRoom() {
      if (!ROOM_CODE_REGEX.test(roomCode)) {
        if (active) {
          setRoomStatus('not_found');
          setRoomErrorText('This meeting code is invalid.');
        }
        return;
      }

      try {
        const res = await fetch(`${getSignalingBaseUrl()}/api/rooms/${roomCode}`);
        if (!active) return;

        if (res.status === 404) {
          setRoomStatus('not_found');
          setRoomErrorText('Meeting not found. Check the code or ask the host for a new link.');
          return;
        }
        if (!res.ok) {
          setRoomStatus('error');
          setRoomErrorText('Unable to check meeting status right now.');
          return;
        }
        const data = (await res.json()) as RoomSummary;
        if (data.isFull) {
          setRoomStatus('full');
          setRoomErrorText('This room is full (maximum 6 participants).');
          return;
        }
        setRoomStatus('ready');
      } catch {
        if (active) {
          setRoomStatus('error');
          setRoomErrorText('Could not reach the signaling server.');
        }
      }
    }

    void verifyRoom();
    return () => {
      active = false;
    };
  }, [roomCode]);

  useEffect(() => {
    if (roomStatus === 'ready') {
      void initMedia();
    }
  }, [initMedia, roomStatus]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== localStream) {
      el.srcObject = localStream;
    }
  }, [localStream]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 30) {
      setNameError('Please enter your name (1 to 30 characters).');
      return;
    }
    sessionStorage.setItem('loomis_name', trimmed);
    onJoin(trimmed);
  };

  if (roomStatus === 'loading') {
    return (
      <div className="prejoin-page">
        <header className="top-nav">
          <Link to="/" className="brand-mark" onClick={stopAllTracks}>
            <span className="brand-icon" aria-hidden="true">
              <VideoIcon size={18} />
            </span>
            <span>Loomis</span>
          </Link>
        </header>
        <div className="error-card">
          <h2>Checking meeting…</h2>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            Verifying room <strong>{roomCode}</strong>
          </p>
        </div>
      </div>
    );
  }

  if (roomStatus !== 'ready') {
    return (
      <div className="prejoin-page">
        <header className="top-nav">
          <Link to="/" className="brand-mark" onClick={stopAllTracks}>
            <span className="brand-icon" aria-hidden="true">
              <VideoIcon size={18} />
            </span>
            <span>Loomis</span>
          </Link>
        </header>
        <div className="error-card" role="alert">
          <h2>{roomStatus === 'full' ? 'Room is full' : 'Cannot join meeting'}</h2>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{roomErrorText}</p>
          <Link to="/" className="btn btn-primary" onClick={stopAllTracks}>
            Return to home
          </Link>
        </div>
      </div>
    );
  }

  const hasLiveVideo = Boolean(
    localStream?.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const showPreviewVideo = videoEnabled && hasLiveVideo;
  const trimmedPreviewName = name.trim();

  return (
    <div className="prejoin-page">
      <header className="top-nav">
        <Link to="/" className="brand-mark" onClick={stopAllTracks}>
          <span className="brand-icon" aria-hidden="true">
            <VideoIcon size={18} />
          </span>
          <span>Loomis</span>
        </Link>
      </header>

      <main className="prejoin-main">
        <div className="preview-box">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`preview-video ${showPreviewVideo ? '' : 'hidden'}`}
          />

          {!showPreviewVideo && (
            <div className="preview-off-state">
              {trimmedPreviewName ? (
                <div
                  className="avatar-circle"
                  style={{ backgroundColor: getAvatarColor(trimmedPreviewName) }}
                >
                  {getInitial(trimmedPreviewName)}
                </div>
              ) : (
                <VideoOff size={36} />
              )}
              <span>{isInitializing ? 'Starting camera…' : 'Camera is off'}</span>
            </div>
          )}

          <div className="preview-mic-pill" aria-label={audioEnabled ? 'Microphone active' : 'Microphone muted'}>
            {audioEnabled ? <Mic size={14} /> : <MicOff size={14} />}
            <div className="mic-meter" aria-hidden="true">
              <span style={{ height: `${Math.max(25, Math.min(100, micLevel * 100))}%` }} />
              <span style={{ height: `${Math.max(25, Math.min(100, micLevel * 135))}%` }} />
              <span style={{ height: `${Math.max(25, Math.min(100, micLevel * 85))}%` }} />
            </div>
          </div>

          <div className="preview-scrim" aria-hidden="true" />

          <div className="preview-controls">
            <button
              type="button"
              className={`circle-btn ${audioEnabled ? '' : 'off'}`}
              onClick={() => void toggleAudio()}
              aria-pressed={!audioEnabled}
              aria-label={audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
              title={audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
            >
              {audioEnabled ? <Mic size={20} /> : <MicOff size={20} />}
            </button>

            <button
              type="button"
              className={`circle-btn ${videoEnabled ? '' : 'off'}`}
              onClick={() => void toggleVideo()}
              aria-pressed={!videoEnabled}
              aria-label={videoEnabled ? 'Turn off camera' : 'Turn on camera'}
              title={videoEnabled ? 'Turn off camera' : 'Turn on camera'}
            >
              {videoEnabled ? <Video size={20} /> : <VideoOff size={20} />}
            </button>
          </div>
        </div>

        <section className="prejoin-panel">
          <h1>Ready to join?</h1>
          <div className="room-code-pill">
            <span>Meeting code:</span>
            <strong>{roomCode}</strong>
          </div>

          {mediaError && (
            <div className="alert-banner" role="status">
              <span>{mediaError}</span>
              <div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                  onClick={() => void initMedia()}
                >
                  <RefreshCw size={14} />
                  <span>Retry camera &amp; mic</span>
                </button>
              </div>
            </div>
          )}

          <form className="prejoin-form" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="participant-name" className="field-label">
                {isSignedIn ? 'Joining as' : 'Your name (1–30 characters)'}
              </label>
              {isSignedIn ? (
                <div className="text-input" id="participant-name" aria-label={`Joining as ${name}`}>
                  {name}
                </div>
              ) : (
                <input
                  id="participant-name"
                  type="text"
                  className="text-input"
                  placeholder="Enter your name"
                  maxLength={30}
                  value={name}
                  autoFocus
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                />
              )}
              {isSignedIn && user?.email && (
                <small style={{ color: 'var(--text-secondary)' }}>{user.email}</small>
              )}
              {nameError && (
                <div className="form-error" role="alert">
                  {nameError}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <button type="submit" className="btn btn-primary">
                Join now
              </button>
              <Link to="/" className="btn btn-ghost" onClick={stopAllTracks}>
                Cancel
              </Link>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
