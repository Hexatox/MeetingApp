import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, Copy, LayoutGrid, MonitorUp, Settings2, VideoIcon, X } from 'lucide-react';
import type { BackgroundMode } from '../hooks/useBackgroundProcessor';
import { useBackgroundProcessor } from '../hooks/useBackgroundProcessor';
import { BackgroundSettings } from '../components/BackgroundSettings';
import { VirtualRoom } from '../components/VirtualRoom';
import { ChatPanel } from '../components/ChatPanel';
import { ControlBar } from '../components/ControlBar';
import { ParticipantsPanel } from '../components/ParticipantsPanel';
import { VideoTile } from '../components/VideoTile';
import { useMediaContext } from '../context/MediaContext';
import { useActiveSpeaker } from '../hooks/useActiveSpeaker';
import { usePeers } from '../hooks/usePeers';
import { useScreenShare } from '../hooks/useScreenShare';
import { buildMeetingUrl, normalizeRoomCode } from '../lib/roomCode';
import { PreJoin } from './PreJoin';
import { useAuth } from '../context/AuthContext';

const MAX_PARTICIPANTS = 6;

function formatElapsed(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

interface ActiveRoomProps {
  roomCode: string;
  userName: string;
  onExit: () => void;
  googleCredential: string | null;
  userId?: string;
}

function ActiveRoom({ roomCode, userName, onExit, googleCredential, userId }: ActiveRoomProps) {
  const {
    localStream,
    audioEnabled,
    videoEnabled,
    toggleAudio,
    toggleVideo,
    stopAllTracks,
  } = useMediaContext();

  const [showParticipants, setShowParticipants] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [inviteDismissed, setInviteDismissed] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [virtualRoom, setVirtualRoom] = useState(false);
  const [showBackgroundSettings, setShowBackgroundSettings] = useState(false);
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  const [backgroundMode, setBackgroundMode] = useState<BackgroundMode>('original');
  const [customBackground, setCustomBackground] = useState<string | null>(null);
  const [virtualLayout, setVirtualLayout] = useState<'boardroom' | 'u-shape'>('boardroom');

  const toastTimerRef = useRef<number | null>(null);
  const presentationVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const {
    selfId,
    peers,
    presenterId,
    connectionStatus,
    syncAudioTrack,
    syncVideoTrack,
    startShareSignal,
    stopShareSignal,
    leaveRoom,
    isHost,
    admissionMode,
    joinRequests,
    setAdmissionMode,
    admitParticipant,
    chatMessages,
    sendChatMessage,
  } = usePeers({
    roomCode,
    userName,
    localStream,
    audioEnabled,
    videoEnabled,
    onRoomError: (error) => {
      setFatalError(error);
    },
    onNotice: showToast,
    googleCredential,
    userId,
    onWaiting: () => setWaiting(true),
    onAdmitted: () => setWaiting(false),
  });

  const backgroundProcessor = useBackgroundProcessor({
    stream: localStream,
    enabled: backgroundEnabled,
    mode: backgroundMode,
    customBackground,
  });

  useEffect(() => {
    if (!videoEnabled) {
      void syncVideoTrack(null, false);
      return;
    }
    const rawTrack = localStream?.getVideoTracks().find((track) => track.readyState === 'live') ?? null;
    void syncVideoTrack(backgroundProcessor.processedTrack ?? rawTrack, true);
  }, [backgroundProcessor.processedTrack, localStream, syncVideoTrack, videoEnabled]);

  useEffect(() => {
    if (backgroundProcessor.error) showToast('AI background processing is unavailable; using your original camera.');
  }, [backgroundProcessor.error, showToast]);

  const {
    isSupported: canScreenShare,
    isSharing,
    localScreenStream,
    startScreenShare,
    stopScreenShare,
  } = useScreenShare({
    presenterId,
    selfId,
    startShareSignal,
    stopShareSignal,
    onNotice: showToast,
  });

  const handleToggleAudio = useCallback(async () => {
    const result = await toggleAudio();
    await syncAudioTrack(result.track, result.enabled);
  }, [syncAudioTrack, toggleAudio]);

  const handleToggleVideo = useCallback(async () => {
    const result = await toggleVideo();
    await syncVideoTrack(result.track, result.enabled);
  }, [syncVideoTrack, toggleVideo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'm') {
        e.preventDefault();
        void handleToggleAudio();
      } else if (key === 'v') {
        e.preventDefault();
        void handleToggleVideo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleAudio, handleToggleVideo]);

  const handleLeave = useCallback(async () => {
    await stopScreenShare();
    leaveRoom();
    stopAllTracks();
    onExit();
  }, [leaveRoom, onExit, stopAllTracks, stopScreenShare]);

  const handleCopyLink = useCallback(async () => {
    const url = buildMeetingUrl(roomCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      showToast('Meeting link copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(`Share this link: ${url}`);
    }
  }, [roomCode, showToast]);

  const speakerTargets = useMemo(() => {
    return [
      { id: selfId ?? 'local', stream: localStream, audioEnabled },
      ...peers.map((peer) => ({
        id: peer.id,
        stream: peer.stream,
        audioEnabled: peer.audioEnabled,
      })),
    ];
  }, [audioEnabled, localStream, peers, selfId]);

  const speakingIds = useActiveSpeaker(speakerTargets);

  const remotePresenter = peers.find((p) => p.id === presenterId && p.screenStream);
  const activePresentationStream = localScreenStream ?? remotePresenter?.screenStream ?? null;
  const activePresenterName = localScreenStream
    ? `${userName} (You)`
    : remotePresenter?.name ?? null;

  useEffect(() => {
    const el = presentationVideoRef.current;
    if (!el) return;
    if (el.srcObject !== activePresentationStream) {
      el.srcObject = activePresentationStream;
    }
  }, [activePresentationStream]);

  const allParticipants = useMemo(() => {
    return [
      {
        id: selfId ?? 'local',
        name: userName,
        audioEnabled,
        videoEnabled,
        isLocal: true,
      },
      ...peers.map((p) => ({
        id: p.id,
        name: p.name,
        audioEnabled: p.audioEnabled,
        videoEnabled: p.videoEnabled,
        isLocal: false,
      })),
    ];
  }, [audioEnabled, peers, selfId, userName, videoEnabled]);

  if (fatalError) {
    return (
      <div className="room-page">
        <div className="error-card" role="alert">
          <h2>Unable to stay in meeting</h2>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{fatalError}</p>
          <Link
            to="/"
            className="btn btn-primary"
            onClick={() => {
              leaveRoom();
              stopAllTracks();
            }}
          >
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  const totalTiles = Math.min(allParticipants.length, MAX_PARTICIPANTS);
  const isPresenting = Boolean(activePresentationStream);
  const virtualLocalStream = backgroundProcessor.processedStream ?? localStream;

  const renderTiles = (compact: boolean) => (
    <>
      <VideoTile
        key="local"
        name={userName}
        stream={localStream}
        audioEnabled={audioEnabled}
        videoEnabled={videoEnabled}
        isLocal
        isSpeaking={speakingIds.has(selfId ?? 'local')}
        compact={compact}
      />
      {peers.map((peer) => (
        <VideoTile
          key={peer.id}
          name={peer.name}
          stream={peer.stream}
          audioEnabled={peer.audioEnabled}
          videoEnabled={peer.videoEnabled}
          isSpeaking={speakingIds.has(peer.id)}
          compact={compact}
          connectionState={peer.connectionState}
        />
      ))}
    </>
  );

  return (
    <div className="room-page">
      <header className="room-header">
        <div className="room-meta">
          <div className="brand-mark" style={{ fontSize: '1.05rem' }}>
            <span className="brand-icon" style={{ width: 28, height: 28 }} aria-hidden="true">
              <VideoIcon size={15} />
            </span>
            <span>Loomis</span>
          </div>

          <div className="room-badge">
            <span>{roomCode}</span>
            <button
              type="button"
              className="icon-copy-btn"
              onClick={() => void handleCopyLink()}
              aria-label="Copy invite link"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied!' : 'Copy link'}</span>
            </button>
          </div>
        </div>

        {connectionStatus !== 'connected' && (
          <div className="status-chip" role="status">
            {connectionStatus === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
          </div>
        )}
        <div className="room-header-actions">
          {isHost && <label className="admission-control">Admission <select value={admissionMode} onChange={(event) => setAdmissionMode(event.target.value as 'manual' | 'auto')}><option value="auto">Auto-accept</option><option value="manual">Ask to join</option></select></label>}
          <button type="button" className={`room-mode-btn ${virtualRoom ? 'active' : ''}`} onClick={() => setVirtualRoom((value) => !value)}><LayoutGrid size={15} /> {virtualRoom ? 'Standard room' : 'Virtual room'}</button>
          {virtualRoom && <button type="button" className={`room-mode-btn ${showBackgroundSettings ? 'active' : ''}`} onClick={() => setShowBackgroundSettings((value) => !value)}><Settings2 size={15} /> Background</button>}
        </div>
      </header>

      {toast && (
        <div className="room-toast" role="status">
          {toast}
        </div>
      )}

      {waiting && (
        <div className="waiting-room-card" role="status">
          <h2>Ask to join</h2>
          <p>The host has been notified. You’ll enter when they let you in.</p>
          <button type="button" className="btn btn-ghost" onClick={onExit}>Leave waiting room</button>
        </div>
      )}

      {isHost && joinRequests.length > 0 && (
        <aside className="join-requests-card" aria-label="Join requests">
          <strong>Waiting to join ({joinRequests.length})</strong>
          {joinRequests.map((request) => <div className="join-request-row" key={request.id}><span>{request.name}</span><span><button type="button" className="btn btn-primary" onClick={() => admitParticipant(request.id, true)}>Admit</button><button type="button" className="btn btn-ghost" onClick={() => admitParticipant(request.id, false)}>Deny</button></span></div>)}
        </aside>
      )}

      <main className="room-workspace" aria-hidden={waiting}>
        {peers.length === 0 && !inviteDismissed && (
          <aside className="invite-card" aria-label="Share meeting info">
            <div className="invite-card-header">
              <strong>Your meeting&apos;s ready</strong>
              <button
                type="button"
                className="panel-close-btn"
                onClick={() => setInviteDismissed(true)}
                aria-label="Dismiss invite card"
              >
                <X size={16} />
              </button>
            </div>
            <p>Share this link with others you want in the meeting.</p>
            <div className="invite-link-box">
              <span>{buildMeetingUrl(roomCode)}</span>
              <button
                type="button"
                className="icon-copy-btn"
                onClick={() => void handleCopyLink()}
                aria-label="Copy meeting link"
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </button>
            </div>
          </aside>
        )}

        {showBackgroundSettings && virtualRoom && <BackgroundSettings enabled={backgroundEnabled} mode={backgroundMode} customBackground={customBackground} previewStream={backgroundProcessor.processedStream ?? localStream} onEnabledChange={setBackgroundEnabled} onModeChange={setBackgroundMode} onCustomBackground={setCustomBackground} onClose={() => setShowBackgroundSettings(false)} />}
        <div className="stage-container">
          {isPresenting ? (
            <div className="presentation-layout">
              <div className="presentation-stage">
                <video
                  ref={presentationVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="presentation-video"
                />
                <div className="presentation-label">
                  <MonitorUp size={15} />
                  <span>{activePresenterName} is presenting</span>
                  {isSharing && (
                    <button
                      type="button"
                      className="stop-present-pill"
                      onClick={() => void stopScreenShare()}
                    >
                      Stop presenting
                    </button>
                  )}
                </div>
              </div>

              <div className="presentation-strip" aria-label="Participants video strip">
                {renderTiles(true)}
              </div>
            </div>
          ) : virtualRoom ? (
            <div className="virtual-stage">
              <div className="virtual-stage-toolbar"><div><strong>Shared room</strong><span>Participants are arranged around the table automatically</span></div><label>Layout <select value={virtualLayout} onChange={(event) => setVirtualLayout(event.target.value as 'boardroom' | 'u-shape')}><option value="boardroom">Boardroom</option><option value="u-shape">U-shape</option></select></label></div>
              <VirtualRoom people={[{ id: selfId ?? 'local', name: userName, stream: virtualLocalStream, audioEnabled, videoEnabled, isLocal: true }, ...peers.map((peer) => ({ id: peer.id, name: peer.name, stream: peer.stream, audioEnabled: peer.audioEnabled, videoEnabled: peer.videoEnabled, connectionState: peer.connectionState }))]} speakingIds={speakingIds} layout={virtualLayout} />
            </div>
          ) : (
            <div className="video-grid" data-count={totalTiles}>
              {renderTiles(false)}
            </div>
          )}
        </div>

        {showParticipants && (
          <ParticipantsPanel
            participants={allParticipants}
            presenterId={presenterId}
            maxParticipants={MAX_PARTICIPANTS}
            copied={copied}
            onCopyLink={() => void handleCopyLink()}
            onClose={() => setShowParticipants(false)}
          />
        )}
        {showChat && (
          <ChatPanel
            messages={chatMessages}
            currentUserId={selfId}
            onSend={sendChatMessage}
            onClose={() => setShowChat(false)}
          />
        )}
      </main>

      <ControlBar
        roomCode={roomCode}
        elapsedLabel={formatElapsed(elapsedSeconds)}
        audioEnabled={audioEnabled}
        videoEnabled={videoEnabled}
        canScreenShare={canScreenShare}
        isSharingScreen={isSharing}
        showParticipants={showParticipants}
        participantCount={allParticipants.length}
        copied={copied}
        onToggleAudio={() => void handleToggleAudio()}
        onToggleVideo={() => void handleToggleVideo()}
        onToggleScreenShare={() => void startScreenShare()}
        onToggleParticipants={() => setShowParticipants((prev) => !prev)}
        showChat={showChat}
        onToggleChat={() => setShowChat((prev) => !prev)}
        onCopyLink={() => void handleCopyLink()}
        onLeave={() => void handleLeave()}
      />
    </div>
  );
}

export function Room() {
  const { code = '' } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const normalizedCode = normalizeRoomCode(code);
  const [joinedName, setJoinedName] = useState<string | null>(null);
  const { user, credential } = useAuth();

  useEffect(() => {
    setJoinedName(null);
  }, [normalizedCode]);

  if (!joinedName) {
    return <PreJoin roomCode={normalizedCode} onJoin={(name) => setJoinedName(name)} />;
  }

  return (
    <ActiveRoom
      roomCode={normalizedCode}
      userName={joinedName}
      googleCredential={credential}
      userId={user?.id}
      onExit={() => navigate('/')}
    />
  );
}
