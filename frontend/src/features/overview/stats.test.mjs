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

test('the previous window lies under the current one bucket by bucket, from the end', async () => {
  const { compareSeries } = await import('./stats.ts');
  const b = (key, total, declined = 0) => ({ key, label: key, total, review: 0, declined, approved: total - declined });
  const now = [b('a', 5, 1), b('b', 7, 2)];
  assert.deepEqual(compareSeries(now, [b('x', 1), b('y', 2), b('z', 3, 1)], 'declined').map((p) => [p.now, p.before]), [[1, 0], [2, 1]]);
  assert.deepEqual(compareSeries(now, undefined, 'total').map((p) => p.before), [null, null]);
});

test('funnel: suspicious from score bins at or above the threshold, shares of all operations', async () => {
  const { funnelFrom } = await import('./stats.ts');
  const steps = funnelFrom(
    { from: '', to: '', current: totals(5, 2, 2, 1), previous: totals(0, 0, 0), waiting: { count: 3 } },
    [{ from: 0, to: 10, count: 4 }, { from: 30, to: 40, count: 2 }, { from: 40, to: 50, count: 3 }, { from: 80, to: 90, count: 1 }],
    40,
  );
  assert.deepEqual(steps.map((s) => [s.count, s.share]), [[10, 1], [4, 0.4], [3, 0.3], [2, 0.2]]);
});

test('heatmap totals find the peak hour and the busiest weekday', async () => {
  const { heatTotals } = await import('./stats.ts');
  const cells = [{ day: 0, hour: 9, count: 2, risky: 1 }, { day: 4, hour: 21, count: 5, risky: 0 }, { day: 4, hour: 9, count: 1, risky: 1 }];
  assert.deepEqual(heatTotals(cells), { total: 8, risky: 2, peakHour: 21, busiestDay: 4 });
  assert.deepEqual(heatTotals([]), { total: 0, risky: 0, peakHour: null, busiestDay: null });
});

test('live feed: newest change first, worded by status and who decided', async () => {
  const { liveEvents } = await import('./stats.ts');
  const t = (id, status, updated, decided_by) => ({ id, account_id: 'acc', amount: { amount: '1.00', currency: 'KZT' }, status, updated_at: updated, decided_by });
  const events = liveEvents([
    t('1', 'approved', '2026-12-08T10:00:00Z', 'scoring'),
    t('2', 'declined', '2026-12-08T12:00:00Z', 'user-7'),
    t('3', 'review', '2026-12-08T11:00:00Z', 'scoring'),
  ], 2);
  assert.deepEqual(events.map((e) => [e.id, e.text, e.tone]), [['2', 'отклонена аналитиком', 'decline'], ['3', 'ушла на проверку', 'review']]);
});
