import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { Ionicons } from '@expo/vector-icons';
import type { MyTournamentRowDto, SeriesCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SeriesCard } from '../../components/SeriesCard';
import { AppText, Card, ErrorState, Loading, Pill, Screen, StateView } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDateTime, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';

type Tab = 'tournaments' | 'series' | 'history';
interface HistoryRow { id: string; titleEn: string; titleHi: string | null; tournamentSlug: string | null; score: number | null; maxScore: number | null; accuracy: number | null; submittedAt: string | null }

function resolveTestsTab(raw?: string): Tab {
  if (raw === 'series' || raw === 'history' || raw === 'tournaments') return raw;
  return 'tournaments';
}

function TournamentRow({ r }: { r: MyTournamentRowDto }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const live = r.status === 'LIVE';
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/tournament/[slug]', params: { slug: r.slug } })} style={({ pressed }) => [styles.tRow, pressed && { opacity: 0.85 }]}>
      <View style={[styles.tColor, { backgroundColor: r.bannerColor + '16', borderColor: r.bannerColor + '36', borderWidth: 1 }]}>
        <Ionicons name="trophy-outline" size={19} color={r.bannerColor} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText weight="bold" size={15} numberOfLines={1}>{L(r.titleEn, r.titleHi)}</AppText>
        <AppText size={12} muted>{formatDateTime(r.startsAt, language)}</AppText>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
          {live && <Pill label={t('tournament.live')} color={palette.red} icon="radio-button-on" />}
          <Pill label={t(`myTests.status.${r.registrationStatus}`)} color="#F3F4F6" textColor="#4B5563" />
          {r.attemptStatus && r.attemptStatus !== 'IN_PROGRESS' && <Pill label={t('register.submitted')} color="#ECFDF5" textColor={palette.green} />}
        </View>
      </View>
      {r.rank ? (
        <View style={{ alignItems: 'flex-end' }}>
          <AppText weight="extrabold" size={18} color={palette.amber}>#{r.rank}</AppText>
          <AppText size={11} muted>{r.score}</AppText>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={18} color="#6B7280" />
      )}
    </Pressable>
  );
}

export default function MyTests() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(() => resolveTestsTab(params.tab));
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('tests', 0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(resolveTestsTab(params.tab));
  }, [params.tab]);

  usePetPage({ route: '/tests', pageKey: 'tests', subTab: tab, scrollKey: 'tests' });

  const tournaments = useQuery({ queryKey: ['my-tournaments'], queryFn: () => api<MyTournamentRowDto[]>('/v1/me/tournaments'), enabled: tab === 'tournaments' });
  const series = useQuery({ queryKey: ['my-series'], queryFn: () => api<SeriesCardDto[]>('/v1/me/series'), enabled: tab === 'series' });
  const history = useQuery({ queryKey: ['my-history'], queryFn: () => api<HistoryRow[]>('/v1/me/attempts'), enabled: tab === 'history' });
  const q = tab === 'tournaments' ? tournaments : tab === 'series' ? series : history;

  return (
    <Screen>
      <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 12 }}>
        <PetAnchor id="tests.overview" route="/tests" label={t('myTests.title')}>
          <View style={styles.headerRow}>
            <AppText variant="page" accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>
              {t('myTests.title')}
            </AppText>
            <PetHelpButton label />
          </View>
        </PetAnchor>
        <PetAnchor id="tests.tabs" route="/tests">
          <View style={styles.segment} accessibilityRole="tablist">
            {(['tournaments', 'series', 'history'] as Tab[]).map((x) => (
              <PetAnchor key={x} id={`tests.tab.${x}`} route="/tests" label={t(`myTests.${x}`)} style={styles.tabAnchor}>
                <Pressable onPress={() => setTab(x)} style={({ pressed }) => [styles.segBtn, tab === x && styles.segOn, pressed && { opacity: 0.75 }]} accessibilityRole="tab" accessibilityState={{ selected: tab === x }} aria-selected={tab === x}>
                  <AppText weight="bold" size={13} style={styles.segLabel} color={tab === x ? palette.ink : '#6B7280'}>{t(`myTests.${x}`)}</AppText>
                </Pressable>
              </PetAnchor>
            ))}
          </View>
        </PetAnchor>
      </View>
      {q.isLoading ? (
        <View style={{ flex: 1 }}>
          <Loading />
        </View>
      ) : q.error ? (
        <PetAnchor id="tests.retry" route="/tests" subTab={tab} label={t('common.retry')}>
          <ErrorState error={q.error} onRetry={q.refetch} />
        </PetAnchor>
      ) : (
        <PetAnchor id="tests.list" route="/tests" subTab={tab} style={{ flex: 1 }}>
          {tab === 'tournaments' ? (
            <FlatList
              key="tournaments"
              ref={bindScrollRef}
              onScroll={onPetScroll}
              scrollEventThrottle={32}
              data={tournaments.data}
              keyExtractor={(r) => r.id}
              contentContainerStyle={styles.list}
              refreshControl={<RefreshControl refreshing={tournaments.isRefetching} onRefresh={tournaments.refetch} tintColor={palette.amber} />}
              renderItem={({ item }) => <TournamentRow r={item} />}
              ListEmptyComponent={
                <StateView icon="trophy-outline" title={t('myTests.noTournaments')} action={t('myTests.browse')} onAction={() => router.push('/arena')} />
              }
            />
          ) : tab === 'series' ? (
            <FlatList
              key="series"
              ref={bindScrollRef}
              onScroll={onPetScroll}
              scrollEventThrottle={32}
              data={series.data}
              keyExtractor={(s) => s.id}
              contentContainerStyle={styles.list}
              refreshControl={<RefreshControl refreshing={series.isRefetching} onRefresh={series.refetch} tintColor={palette.amber} />}
              renderItem={({ item }) => <SeriesCard s={item} />}
              ListEmptyComponent={
                <StateView icon="library-outline" title={t('myTests.noSeries')} action={t('myTests.browse')} onAction={() => router.push('/store')} />
              }
            />
          ) : (
            <FlatList
              key="history"
              ref={bindScrollRef}
              onScroll={onPetScroll}
              scrollEventThrottle={32}
              data={history.data}
              keyExtractor={(h) => h.id}
              contentContainerStyle={styles.list}
              refreshControl={<RefreshControl refreshing={history.isRefetching} onRefresh={history.refetch} tintColor={palette.amber} />}
              renderItem={({ item }) => (
                <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/result/[attemptId]', params: { attemptId: item.id } })}>
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={styles.score}><AppText weight="extrabold" size={14} color={palette.ink}>{item.maxScore ? Math.round(((item.score ?? 0) / item.maxScore) * 100) : 0}%</AppText></View>
                    <View style={{ flex: 1 }}>
                      <AppText weight="bold" size={14} numberOfLines={1}>{L(item.titleEn, item.titleHi)}</AppText>
                      <AppText size={12} muted>{[
                        item.score != null && item.maxScore != null ? `${item.score}/${item.maxScore}` : null,
                        item.accuracy != null ? `${item.accuracy}%` : null,
                        item.submittedAt ? formatDateTime(item.submittedAt, language) : null,
                      ].filter(Boolean).join(' · ')}</AppText>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color="#6B7280" />
                  </Card>
                </Pressable>
              )}
              ListEmptyComponent={
                <StateView icon="time-outline" title={t('myTests.noHistory')} />
              }
            />
          )}
        </PetAnchor>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 },
  headerTitle: { flex: 1, minWidth: 0, flexShrink: 1 },
  segment: { flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: '#F3F4F6' },
  tabAnchor: { flex: 1, minWidth: 0 },
  segBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 10 },
  segLabel: { textAlign: 'center' },
  segOn: { backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  list: { padding: 20, gap: 12, flexGrow: 1, maxWidth: 800, width: '100%', alignSelf: 'center' },
  tRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB' },
  tColor: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  score: { width: 52, height: 52, borderRadius: 26, borderWidth: 3, borderColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
});
