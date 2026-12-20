import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CompeteBootstrapDto, CompeteTaxonomyPreferenceDto, DuelCategorySummaryDto } from '@testwise/shared';
import { fetchMyStakeBookings, fetchStakeCategories } from '../../lib/stakeApi';
import {
  DEFAULT_STAKE_FILTERS,
  getSavedStakeFilters,
  runHeroViewTransition,
  setSavedStakeFilters,
  useServerNow,
  type StakeDiscoveryFiltersState,
} from '../../lib/stakeBookingStore';
import { duelSocket } from '../../lib/duelSocket';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, MIN_TOUCH_TARGET } from '../ui';
import { CategoryCard } from './CategoryCard';
import { MyBookingsSection } from './MyBookingsSection';

export const STAKE_FORMAT_CHIPS: Array<{ key: StakeDiscoveryFiltersState['format']; labelEn: string; labelHi: string }> = [
  { key: 'all', labelEn: 'All', labelHi: 'सभी' },
  { key: '1vs1', labelEn: '1v1', labelHi: '1v1' },
  { key: '2vs2', labelEn: '2v2', labelHi: '2v2' },
  { key: '3vs3', labelEn: '3v3', labelHi: '3v3' },
  { key: '4vs4', labelEn: '4v4', labelHi: '4v4' },
];

const SORT_OPTIONS: StakeDiscoveryFiltersState['sort'][] = ['soonest', 'newest', 'fee_asc', 'fee_desc'];
const AVAILABILITY_OPTIONS: StakeDiscoveryFiltersState['availability'][] = ['all', 'open', 'upcoming', 'full', 'completed', 'mine'];
const FEE_CAPS: Array<number | null> = [null, 25, 50, 100, 250];

export function useStakeDiscoveryController(prefs?: CompeteTaxonomyPreferenceDto, onClearTaxonomy?: () => void) {
  const qc = useQueryClient();
  const [filters, setFilters] = useState<StakeDiscoveryFiltersState>(() => ({
    ...getSavedStakeFilters(),
    ...(prefs?.examId !== undefined ? { examId: prefs.examId ?? null } : {}),
    ...(prefs?.subjectId !== undefined ? { subjectId: prefs.subjectId ?? null } : {}),
  }));
  const [searchInput, setSearchInput] = useState(filters.q);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<StakeDiscoveryFiltersState>(filters);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prefKey = `${prefs?.examId ?? ''}:${prefs?.subjectId ?? ''}`;
  const [prevPrefKey, setPrevPrefKey] = useState(prefKey);
  if (prefKey !== prevPrefKey) {
    setPrevPrefKey(prefKey);
    const next: StakeDiscoveryFiltersState = {
      ...filters,
      examId: prefs?.examId ?? null,
      subjectId: prefs?.subjectId ?? null,
    };
    setFilters(next);
  }
  useEffect(() => {
    setSavedStakeFilters(filters);
  }, [filters]);

  const updateFilters = useCallback((updater: (prev: StakeDiscoveryFiltersState) => StakeDiscoveryFiltersState) => {
    setFilters((prev) => {
      const next = updater(prev);
      setSavedStakeFilters(next);
      return next;
    });
  }, []);

  const handleSearchChange = useCallback(
    (text: string) => {
      setSearchInput(text);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        updateFilters((prev) => ({ ...prev, q: text }));
      }, 220);
    },
    [updateFilters],
  );

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  const categoriesQ = useQuery({
    queryKey: ['stake', 'categories', filters],
    queryFn: () => fetchStakeCategories(filters),
    refetchInterval: () => (duelSocket().connected ? 60_000 : 25_000),
    staleTime: 15_000,
  });

  const bookingsQ = useQuery({
    queryKey: ['stake', 'bookings'],
    queryFn: fetchMyStakeBookings,
    refetchInterval: () => (duelSocket().connected ? 60_000 : 25_000),
    staleTime: 15_000,
  });

  useFocusEffect(
    useCallback(() => {
      if (categoriesQ.isStale) void categoriesQ.refetch();
      if (bookingsQ.isStale) void bookingsQ.refetch();
    }, [categoriesQ.isStale, bookingsQ.isStale, categoriesQ.refetch, bookingsQ.refetch]),
  );

  useEffect(() => {
    let sock: ReturnType<typeof duelSocket> | null = null;
    try {
      sock = duelSocket();
    } catch {
      return;
    }
    if (!sock) return;
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ['stake', 'categories'] });
      void qc.invalidateQueries({ queryKey: ['stake', 'bookings'] });
    };
    sock.on('paid:room_state', refresh);
    sock.on('paid:matched', refresh);
    sock.on('paid:cancelled', refresh);
    sock.on('paid:lobby_update', refresh);
    return () => {
      sock?.off('paid:room_state', refresh);
      sock?.off('paid:matched', refresh);
      sock?.off('paid:cancelled', refresh);
      sock?.off('paid:lobby_update', refresh);
    };
  }, [qc]);

  const categories = categoriesQ.data?.categories ?? [];
  const availableExams = useMemo(() => {
    const seen = new Map<string, { id: string; en: string; hi: string }>();
    for (const c of categories) {
      if (c.examId && c.examName && !seen.has(c.examId)) {
        seen.set(c.examId, { id: c.examId, en: c.examName.en, hi: c.examName.hi });
      }
    }
    return Array.from(seen.values());
  }, [categories]);

  const activeAdvancedCount = useMemo(() => {
    let n = 0;
    if (filters.availability !== 'all') n++;
    if (filters.status !== 'all') n++;
    if (filters.examId) n++;
    if (filters.subjectId) n++;
    if (filters.maxEntry != null) n++;
    if (filters.date !== 'all') n++;
    if (filters.sort !== 'soonest') n++;
    return n;
  }, [filters]);

  const hasAnyFilter = activeAdvancedCount > 0 || filters.format !== 'all' || filters.q.trim().length > 0;

  const resetAllFilters = useCallback(() => {
    setSearchInput('');
    const next = { ...DEFAULT_STAKE_FILTERS };
    setSavedStakeFilters(next);
    setFilters(next);
    onClearTaxonomy?.();
  }, [onClearTaxonomy]);

  return {
    filters,
    searchInput,
    handleSearchChange,
    updateFilters,
    resetAllFilters,
    filtersSheetOpen,
    setFiltersSheetOpen,
    draftFilters,
    setDraftFilters,
    activeAdvancedCount,
    hasAnyFilter,
    availableExams,
    categoriesQ,
    bookingsQ,
    categories,
  };
}

export type StakeDiscoveryController = ReturnType<typeof useStakeDiscoveryController>;

/**
 * Sticky-friendly toolbar rendered inside the Compete sticky alabaster dock
 * so Search, Format Quick Chips, and Filters remain pinned while scrolling categories.
 */
export function StakeStickyToolbar({
  controller,
  isDesktop = false,
}: {
  controller: StakeDiscoveryController;
  isDesktop?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith('hi') ? 'hi' : 'en';
  const {
    filters,
    searchInput,
    handleSearchChange,
    updateFilters,
    resetAllFilters,
    setDraftFilters,
    setFiltersSheetOpen,
    activeAdvancedCount,
    hasAnyFilter,
    categoriesQ,
    categories,
  } = controller;

  return (
    <View style={styles.toolbarWrap} testID="stake-sticky-toolbar">
      <View style={[styles.toolbarTopRow, isDesktop && styles.toolbarDesktopRow]}>
        <View style={[styles.searchRow, isDesktop && { flex: 1, minWidth: 260 }]}>
          <View style={styles.searchBox} testID="stake-sticky-search">
            <Ionicons name="search-outline" size={17} color={arenaLight.textFaint} />
            <TextInput
              value={searchInput}
              onChangeText={handleSearchChange}
              placeholder={t('stake.searchPlaceholder')}
              placeholderTextColor={arenaLight.textFaint}
              style={styles.searchInput}
              returnKeyType="search"
              accessibilityLabel={t('stake.searchPlaceholder')}
            />
            {searchInput.length > 0 && (
              <Pressable
                onPress={() => handleSearchChange('')}
                style={styles.clearIconBtn}
                accessibilityRole="button"
                accessibilityLabel={t('stake.clearFilters')}
              >
                <Ionicons name="close-circle-outline" size={18} color={arenaLight.textFaint} />
              </Pressable>
            )}
          </View>

          <Pressable
            onPress={() => {
              setDraftFilters(filters);
              setFiltersSheetOpen(true);
            }}
            style={[styles.filterTrigger, activeAdvancedCount > 0 && styles.filterTriggerActive]}
            accessibilityRole="button"
            accessibilityLabel={t('stake.filtersAndSort')}
            testID="stake-filters-button"
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={activeAdvancedCount > 0 ? obsidian.text : arenaLight.text}
            />
            <AppText
              weight="bold"
              size={13}
              color={activeAdvancedCount > 0 ? obsidian.text : arenaLight.text}
            >
              {t('stake.filtersAndSort')}
            </AppText>
            {activeAdvancedCount > 0 && (
              <View style={styles.filterCountPill}>
                <AppText numeric weight="extrabold" size={11} color={obsidian.bg}>
                  {activeAdvancedCount}
                </AppText>
              </View>
            )}
          </Pressable>
        </View>

        <View style={[styles.formatBarRow, isDesktop && styles.formatBarDesktop]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.formatChips}
          >
            {STAKE_FORMAT_CHIPS.map((chip) => {
              const selected = filters.format === chip.key;
              return (
                <Pressable
                  key={chip.key}
                  onPress={() => updateFilters((p) => ({ ...p, format: chip.key }))}
                  {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
                  style={[styles.formatChip, selected && styles.formatChipSelected]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  testID={`stake-format-filter-${chip.key}`}
                >
                  <AppText
                    weight={selected ? 'bold' : 'semibold'}
                    size={13}
                    color={selected ? obsidian.text : arenaLight.textMuted}
                  >
                    {locale === 'hi' ? chip.labelHi : chip.labelEn}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>

          {!categoriesQ.isLoading && (
            <View style={styles.countBadge}>
              <AppText numeric weight="bold" size={12} color={arenaLight.textMuted}>
                {categories.length}
              </AppText>
            </View>
          )}
        </View>
      </View>

      {hasAnyFilter && (
        <View style={styles.activeChipsRow}>
          {filters.availability !== 'all' && (
            <Pressable
              onPress={() => updateFilters((p) => ({ ...p, availability: 'all' }))}
              style={styles.activePill}
              accessibilityRole="button"
            >
              <AppText weight="semibold" size={12} color={arenaLight.text}>
                {t(`stake.availabilityOptions.${filters.availability}`)} ×
              </AppText>
            </Pressable>
          )}
          {filters.maxEntry != null && (
            <Pressable
              onPress={() => updateFilters((p) => ({ ...p, maxEntry: null }))}
              style={styles.activePill}
              accessibilityRole="button"
            >
              <AppText numeric weight="semibold" size={12} color={arenaLight.text}>
                ≤ {filters.maxEntry} {t('common.coins')} ×
              </AppText>
            </Pressable>
          )}
          {filters.date === 'today' && (
            <Pressable
              onPress={() => updateFilters((p) => ({ ...p, date: 'all' }))}
              style={styles.activePill}
              accessibilityRole="button"
            >
              <AppText weight="semibold" size={12} color={arenaLight.text}>
                Today ×
              </AppText>
            </Pressable>
          )}
          {filters.sort !== 'soonest' && (
            <Pressable
              onPress={() => updateFilters((p) => ({ ...p, sort: 'soonest' }))}
              style={styles.activePill}
              accessibilityRole="button"
            >
              <AppText weight="semibold" size={12} color={arenaLight.text}>
                {t(`stake.sortOptions.${filters.sort}`)} ×
              </AppText>
            </Pressable>
          )}
          <Pressable onPress={resetAllFilters} style={styles.clearLinkBtn} accessibilityRole="button">
            <AppText weight="bold" size={12} color={arenaLight.textMuted}>
              {t('stake.clearFilters')}
            </AppText>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function StakeDuelView({
  bootstrap: _bootstrap,
  prefs,
  onClearTaxonomy,
  controller: externalController,
  renderToolbarInside = true,
}: {
  bootstrap?: CompeteBootstrapDto | null;
  prefs?: CompeteTaxonomyPreferenceDto;
  onClearTaxonomy?: () => void;
  controller?: StakeDiscoveryController;
  renderToolbarInside?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { width } = useWindowDimensions();
  const isWide = width >= 920;
  const locale = i18n.language?.startsWith('hi') ? 'hi' : 'en';

  const fallbackController = useStakeDiscoveryController(prefs, onClearTaxonomy);
  const ctrl = externalController ?? fallbackController;

  const {
    filters,
    updateFilters,
    resetAllFilters,
    filtersSheetOpen,
    setFiltersSheetOpen,
    draftFilters,
    setDraftFilters,
    hasAnyFilter,
    availableExams,
    categoriesQ,
    bookingsQ,
    categories,
    handleSearchChange,
  } = ctrl;

  const activeBookings = bookingsQ.data?.active ?? [];
  const wallet = categoriesQ.data?.wallet;
  const hasTimed = useMemo(() => categories.some((c) => !!c.nextStartsAt), [categories]);
  const nowMs = useServerNow(hasTimed, 1000);

  const openCategory = (cat: DuelCategorySummaryDto) => {
    setSavedStakeFilters(filters);
    const fmtParam = filters.format !== 'all' ? `?format=${filters.format}` : '';
    runHeroViewTransition(cat.id, () => {
      router.push(`/duels/stake/${encodeURIComponent(cat.id)}${fmtParam}` as never);
    });
  };

  const minOpenEntry = useMemo(() => {
    const entries = categories.filter((c) => c.openRoomCount > 0).map((c) => c.entryCoinsMin);
    return entries.length ? Math.min(...entries) : null;
  }, [categories]);

  return (
    <View style={styles.root}>
      {renderToolbarInside && <StakeStickyToolbar controller={ctrl} isDesktop={isWide} />}

      {/* Contextual My Bookings */}
      <MyBookingsSection
        bookings={activeBookings}
        variant="light"
        onChanged={() => {
          void categoriesQ.refetch();
          void bookingsQ.refetch();
        }}
      />

      {/* Quiet Insufficient Eligible Balance Hint */}
      {wallet && minOpenEntry != null && wallet.eligibleCoins < minOpenEntry && (
        <PetAnchor id="coin.shortfallTopup" route="/arena" subTab="stake_duel" funnel="wallet">
          <PetAnchor id="coin.walletLink" route="/arena" subTab="stake_duel" funnel="wallet">
            <Pressable
              onPress={() => router.push('/wallet' as never)}
              style={styles.balanceNudge}
              accessibilityRole="button"
            >
              <Ionicons name="wallet-outline" size={16} color="#B45309" />
              <AppText weight="medium" size={13} color="#78350F" style={{ flex: 1 }}>
                {t('stake.insufficientCoinsBody', { needed: minOpenEntry, available: wallet.eligibleCoins })}
                {wallet.entrySource === 'EARNED_ONLY' ? ` ${t('stake.earnedOnlyPolicy')}` : ''}
              </AppText>
              <AppText weight="bold" size={13} color="#92400E">
                {t('stake.earnCoinsCta')} →
              </AppText>
            </Pressable>
          </PetAnchor>
        </PetAnchor>
      )}

      {/* Room Category Catalog */}
      {categoriesQ.isLoading && !categories.length ? (
        <View style={isWide ? styles.gridTwoCol : styles.gridOneCol}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={[styles.skeletonCard, isWide && styles.gridItemHalf]} />
          ))}
        </View>
      ) : categoriesQ.error && !categories.length ? (
        <View style={styles.emptyCard}>
          <Ionicons name="cloud-offline-outline" size={28} color="#B91C1C" />
          <AppText weight="bold" size={16} color={arenaLight.text}>
            {(categoriesQ.error as Error).message || t('common.error')}
          </AppText>
          <Pressable
            onPress={() => void categoriesQ.refetch()}
            style={styles.emptyBtn}
            accessibilityRole="button"
          >
            <AppText weight="bold" size={14} color={obsidian.text}>
              {t('common.retry', { defaultValue: 'Retry' })}
            </AppText>
          </Pressable>
        </View>
      ) : categories.length === 0 ? (
        <View style={styles.emptyCard} testID="stake-empty-state">
          <Ionicons
            name={hasAnyFilter ? 'search-outline' : 'trophy-outline'}
            size={30}
            color={arenaLight.textFaint}
          />
          <AppText weight="extrabold" size={17} color={arenaLight.text} style={{ textAlign: 'center' }}>
            {hasAnyFilter ? t('stake.noMatchingRoomsTitle') : t('stake.emptyCategoriesTitle')}
          </AppText>
          <AppText weight="medium" size={14} color={arenaLight.textMuted} style={{ textAlign: 'center' }}>
            {hasAnyFilter ? t('stake.noMatchingRoomsBody') : t('stake.emptyCategoriesBody')}
          </AppText>
          {hasAnyFilter && (
            <Pressable
              onPress={resetAllFilters}
              style={styles.emptyBtn}
              accessibilityRole="button"
            >
              <AppText weight="bold" size={14} color={obsidian.text}>
                {t('stake.clearFilters')}
              </AppText>
            </Pressable>
          )}
        </View>
      ) : (
        <PetAnchor id="coin.offers" route="/arena" subTab="stake_duel" style={{ width: '100%' }}>
          <View style={isWide ? styles.gridTwoCol : styles.gridOneCol}>
            {categories.map((cat, idx) => (
              <View key={cat.id} style={isWide ? styles.gridItemHalf : undefined}>
                <CategoryCard category={cat} nowMs={nowMs} onOpen={openCategory} petFirst={idx === 0} />
              </View>
            ))}
          </View>
        </PetAnchor>
      )}

      {/* Clean Alabaster Filter & Sort Bottom Sheet */}
      <Modal
        visible={filtersSheetOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setFiltersSheetOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setFiltersSheetOpen(false)} />
          <View style={styles.sheetPanel}>
            <View style={styles.sheetHeader}>
              <AppText weight="extrabold" size={18} color={arenaLight.text}>
                {t('stake.filtersAndSort')}
              </AppText>
              <Pressable
                onPress={() => setFiltersSheetOpen(false)}
                style={styles.sheetClose}
                accessibilityRole="button"
                accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
              >
                <Ionicons name="close" size={22} color={arenaLight.textMuted} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetBody}
              refreshControl={<RefreshControl refreshing={false} onRefresh={() => {}} />}
            >
              <View style={styles.sheetGroup}>
                <AppText weight="bold" size={12} color={arenaLight.textFaint} style={styles.sheetGroupLabel}>
                  {t('stake.sortLabel').toUpperCase()}
                </AppText>
                <View style={styles.sheetOptionsWrap}>
                  {SORT_OPTIONS.map((opt) => {
                    const selected = draftFilters.sort === opt;
                    return (
                      <Pressable
                        key={opt}
                        onPress={() => setDraftFilters((d) => ({ ...d, sort: opt }))}
                        style={[styles.sheetPill, selected && styles.sheetPillActive]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <AppText weight="semibold" size={13} color={selected ? obsidian.text : arenaLight.text}>
                          {t(`stake.sortOptions.${opt}`)}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sheetGroup}>
                <AppText weight="bold" size={12} color={arenaLight.textFaint} style={styles.sheetGroupLabel}>
                  {t('stake.availabilityLabel').toUpperCase()}
                </AppText>
                <View style={styles.sheetOptionsWrap}>
                  {AVAILABILITY_OPTIONS.map((opt) => {
                    const selected = draftFilters.availability === opt;
                    return (
                      <Pressable
                        key={opt}
                        onPress={() => setDraftFilters((d) => ({ ...d, availability: opt }))}
                        style={[styles.sheetPill, selected && styles.sheetPillActive]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <AppText weight="semibold" size={13} color={selected ? obsidian.text : arenaLight.text}>
                          {t(`stake.availabilityOptions.${opt}`)}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sheetGroup}>
                <AppText weight="bold" size={12} color={arenaLight.textFaint} style={styles.sheetGroupLabel}>
                  {t('stake.feeCapLabel').toUpperCase()}
                </AppText>
                <View style={styles.sheetOptionsWrap}>
                  {FEE_CAPS.map((cap) => {
                    const selected = draftFilters.maxEntry === cap;
                    return (
                      <Pressable
                        key={cap == null ? 'any' : String(cap)}
                        onPress={() => setDraftFilters((d) => ({ ...d, maxEntry: cap }))}
                        style={[styles.sheetPill, selected && styles.sheetPillActive]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <AppText numeric weight="semibold" size={13} color={selected ? obsidian.text : arenaLight.text}>
                          {cap == null ? 'Any fee' : `≤ ${cap} coins`}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sheetGroup}>
                <AppText weight="bold" size={12} color={arenaLight.textFaint} style={styles.sheetGroupLabel}>
                  {t('stake.scheduleLabel').toUpperCase()}
                </AppText>
                <View style={styles.sheetOptionsWrap}>
                  {(['all', 'today'] as const).map((dOpt) => {
                    const selected = draftFilters.date === dOpt;
                    return (
                      <Pressable
                        key={dOpt}
                        onPress={() => setDraftFilters((d) => ({ ...d, date: dOpt }))}
                        style={[styles.sheetPill, selected && styles.sheetPillActive]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <AppText weight="semibold" size={13} color={selected ? obsidian.text : arenaLight.text}>
                          {dOpt === 'all' ? 'All upcoming dates' : 'Starting today'}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {availableExams.length > 0 && (
                <View style={styles.sheetGroup}>
                  <AppText weight="bold" size={12} color={arenaLight.textFaint} style={styles.sheetGroupLabel}>
                    {t('compete.taxonomy.exam').toUpperCase()}
                  </AppText>
                  <View style={styles.sheetOptionsWrap}>
                    <Pressable
                      onPress={() => setDraftFilters((d) => ({ ...d, examId: null }))}
                      style={[styles.sheetPill, !draftFilters.examId && styles.sheetPillActive]}
                      accessibilityRole="button"
                    >
                      <AppText weight="semibold" size={13} color={!draftFilters.examId ? obsidian.text : arenaLight.text}>
                        {t('compete.taxonomy.allExams')}
                      </AppText>
                    </Pressable>
                    {availableExams.map((ex) => {
                      const selected = draftFilters.examId === ex.id;
                      return (
                        <Pressable
                          key={ex.id}
                          onPress={() => setDraftFilters((d) => ({ ...d, examId: ex.id }))}
                          style={[styles.sheetPill, selected && styles.sheetPillActive]}
                          accessibilityRole="button"
                        >
                          <AppText weight="semibold" size={13} color={selected ? obsidian.text : arenaLight.text}>
                            {locale === 'hi' ? ex.hi : ex.en}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}
            </ScrollView>

            <View style={styles.sheetFooter}>
              <Pressable
                onPress={() => {
                  setDraftFilters({ ...DEFAULT_STAKE_FILTERS });
                  handleSearchChange('');
                  updateFilters(() => ({ ...DEFAULT_STAKE_FILTERS }));
                  setFiltersSheetOpen(false);
                }}
                style={styles.sheetResetBtn}
                accessibilityRole="button"
              >
                <AppText weight="bold" size={14} color={arenaLight.text}>
                  {t('stake.clearFilters')}
                </AppText>
              </Pressable>

              <Pressable
                onPress={() => {
                  updateFilters(() => draftFilters);
                  setFiltersSheetOpen(false);
                }}
                style={styles.sheetApplyBtn}
                accessibilityRole="button"
              >
                <AppText weight="bold" size={14} color={obsidian.text}>
                  {t('stake.applyFilters')}
                </AppText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  toolbarWrap: { gap: 8 },
  toolbarTopRow: { gap: 10 },
  toolbarDesktopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchBox: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: arenaLight.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    color: arenaLight.text,
    fontSize: 14,
    paddingVertical: 9,
  },
  clearIconBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterTrigger: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: arenaLight.surface,
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  filterTriggerActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  filterCountPill: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: obsidian.text,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  formatBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  formatBarDesktop: {
    flexShrink: 0,
  },
  formatChips: { gap: 8, alignItems: 'center' },
  formatChip: {
    minHeight: 38,
    paddingHorizontal: 15,
    borderRadius: 11,
    backgroundColor: arenaLight.surface,
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formatChipSelected: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  countBadge: {
    minWidth: 28,
    height: 26,
    borderRadius: 8,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
  },
  activeChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  activePill: {
    minHeight: 32,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    backgroundColor: arenaLight.surfaceAlt,
    justifyContent: 'center',
  },
  clearLinkBtn: {
    minHeight: 32,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  balanceNudge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
    minHeight: MIN_TOUCH_TARGET,
  },
  gridOneCol: { gap: 12 },
  gridTwoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  gridItemHalf: { flexGrow: 1, flexBasis: '47%', minWidth: 290 },
  skeletonCard: {
    height: 220,
    borderRadius: 18,
    backgroundColor: arenaLight.surfaceAlt,
    opacity: 0.7,
  },
  emptyCard: {
    backgroundColor: arenaLight.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 32,
    alignItems: 'center',
    gap: 10,
  },
  emptyBtn: {
    marginTop: 6,
    backgroundColor: obsidian.bg,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 26, 33, 0.58)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetPanel: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '84%',
    backgroundColor: arenaLight.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
  },
  sheetClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: { padding: 22, gap: 22 },
  sheetGroup: { gap: 10 },
  sheetGroupLabel: { letterSpacing: 0.7 },
  sheetOptionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sheetPill: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: arenaLight.bg,
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetPillActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    padding: 18,
    borderTopWidth: 1,
    borderTopColor: arenaLight.border,
  },
  sheetResetBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetApplyBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
