import type { LoginResponse, User } from '../../shared/api/types.ts';

/**
 * The signed-in session lives in sessionStorage: it survives a reload but not
 * closing the tab, and other tabs do not share it. The token is never put in
 * localStorage or cookies.
 */
export interface Session {
  token: string;
  expiresAt: string;
  user: User;
}

const KEY = 'antifraud.session';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function sessionFromLogin(login: LoginResponse): Session {
  return { token: login.access_token, expiresAt: login.expires_at, user: login.user };
}

/** Milliseconds left; zero or less means expired. */
export function timeLeft(session: Session, now = Date.now()) {
  const expires = Date.parse(session.expiresAt);
  return Number.isNaN(expires) ? 0 : expires - now;
}

export function loadSession(store: Store, now = Date.now()): Session | null {
  try {
    const raw = store.getItem(KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as Session;
    if (typeof session?.token !== 'string' || !session.user?.role || timeLeft(session, now) <= 0) {
      store.removeItem(KEY);
      return null;
    }
    return session;
  } catch {
    store.removeItem(KEY);
    return null;
  }
}

export function saveSession(store: Store, session: Session) {
  store.setItem(KEY, JSON.stringify(session));
}

export function clearSession(store: Store) {
  store.removeItem(KEY);
}

/** Where to go after sign-in. Only paths inside the app: "?next=//evil.example" must not take anyone away. */
export function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') && !next.startsWith('/login')
    ? next
    : '/overview';
}
