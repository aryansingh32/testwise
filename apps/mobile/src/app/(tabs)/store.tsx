import { Ionicons } from '@expo/vector-icons';
import type { ExamDto, SeriesCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { NewcomerGuide } from '../../components/NewcomerGuide';
import { SeriesCard } from '../../components/SeriesCard';
import { AppText, Button, Card, Chip, ErrorState, Loading, Screen, StateView, useFont } from '../../components/ui';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { palette, radius } from '../../theme/tokens';

type PriceFilter = 'all' | 'free' | 'paid' | 'under99' | '100to499' | '500plus';
type SortOption = 'featured' | 'price_asc' | 'price_desc' | 'tests_desc';

export default function Store() {
  const { t } = useTranslation();
  const L = useLocalized();
  const font = useFont();
  const [examId, setExamId] = useState<string | undefined>();
  const [q, setQ] = useState('');
  const [priceFilter, setPriceFilter] = useState<PriceFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const exams = useQuery({ queryKey: ['catalog-exams'], queryFn: () => api<ExamDto[]>('/v1/catalog/exams', { auth: false }) });
  const params = new URLSearchParams({ ...(examId && { examId }) }).toString();
  const list = useQuery({ queryKey: ['store', params], queryFn: () => api<SeriesCardDto[]>(`/v1/store/series?${params}`) });

  const activeFilterCount = (examId ? 1 : 0) + (priceFilter !== 'all' ? 1 : 0) + (sortBy !== 'featured' ? 1 : 0);

  const clearAllFilters = () => {
    setExamId(undefined);
    setPriceFilter('all');
    setSortBy('featured');
    setQ('');
  };

  const filteredAndSorted = useMemo(() => {
    if (!list.data) return [];
    let items = [...list.data];

    // Client-side instant search filter
    if (q.trim()) {
      const term = q.trim().toLowerCase();
      items = items.filter((s) => {
        const titleEn = s.titleEn?.toLowerCase() ?? '';
        const titleHi = s.titleHi?.toLowerCase() ?? '';
        const examEn = s.examName?.en?.toLowerCase() ?? '';
        const examHi = s.examName?.hi?.toLowerCase() ?? '';
        return titleEn.includes(term) || titleHi.includes(term) || examEn.includes(term) || examHi.includes(term);
      });
    }

    // Price filter
    if (priceFilter === 'free') {
      items = items.filter((s) => s.pricePaise === 0);
    } else if (priceFilter === 'paid') {
      items = items.filter((s) => s.pricePaise > 0);
    } else if (priceFilter === 'under99') {
      items = items.filter((s) => s.pricePaise > 0 && s.pricePaise < 9900);
    } else if (priceFilter === '100to499') {
      items = items.filter((s) => s.pricePaise >= 10000 && s.pricePaise <= 49900);
    } else if (priceFilter === '500plus') {
      items = items.filter((s) => s.pricePaise >= 50000);
    }

    // Sort
    if (sortBy === 'price_asc') {
      items.sort((a, b) => a.pricePaise - b.pricePaise);
    } else if (sortBy === 'price_desc') {
      items.sort((a, b) => b.pricePaise - a.pricePaise);
    } else if (sortBy === 'tests_desc') {
      items.sort((a, b) => b.testCount - a.testCount);
    } else if (sortBy === 'featured') {
      items.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
    }

    return items;
  }, [list.data, q, priceFilter, sortBy]);

  return (
    <Screen>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <AppText weight="extrabold" size={28}>{t('store.title')}</AppText>
        <AppText size={13} muted>{t('store.subtitle')}</AppText>

        {/* Search Bar + Advanced Filter Button */}
        <View style={styles.searchRow}>
          <View style={styles.search}>
            <Ionicons name="search" size={18} color="#9CA3AF" />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={t('store.search')}
              placeholderTextColor="#9CA3AF"
              returnKeyType="search"
              style={{ flex: 1, fontFamily: font('medium'), fontSize: 14, color: palette.ink, paddingVertical: 10 }}
            />
            {q ? (
              <Pressable onPress={() => setQ('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            onPress={() => setShowAdvanced(true)}
            style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
            accessibilityRole="button"
            accessibilityLabel={t('store.filters')}
          >
            <Ionicons name="options-outline" size={20} color={activeFilterCount > 0 ? '#FFFFFF' : palette.ink} />
            {activeFilterCount > 0 && (
              <View style={styles.badgeCount}>
                <AppText weight="extrabold" size={10} color="#FFFFFF">{activeFilterCount}</AppText>
              </View>
            )}
          </Pressable>
        </View>
        <NewcomerGuide page="practice" />
      </View>

      {/* Quick Price Filter Chips */}
      <View style={{ marginTop: 8 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 4, gap: 8 }}>
          <Chip label={t('store.all')} active={priceFilter === 'all'} onPress={() => setPriceFilter('all')} />
          <Chip label={t('store.free')} active={priceFilter === 'free'} onPress={() => setPriceFilter(priceFilter === 'free' ? 'all' : 'free')} />
          <Chip label={t('store.paid')} active={priceFilter === 'paid'} onPress={() => setPriceFilter(priceFilter === 'paid' ? 'all' : 'paid')} />
          <Chip label={t('store.under99')} active={priceFilter === 'under99'} onPress={() => setPriceFilter(priceFilter === 'under99' ? 'all' : 'under99')} />
          <Chip label={t('store.price100to499')} active={priceFilter === '100to499'} onPress={() => setPriceFilter(priceFilter === '100to499' ? 'all' : '100to499')} />
          <Chip label={t('store.price500plus')} active={priceFilter === '500plus'} onPress={() => setPriceFilter(priceFilter === '500plus' ? 'all' : '500plus')} />
        </ScrollView>
      </View>

      {/* Exam Categories */}
      <View style={{ marginTop: 4 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 8, gap: 8 }}>
          <Chip label={t('store.all')} active={!examId} onPress={() => setExamId(undefined)} />
          {exams.data?.map((e) => (
            <Chip
              key={e.id}
              label={L(e.nameEn, e.nameHi) ?? e.nameEn}
              active={examId === e.id}
              onPress={() => setExamId(examId === e.id ? undefined : e.id)}
            />
          ))}
        </ScrollView>
      </View>

      {/* Results Header / Active Filters bar */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 6 }}>
        <AppText size={12} muted weight="bold">
          {t('store.resultsCount', { count: filteredAndSorted.length })}
        </AppText>
        {activeFilterCount > 0 && (
          <Pressable onPress={clearAllFilters} hitSlop={8}>
            <AppText size={12} color={palette.amber} weight="bold">{t('store.clearFilters')}</AppText>
          </Pressable>
        )}
      </View>

      {list.isLoading ? (
        <Loading />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.refetch} />
      ) : (
        <FlatList
          data={filteredAndSorted}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 16, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={list.refetch} tintColor={palette.amber} />}
          renderItem={({ item }) => <SeriesCard s={item} />}
          ListEmptyComponent={
            <StateView
              icon="bag-handle-outline"
              title={t('store.empty')}
              action={activeFilterCount > 0 ? t('store.clearFilters') : undefined}
              onAction={activeFilterCount > 0 ? clearAllFilters : undefined}
            />
          }
        />
      )}

      {/* Advanced Search & Filter Modal */}
      <Modal visible={showAdvanced} animationType="slide" transparent onRequestClose={() => setShowAdvanced(false)}>
        <View style={styles.modalScrim}>
          <Card style={styles.modalCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <AppText weight="extrabold" size={20}>{t('store.advancedSearch')}</AppText>
              <Pressable onPress={() => setShowAdvanced(false)} hitSlop={12}>
                <Ionicons name="close" size={24} color="#6B7280" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingBottom: 16 }}>
              {/* Pricing Filter Section */}
              <View style={{ gap: 8 }}>
                <AppText weight="bold" size={14}>{t('store.allPrices')}</AppText>
                <View style={styles.wrapChips}>
                  <Chip label={t('store.all')} active={priceFilter === 'all'} onPress={() => setPriceFilter('all')} />
                  <Chip label={t('store.free')} active={priceFilter === 'free'} onPress={() => setPriceFilter('free')} />
                  <Chip label={t('store.paid')} active={priceFilter === 'paid'} onPress={() => setPriceFilter('paid')} />
                  <Chip label={t('store.under99')} active={priceFilter === 'under99'} onPress={() => setPriceFilter('under99')} />
                  <Chip label={t('store.price100to499')} active={priceFilter === '100to499'} onPress={() => setPriceFilter('100to499')} />
                  <Chip label={t('store.price500plus')} active={priceFilter === '500plus'} onPress={() => setPriceFilter('500plus')} />
                </View>
              </View>

              {/* Sort By Section */}
              <View style={{ gap: 8 }}>
                <AppText weight="bold" size={14}>{t('store.sortBy')}</AppText>
                <View style={styles.wrapChips}>
                  <Chip label={t('store.sortFeatured')} active={sortBy === 'featured'} onPress={() => setSortBy('featured')} />
                  <Chip label={t('store.sortPriceLow')} active={sortBy === 'price_asc'} onPress={() => setSortBy('price_asc')} />
                  <Chip label={t('store.sortPriceHigh')} active={sortBy === 'price_desc'} onPress={() => setSortBy('price_desc')} />
                  <Chip label={t('store.sortTests')} active={sortBy === 'tests_desc'} onPress={() => setSortBy('tests_desc')} />
                </View>
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Button title={t('store.clearFilters')} variant="secondary" onPress={clearAllFilters} style={{ flex: 1 }} />
              <Button title={t('common.done') ?? 'Done'} onPress={() => setShowAdvanced(false)} style={{ flex: 1 }} />
            </View>
          </Card>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F3F4F6', borderRadius: radius.md, paddingHorizontal: 12 },
  filterBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: '#F3F4F6', alignItems: 'center', justifyContent: 'center' },
  filterBtnActive: { backgroundColor: palette.amber },
  badgeCount: { position: 'absolute', top: -3, right: -3, width: 18, height: 18, borderRadius: 9, backgroundColor: palette.red, alignItems: 'center', justifyContent: 'center' },
  modalScrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#FFFFFF', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 20, maxHeight: '80%' },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
