import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { api } from '../lib/api';
import { storage } from '../lib/storage';
import { palette, radius } from '../theme/tokens';
import { AppText, Card } from './ui';

interface GuideData {
  title: string;
  subtitle: string;
  tips: string[];
}

export function NewcomerGuide({ page }: { page: 'home' | 'practice' | 'arena' | 'wallet' }) {
  const { i18n } = useTranslation();
  const lang = i18n.language === 'HI' ? 'HI' : 'EN';
  const storageKey = `guide_dismissed_${page}`;

  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    void storage.get(storageKey).then((v) => {
      setDismissed(v === 'true');
    });
  }, [storageKey]);

  const { data, isLoading, refetch, isFetching } = useQuery<GuideData>({
    queryKey: ['page-guide', page, lang],
    queryFn: () => api<GuideData>('/v1/ai/page-guide', { method: 'POST', body: { page, language: lang } }),
    staleTime: 5 * 60_000,
  });

  const onDismiss = async () => {
    setDismissed(true);
    setExpanded(false);
    await storage.set(storageKey, 'true');
  };

  const onReopen = () => {
    setExpanded(true);
  };

  if (dismissed === null) return null;

  // When dismissed, show a compact helpful pill so the user can always bring it back
  if (dismissed && !expanded) {
    return (
      <Pressable onPress={onReopen} style={styles.helpPill} accessibilityRole="button" accessibilityLabel="Page Guide">
        <Ionicons name="bulb-outline" size={15} color={palette.amberDark} />
        <AppText weight="bold" size={12} color="#92400E">
          {lang === 'HI' ? 'पेज गाइड देखें' : 'Newcomer Guide'}
        </AppText>
      </Pressable>
    );
  }

  return (
    <Card style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={styles.badge}>
          <Ionicons name="sparkles" size={13} color="#FFFFFF" />
          <AppText weight="extrabold" size={10} color="#FFFFFF">AI GAMIFICATION GUIDE</AppText>
        </View>
        <Pressable onPress={onDismiss} hitSlop={10} accessibilityLabel="Dismiss guide">
          <Ionicons name="close" size={18} color="#9CA3AF" />
        </Pressable>
      </View>

      {isLoading ? (
        <View style={{ paddingVertical: 14, alignItems: 'center' }}>
          <ActivityIndicator size="small" color={palette.amber} />
        </View>
      ) : (
        <>
          <View style={{ marginTop: 8 }}>
            <AppText weight="extrabold" size={15} color="#1E293B">
              {data?.title ?? 'Quick Page Guide'}
            </AppText>
            <AppText size={12} muted style={{ marginTop: 2 }}>
              {data?.subtitle ?? 'Learn the rules and boost your performance.'}
            </AppText>
          </View>

          <View style={{ gap: 8, marginTop: 10 }}>
            {data?.tips.map((tip, idx) => (
              <View key={idx} style={styles.tipRow}>
                <View style={styles.tipDot}>
                  <Ionicons name="checkmark" size={12} color={palette.green} />
                </View>
                <AppText size={12} color="#334155" style={{ flex: 1, lineHeight: 17 }}>
                  {tip}
                </AppText>
              </View>
            ))}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#FEF3C7' }}>
            <Pressable
              onPress={() => void refetch()}
              disabled={isFetching}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <Ionicons name="refresh" size={14} color={palette.amberDark} />
              <AppText size={12} weight="bold" color="#92400E">
                {isFetching ? (lang === 'HI' ? 'अपडेट हो रहा है...' : 'Refreshing...') : (lang === 'HI' ? 'AI से ताज़ा सुझाव लें' : 'Refresh AI Tips')}
              </AppText>
            </Pressable>

            <Pressable onPress={onDismiss} style={styles.gotItBtn}>
              <AppText weight="extrabold" size={12} color="#FFFFFF">
                {lang === 'HI' ? 'समझ गया ✓' : 'Got it ✓'}
              </AppText>
            </Pressable>
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFDF5',
    borderColor: '#FDE68A',
    borderWidth: 1.5,
    borderRadius: radius.md,
    padding: 14,
    marginVertical: 4,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: palette.amber,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  tipDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  helpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#FCD34D',
    marginVertical: 4,
  },
  gotItBtn: {
    backgroundColor: palette.amber,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
});

