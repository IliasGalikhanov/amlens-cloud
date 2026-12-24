import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { api, ApiError, type Customer, type Payment, type Session } from './api';

const TOKEN_KEY = 'bank_token';
// Often enough that incoming money appears while the person is looking.
const REFRESH_MS = 4000;

// The phone's keychain. The browser has none, so there the session lives until reload.
const store = {
  load: async () => (Platform.OS === 'web' ? null : SecureStore.getItemAsync(TOKEN_KEY)),
  save: async (token: string) => { if (Platform.OS !== 'web') await SecureStore.setItemAsync(TOKEN_KEY, token); },
  clear: async () => { if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(TOKEN_KEY); },
};

interface Bank {
  /** False until the stored session has been read. */
  ready: boolean;
  token: string | null;
  customer: Customer | null;
  /** Null until the first answer. */
  payments: Payment[] | null;
  /** The last refresh failed, so the numbers may be old. */
  offline: boolean;
  expired: boolean;
  signIn: (session: Session) => void;
  signOut: () => void;
  refresh: () => Promise<void>;
}

const BankContext = createContext<Bank | null>(null);

export function BankProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [expired, setExpired] = useState(false);
  const current = useRef<string | null>(null);
  const turn = useRef(0);

  const change = useCallback((next: string | null, who: Customer | null, isExpired = false) => {
    current.current = next;
    setToken(next);
    setCustomer(who);
    setPayments(null);
    setOffline(false);
    setExpired(isExpired);
    void (next ? store.save(next) : store.clear()).catch(() => {});
  }, []);

  useEffect(() => {
    store.load().catch(() => null).then((saved) => {
      if (saved) { current.current = saved; setToken(saved); }
      setReady(true);
    });
  }, []);

  const refresh = useCallback(async () => {
    const used = current.current;
    if (!used) return;
    const mine = ++turn.current;
    // An answer for a signed-out customer, or one overtaken by a newer refresh, is dropped.
    const stale = () => current.current !== used || turn.current !== mine;
    try {
      const [who, list] = await Promise.all([api.me(used), api.payments(used)]);
      if (stale()) return;
      setCustomer(who);
      setPayments(list.items);
      setOffline(false);
    } catch (error) {
      if (stale()) return;
      if (error instanceof ApiError && error.status === 401) change(null, null, true);
      else setOffline(true);
    }
  }, [change]);

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (AppState.currentState !== 'background') await refresh();
      if (!stopped) timer = setTimeout(loop, REFRESH_MS);
    };
    void loop();
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { stopped = true; clearTimeout(timer); listener.remove(); };
  }, [token, refresh]);

  const signIn = useCallback((s: Session) => change(s.access_token, s.customer), [change]);
  const signOut = useCallback(() => change(null, null), [change]);

  const value = useMemo(
    () => ({ ready, token, customer, payments, offline, expired, signIn, signOut, refresh }),
    [ready, token, customer, payments, offline, expired, signIn, signOut, refresh],
  );
  return <BankContext.Provider value={value}>{children}</BankContext.Provider>;
}

export function useBank() {
  const value = useContext(BankContext);
  if (!value) throw new Error('useBank outside BankProvider');
  return value;
}
