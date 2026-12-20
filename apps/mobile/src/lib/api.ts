import type {
  AuthResponse,
  ExamHubDto,
  ExamHubPyqsPageDto,
  NotebookListResponseDto,
  NotebookPdfExportInput,
} from '@testwise/shared';
import Constants from 'expo-constants';
import { Platform, Share } from 'react-native';
import { storage } from './storage';

const TOKEN_KEY = 'tw_session';
const VISITOR_STORAGE_KEY = 'tw_visitor_id';
const VISITOR_COOKIE_NAME = 'tw_vid';
const VISITOR_ID_RE = /^[a-zA-Z0-9_-]{8,120}$/;

let visitorIdCache: string | null = null;
let visitorInitPromise: Promise<string> | null = null;

export interface ApiErrorTelemetry {
  path: string;
  method: string;
  status: number;
  message: string;
}
let apiErrorListener: ((info: ApiErrorTelemetry) => void) | null = null;

export function setApiErrorListener(fn: ((info: ApiErrorTelemetry) => void) | null) {
  apiErrorListener = fn;
}

function readVisitorCookie(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === VISITOR_COOKIE_NAME) {
      try {
        const val = decodeURIComponent(part.slice(idx + 1).trim());
        if (VISITOR_ID_RE.test(val)) return val;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function writeVisitorCookie(vid: string): void {
  if (typeof document === 'undefined') return;
  try {
    const secure = typeof globalThis.location !== 'undefined' && globalThis.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${VISITOR_COOKIE_NAME}=${encodeURIComponent(vid)}; path=/; max-age=31536000; SameSite=Lax${secure}`;
  } catch {
    // Cookie writes may fail in restricted sandboxes
  }
}

function createVisitorId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const raw = c?.randomUUID?.() ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `v_${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 120);
}

export function setVisitorId(vid: string): void {
  if (!VISITOR_ID_RE.test(vid)) return;
  visitorIdCache = vid;
  writeVisitorCookie(vid);
  void storage.set(VISITOR_STORAGE_KEY, vid);
}

export function getVisitorIdSync(): string {
  if (visitorIdCache) return visitorIdCache;
  const fromCookie = readVisitorCookie();
  if (fromCookie) {
    visitorIdCache = fromCookie;
    return fromCookie;
  }
  const next = createVisitorId();
  visitorIdCache = next;
  writeVisitorCookie(next);
  void storage.set(VISITOR_STORAGE_KEY, next);
  return next;
}

export async function ensureVisitorId(): Promise<string> {
  if (visitorIdCache) return visitorIdCache;
  if (visitorInitPromise) return visitorInitPromise;
  visitorInitPromise = (async () => {
    const fromCookie = readVisitorCookie();
    if (fromCookie) {
      visitorIdCache = fromCookie;
      await storage.set(VISITOR_STORAGE_KEY, fromCookie);
      return fromCookie;
    }
    const stored = await storage.get(VISITOR_STORAGE_KEY);
    if (stored && VISITOR_ID_RE.test(stored)) {
      visitorIdCache = stored;
      writeVisitorCookie(stored);
      return stored;
    }
    const next = visitorIdCache ?? createVisitorId();
    visitorIdCache = next;
    writeVisitorCookie(next);
    await storage.set(VISITOR_STORAGE_KEY, next);
    return next;
  })().finally(() => {
    visitorInitPromise = null;
  });
  return visitorInitPromise;
}

const configuredApiUrl: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'https://testwise.duckdns.org';

// A phone opening the laptop's preview (LAN or Tailscale) must call the laptop, not its own localhost.
export const API_URL: string = (() => {
  let url: URL;
  try {
    url = new URL(configuredApiUrl);
  } catch {
    return configuredApiUrl;
  }
  if (['localhost', '127.0.0.1'].includes(url.hostname)) {
    const webHost = typeof window !== 'undefined' ? window.location?.hostname : undefined;
    let metroHost: string | undefined;
    const rawHostUri = Constants.expoConfig?.hostUri;
    if (rawHostUri) {
      try {
        metroHost = new URL(`http://${rawHostUri}`).hostname;
      } catch {
        metroHost = rawHostUri.split(':')[0];
      }
    }
    const resolvedHost = webHost || metroHost;
    if (resolvedHost && !['localhost', '127.0.0.1'].includes(resolvedHost)) {
      url.hostname = resolvedHost;
      return url.toString().replace(/\/$/, '');
    }
  }
  return configuredApiUrl;
})();

/** Resolve relative `/uploads/...` or dev `localhost` upload URLs cleanly against `API_URL`. */
export function resolveMediaUrl(uri: string | null | undefined): string | null {
  if (!uri) return null;
  const trimmed = uri.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return `${API_URL}${trimmed}`;
  const localMatch = trimmed.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/.*)$/i);
  if (localMatch?.[1]) return `${API_URL}${localMatch[1]}`;
  return trimmed;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public issues: { path: string; message: string }[] = [],
    /** Machine code and extra fields from the server body, e.g. PROCTOR_CHECK_REQUIRED + mode. */
    public code?: string,
    public data?: Record<string, unknown>,
  ) {
    super(message);
  }

  /** Server request id (also in the `x-request-id` header): quote it to support to find the exact server log line. */
  requestId?: string;

  /** True for failures worth retrying or waiting out: no connection, timeout, overload (429/502/503/504). */
  get transient() {
    return this.status === 0 || this.status === 429 || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

const REQUEST_TIMEOUT_MS = Number(process.env.EXPO_PUBLIC_API_TIMEOUT_MS) || 12_000;
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const MAX_RETRIES = 2;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Delay before retry n (0-based): the server's Retry-After if given (capped), otherwise exponential backoff with jitter. */
function backoffMs(attempt: number, res?: Response | null) {
  const ra = Number(res?.headers.get('retry-after'));
  if (Number.isFinite(ra) && ra > 0) return Math.min(ra, 5) * 1000;
  return 400 * 2 ** attempt + Math.random() * 250;
}

/** fetch with a timeout, so a dead mobile connection fails instead of hanging the screen forever. */
async function fetchWithTimeout(url: string, init: RequestInit) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  const isWeb = typeof window !== 'undefined' && typeof document !== 'undefined';
  try {
    return await fetch(url, {
      ...init,
      ...(isWeb && url.startsWith(API_URL) ? { credentials: 'include' as RequestCredentials } : {}),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

let tokens: Tokens | null = null;
let onSignedOut: (() => void) | null = null;

export async function loadTokens() {
  const raw = await storage.get(TOKEN_KEY);
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed === null) { tokens = null; return null; }
    if (typeof parsed !== 'object' || !('accessToken' in parsed) || !('refreshToken' in parsed) ||
      typeof parsed.accessToken !== 'string' || !parsed.accessToken || typeof parsed.refreshToken !== 'string' || !parsed.refreshToken) throw new Error('Invalid stored session');
    tokens = { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
  } catch {
    tokens = null;
    await storage.remove(TOKEN_KEY);
  }
  return tokens;
}

export async function saveSession(r: AuthResponse) {
  tokens = { accessToken: r.accessToken, refreshToken: r.refreshToken };
  await storage.set(TOKEN_KEY, JSON.stringify(tokens));
}

export async function clearSession() {
  const rt = tokens?.refreshToken;
  tokens = null;
  await storage.remove(TOKEN_KEY);
  if (rt) {
    fetch(`${API_URL}/v1/auth/logout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: rt }) }).catch(() => undefined);
  }
}

/** Current access token, refreshed first if it is close to expiry (used by the duel socket). */
export async function freshAccessToken(): Promise<string | null> {
  if (!tokens) return null;
  try {
    const payload = JSON.parse(atob(tokens.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp: number };
    if (payload.exp * 1000 - Date.now() < 60_000) await refresh(); // a transient failure keeps the current token; the server decides
  } catch {
    /* malformed token: let the server reject it */
  }
  return tokens?.accessToken ?? null;
}

export function getAccessTokenSync(): string | null {
  return tokens?.accessToken ?? null;
}

export function setSignedOutHandler(fn: () => void) {
  onSignedOut = fn;
}

type RefreshResult = 'ok' | 'rejected' | 'unavailable';
let refreshing: Promise<RefreshResult> | null = null;

/**
 * 'rejected' only when the server definitively refuses the refresh token (400/401/403): that is the one case to sign out.
 * A network failure, timeout, 429 or 5xx means "try again later" and must NOT end the session (a student mid-exam would
 * otherwise be thrown to the login screen by one dropped packet at the moment their 15-minute token expires).
 */
async function refresh(): Promise<RefreshResult> {
  if (!tokens) return 'rejected';
  refreshing ??= (async (): Promise<RefreshResult> => {
    try {
      const res = await fetchWithTimeout(`${API_URL}/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokens!.refreshToken }),
      });
      if (res.status === 400 || res.status === 401 || res.status === 403) return 'rejected';
      if (!res.ok) return 'unavailable';
      await saveSession((await res.json()) as AuthResponse);
      return 'ok';
    } catch {
      return 'unavailable';
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; auth?: boolean; /** Safe to repeat (the server de-duplicates it): enables automatic retry on transient failures. GETs always are. */ idempotent?: boolean } = {},
  retry = true,
): Promise<T> {
  const method = init.method ?? 'GET';
  const canRetry = method === 'GET' || init.idempotent === true;
  const headers: Record<string, string> = {
    accept: 'application/json',
    'x-visitor-id': getVisitorIdSync(),
  };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.auth !== false && tokens) headers.authorization = `Bearer ${tokens.accessToken}`;

  let res: Response | null = null;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetchWithTimeout(`${API_URL}${path}`, { method, headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
    } catch {
      res = null; // offline, DNS failure, or timeout
    }
    const transient = res === null || RETRYABLE_STATUS.has(res.status);
    if (!transient || !canRetry || attempt >= MAX_RETRIES) break;
    await sleep(backoffMs(attempt, res));
  }
  const emitApiError = (status: number, message: string) => {
    if (!path.startsWith('/v1/telemetry')) {
      apiErrorListener?.({ path, method, status, message });
    }
  };
  if (!res) {
    emitApiError(0, 'offline');
    throw new ApiError('offline', 0);
  }

  const responseVisitorId = res.headers?.get?.('x-visitor-id');
  if (responseVisitorId) setVisitorId(responseVisitorId);

  if (res.status === 401 && retry && tokens && init.auth !== false) {
    const outcome = await refresh();
    if (outcome === 'ok') return api<T>(path, init, false);
    if (outcome === 'rejected') {
      await clearSession();
      onSignedOut?.();
    } else {
      // Could not reach the server to refresh: keep the session and report a retryable failure instead of signing out.
      emitApiError(0, 'offline');
      throw new ApiError('offline', 0);
    }
  }
  if (!res.ok) {
    let body: { message?: string | string[]; issues?: { path: string; message: string }[]; code?: string; mode?: string; requestId?: string } = {};
    try {
      body = await res.json();
    } catch {
      /* not JSON (e.g. a proxy error page) */
    }
    const msg = Array.isArray(body.message) ? body.message.join(', ') : body.message ?? res.statusText;
    const err = new ApiError(msg, res.status, body.issues, body.code, body as Record<string, unknown>);
    err.requestId = body.requestId ?? res.headers.get('x-request-id') ?? undefined;
    emitApiError(res.status, msg);
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ---------- Exam Hub & Mistakes Notebook Helpers ----------

export function fetchExamHub(slug: string): Promise<ExamHubDto> {
  return api<ExamHubDto>(`/v1/exams/${encodeURIComponent(slug)}/hub`);
}

export async function toggleExamFollow(slug: string, following?: boolean): Promise<{ userFollowing: boolean }> {
  const res = await api<{ userFollowing?: boolean; followed?: boolean; following?: boolean }>(
    `/v1/exams/${encodeURIComponent(slug)}/follow`,
    {
      method: 'POST',
      body: following !== undefined ? { following } : {},
    },
  );
  return { userFollowing: Boolean(res.userFollowing ?? res.followed ?? res.following ?? following ?? true) };
}

export function fetchExamPyqs(slug: string, queryString?: string): Promise<ExamHubPyqsPageDto> {
  const qs = queryString ? `?${queryString}` : '';
  return api<ExamHubPyqsPageDto>(`/v1/exams/${encodeURIComponent(slug)}/pyqs${qs}`);
}

export async function fetchNotebook(queryString?: string): Promise<NotebookListResponseDto> {
  const qs = queryString ? `?${queryString}` : '';
  try {
    return await api<NotebookListResponseDto>(`/v1/notebook${qs}`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return api<NotebookListResponseDto>(`/v1/notebook/entries${qs}`);
    }
    throw err;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += chars[(triple >> 18) & 63];
    out += chars[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? chars[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? chars[triple & 63] : '=';
  }
  return out;
}

function parseFilenameFromDisposition(header: string | null, fallback = 'testwise-mistakes-notebook.pdf'): string {
  if (!header) return fallback;
  const utf8 = header.match(/filename\*=UTF-8''([^;\s]+)/i);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]).replace(/["/\\]/g, '');
    } catch {
      /* ignore malformed */
    }
  }
  const plain = header.match(/filename="?([^";\n]+)"?/i);
  if (plain?.[1]) return plain[1].trim().replace(/[/\\]/g, '');
  return fallback;
}

function loadOptionalNativeModule<T>(moduleName: string): T | null {
  try {
    const dynamicRequire = Function('m', 'return typeof require === "function" ? require(m) : null') as (
      m: string,
    ) => T | null;
    return dynamicRequire(moduleName);
  } catch {
    return null;
  }
}

/** Downloads a branded Mistakes Notebook PDF from the server (Web Blob download + Native share sheet). */
export async function downloadNotebookPdf(
  payload: NotebookPdfExportInput,
): Promise<{ filename: string; method: 'web_blob' | 'native_share' }> {
  let token = await freshAccessToken();
  const buildHeaders = (bearer: string | null): Record<string, string> => ({
    accept: 'application/pdf, application/json',
    'content-type': 'application/json',
    'x-visitor-id': getVisitorIdSync(),
    ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
  });

  const url = `${API_URL}/v1/notebook/export/pdf`;
  const bodyStr = JSON.stringify(payload);

  let res: Response | null = null;
  try {
    res = await fetchWithTimeout(url, { method: 'POST', headers: buildHeaders(token), body: bodyStr });
  } catch {
    throw new ApiError('offline', 0);
  }

  if (res.status === 401 && tokens) {
    const outcome = await refresh();
    if (outcome === 'ok') {
      token = getAccessTokenSync();
      res = await fetchWithTimeout(url, { method: 'POST', headers: buildHeaders(token), body: bodyStr });
    } else if (outcome === 'rejected') {
      await clearSession();
      onSignedOut?.();
    } else {
      throw new ApiError('offline', 0);
    }
  }

  if (!res.ok) {
    let errBody: { message?: string | string[]; code?: string } = {};
    try {
      errBody = await res.json();
    } catch {
      /* ignore non-json error */
    }
    const msg = Array.isArray(errBody.message) ? errBody.message.join(', ') : errBody.message ?? res.statusText;
    throw new ApiError(msg || 'Failed to generate PDF', res.status, [], errBody.code);
  }

  const filename = parseFilenameFromDisposition(res.headers?.get?.('content-disposition') ?? null);

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
    return { filename, method: 'web_blob' };
  }

  const buffer = await res.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);

  interface FsModule {
    cacheDirectory?: string | null;
    documentDirectory?: string | null;
    EncodingType?: { Base64?: string };
    writeAsStringAsync?: (uri: string, content: string, options?: { encoding?: string }) => Promise<void>;
  }
  interface SharingModule {
    isAvailableAsync?: () => Promise<boolean>;
    shareAsync?: (uri: string, options?: { mimeType?: string; dialogTitle?: string; UTI?: string }) => Promise<void>;
  }

  const fs = loadOptionalNativeModule<FsModule>('expo-file-system');
  const sharing = loadOptionalNativeModule<SharingModule>('expo-sharing');
  const dir = fs?.cacheDirectory ?? fs?.documentDirectory;
  if (fs?.writeAsStringAsync && dir) {
    const fileUri = `${dir}${filename}`;
    await fs.writeAsStringAsync(fileUri, base64, {
      encoding: fs.EncodingType?.Base64 ?? 'base64',
    });
    if (sharing?.shareAsync && (!sharing.isAvailableAsync || (await sharing.isAvailableAsync()))) {
      await sharing.shareAsync(fileUri, {
        mimeType: 'application/pdf',
        dialogTitle: filename,
        UTI: 'com.adobe.pdf',
      });
      return { filename, method: 'native_share' };
    }
    await Share.share({ title: filename, url: fileUri });
    return { filename, method: 'native_share' };
  }

  const dataUri = `data:application/pdf;base64,${base64}`;
  await Share.share({ title: filename, url: dataUri, message: filename });
  return { filename, method: 'native_share' };
}
