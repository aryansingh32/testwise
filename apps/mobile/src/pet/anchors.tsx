import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

export type Rect = { x: number; y: number; width: number; height: number; clipTop?: number; clipBottom?: number };

type ScrollHandler = (anchorId: string, node: View | null, smooth: boolean) => boolean;

export class PetAnchorRegistry {
  private interactions = new Set<(id: string) => void>();
  private registrations = new Set<(id: string) => void>();
  private scrollListeners = new Set<() => void>();
  private scrollHandlers = new Set<ScrollHandler>();
  private nodes = new Map<string, View>();
  private webListenerAttached = false;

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
    this.ensureWebScrollListener();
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

  private ensureWebScrollListener() {
    if (this.webListenerAttached || Platform.OS !== 'web' || typeof window === 'undefined') return;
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
  }

  register(id: string, node: View) {
    this.nodes.set(id, node);
    this.registrations.forEach((fn) => fn(id));
    return () => {
      if (this.nodes.get(id) === node) this.nodes.delete(id);
    };
  }

  getIds() {
    return [...this.nodes.keys()];
  }

  measure(id: string): Promise<Rect | null> {
    const node = this.nodes.get(id);
    if (!node) return Promise.resolve(null);

    if (Platform.OS === 'web') {
      const dom = node as unknown as (HTMLElement & { getBoundingClientRect?: () => DOMRect }) | null;
      if (dom && typeof dom.getBoundingClientRect === 'function') {
        const r = dom.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return Promise.resolve(null);
        // Respect scrollable container clipping bounds so items scrolled under sticky headers don't report as visible there.
        let clipTop = 0;
        let clipBottom = typeof window !== 'undefined' ? window.innerHeight : 9999;
        let p = dom.parentElement;
        while (p && p.tagName !== 'HTML' && p.tagName !== 'BODY') {
          const ov = typeof getComputedStyle === 'function' ? getComputedStyle(p).overflowY : '';
          if (ov === 'auto' || ov === 'scroll') {
            const pr = p.getBoundingClientRect();
            if (pr.height > 20) {
              clipTop = Math.max(clipTop, pr.top);
              clipBottom = Math.min(clipBottom, pr.bottom);
            }
          }
          p = p.parentElement;
        }
        return Promise.resolve({ x: r.left, y: r.top, width: r.width, height: r.height, clipTop, clipBottom });
      }
    }

    return new Promise((resolve) => {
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
  }

  async findBelowViewport(viewportHeight: number, bottomReserve = 56): Promise<{ id: string; rect: Rect } | null> {
    const ids = this.getIds();
    let best: { id: string; rect: Rect } | null = null;
    for (const id of ids) {
      if (id.endsWith('.greeting') || id.endsWith('.overview')) continue;
      const r = await this.measure(id);
      if (!r) continue;
      if (r.y >= viewportHeight - bottomReserve + 16) {
        if (!best || r.y < best.rect.y) best = { id, rect: r };
      }
    }
    return best;
  }

  scrollToAnchor(id: string, smooth = true): boolean {
    const node = this.nodes.get(id) ?? null;
    for (const handler of this.scrollHandlers) {
      if (handler(id, node, smooth)) return true;
    }
    if (Platform.OS === 'web' && node) {
      const dom = node as unknown as { scrollIntoView?: (opts: ScrollIntoViewOptions) => void };
      if (typeof dom.scrollIntoView === 'function') {
        dom.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center', inline: 'nearest' });
        setTimeout(() => this.notifyScroll(), smooth ? 360 : 30);
        if (smooth) setTimeout(() => this.notifyScroll(), 640);
        return true;
      }
    }
    return false;
  }
}

export const AnchorContext = createContext<PetAnchorRegistry | null>(null);

export function usePetAnchors() {
  return useContext(AnchorContext);
}

export function PetAnchor({ id, children, style }: { id: string; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const registry = useContext(AnchorContext);
  const ref = useRef<View>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || !registry) return;
    const unreg = registry.register(id, node);

    if (Platform.OS !== 'web') return unreg;
    const dom = node as unknown as {
      addEventListener?: (t: string, cb: (e: Event) => void, cap?: boolean) => void;
      removeEventListener?: (t: string, cb: (e: Event) => void, cap?: boolean) => void;
    };
    const onActivate = () => registry.interact(id);
    const onKey = (e: Event) => {
      const key = (e as unknown as { key?: string }).key;
      if (key === 'Enter' || key === ' ') registry.interact(id);
    };
    dom.addEventListener?.('click', onActivate, true);
    dom.addEventListener?.('keydown', onKey, true);
    return () => {
      unreg();
      dom.removeEventListener?.('click', onActivate, true);
      dom.removeEventListener?.('keydown', onKey, true);
    };
  }, [id, registry]);

  return (
    <View
      onTouchEnd={() => registry?.interact(id)}
      ref={ref}
      collapsable={false}
      testID={`pet-anchor-${id}`}
      style={style}
    >
      {children}
    </View>
  );
}
