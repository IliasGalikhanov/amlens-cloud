import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareAmounts, formatMoney, parseAmount, subtractAmounts, sumAmounts } from './money.ts';

const space = ' ';
const nbsp = ' ';

test('formats amounts with groups, comma cents and the currency sign', () => {
  assert.equal(formatMoney('1250000.50', 'KZT'), `1${space}250${space}000,50${nbsp}₸`);
  assert.equal(formatMoney('500000.00', 'KZT'), `500${space}000${nbsp}₸`);
  assert.equal(formatMoney('12.5', 'USD'), `12,50${nbsp}$`);
  assert.equal(formatMoney('999'), '999');
  assert.equal(formatMoney('oops', 'EUR'), `oops${nbsp}€`);
});

test('parses what people type into the API decimal string', () => {
  assert.equal(parseAmount('1 500,5'), '1500.50');
  assert.equal(parseAmount('250000'), '250000.00');
  assert.equal(parseAmount('007.10'), '7.10');
  assert.equal(parseAmount('1.234'), null);
  assert.equal(parseAmount('-5'), null);
  assert.equal(parseAmount(''), null);
});

test('compares and sums without floating point errors', () => {
  assert.equal(compareAmounts('0.30', '0.3'), 0);
  assert.equal(compareAmounts('100.01', '100'), 1);
  assert.equal(sumAmounts(['0.10', '0.20']), '0.30');
  assert.equal(sumAmounts(['999999999999.99', '0.01']), '1000000000000.00');
  assert.equal(sumAmounts([]), '0.00');
});

test('subtracts into a signed decimal string', () => {
  assert.equal(subtractAmounts('388500.00', '412000.00'), '-23500.00');
  assert.equal(subtractAmounts('10.05', '0.10'), '9.95');
  assert.equal(subtractAmounts('1', '1'), '0.00');
  assert.equal(formatMoney('-23500.00', 'KZT'), `-23${space}500${nbsp}₸`);
});

test('big sums shorten to thousands, millions and billions; the exact sum is kept', async () => {
  const { compactMoney } = await import('./money.ts');
  const nb = (s) => s.replace(/[  ]/g, ' ');
  const c = (a) => { const r = compactMoney(a, 'KZT'); return [nb(r.value), nb(r.unit), nb(r.full)]; };
  assert.deepEqual(c('4346204.00'), ['4,35', 'млн ₸', '4 346 204 ₸']);
  assert.deepEqual(c('99999.50'), ['99 999,50', '₸', '99 999,50 ₸']);
  assert.deepEqual(c('150083.00'), ['150', 'тыс. ₸', '150 083 ₸']);
  assert.deepEqual(c('35400000.00'), ['35,4', 'млн ₸', '35 400 000 ₸']);
  assert.deepEqual(c('1200000000.00'), ['1,2', 'млрд ₸', '1 200 000 000 ₸']);
});
