import type { StatsActivity, StatsHeatmap, StatsScores, StatsSummary, RuleStats } from '../../shared/api/stats.ts';
import type { Evaluation, Transaction } from '../../shared/api/types.ts';
import { BANK_TIME_ZONE } from '../../shared/lib/format.ts';

/**
 * Turns the statistics endpoints' answers into what the overview charts draw.
 * Pure, so the mapping can be tested without a server.
 */

export type Range = 'day' | 'week' | 'month';
const HOUR = 3_600_000;
export const rangeLength: Record<Range, number> = { day: 24 * HOUR, week: 7 * 24 * HOUR, month: 30 * 24 * HOUR };

/** The window [now − range, now) the endpoints are asked about. */
export const windowFor = (range: Range, now: number) => ({ from: new Date(now - rangeLength[range]), to: new Date(now) });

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

export function kpisFromSummary(summary: StatsSummary, now: number): Kpis {
  const share = (w: StatsSummary['current']) => (w.total ? w.by_status.declined / w.total : 0);
  const oldest = summary.waiting.oldest_created_at ? Date.parse(summary.waiting.oldest_created_at) : null;
  return {
    total: summary.current.total,
    totalBefore: summary.previous.total,
    waiting: summary.waiting.count,
    oldestWaitingMinutes: oldest === null ? null : Math.max(0, Math.round((now - oldest) / 60_000)),
    declinedShare: share(summary.current),
    declinedShareBefore: share(summary.previous),
    atRisk: summary.current.at_risk.find((m) => m.currency === 'KZT')?.amount ?? '0.00',
  };
}

/** Pending is shown together with review: both still wait for an outcome. */
export function outcomesFromSummary(summary: StatsSummary) {
  const s = summary.current.by_status;
  return { approved: s.approved, review: s.review + s.pending, declined: s.declined };
}

export interface Bucket { key: string; label: string; approved: number; review: number; declined: number; total: number }

const hourLabel = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, hour: '2-digit', hour12: false });
const dayLabel = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, day: 'numeric', month: 'short' });

export function bucketsFromActivity(activity: StatsActivity): Bucket[] {
  return activity.items.map((item) => {
    const at = Date.parse(item.start);
    return {
      key: item.start,
      label: activity.bucket === 'hour' ? `${hourLabel.format(at)}:00` : dayLabel.format(at),
      approved: item.by_status.approved,
      review: item.by_status.review + item.by_status.pending,
      declined: item.by_status.declined,
      total: item.total,
    };
  });
}

export interface ScoreBin { from: number; to: number; label: string; count: number }

export const binsFromScores = (scores: StatsScores): ScoreBin[] =>
  scores.bins.map((bin) => ({ ...bin, label: String(bin.from) }));

export interface HeatCell { day: number; hour: number; count: number; risky: number }

/** Monday first, as the heatmap draws it; any missing cell is filled with zeros. */
export function cellsFromHeatmap(heatmap: StatsHeatmap): HeatCell[] {
  const cells: HeatCell[] = [];
  for (let day = 0; day < 7; day += 1) for (let hour = 0; hour < 24; hour += 1) cells.push({ day, hour, count: 0, risky: 0 });
  for (const cell of heatmap.cells) {
    const target = cells[(cell.weekday - 1) * 24 + cell.hour];
    if (target) { target.count = cell.count; target.risky = cell.flagged; }
  }
  return cells;
}

export interface RuleHits { id: string; name: string; kind: string; hits: number; points: number }

export const hitsFromRuleStats = (stats: RuleStats): RuleHits[] =>
  stats.items.map((r) => ({ id: r.rule_id, name: r.name, kind: r.kind, hits: r.hits, points: r.points }));

/** Rule hits of one account, from its own evaluations (the account profile still reads them one by one). */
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

/* ── Tiles as tabs: one measure over time, against the same stretch just before ── */

export type Metric = 'total' | 'review' | 'declined';

export interface ComparePoint { key: string; label: string; now: number; before: number | null }

/**
 * The chosen measure per bucket, with the previous window laid under it bucket by
 * bucket. The windows have the same length, so buckets pair up from the end.
 */
export function compareSeries(current: Bucket[], previous: Bucket[] | undefined, metric: Metric): ComparePoint[] {
  const shift = previous ? previous.length - current.length : 0;
  return current.map((bucket, i) => {
    const earlier = previous?.[i + shift];
    return { key: bucket.key, label: bucket.label, now: bucket[metric], before: earlier ? earlier[metric] : null };
  });
}

/* ── Review funnel ── */

export interface FunnelStep { label: string; count: number; share: number }

/**
 * From all operations to the refused ones. "Suspicious" is a score at or above
 * the review threshold (score bins are whole tens, as are the thresholds).
 */
export function funnelFrom(summary: StatsSummary, bins: ScoreBin[], reviewAt: number): FunnelStep[] {
  const s = summary.current.by_status;
  const total = summary.current.total;
  const suspicious = bins.filter((bin) => bin.from >= reviewAt).reduce((sum, bin) => sum + bin.count, 0);
  const share = (n: number) => (total ? n / total : 0);
  return [
    { label: 'Операций', count: total, share: 1 },
    { label: `Балл риска от ${reviewAt}`, count: suspicious, share: share(suspicious) },
    { label: 'Ждут решения аналитика', count: s.review + s.pending, share: share(s.review + s.pending) },
    { label: 'Отклонено', count: s.declined, share: share(s.declined) },
  ];
}

/* ── Heatmap totals ── */

export interface HeatTotals { total: number; risky: number; peakHour: number | null; busiestDay: number | null }

export function heatTotals(cells: HeatCell[]): HeatTotals {
  const byHour = new Array<number>(24).fill(0);
  const byDay = new Array<number>(7).fill(0);
  let total = 0;
  let risky = 0;
  for (const cell of cells) {
    byHour[cell.hour] += cell.count;
    byDay[cell.day] += cell.count;
    total += cell.count;
    risky += cell.risky;
  }
  const top = (values: number[]) => (total ? values.indexOf(Math.max(...values)) : null);
  return { total, risky, peakHour: top(byHour), busiestDay: top(byDay) };
}

/* ── Live feed ── */

export type LiveTone = 'approve' | 'review' | 'decline' | 'neutral';
export interface LiveEvent { id: string; at: number; accountId: string; text: string; tone: LiveTone; amount: Transaction['amount'] }

const automatic = (by: string | undefined) => by === undefined || by === 'system' || by === 'scoring';

/** What happened to an operation last, in a few words. */
export function describe(t: Transaction): { text: string; tone: LiveTone } {
  switch (t.status) {
    case 'review': return { text: 'ушла на проверку', tone: 'review' };
    case 'pending': return { text: 'ждёт оценки', tone: 'neutral' };
    case 'approved': return automatic(t.decided_by) ? { text: 'одобрена автоматически', tone: 'approve' } : { text: 'одобрена аналитиком', tone: 'approve' };
    case 'declined':
      if (t.decided_by === 'scoring') return { text: 'отклонена скорингом', tone: 'decline' };
      if (automatic(t.decided_by)) return { text: 'отклонена системой', tone: 'decline' };
      return { text: 'отклонена аналитиком', tone: 'decline' };
  }
}

/** The latest changes, newest first: an operation appears when it arrives and again when it is decided. */
export function liveEvents(items: Transaction[], limit = 6): LiveEvent[] {
  return [...items]
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
    .slice(0, limit)
    .map((t) => ({ id: t.id, at: Date.parse(t.updated_at), accountId: t.account_id, amount: t.amount, ...describe(t) }));
}
