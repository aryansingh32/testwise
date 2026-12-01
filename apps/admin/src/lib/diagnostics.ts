export type DiagnosticKind = 'api' | 'api_error' | 'config_conflict' | 'validation' | 'ui_error';

export interface DiagnosticEntry {
  id: string;
  ts: string;
  kind: DiagnosticKind;
  route: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  requestId?: string;
  action?: string;
  message: string;
  details?: string[];
}

const STORAGE_KEY = 'tw_admin_diag_v1';
const MAX_ENTRIES = 150;
const listeners = new Set<() => void>();

function readInitial(): DiagnosticEntry[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

let entries: DiagnosticEntry[] = typeof window !== 'undefined' ? readInitial() : [];
let telemetrySender: ((entry: DiagnosticEntry) => void) | null = null;
let lastErrorKey = '';
let lastErrorAt = 0;

function sanitizePath(raw: string): string {
  return raw.split('?')[0].slice(0, 160);
}

function sanitizeText(raw: string): string {
  return raw.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]').slice(0, 400);
}

function persist() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
  } catch {
    /* ignore storage quota limits */
  }
  listeners.forEach((fn) => fn());
}

export function setTelemetrySender(fn: ((entry: DiagnosticEntry) => void) | null) {
  telemetrySender = fn;
}

export function recordDiagnostic(input: Omit<DiagnosticEntry, 'id' | 'ts' | 'route'> & { route?: string; reportToServer?: boolean }) {
  const route = sanitizePath(input.route ?? (typeof window !== 'undefined' ? window.location.pathname : '/'));
  const entry: DiagnosticEntry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    kind: input.kind,
    route,
    ...(input.method && { method: input.method }),
    ...(input.path && { path: sanitizePath(input.path) }),
    ...(typeof input.status === 'number' && { status: input.status }),
    ...(typeof input.durationMs === 'number' && { durationMs: Math.round(input.durationMs) }),
    ...(input.requestId && { requestId: input.requestId.slice(0, 80) }),
    ...(input.action && { action: input.action.slice(0, 120) }),
    message: sanitizeText(input.message || 'Unknown event'),
    ...(input.details?.length && { details: input.details.slice(0, 12).map((d) => sanitizeText(d).slice(0, 200)) }),
  };

  entries = [...entries.slice(-(MAX_ENTRIES - 1)), entry];
  persist();

  if (input.reportToServer && telemetrySender && entry.kind !== 'api') {
    const key = `${entry.kind}:${entry.route}:${entry.status ?? ''}:${entry.message}`;
    const now = Date.now();
    if (key !== lastErrorKey || now - lastErrorAt > 4000) {
      lastErrorKey = key;
      lastErrorAt = now;
      telemetrySender(entry);
    }
  }
  return entry;
}

export function getDiagnostics(): DiagnosticEntry[] {
  return entries;
}

export function clearDiagnostics() {
  entries = [];
  persist();
}

export function subscribeDiagnostics(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function summarizeDiagnostics(list: DiagnosticEntry[] = entries) {
  const apiRows = list.filter((e) => e.kind === 'api' || e.kind === 'api_error');
  const latencies = apiRows.map((e) => e.durationMs ?? 0).filter((n) => n > 0).sort((a, b) => a - b);
  const p50 = latencies.length ? latencies[Math.floor(latencies.length * 0.5)] : 0;
  const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;
  const errorCount = list.filter((e) => e.kind !== 'api').length;
  return { totalEvents: list.length, apiCalls: apiRows.length, errorCount, p50Ms: p50, p95Ms: p95 };
}

export function formatDiagnosticsBundle(extra?: Record<string, unknown>) {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      route: typeof window !== 'undefined' ? window.location.pathname : '/',
      theme: typeof document !== 'undefined' ? document.documentElement.dataset.theme ?? 'system' : 'unknown',
      summary: summarizeDiagnostics(),
      ...extra,
      entries: entries.slice(-80),
    },
    null,
    2,
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    recordDiagnostic({
      kind: 'ui_error',
      action: 'window.error',
      message: event.message || String(event.error ?? 'Uncaught runtime error'),
      reportToServer: true,
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'Unhandled promise rejection';
    recordDiagnostic({
      kind: 'ui_error',
      action: 'window.unhandledrejection',
      message: msg,
      reportToServer: true,
    });
  });
}
