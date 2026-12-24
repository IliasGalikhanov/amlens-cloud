import test from 'node:test';
import assert from 'node:assert/strict';
import { aloneDecision, buildFlow, chooseOperations, gateName, isPicked, MAX_CALM, scoreAt, sortRules } from './flow.ts';

const rule = (id, kind, score, enabled = true) => ({ id, name: `Rule ${id}`, kind, score, enabled, params: {} });
const rules = [rule('night', 'night_time', 15), rule('sum', 'amount_above', 40), rule('shop', 'merchant_keywords', 60)];
const op = (id, risk_score, day = '08') => ({ id, risk_score, created_at: `2026-12-${day}T10:00:00Z` });
const seen = (id, score, decision, ...hits) => ({
  transaction_id: id, score, decision, hits: hits.map(([rule_id, points]) => ({ rule_id, rule_name: `Old ${rule_id}`, score: points })),
});

test('an operation rises at every gate that fired and stops at the final score', () => {
  const flow = buildFlow(chooseOperations([op('a', 100)]), [seen('a', 100, 'decline', ['sum', 50], ['shop', 60])], rules);
  assert.deepEqual(flow.gates.map((g) => g.id), ['shop', 'sum', 'night']);
  assert.deepEqual(flow.flights[0].rises, [{ gate: 0, to: 60 }, { gate: 1, to: 100 }]);
  assert.deepEqual(flow.gates.map((g) => g.hits), [1, 1, 0]);
});

test('operations with the same rules share a route, the riskiest route goes first', () => {
  const flow = buildFlow(chooseOperations([op('a', 40), op('b', 100), op('c', 40), op('d', 0)]), [
    seen('a', 40, 'review', ['sum', 40]), seen('b', 100, 'decline', ['shop', 60], ['sum', 40]), seen('c', 40, 'review', ['sum', 40]),
  ], rules);
  assert.deepEqual(flow.routes.map((r) => [r.score, r.flights.length]), [[100, 1], [40, 2]]);
  assert.deepEqual(flow.outcomes, { approve: 1, review: 2, decline: 1 });
});

test('a rule deleted after it fired still has a gate', () => {
  const flow = buildFlow(chooseOperations([op('a', 30)]), [seen('a', 30, 'approve', ['lost', 30])], rules);
  assert.deepEqual(flow.gates.at(-1), { id: 'lost', name: 'Old lost', score: 30, state: 'gone', hits: 1 });
});

test('operations that never came to the rules are left out, the newest ones are kept', () => {
  const many = Array.from({ length: MAX_CALM + 5 }, (_, i) => op(`n${i}`, 0, '07'));
  const chosen = chooseOperations([...many, op('new', 0), op('unscored', undefined)]);
  assert.equal(chosen.calm.length, MAX_CALM);
  assert.equal(chosen.calm[0].id, 'new');
  assert.equal(chosen.hidden, 6);
});

test('a flagged operation without an explanation is not drawn', () => {
  assert.equal(buildFlow(chooseOperations([op('a', 60)]), [], rules).flights.length, 0);
});

test('the height changes only behind a gate that fired', () => {
  const rises = [{ gate: 1, to: 60 }, { gate: 2, to: 100 }];
  assert.equal(scoreAt(rises, 0.9), 0);
  assert.equal(Math.round(scoreAt(rises, 1.15)), 30);
  assert.equal(scoreAt(rises, 1.5), 60);
  assert.equal(scoreAt(rises, 5), 100);
  assert.equal(scoreAt([], 5), 0);
});

test('a pick keeps the flights of the rule or of the route', () => {
  const flow = buildFlow(chooseOperations([op('a', 40), op('d', 0)]), [seen('a', 40, 'review', ['sum', 40])], rules);
  const kept = (pick) => flow.flights.filter((f) => isPicked(f, flow.gates, pick)).map((f) => f.id);
  assert.deepEqual(kept(null), ['a', 'd']);
  assert.deepEqual(kept({ gate: 'sum' }), ['a']);
  assert.deepEqual(kept({ gate: 'shop' }), []);
  assert.deepEqual(kept({ route: flow.routes[0].key }), ['a']);
});

test('rules of one kind are told apart by their own names, switched off ones go last', () => {
  const twins = [rule('x', 'velocity', 10), rule('y', 'velocity', 90, false)];
  assert.equal(gateName(twins[0], twins), 'Rule x');
  assert.equal(gateName(rules[0], rules), 'Ночь');
  assert.deepEqual(sortRules(twins).map((r) => r.id), ['x', 'y']);
});

test('what one rule leads to alone', () => {
  const policy = { review_at: 40, decline_at: 80 };
  assert.deepEqual([15, 40, 80].map((s) => aloneDecision(s, policy)), ['approve', 'review', 'decline']);
});
