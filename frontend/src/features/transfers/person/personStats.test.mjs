import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTransferGraph, neighbourhood } from '../transferGraph.ts';
import { initials, personCounterparties, personFlows, personSummary, recentTransfers } from './personStats.ts';

let n = 0;
const transfer = (from, to, amount, status = 'approved', created_at = '2026-12-07T10:00:00Z') => ({
  id: `t${(n += 1)}`, account_id: from, counterparty_account_id: to, kind: 'transfer', status, created_at,
  amount: { amount, currency: 'KZT' },
});

const items = [
  transfer('Z', 'A', '300.00', 'approved', '2026-12-06T08:00:00Z'),
  transfer('Z', 'A', '100.00', 'declined', '2026-12-07T08:00:00Z'),
  transfer('A', 'Z', '50.50', 'approved', '2026-12-07T09:00:00Z'),
  transfer('B', 'Z', '20.00'),
  transfer('B', 'C', '5.00'),
  transfer('C', 'D', '5.00'),
];
const graph = buildTransferGraph(items);

test('summary: sent, received, signed net and counterparties', () => {
  assert.deepEqual(personSummary(graph, 'Z'), { sent: '400.00', received: '70.50', net: '-329.50', currency: 'KZT', counterparties: 2 });
});

test('counterparties join both directions on one row with the worst status', () => {
  const rows = personCounterparties(graph, 'Z');
  assert.deepEqual(rows.map((r) => [r.id, r.sent, r.received, r.sentCount, r.receivedCount, r.status]),
    [['A', 400, 50.5, 2, 1, 'declined'], ['B', 0, 20, 0, 1, 'approved']]);
  assert.equal(rows[0].outEdge, 'Z>A');
  assert.equal(rows[0].inEdge, 'A>Z');
});

test('neighbourhood: one hop, two hops without outer-to-outer links', () => {
  const one = neighbourhood(graph, 'Z', 1);
  assert.deepEqual(one.nodes.map((x) => x.id).sort(), ['A', 'B', 'Z']);
  assert.equal(one.edges.length, 3);
  const two = neighbourhood(graph, 'Z', 2);
  assert.deepEqual(two.nodes.map((x) => x.id).sort(), ['A', 'B', 'C', 'Z']);
  assert.ok(two.edges.some((e) => e.id === 'B>C'), 'inner B to outer C stays');
  assert.equal(two.distance.get('C'), 2);
});

test('flows per bank day and the latest transfers', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  const flows = personFlows(items, 'Z', now, 2, false);
  assert.deepEqual(flows.map((f) => [f.sent, f.received]), [[300, 0], [100, 70.5]]);
  assert.deepEqual(recentTransfers(items, 'Z', 2).map((t) => t.amount.amount), ['20.00', '50.50']);
  assert.equal(initials('Жанна Ким'), 'ЖК');
  assert.equal(initials(undefined), '?');
});
