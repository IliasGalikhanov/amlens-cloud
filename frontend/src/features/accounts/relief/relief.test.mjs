import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRelief, byRisk, clientRisks, dayMarks, stepLabel, stepName } from './relief.ts';

let n = 0;
const op = (account_id, created_at, over = {}) => ({
  id: `t${(n += 1)}`, account_id, kind: 'purchase', status: 'approved', created_at, amount: { amount: '100.00', currency: 'KZT' }, ...over,
});
const acc = (id, holder_name) => ({ id, holder_name, currency: 'KZT' });
const accounts = [acc('a', 'Асель'), acc('b', 'Болат'), acc('c', 'Вера'), acc('d', 'Дана')];
const directory = new Map(accounts.map((a) => [a.id, a]));

test('risk of a client: turnover leaves out declined and other currencies', () => {
  const risks = clientRisks([
    op('a', '2026-12-07T10:00:00Z'), op('a', '2026-12-07T10:00:00Z', { status: 'declined' }),
    op('a', '2026-12-07T10:00:00Z', { status: 'review', amount: { amount: '5.50', currency: 'KZT' } }),
    op('a', '2026-12-07T10:00:00Z', { amount: { amount: '7.00', currency: 'USD' } }),
  ], directory);
  assert.deepEqual(risks.get('a'), { total: 4, declined: 1, review: 1, turnover: '105.50' });
});

test('the riskiest come first, clients without operations last', () => {
  const items = [op('c', '2026-12-07T10:00:00Z', { status: 'declined' }), op('b', '2026-12-07T10:00:00Z')];
  assert.deepEqual(byRisk(accounts, clientRisks(items, directory)).map((a) => a.id), ['c', 'b', 'a', 'd']);
});

test('a column takes the highest score and the worst status of its step', () => {
  const { rows, steps, stepHours } = buildRelief([
    // 23:30 and 00:30 by the bank's clock (UTC+5): two different days
    op('a', '2026-12-06T18:30:00Z', { risk_score: 10 }),
    op('a', '2026-12-06T19:30:00Z', { risk_score: 60, status: 'review' }),
    op('a', '2026-12-06T20:30:00Z', { risk_score: 40, status: 'declined' }),
    op('a', '2026-12-07T08:00:00Z', { status: 'declined' }),
  ], accounts);
  assert.equal(stepHours, 6);
  assert.equal(steps.length, 4);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].cells.map((c) => [c.step, c.score, c.status, c.operations.length]),
    [[0, 10, 'approved', 1], [1, 60, 'declined', 2], [3, null, 'declined', 1]]);
});

test('a longer history gets longer steps, never more than 32 of them', () => {
  for (const days of [1, 7, 8, 30, 200, 900]) {
    const from = Date.parse('2026-01-01T00:10:00Z');
    const { steps, rows } = buildRelief([op('a', new Date(from).toISOString()), op('a', new Date(from + days * 86_400_000).toISOString())], accounts);
    assert.ok(steps.length <= 32, `${days} days: ${steps.length}`);
    assert.equal(rows[0].cells.at(-1).step, steps.length - 1);
  }
  assert.deepEqual(buildRelief([], accounts).rows, []);
});

test('labels of steps and days', () => {
  const start = Date.parse('2026-12-04T07:00:00Z');
  assert.match(stepLabel(start, 6), /^4 дек\.?, 12:00–18:00$/);
  const relief = buildRelief([op('a', '2026-12-04T07:00:00Z'), op('a', '2026-12-05T07:00:00Z')], accounts);
  assert.deepEqual(dayMarks(relief).map((m) => m.step), [0, 2]);
  assert.deepEqual([6, 24, 48, 192].map(stepName), ['6 часов', 'день', '2 дня', '8 дней']);
});
