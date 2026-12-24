import { useCallback, useEffect, useState } from 'react';
import { store } from './store';

/** People this customer sent money to, kept only on this phone: the bank's history has no phone numbers. */
export interface Recent { phone: string; name: string }
const MAX = 6;

export function useRecents(customerId: string | undefined) {
  const [recents, setRecents] = useState<Recent[]>([]);
  const key = customerId && `recents_${customerId}`;

  useEffect(() => {
    if (!key) return;
    let stopped = false;
    store.read(key).then((saved) => { if (saved && !stopped) setRecents(JSON.parse(saved) as Recent[]); }).catch(() => {});
    return () => { stopped = true; };
  }, [key]);

  const remember = useCallback((person: Recent) => {
    if (!key) return;
    const next = [person, ...recents.filter((r) => r.phone !== person.phone)].slice(0, MAX);
    setRecents(next);
    void store.write(key, JSON.stringify(next)).catch(() => {});
  }, [key, recents]);

  return { recents, remember };
}
