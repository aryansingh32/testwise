import { Ionicons } from '@expo/vector-icons';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  SeriesCardDto,
  SeriesDiscountEventSummaryDto,
  StoreCatalogPageDto,
  StoreCollectionViewAllParams,
  StoreMarketplaceDto,
} from '@testwise/shared';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SeriesCard } from '../../components/SeriesCard';
import { DiscountEventBanner } from '../../components/store/DiscountEventBanner';
import { ExamCategoryStrip } from '../../components/store/ExamCategoryStrip';
import {
  DEFAULT_STORE_FILTERS,
  FilterBottomSheet,
  type StoreFilterState,
  type StorePricingFilter,
  type StoreSortKey,
} from '../../components/store/FilterBottomSheet';
import { MarketplaceBannerCarousel } from '../../components/store/MarketplaceBannerCarousel';
import { MarketplaceHeader } from '../../components/store/MarketplaceHeader';
import { ProductShelf } from '../../components/store/ProductShelf';
import { AppText, Button, Chip, ErrorState, Loading, Screen, StateView } from '../../components/ui';
import { useAppWidth, useWindowClass, WEB_MAX_WIDTH } from '../../components/WebShell';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { storage } from '../../lib/storage';
import { trackTelemetryFilter, trackTelemetryFunnel, trackTelemetrySearch } from '../../lib/telemetry';
import { PetAnchor } from '../../pet/anchors';
import { usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, radius, semanticColor } from '../../theme/tokens';

const RECENT_SEARCH_KEY = 'store_recent_searches';
const MAX_RECENT_SEARCHES = 6;
const PAGE_LIMIT = 12;

function hasFilterSelection(f: StoreFilterState): boolean {
  return (
    !!f.examId ||
    !!f.subjectId ||
    f.pricing !== 'all' ||
    !!f.testKind ||
    !!f.difficulty ||
    !!f.minTests ||
    f.bookmarkedOnly ||
    (f.sort !== 'relevance' && f.sort !== 'featured')
  );
}

function sanitizePricing(raw?: string): StorePricingFilter {
  const allowed: StorePricingFilter[] = [
    'all',
    'free',
    'paid',
    'within_balance',
    'discounted',
    'sample_available',
    'enrolled',
  ];
  return allowed.includes(raw as StorePricingFilter) ? (raw as StorePricingFilter) : 'all';
}

function sanitizeSort(raw?: string): StoreSortKey {
  const allowed: StoreSortKey[] = [
    'relevance',
    'featured',
    'newest',
    'popular',
    'price_asc',
    'price_desc',
    'tests_desc',
  ];
  return allowed.includes(raw as StoreSortKey) ? (raw as StoreSortKey) : 'relevance';
}

function StoreSkeleton() {
  return (
    <View
      style={styles.skeletonWrap}
      testID="store-skeleton"
      accessibilityRole="progressbar"
      accessibilityLabel="Loading store"
      accessibilityState={{ busy: true }}
    >
      <View testID="skel-hero" style={[styles.skelBox, { height: 76 }]} />
      <View testID="skel-banner" style={[styles.skelBox, { height: 112 }]} />
      <View style={styles.skelRow}>
        <View testID="skel-tile-1" style={[styles.skelBox, { flex: 1, height: 64 }]} />
        <View testID="skel-tile-2" style={[styles.skelBox, { flex: 1, height: 64 }]} />
      </View>
      <View style={styles.skelRow}>
        <View testID="skel-card-1" style={[styles.skelBox, { flex: 1, height: 220 }]} />
        <View testID="skel-card-2" style={[styles.skelBox, { flex: 1, height: 220 }]} />
      </View>
    </View>
  );
}

export default function Store() {
  const { t } = useTranslation();
  const L = useLocalized();
  const qc = useQueryClient();
  const windowClass = useWindowClass();
  const appWidth = useAppWidth();
  const routeParams = useLocalSearchParams<{
    examId?: string;
    subjectId?: string;
    pricing?: string;
    discounted?: string;
    testKind?: string;
    collection?: string;
    q?: string;
    sort?: string;
    browse?: string;
  }>();
  const { scrollRef, bindScrollRef, onPetScroll } = usePetScrollContainer<ScrollView>('store', 0);

  const paramExamId = typeof routeParams.examId === 'string' ? routeParams.examId : undefined;
  const paramSubjectId = typeof routeParams.subjectId === 'string' ? routeParams.subjectId : undefined;
  const paramCollection = typeof routeParams.collection === 'string' ? routeParams.collection : undefined;
  const paramPricingRaw =
    typeof routeParams.pricing === 'string'
      ? routeParams.pricing
      : routeParams.discounted === 'true'
        ? 'discounted'
        : undefined;
  const paramTestKind =
    typeof routeParams.testKind === 'string' ? (routeParams.testKind as StoreFilterState['testKind']) : undefined;
  const paramSortRaw = typeof routeParams.sort === 'string' ? routeParams.sort : undefined;
  const paramQ = typeof routeParams.q === 'string' ? routeParams.q : '';
  const paramBrowse = routeParams.browse === '1';

  const [q, setQ] = useState(paramQ);
  const [debouncedQ, setDebouncedQ] = useState(paramQ.trim());
  const [collectionSlug, setCollectionSlug] = useState<string | undefined>(paramCollection);
  const [forceBrowse, setForceBrowse] = useState(paramBrowse);
  const [filters, setFilters] = useState<StoreFilterState>(() => ({
    ...DEFAULT_STORE_FILTERS,
    examId: paramExamId,
    subjectId: paramSubjectId,
    pricing: sanitizePricing(paramPricingRaw),
    testKind: paramTestKind,
    sort: sanitizeSort(paramSortRaw),
  }));
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [filterOpen, setFilterOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    void storage.get(RECENT_SEARCH_KEY).then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.filter((s): s is string => typeof s === 'string').slice(0, MAX_RECENT_SEARCHES));
        }
      } catch {
        // Ignore corrupt local recent search storage.
      }
    });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 220);
    return () => clearTimeout(timer);
  }, [q]);

  const routeSig = [
    paramExamId ?? '',
    paramSubjectId ?? '',
    paramCollection ?? '',
    paramPricingRaw ?? '',
    paramTestKind ?? '',
    paramSortRaw ?? '',
    paramQ,
    paramBrowse ? '1' : '',
  ].join('|');
  const prevRouteSigRef = useRef(routeSig);

  useEffect(() => {
    if (prevRouteSigRef.current === routeSig) return;
    prevRouteSigRef.current = routeSig;
    // Synchronize deep-link changes and clean returns to /store without mutating state during render.
    setQ(paramQ);
    setDebouncedQ(paramQ.trim());
    setCollectionSlug(paramCollection);
    setForceBrowse(paramBrowse);
    setFilters({
      ...DEFAULT_STORE_FILTERS,
      examId: paramExamId,
      subjectId: paramSubjectId,
      pricing: sanitizePricing(paramPricingRaw),
      testKind: paramTestKind,
      sort: sanitizeSort(paramSortRaw),
    });
  }, [
    routeSig,
    paramQ,
    paramCollection,
    paramBrowse,
    paramExamId,
    paramSubjectId,
    paramPricingRaw,
    paramTestKind,
    paramSortRaw,
  ]);

  const wideLayout = windowClass === 'expanded';
  const mediumLayout = windowClass === 'medium';
  const sidePadding = wideLayout ? 24 : 16;
  const contentWidth = Math.min(appWidth, WEB_MAX_WIDTH) - sidePadding * 2;

  const hasActiveCriteria =
    debouncedQ.length > 0 ||
    !!filters.examId ||
    !!filters.subjectId ||
    filters.pricing !== 'all' ||
    !!filters.testKind ||
    !!filters.difficulty ||
    !!filters.minTests ||
    filters.bookmarkedOnly ||
    !!collectionSlug ||
    (filters.sort !== 'relevance' && filters.sort !== 'featured');

  const isBrowsing = forceBrowse || hasActiveCriteria;

  usePetPage({
    route: '/store',
    pageKey: 'practice',
    subTab: isBrowsing ? 'browse' : 'marketplace',
    viewState: isBrowsing ? 'browse' : 'marketplace',
    scrollKey: 'store',
  });

  const activeFilterCount =
    (filters.examId ? 1 : 0) +
    (filters.subjectId ? 1 : 0) +
    (filters.pricing !== 'all' ? 1 : 0) +
    (filters.testKind ? 1 : 0) +
    (filters.difficulty ? 1 : 0) +
    (filters.minTests ? 1 : 0) +
    (filters.bookmarkedOnly ? 1 : 0) +
    (filters.sort !== 'relevance' && filters.sort !== 'featured' ? 1 : 0);

  const marketplaceQuery = useQuery({
    queryKey: ['store-marketplace'],
    queryFn: () => api<StoreMarketplaceDto>('/v1/store/marketplace'),
  });

  const browseQueryKey = useMemo(
    () => [
      'store-browse',
      debouncedQ,
      collectionSlug ?? '',
      filters.examId ?? '',
      filters.subjectId ?? '',
      filters.pricing,
      filters.testKind ?? '',
      filters.difficulty ?? '',
      filters.minTests ?? 0,
      filters.bookmarkedOnly,
      filters.sort,
    ],
    [debouncedQ, collectionSlug, filters],
  );

  const browseQuery = useInfiniteQuery({
    queryKey: browseQueryKey,
    enabled: isBrowsing,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const sp = new URLSearchParams();
      if (debouncedQ) sp.set('q', debouncedQ);
      if (collectionSlug) sp.set('collectionSlug', collectionSlug);
      if (filters.examId) sp.set('examId', filters.examId);
      if (filters.subjectId) sp.set('subjectId', filters.subjectId);
      if (filters.pricing !== 'all') sp.set('pricing', filters.pricing);
      if (filters.testKind) sp.set('testKind', filters.testKind);
      if (filters.difficulty) sp.set('difficulty', filters.difficulty);
      if (filters.minTests) sp.set('minTests', String(filters.minTests));
      if (filters.bookmarkedOnly) sp.set('bookmarkedOnly', 'true');
      sp.set('sort', filters.sort);
      sp.set('page', String(pageParam));
      sp.set('limit', String(PAGE_LIMIT));
      return api<StoreCatalogPageDto>(`/v1/store/browse?${sp.toString()}`);
    },
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
  });

  const recordSearchTerm = useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setQ(clean);
    setDebouncedQ(clean);
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
      void storage.set(RECENT_SEARCH_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    void storage.remove(RECENT_SEARCH_KEY);
  }, []);

  const emitFilterTelemetry = useCallback((next: StoreFilterState, extra?: Record<string, unknown>) => {
    trackTelemetryFilter('/store', {
      examId: next.examId ?? null,
      subjectId: next.subjectId ?? null,
      pricing: next.pricing,
      testKind: next.testKind ?? null,
      difficulty: next.difficulty ?? null,
      minTests: next.minTests ?? null,
      bookmarkedOnly: next.bookmarkedOnly,
      sort: next.sort,
      ...(extra ?? {}),
    });
  }, []);

  const clearAllFilters = useCallback(() => {
    setQ('');
    setDebouncedQ('');
    setCollectionSlug(undefined);
    setForceBrowse(false);
    setFilters(DEFAULT_STORE_FILTERS);
    emitFilterTelemetry(DEFAULT_STORE_FILTERS, { reset: true });
  }, [emitFilterTelemetry]);

  const updateQuickFilter = useCallback(
    (updater: (prev: StoreFilterState) => StoreFilterState, chipKey: string) => {
      setFilters((prev) => {
        const next = updater(prev);
        emitFilterTelemetry(next, { source: 'quick_chip', chip: chipKey });
        return next;
      });
    },
    [emitFilterTelemetry],
  );

  const applyViewAll = useCallback(
    (params: StoreCollectionViewAllParams) => {
      const nextFilters: StoreFilterState = {
        ...DEFAULT_STORE_FILTERS,
        examId: params.examId,
        subjectId: params.subjectId,
        pricing: sanitizePricing(params.pricing),
        testKind: params.testKind,
        sort: sanitizeSort(params.sort),
      };
      setCollectionSlug(params.collectionSlug);
      setForceBrowse(true);
      setFilters(nextFilters);
      emitFilterTelemetry(nextFilters, {
        source: 'shelf_view_all',
        collectionSlug: params.collectionSlug ?? null,
      });
      trackTelemetryFunnel('series_purchase', 'shelf_view_all', '/store', {
        collectionSlug: params.collectionSlug ?? null,
        pricing: params.pricing ?? null,
      });
    },
    [emitFilterTelemetry],
  );

  const handleSelectDiscountEvent = useCallback(
    (ev: SeriesDiscountEventSummaryDto & { seriesCount: number }) => {
      trackTelemetryFunnel('series_purchase', 'discount_event_click', '/store', {
        eventId: ev.id,
        slug: ev.slug,
      });
      applyViewAll({
        pricing: 'discounted',
        ...(ev.scopeType === 'EXAM' && ev.examId ? { examId: ev.examId } : {}),
      });
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    },
    [applyViewAll, scrollRef],
  );

  const handleToggleBookmark = useCallback(
    async (series: SeriesCardDto) => {
      trackTelemetryFunnel(
        'series_purchase',
        series.bookmarked ? 'unbookmark_series' : 'bookmark_series',
        '/store',
        { slug: series.slug },
      );
      try {
        await api<{ bookmarked: boolean }>(`/v1/store/series/${encodeURIComponent(series.slug)}/bookmark`, {
          method: 'POST',
        });
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['store-marketplace'] }),
          qc.invalidateQueries({ queryKey: ['store-browse'] }),
          qc.invalidateQueries({ queryKey: ['series', series.slug] }),
        ]);
      } catch {
        // Non-blocking bookmark toggle failure does not disturb browsing.
      }
    },
    [qc],
  );

  const mp = marketplaceQuery.data;
  const browsePages = useMemo(() => browseQuery.data?.pages ?? [], [browseQuery.data?.pages]);
  const browseItems = useMemo(() => browsePages.flatMap((p) => p.items), [browsePages]);
  const browseTotal = browsePages[0]?.total ?? 0;
  const browseFacets = browsePages[browsePages.length - 1]?.facets;

  const lastTrackedSearchRef = useRef('');
  useEffect(() => {
    if (!debouncedQ) {
      lastTrackedSearchRef.current = '';
      return;
    }
    if (!isBrowsing || browseQuery.isLoading || browseQuery.isFetching || browseQuery.error || !browseQuery.data) {
      return;
    }
    if (lastTrackedSearchRef.current === debouncedQ) return;
    lastTrackedSearchRef.current = debouncedQ;
    trackTelemetrySearch('/store', debouncedQ, browseTotal);
  }, [
    debouncedQ,
    isBrowsing,
    browseQuery.isLoading,
    browseQuery.isFetching,
    browseQuery.error,
    browseQuery.data,
    browseTotal,
  ]);

  const orderedSections = useMemo(
    () => (mp?.sections ?? []).filter((sec) => sec.key !== 'SHOP_BY_EXAM' && sec.key !== 'BROWSE_ALL' && sec.items.length > 0),
    [mp?.sections],
  );

  const refreshing = isBrowsing ? browseQuery.isRefetching : marketplaceQuery.isRefetching;
  const onRefresh = useCallback(() => {
    if (isBrowsing) {
      void browseQuery.refetch();
      void marketplaceQuery.refetch();
    } else {
      void marketplaceQuery.refetch();
    }
  }, [isBrowsing, browseQuery, marketplaceQuery]);

  if (marketplaceQuery.isLoading && !mp) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingHorizontal: sidePadding }]}>
          <StoreSkeleton />
        </ScrollView>
      </Screen>
    );
  }

  if (marketplaceQuery.error && !mp) {
    return (
      <Screen>
        <PetAnchor id="store.retry" route="/store" label={t('common.retry')}>
          <ErrorState error={marketplaceQuery.error} onRetry={marketplaceQuery.refetch} />
        </PetAnchor>
      </Screen>
    );
  }

  const activeExamLabel = filters.examId
    ? (() => {
        const hit = mp?.categories.find((c) => c.id === filters.examId);
        return hit ? L(hit.nameEn, hit.nameHi) || hit.nameEn : undefined;
      })()
    : undefined;

  return (
    <Screen>
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: sidePadding, paddingBottom: Platform.OS === 'web' ? 40 : 108 },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.amber} />}
      >
        <MarketplaceHeader
          walletBalanceCoins={mp?.walletBalanceCoins ?? 0}
          walletEnabled={mp?.walletEnabled ?? true}
          totalSeriesCount={mp?.totalSeriesCount ?? 0}
          freeSeriesCount={mp?.freeSeriesCount ?? 0}
          bookmarkedCount={mp?.bookmarkedCount ?? 0}
          q={q}
          onChangeQ={setQ}
          onSubmitSearch={recordSearchTerm}
          popularQueries={mp?.popularQueries ?? []}
          recentSearches={recentSearches}
          onClearRecent={clearRecentSearches}
          activeFilterCount={activeFilterCount}
          onOpenFilters={() => setFilterOpen(true)}
          bookmarkedOnly={filters.bookmarkedOnly}
          onToggleBookmarkedOnly={() =>
            setFilters((prev) => {
              const next = { ...prev, bookmarkedOnly: !prev.bookmarkedOnly };
              emitFilterTelemetry(next, { source: 'saved_chip' });
              return next;
            })
          }
          isBrowsing={isBrowsing}
          onBackToMarketplace={clearAllFilters}
          wideLayout={wideLayout}
        />

        {!isBrowsing ? (
          <View style={styles.marketplaceStack} testID="store-marketplace-view">
            {mp && mp.banners.length > 0 && (
              <MarketplaceBannerCarousel items={mp.banners} containerWidth={contentWidth} wideLayout={wideLayout} />
            )}

            {mp && mp.categories.length > 0 && (
              <ExamCategoryStrip
                categories={mp.categories}
                selectedExamId={filters.examId}
                onSelectExam={(id) => {
                  setFilters((prev) => {
                    const next = { ...prev, examId: id };
                    emitFilterTelemetry(next, { source: 'exam_strip' });
                    return next;
                  });
                  trackTelemetryFunnel('series_purchase', 'exam_filter_click', '/store', { examId: id ?? null });
                }}
                wideLayout={wideLayout}
              />
            )}

            {!hasActiveCriteria && (mp?.activeDiscountEvents?.length ?? 0) > 0 && (
              <DiscountEventBanner
                events={mp!.activeDiscountEvents!}
                onSelectEvent={handleSelectDiscountEvent}
                activeEventFilter={filters.pricing === 'discounted'}
              />
            )}

            {orderedSections.map((sec, secIdx) => (
              <ProductShelf
                key={`${sec.key}-${sec.collectionSlug ?? ''}-${sec.titleEn}`}
                section={sec}
                wideLayout={wideLayout}
                mediumLayout={mediumLayout}
                onViewAll={sec.viewAllParams ? applyViewAll : undefined}
                onToggleBookmark={handleToggleBookmark}
                isFirstShelf={secIdx === 0}
              />
            ))}

            {mp && mp.totalSeriesCount > 0 && (
              <PetAnchor id="store.browse" route="/store" label={t('store.browseAll')} funnel="series_purchase">
                <Pressable
                  onPress={() => {
                    trackTelemetryFunnel('series_purchase', 'browse_all_click', '/store');
                    setForceBrowse(true);
                  }}
                  accessibilityRole="button"
                  testID="store-browse-all-cta"
                  style={styles.browseAllBanner}
                >
                  <View style={styles.browseAllLeft}>
                    <View style={styles.browseAllIcon}>
                      <Ionicons name="grid-outline" size={20} color="#92400E" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppText size={16} weight="bold" color="#111827">
                        {t('store.browseAll')}
                      </AppText>
                      <AppText size={13} color="#6B7280">
                        {t('store.catalogSummary', { total: mp.totalSeriesCount, free: mp.freeSeriesCount })}
                      </AppText>
                    </View>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color="#92400E" />
                </Pressable>
              </PetAnchor>
            )}
          </View>
        ) : (
          <View style={styles.browseStack} testID="store-browse-view">
            <PetAnchor id="store.quickFilters" route="/store" label={t('store.filters')}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickFilterRow}>
                <Chip
                  compact
                  label={t('store.free')}
                  active={filters.pricing === 'free'}
                  onPress={() =>
                    updateQuickFilter((p) => ({ ...p, pricing: p.pricing === 'free' ? 'all' : 'free' }), 'free')
                  }
                />
                <Chip
                  compact
                  label={t('store.withinBalance')}
                  active={filters.pricing === 'within_balance'}
                  onPress={() =>
                    updateQuickFilter(
                      (p) => ({
                        ...p,
                        pricing: p.pricing === 'within_balance' ? 'all' : 'within_balance',
                      }),
                      'within_balance',
                    )
                  }
                />
                <Chip
                  compact
                  label={t('store.discounted')}
                  active={filters.pricing === 'discounted'}
                  onPress={() =>
                    updateQuickFilter(
                      (p) => ({
                        ...p,
                        pricing: p.pricing === 'discounted' ? 'all' : 'discounted',
                      }),
                      'discounted',
                    )
                  }
                />
                <Chip
                  compact
                  label={t('store.sampleAvailable')}
                  active={filters.pricing === 'sample_available'}
                  onPress={() =>
                    updateQuickFilter(
                      (p) => ({
                        ...p,
                        pricing: p.pricing === 'sample_available' ? 'all' : 'sample_available',
                      }),
                      'sample_available',
                    )
                  }
                />
                <Chip
                  compact
                  label={t('store.kindPREVIOUS_YEAR')}
                  active={filters.testKind === 'PREVIOUS_YEAR'}
                  onPress={() =>
                    updateQuickFilter(
                      (p) => ({
                        ...p,
                        testKind: p.testKind === 'PREVIOUS_YEAR' ? undefined : 'PREVIOUS_YEAR',
                      }),
                      'PREVIOUS_YEAR',
                    )
                  }
                />
                <Chip
                  compact
                  label={t('store.kindMOCK')}
                  active={filters.testKind === 'MOCK'}
                  onPress={() =>
                    updateQuickFilter(
                      (p) => ({ ...p, testKind: p.testKind === 'MOCK' ? undefined : 'MOCK' }),
                      'MOCK',
                    )
                  }
                />
                {(hasActiveCriteria || forceBrowse) && (
                  <Pressable onPress={clearAllFilters} accessibilityRole="button" style={styles.clearInlineBtn}>
                    <AppText size={13} weight="bold" color={semanticColor.actionText}>
                      {t('store.clearFilters')}
                    </AppText>
                  </Pressable>
                )}
              </ScrollView>
            </PetAnchor>

            <PetAnchor id="store.browse.results" route="/store" style={styles.browseStack}>
              <View style={styles.resultsBar}>
                <View style={{ flex: 1 }}>
                  <AppText size={16} weight="extrabold" color="#111827" numeric>
                    {activeExamLabel
                      ? `${activeExamLabel} · ${t('store.resultsHeading', { count: browseTotal })}`
                      : filters.bookmarkedOnly
                        ? `${t('store.savedTitle')} · ${browseTotal}`
                        : t('store.resultsHeading', { count: browseTotal })}
                  </AppText>
                  <AppText size={12} color="#6B7280">
                    {t('store.browseSubheading')}
                  </AppText>
                </View>

                <View style={styles.viewToggleGroup}>
                  <Pressable
                    onPress={() => setViewMode('grid')}
                    accessibilityRole="button"
                    accessibilityLabel="Grid layout"
                    accessibilityState={{ selected: viewMode === 'grid' }}
                    style={[styles.viewToggleBtn, viewMode === 'grid' && styles.viewToggleBtnActive]}
                  >
                    <Ionicons name="grid-outline" size={16} color={viewMode === 'grid' ? '#92400E' : '#6B7280'} />
                  </Pressable>
                  <Pressable
                    onPress={() => setViewMode('list')}
                    accessibilityRole="button"
                    accessibilityLabel="List layout"
                    accessibilityState={{ selected: viewMode === 'list' }}
                    style={[styles.viewToggleBtn, viewMode === 'list' && styles.viewToggleBtnActive]}
                  >
                    <Ionicons name="list-outline" size={17} color={viewMode === 'list' ? '#92400E' : '#6B7280'} />
                  </Pressable>
                </View>
              </View>

              {browseQuery.isLoading ? (
                <Loading />
              ) : browseQuery.error ? (
                <PetAnchor id="store.retry" route="/store" label={t('common.retry')}>
                  <ErrorState error={browseQuery.error} onRetry={browseQuery.refetch} />
                </PetAnchor>
              ) : browseItems.length === 0 ? (
                <StateView
                  icon="search-outline"
                  title={t('store.empty')}
                  body={t('store.emptyHint')}
                  action={t('store.clearFilters')}
                  onAction={clearAllFilters}
                />
              ) : (
                <>
                  <View
                    style={
                      viewMode === 'list'
                        ? styles.browseStack
                        : wideLayout || mediumLayout
                          ? styles.catalogGrid
                          : styles.browseStack
                    }
                  >
                    {browseItems.map((item, idx) => (
                      <View
                        key={item.id}
                        style={
                          viewMode === 'list'
                            ? undefined
                            : wideLayout
                              ? styles.threeColCell
                              : mediumLayout
                                ? styles.twoColCell
                                : undefined
                        }
                      >
                        <SeriesCard
                          s={item}
                          variant={viewMode === 'list' ? 'horizontal' : 'standard'}
                          onToggleBookmark={handleToggleBookmark}
                          petAnchorId={idx === 0 ? 'store.seriesCard' : undefined}
                        />
                      </View>
                    ))}
                  </View>

                  {browseQuery.hasNextPage && (
                    <View style={styles.loadMoreWrap}>
                      <Button
                        title={t('store.loadMore', {
                          remaining: Math.max(0, browseTotal - browseItems.length),
                        })}
                        variant="secondary"
                        loading={browseQuery.isFetchingNextPage}
                        onPress={() => void browseQuery.fetchNextPage()}
                        style={{ minWidth: 220 }}
                      />
                    </View>
                  )}
                </>
              )}
            </PetAnchor>
          </View>
        )}
      </ScrollView>

      <FilterBottomSheet
        visible={filterOpen}
        onClose={() => {
          setFilterOpen(false);
        }}
        filters={filters}
        onApply={(next) => {
          setFilters(next);
          emitFilterTelemetry(next, { source: 'filter_sheet' });
          trackTelemetryFunnel('series_purchase', 'filter_apply', '/store', {
            pricing: next.pricing,
            sort: next.sort,
            hasExam: !!next.examId,
          });
          if (hasFilterSelection(next)) setForceBrowse(true);
          setFilterOpen(false);
        }}
        onReset={() => {
          clearAllFilters();
          setFilterOpen(false);
        }}
        exams={mp?.categories ?? []}
        subjects={mp?.subjects ?? []}
        facets={browseFacets}
        totalMatching={isBrowsing ? browseTotal : undefined}
        wideLayout={wideLayout}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 14,
    gap: 18,
  },
  marketplaceStack: {
    gap: 22,
  },
  browseStack: {
    gap: 12,
  },
  quickFilterRow: {
    gap: 8,
    alignItems: 'center',
    paddingVertical: 2,
  },
  clearInlineBtn: {
    paddingHorizontal: 10,
    minHeight: 36,
    justifyContent: 'center',
  },
  resultsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  viewToggleGroup: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  viewToggleBtn: {
    width: 38,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewToggleBtnActive: {
    backgroundColor: '#FEF3C7',
  },
  catalogGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  twoColCell: {
    width: '48.8%',
    minWidth: 270,
    flexGrow: 1,
  },
  threeColCell: {
    width: '32%',
    minWidth: 260,
    flexGrow: 1,
  },
  loadMoreWrap: {
    alignItems: 'center',
    paddingTop: 8,
  },
  browseAllBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radius.lg,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  browseAllLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  browseAllIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonWrap: {
    gap: 14,
    paddingTop: 4,
  },
  skelBox: {
    borderRadius: radius.lg,
    backgroundColor: '#E5E7EB',
    opacity: 0.45,
  },
  skelRow: {
    flexDirection: 'row',
    gap: 12,
  },
});
