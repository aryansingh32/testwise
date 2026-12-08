import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, type StyleProp, type ViewStyle } from 'react-native';
import { useAnimatedValue } from '../lib/animated';

export const motion = {
  feedback: 140,
  change: 200,
  reveal: 280,
  ease: Easing.out(Easing.cubic),
  distance: 6,
} as const;

const preference = '(prefers-reduced-motion: reduce)';
const isWeb = Platform.OS === 'web';
const listeners = new Set<() => void>();
// BUG-1 FIX: Default to false so the first render assumes motion is allowed.
// The correct value is applied as soon as AccessibilityInfo resolves (async).
// Keeping true here would leave PetAnimation permanently paused on slow devices.
let nativeReduced = false;
let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;

function subscribe(listener: () => void) {
  if (isWeb) {
    const media = window.matchMedia(preference);
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }

  listeners.add(listener);
  if (!subscription) {
    let receivedEvent = false;
    const update = (reduced: boolean) => {
      nativeReduced = reduced;
      listeners.forEach((notify) => notify());
    };
    const current = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduced) => {
      receivedEvent = true;
      update(reduced);
    });
    subscription = current;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (subscription === current && !receivedEvent) update(reduced);
    }).catch(() => undefined);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      subscription?.remove();
      subscription = undefined;
    }
  };
}

const readPreference = () => isWeb ? window.matchMedia(preference).matches : nativeReduced;
const serverPreference = () => true;

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, readPreference, serverPreference);
}

/** Emphasizes newly confirmed content without changing its layout or delaying interaction. */
export function MotionCue({ trigger, entrance = false, duration = motion.change, distance = 0, style, accessibilityLiveRegion, children }: {
  trigger: string | number | boolean | null;
  entrance?: boolean;
  duration?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLiveRegion?: 'polite' | 'assertive';
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const progress = useAnimatedValue(1);
  const previous = useRef<{ trigger: typeof trigger } | null>(null);

  useEffect(() => {
    const changed = previous.current ? previous.current.trigger !== trigger : entrance;
    previous.current = { trigger };
    if (reduced || !changed) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: 1, duration, easing: motion.ease, isInteraction: false, useNativeDriver: !isWeb });
    animation.start();
    return () => animation.stop();
  }, [trigger, entrance, duration, progress, reduced]);

  return <Animated.View accessibilityLiveRegion={accessibilityLiveRegion} style={[style, {
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }),
    transform: distance ? [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] : undefined,
  }]}>{children}</Animated.View>;
}
