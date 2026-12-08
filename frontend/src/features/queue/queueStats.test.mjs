import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averageScore, byKind, decidedToday, kindCounts, waitLabel, waitTone, waitedMinutes } from './queueStats.ts';

const now = Date.parse('2026-12-08T09:00:00Z'); // 14:00 in Almaty
const t = (over) => ({ id: Math.random().toString(), kind: 'purchase', status: 'review', created_at: '2026-12-08T08:30:00Z', updated_at: '2026-12-08T08:30:00Z', amount: { amount: '1', currency: 'KZT' }, ...over });

test('waiting time reads short and gets more urgent', () => {
  assert.equal(waitedMinutes(t({}), now), 30);
  assert.deepEqual([waitLabel(12), waitLabel(185), waitLabel(3000)], ['12 мин', '3 ч', '2 дн']);
  assert.deepEqual([waitTone(59), waitTone(60), waitTone(24 * 60)], ['fresh', 'long', 'overdue']);
});

test('decisions by people today, not by the system or scoring', () => {
  const items = [
    t({ status: 'approved', decided_by: 'user-1', updated_at: '2026-12-08T04:00:00Z' }),
    t({ status: 'declined', decided_by: 'user-2', updated_at: '2026-12-07T20:00:00Z' }), // 01:00 local, today
    t({ status: 'declined', decided_by: 'user-2', updated_at: '2026-12-07T18:00:00Z' }), // 23:00 local yesterday
    t({ status: 'declined', decided_by: 'scoring', updated_at: '2026-12-08T04:00:00Z' }),
    t({ status: 'approved', decided_by: 'system', updated_at: '2026-12-08T04:00:00Z' }),
  ];
  assert.deepEqual(decidedToday(items, now), { approved: 1, declined: 1, total: 2 });
});

test('kinds, filter and average score', () => {
  const items = [t({ kind: 'transfer', risk_score: 60 }), t({ risk_score: 40 }), t({ kind: 'transfer' })];
  assert.deepEqual(kindCounts(items), { all: 3, purchase: 1, transfer: 2, withdrawal: 0 });
  assert.equal(byKind(items, 'transfer').length, 2);
  assert.equal(byKind(items, 'all').length, 3);
  assert.equal(averageScore(items), 50);
  assert.equal(averageScore([]), null);
});
