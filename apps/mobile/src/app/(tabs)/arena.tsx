import type { ExamDto, TournamentCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { CoinDuels } from '../../components/CoinDuels';
import { DuelHub, DuelLeagues } from '../../components/DuelHub';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { usePetScrollContainer } from '../../pet/scroll';
import { TournamentCard } from '../../components/TournamentCard';
import { useWindowClass } from '../../components/WebShell';
import { AppText, Button, Chip, ErrorState, Loading, Screen, StateView, arena } from '../../components/ui';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette } from '../../theme/tokens';

type Tab = 'tournaments' | 'duels' | 'coin' | 'leagues';
type Group = 'live' | 'upcoming' | 'past';

function resolveArenaTab(rawTab: string | undefined, tournamentsOn: boolean, duelsOn: boolean, coinOn: boolean): Tab {
  if (rawTab === 'coin' && coinOn) return 'coin';
  if (rawTab === 'duels' && duelsOn) return 'duels';
  if (rawTab === 'leagues' && duelsOn) return 'leagues';
  if (rawTab === 'tournaments' && tournamentsOn) return 'tournaments';
  if (tournamentsOn) return 'tournaments';
  if (duelsOn) return 'duels';
  if (coinOn) return 'coin';
  return 'tournaments';
}

export default function Arena() {
  const columns = useWindowClass() === 'expanded' ? 2 : 1;
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('arena-tournaments', 0);
  const params = useLocalSearchParams<{ exam?: string; tab?: string }>();
  const flags = config?.['features.flags'];
  const paidAllowed = config?.['policy.money'].paidEntryEnabled;
  const tournamentsOn = flags?.tournaments !== false;
  const duelsOn = flags?.duels !== false;
  const coinDuelsOn = !!config?.['duels.paid']?.enabled && !!config?.['wallet.settings']?.enabled && duelsOn;
  const [tab, setTab] = useState<Tab>(() => resolveArenaTab(params.tab, tournamentsOn, duelsOn, coinDuelsOn));
  const [group, setGroup] = useState<Group>('upcoming');
  const [examId, setExamId] = useState<string | undefined>(params.exam);
  const [entry, setEntry] = useState<'FREE' | 'PAID' | undefined>();

  useEffect(() => {
    // Deep-link parameters can change while this tab remains mounted.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.exam) setExamId(params.exam);
  }, [params.exam]);
  useEffect(() => {
    // Synchronize incoming deep links (or resetting back to /arena) with the selected tab.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(resolveArenaTab(params.tab, tournamentsOn, duelsOn, coinDuelsOn));
  }, [params.tab, tournamentsOn, duelsOn, coinDuelsOn]);

  usePetPage({
    route: '/arena',
    pageKey: 'arena',
    subTab: tab,
    scrollKey:
      tab === 'tournaments'
        ? 'arena-tournaments'
        : tab === 'duels'
          ? 'arena-duels'
          : tab === 'coin'
            ? 'arena-coin'
            : 'arena-leagues',
    dark: true,
  });

  const exams = useQuery({ queryKey: ['catalog-exams'], queryFn: () => api<ExamDto[]>('/v1/catalog/exams', { auth: false }) });
  const query = new URLSearchParams({ group, ...(examId && { examId }), ...(entry && { entryMode: entry }) }).toString();
  const list = useQuery({
    queryKey: ['tournaments', query],
    queryFn: () => api<TournamentCardDto[]>(`/v1/tournaments?${query}`),
    enabled: tab === 'tournaments',
    refetchInterval: 30_000,
  });

  const tabs: { key: Tab; label: string; show: boolean }[] = [
    { key: 'tournaments', label: t('arena.tournaments'), show: flags?.tournaments !== false },
    { key: 'duels', label: t('arena.duels'), show: flags?.duels !== false },
    { key: 'coin', label: t('coinDuels.title'), show: coinDuelsOn },
    { key: 'leagues', label: t('arena.leagues'), show: flags?.duels !== false },
  ];

  // Shared top header & tab switcher included inside each tab's scrollable surface so the entire page scrolls smoothly.
  const topHeader = (
    <View>
      <View style={styles.header}>
        <PetAnchor id="arena.overview" route="/arena" label={t('arena.title')} style={styles.headerLeft}>
          <AppText variant="page" theme={arena} accessibilityRole="header" numberOfLines={1}>{t('arena.title')}</AppText>
          <AppText size={13} theme={arena} muted numberOfLines={1}>{t('arena.subtitle')}</AppText>
        </PetAnchor>
        <PetHelpButton dark label />
      </View>

      {tabs.filter((x) => x.show).length > 1 && (
        <PetAnchor id="arena.tabs" route="/arena" style={styles.segment}>
          <View style={{ flexDirection: 'row', flex: 1 }} accessibilityRole="tablist">
            {tabs.filter((x) => x.show).map((x) => (
              <Pressable key={x.key} onPress={() => setTab(x.key)} style={({ pressed }) => [styles.segBtn, tab === x.key && styles.segOn, pressed && { opacity: 0.75 }]} accessibilityRole="tab" accessibilityState={{ selected: tab === x.key }} aria-selected={tab === x.key}>
                <AppText weight="bold" size={13} style={styles.segLabel} color={tab === x.key ? palette.ink : 'rgba(255,255,255,0.7)'}>{x.label}</AppText>
              </Pressable>
            ))}
          </View>
        </PetAnchor>
      )}
    </View>
  );

  const tournamentFiltersHeader = (
    <View style={{ marginBottom: 4 }}>
      {topHeader}
      {/* Row 1: when. Row 2: which exam (and free/paid). Scrolls with the page so filters never stay stuck over cards. */}
      <PetAnchor id="arena.groups" route="/arena" subTab="tournaments" style={styles.groups}>
        {(['live', 'upcoming', 'past'] as Group[]).map((g) => (
          <Chip key={g} theme={arena} label={t(`tournament.${g}`)} active={group === g} onPress={() => setGroup(g)} />
        ))}
      </PetAnchor>
      {(!!exams.data?.length || paidAllowed) && (
        <PetAnchor id="arena.filters" route="/arena" subTab="tournaments">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
            <Chip theme={arena} label={t('arena.allExams')} active={!examId && !entry} onPress={() => { setExamId(undefined); setEntry(undefined); }} />
            {exams.data?.map((e) => (
              <Chip key={e.id} theme={arena} label={L(e.nameEn, e.nameHi) ?? e.nameEn} active={examId === e.id} onPress={() => setExamId(examId === e.id ? undefined : e.id)} />
            ))}
            {paidAllowed && (
              <>
                <Chip theme={arena} label={t('arena.freeOnly')} active={entry === 'FREE'} onPress={() => setEntry(entry === 'FREE' ? undefined : 'FREE')} />
                <Chip theme={arena} label={t('arena.paidOnly')} active={entry === 'PAID'} onPress={() => setEntry(entry === 'PAID' ? undefined : 'PAID')} />
              </>
            )}
          </ScrollView>
        </PetAnchor>
      )}
    </View>
  );

  return (
    <Screen theme={arena}>
      {tab === 'tournaments' && (
        <FlatList
          ref={bindScrollRef}
          onScroll={onPetScroll}
          scrollEventThrottle={32}
          key={`tournament-columns-${columns}`}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? styles.tournamentRow : undefined}
          data={list.isLoading || list.error ? [] : list.data}
          keyExtractor={(i) => i.id}
          ListHeaderComponent={tournamentFiltersHeader}
          contentContainerStyle={{ paddingBottom: 40, gap: 16, flexGrow: 1, maxWidth: 1100, width: '100%', alignSelf: 'center' }}
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={list.refetch} tintColor="#FFFFFF" />}
          renderItem={({ item, index }) => {
            const cellStyle = columns > 1 ? styles.tournamentCell : styles.tournamentSingle;
            return index === 0 ? (
              <PetAnchor
                id="arena.list"
                route="/arena"
                subTab="tournaments"
                funnel="contest"
                label={L(item.titleEn, item.titleHi) ?? item.titleEn}
                style={cellStyle}
              >
                <TournamentCard t={item} />
              </PetAnchor>
            ) : (
              <View style={cellStyle}>
                <TournamentCard t={item} />
              </View>
            );
          }}
          ListEmptyComponent={
            <PetAnchor id="arena.list" route="/arena" subTab="tournaments" style={{ paddingHorizontal: 20 }}>
              {list.isLoading ? (
                <Loading theme={arena} />
              ) : list.error ? (
                <ErrorState theme={arena} error={list.error} onRetry={list.refetch} />
              ) : (
                <View style={{ alignItems: 'center' }}>
                  <StateView theme={arena} icon="trophy-outline" title={t('arena.empty')} />
                  {(examId || entry) && (
                    <PetAnchor id="arena.clearFilters" route="/arena" subTab="tournaments" label={t('store.clearFilters')}>
                      <Button
                        title={t('store.clearFilters')}
                        size="md"
                        onPress={() => {
                          setExamId(undefined);
                          setEntry(undefined);
                        }}
                        style={{ marginTop: -12, paddingHorizontal: 24 }}
                      />
                    </PetAnchor>
                  )}
                </View>
              )}
            </PetAnchor>
          }
        />
      )}

      {tab === 'duels' && <DuelHub header={topHeader} />}
      {tab === 'coin' && <CoinDuels header={topHeader} />}
      {tab === 'leagues' && <DuelLeagues header={topHeader} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 14 },
  headerLeft: { flex: 1, minWidth: 0, gap: 2 },
  segment: { flexDirection: 'row', marginHorizontal: 20, padding: 4, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.07)' },
  segBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingVertical: 6, paddingHorizontal: 4, borderRadius: 10 },
  tournamentRow: { gap: 16, paddingHorizontal: 20 },
  tournamentCell: { flex: 1, minWidth: 0 },
  tournamentSingle: { paddingHorizontal: 20 },
  segLabel: { textAlign: 'center' },
  segOn: { backgroundColor: '#FFFFFF' },
  groups: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  filters: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, gap: 8, alignItems: 'center' },
});
