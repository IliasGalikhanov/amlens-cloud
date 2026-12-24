import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTransferGraph } from '../transferGraph.ts';
import { buildTowers, makeTour, selectedGroup, verdictOf } from './tour.ts';

let n = 0;
const send = (from, to, amount, minute, status = 'approved') => ({
  id: `t${(n += 1)}`, account_id: from, counterparty_account_id: to, kind: 'transfer', status,
  created_at: new Date(Date.UTC(2026, 11, 8, 10, minute)).toISOString(), amount: { amount, currency: 'KZT' },
});
const tourOf = (transfers) => {
  const graph = buildTransferGraph(transfers);
  return makeTour(graph.rings[0], new Map(graph.edges.map((e) => [e.id, e])));
};
const path = (tour) => [tour.steps[0].from, ...tour.steps.map((s) => s.to)].join('');

test('a tour starts with whoever sent first, not with the smallest id', () => {
  const tour = tourOf([send('C', 'A', '300', 1), send('A', 'B', '295', 2), send('B', 'C', '290', 3, 'review')]);
  assert.equal(path(tour), 'CABC');
  assert.equal(tour.inOrder, true);
  assert.deepEqual(tour.steps.map((s) => s.amount), ['300', '295', '290']);
  assert.deepEqual(verdictOf(tour), { kind: 'waiting', count: 1, back: true });
});

test('transfers of one moment start with the largest sum', () => {
  assert.equal(path(tourOf([send('A', 'B', '95', 5), send('B', 'C', '90', 5), send('C', 'A', '100', 5)])), 'CABC');
});

test('declined transfers are used only when the loop cannot do without them', () => {
  const tour = tourOf([send('A', 'B', '10', 1, 'declined'), send('A', 'B', '20', 2), send('B', 'A', '19', 9)]);
  assert.deepEqual(tour.steps.map((s) => s.amount), ['20', '19']);
  assert.deepEqual(verdictOf(tour), { kind: 'returned' });

  const broken = tourOf([send('A', 'B', '10', 1), send('B', 'C', '10', 2, 'declined'), send('C', 'A', '10', 3, 'declined')]);
  assert.deepEqual(verdictOf(broken), { kind: 'stopped', step: 2, count: 2 });
});

test('a loop whose transfers do not follow each other shows sums and claims nothing', () => {
  // B paid C before A paid B, and C paid A before that: read from any account it goes back in time.
  const tour = tourOf([send('A', 'B', '10', 9), send('A', 'B', '5', 8), send('B', 'C', '7', 5), send('C', 'A', '6', 1)]);
  // C→A (1), A→B (8), B→C (5) is broken at the last step.
  assert.equal(tour.inOrder, false);
  assert.equal(path(tour), 'CABC');
  assert.deepEqual(tour.steps.map((s) => s.amount), ['6.00', '15.00', '7.00']);
  assert.deepEqual(verdictOf(tour), { kind: 'mixed' });
});

test('a tower shows the loop that has to do with the selection', () => {
  const graph = buildTransferGraph([
    send('A', 'B', '100', 1), send('B', 'C', '99', 2), send('C', 'A', '98', 3),
    send('A', 'D', '5', 4), send('D', 'A', '5', 5),
    send('X', 'Y', '1', 1), send('Y', 'X', '1', 2), send('P', 'Q', '1', 1),
  ]);
  const [first, second] = buildTowers(graph, null);
  assert.equal(path(first.tour), 'ABCA', 'the longest loop by default');
  assert.deepEqual(first.others, ['D']);
  assert.equal(first.links.length, 5);
  assert.equal(path(second.tour), 'XYX');
  assert.equal(path(buildTowers(graph, { type: 'account', id: 'D' })[0].tour), 'ADA');
  assert.equal(path(buildTowers(graph, { type: 'edge', id: 'D>A' })[0].tour), 'ADA');
  assert.equal(selectedGroup(graph, { type: 'account', id: 'P' }), null);
});

test('a picked group outside the limit still gets a tower', () => {
  const graph = buildTransferGraph([
    send('A', 'B', '100', 1), send('B', 'A', '100', 2), send('X', 'Y', '1', 1), send('Y', 'X', '1', 2),
  ]);
  assert.deepEqual(buildTowers(graph, null, 1).map((t) => t.group.index), [1]);
  assert.deepEqual(buildTowers(graph, { type: 'group', index: 2 }, 1).map((t) => t.group.index), [2]);
});
