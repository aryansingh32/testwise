import { Ionicons } from '@expo/vector-icons';
import type { SeriesCardDto, StoreCollectionViewAllParams, StoreSectionFeedDto } from '@testwise/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { PetAnchor } from '../../pet/anchors';
import { radius, semanticColor } from '../../theme/tokens';
import { useReducedMotion } from '../Motion';
import { SeriesCard } from '../SeriesCard';
import { AppText } from '../ui';
import { getWebScrollNode, nativeHorizontalScrollTo } from './scrollUtils';

interface ProductShelfProps {
  section: StoreSectionFeedDto;
  wideLayout: boolean;
  mediumLayout: boolean;
  onViewAll?: (params: StoreCollectionViewAllParams) => void;
  onToggleBookmark: (series: SeriesCardDto) => void;
  isFirstShelf?: boolean;
}

function anchorIdForSection(section: StoreSectionFeedDto): string {
  switch (section.key) {
    case 'RECENTLY_VIEWED':
      return 'store.recent';
    case 'RECOMMENDED':
      return 'store.recommended';
    case 'BEST_OFFERS':
      return 'store.offers';
    case 'WITHIN_BALANCE':
      return 'store.within_balance';
    case 'TRENDING':
      return 'store.trending';
    case 'FREE_PRACTICE':
      return 'store.free';
    case 'NEW_RELEASES':
      return 'store.new';
    default:
      if (section.key.startsWith('COLLECTION:')) {
        return `store.collection.${section.collectionSlug ?? section.key.slice(11)}`;
      }
      if (section.key.startsWith('SUBJECT_PATHWAYS')) {
        return 'store.pathways';
      }
      return `store.section.${section.key.toLowerCase()}`;
  }
}

export function ProductShelf({
  section,
  wideLayout,
  mediumLayout,
  onViewAll,
  onToggleBookmark,
  isFirstShelf = false,
}: ProductShelfProps) {
  const L = useLocalized();
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const carouselRef = useRef<ScrollView>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [bounds, setBounds] = useState({ x: 0, maxX: 0, viewW: 0 });

  const syncBounds = useCallback(() => {
    const node = getWebScrollNode(carouselRef.current);
    if (!node) return;
    const maxX = Math.max(0, Math.round(node.scrollWidth - node.clientWidth));
    const x = Math.round(node.scrollLeft);
    const viewW = Math.round(node.clientWidth);
    setBounds((prev) =>
      prev.x === x && prev.maxX === maxX && prev.viewW === viewW ? prev : { x, maxX, viewW },
    );
  }, []);

  const effectiveVariant = section.key === 'RECENTLY_VIEWED' ? 'CAROUSEL' : section.layoutVariant;
  const isCarousel =
    effectiveVariant !== 'HORIZONTAL_LIST' &&
    effectiveVariant !== 'DEAL_GRID' &&
    effectiveVariant !== 'GRID_2COL';

  useEffect(() => {
    if (Platform.OS !== 'web' || !isCarousel) return;
    const node = getWebScrollNode(carouselRef.current);
    if (!node) return;
    syncBounds();
    const onWebScroll = () => syncBounds();
    node.addEventListener('scroll', onWebScroll, { passive: true });
    node.addEventListener('scrollend', onWebScroll);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncBounds) : null;
    ro?.observe(node);
    return () => {
      clearTimeout(timerRef.current);
      node.removeEventListener('scroll', onWebScroll);
      node.removeEventListener('scrollend', onWebScroll);
      ro?.disconnect();
    };
  }, [isCarousel, section.items?.length, wideLayout, mediumLayout, syncBounds]);

  if (!section.items || section.items.length === 0) return null;

  const title = L(section.titleEn, section.titleHi) || section.titleEn;
  const subtitle = L(section.subtitleEn ?? undefined, section.subtitleHi ?? undefined);
  const badge = L(section.badgeEn ?? undefined, section.badgeHi ?? undefined);

  const canPrev = bounds.x > 4;
  const canNext = bounds.maxX > 4 && bounds.x < bounds.maxX - 4;
  const showDesktopArrows = (wideLayout || mediumLayout) && isCarousel && (bounds.maxX > 8 || section.items.length > 2);

  const scrollCarouselBy = (direction: -1 | 1) => {
    const node = getWebScrollNode(carouselRef.current);
    const liveX = node ? node.scrollLeft : bounds.x;
    const liveMax = node ? Math.max(0, node.scrollWidth - node.clientWidth) : bounds.maxX;
    const viewW = node ? node.clientWidth : bounds.viewW;
    const delta = Math.max(260, Math.round((viewW || 440) * 0.72));
    const nextX = direction < 0 ? Math.max(0, liveX - delta) : Math.min(liveMax, liveX + delta);
    if (node && Platform.OS === 'web') {
      clearTimeout(timerRef.current);
      node.style.scrollSnapType = 'none';
      nativeHorizontalScrollTo(node, nextX, reduced ? 'auto' : 'smooth');
      timerRef.current = setTimeout(() => {
        node.style.scrollSnapType = '';
        syncBounds();
      }, reduced ? 40 : 400);
    } else {
      carouselRef.current?.scrollTo({ x: nextX, y: 0, animated: !reduced });
    }
    setBounds((prev) => ({ ...prev, x: Math.round(nextX), maxX: Math.round(liveMax) }));
  };

  const renderContent = () => {
    if (effectiveVariant === 'HORIZONTAL_LIST') {
      return (
        <View style={wideLayout ? styles.twoColGrid : styles.stackList}>
          {section.items.map((item, idx) => (
            <View key={item.id} style={wideLayout ? styles.twoColItem : undefined}>
              <SeriesCard
                s={item}
                variant="horizontal"
                onToggleBookmark={onToggleBookmark}
                petAnchorId={isFirstShelf && idx === 0 ? 'store.seriesCard' : undefined}
              />
            </View>
          ))}
        </View>
      );
    }

    if (effectiveVariant === 'DEAL_GRID') {
      const twoUp = mediumLayout || wideLayout;
      return (
        <View style={twoUp ? styles.twoColGrid : styles.stackList}>
          {section.items.map((item, idx) => (
            <View key={item.id} style={twoUp ? styles.twoColItem : undefined}>
              <SeriesCard
                s={item}
                variant="deal"
                onToggleBookmark={onToggleBookmark}
                petAnchorId={isFirstShelf && idx === 0 ? 'store.seriesCard' : undefined}
              />
            </View>
          ))}
        </View>
      );
    }

    if (effectiveVariant === 'GRID_2COL') {
      const cols = wideLayout ? 3 : mediumLayout ? 2 : 1;
      return (
        <View style={cols > 1 ? styles.multiColGrid : styles.stackList}>
          {section.items.map((item, idx) => (
            <View
              key={item.id}
              style={cols === 3 ? styles.threeColItem : cols === 2 ? styles.twoColItem : undefined}
            >
              <SeriesCard
                s={item}
                variant="standard"
                onToggleBookmark={onToggleBookmark}
                petAnchorId={isFirstShelf && idx === 0 ? 'store.seriesCard' : undefined}
              />
            </View>
          ))}
        </View>
      );
    }

    const cardVariant = section.key === 'RECOMMENDED' ? 'featured' : 'compact';
    return (
      <ScrollView
        ref={carouselRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        contentContainerStyle={styles.carouselTrack}
        testID="store-shelf-track"
        onLayout={(e) => {
          const vw = Math.round(e.nativeEvent.layout.width);
          setBounds((prev) => ({ ...prev, viewW: vw }));
          syncBounds();
        }}
        onContentSizeChange={(cw) => {
          setBounds((prev) => ({
            ...prev,
            maxX: Math.max(0, Math.round(cw - (prev.viewW || 0))),
          }));
          syncBounds();
        }}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          const x = Math.round(contentOffset.x);
          const maxX = Math.max(0, Math.round(contentSize.width - layoutMeasurement.width));
          const viewW = Math.round(layoutMeasurement.width);
          setBounds({ x, maxX, viewW });
        }}
        scrollEventThrottle={16}
      >
        {section.items.map((item, idx) => (
          <View key={item.id} testID="store-shelf-item" style={styles.carouselItemWrap}>
            <SeriesCard
              s={item}
              variant={cardVariant}
              onToggleBookmark={onToggleBookmark}
              petAnchorId={isFirstShelf && idx === 0 ? 'store.seriesCard' : undefined}
            />
          </View>
        ))}
      </ScrollView>
    );
  };

  return (
    <PetAnchor id={anchorIdForSection(section)} route="/store" label={title}>
      <View style={styles.shelf} testID={`store-section-${section.key.toLowerCase()}`}>
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <View style={styles.titleLine}>
              {badge ? (
                <View style={styles.badgePill}>
                  <AppText size={10} weight="extrabold" color="#92400E">
                    {badge}
                  </AppText>
                </View>
              ) : null}
              <AppText variant="section" accessibilityRole="header">
                {title}
              </AppText>
            </View>
            {subtitle ? (
              <AppText size={13} color="#6B7280" numberOfLines={2}>
                {subtitle}
              </AppText>
            ) : null}
          </View>

          <View style={styles.headerRight}>
            {showDesktopArrows && (
              <View style={styles.arrowsRow}>
                <Pressable
                  onPress={() => scrollCarouselBy(-1)}
                  disabled={!canPrev}
                  accessibilityRole="button"
                  accessibilityLabel={t('store.prevOffer')}
                  accessibilityState={{ disabled: !canPrev }}
                  testID={`store-shelf-prev-${section.key.toLowerCase()}`}
                  hitSlop={4}
                  style={[styles.arrowBtn, !canPrev && styles.arrowBtnDisabled]}
                >
                  <Ionicons name="chevron-back" size={17} color={canPrev ? '#111827' : '#9CA3AF'} />
                </Pressable>
                <Pressable
                  onPress={() => scrollCarouselBy(1)}
                  disabled={!canNext}
                  accessibilityRole="button"
                  accessibilityLabel={t('store.nextOffer')}
                  accessibilityState={{ disabled: !canNext }}
                  testID={`store-shelf-next-${section.key.toLowerCase()}`}
                  hitSlop={4}
                  style={[styles.arrowBtn, !canNext && styles.arrowBtnDisabled]}
                >
                  <Ionicons name="chevron-forward" size={17} color={canNext ? '#111827' : '#9CA3AF'} />
                </Pressable>
              </View>
            )}

            {section.viewAllParams && onViewAll && (
              <Pressable
                onPress={() => onViewAll(section.viewAllParams!)}
                accessibilityRole="button"
                accessibilityLabel={`${t('common.seeAll')} ${title}`}
                testID={`store-section-viewall-${section.key.toLowerCase()}`}
                style={styles.viewAllBtn}
              >
                <AppText size={13} weight="bold" color={semanticColor.actionText}>
                  {t('common.seeAll')}
                </AppText>
                <Ionicons name="chevron-forward" size={14} color={semanticColor.actionText} />
              </Pressable>
            )}
          </View>
        </View>

        {renderContent()}
      </View>
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  shelf: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  arrowsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  arrowBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowBtnDisabled: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
    opacity: 0.55,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 36,
    paddingHorizontal: 4,
  },
  carouselTrack: {
    gap: 12,
    paddingVertical: 2,
  },
  carouselItemWrap: {
    display: 'flex',
  },
  stackList: {
    gap: 10,
  },
  twoColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  twoColItem: {
    width: '48.8%',
    minWidth: 280,
    flexGrow: 1,
  },
  multiColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  threeColItem: {
    width: '32%',
    minWidth: 260,
    flexGrow: 1,
  },
});
