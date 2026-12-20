import { Ionicons } from '@expo/vector-icons';
import type { BannerDto, EventAdDto } from '@testwise/shared';
import { router, useIsFocused } from 'expo-router';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppState,
  Dimensions,
  FlatList,
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { resolveMediaUrl } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { storage } from '../../lib/storage';
import { PetAnchor } from '../../pet/anchors';
import { obsidian, radius, semanticColor } from '../../theme/tokens';
import { useReducedMotion } from '../Motion';
import { AppText } from '../ui';

const PROMO_PLAYBACK_KEY = 'home_banner_playback';
const PROMO_INTERVAL_MS = 6500;

interface HomePromoCarouselProps {
  heroCarousel?: BannerDto[];
  eventAds?: EventAdDto[];
  banners: BannerDto[];
  receivedAt: number;
  width: number;
  edgePadding?: number;
}

/**
 * Consolidated slimmer Promo Carousel merging HERO_CAROUSEL, active EVENT_ADs, and HOME_CAROUSEL
 * with title/target deduplication and reduced-motion-safe playback controls.
 */
export const HomePromoCarousel = memo(function HomePromoCarousel({
  heroCarousel,
  eventAds,
  banners,
  receivedAt,
  width,
  edgePadding = 20,
}: HomePromoCarouselProps) {
  const L = useLocalized();
  const { t } = useTranslation();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const region = useRef<View>(null);
  const listRef = useRef<FlatList<BannerDto>>(null);

  const [now, setNow] = useState(Date.now);
  const [playback, setPlayback] = useState<'loading' | 'playing' | 'paused'>('loading');
  const [focusHold, setFocusHold] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(Platform.OS !== 'web' || typeof IntersectionObserver === 'undefined');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [dragging, setDragging] = useState(false);
  const [viewport, setViewport] = useState(0);
  const [page, setPage] = useState(0);

  const activeEvents = useMemo(
    () => (eventAds ?? []).filter((ad) => ad.active !== false && receivedAt + ad.activeForMs > now),
    [eventAds, now, receivedAt],
  );

  const nextExpiry = useMemo(
    () => activeEvents.reduce((earliest, ad) => Math.min(earliest, receivedAt + ad.activeForMs), Infinity),
    [activeEvents, receivedAt],
  );

  useEffect(() => {
    if (nextExpiry === Infinity) return;
    const delay = Math.max(0, Math.min(nextExpiry - Date.now(), 2_147_483_647));
    const timeout = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timeout);
  }, [nextExpiry]);

  const items = useMemo<BannerDto[]>(() => {
    const merged = [
      ...activeEvents,
      ...(heroCarousel ?? []).filter((b) => b.active !== false),
      ...banners.filter((b) => b.active !== false),
    ];
    const seen = new Set<string>();
    const deduped: BannerDto[] = [];
    for (const item of merged) {
      const key = `${item.titleEn.trim().toLowerCase()}|${item.linkType}|${(item.linkTarget ?? '').trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }
    return deduped;
  }, [activeEvents, banners, heroCarousel]);

  const viewportWidth = viewport || width;
  const cardW = Math.max(240, Math.min(viewportWidth, 760) - edgePadding * 2);
  const step = cardW + 12;
  const currentPage = items.length > 0 ? Math.min(page, items.length - 1) : 0;
  const hasSlides = items.length > 1;
  const canRotate = !reduced;
  const playing = playback === 'playing' && !focusHold;

  useEffect(() => {
    let active = true;
    void storage.get(PROMO_PLAYBACK_KEY).then((saved) => {
      if (active) setPlayback(saved === 'paused' ? 'paused' : 'playing');
    });
    const state = AppState.addEventListener('change', (value) => setForeground(value === 'active'));
    return () => {
      active = false;
      state?.remove();
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || !hasSlides) return;
    const track = listRef.current?.getNativeScrollRef() as unknown as HTMLElement | null | undefined;
    if (!track) return;
    const supportsScrollEnd = 'onscrollend' in track;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      setPage(Math.max(0, Math.min(items.length - 1, Math.round(track.scrollLeft / step))));
      setDragging(false);
    };
    const scrolling = () => {
      setDragging(true);
      if (!supportsScrollEnd) {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle, 160);
      }
    };
    track.addEventListener('scroll', scrolling, { passive: true });
    track.addEventListener('scrollend', settle);
    return () => {
      clearTimeout(settleTimer);
      track.removeEventListener('scroll', scrolling);
      track.removeEventListener('scrollend', settle);
    };
  }, [hasSlides, items.length, step]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const element = region.current as unknown as HTMLElement | null;
    if (!element) return;
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') setHovered(true);
    };
    const leave = () => setHovered(false);
    const focus = (event: FocusEvent) => {
      if ((event.target as Element | null)?.matches(':focus-visible')) setFocusHold(true);
    };
    element.addEventListener('pointerenter', enter);
    element.addEventListener('pointerleave', leave);
    element.addEventListener('focusin', focus);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            ([entry]) => setInView(entry.isIntersecting && entry.intersectionRatio >= 0.25),
            { threshold: 0.25 },
          );
    if (observer) observer.observe(element);
    return () => {
      observer?.disconnect();
      element.removeEventListener('pointerenter', enter);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('focusin', focus);
    };
  }, []);

  useEffect(() => {
    if (!hasSlides || !playing || !canRotate || !focused || !foreground || !inView || hovered || dragging) return;
    let active = true;
    const advance = () => {
      const next = (currentPage + 1) % items.length;
      listRef.current?.scrollToOffset({ offset: next * step, animated: next > currentPage });
      setPage(next);
    };
    const timer = setInterval(() => {
      if (Platform.OS === 'web') advance();
      else {
        region.current?.measureInWindow((_x, y, _width, height) => {
          const visibleHeight = Math.min(y + height, Dimensions.get('window').height) - Math.max(y, 0);
          if (active && height > 0 && visibleHeight >= height / 4) advance();
        });
      }
    }, PROMO_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hasSlides, playing, canRotate, focused, foreground, inView, hovered, dragging, currentPage, items.length, step]);

  if (!items.length) return null;

  const togglePlayback = () => {
    const next = playing ? 'paused' : 'playing';
    setFocusHold(false);
    setPlayback(next);
    void storage.set(PROMO_PLAYBACK_KEY, next);
  };

  const goTo = (next: number) => {
    setPage(next);
    listRef.current?.scrollToOffset({ offset: next * step, animated: !reduced && Math.abs(next - currentPage) === 1 });
  };

  const open = (b: BannerDto) => {
    if (b.linkType === 'TOURNAMENT' && b.linkTarget) router.push({ pathname: '/tournament/[slug]', params: { slug: b.linkTarget } });
    else if (b.linkType === 'SERIES' && b.linkTarget) router.push({ pathname: '/series/[slug]', params: { slug: b.linkTarget } });
    else if (b.linkType === 'URL' && b.linkTarget) void Linking.openURL(b.linkTarget);
    else if (b.linkType === 'EXAM' && b.linkTarget) router.push({ pathname: '/exams/[slug]', params: { slug: b.linkTarget } } as never);
    else if (b.linkType === 'EXAM') router.push('/arena');
  };

  const innerRegion = (
    <View
      ref={region}
      testID="home-banners"
      role="region"
      aria-label={t('home.promoLabel')}
      onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
    >
          <View style={[styles.topRow, { paddingHorizontal: edgePadding }]}>
            <AppText variant="section" size={16} style={{ flexShrink: 1 }} numberOfLines={1}>
              {t('home.promoLabel')}
            </AppText>
            {hasSlides && (
              <PetAnchor id="home.hero_controls" route="/home" funnel="discover">
                <View style={styles.controls}>
                {canRotate && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t(playing ? 'home.pauseBanners' : 'home.playBanners')}
                    disabled={playback === 'loading'}
                    onPress={togglePlayback}
                    hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
                    style={styles.controlBtn}
                  >
                    <View style={styles.playbackPill}>
                      <Ionicons name={playing ? 'pause' : 'play'} size={11} color={semanticColor.actionText} />
                    </View>
                  </Pressable>
                )}
                <View style={[styles.dots, canRotate && styles.dotsDivider]}>
                  {items.map((banner, i) => {
                    const active = i === currentPage;
                    return (
                      <Pressable
                        key={banner.id}
                        accessibilityRole="button"
                        accessibilityLabel={t('home.showBanner', { title: L(banner.titleEn, banner.titleHi) })}
                        aria-pressed={active}
                        accessibilityState={{ selected: active }}
                        onPress={() => goTo(i)}
                        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                        style={styles.dotHit}
                      >
                        <View style={[styles.dot, active && styles.dotActive]} />
                      </Pressable>
                    );
                  })}
                </View>
                </View>
              </PetAnchor>
            )}
          </View>

          <FlatList
            ref={listRef}
            testID="home-banner-track"
            horizontal
            data={items}
            keyExtractor={(b) => b.id}
            showsHorizontalScrollIndicator={false}
            snapToInterval={step}
            snapToAlignment="start"
            decelerationRate="fast"
            onScrollBeginDrag={Platform.OS === 'web' ? undefined : () => setDragging(true)}
            onScrollEndDrag={
              Platform.OS === 'web'
                ? undefined
                : (event) => {
                    setPage(Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / step))));
                    setDragging(false);
                  }
            }
            onMomentumScrollBegin={Platform.OS === 'web' ? undefined : () => setDragging(true)}
            onMomentumScrollEnd={
              Platform.OS === 'web'
                ? undefined
                : (event) => {
                    setPage(Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / step))));
                    setDragging(false);
                  }
            }
            contentContainerStyle={{
              paddingLeft: edgePadding,
              paddingRight: Math.max(edgePadding, viewportWidth - cardW - edgePadding),
              gap: 12,
            }}
            renderItem={({ item: b }) => {
              const style = [styles.banner, { width: cardW, backgroundColor: b.color || obsidian.bg }];
              const actionable = b.linkType === 'EXAM' || (b.linkType !== 'NONE' && !!b.linkTarget);
              const content = (
                <>
                  {b.imageUrl ? (
                    <>
                      <Image source={{ uri: resolveMediaUrl(b.imageUrl) ?? b.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15,23,42,0.52)' }]} />
                    </>
                  ) : (
                    <View style={styles.bannerCircle} />
                  )}

                  <View style={styles.bannerBody}>
                    <View style={styles.bannerTextCol}>
                      {b.tagEn && (
                        <View style={styles.bannerTag}>
                          <AppText weight="bold" size={10.5} color="#FFFFFF" style={{ textTransform: 'uppercase', letterSpacing: 0.4 }}>
                            {L(b.tagEn, b.tagHi)}
                          </AppText>
                        </View>
                      )}
                      <AppText weight="extrabold" size={16.5} color="#FFFFFF" numberOfLines={2}>
                        {L(b.titleEn, b.titleHi)}
                      </AppText>
                      {b.subtitleEn && (
                        <AppText size={12.5} color="rgba(255,255,255,0.9)" numberOfLines={2}>
                          {L(b.subtitleEn, b.subtitleHi)}
                        </AppText>
                      )}
                    </View>
                    {b.ctaEn && (
                      <View style={styles.bannerCta}>
                        <AppText weight="bold" size={12} color={obsidian.bg} numberOfLines={1}>
                          {L(b.ctaEn, b.ctaHi)}
                        </AppText>
                        <Ionicons name="arrow-forward" size={12} color={obsidian.bg} />
                      </View>
                    )}
                  </View>
                </>
              );

              return actionable ? (
                <Pressable
                  testID="home-banner-slide"
                  onPress={() => open(b)}
                  style={({ pressed }) => [...style, pressed && { opacity: 0.92 }]}
                  accessibilityRole="button"
                  accessibilityLabel={L(b.titleEn, b.titleHi) ?? undefined}
                >
                  {content}
                </Pressable>
              ) : (
                <View testID="home-banner-slide" style={style}>
                  {content}
                </View>
              );
            }}
          />
        </View>
  );

  return (
    <PetAnchor id="home.banners" route="/home" style={{ marginTop: edgePadding > 0 ? 18 : 6 }}>
      <PetAnchor id="home.hero_carousel" route="/home">
        {activeEvents.length > 0 ? (
          <PetAnchor id="home.event_ads" route="/home">
            {innerRegion}
          </PetAnchor>
        ) : (
          innerRegion
        )}
      </PetAnchor>
    </PetAnchor>
  );
});

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 10,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    paddingHorizontal: 4,
    backgroundColor: '#F5F6F8',
    borderWidth: 1,
    borderColor: '#E8EBF0',
  },
  controlBtn: {
    minWidth: 28,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotHit: {
    minWidth: 16,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  playbackPill: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF0D2',
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  dotsDivider: {
    borderLeftWidth: 1,
    borderLeftColor: '#E0E5EC',
    paddingLeft: 4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#798497',
  },
  dotActive: {
    width: 14,
    backgroundColor: semanticColor.focus,
  },
  banner: {
    minHeight: 112,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  bannerCircle: {
    position: 'absolute',
    right: -28,
    top: -36,
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  bannerBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  bannerTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  bannerTag: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  bannerCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    flexShrink: 0,
  },
});
