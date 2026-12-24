import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { api, ApiError, setBankAddress, type Customer, type Payment, type Session } from './api';
import { ADDRESS_KEY, store } from './store';

// Often enough that incoming money appears while the person is looking.
const REFRESH_MS = 4000;

/** The customer this phone belongs to. Next time the PIN alone signs them in; the PIN itself is never stored. */
export interface Profile { phone: string; name: string; pinLength: number }
const PROFILE_KEY = 'bank_profile';

interface Bank {
  /** False until the remembered address and customer have been read. */
  ready: boolean;
  profile: Profile | null;
  token: string | null;
  customer: Customer | null;
  /** Null until the first answer. */
  payments: Payment[] | null;
  /** The last refresh failed, so the numbers may be old. */
  offline: boolean;
  expired: boolean;
  signIn: (session: Session, pinLength: number) => void;
  /** Ends the session; the phone still remembers the customer. */
  signOut: () => void;
  forget: () => void;
  refresh: () => Promise<void>;
}

const BankContext = createContext<Bank | null>(null);

export function BankProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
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
  }, []);

  useEffect(() => {
    Promise.all([store.read(ADDRESS_KEY), store.read(PROFILE_KEY)])
      .then(([address, saved]) => {
        if (address) setBankAddress(address);
        if (saved) setProfile(JSON.parse(saved) as Profile);
      })
      .catch(() => {})
      .finally(() => setReady(true));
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

  const signIn = useCallback((s: Session, pinLength: number) => {
    const next = { phone: s.customer.phone, name: s.customer.full_name, pinLength };
    setProfile(next);
    void store.write(PROFILE_KEY, JSON.stringify(next)).catch(() => {});
    change(s.access_token, s.customer);
  }, [change]);
  const signOut = useCallback(() => change(null, null), [change]);
  const forget = useCallback(() => {
    setProfile(null);
    void store.remove(PROFILE_KEY).catch(() => {});
    change(null, null);
  }, [change]);

  const value = useMemo(
    () => ({ ready, profile, token, customer, payments, offline, expired, signIn, signOut, forget, refresh }),
    [ready, profile, token, customer, payments, offline, expired, signIn, signOut, forget, refresh],
  );
  return <BankContext.Provider value={value}>{children}</BankContext.Provider>;
}

export function useBank() {
  const value = useContext(BankContext);
  if (!value) throw new Error('useBank outside BankProvider');
  return value;
}
