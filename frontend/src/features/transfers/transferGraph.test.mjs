import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTransferGraph, inPeriod, ringsOnly, stronglyConnected } from './transferGraph.ts';

let n = 0;
const transfer = (from, to, amount, status = 'approved', created_at = '2026-12-07T10:00:00Z') => ({
  id: `t${(n += 1)}`, account_id: from, counterparty_account_id: to, kind: 'transfer', status, created_at,
  amount: { amount, currency: 'KZT' },
});

test('strongly connected groups', () => {
  const graph = { a: ['b'], b: ['c'], c: ['a'], d: ['a'], e: [] };
  const groups = stronglyConnected(Object.keys(graph), (id) => graph[id]).map((g) => g.sort().join(''));
  assert.deepEqual(groups.sort(), ['abc', 'd', 'e']);
});

test('a long chain does not overflow the stack', () => {
  const ids = Array.from({ length: 50000 }, (_, i) => `n${i}`);
  const groups = stronglyConnected(ids, (id) => {
    const i = Number(id.slice(1));
    return i + 1 < ids.length ? [`n${i + 1}`] : [];
  });
  assert.equal(groups.length, 50000);
});

test('transfers between the same pair become one edge with their sum and worst status', () => {
  const graph = buildTransferGraph([
    transfer('A', 'B', '100.00'),
    transfer('A', 'B', '50.50', 'review'),
    transfer('B', 'C', '10.00'),
    { ...transfer('A', 'X', '1.00'), kind: 'purchase' },
  ]);
  const ab = graph.edges.find((e) => e.id === 'A>B');
  assert.equal(ab.count, 2);
  assert.equal(ab.total, '150.50');
  assert.equal(ab.status, 'review');
  assert.equal(graph.edges.length, 2, 'purchases are not transfers');
  assert.deepEqual(graph.rings, []);
});

test('a loop becomes a ring with its members, transfers and volume', () => {
  const graph = buildTransferGraph([
    transfer('A', 'B', '300.00'), transfer('B', 'C', '295.00'), transfer('C', 'A', '290.00', 'declined'),
    transfer('C', 'D', '5.00'), transfer('E', 'F', '1.00'),
  ]);
  assert.equal(graph.rings.length, 1);
  assert.deepEqual(graph.rings[0], {
    index: 1, members: ['A', 'B', 'C'], edges: ['A>B', 'B>C', 'C>A'], group: 1, transfers: 3, total: '885.00', currency: 'KZT',
  });
  assert.equal(graph.nodes.find((x) => x.id === 'D').ring, null);
  const only = ringsOnly(graph);
  assert.deepEqual(only.nodes.map((x) => x.id).sort(), ['A', 'B', 'C']);
  assert.equal(only.edges.length, 3);
});

test('period keeps only recent transfers', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const items = [transfer('A', 'B', '1', 'approved', '2026-12-08T11:00:00Z'), transfer('A', 'B', '1', 'approved', '2026-11-30T11:00:00Z')];
  assert.equal(inPeriod(items, 'day', now).length, 1);
  assert.equal(inPeriod(items, 'month', now).length, 2);
  assert.equal(inPeriod(items, 'all', now).length, 2);
});

test('layout puts ring accounts on a circle in the order money moves', async () => {
  const { layoutTransfers, flowOrder } = await import('./transferLayout.ts');
  const out = new Map([['A', ['B']], ['B', ['C']], ['C', ['A']]]);
  assert.deepEqual(flowOrder(['C', 'A', 'B'], out), ['A', 'B', 'C']);

  const graph = buildTransferGraph([
    transfer('A', 'B', '1'), transfer('B', 'C', '1'), transfer('C', 'A', '1'), transfer('X', 'Y', '1'),
  ]);
  const positions = layoutTransfers(graph);
  assert.equal(positions.size, 5);
  const centre = ['A', 'B', 'C'].map((id) => positions.get(id)).reduce((c, p) => ({ x: c.x + p.x / 3, y: c.y + p.y / 3 }), { x: 0, y: 0 });
  const radii = ['A', 'B', 'C'].map((id) => Math.hypot(positions.get(id).x - centre.x, positions.get(id).y - centre.y));
  assert.ok(Math.max(...radii) - Math.min(...radii) < 2, 'ring members are equally far from the centre');
  assert.deepEqual(layoutTransfers(graph), positions, 'same graph, same picture');
});

test('rings are short loops like transfer_cycle sees them, an account can be in several', () => {
  const graph = buildTransferGraph([
    transfer('A', 'B', '10'), transfer('B', 'A', '20'),                       // 2-step loop
    transfer('B', 'C', '5'), transfer('C', 'D', '5'), transfer('D', 'E', '5'), transfer('E', 'B', '5'), // 4 steps
    transfer('C', 'X', '1'), transfer('X', 'Y', '1'), transfer('Y', 'Z', '1'), transfer('Z', 'W', '1'), transfer('W', 'C', '1'), // 5 steps
  ]);
  assert.deepEqual(graph.rings.map((r) => r.members.join('')), ['AB', 'BCDE'], 'the 5-step loop is longer than 4');
  assert.deepEqual(graph.nodes.find((n) => n.id === 'B').rings, [1, 2]);
  assert.equal(buildTransferGraph(graph.edges.flatMap((e) => e.transactions), 5).rings.length, 3);
});

test('accounts trading with a ring sit just outside it, apart from everyone', async () => {
  const { layoutTransfers } = await import('./transferLayout.ts');
  const graph = buildTransferGraph([
    transfer('A', 'B', '1'), transfer('B', 'C', '1'), transfer('C', 'A', '1'),
    transfer('X', 'A', '1'), transfer('Y', 'A', '1'), transfer('P', 'Q', '1'),
  ]);
  const at = layoutTransfers(graph);
  assert.equal(at.size, 7);
  const centre = ['A', 'B', 'C'].map((id) => at.get(id)).reduce((c, p) => ({ x: c.x + p.x / 3, y: c.y + p.y / 3 }), { x: 0, y: 0 });
  const ringRadius = Math.hypot(at.get('A').x - centre.x, at.get('A').y - centre.y);
  for (const id of ['X', 'Y']) {
    assert.ok(Math.hypot(at.get(id).x - centre.x, at.get(id).y - centre.y) > ringRadius, `${id} outside the ring`);
    assert.ok(Math.hypot(at.get(id).x - at.get('A').x, at.get(id).y - at.get('A').y) < 200, `${id} near A`);
  }
  const points = [...at.values()];
  for (let i = 0; i < points.length; i += 1) for (let j = i + 1; j < points.length; j += 1) {
    assert.ok(Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) >= 60, 'no two accounts on top of each other');
  }
});

test('overlapping loops form one group named after the account that moved the most', async () => {
  const { loopPath, loopTitle } = await import('./loopNames.ts');
  const graph = buildTransferGraph([
    transfer('A', 'B', '500'), transfer('B', 'A', '500'),                   // A ⇄ B
    transfer('B', 'C', '10'), transfer('C', 'B', '10'),                     // B ⇄ C, shares B
    transfer('X', 'Y', '1'), transfer('Y', 'Z', '1'), transfer('Z', 'X', '1'), // separate circle
  ]);
  assert.equal(graph.groups.length, 2);
  assert.deepEqual(graph.groups[0].loops.length, 2);
  assert.equal(graph.groups[0].hub, 'B', 'B moved 1020');
  assert.equal(graph.groups[0].total, '1020.00');
  assert.equal(graph.rings.find((r) => r.members.join() === 'X,Y,Z').group, 2);
  assert.equal(loopTitle({ members: ['A', 'B'] }), 'Встречные переводы');
  assert.equal(loopTitle({ members: ['A', 'B', 'C', 'D'] }), 'Круг из 4 счетов');
  assert.equal(loopPath({ members: ['A', 'B'] }, (id) => id), 'A ⇄ B');
  assert.equal(loopPath({ members: ['X', 'Y', 'Z'] }, (id) => id), 'X → Y → Z → X');
});
