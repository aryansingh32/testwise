import { Ionicons } from '@expo/vector-icons';
import type {
  DuelCategorySummaryDto,
  HomeDto,
  HomeSectionDto,
  PaidDuelOfferDto,
  TournamentCardDto,
} from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useIsFocused } from 'expo-router';
import { memo, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { NextGoal } from '../../components/CoinTools';
import { CoinIcon } from '../../components/CoinIcon';
import { PushPrompt } from '../../components/PushPrompt';
import { RewardsCard } from '../../components/RewardsCard';
import { SeriesCard } from '../../components/SeriesCard';
import { TournamentCard } from '../../components/TournamentCard';
import { fmtCoins, useWallet } from '../../components/Wallet';
import { useAppWidth, useWindowClass } from '../../components/WebShell';
import { MyBookingsSection } from '../../components/compete/MyBookingsSection';
import { HomeExamsGrid } from '../../components/home/HomeExamsGrid';
import { HomeHubStrip } from '../../components/home/HomeHubStrip';
import { HomeProgressionHero } from '../../components/home/HomeProgressionHero';
import { HomePromoCarousel } from '../../components/home/HomePromoCarousel';
import { HomeWalletCard } from '../../components/home/HomeWalletCard';
import { ProgressBar } from '../../components/home/ProgressBar';
import { AppText, Avatar, Card, ErrorState, Loading, MIN_TOUCH_TARGET, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { duelSocket } from '../../lib/duelSocket';
import { useLocalized } from '../../lib/format';
import { resolveCategoryIcon } from '../../lib/icons';
import { resolveTierInk } from '../../lib/progression';
import { useSession } from '../../lib/session';
import { syncServerClock } from '../../lib/stakeBookingStore';
import { PetHelpButton, usePetAvailable, usePetPage } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { usePetScrollContainer } from '../../pet/scroll';
import { arenaLight, obsidian, palette, radius, semanticColor } from '../../theme/tokens';

const EditorialSectionHead = memo(function EditorialSectionHead({
  title,
  badge,
  subtitle,
  actionLabel,
  onAction,
  actionAnchorId,
}: {
  title: string;
  badge?: string | null;
  subtitle?: string | null;
  actionLabel?: string | null;
  onAction?: () => void;
  actionAnchorId?: string;
}) {
  return (
    <View style={styles.sectionHead}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <AppText variant="section" color={arenaLight.text} numberOfLines={2}>
            {title}
          </AppText>
          {badge ? (
            <View style={styles.sectionBetaPill}>
              <AppText weight="extrabold" size={9.5} color="#92400E" style={{ letterSpacing: 0.6 }}>
                {badge.toUpperCase()}
              </AppText>
            </View>
          ) : null}
        </View>
        {subtitle ? (
          <AppText size={12.5} color={arenaLight.textMuted} numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        actionAnchorId ? (
          <PetAnchor id={actionAnchorId} route="/home" funnel="contest">
            <Pressable
              onPress={onAction}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              style={styles.seeAllBtn}
            >
              <AppText weight="bold" size={13} color="#92400E" style={{ textAlign: 'right' }}>
                {actionLabel} ›
              </AppText>
            </Pressable>
          </PetAnchor>
        ) : (
          <Pressable
            onPress={onAction}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            style={styles.seeAllBtn}
          >
            <AppText weight="bold" size={13} color="#92400E" style={{ textAlign: 'right' }}>
              {actionLabel} ›
            </AppText>
          </Pressable>
        )
      ) : null}
    </View>
  );
});

const TournamentsSection = memo(function TournamentsSection({
  section,
  items,
  width,
  edgePadding = 20,
}: {
  section: HomeSectionDto;
  items: TournamentCardDto[];
  width: number;
  edgePadding?: number;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const duelsEnabled = config?.['features.flags']?.duels !== false;
  const maxItems = section.maxItems ?? 6;
  const visibleItems = items.slice(0, maxItems);
  const useGrid = section.layoutVariant === 'GRID' && width >= 620;

  if (!visibleItems.length) {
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

  if (useGrid) {
    return (
      <View style={[styles.twoColGrid, { paddingHorizontal: edgePadding }]}>
        {visibleItems.map((item) => (
          <View key={item.id} style={styles.twoColCell}>
            <PetAnchor
              id={`home.tournament_${item.slug}`}
              route="/home"
              label={L(item.titleEn, item.titleHi) ?? item.titleEn}
              funnel="contest"
            >
              <TournamentCard t={item} />
            </PetAnchor>
          </View>
        ))}
      </View>
    );
  }

  const cardW = Math.min(Math.max(272, width * 0.76), 348);
  return (
    <FlatList
      horizontal
      data={visibleItems}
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
});

const StakeSpotlight = memo(function StakeSpotlight({
  categories,
  offers,
  maxItems,
}: {
  categories?: DuelCategorySummaryDto[];
  offers?: PaidDuelOfferDto[];
  maxItems?: number | null;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const limit = maxItems ?? 4;

  if (categories && categories.length > 0) {
    return (
      <View style={styles.stakeGrid}>
        {categories.slice(0, limit).map((cat) => {
          const icon = resolveCategoryIcon(cat.icon, `${cat.slug} ${cat.titleEn}`);
          const prize = cat.headlinePrize?.maxTeamCoins ?? cat.entryCoinsMax * 2;
          const roomHint =
            cat.openRoomCount > 0
              ? t('home.stakes.roomsOpen', { count: cat.openRoomCount })
              : cat.upcomingRoomCount > 0
                ? t('home.stakes.roomsUpcoming', { count: cat.upcomingRoomCount })
                : t('home.stakes.roomsView');
          return (
            <Pressable
              key={cat.id}
              onPress={() => router.push(`/duels/stake/${encodeURIComponent(cat.id)}` as never)}
              accessibilityRole="button"
              {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
              style={({ pressed }) => [styles.stakeGridCell, styles.spotlightCard, pressed && { opacity: 0.88 }]}
            >
              <View style={styles.stakeTopRow}>
                <View style={styles.spotlightIcon}>
                  <Ionicons name={icon} size={16} color={obsidian.bg} />
                </View>
                <View style={styles.stakeFeePill}>
                  <CoinIcon size={12} />
                  <AppText numeric weight="bold" size={11} color="#92400E">
                    {cat.entryCoinsMin === cat.entryCoinsMax
                      ? `${cat.entryCoinsMin}`
                      : `${cat.entryCoinsMin}–${cat.entryCoinsMax}`}
                  </AppText>
                </View>
              </View>
              <View style={styles.spotlightMeta}>
                <AppText weight="extrabold" size={13.5} color={arenaLight.text} numberOfLines={1}>
                  {L(cat.titleEn, cat.titleHi)}
                </AppText>
                <AppText numeric size={11.5} color={arenaLight.textMuted} numberOfLines={1}>
                  {roomHint} · {cat.questionCount} Qs
                </AppText>
              </View>
              <View style={styles.spotlightFoot}>
                <AppText numeric weight="extrabold" size={12} color="#047857" numberOfLines={1}>
                  {t('home.stakes.teamPrize', { prize })}
                </AppText>
                <Ionicons name="chevron-forward" size={14} color="#94A3B8" />
              </View>
            </Pressable>
          );
        })}
      </View>
    );
  }

  if (offers && offers.length > 0) {
    return (
      <View style={styles.twoColGrid}>
        {offers.slice(0, limit).map((o) => (
          <Pressable
            key={o.id}
            onPress={() => router.push({ pathname: '/arena', params: { tab: 'stake_duel' } })}
            accessibilityRole="button"
            style={({ pressed }) => [styles.twoColCell, styles.spotlightCard, pressed && { opacity: 0.88 }]}
          >
            <AppText weight="extrabold" size={14} color={arenaLight.text} numberOfLines={1}>
              {L(o.titleEn, o.titleHi)}
            </AppText>
            <View style={styles.spotlightFoot}>
              <AppText numeric size={12} color={arenaLight.textMuted}>
                {o.teamSize} · {o.entryCoins} {t('common.coins')}
              </AppText>
              <AppText numeric weight="extrabold" size={12} color="#047857">
                Win {o.prizeCoins}
              </AppText>
            </View>
          </Pressable>
        ))}
      </View>
    );
  }

  return null;
});

const MistakesReminderBlock = memo(function MistakesReminderBlock({
  sectionTitle,
  sectionSubtitle,
  ctaLabel,
  summary,
  crmSubtitle,
}: {
  sectionTitle: string;
  sectionSubtitle?: string | null;
  ctaLabel?: string | null;
  summary?: HomeDto['mistakesSummary'];
  crmSubtitle?: string;
}) {
  const { t } = useTranslation();
  const total = summary?.totalEntries ?? 0;
  const unresolved = summary?.unresolvedCount ?? 0;

  if (total === 0 && unresolved === 0) {
    return (
      <Pressable
        onPress={() => router.push('/mistakes')}
        accessibilityRole="button"
        style={({ pressed }) => [styles.mistakesCompactHint, pressed && { opacity: 0.88 }]}
      >
        <View style={styles.mistakesCompactIcon}>
          <Ionicons name="book-outline" size={16} color="#047857" />
        </View>
        <AppText size={12.5} color={arenaLight.textMuted} style={{ flex: 1, minWidth: 0 }} numberOfLines={2}>
          {t('home.mistakesHintCompact')}
        </AppText>
        <AppText weight="bold" size={12.5} color="#92400E">
          {t('home.hub.mistakesTitle')} ›
        </AppText>
      </Pressable>
    );
  }

  return (
    <View>
      <EditorialSectionHead
        title={sectionTitle}
        subtitle={sectionSubtitle}
        actionLabel={ctaLabel || t('home.notebookOpen')}
        onAction={() => router.push('/mistakes')}
      />
      <Pressable
        onPress={() => router.push('/mistakes')}
        accessibilityRole="button"
        {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
        style={({ pressed }) => [styles.notebookSpotlight, pressed && { opacity: 0.9 }]}
      >
        <View style={styles.notebookIcon}>
          <Ionicons name="book-outline" size={20} color="#F5B841" />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <AppText weight="extrabold" size={14.5} color={obsidian.bg} numberOfLines={1}>
            {unresolved > 0
              ? t('home.notebookPendingTitle', { count: unresolved })
              : t('home.notebookTotalTitle', { count: total })}
          </AppText>
          <AppText size={12.5} color={arenaLight.textMuted} numberOfLines={2}>
            {crmSubtitle || t('home.notebookBody')}
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
      </Pressable>
    </View>
  );
});

const CoinPill = memo(function CoinPill() {
  const { t } = useTranslation();
  const { config } = useSession();
  const enabled = !!config?.['wallet.settings']?.enabled;
  const w = useWallet();
  if (!enabled) return null;
  const balanceButton = (
    <Pressable
      style={styles.balanceLink}
      hitSlop={4}
      onPress={() => router.push('/wallet')}
      accessibilityRole="button"
      accessibilityLabel={t('wallet.title')}
    >
      <CoinIcon size={17} />
      <AppText numeric weight="extrabold" size={13}>
        {w.data ? fmtCoins(w.data.wallet.available) : '–'}
      </AppText>
    </Pressable>
  );
  return (
    <View style={styles.coinPill}>
      <PetAnchor id="home.coins" route="/home" label={t('wallet.title')} funnel="topup">
        {balanceButton}
      </PetAnchor>
      <View style={styles.coinDivider} />
      <PetAnchor id="home.coinGuide" route="/home" label={t('coinGuide.title', { coin: 'coins' })}>
        <Pressable
          style={styles.coinHelp}
          hitSlop={4}
          onPress={() => router.push('/wallet/guide')}
          accessibilityRole="button"
          accessibilityLabel={t('coinGuide.title', { coin: 'coins' })}
        >
          <Ionicons name="help-circle-outline" size={16} color="#92400E" />
        </Pressable>
      </PetAnchor>
    </View>
  );
});

function HomeGoal({ edgePadding = 20, marginTop = 0 }: { edgePadding?: number; marginTop?: number }) {
  const { config } = useSession();
  const w = useWallet();
  if (
    !config?.['wallet.settings']?.enabled ||
    !config?.['wallet.settings']?.redemptionsEnabled ||
    !w.data ||
    w.data.wallet.available <= 0
  ) {
    return null;
  }
  return (
    <PetAnchor id="home.goal" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
      <NextGoal wallet={w.data.wallet} />
    </PetAnchor>
  );
}

const MissionsCard = memo(function MissionsCard({
  section,
  data,
}: {
  section: HomeSectionDto;
  data: HomeDto;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  if (!data.missions.length) return null;
  const title = L(section.titleEn, section.titleHi) || section.titleEn;
  const list = data.missions.slice(0, section.maxItems ?? data.missions.length);
  return (
    <View style={{ gap: 10 }}>
      <EditorialSectionHead
        title={title}
        subtitle={L(section.subtitleEn ?? null, section.subtitleHi ?? null)}
      />
      <Card style={{ gap: 12, padding: 14 }}>
        {list.map((m) => (
          <PetAnchor key={m.id} id={`home.mission_${m.id}`} route="/home" style={{ width: '100%' }}>
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons
                  name={m.done ? 'checkmark-circle' : 'ellipse-outline'}
                  size={20}
                  color={m.done ? palette.green : '#D1D5DB'}
                />
                <AppText weight="semibold" size={13} style={{ flex: 1, minWidth: 0 }}>
                  {L(m.titleEn, m.titleHi)}
                </AppText>
                <AppText
                  numeric
                  weight="bold"
                  size={12}
                  color={m.done ? semanticColor.successText : semanticColor.actionText}
                >
                  {m.done ? t('missions.done') : `+${m.xp} XP`}
                </AppText>
              </View>
              {!m.done && m.target > 1 && (
                <ProgressBar
                  progressPct={(m.progress / Math.max(1, m.target)) * 100}
                  fillColor={palette.amber}
                  trackColor="#EBE8E0"
                  height={6}
                />
              )}
            </View>
          </PetAnchor>
        ))}
      </Card>
    </View>
  );
});

function DynamicHomeSection({
  s,
  data,
  width,
  edgePadding = 20,
  marginTop = 18,
  isExpanded,
  onRefetch,
}: {
  s: HomeSectionDto;
  data: HomeDto;
  width: number;
  edgePadding?: number;
  marginTop?: number;
  isExpanded: boolean;
  onRefetch: () => void;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const flags = config?.['features.flags'];
  const crmHome = config?.['crm.copy']?.home;
  const title = L(s.titleEn, s.titleHi) || s.titleEn;
  const subtitle = L(s.subtitleEn ?? null, s.subtitleHi ?? null);
  const ctaLabel = L(s.ctaLabelEn ?? null, s.ctaLabelHi ?? null);
  const containerW = Math.max(260, width - edgePadding * 2);

  switch (s.key) {
    case 'QUICK_ACTIONS':
    case 'CONTINUE_LEARNING':
      return null;

    case 'MY_BOOKINGS':
      if (!data.myStakeBookings?.length) return null;
      return (
        <View style={{ paddingHorizontal: edgePadding, marginTop: isExpanded ? 0 : 14 }}>
          <MyBookingsSection
            bookings={data.myStakeBookings}
            variant="light"
            maxItems={s.maxItems ?? 3}
            onChanged={onRefetch}
          />
        </View>
      );

    case 'WALLET_HIGHLIGHT':
      // Moved directly after the Home Hero card for immediate first-time business visibility.
      return null;

    case 'POPULAR_EXAMS':
      if (!data.exams.length) return null;
      return (
        <PetAnchor id="home.exams" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
          <EditorialSectionHead
            title={title}
            badge={t('home.examsSection.betaTag')}
            subtitle={subtitle || crmHome?.examHubHint}
            actionLabel={ctaLabel}
            onAction={ctaLabel ? () => router.push('/practice' as never) : undefined}
          />
          <HomeExamsGrid
            items={data.exams}
            userExamIds={data.userExamIds}
            containerWidth={containerW}
            maxItems={s.maxItems}
            layoutVariant={s.layoutVariant}
          />
        </PetAnchor>
      );

    case 'LIVE_TOURNAMENTS':
      return (
        <PetAnchor id="home.tournaments" route="/home" funnel="contest" style={{ marginTop }}>
          <View style={{ paddingHorizontal: edgePadding, marginBottom: 12 }}>
            <EditorialSectionHead
              title={title}
              subtitle={subtitle}
              actionLabel={ctaLabel || t('common.seeAll')}
              actionAnchorId="home.tournaments_all"
              onAction={() => router.push({ pathname: '/arena', params: { tab: 'test_wars' } })}
            />
          </View>
          <TournamentsSection section={s} items={data.tournaments} width={width} edgePadding={edgePadding} />
        </PetAnchor>
      );

    case 'STAKE_DUELS': {
      const stakeEnabled =
        flags?.duels !== false &&
        config?.['duels.paid']?.enabled !== false &&
        config?.['wallet.settings']?.enabled !== false &&
        config?.['compete.hub']?.modeVisibility.stake_duel !== false;
      const hasStake = (data.stakeCategories?.length ?? 0) > 0 || (data.stakeDuels?.length ?? 0) > 0;
      if (!stakeEnabled || !hasStake) return null;
      return (
        <View style={{ paddingHorizontal: edgePadding, marginTop }}>
          <EditorialSectionHead
            title={title}
            subtitle={subtitle}
            actionLabel={ctaLabel || t('common.seeAll')}
            onAction={() => router.push({ pathname: '/arena', params: { tab: 'stake_duel' } })}
          />
          <StakeSpotlight
            categories={data.stakeCategories}
            offers={data.stakeDuels}
            maxItems={s.maxItems}
          />
        </View>
      );
    }

    case 'TEST_SERIES_SPOTLIGHT': {
      if (flags?.store === false || !data.featuredSeries?.length) return null;
      const list = data.featuredSeries.slice(0, s.maxItems ?? 4);
      return (
        <View style={{ paddingHorizontal: edgePadding, marginTop }}>
          <EditorialSectionHead
            title={title}
            subtitle={subtitle}
            actionLabel={ctaLabel || t('common.seeAll')}
            onAction={() => router.push('/store')}
          />
          <View style={containerW >= 620 ? styles.seriesGridDesktop : styles.seriesStackMobile}>
            {list.map((series) => (
              <View key={series.id} style={containerW >= 620 ? styles.seriesGridCell : styles.fullCell}>
                <SeriesCard s={series} variant="horizontal" />
              </View>
            ))}
          </View>
        </View>
      );
    }

    case 'MISTAKES_REMINDER':
      if (config?.['notebook.config']?.enabled === false) return null;
      return (
        <View style={{ paddingHorizontal: edgePadding, marginTop }}>
          <MistakesReminderBlock
            sectionTitle={title}
            sectionSubtitle={subtitle}
            ctaLabel={ctaLabel}
            summary={data.mistakesSummary}
            crmSubtitle={config?.['crm.copy']?.notebook?.reattemptHint}
          />
        </View>
      );

    case 'DAILY_MISSIONS':
      if (isExpanded) return null;
      return (
        <PetAnchor id="home.missions" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
          <MissionsCard section={s} data={data} />
        </PetAnchor>
      );

    case 'LEADERBOARD': {
      const showLeaderboard = !!flags?.leaderboards;
      if (!showLeaderboard || !data.leaderboard.length) return null;
      const rows = data.leaderboard.slice(0, s.maxItems ?? 5);
      return (
        <PetAnchor id="home.leaderboard" route="/home" style={{ paddingHorizontal: edgePadding, marginTop }}>
          <View style={styles.leaderboard}>
            <View style={styles.lbHead}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="trophy" size={20} color={palette.amber} />
                <AppText weight="extrabold" size={17} color="#FFFFFF">
                  {title}
                </AppText>
              </View>
              <AppText size={11} color="rgba(255,255,255,0.78)" weight="bold">
                {t('home.topChampions')}
              </AppText>
            </View>
            {rows.map((e, i) => (
              <View key={e.userId} style={[styles.lbRow, e.isMe && styles.lbMe]}>
                <View
                  style={[
                    styles.rankCircle,
                    i === 0 && { backgroundColor: palette.amber },
                    i === 1 && { backgroundColor: '#94A3B8' },
                    i === 2 && { backgroundColor: '#B45309' },
                  ]}
                >
                  <AppText numeric weight="extrabold" size={11} color={i === 0 ? obsidian.bg : '#FFFFFF'}>
                    {e.rank}
                  </AppText>
                </View>
                <Avatar name={e.displayName} uri={e.avatarUrl} size={34} ring={i} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <AppText weight="semibold" size={14} color="#FFFFFF" numberOfLines={1}>
                    {e.displayName}
                  </AppText>
                  {(e.level != null || e.tierName) && (
                    <View style={styles.lbMetaRow}>
                      {e.level != null && (
                        <AppText numeric size={11} color="rgba(255,255,255,0.72)">
                          {t('home.hero.levelPrefix', { level: e.level })}
                        </AppText>
                      )}
                      {e.tierName && (
                        <AppText
                          size={11}
                          weight="bold"
                          color={resolveTierInk(e.tierColor, true)}
                        >
                          {e.tierName}
                        </AppText>
                      )}
                    </View>
                  )}
                </View>
                <AppText numeric weight="extrabold" size={13} color={palette.amber}>
                  {e.points} XP
                </AppText>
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
    staleTime: 25_000,
    // Pause background polling when unfocused; rely on real-time socket invalidation when connected.
    refetchInterval: isFocused ? () => (duelSocket().connected ? 60_000 : 30_000) : false,
  });

  useEffect(() => {
    let active = true;
    let sock: ReturnType<typeof duelSocket> | null = null;
    try {
      sock = duelSocket();
    } catch {
      return;
    }
    if (!sock || !active) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const syncHome = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void refetch();
      }, 400);
    };
    sock.on('paid:room_state', syncHome);
    sock.on('paid:matched', syncHome);
    sock.on('paid:cancelled', syncHome);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      sock?.off('paid:room_state', syncHome);
      sock?.off('paid:matched', syncHome);
      sock?.off('paid:cancelled', syncHome);
    };
  }, [refetch]);

  const firstName = user?.displayName.split(' ')[0] ?? '';
  const sections = data?.sections ?? [];
  const missionsSection = sections.find((s) => s.key === 'DAILY_MISSIONS');
  const mistakesSection = sections.find((s) => s.key === 'MISTAKES_REMINDER');
  const leaderboardSection = sections.find((s) => s.key === 'LEADERBOARD');
  const walletSectionEnabled = sections.some((s) => s.key === 'WALLET_HIGHLIGHT');
  const quickActionsSection = sections.find((s) => s.key === 'QUICK_ACTIONS');
  const myBookingsSection = sections.find((s) => s.key === 'MY_BOOKINGS');
  const popularExamsSection = sections.find((s) => s.key === 'POPULAR_EXAMS');

  const excludedMainKeys = new Set<string>([
    'QUICK_ACTIONS',
    'CONTINUE_LEARNING',
    'MY_BOOKINGS',
    'POPULAR_EXAMS',
  ]);
  const desktopSideKeys = new Set<string>(['DAILY_MISSIONS', 'MISTAKES_REMINDER', 'LEADERBOARD', 'WALLET_HIGHLIGHT']);
  const secondarySections = sections.filter((s) => !excludedMainKeys.has(s.key) && (!expanded || !desktopSideKeys.has(s.key)));

  return (
    <Screen style={{ backgroundColor: arenaLight.surface }}>
      <View style={[styles.header, tight && styles.headerTight]}>
        <View style={styles.brand}>
          <View style={[styles.logo, tight && styles.logoTight]}>
            <Ionicons name="ribbon-outline" size={tight ? 18 : 20} color={obsidian.text} />
          </View>
          <AppText weight="extrabold" size={tight ? 18 : 20} color={obsidian.bg} numberOfLines={1}>
            Test<AppText weight="extrabold" size={tight ? 18 : 20} color="#B45309">wise</AppText>
          </AppText>
        </View>
        <View style={styles.headerActions}>
          {petAvailable && (
            <PetAnchor id="home.overview" route="/home" label={t('pet.pageGuideButton')}>
              <PetHelpButton label />
            </PetAnchor>
          )}
          <CoinPill />
          <PetAnchor id="home.notifications" route="/home" label={t('notifications.title')}>
            <Pressable
              style={styles.iconBtn}
              hitSlop={4}
              onPress={() => router.push('/notifications')}
              accessibilityRole="button"
              accessibilityLabel={t('notifications.title')}
            >
              <Ionicons name="notifications-outline" size={20} color="#374151" />
              {!!data?.unreadNotifications && (
                <View style={styles.badge}>
                  <AppText numeric weight="extrabold" size={11} color="#FFFFFF">
                    {data.unreadNotifications > 9 ? '9+' : data.unreadNotifications}
                  </AppText>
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
          refreshControl={
            <RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={palette.amber} />
          }
          contentContainerStyle={{ paddingBottom: expanded ? 140 : 128 }}
        >
          {expanded ? (
            <View style={styles.workspace}>
              <View style={styles.mainCol}>
                <HomeProgressionHero
                  data={data}
                  firstName={firstName}
                  streakDays={user?.streakDays ?? 0}
                  userXp={user?.xp ?? 0}
                  containerWidth={leftColWidth}
                />

                {(quickActionsSection || sections.length === 0) && (
                  <HomeHubStrip
                    mistakesCount={data.mistakesSummary?.unresolvedCount}
                    containerWidth={leftColWidth}
                  />
                )}

                {myBookingsSection && (
                  <DynamicHomeSection
                    s={myBookingsSection}
                    data={data}
                    width={leftColWidth}
                    edgePadding={0}
                    marginTop={0}
                    isExpanded
                    onRefetch={() => void refetch()}
                  />
                )}

                <HomePromoCarousel
                  heroCarousel={data.heroCarousel}
                  eventAds={data.eventAds}
                  banners={data.banners}
                  receivedAt={dataUpdatedAt}
                  width={leftColWidth}
                  edgePadding={0}
                />

                {secondarySections.map((s) => (
                  <DynamicHomeSection
                    key={s.key}
                    s={s}
                    data={data}
                    width={leftColWidth}
                    edgePadding={0}
                    marginTop={2}
                    isExpanded
                    onRefetch={() => void refetch()}
                  />
                ))}

                {popularExamsSection && (
                  <DynamicHomeSection
                    s={popularExamsSection}
                    data={data}
                    width={leftColWidth}
                    edgePadding={0}
                    marginTop={2}
                    isExpanded
                    onRefetch={() => void refetch()}
                  />
                )}
              </View>

              <View style={styles.sideCol}>
                {walletSectionEnabled && (
                  <>
                    <HomeWalletCard
                      edgePadding={0}
                      defaultExpanded={(data.learning?.testsCompleted ?? 0) === 0 && (data.learning?.answeredToday ?? 0) === 0}
                    />
                    <PetAnchor id="home.rewards" route="/home">
                      <RewardsCard compact />
                    </PetAnchor>
                    <HomeGoal edgePadding={0} marginTop={0} />
                  </>
                )}
                {missionsSection && <MissionsCard section={missionsSection} data={data} />}
                {mistakesSection && (
                  <DynamicHomeSection
                    s={mistakesSection}
                    data={data}
                    width={360}
                    edgePadding={0}
                    marginTop={0}
                    isExpanded={false}
                    onRefetch={() => void refetch()}
                  />
                )}
                {leaderboardSection && (
                  <DynamicHomeSection
                    s={leaderboardSection}
                    data={data}
                    width={360}
                    edgePadding={0}
                    marginTop={0}
                    isExpanded={false}
                    onRefetch={() => void refetch()}
                  />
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
              <View style={[styles.pad, { marginTop: 4 }]}>
                <HomeProgressionHero
                  data={data}
                  firstName={firstName}
                  streakDays={user?.streakDays ?? 0}
                  userXp={user?.xp ?? 0}
                  containerWidth={Math.max(260, effectiveWidth - 40)}
                />
              </View>

              <View style={[styles.pad, { marginTop: 12 }]}>
                <HomeWalletCard
                  edgePadding={0}
                  defaultExpanded={(data.learning?.testsCompleted ?? 0) === 0 && (data.learning?.answeredToday ?? 0) === 0}
                />
              </View>

              {(quickActionsSection || sections.length === 0) && (
                <View style={[styles.pad, { marginTop: 12 }]}>
                  <HomeHubStrip
                    mistakesCount={data.mistakesSummary?.unresolvedCount}
                    containerWidth={Math.max(260, effectiveWidth - 40)}
                  />
                </View>
              )}

              {myBookingsSection && (
                <DynamicHomeSection
                  s={myBookingsSection}
                  data={data}
                  width={effectiveWidth}
                  edgePadding={20}
                  marginTop={14}
                  isExpanded={false}
                  onRefetch={() => void refetch()}
                />
              )}

              <HomePromoCarousel
                heroCarousel={data.heroCarousel}
                eventAds={data.eventAds}
                banners={data.banners}
                receivedAt={dataUpdatedAt}
                width={effectiveWidth}
                edgePadding={20}
              />

              {secondarySections.map((s) => (
                <DynamicHomeSection
                  key={s.key}
                  s={s}
                  data={data}
                  width={effectiveWidth}
                  edgePadding={20}
                  marginTop={18}
                  isExpanded={false}
                  onRefetch={() => void refetch()}
                />
              ))}

              {popularExamsSection && (
                <DynamicHomeSection
                  s={popularExamsSection}
                  data={data}
                  width={effectiveWidth}
                  edgePadding={20}
                  marginTop={18}
                  isExpanded={false}
                  onRefetch={() => void refetch()}
                />
              )}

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
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    maxWidth: 1280,
    width: '100%',
    alignSelf: 'center',
  },
  headerTight: { paddingHorizontal: 16 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'nowrap',
    gap: 6,
    flexShrink: 0,
  },
  sectionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 10,
    gap: 10,
  },
  sectionBetaPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  seeAllBtn: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoTight: { width: 34, height: 34, borderRadius: 10 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 19,
  },
  balanceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingLeft: 10,
    paddingRight: 6,
    borderRadius: 19,
  },
  coinDivider: { width: 1, height: 16, backgroundColor: '#FDE68A' },
  coinHelp: {
    width: 30,
    minHeight: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workspace: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
    paddingHorizontal: 20,
    paddingTop: 6,
    maxWidth: 1280,
    width: '100%',
    alignSelf: 'center',
  },
  mainCol: { flex: 1.55, minWidth: 0, gap: 18 },
  sideCol: { width: 360, flexShrink: 0, gap: 14 },
  pad: { paddingHorizontal: 20 },
  emptyWarCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  emptyWarIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emptyWarLink: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    flexShrink: 0,
  },
  twoColGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  twoColCell: { width: '48.8%', minWidth: 250, flexGrow: 1 },
  stakeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stakeGridCell: { flexBasis: '48%', flexGrow: 1, minWidth: 150 },
  seriesGridDesktop: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  seriesGridCell: { flexBasis: '48.8%', flexGrow: 1, minWidth: 280 },
  seriesStackMobile: { gap: 10 },
  fullCell: { width: '100%' },
  spotlightCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 12,
    gap: 8,
    justifyContent: 'space-between',
  },
  stakeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stakeFeePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  spotlightTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  spotlightIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  spotlightMeta: { flex: 1, minWidth: 0, gap: 2 },
  spotlightFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
  },
  coinInline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  mistakesCompactHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  mistakesCompactIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  notebookSpotlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    minHeight: 74,
  },
  notebookIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  notebookCta: {
    backgroundColor: obsidian.bg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    flexShrink: 0,
  },
  leaderboard: { backgroundColor: obsidian.bg, borderRadius: radius.md, padding: 18 },
  lbHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  rankCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
    padding: 6,
    borderRadius: 12,
  },
  lbMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lbMe: { backgroundColor: 'rgba(245,158,11,0.15)' },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#B91C1C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
});
