import { useEffect, type ReactNode } from 'react';
import { GLOBAL_CSS } from '../theme/web';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

/** Keep a phone-sized window focused, then open up to a useful tablet and desktop workspace. */
export const WEB_MAX_WIDTH = 1180;

export type WindowClass = 'compact' | 'medium' | 'expanded';

/** Window size classes work for tablets, split-screen windows, foldables, and browser resizing. */
export function useWindowClass(): WindowClass {
  const { width } = useWindowDimensions();
  if (width >= 1024) return 'expanded';
  if (width >= 768) return 'medium';
  return 'compact';
}

export function useAppWidth() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' ? Math.min(width, WEB_MAX_WIDTH) : width;
}

export function WebShell({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const sheet = document.createElement('style');
    sheet.id = 'testwise-browser-styles';
    sheet.textContent = GLOBAL_CSS;
    document.head.appendChild(sheet);
    return () => sheet.remove();
  }, []);
  if (Platform.OS !== 'web') return <>{children}</>;
  return (
    <View style={styles.backdrop}>
      <View style={[styles.column, width >= 768 && styles.tabletColumn, width > WEB_MAX_WIDTH && styles.columnBorder]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#EAE6DD',
    alignItems: 'center',
    ...(Platform.OS === 'web' ? ({ minHeight: '100dvh' } as object) : {}),
  },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: WEB_MAX_WIDTH,
    backgroundColor: '#FAF9F5',
    overflow: 'hidden',
    ...(Platform.OS === 'web' ? ({ minHeight: '100dvh' } as object) : {}),
  },
  tabletColumn: { backgroundColor: '#FAF9F5' },
  columnBorder: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#DFDCD3' },
});
