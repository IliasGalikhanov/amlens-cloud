import { test } from 'node:test';
import assert from 'node:assert/strict';
import { counterparties, profileSummary, riskPoints } from './profileStats.ts';

let n = 0;
const t = (over) => ({
  id: `t${(n += 1)}`, account_id: 'A', kind: 'purchase', status: 'approved', created_at: '2026-12-07T10:00:00Z',
  amount: { amount: '100.00', currency: 'KZT' }, ...over,
});

test('risk points are the scored operations in time order', () => {
  const points = riskPoints([
    t({ risk_score: 60, created_at: '2026-12-07T12:00:00Z', status: 'review' }),
    t({ risk_score: 0, created_at: '2026-12-07T09:00:00Z' }),
    t({ status: 'declined' }),
  ]);
  assert.deepEqual(points.map((p) => [p.score, p.status]), [[0, 'approved'], [60, 'review']]);
});

test('counterparties: sent and received per account, biggest first', () => {
  const items = [
    t({ kind: 'transfer', counterparty_account_id: 'B', amount: { amount: '300.00', currency: 'KZT' } }),
    t({ kind: 'transfer', counterparty_account_id: 'B', amount: { amount: '200.00', currency: 'KZT' } }),
    t({ kind: 'transfer', account_id: 'B', counterparty_account_id: 'A', amount: { amount: '450.00', currency: 'KZT' } }),
    t({ kind: 'transfer', account_id: 'C', counterparty_account_id: 'A', amount: { amount: '10.00', currency: 'KZT' } }),
    t({ kind: 'transfer', account_id: 'C', counterparty_account_id: 'D', amount: { amount: '999.00', currency: 'KZT' } }),
  ];
  assert.deepEqual(counterparties('A', items), [
    { id: 'B', sent: 500, received: 450, sentCount: 2, receivedCount: 1 },
    { id: 'C', sent: 0, received: 10, sentCount: 0, receivedCount: 1 },
  ]);
});

test('summary: average score, share sent to review or declined, turnover without declined', () => {
  const s = profileSummary([
    t({ risk_score: 0 }), t({ risk_score: 60, status: 'review', amount: { amount: '50.50', currency: 'KZT' } }),
    t({ risk_score: 100, status: 'declined', amount: { amount: '999.00', currency: 'KZT' } }), t({}),
  ]);
  assert.deepEqual(s, { total: 4, averageScore: 53, flaggedShare: 0.5, turnover: '250.50' });
  assert.equal(profileSummary([]).averageScore, null);
});
