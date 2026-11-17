import { Ionicons } from '@expo/vector-icons';
import type { BannerDto, ContinueItemDto, ExamDto, HomeDto, HomeSectionDto, TournamentCardDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Image, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { NextGoal } from '../../components/CoinTools';
import { NewcomerGuide } from '../../components/NewcomerGuide';
import { Float, Reveal } from '../../components/Depth';
import { useAppWidth } from '../../components/WebShell';
import { PushPrompt } from '../../components/PushPrompt';
import { RewardsCard } from '../../components/RewardsCard';
import { TournamentCard } from '../../components/TournamentCard';
import { AppText, Avatar, Card, ErrorState, Loading, Screen, SectionHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { storage } from '../../lib/storage';
import { CoinIcon, fmtCoins, useWallet } from '../../components/Wallet';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';

const EXAM_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  briefcase: 'briefcase', landmark: 'business', atom: 'planet', stethoscope: 'medkit', scale: 'library',
  train: 'train', school: 'school', graduation: 'ribbon', trophy: 'trophy', book: 'book',
};

function Banners({ items, width }: { items: BannerDto[]; width: number }) {
  const L = useLocalized();
  // One slide per "page": full content width on phones, capped on wide browser windows. Slides advance on their own.
  const cardW = Math.min(width, 760) - 40;
  const step = cardW + 14;
  const listRef = useRef<FlatList<BannerDto>>(null);
  const [page, setPage] = useState(0);
  const paused = useRef(false);
  const open = (b: BannerDto) => {
    if (b.linkType === 'TOURNAMENT' && b.linkTarget) router.push({ pathname: '/tournament/[slug]', params: { slug: b.linkTarget } });
    else if (b.linkType === 'SERIES' && b.linkTarget) router.push({ pathname: '/series/[slug]', params: { slug: b.linkTarget } });
    else if (b.linkType === 'URL' && b.linkTarget) void Linking.openURL(b.linkTarget);
    else if (b.linkType === 'EXAM') router.push('/arena');
  };
  useEffect(() => {
    if (items.length < 2) return;
    const id = setInterval(() => {
      if (paused.current) return;
      setPage((p) => {
        const next = (p + 1) % items.length;
        listRef.current?.scrollToOffset({ offset: next * step, animated: true });
        return next;
      });
    }, 5000);
    return () => clearInterval(id);
  }, [items.length, step]);
  return (
    <View>
      <FlatList
        ref={listRef}
        horizontal
        data={items}
        keyExtractor={(b) => b.id}
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        snapToAlignment="start"
        decelerationRate="fast"
        onScrollBeginDrag={() => { paused.current = true; }}
        onScrollEndDrag={() => { setTimeout(() => { paused.current = false; }, 8000); }}
        onMomentumScrollEnd={(e) => setPage(Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.x / step))))}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}
        renderItem={({ item: b }) => (
          <Pressable onPress={() => open(b)} style={[styles.banner, { width: cardW, backgroundColor: b.color }]} accessibilityRole="button" accessibilityLabel={L(b.titleEn, b.titleHi) ?? undefined}>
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
          </Pressable>
        )}
      />
      {items.length > 1 && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 }}>
          {items.map((b, i) => <View key={b.id} style={{ width: i === page ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === page ? palette.amber : '#D1D5DB' }} />)}
        </View>
      )}
    </View>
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
      <AppText weight="extrabold" size={15} numberOfLines={1}>{title}</AppText>
      <AppText size={12} muted numberOfLines={2}>{body}</AppText>
    </Pressable>
  );
}

function QuickActions() {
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
        <QuickAction key={x.key} icon={x.icon} color={x.color} title={t(`home.actions.${x.key}`)} body={t(`home.actions.${x.key}Body`)} onPress={x.onPress} />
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


/** First-run checklist: three plain steps so a new student knows what to tap. Hidden once dismissed. */
function GettingStarted() {
  const { t } = useTranslation();
  const { config, user } = useSession();
  const key = `gs-hidden:${user?.id}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => { void storage.get(key).then((v) => setHidden(v === '1')); }, [key]);
  if (hidden) return null;
  const coinsOn = !!config?.['wallet.settings']?.enabled;
  const steps = [
    { n: 1, label: t('gettingStarted.s1'), onPress: () => router.push('/store') },
    ...(coinsOn ? [{ n: 2, label: t('gettingStarted.s2'), onPress: () => router.push('/wallet') }, { n: 3, label: t('gettingStarted.s3'), onPress: () => router.push('/wallet/guide') }] : []),
  ];
  return (
    <View style={styles.start}>
      <AppText weight="extrabold" size={16}>{t('gettingStarted.title')}</AppText>
      {steps.map((x) => (
        <Pressable key={x.n} onPress={x.onPress} style={styles.startRow} accessibilityRole="button">
          <View style={styles.startNum}><AppText weight="extrabold" size={13} color="#FFFFFF">{x.n}</AppText></View>
          <AppText weight="semibold" size={14} style={{ flex: 1 }}>{x.label}</AppText>
          <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
        </Pressable>
      ))}
      <AppText weight="bold" size={12} muted style={{ alignSelf: 'flex-end' }} onPress={() => { setHidden(true); void storage.set(key, '1'); }}>{t('gettingStarted.done')}</AppText>
    </View>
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
    <Pressable style={styles.coinPill} onPress={() => router.push('/wallet')} accessibilityRole="button" accessibilityLabel={t('wallet.title')}>
      <CoinIcon size={18} />
      <AppText weight="extrabold" size={13}>{w.data ? fmtCoins(w.data.wallet.available) : '–'}</AppText>
      <Ionicons name="help-circle-outline" size={16} color="#B45309" onPress={() => router.push('/wallet/guide')} suppressHighlighting accessibilityLabel={t('coinGuide.title', { coin: 'coins' })} />
    </Pressable>
  );
}

/** Reward goal under the daily gift; only when coins are on and the wallet has loaded. */
function HomeGoal() {
  const { config } = useSession();
  const w = useWallet();
  if (!config?.['wallet.settings']?.enabled || !config?.['wallet.settings']?.redemptionsEnabled || !w.data) return null;
  return <View style={[styles.pad, { marginTop: 12 }]}><NextGoal wallet={w.data.wallet} /></View>;
}

function Section({ s, data, width }: { s: HomeSectionDto; data: HomeDto; width: number }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const title = L(s.titleEn, s.titleHi) || s.titleEn;
  switch (s.key) {
    case 'LIVE_TOURNAMENTS':
      return (
        <View style={styles.section}>
          <View style={{ paddingHorizontal: 20 }}><SectionHeader title={title} action={t('common.seeAll')} onAction={() => router.push('/arena')} /></View>
          <TournamentsRail items={data.tournaments} width={width} />
        </View>
      );
    case 'DAILY_MISSIONS':
      if (!data.missions.length) return null;
      return (
        <View style={[styles.section, styles.pad]}>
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
        </View>
      );
    case 'CONTINUE_LEARNING':
      // Shown as a single card at the top of the screen instead.
      return null;
    case 'POPULAR_EXAMS':
      return data.exams.length ? (
        <View style={[styles.section, styles.pad]}>
          <SectionHeader title={title} />
          <Exams items={data.exams} />
        </View>
      ) : null;
    case 'LEADERBOARD': {
      const showLeaderboard = !!config?.['features.flags']?.leaderboards;
      if (showLeaderboard && data.leaderboard.length) {
        return (
          <View style={[styles.section, styles.pad]}>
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
          </View>
        );
      }

      // Leaderboard is deactivated -> Show rich Spotlight of Offers, Quizzes, Series & Tournaments
      return (
        <View style={[styles.section, styles.pad]}>
          <SectionHeader title={L('Featured Opportunities & Spotlight', 'विशेष अवसर और हाइलाइट्स')} />
          <View style={{ gap: 12 }}>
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

            <Pressable onPress={() => router.push('/wallet/referral' as never)} style={[styles.spotlightCard, { borderColor: '#FDE68A', backgroundColor: '#FFFDF5' }]} accessibilityRole="button">
              <View style={[styles.spotlightIcon, { backgroundColor: '#FDE68A' }]}>
                <Ionicons name="people" size={22} color="#92400E" />
              </View>
              <View style={{ flex: 1 }}>
                <AppText weight="extrabold" size={15}>{L('Refer & Earn (3-Level Commissions)', 'रेफ़र करें और कमाएँ (3-स्तरीय कमीशन)')}</AppText>
                <AppText size={12} color="#92400E" style={{ marginTop: 2 }}>{L('Earn up to 6% (3% + 2% + 1%) lifetime withdrawal commissions', 'आजीवन 6% (3% + 2% + 1%) निकासी कमीशन पाएँ')}</AppText>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
            </Pressable>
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
  const { data, error, isLoading, refetch, isRefetching } = useQuery({ queryKey: ['home'], queryFn: () => api<HomeDto>('/v1/home'), refetchInterval: 30_000 });
  const firstName = user?.displayName.split(' ')[0] ?? '';

  return (
    <Screen>
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={styles.logo}><Ionicons name="trophy" size={20} color="#FFFFFF" /></View>
          <AppText weight="extrabold" size={20}>Test<AppText weight="extrabold" size={20} color={palette.amber}>wise</AppText></AppText>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <CoinPill />
          <Pressable style={styles.iconBtn} onPress={() => router.push('/notifications')} accessibilityRole="button" accessibilityLabel={t('notifications.title')}>
            <Ionicons name="notifications-outline" size={20} color="#6B7280" />
            {!!data?.unreadNotifications && <View style={styles.badge}><AppText weight="extrabold" size={9} color="#FFFFFF">{data.unreadNotifications > 9 ? '9+' : data.unreadNotifications}</AppText></View>}
          </Pressable>
        </View>
      </View>

      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <ScrollView refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={palette.amber} />} contentContainerStyle={{ paddingBottom: 32 }}>
          <Reveal style={[styles.pad, { marginTop: 4 }]} from={10}>
            <View style={styles.greet}>
              <View style={{ flex: 1 }}>
                <AppText weight="extrabold" size={24} numberOfLines={2} accessibilityRole="header">{t('home.hello', { name: firstName })}</AppText>
                <AppText muted size={15} style={{ marginTop: 2 }}>{t('home.headline')}</AppText>
              </View>
              <Float distance={6} duration={3000} rotate={3}>
                <View style={styles.xpChip} accessibilityLabel={`${data.xp} XP`}>
                  <Ionicons name="flash" size={16} color={palette.amberDark} />
                  <AppText weight="extrabold" size={13} color={palette.amberDark}>{data.xp} XP</AppText>
                </View>
              </Float>
            </View>
          </Reveal>
          {/* Promo carousel (images, ads, announcements) managed from Admin → CMS → Carousel banners. */}
          {data.banners.length > 0 && <View style={{ marginTop: 14 }}><Banners items={data.banners} width={width} /></View>}
          <View style={[styles.pad, { marginTop: 12 }]}><NewcomerGuide page="home" /></View>
          {/* Unfinished work first; the first-run checklist only matters until the student has started something. */}
          {data.continueLearning[0] && <View style={[styles.pad, { marginTop: 16 }]}><ContinueCard c={data.continueLearning[0]} /></View>}
          <View style={[styles.pad, { marginTop: 16 }]}><GettingStarted /></View>
          <Reveal style={[styles.pad, { marginTop: 16 }]} delay={150}><QuickActions /></Reveal>
          <View style={[styles.pad, { marginTop: 16 }]}><RewardsCard compact /></View>
          <HomeGoal />
          <View style={[styles.pad, { marginTop: 12 }]}><PushPrompt /></View>
          {data.sections.map((s) => <Section key={s.key} s={s} data={data} width={width} />)}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  logo: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F6F7F9', alignItems: 'center', justifyContent: 'center' },
  coinPill: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, backgroundColor: '#FFFBEB', paddingHorizontal: 12, borderRadius: 22 },
  greet: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  xpChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 36, borderRadius: 18, backgroundColor: '#FFF4E0', borderWidth: 1, borderColor: '#FDE2A8' },
  pad: { paddingHorizontal: 20 },
  start: { gap: 6, padding: 16, borderRadius: radius.lg, backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#A7F3D0' },
  startRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, minHeight: 44 },
  startNum: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.green, alignItems: 'center', justifyContent: 'center' },
  section: { marginTop: 28 },
  banner: { height: 172, borderRadius: radius.lg, padding: 20, overflow: 'hidden', justifyContent: 'space-between' },
  bannerCircle: { position: 'absolute', right: -30, top: -30, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.14)' },
  bannerTag: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  bannerCta: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  action: { width: '48.5%', minHeight: 132, padding: 14, gap: 4, borderRadius: radius.lg, backgroundColor: '#F6F7F9', borderWidth: 1, borderColor: '#EEF0F3' },
  actionIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  continue: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: '#0F1B3D' },
  play: { width: 52, height: 52, borderRadius: 26, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  examGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  examItem: { width: '25%', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  examIcon: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  leaderboard: { backgroundColor: palette.ink, borderRadius: radius.lg, padding: 20 },
  rankCircle: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center' },
  spotlightCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#F1F2F4', shadowColor: '#0F172A', shadowOpacity: 0.04, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  spotlightIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  lbRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8, padding: 6, borderRadius: 12 },
  lbMe: { backgroundColor: 'rgba(245,158,11,0.15)' },
  badge: { position: 'absolute', top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: palette.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  missionBar: { height: 6, borderRadius: 3, backgroundColor: '#F1F2F4', overflow: 'hidden' },
  missionFill: { height: '100%', borderRadius: 3, backgroundColor: palette.amber },
});
