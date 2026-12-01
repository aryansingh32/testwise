import { useReducedMotion } from '../../components/Motion';
import { Ionicons } from '@expo/vector-icons';
import type { ExamDto, SeriesCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { PetHelpButton } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { SeriesCard } from '../../components/SeriesCard';
import { AppText, Button, Card, Chip, ErrorState, Loading, Screen, StateView, useFont } from '../../components/ui';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { light, palette, radius } from '../../theme/tokens';

type PriceFilter = 'all' | 'free' | 'paid' | 'under99' | '100to499' | '500plus';
const SEARCH_ROW = 'search';
const FILTER_ROW = 'filters';

type SortOption = 'featured' | 'price_asc' | 'price_desc' | 'tests_desc';

export default function Store() {
  const reduced = useReducedMotion();
  const { t } = useTranslation();
  const L = useLocalized();
  const font = useFont();
  const insets = useSafeAreaInsets();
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

  const hasFilters = activeFilterCount > 0 || !!q.trim();
  // FlatList's first row can stick independently of the title in ListHeaderComponent.
  const rows = useMemo<(SeriesCardDto | typeof SEARCH_ROW | typeof FILTER_ROW)[]>(() => [SEARCH_ROW, FILTER_ROW, ...filteredAndSorted], [filteredAndSorted]);

  return (
    <Screen>
      <FlatList
        data={rows}
        stickyHeaderIndices={[1]}
        keyExtractor={(item) => typeof item === 'string' ? item : item.id}
        contentContainerStyle={styles.list}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={list.refetch} tintColor={palette.amber} />}
        ListHeaderComponent={
          <View style={styles.heading}>
            <AppText variant="page" accessibilityRole="header">{t('store.title')}</AppText>
            <AppText size={14} muted>{t('store.subtitle')}</AppText>
            <PetAnchor id="store.overview"><PetHelpButton /></PetAnchor>
          </View>
        }
        renderItem={({ item }) => {
          if (item === FILTER_ROW) return (
            <PetAnchor id="store.filters" style={styles.filters}>
              <View style={styles.filterRow}>
                <Pressable onPress={() => setShowAdvanced(true)} accessibilityRole="button" style={[styles.filterButton, activeFilterCount > 0 && styles.filterActive]}>
                  <Ionicons name="options-outline" size={17} color={palette.ink} />
                  <AppText variant="label">{t('store.filters')}{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</AppText>
                </Pressable>
                {!!exams.data?.length && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.examScroll} contentContainerStyle={styles.examChips}>
                    <Chip compact label={t('store.allExams')} active={!examId} onPress={() => setExamId(undefined)} />
                    {exams.data.map((e) => (
                      <Chip compact key={e.id} label={L(e.nameEn, e.nameHi) ?? e.nameEn} active={examId === e.id} onPress={() => setExamId(examId === e.id ? undefined : e.id)} />
                    ))}
                  </ScrollView>
                )}
              </View>
              {!list.isLoading && !list.error && (
                <View style={styles.results}>
                  <AppText size={12} muted weight="bold">{t('store.resultsCount', { count: filteredAndSorted.length })}</AppText>
                  {hasFilters && (
                    <Pressable onPress={clearAllFilters} style={styles.reset} accessibilityRole="button">
                      <AppText size={12} color="#92400E" weight="bold">{t('store.clearFilters')}</AppText>
                    </Pressable>
                  )}
                </View>
              )}
            </PetAnchor>
          );
          if (item !== SEARCH_ROW) return <View style={styles.course}><SeriesCard s={item} /></View>;
          return (
            <View style={styles.searchBar}>
              <View style={styles.search}>
                <Ionicons name="search" size={18} color={light.textMuted} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder={t('store.search')}
                  accessibilityLabel={t('store.search')}
                  placeholderTextColor={light.textMuted}
                  returnKeyType="search"
                  style={[styles.searchInput, { fontFamily: font('medium') }]}
                />
                {q.length > 0 && (
                  <Pressable onPress={() => setQ('')} style={styles.clearSearch} accessibilityRole="button" accessibilityLabel={t('store.clearSearch')}>
                    <Ionicons name="close-circle" size={18} color={light.textMuted} />
                  </Pressable>
                )}
              </View>
            </View>
          );
        }}
        ListFooterComponent={list.isLoading ? <Loading /> : list.error ? (
          <ErrorState error={list.error} onRetry={list.refetch} />
        ) : !filteredAndSorted.length ? (
          <StateView
            icon="library-outline"
            title={t('store.empty')}
            action={hasFilters ? t('store.clearFilters') : undefined}
            onAction={hasFilters ? clearAllFilters : undefined}
          />
        ) : null}
      />

      <Modal visible={showAdvanced} animationType={reduced ? 'none' : 'slide'} transparent onRequestClose={() => setShowAdvanced(false)}>
        <View style={styles.modalScrim}>
          <Card style={[styles.modalCard, { paddingBottom: 16 + insets.bottom }]}>
            <View style={styles.modalHeader}>
              <AppText variant="section" accessibilityRole="header">{t('store.filters')}</AppText>
              <Pressable onPress={() => setShowAdvanced(false)} style={styles.closeModal} accessibilityRole="button" accessibilityLabel={t('common.close')}>
                <Ionicons name="close" size={22} color={light.textMuted} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalOptions}>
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
              <Button title={t('store.clearFilters')} size="md" variant="secondary" onPress={clearAllFilters} style={{ flex: 1 }} />
              <Button title={t('common.done')} size="md" onPress={() => setShowAdvanced(false)} style={{ flex: 1 }} />
            </View>
          </Card>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingBottom: 16 },
  heading: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, gap: 4 },
  searchBar: { paddingHorizontal: 20, paddingVertical: 8, backgroundColor: light.bg },
  search: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F3F4F6', borderRadius: radius.md, paddingLeft: 12, borderWidth: 1, borderColor: light.border },
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, color: palette.ink, paddingVertical: 9, paddingRight: 12 },
  clearSearch: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  filters: { paddingHorizontal: 20, paddingBottom: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: '#F3F4F6' },
  filterActive: { backgroundColor: '#FEF3C7' },
  examScroll: { flex: 1 },
  examChips: { alignItems: 'center', gap: 6 },
  results: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12, minHeight: 36, marginTop: 4 },
  reset: { minHeight: 48, justifyContent: 'center' },
  course: { paddingHorizontal: 20, paddingBottom: 12, maxWidth: 880, width: '100%', alignSelf: 'center' },
  modalScrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end', alignItems: 'center' },
  modalCard: { width: '100%', maxWidth: 480, backgroundColor: light.bg, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: 16, maxHeight: '80%' },
  modalOptions: { gap: 20, paddingBottom: 8 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  closeModal: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
