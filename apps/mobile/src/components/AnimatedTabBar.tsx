import type { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useAnimatedValue } from '../lib/animated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PetAnchor } from '../pet/anchors';
import { motion, useReducedMotion } from './Motion';
import { AppText } from './ui';
import { palette } from '../theme/tokens';

/** Keep the consistent Testwise light navigation bar color across all tabs including the redesigned Compete sheet. */
type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const DARK_ROUTES = new Set<string>();

const LIGHT = { plate: '#FFFFFF', edge: '#F1F2F4', inactive: '#6B7280', active: '#92400E', pill: 'rgba(245,158,11,0.14)' };
const DARK = { plate: '#0A1230', edge: 'rgba(255,255,255,0.10)', inactive: 'rgba(255,255,255,0.65)', active: palette.amber, pill: 'rgba(245,158,11,0.20)' };

/**
 * Bottom navigation that adapts to the page behind it and moves with intent. Built from depth layers, animating only
 * transform and opacity (GPU-friendly, native driver):
 *   0 plate (light) and plate (dark) cross-fade as the page theme changes
 *   1 amber indicator pill that slides under the active tab
 *   2 immediate press feedback on each tab
 *   3 labels
 * Reduced-motion users get the same states without movement. Every tab is a labelled, selectable button.
 */
export function AnimatedTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const reduceMotion = useReducedMotion();
  const expanded = viewportWidth >= 768;
  const routes = state.routes.filter((r) => (descriptors[r.key].options as { href?: string | null }).href !== null);
  const focusedRoute = state.routes[state.index];
  const currentTabRoute = `/${focusedRoute.name}`;
  const dark = DARK_ROUTES.has(focusedRoute.name);
  const colors = dark ? DARK : LIGHT;
  const activeSlot = Math.max(0, routes.findIndex((r) => r.key === focusedRoute.key));
  const slotWidth = width / Math.max(1, routes.length);

  const darkness = useAnimatedValue(dark ? 1 : 0);
  const slide = useAnimatedValue(activeSlot);

  useEffect(() => {
    if (reduceMotion) {
      darkness.setValue(dark ? 1 : 0);
      slide.setValue(activeSlot);
      return;
    }
    const transition = Animated.parallel([
      Animated.timing(darkness, { toValue: dark ? 1 : 0, duration: motion.change, easing: motion.ease, useNativeDriver: Platform.OS !== 'web', isInteraction: false }),
      Animated.timing(slide, { toValue: activeSlot, duration: motion.change, easing: motion.ease, useNativeDriver: Platform.OS !== 'web', isInteraction: false }),
    ]);
    transition.start();
    return () => transition.stop();
  }, [dark, activeSlot, reduceMotion, darkness, slide]);

  const translateX = slide.interpolate({ inputRange: [0, Math.max(1, routes.length - 1)], outputRange: [0, slotWidth * Math.max(1, routes.length - 1)] });

  const renderTab = (route: (typeof routes)[number], i: number, rail = false) => {
    const { options } = descriptors[route.key];
    const focused = route.key === focusedRoute.key;
    const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : options.title ?? route.name;
    return (
      <PetAnchor key={route.key} id={`nav.${route.name}`} route={currentTabRoute} label={label} style={rail ? undefined : styles.tabWrap}>
        <TabButton
          focused={focused}
          rail={rail}
          activeBackground={colors.pill}
          label={label}
          labelColor={focused ? colors.active : colors.inactive}
          icon={options.tabBarIcon?.({ focused, color: focused ? colors.active : colors.inactive, size: 22 })}
          onPress={() => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
          }}
          onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
          testID={`tab-${route.name}`}
          index={i}
        />
      </PetAnchor>
    );
  };

  if (expanded) {
    return (
      <PetAnchor id="nav.bar" route={currentTabRoute} style={[styles.rail, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: LIGHT.plate, borderRightColor: LIGHT.edge, borderRightWidth: StyleSheet.hairlineWidth }]} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: darkness, backgroundColor: DARK.plate, borderRightColor: DARK.edge, borderRightWidth: StyleSheet.hairlineWidth }]} />
        <View style={styles.railList} accessibilityRole="tablist">
          {routes.map((route, i) => renderTab(route, i, true))}
        </View>
      </PetAnchor>
    );
  }

  return (
    <PetAnchor id="nav.bar" route={currentTabRoute}>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {/* depth 0: plates */}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: LIGHT.plate, borderTopColor: LIGHT.edge, borderTopWidth: StyleSheet.hairlineWidth }]} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: darkness, backgroundColor: DARK.plate, borderTopColor: DARK.edge, borderTopWidth: StyleSheet.hairlineWidth }]} />
        <View style={styles.row} accessibilityRole="tablist">
          {/* depth 1: sliding pill */}
          {width > 0 && (
            <Animated.View pointerEvents="none" style={[styles.pill, { width: slotWidth, transform: [{ translateX }] }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <View style={[styles.pillShape, { backgroundColor: colors.pill }]} />
            </Animated.View>
          )}
          {routes.map((route, i) => renderTab(route, i))}
        </View>
      </View>
    </PetAnchor>
  );
}

function TabButton({ focused, label, labelColor, icon, onPress, onLongPress, testID, rail = false, activeBackground }: { focused: boolean; label: string; labelColor: string; icon: React.ReactNode; onPress: () => void; onLongPress: () => void; testID: string; index: number; rail?: boolean; activeBackground: string }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }} aria-selected={focused}
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
      style={({ pressed }) => [styles.tab, rail && styles.railTab, rail && focused && { backgroundColor: activeBackground }, pressed && { opacity: 0.8 }]}
      android_ripple={Platform.OS === 'android' ? { color: 'rgba(245,158,11,0.15)', borderless: true, radius: 34 } : undefined}
    >
      <View style={[styles.iconBox, rail && styles.railIconBox]}>
        {icon}
      </View>
      <View>
        <AppText variant="label" weight="bold" size={12} color={labelColor} numberOfLines={rail ? 2 : 1} style={rail ? styles.railLabel : undefined}>{label}</AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { paddingTop: 6, overflow: 'hidden' },
  rail: { width: 112, flexShrink: 0, alignSelf: 'stretch', overflow: 'hidden' },
  railList: { flex: 1, gap: 8, paddingHorizontal: 10 },
  row: { flexDirection: 'row', alignItems: 'stretch', minHeight: 60 },
  tabWrap: { flex: 1, minWidth: 0 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, minWidth: 0, borderRadius: 12 },
  railTab: { flex: 0, minHeight: 64, paddingHorizontal: 4, paddingVertical: 8 },
  iconBox: { width: 44, height: 28, alignItems: 'center', justifyContent: 'center' },
  railIconBox: { height: 26 },
  railLabel: { textAlign: 'center' },
  pill: { position: 'absolute', top: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  pillShape: { width: '86%', maxWidth: 120, height: '96%', borderRadius: 14 },
});
