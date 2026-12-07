/**
 * The one place that talks HTTP to the backend.
 *
 * Every service answers errors as {"error": {"code", "message", "field"?}};
 * they become ApiError so screens can react to `code` and show `field`.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string | undefined;
  /** Seconds from Retry-After on 503 dependency_unavailable. */
  readonly retryAfter: number | undefined;

  constructor(status: number, code: string, message: string, field?: string, retryAfter?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.field = field;
    this.retryAfter = retryAfter;
  }
}

export type Query = Record<string, string | number | undefined | null>;

export interface RequestOptions {
  body?: unknown;
  query?: Query;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

interface HttpConfig {
  baseUrl: string;
  token: () => string | null;
  /** Called when the backend rejects the token we sent (expired or revoked). */
  onUnauthorized: () => void;
}

const config: HttpConfig = { baseUrl: '', token: () => null, onUnauthorized: () => {} };

export function configureHttp(next: Partial<HttpConfig>) {
  Object.assign(config, next);
}

export function queryString(query: Query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function toApiError(status: number, body: unknown, retryAfter?: number): ApiError {
  const error = isObject(body) && isObject(body.error) ? body.error : undefined;
  if (error && typeof error.code === 'string') {
    const message = typeof error.message === 'string' ? error.message : error.code;
    const field = typeof error.field === 'string' && error.field ? error.field : undefined;
    return new ApiError(status, error.code, message, field, retryAfter);
  }
  return new ApiError(status, `http_${status}`, `HTTP ${status}`, undefined, retryAfter);
}

export async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  const token = config.token();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(config.baseUrl + path + queryString(options.query), {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'network_error', 'Network request failed');
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try { body = JSON.parse(text); } catch { body = text; }
  }
  if (!response.ok) {
    const retry = Number(response.headers.get('Retry-After'));
    const error = toApiError(response.status, body, Number.isFinite(retry) && retry > 0 ? retry : undefined);
    if (response.status === 401 && token) config.onUnauthorized();
    throw error;
  }
  return body as T;
}

export const http = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
};
