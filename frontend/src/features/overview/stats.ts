import type { Evaluation, Transaction, TransactionStatus } from '../../shared/api/types.ts';
import { BANK_TIME_ZONE } from '../../shared/lib/format.ts';
import { sumAmounts } from '../../shared/lib/money.ts';

/**
 * Numbers for the overview, computed from the transaction list in the browser
 * (there is no statistics endpoint yet). Every function is pure: given the same
 * list and the same "now" it gives the same answer, so it can be tested.
 */

export type Range = 'day' | 'week' | 'month';
const HOUR = 3_600_000;
const rangeMs: Record<Range, number> = { day: 24 * HOUR, week: 7 * 24 * HOUR, month: 30 * 24 * HOUR };

const time = (t: Transaction) => Date.parse(t.created_at);

export function within(items: Transaction[], from: number, to: number) {
  return items.filter((t) => time(t) >= from && time(t) < to);
}

export interface Kpis {
  total: number;
  totalBefore: number;
  waiting: number;
  oldestWaitingMinutes: number | null;
  declinedShare: number;
  declinedShareBefore: number;
  /** Review and declined money in tenge; other currencies are not mixed in. */
  atRisk: string;
}

/** Headline numbers for the range, and the same numbers for the range before it to compare. */
export function kpis(items: Transaction[], range: Range, now: number): Kpis {
  const span = rangeMs[range];
  const current = within(items, now - span, now + 1);
  const before = within(items, now - 2 * span, now - span);
  const share = (list: Transaction[]) => (list.length ? list.filter((t) => t.status === 'declined').length / list.length : 0);
  const waiting = items.filter((t) => t.status === 'review');
  const oldest = waiting.length ? Math.min(...waiting.map(time)) : null;
  return {
    total: current.length,
    totalBefore: before.length,
    waiting: waiting.length,
    oldestWaitingMinutes: oldest === null ? null : Math.max(0, Math.round((now - oldest) / 60_000)),
    declinedShare: share(current),
    declinedShareBefore: share(before),
    atRisk: sumAmounts(current.filter((t) => (t.status === 'review' || t.status === 'declined') && t.amount.currency === 'KZT').map((t) => t.amount.amount)),
  };
}

export interface Bucket {
  key: string;
  label: string;
  approved: number;
  review: number;
  declined: number;
  total: number;
}

const hourFormat = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, hour: '2-digit', hour12: false });
const dayFormat = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, day: 'numeric', month: 'short' });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: BANK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Operations per hour (one day) or per day (a week or a month), split by outcome, in bank time. */
export function activity(items: Transaction[], range: Range, now: number): Bucket[] {
  const hourly = range === 'day';
  const step = hourly ? HOUR : 24 * HOUR;
  const steps = hourly ? 24 : range === 'week' ? 7 : 30;
  const keyOf = (ms: number) => (hourly ? `${dayKey.format(ms)} ${hourFormat.format(ms)}` : dayKey.format(ms));

  const buckets = new Map<string, Bucket>();
  for (let i = steps - 1; i >= 0; i -= 1) {
    const at = now - i * step;
    const key = keyOf(at);
    buckets.set(key, { key, label: hourly ? `${hourFormat.format(at)}:00` : dayFormat.format(at), approved: 0, review: 0, declined: 0, total: 0 });
  }
  for (const t of items) {
    const bucket = buckets.get(keyOf(time(t)));
    if (!bucket || time(t) > now) continue;
    const status: Exclude<TransactionStatus, 'pending'> = t.status === 'pending' ? 'review' : t.status;
    bucket[status] += 1;
    bucket.total += 1;
  }
  return [...buckets.values()];
}

export interface ScoreBin { from: number; to: number; label: string; count: number }

/** How many operations got each score, in bins of ten; unscored operations are left out. */
export function scoreHistogram(items: Transaction[]): ScoreBin[] {
  const bins: ScoreBin[] = Array.from({ length: 10 }, (_, i) => ({
    from: i * 10, to: i === 9 ? 100 : i * 10 + 9, label: `${i * 10}`, count: 0,
  }));
  for (const t of items) {
    if (t.risk_score === undefined || t.risk_score === null) continue;
    bins[Math.min(Math.floor(t.risk_score / 10), 9)].count += 1;
  }
  return bins;
}

export function outcomes(items: Transaction[]) {
  const totals = { approved: 0, review: 0, declined: 0 };
  for (const t of items) totals[t.status === 'pending' ? 'review' : t.status] += 1;
  return totals;
}

export interface RuleHits { id: string; name: string; kind: string; hits: number; points: number }

/** Which rules fired how often across the given evaluations. */
export function ruleHits(evaluations: Evaluation[]): RuleHits[] {
  const byRule = new Map<string, RuleHits>();
  for (const evaluation of evaluations) {
    for (const hit of evaluation.hits) {
      const entry = byRule.get(hit.rule_id) ?? { id: hit.rule_id, name: hit.rule_name, kind: hit.kind, hits: 0, points: 0 };
      entry.hits += 1;
      entry.points += hit.score;
      byRule.set(hit.rule_id, entry);
    }
  }
  return [...byRule.values()].sort((a, b) => b.hits - a.hits || a.name.localeCompare(b.name));
}

/** Operations whose explanation is worth reading: some rule fired. Newest first, capped. */
export function scoredWithHits(items: Transaction[], limit: number) {
  return items.filter((t) => (t.risk_score ?? 0) > 0).sort((a, b) => time(b) - time(a)).slice(0, limit);
}

export function sparkline(items: Transaction[], now: number, points = 24): number[] {
  return activity(items, 'day', now).slice(-points).map((bucket) => bucket.total);
}

export const rangeLength = rangeMs;

export interface HeatCell { day: number; hour: number; count: number; risky: number }

const weekdayFormat = new Intl.DateTimeFormat('en-US', { timeZone: BANK_TIME_ZONE, weekday: 'short' });
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Day of week (Monday first) × hour of the bank day. "risky" counts operations
 * that went to review or were declined, so the share of risk can be shown as well.
 */
export function heatmap(items: Transaction[]): HeatCell[] {
  const cells: HeatCell[] = [];
  for (let day = 0; day < 7; day += 1) for (let hour = 0; hour < 24; hour += 1) cells.push({ day, hour, count: 0, risky: 0 });
  for (const t of items) {
    const ms = time(t);
    const day = weekdays.indexOf(weekdayFormat.format(ms));
    const hour = Number(hourFormat.format(ms)) % 24;
    const cell = cells[day * 24 + hour];
    cell.count += 1;
    if (t.status === 'review' || t.status === 'declined' || t.status === 'pending') cell.risky += 1;
  }
  return cells;
}
