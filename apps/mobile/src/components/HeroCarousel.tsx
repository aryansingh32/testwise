import { Ionicons } from '@expo/vector-icons';
import type { BannerDto } from '@testwise/shared';
import { ResizeMode, Video } from 'expo-av';
import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Dimensions, FlatList, Image, Linking, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from '../components/Motion';
import { AppText } from '../components/ui';
import { resolveMediaUrl } from '../lib/api';
import { useLocalized } from '../lib/format';
import { storage } from '../lib/storage';
import { PetAnchor } from '../pet/anchors';
import { palette, radius } from '../theme/tokens';

const HERO_CAROUSEL_PLAYBACK_KEY = 'home_hero_carousel_playback';
const HERO_CAROUSEL_INTERVAL_MS = 7000;

interface HeroCarouselProps {
  items: BannerDto[];
  width: number;
  edgePadding?: number;
  containerStyle?: StyleProp<ViewStyle>;
}

function isLightHex(hex: string | null | undefined): boolean {
  if (!hex || !hex.startsWith('#')) return false;
  const clean = hex.slice(1);
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  if (![r, g, b].every(Number.isFinite)) return false;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.34;
}

/**
 * Hero Carousel - Full-width carousel for featured hero banners.
 * Supports images, scoped per-slide videos, and guarded countdown/progress overlays.
 */
export function HeroCarousel({ items, width, edgePadding = 20, containerStyle }: HeroCarouselProps) {
  const L = useLocalized();
  const { t } = useTranslation();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const region = useRef<View>(null);
  const listRef = useRef<FlatList<BannerDto>>(null);
  const videoRefs = useRef<Record<string, Video | null>>({});
  const [playback, setPlayback] = useState<'loading' | 'playing' | 'paused'>('loading');
  const [focusHold, setFocusHold] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(Platform.OS !== 'web' || typeof IntersectionObserver === 'undefined');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [dragging, setDragging] = useState(false);
  const [viewport, setViewport] = useState(0);
  const [page, setPage] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState<string | null>(null);

  const heroItems = useMemo(
    () => items.filter((b) => b.placement === 'HERO_CAROUSEL' && b.active),
    [items],
  );

  const viewportWidth = viewport || width;
  const cardW = Math.max(240, viewportWidth - edgePadding * 2);
  const step = cardW + 14;
  const currentPage = heroItems.length > 0 ? Math.max(0, Math.min(page, heroItems.length - 1)) : 0;
  const hasSlides = heroItems.length > 1;
  const canRotate = !reduced;
  const playing = playback === 'playing' && !focusHold;

  const pauseAllVideoRefs = useCallback(async (exceptId?: string) => {
    await Promise.all(
      Object.entries(videoRefs.current).map(([id, ref]) =>
        id !== exceptId && ref ? ref.pauseAsync?.().catch(() => undefined) : Promise.resolve(),
      ),
    );
  }, []);

  useEffect(() => {
    let active = true;
    void storage.get(HERO_CAROUSEL_PLAYBACK_KEY).then((saved) => {
      if (active) setPlayback(saved === 'paused' ? 'paused' : 'playing');
    });
    const state = AppState.addEventListener('change', (value) => {
      const nextForeground = value === 'active';
      setForeground(nextForeground);
      if (!nextForeground) setVideoPlaying(null);
    });
    return () => {
      active = false;
      state?.remove();
    };
  }, []);

  // Pause video when leaving screen, app backgrounds, or slide changes away from active video.
  const activeVideoId = focused && foreground && videoPlaying && heroItems[currentPage]?.id === videoPlaying
    ? videoPlaying
    : null;

  useEffect(() => {
    const activeSlideId = heroItems[currentPage]?.id;
    const shouldPauseAll = !focused || !foreground || (videoPlaying !== null && activeSlideId !== videoPlaying);
    if (!shouldPauseAll) return;
    let active = true;
    void pauseAllVideoRefs().then(() => {
      if (active) setVideoPlaying((current) => (current ? null : current));
    });
    return () => {
      active = false;
    };
  }, [focused, foreground, currentPage, heroItems, videoPlaying, pauseAllVideoRefs]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !hasSlides) return;
    const track = listRef.current?.getNativeScrollRef() as unknown as HTMLElement | null | undefined;
    if (!track) return;
    const supportsScrollEnd = 'onscrollend' in track;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      setPage(Math.max(0, Math.min(heroItems.length - 1, Math.round(track.scrollLeft / step))));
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
  }, [hasSlides, heroItems.length, step]);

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
            ([entry]) => {
              setInView(entry.isIntersecting && entry.intersectionRatio >= 0.25);
            },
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

  const previousGeometry = useRef({ step, count: heroItems.length });
  useEffect(() => {
    const previous = previousGeometry.current;
    previousGeometry.current = { step, count: heroItems.length };
    if (previous.step !== step || previous.count !== heroItems.length) {
      listRef.current?.scrollToOffset({ offset: currentPage * step, animated: false });
    }
  }, [step, heroItems.length, currentPage]);

  useEffect(() => {
    if (!hasSlides || !playing || !canRotate || !focused || !foreground || !inView || hovered || dragging || videoPlaying) {
      return;
    }
    let active = true;
    const advance = () => {
      const next = (currentPage + 1) % heroItems.length;
      listRef.current?.scrollToOffset({ offset: next * step, animated: next > currentPage });
      setPage(next);
    };
    const timer = setInterval(() => {
      if (Platform.OS === 'web') advance();
      else
        region.current?.measureInWindow((_x, y, _w, h) => {
          const visibleHeight = Math.min(y + h, Dimensions.get('window').height) - Math.max(y, 0);
          if (active && h > 0 && visibleHeight >= h / 4) advance();
        });
    }, HERO_CAROUSEL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hasSlides, playing, canRotate, focused, foreground, inView, hovered, dragging, videoPlaying, currentPage, heroItems.length, step]);

  const togglePlayback = () => {
    const next = playing ? 'paused' : 'playing';
    setFocusHold(false);
    setPlayback(next);
    void storage.set(HERO_CAROUSEL_PLAYBACK_KEY, next);
  };

  const goTo = (next: number) => {
    setPage(next);
    listRef.current?.scrollToOffset({ offset: next * step, animated: !reduced && Math.abs(next - currentPage) === 1 });
  };

  const open = (b: BannerDto) => {
    if (b.linkType === 'TOURNAMENT' && b.linkTarget) {
      router.push({ pathname: '/tournament/[slug]', params: { slug: b.linkTarget } });
    } else if (b.linkType === 'SERIES' && b.linkTarget) {
      router.push({ pathname: '/series/[slug]', params: { slug: b.linkTarget } });
    } else if (b.linkType === 'URL' && b.linkTarget) {
      void Linking.openURL(b.linkTarget);
    } else if (b.linkType === 'EXAM') {
      router.push(
        b.linkTarget
          ? ({ pathname: '/exams/[slug]', params: { slug: b.linkTarget } } as never)
          : '/arena',
      );
    }
  };

  const handleVideoPlay = async (bannerId: string) => {
    await pauseAllVideoRefs(bannerId);
    setVideoPlaying(bannerId);
    const ref = videoRefs.current[bannerId];
    if (!ref) return;
    try {
      const status = await ref.getStatusAsync?.();
      if (status?.isLoaded && status.didJustFinish) {
        await ref.setPositionAsync?.(0);
      }
      await ref.playAsync?.();
    } catch {
      // Ignore transient playback failure
    }
  };

  const handleVideoPause = async (bannerId: string) => {
    const ref = videoRefs.current[bannerId];
    await ref?.pauseAsync?.().catch(() => undefined);
    setVideoPlaying((cur) => (cur === bannerId ? null : cur));
  };

  if (!heroItems.length) return null;

  const minSlideHeight = viewportWidth >= 768 ? 224 : 196;

  return (
    <PetAnchor id="home.hero_carousel" route="/home" style={containerStyle}>
      <View
        ref={region}
        testID="home-hero-carousel"
        role="region"
        aria-label={t('home.heroCarousel')}
        onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
      >
        {hasSlides && (
          <View style={[styles.heroControlsWrap, { marginLeft: edgePadding, width: cardW }]}>
            <PetAnchor id="home.hero_controls" route="/home" label={t('home.heroCarousel')}>
              <View style={styles.heroControls}>
              {canRotate && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(playing ? 'home.pauseHeroCarousel' : 'home.playHeroCarousel')}
                  disabled={playback === 'loading'}
                  onPress={togglePlayback}
                  hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
                  style={styles.heroControl}
                >
                  {({ pressed }) => (
                    <View style={[styles.heroPlayback, pressed && styles.heroPlaybackFeedback]}>
                      <Ionicons name={playing ? 'pause' : 'play'} size={15} color="#FFFFFF" />
                    </View>
                  )}
                </Pressable>
              )}
              <View style={[styles.heroDots, canRotate && styles.heroDotsDivider]}>
                {heroItems.map((banner, i) => {
                  const active = i === currentPage;
                  return (
                    <Pressable
                      key={banner.id}
                      accessibilityRole="button"
                      accessibilityLabel={t('home.showHeroBanner', { title: L(banner.titleEn, banner.titleHi) })}
                      aria-pressed={active}
                      accessibilityState={{ selected: active }}
                      onPress={() => goTo(i)}
                      hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
                      style={styles.heroControl}
                    >
                      {({ pressed }) => (
                        <View style={[styles.heroDot, pressed && styles.heroDotFeedback, active && styles.heroDotActive]} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
            </PetAnchor>
          </View>
        )}
        <FlatList
          ref={listRef}
          testID="home-hero-carousel-track"
          horizontal
          data={heroItems}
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
                  setPage(Math.max(0, Math.min(heroItems.length - 1, Math.round(event.nativeEvent.contentOffset.x / step))));
                  setDragging(false);
                }
          }
          onMomentumScrollBegin={Platform.OS === 'web' ? undefined : () => setDragging(true)}
          onMomentumScrollEnd={
            Platform.OS === 'web'
              ? undefined
              : (event) => {
                  setPage(Math.max(0, Math.min(heroItems.length - 1, Math.round(event.nativeEvent.contentOffset.x / step))));
                  setDragging(false);
                }
          }
          contentContainerStyle={{ paddingLeft: edgePadding, paddingRight: Math.max(edgePadding, viewportWidth - cardW - edgePadding), gap: 14 }}
          renderItem={({ item: b }) => {
            const bgColor = b.color || '#0B1530';
            const style = [styles.heroBanner, { width: cardW, minHeight: minSlideHeight, backgroundColor: bgColor }];
            const actionable = b.linkType === 'EXAM' || (b.linkType !== 'NONE' && !!b.linkTarget);
            const hasVideo = !!b.videoUrl;
            const isVideoPlaying = activeVideoId === b.id;
            const needsScrim = hasVideo || !!b.imageUrl || isLightHex(bgColor);

            const content = (
              <>
                {hasVideo ? (
                  <>
                    <Video
                      ref={(node) => {
                        videoRefs.current[b.id] = node;
                      }}
                      source={{ uri: resolveMediaUrl(b.videoUrl) ?? b.videoUrl! }}
                      style={StyleSheet.absoluteFill}
                      resizeMode={ResizeMode.COVER}
                      shouldPlay={isVideoPlaying}
                      isMuted
                      usePoster
                      posterSource={b.imageUrl ? { uri: resolveMediaUrl(b.imageUrl) ?? b.imageUrl } : undefined}
                      onPlaybackStatusUpdate={(status) => {
                        if (status.isLoaded && status.didJustFinish && isVideoPlaying) {
                          void handleVideoPause(b.id);
                        }
                      }}
                    />
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(11,21,48,0.62)' }]} />
                  </>
                ) : b.imageUrl ? (
                  <>
                    <Image source={{ uri: resolveMediaUrl(b.imageUrl) ?? b.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(11,21,48,0.62)' }]} />
                  </>
                ) : (
                  <>
                    <View style={styles.heroBannerCircle} />
                    <View style={[styles.heroBannerCircle, { right: 40, top: 90, width: 90, height: 90, opacity: 0.6 }]} />
                    {needsScrim && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(11,21,48,0.48)' }]} />}
                  </>
                )}

                <View style={styles.slideBody}>
                  <View style={styles.slideHeaderRow}>
                    <View style={styles.slideTextCol}>
                      {b.tagEn && (
                        <View style={styles.heroBannerTag}>
                          <AppText weight="bold" size={11} color="#FFFFFF" style={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>
                            {L(b.tagEn, b.tagHi)}
                          </AppText>
                        </View>
                      )}
                      <AppText weight="extrabold" size={viewportWidth >= 768 ? 28 : 22} color="#FFFFFF" style={{ marginTop: 8 }} numberOfLines={2}>
                        {L(b.titleEn, b.titleHi)}
                      </AppText>
                      {b.subtitleEn && (
                        <AppText size={14} color="rgba(255,255,255,0.92)" style={{ marginTop: 6 }} numberOfLines={3}>
                          {L(b.subtitleEn, b.subtitleHi)}
                        </AppText>
                      )}
                    </View>
                    {hasVideo && (
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation?.();
                          if (isVideoPlaying) void handleVideoPause(b.id);
                          else void handleVideoPlay(b.id);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={t(isVideoPlaying ? 'home.pauseVideo' : 'home.playVideo')}
                        style={styles.videoToggleBtn}
                      >
                        <Ionicons name={isVideoPlaying ? 'pause' : 'play'} size={22} color="#FFFFFF" />
                      </Pressable>
                    )}
                  </View>

                  {b.interactiveOverlay && (
                    <View style={styles.interactiveOverlay}>
                      {b.interactiveOverlay.type === 'COUNTDOWN' && (
                        <CountdownOverlay config={b.interactiveOverlay.config} />
                      )}
                      {b.interactiveOverlay.type === 'PROGRESS' && (
                        <ProgressOverlay config={b.interactiveOverlay.config} />
                      )}
                      {b.interactiveOverlay.type === 'CTA' && (
                        <CtaOverlay config={b.interactiveOverlay.config} />
                      )}
                    </View>
                  )}

                  {b.ctaEn && (
                    <View style={styles.heroBannerCta}>
                      <AppText weight="bold" size={14} color={palette.ink}>
                        {L(b.ctaEn, b.ctaHi)}
                      </AppText>
                      <Ionicons name="arrow-forward" size={14} color={palette.ink} />
                    </View>
                  )}
                </View>
              </>
            );

            return actionable ? (
              <Pressable
                testID="home-hero-banner-slide"
                onPress={() => open(b)}
                style={({ pressed }) => [...style, pressed && { opacity: 0.92 }]}
                accessibilityRole="button"
                accessibilityLabel={L(b.titleEn, b.titleHi) ?? undefined}
              >
                {content}
              </Pressable>
            ) : (
              <View testID="home-hero-banner-slide" style={style}>
                {content}
              </View>
            );
          }}
        />
      </View>
    </PetAnchor>
  );
}

function CountdownOverlay({ config }: { config: Record<string, unknown> }) {
  const { t } = useTranslation();
  const rawTarget = config?.targetDate;
  const targetDate = typeof rawTarget === 'string' || typeof rawTarget === 'number' ? rawTarget : '';
  const targetMs = targetDate ? new Date(targetDate).getTime() : NaN;
  const validTarget = Number.isFinite(targetMs);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!validTarget) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [validTarget]);

  if (!validTarget) return null;

  const diff = targetMs - now;
  let labelText: string;
  if (diff <= 0) {
    labelText = t('home.countdownEnded');
  } else {
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
    labelText = `${days}${t('time.d')} ${hours}${t('time.h')} ${minutes}${t('time.m')} ${seconds}${t('time.s')}`;
  }

  const label = typeof config?.label === 'string' && config.label.trim() ? config.label.trim() : t('home.countdownLabel');

  return (
    <View style={styles.countdownOverlay}>
      <AppText numeric weight="extrabold" size={14} color="#FFFFFF">
        {labelText}
      </AppText>
      <AppText size={11} color="rgba(255,255,255,0.88)">
        {label}
      </AppText>
    </View>
  );
}

function CtaOverlay({ config }: { config: Record<string, unknown> }) {
  const label =
    (typeof config?.label === 'string' && config.label.trim()) ||
    (typeof config?.text === 'string' && config.text.trim()) ||
    '';
  if (!label) return null;
  return (
    <View style={styles.countdownOverlay}>
      <Ionicons name="sparkles" size={13} color={palette.amber} />
      <AppText weight="bold" size={12} color="#FFFFFF">
        {label}
      </AppText>
    </View>
  );
}

function ProgressOverlay({ config }: { config: Record<string, unknown> }) {
  const rawCurrent = Number(config?.current);
  const rawTarget = Number(config?.target);
  const current = Number.isFinite(rawCurrent) ? Math.max(0, rawCurrent) : 0;
  const target = Number.isFinite(rawTarget) && rawTarget > 0 ? rawTarget : 0;
  const label = typeof config?.label === 'string' ? config.label : '';
  if (target <= 0 && !label) return null;
  const pct = target > 0 ? Math.min(100, Math.max(0, Math.round((current / target) * 100))) : 0;

  return (
    <View style={styles.progressOverlay}>
      {Boolean(label) && (
        <AppText weight="bold" size={12} color="#FFFFFF">
          {label}
        </AppText>
      )}
      <View style={styles.progressBar}>
        <View style={[styles.progressFill, { width: `${pct}%` }]} />
      </View>
      <AppText numeric size={11} color="rgba(255,255,255,0.88)">
        {current} / {target}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  heroBanner: { borderRadius: radius.md, padding: 20, overflow: 'hidden', justifyContent: 'space-between' },
  slideBody: { flex: 1, justifyContent: 'space-between', gap: 12, zIndex: 1 },
  slideHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  slideTextCol: { flex: 1, minWidth: 0 },
  videoToggleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(11,21,48,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroControlsWrap: { marginBottom: 6, alignItems: 'flex-end' },
  heroControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    maxWidth: '100%',
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 4,
    backgroundColor: 'rgba(11,21,48,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  heroControl: { minWidth: 36, height: 44, marginVertical: -4, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  heroPlayback: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  heroPlaybackFeedback: { backgroundColor: 'rgba(255,255,255,0.35)' },
  heroDots: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1 },
  heroDotsDivider: { borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.2)' },
  heroDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.5)' },
  heroDotFeedback: { backgroundColor: 'rgba(255,255,255,0.75)' },
  heroDotActive: { width: 24, backgroundColor: '#FFFFFF' },
  heroBannerCircle: { position: 'absolute', right: -40, top: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.12)' },
  heroBannerTag: { alignSelf: 'flex-start', backgroundColor: 'rgba(11,21,48,0.62)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  heroBannerCta: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: '#FFFFFF', minHeight: 44, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 14 },
  interactiveOverlay: { alignSelf: 'stretch' },
  countdownOverlay: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, alignSelf: 'flex-start', backgroundColor: 'rgba(11,21,48,0.72)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  progressOverlay: { gap: 6, backgroundColor: 'rgba(11,21,48,0.72)', padding: 12, borderRadius: 12 },
  progressBar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: palette.amber },
});
