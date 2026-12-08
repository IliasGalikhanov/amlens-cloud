import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearSession, loadSession, safeNext, saveSession, sessionFromLogin, timeLeft } from './session.ts';
import { can } from './permissions.ts';

function memoryStore() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k), data };
}

const login = {
  access_token: 'jwt', token_type: 'Bearer', expires_in: 3600, expires_at: '2026-12-07T12:00:00Z',
  user: { id: 'u1', email: 'analyst@bank.kz', role: 'analyst', created_at: '2026-12-01T00:00:00Z' },
};
const before = Date.parse('2026-12-07T11:00:00Z');
const after = Date.parse('2026-12-07T12:00:01Z');

test('session survives a reload until the token expires', () => {
  const store = memoryStore();
  saveSession(store, sessionFromLogin(login));
  assert.equal(loadSession(store, before)?.user.email, 'analyst@bank.kz');
  assert.equal(timeLeft(loadSession(store, before), before), 3600_000);
  assert.equal(loadSession(store, after), null);
  assert.equal(store.data.size, 0, 'expired session is removed');
});

test('broken or foreign data is dropped, not trusted', () => {
  const store = memoryStore();
  store.setItem('antifraud.session', '{not json');
  assert.equal(loadSession(store, before), null);
  store.setItem('antifraud.session', JSON.stringify({ token: 'x', expiresAt: '2026-12-07T12:00:00Z' }));
  assert.equal(loadSession(store, before), null);
  saveSession(store, sessionFromLogin(login));
  clearSession(store);
  assert.equal(loadSession(store, before), null);
});

test('after sign-in only app paths are followed', () => {
  assert.equal(safeNext('/accounts?status=blocked'), '/accounts?status=blocked');
  assert.equal(safeNext(null), '/overview');
  assert.equal(safeNext('https://evil.example'), '/overview');
  assert.equal(safeNext('//evil.example'), '/overview');
  assert.equal(safeNext('/\\evil.example'), '/overview');
  assert.equal(safeNext('/login'), '/overview');
});

test('roles get what the backend allows them', () => {
  assert.equal(can('analyst', 'blockAccount'), true);
  assert.equal(can('analyst', 'unblockAccount'), false);
  assert.equal(can('analyst', 'editRules'), false);
  assert.equal(can('admin', 'editRules'), true);
  assert.equal(can(undefined, 'decideTransaction'), false);
});
