import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleNetwork } from './exampleNetwork.ts';

test('the example network is whole: every transfer and operation has its account', () => {
  const { accounts, flows, operations } = exampleNetwork();
  const ids = new Set(accounts.map((a) => a.id));
  assert.equal(ids.size, accounts.length);
  assert.ok(flows.every((f) => ids.has(f.from) && ids.has(f.to)));
  assert.ok(operations.every((o) => ids.has(o.accountId) && Number.isFinite(o.x + o.y + o.z)));
});

test('the example network names nobody and is the same every time', () => {
  assert.ok(exampleNetwork().accounts.every((a) => a.name === ''));
  assert.deepEqual(exampleNetwork(), exampleNetwork());
});

test('only suspicious groups bring the money back', () => {
  const { flows } = exampleNetwork();
  assert.ok(flows.some((f) => f.loop));
  assert.ok(flows.every((f) => f.loop === (f.status !== 'approved')));
});
