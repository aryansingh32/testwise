import { Ionicons } from '@expo/vector-icons';
import type { DuelHistoryDto, MyTournamentRowDto, SeriesCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { MyBookingsSection } from '../../components/compete/MyBookingsSection';
import { SeriesCard } from '../../components/SeriesCard';
import { AppText, Card, ErrorState, Loading, Pill, Screen, StateView } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDateTime, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { fetchMyStakeBookings } from '../../lib/stakeApi';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { arenaLight, obsidian, palette, radius } from '../../theme/tokens';

type Tab = 'tournaments' | 'duels' | 'series' | 'history';
interface HistoryRow {
  id: string;
  titleEn: string;
  titleHi: string | null;
  tournamentSlug: string | null;
  score: number | null;
  maxScore: number | null;
  accuracy: number | null;
  submittedAt: string | null;
}

function resolveTestsTab(raw?: string): Tab {
  if (raw === 'duels' || raw === 'bookings' || raw === 'stake') return 'duels';
  if (raw === 'series' || raw === 'history' || raw === 'tournaments') return raw;
  return 'tournaments';
}

function TournamentRow({ r }: { r: MyTournamentRowDto }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const live = r.status === 'LIVE';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/tournament/[slug]', params: { slug: r.slug } })}
      style={({ pressed }) => [styles.tRow, pressed && { opacity: 0.85 }]}
    >
      <View
        style={[
          styles.tColor,
          { backgroundColor: r.bannerColor + '16', borderColor: r.bannerColor + '36', borderWidth: 1 },
        ]}
      >
        <Ionicons name="trophy-outline" size={19} color={r.bannerColor} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <AppText weight="bold" size={15} numberOfLines={1}>
          {L(r.titleEn, r.titleHi)}
        </AppText>
        <AppText size={12} muted>
          {formatDateTime(r.startsAt, language)}
        </AppText>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
          {live && <Pill label={t('tournament.live')} color={palette.red} icon="radio-button-on" />}
          <Pill label={t(`myTests.status.${r.registrationStatus}`)} color="#F3F4F6" textColor="#4B5563" />
          {r.attemptStatus && r.attemptStatus !== 'IN_PROGRESS' && (
            <Pill label={t('register.submitted')} color="#ECFDF5" textColor={palette.green} />
          )}
        </View>
      </View>
      {r.rank ? (
        <View style={{ alignItems: 'flex-end' }}>
          <AppText numeric weight="extrabold" size={18} color={palette.amber}>
            #{r.rank}
          </AppText>
          <AppText numeric size={11} muted>
            {r.score}
          </AppText>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={18} color="#6B7280" />
      )}
    </Pressable>
  );
}

function DuelHistoryRow({ item }: { item: DuelHistoryDto }) {
  const { language } = useSession();
  const outcomeMeta =
    item.outcome === 'WIN'
      ? { label: 'WIN', bg: '#ECFDF5', fg: '#047857' }
      : item.outcome === 'DRAW'
        ? { label: 'DRAW', bg: '#FFFBEB', fg: '#92400E' }
        : item.outcome === 'ABANDONED'
          ? { label: 'LEFT', bg: '#F1F5F9', fg: '#475569' }
          : { label: 'LOSS', bg: '#FEF2F2', fg: '#B91C1C' };
  const subtitle = [
    item.examNameEn,
    item.subjectNameEn,
    item.format,
    item.finishedAt ? formatDateTime(item.finishedAt, language) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/duels/play', params: { duelId: item.id } })}
      style={({ pressed }) => [styles.tRow, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.tColor, { backgroundColor: outcomeMeta.bg }]}>
        <AppText weight="extrabold" size={11} color={outcomeMeta.fg}>
          {outcomeMeta.label}
        </AppText>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <AppText weight="bold" size={14.5} numberOfLines={1} style={{ flexShrink: 1 }}>
            vs {item.opponentName}
          </AppText>
          {item.isPaid && (
            <View style={styles.paidTag}>
              <AppText weight="extrabold" size={10} color="#92400E">
                STAKE
              </AppText>
            </View>
          )}
        </View>
        <AppText size={12} muted numberOfLines={1}>
          {subtitle || 'Quiz Battle'}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <AppText numeric weight="extrabold" size={14} color={obsidian.bg}>
          {item.yourScore}–{item.opponentScore}
        </AppText>
        <AppText
          numeric
          weight="bold"
          size={11.5}
          color={item.ratingChange >= 0 ? '#047857' : '#B91C1C'}
        >
          {item.ratingChange >= 0 ? `+${item.ratingChange}` : item.ratingChange} RP
        </AppText>
      </View>
    </Pressable>
  );
}

export default function MyTests() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [prevParamTab, setPrevParamTab] = useState(params.tab);
  const [tab, setTab] = useState<Tab>(() => resolveTestsTab(params.tab));
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('tests', 0);

  if (params.tab !== prevParamTab) {
    setPrevParamTab(params.tab);
    setTab(resolveTestsTab(params.tab));
  }

  usePetPage({ route: '/tests', pageKey: 'tests', subTab: tab, scrollKey: 'tests' });

  const tournaments = useQuery({
    queryKey: ['my-tournaments'],
    queryFn: () => api<MyTournamentRowDto[]>('/v1/me/tournaments'),
    enabled: tab === 'tournaments',
  });
  const bookings = useQuery({
    queryKey: ['my-stake-bookings'],
    queryFn: fetchMyStakeBookings,
    enabled: tab === 'duels',
  });
  const duelHistory = useQuery({
    queryKey: ['my-duel-history'],
    queryFn: () => api<DuelHistoryDto[]>('/v1/compete/history?pageSize=40'),
    enabled: tab === 'duels',
  });
  const series = useQuery({
    queryKey: ['my-series'],
    queryFn: () => api<SeriesCardDto[]>('/v1/me/series'),
    enabled: tab === 'series',
  });
  const history = useQuery({
    queryKey: ['my-history'],
    queryFn: () => api<HistoryRow[]>('/v1/me/attempts'),
    enabled: tab === 'history',
  });

  const isLoading =
    tab === 'tournaments'
      ? tournaments.isLoading
      : tab === 'duels'
        ? bookings.isLoading && duelHistory.isLoading
        : tab === 'series'
          ? series.isLoading
          : history.isLoading;

  const activeError =
    tab === 'tournaments'
      ? tournaments.error
      : tab === 'duels'
        ? bookings.error && duelHistory.error
          ? bookings.error
          : null
        : tab === 'series'
          ? series.error
          : history.error;

  const refetchActive = () => {
    if (tab === 'tournaments') void tournaments.refetch();
    else if (tab === 'duels') {
      void bookings.refetch();
      void duelHistory.refetch();
    } else if (tab === 'series') void series.refetch();
    else void history.refetch();
  };

  return (
    <Screen style={{ backgroundColor: arenaLight.bg }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 12, maxWidth: 840, width: '100%', alignSelf: 'center' }}>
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
            {(['tournaments', 'duels', 'series', 'history'] as Tab[]).map((x) => (
              <PetAnchor key={x} id={`tests.tab.${x}`} route="/tests" label={t(`myTests.${x}`)} style={styles.tabAnchor}>
                <Pressable
                  onPress={() => setTab(x)}
                  style={({ pressed }) => [styles.segBtn, tab === x && styles.segOn, pressed && { opacity: 0.78 }]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === x }}
                  aria-selected={tab === x}
                >
                  <AppText
                    weight="bold"
                    size={12.5}
                    style={styles.segLabel}
                    numberOfLines={1}
                    color={tab === x ? obsidian.text : arenaLight.textMuted}
                  >
                    {t(`myTests.${x}`)}
                  </AppText>
                </Pressable>
              </PetAnchor>
            ))}
          </View>
        </PetAnchor>
      </View>

      {isLoading ? (
        <View style={{ flex: 1 }}>
          <Loading />
        </View>
      ) : activeError ? (
        <PetAnchor id="tests.retry" route="/tests" subTab={tab} label={t('common.retry')}>
          <ErrorState error={activeError} onRetry={refetchActive} />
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
              refreshControl={
                <RefreshControl refreshing={tournaments.isRefetching} onRefresh={tournaments.refetch} tintColor={palette.amber} />
              }
              renderItem={({ item }) => <TournamentRow r={item} />}
              ListEmptyComponent={
                <StateView
                  icon="trophy-outline"
                  title={t('myTests.noTournaments')}
                  action={t('myTests.browse')}
                  onAction={() => router.push({ pathname: '/arena', params: { tab: 'test_wars' } })}
                />
              }
            />
          ) : tab === 'duels' ? (
            <ScrollView
              ref={bindScrollRef}
              onScroll={onPetScroll}
              scrollEventThrottle={32}
              contentContainerStyle={styles.list}
              refreshControl={
                <RefreshControl
                  refreshing={bookings.isRefetching || duelHistory.isRefetching}
                  onRefresh={refetchActive}
                  tintColor={palette.amber}
                />
              }
            >
              {bookings.data && bookings.data.active.length > 0 && (
                <MyBookingsSection
                  bookings={bookings.data.active}
                  variant="light"
                  maxItems={20}
                  onChanged={() => void bookings.refetch()}
                />
              )}
              {bookings.data && bookings.data.history.length > 0 && (
                <MyBookingsSection
                  bookings={bookings.data.history}
                  variant="light"
                  maxItems={20}
                  onChanged={() => void bookings.refetch()}
                />
              )}
              {duelHistory.data && duelHistory.data.length > 0 && (
                <View style={{ gap: 10 }}>
                  <AppText weight="extrabold" size={15} color={obsidian.bg}>
                    {t('myTests.recentDuels')}
                  </AppText>
                  <View style={{ gap: 10 }}>
                    {duelHistory.data.map((d) => (
                      <DuelHistoryRow key={d.id} item={d} />
                    ))}
                  </View>
                </View>
              )}
              {!bookings.data?.active.length && !bookings.data?.history.length && !duelHistory.data?.length && (
                <StateView
                  icon="flash-outline"
                  title={t('myTests.noDuels')}
                  action={t('myTests.noDuelsAction')}
                  onAction={() => router.push({ pathname: '/arena', params: { tab: 'stake_duel' } })}
                />
              )}
            </ScrollView>
          ) : tab === 'series' ? (
            <FlatList
              key="series"
              ref={bindScrollRef}
              onScroll={onPetScroll}
              scrollEventThrottle={32}
              data={series.data}
              keyExtractor={(s) => s.id}
              contentContainerStyle={styles.list}
              refreshControl={
                <RefreshControl refreshing={series.isRefetching} onRefresh={series.refetch} tintColor={palette.amber} />
              }
              renderItem={({ item }) => <SeriesCard s={item} variant="horizontal" />}
              ListEmptyComponent={
                <StateView
                  icon="bag-handle-outline"
                  title={t('myTests.noSeries')}
                  action={t('myTests.browse')}
                  onAction={() => router.push('/store')}
                />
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
              refreshControl={
                <RefreshControl refreshing={history.isRefetching} onRefresh={history.refetch} tintColor={palette.amber} />
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/result/[attemptId]', params: { attemptId: item.id } })}
                >
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={styles.score}>
                      <AppText numeric weight="extrabold" size={14} color={palette.ink}>
                        {item.maxScore ? Math.round(((item.score ?? 0) / item.maxScore) * 100) : 0}%
                      </AppText>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <AppText weight="bold" size={14} numberOfLines={1}>
                        {L(item.titleEn, item.titleHi)}
                      </AppText>
                      <AppText size={12} muted>
                        {[
                          item.score != null && item.maxScore != null ? `${item.score}/${item.maxScore}` : null,
                          item.accuracy != null ? `${item.accuracy}%` : null,
                          item.submittedAt ? formatDateTime(item.submittedAt, language) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </AppText>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color="#6B7280" />
                  </Card>
                </Pressable>
              )}
              ListEmptyComponent={<StateView icon="time-outline" title={t('myTests.noHistory')} />}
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
  segment: { flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: '#EBE8E0', gap: 2 },
  tabAnchor: { flex: 1, minWidth: 0 },
  segBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 42, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 10 },
  segLabel: { textAlign: 'center' },
  segOn: { backgroundColor: obsidian.bg },
  list: { padding: 20, gap: 12, flexGrow: 1, maxWidth: 840, width: '100%', alignSelf: 'center', paddingBottom: 110 },
  tRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: arenaLight.border },
  tColor: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  paidTag: { paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A' },
  score: { width: 52, height: 52, borderRadius: 26, borderWidth: 3, borderColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
});
