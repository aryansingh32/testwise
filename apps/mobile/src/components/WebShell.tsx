import type { ReactNode } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

/** Widest the app column gets on desktop/tablet browsers; phones always fill the screen. */
export const WEB_MAX_WIDTH = 480;

/** Width the app actually renders at. Use instead of `useWindowDimensions().width` for anything sized from the screen width. */
export function useAppWidth() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width > WEB_MAX_WIDTH + 32 ? WEB_MAX_WIDTH : width;
}

/**
 * On the web, a wide window shows the app as a phone-sized column centred on a branded backdrop instead of
 * stretching layouts built for ~400px across a 1920px monitor. Narrow windows (real phones) are untouched.
 * On native this renders its children as-is.
 */
export function WebShell({ children }: { children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  if (Platform.OS !== 'web' || width <= WEB_MAX_WIDTH + 32) return <>{children}</>;
  // Tall enough windows get a framed "device" look; short ones just use the full height.
  const framed = height >= 760;
  return (
    <View style={styles.backdrop}>
      <View aria-hidden pointerEvents="none" style={[styles.glow, { top: -160, left: -120, backgroundColor: 'rgba(245,158,11,0.16)' }]} />
      <View aria-hidden pointerEvents="none" style={[styles.glow, { bottom: -200, right: -140, backgroundColor: 'rgba(96,165,250,0.16)' }]} />
      <View style={[styles.column, framed && styles.framed]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0B1530', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  glow: { position: 'absolute', width: 520, height: 520, borderRadius: 260 },
  column: { flex: 1, width: '100%', maxWidth: WEB_MAX_WIDTH, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  framed: {
    flex: 0,
    height: '92%',
    maxHeight: 900,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 48,
    shadowOffset: { width: 0, height: 24 },
  },
});
