import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleDetailText } from './ruleDetail.ts';

const nbsp = ' ';
const thin = ' ';

test('known scoring explanations are told in Russian', () => {
  assert.equal(ruleDetailText('amount 650000.00 KZT is at least 500000.00 KZT'),
    `сумма 650${thin}000${nbsp}₸ не меньше порога 500${thin}000${nbsp}₸`);
  assert.equal(ruleDetailText('5 earlier transactions in the last 10 min (limit 5)'), 'уже 5 операций за последние 10 мин (порог 5)');
  assert.equal(ruleDetailText('made at 02:xx, inside 00:00-06:00'), 'проведена в 02:xx, в ночном окне 00:00–06:00');
  assert.equal(ruleDetailText('merchant "BetBoom Casino" matches "casino"'), 'продавец «BetBoom Casino» содержит «casino»');
  assert.equal(ruleDetailText('money returns to the sender in 3 steps: 6ea1fcd0 -> f238fb24 -> 492c477a -> 6ea1fcd0 (last 168 h)'),
    'деньги вернулись отправителю за 3 шага: 6ea1fcd0 → f238fb24 → 492c477a → 6ea1fcd0 (за 168 ч)');
  assert.equal(ruleDetailText('sender and receiver are in a group of 5 accounts with 21 transfers among them (last 168 h)'),
    'отправитель и получатель в группе из 5 счетов, между ними 21 перевод (за 168 ч)');
});

test('unknown text is shown as sent', () => {
  assert.equal(ruleDetailText('model says so'), 'model says so');
});
