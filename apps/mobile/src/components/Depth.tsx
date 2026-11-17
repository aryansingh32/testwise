import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Small motion kit used by Intro / Onboarding / Home. It adapts the "depth layer" idea (far glow -> floating
 * hero -> text -> foreground sparkles) to React Native: only transform + opacity are animated, every decorative
 * layer is hidden from screen readers, and all motion is skipped when the OS asks for reduced motion.
 */

const native = Platform.OS !== 'web';

/** True when the user asked the OS/browser to reduce motion. Starts false and updates once known. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setReduced(v)).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/** Slow looping drift for hero assets so nothing on screen is ever completely static (depth 2-3). */
export function Float({
  children,
  distance = 8,
  duration = 3600,
  delay = 0,
  rotate = 0,
  style,
}: {
  children: ReactNode;
  distance?: number;
  duration?: number;
  delay?: number;
  /** Degrees of gentle tilt at the extremes. */
  rotate?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      v.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
        Animated.timing(v, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, v, duration, delay]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [distance / 2, -distance / 2] });
  const rot = v.interpolate({ inputRange: [0, 1], outputRange: [`${-rotate}deg`, `${rotate}deg`] });
  return <Animated.View style={[style, { transform: [{ translateY }, { rotate: rot }] }]}>{children}</Animated.View>;
}

/** Endless slow rotation, used for orbit rings behind the hero (depth 1-2). */
export function Spin({ children, duration = 24000, reverse, style }: { children?: ReactNode; duration?: number; reverse?: boolean; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: native }));
    loop.start();
    return () => loop.stop();
  }, [reduced, v, duration]);
  const rotate = v.interpolate({ inputRange: [0, 1], outputRange: reverse ? ['360deg', '0deg'] : ['0deg', '360deg'] });
  return <Animated.View style={[style, { transform: [{ rotate }] }]}>{children}</Animated.View>;
}

/** Staged entrance: fades and rises into place. Re-runs whenever `trigger` changes (e.g. the step). */
export function Reveal({
  children,
  delay = 0,
  from = 18,
  trigger,
  style,
}: {
  children: ReactNode;
  delay?: number;
  /** Starting offset in px (positive = from below). */
  from?: number;
  trigger?: unknown;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    const a = Animated.timing(v, { toValue: 1, duration: 520, delay, easing: Easing.out(Easing.cubic), useNativeDriver: native });
    a.start();
    return () => a.stop();
  }, [reduced, trigger, delay, v]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] });
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/** Soft coloured glow used as a far/mid background layer (depth 0-1). Purely decorative. */
export function Glow({ size = 280, color, style }: { size?: number; color: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      aria-hidden
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color }, Platform.OS === 'web' && ({ filter: 'blur(48px)' } as object), style]}
    />
  );
}

/** Tiny twinkling dots (depth 5 foreground FX). Cheap: opacity only. */
export function Sparkle({ left, top, size = 6, delay = 0, color = '#FFFFFF' }: { left: `${number}%`; top: `${number}%`; size?: number; delay?: number; color?: string }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 0.6 : 0.15)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 1400, delay, useNativeDriver: native }),
        Animated.timing(v, { toValue: 0.15, duration: 1400, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, v, delay]);
  return (
    <Animated.View
      aria-hidden
      pointerEvents="none"
      style={[styles.sparkle, { left, top, width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity: v }]}
    />
  );
}

const styles = StyleSheet.create({
  sparkle: { position: 'absolute' },
});
