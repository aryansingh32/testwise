import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useAnimatedValue } from '../../lib/animated';
import { AppText, MIN_TOUCH_TARGET } from '../ui';
import { useReducedMotion } from '../Motion';

interface StakeDuelSpaceButtonProps {
  label: string;
  active: boolean;
  onPress: () => void;
  halfWidth?: boolean;
  compact?: boolean;
}

const STYLE_ELEMENT_ID = 'tw-uiverse-stake-duel-style';

/** Scoped CSS adapted from StealthWorm/spotty-horse-48 — uses padding-box clipping & Testwise navy/amber/sapphire tokens. */
const SCOPED_WEB_CSS = `
[data-stake-cosmic-btn="true"],
[data-stake-cosmic-btn="reduced"] {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  overflow: hidden !important;
  min-height: ${MIN_TOUCH_TARGET}px;
  background-size: 300% 300% !important;
  cursor: pointer;
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border-radius: 12px !important;
  transition: transform 0.3s ease, border-color 0.25s ease, box-shadow 0.3s ease;
  border: 2px solid transparent !important;
  background-image:
    linear-gradient(#0F1B3D, #0F1B3D),
    linear-gradient(137.48deg, #FDE68A 10%, #F59E0B 38%, #3B82F6 70%, #6366F1 92%) !important;
  background-origin: border-box !important;
  background-clip: padding-box, border-box !important;
}

[data-stake-cosmic-btn="true"] {
  animation: twStakeGradient301 5s ease infinite;
}

[data-stake-cosmic-active="true"] {
  background-image:
    linear-gradient(#16244D, #16244D),
    linear-gradient(137.48deg, #FDE68A 10%, #F59E0B 38%, #3B82F6 70%, #6366F1 92%) !important;
  box-shadow: 0 0 14px rgba(245, 158, 11, 0.34);
}

[data-stake-cosmic-stars-wrap="true"] {
  position: absolute !important;
  inset: 0 !important;
  z-index: 1;
  width: 100%;
  height: 100%;
  overflow: hidden;
  transition: background-color 0.3s ease;
  border-radius: 10px;
  pointer-events: none;
}

[data-stake-cosmic-active="true"] [data-stake-cosmic-stars-wrap="true"] {
  background-color: rgba(22, 36, 77, 0.35);
}

[data-stake-cosmic-glow="true"] {
  position: absolute !important;
  inset: 0 !important;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  width: 100%;
  z-index: 0;
  pointer-events: none;
}

[data-stake-cosmic-circle="one"],
[data-stake-cosmic-circle="two"] {
  width: 50%;
  height: 18px;
  filter: blur(14px);
  border-radius: 999px;
}

[data-stake-cosmic-btn="true"] [data-stake-cosmic-circle="one"],
[data-stake-cosmic-btn="true"] [data-stake-cosmic-circle="two"] {
  animation: twStakePulse3011 4s infinite;
}

[data-stake-cosmic-circle="one"] {
  background: rgba(245, 158, 11, 0.36);
}

[data-stake-cosmic-circle="two"] {
  background: rgba(59, 130, 246, 0.44);
}

[data-stake-cosmic-stars="true"] {
  position: relative;
  background: transparent;
  width: 40rem;
  height: 40rem;
}

[data-stake-cosmic-stars="true"]::after {
  content: "";
  position: absolute;
  top: -6rem;
  left: -18rem;
  width: 100%;
  height: 100%;
  background-image: radial-gradient(#ffffff 1px, transparent 1%);
  background-size: 28px 28px;
}

[data-stake-cosmic-stars="true"]::before {
  content: "";
  position: absolute;
  top: 0;
  left: -30%;
  width: 170%;
  height: 360%;
  background-image: radial-gradient(#ffffff 1px, transparent 1%);
  background-size: 36px 36px;
  opacity: 0.65;
}

[data-stake-cosmic-btn="true"] [data-stake-cosmic-stars="true"]::after {
  animation: twStakeAnimStarRotate 90s linear infinite;
}

[data-stake-cosmic-btn="true"] [data-stake-cosmic-stars="true"]::before {
  animation: twStakeAnimStar 60s linear infinite;
}

[data-stake-cosmic-label="true"] {
  position: relative;
  z-index: 2;
  color: #ffffff;
  text-shadow: 0 0 8px rgba(255, 255, 255, 0.35);
}

@media (hover: hover) {
  [data-stake-cosmic-btn="true"]:hover,
  [data-stake-cosmic-btn="reduced"]:hover {
    transform: scale(1.02);
    filter: brightness(1.06) !important;
  }
  [data-stake-cosmic-btn="true"]:hover [data-stake-cosmic-stars-wrap="true"],
  [data-stake-cosmic-btn="reduced"]:hover [data-stake-cosmic-stars-wrap="true"] {
    background-color: rgba(15, 27, 61, 0.6);
  }
}

[data-stake-cosmic-btn="true"]:active,
[data-stake-cosmic-btn="reduced"]:active {
  border: 2px solid #F59E0B !important;
  background-origin: border-box !important;
  background-clip: padding-box, border-box !important;
  animation: none !important;
  transform: scale(0.985);
}

[data-stake-cosmic-btn="true"]:active [data-stake-cosmic-circle],
[data-stake-cosmic-btn="reduced"]:active [data-stake-cosmic-circle] {
  background: rgba(245, 158, 11, 0.65) !important;
}

@keyframes twStakeAnimStar {
  from { transform: translateY(0); }
  to { transform: translateY(-24rem); }
}

@keyframes twStakeAnimStarRotate {
  from { transform: rotate(360deg); }
  to { transform: rotate(0deg); }
}

@keyframes twStakeGradient301 {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}

@keyframes twStakePulse3011 {
  0% {
    transform: scale(0.75);
    box-shadow: 0 0 0 0 rgba(0, 0, 0, 0.7);
  }
  70% {
    transform: scale(1);
    box-shadow: 0 0 0 8px rgba(0, 0, 0, 0);
  }
  100% {
    transform: scale(0.75);
    box-shadow: 0 0 0 0 rgba(0, 0, 0, 0);
  }
}
`;

export function StakeDuelSpaceButton({
  label,
  active,
  onPress,
  halfWidth = false,
  compact = false,
}: StakeDuelSpaceButtonProps) {
  const reducedMotion = useReducedMotion();
  const pulseAnim = useAnimatedValue(0);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    if (!document.getElementById(STYLE_ELEMENT_ID)) {
      const el = document.createElement('style');
      el.id = STYLE_ELEMENT_ID;
      el.textContent = SCOPED_WEB_CSS;
      document.head.appendChild(el);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || reducedMotion) {
      pulseAnim.setValue(0.5);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 2000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 2000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim, reducedMotion]);

  if (Platform.OS === 'web') {
    const webBtnData = {
      dataSet: {
        stakeCosmicBtn: reducedMotion ? 'reduced' : 'true',
        stakeCosmicActive: active ? 'true' : 'false',
      },
    } as object;
    const webStarsWrap = { dataSet: { stakeCosmicStarsWrap: 'true' } } as object;
    const webStars = { dataSet: { stakeCosmicStars: 'true' } } as object;
    const webGlow = { dataSet: { stakeCosmicGlow: 'true' } } as object;
    const webCircleOne = { dataSet: { stakeCosmicCircle: 'one' } } as object;
    const webCircleTwo = { dataSet: { stakeCosmicCircle: 'two' } } as object;
    const webLabel = { dataSet: { stakeCosmicLabel: 'true' } } as object;

    return (
      <Pressable
        {...webBtnData}
        onPress={onPress}
        accessibilityRole="tab"
        aria-selected={active}
        accessibilityState={{ selected: active }}
        accessibilityLabel={label}
        style={[styles.baseLayout, halfWidth && styles.halfWidth]}
      >
        <View {...webStarsWrap} pointerEvents="none">
          <View {...webStars} />
        </View>

        <View {...webGlow} pointerEvents="none">
          <View {...webCircleOne} />
          <View {...webCircleTwo} />
        </View>

        <View {...webLabel} style={styles.labelWrap} pointerEvents="none">
          <AppText
            weight="extrabold"
            size={compact ? 12 : 13}
            color="#FFFFFF"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            style={{ letterSpacing: 0.3 }}
          >
            {label}
          </AppText>
        </View>
      </Pressable>
    );
  }

  // Native fallback using Expo LinearGradient + Animated pulsing aurora glow
  const glowScale = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.08] });
  const glowOpacity = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.8] });

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      aria-selected={active}
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.nativeOuter, halfWidth && styles.halfWidth, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      <LinearGradient
        colors={['#FDE68A', '#F59E0B', '#3B82F6', '#6366F1']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.nativeGradientBorder}
      >
        <View style={[styles.nativeCore, active && styles.nativeCoreActive]}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.nativeGlowWrap,
              { transform: [{ scale: glowScale }], opacity: glowOpacity },
            ]}
          >
            <View style={[styles.nativeAuraCircle, { backgroundColor: 'rgba(245, 158, 11, 0.36)' }]} />
            <View style={[styles.nativeAuraCircle, { backgroundColor: 'rgba(59, 130, 246, 0.44)' }]} />
          </Animated.View>
          <View style={styles.nativeStarDotA} pointerEvents="none" />
          <View style={styles.nativeStarDotB} pointerEvents="none" />
          <View style={styles.nativeStarDotC} pointerEvents="none" />
          <AppText
            weight="extrabold"
            size={compact ? 12 : 13}
            color="#FFFFFF"
            numberOfLines={1}
            style={{ zIndex: 2, letterSpacing: 0.3 }}
          >
            {label}
          </AppText>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  baseLayout: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  labelWrap: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfWidth: {
    flexBasis: '48%',
    flexGrow: 1,
  },
  nativeOuter: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    overflow: 'hidden',
  },
  nativeGradientBorder: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    padding: 2,
    borderRadius: 12,
  },
  nativeCore: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET - 4,
    backgroundColor: '#0F1B3D',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    overflow: 'hidden',
  },
  nativeCoreActive: {
    backgroundColor: '#16244D',
  },
  nativeGlowWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  nativeAuraCircle: {
    width: 44,
    height: 22,
    borderRadius: 11,
  },
  nativeStarDotA: {
    position: 'absolute',
    top: 10,
    left: '18%',
    width: 2,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.75)',
  },
  nativeStarDotB: {
    position: 'absolute',
    bottom: 11,
    right: '20%',
    width: 2,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.65)',
  },
  nativeStarDotC: {
    position: 'absolute',
    top: 14,
    right: '36%',
    width: 1.5,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
});
