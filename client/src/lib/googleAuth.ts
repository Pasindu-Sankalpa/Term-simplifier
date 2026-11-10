// "Sign in with Google" through Google Identity Services, plus sign-in/out messages between the app's tabs.
//
// The sign-in window is Google's own: it lists the Google accounts already signed in to this browser,
// or lets the person sign in with their email and password. This file only loads Google's script,
// asks it to open that window, and passes the token Google returns on to the server.
import { uid } from '@/lib/utils';

interface TokenResponse { access_token?: string; error?: string; error_description?: string }
interface TokenClient { requestAccessToken(options?: { prompt?: string }): void }
interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type: string; message?: string }) => void;
  }): TokenClient;
}
declare global {
  interface Window { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }
}

/** cancelled = the person closed Google's window; not worth an error message. */
export class GoogleSignInError extends Error {
  constructor(message: string, public cancelled = false) {
    super(message);
  }
}

const SCRIPT = 'https://accounts.google.com/gsi/client';
let loading: Promise<void> | null = null;
let tokenClient: TokenClient | null = null;
let pending: { resolve: (token: string) => void; reject: (err: GoogleSignInError) => void } | null = null;

function settle(fn: (p: NonNullable<typeof pending>) => void) {
  const p = pending;
  pending = null;
  if (p) fn(p);
}

/** Loads Google's sign-in script ahead of time, so the window can open the moment someone clicks. */
export function loadGoogle(clientId: string): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      s.remove();
      loading = null; // allow another attempt
      reject(new GoogleSignInError("Couldn't load Google sign-in. Check your internet connection and try again."));
    };
    document.head.appendChild(s);
  }).then(() => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) throw new GoogleSignInError("Couldn't start Google sign-in. Please reload the page.");
    tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      callback: (r) =>
        settle((p) =>
          r.access_token
            ? p.resolve(r.access_token)
            : p.reject(new GoogleSignInError(r.error === 'access_denied' ? 'Sign-in was cancelled.' : r.error_description || 'Google sign-in failed. Please try again.', r.error === 'access_denied')),
        ),
      error_callback: (e) =>
        settle((p) =>
          p.reject(
            e.type === 'popup_closed'
              ? new GoogleSignInError('Sign-in was cancelled.', true)
              : e.type === 'popup_failed_to_open'
                ? new GoogleSignInError('Your browser blocked the Google sign-in window. Allow pop-ups for this site, then try again.')
                : new GoogleSignInError('Google sign-in failed. Please try again.'),
          ),
        ),
    });
  });
  return loading;
}

/**
 * Opens Google's sign-in window and resolves with the access token Google issues for this app.
 * Must be called straight from a click so the browser allows the window.
 */
export function requestGoogleToken(): Promise<string> {
  if (!tokenClient) return Promise.reject(new GoogleSignInError('Google sign-in is still loading. Try again in a moment.'));
  settle((p) => p.reject(new GoogleSignInError('Sign-in was restarted.', true))); // a second click replaces the first
  const client = tokenClient;
  return new Promise<string>((resolve, reject) => {
    pending = { resolve, reject };
    client.requestAccessToken({ prompt: 'select_account' }); // always show the account chooser
  });
}

// ── Messages between this app's open tabs ────────────────────────────────────

export type AuthMessage = { kind: 'signin' | 'signout'; from: string; nonce: string; at: number };

const CHANNEL = 'ts-auth';
const KEY = 'ts-auth-event';
const TAB = uid();

/** Listens for sign-ins and sign-outs made in the app's other tabs. Returns an unsubscribe function. */
export function onAuthMessage(cb: (m: AuthMessage) => void): () => void {
  const seen = new Set<string>();
  const handle = (m: AuthMessage | null) => {
    if (!m?.nonce || m.from === TAB || seen.has(m.nonce)) return;
    seen.add(m.nonce);
    cb(m);
  };
  let bc: BroadcastChannel | null = null;
  try {
    bc = new BroadcastChannel(CHANNEL);
    bc.onmessage = (e) => handle(e.data as AuthMessage);
  } catch {
    /* BroadcastChannel unsupported: the storage event below still works */
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      handle(JSON.parse(e.newValue) as AuthMessage);
    } catch {
      /* ignore */
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    bc?.close();
    window.removeEventListener('storage', onStorage);
  };
}

/** Tells the app's other open tabs that this tab signed in or out, so they switch history too. */
export function broadcastAuth(kind: AuthMessage['kind']) {
  const m: AuthMessage = { kind, from: TAB, nonce: uid(), at: Date.now() };
  try {
    const bc = new BroadcastChannel(CHANNEL);
    bc.postMessage(m);
    bc.close();
  } catch {
    /* ignore */
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* ignore */
  }
}
