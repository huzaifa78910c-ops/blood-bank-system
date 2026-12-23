/**
 * Typed wrapper around fetch for calling the API.
 * - Sends the session cookie.
 * - Adds the CSRF token to every POST, PUT, PATCH and DELETE, fetching it
 *   when needed and retrying once if the server says it expired.
 * - Turns API error JSON into ApiError, keeping per-field validation details.
 * - Announces an expired session so the app can send the user to sign in.
 */
export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }

  /** Field-level messages from a 400/409 response, keyed by field name. */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(
      (this.details as FieldError[]).filter((d) => d && d.field).map((d) => [d.field, d.message]),
    );
  }
}

export const SESSION_EXPIRED_EVENT = 'bbms:session-expired';

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

async function fetchCsrfToken(): Promise<string> {
  const res = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
  const body = await res.json();
  csrfToken = body.csrfToken as string;
  return csrfToken;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function send<T>(method: Method, path: string, body?: unknown, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken ?? (await fetchCsrfToken());

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check that the API is running.');
  }

  const data = await res.json().catch(() => null);
  if (res.ok) return data as T;

  const err = data?.error;
  const code: string = err?.code ?? 'HTTP_ERROR';
  if (code === 'CSRF_INVALID' && !retried) {
    await fetchCsrfToken();
    return send<T>(method, path, body, true);
  }
  if (code === 'SESSION_EXPIRED') {
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
  }
  throw new ApiError(res.status, code, err?.message ?? `Request failed (${res.status})`, err?.details);
}

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
}

export const api = {
  get: <T>(path: string) => send<T>('GET', path),
  post: <T>(path: string, body?: unknown) => send<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => send<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => send<T>('PATCH', path, body ?? {}),
  delete: <T>(path: string) => send<T>('DELETE', path),
};

/** Sends a file as the raw request body (used for backup uploads). */
export async function uploadFile<T>(path: string, file: Blob, retried = false): Promise<T> {
  const token = csrfToken ?? (await fetchCsrfToken());
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': token },
      body: file,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check that the API is running.');
  }
  const data = await res.json().catch(() => null);
  if (res.ok) return data as T;
  const err = data?.error;
  if (err?.code === 'CSRF_INVALID' && !retried) {
    await fetchCsrfToken();
    return uploadFile<T>(path, file, true);
  }
  throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Upload failed (${res.status})`, err?.details);
}

/** Kept for existing pages. */
export const apiGet = api.get;

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'connected' | 'unreachable';
  time: string;
}

export interface BloodGroupInfo {
  id: number;
  code: string;
  canReceiveFrom: string[];
}

export interface Hospital {
  id: number;
  name: string;
  city: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface Paged<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}
