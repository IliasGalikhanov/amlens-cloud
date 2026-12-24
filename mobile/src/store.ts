import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// The phone's keychain. The browser, used only to check the screens, forgets everything on reload.
const memory = new Map<string, string>();
const web = Platform.OS === 'web';

export const ADDRESS_KEY = 'bank_address';

export const store = {
  read: async (key: string) => (web ? memory.get(key) ?? null : SecureStore.getItemAsync(key)),
  write: async (key: string, value: string) => { if (web) memory.set(key, value); else await SecureStore.setItemAsync(key, value); },
  remove: async (key: string) => { if (web) memory.delete(key); else await SecureStore.deleteItemAsync(key); },
};
