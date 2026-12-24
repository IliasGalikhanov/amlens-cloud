import Constants from 'expo-constants';
import { Platform } from 'react-native';

export interface Customer {
  id: string; phone: string; full_name: string; account_number: string;
  currency: string; balance: string; held: string; available: string;
}
export type PaymentStatus = 'processing' | 'review' | 'completed' | 'rejected';
export interface Payment {
  id: string; kind: 'transfer' | 'purchase'; direction: 'in' | 'out'; title: string;
  amount: string; currency: string; description?: string;
  status: PaymentStatus; reject_code?: string; created_at: string; updated_at: string;
}
export interface Session { access_token: string; customer: Customer }

/**
 * In Expo Go the bank runs on the laptop the app was loaded from. An installed
 * app gets the address from scripts/apk.mjs through EXPO_PUBLIC_BANK_URL. The
 * address typed on AddressScreen replaces both.
 */
function defaultAddress(): string {
  const configured = process.env.EXPO_PUBLIC_BANK_URL;
  if (configured) return configured.replace(/\/+$/, '');
  if (Platform.OS === 'web') return ''; // same origin, used only to check the screens
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8090`;
}
let address = defaultAddress();
export const bankAddress = () => address;
export const setBankAddress = (next: string) => { address = next; };

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly field?: string) { super(code); }
}

// Longer than the bank waits for the anti-fraud system (20 s).
const TIMEOUT_MS = 25_000;

async function request<T>(method: 'GET' | 'POST', path: string, options: { token?: string; body?: object; key?: string } = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${address}/api/v1${path}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await response.json();
    if (!response.ok) throw new ApiError(response.status, data?.error?.code ?? 'internal', data?.error?.field);
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'network_error'); // no answer, or not from the bank
  } finally {
    clearTimeout(timer);
  }
}

/** Whether a bank is running there. */
async function answers(at: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    return (await fetch(`${at}/readyz`, { signal: controller.signal })).ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  answers,
  register: (phone: string, full_name: string, pin: string) => request<Session>('POST', '/register', { body: { phone, full_name, pin } }),
  login: (phone: string, pin: string) => request<Session>('POST', '/login', { body: { phone, pin } }),
  me: (token: string) => request<Customer>('GET', '/me', { token }),
  recipient: (token: string, phone: string) => request<{ phone: string; name: string }>('POST', '/recipients/lookup', { token, body: { phone } }),
  payments: (token: string, limit = 100) => request<{ items: Payment[] }>('GET', `/payments?limit=${limit}`, { token }),
  payment: (token: string, id: string) => request<Payment>('GET', `/payments/${id}`, { token }),
  transfer: (token: string, key: string, body: { phone: string; amount: string; description: string }) =>
    request<Payment>('POST', '/transfers', { token, key, body }),
  purchase: (token: string, key: string, body: { merchant_name: string; amount: string }) =>
    request<Payment>('POST', '/purchases', { token, key, body }),
};
