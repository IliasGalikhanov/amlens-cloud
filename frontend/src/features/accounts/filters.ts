import type { AccountFilter, AccountStatus } from '../../shared/api/types.ts';

// The list filter lives in the URL, so a filtered view can be reloaded and shared.

export const PAGE_SIZE = 50;
const statuses: AccountStatus[] = ['active', 'blocked', 'closed'];

export interface AccountListState {
  status: AccountStatus | '';
  iin: string;
  page: number;
}

export function readListState(params: URLSearchParams): AccountListState {
  const status = params.get('status') as AccountStatus | null;
  const page = Number(params.get('page'));
  return {
    status: status && statuses.includes(status) ? status : '',
    iin: (params.get('iin') ?? '').replace(/\D/g, '').slice(0, 12),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

export function writeListState(state: AccountListState) {
  const params = new URLSearchParams();
  if (state.status) params.set('status', state.status);
  if (state.iin) params.set('iin', state.iin);
  if (state.page > 1) params.set('page', String(state.page));
  return params;
}

/** IIN is matched exactly, so only a full 12-digit number is sent. */
export function toApiFilter(state: AccountListState): AccountFilter {
  return {
    status: state.status || undefined,
    holder_iin: state.iin.length === 12 ? state.iin : undefined,
    limit: PAGE_SIZE,
    offset: (state.page - 1) * PAGE_SIZE,
  };
}
