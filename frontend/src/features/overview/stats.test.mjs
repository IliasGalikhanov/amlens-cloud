import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activity, kpis, outcomes, ruleHits, scoreHistogram, scoredWithHits } from './stats.ts';

const now = Date.parse('2026-12-08T09:30:00Z'); // 14:30 in Almaty
const hoursAgo = (h) => new Date(now - h * 3_600_000).toISOString();
let n = 0;
const t = (status, h, amount = '100.00', risk_score, currency = 'KZT') => ({
  id: `t${(n += 1)}`, account_id: 'a', kind: 'purchase', status, created_at: hoursAgo(h),
  amount: { amount, currency }, risk_score,
});

const items = [
  t('approved', 1, '100.00', 0), t('approved', 2, '100.00', 15), t('review', 3, '650000.00', 40),
  t('declined', 5, '780000.00', 100), t('declined', 30, '1.00', 90), t('approved', 30, '1.00', 0),
  t('review', 50, '20.00', 60, 'USD'),
];

test('headline numbers compare the range with the one before', () => {
  const k = kpis(items, 'day', now);
  assert.equal(k.total, 4);
  assert.equal(k.totalBefore, 2);
  assert.equal(k.waiting, 2, 'all operations in review, whatever their age');
  assert.equal(k.oldestWaitingMinutes, 50 * 60);
  assert.equal(k.declinedShare, 0.25);
  assert.equal(k.declinedShareBefore, 0.5);
  assert.equal(k.atRisk, '1430000.00', 'review and declined in tenge only');
});

test('activity is bucketed by bank hour and split by outcome', () => {
  const buckets = activity(items, 'day', now);
  assert.equal(buckets.length, 24);
  assert.equal(buckets.at(-1).label, '14:00');
  assert.equal(buckets.at(-2).approved, 1, '13:xx');
  assert.equal(buckets.at(-6).declined, 1, '09:xx');
  assert.equal(buckets.reduce((s, b) => s + b.total, 0), 4);
  const week = activity(items, 'week', now);
  assert.equal(week.length, 7);
  assert.equal(week.reduce((s, b) => s + b.total, 0), 7);
});

test('scores fall into bins of ten, 100 in the last one', () => {
  const bins = scoreHistogram([...items, t('approved', 1, '1.00', undefined)]);
  assert.equal(bins.length, 10);
  assert.equal(bins[0].count, 2);
  assert.equal(bins[1].count, 1);
  assert.equal(bins[4].count, 1);
  assert.equal(bins[9].count, 2, '90 and 100');
});

test('outcomes, rule hits and the operations worth explaining', () => {
  assert.deepEqual(outcomes(items), { approved: 3, review: 2, declined: 2 });
  const hit = (rule_id, rule_name, score) => ({ rule_id, rule_name, kind: 'velocity', score, detail: '' });
  assert.deepEqual(ruleHits([
    { hits: [hit('r1', 'Казино', 60), hit('r2', 'Ночь', 15)] },
    { hits: [hit('r1', 'Казино', 60)] },
  ]).map((r) => [r.name, r.hits, r.points]), [['Казино', 2, 120], ['Ночь', 1, 15]]);
  assert.deepEqual(scoredWithHits(items, 3).map((x) => x.risk_score), [15, 40, 100]);
});

test('heatmap: Monday first, bank hours, risky operations counted apart', async () => {
  const { heatmap } = await import('./stats.ts');
  // 2026-12-07 is a Monday. 03:30 UTC = 08:30 in Almaty.
  const at = (iso, status) => ({ id: iso + status, status, created_at: iso, amount: { amount: '1', currency: 'KZT' } });
  const cells = heatmap([at('2026-12-07T03:30:00Z', 'approved'), at('2026-12-07T03:59:00Z', 'declined'), at('2026-12-13T18:00:00Z', 'review')]);
  assert.equal(cells.length, 168);
  assert.deepEqual(cells[0 * 24 + 8], { day: 0, hour: 8, count: 2, risky: 1 });
  assert.deepEqual(cells[6 * 24 + 23], { day: 6, hour: 23, count: 1, risky: 1 }, 'Sunday 23:00 local');
});
