// From Uiverse.io by anand_4957 - https://uiverse.io/anand_4957/moody-ladybug-99
// MIT License, Copyright (c) anand_4957 (Anand Kotadiya)

import { useEffect } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { useAnimatedValue } from '../lib/animated';
import { arena, light, palette, type Theme } from '../theme/tokens';
import { useReducedMotion } from './Motion';

interface SpeederLoaderProps {
  theme?: Theme;
  compact?: boolean;
}

const SPEEDER_STYLE_ID = 'tw-uiverse-speeder-loader-css';

function ensureSpeederStyleInjected() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (!document.getElementById(SPEEDER_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = SPEEDER_STYLE_ID;
    style.textContent = SCOPED_SPEEDER_CSS;
    document.head.appendChild(style);
  }
}

/** Scoped, GPU-composited adaptation of moody-ladybug-99 (zero layout-thrashing left% animations). */
const SCOPED_SPEEDER_CSS = `
[data-tw-speeder-theme="light"] {
  --tw-speeder-hull: #1B1E27;
  --tw-speeder-jet: #D97706;
  --tw-speeder-streak: rgba(27, 30, 39, 0.22);
}

[data-tw-speeder-theme="arena"] {
  --tw-speeder-hull: #F5B841;
  --tw-speeder-jet: #F7F5F0;
  --tw-speeder-streak: rgba(197, 202, 213, 0.42);
}

[data-tw-speeder-stage="true"],
[data-tw-speeder-stage="reduced"] {
  position: relative;
  width: 100%;
  max-width: 280px;
  height: 104px;
  overflow: hidden !important;
  contain: layout paint;
  margin-inline: auto;
}

[data-tw-speeder-stage="reduced"] {
  max-width: 240px;
}

[data-tw-speeder="craft"] {
  position: absolute !important;
  top: 52%;
  left: 50%;
  margin-left: -62px;
  will-change: transform;
}

[data-tw-speeder-stage="true"] [data-tw-speeder="craft"] {
  animation: twSpeederJitter 0.4s linear infinite;
}

[data-tw-speeder-stage="reduced"] [data-tw-speeder="craft"] {
  animation: twSpeederBreath 2s ease-in-out infinite;
}

[data-tw-speeder="wing"] {
  height: 5px !important;
  width: 35px !important;
  background-color: var(--tw-speeder-hull) !important;
  position: absolute !important;
  top: -19px;
  left: 60px;
  border-radius: 2px 10px 1px 0 !important;
}

[data-tw-speeder="base"] {
  position: relative;
}

[data-tw-speeder="nose"] {
  position: absolute !important;
  width: 0 !important;
  height: 0 !important;
  box-sizing: content-box !important;
  border-top: 6px solid transparent !important;
  border-right: 100px solid var(--tw-speeder-hull) !important;
  border-bottom: 6px solid transparent !important;
  border-left: 0 solid transparent !important;
  background: transparent !important;
}

[data-tw-speeder="nose"]::before {
  content: "";
  height: 22px;
  width: 22px;
  border-radius: 50%;
  background: var(--tw-speeder-hull);
  position: absolute;
  right: -110px;
  top: -16px;
}

[data-tw-speeder="nose"]::after {
  content: "";
  position: absolute;
  width: 0;
  height: 0;
  box-sizing: content-box;
  border-top: 0 solid transparent;
  border-right: 55px solid var(--tw-speeder-hull);
  border-bottom: 16px solid transparent;
  top: -16px;
  right: -98px;
}

[data-tw-speeder="face"] {
  position: absolute !important;
  height: 12px !important;
  width: 20px !important;
  background-color: var(--tw-speeder-hull) !important;
  border-radius: 20px 20px 0 0 !important;
  transform: rotate(-40deg);
  right: -125px;
  top: -15px;
}

[data-tw-speeder="face"]::after {
  content: "";
  height: 12px;
  width: 12px;
  background: var(--tw-speeder-hull);
  right: 4px;
  top: 7px;
  position: absolute;
  transform: rotate(40deg);
  transform-origin: 50% 50%;
  border-radius: 0 0 0 2px;
}

[data-tw-speeder-fazer] {
  width: 30px !important;
  height: 2px !important;
  background-color: var(--tw-speeder-jet) !important;
  position: absolute !important;
  left: 0;
  border-radius: 999px;
  will-change: transform, opacity;
}

[data-tw-speeder-fazer="1"] {
  top: 0;
}

[data-tw-speeder-fazer="2"] {
  top: 3px;
}

[data-tw-speeder-fazer="3"] {
  top: 1px;
}

[data-tw-speeder-fazer="4"] {
  top: 4px;
}

[data-tw-speeder-stage="true"] [data-tw-speeder-fazer="1"] {
  animation: twSpeederFazer1 0.2s linear infinite;
}

[data-tw-speeder-stage="true"] [data-tw-speeder-fazer="2"] {
  animation: twSpeederFazer2 0.4s linear infinite;
}

[data-tw-speeder-stage="true"] [data-tw-speeder-fazer="3"] {
  animation: twSpeederFazer3 0.4s linear infinite;
  animation-delay: -1s;
}

[data-tw-speeder-stage="true"] [data-tw-speeder-fazer="4"] {
  animation: twSpeederFazer4 1s linear infinite;
  animation-delay: -1s;
}

[data-tw-speeder="longfazers"] {
  position: absolute !important;
  inset: 0 !important;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

[data-tw-speeder-streak] {
  position: absolute !important;
  left: 0;
  height: 2px !important;
  width: 56px !important;
  border-radius: 999px;
  background-color: var(--tw-speeder-streak) !important;
  will-change: transform, opacity;
}

[data-tw-speeder-streak="1"] { top: 20%; }
[data-tw-speeder-streak="2"] { top: 40%; }
[data-tw-speeder-streak="3"] { top: 60%; }
[data-tw-speeder-streak="4"] { top: 80%; }

[data-tw-speeder-stage="true"] [data-tw-speeder-streak="1"] {
  animation: twSpeederWindFar 0.6s linear infinite;
  animation-delay: -5s;
}

[data-tw-speeder-stage="true"] [data-tw-speeder-streak="2"] {
  animation: twSpeederWindFar 0.8s linear infinite;
  animation-delay: -1s;
}

[data-tw-speeder-stage="true"] [data-tw-speeder-streak="3"] {
  animation: twSpeederWindClose 0.6s linear infinite;
}

[data-tw-speeder-stage="true"] [data-tw-speeder-streak="4"] {
  animation: twSpeederWindClose 0.5s linear infinite;
  animation-delay: -3s;
}

[data-tw-speeder-stage="reduced"] [data-tw-speeder-streak="2"],
[data-tw-speeder-stage="reduced"] [data-tw-speeder-streak="4"] {
  opacity: 0.45;
  transform: translateX(24px);
}

[data-tw-speeder-stage="reduced"] [data-tw-speeder-streak="1"],
[data-tw-speeder-stage="reduced"] [data-tw-speeder-streak="3"] {
  opacity: 0.25;
  transform: translateX(180px);
}

@keyframes twSpeederFazer1 {
  0% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(-80px); opacity: 0; }
}

@keyframes twSpeederFazer2 {
  0% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(-100px); opacity: 0; }
}

@keyframes twSpeederFazer3 {
  0% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(-50px); opacity: 0; }
}

@keyframes twSpeederFazer4 {
  0% { transform: translateX(0); opacity: 1; }
  100% { transform: translateX(-140px); opacity: 0; }
}

@keyframes twSpeederJitter {
  0% { transform: translate(2px, 1px) rotate(0deg); }
  10% { transform: translate(-1px, -3px) rotate(-1deg); }
  20% { transform: translate(-2px, 0px) rotate(1deg); }
  30% { transform: translate(1px, 2px) rotate(0deg); }
  40% { transform: translate(1px, -1px) rotate(1deg); }
  50% { transform: translate(-1px, 3px) rotate(-1deg); }
  60% { transform: translate(-1px, 1px) rotate(0deg); }
  70% { transform: translate(3px, 1px) rotate(-1deg); }
  80% { transform: translate(-2px, -1px) rotate(1deg); }
  90% { transform: translate(2px, 1px) rotate(0deg); }
  100% { transform: translate(1px, -2px) rotate(-1deg); }
}

@keyframes twSpeederBreath {
  0%, 100% { opacity: 0.72; }
  50% { opacity: 1; }
}

@keyframes twSpeederWindFar {
  0% { transform: translateX(320px); opacity: 0.9; }
  100% { transform: translateX(-120px); opacity: 0; }
}

@keyframes twSpeederWindClose {
  0% { transform: translateX(290px); opacity: 0.85; }
  100% { transform: translateX(-90px); opacity: 0; }
}
`;

export function SpeederLoader({ theme = light, compact = false }: SpeederLoaderProps) {
  const reducedMotion = useReducedMotion();
  const dark = theme.name === 'arena';

  // Harmonize craft & streak colors with Testwise Daylight Desk vs Floodlit Arena themes
  const hullColor = dark ? palette.amber : arena.surface;
  const jetColor = dark ? '#FDE68A' : palette.amberDark;
  const streakColor = dark ? 'rgba(147, 197, 253, 0.42)' : 'rgba(15, 27, 61, 0.2)';

  const bobAnim = useAnimatedValue(0);
  const windAnim = useAnimatedValue(0);

  if (Platform.OS === 'web') {
    ensureSpeederStyleInjected();
  }

  useEffect(() => {
    ensureSpeederStyleInjected();
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || reducedMotion) {
      bobAnim.setValue(0);
      windAnim.setValue(0);
      return;
    }
    const craftLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(bobAnim, { toValue: 1, duration: 200, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(bobAnim, { toValue: -1, duration: 200, easing: Easing.linear, useNativeDriver: true }),
      ]),
    );
    const windLoop = Animated.loop(
      Animated.timing(windAnim, { toValue: 1, duration: 650, easing: Easing.linear, useNativeDriver: true }),
    );
    craftLoop.start();
    windLoop.start();
    return () => {
      craftLoop.stop();
      windLoop.stop();
    };
  }, [bobAnim, windAnim, reducedMotion]);

  if (Platform.OS === 'web') {
    const scale = compact ? 0.82 : 1;
    return (
      <View
        {...({
          dataSet: {
            twSpeederStage: reducedMotion ? 'reduced' : 'true',
            twSpeederTheme: dark ? 'arena' : 'light',
          },
        } as object)}
        style={[
          styles.webStage,
          { height: compact ? 86 : 104 },
          scale !== 1 && { transform: [{ scale }] },
        ]}
        pointerEvents="none"
      >
        <View {...({ dataSet: { twSpeeder: 'longfazers' } } as object)}>
          <View {...({ dataSet: { twSpeederStreak: '1' } } as object)} />
          <View {...({ dataSet: { twSpeederStreak: '2' } } as object)} />
          <View {...({ dataSet: { twSpeederStreak: '3' } } as object)} />
          <View {...({ dataSet: { twSpeederStreak: '4' } } as object)} />
        </View>

        <View {...({ dataSet: { twSpeeder: 'craft' } } as object)}>
          <View {...({ dataSet: { twSpeeder: 'wing' } } as object)}>
            <View {...({ dataSet: { twSpeederFazer: '1' } } as object)} />
            <View {...({ dataSet: { twSpeederFazer: '2' } } as object)} />
            <View {...({ dataSet: { twSpeederFazer: '3' } } as object)} />
            <View {...({ dataSet: { twSpeederFazer: '4' } } as object)} />
          </View>
          <View {...({ dataSet: { twSpeeder: 'base' } } as object)}>
            <View {...({ dataSet: { twSpeeder: 'nose' } } as object)} />
            <View {...({ dataSet: { twSpeeder: 'face' } } as object)} />
          </View>
        </View>
      </View>
    );
  }

  // Native iOS / Android implementation using pure RN Views + GPU-driven transforms
  const bobY = bobAnim.interpolate({ inputRange: [-1, 1], outputRange: [-2, 2] });
  const windX = windAnim.interpolate({ inputRange: [0, 1], outputRange: [240, -90] });
  const windOpacity = windAnim.interpolate({ inputRange: [0, 0.85, 1], outputRange: [0.9, 0.65, 0] });

  return (
    <View style={[styles.nativeStage, compact && styles.nativeStageCompact]} pointerEvents="none">
      {[20, 42, 64, 82].map((topPct, idx) => (
        <Animated.View
          key={topPct}
          style={[
            styles.nativeStreak,
            {
              top: `${topPct}%`,
              backgroundColor: streakColor,
              opacity: reducedMotion ? 0.35 : windOpacity,
              transform: reducedMotion ? [] : [{ translateX: Animated.subtract(windX, idx * 32) }],
            },
          ]}
        />
      ))}

      <Animated.View style={[styles.nativeCraft, { transform: [{ translateY: bobY }, ...(compact ? [{ scale: 0.85 }] : [])] }]}>
        <View style={[styles.nativeWing, { backgroundColor: hullColor }]} />
        <View style={[styles.nativeNeedle, { borderRightColor: hullColor }]} />
        <View style={[styles.nativeCanopyDot, { backgroundColor: hullColor }]} />
        <View style={[styles.nativeFace, { backgroundColor: hullColor }]} />
        <View style={[styles.nativeJetTrail, { backgroundColor: jetColor }]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  webStage: {
    width: '100%',
    maxWidth: 280,
    minWidth: 220,
    alignSelf: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  nativeStage: {
    width: '100%',
    maxWidth: 260,
    height: 96,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  nativeStageCompact: {
    height: 78,
  },
  nativeStreak: {
    position: 'absolute',
    left: 0,
    width: 48,
    height: 2,
    borderRadius: 999,
  },
  nativeCraft: {
    width: 112,
    height: 36,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeWing: {
    position: 'absolute',
    top: 2,
    left: 48,
    width: 34,
    height: 5,
    borderTopRightRadius: 8,
    borderTopLeftRadius: 2,
  },
  nativeNeedle: {
    position: 'absolute',
    top: 15,
    left: 0,
    width: 0,
    height: 0,
    borderTopWidth: 6,
    borderTopColor: 'transparent',
    borderBottomWidth: 6,
    borderBottomColor: 'transparent',
    borderRightWidth: 94,
  },
  nativeCanopyDot: {
    position: 'absolute',
    top: 8,
    left: 84,
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  nativeFace: {
    position: 'absolute',
    top: 9,
    left: 96,
    width: 16,
    height: 11,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    transform: [{ rotate: '-38deg' }],
  },
  nativeJetTrail: {
    position: 'absolute',
    top: 4,
    left: 22,
    width: 24,
    height: 2,
    borderRadius: 999,
  },
});
