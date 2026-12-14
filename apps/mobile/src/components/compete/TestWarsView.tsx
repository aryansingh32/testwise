import type { CompeteTaxonomyPreferenceDto, TournamentCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';
import { TournamentCard } from '../TournamentCard';
import { AppText, Chip, ErrorState, Loading, StateView, arena } from '../ui';

type Group = 'live' | 'starting_soon' | 'upcoming' | 'registered' | 'past';

interface TestWarsViewProps {
  prefs: CompeteTaxonomyPreferenceDto;
  columns: number;
  onClearTaxonomy: () => void;
}

export function TestWarsView({ prefs, columns, onClearTaxonomy }: TestWarsViewProps) {
  const { t } = useTranslation();
  const { config } = useSession();
  const hubCfg = config?.['compete.hub'];
  const paidAllowed = Boolean(config?.['policy.money']?.paidEntryEnabled);

  const [group, setGroup] = useState<Group>('upcoming');
  const [entryFilter, setEntryFilter] = useState<'FREE' | 'PAID' | undefined>();
  const [sponsoredOnly, setSponsoredOnly] = useState(false);

  const query = new URLSearchParams({
    group,
    ...(prefs.examId ? { examId: prefs.examId } : {}),
    ...(prefs.subjectId ? { subjectId: prefs.subjectId } : {}),
    ...(prefs.chapterId ? { chapterId: prefs.chapterId } : {}),
    ...(prefs.topicId ? { topicId: prefs.topicId } : {}),
    ...(entryFilter ? { entryMode: entryFilter } : {}),
    ...(sponsoredOnly ? { fundingSource: 'SPONSOR' } : {}),
  }).toString();

  const listQ = useQuery({
    queryKey: ['tournaments', query],
    queryFn: () => api<TournamentCardDto[]>(`/v1/tournaments?${query}`),
    refetchInterval: 30_000,
  });

  const groups: Array<{ key: Group; label: string }> = [
    { key: 'live', label: t('compete.testWars.live') },
    { key: 'starting_soon', label: t('compete.testWars.startingSoon') },
    { key: 'upcoming', label: t('compete.testWars.upcoming') },
    { key: 'registered', label: t('compete.testWars.registered') },
    { key: 'past', label: t('compete.testWars.past') },
  ];

  const items = listQ.data ?? [];

  return (
    <View style={styles.wrap}>
      <PetAnchor id="arena.groups" route="/arena" subTab="test_wars">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {groups.map((g) => (
            <Chip key={g.key} theme={arena} label={g.label} active={group === g.key} onPress={() => setGroup(g.key)} />
          ))}
        </ScrollView>
      </PetAnchor>

      {(paidAllowed || hubCfg?.sponsoredEventsEnabled) && (
        <PetAnchor id="arena.filters" route="/arena" subTab="test_wars">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            <Chip theme={arena} label={t('arena.freeOnly')} active={entryFilter === 'FREE'} onPress={() => setEntryFilter(entryFilter === 'FREE' ? undefined : 'FREE')} />
            {paidAllowed && (
              <Chip theme={arena} label={t('arena.paidOnly')} active={entryFilter === 'PAID'} onPress={() => setEntryFilter(entryFilter === 'PAID' ? undefined : 'PAID')} />
            )}
            {hubCfg?.sponsoredEventsEnabled && (
              <Chip theme={arena} label={t('compete.testWars.sponsored')} active={sponsoredOnly} onPress={() => setSponsoredOnly((v) => !v)} />
            )}
          </ScrollView>
        </PetAnchor>
      )}

      {listQ.isLoading ? (
        <View style={styles.pad}><Loading theme={arena} /></View>
      ) : listQ.error ? (
        <View style={styles.pad}><ErrorState theme={arena} error={listQ.error} onRetry={listQ.refetch} /></View>
      ) : !items.length ? (
        <PetAnchor id="arena.list" route="/arena" subTab="test_wars" style={styles.pad}>
          <View style={styles.emptyBox}>
            <StateView
              theme={arena}
              icon="trophy-outline"
              title={t('arena.empty')}
              action={
                prefs.examId || prefs.subjectId || entryFilter || sponsoredOnly
                  ? t('compete.taxonomy.reset')
                  : undefined
              }
              onAction={() => {
                setEntryFilter(undefined);
                setSponsoredOnly(false);
                onClearTaxonomy();
              }}
            />
          </View>
        </PetAnchor>
      ) : (
        <View style={[styles.grid, columns > 1 && styles.grid2]}>
          {items.map((item, idx) => (
            <View key={item.id} style={columns > 1 ? styles.cell2 : styles.cell1}>
              {idx === 0 ? (
                <PetAnchor id="arena.list" route="/arena" subTab="test_wars" funnel="contest">
                  <TournamentCard t={item} />
                </PetAnchor>
              ) : (
                <TournamentCard t={item} />
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  row: { gap: 8 },
  pad: {},
  emptyBox: { alignItems: 'center', gap: 10 },
  resetBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: palette.amber },
  grid: { gap: 12 },
  grid2: { flexDirection: 'row', flexWrap: 'wrap' },
  cell1: { width: '100%' },
  cell2: { width: '48.8%' },
});
