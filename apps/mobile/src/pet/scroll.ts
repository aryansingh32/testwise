import { useCallback, useRef } from 'react';
import { Platform } from 'react-native';
import { getActiveTelemetryPage, trackTelemetryScroll } from '../lib/telemetry';

export interface ScrollableHandle {
  scrollTo?: (opts: { y?: number; x?: number; animated?: boolean }) => void;
  scrollToOffset?: (opts: { offset: number; animated?: boolean }) => void;
  measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}

interface RegisteredContainer {
  key: string;
  handle: ScrollableHandle;
  scrollY: number;
  headerReserve: number;
  node: unknown;
}

const containers = new Map<string, RegisteredContainer>();
const scrollListeners = new Set<() => void>();
let activeScrollKey: string | null = null;
let lastNotify = 0;

export function setActivePetScrollKey(key: string | null) {
  activeScrollKey = key ? key.trim() || null : null;
}

export function getActivePetScrollKey(): string | null {
  return activeScrollKey;
}

function resolveTargetContainer(key?: string): RegisteredContainer | undefined {
  if (key) {
    return containers.get(key);
  }
  if (activeScrollKey && containers.has(activeScrollKey)) {
    return containers.get(activeScrollKey);
  }
  if (activeScrollKey) {
    return undefined;
  }
  let latest: RegisteredContainer | undefined;
  for (const c of containers.values()) latest = c;
  return latest;
}

export function notifyPetScrollActivity() {
  const now = Date.now();
  if (now - lastNotify < 80) return;
  lastNotify = now;
  for (const listener of scrollListeners) {
    try {
      listener();
    } catch {
      // keep measurement resilient
    }
  }
}

export function subscribePetScrollActivity(cb: () => void): () => void {
  scrollListeners.add(cb);
  return () => scrollListeners.delete(cb);
}

export function registerPetScrollContainer(
  key: string,
  handle: ScrollableHandle | null,
  headerReserve = 0,
): () => void {
  if (!handle) {
    containers.delete(key);
    return () => {};
  }
  const existing = containers.get(key);
  containers.set(key, {
    key,
    handle,
    scrollY: existing?.scrollY ?? 0,
    headerReserve,
    node: handle,
  });
  return () => {
    const cur = containers.get(key);
    if (cur && cur.handle === handle) {
      containers.delete(key);
    }
  };
}

export function updatePetScrollOffset(key: string, scrollY: number) {
  const cur = containers.get(key);
  if (cur) {
    cur.scrollY = scrollY;
  }
  notifyPetScrollActivity();
}

export function getRegisteredPetScrollContainers(): RegisteredContainer[] {
  return Array.from(containers.values());
}

export async function measureNativeClipBounds(key?: string): Promise<{ clipTop: number; clipBottom: number } | null> {
  if (Platform.OS === 'web') return null;
  const c = resolveTargetContainer(key);
  if (!c?.handle?.measureInWindow) return null;
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 80);
    try {
      c.handle.measureInWindow!((_x, y, w, h) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (w <= 0 || h <= 0) {
          resolve(null);
          return;
        }
        resolve({
          clipTop: Math.max(0, y + (c.headerReserve || 0)),
          clipBottom: y + h,
        });
      });
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

export function scrollNativeContainerByDelta(deltaY: number, animated = true, key?: string): boolean {
  const target = resolveTargetContainer(key);
  if (!target?.handle) return false;
  const nextY = Math.max(0, target.scrollY + deltaY);
  if (typeof target.handle.scrollTo === 'function') {
    target.handle.scrollTo({ y: nextY, animated });
    target.scrollY = nextY;
    return true;
  }
  if (typeof target.handle.scrollToOffset === 'function') {
    target.handle.scrollToOffset({ offset: nextY, animated });
    target.scrollY = nextY;
    return true;
  }
  return false;
}

export function usePetScrollContainer<T extends ScrollableHandle = ScrollableHandle>(
  key: string,
  headerReserve = 0,
) {
  const ref = useRef<T | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const setRef = useCallback(
    (node: T | null) => {
      ref.current = node;
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
      if (node) {
        cleanupRef.current = registerPetScrollContainer(key, node, headerReserve);
      }
    },
    [key, headerReserve],
  );

  const onScroll = useCallback(
    (e: {
      nativeEvent?: {
        contentOffset?: { y?: number };
        contentSize?: { height?: number };
        layoutMeasurement?: { height?: number };
      };
    }) => {
      const y = e?.nativeEvent?.contentOffset?.y;
      if (typeof y === 'number' && Number.isFinite(y)) {
        updatePetScrollOffset(key, y);
        const contentH = e?.nativeEvent?.contentSize?.height;
        const viewportH = e?.nativeEvent?.layoutMeasurement?.height;
        if (
          Platform.OS !== 'web' &&
          typeof contentH === 'number' &&
          typeof viewportH === 'number' &&
          contentH - viewportH >= 120 &&
          contentH > 0
        ) {
          const depth = Math.min(100, Math.max(0, Math.round(((y + viewportH) / contentH) * 100)));
          trackTelemetryScroll(getActiveTelemetryPage().route, depth);
        }
      } else {
        notifyPetScrollActivity();
      }
    },
    [key],
  );

  return {
    scrollRef: ref,
    bindScrollRef: setRef,
    onPetScroll: onScroll,
  };
}
