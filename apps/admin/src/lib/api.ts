import { recordDiagnostic, setTelemetrySender, type DiagnosticEntry } from './diagnostics';

const configuredApiUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';
const apiUrl = new URL(configuredApiUrl);
if (['localhost', '127.0.0.1'].includes(apiUrl.hostname)) apiUrl.hostname = window.location.hostname;
export const API_BASE = apiUrl.toString().replace(/\/$/, '');
const BASE = API_BASE;
const STORAGE_KEY = 'tw_admin_session';

setTelemetrySender((entry: DiagnosticEntry) => {
  if (!session || entry.path === '/v1/admin/client-telemetry') return;
  void fetch(`${BASE}/v1/admin/client-telemetry`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${session.accessToken}`,
    },
    body: JSON.stringify({
      kind: entry.kind === 'api' ? 'api_error' : entry.kind,
      route: entry.route || '/',
      ...(entry.action ? { action: entry.action } : {}),
      ...(typeof entry.status === 'number' ? { status: entry.status } : {}),
      ...(entry.requestId ? { requestId: entry.requestId } : {}),
      message: entry.message,
      ...(entry.details?.length ? { details: entry.details } : {}),
    }),
  }).catch(() => undefined);
});

export interface AdminSession {
  accessToken: string;
  refreshToken: string;
  admin: {
    id: string;
    email: string;
    name: string;
    role: string;
    permissions: string[];
  };
}

function isAdminSession(value: unknown): value is AdminSession {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AdminSession>;
  const admin = candidate.admin;
  return typeof candidate.accessToken === 'string' && candidate.accessToken.length > 0 &&
    typeof candidate.refreshToken === 'string' && candidate.refreshToken.length > 0 &&
    !!admin && typeof admin.id === 'string' && typeof admin.email === 'string' &&
    typeof admin.name === 'string' && typeof admin.role === 'string' &&
    Array.isArray(admin.permissions) && admin.permissions.every((permission) => typeof permission === 'string');
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: { message?: string | string[]; issues?: unknown[]; changedFields?: string[]; requestId?: string } | null,
  ) {
    super(message);
  }

  /** Server request id: quote it to find the exact server log line. */
  get requestId() {
    return this.body?.requestId;
  }

  /** No connection, timeout, or overload (429/502/503/504): worth retrying, not a bug in the request. */
  get transient() {
    return this.status === 0 || this.status === 429 || this.status === 502 || this.status === 503 || this.status === 504;
  }

  /** Human-readable lines for validation errors. */
  get details(): string[] {
    const issues = (this.body?.issues ?? []) as ({ path?: string; message?: string } | string)[];
    return issues.map((i) => (typeof i === 'string' ? i : `${i.path ? i.path + ': ' : ''}${i.message}`));
  }
}

let session: AdminSession | null = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isAdminSession(parsed)) return parsed;
    localStorage.removeItem(STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
})();

const listeners = new Set<(s: AdminSession | null) => void>();

export function getSession() {
  return session;
}

export function setSession(s: AdminSession | null) {
  const next = s && isAdminSession(s) ? s : null;
  session = next;
  try {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: session lives in memory only */
  }
  listeners.forEach((l) => l(next));
}

export function onSessionChange(fn: (s: AdminSession | null) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const REQUEST_TIMEOUT_MS = 30_000;
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const MAX_RETRIES = 2;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function backoffMs(attempt: number, res?: Response | null) {
  const ra = Number(res?.headers.get('retry-after'));
  if (Number.isFinite(ra) && ra > 0) return Math.min(ra, 5) * 1000;
  return 400 * 2 ** attempt + Math.random() * 250;
}

/** fetch with a timeout so a stalled connection fails instead of leaving the screen spinning forever. */
async function fetchWithTimeout(url: string, init: RequestInit) {
  const ctrl = new AbortController();
  const forwardAbort = () => ctrl.abort();
  if (init.signal?.aborted) ctrl.abort();
  else init.signal?.addEventListener('abort', forwardAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', forwardAbort);
  }
}

type RefreshResult = 'ok' | 'rejected' | 'unavailable';
let refreshing: Promise<RefreshResult> | null = null;

/** Sign out only when the server definitively refuses the refresh token; a network error or 5xx/429 must not end the session. */
async function refresh(): Promise<RefreshResult> {
  if (!session) return 'rejected';
  refreshing ??= (async (): Promise<RefreshResult> => {
    try {
      const res = await fetchWithTimeout(`${BASE}/v1/admin/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: session!.refreshToken }),
      });
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        setSession(null);
        return 'rejected';
      }
      if (!res.ok) return 'unavailable';
      const next: unknown = await res.json();
      if (!isAdminSession(next)) return 'unavailable';
      setSession(next);
      return 'ok';
    } catch {
      return 'unavailable';
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function parseError(res: Response): Promise<ApiError> {
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON error */
  }
  const msg = Array.isArray(body?.message) ? body.message.join(', ') : body?.message ?? res.statusText;
  return new ApiError(msg, res.status, body ? { requestId: res.headers.get('x-request-id') ?? undefined, ...body } : { requestId: res.headers.get('x-request-id') ?? undefined });
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown; /** Safe to repeat: retry on transient failures. GETs always are. */ idempotent?: boolean } = {}, retry = true): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const canRetry = method === 'GET' || init.idempotent === true;
  const headers = new Headers(init.headers);
  if (session) headers.set('authorization', `Bearer ${session.accessToken}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let res: Response | null = null;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetchWithTimeout(`${BASE}${path}`, { ...init, headers, body });
    } catch {
      res = null; // offline, CORS/DNS failure, or timeout
    }
    const transient = res === null || RETRYABLE_STATUS.has(res.status);
    if (!transient || !canRetry || attempt >= MAX_RETRIES) break;
    await sleep(backoffMs(attempt, res));
  }
  const durationMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
  if (!res) {
    recordDiagnostic({
      kind: 'api_error',
      method,
      path,
      status: 0,
      durationMs,
      message: 'Network timeout or server unreachable',
    });
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, null);
  }
  if (res.status === 401 && retry && session) {
    const outcome = await refresh();
    if (outcome === 'ok') return api<T>(path, init, false);
    if (outcome === 'unavailable') throw new ApiError('The server is busy. Your session is kept; please try again in a moment.', 0, null);
  }
  if (!res.ok) {
    const err = await parseError(res);
    recordDiagnostic({
      kind: err.status === 409 ? 'config_conflict' : 'api_error',
      method,
      path,
      status: err.status,
      durationMs,
      requestId: err.requestId,
      message: err.message,
      details: err.details,
      reportToServer: err.status >= 500 || err.status === 409 || err.status === 403,
    });
    throw err;
  }
  if (path !== '/v1/admin/client-telemetry') {
    recordDiagnostic({ kind: 'api', method, path, status: res.status, durationMs, message: 'OK' });
  }
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('application/json') ? res.json() : res.blob()) as Promise<T>;
}

export async function download(path: string, fileName: string) {
  const blob = await api<Blob>(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export async function login(email: string, password: string) {
  let res: Response;
  try {
    res = await fetchWithTimeout(`${BASE}/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, null);
  }
  if (!res.ok) throw await parseError(res);
  const next: unknown = await res.json();
  if (!isAdminSession(next)) throw new ApiError('The server returned an invalid sign-in response. Please try again.', res.status, null);
  setSession(next);
}

export async function logout() {
  if (session) {
    await fetchWithTimeout(`${BASE}/v1/admin/auth/logout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    }).catch(() => undefined);
  }
  setSession(null);
}

export const can = (permission: string) => !!session?.admin.permissions.includes(permission);
