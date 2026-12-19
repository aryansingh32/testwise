import { Ionicons } from '@expo/vector-icons';
import { levelForXp } from '@testwise/shared';
import type { BannerDto, ContinueItemDto, EventAdDto, ExamDto, HomeDto, HomeSectionDto, TournamentCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppState,
  Dimensions,
  FlatList,
  Image,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { NextGoal } from '../../components/CoinTools';
import { HeroCarousel } from '../../components/HeroCarousel';
import { useReducedMotion } from '../../components/Motion';
import { PushPrompt } from '../../components/PushPrompt';
import { RewardsCard } from '../../components/RewardsCard';
import { TournamentCard } from '../../components/TournamentCard';
import { MyBookingsSection } from '../../components/compete/MyBookingsSection';
import { CoinIcon, fmtCoins, useWallet } from '../../components/Wallet';
import { WalletStrip } from '../../components/WalletStrip';
import { useAppWidth, useWindowClass } from '../../components/WebShell';
import { AppText, Avatar, Card, ErrorState, Loading, Screen, SectionHeader } from '../../components/ui';
import { api, resolveMediaUrl } from '../../lib/api';
import { duelSocket } from '../../lib/duelSocket';
import { useLocalized } from '../../lib/format';
import { resolveExamVisual } from '../../lib/icons';
import { useSession } from '../../lib/session';
import { syncServerClock } from '../../lib/stakeBookingStore';
import { storage } from '../../lib/storage';
import { PetHelpButton, usePetAvailable, usePetPage } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, radius, semanticColor } from '../../theme/tokens';

const BANNER_PLAYBACK_KEY = 'home_banner_playback';
const BANNER_INTERVAL_MS = 6000;

function Banners({
  items,
  width,
  eventAds = false,
  edgePadding = 20,
}: {
  items: BannerDto[];
  width: number;
  eventAds?: boolean;
  edgePadding?: number;
}) {
  const L = useLocalized();
  const { t } = useTranslation();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const region = useRef<View>(null);
  const listRef = useRef<FlatList<BannerDto>>(null);
  const [playback, setPlayback] = useState<'loading' | 'playing' | 'paused'>('loading');
  const [focusHold, setFocusHold] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(Platform.OS !== 'web' || typeof IntersectionObserver === 'undefined');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [dragging, setDragging] = useState(false);
  const [viewport, setViewport] = useState(0);
  const [page, setPage] = useState(0);
  const viewportWidth = viewport || width;
  const cardW = Math.max(
    240,
    (eventAds && items.length === 1 ? viewportWidth : Math.min(viewportWidth, 760)) - edgePadding * 2,
  );
  const step = cardW + 14;
  const currentPage = Math.min(page, items.length - 1);
  const hasSlides = items.length > 1;
  const canRotate = !eventAds && !reduced;
  const playing = playback === 'playing' && !focusHold;

  useEffect(() => {
    if (eventAds) return;
    let active = true;
    void storage.get(BANNER_PLAYBACK_KEY).then((saved) => {
      if (active) setPlayback(saved === 'paused' ? 'paused' : 'playing');
    });
    const state = AppState.addEventListener('change', (value) => setForeground(value === 'active'));
    return () => { active = false; state?.remove(); };
  }, [eventAds]);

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
    const enter = (event: PointerEvent) => { if (event.pointerType !== 'touch') setHovered(true); };
    const leave = () => setHovered(false);
    const focus = (event: FocusEvent) => {
      if ((event.target as Element | null)?.matches(':focus-visible')) setFocusHold(true);
    };
    element.addEventListener('pointerenter', enter);
    element.addEventListener('pointerleave', leave);
    element.addEventListener('focusin', focus);
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      setInView(entry.isIntersecting && entry.intersectionRatio >= 0.25);
    }, { threshold: 0.25 });
    if (observer) observer.observe(element);
    return () => {
      observer?.disconnect();
      element.removeEventListener('pointerenter', enter);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('focusin', focus);
    };
  }, []);

  const previousGeometry = useRef({ step, count: items.length });
  useEffect(() => {
    const previous = previousGeometry.current;
    previousGeometry.current = { step, count: items.length };
    if (previous.step !== step || previous.count !== items.length) {
      listRef.current?.scrollToOffset({ offset: currentPage * step, animated: false });
    }
  }, [step, items.length, currentPage]);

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
      else region.current?.measureInWindow((_x, y, _width, height) => {
        const visibleHeight = Math.min(y + height, Dimensions.get('window').height) - Math.max(y, 0);
        if (active && height > 0 && visibleHeight >= height / 4) advance();
      });
    }, BANNER_INTERVAL_MS);
    return () => { active = false; clearInterval(timer); };
  }, [hasSlides, playing, canRotate, focused, foreground, inView, hovered, dragging, currentPage, items.length, step]);

  const togglePlayback = () => {
    const next = playing ? 'paused' : 'playing';
    setFocusHold(false);
    setPlayback(next);
    void storage.set(BANNER_PLAYBACK_KEY, next);
  };
  const goTo = (next: number) => {
    setPage(next);
    listRef.current?.scrollToOffset({ offset: next * step, animated: !reduced && Math.abs(next - currentPage) === 1 });
  };
  const open = (b: BannerDto) => {
    if (b.linkType === 'TOURNAMENT' && b.linkTarget) router.push({ pathname: '/tournament/[slug]', params: { slug: b.linkTarget } });
    else if (b.linkType === 'SERIES' && b.linkTarget) router.push({ pathname: '/series/[slug]', params: { slug: b.linkTarget } });
    else if (b.linkType === 'URL' && b.linkTarget) void Linking.openURL(b.linkTarget);
    else if (b.linkType === 'EXAM') router.push('/arena');
  };
  return (
    <View
      ref={region}
      testID={eventAds ? 'home-event-ads' : 'home-banners'}
      role="region"
      aria-label={t(eventAds ? 'home.eventAds' : 'home.banners')}
      onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
    >
      {hasSlides && (
        <View style={[styles.bannerControlsWrap, { marginLeft: edgePadding, width: cardW }]}>
          <View style={styles.bannerControls}>
            {canRotate && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(playing ? 'home.pauseBanners' : 'home.playBanners')}
                disabled={playback === 'loading'}
                onPress={togglePlayback}
                hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
                style={styles.bannerControl}
              >
                {({ pressed }) => (
                  <View style={[styles.bannerPlayback, pressed && styles.bannerPlaybackFeedback]}>
                    <Ionicons name={playing ? 'pause' : 'play'} size={14} color={semanticColor.actionText} />
                  </View>
                )}
              </Pressable>
            )}
            <View style={[styles.bannerDots, canRotate && styles.bannerDotsDivider]}>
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
                    hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
                    style={styles.bannerControl}
                  >
                    {({ pressed }) => <View style={[styles.bannerDot, pressed && styles.bannerDotFeedback, active && styles.bannerDotActive]} />}
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      )}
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
        onScrollEndDrag={Platform.OS === 'web' ? undefined : (event) => {
          setPage(Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / step))));
          setDragging(false);
        }}
        onMomentumScrollBegin={Platform.OS === 'web' ? undefined : () => setDragging(true)}
        onMomentumScrollEnd={Platform.OS === 'web' ? undefined : (event) => {
          setPage(Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.x / step))));
          setDragging(false);
        }}
        contentContainerStyle={{ paddingLeft: edgePadding, paddingRight: Math.max(edgePadding, viewportWidth - cardW - edgePadding), gap: 14 }}
        renderItem={({ item: b }) => {
          const style = [styles.banner, { width: cardW, backgroundColor: b.color }];
          const actionable = b.linkType === 'EXAM' || (b.linkType !== 'NONE' && !!b.linkTarget);
          const content = (
            <>
              {b.imageUrl ? (
                <>
                  <Image source={{ uri: resolveMediaUrl(b.imageUrl) ?? b.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  {/* Readability scrim for the overlaid text; an image-only ad can leave tag/subtitle/button empty. */}
                  <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.28)' }]} />
                </>
              ) : (
                <>
                  <View style={styles.bannerCircle} />
                  <View style={[styles.bannerCircle, { right: 40, top: 90, width: 90, height: 90, opacity: 0.6 }]} />
                </>
              )}
              <View style={{ width: '82%' }}>
                {b.tagEn && (
                  <View style={styles.bannerTag}>
                    <AppText weight="bold" size={11} color="#FFFFFF" style={{ textTransform: 'uppercase', letterSpacing: 0.4 }}>{L(b.tagEn, b.tagHi)}</AppText>
                  </View>
                )}
                <AppText weight="extrabold" size={20} color="#FFFFFF" style={{ marginTop: 8 }} numberOfLines={2}>{L(b.titleEn, b.titleHi)}</AppText>
                {b.subtitleEn && <AppText size={12} color="rgba(255,255,255,0.9)" style={{ marginTop: 4 }} numberOfLines={2}>{L(b.subtitleEn, b.subtitleHi)}</AppText>}
              </View>
              {b.ctaEn && (
                <View style={styles.bannerCta}>
                  <AppText weight="bold" size={12} color={b.color}>{L(b.ctaEn, b.ctaHi)}</AppText>
                  <Ionicons name="arrow-forward" size={12} color={b.color} />
                </View>
              )}
            </>
          );
          return actionable ? (
            <Pressable testID="home-banner-slide" onPress={() => open(b)} style={({ pressed }) => [...style, pressed && { opacity: 0.92 }]} accessibilityRole="button" accessibilityLabel={L(b.titleEn, b.titleHi) ?? undefined}>{content}</Pressable>
          ) : <View testID="home-banner-slide" style={style}>{content}</View>;
        }}
      />
    </View>
  );
}

function EventAds({ items, receivedAt, width, edgePadding = 20 }: { items: EventAdDto[]; receivedAt: number; width: number; edgePadding?: number }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  const visible = items.filter((ad) => receivedAt + ad.activeForMs > now);
  const nextExpiry = visible.reduce((earliest, ad) => Math.min(earliest, receivedAt + ad.activeForMs), Infinity);
  useEffect(() => {
    if (nextExpiry === Infinity) return;
    const delay = Math.max(0, Math.min(nextExpiry - Date.now(), 2_147_483_647));
    const timeout = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timeout);
  }, [nextExpiry, now]);
  if (!visible.length) return null;
  return (
    <PetAnchor id="home.event_ads" route="/home" style={edgePadding ? { marginTop: 16 } : undefined}>
      <View style={[{ paddingHorizontal: edgePadding, marginBottom: 8 }]}>
        <AppText variant="section">{t('home.eventAds')}</AppText>
      </View>
      <Banners items={visible} width={width} eventAds edgePadding={edgePadding} />
    </PetAnchor>
  );
}

function TournamentsRail({ items, width, edgePadding = 20 }: { items: TournamentCardDto[]; width: number; edgePadding?: number }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const duelsEnabled = config?.['features.flags']?.duels !== false;
  if (!items.length) {
    return (
      <View style={{ paddingHorizontal: edgePadding }}>
        <View style={styles.emptyWarCard}>
          <View style={styles.emptyWarIcon}>
            <Ionicons name="trophy-outline" size={18} color="#92400E" />
          </View>
          <AppText size={13} muted style={{ flex: 1, minWidth: 0 }}>
            {t('home.noTournaments')}
          </AppText>
          <Pressable
            onPress={() => router.push(duelsEnabled ? { pathname: '/arena', params: { tab: 'duels' } } : '/arena')}
            style={({ pressed }) => [styles.emptyWarLink, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
          >
            <AppText weight="bold" size={12} color="#92400E">
              {duelsEnabled ? t('home.competeCta') : `${t('tabs.arena')} →`}
            </AppText>
          </Pressable>
        </View>
      </View>
    );
  }
  const cardW = Math.min(Math.max(260, width * 0.72), 340);
  return (
    <FlatList
      horizontal
      data={items}
      keyExtractor={(i) => i.id}
      showsHorizontalScrollIndicator={false}
      snapToInterval={cardW + 14}
      decelerationRate="fast"
      contentContainerStyle={{ paddingHorizontal: edgePadding, gap: 14 }}
      renderItem={({ item }) => (
        <PetAnchor
          id={`home.tournament_${item.slug}`}
          route="/home"
          label={L(item.titleEn, item.titleHi) ?? item.titleEn}
          funnel="contest"
          key={item.id}
          style={{ width: cardW }}
        >
          <TournamentCard t={item} width={cardW} />
        </PetAnchor>
      )}
    />
  );
}

function Exams({ items, containerWidth }: { items: ExamDto[]; containerWidth: number }) {
  const L = useLocalized();
  const cols = containerWidth < 480 ? 3 : 4;
  return (
    <View style={styles.examGrid}>
      {items.slice(0, 8).map((e) => {
        const visual = resolveExamVisual(e);
        return (
          <PetAnchor
            key={e.id}
            id={`home.exam_${e.slug}`}
            route="/home"
            label={L(e.nameEn, e.nameHi) ?? e.nameEn}
            style={{ width: cols === 3 ? '33.333%' : '25%', alignItems: 'center', paddingHorizontal: 4 }}
          >
            <Pressable style={styles.examItem} onPress={() => router.push({ pathname: '/arena', params: { exam: e.id } })} accessibilityRole="button">
              <View style={[styles.examIcon, { backgroundColor: visual.color + '16', borderColor: visual.color + '38', borderWidth: 1 }]}>
                <Ionicons name={visual.icon} size={23} color={visual.color} />
              </View>
              <AppText weight="bold" size={11.5} muted numberOfLines={2} style={{ textAlign: 'center' }}>{L(e.nameEn, e.nameHi)}</AppText>
            </Pressable>
          </PetAnchor>
        );
      })}
    </View>
  );
}

type IconName = keyof typeof Ionicons.glyphMap;
interface Tile { key: string; icon: IconName; color: string; onPress: () => void }

/** Compact shortcut tile; pairs stretch cleanly in 2x2 rows across English and Devanagari. */
function QuickAction({ icon, color, title, body, compact, onPress }: { icon: IconName; color: string; title: string; body: string; compact?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
      style={({ pressed }) => [styles.action, compact && styles.actionCompact, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
    >
      <View style={[styles.actionIcon, compact && styles.actionIconCompact, { backgroundColor: color + '14', borderColor: color + '2E', borderWidth: 1 }]}>
        <Ionicons name={icon} size={compact ? 17 : 19} color={color} />
      </View>
      <View style={styles.actionText}>
        <AppText weight="bold" size={compact ? 13.5 : 14} color={palette.ink} numberOfLines={2}>{title}</AppText>
        <AppText size={compact ? 11.5 : 12} muted numberOfLines={2}>{body}</AppText>
      </View>
      {!compact && <Ionicons name="chevron-forward" size={15} color="#94A3B8" />}
    </Pressable>
  );
}

function QuickActions() {
  const { t } = useTranslation();
  const { config, user } = useSession();
  const { width } = useWindowDimensions();
  const isWideActions = width >= 620;
  const compactPrimary = width < 480;
  const flags = config?.['features.flags'];
  const wallet = config?.['wallet.settings'];
  const showTopUp = wallet?.enabled && wallet.topUpEnabled && (!user?.isMinor || wallet.minorTopUpAllowed);
  const showInvite = wallet?.enabled && wallet.automaticCoinGrantsEnabled && config?.['referral.settings']?.enabled;
  const showStakeDuels = flags?.duels !== false && config?.['duels.paid']?.enabled
    && config?.['wallet.settings']?.enabled !== false
    && config?.['compete.hub']?.modeVisibility.stake_duel !== false;
  const funnelForKey = (key: string): string | undefined =>
    ({ contest: 'contest', battle: 'quiz_battle', stake: 'coin_duel', practice: 'series_purchase', topup: 'topup', invite: 'referral' } as Record<string, string>)[key];

  const primaryTiles = ([
    flags?.store !== false && { key: 'practice', icon: 'library-outline' as const, color: '#2563EB', onPress: () => router.push('/store') },
    showStakeDuels && { key: 'stake', icon: 'flash-outline' as const, color: '#B45309', onPress: () => router.push({ pathname: '/arena', params: { tab: 'stake_duel' } }) },
  ] as (Tile | false)[]).filter((x): x is Tile => !!x);

  const secondaryTiles = ([
    flags?.tournaments !== false && { key: 'contest', icon: 'trophy-outline' as const, color: '#B45309', onPress: () => router.push({ pathname: '/arena', params: { tab: 'test_wars' } }) },
    flags?.duels !== false && { key: 'battle', icon: 'sparkles-outline' as const, color: '#7C3AED', onPress: () => router.push({ pathname: '/arena', params: { tab: 'duels' } }) },
    { key: 'mistakes', icon: 'refresh-circle-outline' as const, color: '#047857', onPress: () => router.push('/mistakes') },
    { key: 'results', icon: 'stats-chart-outline' as const, color: '#0369A1', onPress: () => router.push('/tests') },
    showTopUp && { key: 'topup', icon: 'wallet-outline' as const, color: '#2563EB', onPress: () => router.push('/wallet/topup') },
    showInvite && { key: 'invite', icon: 'people-outline' as const, color: '#7C3AED', onPress: () => router.push('/wallet/referral') },
  ] as (Tile | false)[]).filter((x): x is Tile => !!x);

  return (
    <View style={styles.actionGrid}>
      {primaryTiles.length > 0 && (
        <View style={styles.actionRow}>
          {primaryTiles.map((x) => (
            <PetAnchor
              id={`home.${x.key}`}
              route="/home"
              label={t(`home.actions.${x.key}`)}
              funnel={funnelForKey(x.key)}
              key={x.key}
              style={styles.actionAnchor}
            >
              <QuickAction icon={x.icon} color={x.color} compact={compactPrimary} title={t(`home.actions.${x.key}`)} body={t(`home.actions.${x.key}Body`)} onPress={x.onPress} />
            </PetAnchor>
          ))}
        </View>
      )}
      {secondaryTiles.length > 0 && (
        <View style={styles.secondaryTilesGrid}>
          {secondaryTiles.map((x) => {
            const title = t(`home.actions.${x.key}`);
            const hint = t(`home.actions.${x.key}Hint`, { defaultValue: t(`home.actions.${x.key}Body`) });
            return (
              <PetAnchor
                id={`home.${x.key}`}
                route="/home"
                label={title}
                funnel={funnelForKey(x.key)}
                key={x.key}
                style={[styles.secondaryTileAnchor, isWideActions ? styles.secondaryTileThird : styles.secondaryTileHalf]}
              >
                <Pressable
                  onPress={x.onPress}
                  {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
                  style={({ pressed }) => [styles.toolTile, pressed && { opacity: 0.84 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`${title}. ${t(`home.actions.${x.key}Body`)}`}
                >
                  <View style={[styles.toolIconWell, { backgroundColor: x.color + '14', borderColor: x.color + '2E' }]}>
                    <Ionicons name={x.icon} size={17} color={x.color} />
                  </View>
                  <View style={styles.toolTextCol}>
                    <AppText weight="bold" size={13.5} color="#1B1E27" numberOfLines={1}>
                      {title}
                    </AppText>
                    <AppText weight="medium" size={11.5} color="#646B7A" numberOfLines={1}>
                      {hint}
                    </AppText>
                  </View>
                </Pressable>
              </PetAnchor>
            );
          })}
        </View>
      )}
    </View>
  );
}

function ContinueCard({ c }: { c: ContinueItemDto }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const pct = c.total ? Math.round((c.progress / c.total) * 100) : 0;
  return (
    <PetAnchor id="home.continue_card" route="/home" label={L(c.titleEn, c.titleHi) ?? c.titleEn} style={{ width: '100%' }}>
      <Pressable
        onPress={() => (c.attemptId ? router.push({ pathname: '/exam/[attemptId]', params: { attemptId: c.attemptId } }) : router.push({ pathname: '/series/[slug]', params: { slug: c.seriesSlug! } }))}
        style={({ pressed }) => [styles.continue, pressed && { opacity: 0.9 }]}
        accessibilityRole="button"
      >
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <AppText weight="semibold" size={12} color="rgba(255,255,255,0.78)">{t('home.continue')}</AppText>
          <AppText weight="extrabold" size={16} color="#FFFFFF" numberOfLines={2}>{L(c.titleEn, c.titleHi)}</AppText>
          <View style={[styles.missionBar, { backgroundColor: 'rgba(255,255,255,0.16)' }]}>
            <View style={[styles.missionFill, { width: `${pct}%`, backgroundColor: palette.green }]} />
          </View>
          <AppText numeric size={11} color="rgba(255,255,255,0.78)">{t('home.progress', { done: c.progress, total: c.total })}</AppText>
        </View>
        <View style={styles.play}><Ionicons name="play" size={20} color={palette.ink} /></View>
      </Pressable>
    </PetAnchor>
  );
}

/** Progress is calculated from submitted answers, never from a promised XP multiplier. */
function LearningProgress({ data }: { data: HomeDto }) {
  const { t } = useTranslation();
  const { config } = useSession();
  const level = levelForXp(data.xp, config?.['gamification.coins']?.xpPerLevel ?? 100);
  const learning = data.learning;
  const goal = learning?.dailyGoalQuestions ?? 25;
  const answered = learning?.answeredToday ?? 0;
  const xpRemaining = Math.max(0, level.xpForNext - level.xpIntoLevel);
  return (
    <Card style={styles.learningCard}>
      <View style={styles.learningTop}>
        <AppText variant="card" style={{ flex: 1, minWidth: 0 }}>{t('home.learning.title')}</AppText>
        <View style={styles.levelBadge}>
          <AppText numeric weight="extrabold" size={12} color="#92400E">
            {t('home.learning.level', { level: level.level })}
          </AppText>
        </View>
      </View>
      <View style={styles.learningCountRow}>
        <AppText numeric weight="bold" size={14} color={palette.ink}>
          {t('home.learning.dailyCompact', { count: answered, goal })}
        </AppText>
        {answered >= goal && (
          <AppText weight="bold" size={12} color={semanticColor.successText}>
            {t('missions.done')}
          </AppText>
        )}
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={t('home.learning.title')}
        accessibilityValue={{ min: 0, max: goal, now: Math.min(answered, goal) }}
        style={styles.missionBar}
      >
        <View style={[styles.missionFill, { width: `${Math.min(100, (answered / goal) * 100)}%`, backgroundColor: answered >= goal ? palette.green : palette.amber }]} />
      </View>
      <View style={styles.learningBottom}>
        <AppText numeric size={12} muted style={{ flexShrink: 1, minWidth: 0 }}>
          {t('home.learning.nextLevel', { xp: xpRemaining })}
        </AppText>
        <PetAnchor
          id="home.learning_practice"
          route="/home"
          label={config?.['features.flags']?.store ? t('home.learning.practice') : t('myTests.title')}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(config?.['features.flags']?.store ? '/store' : '/tests')}
            style={({ pressed }) => [styles.learningPracticeBtn, pressed && { opacity: 0.75 }]}
          >
            <AppText weight="bold" size={13} color="#92400E">
              {config?.['features.flags']?.store ? t('home.learning.practice') : t('myTests.title')}
            </AppText>
          </Pressable>
        </PetAnchor>
      </View>
    </Card>
  );
}

/** Coin balance chip for the top bar; taps through to the wallet. Hidden when the wallet is switched off. */
function CoinPill() {
  const { t } = useTranslation();
  const { config } = useSession();
  const enabled = !!config?.['wallet.settings']?.enabled;
  const w = useWallet();
  if (!enabled) return null;
  const balanceButton = (
    <Pressable style={styles.balanceLink} hitSlop={4} onPress={() => router.push('/wallet')} accessibilityRole="button" accessibilityLabel={t('wallet.title')}>
      <CoinIcon size={17} />
      <AppText numeric weight="extrabold" size={13}>{w.data ? fmtCoins(w.data.wallet.available) : '–'}</AppText>
    </Pressable>
  );
  return (
    <View style={styles.coinPill}>
      <PetAnchor id="home.coins" route="/home" label={t('wallet.title')} funnel="topup">{balanceButton}</PetAnchor>
      <View style={styles.coinDivider} />
      <PetAnchor id="home.coinGuide" route="/home" label={t('coinGuide.title', { coin: 'coins' })}>
        <Pressable style={styles.coinHelp} hitSlop={4} onPress={() => router.push('/wallet/guide')} accessibilityRole="button" accessibilityLabel={t('coinGuide.title', { coin: 'coins' })}>
          <Ionicons name="help-circle-outline" size={16} color="#92400E" />
        </Pressable>
      </PetAnchor>
    </View>
  );
}

/** Reward goal under the daily gift; only when coins are on and the wallet has loaded. */
function HomeGoal({ edgePadding = 20, marginTop = 10 }: { edgePadding?: number; marginTop?: number }) {
  const { config } = useSession();
  const w = useWallet();
  if (!config?.['wallet.settings']?.enabled || !config?.['wallet.settings']?.redemptionsEnabled || !w.data) return null;
  return (
    <PetAnchor id="home.goal" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
      <NextGoal wallet={w.data.wallet} />
    </PetAnchor>
  );
}

function Section({
  s,
  data,
  width,
  edgePadding = 20,
  marginTop = 22,
}: {
  s: HomeSectionDto;
  data: HomeDto;
  width: number;
  edgePadding?: number;
  marginTop?: number;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const title = L(s.titleEn, s.titleHi) || s.titleEn;
  switch (s.key) {
    case 'LIVE_TOURNAMENTS':
      return (
        <PetAnchor id="home.tournaments" route="/home" funnel="contest" style={{ marginTop }}>
          <View style={[styles.tournamentsHeader, { paddingHorizontal: edgePadding }]}>
            <AppText variant="section" style={{ flex: 1, minWidth: 0 }}>
              {title}
            </AppText>
            <PetAnchor id="home.tournaments_all" route="/home" label={t('common.seeAll')} funnel="contest">
              <Pressable
                onPress={() => router.push({ pathname: '/arena', params: { tab: 'test_wars' } })}
                hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }}
                accessibilityRole="button"
                style={styles.seeAllBtn}
              >
                <AppText weight="bold" size={13} color="#92400E" style={{ textAlign: 'right' }}>
                  {t('common.seeAll')} ›
                </AppText>
              </Pressable>
            </PetAnchor>
          </View>
          <TournamentsRail items={data.tournaments} width={width} edgePadding={edgePadding} />
        </PetAnchor>
      );
    case 'DAILY_MISSIONS':
      if (!data.missions.length) return null;
      return (
        <PetAnchor id="home.missions" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
          <SectionHeader title={title} />
          <Card style={{ gap: 12, padding: 14 }}>
            {data.missions.map((m) => (
              <PetAnchor key={m.id} id={`home.mission_${m.id}`} route="/home" style={{ width: '100%' }}>
                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Ionicons name={m.done ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={m.done ? palette.green : '#D1D5DB'} />
                    <AppText weight="semibold" size={13} style={{ flex: 1, minWidth: 0 }}>{L(m.titleEn, m.titleHi)}</AppText>
                    <AppText numeric weight="bold" size={12} color={m.done ? semanticColor.successText : semanticColor.actionText}>
                      {m.done ? t('missions.done') : `+${m.xp} XP`}
                    </AppText>
                  </View>
                  {!m.done && m.target > 1 && (
                    <View style={styles.missionBar}><View style={[styles.missionFill, { width: `${(m.progress / m.target) * 100}%` }]} /></View>
                  )}
                </View>
              </PetAnchor>
            ))}
          </Card>
        </PetAnchor>
      );
    case 'CONTINUE_LEARNING':
      // Shown as a single card at the top of the screen instead.
      return null;
    case 'POPULAR_EXAMS':
      return data.exams.length ? (
        <PetAnchor id="home.exams" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
          <SectionHeader title={title} />
          <Exams items={data.exams} containerWidth={Math.max(240, width - edgePadding * 2)} />
        </PetAnchor>
      ) : null;
    case 'LEADERBOARD': {
      const showLeaderboard = !!config?.['features.flags']?.leaderboards;
      if (!showLeaderboard || !data.leaderboard.length) return null;
      return (
        <PetAnchor id="home.leaderboard" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
          <View style={styles.leaderboard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="trophy" size={20} color={palette.amber} />
                <AppText weight="extrabold" size={17} color="#FFFFFF">{title}</AppText>
              </View>
              <AppText size={11} color="rgba(255,255,255,0.78)" weight="bold">{t('home.topChampions')}</AppText>
            </View>
            {data.leaderboard.slice(0, 5).map((e, i) => (
              <View key={e.userId} style={[styles.lbRow, e.isMe && styles.lbMe]}>
                <View style={[styles.rankCircle, i === 0 && { backgroundColor: palette.amber }, i === 1 && { backgroundColor: '#94A3B8' }, i === 2 && { backgroundColor: '#B45309' }]}>
                  <AppText numeric weight="extrabold" size={11} color={i === 0 ? palette.ink : '#FFFFFF'}>{e.rank}</AppText>
                </View>
                <Avatar name={e.displayName} size={34} ring={i} />
                <AppText weight="semibold" size={14} color="#FFFFFF" style={{ flex: 1 }} numberOfLines={1}>{e.displayName}</AppText>
                <AppText numeric weight="extrabold" size={13} color={palette.amber}>{e.points} XP</AppText>
              </View>
            ))}
          </View>
        </PetAnchor>
      );
    }
    default:
      return null;
  }
}

export default function Home() {
  const { t } = useTranslation();
  const { user } = useSession();
  const petAvailable = usePetAvailable();
  const { width: windowWidth } = useWindowDimensions();
  const tight = windowWidth < 400;
  const appWidth = useAppWidth();
  const expanded = useWindowClass() === 'expanded';
  usePetPage({ route: '/home', pageKey: 'home', scrollKey: 'home' });
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('home', 0);
  const hasRail = Platform.OS === 'web' && windowWidth >= 768;
  const effectiveWidth = Math.max(280, appWidth - (hasRail ? 112 : 0));
  const leftColWidth = expanded ? Math.max(320, effectiveWidth - 40 - 24 - 360) : effectiveWidth;

  const isFocused = useIsFocused();
  const { data, dataUpdatedAt, error, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ['home'],
    queryFn: async () => {
      const res = await api<HomeDto>('/v1/home');
      syncServerClock(res.serverNow);
      return res;
    },
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (isFocused) void refetch();
  }, [isFocused, refetch]);

  useEffect(() => {
    let active = true;
    let sock: ReturnType<typeof duelSocket> | null = null;
    try {
      sock = duelSocket();
    } catch {
      return;
    }
    if (!sock || !active) return;
    const syncHome = () => void refetch();
    sock.on('paid:room_state', syncHome);
    sock.on('paid:matched', syncHome);
    sock.on('paid:cancelled', syncHome);
    return () => {
      active = false;
      sock?.off('paid:room_state', syncHome);
      sock?.off('paid:matched', syncHome);
      sock?.off('paid:cancelled', syncHome);
    };
  }, [refetch]);
  const firstName = user?.displayName.split(' ')[0] ?? '';

  const hasHeroCarousel = data?.heroCarousel?.some((b) => b.placement === 'HERO_CAROUSEL' && b.active) ?? false;
  const missionsSection = data?.sections.find((s) => s.key === 'DAILY_MISSIONS');
  const mainSections = data?.sections.filter((s) => s.key !== 'CONTINUE_LEARNING' && s.key !== 'DAILY_MISSIONS') ?? [];

  const greetingSize = firstName.length > 14 ? 19 : firstName.length > 10 ? 21 : 24;
  const greetingBlock = data ? (
    <View style={styles.greet}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <PetAnchor id="home.greeting" route="/home" label={t('home.hello', { name: firstName })} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
          <AppText weight="extrabold" size={greetingSize} numberOfLines={1} accessibilityRole="header">
            {t('home.hello', { name: firstName })}
          </AppText>
        </PetAnchor>
        <AppText muted size={14} style={{ marginTop: 2 }}>{t('home.headline')}</AppText>
      </View>
      <PetAnchor id="home.xp" route="/home" label={`${data.xp} XP`}>
        <View style={styles.xpChip} accessibilityLabel={`${data.xp} XP`}>
          <Ionicons name="flash" size={16} color="#92400E" />
          <AppText numeric weight="extrabold" size={13} color="#92400E">{data.xp} XP</AppText>
        </View>
      </PetAnchor>
    </View>
  ) : null;

  return (
    <Screen>
      <View style={[styles.header, tight && styles.headerTight]}>
        <View style={styles.brand}>
          <View style={[styles.logo, tight && styles.logoTight]}><Ionicons name="ribbon-outline" size={tight ? 18 : 20} color="#F7F5F0" /></View>
          <AppText weight="extrabold" size={tight ? 18 : 20} numberOfLines={1}>Test<AppText weight="extrabold" size={tight ? 18 : 20} color="#B45309">wise</AppText></AppText>
        </View>
        <View style={styles.headerActions}>
          {petAvailable && (
            <PetAnchor id="home.overview" route="/home" label={t('pet.pageGuideButton')}>
              <PetHelpButton label />
            </PetAnchor>
          )}
          <CoinPill />
          <PetAnchor id="home.notifications" route="/home" label={t('notifications.title')}>
            <Pressable style={styles.iconBtn} hitSlop={4} onPress={() => router.push('/notifications')} accessibilityRole="button" accessibilityLabel={t('notifications.title')}>
              <Ionicons name="notifications-outline" size={20} color="#374151" />
              {!!data?.unreadNotifications && (
                <View style={styles.badge}>
                  <AppText numeric weight="extrabold" size={11} color="#FFFFFF">{data.unreadNotifications > 9 ? '9+' : data.unreadNotifications}</AppText>
                </View>
              )}
            </Pressable>
          </PetAnchor>
        </View>
      </View>

      {isLoading ? (
        <View style={{ flex: 1 }}>
          <Loading />
        </View>
      ) : error || !data ? (
        <PetAnchor id="home.retry" route="/home" label="Reload home">
          <ErrorState error={error} onRetry={refetch} />
        </PetAnchor>
      ) : (
        <ScrollView
          ref={bindScrollRef}
          onScroll={onPetScroll}
          scrollEventThrottle={32}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={palette.amber} />}
          contentContainerStyle={{ paddingBottom: expanded ? 160 : 140 }}
        >
          {expanded ? (
            <View style={styles.workspace}>
              <View style={styles.mainCol}>
                {greetingBlock}
                {data.continueLearning[0] && <ContinueCard c={data.continueLearning[0]} />}
                <PetAnchor id="home.quick_actions" route="/home">
                  <QuickActions />
                </PetAnchor>
                {(data.myStakeBookings?.length ?? 0) > 0 && (
                  <MyBookingsSection
                    bookings={data.myStakeBookings!}
                    variant="light"
                    onChanged={() => void refetch()}
                  />
                )}
                {hasHeroCarousel && <HeroCarousel items={data.heroCarousel!} width={leftColWidth} edgePadding={0} />}
                {!!data.eventAds?.length && <EventAds items={data.eventAds} receivedAt={dataUpdatedAt} width={leftColWidth} edgePadding={0} />}
                {data.banners.length > 0 && (
                  <PetAnchor id="home.banners" route="/home">
                    <Banners items={data.banners} width={leftColWidth} edgePadding={0} />
                  </PetAnchor>
                )}
                {mainSections.map((s) => (
                  <Section key={s.key} s={s} data={data} width={leftColWidth} edgePadding={0} marginTop={6} />
                ))}
              </View>

              <View style={styles.sideCol}>
                <PetAnchor id="home.daily_progress" route="/home">
                  <LearningProgress data={data} />
                </PetAnchor>
                <WalletStrip edgePadding={0} />
                <PetAnchor id="home.rewards" route="/home">
                  <RewardsCard compact />
                </PetAnchor>
                <HomeGoal edgePadding={0} marginTop={0} />
                {missionsSection && (
                  <Section s={missionsSection} data={data} width={360} edgePadding={0} marginTop={2} />
                )}
                <PetAnchor id="home.push" route="/home">
                  <PetAnchor id="home.push_actions" route="/home" label={t('push.enable')}>
                    <PushPrompt />
                  </PetAnchor>
                </PetAnchor>
              </View>
            </View>
          ) : (
            <>
              <View style={[styles.pad, { marginTop: 4 }]}>{greetingBlock}</View>

              {data.continueLearning[0] && (
                <View style={[styles.pad, { marginTop: 12 }]}>
                  <ContinueCard c={data.continueLearning[0]} />
                </View>
              )}

              <View style={[styles.pad, { marginTop: 12 }]}>
                <PetAnchor id="home.quick_actions" route="/home">
                  <QuickActions />
                </PetAnchor>
              </View>

              {(data.myStakeBookings?.length ?? 0) > 0 && (
                <View style={[styles.pad, { marginTop: 14 }]}>
                  <MyBookingsSection
                    bookings={data.myStakeBookings!}
                    variant="light"
                    onChanged={() => void refetch()}
                  />
                </View>
              )}

              <View style={[styles.pad, { marginTop: 12 }]}>
                <PetAnchor id="home.daily_progress" route="/home">
                  <LearningProgress data={data} />
                </PetAnchor>
              </View>

              {hasHeroCarousel && <HeroCarousel items={data.heroCarousel!} width={effectiveWidth} containerStyle={{ marginTop: 14 }} />}

              <WalletStrip containerStyle={{ marginTop: 14 }} />

              <View style={[styles.pad, { marginTop: 12 }]}>
                <PetAnchor id="home.rewards" route="/home">
                  <RewardsCard compact />
                </PetAnchor>
              </View>

              <HomeGoal />

              {!!data.eventAds?.length && <EventAds items={data.eventAds} receivedAt={dataUpdatedAt} width={effectiveWidth} />}

              {data.banners.length > 0 && (
                <PetAnchor id="home.banners" route="/home" style={{ marginTop: 14 }}>
                  <Banners items={data.banners} width={effectiveWidth} />
                </PetAnchor>
              )}

              {data.sections.map((s) => (
                <Section key={s.key} s={s} data={data} width={effectiveWidth} />
              ))}

              <View style={[styles.pad, { marginTop: 16 }]}>
                <PetAnchor id="home.push" route="/home">
                  <PetAnchor id="home.push_actions" route="/home" label={t('push.enable')}>
                    <PushPrompt />
                  </PetAnchor>
                </PetAnchor>
              </View>
            </>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'nowrap', gap: 8, paddingHorizontal: 20, paddingVertical: 10 },
  headerTight: { paddingHorizontal: 16 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  headerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'nowrap', gap: 6, flexShrink: 0 },
  tournamentsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 8 },
  seeAllBtn: { minHeight: 48, justifyContent: 'center' },
  logo: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#171A21', alignItems: 'center', justifyContent: 'center' },
  logoTight: { width: 34, height: 34, borderRadius: 10 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#F3F4F6', borderWidth: 1, borderColor: '#E5E7EB', alignItems: 'center', justifyContent: 'center' },
  coinPill: { flexDirection: 'row', alignItems: 'center', height: 38, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 19 },
  balanceLink: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 38, paddingLeft: 10, paddingRight: 6, borderRadius: 19 },
  coinDivider: { width: 1, height: 16, backgroundColor: '#FDE68A' },
  coinHelp: { width: 30, minHeight: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  workspace: { flexDirection: 'row', alignItems: 'flex-start', gap: 24, paddingHorizontal: 20, paddingTop: 4 },
  mainCol: { flex: 1.55, minWidth: 0, gap: 16 },
  sideCol: { width: 360, flexShrink: 0, gap: 14 },
  greet: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  xpChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 36, borderRadius: 18, backgroundColor: '#FFF4E0', borderWidth: 1, borderColor: '#FDE2A8' },
  pad: { paddingHorizontal: 20 },
  learningCard: { padding: 14, gap: 10 },
  learningTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  levelBadge: { backgroundColor: '#FEF3C7', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, flexShrink: 0 },
  learningCountRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  learningBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  learningPracticeBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  banner: { minHeight: 164, borderRadius: radius.md, padding: 18, overflow: 'hidden', justifyContent: 'space-between' },
  bannerControlsWrap: { marginBottom: 6, alignItems: 'flex-end' },
  bannerControls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', maxWidth: '100%', minHeight: 36, borderRadius: 18, paddingHorizontal: 4, backgroundColor: '#F5F6F8', borderWidth: 1, borderColor: '#E8EBF0' },
  bannerControl: { minWidth: 36, height: 44, marginVertical: -4, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  bannerPlayback: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0D2' },
  bannerPlaybackFeedback: { backgroundColor: '#FDE2A8' },
  bannerDots: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1 },
  bannerDotsDivider: { borderLeftWidth: 1, borderLeftColor: '#E0E5EC' },
  bannerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#798497' },
  bannerDotFeedback: { backgroundColor: '#465268' },
  bannerDotActive: { width: 22, backgroundColor: semanticColor.focus },
  bannerCircle: { position: 'absolute', right: -30, top: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.14)' },
  bannerTag: { alignSelf: 'flex-start', backgroundColor: 'rgba(15,23,42,0.72)', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  bannerCta: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  actionGrid: { gap: 10 },
  actionRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  actionAnchor: { flex: 1, minWidth: 0 },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 72,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: '#DFDCD3',
  },
  actionCompact: {
    gap: 9,
    minHeight: 68,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  actionIconCompact: {
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  secondaryTilesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secondaryTileAnchor: { minWidth: 0, flexGrow: 1 },
  secondaryTileHalf: { flexBasis: '47%' },
  secondaryTileThird: { flexBasis: '31%' },
  toolTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 58,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: '#E5E2D9',
  },
  toolIconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  toolTextCol: { flex: 1, minWidth: 0, gap: 1 },
  actionIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  actionText: { flex: 1, minWidth: 0, gap: 2 },
  continue: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.md, backgroundColor: '#0F1B3D' },
  play: { width: 46, height: 46, borderRadius: 23, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  emptyWarCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  emptyWarIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  emptyWarLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', flexShrink: 0 },
  examGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  examItem: { width: '100%', minHeight: 44, alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  examIcon: { width: 54, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  leaderboard: { backgroundColor: palette.ink, borderRadius: radius.md, padding: 18 },
  rankCircle: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center' },
  lbRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8, padding: 6, borderRadius: 12 },
  lbMe: { backgroundColor: 'rgba(245,158,11,0.15)' },
  badge: { position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#B91C1C', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  missionBar: { height: 6, borderRadius: 3, backgroundColor: '#F1F5F9', overflow: 'hidden' },
  missionFill: { height: '100%', borderRadius: 3, backgroundColor: palette.amber },
});
