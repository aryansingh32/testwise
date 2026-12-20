import { memo, useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { motion, useReducedMotion } from '../Motion';
import { useAnimatedValue } from '../../lib/animated';

interface ProgressBarProps {
  /** Progress percentage from 0 to 100. */
  progressPct: number;
  fillColor: string;
  trackColor?: string;
  height?: number;
  accessibilityLabel?: string;
  valueNow?: number;
  valueMax?: number;
  style?: StyleProp<ViewStyle>;
}

const useNativeDriver = Platform.OS !== 'web';

/**
 * Reduced-motion-safe animated horizontal progress bar using transform (translateX + scaleX)
 * so native drivers run at 60fps without layout thrash.
 */
export const ProgressBar = memo(function ProgressBar({
  progressPct,
  fillColor,
  trackColor = '#E7E4DC',
  height = 7,
  accessibilityLabel,
  valueNow,
  valueMax,
  style,
}: ProgressBarProps) {
  const reduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(progressPct) ? progressPct : 0));
  const ratio = clamped / 100;
  const [trackWidth, setTrackWidth] = useState(0);
  const anim = useAnimatedValue(reduced ? ratio : 0);

  useEffect(() => {
    if (reduced) {
      anim.setValue(ratio);
      return;
    }
    const animation = Animated.timing(anim, {
      toValue: ratio,
      duration: motion.reveal,
      easing: motion.ease,
      isInteraction: false,
      useNativeDriver,
    });
    animation.start();
    return () => animation.stop();
  }, [anim, ratio, reduced]);

  const radius = Math.ceil(height / 2);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={
        valueNow !== undefined && valueMax !== undefined
          ? { min: 0, max: valueMax, now: Math.min(valueNow, valueMax) }
          : { min: 0, max: 100, now: Math.round(clamped) }
      }
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 0 && w !== trackWidth) setTrackWidth(w);
      }}
      style={[
        styles.track,
        { height, borderRadius: radius, backgroundColor: trackColor },
        style,
      ]}
    >
      {trackWidth > 0 ? (
        <Animated.View
          style={{
            width: trackWidth,
            height: '100%',
            borderRadius: radius,
            backgroundColor: fillColor,
            transform: [
              {
                translateX: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-trackWidth / 2, 0],
                }),
              },
              { scaleX: anim },
            ],
          }}
        />
      ) : (
        <View
          style={{
            width: `${clamped}%`,
            height: '100%',
            borderRadius: radius,
            backgroundColor: fillColor,
          }}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  track: {
    overflow: 'hidden',
    width: '100%',
  },
});
