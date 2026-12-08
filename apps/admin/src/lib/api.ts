import { recordDiagnostic, setTelemetrySender, type DiagnosticEntry } from './diagnostics';

const configuredApiUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';
const apiUrl = new URL(configuredApiUrl);
if (['localhost', '127.0.0.1'].includes(apiUrl.hostname)) apiUrl.hostname = window.location.hostname;
export const API_BASE = apiUrl.toString().replace(/\/$/, '');
const BASE = API_BASE;

/** Resolve relative `/uploads/...` or dev `localhost` upload URLs cleanly against `API_BASE`. */
export function resolveMediaUrl(uri?: string | null): string {
  if (!uri) return '';
  const trimmed = uri.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return `${API_BASE}${trimmed}`;
  const localMatch = trimmed.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/.*)$/i);
  if (localMatch?.[1]) return `${API_BASE}${localMatch[1]}`;
  return trimmed;
}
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
    return await fetch(url, { credentials: 'include', ...init, signal: ctrl.signal });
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

export async function downloadWithAuth(path: string, filename: string, retry = true): Promise<void> {
  const headers = new Headers();
  if (session) headers.set('authorization', `Bearer ${session.accessToken}`);
  let res: Response;
  try {
    res = await fetchWithTimeout(`${BASE}${path}`, { method: 'GET', headers });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, null);
  }
  if (res.status === 401 && retry && session) {
    const outcome = await refresh();
    if (outcome === 'ok') return downloadWithAuth(path, filename, false);
    if (outcome === 'unavailable') throw new ApiError('The server is busy. Your session is kept; please try again in a moment.', 0, null);
  }
  if (!res.ok) throw await parseError(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function download(path: string, fileName: string) {
  return downloadWithAuth(path, fileName);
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

/** Format a millisecond duration cleanly as `Xh Ym Zs` / `Ym Zs` / `Zs` for tabular telemetry tables. */
export function formatDurationHms(ms?: number | null): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return '<1s';
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export interface TopClickedElement {
  elementId: string;
  route?: string;
  elementTag?: string | null;
  label?: string | null;
  clicks?: number;
  clickCount?: number;
  uniqueUsers?: number;
  lastClickedAt?: string | null;
}

export interface PageDwellStat {
  route: string;
  visitCount?: number;
  visits?: number;
  visitors?: number;
  totalActiveMs: number;
  avgDwellMs?: number;
  maxScrollDepth: number;
  clickCount: number;
  lastVisitedAt?: string | null;
  topElements?: Array<{ elementId: string; label?: string | null; clicks: number }>;
}

export interface AnalyticsRecentSearch {
  id?: string;
  query: string;
  route?: string | null;
  filters?: Record<string, unknown> | null;
  resultCount?: number | null;
  createdAt?: string | null;
}

export interface PetPsychologyProfile {
  openness: number;
  conscientiousness: number;
  extraversion: number;
  agreeableness: number;
  neuroticism: number;
  competitiveness: number;
  lossAversion: number;
  instantGratification: number;
  segment: string;
  persona: string;
  confidence: number;
  sampleCount: number;
  updatedAt?: string;
}

export interface PetDeliveryRecord {
  id: string;
  sourceKind?: string;
  sourceId?: string;
  actionId?: string | null;
  variantId?: string | null;
  route?: string | null;
  shownAt?: string | null;
  clickedAt?: string | null;
  dismissedAt?: string | null;
  ignoredAt?: string | null;
  status?: string | null;
  createdAt?: string | null;
}

export interface PetAttributionRecord {
  id: string;
  sourceKind?: string;
  sourceId?: string;
  conversionKind?: string;
  conversionType?: string;
  revenuePaise?: number;
  cashPaise?: number;
  amountPaise?: number;
  coinSpend?: number;
  orderId?: string | null;
  attributedAt?: string | null;
  createdAt?: string | null;
}

export interface PetUserSummary {
  deliveriesCount?: number;
  shownCount?: number;
  clicksCount?: number;
  dismissalsCount?: number;
  attributionsCount?: number;
  conversionsCount?: number;
  attributedRevenuePaise?: number;
  cashRevenuePaise?: number;
  coinSpend?: number;
  lastShownAt?: string | null;
  lastAttributedAt?: string | null;
  recentDeliveries?: PetDeliveryRecord[];
  recentAttributions?: PetAttributionRecord[];
}

export interface VisitorSessionSummary {
  id: string;
  visitorId: string;
  sessionId: string;
  userId: string | null;
  ip: string;
  userAgent: string | null;
  deviceFingerprint: string | null;
  firstRoute: string;
  lastRoute: string;
  pageViews: number;
  clickCount: number;
  durationMs: number;
  activeMs?: number;
  source?: string | null;
  startedAt: string;
  lastSeenAt: string;
}

export interface AnalyticsOverviewPayload {
  activeUsers: number;
  eventsPerSecond: number;
  topRoutes: { route: string; count: number }[];
  totalActiveMs?: number;
  avgDwellMs?: number;
  topClickedElements?: TopClickedElement[];
  recentSessions?: VisitorSessionSummary[];
}

export interface AnalyticsPageSummary {
  route: string;
  visitors: number;
  visits: number;
  totalActiveMs: number;
  avgDwellMs: number;
  maxScrollDepth: number;
  clickCount: number;
  topElements: { elementId: string; label?: string | null; clicks: number }[];
}

export interface AnalyticsElementStat {
  route: string;
  elementId: string;
  elementTag?: string | null;
  label?: string | null;
  uniqueUsers: number;
  clickCount: number;
  lastClickedAt: string | null;
}

export type HeatmapBreakpoint = 'all' | 'desktop' | 'mobile';

export interface HeatmapPoint {
  x: number;
  y: number;
  count: number;
}

export interface HeatmapPayload {
  route: string;
  breakpoint?: HeatmapBreakpoint;
  points?: HeatmapPoint[];
  clicks?: HeatmapPoint[];
  scrollDepth: { depth: number; users: number }[];
  elements?: TopClickedElement[];
}

export interface CollectiveFunnelDriver {
  funnel?: string;
  name?: string;
  category?: string;
  label?: string;
  action?: string;
  users?: number;
  conversions?: number;
  count?: number;
  clicks?: number;
  impressions?: number;
  conversionRate?: number;
  ratePct?: number;
  revenuePaise?: number;
  avgDwellMs?: number;
  topRoute?: string;
}

export interface CollectiveElementDriver {
  elementId: string;
  route?: string;
  elementTag?: string | null;
  label?: string | null;
  funnel?: string;
  category?: string;
  clicks?: number;
  clickCount?: number;
  conversions?: number;
  conversionRate?: number;
  ratePct?: number;
  lift?: number;
  revenuePaise?: number;
}

export type CollectiveOptimalTiming =
  | Record<string, unknown>
  | Array<Record<string, unknown>>;

export interface CollectiveTrainingSummary {
  usersProfiled?: number;
  telemetryEventsProcessed?: number;
  dwellRoutesAnalyzed?: number;
  elementSignalsAnalyzed?: number;
  deliveriesProcessed?: number;
  attributionsProcessed?: number;
  previousVersion?: number;
  topFunnels?: CollectiveFunnelDriver[] | Record<string, CollectiveFunnelDriver>;
  elementConversionDrivers?: CollectiveElementDriver[] | Record<string, CollectiveElementDriver>;
}

export interface CollectiveModelResponse {
  version: number;
  modelVersion?: number;
  status: string;
  sampleCount: number;
  explorationRate: number;
  trainedAt: string;
  arms: Record<
    string,
    {
      pulls: number;
      rewards: number;
      avgReward: number;
      ucb: number;
      impressions: number;
      clicks: number;
      conversions: number;
      dismissals: number;
      revenuePaise: number;
      context: string;
      action: string;
    }
  >;
  segmentResponseRates?: Record<string, Record<string, number>>;
  trainingSummary?: CollectiveTrainingSummary;
  optimalTiming?: CollectiveOptimalTiming;
}

/** Fetch 24h analytics overview (active users, dwell, top elements, real app sessions), falling back to live/sessions if needed. */
export async function getAnalyticsOverview(hours = 24): Promise<AnalyticsOverviewPayload> {
  try {
    return await api<AnalyticsOverviewPayload>(`/v1/admin/enterprise/analytics/overview?hours=${hours}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
      const [live, sessions] = await Promise.all([
        api<{ activeUsers: number; eventsPerSecond: number; topRoutes: { route: string; count: number }[] }>(
          '/v1/admin/enterprise/analytics/live',
        ),
        api<VisitorSessionSummary[]>('/v1/admin/enterprise/analytics/sessions'),
      ]);
      const appSessions = sessions.some((s) => s.source === 'app')
        ? sessions.filter((s) => s.source === 'app')
        : sessions;
      return {
        ...live,
        recentSessions: appSessions,
      };
    }
    throw err;
  }
}

/** Fetch per-route dwell, scroll depth, and element click summaries. */
export async function getAnalyticsPages(days = 30): Promise<AnalyticsPageSummary[]> {
  const res = await api<AnalyticsPageSummary[] | { pages?: AnalyticsPageSummary[]; items?: AnalyticsPageSummary[] }>(
    `/v1/admin/enterprise/analytics/pages?days=${days}`,
  );
  if (Array.isArray(res)) return res;
  return res?.pages ?? res?.items ?? [];
}

/** Fetch filterable element click leaderboard across routes. */
export async function getAnalyticsElements(options: { days?: number; route?: string } = {}): Promise<AnalyticsElementStat[]> {
  const params = new URLSearchParams({ days: String(options.days ?? 30) });
  if (options.route?.trim()) params.set('route', options.route.trim());
  const res = await api<AnalyticsElementStat[] | { elements?: AnalyticsElementStat[]; items?: AnalyticsElementStat[] }>(
    `/v1/admin/enterprise/analytics/elements?${params.toString()}`,
  );
  if (Array.isArray(res)) return res;
  return res?.elements ?? res?.items ?? [];
}

/** Fetch route click/scroll heatmap filtered by desktop/mobile/all breakpoint. */
export async function getRouteHeatmap(route: string, breakpoint: HeatmapBreakpoint = 'all'): Promise<HeatmapPayload> {
  const trimmed = route.trim() || '/home';
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const params = new URLSearchParams({
    route: normalized,
    breakpoint,
  });
  const res = await api<HeatmapPayload>(
    `/v1/admin/enterprise/analytics/heatmap/${encodeURIComponent(normalized)}?${params.toString()}`,
  );
  const points = res.points ?? res.clicks ?? [];
  return {
    ...res,
    points,
    clicks: points,
    scrollDepth: res.scrollDepth ?? [],
    elements: res.elements ?? [],
  };
}

/** Trigger collective Pet ML training (`POST /train`, fallback `/retrain` on 404/405). */
export async function trainPetCollectiveModel(): Promise<CollectiveModelResponse> {
  try {
    return await api<CollectiveModelResponse>('/v1/admin/pet/collective-model/train', {
      method: 'POST',
    });
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
      return api<CollectiveModelResponse>('/v1/admin/pet/collective-model/retrain', {
        method: 'POST',
      });
    }
    throw err;
  }
}
