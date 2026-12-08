import { Ionicons } from '@expo/vector-icons';
import type { SeriesDiscountEventSummaryDto } from '@testwise/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../../lib/api';
import { useCountdown, useLocalized } from '../../lib/format';
import { PetAnchor } from '../../pet/anchors';
import { radius, semanticColor } from '../../theme/tokens';
import { useReducedMotion } from '../Motion';
import { AppText } from '../ui';
import { useCoinPrice } from '../Wallet';
import { useAppWidth, useWindowClass, WEB_MAX_WIDTH } from '../WebShell';

export type StoreDiscountEventItem = SeriesDiscountEventSummaryDto & { seriesCount: number };

export interface DiscountEventBannerProps {
  events: StoreDiscountEventItem[];
  onSelectEvent?: (ev: StoreDiscountEventItem) => void;
  activeEventFilter?: boolean;
}

const DEFAULT_ACCENT = '#E06B1C';

export function safeEventAccent(hex?: string | null): string {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : DEFAULT_ACCENT;
}

export function eventHexTint(hex: string, alpha = 0.12): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.slice(0, 6);
  if (full.length !== 6) return `rgba(224, 107, 28, ${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (![r, g, b].every(Number.isFinite)) return `rgba(224, 107, 28, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function isLiveDiscountEvent(
  ev: SeriesDiscountEventSummaryDto | null | undefined,
  nowMs: number,
): ev is SeriesDiscountEventSummaryDto {
  if (!ev?.endsAt) return false;
  const endsMs = new Date(ev.endsAt).getTime();
  return Number.isFinite(endsMs) && endsMs > nowMs;
}

export function useExpiryClock(
  endsAtValues: readonly (string | null | undefined)[],
  onExpire?: () => void,
): number {
  const [now, setNow] = useState(Date.now);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  let nextExpiry = Infinity;
  for (const raw of endsAtValues) {
    if (!raw) continue;
    const ms = new Date(raw).getTime();
    if (Number.isFinite(ms) && ms > now && ms < nextExpiry) {
      nextExpiry = ms;
    }
  }

  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const delay = Math.max(0, Math.min(nextExpiry - now, 2_147_483_647));
    const timer = setTimeout(() => {
      setNow(Date.now());
      onExpireRef.current?.();
    }, delay + 50);
    return () => clearTimeout(timer);
  }, [nextExpiry, now]);

  return now;
}

export function useDiscountEventCopy() {
  const L = useLocalized();
  const { t } = useTranslation();
  const coinPrice = useCoinPrice();

  const getBadge = (ev: SeriesDiscountEventSummaryDto): string | null =>
    L(ev.badgeEn ?? undefined, ev.badgeHi ?? undefined) || null;

  const getDiscountLabel = (ev: SeriesDiscountEventSummaryDto): string | null => {
    if (ev.discountType === 'PERCENT' && ev.percentOff && ev.percentOff > 0) {
      return t('store.eventPercentOff', { pct: ev.percentOff });
    }
    if (ev.discountType === 'FLAT_PAISE' && ev.amountOffPaise && ev.amountOffPaise > 0) {
      return t('store.eventAmountOff', { amount: coinPrice(ev.amountOffPaise) });
    }
    return null;
  };

  return { getBadge, getDiscountLabel };
}

export function EventCountdownChip({
  endsAt,
  onDark = false,
  compact = false,
  accentColor,
}: {
  endsAt: string;
  onDark?: boolean;
  compact?: boolean;
  accentColor?: string;
}) {
  const { t } = useTranslation();
  const validEnd = Number.isFinite(new Date(endsAt).getTime());
  const c = useCountdown(validEnd ? endsAt : 0);

  if (!validEnd || c.done) return null;

  const accent = safeEventAccent(accentColor);
  return (
    <View
      style={[
        styles.countdownChip,
        compact && styles.countdownChipCompact,
        onDark
          ? styles.countdownChipDark
          : { backgroundColor: eventHexTint(accent, 0.12), borderColor: eventHexTint(accent, 0.28) },
      ]}
      accessibilityLabel={t('store.endsIn', { time: c.label })}
      testID="discount-event-countdown"
    >
      <Ionicons name="time-outline" size={compact ? 11 : 12} color={onDark ? '#FDE68A' : '#92400E'} />
      <AppText size={compact ? 10 : 11} weight="extrabold" color={onDark ? '#FEF3C7' : '#92400E'} numeric numberOfLines={1}>
        {compact ? c.label : t('store.endsIn', { time: c.label })}
      </AppText>
    </View>
  );
}

export function DiscountEventBanner({ events, onSelectEvent, activeEventFilter = false }: DiscountEventBannerProps) {
  const L = useLocalized();
  const { t } = useTranslation();
  const { getBadge, getDiscountLabel } = useDiscountEventCopy();
  const windowClass = useWindowClass();
  const appWidth = useAppWidth();
  const reduced = useReducedMotion();
  const scrollRef = useRef<ScrollView>(null);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [scrollX, setScrollX] = useState(0);
  const now = useExpiryClock(events.map((ev) => ev.endsAt));

  const liveEvents = events.filter((ev): ev is StoreDiscountEventItem => isLiveDiscountEvent(ev, now));

  if (liveEvents.length === 0) return null;

  const wideLayout = windowClass === 'expanded';
  const sidePadding = wideLayout ? 24 : 16;
  const fallbackWidth = Math.max(260, Math.min(appWidth, WEB_MAX_WIDTH) - sidePadding * 2);
  const effectiveWidth = measuredWidth > 0 ? measuredWidth : fallbackWidth;
  const gap = 12;
  const isSingle = liveEvents.length === 1;
  const cardWidth = isSingle
    ? effectiveWidth
    : wideLayout
      ? Math.max(320, Math.floor((effectiveWidth - gap) / 2))
      : Math.max(264, effectiveWidth - 28);
  const showDesktopArrows = wideLayout && liveEvents.length > 2;

  const scrollBy = (delta: number) => {
    const nextX = Math.max(0, scrollX + delta);
    setScrollX(nextX);
    scrollRef.current?.scrollTo({ x: nextX, animated: !reduced });
  };

  const renderCard = (ev: StoreDiscountEventItem) => {
    const accent = safeEventAccent(ev.accentColor);
    const imageUri = resolveMediaUrl(ev.bannerImageUrl);
    const hasImage = !!imageUri;
    const title = L(ev.titleEn, ev.titleHi) || ev.titleEn;
    const subtitle = L(ev.subtitleEn ?? undefined, ev.subtitleHi ?? undefined);
    const badge = getBadge(ev) || t('store.limitedTimeBadge');
    const discountLabel = getDiscountLabel(ev);
    const fg = hasImage ? '#FFFFFF' : '#111827';
    const subColor = hasImage ? 'rgba(255,255,255,0.88)' : '#4B5563';
    const metaColor = hasImage ? 'rgba(255,255,255,0.84)' : '#6B7280';

    return (
      <Pressable
        key={ev.id}
        onPress={() => onSelectEvent?.(ev)}
        accessibilityRole="button"
        accessibilityState={{ selected: !!activeEventFilter }}
        accessibilityLabel={[badge, discountLabel, title, subtitle, t('store.seriesCount', { count: ev.seriesCount })]
          .filter(Boolean)
          .join(', ')}
        testID={`store-discount-event-${ev.slug}`}
        style={({ pressed }) => [
          styles.card,
          isSingle ? styles.cardFull : { width: cardWidth },
          {
            backgroundColor: hasImage ? '#0F172A' : '#FFFFFF',
            borderColor: activeEventFilter ? accent : hasImage ? 'rgba(255,255,255,0.18)' : '#E5E7EB',
            borderWidth: activeEventFilter ? 2 : 1,
            opacity: pressed && onSelectEvent ? 0.92 : 1,
          },
        ]}
      >
        {hasImage ? (
          <>
            <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            <LinearGradient
              colors={['rgba(15, 23, 42, 0.90)', 'rgba(15, 23, 42, 0.72)', 'rgba(15, 23, 42, 0.44)']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </>
        ) : (
          <View style={[styles.ambientGlow, { backgroundColor: eventHexTint(accent, 0.09) }]} />
        )}

        <View style={[styles.accentStrip, { backgroundColor: accent }]} />

        <View style={styles.cardInner}>
          <View style={styles.topRow}>
            <View style={styles.badgesCluster}>
              <View
                style={[
                  styles.badgePill,
                  {
                    backgroundColor: hasImage ? 'rgba(255,255,255,0.18)' : eventHexTint(accent, 0.14),
                    borderColor: hasImage ? 'rgba(255,255,255,0.24)' : eventHexTint(accent, 0.3),
                  },
                ]}
              >
                <Ionicons name="flash" size={11} color={hasImage ? '#FCD34D' : '#92400E'} />
                <AppText size={10} weight="extrabold" color={hasImage ? '#FEF3C7' : '#92400E'} numberOfLines={1}>
                  {badge}
                </AppText>
              </View>

              {discountLabel && (
                <View
                  style={[
                    styles.discountChip,
                    { backgroundColor: hasImage ? '#FEF3C7' : '#111827' },
                  ]}
                >
                  <AppText size={11} weight="extrabold" color={hasImage ? '#92400E' : '#FFFFFF'} numeric numberOfLines={1}>
                    {discountLabel}
                  </AppText>
                </View>
              )}
            </View>

            <EventCountdownChip endsAt={ev.endsAt} onDark={hasImage} accentColor={accent} />
          </View>

          <View style={styles.textBlock}>
            <AppText size={16} weight="extrabold" color={fg} numberOfLines={2} style={{ lineHeight: 21 }}>
              {title}
            </AppText>
            {subtitle ? (
              <AppText size={13} color={subColor} numberOfLines={2} style={{ lineHeight: 18 }}>
                {subtitle}
              </AppText>
            ) : null}
          </View>

          <View style={styles.footerRow}>
            <View style={styles.metaCluster}>
              <View style={styles.metaItem}>
                <Ionicons name="layers-outline" size={13} color={metaColor} />
                <AppText size={12} weight="semibold" color={metaColor} numeric>
                  {t('store.seriesCount', { count: ev.seriesCount })}
                </AppText>
              </View>
              {!ev.stackWithCoupon && (
                <AppText size={11} weight="medium" color={hasImage ? 'rgba(253,230,138,0.92)' : '#92400E'}>
                  · {t('store.eventNonStackableShort')}
                </AppText>
              )}
            </View>

            {onSelectEvent && (
              <View style={styles.ctaRow}>
                <AppText size={12} weight="bold" color={hasImage ? '#FCD34D' : semanticColor.actionText}>
                  {t('store.shopEvent')}
                </AppText>
                <Ionicons name="arrow-forward" size={14} color={hasImage ? '#FCD34D' : semanticColor.actionText} />
              </View>
            )}
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <PetAnchor id="store.events" route="/store" label={t('store.limitedTimeOffers')}>
      <View
        style={styles.section}
        testID="store-discount-events"
        onLayout={(e) => {
          const w = Math.floor(e.nativeEvent.layout.width);
          if (w > 0 && Math.abs(w - measuredWidth) > 2) setMeasuredWidth(w);
        }}
      >
        <View style={styles.sectionHeader}>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerIcon}>
              <Ionicons name="pricetag" size={14} color="#92400E" />
            </View>
            <AppText variant="section" accessibilityRole="header">
              {t('store.limitedTimeOffers')}
            </AppText>
          </View>

          {showDesktopArrows && (
            <View style={styles.arrowsRow}>
              <Pressable
                onPress={() => scrollBy(-(cardWidth + gap))}
                accessibilityRole="button"
                accessibilityLabel={t('store.prevOffer')}
                style={styles.arrowBtn}
              >
                <Ionicons name="chevron-back" size={16} color="#374151" />
              </Pressable>
              <Pressable
                onPress={() => scrollBy(cardWidth + gap)}
                accessibilityRole="button"
                accessibilityLabel={t('store.nextOffer')}
                style={styles.arrowBtn}
              >
                <Ionicons name="chevron-forward" size={16} color="#374151" />
              </Pressable>
            </View>
          )}
        </View>

        {isSingle ? (
          renderCard(liveEvents[0])
        ) : (
          <ScrollView
            ref={scrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={cardWidth + gap}
            snapToAlignment="start"
            contentContainerStyle={{ gap }}
            onScroll={(e) => setScrollX(e.nativeEvent.contentOffset.x)}
            scrollEventThrottle={16}
            testID="store-discount-events-track"
          >
            {liveEvents.map(renderCard)}
          </ScrollView>
        )}
      </View>
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  headerIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  arrowBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    position: 'relative',
    minHeight: 122,
  },
  cardFull: {
    width: '100%',
  },
  ambientGlow: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    right: -36,
    top: -42,
  },
  accentStrip: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 5,
    zIndex: 2,
  },
  cardInner: {
    paddingLeft: 18,
    paddingRight: 14,
    paddingVertical: 13,
    gap: 8,
    flex: 1,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  badgesCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  discountChip: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  countdownChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  countdownChipCompact: {
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  countdownChipDark: {
    backgroundColor: 'rgba(15, 23, 42, 0.84)',
    borderColor: 'rgba(253, 230, 138, 0.45)',
  },
  textBlock: {
    gap: 3,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 2,
  },
  metaCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
