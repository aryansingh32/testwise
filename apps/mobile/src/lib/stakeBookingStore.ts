import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

/**
 * Shared client utilities for Stake Duels:
 *  - Authoritative server-clock offset (survives remounts & app backgrounding)
 *  - Persistent discovery filter + scroll position across Category -> Detail navigation
 *  - Web View Transitions API helper with reduced-motion + programmatic focus safety
 */

let serverOffsetMs = 0;
const clockListeners = new Set<() => void>();

export function syncServerClock(serverNowIso?: string | null) {
  if (!serverNowIso) return;
  const parsed = Date.parse(serverNowIso);
  if (!Number.isFinite(parsed)) return;
  serverOffsetMs = parsed - Date.now();
  clockListeners.forEach((fn) => fn());
}

export function getServerNowMs(): number {
  return Date.now() + serverOffsetMs;
}

/** Reactive server-synced timestamp in ms. Never resets on component remount. */
export function useServerNow(active = true, tickMs = 1000): number {
  const [nowMs, setNowMs] = useState(() => getServerNowMs());

  useEffect(() => {
    const sync = () => setNowMs(getServerNowMs());
    clockListeners.add(sync);

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        sync();
      }
    };
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    const timer = active ? setInterval(sync, tickMs) : null;
    sync();

    return () => {
      clockListeners.delete(sync);
      appSub.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      if (timer) clearInterval(timer);
    };
  }, [active, tickMs]);

  return nowMs;
}

export function formatServerCountdown(targetIso: string | null | undefined, nowMs: number): string | null {
  if (!targetIso) return null;
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) return null;
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diffSec === 0) return '00:00';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatScheduleStamp(iso: string | null | undefined, locale: 'en' | 'hi' = 'en'): string {
  if (!iso) return locale === 'hi' ? 'तैयार होते ही शुरू' : 'Starts when filled';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export interface StakeDiscoveryFiltersState {
  q: string;
  format: 'all' | '1vs1' | '2vs2' | '3vs3' | '4vs4';
  availability: 'all' | 'open' | 'upcoming' | 'full' | 'completed' | 'mine';
  status: 'all' | 'open' | 'upcoming' | 'full' | 'live' | 'completed' | 'cancelled';
  examId: string | null;
  subjectId: string | null;
  maxEntry: number | null;
  date: 'all' | 'today';
  sort: 'soonest' | 'newest' | 'fee_asc' | 'fee_desc';
}

export const DEFAULT_STAKE_FILTERS: StakeDiscoveryFiltersState = {
  q: '',
  format: 'all',
  availability: 'all',
  status: 'all',
  examId: null,
  subjectId: null,
  maxEntry: null,
  date: 'all',
  sort: 'soonest',
};

let savedFilters: StakeDiscoveryFiltersState = { ...DEFAULT_STAKE_FILTERS };
let savedArenaScrollY = 0;

export function getSavedStakeFilters(): StakeDiscoveryFiltersState {
  return savedFilters;
}

export function setSavedStakeFilters(next: StakeDiscoveryFiltersState) {
  savedFilters = { ...next };
}

export function getSavedArenaScrollY(): number {
  return savedArenaScrollY;
}

export function setSavedArenaScrollY(y: number) {
  savedArenaScrollY = Math.max(0, y);
}

export function prefersReducedMotionWeb(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

let activeHeroTransitionCategoryId: string | null = null;
export function getActiveHeroTransitionCategoryId() {
  return activeHeroTransitionCategoryId;
}

/** Trigger View Transitions API cleanly when navigating between Stake Duels card list and Category Detail. */
export function runHeroViewTransition(categoryId: string, navigate: () => void) {
  activeHeroTransitionCategoryId = categoryId;
  if (Platform.OS !== 'web' || typeof document === 'undefined' || prefersReducedMotionWeb()) {
    navigate();
    return;
  }
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished?: Promise<void> };
  };
  if (typeof doc.startViewTransition !== 'function') {
    navigate();
    return;
  }
  try {
    const t = doc.startViewTransition(() => {
      navigate();
    });
    t?.finished?.finally?.(() => {
      activeHeroTransitionCategoryId = null;
    });
  } catch {
    activeHeroTransitionCategoryId = null;
    navigate();
  }
}

export function createCheckoutIdempotencyKey(roomId: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `stake-${roomId.slice(-8)}-${rand}`;
}
