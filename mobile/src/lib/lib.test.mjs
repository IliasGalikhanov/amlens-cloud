import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAddress } from './address.ts';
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

test("the bank's address is completed", () => {
  assert.equal(parseAddress(' 192.168.1.70 '), 'http://192.168.1.70:8090');
  assert.equal(parseAddress('10.0.0.5:9000/'), 'http://10.0.0.5:9000');
  assert.equal(parseAddress('https://Bank.example.kz'), 'https://bank.example.kz');
  for (const bad of ['', 'http://', '192.168.1.70:99999', 'a b', 'host/path', 'ftp://host']) assert.equal(parseAddress(bad), null);
});
