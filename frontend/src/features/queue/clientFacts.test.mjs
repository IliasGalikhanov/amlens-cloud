import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientFacts, historyAround, stackFrom, timesText } from './clientFacts.ts';

let n = 0;
const t = (over) => ({
  id: `t${n += 1}`, account_id: 'a', kind: 'purchase', merchant_name: 'Magnum', status: 'approved', decided_by: 'scoring',
  created_at: '2026-12-01T10:00:00Z', amount: { amount: '1000.00', currency: 'KZT' }, ...over,
});
const current = t({ status: 'review', created_at: '2026-12-05T10:00:00Z', merchant_name: 'Olimp Bet', amount: { amount: '3200.00', currency: 'KZT' } });

test("the usual amount is the middle one of the client's other approved ones", () => {
  const facts = clientFacts(current, [
    current, t({}), t({ amount: { amount: '500.00', currency: 'KZT' } }), t({ amount: { amount: '90000.00', currency: 'KZT' } }),
    t({ amount: { amount: '7.00', currency: 'USD' } }),
    t({ status: 'declined', amount: { amount: '999999.00', currency: 'KZT' } }),
    t({ created_at: '2026-12-06T10:00:00Z', amount: { amount: '800.00', currency: 'KZT' } }), t({ account_id: 'b' }),
  ]);
  assert.equal(facts.usual, '800.00');
  assert.equal(facts.times, 4);
  assert.equal(facts.sameTarget, 0);
});

test('a short history gives no usual amount', () => {
  const facts = clientFacts(current, [current, t({}), t({})]);
  assert.deepEqual([facts.usual, facts.times], [null, null]);
});

test('other payments to the same place and decisions of people', () => {
  const facts = clientFacts(current, [
    t({ merchant_name: 'Olimp Bet', decided_by: 'user-1' }), t({ merchant_name: 'Olimp Bet', status: 'declined', decided_by: 'user-1' }),
    t({ status: 'declined', decided_by: 'system' }),
  ]);
  assert.deepEqual([facts.sameTarget, facts.approvedByPeople, facts.declinedByPeople], [1, 1, 1]);
});

test('the comparison reads as Russian', () => {
  assert.deepEqual([0.5, 1, 1.5, 3, 5, 5.04, 21.3, 12].map(timesText), [
    'меньше обычной', 'обычная для клиента', 'в 1,5 раза больше обычной', 'в 3 раза больше обычной',
    'в 5 раз больше обычной', 'в 5 раз больше обычной', 'в 21 раз больше обычной', 'в 12 раз больше обычной',
  ]);
});

test('the stack starts at the chosen operation and goes round', () => {
  const items = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  assert.deepEqual(stackFrom(items, 'c', 3).map((x) => x.id), ['c', 'd', 'a']);
  assert.deepEqual(stackFrom(items, undefined, 9).map((x) => x.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(stackFrom([], 'a', 3), []);
});

test('the history always holds the operation, near the middle when there is room', () => {
  const own = Array.from({ length: 10 }, (_, i) => t({ created_at: `2026-12-0${i}T10:00:00Z`.replace('-00T', '-10T') }))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const all = [...own].reverse().concat(t({ account_id: 'b' }));
  assert.deepEqual(historyAround(own[0], all, 4), own.slice(0, 4));
  assert.deepEqual(historyAround(own[5], all, 4), own.slice(3, 7));
  assert.deepEqual(historyAround(own[9], all, 4), own.slice(6));
  assert.deepEqual(historyAround(own[2], all, 30), own);
});
