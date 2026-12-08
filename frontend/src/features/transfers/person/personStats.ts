import type { Transaction, TransactionStatus } from '../../../shared/api/types.ts';
import { BANK_TIME_ZONE } from '../../../shared/lib/format.ts';
import { subtractAmounts, sumAmounts } from '../../../shared/lib/money.ts';
import type { TransferGraph } from '../transferGraph.ts';

/** What one person did in the period, from the transfer graph. Pure, so it can be tested. */

const severity: Record<TransactionStatus, number> = { approved: 0, pending: 1, review: 2, declined: 3 };

export interface PersonSummary { sent: string; received: string; net: string; currency: string; counterparties: number }

export function personSummary(graph: TransferGraph, id: string): PersonSummary {
  const out = graph.edges.filter((e) => e.source === id);
  const incoming = graph.edges.filter((e) => e.target === id);
  const sent = sumAmounts(out.map((e) => e.total));
  const received = sumAmounts(incoming.map((e) => e.total));
  const others = new Set([...out.map((e) => e.target), ...incoming.map((e) => e.source)]);
  return {
    sent, received, net: subtractAmounts(received, sent),
    currency: out[0]?.currency ?? incoming[0]?.currency ?? '',
    counterparties: others.size,
  };
}

export interface PersonCounterparty {
  id: string;
  sent: number;
  received: number;
  sentCount: number;
  receivedCount: number;
  status: TransactionStatus;
  outEdge?: string;
  inEdge?: string;
}

/** Everyone the person sent to or got from, both directions on one row, biggest flow first. */
export function personCounterparties(graph: TransferGraph, id: string): PersonCounterparty[] {
  const byId = new Map<string, PersonCounterparty>();
  const row = (other: string) => {
    let r = byId.get(other);
    if (!r) { r = { id: other, sent: 0, received: 0, sentCount: 0, receivedCount: 0, status: 'approved' }; byId.set(other, r); }
    return r;
  };
  for (const e of graph.edges) {
    if (e.source !== id && e.target !== id) continue;
    const outgoing = e.source === id;
    const r = row(outgoing ? e.target : e.source);
    if (outgoing) { r.sent += Number(e.total); r.sentCount += e.count; r.outEdge = e.id; }
    else { r.received += Number(e.total); r.receivedCount += e.count; r.inEdge = e.id; }
    if (severity[e.status] > severity[r.status]) r.status = e.status;
  }
  return [...byId.values()].sort((a, b) => b.sent + b.received - (a.sent + a.received));
}

export interface FlowBucket { key: string; label: string; sent: number; received: number }

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: BANK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, day: 'numeric', month: 'short' });
const hourKey = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, hour: '2-digit', hour12: false });

/** Money out and in per bank day (or per hour for a single day), oldest first, empty steps included. */
export function personFlows(transfers: Transaction[], id: string, now: number, steps: number, hourly: boolean): FlowBucket[] {
  const step = hourly ? 3_600_000 : 86_400_000;
  const keyOf = (ms: number) => (hourly ? `${dayKey.format(ms)} ${hourKey.format(ms)}` : dayKey.format(ms));
  const buckets = new Map<string, FlowBucket>();
  for (let i = steps - 1; i >= 0; i -= 1) {
    const at = now - i * step;
    buckets.set(keyOf(at), { key: keyOf(at), label: hourly ? `${hourKey.format(at)}:00` : dayLabel.format(at), sent: 0, received: 0 });
  }
  for (const t of transfers) {
    if (t.kind !== 'transfer') continue;
    const bucket = buckets.get(keyOf(Date.parse(t.created_at)));
    if (!bucket) continue;
    if (t.account_id === id) bucket.sent += Number(t.amount.amount);
    else if (t.counterparty_account_id === id) bucket.received += Number(t.amount.amount);
  }
  return [...buckets.values()];
}

/** The person's latest transfers in either direction, newest first. */
export function recentTransfers(transfers: Transaction[], id: string, limit = 8) {
  return transfers
    .filter((t) => t.kind === 'transfer' && (t.account_id === id || t.counterparty_account_id === id))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, limit);
}

/** Initials for the avatar: "Жанна Ким" → "ЖК". */
export function initials(name: string | undefined) {
  if (!name) return '?';
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join('');
}
