import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton } from '../../pet/PetProvider';
import { palette, radius, semanticColor } from '../../theme/tokens';
import { CoinIcon } from '../CoinIcon';
import { AppText } from '../ui';
import { fmtCoins, useCoinName } from '../Wallet';

interface MarketplaceHeaderProps {
  walletBalanceCoins: number;
  walletEnabled: boolean;
  totalSeriesCount: number;
  freeSeriesCount: number;
  bookmarkedCount: number;
  q: string;
  onChangeQ: (next: string) => void;
  onSubmitSearch: (term: string) => void;
  popularQueries: string[];
  recentSearches: string[];
  onClearRecent: () => void;
  activeFilterCount: number;
  onOpenFilters: () => void;
  bookmarkedOnly: boolean;
  onToggleBookmarkedOnly: () => void;
  isBrowsing: boolean;
  onBackToMarketplace: () => void;
  wideLayout: boolean;
}

export function MarketplaceHeader({
  walletBalanceCoins,
  walletEnabled,
  totalSeriesCount,
  freeSeriesCount,
  bookmarkedCount,
  q,
  onChangeQ,
  onSubmitSearch,
  popularQueries,
  recentSearches,
  onClearRecent,
  activeFilterCount,
  onOpenFilters,
  bookmarkedOnly,
  onToggleBookmarkedOnly,
  isBrowsing,
  onBackToMarketplace,
  wideLayout,
}: MarketplaceHeaderProps) {
  const { t } = useTranslation();
  const coinName = useCoinName();
  const { width: windowWidth } = useWindowDimensions();
  const tightHeader = !wideLayout && (windowWidth < 375 || ((bookmarkedCount > 0 || bookmarkedOnly) && windowWidth < 405));
  const [searchFocused, setSearchFocused] = useState(false);

  const showSuggestions = searchFocused && (recentSearches.length > 0 || popularQueries.length > 0) && q.trim().length < 2;

  return (
    <View style={styles.wrap}>
      <View style={[styles.topRow, wideLayout && styles.topRowWide]}>
        <PetAnchor id="store.overview" route="/store" label={t('store.title')} style={styles.titleBlock}>
          <View style={styles.titleRow}>
            {isBrowsing && (
              <PetAnchor id="store.back" route="/store" label={t('store.backToStore')}>
                <Pressable
                  onPress={onBackToMarketplace}
                  accessibilityRole="button"
                  accessibilityLabel={t('store.backToStore')}
                  testID="store-back-to-marketplace"
                  style={styles.backBtn}
                >
                  <Ionicons name="arrow-back" size={18} color="#1F2937" />
                </Pressable>
              </PetAnchor>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText variant="page" accessibilityRole="header" numberOfLines={1}>
                {t('store.title')}
              </AppText>
              <AppText size={13} color="#6B7280" numberOfLines={1} style={styles.subtitle}>
                {totalSeriesCount > 0
                  ? t('store.catalogSummary', { total: totalSeriesCount, free: freeSeriesCount })
                  : t('store.marketplaceSubtitle')}
              </AppText>
            </View>
          </View>
        </PetAnchor>

        <View style={styles.rightControls}>
          {(bookmarkedCount > 0 || bookmarkedOnly) && (
            <PetAnchor id="store.saved" route="/store" label={t('store.saved')}>
              <Pressable
                onPress={onToggleBookmarkedOnly}
                accessibilityRole="button"
                accessibilityLabel={t('store.saved')}
                accessibilityState={{ selected: bookmarkedOnly }}
                testID="store-saved-toggle"
                style={[styles.savedChip, tightHeader && styles.compactChip, bookmarkedOnly && styles.savedChipActive]}
              >
                <Ionicons
                  name={bookmarkedOnly ? 'bookmark' : 'bookmark-outline'}
                  size={15}
                  color={bookmarkedOnly ? '#92400E' : '#374151'}
                />
                <AppText size={13} weight="bold" color={bookmarkedOnly ? '#92400E' : '#374151'} numeric>
                  {bookmarkedCount}
                </AppText>
              </Pressable>
            </PetAnchor>
          )}

          {walletEnabled && (
            <PetAnchor id="store.wallet" route="/store" label={`${fmtCoins(walletBalanceCoins)} ${coinName}`} funnel="topup">
              <Pressable
                onPress={() => router.push('/wallet')}
                accessibilityRole="button"
                accessibilityLabel={`${fmtCoins(walletBalanceCoins)} ${coinName}, ${t('store.topUp')}`}
                testID="store-wallet-chip"
                style={[styles.walletChip, tightHeader && styles.compactChip]}
              >
                <CoinIcon size={17} />
                <AppText size={13} weight="extrabold" color="#111827" numeric>
                  {fmtCoins(walletBalanceCoins)}
                </AppText>
                {!tightHeader && (
                  <View style={styles.topUpHint}>
                    <AppText size={11} weight="bold" color="#92400E" numberOfLines={1}>
                      + {t('store.topUp')}
                    </AppText>
                  </View>
                )}
              </Pressable>
            </PetAnchor>
          )}

          <PetHelpButton label={wideLayout} />
        </View>
      </View>

      <PetAnchor id="store.filters" route="/store" label={t('store.filters')}>
        <View style={styles.searchBarRow}>
          <View style={[styles.searchInputWrap, searchFocused && styles.searchInputWrapFocused]}>
            <Ionicons name="search" size={18} color={searchFocused ? '#92400E' : '#6B7280'} />
            <TextInput
              value={q}
              onChangeText={onChangeQ}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
              onSubmitEditing={() => {
                if (q.trim()) onSubmitSearch(q.trim());
                setSearchFocused(false);
              }}
              returnKeyType="search"
              placeholder={t('store.searchPlaceholder')}
              placeholderTextColor="#9CA3AF"
              accessibilityLabel={t('store.searchPlaceholder')}
              testID="store-search-input"
              style={styles.searchInput}
            />
            {q.length > 0 && (
              <Pressable
                onPress={() => onChangeQ('')}
                accessibilityRole="button"
                accessibilityLabel={t('store.clearSearch')}
                style={styles.clearBtn}
              >
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </Pressable>
            )}
          </View>

          <Pressable
            onPress={onOpenFilters}
            accessibilityRole="button"
            accessibilityLabel={t('store.filters')}
            testID="store-filters-btn"
            style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
          >
            <Ionicons name="options-outline" size={18} color={activeFilterCount > 0 ? '#92400E' : '#1F2937'} />
            <AppText size={14} weight="bold" color={activeFilterCount > 0 ? '#92400E' : '#1F2937'}>
              {t('store.filters')}
            </AppText>
            {activeFilterCount > 0 && (
              <View style={styles.filterBadge}>
                <AppText size={11} weight="extrabold" color="#FFFFFF" numeric>
                  {activeFilterCount}
                </AppText>
              </View>
            )}
          </Pressable>
        </View>
      </PetAnchor>

      {showSuggestions && (
        <PetAnchor id="store.searchSuggestions" route="/store" label={t('store.recentSearches')}>
          <View style={styles.suggestionsCard} testID="store-search-suggestions">
            {recentSearches.length > 0 && (
              <View style={styles.suggBlock}>
                <View style={styles.suggHead}>
                  <AppText size={12} weight="bold" color="#6B7280">
                    {t('store.recentSearches')}
                  </AppText>
                  <Pressable onPress={onClearRecent} accessibilityRole="button">
                    <AppText size={12} weight="bold" color={semanticColor.actionText}>
                      {t('store.clearHistory')}
                    </AppText>
                  </Pressable>
                </View>
                <View style={styles.suggChips}>
                  {recentSearches.map((term) => (
                    <Pressable
                      key={`recent-${term}`}
                      onPress={() => {
                        onSubmitSearch(term);
                        setSearchFocused(false);
                      }}
                      accessibilityRole="button"
                      style={styles.suggChip}
                    >
                      <Ionicons name="time-outline" size={13} color="#6B7280" />
                      <AppText size={13} weight="medium" color="#1F2937">
                        {term}
                      </AppText>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {popularQueries.length > 0 && (
              <View style={styles.suggBlock}>
                <AppText size={12} weight="bold" color="#6B7280">
                  {t('store.popularSearches')}
                </AppText>
                <View style={styles.suggChips}>
                  {popularQueries.map((term) => (
                    <Pressable
                      key={`pop-${term}`}
                      onPress={() => {
                        onSubmitSearch(term);
                        setSearchFocused(false);
                      }}
                      accessibilityRole="button"
                      style={styles.suggChip}
                    >
                      <Ionicons name="trending-up-outline" size={13} color={palette.amberDark} />
                      <AppText size={13} weight="medium" color="#1F2937">
                        {term}
                      </AppText>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>
        </PetAnchor>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'nowrap',
    gap: 8,
  },
  topRowWide: {
    gap: 12,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  subtitle: {
    marginTop: 2,
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 6,
    flexShrink: 0,
  },
  compactChip: {
    paddingHorizontal: 8,
  },
  savedChip: {
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  savedChipActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  walletChip: {
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  topUpHint: {
    paddingLeft: 5,
    borderLeftWidth: 1,
    borderLeftColor: '#E5E7EB',
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  searchInputWrap: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  searchInputWrapFocused: {
    borderColor: semanticColor.focus,
    backgroundColor: '#FFFDF7',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    width: '100%',
    flexShrink: 1,
    fontSize: 16,
    color: '#111827',
    height: 42,
    paddingVertical: 0,
    margin: 0,
    backgroundColor: 'transparent',
    borderWidth: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as object) : {}),
  },
  clearBtn: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  filterBtn: {
    minHeight: 46,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  filterBtnActive: {
    backgroundColor: '#FFFBEB',
    borderColor: palette.amber,
  },
  filterBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#B45309',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  suggestionsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    gap: 10,
  },
  suggBlock: {
    gap: 7,
  },
  suggHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  suggChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  suggChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
});
