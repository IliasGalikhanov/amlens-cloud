import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyboardGap } from './keyboard.ts';
import { exceeds, formatMoney, groupInput, isZero, parseAmount } from './money.ts';
import { formatPhone, groupPhone, phoneDigits } from './phone.ts';

const plain = (s) => s.replace(/[\u202F\u00A0]/g, ' ');

test('money is formatted like in the console', () => {
  assert.equal(plain(formatMoney('1250000.50')), '1 250 000,50 ₸');
  assert.equal(plain(formatMoney('900.00')), '900 ₸');
});

test('a typed amount survives grouping and parsing', () => {
  for (const [typed, shown, sent] of [
    ['600000', '600 000', '600000.00'], ['1500.5', '1 500,5', '1500.50'], ['0,75', '0,75', '0.75'], ['12,345', '12,34', '12.34'],
  ]) {
    assert.equal(groupInput(typed), shown);
    assert.equal(groupInput(shown), shown);
    assert.equal(parseAmount(shown), sent);
  }
  for (const bad of ['', '0', '0,00', 'abc', ',']) assert.equal(parseAmount(bad), null);
});

test('amounts are compared exactly', () => {
  assert.equal(exceeds('100.01', '100.00'), true);
  assert.equal(exceeds('100.00', '100.00'), false);
  assert.equal(exceeds('9.00', '10.00'), false);
  assert.equal(isZero('0.00'), true);
});

test('phones: typed, pasted and half-typed', () => {
  for (const s of ['+7 701 123-45-67', '87011234567', '7011234567']) assert.equal(phoneDigits(s), '7011234567');
  assert.equal(groupPhone('70112'), '701 12');
  assert.equal(formatPhone('+77011234567'), '+7 701 123 45 67');
});

test('the keyboard takes its space once', () => {
  assert.equal(keyboardGap(890, 890, 0, 48), 0); // closed
  assert.equal(keyboardGap(890, 506, 336, 48), 0); // the window has shrunk by itself
  assert.equal(keyboardGap(842, 506, 336, 48), 0); // the same without the area behind the buttons
  assert.equal(keyboardGap(890, 890, 336, 48), 384); // the keyboard lies over the app
  assert.equal(keyboardGap(844, 844, 336, 0), 336); // iPhone
});
