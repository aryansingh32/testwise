import { Ionicons } from '@expo/vector-icons';
import { levelForXp } from '@testwise/shared';
import type { BannerDto, ContinueItemDto, EventAdDto, ExamDto, HomeDto, HomeSectionDto, TournamentCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Dimensions, FlatList, Image, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { NextGoal } from '../../components/CoinTools';
import { PetHelpButton } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { useReducedMotion } from '../../components/Motion';
import { useAppWidth, useWindowClass } from '../../components/WebShell';
import { PushPrompt } from '../../components/PushPrompt';
import { RewardsCard } from '../../components/RewardsCard';
import { TournamentCard } from '../../components/TournamentCard';
import { AppText, Avatar, Card, ErrorState, Loading, Screen, SectionHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { storage } from '../../lib/storage';
import { CoinIcon, fmtCoins, useWallet } from '../../components/Wallet';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette, radius, semanticColor } from '../../theme/tokens';

const EXAM_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  briefcase: 'briefcase', landmark: 'business', atom: 'planet', stethoscope: 'medkit', scale: 'library',
  train: 'train', school: 'school', graduation: 'ribbon', trophy: 'trophy', book: 'book',
};

const BANNER_PLAYBACK_KEY = 'home_banner_playback';
const BANNER_INTERVAL_MS = 6000;

function Banners({ items, width, eventAds = false }: { items: BannerDto[]; width: number; eventAds?: boolean }) {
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
  const cardW = Math.max(1, (eventAds && items.length === 1 ? viewportWidth : Math.min(viewportWidth, 760)) - 40);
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
    <View ref={region} testID={eventAds ? 'home-event-ads' : 'home-banners'} role="region" aria-label={t(eventAds ? 'home.eventAds' : 'home.banners')} onLayout={(event) => setViewport(event.nativeEvent.layout.width)}>
      {hasSlides && (
        <View style={[styles.bannerControlsWrap, { width: cardW }]}>
          <View style={styles.bannerControls}>
            {canRotate && (
              <Pressable accessibilityRole="button" accessibilityLabel={t(playing ? 'home.pauseBanners' : 'home.playBanners')} disabled={playback === 'loading'} onPress={togglePlayback} style={styles.bannerControl}>
                {({ pressed }) => (
                  <View style={[styles.bannerPlayback, pressed && styles.bannerPlaybackFeedback]}>
                    <Ionicons name={playing ? 'pause' : 'play'} size={15} color={semanticColor.actionText} />
                  </View>
                )}
              </Pressable>
            )}
            <View style={[styles.bannerDots, canRotate && styles.bannerDotsDivider]}>
              {items.map((banner, i) => {
                const active = i === currentPage;
                return (
                  <Pressable key={banner.id} accessibilityRole="button" accessibilityLabel={t('home.showBanner', { title: L(banner.titleEn, banner.titleHi) })} aria-pressed={active} accessibilityState={{ selected: active }} onPress={() => goTo(i)} style={styles.bannerControl}>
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
        contentContainerStyle={{ paddingLeft: 20, paddingRight: Math.max(20, viewportWidth - cardW - 20), gap: 14 }}
        renderItem={({ item: b }) => {
          const style = [styles.banner, { width: cardW, backgroundColor: b.color }];
          const actionable = b.linkType === 'EXAM' || (b.linkType !== 'NONE' && !!b.linkTarget);
          const content = <>
            {b.imageUrl ? (
              <>
                <Image source={{ uri: b.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                {/* Readability scrim for the overlaid text; an image-only ad can leave tag/subtitle/button empty. */}
                <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.28)' }]} />
              </>
            ) : (
              <>
                <View style={styles.bannerCircle} />
                <View style={[styles.bannerCircle, { right: 40, top: 90, width: 90, height: 90, opacity: 0.6 }]} />
              </>
            )}
            <View style={{ width: '75%' }}>
              {b.tagEn && (
                <View style={styles.bannerTag}>
                  <AppText weight="bold" size={10} color="#FFFFFF" style={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>{L(b.tagEn, b.tagHi)}</AppText>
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
          </>;
          return actionable ? (
            <Pressable testID="home-banner-slide" onPress={() => open(b)} style={({ pressed }) => [...style, pressed && { opacity: 0.92 }]} accessibilityRole="button" accessibilityLabel={L(b.titleEn, b.titleHi) ?? undefined}>{content}</Pressable>
          ) : <View testID="home-banner-slide" style={style}>{content}</View>;
        }}
      />
    </View>
  );
}

function EventAds({ items, receivedAt, width }: { items: EventAdDto[]; receivedAt: number; width: number }) {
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
    <PetAnchor id="home.event_ads" style={{ marginTop: 16 }}>
      <View style={[styles.pad, { marginBottom: 8 }]}>
        <AppText variant="section">{t('home.eventAds')}</AppText>
      </View>
      <Banners items={visible} width={width} eventAds />
    </PetAnchor>
  );
}

function TournamentsRail({ items, width }: { items: TournamentCardDto[]; width: number }) {
  const { t } = useTranslation();
  if (!items.length) return <AppText muted style={{ paddingHorizontal: 20 }}>{t('home.noTournaments')}</AppText>;
  const cardW = Math.min(width * 0.78, 360);
  return (
    <FlatList
      horizontal
      data={items}
      keyExtractor={(i) => i.id}
      showsHorizontalScrollIndicator={false}
      snapToInterval={cardW + 14}
      decelerationRate="fast"
      contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}
      renderItem={({ item }) => <TournamentCard t={item} width={cardW} />}
    />
  );
}

function Exams({ items }: { items: ExamDto[] }) {
  const L = useLocalized();
  return (
    <View style={styles.examGrid}>
      {items.slice(0, 8).map((e) => (
        <Pressable key={e.id} style={styles.examItem} onPress={() => router.push({ pathname: '/arena', params: { exam: e.id } })} accessibilityRole="button">
          <View style={[styles.examIcon, { backgroundColor: e.color + '1A' }]}>
            <Ionicons name={EXAM_ICONS[e.icon] ?? 'book'} size={22} color={e.color} />
          </View>
          <AppText weight="bold" size={11} muted numberOfLines={1} style={{ textAlign: 'center' }}>{L(e.nameEn, e.nameHi)}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

type IconName = keyof typeof Ionicons.glyphMap;
interface Tile { key: string; icon: IconName; color: string; onPress: () => void }

/** One big, plain-language shortcut. The home screen leads with these so a first-time student knows where to tap. */
function QuickAction({ icon, color, title, body, onPress }: { icon: IconName; color: string; title: string; body: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={`${title}. ${body}`}>
      <View style={[styles.actionIcon, { backgroundColor: color }]}><Ionicons name={icon} size={24} color="#FFFFFF" /></View>
      <AppText variant="card">{title}</AppText>
      <AppText size={14} muted>{body}</AppText>
    </Pressable>
  );
}

function QuickActions({ expanded }: { expanded: boolean }) {
  const { t } = useTranslation();
  const { config } = useSession();
  const flags = config?.['features.flags'];
  // Most useful first; whatever the admin has switched off drops out, and the grid keeps the first four.
  const tiles = ([
    flags?.store !== false && { key: 'practice', icon: 'book' as const, color: palette.blue, onPress: () => router.push('/store') },
    flags?.tournaments !== false && { key: 'contest', icon: 'trophy' as const, color: palette.amber, onPress: () => router.push('/arena') },
    flags?.duels !== false && { key: 'battle', icon: 'flash' as const, color: palette.violet, onPress: () => router.push({ pathname: '/arena', params: { tab: 'duels' } }) },
    { key: 'mistakes', icon: 'refresh' as const, color: palette.green, onPress: () => router.push('/mistakes') },
    { key: 'results', icon: 'document-text' as const, color: '#0EA5E9', onPress: () => router.push('/tests') },
  ] as (Tile | false)[])
    .filter((x): x is Tile => !!x)
    .slice(0, 4);
  return (
    <View style={styles.actionGrid}>
      {tiles.map((x) => (
        <PetAnchor id={`home.${x.key}`} key={x.key} style={{ width: expanded ? '23.8%' : '48.5%' }}>
          <QuickAction icon={x.icon} color={x.color} title={t(`home.actions.${x.key}`)} body={t(`home.actions.${x.key}Body`)} onPress={x.onPress} />
        </PetAnchor>
      ))}
    </View>
  );
}

function ContinueCard({ c }: { c: ContinueItemDto }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const pct = c.total ? Math.round((c.progress / c.total) * 100) : 0;
  return (
    <Pressable
      onPress={() => (c.attemptId ? router.push({ pathname: '/exam/[attemptId]', params: { attemptId: c.attemptId } }) : router.push({ pathname: '/series/[slug]', params: { slug: c.seriesSlug! } }))}
      style={({ pressed }) => [styles.continue, pressed && { opacity: 0.9 }]}
      accessibilityRole="button"
    >
      <View style={{ flex: 1, gap: 6 }}>
        <AppText weight="semibold" size={12} color="rgba(255,255,255,0.75)">{t('home.continue')}</AppText>
        <AppText weight="extrabold" size={16} color="#FFFFFF" numberOfLines={2}>{L(c.titleEn, c.titleHi)}</AppText>
        <View style={[styles.missionBar, { backgroundColor: 'rgba(255,255,255,0.15)' }]}><View style={[styles.missionFill, { width: `${pct}%`, backgroundColor: palette.green }]} /></View>
        <AppText size={11} color="rgba(255,255,255,0.75)">{t('home.progress', { done: c.progress, total: c.total })}</AppText>
      </View>
      <View style={styles.play}><Ionicons name="play" size={22} color={palette.ink} /></View>
    </Pressable>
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
  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <AppText variant="section">{t('home.learning.title')}</AppText>
        <AppText weight="bold" color="#92400E">{t('home.learning.level', { level: level.level })}</AppText>
      </View>
      <AppText>{t('home.learning.daily', { count: answered, goal })}</AppText>
      <View accessibilityRole="progressbar" accessibilityLabel={t('home.learning.title')} accessibilityValue={{ min: 0, max: goal, now: Math.min(answered, goal) }} style={styles.missionBar}>
        <View style={[styles.missionFill, { width: `${Math.min(100, answered / goal * 100)}%`, backgroundColor: answered >= goal ? palette.green : palette.amber }]} />
      </View>
      <AppText size={12} muted>{answered >= goal ? t('home.learning.goalDone') : t('home.learning.submittedOnly')}</AppText>
      <AppText size={12} muted>{t('home.learning.nextLevel', { xp: Math.max(0, level.xpForNext - level.xpIntoLevel) })}</AppText>
      <Pressable accessibilityRole="button" onPress={() => router.push(config?.['features.flags']?.store ? '/store' : '/tests')} style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText weight="bold" color="#92400E">{config?.['features.flags']?.store ? t('home.learning.practice') : t('myTests.title')}</AppText>
      </Pressable>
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
  return (
    <View style={styles.coinPill}>
      <Pressable style={styles.balanceLink} onPress={() => router.push('/wallet')} accessibilityRole="button" accessibilityLabel={t('wallet.title')}>
        <CoinIcon size={18} />
        <AppText weight="extrabold" size={13}>{w.data ? fmtCoins(w.data.wallet.available) : '–'}</AppText>
      </Pressable>
      <Pressable style={styles.coinHelp} onPress={() => router.push('/wallet/guide')} accessibilityRole="button" accessibilityLabel={t('coinGuide.title', { coin: 'coins' })}>
        <Ionicons name="help-circle-outline" size={16} color="#B45309" />
      </Pressable>
    </View>
  );
}

/** Prominent free-coin referral card shown directly on Home whenever referrals are enabled. */
function HomeReferralCard() {
  const L = useLocalized();
  const { config } = useSession();
  const wallet = config?.['wallet.settings'];
  const refCfg = config?.['referral.settings'];
  if (!wallet?.enabled || !wallet.automaticCoinGrantsEnabled || !refCfg?.enabled) return null;
  const commissionTotal = refCfg.tierAPercent + refCfg.tierBPercent + refCfg.tierCPercent;
  const bonus = refCfg.referrerSignupBonusCoins;
  const subtitleEn =
    bonus > 0 && commissionTotal > 0
      ? `Earn ${bonus} free coins per friend + up to ${commissionTotal}% across 3 active referral tiers!`
      : bonus > 0
        ? `Earn ${bonus} free coins when a friend joins with your invite code!`
        : 'Invite friends and earn active 3-tier referral rewards on qualifying activity!';
  const subtitleHi =
    bonus > 0 && commissionTotal > 0
      ? `हर दोस्त पर ${bonus} मुफ़्त कॉइन + 3 सक्रिय स्तरों में ${commissionTotal}% तक कमीशन कमाएँ!`
      : bonus > 0
        ? `आपके कोड से जुड़ने वाले हर दोस्त पर ${bonus} मुफ़्त कॉइन पाएँ!`
        : 'दोस्तों को आमंत्रित करें और पात्र गतिविधि पर मुफ़्त कॉइन कमाएँ!';

  return (
    <View style={[styles.pad, { marginTop: 16 }]}>
      <PetAnchor id="home.referral">
        <Pressable
          onPress={() => router.push('/wallet/referral' as never)}
          style={({ pressed }) => [styles.referralBanner, pressed && { opacity: 0.9 }]}
          accessibilityRole="button"
          accessibilityLabel={L('Refer & Earn Free Coins', 'रेफ़र करें और मुफ़्त कॉइन कमाएँ')}
        >
          <View style={styles.referralBadgeIcon}>
            <Ionicons name="people" size={22} color="#92400E" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <AppText weight="extrabold" size={15} color="#1E293B">
                {L('Refer Friends · Get Free Coins', 'दोस्तों को बुलाएँ · मुफ़्त कॉइन पाएँ')}
              </AppText>
              <View style={styles.freeTag}>
                <AppText weight="extrabold" size={10} color="#065F46">
                  {L('FREE COINS', 'मुफ़्त कॉइन')}
                </AppText>
              </View>
            </View>
            <AppText size={12} color="#78350F" style={{ marginTop: 3 }}>
              {L(subtitleEn, subtitleHi)}
            </AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#92400E" />
        </Pressable>
      </PetAnchor>
    </View>
  );
}

/** Reward goal under the daily gift; only when coins are on and the wallet has loaded. */
function HomeGoal() {
  const { config } = useSession();
  const w = useWallet();
  if (!config?.['wallet.settings']?.enabled || !config?.['wallet.settings']?.redemptionsEnabled || !w.data) return null;
  return <PetAnchor id="home.goal" style={[styles.pad, { marginTop: 12 }]}><NextGoal wallet={w.data.wallet} /></PetAnchor>;
}

function Section({ s, data, width }: { s: HomeSectionDto; data: HomeDto; width: number }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const title = L(s.titleEn, s.titleHi) || s.titleEn;
  switch (s.key) {
    case 'LIVE_TOURNAMENTS':
      return (
        <PetAnchor id="home.tournaments" style={styles.section}>
          <View style={{ paddingHorizontal: 20 }}><SectionHeader title={title} action={t('common.seeAll')} onAction={() => router.push('/arena')} /></View>
          <TournamentsRail items={data.tournaments} width={width} />
        </PetAnchor>
      );
    case 'DAILY_MISSIONS':
      if (!data.missions.length) return null;
      return (
        <PetAnchor id="home.missions" style={[styles.section, styles.pad]}>
          <SectionHeader title={title} />
          <Card style={{ gap: 14 }}>
            {data.missions.map((m) => (
              <View key={m.id} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name={m.done ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={m.done ? palette.green : '#D1D5DB'} />
                  <AppText weight="semibold" size={14} style={{ flex: 1 }}>{L(m.titleEn, m.titleHi)}</AppText>
                  <AppText weight="bold" size={12} color={m.done ? palette.green : palette.amber}>{m.done ? t('missions.done') : `+${m.xp} XP`}</AppText>
                </View>
                {!m.done && m.target > 1 && (
                  <View style={styles.missionBar}><View style={[styles.missionFill, { width: `${(m.progress / m.target) * 100}%` }]} /></View>
                )}
              </View>
            ))}
          </Card>
        </PetAnchor>
      );
    case 'CONTINUE_LEARNING':
      // Shown as a single card at the top of the screen instead.
      return null;
    case 'POPULAR_EXAMS':
      return data.exams.length ? (
        <PetAnchor id="home.exams" style={[styles.section, styles.pad]}>
          <SectionHeader title={title} />
          <Exams items={data.exams} />
        </PetAnchor>
      ) : null;
    case 'LEADERBOARD': {
      const showLeaderboard = !!config?.['features.flags']?.leaderboards;
      if (showLeaderboard && data.leaderboard.length) {
        return (
          <PetAnchor id="home.leaderboard" style={[styles.section, styles.pad]}>
            <View style={styles.leaderboard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="trophy" size={20} color={palette.amber} />
                  <AppText weight="extrabold" size={17} color="#FFFFFF">{title}</AppText>
                </View>
                <AppText size={11} color="rgba(255,255,255,0.6)" weight="bold">TOP CHAMPIONS</AppText>
              </View>
              {data.leaderboard.slice(0, 5).map((e, i) => (
                <View key={e.userId} style={[styles.lbRow, e.isMe && styles.lbMe]}>
                  <View style={[styles.rankCircle, i === 0 && { backgroundColor: palette.amber }, i === 1 && { backgroundColor: '#94A3B8' }, i === 2 && { backgroundColor: '#B45309' }]}>
                    <AppText weight="extrabold" size={11} color={i === 0 ? palette.ink : '#FFFFFF'}>{e.rank}</AppText>
                  </View>
                  <Avatar name={e.displayName} size={34} ring={i} />
                  <AppText weight="semibold" size={14} color="#FFFFFF" style={{ flex: 1 }} numberOfLines={1}>{e.displayName}</AppText>
                  <AppText weight="extrabold" size={13} color={palette.amber}>{e.points} XP</AppText>
                </View>
              ))}
            </View>
          </PetAnchor>
        );
      }

      // Leaderboard is deactivated -> Show rich Spotlight of Offers, Quizzes, Series & Tournaments
      return (
        <View style={[styles.section, styles.pad]}>
          <SectionHeader title={L('Featured Opportunities & Spotlight', 'विशेष अवसर और हाइलाइट्स')} />
          <View style={{ gap: 12 }}>
            <PetAnchor id="home.spotlight_duels">
              <Pressable onPress={() => router.push('/arena')} style={styles.spotlightCard} accessibilityRole="button">
                <View style={[styles.spotlightIcon, { backgroundColor: '#EFF6FF' }]}>
                  <Ionicons name="flash" size={22} color="#2563EB" />
                </View>
                <View style={{ flex: 1 }}>
                  <AppText weight="extrabold" size={15}>{L('Live 1v1 Battle Quizzes', 'लाइव 1v1 मुकाबला क्विज़')}</AppText>
                  <AppText size={12} muted style={{ marginTop: 2 }}>{L('Challenge peers in real-time, climb Elo leagues & win coins', 'साथियों से मुकाबला करें, ईएलओ लीग चढ़ें और कॉइन जीतें')}</AppText>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </Pressable>
            </PetAnchor>

            <PetAnchor id="home.spotlight_series">
              <Pressable onPress={() => router.push('/store')} style={styles.spotlightCard} accessibilityRole="button">
                <View style={[styles.spotlightIcon, { backgroundColor: '#FEF3C7' }]}>
                  <Ionicons name="library" size={22} color="#D97706" />
                </View>
                <View style={{ flex: 1 }}>
                  <AppText weight="extrabold" size={15}>{L('Exam Practice Test Series', 'परीक्षा अभ्यास टेस्ट सीरीज़')}</AppText>
                  <AppText size={12} muted style={{ marginTop: 2 }}>{L('Full-length simulated mocks with instant detailed answer keys', 'विस्तृत उत्तर कुंजी और विश्लेषण के साथ पूर्ण मॉक टेस्ट')}</AppText>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </Pressable>
            </PetAnchor>

            <PetAnchor id="home.spotlight_tournaments">
              <Pressable onPress={() => router.push('/arena')} style={styles.spotlightCard} accessibilityRole="button">
                <View style={[styles.spotlightIcon, { backgroundColor: '#ECFDF5' }]}>
                  <Ionicons name="trophy" size={22} color="#059669" />
                </View>
                <View style={{ flex: 1 }}>
                  <AppText weight="extrabold" size={15}>{L('Mega Prize Tournaments', 'मेगा पुरस्कार प्रतियोगिताएँ')}</AppText>
                  <AppText size={12} muted style={{ marginTop: 2 }}>{L('Compete state-wide and nationally for verified cash prize pools', 'नकद पुरस्कार और छात्रवृत्ति के लिए प्रतिस्पर्धा करें')}</AppText>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </Pressable>
            </PetAnchor>

            {config?.['wallet.settings']?.enabled && config['wallet.settings'].automaticCoinGrantsEnabled && config['referral.settings']?.enabled && (
              <PetAnchor id="home.spotlight_referral">
                <Pressable onPress={() => router.push('/wallet/referral' as never)} style={[styles.spotlightCard, { borderColor: '#FDE68A', backgroundColor: '#FFFDF5' }]} accessibilityRole="button">
                  <View style={[styles.spotlightIcon, { backgroundColor: '#FDE68A' }]}>
                    <Ionicons name="people" size={22} color="#92400E" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppText weight="extrabold" size={15}>{L('Refer & Earn (3-Level Commissions)', 'रेफ़र करें और कमाएँ (3-स्तरीय कमीशन)')}</AppText>
                    <AppText size={12} color="#92400E" style={{ marginTop: 2 }}>{L('View your invite code and current referral rewards', 'अपना निमंत्रण कोड और मौजूदा रेफ़रल पुरस्कार देखें')}</AppText>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
                </Pressable>
              </PetAnchor>
            )}
          </View>
        </View>
      );
    }
    default:
      return null;
  }
}

export default function Home() {
  const { t } = useTranslation();
  const { user } = useSession();
  const width = useAppWidth();
  const expanded = useWindowClass() === 'expanded';
  const { data, dataUpdatedAt, error, isLoading, refetch, isRefetching } = useQuery({ queryKey: ['home'], queryFn: () => api<HomeDto>('/v1/home'), refetchInterval: 30_000 });
  const firstName = user?.displayName.split(' ')[0] ?? '';

  return (
    <Screen>
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={styles.logo}><Ionicons name="trophy" size={20} color="#FFFFFF" /></View>
          <AppText weight="extrabold" size={20}>Test<AppText weight="extrabold" size={20} color={palette.amber}>wise</AppText></AppText>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <PetAnchor id="home.coins"><CoinPill /></PetAnchor>
          <PetAnchor id="home.notifications">
            <Pressable style={styles.iconBtn} onPress={() => router.push('/notifications')} accessibilityRole="button" accessibilityLabel={t('notifications.title')}>
              <Ionicons name="notifications-outline" size={20} color="#6B7280" />
              {!!data?.unreadNotifications && <View style={styles.badge}><AppText weight="extrabold" size={9} color="#FFFFFF">{data.unreadNotifications > 9 ? '9+' : data.unreadNotifications}</AppText></View>}
            </Pressable>
          </PetAnchor>
        </View>
      </View>

      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <ScrollView refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={palette.amber} />} contentContainerStyle={{ paddingBottom: 32 }}>
          <View style={[styles.pad, { marginTop: 4 }]}>
            <View style={styles.greet}>
              <View style={{ flex: 1 }}>
                <View style={{flexDirection:'row',alignItems:'center'}}><AppText weight="extrabold" size={24} numberOfLines={2} accessibilityRole="header" style={{flexShrink:1}}>{t('home.hello', { name: firstName })}</AppText><PetAnchor id="home.greeting" style={{width:64,height:48,flexShrink:0}} /></View>
                <AppText muted size={15} style={{ marginTop: 2 }}>{t('home.headline')}</AppText>
              </View>
              <PetAnchor id="home.xp">
                <View style={styles.xpChip} accessibilityLabel={`${data.xp} XP`}>
                  <Ionicons name="flash" size={16} color="#92400E" />
                  <AppText weight="extrabold" size={13} color="#92400E">{data.xp} XP</AppText>
                </View>
              </PetAnchor>
            </View>
          </View>
          <View style={[styles.pad, { marginTop: 16 }]}><PetAnchor id="home.daily_progress"><LearningProgress data={data} /></PetAnchor></View>
          {!!data.eventAds?.length && <EventAds items={data.eventAds} receivedAt={dataUpdatedAt} width={width} />}
          {data.continueLearning[0] && <View style={[styles.pad, { marginTop: 16 }]}><PetAnchor id="home.continue"><ContinueCard c={data.continueLearning[0]} /></PetAnchor></View>}
          <View style={[styles.pad, { marginTop: 16 }]}><QuickActions expanded={expanded} /></View>
          <View style={[styles.pad, { marginTop: 12 }]}><PetAnchor id="home.overview"><PetHelpButton /></PetAnchor></View>
          <HomeReferralCard />
          {data.banners.length > 0 && <PetAnchor id="home.banners" style={{ marginTop: 14 }}><Banners items={data.banners} width={width} /></PetAnchor>}
          <View style={[styles.pad, { marginTop: 16 }]}><PetAnchor id="home.rewards"><RewardsCard compact /></PetAnchor></View>
          <HomeGoal />
          <View style={[styles.pad, { marginTop: 12 }]}><PetAnchor id="home.push"><PushPrompt /></PetAnchor></View>
          {data.sections.map((s) => <Section key={s.key} s={s} data={data} width={width} />)}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingVertical: 12 },
  logo: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#F6F7F9', alignItems: 'center', justifyContent: 'center' },
  coinPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFBEB', borderRadius: 22 },
  balanceLink: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 48, paddingLeft: 12, paddingRight: 4, borderRadius: 22 },
  coinHelp: { width: 48, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  greet: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  xpChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 36, borderRadius: 18, backgroundColor: '#FFF4E0', borderWidth: 1, borderColor: '#FDE2A8' },
  pad: { paddingHorizontal: 20 },
  section: { marginTop: 28 },
  banner: { height: 172, borderRadius: radius.lg, padding: 20, overflow: 'hidden', justifyContent: 'space-between' },
  bannerControlsWrap: { marginLeft: 20, marginBottom: 8, alignItems: 'flex-end' },
  bannerControls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', maxWidth: '100%', borderRadius: 24, paddingHorizontal: 3, backgroundColor: '#F5F6F8', borderWidth: 1, borderColor: '#E8EBF0' },
  bannerControl: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  bannerPlayback: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0D2' },
  bannerPlaybackFeedback: { backgroundColor: '#FDE2A8' },
  bannerDots: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1 },
  bannerDotsDivider: { borderLeftWidth: 1, borderLeftColor: '#E0E5EC' },
  bannerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#798497' },
  bannerDotFeedback: { backgroundColor: '#465268' },
  bannerDotActive: { width: 23, backgroundColor: semanticColor.focus },
  bannerCircle: { position: 'absolute', right: -30, top: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.14)' },
  bannerTag: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  bannerCta: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  action: { width: '100%', minHeight: 132, padding: 16, gap: 6, borderRadius: radius.md, backgroundColor: '#F6F7F9', borderWidth: 1, borderColor: '#EEF0F3' },
  actionIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  continue: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: '#0F1B3D' },
  play: { width: 52, height: 52, borderRadius: 26, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  examGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  examItem: { width: '25%', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  examIcon: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  leaderboard: { backgroundColor: palette.ink, borderRadius: radius.lg, padding: 20 },
  rankCircle: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center' },
  spotlightCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB' },
  spotlightIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  lbRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8, padding: 6, borderRadius: 12 },
  lbMe: { backgroundColor: 'rgba(245,158,11,0.15)' },
  badge: { position: 'absolute', top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: palette.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  missionBar: { height: 6, borderRadius: 3, backgroundColor: '#F1F2F4', overflow: 'hidden' },
  missionFill: { height: '100%', borderRadius: 3, backgroundColor: palette.amber },
  referralBanner: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: '#FFFBEB', borderWidth: 1.5, borderColor: '#FDE68A' },
  referralBadgeIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#FDE68A', alignItems: 'center', justifyContent: 'center' },
  freeTag: { backgroundColor: '#D1FAE5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
});
