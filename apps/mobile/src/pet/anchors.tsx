import { matchPetRoutePattern, normalizePetRoute, PET_PAGE_REGISTRY } from '@testwise/shared';
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { Dimensions, Platform, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import { trackTelemetryEvent } from '../lib/telemetry';
import {
  getActivePetScrollKey,
  getRegisteredPetScrollContainers,
  measureNativeClipBounds,
  scrollNativeContainerByDelta,
  setActivePetScrollKey,
  subscribePetScrollActivity,
} from './scroll';

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
  clipTop?: number;
  clipBottom?: number;
  clipLeft?: number;
  clipRight?: number;
};

export interface AnchorMetadata {
  route?: string;
  subTab?: string;
  label?: string;
  funnel?: string;
}

export interface ActiveAnchorContext {
  route: string;
  subTab?: string;
  scrollKey?: string;
}

interface AnchorEntry extends AnchorMetadata {
  id: string;
  node: View;
}

type ScrollHandler = (anchorId: string, node: View | null, smooth: boolean) => boolean;

const CLIP_OVERFLOW_VALUES = new Set(['auto', 'scroll', 'hidden', 'clip']);
const SCROLL_OVERFLOW_VALUES = new Set(['auto', 'scroll']);

const ANCHOR_ROUTE_OWNERS = new Map<string, Set<string>>();
const ANCHOR_SUBTAB_BY_ROUTE_ID = new Map<string, string>();

for (const page of PET_PAGE_REGISTRY) {
  for (const spec of page.anchors) {
    let owners = ANCHOR_ROUTE_OWNERS.get(spec.id);
    if (!owners) {
      owners = new Set<string>();
      ANCHOR_ROUTE_OWNERS.set(spec.id, owners);
    }
    owners.add(page.routePattern);
    if (spec.subTab) {
      ANCHOR_SUBTAB_BY_ROUTE_ID.set(`${page.routePattern}::${spec.id}`, spec.subTab);
    }
  }
}

function inferAnchorOwnerRoutes(id: string): string[] | null {
  if (!id || id.startsWith('nav.')) return null;
  const known = ANCHOR_ROUTE_OWNERS.get(id);
  if (known && known.size > 0) return Array.from(known);

  if (id.startsWith('home.')) return ['/home'];
  if (id.startsWith('examHub.')) return ['/exams/:slug'];
  if (id.startsWith('stakeDetail.')) return ['/duels/stake/:id'];
  if (id.startsWith('bookings.')) return ['/duels/bookings'];
  if (id.startsWith('store.')) return ['/store'];
  if (id.startsWith('series.')) return ['/series/:slug'];
  if (id.startsWith('arena.') || id.startsWith('league.') || id.startsWith('coin.') || id.startsWith('compete.')) return ['/arena'];
  if (id.startsWith('practice.weak')) return ['/practice'];
  if (id.startsWith('practice.')) return ['/practice/session'];
  if (id.startsWith('duel.')) {
    if (id.startsWith('duel.result.')) return ['/duels/result/:id'];
    return id.startsWith('duel.waiting') ||
      id.startsWith('duel.intro.') ||
      id.startsWith('duel.finished.') ||
      id.startsWith('duel.question.')
      ? ['/duels/play']
      : ['/arena'];
  }
  if (id.startsWith('contest.')) return ['/tournament/:slug'];
  if (id.startsWith('ranking.')) return ['/tournament/:slug/results'];
  if (id.startsWith('tests.')) return ['/tests'];
  if (id.startsWith('results.')) return ['/result/:attemptId'];
  if (id.startsWith('analysis.')) return ['/analysis'];
  if (id.startsWith('mistakes.')) return ['/mistakes'];
  if (id.startsWith('wallet.topup.')) return ['/wallet/topup'];
  if (id.startsWith('wallet.')) return ['/wallet'];
  if (id.startsWith('coins.')) return ['/wallet/guide'];
  if (id.startsWith('rewards.')) return ['/wallet/rewards'];
  if (id.startsWith('reward.')) return ['/wallet/reward/:id'];
  if (id.startsWith('redemptions.')) return ['/wallet/redemptions'];
  if (id.startsWith('referral.')) return ['/wallet/referral'];
  if (id.startsWith('orders.')) return ['/orders'];
  if (id.startsWith('order.')) return ['/orders/:id'];
  if (id.startsWith('profile.')) return ['/profile'];
  if (id.startsWith('settings.')) return ['/settings'];
  if (id.startsWith('privacy.')) return ['/privacy'];
  if (id.startsWith('support-new.')) return ['/support/new'];
  if (id.startsWith('support-ticket.')) return ['/support/:id'];
  if (id.startsWith('support.')) return ['/support'];
  if (id.startsWith('notifications.')) return ['/notifications'];
  if (id.startsWith('notification-settings.')) return ['/notification-settings'];
  if (id.startsWith('onboarding.')) return ['/onboarding'];
  if (id.startsWith('join.')) return ['/join'];
  return null;
}

function lookupRegistrySubTab(activeRoute: string, anchorId: string): string | undefined {
  for (const page of PET_PAGE_REGISTRY) {
    if (matchPetRoutePattern(page.routePattern, activeRoute)) {
      const subTab = ANCHOR_SUBTAB_BY_ROUTE_ID.get(`${page.routePattern}::${anchorId}`);
      if (subTab) return subTab;
    }
  }
  return undefined;
}

function isDomElementHidden(el: HTMLElement): boolean {
  if (el.isConnected === false) return true;
  if (el.getAttribute?.('aria-hidden') === 'true') return true;
  if ((el as HTMLElement & { inert?: boolean }).inert === true || el.hasAttribute?.('inert')) return true;
  if (typeof getComputedStyle === 'function') {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
    const opacity = Number.parseFloat(cs.opacity);
    if (Number.isFinite(opacity) && opacity <= 0.05) return true;
    if (
      typeof document !== 'undefined' &&
      document.body &&
      el !== document.body &&
      el !== document.documentElement &&
      cs.position !== 'fixed' &&
      typeof el.offsetParent !== 'undefined' &&
      document.body.getClientRects?.().length > 0 &&
      el.offsetParent === null
    ) {
      return true;
    }
  }
  return false;
}

export class PetAnchorRegistry {
  private interactions = new Set<(id: string) => void>();
  private registrations = new Set<(id: string) => void>();
  private scrollListeners = new Set<() => void>();
  private scrollHandlers = new Set<ScrollHandler>();
  private entries = new Map<string, AnchorEntry[]>();
  private activeContext: ActiveAnchorContext = { route: '/' };
  private webListenerAttached = false;
  private nativeScrollUnsub: (() => void) | null = null;

  setActiveContext(ctx: ActiveAnchorContext) {
    const normRoute = normalizePetRoute(ctx.route || '/');
    const changed =
      normRoute !== this.activeContext.route ||
      ctx.subTab !== this.activeContext.subTab ||
      ctx.scrollKey !== this.activeContext.scrollKey;
    this.activeContext = {
      route: normRoute,
      subTab: ctx.subTab,
      scrollKey: ctx.scrollKey,
    };
    setActivePetScrollKey(ctx.scrollKey ?? null);
    if (changed) {
      this.notifyScroll();
    }
  }

  getActiveContext(): ActiveAnchorContext {
    return this.activeContext;
  }

  onInteraction(fn: (id: string) => void) {
    this.interactions.add(fn);
    return () => {
      this.interactions.delete(fn);
    };
  }

  interact(id: string) {
    this.interactions.forEach((fn) => fn(id));
  }

  onRegister(fn: (id: string) => void) {
    this.registrations.add(fn);
    return () => {
      this.registrations.delete(fn);
    };
  }

  onScrollChange(fn: () => void) {
    this.scrollListeners.add(fn);
    this.ensureScrollListener();
    return () => {
      this.scrollListeners.delete(fn);
    };
  }

  notifyScroll() {
    this.scrollListeners.forEach((fn) => fn());
  }

  registerScrollHandler(fn: ScrollHandler) {
    this.scrollHandlers.add(fn);
    return () => {
      this.scrollHandlers.delete(fn);
    };
  }

  private ensureScrollListener() {
    if (Platform.OS === 'web') {
      if (this.webListenerAttached || typeof window === 'undefined') return;
      this.webListenerAttached = true;
      let queued = false;
      const onScroll = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          this.notifyScroll();
        });
      };
      window.addEventListener('scroll', onScroll, { passive: true, capture: true });
      window.addEventListener('resize', onScroll, { passive: true });
      return;
    }

    if (!this.nativeScrollUnsub) {
      this.nativeScrollUnsub = subscribePetScrollActivity(() => this.notifyScroll());
    }
  }

  register(id: string, node: View, meta?: AnchorMetadata) {
    const existing = this.entries.get(id) ?? [];
    const nextList = existing.filter((e) => e.node !== node);
    nextList.push({
      id,
      node,
      ...(meta?.route ? { route: normalizePetRoute(meta.route) } : {}),
      ...(meta?.subTab ? { subTab: meta.subTab } : {}),
      ...(meta?.label ? { label: meta.label } : {}),
      ...(meta?.funnel ? { funnel: meta.funnel } : {}),
    });
    this.entries.set(id, nextList);
    this.registrations.forEach((fn) => fn(id));

    return () => {
      const list = this.entries.get(id);
      if (!list) return;
      const filtered = list.filter((e) => e.node !== node);
      if (filtered.length === 0) {
        this.entries.delete(id);
      } else {
        this.entries.set(id, filtered);
      }
      this.registrations.forEach((fn) => fn(id));
    };
  }

  private isEntryEligible(entry: AnchorEntry): boolean {
    const activeRoute = this.activeContext.route;
    if (entry.route) {
      if (!matchPetRoutePattern(entry.route, activeRoute)) return false;
    } else if (!entry.id.startsWith('nav.')) {
      const owners = inferAnchorOwnerRoutes(entry.id);
      if (owners && !owners.some((owner) => matchPetRoutePattern(owner, activeRoute))) {
        return false;
      }
    }

    const expectedSubTab = entry.subTab ?? lookupRegistrySubTab(activeRoute, entry.id);
    if (expectedSubTab && this.activeContext.subTab && expectedSubTab !== this.activeContext.subTab) {
      return false;
    }

    if (Platform.OS === 'web') {
      const dom = entry.node as unknown as HTMLElement | null;
      if (!dom || dom.isConnected === false || isDomElementHidden(dom)) return false;
    }

    return true;
  }

  private eligibleEntries(id: string): AnchorEntry[] {
    const list = this.entries.get(id) ?? [];
    return list.filter((e) => this.isEntryEligible(e));
  }

  has(id: string): boolean {
    return this.eligibleEntries(id).length > 0;
  }

  getIds() {
    const ids: string[] = [];
    for (const [id, list] of this.entries.entries()) {
      if (list.some((e) => this.isEntryEligible(e))) {
        ids.push(id);
      }
    }
    return ids;
  }

  private measureEntry(entry: AnchorEntry): Promise<Rect | null> {
    const node = entry.node;
    if (Platform.OS === 'web') {
      const dom = node as unknown as (HTMLElement & { getBoundingClientRect?: () => DOMRect }) | null;
      if (dom && typeof dom.getBoundingClientRect === 'function') {
        if (dom.isConnected === false || isDomElementHidden(dom)) return Promise.resolve(null);

        const r = dom.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return Promise.resolve(null);

        // Compute cumulative visibility & clipping across all ancestors up to document.body.
        let clipLeft = 0;
        let clipTop = 0;
        let clipRight = typeof window !== 'undefined' ? window.innerWidth : 9999;
        let clipBottom = typeof window !== 'undefined' ? window.innerHeight : 9999;
        let hasHorizontalScrollerBelow = false;

        let p: HTMLElement | null = dom.parentElement;
        while (p && p.tagName !== 'HTML') {
          if (isDomElementHidden(p)) return Promise.resolve(null);
          if (typeof getComputedStyle === 'function') {
            const cs = getComputedStyle(p);
            const clipsX = CLIP_OVERFLOW_VALUES.has(cs.overflowX);
            const clipsY = CLIP_OVERFLOW_VALUES.has(cs.overflowY);
            if (clipsX || clipsY) {
              const pr = p.getBoundingClientRect();
              if (clipsX) {
                clipLeft = Math.max(clipLeft, pr.left);
                clipRight = Math.min(clipRight, pr.right);
                if (
                  (cs.overflowX === 'hidden' || cs.overflowX === 'clip') &&
                  !hasHorizontalScrollerBelow &&
                  (r.right <= pr.left || r.left >= pr.right)
                ) {
                  return Promise.resolve(null);
                }
                if (SCROLL_OVERFLOW_VALUES.has(cs.overflowX)) {
                  hasHorizontalScrollerBelow = true;
                }
              }
              if (clipsY) {
                clipTop = Math.max(clipTop, pr.top);
                clipBottom = Math.min(clipBottom, pr.bottom);
              }
            }
          }
          if (typeof document !== 'undefined' && p === document.body) break;
          p = p.parentElement;
        }

        if (clipRight <= clipLeft || clipBottom <= clipTop) return Promise.resolve(null);
        return Promise.resolve({
          x: r.left,
          y: r.top,
          width: r.width,
          height: r.height,
          clipTop,
          clipBottom,
          clipLeft,
          clipRight,
        });
      }
    }

    const activeKey = this.activeContext.scrollKey ?? getActivePetScrollKey() ?? undefined;
    const nodeMeasure = new Promise<{ x: number; y: number; width: number; height: number } | null>((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        done = true;
        resolve(null);
      }, 100);
      node.measureInWindow((x, y, width, height) => {
        if (done) return;
        clearTimeout(timer);
        resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
      });
    });

    return Promise.all([nodeMeasure, measureNativeClipBounds(activeKey)]).then(([rect, clipBounds]) => {
      if (!rect) return null;
      if (!clipBounds) return rect;
      if (clipBounds.clipBottom <= clipBounds.clipTop) return null;
      return {
        ...rect,
        clipTop: clipBounds.clipTop,
        clipBottom: clipBounds.clipBottom,
      };
    });
  }

  async measure(id: string): Promise<Rect | null> {
    const candidates = this.eligibleEntries(id);
    if (candidates.length === 0) return null;
    for (let i = candidates.length - 1; i >= 0; i--) {
      const rect = await this.measureEntry(candidates[i]);
      if (rect) return rect;
    }
    return null;
  }

  async findBelowViewport(viewportHeight: number, bottomReserve = 56): Promise<{ id: string; rect: Rect } | null> {
    const ids = this.getIds();
    let best: { id: string; rect: Rect } | null = null;
    for (const id of ids) {
      if (id.endsWith('.greeting') || id.endsWith('.overview')) continue;
      const r = await this.measure(id);
      if (!r) continue;
      const horizVisible = r.x + r.width > (r.clipLeft ?? 0) && r.x < (r.clipRight ?? 9999);
      if (!horizVisible) continue;
      const effectiveBottom = Math.min(viewportHeight - bottomReserve, r.clipBottom ?? viewportHeight);
      if (r.y >= effectiveBottom + 16) {
        if (!best || r.y < best.rect.y) best = { id, rect: r };
      }
    }
    return best;
  }

  scrollToAnchor(id: string, smooth = true): boolean {
    const eligible = this.eligibleEntries(id);
    const node = eligible[eligible.length - 1]?.node ?? null;
    for (const handler of this.scrollHandlers) {
      if (handler(id, node, smooth)) return true;
    }
    if (Platform.OS === 'web' && node) {
      const dom = node as unknown as { scrollIntoView?: (opts: ScrollIntoViewOptions) => void };
      if (typeof dom.scrollIntoView === 'function') {
        const reduced =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const effectiveSmooth = smooth && !reduced;
        dom.scrollIntoView({ behavior: effectiveSmooth ? 'smooth' : 'auto', block: 'center', inline: 'nearest' });
        setTimeout(() => this.notifyScroll(), effectiveSmooth ? 360 : 30);
        if (effectiveSmooth) setTimeout(() => this.notifyScroll(), 640);
        return true;
      }
    }
    const scrollKey = this.activeContext.scrollKey ?? getActivePetScrollKey() ?? undefined;
    if (Platform.OS !== 'web' && node && getRegisteredPetScrollContainers().length > 0) {
      void Promise.all([this.measure(id), measureNativeClipBounds(scrollKey)]).then(([rect, clipBounds]) => {
        if (!rect) return;
        const winHeight = Dimensions.get('window').height;
        const top = clipBounds?.clipTop ?? 0;
        const bottom = clipBounds?.clipBottom ?? winHeight;
        const centerY = (top + bottom) / 2;
        const targetTopY = Math.max(top + 16, centerY - Math.min(rect.height, 240) / 2);
        const deltaY = rect.y - targetTopY;
        if (Math.abs(deltaY) > 12 && scrollNativeContainerByDelta(deltaY, smooth, scrollKey)) {
          setTimeout(() => this.notifyScroll(), smooth ? 380 : 40);
          if (smooth) setTimeout(() => this.notifyScroll(), 680);
        }
      });
      return true;
    }
    return false;
  }
}

export const AnchorContext = createContext<PetAnchorRegistry | null>(null);

export function usePetAnchors() {
  return useContext(AnchorContext);
}

function emitAnchorClickTelemetry(
  registry: PetAnchorRegistry | null,
  id: string,
  meta: AnchorMetadata,
) {
  const active = registry?.getActiveContext();
  const resolvedRoute = meta.route ?? active?.route ?? '/';
  const resolvedTab = meta.subTab ?? active?.subTab;
  trackTelemetryEvent({
    eventType: 'click',
    route: resolvedRoute,
    elementId: id,
    elementTag: 'PetAnchor',
    ...(meta.label ? { elementText: meta.label.slice(0, 240) } : {}),
    ...(resolvedTab ? { tab: resolvedTab } : {}),
    ...(meta.funnel ? { meta: { funnel: meta.funnel } } : {}),
  });
}

export function PetAnchor({
  id,
  route,
  subTab,
  label,
  funnel,
  children,
  style,
}: {
  id: string;
  route?: string;
  subTab?: string;
  label?: string;
  funnel?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const registry = useContext(AnchorContext);
  const ref = useRef<View>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || !registry) return;
    const meta = { route, subTab, label, funnel };
    const unreg = registry.register(id, node, meta);

    if (Platform.OS !== 'web') return unreg;
    const dom = node as unknown as HTMLElement & {
      addEventListener?: (t: string, cb: (e: Event) => void, cap?: boolean) => void;
      removeEventListener?: (t: string, cb: (e: Event) => void, cap?: boolean) => void;
    };
    const onActivate = (e: Event) => {
      registry.interact(id);
      const targetEl = e.target as HTMLElement | null;
      const closestAnchor = targetEl?.closest?.('[data-testid^="pet-anchor-"]');
      if (!closestAnchor || closestAnchor === dom) {
        emitAnchorClickTelemetry(registry, id, meta);
      }
    };
    const onKey = (e: Event) => {
      const key = (e as unknown as { key?: string }).key;
      if (key === 'Enter' || key === ' ') {
        registry.interact(id);
        const targetEl = e.target as HTMLElement | null;
        const closestAnchor = targetEl?.closest?.('[data-testid^="pet-anchor-"]');
        if (!closestAnchor || closestAnchor === dom) {
          emitAnchorClickTelemetry(registry, id, meta);
        }
      }
    };
    dom.addEventListener?.('click', onActivate, true);
    dom.addEventListener?.('keydown', onKey, true);
    return () => {
      unreg();
      dom.removeEventListener?.('click', onActivate, true);
      dom.removeEventListener?.('keydown', onKey, true);
    };
  }, [id, route, subTab, label, funnel, registry]);

  const handleNativeTouchStart = (e: GestureResponderEvent) => {
    if (Platform.OS === 'web') return;
    const ne = e?.nativeEvent;
    if (typeof ne?.pageX === 'number' && typeof ne?.pageY === 'number') {
      touchStartRef.current = { x: ne.pageX, y: ne.pageY };
    }
  };

  const handleNativeTouchEnd = (e: GestureResponderEvent) => {
    if (Platform.OS === 'web') return;
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (start && typeof e?.nativeEvent?.pageX === 'number' && typeof e?.nativeEvent?.pageY === 'number') {
      const dist = Math.hypot(e.nativeEvent.pageX - start.x, e.nativeEvent.pageY - start.y);
      if (dist > 14) return;
    }
    registry?.interact(id);
    emitAnchorClickTelemetry(registry, id, { route, subTab, label, funnel });
  };

  return (
    <View
      onTouchStart={Platform.OS === 'web' ? undefined : handleNativeTouchStart}
      onTouchEnd={Platform.OS === 'web' ? undefined : handleNativeTouchEnd}
      ref={ref}
      collapsable={false}
      testID={`pet-anchor-${id}`}
      style={style}
    >
      {children}
    </View>
  );
}
