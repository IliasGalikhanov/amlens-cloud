import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTransferGraph } from '../../transfers/transferGraph.ts';
import { buildNetwork, litBy } from './networkScene.ts';

const op = (id, from, to, extra = {}) => ({
  id, account_id: from, counterparty_account_id: to, kind: to ? 'transfer' : 'purchase',
  amount: { amount: '1000.00', currency: 'KZT' }, status: 'approved', risk_score: 0,
  created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', ...extra,
});
const items = [
  op('t1', 'a', 'b'), op('t2', 'b', 'c'), op('t3', 'c', 'a', { status: 'declined', risk_score: 90 }),
  op('t4', 'c', 'd'), op('p1', 'a'), op('p2', 'e'),
];
const graph = buildTransferGraph(items);
const scene = buildNetwork(items, graph, (id) => id.toUpperCase());
const account = (id) => scene.accounts.find((a) => a.id === id);

test('every account and every operation is in the network once', () => {
  assert.deepEqual(scene.accounts.map((a) => a.id).sort(), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(scene.operations.map((o) => o.id).sort(), ['p1', 'p2', 't1', 't2', 't3', 't4']);
  assert.equal(account('a').name, 'A');
  for (const p of [...scene.accounts, ...scene.operations]) assert.ok([p.x, p.y, p.z].every(Number.isFinite));
});

test('a risky operation stands further from its account', () => {
  const distance = (id) => {
    const o = scene.operations.find((item) => item.id === id);
    const a = account(o.accountId);
    return Math.hypot(o.x - a.x, o.y - a.y, o.z - a.z) - a.radius;
  };
  assert.ok(distance('t3') > distance('t4') + 5);
});

test('the picture is the same on every load', () => {
  assert.deepEqual(buildNetwork(items, graph, (id) => id.toUpperCase()), scene);
});

test('only transfers of the loop are marked as such', () => {
  assert.deepEqual(scene.flows.filter((f) => f.loop).map((f) => f.id).sort(), ['a>b', 'b>c', 'c>a']);
});

test('picking lights up what belongs together', () => {
  const group = litBy({ type: 'group', index: 1 }, scene, graph);
  assert.deepEqual([...group.accounts].sort(), ['a', 'b', 'c']);
  assert.deepEqual([...group.operations].sort(), ['t1', 't2', 't3']);
  assert.deepEqual([...litBy({ type: 'operation', id: 't4' }, scene, graph).accounts], ['c', 'd']);
  assert.deepEqual([...litBy({ type: 'account', id: 'e' }, scene, graph).operations], ['p2']);
  assert.equal(litBy({ type: 'operation', id: 'gone' }, scene, graph), null);
  assert.equal(litBy(null, scene, graph), null);
});

test('no operations give an empty picture', () => {
  assert.deepEqual(buildNetwork([], buildTransferGraph([]), String), { accounts: [], operations: [], flows: [] });
});
