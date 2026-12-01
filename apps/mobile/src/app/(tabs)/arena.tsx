import type { ExamDto, TournamentCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { CoinDuels } from '../../components/CoinDuels';
import { DuelHub, DuelLeagues } from '../../components/DuelHub';
import { PetHelpButton } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { TournamentCard } from '../../components/TournamentCard';
import { useWindowClass } from '../../components/WebShell';
import { AppText, Chip, ErrorState, Loading, Screen, StateView, arena } from '../../components/ui';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette } from '../../theme/tokens';

type Tab = 'tournaments' | 'duels' | 'coin' | 'leagues';
type Group = 'live' | 'upcoming' | 'past';

export default function Arena() {
  const columns = useWindowClass() === 'expanded' ? 2 : 1;
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const params = useLocalSearchParams<{ exam?: string; tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'duels' ? 'duels' : 'tournaments');
  const [group, setGroup] = useState<Group>('upcoming');
  const [examId, setExamId] = useState<string | undefined>(params.exam);
  const [entry, setEntry] = useState<'FREE' | 'PAID' | undefined>();
  const flags = config?.['features.flags'];
  const paidAllowed = config?.['policy.money'].paidEntryEnabled;
  const coinDuelsOn = !!config?.['duels.paid']?.enabled && !!config?.['wallet.settings']?.enabled && flags?.duels !== false;

  useEffect(() => {
    // Deep-link parameters can change while this tab remains mounted.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.exam) setExamId(params.exam);
  }, [params.exam]);
  useEffect(() => {
    // Synchronize an incoming deep link with the selected tab.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.tab === 'duels' || params.tab === 'leagues' || params.tab === 'coin') setTab(params.tab);
  }, [params.tab]);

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
        <AppText variant="page" theme={arena} accessibilityRole="header">{t('arena.title')}</AppText>
        <AppText size={14} theme={arena} muted>{t('arena.subtitle')}</AppText>
        <PetAnchor id="arena.overview"><PetHelpButton dark /></PetAnchor>
      </View>

      {tabs.filter((x) => x.show).length > 1 && (
        <PetAnchor id="arena.tabs" style={styles.segment}>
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
      <PetAnchor id="arena.groups" style={styles.groups}>
        {(['live', 'upcoming', 'past'] as Group[]).map((g) => (
          <Chip key={g} theme={arena} label={t(`tournament.${g}`)} active={group === g} onPress={() => setGroup(g)} />
        ))}
      </PetAnchor>
      {(!!exams.data?.length || paidAllowed) && (
        <PetAnchor id="arena.filters">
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
          key={`tournament-columns-${columns}`}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? styles.tournamentRow : undefined}
          data={list.isLoading || list.error ? [] : list.data}
          keyExtractor={(i) => i.id}
          ListHeaderComponent={tournamentFiltersHeader}
          contentContainerStyle={{ paddingBottom: 40, gap: 16, flexGrow: 1, maxWidth: 1100, width: '100%', alignSelf: 'center' }}
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={list.refetch} tintColor="#FFFFFF" />}
          renderItem={({ item, index }) => {
            const card = (
              <View style={columns > 1 ? styles.tournamentCell : styles.tournamentSingle}>
                <TournamentCard t={item} />
              </View>
            );
            return index === 0 ? <PetAnchor id="arena.list" style={columns > 1 ? styles.tournamentCell : undefined}>{card}</PetAnchor> : card;
          }}
          ListEmptyComponent={
            <PetAnchor id="arena.list" style={{ paddingHorizontal: 20 }}>
              {list.isLoading ? (
                <Loading theme={arena} />
              ) : list.error ? (
                <ErrorState theme={arena} error={list.error} onRetry={list.refetch} />
              ) : (
                <StateView theme={arena} icon="trophy-outline" title={t('arena.empty')} action={examId || entry ? t('store.clearFilters') : undefined} onAction={() => { setExamId(undefined); setEntry(undefined); }} />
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
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16, gap: 4 },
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
