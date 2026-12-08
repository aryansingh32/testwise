import { Platform, type ScrollView } from 'react-native';

type ScrollableNodeHost = ScrollView & {
  getScrollableNode?: () => unknown;
  getNativeScrollRef?: () => unknown;
};

/** Resolve the underlying scrollable DOM element for a React Native Web ScrollView. */
export function getWebScrollNode(ref: ScrollView | null): HTMLElement | null {
  if (Platform.OS !== 'web' || !ref) return null;
  const host = ref as ScrollableNodeHost;
  const candidate = host.getScrollableNode?.() ?? host.getNativeScrollRef?.() ?? ref;
  return candidate &&
    typeof (candidate as HTMLElement).scrollLeft === 'number' &&
    typeof (candidate as HTMLElement).scrollTo === 'function'
    ? (candidate as HTMLElement)
    : null;
}

/** Invoke the browser Element.prototype.scrollTo bypassing RNW's custom {x,y} node.scrollTo override. */
export function nativeHorizontalScrollTo(
  node: HTMLElement,
  left: number,
  behavior: 'auto' | 'smooth',
) {
  (
    Element.prototype.scrollTo as (
      this: HTMLElement,
      opts: { left: number; top: number; behavior: 'auto' | 'smooth' },
    ) => void
  ).call(node, { left, top: 0, behavior });
}
