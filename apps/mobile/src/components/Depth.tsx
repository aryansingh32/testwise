import { useEffect, type ReactNode } from 'react';
import { Animated, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAnimatedValue } from '../lib/animated';

import { motion, useReducedMotion } from './Motion';

const native = Platform.OS !== 'web';

export { useReducedMotion } from './Motion';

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
  const v = useAnimatedValue(1);
  useEffect(() => {
    if (reduced) {
      v.setValue(1);
      return;
    }
    v.setValue(0.85);
    const a = Animated.timing(v, { toValue: 1, duration: motion.reveal, delay: Math.min(delay, 45), easing: motion.ease, isInteraction: false, useNativeDriver: native });
    a.start();
    return () => a.stop();
  }, [reduced, trigger, delay, v]);
  const translateY = v.interpolate({ inputRange: [0.85, 1], outputRange: [Math.min(from, motion.distance), 0], extrapolate: 'clamp' });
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

/** Static accent in the onboarding illustrations. */
export function Sparkle({ left, top, size = 6, color = '#FFFFFF' }: { left: `${number}%`; top: `${number}%`; size?: number; color?: string }) {
  return <View aria-hidden pointerEvents="none" style={[styles.sparkle, { left, top, width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity: 0.6 }]} />;
}

const styles = StyleSheet.create({
  sparkle: { position: 'absolute' },
});
