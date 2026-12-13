import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface GoogleUser { id: string; name: string; email: string; picture?: string; }
interface GoogleCredentialResponse { credential: string; }
interface GooglePromptNotification { isNotDisplayed: () => boolean; getNotDisplayedReason: () => string; isSkippedMoment: () => boolean; getSkippedReason: () => string; }
interface GoogleIdApi { initialize: (options: { client_id: string; callback: (response: GoogleCredentialResponse) => void }) => void; prompt: (listener?: (notification: GooglePromptNotification) => void) => void; renderButton: (parent: HTMLElement, options: { theme: string; size: string; text: string; shape: string; width: number }) => void; }
declare global { interface Window { google?: { accounts: { id: GoogleIdApi } }; } }

interface AuthContextValue { user: GoogleUser | null; credential: string | null; isReady: boolean; signIn: () => void; renderSignInButton: (element: HTMLElement) => void; signOut: () => void; }
const AuthContext = createContext<AuthContextValue | null>(null);
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
let initializedClientId: string | null = null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<GoogleUser | null>(() => { try { return JSON.parse(localStorage.getItem('meetlite_google_user') ?? 'null') as GoogleUser | null; } catch { return null; } });
  const [credential, setCredential] = useState<string | null>(() => sessionStorage.getItem('meetlite_google_credential'));
  const [isReady, setIsReady] = useState(!clientId);
  const signInRequested = useRef(false);

  useEffect(() => {
    if (!clientId) return;
    const init = () => {
      if (!window.google) return;
      if (initializedClientId !== clientId) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: ({ credential: token }) => {
            const claims = JSON.parse(atob(token.split('.')[1])) as { sub: string; name?: string; email: string; picture?: string };
            const next = { id: claims.sub, name: claims.name ?? claims.email, email: claims.email, picture: claims.picture };
            setUser(next); setCredential(token); localStorage.setItem('meetlite_google_user', JSON.stringify(next)); sessionStorage.setItem('meetlite_google_credential', token);
          },
        });
        initializedClientId = clientId;
      }
      setIsReady(true);
      if (signInRequested.current) {
        signInRequested.current = false;
        window.google.accounts.id.prompt((notification) => {
          if (notification.isNotDisplayed()) console.warn('[Google Sign-In] Prompt not displayed:', notification.getNotDisplayedReason());
          if (notification.isSkippedMoment()) console.warn('[Google Sign-In] Prompt skipped:', notification.getSkippedReason());
        });
      }
    };
    if (window.google) init(); else window.addEventListener('google-loaded', init, { once: true });
    return () => window.removeEventListener('google-loaded', init);
  }, []);

  const signIn = useCallback(() => {
    if (!window.google || !isReady) {
      signInRequested.current = true;
      return;
    }
    window.google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed()) console.warn('[Google Sign-In] Prompt not displayed:', notification.getNotDisplayedReason());
      if (notification.isSkippedMoment()) console.warn('[Google Sign-In] Prompt skipped:', notification.getSkippedReason());
    });
  }, [isReady]);
  const renderSignInButton = useCallback((element: HTMLElement) => {
    if (!window.google || !isReady) return;
    element.replaceChildren();
    window.google.accounts.id.renderButton(element, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: 220 });
  }, [isReady]);
  const signOut = useCallback(() => { setUser(null); setCredential(null); localStorage.removeItem('meetlite_google_user'); sessionStorage.removeItem('meetlite_google_credential'); }, []);
  const value = useMemo(() => ({ user, credential, isReady, signIn, renderSignInButton, signOut }), [credential, isReady, renderSignInButton, signIn, signOut, user]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error('useAuth must be used inside AuthProvider'); return context; }
