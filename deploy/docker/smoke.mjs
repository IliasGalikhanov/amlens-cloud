// Container smoke test for the local stack (deploy/docker/compose.yaml).
//
//   node deploy/docker/smoke.mjs
//
// Builds the three service images and the console, starts them with
// PostgreSQL in a throwaway Compose project, then checks:
//   - every service reports /readyz (it reached PostgreSQL and migrated);
//   - the console serves the React app and /healthz;
//   - sign-in and one read per service work through the console proxy,
//     i.e. the same path routing as the ALB Ingress;
//   - the API rejects anonymous calls and unknown API paths.
// The project, its containers and its volume are always removed afterwards.
// Host ports: SMOKE_CONSOLE_PORT (18080), SMOKE_ACCOUNTS_PORT (18081),
// SMOKE_TRANSACTIONS_PORT (18082), SMOKE_SCORING_PORT (18083).
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const project = 'antifraud-smoke-' + process.pid;
const port = (name, fallback) => process.env['SMOKE_' + name + '_PORT'] || String(fallback);
const ports = {
  CONSOLE_PORT: port('CONSOLE', 18080),
  ACCOUNTS_PORT: port('ACCOUNTS', 18081),
  TRANSACTIONS_PORT: port('TRANSACTIONS', 18082),
  SCORING_PORT: port('SCORING', 18083),
};
const env = { ...process.env, ...ports };
const console_ = `http://127.0.0.1:${ports.CONSOLE_PORT}`;
// Matches the dev-only bootstrap admin in deploy/docker/compose.yaml.
const admin = { email: 'admin@bank.kz', password: 'change-me-please' };

function compose(...args) {
  const r = spawnSync('docker', ['compose', '-p', project, '-f', 'deploy/docker/compose.yaml', ...args],
    { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('docker compose ' + args.join(' ') + ' exited with ' + r.status);
}

async function waitFor(name, url, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let last = 'no answer';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.ok) { console.log('ready: ' + name); return; }
      last = 'HTTP ' + res.status;
    } catch (error) { last = error.message; }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error(name + ' not ready after ' + timeoutMs / 1000 + ' s (' + last + ')');
}

async function call(path, { token, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(console_ + path, { method, headers, body: body && JSON.stringify(body) });
  return { status: res.status, text: await res.text() };
}

async function check() {
  await waitFor('accounts', `http://127.0.0.1:${ports.ACCOUNTS_PORT}/readyz`);
  await waitFor('transactions', `http://127.0.0.1:${ports.TRANSACTIONS_PORT}/readyz`);
  await waitFor('scoring', `http://127.0.0.1:${ports.SCORING_PORT}/readyz`);
  await waitFor('console', console_ + '/healthz');

  const page = await call('/');
  assert.equal(page.status, 200, 'console index');
  assert.match(page.text, /<div id="root"/, 'console serves the React app');

  const anonymous = await call('/api/v1/accounts');
  assert.equal(anonymous.status, 401, 'anonymous API call is rejected');
  assert.equal((await call('/api/v1/unknown')).status, 404, 'unknown API path');

  const login = await call('/api/v1/auth/login', { method: 'POST', body: admin });
  assert.equal(login.status, 200, 'sign-in through the console: ' + login.text);
  const token = JSON.parse(login.text).access_token;
  assert.ok(token, 'access_token in the sign-in answer');

  // One read per path group: proves the console routes like the Ingress.
  for (const path of ['/api/v1/auth/me', '/api/v1/accounts', '/api/v1/transactions',
    '/api/v1/stats/summary', '/api/v1/rules', '/api/v1/policy']) {
    const res = await call(path, { token });
    assert.equal(res.status, 200, path + ': ' + res.text.slice(0, 200));
    console.log('ok: GET ' + path);
  }
}

let failed = false;
try {
  compose('up', '--build', '-d');
  await check();
  console.log('Smoke test passed.');
} catch (error) {
  failed = true;
  console.error('Smoke test failed: ' + error.message);
  try { compose('logs', '--tail', '80'); } catch { /* best effort */ }
} finally {
  compose('down', '--volumes', '--remove-orphans');
}
process.exit(failed ? 1 : 0);
