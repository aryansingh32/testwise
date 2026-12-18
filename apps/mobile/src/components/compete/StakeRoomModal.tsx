import { Ionicons } from '@expo/vector-icons';
import {
  TEAM_SIZE_PLAYERS,
  type DuelRoomSeatDto,
  type PaidDuelJoinResultDto,
  type PaidDuelOfferDto,
  type PaidDuelRoomSummaryDto,
} from '@testwise/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Alert } from '../../lib/alert';
import { ApiError, api } from '../../lib/api';
import { formatDateTime, useCountdown, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';
import { CoinIcon, fmtCoins } from '../Wallet';
import { useReducedMotion } from '../Motion';
import { AppText, Avatar, Button, MIN_TOUCH_TARGET, Pill, arena } from '../ui';

import { StakeTeamNotice } from './StakeTeamNotice';

interface StakeRoomModalProps {
  visible: boolean;
  offer: PaidDuelOfferDto | null;
  initialRoomId?: string | null;
  availableCoins: number | null;
  earnedOnly: boolean;
  onClose: () => void;
  onShortfall?: (offer: PaidDuelOfferDto) => void;
}

function statusMeta(status: string) {
  switch (status) {
    case 'OPEN':
      return { color: palette.green, bg: 'rgba(16,185,129,0.16)', text: '#6EE7B7' };
    case 'WAITING':
      return { color: palette.amber, bg: 'rgba(245,158,11,0.16)', text: '#FDE68A' };
    case 'MATCHED':
      return { color: palette.blue, bg: 'rgba(59,130,246,0.18)', text: '#93C5FD' };
    case 'ACTIVE':
      return { color: palette.red, bg: 'rgba(239,68,68,0.18)', text: '#FCA5A5' };
    case 'CANCELLED':
      return { color: '#94A3B8', bg: 'rgba(148,163,184,0.16)', text: '#CBD5E1' };
    default:
      return { color: '#94A3B8', bg: 'rgba(148,163,184,0.14)', text: '#CBD5E1' };
  }
}

function pickInitialRoom(offer: PaidDuelOfferDto | null, initialRoomId?: string | null): string | null {
  if (!offer?.roomsList?.length) return null;
  if (initialRoomId && offer.roomsList.some((r) => r.id === initialRoomId)) return initialRoomId;
  if (offer.myRoom && offer.roomsList.some((r) => r.id === offer.myRoom!.id)) return offer.myRoom.id;
  const openOrWaiting = offer.roomsList.find((r) => r.status === 'OPEN' || r.status === 'WAITING');
  return (openOrWaiting ?? offer.roomsList[0]).id;
}

export function StakeRoomModal({
  visible,
  offer,
  initialRoomId,
  availableCoins,
  earnedOnly,
  onClose,
  onShortfall,
}: StakeRoomModalProps) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const L = useLocalized();
  const { language } = useSession();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const wide = width >= 640;

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(() =>
    pickInitialRoom(offer, initialRoomId),
  );
  const [selectedSeat, setSelectedSeat] = useState<{
    roomId: string;
    side: 'A' | 'B';
    slotNumber: number;
  } | null>(null);

  const rooms = offer?.roomsList ?? [];
  const activeRoom: PaidDuelRoomSummaryDto | null =
    rooms.find((room) => room.id === selectedRoomId)
    ?? rooms.find((room) => room.id === pickInitialRoom(offer, initialRoomId))
    ?? null;

  const targetStart = activeRoom?.startsAt ?? offer?.nextStartsAt ?? offer?.startsAt ?? null;
  const hasValidStart = Boolean(targetStart && !Number.isNaN(Date.parse(targetStart)));
  const countdown = useCountdown(hasValidStart ? targetStart! : 0);
  const shortClock =
    countdown.parts.d > 0 || countdown.parts.h > 0
      ? countdown.label
      : `${String(countdown.parts.m).padStart(2, '0')}:${String(countdown.parts.s).padStart(2, '0')}`;

  const joinSeatMut = useMutation({
    mutationFn: ({
      roomId,
      side,
      slotNumber,
    }: {
      roomId: string;
      side: 'A' | 'B';
      slotNumber: number;
    }) =>
      api<PaidDuelJoinResultDto>(`/v1/duels/paid/rooms/${encodeURIComponent(roomId)}/join`, {
        method: 'POST',
        body: { side, slotNumber, expectedEntryCoins: offer?.entryCoins },
      }),
    onSuccess: (res) => {
      if (!offer) return;
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
      onClose();
      router.push({
        pathname: '/duels/play',
        params: {
          paid: '1',
          room: res.roomId,
          entry: String(offer.entryCoins),
          prize: String(offer.prizeCoins),
          teamSize: res.teamSize || offer.teamSize,
          seq: String(res.seq),
          ...(res.startsAt ? { startsAt: res.startsAt } : {}),
          ...(res.duelId ? { duelId: res.duelId } : {}),
        },
      });
    },
    onError: (e) => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      setSelectedSeat(null);
      Alert.alert(t('coinDuels.title'), e instanceof ApiError ? e.message : t('errors.unknown'));
    },
  });

  const leaveMut = useMutation({
    mutationFn: (roomId: string) =>
      api(`/v1/duels/paid/rooms/${encodeURIComponent(roomId)}/leave`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
      setSelectedSeat(null);
    },
    onError: (e) => {
      Alert.alert(t('coinDuels.title'), e instanceof ApiError ? e.message : t('errors.unknown'));
    },
  });

  if (!offer) return null;

  const playersPerSide =
    activeRoom?.playersPerSide ??
    offer.playersPerSide ??
    TEAM_SIZE_PLAYERS[activeRoom?.teamSize ?? offer.teamSize] ??
    1;
  const maxPlayers = activeRoom?.maxPlayers ?? playersPerSide * 2;
  const canAfford = availableCoins !== null && availableCoins >= offer.entryCoins;
  const myRoomId = offer.myRoom?.id ?? null;
  const isSeatedInThisRoom = Boolean(
    activeRoom &&
      ['WAITING', 'MATCHED', 'ACTIVE'].includes(activeRoom.status) &&
      (myRoomId === activeRoom.id || activeRoom.mySeat || activeRoom.seats.some((s) => s.isMe)),
  );

  const cutoffMs =
    activeRoom?.startsAt && !Number.isNaN(Date.parse(activeRoom.startsAt))
      ? Date.parse(activeRoom.startsAt) - (offer.registrationCutoffMinutes || 0) * 60_000
      : null;
  const canLeave = Boolean(
    isSeatedInThisRoom &&
      activeRoom &&
      (activeRoom.status === 'OPEN' ||
        (activeRoom.status === 'WAITING' && (!activeRoom.startsAt || countdown.now < Date.parse(activeRoom.startsAt))) ||
        (activeRoom.status === 'MATCHED' && targetStart && countdown.now < Date.parse(targetStart) - 30_000)),
  );

  const isRoomJoinable = Boolean(
    offer.eligible &&
      !myRoomId &&
      activeRoom &&
      (activeRoom.status === 'OPEN' || activeRoom.status === 'WAITING') &&
      activeRoom.filledPlayers < maxPlayers &&
      (cutoffMs === null || countdown.now < cutoffMs),
  );

  const validSeat = selectedSeat?.roomId === activeRoom?.id && selectedSeat &&
    !activeRoom?.seats.some((seat) =>
      seat.side === selectedSeat.side && seat.slotNumber === selectedSeat.slotNumber &&
      (seat.userId || seat.displayName || seat.isBot),
    ) ? selectedSeat : null;

  const sideASeats: Array<{ slotNumber: number; seat: DuelRoomSeatDto | null }> = [];
  const sideBSeats: Array<{ slotNumber: number; seat: DuelRoomSeatDto | null }> = [];
  const allSeats = activeRoom?.seats ?? [];

  for (let i = 0; i < playersPerSide; i++) {
    const slotA = i + 1;
    const foundA =
      allSeats.find((s) => s.slotNumber === slotA && (!s.side || s.side === 'A')) ?? null;
    sideASeats.push({ slotNumber: slotA, seat: foundA });

    const slotB = playersPerSide + i + 1;
    const foundB =
      allSeats.find((s) => s.slotNumber === slotB) ??
      allSeats.filter((s) => s.side === 'B')[i] ??
      null;
    sideBSeats.push({ slotNumber: slotB, seat: foundB });
  }

  const enterLobbyForRoom = (roomId: string, seq: number, startsAt: string | null, duelId: string | null) => {
    onClose();
    router.push({
      pathname: '/duels/play',
      params: {
        paid: '1',
        room: roomId,
        entry: String(offer.entryCoins),
        prize: String(offer.prizeCoins),
        teamSize: offer.teamSize,
        seq: String(seq),
        ...(startsAt ? { startsAt } : {}),
        ...(duelId ? { duelId } : {}),
      },
    });
  };

  const renderSeatTile = (side: 'A' | 'B', slotNumber: number, seat: DuelRoomSeatDto | null) => {
    const occupied = Boolean(seat && (seat.userId || seat.displayName || seat.isBot));
    const isMine = Boolean(
      seat?.isMe ||
        (activeRoom?.mySeat?.side === side && activeRoom?.mySeat?.slotNumber === slotNumber),
    );
    const isPicked =
      selectedSeat?.roomId === activeRoom?.id &&
      selectedSeat?.side === side &&
      selectedSeat?.slotNumber === slotNumber;
    const selectable = !occupied && isRoomJoinable;

    return (
      <Pressable
        key={`${side}-${slotNumber}`}
        disabled={!selectable}
        onPress={() =>
          activeRoom &&
          setSelectedSeat((prev) =>
            prev?.roomId === activeRoom.id && prev.slotNumber === slotNumber
              ? null
              : { roomId: activeRoom.id, side, slotNumber },
          )
        }
        accessibilityRole={selectable ? 'button' : 'text'}
        accessibilityLabel={selectable ? t('coinDuels.teamSeatLabel', {
          team: activeRoom?.teams?.[side].name ?? t(side === 'A' ? 'coinDuels.teamA' : 'coinDuels.teamB'),
          slot: slotNumber,
        }) : undefined}
        accessibilityState={selectable ? { selected: isPicked } : undefined}
        style={({ pressed }) => [
          styles.seatTile,
          occupied && styles.seatOccupied,
          isMine && styles.seatMine,
          isPicked && styles.seatSelected,
          !occupied && !selectable && styles.seatLocked,
          pressed && selectable && { opacity: 0.85 },
        ]}
      >
        <View
          style={[
            styles.slotBadge,
            isMine
              ? { backgroundColor: palette.green }
              : isPicked
                ? { backgroundColor: palette.amber }
                : occupied
                  ? { backgroundColor: side === 'A' ? palette.blue : palette.violet }
                  : { backgroundColor: 'rgba(255,255,255,0.12)' },
          ]}
        >
          <AppText
            numeric
            weight="extrabold"
            size={11}
            color={isMine || isPicked ? palette.ink : '#FFFFFF'}
          >
            #{slotNumber}
          </AppText>
        </View>

        {occupied && seat ? (
          <View style={styles.seatContent}>
            <Avatar
              name={seat.displayName ?? 'Player'}
              uri={seat.avatarUrl}
              size={34}
              borderColor={isMine ? palette.green : side === 'A' ? palette.blue : palette.violet}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <AppText weight="bold" size={13} color="#FFFFFF" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {seat.displayName || 'Player'}
                </AppText>
                {isMine && (
                  <View style={styles.youTag}>
                    <AppText weight="extrabold" size={10} color={palette.ink}>
                      {t('coinDuels.youTag')}
                    </AppText>
                  </View>
                )}
                {seat.isBot && (
                  <View style={styles.botTag}>
                    <AppText weight="bold" size={10} color="#CBD5E1">
                      {t('coinDuels.botTag')}
                    </AppText>
                  </View>
                )}
              </View>
              {seat.rating != null && (
                <AppText numeric size={11} color="rgba(255,255,255,0.62)">
                  {seat.rating} Elo
                </AppText>
              )}
            </View>
          </View>
        ) : (
          <View style={styles.seatContent}>
            <View style={[styles.emptyAvatar, isPicked && { borderColor: palette.amber, backgroundColor: 'rgba(245,158,11,0.18)' }]}>
              <Ionicons
                name={isPicked ? 'checkmark' : 'person-add-outline'}
                size={16}
                color={isPicked ? palette.amber : 'rgba(255,255,255,0.55)'}
              />
            </View>
            <AppText
              weight={isPicked ? 'extrabold' : 'semibold'}
              size={12}
              color={isPicked ? '#FDE68A' : 'rgba(255,255,255,0.65)'}
              style={{ flex: 1 }}
            >
              {isPicked ? t('coinDuels.seatSelected') : t('coinDuels.openSeat')}
            </AppText>
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, gap: 6 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <Pill label={offer.teamSize} color={palette.amber} />
                {offer.difficulty && (
                  <Pill label={offer.difficulty} color="rgba(255,255,255,0.12)" textColor="#CBD5E1" />
                )}
                {hasValidStart && !countdown.done && (
                  <Pill label={`${t('coinDuels.startsIn')} ${shortClock}`} color="rgba(59,130,246,0.22)" textColor="#93C5FD" icon="time-outline" />
                )}
              </View>
              <AppText variant="section" size={18} color="#FFFFFF" numberOfLines={2}>
                {L(offer.titleEn, offer.titleHi)}
              </AppText>
              <AppText size={12} color="rgba(255,255,255,0.68)">
                {t('coinDuels.questions', { q: offer.questionCount, s: offer.secondsPerQuestion })}
                {offer.examName ? ` · ${L(offer.examName.en, offer.examName.hi)}` : ''}
                {offer.subjectName ? ` · ${L(offer.subjectName.en, offer.subjectName.hi)}` : ''}
              </AppText>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
            >
              <Ionicons name="close" size={20} color="#FFFFFF" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Economy Strip: Entry Coins, Winner Pool, Per-Player Payout, Scheduled Time */}
            <View style={styles.economyStrip}>
              <View style={styles.econCell}>
                <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.entry')}</AppText>
                <View style={styles.coinRow}>
                  <CoinIcon size={15} />
                  <AppText numeric weight="extrabold" size={17} color="#FFFFFF">
                    {fmtCoins(offer.entryCoins)}
                  </AppText>
                </View>
              </View>

              <View style={styles.econDivider} />

              <View style={styles.econCell}>
                <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.prize')}</AppText>
                <View style={styles.coinRow}>
                  <CoinIcon size={15} />
                  <AppText numeric weight="extrabold" size={17} color={palette.green}>
                    {fmtCoins(offer.prizeCoins)}
                  </AppText>
                </View>
                {playersPerSide > 1 && (
                  <AppText numeric size={11} color="#A7F3D0">
                    {t('coinDuels.winEach', { coins: fmtCoins(offer.prizePerWinnerCoins) })}
                  </AppText>
                )}
              </View>

              {hasValidStart && (
                <>
                  <View style={styles.econDivider} />
                  <View style={styles.econCell}>
                    <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.startsIn')}</AppText>
                    <AppText numeric weight="extrabold" size={15} color={palette.amber}>
                      {countdown.done ? formatDateTime(targetStart!, language) : shortClock}
                    </AppText>
                    <AppText size={10} color="rgba(255,255,255,0.6)">
                      {formatDateTime(targetStart!, language)}
                    </AppText>
                  </View>
                </>
              )}
            </View>

            {/* Room Selector Pills */}
            {rooms.length > 0 && (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <AppText weight="bold" size={13} color="#CBD5E1">
                    {t('coinDuels.roomsAndSeats')} ({rooms.length})
                  </AppText>
                  {activeRoom && (
                    <AppText numeric size={12} weight="bold" color={palette.amber}>
                      {t('coinDuels.seatFill', { filled: activeRoom.filledPlayers, max: activeRoom.maxPlayers })}
                    </AppText>
                  )}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {rooms.map((r) => {
                    const selected = r.id === activeRoom?.id;
                    const meta = statusMeta(r.status);
                    const mine = Boolean(r.mySeat || myRoomId === r.id);
                    return (
                      <Pressable
                        key={r.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        aria-pressed={selected}
                        onPress={() => {
                          setSelectedRoomId(r.id);
                          setSelectedSeat(null);
                        }}
                        style={[
                          styles.roomPill,
                          selected && styles.roomPillSelected,
                          mine && !selected && styles.roomPillMine,
                        ]}
                      >
                        <View style={[styles.statusDot, { backgroundColor: meta.color }]} />
                        <AppText
                          weight="extrabold"
                          size={12}
                          color={selected ? palette.ink : '#FFFFFF'}
                        >
                          {t('coinDuels.roomTitle', { seq: r.seq })}
                        </AppText>
                        <View style={[styles.ratioTag, selected && { backgroundColor: 'rgba(15,23,42,0.16)' }]}>
                          <AppText
                            numeric
                            weight="bold"
                            size={11}
                            color={selected ? palette.ink : '#CBD5E1'}
                          >
                            {r.filledPlayers}/{r.maxPlayers}
                          </AppText>
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Selected Room Status & Team A vs Team B Grid */}
            {activeRoom ? (
              <View style={styles.roomBox}>
                <View style={styles.roomBoxHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <AppText weight="extrabold" size={15} color="#FFFFFF">
                      {t('coinDuels.roomTitle', { seq: activeRoom.seq })}
                    </AppText>
                    <Pill
                      label={t(`coinDuels.roomStatus.${activeRoom.status}` as never, {
                        defaultValue: activeRoom.status,
                      })}
                      color={statusMeta(activeRoom.status).bg}
                      textColor={statusMeta(activeRoom.status).text}
                    />
                    {activeRoom.startsAt && (
                      <AppText size={11} color="rgba(255,255,255,0.68)">
                        {t('coinDuels.opensAt', { time: formatDateTime(activeRoom.startsAt, language) })}
                      </AppText>
                    )}
                  </View>
                </View>

                {activeRoom.status === 'CANCELLED' && (
                  <View style={styles.cancelledBanner}>
                    <Ionicons name="return-up-back-outline" size={16} color="#FDE68A" />
                    <AppText size={12} weight="semibold" color="#FDE68A" style={{ flex: 1 }}>
                      {activeRoom.cancelReason || t('coinDuels.refundedInsufficient')}
                    </AppText>
                  </View>
                )}

                {activeRoom.winnerSide === 'DRAW' && (
                  <View style={styles.tieBanner}>
                    <Ionicons name="shield-checkmark" size={16} color="#6EE7B7" />
                    <AppText size={12} weight="bold" color="#6EE7B7" style={{ flex: 1 }}>
                      {t('coinDuels.tieRefundBanner')}
                    </AppText>
                  </View>
                )}

                <StakeTeamNotice room={activeRoom} />
                <View style={[styles.teamsGrid, wide && styles.teamsGridWide]}>
                  {/* Team A */}
                  <View style={styles.teamCol}>
                    <View style={styles.teamHeader}>
                      <View style={[styles.teamDot, { backgroundColor: activeRoom.teams?.A.color ?? palette.blue }]} />
                      <AppText weight="extrabold" size={13} color="#FFFFFF" style={{ flex: 1 }}>
                        {activeRoom.teams?.A.name ?? t('coinDuels.teamA')}
                      </AppText>
                      <AppText numeric size={11} weight="bold" color="rgba(255,255,255,0.65)">
                        {activeRoom.sideACount}/{playersPerSide}
                      </AppText>
                    </View>
                    <View style={{ gap: 8 }}>
                      {sideASeats.map((s) => renderSeatTile('A', s.slotNumber, s.seat))}
                    </View>
                  </View>

                  <View style={styles.vsBadgeWrap}>
                    <View style={styles.vsBadge}>
                      <AppText weight="extrabold" size={11} color={palette.ink}>
                        {t('duels.vs')}
                      </AppText>
                    </View>
                  </View>

                  {/* Team B */}
                  <View style={styles.teamCol}>
                    <View style={styles.teamHeader}>
                      <View style={[styles.teamDot, { backgroundColor: activeRoom.teams?.B.color ?? palette.violet }]} />
                      <AppText weight="extrabold" size={13} color="#FFFFFF" style={{ flex: 1 }}>
                        {activeRoom.teams?.B.name ?? t('coinDuels.teamB')}
                      </AppText>
                      <AppText numeric size={11} weight="bold" color="rgba(255,255,255,0.65)">
                        {activeRoom.sideBCount}/{playersPerSide}
                      </AppText>
                    </View>
                    <View style={{ gap: 8 }}>
                      {sideBSeats.map((s) => renderSeatTile('B', s.slotNumber, s.seat))}
                    </View>
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.roomBox}>
                <AppText size={13} color="rgba(255,255,255,0.75)" style={{ textAlign: 'center' }}>
                  {t('coinDuels.openRooms', { n: offer.openRooms })} · {t('coinDuels.waitingRooms', { n: offer.waitingRooms })}
                </AppText>
              </View>
            )}

            {/* Rules & Refund Guarantee */}
            <View style={styles.rulesBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="shield-checkmark-outline" size={16} color={palette.amber} />
                <AppText weight="bold" size={13} color="#FFFFFF">
                  {t('coinDuels.rulesTitle')}
                </AppText>
              </View>
              {Boolean(L(offer.rulesEn, offer.rulesHi)) && (
                <AppText size={12} color="rgba(255,255,255,0.78)">
                  {L(offer.rulesEn, offer.rulesHi)}
                </AppText>
              )}
              <AppText size={12} color="#CBD5E1">
                {t('coinDuels.minimumTeam', { count: activeRoom?.minimumHumans ?? playersPerSide })}
              </AppText>
              {activeRoom?.fillWithBots && (
                <AppText size={12} color="#CBD5E1">{t('coinDuels.optionalBotNotice')}</AppText>
              )}
              <AppText size={11} color="rgba(255,255,255,0.62)">
                {t('coinDuels.autoRefundRule')}
              </AppText>
            </View>
          </ScrollView>

          {/* Bottom Action Bar */}
          <View style={styles.footer}>
            {!offer.eligible ? (
              <AppText size={13} color="#FCA5A5" style={{ textAlign: 'center' }}>
                {L(offer.ineligibleReasonEn, offer.ineligibleReasonHi) || t('coinDuels.notEligible')}
              </AppText>
            ) : isSeatedInThisRoom && activeRoom ? (
              <View style={{ gap: 8 }}>
                {hasValidStart && !countdown.done && (
                  <View style={styles.countdownNote}>
                    <Ionicons name="time-outline" size={14} color="#93C5FD" />
                    <AppText numeric size={12} weight="bold" color="#93C5FD">
                      {t('coinDuels.opensIn', { time: shortClock })}
                    </AppText>
                  </View>
                )}
                <View style={styles.footerRow}>
                  <Button
                    title={t('coinDuels.enterLobby')}
                    icon="enter-outline"
                    onPress={() =>
                      enterLobbyForRoom(
                        activeRoom.id,
                        activeRoom.seq,
                        activeRoom.startsAt ?? null,
                        activeRoom.duelId ?? offer.myRoom?.duelId ?? null,
                      )
                    }
                    style={{ flex: 1 }}
                  />
                  {canLeave && (
                    <Button
                      title={t('coinDuels.leaveAndRefund')}
                      variant="secondary"
                      theme={arena}
                      loading={leaveMut.isPending}
                      onPress={() => {
                        const side = activeRoom.mySeat?.side;
                        if (side && activeRoom.departureCancels?.[side]) {
                          Alert.alert(t('coinDuels.leaveAndRefund'), t('coinDuels.leaveDisbands'), [
                            { text: t('common.cancel'), style: 'cancel' },
                            { text: t('coinDuels.leaveAndRefund'), style: 'destructive', onPress: () => leaveMut.mutate(activeRoom.id) },
                          ]);
                        } else leaveMut.mutate(activeRoom.id);
                      }}
                      style={{ flex: 1 }}
                    />
                  )}
                </View>
              </View>
            ) : offer.myRoom ? (
              <Button
                title={`${t('coinDuels.enterLobby')} · ${t('coinDuels.roomTitle', { seq: offer.myRoom.seq })}`}
                icon="enter-outline"
                onPress={() =>
                  enterLobbyForRoom(
                    offer.myRoom!.id,
                    offer.myRoom!.seq,
                    offer.myRoom!.startsAt,
                    offer.myRoom!.duelId,
                  )
                }
              />
            ) : !offer.eligible ? (
              <AppText size={13} color="#FCA5A5">
                {L(offer.ineligibleReasonEn, offer.ineligibleReasonHi) || t('coinDuels.notEligible')}
              </AppText>
            ) : availableCoins === null ? (
              <AppText size={13} color="#E2E8F0">{t('coinDuels.balanceUnavailable')}</AppText>
            ) : !canAfford ? (
              <View style={{ gap: 8 }}>
                <Button
                  title={
                    earnedOnly
                      ? t('coinDuels.earnedOnly')
                      : t('coinDuels.needCoins', { coins: offer.entryCoins })
                  }
                  variant="secondary"
                  theme={arena}
                  onPress={() => {
                    onShortfall?.(offer);
                    onClose();
                    if (earnedOnly) router.push('/wallet');
                    else router.push({ pathname: '/wallet/topup', params: { returnTo: '/arena?tab=stake_duel' } });
                  }}
                />
              </View>
            ) : activeRoom && isRoomJoinable ? (
              <View style={{ gap: 6 }}>
                {!validSeat && (
                  <AppText size={11} color="#FDE68A" style={{ textAlign: 'center' }}>
                    {t('coinDuels.selectSeatPrompt')}
                  </AppText>
                )}
                <Button
                  title={
                    validSeat
                      ? t('coinDuels.joinSeatCoins', { coins: offer.entryCoins })
                      : t('coinDuels.pickSeat')
                  }
                  disabled={!validSeat || joinSeatMut.isPending}
                  loading={joinSeatMut.isPending}
                  onPress={() => validSeat && joinSeatMut.mutate(validSeat)}
                />
              </View>
            ) : (
              <AppText size={13} color="#E2E8F0">{t('coinDuels.roomNotJoinable')}</AppText>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.84)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  sheet: {
    width: '100%',
    maxWidth: 740,
    maxHeight: '92%',
    backgroundColor: '#0A132C',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.28)',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: arena.border,
  },
  closeBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 16,
    gap: 14,
  },
  economyStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    padding: 12,
    gap: 10,
    flexWrap: 'wrap',
  },
  econCell: {
    flex: 1,
    minWidth: 96,
    gap: 2,
  },
  econDivider: {
    width: 1,
    height: 34,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  coinRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  roomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: arena.surface,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  roomPillSelected: {
    backgroundColor: palette.amber,
    borderColor: palette.amber,
  },
  roomPillMine: {
    borderColor: palette.green,
    backgroundColor: 'rgba(16,185,129,0.14)',
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  ratioTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  roomBox: {
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    padding: 14,
    gap: 12,
  },
  roomBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cancelledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(245,158,11,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)',
  },
  tieBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(16,185,129,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
  },
  teamsGrid: {
    gap: 10,
  },
  teamsGridWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  teamCol: {
    flex: 1,
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderRadius: radius.sm,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  teamHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 4,
  },
  teamDot: { width: 8, height: 8, borderRadius: 4 },
  vsBadgeWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  vsBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: palette.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    padding: 8,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(255,255,255,0.02)',
  },
  seatOccupied: {
    borderStyle: 'solid',
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: arena.surfaceAlt,
  },
  seatMine: {
    borderStyle: 'solid',
    borderColor: palette.green,
    backgroundColor: 'rgba(16,185,129,0.14)',
  },
  seatSelected: {
    borderStyle: 'solid',
    borderColor: palette.amber,
    backgroundColor: 'rgba(245,158,11,0.16)',
  },
  seatLocked: {
    opacity: 0.6,
  },
  slotBadge: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatContent: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emptyAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  youTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: palette.green,
  },
  botTag: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  rulesBox: {
    backgroundColor: 'rgba(245,158,11,0.07)',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.22)',
    padding: 12,
    gap: 6,
  },
  footer: {
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: arena.border,
    backgroundColor: '#070E22',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  countdownNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
