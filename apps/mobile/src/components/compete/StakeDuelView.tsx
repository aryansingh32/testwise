import { Ionicons } from '@expo/vector-icons';
import {
  DUEL_TEAM_SIZES,
  TEAM_SIZE_PLAYERS,
  type CompeteBootstrapDto,
  type CompeteTaxonomyPreferenceDto,
  type DuelTeamSize,
  type PaidDuelJoinResultDto,
  type PaidDuelOfferDto,
  type PaidDuelRoomSummaryDto,
} from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { ApiError, api } from '../../lib/api';
import { formatDateTime, useCountdown, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { trackTelemetryFunnel } from '../../lib/telemetry';
import { PetAnchor } from '../../pet/anchors';
import { emitPetIntent } from '../../pet/intent';
import { palette, radius } from '../../theme/tokens';
import { CoinIcon, fmtCoins, useWallet } from '../Wallet';
import { AppText, Button, Chip, ErrorState, Loading, Pill, StateView, arena } from '../ui';
import { StakeTeamNotice } from './StakeTeamNotice';
import { StakeRoomModal } from './StakeRoomModal';

type TeamSizeFilter = 'all' | DuelTeamSize;
type StatusFilter = 'all' | 'upcoming' | 'opening_soon' | 'live' | 'completed';

interface StakeDuelViewProps {
  bootstrap?: CompeteBootstrapDto;
  prefs?: CompeteTaxonomyPreferenceDto;
  onClearTaxonomy?: () => void;
}

function formatClockMMSS(countdown: ReturnType<typeof useCountdown>) {
  if (countdown.parts.d > 0 || countdown.parts.h > 0) return countdown.label;
  return `${String(countdown.parts.m).padStart(2, '0')}:${String(countdown.parts.s).padStart(2, '0')}`;
}

function roomDotColors(status: string) {
  switch (status) {
    case 'OPEN':
      return { dot: palette.green, pillBg: 'rgba(16,185,129,0.16)', pillText: '#6EE7B7' };
    case 'WAITING':
      return { dot: palette.amber, pillBg: 'rgba(245,158,11,0.16)', pillText: '#FDE68A' };
    case 'MATCHED':
      return { dot: palette.blue, pillBg: 'rgba(59,130,246,0.18)', pillText: '#93C5FD' };
    case 'ACTIVE':
      return { dot: palette.red, pillBg: 'rgba(239,68,68,0.18)', pillText: '#FCA5A5' };
    case 'CANCELLED':
      return { dot: '#94A3B8', pillBg: 'rgba(148,163,184,0.16)', pillText: '#CBD5E1' };
    default:
      return { dot: '#94A3B8', pillBg: 'rgba(148,163,184,0.14)', pillText: '#CBD5E1' };
  }
}

function MyScheduledBattleBanner({
  offer,
  onOpenLobby,
  onLeaveRoom,
  leaveBusy,
}: {
  offer: PaidDuelOfferDto;
  onOpenLobby: (offer: PaidDuelOfferDto) => void;
  onLeaveRoom: (roomId: string) => void;
  leaveBusy: boolean;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const myRoom = offer.myRoom!;
  const matchedSummary = offer.roomsList?.find((r) => r.id === myRoom.id);
  const targetIso = myRoom.startsAt ?? myRoom.waitingUntil ?? null;
  const hasValidTarget = Boolean(targetIso && !Number.isNaN(Date.parse(targetIso)));
  const cd = useCountdown(hasValidTarget ? targetIso! : 0);

  const playersPerSide = matchedSummary?.playersPerSide ?? offer.playersPerSide ?? 1;
  const live = myRoom.status === 'ACTIVE';
  const bothReady = Boolean(
    myRoom.status === 'MATCHED' ||
      myRoom.status === 'ACTIVE' ||
      (matchedSummary &&
        matchedSummary.sideACount >= playersPerSide &&
        matchedSummary.sideBCount >= playersPerSide),
  );

  const cutoffMs =
    myRoom.startsAt && !Number.isNaN(Date.parse(myRoom.startsAt))
      ? Date.parse(myRoom.startsAt) - 30_000
      : null;
  const canLeave = Boolean(
    (myRoom.status === 'WAITING' && (!myRoom.startsAt || cd.now < Date.parse(myRoom.startsAt))) ||
      (myRoom.status === 'MATCHED' && cutoffMs !== null && cd.now < cutoffMs),
  );

  const statusText = live ? t('coinDuels.roomStatus.ACTIVE') : bothReady
    ? myRoom.startsAt
      ? t('coinDuels.bothReadyAt', { time: formatDateTime(myRoom.startsAt, language) })
      : t('coinDuels.bothReadySoon')
    : myRoom.startsAt
      ? t('coinDuels.waitingForStart', { time: formatDateTime(myRoom.startsAt, language) })
      : t('coinDuels.waitingContestants');

  return (
    <View style={styles.myBattleCard}>
      <View style={styles.myBattleTop}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
          <Pill label={t('coinDuels.roomTitle', { seq: myRoom.seq })} color={palette.amber} />
          <Pill label={offer.teamSize} color="rgba(255,255,255,0.14)" textColor="#FFFFFF" />
          {playersPerSide > 1 && <Pill
            label={`${matchedSummary?.teams?.[myRoom.side].name ?? (myRoom.side === 'A' ? t('coinDuels.teamA') : t('coinDuels.teamB'))} #${myRoom.slotNumber}`}
            color="rgba(16,185,129,0.22)"
            textColor="#6EE7B7"
          />}
        </View>
        {hasValidTarget && !cd.done && (
          <View style={styles.heroClockBox}>
            <Ionicons name="timer-outline" size={14} color={palette.ink} />
            <AppText numeric weight="extrabold" size={14} color={palette.ink}>
              {formatClockMMSS(cd)}
            </AppText>
          </View>
        )}
      </View>

      <View style={{ gap: 2 }}>
        <AppText weight="extrabold" size={15} color="#FFFFFF" numberOfLines={1}>
          {L(offer.titleEn, offer.titleHi)}
        </AppText>
        <AppText size={12} weight="semibold" color={bothReady ? '#6EE7B7' : '#FDE68A'}>
          {statusText}
        </AppText>
      </View>

      <StakeTeamNotice room={matchedSummary} />
      <View style={styles.myBattleActions}>
        <Button
          title={t('coinDuels.openLobby')}
          icon="enter-outline"
          size="md"
          onPress={() => onOpenLobby(offer)}
          style={{ flex: 1 }}
        />
        {canLeave && (
          <Button
            title={t('coinDuels.leaveAndRefund')}
            size="md"
            variant="secondary"
            theme={arena}
            loading={leaveBusy}
            onPress={() => onLeaveRoom(myRoom.id)}
            style={{ flex: 1 }}
          />
        )}
      </View>
    </View>
  );
}

function RoomStripChip({
  room,
  isMine,
  onPress,
}: {
  room: PaidDuelRoomSummaryDto;
  isMine: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { language } = useSession();
  const colors = roomDotColors(room.status);
  const perSide = room.playersPerSide || TEAM_SIZE_PLAYERS[room.teamSize] || 1;
  const sideADots = Math.min(4, Math.max(1, perSide));

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.roomChip,
        isMine && styles.roomChipMine,
        room.status === 'CANCELLED' && styles.roomChipMuted,
        pressed && { opacity: 0.82 },
      ]}
    >
      <View style={styles.roomChipTop}>
        <View style={[styles.roomStatusDot, { backgroundColor: colors.dot }]} />
        <AppText weight="extrabold" size={12} color="#FFFFFF">
          {t('coinDuels.roomTitle', { seq: room.seq })}
        </AppText>
        <View style={[styles.roomStatusBadge, { backgroundColor: colors.pillBg }]}>
          <AppText weight="bold" size={10} color={colors.pillText}>
            {t(`coinDuels.roomStatus.${room.status}` as never, { defaultValue: room.status })}
          </AppText>
        </View>
      </View>

      {room.startsAt && (
        <AppText size={10} color="rgba(255,255,255,0.68)" numberOfLines={1}>
          {formatDateTime(room.startsAt, language)}
        </AppText>
      )}

      <View style={styles.seatDotsRow}>
        <View style={styles.sideDots}>
          {Array.from({ length: sideADots }, (_, idx) => {
            const filled = idx < room.sideACount;
            return (
              <View
                key={`A-${idx}`}
                style={[
                  styles.seatDot,
                  filled ? { backgroundColor: palette.blue, borderColor: '#93C5FD' } : styles.seatDotEmpty,
                ]}
              />
            );
          })}
        </View>
        <AppText size={9} weight="extrabold" color="rgba(255,255,255,0.45)">
          {t('duels.vs')}
        </AppText>
        <View style={styles.sideDots}>
          {Array.from({ length: sideADots }, (_, idx) => {
            const filled = idx < room.sideBCount;
            return (
              <View
                key={`B-${idx}`}
                style={[
                  styles.seatDot,
                  filled ? { backgroundColor: palette.violet, borderColor: '#C4B5FD' } : styles.seatDotEmpty,
                ]}
              />
            );
          })}
        </View>
        <AppText numeric size={10} weight="bold" color="#CBD5E1" style={{ marginLeft: 'auto' }}>
          {room.filledPlayers}/{room.maxPlayers}
        </AppText>
      </View>
    </Pressable>
  );
}

export function StakeDuelView({ bootstrap, prefs, onClearTaxonomy }: StakeDuelViewProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config, language } = useSession();
  const qc = useQueryClient();

  const [teamSizeFilter, setTeamSizeFilter] = useState<TeamSizeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [modalState, setModalState] = useState<{ offerId: string; roomId?: string | null } | null>(
    null,
  );

  const policy = config?.['duels.paid'];
  const walletEnabled = config?.['wallet.settings']?.enabled !== false;
  const stakeAllowedByPolicy = bootstrap?.eligibility?.stakeDuelAllowed ?? Boolean(policy?.enabled);
  const earnedOnly = policy?.entrySource === 'EARNED_ONLY' || Boolean(bootstrap?.eligibility?.isMinor);

  const filters = new URLSearchParams();
  if (teamSizeFilter !== 'all') filters.set('teamSize', teamSizeFilter);
  if (statusFilter !== 'all') filters.set('status', statusFilter);
  if (prefs?.examId) filters.set('examId', prefs.examId);
  if (prefs?.subjectId) filters.set('subjectId', prefs.subjectId);
  if (prefs?.chapterId) filters.set('chapterId', prefs.chapterId);
  if (prefs?.topicId) filters.set('topicId', prefs.topicId);
  if (prefs?.difficulty) filters.set('difficulty', prefs.difficulty);
  const queryString = filters.toString();

  const walletQ = useWallet();
  const canBrowse = Boolean(policy?.enabled && walletEnabled && stakeAllowedByPolicy);
  const offersQ = useQuery({
    queryKey: ['paid-duels', queryString],
    queryFn: () => api<PaidDuelOfferDto[]>(`/v1/duels/paid${queryString ? `?${queryString}` : ''}`),
    enabled: canBrowse,
    refetchInterval: modalState ? 4_000 : 10_000,
  });

  const bookingsQ = useQuery({
    queryKey: ['paid-duels', 'mine'],
    queryFn: () => api<PaidDuelOfferDto[]>('/v1/duels/paid?mine=true'),
    enabled: canBrowse,
    refetchInterval: 15_000,
  });

  const available = walletQ.data
    ? earnedOnly
      ? walletQ.data.wallet.earned
      : walletQ.data.wallet.available
    : null;

  const joinMut = useMutation({
    mutationFn: ({ offer, roomId }: { offer: PaidDuelOfferDto; roomId?: string }) =>
      api<PaidDuelJoinResultDto>(roomId
        ? `/v1/duels/paid/rooms/${encodeURIComponent(roomId)}/join`
        : `/v1/duels/paid/offers/${encodeURIComponent(offer.id)}/join`, { method: 'POST', body: { expectedEntryCoins: offer.entryCoins } }),
    onSuccess: (res, { offer: o }) => {
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
      router.push({
        pathname: '/duels/play',
        params: {
          paid: '1',
          room: res.roomId,
          entry: String(o.entryCoins),
          prize: String(o.prizeCoins),
          teamSize: res.teamSize || o.teamSize,
          seq: String(res.seq),
          ...(res.startsAt ? { startsAt: res.startsAt } : {}),
          ...(res.duelId ? { duelId: res.duelId } : {}),
        },
      });
    },
    onError: (e) => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      const msg = e instanceof ApiError ? e.message : t('errors.unknown');
      Alert.alert(t('coinDuels.title'), msg);
    },
  });

  const leaveMut = useMutation({
    mutationFn: (roomId: string) =>
      api(`/v1/duels/paid/rooms/${encodeURIComponent(roomId)}/leave`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
    },
    onError: (e) => {
      const msg = e instanceof ApiError ? e.message : t('errors.unknown');
      Alert.alert(t('coinDuels.title'), msg);
    },
  });

  if (!policy?.enabled || !walletEnabled) {
    return (
      <View style={styles.pad}>
        <StateView
          theme={arena}
          icon="lock-closed-outline"
          title={t('compete.states.disabledTitle')}
          body={t('coinDuels.off')}
        />
      </View>
    );
  }

  if (!stakeAllowedByPolicy) {
    return (
      <View style={styles.pad}>
        <StateView
          theme={arena}
          icon="shield-outline"
          title={t('compete.states.restrictedTitle')}
          body={
            L(bootstrap?.eligibility?.stakeDuelReasonEn, bootstrap?.eligibility?.stakeDuelReasonHi) ||
            t('compete.states.restrictedBody')
          }
        />
      </View>
    );
  }

  const offers = offersQ.data ?? [];
  const myActiveOffers = bookingsQ.data
    ? bookingsQ.data.flatMap((offer) =>
        offer.roomsList.flatMap((room): PaidDuelOfferDto[] => {
          if (!room.mySeat || (room.status !== 'WAITING' && room.status !== 'MATCHED' && room.status !== 'ACTIVE')) return [];
          const { id, seq, status, startsAt, waitingUntil, duelId, mySeat } = room;
          return [{ ...offer, myRoom: { id, seq, status, startsAt, waitingUntil, duelId, ...mySeat } }];
        }),
      )
    : offers.filter((offer) => Boolean(offer.myRoom));
  const recentRefundedRooms: Array<{ offer: PaidDuelOfferDto; room: PaidDuelRoomSummaryDto }> = [];
  for (const o of offers) {
    for (const r of o.roomsList ?? []) {
      const isMine = Boolean(r.mySeat || r.seats?.some((s) => s.isMe));
      if (isMine && (r.status === 'CANCELLED' || r.winnerSide === 'DRAW')) {
        recentRefundedRooms.push({ offer: o, room: r });
      }
    }
  }

  const activeModalOffer = modalState
    ? offers.find((o) => o.id === modalState.offerId) ?? null
    : null;

  const resumeRoom = (o: PaidDuelOfferDto) => {
    if (!o.myRoom) return;
    router.push({
      pathname: '/duels/play',
      params: {
        paid: '1',
        room: o.myRoom.id,
        entry: String(o.entryCoins),
        prize: String(o.prizeCoins),
        teamSize: o.teamSize,
        seq: String(o.myRoom.seq),
        ...(o.myRoom.startsAt ? { startsAt: o.myRoom.startsAt } : {}),
        ...(o.myRoom.duelId ? { duelId: o.myRoom.duelId } : {}),
      },
    });
  };

  const confirmSoloJoin = (offer: PaidDuelOfferDto, room?: PaidDuelRoomSummaryDto) => {
    if (joinMut.isPending || !offer.eligible || available === null || available < offer.entryCoins) return;
    Alert.alert(
      t(room ? 'coinDuels.confirmSoloRoom' : 'coinDuels.confirmEntry', { seq: room?.seq }),
      t('coinDuels.confirmEntryBody', { coins: fmtCoins(offer.entryCoins) }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('coinDuels.confirmJoin'), onPress: () => joinMut.mutate({ offer, roomId: room?.id }) },
      ],
    );
  };

  const triggerShortfall = (o: PaidDuelOfferDto) => {
    trackTelemetryFunnel('coin_duel', 'shortfall_topup', '/arena', { offerId: o.id });
    emitPetIntent({
      type: 'coin_shortfall',
      kind: 'duel',
      slugOrId: o.id,
      titleEn: o.titleEn,
      titleHi: o.titleHi,
      verifiedPriceCoins: o.entryCoins,
      availableCoins: available ?? 0,
      earnedOnly,
      returnTo: '/arena?tab=stake_duel',
      timestamp: Date.now(),
    });
  };

  const teamFilterOptions: Array<{ key: TeamSizeFilter; label: string }> = [
    { key: 'all', label: t('coinDuels.teamSizes.all') },
    ...DUEL_TEAM_SIZES.map((sz) => ({ key: sz, label: t(`coinDuels.teamSizes.${sz}`) })),
  ];

  const statusFilterOptions: Array<{ key: StatusFilter; label: string }> = [
    { key: 'all', label: t('coinDuels.statusFilters.all') },
    { key: 'upcoming', label: t('coinDuels.statusFilters.upcoming') },
    { key: 'opening_soon', label: t('coinDuels.statusFilters.openingSoon') },
    { key: 'live', label: t('coinDuels.statusFilters.live') },
    { key: 'completed', label: t('coinDuels.statusFilters.completed') },
  ];

  const hasAnyFilter = Boolean(
    teamSizeFilter !== 'all' ||
      statusFilter !== 'all' ||
      prefs?.examId ||
      prefs?.subjectId ||
      prefs?.chapterId ||
      prefs?.topicId ||
      prefs?.difficulty,
  );

  return (
    <View style={styles.wrap}>
      <PetAnchor id="coin.balance" route="/arena" subTab="stake_duel">
        <View style={styles.policyStrip}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText size={12} weight="bold" color="#FFFFFF">
              {available === null
                ? t(walletQ.isLoading ? 'coinDuels.loadingBalance' : 'coinDuels.balanceUnavailable')
                : t(earnedOnly ? 'coinDuels.earnedBalance' : 'coinDuels.balance', { coins: fmtCoins(available) })}
            </AppText>
            <AppText size={11} color="rgba(255,255,255,0.65)">
              {t('coinDuels.rules')}
            </AppText>
          </View>
          <PetAnchor id="coin.walletLink" route="/arena" subTab="stake_duel">
            <Pressable
              onPress={() => router.push('/wallet')}
              style={styles.walletBtn}
              accessibilityRole="button"
            >
              <Ionicons name="wallet-outline" size={14} color={palette.amber} />
              <AppText weight="bold" size={12} color={palette.amber}>
                {t('wallet.title')}
              </AppText>
            </Pressable>
          </PetAnchor>
        </View>
      </PetAnchor>

      {/* My Scheduled / Active Battle Hero Strip */}
      {myActiveOffers.length > 0 && (
        <View style={{ gap: 8 }}>
          <View style={styles.sectionMiniHead}>
            <Ionicons name="flash" size={14} color={palette.amber} />
            <AppText weight="extrabold" size={13} color="#FFFFFF">
              {t('coinDuels.myBattleTitle')}
            </AppText>
          </View>
          {myActiveOffers.map((o) => (
            <MyScheduledBattleBanner
              key={`my-${o.id}-${o.myRoom!.id}`}
              offer={o}
              onOpenLobby={resumeRoom}
              onLeaveRoom={(roomId) => {
                const room = o.roomsList.find((r) => r.id === roomId);
                const side = room?.mySeat?.side;
                if (side && room?.departureCancels?.[side]) {
                  Alert.alert(t('coinDuels.leaveAndRefund'), t('coinDuels.leaveDisbands'), [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('coinDuels.leaveAndRefund'), style: 'destructive', onPress: () => leaveMut.mutate(roomId) },
                  ]);
                } else leaveMut.mutate(roomId);
              }}
              leaveBusy={leaveMut.isPending}
            />
          ))}
        </View>
      )}

      {/* Recent Auto-Refund / Tie Refund Banner */}
      {recentRefundedRooms.slice(0, 2).map(({ offer: o, room: r }) => (
        <View key={`refund-${r.id}`} style={styles.refundStrip}>
          <Ionicons
            name={r.winnerSide === 'DRAW' ? 'git-compare-outline' : 'return-up-back-outline'}
            size={18}
            color={r.winnerSide === 'DRAW' ? '#6EE7B7' : '#FDE68A'}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Pill
                label={t('coinDuels.roomTitle', { seq: r.seq })}
                color="rgba(255,255,255,0.12)"
                textColor="#FFFFFF"
              />
              <Pill
                label={
                  r.winnerSide === 'DRAW'
                    ? t('coinDuels.tieRefundBanner')
                    : t('coinDuels.roomCancelled')
                }
                color={r.winnerSide === 'DRAW' ? 'rgba(16,185,129,0.22)' : 'rgba(245,158,11,0.22)'}
                textColor={r.winnerSide === 'DRAW' ? '#6EE7B7' : '#FDE68A'}
              />
            </View>
            <AppText size={12} color="#E2E8F0">
              {L(o.titleEn, o.titleHi)}
            </AppText>
          </View>
        </View>
      ))}

      {/* Quick Filters: Team Size + Status */}
      <View style={styles.filterGroup}>
        <View style={styles.teamFilters}>
          {teamFilterOptions.map((opt) => (
            <Chip
              key={opt.key}
              theme={arena}
              compact
              label={opt.label}
              active={teamSizeFilter === opt.key}
              onPress={() => setTeamSizeFilter(opt.key)}
            />
          ))}
        </View>

        <View style={styles.teamFilters}>
          {statusFilterOptions.map((opt) => (
            <Chip
              key={opt.key}
              theme={arena}
              compact
              label={opt.label}
              active={statusFilter === opt.key}
              onPress={() => setStatusFilter(opt.key)}
            />
          ))}
        </View>
      </View>

      {offersQ.isLoading ? (
        <Loading theme={arena} />
      ) : offersQ.error ? (
        <ErrorState theme={arena} error={offersQ.error} onRetry={offersQ.refetch} />
      ) : !offers.length ? (
        <StateView
          theme={arena}
          icon="flash-off-outline"
          title={t(hasAnyFilter ? 'coinDuels.noMatchingRooms' : 'coinDuels.none')}
          action={hasAnyFilter ? t('compete.taxonomy.reset') : undefined}
          onAction={
            hasAnyFilter
              ? () => {
                  setTeamSizeFilter('all');
                  setStatusFilter('all');
                  onClearTaxonomy?.();
                }
              : undefined
          }
        />
      ) : (
        <PetAnchor id="coin.offers" route="/arena" subTab="stake_duel">
          <View style={{ gap: 12 }}>
            {offers.map((o, idx) => {
              const canAfford = available !== null && available >= o.entryCoins;
              const full = o.openRooms + o.waitingRooms === 0;
              const resume = Boolean(o.myRoom);
              const nextStart = full ? null : o.nextStartsAt ?? o.startsAt;
              const perSide = o.playersPerSide || TEAM_SIZE_PLAYERS[o.teamSize] || 1;
              const roomsList = o.roomsList ?? [];

              const card = (
                <View key={o.id} style={styles.offerCard}>
                  {/* Top Title & Badges */}
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <Pill label={o.teamSize} color={palette.amber} />
                        {o.difficulty && (
                          <Pill
                            label={o.difficulty}
                            color={arena.surfaceAlt}
                            textColor="#CBD5E1"
                          />
                        )}
                      </View>
                      <AppText weight="extrabold" size={16} color="#FFFFFF" numberOfLines={2}>
                        {L(o.titleEn, o.titleHi)}
                      </AppText>
                      <AppText size={12} color="rgba(255,255,255,0.68)">
                        {t('coinDuels.questions', { q: o.questionCount, s: o.secondsPerQuestion })}
                        {o.examName ? ` · ${L(o.examName.en, o.examName.hi)}` : ''}
                        {o.subjectName ? ` · ${L(o.subjectName.en, o.subjectName.hi)}` : ''}
                        {o.topicName ? ` · ${L(o.topicName.en, o.topicName.hi)}` : ''}
                      </AppText>
                    </View>
                  </View>

                  {/* Economy & Start Time Row */}
                  <View style={styles.stakesRow}>
                    <View style={styles.stakeCol}>
                      <AppText size={11} color="rgba(255,255,255,0.6)">
                        {t('coinDuels.entry')}
                      </AppText>
                      <View style={styles.coinVal}>
                        <CoinIcon size={15} />
                        <AppText numeric weight="extrabold" size={18} color="#FFFFFF">
                          {fmtCoins(o.entryCoins)}
                        </AppText>
                      </View>
                    </View>

                    <Ionicons name="arrow-forward" size={16} color="rgba(255,255,255,0.35)" />

                    <View style={styles.stakeCol}>
                      <AppText size={11} color="rgba(255,255,255,0.6)">
                        {t('coinDuels.prize')}
                      </AppText>
                      <View style={styles.coinVal}>
                        <CoinIcon size={15} />
                        <AppText numeric weight="extrabold" size={18} color={palette.green}>
                          {fmtCoins(o.prizeCoins)}
                        </AppText>
                      </View>
                      {perSide > 1 && (
                        <AppText numeric size={10} weight="bold" color="#A7F3D0">
                          {t('coinDuels.winEach', { coins: fmtCoins(o.prizePerWinnerCoins) })}
                        </AppText>
                      )}
                    </View>

                    {nextStart && (
                      <View style={[styles.stakeCol, { alignItems: 'flex-end' }]}>
                        <AppText size={10} color="rgba(255,255,255,0.58)">
                          {t('coinDuels.opensAt', {
                            time: formatDateTime(nextStart, language),
                          })}
                        </AppText>
                      </View>
                    )}
                  </View>

                  {/* Multi-Room Strip */}
                  {roomsList.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.roomStrip}
                    >
                      {roomsList.map((r) => (
                        <RoomStripChip
                          key={r.id}
                          room={r}
                          isMine={Boolean(r.mySeat || o.myRoom?.id === r.id)}
                          onPress={() => {
                            if (perSide > 1) setModalState({ offerId: o.id, roomId: r.id });
                            else if (o.myRoom?.id === r.id) resumeRoom(o);
                            else if (!resume && ['OPEN', 'WAITING'].includes(r.status)) confirmSoloJoin(o, r);
                          }}
                        />
                      ))}
                    </ScrollView>
                  ) : (
                    <AppText size={11} color="rgba(255,255,255,0.6)">
                      {t('coinDuels.openRooms', { n: o.openRooms })} ·{' '}
                      {t('coinDuels.waitingRooms', { n: o.waitingRooms })}
                    </AppText>
                  )}

                  {/* CTAs */}
                  {!o.eligible ? (
                    <AppText size={12} color="#FCA5A5">
                      {L(o.ineligibleReasonEn, o.ineligibleReasonHi) || t('coinDuels.notEligible')}
                    </AppText>
                  ) : resume ? (
                    <View style={styles.ctaRow}>
                      {perSide > 1 && (
                        <Button title={t('coinDuels.roomsAndSeats')} variant="secondary" theme={arena}
                          icon="grid-outline" onPress={() => setModalState({ offerId: o.id, roomId: o.myRoom!.id })}
                          style={{ flex: 1 }} />
                      )}
                      <PetAnchor id="coin.joinOffer" route="/arena" subTab="stake_duel">
                        <Button
                          title={t('coinDuels.openLobby')}
                          variant="light"
                          size="md"
                          onPress={() => resumeRoom(o)}
                          style={{ flex: 1 }}
                        />
                      </PetAnchor>
                    </View>
                  ) : (
                    <>
                      <PetAnchor id="coin.joinOffer" route="/arena" subTab="stake_duel">
                        {perSide > 1 ? (
                          <Button title={t('coinDuels.chooseTeamSeat')} icon="people-outline"
                            onPress={() => setModalState({ offerId: o.id })} />
                        ) : (
                          <Button
                            title={full ? t('coinDuels.full') : t('coinDuels.registerCoins', { coins: o.entryCoins })}
                            disabled={full || !canAfford}
                            loading={joinMut.isPending}
                            onPress={() => confirmSoloJoin(o)}
                          />
                        )}
                      </PetAnchor>
                      {available !== null && !canAfford && (
                        <PetAnchor id="coin.shortfallTopup" route="/arena" subTab="stake_duel">
                          <Pressable
                            accessibilityRole="button"
                            style={{ minHeight: 44, justifyContent: 'center' }}
                            onPress={() => triggerShortfall(o)}
                          >
                            <AppText size={12} color="#FCD34D" weight="semibold">
                              {earnedOnly
                                ? t('coinDuels.earnedOnly')
                                : t('coinDuels.needCoins', { coins: o.entryCoins })}
                            </AppText>
                          </Pressable>
                        </PetAnchor>
                      )}
                    </>
                  )}
                </View>
              );

              return idx === 0 ? (
                <PetAnchor key={o.id} id="coin.offerCard" route="/arena" subTab="stake_duel">
                  {card}
                </PetAnchor>
              ) : (
                card
              );
            })}
          </View>
        </PetAnchor>
      )}

      {modalState && activeModalOffer && (
        <StakeRoomModal
          key={`${modalState.offerId}:${modalState.roomId ?? ''}`}
          visible
          offer={activeModalOffer}
          initialRoomId={modalState.roomId}
          availableCoins={available}
          earnedOnly={earnedOnly}
          onClose={() => setModalState(null)}
          onShortfall={triggerShortfall}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: {},
  wrap: { gap: 14 },
  policyStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    padding: 14,
  },
  walletBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(245,158,11,0.14)',
  },
  sectionMiniHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  myBattleCard: {
    backgroundColor: '#13224E',
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: palette.amber,
    padding: 14,
    gap: 10,
  },
  myBattleTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroClockBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: palette.amber,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  myBattleActions: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  refundStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)',
    padding: 12,
  },
  filterGroup: {
    gap: 8,
  },
  teamFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  offerCard: {
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    padding: 16,
    gap: 12,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  stakesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.04)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.sm,
    flexWrap: 'wrap',
    gap: 8,
  },
  stakeCol: { gap: 2 },
  coinVal: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  roomStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  roomChip: {
    minWidth: 150,
    backgroundColor: arena.surfaceAlt,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: 10,
    gap: 6,
  },
  roomChipMine: {
    borderColor: palette.green,
    backgroundColor: 'rgba(16,185,129,0.12)',
  },
  roomChipMuted: {
    opacity: 0.65,
  },
  roomChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roomStatusDot: { width: 7, height: 7, borderRadius: 4 },
  roomStatusBadge: {
    marginLeft: 'auto',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  seatDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  sideDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  seatDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1,
  },
  seatDotEmpty: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.35)',
  },
  ctaRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
});
