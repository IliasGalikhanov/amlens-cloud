import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

/** People this customer sent money to, kept only on this phone: the bank's history has no phone numbers. */
export interface Recent { phone: string; name: string }
const MAX = 6;

const memory = new Map<string, string>(); // the browser, used only to check the screens
const read = async (key: string) => (Platform.OS === 'web' ? memory.get(key) ?? null : SecureStore.getItemAsync(key));
const write = async (key: string, value: string) => { if (Platform.OS === 'web') memory.set(key, value); else await SecureStore.setItemAsync(key, value); };

export function useRecents(customerId: string | undefined) {
  const [recents, setRecents] = useState<Recent[]>([]);
  const key = customerId && `recents_${customerId}`;

  useEffect(() => {
    if (!key) return;
    let stopped = false;
    read(key).then((saved) => { if (saved && !stopped) setRecents(JSON.parse(saved) as Recent[]); }).catch(() => {});
    return () => { stopped = true; };
  }, [key]);

  const remember = useCallback((person: Recent) => {
    if (!key) return;
    const next = [person, ...recents.filter((r) => r.phone !== person.phone)].slice(0, MAX);
    setRecents(next);
    void write(key, JSON.stringify(next)).catch(() => {});
  }, [key, recents]);

  return { recents, remember };
}
