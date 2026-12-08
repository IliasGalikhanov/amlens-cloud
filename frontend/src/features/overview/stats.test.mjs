import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  binsFromScores, bucketsFromActivity, cellsFromHeatmap, hitsFromRuleStats, kpisFromSummary, outcomesFromSummary, ruleHits, windowFor,
} from './stats.ts';

const totals = (approved, review, declined, pending = 0, atRisk = []) => ({
  total: approved + review + declined + pending, by_status: { approved, review, declined, pending }, at_risk: atRisk,
});

test('summary becomes the tiles: shares, previous window, oldest wait, tenge at risk', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const k = kpisFromSummary({
    from: '', to: '',
    current: totals(6, 1, 2, 1, [{ amount: '7.00', currency: 'USD' }, { amount: '1430000.00', currency: 'KZT' }]),
    previous: totals(1, 0, 1),
    waiting: { count: 31, oldest_created_at: '2026-12-08T10:00:00Z' },
  }, now);
  assert.deepEqual(k, { total: 10, totalBefore: 2, waiting: 31, oldestWaitingMinutes: 120, declinedShare: 0.2, declinedShareBefore: 0.5, atRisk: '1430000.00' });
  assert.equal(kpisFromSummary({ from: '', to: '', current: totals(0, 0, 0), previous: totals(0, 0, 0), waiting: { count: 0 } }, now).atRisk, '0.00');
  assert.deepEqual(outcomesFromSummary({ current: totals(6, 1, 2, 1) }), { approved: 6, review: 2, declined: 2 });
});

test('activity buckets are labelled in bank time; pending counts as waiting', () => {
  const buckets = bucketsFromActivity({ bucket: 'hour', time_zone: 'Asia/Almaty', items: [
    { start: '2026-12-08T14:00:00+05:00', total: 3, by_status: { approved: 1, review: 1, declined: 0, pending: 1 } },
  ] });
  assert.deepEqual(buckets[0], { key: '2026-12-08T14:00:00+05:00', label: '14:00', approved: 1, review: 2, declined: 0, total: 3 });
  const days = bucketsFromActivity({ bucket: 'day', time_zone: 'Asia/Almaty', items: [
    { start: '2026-12-07T00:00:00+05:00', total: 0, by_status: { approved: 0, review: 0, declined: 0, pending: 0 } },
  ] });
  assert.equal(days[0].label, '7 дек.');
});

test('score bins, heatmap cells Monday first, rule hits', () => {
  assert.deepEqual(binsFromScores({ bins: [{ from: 40, to: 49, count: 3 }], unscored: 1 }), [{ from: 40, to: 49, count: 3, label: '40' }]);
  const cells = cellsFromHeatmap({ time_zone: 'Asia/Almaty', cells: [{ weekday: 1, hour: 8, count: 5, flagged: 2 }, { weekday: 7, hour: 23, count: 1, flagged: 1 }] });
  assert.equal(cells.length, 168);
  assert.deepEqual(cells[8], { day: 0, hour: 8, count: 5, risky: 2 });
  assert.deepEqual(cells[167], { day: 6, hour: 23, count: 1, risky: 1 });
  assert.deepEqual(hitsFromRuleStats({ evaluations: 9, items: [{ rule_id: 'r', name: 'Казино', kind: 'merchant_keywords', enabled: true, hits: 4, points: 240, by_decision: { approve: 0, review: 4, decline: 0 } }] }),
    [{ id: 'r', name: 'Казино', kind: 'merchant_keywords', hits: 4, points: 240 }]);
  const hit = (rule_id, rule_name, score) => ({ rule_id, rule_name, kind: 'velocity', score, detail: '' });
  assert.deepEqual(ruleHits([{ hits: [hit('r1', 'A', 60), hit('r2', 'B', 15)] }, { hits: [hit('r1', 'A', 60)] }]).map((r) => [r.name, r.hits]), [['A', 2], ['B', 1]]);
});

test('the window ends now and is as long as the range', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const w = windowFor('week', now);
  assert.equal(w.to.toISOString(), '2026-12-08T12:00:00.000Z');
  assert.equal(w.from.toISOString(), '2026-12-01T12:00:00.000Z');
});
