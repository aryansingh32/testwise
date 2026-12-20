import type { SeriesCardDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { arenaLight } from '../../theme/tokens';
import { SeriesCard } from '../SeriesCard';
import { Chip, StateView } from '../ui';

type Filter = 'all' | 'free' | 'paid' | 'enrolled';

export function ExamSeriesTab({
  examId,
  series,
}: {
  examId: string;
  series: SeriesCardDto[];
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Filter>('all');

  const filtered = series.filter((s) => {
    if (filter === 'free') return s.pricePaise === 0;
    if (filter === 'paid') return s.pricePaise > 0;
    if (filter === 'enrolled') return s.enrolled;
    return true;
  });

  if (!series.length) {
    return (
      <StateView
        theme={arenaLight}
        icon="layers-outline"
        title={t('examHub.seriesEmpty')}
        body={t('examHub.seriesEmptyBody')}
        action={t('store.browseAll')}
        onAction={() => router.push({ pathname: '/store', params: { examId } })}
      />
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.filterRow}>
        {(['all', 'free', 'paid', 'enrolled'] as Filter[]).map((f) => (
          <Chip
            key={f}
            theme={arenaLight}
            compact
            label={
              f === 'all'
                ? t('store.all')
                : f === 'free'
                  ? t('store.free')
                  : f === 'paid'
                    ? t('store.paid')
                    : t('store.enrolledOnly')
            }
            active={filter === f}
            onPress={() => setFilter(f)}
          />
        ))}
      </View>

      {filtered.length === 0 ? (
        <StateView
          theme={arenaLight}
          icon="filter-outline"
          title={t('store.empty')}
          action={t('store.clearFilters')}
          onAction={() => setFilter('all')}
        />
      ) : (
        <View style={styles.grid}>
          {filtered.map((s) => (
            <View key={s.id} style={styles.cell}>
              <SeriesCard s={s} />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '48.8%', minWidth: 270, flexGrow: 1 },
});
