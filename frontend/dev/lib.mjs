// Small helpers for the dev scripts: API calls, service tokens, valid IINs.

import { createHmac } from 'node:crypto';
import { jwtSecret } from './config.mjs';

export async function api(base, method, path, { token, body, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = new Error(`${method} ${path} → ${response.status} ${text}`);
    error.status = response.status;
    error.code = data?.error?.code;
    throw error;
  }
  return data;
}

const base64url = (value) => Buffer.from(value).toString('base64url');

/** A token like the services sign for each other (role service), for playing the OCR function locally. */
export function serviceToken(subject = 'receipt-ocr') {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ role: 'service', sub: subject, iss: 'antifraud', iat: now, exp: now + 600 }));
  const signature = createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

/** Control digit of a Kazakhstan IIN/BIN, or -1 when no digit is valid. */
function controlDigit(digits) {
  let sum = 0;
  for (let i = 0; i < 11; i += 1) sum += digits[i] * (i + 1);
  let check = sum % 11;
  if (check !== 10) return check;
  sum = 0;
  for (let i = 0; i < 11; i += 1) sum += digits[i] * (((i + 2) % 11) + 1);
  check = sum % 11;
  return check === 10 ? -1 : check;
}

/** A 12-digit number with a valid control digit, starting from the given 11-digit stem. */
export function withControlDigit(stem) {
  for (let n = Number(stem); ; n += 1) {
    const digits = String(n).padStart(11, '0').split('').map(Number);
    const check = controlDigit(digits);
    if (check >= 0) return digits.join('') + check;
  }
}
