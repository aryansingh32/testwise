import { PetAnchor } from '../pet/anchors';
import { Ionicons } from '@expo/vector-icons';
import { petPageKeyFromRoute } from '@testwise/shared';
import { router, usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { palette } from '../theme/tokens';
import { AppText, ErrorState, light, Loading, MIN_TOUCH_TARGET, Screen } from './ui';
import type { Theme } from '../theme/tokens';

/** Back-button header for pushed screens. */
export function Header({
  title,
  right,
  theme = light,
  fallback = '/home',
  petAnchorId,
}: {
  title: string;
  right?: ReactNode;
  theme?: Theme;
  fallback?: string;
  petAnchorId?: string;
}) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const dark = theme.name === 'arena';
  const resolvedAnchorId = petAnchorId ?? `${petPageKeyFromRoute(pathname || fallback)}.overview`;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback as never))}
        style={({ pressed }) => [styles.back, { backgroundColor: dark ? 'rgba(255,255,255,0.1)' : '#F6F7F9', opacity: pressed ? 0.65 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
      >
        <Ionicons name="chevron-back" size={22} color={dark ? '#FFFFFF' : palette.ink} />
      </Pressable>
      <PetAnchor id={resolvedAnchorId} route={pathname || fallback} label={title} style={styles.title}>
        <AppText variant="section" theme={theme} accessibilityRole="header" aria-level={1} numberOfLines={2} style={styles.titleText}>
          {title}
        </AppText>
      </PetAnchor>
      {right}
    </View>
  );
}

export function DetailState({ title, fallback, theme = light, loading, error, onRetry, petAnchorId, right }: {
  title: string;
  fallback: string;
  theme?: Theme;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  petAnchorId?: string;
  right?: ReactNode;
}) {
  return (
    <Screen theme={theme} style={{ flex: 1, backgroundColor: theme.bg }}>
      <Header title={title} fallback={fallback} theme={theme} petAnchorId={petAnchorId} right={right} />
      {loading ? <Loading theme={theme} /> : <ErrorState error={error} onRetry={onRetry} theme={theme} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'nowrap', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  title: { flex: 1, minWidth: 0 },
  titleText: { flexShrink: 1 },
  back: { width: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
