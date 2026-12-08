import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeFor, dailyFlagged, outcomeRows, verdict } from './backtest.ts';

const input = { name: 'Крупная сумма', kind: 'amount_above', params: { min_amount: '300000.00', currency: 'KZT' }, score: 40, enabled: true };

test('an edited rule replaces itself, a new one is added', () => {
  assert.deepEqual(changeFor({ id: 'r1' }, input), { op: 'replace', rule_id: 'r1', rule: input });
  assert.deepEqual(changeFor(null, input), { op: 'add', rule: input });
});

const sim = {
  evaluations: 13,
  before: { approve: 5, review: 7, decline: 1 },
  after: { approve: 2, review: 9, decline: 2 },
  daily: [{ date: '2026-12-07', before: { approve: 5, review: 7, decline: 1 }, after: { approve: 2, review: 9, decline: 2 } }],
};

test('rows, per-day workload and the sentence', () => {
  assert.deepEqual(outcomeRows(sim).map((r) => [r.decision, r.before, r.after, r.delta]), [['approve', 5, 2, -3], ['review', 7, 9, 2], ['decline', 1, 2, 1]]);
  assert.deepEqual(dailyFlagged(sim), [{ date: '2026-12-07', before: 8, after: 11 }]);
  assert.equal(verdict(sim), 'На 3 операции больше ушло бы на проверку или в отказ.');
  assert.equal(verdict({ ...sim, after: { approve: 12, review: 0, decline: 1 } }), 'На 7 операций меньше ушло бы на проверку или в отказ.');
  assert.equal(verdict({ ...sim, after: sim.before }), 'На проверку и в отказ ушло бы столько же операций, сколько и сейчас.');
  assert.match(verdict({ ...sim, evaluations: 0 }), /оценок нет/);
});

test('two replays: the change is measured against the plain replay, not the stored decisions', async () => {
  const { compareReplays } = await import('./backtest.ts');
  const op = (id, after, score) => ({ transaction_id: id, occurred_at: '', amount: { amount: '1', currency: 'KZT' }, score_before: 0, score_after: score, decision_before: 'approve', decision_after: after });
  const baseline = {
    evaluations: 10, before: { approve: 6, review: 3, decline: 1 }, after: { approve: 5, review: 4, decline: 1 },
    transitions: [{ from: 'approve', to: 'review', count: 1 }],
    daily: [{ date: '2026-12-07', before: { approve: 6, review: 3, decline: 1 }, after: { approve: 5, review: 4, decline: 1 } }],
    rules: [], changed: [op('drifted', 'review', 50)], incomplete: { count: 0 },
  };
  const candidate = {
    ...baseline, after: { approve: 3, review: 6, decline: 1 },
    transitions: [{ from: 'approve', to: 'review', count: 3 }],
    daily: [{ date: '2026-12-07', before: baseline.daily[0].before, after: { approve: 3, review: 6, decline: 1 } }],
    changed: [op('drifted', 'review', 50), op('real', 'review', 60)],
  };
  const result = compareReplays(baseline, candidate);
  assert.deepEqual(result.before, baseline.after);
  assert.deepEqual(result.after, candidate.after);
  assert.deepEqual(result.daily[0].before, baseline.daily[0].after);
  assert.deepEqual(result.changed.map((x) => x.transaction_id), ['real']);
  assert.deepEqual(result.transitions, [], 'the plain replay drifted, so moves are not shown');
  assert.equal(result.drift, 1);
  assert.deepEqual(compareReplays({ ...baseline, transitions: [] }, candidate).transitions, candidate.transitions);
});
