import { Copy, Mic, MicOff, Video, VideoOff, X } from 'lucide-react';
import type { Participant } from '../types/meeting';
import { getAvatarColor, getInitial } from './VideoTile';

interface ParticipantsPanelProps {
  participants: Array<Participant & { isLocal?: boolean }>;
  presenterId: string | null;
  maxParticipants: number;
  copied: boolean;
  onCopyLink: () => void;
  onClose: () => void;
}

export function ParticipantsPanel({
  participants,
  presenterId,
  maxParticipants,
  copied,
  onCopyLink,
  onClose,
}: ParticipantsPanelProps) {
  return (
    <aside className="participants-panel" aria-label="Participants">
      <div className="panel-header">
        <h2>
          People ({participants.length}/{maxParticipants})
        </h2>
        <button
          type="button"
          className="panel-close-btn"
          onClick={onClose}
          aria-label="Close participants panel"
        >
          <X size={18} />
        </button>
      </div>

      <div className="panel-invite-strip">
        <button
          type="button"
          className="btn btn-secondary panel-invite-btn"
          onClick={onCopyLink}
        >
          <Copy size={15} />
          <span>{copied ? 'Invite link copied!' : 'Copy invite link'}</span>
        </button>
      </div>

      <ul className="panel-list">
        {participants.map((person) => {
          const isPresenter = presenterId !== null && person.id === presenterId;
          return (
            <li key={person.id} className="panel-row">
              <div className="panel-user">
                <div
                  className="panel-avatar"
                  style={{ backgroundColor: getAvatarColor(person.name) }}
                >
                  {getInitial(person.name)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="panel-name">
                    {person.name}
                    {person.isLocal ? ' (You)' : ''}
                  </div>
                  {isPresenter && <div className="panel-subtag">Presenting</div>}
                </div>
              </div>

              <div className="panel-icons">
                {person.audioEnabled ? (
                  <Mic size={16} aria-label="Mic on" />
                ) : (
                  <MicOff size={16} className="muted" aria-label="Mic muted" />
                )}
                {person.videoEnabled ? (
                  <Video size={16} aria-label="Camera on" />
                ) : (
                  <VideoOff size={16} className="muted" aria-label="Camera off" />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
