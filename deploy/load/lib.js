// Shared helpers for the k6 scenarios.
import http from 'k6/http';
import { check, fail } from 'k6';

// One public host behind the Ingress. For a local run against
// deploy/docker/compose.yaml set ACCOUNTS_URL and TRANSACTIONS_URL.
const BASE_URL = (__ENV.BASE_URL || 'https://api.example.kz').replace(/\/$/, '');
export const ACCOUNTS_URL = (__ENV.ACCOUNTS_URL || BASE_URL).replace(/\/$/, '');
export const TRANSACTIONS_URL = (__ENV.TRANSACTIONS_URL || BASE_URL).replace(/\/$/, '');

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function login() {
  const email = __ENV.ADMIN_EMAIL;
  const password = __ENV.ADMIN_PASSWORD;
  if (!email || !password) fail('set ADMIN_EMAIL and ADMIN_PASSWORD (bootstrap admin from the Secret)');
  const res = http.post(`${ACCOUNTS_URL}/api/v1/auth/login`, JSON.stringify({ email, password }),
    { headers: JSON_HEADERS, tags: { name: 'login' } });
  if (res.status !== 200) fail(`login failed: ${res.status} ${res.body}`);
  return res.json('access_token');
}

export function authHeaders(token) {
  return { headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` } };
}

// A valid Kazakhstan IIN: 11 digits + check digit (two weight rounds).
export function makeIIN(seq) {
  const base = `9001013${String(seq % 10000).padStart(4, '0')}`.split('').map(Number);
  const w1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const w2 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2];
  let s = base.reduce((a, d, i) => a + d * w1[i], 0) % 11;
  if (s === 10) s = base.reduce((a, d, i) => a + d * w2[i], 0) % 11;
  if (s === 10) return makeIIN(seq + 1); // such numbers are not issued
  return base.join('') + s;
}

// Opens `count` KZT accounts with a high daily limit so the load test
// measures the platform, not the business limit.
export function openAccounts(token, count) {
  const ids = [];
  const start = Math.floor(Math.random() * 9000);
  for (let i = 0; i < count; i++) {
    const res = http.post(`${ACCOUNTS_URL}/api/v1/accounts`, JSON.stringify({
      holder_name: `Load Test ${i}`,
      holder_iin: makeIIN(start + i),
      currency: 'KZT',
      daily_limit: '1000000000.00',
    }), { ...authHeaders(token), tags: { name: 'open_account' } });
    check(res, { 'account opened': (r) => r.status === 201 }) || fail(`open account: ${res.status} ${res.body}`);
    ids.push(res.json('id'));
  }
  return ids;
}

const MERCHANTS = ['Magnum', 'Small', 'Technodom', 'Sulpak', 'Kaspi Shop', 'Arbuz'];

// POST /api/v1/transactions touches all three services and the database.
export function purchase(token, accountId) {
  const body = JSON.stringify({
    account_id: accountId,
    kind: 'purchase',
    amount: (1000 + Math.floor(Math.random() * 90000)).toFixed(2),
    currency: 'KZT',
    merchant_name: MERCHANTS[Math.floor(Math.random() * MERCHANTS.length)],
    description: 'k6 load test',
  });
  const params = authHeaders(token);
  params.headers['Idempotency-Key'] = `k6-${__VU}-${__ITER}-${Date.now()}`;
  params.tags = { name: 'create_transaction' };
  const res = http.post(`${TRANSACTIONS_URL}/api/v1/transactions`, body, params);
  check(res, {
    'transaction created': (r) => r.status === 201,
    'decision made': (r) => r.status === 201 && ['approved', 'review', 'declined'].includes(r.json('status')),
  });
  return res;
}
