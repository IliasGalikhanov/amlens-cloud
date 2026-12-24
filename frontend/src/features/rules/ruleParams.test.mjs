import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeCondition, draftFromRule, inputFromDraft, validateDraft, withKind } from './ruleParams.ts';

const nbsp = ' ';
const thin = ' ';

test('a new rule starts valid with the usual values of its kind', () => {
  const draft = { ...draftFromRule(null), name: 'Крупная сумма' };
  assert.deepEqual(validateDraft(draft), {});
  assert.deepEqual(inputFromDraft(draft), {
    name: 'Крупная сумма', kind: 'amount_above', params: { min_amount: '500000.00', currency: 'KZT' }, score: 40, enabled: true,
  });
});

test('an existing rule round-trips through the form', () => {
  const rule = {
    id: 'r', name: 'High-risk merchant', kind: 'merchant_keywords', params: { keywords: ['casino', 'bet'] },
    score: 60, enabled: false, created_at: '', updated_at: '',
  };
  const draft = draftFromRule(rule);
  assert.equal(draft.params.keywords, 'casino, bet');
  assert.deepEqual(inputFromDraft(draft).params, { keywords: ['casino', 'bet'] });
  assert.equal(inputFromDraft(draft).enabled, false);
});

test('limits match scoring-service', () => {
  const base = { ...draftFromRule(null), name: 'Тест' };
  assert.ok(validateDraft({ ...base, score: '0' }).score);
  assert.ok(validateDraft({ ...base, score: '7.5' }).score);
  assert.ok(validateDraft({ ...base, name: 'ab' }).name);
  const cycle = withKind(base, 'transfer_cycle');
  assert.deepEqual(validateDraft(cycle), {});
  assert.ok(validateDraft({ ...cycle, params: { ...cycle.params, max_length: '7' } })['params.max_length']);
  const night = withKind(base, 'night_time');
  assert.ok(validateDraft({ ...night, params: { from_hour: '3', to_hour: '3' } })['params.to_hour']);
  const words = withKind(base, 'merchant_keywords');
  assert.ok(validateDraft({ ...words, params: { keywords: 'casino, x' } })['params.keywords']);
  const amount = withKind(base, 'amount_above');
  assert.ok(validateDraft({ ...amount, params: { min_amount: '0', currency: 'KZT' } })['params.min_amount']);
});

test('conditions read as one line', () => {
  assert.equal(describeCondition('amount_above', { min_amount: '500000.00', currency: 'KZT' }), `сумма от 500${thin}000${nbsp}₸`);
  assert.equal(describeCondition('night_time', { from_hour: 22, to_hour: 6 }), 'с 22:00 до 06:00 по времени банка');
  assert.equal(describeCondition('merchant_keywords', { keywords: ['casino', 'bet'] }), 'продавец содержит: casino, bet');
});

test('the model rule asks only for the risk limit', () => {
  const draft = { ...withKind(draftFromRule(null), 'ml_model'), name: 'Модель' };
  assert.deepEqual(validateDraft(draft), {});
  assert.deepEqual(inputFromDraft(draft).params, { min_risk: 10 });
  assert.ok(validateDraft({ ...draft, params: { min_risk: '100' } })['params.min_risk']);
  assert.equal(describeCondition('ml_model', { min_risk: 10 }), 'модель оценивает риск от 10%');
});
