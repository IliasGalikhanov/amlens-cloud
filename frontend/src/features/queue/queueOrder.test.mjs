import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neighbour, pickAfterGone, sortQueue } from './queueOrder.ts';

const t = (id, risk_score, minute) => ({ id, risk_score, created_at: `2026-12-07T10:${String(minute).padStart(2, '0')}:00Z` });
const items = [t('a', 40, 5), t('b', 60, 1), t('c', undefined, 9), t('d', 60, 0)];

test('risk order: unscored first, then by score, older first on ties', () => {
  assert.deepEqual(sortQueue(items, 'risk').map((x) => x.id), ['c', 'd', 'b', 'a']);
});

test('waiting order: oldest first', () => {
  assert.deepEqual(sortQueue(items, 'waiting').map((x) => x.id), ['d', 'b', 'a', 'c']);
});

test('J/K move within the list and stop at the ends', () => {
  const list = sortQueue(items, 'waiting');
  assert.equal(neighbour(list, 'b', 1), 'a');
  assert.equal(neighbour(list, 'd', -1), undefined);
  assert.equal(neighbour(list, 'missing', 1), 'd');
  assert.equal(neighbour([], 'x', 1), undefined);
});

test('when the selected item is gone the next one takes its place', () => {
  const rest = sortQueue(items, 'waiting').filter((x) => x.id !== 'b');
  assert.equal(pickAfterGone(rest, 1), 'a');
  assert.equal(pickAfterGone(rest, 3), 'c', 'past the end falls back to the last');
  assert.equal(pickAfterGone(rest, -1), 'd');
});
