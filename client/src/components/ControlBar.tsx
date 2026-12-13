import {
  Check,
  Copy,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Users,
  MessageCircle,
  Video,
  VideoOff,
} from 'lucide-react';

interface ControlBarProps {
  roomCode: string;
  elapsedLabel: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  canScreenShare: boolean;
  isSharingScreen: boolean;
  showParticipants: boolean;
  participantCount: number;
  copied: boolean;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onToggleScreenShare: () => void;
  onToggleParticipants: () => void;
  showChat: boolean;
  onToggleChat: () => void;
  onCopyLink: () => void;
  onLeave: () => void;
}

export function ControlBar({
  roomCode,
  elapsedLabel,
  audioEnabled,
  videoEnabled,
  canScreenShare,
  isSharingScreen,
  showParticipants,
  participantCount,
  copied,
  onToggleAudio,
  onToggleVideo,
  onToggleScreenShare,
  onToggleParticipants,
  showChat,
  onToggleChat,
  onCopyLink,
  onLeave,
}: ControlBarProps) {
  return (
    <footer className="control-bar" aria-label="Meeting controls">
      <div className="control-left">
        <span className="elapsed-time">{elapsedLabel}</span>
        <span className="meta-divider" aria-hidden="true">|</span>
        <span>{roomCode}</span>
        <button
          type="button"
          className="icon-copy-btn"
          onClick={onCopyLink}
          aria-label="Copy meeting link"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>

        <button
          type="button"
          className={`ctrl-btn ${showChat ? 'active' : ''}`}
          onClick={onToggleChat}
          aria-pressed={showChat}
          aria-label="Toggle meeting chat"
          title="Meeting chat"
        >
          <MessageCircle size={20} />
          <span>Chat</span>
        </button>
      </div>

      <div className="control-center">
        <button
          type="button"
          className={`ctrl-btn ${audioEnabled ? '' : 'danger'}`}
          onClick={onToggleAudio}
          aria-pressed={!audioEnabled}
          aria-label={audioEnabled ? 'Mute microphone (M)' : 'Unmute microphone (M)'}
          title={audioEnabled ? 'Mute microphone (M)' : 'Unmute microphone (M)'}
        >
          {audioEnabled ? <Mic size={20} /> : <MicOff size={20} />}
        </button>

        <button
          type="button"
          className={`ctrl-btn ${videoEnabled ? '' : 'danger'}`}
          onClick={onToggleVideo}
          aria-pressed={!videoEnabled}
          aria-label={videoEnabled ? 'Turn off camera (V)' : 'Turn on camera (V)'}
          title={videoEnabled ? 'Turn off camera (V)' : 'Turn on camera (V)'}
        >
          {videoEnabled ? <Video size={20} /> : <VideoOff size={20} />}
        </button>

        {canScreenShare && (
          <button
            type="button"
            className={`ctrl-btn ${isSharingScreen ? 'active' : ''}`}
            onClick={onToggleScreenShare}
            aria-pressed={isSharingScreen}
            aria-label={isSharingScreen ? 'Stop presenting' : 'Present now'}
            title={isSharingScreen ? 'Stop presenting' : 'Present now'}
          >
            {isSharingScreen ? <MonitorOff size={20} /> : <MonitorUp size={20} />}
            <span>{isSharingScreen ? 'Stop sharing' : 'Present now'}</span>
          </button>
        )}

        <button
          type="button"
          className={`ctrl-btn ${showParticipants ? 'active' : ''}`}
          onClick={onToggleParticipants}
          aria-pressed={showParticipants}
          aria-label="Toggle participants list"
          title="Participants"
        >
          <Users size={20} />
          <span className="count-pill">{participantCount}</span>
        </button>

        <button
          type="button"
          className="ctrl-btn leave"
          onClick={onLeave}
          aria-label="Leave meeting"
          title="Leave meeting"
        >
          <PhoneOff size={20} />
          <span>Leave</span>
        </button>
      </div>

      <div className="control-right" />
    </footer>
  );
}
