import { PetAnchor } from '../pet/anchors';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { palette } from '../theme/tokens';
import { AppText, ErrorState, light, Loading, MIN_TOUCH_TARGET, Screen } from './ui';
import type { Theme } from '../theme/tokens';

/** Back-button header for pushed screens. */
export function Header({ title, right, theme = light, fallback = '/home', petAnchorId = 'page.title' }: { title: string; right?: ReactNode; theme?: Theme; fallback?: string; petAnchorId?: string }) {
  const { t } = useTranslation();
  const dark = theme.name === 'arena';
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
      <PetAnchor id={petAnchorId} style={styles.title}><AppText variant="section" theme={theme} accessibilityRole="header">{title}</AppText></PetAnchor>
      {right}
    </View>
  );
}

export function DetailState({ title, fallback, theme = light, loading, error, onRetry }: {
  title: string;
  fallback: string;
  theme?: Theme;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
}) {
  return (
    <Screen theme={theme}>
      <Header title={title} fallback={fallback} theme={theme} />
      {loading ? <Loading theme={theme} /> : <ErrorState error={error} onRetry={onRetry} theme={theme} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  title: { flex: 1, minWidth: 0 },
  back: { width: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
