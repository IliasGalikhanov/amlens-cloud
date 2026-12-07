import { http } from './http.ts';
import type { Account, AccountFilter, LoginResponse, Page, User } from './types.ts';

// accounts-service: sign-in and bank accounts.

export const authApi = {
  login: (email: string, password: string) => http.post<LoginResponse>('/api/v1/auth/login', { email, password }),
  me: () => http.get<User>('/api/v1/auth/me'),
};

export const accountsApi = {
  list: (filter: AccountFilter = {}, signal?: AbortSignal) =>
    http.get<Page<Account>>('/api/v1/accounts', { ...filter }, signal),
  get: (id: string) => http.get<Account>(`/api/v1/accounts/${id}`),
  block: (id: string, reason: string) => http.post<Account>(`/api/v1/accounts/${id}/block`, { reason }),
  unblock: (id: string) => http.post<Account>(`/api/v1/accounts/${id}/unblock`),
  close: (id: string) => http.post<Account>(`/api/v1/accounts/${id}/close`),
  setDailyLimit: (id: string, amount: string) => http.put<Account>(`/api/v1/accounts/${id}/daily-limit`, { amount }),
};
