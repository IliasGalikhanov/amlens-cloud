import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '../../shared/api/accounts.ts';
import { configureHttp } from '../../shared/api/http.ts';
import type { User } from '../../shared/api/types.ts';
import { can, type Action } from './permissions.ts';
import { clearSession, loadSession, saveSession, sessionFromLogin, timeLeft, type Session } from './session.ts';

/** Why the person is on the sign-in page, if not by choice. */
export type SignOutReason = 'expired' | null;

interface AuthContextValue {
  user: User | null;
  signOutReason: SignOutReason;
  signIn: (email: string, password: string) => Promise<User>;
  signOut: (reason?: SignOutReason) => void;
  can: (action: Action) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// The HTTP client reads the token on every call, outside React. It is wired
// once at load so that no request, even the first, goes out without it.
let currentToken: string | null = null;
let handleUnauthorized = () => {};
configureHttp({ token: () => currentToken, onUnauthorized: () => handleUnauthorized() });

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(() => {
    const stored = loadSession(sessionStorage);
    currentToken = stored?.token ?? null;
    return stored;
  });
  const [signOutReason, setSignOutReason] = useState<SignOutReason>(null);

  const signOut = useCallback((reason: SignOutReason = null) => {
    currentToken = null;
    clearSession(sessionStorage);
    queryClient.clear();
    setSignOutReason(reason);
    setSession(null);
  }, [queryClient]);

  useEffect(() => {
    handleUnauthorized = () => signOut('expired');
  }, [signOut]);

  // Sign out when the token runs out instead of waiting for the next 401.
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => signOut('expired'), Math.max(timeLeft(session), 0));
    return () => window.clearTimeout(timer);
  }, [session, signOut]);

  const signIn = useCallback(async (email: string, password: string) => {
    const login = await authApi.login(email, password);
    currentToken = login.access_token;
    // The role comes from /auth/me: it also proves the token works for this user.
    const user = await authApi.me().catch((error: unknown) => { currentToken = null; throw error; });
    const next = { ...sessionFromLogin(login), user };
    saveSession(sessionStorage, next);
    setSignOutReason(null);
    setSession(next);
    return user;
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user: session?.user ?? null,
    signOutReason,
    signIn,
    signOut,
    can: (action) => can(session?.user.role, action),
  }), [session, signOutReason, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth outside AuthProvider');
  return value;
}
