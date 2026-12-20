import { Ionicons } from '@expo/vector-icons';
import type { DuelTeamSize, StakeRoomInstanceDto } from '@testwise/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CoinIcon } from '../../../components/CoinIcon';
import { BookingReviewPanel } from '../../../components/compete/BookingReviewPanel';
import { SeatSelector, type SelectedSeatDraft } from '../../../components/compete/SeatSelector';
import { DetailState } from '../../../components/Header';
import { useReducedMotion } from '../../../components/Motion';
import { AppText, MIN_TOUCH_TARGET, Screen } from '../../../components/ui';
import { useAnimatedValue } from '../../../lib/animated';
import { duelSocket } from '../../../lib/duelSocket';
import { resolveCategoryIcon } from '../../../lib/icons';
import { fetchStakeCategoryDetail } from '../../../lib/stakeApi';
import {
  formatScheduleStamp,
  formatServerCountdown,
  runHeroViewTransition,
  useServerNow,
} from '../../../lib/stakeBookingStore';
import { arenaLight, obsidian, radius } from '../../../theme/tokens';
import { PetAnchor } from '../../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../../pet/PetProvider';
import { usePetScrollContainer } from '../../../pet/scroll';

const FORMAT_LABELS: Record<string, string> = {
  '1vs1': '1v1',
  '2vs2': '2v2',
  '3vs3': '3v3',
  '4vs4': '4v4',
};

type DetailTab = 'rooms' | 'overview';

function lifecycleTone(state: StakeRoomInstanceDto['lifecycleState']) {
  switch (state) {
    case 'REGISTRATION_OPEN':
      return { dot: '#059669', text: '#047857' };
    case 'UPCOMING':
      return { dot: '#D97706', text: '#B45309' };
    case 'FULL':
    case 'PREPARING':
    case 'LIVE':
      return { dot: '#2563EB', text: '#1D4ED8' };
    case 'CANCELLED':
    case 'REFUNDED':
      return { dot: '#DC2626', text: '#B91C1C' };
    default:
      return { dot: '#94A3B8', text: '#64748B' };
  }
}

export default function StakeCategoryDetailScreen() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ id?: string; format?: string; room?: string }>();
  const categoryId = typeof params.id === 'string' ? params.id : '';
  const { width } = useWindowDimensions();
  const isWide = width >= 960;
  const locale = i18n.language?.startsWith('hi') ? 'hi' : 'en';
  const scrollKey = `stake-detail-${categoryId}`;
  const { bindScrollRef, onPetScroll } = usePetScrollContainer(scrollKey, 0);
  usePetPage({
    route: categoryId ? `/duels/stake/${categoryId}` : '/duels/stake',
    pageKey: 'stake_category',
    scrollKey,
  });

  const headingRef = useRef<View | null>(null);
  const scrollViewRef = useRef<ScrollView | null>(null);
  const reducedMotion = useReducedMotion();
  const detailScrollY = useAnimatedValue(0);
  const detailPullY = useAnimatedValue(0);
  const currentScrollYRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const wheelSnapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [heroSnapHeight, setHeroSnapHeight] = useState(146);
  const [activeTab, setActiveTab] = useState<DetailTab>('rooms');
  const [selectedFormat, setSelectedFormat] = useState<DuelTeamSize | null>(
    params.format && FORMAT_LABELS[params.format] ? (params.format as DuelTeamSize) : null,
  );
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(
    typeof params.room === 'string' ? params.room : null,
  );
  const [selectedSeat, setSelectedSeat] = useState<SelectedSeatDraft | null>(null);
  const [seatStolenNotice, setSeatStolenNotice] = useState<string | null>(null);
  const [mobileReviewOpen, setMobileReviewOpen] = useState(false);

  const detailQ = useQuery({
    queryKey: ['stake', 'category', categoryId],
    queryFn: () => fetchStakeCategoryDetail(categoryId),
    enabled: categoryId.length > 0,
    refetchInterval: () => (duelSocket().connected ? 45_000 : 20_000),
    staleTime: 10_000,
  });

  useEffect(() => {
    if (Platform.OS !== 'web' || !detailQ.data) return;
    const node = headingRef.current as unknown as { focus?: () => void } | null;
    if (node?.focus) node.focus();
  }, [detailQ.data?.category.id]);

  const detail = detailQ.data;
  const formats = detail?.category.formats ?? [];

  const activeFormat: DuelTeamSize | null = useMemo(() => {
    if (!formats.length) return null;
    if (selectedFormat && formats.some((f) => f.formatKey === selectedFormat)) return selectedFormat;
    if (selectedRoomId && detail) {
      const targetRoom = detail.rooms.find((r) => r.id === selectedRoomId);
      if (targetRoom) return targetRoom.teamSize;
    }
    const openFmt = formats.find((f) => f.openRoomCount > 0 || f.upcomingRoomCount > 0);
    return (openFmt ?? formats[0]).formatKey;
  }, [formats, selectedFormat, selectedRoomId, detail]);

  const roomsForFormat = useMemo(() => {
    if (!detail) return [];
    if (!activeFormat) return detail.rooms;
    return detail.rooms.filter((r) => r.teamSize === activeFormat);
  }, [detail, activeFormat]);

  const activeRoom: StakeRoomInstanceDto | null = useMemo(() => {
    if (!roomsForFormat.length) return null;
    if (selectedRoomId) {
      const hit = roomsForFormat.find((r) => r.id === selectedRoomId);
      if (hit) return hit;
    }
    return (
      roomsForFormat.find((r) => !!r.mySeat) ??
      roomsForFormat.find((r) => r.canJoin) ??
      roomsForFormat[0]
    );
  }, [roomsForFormat, selectedRoomId]);

  const hasTimed = useMemo(
    () => (detail?.rooms ?? []).some((r) => !!r.startsAt || !!r.readyBy || !!r.regClosesAt),
    [detail?.rooms],
  );
  const nowMs = useServerNow(hasTimed, 1000);

  useEffect(() => {
    if (!detail?.category.id) return;
    let sock: ReturnType<typeof duelSocket> | null = null;
    try {
      sock = duelSocket();
    } catch {
      return;
    }
    if (!sock) return;
    const catRoomId = detail.category.id;
    const rmId = activeRoom?.id;
    sock.emit('paid:subscribe_category', { categoryId: catRoomId });
    if (rmId) sock.emit('paid:subscribe_room', { roomId: rmId });

    const onUpdate = () => {
      void qc.invalidateQueries({ queryKey: ['stake', 'category', categoryId] });
      void qc.invalidateQueries({ queryKey: ['stake', 'bookings'] });
      void qc.invalidateQueries({ queryKey: ['stake', 'categories'] });
    };
    sock.on('paid:lobby_update', onUpdate);
    sock.on('paid:room_state', onUpdate);
    sock.on('paid:matched', onUpdate);
    sock.on('paid:cancelled', onUpdate);

    return () => {
      sock?.emit('paid:unsubscribe_category', { categoryId: catRoomId });
      if (rmId) sock?.emit('paid:unsubscribe_room', { roomId: rmId });
      sock?.off('paid:lobby_update', onUpdate);
      sock?.off('paid:room_state', onUpdate);
      sock?.off('paid:matched', onUpdate);
      sock?.off('paid:cancelled', onUpdate);
    };
  }, [detail?.category.id, activeRoom?.id, categoryId, qc]);

  const seatConflictKey =
    selectedSeat && activeRoom && selectedSeat.roomId === activeRoom.id
      ? `${activeRoom.id}:${selectedSeat.slotNumber}:${Boolean(
          activeRoom.seats.find((s) => s.slotNumber === selectedSeat.slotNumber && !s.isMe),
        )}:${Boolean(!activeRoom.canJoin && !activeRoom.mySeat)}`
      : null;
  const [prevSeatConflictKey, setPrevSeatConflictKey] = useState<string | null>(null);
  if (seatConflictKey !== prevSeatConflictKey) {
    setPrevSeatConflictKey(seatConflictKey);
    if (seatConflictKey?.includes(':true')) {
      setSelectedSeat(null);
      setSeatStolenNotice(t('stake.seatConflictTitle'));
    }
  }

  const navigateBack = useCallback(() => {
    runHeroViewTransition(categoryId, () => {
      if (router.canGoBack()) router.back();
      else router.replace('/arena?tab=stake_duel' as never);
    });
  }, [categoryId]);

  const snapMagneticHero = useCallback(
    (y: number) => {
      if (reducedMotion || heroSnapHeight < 40) return;
      if (y > 16 && y < heroSnapHeight - 10) {
        const target = y >= heroSnapHeight * 0.42 ? heroSnapHeight : 0;
        scrollViewRef.current?.scrollTo({ y: target, animated: true });
      }
    },
    [heroSnapHeight, reducedMotion],
  );

  useEffect(
    () => () => {
      if (wheelSnapTimerRef.current) clearTimeout(wheelSnapTimerRef.current);
    },
    [],
  );

  if (detailQ.isLoading && !detail) {
    return (
      <DetailState
        title="Stake Duel"
        fallback="/arena?tab=stake_duel"
        theme={arenaLight}
        loading
      />
    );
  }

  if (detailQ.error || !detail) {
    return (
      <DetailState
        title="Stake Duel"
        fallback="/arena?tab=stake_duel"
        theme={arenaLight}
        error={detailQ.error || new Error('Category not found')}
        onRetry={() => void detailQ.refetch()}
      />
    );
  }

  const cat = detail.category;
  const catTitle = locale === 'hi' && cat.titleHi ? cat.titleHi : cat.titleEn;
  const catDesc = locale === 'hi' ? (cat.descriptionHi ?? cat.descriptionEn) : cat.descriptionEn;
  const examName = cat.examName ? (locale === 'hi' ? cat.examName.hi : cat.examName.en) : null;
  const subjectName = cat.subjectName ? (locale === 'hi' ? (cat.subjectName.hi ?? cat.subjectName.en) : cat.subjectName.en) : null;
  const classification = [examName, subjectName].filter(Boolean).join(' · ') || 'All Exams';
  const durationMins = Math.max(1, Math.round(cat.matchDurationSec / 60));
  const iconName = resolveCategoryIcon(cat.icon, `${cat.slug} ${catTitle}`);

  const snapRange = Math.max(64, heroSnapHeight);
  const heroParallaxY = reducedMotion
    ? 0
    : detailScrollY.interpolate({
        inputRange: [-60, 0, snapRange],
        outputRange: [10, 0, -22],
        extrapolate: 'clamp',
      });
  const heroScale = reducedMotion
    ? 1
    : detailScrollY.interpolate({
        inputRange: [-60, 0, snapRange],
        outputRange: [1.015, 1, 0.97],
        extrapolate: 'clamp',
      });
  const heroFade = reducedMotion
    ? 1
    : detailScrollY.interpolate({
        inputRange: [0, snapRange * 0.72, snapRange],
        outputRange: [1, 0.35, 0],
        extrapolate: 'clamp',
      });
  const dockTitleOpacity = reducedMotion
    ? 1
    : detailScrollY.interpolate({
        inputRange: [snapRange * 0.52, snapRange * 0.92],
        outputRange: [0, 1],
        extrapolate: 'clamp',
      });
  const dockTitleY = reducedMotion
    ? 0
    : detailScrollY.interpolate({
        inputRange: [snapRange * 0.52, snapRange * 0.92],
        outputRange: [6, 0],
        extrapolate: 'clamp',
      });
  const sheetCornerRadius = reducedMotion
    ? 26
    : Animated.add(
        detailScrollY.interpolate({
          inputRange: [-40, 0, snapRange],
          outputRange: [34, 26, 0],
          extrapolate: 'clamp',
        }),
        detailPullY.interpolate({
          inputRange: [0, 26],
          outputRange: [0, 8],
          extrapolate: 'clamp',
        }),
      );
  const seamPillOpacity = reducedMotion
    ? 0.55
    : detailScrollY.interpolate({
        inputRange: [0, snapRange * 0.5],
        outputRange: [0.7, 0],
        extrapolate: 'clamp',
      });

  const hasValidSeatForActiveRoom = Boolean(
    activeRoom && selectedSeat && selectedSeat.roomId === activeRoom.id && !activeRoom.mySeat,
  );
  const selectedSeatLabel =
    activeRoom && hasValidSeatForActiveRoom && selectedSeat
      ? activeRoom.playersPerSide > 1
        ? `${activeRoom.teams?.[selectedSeat.side]?.name ?? `Team ${selectedSeat.side}`} · Seat ${selectedSeat.slotNumber <= activeRoom.playersPerSide ? selectedSeat.slotNumber : selectedSeat.slotNumber - activeRoom.playersPerSide}`
        : `Player ${selectedSeat.side}`
      : null;

  return (
    <Screen theme={arenaLight} style={{ backgroundColor: obsidian.bg }}>
      {/* Slim Always-Accessible Obsidian Navigation Bar (reveals compact category title on magnetic dock) */}
      <View style={styles.pinnedTopBar}>
        <View style={styles.topBar}>
          <Pressable
            onPress={navigateBack}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.78 }]}
            testID="stake-detail-back"
          >
            <Ionicons name="arrow-back" size={20} color={obsidian.text} />
          </Pressable>

          <Animated.View
            style={[
              styles.dockMiniTitleWrap,
              { opacity: dockTitleOpacity, transform: [{ translateY: dockTitleY }] },
            ]}
            pointerEvents="none"
          >
            <AppText weight="extrabold" size={16} color={obsidian.text} numberOfLines={1}>
              {catTitle}
            </AppText>
            {activeFormat && (
              <AppText weight="medium" size={11.5} color={obsidian.textMuted} numberOfLines={1}>
                {FORMAT_LABELS[activeFormat]} · {detail.rooms.length} rooms
              </AppText>
            )}
          </Animated.View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <PetHelpButton dark />
            <Pressable
              onPress={() => router.push('/wallet' as never)}
              style={({ pressed }) => [styles.walletPill, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
            >
              <CoinIcon size={15} />
              <AppText numeric weight="extrabold" size={13} color={obsidian.text}>
                {detail.wallet.eligibleCoins} {t('common.coins')}
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>

      <Animated.ScrollView
        ref={(el: unknown) => {
          const raw = ((el as { getNode?: () => ScrollView } | null)?.getNode?.() ?? el) as ScrollView | null;
          scrollViewRef.current = raw;
          bindScrollRef(raw);
        }}
        stickyHeaderIndices={[1]}
        style={{ backgroundColor: arenaLight.surface }}
        contentContainerStyle={styles.scrollContent}
        scrollEventThrottle={16}
        onTouchStart={(e) => {
          if (reducedMotion || currentScrollYRef.current > 4) return;
          touchStartYRef.current = e.nativeEvent.pageY;
        }}
        onTouchMove={(e) => {
          if (reducedMotion || touchStartYRef.current == null || currentScrollYRef.current > 2) return;
          const dy = e.nativeEvent.pageY - touchStartYRef.current;
          if (dy > 0) {
            detailPullY.setValue(Math.min(26, dy * 0.28));
          } else {
            detailPullY.setValue(0);
          }
        }}
        onTouchEnd={() => {
          touchStartYRef.current = null;
          Animated.spring(detailPullY, {
            toValue: 0,
            tension: 120,
            friction: 14,
            useNativeDriver: false,
          }).start();
        }}
        onScrollEndDrag={(e) => {
          snapMagneticHero(e.nativeEvent.contentOffset.y);
        }}
        onMomentumScrollEnd={(e) => {
          snapMagneticHero(e.nativeEvent.contentOffset.y);
        }}
        onScroll={(e: { nativeEvent: { contentOffset: { y: number } } }) => {
          onPetScroll(e);
          const y = e.nativeEvent.contentOffset.y;
          detailScrollY.setValue(y);
          currentScrollYRef.current = y;
          if (y < 0 && !reducedMotion) {
            detailPullY.setValue(Math.min(26, Math.abs(y) * 0.35));
          }
          if (Platform.OS === 'web') {
            if (wheelSnapTimerRef.current) clearTimeout(wheelSnapTimerRef.current);
            if (y > 16 && y < snapRange - 10) {
              wheelSnapTimerRef.current = setTimeout(() => snapMagneticHero(y), 140);
            }
          }
        }}
        refreshControl={
          <RefreshControl
            refreshing={detailQ.isRefetching}
            onRefresh={() => void detailQ.refetch()}
            tintColor={obsidian.text}
          />
        }
      >
        {/* 0: Magnetic Collapsible Obsidian Category Hero */}
        <PetAnchor id="stakeDetail.header" route={categoryId ? `/duels/stake/${categoryId}` : '/duels/stake'}>
          <View
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 40) setHeroSnapHeight(h);
            }}
            style={styles.obsidianHero}
          >
          <Animated.View
            style={[
              styles.heroContainer,
              { opacity: heroFade, transform: [{ translateY: heroParallaxY }, { scale: heroScale }] },
            ]}
          >
            {/* Centered / Editorial Category Emblem & Title */}
            <View
              ref={headingRef}
              {...(Platform.OS === 'web'
                ? ({ tabIndex: -1, viewTransitionName: 'stake-category-hero' } as object)
                : {})}
              style={styles.heroIdentity}
            >
              <View style={styles.heroEmblem}>
                <Ionicons name={iconName} size={24} color={obsidian.text} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <AppText
                  weight="extrabold"
                  size={24}
                  color={obsidian.text}
                  accessibilityRole="header"
                >
                  {catTitle}
                </AppText>
                <AppText size={13} color={obsidian.textMuted}>
                  {classification} · {cat.questionCount} Qs · {cat.secondsPerQuestion}s/Q · {durationMins}m
                </AppText>
              </View>
            </View>

            {/* Compact 4-Metric Quick Strip (7bee8abc dark circle icon strip aesthetic) */}
            <View style={styles.heroQuickRow}>
              <HeroStat icon="grid-outline" label={`${formats.length} formats`} />
              <HeroStat icon="layers-outline" label={`${cat.openRoomCount} open`} />
              <HeroStat
                icon="trophy-outline"
                label={cat.headlinePrize ? `Up to ${cat.headlinePrize.maxTeamCoins}` : 'Pool'}
              />
              <HeroStat
                icon="shield-checkmark-outline"
                label={detail.rules.platformFeePercent > 0 ? `${detail.rules.platformFeePercent}% fee` : '0% fee'}
              />
            </View>
          </Animated.View>
          <Animated.View style={{ height: detailPullY }} />
        </View>
        </PetAnchor>

        {/* 1: Sticky Magnetic Seam Dock (Deep Obsidian Backing + Curved Alabaster Lip + Sub-Navigation) */}
        <View style={styles.stickyDockShell} testID="detail-sticky-dock">
          <View style={styles.stickyObsidianLip} />
          <Animated.View
            style={[
              styles.stickyAlabasterLip,
              {
                borderTopLeftRadius: sheetCornerRadius,
                borderTopRightRadius: sheetCornerRadius,
              },
            ]}
          >
            <Animated.View style={[styles.magneticHandle, { opacity: seamPillOpacity }]} />
            <View style={styles.subTabsContainer}>
              <View style={styles.subTabsRow} accessibilityRole="tablist">
                <Pressable
                  onPress={() => setActiveTab('rooms')}
                  style={[styles.subTabBtn, activeTab === 'rooms' && styles.subTabActive]}
                  accessibilityRole="tab"
                  aria-selected={activeTab === 'rooms'}
                >
                  <AppText
                    weight="bold"
                    size={14}
                    color={activeTab === 'rooms' ? arenaLight.text : arenaLight.textMuted}
                  >
                    Rooms & Seats ({detail.rooms.length})
                  </AppText>
                </Pressable>

                <Pressable
                  onPress={() => setActiveTab('overview')}
                  style={[styles.subTabBtn, activeTab === 'overview' && styles.subTabActive]}
                  accessibilityRole="tab"
                  aria-selected={activeTab === 'overview'}
                >
                  <AppText
                    weight="bold"
                    size={14}
                    color={activeTab === 'overview' ? arenaLight.text : arenaLight.textMuted}
                  >
                    Overview & Rules
                  </AppText>
                </Pressable>
              </View>
            </View>
          </Animated.View>
        </View>

        {/* 2: Warm Alabaster Content Body */}
        <View style={styles.alabasterSheetBody}>
          <View style={styles.sheetContainer}>
            {/* Dual-Column Desktop / Single-Focus Mobile Body */}
            <View style={isWide ? styles.desktopGrid : styles.mobileCol}>
              {/* Left / Main Flow Column */}
              <View style={styles.leftCol}>
                {activeTab === 'rooms' ? (
                  <>
                    {/* 1. Clean Format Square Tile Strip (7bee8abc date-picker aesthetic) */}
                    {formats.length > 0 && (
                      <PetAnchor id="stakeDetail.formats" funnel="stake">
                        <View style={styles.sectionBlock}>
                        <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
                          1 · SELECT FORMAT
                        </AppText>
                        <Animated.ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.formatTilesRow}
                        >
                          {formats.map((fmt) => {
                            const selected = fmt.formatKey === activeFormat;
                            const label = FORMAT_LABELS[fmt.formatKey] ?? fmt.formatKey;
                            return (
                              <Pressable
                                key={fmt.formatKey}
                                onPress={() => {
                                  setSelectedFormat(fmt.formatKey);
                                  setSelectedRoomId(null);
                                  setSelectedSeat(null);
                                  setSeatStolenNotice(null);
                                }}
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                                {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
                                style={[styles.formatTile, selected && styles.formatTileSelected]}
                                testID={`detail-format-${fmt.formatKey}`}
                              >
                                <AppText
                                  weight="bold"
                                  size={11}
                                  color={selected ? obsidian.textMuted : arenaLight.textFaint}
                                >
                                  {fmt.openRoomCount > 0 ? `${fmt.openRoomCount} open` : 'Full'}
                                </AppText>
                                <AppText
                                  weight="extrabold"
                                  size={20}
                                  color={selected ? obsidian.text : arenaLight.text}
                                >
                                  {label}
                                </AppText>
                                <AppText
                                  numeric
                                  weight="semibold"
                                  size={11.5}
                                  color={selected ? obsidian.textMuted : arenaLight.textMuted}
                                >
                                  {fmt.entryCoinsMin} c
                                </AppText>
                              </Pressable>
                            );
                          })}
                        </Animated.ScrollView>
                      </View>
                      </PetAnchor>
                    )}

                    <View style={styles.divider} />

                    {/* 2. Clean Service-Row Style Room Selector (7bee8abc Haircut row aesthetic) */}
                    <PetAnchor id="stakeDetail.rooms" funnel="stake">
                    <View style={styles.sectionBlock}>
                      <View style={styles.sectionHeaderRow}>
                        <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
                          2 · CHOOSE ROOM
                        </AppText>
                        {activeFormat && (
                          <AppText weight="semibold" size={12} color={arenaLight.textFaint}>
                            {FORMAT_LABELS[activeFormat]} · {roomsForFormat.length} rooms
                          </AppText>
                        )}
                      </View>

                      {roomsForFormat.length === 0 ? (
                        <View style={styles.emptyRoomsBox}>
                          <AppText weight="bold" size={14} color={arenaLight.text}>
                            {t('stake.emptyCategoriesTitle')}
                          </AppText>
                          <AppText size={13} color={arenaLight.textMuted}>
                            No individual rooms exist for this format right now. Try switching format above.
                          </AppText>
                        </View>
                      ) : (
                        <View style={styles.roomRows}>
                          {roomsForFormat.map((rm) => {
                            const isActive = rm.id === activeRoom?.id;
                            const countdown = formatServerCountdown(rm.startsAt, nowMs);
                            const tone = lifecycleTone(rm.lifecycleState);
                            return (
                              <Pressable
                                key={rm.id}
                                onPress={() => {
                                  setSelectedRoomId(rm.id);
                                  setSeatStolenNotice(null);
                                  if (selectedSeat?.roomId !== rm.id) setSelectedSeat(null);
                                }}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isActive }}
                                {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
                                style={[styles.roomRow, isActive && styles.roomRowActive]}
                                testID={`detail-room-row-${rm.id}`}
                              >
                                <View style={styles.roomLeft}>
                                  <View style={styles.roomTitleLine}>
                                    <AppText
                                      weight="bold"
                                      size={15}
                                      color={isActive ? obsidian.text : arenaLight.text}
                                      numberOfLines={1}
                                      style={{ flexShrink: 1 }}
                                    >
                                      {rm.title || `Room #${rm.seq}`}
                                    </AppText>
                                    {rm.mySeat && (
                                      <View style={styles.bookedPill}>
                                        <Ionicons name="checkmark-circle" size={12} color="#047857" />
                                        <AppText weight="bold" size={11} color="#047857">
                                          Booked
                                        </AppText>
                                      </View>
                                    )}
                                  </View>

                                  <AppText
                                    numeric
                                    size={12.5}
                                    color={isActive ? obsidian.textMuted : arenaLight.textMuted}
                                    numberOfLines={1}
                                  >
                                    {rm.startsAt
                                      ? `${formatScheduleStamp(rm.startsAt, locale)}${countdown ? ` · ${countdown}` : ''}`
                                      : t('stake.instantStart')}
                                    {` · ${rm.filledPlayers}/${rm.maxPlayers} seats`}
                                  </AppText>

                                  <View style={styles.roomStatusInline}>
                                    <View style={[styles.tinyDot, { backgroundColor: isActive ? '#34D399' : tone.dot }]} />
                                    <AppText
                                      weight="semibold"
                                      size={11.5}
                                      color={isActive ? '#A7F3D0' : tone.text}
                                    >
                                      {t(`stake.lifecycle.${rm.lifecycleState}`)} ·{' '}
                                      {rm.playersPerSide > 1
                                        ? `Team prize ${rm.teamPrizeCoins} (${rm.prizePerWinnerCoins}/winner)`
                                        : `Win ${rm.teamPrizeCoins}`}
                                    </AppText>
                                  </View>
                                </View>

                                <View style={styles.roomRight}>
                                  <AppText
                                    numeric
                                    weight="extrabold"
                                    size={16}
                                    color={isActive ? obsidian.text : arenaLight.text}
                                  >
                                    {rm.entryCoins}
                                  </AppText>
                                  <AppText
                                    size={11}
                                    color={isActive ? obsidian.textMuted : arenaLight.textFaint}
                                  >
                                    coins
                                  </AppText>
                                  <Ionicons
                                    name="chevron-forward"
                                    size={16}
                                    color={isActive ? obsidian.text : arenaLight.textFaint}
                                  />
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>
                      )}
                    </View>
                    </PetAnchor>

                    {/* 3. Team & Seat Picker */}
                    {seatStolenNotice && (
                      <View style={styles.stolenBanner}>
                        <Ionicons name="alert-circle-outline" size={17} color="#92400E" />
                        <AppText weight="bold" size={13} color="#78350F" style={{ flex: 1 }}>
                          {seatStolenNotice}
                        </AppText>
                      </View>
                    )}

                    {activeRoom && (
                      <>
                        <View style={styles.divider} />
                        <View style={styles.sectionBlock}>
                          <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
                            3 · PICK SEAT
                          </AppText>
                          <SeatSelector
                            room={activeRoom}
                            selectedSeat={selectedSeat}
                            eligible={cat.eligible}
                            onSelectSeat={(draft) => {
                              setSeatStolenNotice(null);
                              setSelectedSeat(draft);
                            }}
                          />
                        </View>

                        {/* Upfront Pre-Booking Terms Summary & Link to Full Rules Tab */}
                        <Pressable
                          onPress={() => setActiveTab('overview')}
                          style={styles.termsStrip}
                          accessibilityRole="button"
                        >
                          <Ionicons name="shield-checkmark-outline" size={16} color="#047857" />
                          <AppText size={12.5} color={arenaLight.textMuted} style={{ flex: 1 }}>
                            Locked in escrow once booked · Auto-refunds 100% if cancelled by admin or minimum rules aren’t met ·{' '}
                            <AppText weight="bold" size={12.5} color={arenaLight.text}>
                              View full rules →
                            </AppText>
                          </AppText>
                        </Pressable>

                        {/* If mobile already booked this room, keep instant manage card accessible without blocking */}
                        {!isWide && activeRoom.mySeat && (
                          <View style={styles.mobileBookedCard} testID="booking-confirmed-banner">
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                              <Ionicons name="checkmark-circle" size={18} color="#047857" />
                              <AppText weight="bold" size={14} color="#065F46">
                                {t('stake.bookingConfirmedTitle')} · Team {activeRoom.mySeat.side} Seat {activeRoom.mySeat.slotNumber}
                              </AppText>
                            </View>
                            <Pressable
                              onPress={() => setMobileReviewOpen(true)}
                              style={styles.mobileManageBtn}
                              accessibilityRole="button"
                            >
                              <AppText weight="bold" size={13} color={arenaLight.text}>
                                Manage booking / View details
                              </AppText>
                            </Pressable>
                          </View>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  /* Tab 2: Overview, Prize Breakdown & Full Rules (SmartSelect inspired!) */
                  <View style={styles.overviewWrap}>
                    {catDesc && (
                      <View style={styles.cleanCard}>
                        <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
                          CATEGORY OVERVIEW
                        </AppText>
                        <AppText size={14} color={arenaLight.text} style={{ lineHeight: 21 }}>
                          {catDesc}
                        </AppText>
                      </View>
                    )}

                    {/* 2-Up SmartSelect Info Tiles */}
                    <View style={styles.pairTilesRow}>
                      <View style={styles.infoTile}>
                        <Ionicons name="people-outline" size={20} color="#1D4ED8" />
                        <AppText size={12} color={arenaLight.textFaint}>Active Format</AppText>
                        <AppText weight="extrabold" size={16} color={arenaLight.text}>
                          {activeFormat ? FORMAT_LABELS[activeFormat] : 'Solo'}
                        </AppText>
                      </View>
                      <View style={styles.infoTile}>
                        <Ionicons name="timer-outline" size={20} color="#047857" />
                        <AppText size={12} color={arenaLight.textFaint}>Quiz Structure</AppText>
                        <AppText weight="extrabold" size={16} color={arenaLight.text}>
                          {cat.questionCount} Qs · {durationMins} min
                        </AppText>
                      </View>
                    </View>

                    {/* Clean Prize Breakdown */}
                    {activeRoom && (
                      <View style={styles.cleanCard}>
                        <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
                          PRIZE BREAKDOWN ({activeRoom.title || `Room #${activeRoom.seq}`})
                        </AppText>
                        <View style={styles.prizeLine}>
                          <AppText size={14} color={arenaLight.textMuted}>
                            {activeRoom.playersPerSide > 1 ? 'Winning Team Pool' : 'Winner Reward'}
                          </AppText>
                          <AppText numeric weight="extrabold" size={16} color="#047857">
                            {activeRoom.teamPrizeCoins} {t('common.coins')}
                          </AppText>
                        </View>
                        {activeRoom.playersPerSide > 1 && (
                          <View style={styles.prizeLine}>
                            <AppText size={14} color={arenaLight.textMuted}>
                              Per Winning Player
                            </AppText>
                            <AppText numeric weight="bold" size={15} color={arenaLight.text}>
                              {activeRoom.prizePerWinnerCoins} {t('common.coins')}
                            </AppText>
                          </View>
                        )}
                        <View style={styles.prizeLine}>
                          <AppText size={14} color={arenaLight.textMuted}>
                            {t('stake.platformFeeLabel')}
                          </AppText>
                          <AppText numeric weight="semibold" size={14} color={arenaLight.text}>
                            {activeRoom.platformFeePercent > 0 ? `${activeRoom.platformFeePercent}%` : t('stake.zeroFeeLabel')}
                          </AppText>
                        </View>
                      </View>
                    )}

                    {/* Rules & Policies */}
                    <PetAnchor id="stakeDetail.rules" funnel="stake">
                    <View style={styles.cleanCard}>
                      <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
                        {t('stake.rulesSectionTitle').toUpperCase()}
                      </AppText>
                      <RuleItem
                        label={t('stake.refundPolicy')}
                        body={
                          (locale === 'hi' ? detail.rules.cancellationPolicyHi : detail.rules.cancellationPolicyEn) ||
                          'Confirmed seats lock in escrow until match kickoff. Automatic 100% refunds apply only if cancelled by admin, underfilled below minimum players, or on exact score draws.'
                        }
                      />
                      <View style={styles.divider} />
                      <RuleItem
                        label={t('stake.minParticipation')}
                        body={
                          (locale === 'hi' ? detail.rules.minParticipationNoteHi : detail.rules.minParticipationNoteEn) ||
                          (activeRoom?.minimumHumans
                            ? `Needs at least ${activeRoom.minimumHumans} real player(s) per side before kickoff${activeRoom.allowBots ? ' (remaining open slots may use balanced practice opponents)' : ''}.`
                            : 'All seats must be filled before kickoff, otherwise entry coins are returned.')
                        }
                      />
                      <View style={styles.divider} />
                      <RuleItem
                        label={t('stake.scoringRules')}
                        body={
                          (locale === 'hi' ? detail.rules.scoringHi : detail.rules.scoringEn) ||
                          (locale === 'hi' ? detail.rules.tiePolicyHi : detail.rules.tiePolicyEn) ||
                          'Fastest accurate score wins. Same-score draws trigger automatic 100% entry refunds to all human players.'
                        }
                      />
                      {(detail.rules.generalEn || detail.rules.generalHi) && (
                        <>
                          <View style={styles.divider} />
                          <RuleItem
                            label={t('stake.generalRules')}
                            body={(locale === 'hi' ? detail.rules.generalHi : detail.rules.generalEn) ?? ''}
                          />
                        </>
                      )}
                      {(detail.rules.joiningRestrictionsEn || detail.rules.joiningRestrictionsHi) && (
                        <>
                          <View style={styles.divider} />
                          <RuleItem
                            label={t('stake.joiningRestrictions')}
                            body={(locale === 'hi' ? detail.rules.joiningRestrictionsHi : detail.rules.joiningRestrictionsEn) ?? ''}
                          />
                        </>
                      )}
                    </View>
                    </PetAnchor>

                    <Pressable
                      onPress={() => setActiveTab('rooms')}
                      style={styles.backToRoomsBtn}
                      accessibilityRole="button"
                    >
                      <AppText weight="bold" size={14} color="#FFFFFF">
                        Back to Rooms & Seat Selection
                      </AppText>
                    </Pressable>
                  </View>
                )}
              </View>

              {/* Desktop Right Sticky Review Slip (7bee8abc Dual-Screen Layout!) */}
              {isWide && activeRoom && (
                <View style={styles.rightStickyCol}>
                  <BookingReviewPanel
                    detail={detail}
                    room={activeRoom}
                    selectedSeat={selectedSeat}
                    onBookingConfirmed={() => {
                      setSelectedSeat(null);
                      void detailQ.refetch();
                    }}
                    onSeatUnavailable={() => {
                      setSelectedSeat(null);
                      void detailQ.refetch();
                    }}
                    onRefreshRequested={() => detailQ.refetch().then(() => undefined)}
                  />
                </View>
              )}
            </View>
          </View>
        </View>
      </Animated.ScrollView>

      {/* Mobile Sticky Bottom Action Bar -> Opens Dedicated 7bee8abc Confirmation Sheet */}
      {!isWide && activeRoom && !activeRoom.mySeat && (
        <View style={styles.mobileBottomBar}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText weight="bold" size={13} color={arenaLight.text} numberOfLines={1}>
              {selectedSeatLabel || 'Tap an open seat above'}
            </AppText>
            <AppText numeric size={12} color={arenaLight.textFaint}>
              {activeRoom.entryCoins} {t('common.coins')} · {activeRoom.title || `Room #${activeRoom.seq}`}
            </AppText>
          </View>
          <Pressable
            disabled={!hasValidSeatForActiveRoom}
            onPress={() => setMobileReviewOpen(true)}
            style={[
              styles.mobileReviewCta,
              !hasValidSeatForActiveRoom && styles.mobileReviewCtaDisabled,
            ]}
            accessibilityRole="button"
            testID="mobile-review-open-btn"
          >
            <AppText
              weight="bold"
              size={13.5}
              color={hasValidSeatForActiveRoom ? '#FFFFFF' : '#64748B'}
            >
              Review & Book
            </AppText>
            <Ionicons
              name="arrow-forward"
              size={15}
              color={hasValidSeatForActiveRoom ? '#FFFFFF' : '#64748B'}
            />
          </Pressable>
        </View>
      )}

      {/* Mobile Dedicated 7bee8abc Right-Screen Review & Confirm Sheet Modal */}
      {!isWide && activeRoom && (
        <Modal
          visible={mobileReviewOpen}
          animationType="slide"
          transparent
          onRequestClose={() => setMobileReviewOpen(false)}
        >
          <View style={styles.reviewBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMobileReviewOpen(false)} />
            <ScrollView
              bounces={false}
              style={styles.reviewSheetScroll}
              contentContainerStyle={styles.reviewSheetContent}
            >
              <BookingReviewPanel
                detail={detail}
                room={activeRoom}
                selectedSeat={selectedSeat}
                onBookingConfirmed={() => {
                  setSelectedSeat(null);
                  void detailQ.refetch();
                }}
                onSeatUnavailable={() => {
                  setSelectedSeat(null);
                  void detailQ.refetch();
                }}
                onRefreshRequested={() => detailQ.refetch().then(() => undefined)}
                onCloseSheet={() => setMobileReviewOpen(false)}
              />
            </ScrollView>
          </View>
        </Modal>
      )}
    </Screen>
  );
}

function HeroStat({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  return (
    <View style={styles.heroStatItem}>
      <View style={styles.heroStatCircle}>
        <Ionicons name={icon} size={17} color="#FFFFFF" />
      </View>
      <AppText numeric weight="semibold" size={11.5} color={obsidian.textMuted} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

function RuleItem({ label, body }: { label: string; body: string }) {
  return (
    <View style={styles.ruleItem}>
      <AppText weight="bold" size={13.5} color={arenaLight.text}>
        {label}
      </AppText>
      <AppText size={13} color={arenaLight.textMuted} style={{ lineHeight: 19 }}>
        {body}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 132,
    backgroundColor: arenaLight.surface,
  },
  obsidianHero: {
    backgroundColor: obsidian.bg,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 14,
  },
  pinnedTopBar: {
    backgroundColor: obsidian.bg,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
    zIndex: 40,
  },
  heroContainer: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    gap: 16,
  },
  topBar: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  dockMiniTitleWrap: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: obsidian.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
  },
  heroIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  heroEmblem: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: {
    letterSpacing: 0.8,
  },
  heroQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  heroStatItem: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  heroStatCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyDockShell: {
    zIndex: 35,
    backgroundColor: obsidian.bg,
  },
  stickyObsidianLip: {
    height: 36,
    backgroundColor: obsidian.bg,
  },
  stickyAlabasterLip: {
    backgroundColor: arenaLight.surface,
    marginTop: -24,
    paddingTop: 8,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
  },
  magneticHandle: {
    alignSelf: 'center',
    width: 38,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#C9C4B8',
    marginBottom: 6,
  },
  subTabsContainer: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
  },
  alabasterSheetBody: {
    flex: 1,
    backgroundColor: arenaLight.surface,
    paddingTop: 16,
    paddingHorizontal: 16,
  },
  sheetContainer: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    gap: 18,
  },
  subTabsRow: {
    flexDirection: 'row',
    gap: 20,
  },
  subTabBtn: {
    minHeight: 44,
    paddingHorizontal: 4,
    paddingBottom: 10,
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  subTabActive: {
    borderBottomColor: obsidian.bg,
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 28,
  },
  mobileCol: {
    gap: 18,
  },
  leftCol: {
    flex: 1,
    minWidth: 0,
    gap: 18,
  },
  rightStickyCol: {
    width: 390,
    ...(Platform.OS === 'web' ? ({ position: 'sticky', top: 76 } as object) : {}),
  },
  sectionBlock: {
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  divider: {
    height: 1,
    backgroundColor: arenaLight.surfaceAlt,
  },
  formatTilesRow: {
    gap: 10,
  },
  formatTile: {
    minWidth: 82,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: arenaLight.surface,
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    gap: 3,
  },
  formatTileSelected: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  emptyRoomsBox: {
    padding: 20,
    borderRadius: 16,
    backgroundColor: arenaLight.bg,
    borderWidth: 1,
    borderColor: arenaLight.border,
    gap: 6,
  },
  roomRows: {
    gap: 10,
  },
  roomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: arenaLight.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: arenaLight.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 72,
  },
  roomRowActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  roomLeft: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  roomTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bookedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  roomStatusInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tinyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  roomRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 1,
  },
  stolenBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
  },
  termsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: arenaLight.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  mobileBookedCard: {
    backgroundColor: '#ECFDF5',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 14,
    gap: 10,
  },
  mobileManageBtn: {
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: arenaLight.surface,
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overviewWrap: {
    gap: 14,
  },
  cleanCard: {
    backgroundColor: arenaLight.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 18,
    gap: 12,
  },
  pairTilesRow: {
    flexDirection: 'row',
    gap: 12,
  },
  infoTile: {
    flex: 1,
    backgroundColor: arenaLight.bg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 16,
    gap: 5,
  },
  prizeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  ruleItem: {
    gap: 3,
  },
  backToRoomsBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: arenaLight.surface,
    borderTopWidth: 1,
    borderTopColor: arenaLight.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  mobileReviewCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: obsidian.bg,
  },
  mobileReviewCtaDisabled: {
    backgroundColor: arenaLight.surfaceAlt,
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  reviewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23,26,33,0.6)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  reviewSheetScroll: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
  },
  reviewSheetContent: {
    padding: 12,
    paddingBottom: 24,
  },
});
