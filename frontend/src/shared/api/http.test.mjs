import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, configureHttp, http, queryString, toApiError } from './http.ts';

let calls;
function respond(status, body, headers = {}) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers });
  };
}

beforeEach(() => {
  calls = [];
  configureHttp({ baseUrl: '', token: () => null, onUnauthorized: () => {} });
});

test('query string skips empty values', () => {
  assert.equal(queryString({ status: 'review', account_id: undefined, holder_iin: '', limit: 50 }), '?status=review&limit=50');
  assert.equal(queryString({}), '');
});

test('backend error body becomes ApiError with code and field', () => {
  const error = toApiError(422, { error: { code: 'validation_failed', message: 'reason: too short', field: 'reason' } });
  assert.ok(error instanceof ApiError);
  assert.equal(error.status, 422);
  assert.equal(error.code, 'validation_failed');
  assert.equal(error.field, 'reason');
});

test('body that is not the error format still gives a code', () => {
  const error = toApiError(502, '<html>Bad gateway</html>');
  assert.equal(error.code, 'http_502');
  assert.equal(error.field, undefined);
});

test('sends bearer token and JSON body', async () => {
  configureHttp({ token: () => 'abc' });
  respond(200, { id: 't1' });
  const result = await http.post('/api/v1/transactions/t1/decline', { reason: 'fraud' });
  assert.deepEqual(result, { id: 't1' });
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer abc');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.body, '{"reason":"fraud"}');
});

test('401 with a token signs the user out; without a token it does not', async () => {
  let signedOut = 0;
  configureHttp({ token: () => 'expired', onUnauthorized: () => { signedOut += 1; } });
  respond(401, { error: { code: 'invalid_token', message: 'invalid or expired token' } });
  await assert.rejects(http.get('/api/v1/auth/me'), { code: 'invalid_token' });
  assert.equal(signedOut, 1);

  configureHttp({ token: () => null });
  respond(401, { error: { code: 'invalid_credentials', message: 'invalid email or password' } });
  await assert.rejects(http.post('/api/v1/auth/login', {}), { code: 'invalid_credentials' });
  assert.equal(signedOut, 1);
});

test('503 keeps Retry-After', async () => {
  respond(503, { error: { code: 'dependency_unavailable', message: 'accounts-service unavailable' } }, { 'Retry-After': '2' });
  await assert.rejects(http.get('/api/v1/transactions'), (error) => error.retryAfter === 2);
});

test('network failure is network_error', async () => {
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(http.get('/api/v1/rules'), { code: 'network_error', status: 0 });
});
