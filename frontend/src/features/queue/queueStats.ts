import type { Transaction, TransactionKind } from '../../shared/api/types.ts';
import { BANK_TIME_ZONE } from '../../shared/lib/format.ts';

/** Numbers for the queue header and list. Pure, so they can be tested. */

export const waitedMinutes = (t: Transaction, now: number) => Math.max(0, Math.round((now - Date.parse(t.created_at)) / 60_000));

/** How urgent the wait is: under an hour is fine, over a day is overdue. */
export function waitTone(minutes: number): 'fresh' | 'long' | 'overdue' {
  if (minutes < 60) return 'fresh';
  if (minutes < 24 * 60) return 'long';
  return 'overdue';
}

/** "12 мин", "3 ч", "2 дн": short enough for a list row. */
export function waitLabel(minutes: number) {
  if (minutes < 60) return `${minutes} мин`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} ч`;
  return `${Math.floor(minutes / (24 * 60))} дн`;
}

const day = new Intl.DateTimeFormat('en-CA', { timeZone: BANK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * Decisions taken by people (not by the system or scoring) on the current bank day.
 * The decision time is the operation's last update.
 */
export function decidedToday(items: Transaction[], now: number) {
  const today = day.format(now);
  let approved = 0;
  let declined = 0;
  for (const t of items) {
    if (!t.decided_by || t.decided_by === 'system' || t.decided_by === 'scoring') continue;
    if (day.format(Date.parse(t.updated_at)) !== today) continue;
    if (t.status === 'approved') approved += 1;
    else if (t.status === 'declined') declined += 1;
  }
  return { approved, declined, total: approved + declined };
}

export type KindFilter = TransactionKind | 'all';

export function kindCounts(items: Transaction[]): Record<KindFilter, number> {
  const counts: Record<KindFilter, number> = { all: items.length, purchase: 0, transfer: 0, withdrawal: 0 };
  for (const t of items) counts[t.kind] += 1;
  return counts;
}

export const byKind = (items: Transaction[], kind: KindFilter) => (kind === 'all' ? items : items.filter((t) => t.kind === kind));

export function averageScore(items: Transaction[]) {
  const scored = items.filter((t) => typeof t.risk_score === 'number');
  return scored.length ? Math.round(scored.reduce((sum, t) => sum + t.risk_score!, 0) / scored.length) : null;
}
