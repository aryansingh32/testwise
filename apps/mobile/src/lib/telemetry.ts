import type { UserTelemetryEventInput } from '@testwise/shared';
import { AppState, Dimensions, Platform } from 'react-native';
import {
  API_URL,
  ApiError,
  api,
  ensureVisitorId,
  getAccessTokenSync,
  getVisitorIdSync,
  setApiErrorListener,
} from './api';
import { storage } from './storage';

const TELEMETRY_SESSION_KEY = 'tw_telemetry_session';
const DEVICE_FP_KEY = 'tw_device_fp';
const FLUSH_INTERVAL_MS = 5_000;
const DWELL_EMIT_INTERVAL_MS = 15_000;
const HEARTBEAT_INTERVAL_MS = 30_000;
const ACTIVITY_IDLE_WINDOW_MS = 60_000;
const CLICK_THROTTLE_MS = 150;
const ANCHOR_CLICK_DEDUPE_MS = 50;
const SCROLL_THROTTLE_MS = 120;
const MAX_QUEUE_SIZE = 200;
const FLUSH_BATCH_SIZE = 15;
const SCROLL_MILESTONES = [25, 50, 75, 100] as const;

let started = false;
let telemetryConsentEnabled = true;
let sessionIdCache: string | null = null;
let deviceFingerprintCache: string | null = null;
let deviceFpInitPromise: Promise<string> | null = null;
let sessionStartedAt = Date.now();
let currentRoute = '/';
let activeRoute = '/';
let activeSubTab: string | undefined;
let pageActiveStartedAt = Date.now();
let lastActivityAt = Date.now();
let lastDwellTickAt = Date.now();
let totalActiveAppMs = 0;
let pendingPageActiveMs = 0;
let maxScrollDepthOnPage = 0;
let hasTrackedInitialRoute = false;
let flushing = false;
let lastClickAt = 0;
let lastWebDomClickAt = 0;
let lastAnchorClickAt = 0;
let lastScrollEvalAt = 0;

const queue: UserTelemetryEventInput[] = [];
const reachedScrollMilestones = new Set<number>();

let flushTimer: ReturnType<typeof setInterval> | null = null;
let dwellTimer: ReturnType<typeof setInterval> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let cleanupListeners: (() => void) | null = null;

function createTelemetrySessionId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const raw = c?.randomUUID?.() ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `ts_${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 120);
}

function createRandomHex(bytes = 16): string {
  const c = (globalThis as {
    crypto?: { randomUUID?: () => string; getRandomValues?: (arr: Uint8Array) => Uint8Array };
  }).crypto;
  if (typeof c?.getRandomValues === 'function') {
    const buf = new Uint8Array(bytes);
    c.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  if (typeof c?.randomUUID === 'function') {
    return c.randomUUID().replace(/-/g, '') + Math.random().toString(16).slice(2, 10);
  }
  const partA = Math.random().toString(16).slice(2).padEnd(13, '0');
  const partB = Math.random().toString(16).slice(2).padEnd(13, '0');
  const partC = Date.now().toString(16);
  return `${partC}${partA}${partB}`.slice(0, 32);
}

function createDeviceFingerprint(): string {
  const hex = createRandomHex(16);
  return `fp_${Platform.OS}_${hex}`.slice(0, 160);
}

function isValidDeviceFingerprint(raw: string | null | undefined): raw is string {
  return typeof raw === 'string' && raw.length >= 24 && raw.length <= 160 && /^[a-zA-Z0-9_:-]+$/.test(raw);
}

export async function ensureDeviceFingerprint(): Promise<string> {
  if (deviceFingerprintCache) return deviceFingerprintCache;
  if (deviceFpInitPromise) return deviceFpInitPromise;
  deviceFpInitPromise = (async () => {
    try {
      const stored = await storage.get(DEVICE_FP_KEY);
      if (isValidDeviceFingerprint(stored)) {
        deviceFingerprintCache = stored;
        return stored;
      }
    } catch {
      // ignore storage read error
    }
    const next = deviceFingerprintCache ?? createDeviceFingerprint();
    deviceFingerprintCache = next;
    try {
      await storage.set(DEVICE_FP_KEY, next);
    } catch {
      // ignore storage write error
    }
    return next;
  })().finally(() => {
    deviceFpInitPromise = null;
  });
  return deviceFpInitPromise;
}

function getDeviceFingerprintSync(): string {
  if (deviceFingerprintCache) return deviceFingerprintCache;
  if (Platform.OS === 'web' && typeof globalThis.localStorage !== 'undefined') {
    try {
      const existing = globalThis.localStorage.getItem(DEVICE_FP_KEY);
      if (isValidDeviceFingerprint(existing)) {
        deviceFingerprintCache = existing;
        return existing;
      }
    } catch {
      // localStorage unavailable
    }
  }
  const next = createDeviceFingerprint();
  deviceFingerprintCache = next;
  void storage.set(DEVICE_FP_KEY, next);
  return next;
}

function getSessionIdSync(): string {
  if (sessionIdCache) return sessionIdCache;
  if (Platform.OS === 'web' && typeof globalThis.sessionStorage !== 'undefined') {
    try {
      const existing = globalThis.sessionStorage.getItem(TELEMETRY_SESSION_KEY);
      if (existing && /^[a-zA-Z0-9_-]{8,120}$/.test(existing)) {
        sessionIdCache = existing;
        return existing;
      }
      const next = createTelemetrySessionId();
      globalThis.sessionStorage.setItem(TELEMETRY_SESSION_KEY, next);
      sessionIdCache = next;
      return next;
    } catch {
      // sessionStorage unavailable
    }
  }
  const next = createTelemetrySessionId();
  sessionIdCache = next;
  void storage.set(TELEMETRY_SESSION_KEY, next);
  return next;
}

function getViewportDimensions(): { viewportW: number; viewportH: number } {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return {
      viewportW: Math.max(0, Math.min(10_000, Math.round(window.innerWidth || 0))),
      viewportH: Math.max(0, Math.min(10_000, Math.round(window.innerHeight || 0))),
    };
  }
  const dims = Dimensions.get('window');
  return {
    viewportW: Math.max(0, Math.min(10_000, Math.round(dims.width || 0))),
    viewportH: Math.max(0, Math.min(10_000, Math.round(dims.height || 0))),
  };
}

function normalizeRoute(route: string): string {
  const clean = (route || '/').trim();
  return (clean.startsWith('/') ? clean : `/${clean}`).slice(0, 300);
}

function isAppForegrounded(): boolean {
  if (Platform.OS === 'web') {
    return typeof document === 'undefined' || document.visibilityState === 'visible';
  }
  return AppState.currentState === 'active';
}

function accumulateActiveTime(now = Date.now()): void {
  const dt = Math.max(0, now - lastDwellTickAt);
  const sliceStart = lastDwellTickAt;
  lastDwellTickAt = now;

  if (!started || !telemetryConsentEnabled || dt <= 0 || !isAppForegrounded()) return;

  const activeWindowEnd = lastActivityAt + ACTIVITY_IDLE_WINDOW_MS;
  if (activeWindowEnd <= sliceStart) return;

  const activeMs = Math.min(ACTIVITY_IDLE_WINDOW_MS, Math.max(0, Math.min(now, activeWindowEnd) - sliceStart));
  if (activeMs > 0) {
    totalActiveAppMs += activeMs;
    pendingPageActiveMs += activeMs;
  }
}

export function markTelemetryActivity(now = Date.now()): void {
  accumulateActiveTime(now);
  lastActivityAt = now;
}

function enqueue(event: Omit<UserTelemetryEventInput, 'visitorId' | 'sessionId' | 'timestamp'>): void {
  if (!telemetryConsentEnabled) return;
  const entry: UserTelemetryEventInput = {
    ...event,
    route: normalizeRoute(event.route || activeRoute || currentRoute),
    ...(event.tab ? { tab: event.tab.trim().slice(0, 60) } : activeSubTab ? { tab: activeSubTab } : {}),
    visitorId: getVisitorIdSync(),
    sessionId: getSessionIdSync(),
    deviceFingerprint: event.deviceFingerprint ?? getDeviceFingerprintSync(),
    timestamp: new Date().toISOString(),
  };

  if (queue.length >= MAX_QUEUE_SIZE) {
    queue.shift();
  }
  queue.push(entry);

  if (queue.length >= FLUSH_BATCH_SIZE) {
    void flushTelemetry(false);
  }
}

function emitPageDwell(now = Date.now()): void {
  accumulateActiveTime(now);
  const delta = Math.round(pendingPageActiveMs);
  if (delta <= 0 || !telemetryConsentEnabled) return;

  pendingPageActiveMs = 0;
  const clampedActive = Math.min(300_000, Math.max(1, delta));
  const durationMs = Math.min(86_400_000, Math.max(0, Math.round(now - pageActiveStartedAt)));

  enqueue({
    eventType: 'page_dwell',
    route: activeRoute,
    ...(activeSubTab ? { tab: activeSubTab } : {}),
    activeMs: clampedActive,
    scrollDepth: Math.max(0, Math.min(100, Math.round(maxScrollDepthOnPage))),
    durationMs,
    meta: { totalActiveMs: Math.round(totalActiveAppMs) },
  });
}

export function setTelemetryConsent(allowed: boolean): void {
  telemetryConsentEnabled = allowed;
  if (!allowed) {
    queue.length = 0;
    pendingPageActiveMs = 0;
  } else {
    lastDwellTickAt = Date.now();
    lastActivityAt = Date.now();
  }
}

export function getTelemetryConsent(): boolean {
  return telemetryConsentEnabled;
}

export function getActiveTelemetryPage(): { route: string; subTab?: string; totalActiveMs: number } {
  return {
    route: activeRoute,
    subTab: activeSubTab,
    totalActiveMs: Math.round(totalActiveAppMs),
  };
}

export async function flushTelemetry(useKeepalive = false): Promise<void> {
  if (!telemetryConsentEnabled) {
    queue.length = 0;
    return;
  }
  if (queue.length === 0) return;
  if (flushing && !useKeepalive) return;

  const batch = queue.splice(0, 50);
  if (batch.length === 0) return;

  if (useKeepalive && Platform.OS === 'web') {
    const body = JSON.stringify({ events: batch });
    if (typeof fetch === 'function') {
      const token = getAccessTokenSync();
      void fetch(`${API_URL}/v1/telemetry/events`, {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: {
          'content-type': 'application/json',
          'x-visitor-id': getVisitorIdSync(),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body,
      }).catch(() => {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          try {
            navigator.sendBeacon(
              `${API_URL}/v1/telemetry/events`,
              new Blob([body], { type: 'application/json' }),
            );
          } catch {
            // ignore beacon fallback failure
          }
        }
      });
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        navigator.sendBeacon(
          `${API_URL}/v1/telemetry/events`,
          new Blob([body], { type: 'application/json' }),
        );
      } catch {
        // ignore beacon failure
      }
      return;
    }
  }

  flushing = true;
  try {
    await api('/v1/telemetry/events', {
      method: 'POST',
      body: { events: batch },
    });
  } catch (err) {
    // Re-queue only on transient/network failures; drop invalid payloads so they don't loop forever.
    const transient = !(err instanceof ApiError) || err.transient;
    if (transient && queue.length + batch.length <= MAX_QUEUE_SIZE) {
      queue.unshift(...batch);
    }
  } finally {
    flushing = false;
  }
}

function isSensitiveInput(el: HTMLElement): boolean {
  const tag = el.tagName?.toLowerCase();
  if (tag === 'input') {
    const input = el as HTMLInputElement;
    const type = (input.type || '').toLowerCase();
    const auto = (input.autocomplete || '').toLowerCase();
    if (type === 'password' || auto.includes('password') || auto.includes('one-time-code') || auto.includes('cc-')) {
      return true;
    }
  }
  return Boolean(el.querySelector?.('input[type="password"], input[autocomplete*="password"]'));
}

function extractSafeClickTarget(rawTarget: EventTarget | null): {
  elementId?: string;
  elementTag?: string;
  elementText?: string;
} {
  if (!rawTarget || typeof HTMLElement === 'undefined' || !(rawTarget instanceof HTMLElement)) {
    return {};
  }

  const interactive =
    rawTarget.closest<HTMLElement>(
      'button, a, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], [data-testid], input, select, textarea',
    ) ?? rawTarget;

  const tag = interactive.tagName?.toLowerCase().slice(0, 64) || undefined;
  const rawId = interactive.getAttribute('data-testid') || interactive.id || '';
  const elementId = rawId.trim().slice(0, 160) || undefined;

  if (isSensitiveInput(interactive) || isSensitiveInput(rawTarget)) {
    return { elementId, elementTag: tag };
  }

  const interactiveTag = interactive.tagName?.toLowerCase();
  if (interactiveTag === 'input' || interactiveTag === 'textarea' || interactiveTag === 'select' || interactive.isContentEditable) {
    // Never capture form field values; only capture static aria-label if available.
    const label = interactive.getAttribute('aria-label')?.trim().slice(0, 120);
    return { elementId, elementTag: tag, ...(label ? { elementText: label } : {}) };
  }

  const aria = interactive.getAttribute('aria-label')?.trim();
  const rawText = aria || interactive.innerText || interactive.textContent || '';
  const cleanText = rawText.replace(/\s+/g, ' ').trim().slice(0, 120);

  return {
    elementId,
    elementTag: tag,
    ...(cleanText ? { elementText: cleanText } : {}),
  };
}

function handleWebClick(e: MouseEvent): void {
  const now = Date.now();
  markTelemetryActivity(now);
  if (now - lastAnchorClickAt < ANCHOR_CLICK_DEDUPE_MS) return;
  if (now - lastClickAt < CLICK_THROTTLE_MS) return;
  lastClickAt = now;
  lastWebDomClickAt = now;

  const { viewportW, viewportH } = getViewportDimensions();
  const targetInfo = extractSafeClickTarget(e.target);
  const scrollX = typeof window !== 'undefined' ? window.scrollX || window.pageXOffset || 0 : 0;
  const scrollY = typeof window !== 'undefined' ? window.scrollY || window.pageYOffset || 0 : 0;
  const rawX = typeof e.pageX === 'number' && Number.isFinite(e.pageX) ? e.pageX : (e.clientX || 0) + scrollX;
  const rawY = typeof e.pageY === 'number' && Number.isFinite(e.pageY) ? e.pageY : (e.clientY || 0) + scrollY;

  enqueue({
    eventType: 'click',
    route: activeRoute,
    ...(activeSubTab ? { tab: activeSubTab } : {}),
    ...targetInfo,
    x: Math.max(0, Math.min(20_000, Math.round(rawX))),
    y: Math.max(0, Math.min(50_000, Math.round(rawY))),
    viewportW,
    viewportH,
  });
}

function handleWebScroll(e: Event): void {
  const now = Date.now();
  markTelemetryActivity(now);
  if (now - lastScrollEvalAt < SCROLL_THROTTLE_MS) return;
  lastScrollEvalAt = now;

  if (typeof document === 'undefined' || typeof HTMLElement === 'undefined') return;
  let scrollEl: Element | null = null;
  if (e.target === document || e.target === window) {
    scrollEl = document.scrollingElement || document.documentElement;
  } else if (e.target instanceof HTMLElement) {
    scrollEl = e.target;
  }
  if (!scrollEl) return;

  const scrollableRange = scrollEl.scrollHeight - scrollEl.clientHeight;
  if (scrollableRange < 120 || scrollEl.scrollHeight <= 0) return;

  const depth = Math.min(100, Math.max(0, Math.round(((scrollEl.scrollTop + scrollEl.clientHeight) / scrollEl.scrollHeight) * 100)));
  trackTelemetryScroll(activeRoute, depth);
}

export function trackTelemetryScroll(route: string, depthPercent: number): void {
  const now = Date.now();
  markTelemetryActivity(now);
  const normRoute = normalizeRoute(route || activeRoute);
  const depth = Math.min(100, Math.max(0, Math.round(depthPercent)));
  if (normRoute === activeRoute && depth > maxScrollDepthOnPage) {
    maxScrollDepthOnPage = depth;
  }

  const { viewportW, viewportH } = getViewportDimensions();
  for (const milestone of SCROLL_MILESTONES) {
    if (depth >= milestone && !reachedScrollMilestones.has(milestone)) {
      reachedScrollMilestones.add(milestone);
      enqueue({
        eventType: 'scroll',
        route: normRoute,
        ...(activeSubTab ? { tab: activeSubTab } : {}),
        scrollDepth: milestone,
        viewportW,
        viewportH,
      });
    }
  }
}

export function trackTelemetryEvent(
  event: Omit<UserTelemetryEventInput, 'visitorId' | 'sessionId' | 'timestamp'>,
): void {
  const now = Date.now();
  markTelemetryActivity(now);

  if (event.eventType === 'click' && event.elementTag === 'PetAnchor') {
    if (now - lastAnchorClickAt < ANCHOR_CLICK_DEDUPE_MS) {
      return;
    }
    lastAnchorClickAt = now;

    // Enrich the just-captured Web DOM click within 50ms instead of logging two click events for one tap.
    if (now - lastWebDomClickAt < ANCHOR_CLICK_DEDUPE_MS) {
      for (let i = queue.length - 1; i >= 0; i--) {
        const prev = queue[i];
        if (prev.eventType === 'click' && prev.elementTag !== 'PetAnchor') {
          queue[i] = {
            ...prev,
            route: normalizeRoute(event.route || prev.route),
            elementId: event.elementId ?? prev.elementId,
            elementTag: 'PetAnchor',
            elementText: event.elementText ?? prev.elementText,
            tab: event.tab ?? prev.tab ?? activeSubTab,
            ...(event.meta || prev.meta ? { meta: { ...(prev.meta ?? {}), ...(event.meta ?? {}) } } : {}),
          };
          return;
        }
      }
    }
  }

  const { viewportW, viewportH } = getViewportDimensions();
  enqueue({
    viewportW,
    viewportH,
    ...event,
  });
}

export function trackTelemetrySearch(route: string, query: string, resultsCount?: number): void {
  const trimmed = query.trim().slice(0, 200);
  if (!trimmed) return;
  markTelemetryActivity();
  enqueue({
    eventType: 'search',
    route: normalizeRoute(route || activeRoute),
    ...(activeSubTab ? { tab: activeSubTab } : {}),
    searchQuery: trimmed,
    ...(resultsCount !== undefined ? { meta: { resultsCount } } : {}),
  });
}

export function trackTelemetryFilter(route: string, filters: Record<string, unknown>): void {
  markTelemetryActivity();
  enqueue({
    eventType: 'filter',
    route: normalizeRoute(route || activeRoute),
    ...(activeSubTab ? { tab: activeSubTab } : {}),
    meta: { filters },
  });
}

export function trackTelemetryFunnel(
  funnelName: string,
  step: string,
  route: string,
  meta?: Record<string, unknown>,
): void {
  markTelemetryActivity();
  enqueue({
    eventType: 'funnel_step',
    route: normalizeRoute(route || activeRoute),
    ...(activeSubTab ? { tab: activeSubTab } : {}),
    funnelName: funnelName.trim().slice(0, 80),
    funnelStep: step.trim().slice(0, 80),
    ...(meta ? { meta } : {}),
  });
}

export function setTelemetryPageContext(route: string, subTab?: string): void {
  const now = Date.now();
  const nextRoute = normalizeRoute(route || activeRoute);
  const nextTab = subTab?.trim().slice(0, 60) || undefined;
  if (nextRoute === activeRoute && nextTab === activeSubTab) return;

  if (hasTrackedInitialRoute) {
    emitPageDwell(now);
  }
  activeRoute = nextRoute;
  currentRoute = nextRoute;
  activeSubTab = nextTab;
  pageActiveStartedAt = now;
  maxScrollDepthOnPage = 0;
  reachedScrollMilestones.clear();
  markTelemetryActivity(now);
}

export function trackTelemetryRoute(pathname: string): void {
  const now = Date.now();
  const nextRoute = normalizeRoute(pathname);
  const { viewportW, viewportH } = getViewportDimensions();

  if (!hasTrackedInitialRoute) {
    hasTrackedInitialRoute = true;
    currentRoute = nextRoute;
    activeRoute = nextRoute;
    activeSubTab = undefined;
    pageActiveStartedAt = now;
    maxScrollDepthOnPage = 0;
    reachedScrollMilestones.clear();
    markTelemetryActivity(now);
    const referrer =
      Platform.OS === 'web' && typeof document !== 'undefined' && document.referrer
        ? document.referrer.slice(0, 500)
        : undefined;
    enqueue({
      eventType: 'page_view',
      route: nextRoute,
      viewportW,
      viewportH,
      ...(referrer ? { referrer } : {}),
    });
    return;
  }

  if (nextRoute === activeRoute) return;
  emitPageDwell(now);
  const previousRoute = activeRoute;
  currentRoute = nextRoute;
  activeRoute = nextRoute;
  activeSubTab = undefined;
  pageActiveStartedAt = now;
  maxScrollDepthOnPage = 0;
  reachedScrollMilestones.clear();
  markTelemetryActivity(now);

  enqueue({
    eventType: 'route_change',
    route: nextRoute,
    viewportW,
    viewportH,
    meta: { from: previousRoute },
  });
}

export function startTelemetry(): () => void {
  if (started) return stopTelemetry;
  started = true;
  const now = Date.now();
  sessionStartedAt = now;
  pageActiveStartedAt = now;
  lastActivityAt = now;
  lastDwellTickAt = now;
  totalActiveAppMs = 0;
  pendingPageActiveMs = 0;
  maxScrollDepthOnPage = 0;

  void ensureVisitorId();
  void ensureDeviceFingerprint();
  getSessionIdSync();

  const { viewportW, viewportH } = getViewportDimensions();
  const referrer =
    Platform.OS === 'web' && typeof document !== 'undefined' && document.referrer
      ? document.referrer.slice(0, 500)
      : undefined;

  enqueue({
    eventType: 'session_start',
    route: activeRoute,
    viewportW,
    viewportH,
    ...(referrer ? { referrer } : {}),
  });

  setApiErrorListener((info) => {
    enqueue({
      eventType: 'api_error',
      route: activeRoute,
      statusCode: Math.max(0, Math.min(999, info.status)),
      meta: {
        apiPath: info.path.slice(0, 140),
        method: info.method,
        message: info.message.slice(0, 140),
      },
    });
  });

  flushTimer = setInterval(() => {
    void flushTelemetry(false);
  }, FLUSH_INTERVAL_MS);

  dwellTimer = setInterval(() => {
    emitPageDwell(Date.now());
  }, DWELL_EMIT_INTERVAL_MS);

  heartbeatTimer = setInterval(() => {
    const ts = Date.now();
    accumulateActiveTime(ts);
    if (!isAppForegrounded()) return;
    enqueue({
      eventType: 'session_heartbeat',
      route: activeRoute,
      ...(activeSubTab ? { tab: activeSubTab } : {}),
      activeMs: Math.min(300_000, Math.round(totalActiveAppMs)),
      durationMs: Math.max(0, ts - sessionStartedAt),
    });
  }, HEARTBEAT_INTERVAL_MS);

  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
    const onInteraction = () => markTelemetryActivity(Date.now());
    const onVisibility = () => {
      const ts = Date.now();
      if (document.visibilityState === 'hidden') {
        emitPageDwell(ts);
        enqueue({
          eventType: 'session_heartbeat',
          route: activeRoute,
          ...(activeSubTab ? { tab: activeSubTab } : {}),
          durationMs: Math.max(0, ts - sessionStartedAt),
        });
        void flushTelemetry(true);
      } else {
        lastDwellTickAt = ts;
        lastActivityAt = ts;
      }
    };
    const onPageHide = () => {
      const ts = Date.now();
      emitPageDwell(ts);
      enqueue({
        eventType: 'session_end',
        route: activeRoute,
        ...(activeSubTab ? { tab: activeSubTab } : {}),
        activeMs: Math.min(300_000, Math.round(totalActiveAppMs)),
        durationMs: Math.max(0, ts - sessionStartedAt),
      });
      void flushTelemetry(true);
    };

    window.addEventListener('click', handleWebClick, { passive: true, capture: true });
    window.addEventListener('scroll', handleWebScroll, { passive: true, capture: true });
    window.addEventListener('keydown', onInteraction, { passive: true, capture: true });
    window.addEventListener('pointerdown', onInteraction, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    cleanupListeners = () => {
      window.removeEventListener('click', handleWebClick, true);
      window.removeEventListener('scroll', handleWebScroll, true);
      window.removeEventListener('keydown', onInteraction, true);
      window.removeEventListener('pointerdown', onInteraction, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  } else {
    let prevState = AppState.currentState;
    const sub = AppState.addEventListener('change', (nextState) => {
      const ts = Date.now();
      if (prevState === 'active' && nextState !== 'active') {
        emitPageDwell(ts);
        enqueue({
          eventType: 'session_end',
          route: activeRoute,
          ...(activeSubTab ? { tab: activeSubTab } : {}),
          activeMs: Math.min(300_000, Math.round(totalActiveAppMs)),
          durationMs: Math.max(0, ts - sessionStartedAt),
        });
        void flushTelemetry(false);
      } else if (prevState !== 'active' && nextState === 'active') {
        lastDwellTickAt = ts;
        lastActivityAt = ts;
        pageActiveStartedAt = ts;
      }
      prevState = nextState;
    });
    cleanupListeners = () => sub.remove();
  }

  return stopTelemetry;
}

export function stopTelemetry(): void {
  if (!started) return;
  const ts = Date.now();
  emitPageDwell(ts);
  enqueue({
    eventType: 'session_end',
    route: activeRoute,
    ...(activeSubTab ? { tab: activeSubTab } : {}),
    activeMs: Math.min(300_000, Math.round(totalActiveAppMs)),
    durationMs: Math.max(0, ts - sessionStartedAt),
  });

  started = false;
  setApiErrorListener(null);
  if (flushTimer !== null) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
  if (dwellTimer !== null) {
    clearInterval(dwellTimer);
    dwellTimer = null;
  }
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  cleanupListeners?.();
  cleanupListeners = null;
  void flushTelemetry(Platform.OS === 'web');
}
