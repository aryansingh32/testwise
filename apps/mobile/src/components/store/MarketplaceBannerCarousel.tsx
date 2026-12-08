import { Ionicons } from '@expo/vector-icons';
import type { BannerDto } from '@testwise/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { trackTelemetryFunnel } from '../../lib/telemetry';
import { PetAnchor } from '../../pet/anchors';
import { palette, radius } from '../../theme/tokens';
import { useReducedMotion } from '../Motion';
import { AppText } from '../ui';
import { getWebScrollNode, nativeHorizontalScrollTo } from './scrollUtils';

interface MarketplaceBannerCarouselProps {
  items: BannerDto[];
  containerWidth: number;
  wideLayout: boolean;
}

function safeHex(hex?: string | null): string {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#FFFBEB';
}

function isDarkColor(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.38;
}

function openBannerTarget(b: BannerDto) {
  if (!b.linkTarget || b.linkType === 'NONE') return;
  trackTelemetryFunnel('series_purchase', 'banner_click', '/store', {
    bannerId: b.id,
    linkType: b.linkType,
    linkTarget: b.linkTarget,
  });
  if (b.linkType === 'SERIES') router.push(`/series/${b.linkTarget}`);
  else if (b.linkType === 'TOURNAMENT') router.push(`/tournament/${b.linkTarget}`);
  else if (b.linkType === 'EXAM') router.push(`/store?examId=${encodeURIComponent(b.linkTarget)}`);
  else if (b.linkType === 'URL') {
    if (b.linkTarget.startsWith('/')) router.push(b.linkTarget as never);
    else void Linking.openURL(b.linkTarget);
  }
}

export function MarketplaceBannerCarousel({ items, containerWidth, wideLayout }: MarketplaceBannerCarouselProps) {
  const L = useLocalized();
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const scrollRef = useRef<ScrollView>(null);
  const programmaticRef = useRef(false);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [page, setPage] = useState(0);
  const [measuredWidth, setMeasuredWidth] = useState(0);

  const banners = useMemo(() => items.filter((b) => b.active), [items]);

  const effectiveWidth = Math.max(240, measuredWidth > 0 ? measuredWidth : containerWidth);
  const gap = 12;
  const hasMultiple = banners.length > 1;
  const slideWidth =
    wideLayout && hasMultiple
      ? Math.max(320, Math.floor((effectiveWidth - gap) * 0.68))
      : effectiveWidth;

  const step = slideWidth + gap;
  const totalPages = banners.length;
  const totalContentWidth = totalPages * slideWidth + Math.max(0, totalPages - 1) * gap;
  const fallbackMaxOffset = Math.max(0, totalContentWidth - effectiveWidth);
  const current = totalPages > 0 ? Math.max(0, Math.min(page, totalPages - 1)) : 0;

  const targetOffsetFor = useCallback(
    (idx: number, liveMaxOffset: number) => {
      if (totalPages <= 1) return 0;
      const clampedIdx = Math.max(0, Math.min(totalPages - 1, idx));
      if (liveMaxOffset <= 0) return clampedIdx * step;
      if (clampedIdx >= totalPages - 1) return liveMaxOffset;
      return Math.min(liveMaxOffset, clampedIdx * step);
    },
    [totalPages, step],
  );

  const resolvePageFromOffset = useCallback(
    (offsetX: number, liveMaxOffset: number) => {
      if (totalPages <= 1) return 0;
      if (liveMaxOffset > 0 && offsetX >= liveMaxOffset - 8) return totalPages - 1;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < totalPages; i++) {
        const dist = Math.abs(offsetX - targetOffsetFor(i, liveMaxOffset));
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    },
    [totalPages, targetOffsetFor],
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || totalPages <= 1) return;
    const track = getWebScrollNode(scrollRef.current);
    if (!track) return;
    const supportsScrollEnd = 'onscrollend' in track;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const settle = () => {
      programmaticRef.current = false;
      track.style.scrollSnapType = '';
      const liveMax = Math.max(0, track.scrollWidth - track.clientWidth);
      setPage(resolvePageFromOffset(track.scrollLeft, liveMax));
    };

    const onWebScroll = () => {
      if (!supportsScrollEnd || programmaticRef.current) {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle, programmaticRef.current ? 420 : 140);
      }
      if (!programmaticRef.current) {
        const liveMax = Math.max(0, track.scrollWidth - track.clientWidth);
        setPage(resolvePageFromOffset(track.scrollLeft, liveMax));
      }
    };

    track.addEventListener('scroll', onWebScroll, { passive: true });
    track.addEventListener('scrollend', settle);
    return () => {
      clearTimeout(settleTimer);
      clearTimeout(programmaticTimerRef.current);
      track.removeEventListener('scroll', onWebScroll);
      track.removeEventListener('scrollend', settle);
      track.style.scrollSnapType = '';
    };
  }, [totalPages, resolvePageFromOffset]);

  const prevStepRef = useRef({ step, totalPages, effectiveWidth });
  useEffect(() => {
    const prev = prevStepRef.current;
    prevStepRef.current = { step, totalPages, effectiveWidth };
    if (
      totalPages > 1 &&
      (prev.step !== step || prev.totalPages !== totalPages || prev.effectiveWidth !== effectiveWidth)
    ) {
      const node = getWebScrollNode(scrollRef.current);
      const liveMax = node ? Math.max(0, node.scrollWidth - node.clientWidth) : fallbackMaxOffset;
      const offset = targetOffsetFor(current, liveMax);
      if (node) nativeHorizontalScrollTo(node, offset, 'auto');
      else scrollRef.current?.scrollTo({ x: offset, y: 0, animated: false });
    }
  }, [step, totalPages, effectiveWidth, current, fallbackMaxOffset, targetOffsetFor]);

  if (banners.length === 0) return null;

  const goTo = (nextIdx: number) => {
    if (totalPages <= 1) return;
    const clamped = Math.max(0, Math.min(totalPages - 1, nextIdx));
    setPage(clamped);
    const track = getWebScrollNode(scrollRef.current);
    if (track && Platform.OS === 'web') {
      const liveMax = Math.max(0, track.scrollWidth - track.clientWidth);
      const targetX = targetOffsetFor(clamped, liveMax);
      programmaticRef.current = true;
      clearTimeout(programmaticTimerRef.current);
      track.style.scrollSnapType = 'none';
      nativeHorizontalScrollTo(track, targetX, reduced ? 'auto' : 'smooth');
      programmaticTimerRef.current = setTimeout(() => {
        programmaticRef.current = false;
        track.style.scrollSnapType = '';
      }, reduced ? 40 : 440);
      return;
    }
    scrollRef.current?.scrollTo({
      x: targetOffsetFor(clamped, fallbackMaxOffset),
      animated: !reduced,
    });
  };

  return (
    <PetAnchor id="store.carousel" route="/store">
      <View
        style={styles.section}
        testID="store-promo-carousel"
        accessibilityRole="none"
        aria-label={t('home.heroCarousel')}
        onLayout={(e) => {
          const w = Math.floor(e.nativeEvent.layout.width);
          if (w > 0 && Math.abs(w - measuredWidth) > 2) setMeasuredWidth(w);
        }}
      >
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={!wideLayout ? step : undefined}
          snapToAlignment="start"
          contentContainerStyle={{ gap }}
          testID="store-banner-track"
          onScroll={(e) => {
            if (Platform.OS === 'web' || programmaticRef.current) return;
            const x = e.nativeEvent.contentOffset.x;
            setPage(resolvePageFromOffset(x, fallbackMaxOffset));
          }}
          onMomentumScrollEnd={(e) => {
            programmaticRef.current = false;
            const x = e.nativeEvent.contentOffset.x;
            setPage(resolvePageFromOffset(x, fallbackMaxOffset));
          }}
          scrollEventThrottle={16}
        >
          {banners.map((b, idx) => {
            const bg = safeHex(b.color);
            const img = resolveMediaUrl(b.imageUrl);
            const dark = !!img || isDarkColor(bg);
            const fg = dark ? '#FFFFFF' : '#111827';
            const subColor = dark ? 'rgba(255,255,255,0.88)' : '#4B5563';
            const tag = L(b.tagEn ?? undefined, b.tagHi ?? undefined);
            const title = L(b.titleEn, b.titleHi) || b.titleEn;
            const subtitle = L(b.subtitleEn ?? undefined, b.subtitleHi ?? undefined);
            const cta = L(b.ctaEn ?? undefined, b.ctaHi ?? undefined) || t('store.explore');

            return (
              <Pressable
                key={b.id}
                onPress={() => openBannerTarget(b)}
                accessibilityRole="button"
                accessibilityLabel={`${title}${subtitle ? `, ${subtitle}` : ''} (${t('store.promoSlideLabel', { index: idx + 1, total: banners.length })})`}
                testID="store-banner-slide"
                style={[
                  styles.slide,
                  {
                    width: slideWidth,
                    backgroundColor: bg,
                    borderColor: dark
                      ? 'rgba(255,255,255,0.16)'
                      : bg.toUpperCase() === '#FFFBEB'
                        ? '#FDE68A'
                        : '#E5E7EB',
                  },
                ]}
              >
                {img ? (
                  <>
                    <Image source={{ uri: img }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    <LinearGradient
                      colors={['rgba(15, 23, 42, 0.88)', 'rgba(15, 23, 42, 0.56)', 'rgba(15, 23, 42, 0.24)']}
                      start={{ x: 0, y: 0.5 }}
                      end={{ x: 1, y: 0.5 }}
                      style={StyleSheet.absoluteFill}
                    />
                  </>
                ) : (
                  <View style={[styles.slideGlyph, { backgroundColor: dark ? 'rgba(255,255,255,0.14)' : '#FEF3C7' }]}>
                    <Ionicons name="sparkles-outline" size={24} color={dark ? '#FCD34D' : palette.amberDark} />
                  </View>
                )}

                <View style={styles.slideBody}>
                  {tag ? (
                    <View
                      style={[
                        styles.tagPill,
                        { backgroundColor: dark ? 'rgba(255,255,255,0.18)' : '#FEF3C7' },
                      ]}
                    >
                      <AppText size={10} weight="extrabold" color={dark ? '#FCD34D' : '#92400E'} numberOfLines={1}>
                        {tag}
                      </AppText>
                    </View>
                  ) : null}

                  <AppText size={16} weight="extrabold" color={fg} numberOfLines={2} style={{ lineHeight: 21 }}>
                    {title}
                  </AppText>

                  {subtitle ? (
                    <AppText size={13} color={subColor} numberOfLines={2} style={{ lineHeight: 18 }}>
                      {subtitle}
                    </AppText>
                  ) : null}

                  <View style={styles.ctaWrap}>
                    <AppText size={13} weight="bold" color={dark ? '#FCD34D' : '#92400E'}>
                      {cta}
                    </AppText>
                    <Ionicons name="arrow-forward" size={14} color={dark ? '#FCD34D' : '#92400E'} />
                  </View>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {totalPages > 1 && (
          <View style={styles.controlsRow}>
            <Pressable
              onPress={() => goTo(current - 1)}
              disabled={current <= 0}
              accessibilityRole="button"
              accessibilityLabel={t('store.prevOffer')}
              accessibilityState={{ disabled: current <= 0 }}
              testID="store-banner-prev"
              hitSlop={4}
              style={({ pressed }) => [
                styles.navBtn,
                current <= 0 && styles.navBtnDisabled,
                pressed && current > 0 && styles.navBtnPressed,
              ]}
            >
              <Ionicons name="chevron-back" size={18} color={current <= 0 ? '#9CA3AF' : '#111827'} />
            </Pressable>

            <View style={styles.dotsRow}>
              {Array.from({ length: totalPages }).map((_, i) => {
                const active = i === current;
                return (
                  <Pressable
                    key={`dot-${i}`}
                    onPress={() => goTo(i)}
                    accessibilityRole="button"
                    accessibilityLabel={t('store.promoSlideLabel', { index: i + 1, total: totalPages })}
                    accessibilityState={{ selected: active }}
                    aria-pressed={active}
                    testID={`store-banner-dot-${i}`}
                    hitSlop={4}
                    style={styles.dotBtn}
                  >
                    <View style={[styles.dotPill, active && styles.dotPillActive]} />
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => goTo(current + 1)}
              disabled={current >= totalPages - 1}
              accessibilityRole="button"
              accessibilityLabel={t('store.nextOffer')}
              accessibilityState={{ disabled: current >= totalPages - 1 }}
              testID="store-banner-next"
              hitSlop={4}
              style={({ pressed }) => [
                styles.navBtn,
                current >= totalPages - 1 && styles.navBtnDisabled,
                pressed && current < totalPages - 1 && styles.navBtnPressed,
              ]}
            >
              <Ionicons name="chevron-forward" size={18} color={current >= totalPages - 1 ? '#9CA3AF' : '#111827'} />
            </Pressable>

            <View accessibilityLiveRegion="polite" aria-live="polite" style={styles.srOnly}>
              <AppText>{t('store.promoSlideLabel', { index: current + 1, total: totalPages })}</AppText>
            </View>
          </View>
        )}
      </View>
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  slide: {
    minHeight: 118,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    overflow: 'hidden',
  },
  slideGlyph: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slideBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  tagPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  ctaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtnDisabled: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
    opacity: 0.55,
  },
  navBtnPressed: {
    backgroundColor: '#FFFBEB',
    borderColor: '#F59E0B',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  dotBtn: {
    minWidth: 28,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  dotPill: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#9CA3AF',
  },
  dotPillActive: {
    width: 22,
    backgroundColor: palette.amber,
    borderWidth: 1,
    borderColor: '#B45309',
  },
  srOnly: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    opacity: 0.001,
  },
});
