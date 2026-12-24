import type { Account, AccountStatus } from '../../shared/api/types.ts';

// The list filter lives in the URL, so a filtered view can be reloaded and shared.

export const PAGE_SIZE = 50;
const statuses: AccountStatus[] = ['active', 'blocked', 'closed'];

export interface AccountListState {
  status: AccountStatus | '';
  /** Part of the name, the account number or the IIN. */
  search: string;
  page: number;
}

export function readListState(params: URLSearchParams): AccountListState {
  const status = params.get('status') as AccountStatus | null;
  const page = Number(params.get('page'));
  return {
    status: status && statuses.includes(status) ? status : '',
    search: (params.get('q') ?? '').slice(0, 100),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

export function writeListState(state: AccountListState) {
  const params = new URLSearchParams();
  if (state.status) params.set('status', state.status);
  if (state.search) params.set('q', state.search);
  if (state.page > 1) params.set('page', String(state.page));
  return params;
}

export function matching(accounts: Account[], { status, search }: Pick<AccountListState, 'status' | 'search'>): Account[] {
  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  // A number is often pasted with spaces between its groups.
  const solid = words.join('');
  return accounts.filter((a) => (!status || a.status === status) && (
    words.every((word) => a.holder_name.toLowerCase().includes(word))
    || a.number.toLowerCase().includes(solid) || a.holder_iin.includes(solid)));
}
