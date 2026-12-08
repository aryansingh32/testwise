import { useState } from 'react';
import { Animated } from 'react-native';

/**
 * Cross-platform Animated.Value hook (compatible with react-native-web@0.21.4,
 * which does not export RN's native useAnimatedValue, while avoiding render-time ref access).
 */
export function useAnimatedValue(initial: number): Animated.Value {
  const [value] = useState(() => new Animated.Value(initial));
  return value;
}

/**
 * Cross-platform Animated.ValueXY hook for web & native.
 */
export function useAnimatedValueXY(initial: { x: number; y: number }): Animated.ValueXY {
  const [value] = useState(() => new Animated.ValueXY(initial));
  return value;
}
