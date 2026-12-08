import type { Transaction, TransactionStatus } from '../../../shared/api/types.ts';
import { sumAmounts } from '../../../shared/lib/money.ts';

/** Numbers for one account's risk profile. Pure, so they can be tested. */

export interface RiskPoint { id: string; at: number; score: number; status: TransactionStatus; amount: string; currency: string }

/** Every scored operation of the account as a point in time, oldest first. */
export function riskPoints(items: Transaction[]): RiskPoint[] {
  return items
    .filter((t) => typeof t.risk_score === 'number')
    .map((t) => ({ id: t.id, at: Date.parse(t.created_at), score: t.risk_score!, status: t.status, amount: t.amount.amount, currency: t.amount.currency }))
    .sort((a, b) => a.at - b.at);
}

export interface Counterparty { id: string; sent: number; received: number; sentCount: number; receivedCount: number }

/**
 * Who the account trades money with: what it sent to each account and what it got back.
 * Amounts are numbers for the chart; the account's transfers are all in its own currency.
 */
export function counterparties(accountId: string, items: Transaction[], limit = 6): Counterparty[] {
  const byId = new Map<string, Counterparty>();
  const entry = (id: string) => {
    let c = byId.get(id);
    if (!c) { c = { id, sent: 0, received: 0, sentCount: 0, receivedCount: 0 }; byId.set(id, c); }
    return c;
  };
  for (const t of items) {
    if (t.kind !== 'transfer' || !t.counterparty_account_id) continue;
    if (t.account_id === accountId) {
      const c = entry(t.counterparty_account_id);
      c.sent += Number(t.amount.amount); c.sentCount += 1;
    } else if (t.counterparty_account_id === accountId) {
      const c = entry(t.account_id);
      c.received += Number(t.amount.amount); c.receivedCount += 1;
    }
  }
  return [...byId.values()].sort((a, b) => b.sent + b.received - (a.sent + a.received)).slice(0, limit);
}

export interface ProfileSummary { total: number; averageScore: number | null; flaggedShare: number; turnover: string }

export function profileSummary(items: Transaction[]): ProfileSummary {
  const scored = items.filter((t) => typeof t.risk_score === 'number');
  const flagged = items.filter((t) => t.status === 'review' || t.status === 'declined').length;
  return {
    total: items.length,
    averageScore: scored.length ? Math.round(scored.reduce((sum, t) => sum + t.risk_score!, 0) / scored.length) : null,
    flaggedShare: items.length ? flagged / items.length : 0,
    turnover: sumAmounts(items.filter((t) => t.status !== 'declined').map((t) => t.amount.amount)),
  };
}
