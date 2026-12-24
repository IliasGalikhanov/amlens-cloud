import type { Transaction } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';

/** What the client's other operations say about this one, later ones included: the decision is made now. Pure, so it can be tested. */
export interface ClientFacts {
  /** The middle amount of the approved ones, as a decimal string; null with fewer than MIN_HISTORY of them. */
  usual: string | null;
  /** This amount against the usual one, for display only. */
  times: number | null;
  /** Other approved operations with the same seller or receiver, or cash withdrawals. */
  sameTarget: number;
  /** Other decisions people took on this client. */
  approvedByPeople: number;
  declinedByPeople: number;
}

export const MIN_HISTORY = 3;

const sameTarget = (a: Transaction, b: Transaction) => a.kind === b.kind && (
  a.kind === 'purchase' ? a.merchant_name === b.merchant_name
    : a.kind === 'transfer' ? a.counterparty_account_id === b.counterparty_account_id : true);

const byPerson = (t: Transaction) => Boolean(t.decided_by) && t.decided_by !== 'system' && t.decided_by !== 'scoring';

export function clientFacts(operation: Transaction, all: Transaction[]): ClientFacts {
  const others = all.filter((t) => t.account_id === operation.account_id && t.id !== operation.id);
  const approved = others.filter((t) => t.status === 'approved');
  const amounts = approved.filter((t) => t.amount.currency === operation.amount.currency)
    .map((t) => t.amount.amount).sort((a, b) => Number(a) - Number(b));
  const usual = amounts.length >= MIN_HISTORY ? amounts[Math.floor((amounts.length - 1) / 2)] : null;
  return {
    usual,
    times: usual && Number(usual) > 0 ? Number(operation.amount.amount) / Number(usual) : null,
    sameTarget: approved.filter((t) => sameTarget(t, operation)).length,
    approvedByPeople: others.filter((t) => t.status === 'approved' && byPerson(t)).length,
    declinedByPeople: others.filter((t) => t.status === 'declined' && byPerson(t)).length,
  };
}

/** "в 3,2 раза больше обычной" */
export function timesText(times: number) {
  if (times <= 0.67) return 'меньше обычной';
  if (times < 1.5) return 'обычная для клиента';
  const shown = times < 10 ? Math.round(times * 10) / 10 : Math.round(times);
  // A fraction always takes "раза".
  const word = Number.isInteger(shown) ? plural(shown, ['раз', 'раза', 'раз']) : 'раза';
  return `в ${shown.toLocaleString('ru-RU')} ${word} больше обычной`;
}

/** The stack starts with the chosen operation and goes round, so nothing in the queue gets lost behind it. */
export function stackFrom<T extends { id: string }>(items: T[], id: string | undefined, depth: number): T[] {
  const start = Math.max(0, items.findIndex((item) => item.id === id));
  return [...items.slice(start), ...items.slice(0, start)].slice(0, depth);
}

/** The client's operations around this one, oldest first: up to `size`, with this one always among them. */
export function historyAround(operation: Transaction, all: Transaction[], size: number): Transaction[] {
  const own = all.filter((t) => t.account_id === operation.account_id)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const at = own.findIndex((t) => t.id === operation.id);
  const start = Math.max(0, Math.min(at - Math.floor(size / 2), own.length - size));
  return own.slice(start, start + size);
}
