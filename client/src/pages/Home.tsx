import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Keyboard, ShieldCheck, Users, Video, VideoIcon } from 'lucide-react';
import { useMediaContext } from '../context/MediaContext';
import { getSignalingBaseUrl } from '../lib/iceConfig';
import { normalizeRoomCode, ROOM_CODE_REGEX } from '../lib/roomCode';
import type { RoomSummary } from '../types/meeting';
import { useAuth } from '../context/AuthContext';

function formatHeaderClock(date: Date): string {
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return `${time} • ${day}`;
}

export function Home() {
  const navigate = useNavigate();
  const { stopAllTracks } = useMediaContext();
  const { user, credential, signIn, renderSignInButton, signOut, isReady } = useAuth();
  const signInButtonRef = useRef<HTMLDivElement>(null);
  const [joinInput, setJoinInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [clock, setClock] = useState(() => formatHeaderClock(new Date()));

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatHeaderClock(new Date()));
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    stopAllTracks();
  }, [stopAllTracks]);

  useEffect(() => {
    if (!user && isReady && signInButtonRef.current) {
      renderSignInButton(signInButtonRef.current);
    }
  }, [isReady, renderSignInButton, user]);

  const apiBase = getSignalingBaseUrl();

  const handleNewMeeting = async () => {
    setError(null);
    if (!user || !credential) { signIn(); return; }
    setIsCreating(true);
    try {
      const response = await fetch(`${apiBase}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admissionMode: 'auto', googleCredential: credential }) });
      if (!response.ok) {
        const details = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(details?.error ?? 'Could not create a meeting right now.');
      }
      const data = (await response.json()) as { code: string };
      navigate(`/room/${data.code}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the signaling server.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const code = normalizeRoomCode(joinInput);
    if (!ROOM_CODE_REGEX.test(code)) {
      setError('Enter a valid meeting code (e.g. abc-defg-hij) or link.');
      return;
    }

    setIsChecking(true);
    try {
      if (!user || !credential) { signIn(); return; }
      const response = await fetch(`${apiBase}/api/rooms/${code}`);
      if (response.status === 404) {
        setError('Meeting not found. Check the code and try again.');
        return;
      }
      if (!response.ok) {
        setError('Could not verify the meeting code. Please try again.');
        return;
      }
      const summary = (await response.json()) as RoomSummary;
      if (summary.isFull) {
        setError('Room is full (maximum 6 participants).');
        return;
      }
      navigate(`/room/${summary.code}`);
    } catch {
      setError('Unable to reach the meeting server. Please check your connection.');
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="home-page">
      <header className="top-nav">
        <div className="brand-mark">
          <span className="brand-icon" aria-hidden="true">
            <VideoIcon size={18} />
          </span>
          <span>Loomis</span>
        </div>
        <nav className="home-nav-links" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#security">Security</a>
          <a href="#features">Features</a>
        </nav>
        <div className="nav-clock" aria-label="Current time">
          {clock}
        </div>
        {user ? <button type="button" className="btn btn-ghost auth-button" onClick={signOut}>{user.name} · Sign out</button> : <div ref={signInButtonRef} className="auth-button" aria-label="Sign in with Google" />}
      </header>

      <main className="home-main">
        <section className="home-hero">
          <div className="eyebrow home-eyebrow"><span className="eyebrow-dot" /> SIMPLE, SECURE VIDEO MEETINGS</div>
          <h1>Video calls that feel <span className="headline-accent">human</span></h1>
          <p>
            Start a meeting in one click, share your link or room code, and connect
            over live encrypted video, audio, and screen sharing with host-controlled access.
          </p>

          <div className="home-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleNewMeeting}
              disabled={isCreating}
            >
              <Video size={18} />
              <span>{isCreating ? 'Creating…' : 'New meeting'}</span>
            </button>

            <form className="join-form" onSubmit={handleJoinSubmit}>
              <div className="text-input-wrap">
                <Keyboard size={16} className="text-input-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="text-input with-icon"
                  placeholder="Enter a code or link"
                  aria-label="Meeting code or link"
                  value={joinInput}
                  onChange={(e) => {
                    setJoinInput(e.target.value);
                    if (error) setError(null);
                  }}
                />
              </div>
              <button
                type="submit"
                className="btn btn-ghost"
                disabled={!joinInput.trim() || isChecking}
              >
                {isChecking ? 'Checking…' : 'Join'}
              </button>
            </form>
          </div>

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <div className="home-trust-row">
            <span>
              <ShieldCheck size={15} /> Encrypted server-routed media
            </span>
            <span>
              <Users size={15} /> Up to 6 participants
            </span>
          </div>
        </section>

        <aside className="home-preview-card" aria-hidden="true">
          <div className="preview-mockup-grid">
            <div className="preview-mockup-tile">
              <div className="preview-mockup-avatar" style={{ backgroundColor: '#1a73e8' }}>
                A
              </div>
              <span>Host</span>
            </div>
            <div className="preview-mockup-tile">
              <div className="preview-mockup-avatar" style={{ backgroundColor: '#1e8e3e' }}>
                B
              </div>
              <span>Guest</span>
            </div>
          </div>
          <div className="preview-mockup-caption">
            Sign in with Google, then share a link. The host controls who enters the meeting.
          </div>
        </aside>
      </main>
      <section className="home-feature-band" id="features">
        <div className="feature-band-copy" id="how-it-works">
          <span className="eyebrow">BUILT FOR FOCUS</span>
          <h2>Everything you need to make space for a great conversation.</h2>
          <p>From the first invite to the final goodbye, Loomis keeps your meeting simple, clear, and in your control.</p>
        </div>
        <div className="feature-items" id="security">
          <div><ShieldCheck size={20} /><strong>Private by default</strong><span>Host-controlled access and encrypted media.</span></div>
          <div><Users size={20} /><strong>Small rooms, better work</strong><span>Bring up to six people into one focused space.</span></div>
          <div><Video size={20} /><strong>Ready in one click</strong><span>Camera, audio, and screen sharing without friction.</span></div>
        </div>
      </section>
      <footer className="home-cta-band">
        <div><span className="eyebrow">MAKE ROOM FOR BETTER WORK</span><h2>Meet clearly. Move forward.</h2></div>
        <button type="button" className="btn btn-primary" onClick={handleNewMeeting} disabled={isCreating}>Start a new meeting <Video size={17} /></button>
      </footer>
    </div>
  );
}
