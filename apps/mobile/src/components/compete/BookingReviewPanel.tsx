import { Ionicons } from '@expo/vector-icons';
import type {
  DuelCategoryDetailDto,
  PaidDuelJoinResultDto,
  StakeRoomInstanceDto,
} from '@testwise/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAnimatedValue } from '../../lib/animated';
import { ApiError } from '../../lib/api';
import { resolveCategoryIcon } from '../../lib/icons';
import { confirmStakeSeatBooking, reconcileStakeBooking } from '../../lib/stakeApi';
import {
  createCheckoutIdempotencyKey,
  formatScheduleStamp,
  formatServerCountdown,
  useServerNow,
} from '../../lib/stakeBookingStore';
import { arenaLight, obsidian } from '../../theme/tokens';
import { CoinIcon } from '../CoinIcon';
import { useReducedMotion } from '../Motion';
import { AppText, MIN_TOUCH_TARGET } from '../ui';
import type { SelectedSeatDraft } from './SeatSelector';

export function BookingReviewPanel({
  detail,
  room,
  selectedSeat,
  onBookingConfirmed,
  onSeatUnavailable,
  onRefreshRequested,
  onCloseSheet,
}: {
  detail: DuelCategoryDetailDto;
  room: StakeRoomInstanceDto;
  selectedSeat: SelectedSeatDraft | null;
  onBookingConfirmed: (result: PaidDuelJoinResultDto) => void;
  onSeatUnavailable: () => void;
  onRefreshRequested: () => Promise<void> | void;
  onCloseSheet?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const reducedMotion = useReducedMotion();
  const locale = i18n.language?.startsWith('hi') ? 'hi' : 'en';
  const nowMs = useServerNow(!!room.startsAt || !!room.readyBy, 1000);

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createCheckoutIdempotencyKey(room.id));
  const [uncertaintyKey, setUncertaintyKey] = useState<string | null>(null);
  const [confirmedResult, setConfirmedResult] = useState<PaidDuelJoinResultDto | null>(null);
  const [feedbackError, setFeedbackError] = useState<{ title: string; body: string } | null>(null);
  const [isSubmittingImmediate, setIsSubmittingImmediate] = useState(false);

  const pulse = useAnimatedValue(0.6);

  useEffect(() => {
    setIdempotencyKey(createCheckoutIdempotencyKey(room.id));
    setUncertaintyKey(null);
    setFeedbackError(null);
    setConfirmedResult(null);
    setIsSubmittingImmediate(false);
  }, [room.id]);

  useEffect(() => {
    if (!selectedSeat) return;
    setIdempotencyKey(createCheckoutIdempotencyKey(room.id));
    setUncertaintyKey(null);
    setFeedbackError(null);
    setConfirmedResult(null);
    setIsSubmittingImmediate(false);
  }, [room.id, selectedSeat?.side, selectedSeat?.slotNumber]);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['home'] });
    void qc.invalidateQueries({ queryKey: ['wallet'] });
    void qc.invalidateQueries({ queryKey: ['stake', 'categories'] });
    void qc.invalidateQueries({ queryKey: ['stake', 'bookings'] });
    void qc.invalidateQueries({ queryKey: ['stake', 'category', detail.category.id] });
  };

  const reconcileMut = useMutation({
    mutationFn: (key: string) => reconcileStakeBooking(key),
    onSuccess: async (rec) => {
      await onRefreshRequested();
      if (rec.status === 'CONFIRMED' && rec.booking) {
        setUncertaintyKey(null);
        setFeedbackError(null);
        invalidateAll();
        onBookingConfirmed({
          roomId: rec.booking.roomId,
          seq: rec.booking.roomSeq,
          status: rec.booking.rawStatus === 'MATCHED' ? 'MATCHED' : 'WAITING',
          teamSize: rec.booking.formatKey,
          side: rec.booking.side,
          slotNumber: rec.booking.slotNumber,
          seatsFilled: rec.booking.filledSeats,
          seatsTotal: rec.booking.totalSeats,
          duelId: rec.booking.duelId,
          startsAt: rec.booking.startsAt,
          waitingUntil: null,
          balanceAfter: Math.max(0, detail.wallet.eligibleCoins - rec.booking.entryCoins),
        });
      } else if (rec.status === 'FAILED') {
        setUncertaintyKey(null);
        setIdempotencyKey(createCheckoutIdempotencyKey(room.id));
        setFeedbackError({
          title: t('stake.seatConflictTitle'),
          body: rec.failureMessage || 'Previous attempt did not complete.',
        });
      } else if (rec.status === 'NOT_FOUND') {
        setUncertaintyKey(null);
        setFeedbackError({
          title: t('stake.networkUncertainTitle'),
          body: 'No charge was recorded for that request. You may confirm again safely.',
        });
      }
    },
  });

  const confirmMut = useMutation({
    mutationFn: async () => {
      if (!selectedSeat || selectedSeat.roomId !== room.id) {
        throw new Error('Select an available seat first');
      }
      return confirmStakeSeatBooking(room.id, {
        roomId: room.id,
        side: selectedSeat.side,
        slotNumber: selectedSeat.slotNumber,
        expectedEntryCoins: room.entryCoins,
        expectedPrizeCoins: room.prizeCoins,
        expectedStartsAt: room.startsAt,
        idempotencyKey,
        confirmTerms: true,
      });
    },
    onSuccess: (res) => {
      setIsSubmittingImmediate(false);
      setFeedbackError(null);
      setUncertaintyKey(null);
      setConfirmedResult(res);
      invalidateAll();
      onBookingConfirmed(res);
    },
    onError: async (err: unknown) => {
      setIsSubmittingImmediate(false);
      if (err instanceof ApiError && (err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504)) {
        setUncertaintyKey(idempotencyKey);
        void reconcileMut.mutate(idempotencyKey);
        return;
      }

      const message = err instanceof Error ? err.message : t('common.error');
      const isPriceOrTermsChanged = /changed|cost|reward|schedule/i.test(message);
      const isSeatTaken =
        /seat is already taken|side .* is full|no longer accepting|room not found|already seated/i.test(message);

      if (isPriceOrTermsChanged) {
        setFeedbackError({ title: t('stake.termsChangedTitle'), body: message });
        setIdempotencyKey(createCheckoutIdempotencyKey(room.id));
        await onRefreshRequested();
        return;
      }

      if (isSeatTaken) {
        setFeedbackError({ title: t('stake.seatConflictTitle'), body: message });
        setIdempotencyKey(createCheckoutIdempotencyKey(room.id));
        onSeatUnavailable();
        await onRefreshRequested();
        return;
      }

      setIdempotencyKey(createCheckoutIdempotencyKey(room.id));
      setFeedbackError({ title: t('common.error'), body: message });
    },
  });

  const isBookingBusy = isSubmittingImmediate || confirmMut.isPending;

  useEffect(() => {
    if (!isBookingBusy || reducedMotion) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 550, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 550, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isBookingBusy, reducedMotion, pulse]);

  const handleConfirmPress = () => {
    if (isBookingBusy || !selectedSeat || selectedSeat.roomId !== room.id || uncertaintyKey) return;
    setIsSubmittingImmediate(true);
    setFeedbackError(null);
    confirmMut.mutate();
  };

  const categoryTitle =
    locale === 'hi' && detail.category.titleHi ? detail.category.titleHi : detail.category.titleEn;
  const eligibleCoins = detail.wallet.eligibleCoins;
  const balanceAfter = eligibleCoins - room.entryCoins;
  const insufficientCoins = balanceAfter < 0;
  const activeSeat = room.mySeat ?? (selectedSeat?.roomId === room.id ? selectedSeat : null);
  const seatSummaryText = activeSeat
    ? room.playersPerSide > 1
      ? `${room.teams?.[activeSeat.side]?.name ?? `Team ${activeSeat.side}`} · Seat ${activeSeat.slotNumber <= room.playersPerSide ? activeSeat.slotNumber : activeSeat.slotNumber - room.playersPerSide}`
      : `Player ${activeSeat.side}`
    : 'No seat selected yet';
  const countdown = formatServerCountdown(room.startsAt, nowMs);

  const canEnterLive =
    !!room.mySeat && (room.status === 'MATCHED' || room.status === 'ACTIVE') && !!room.duelId;

  const iconName = resolveCategoryIcon(detail.category.icon, `${detail.category.slug} ${categoryTitle}`);

  return (
    <View style={styles.panel} testID="booking-review-panel">
      {/* Top Category Emblem + Heading */}
      <View style={styles.panelTop}>
        <View style={styles.emblemSquare}>
          <Ionicons name={iconName} size={22} color={obsidian.text} />
        </View>
        {onCloseSheet ? (
          <Pressable
            onPress={onCloseSheet}
            accessibilityRole="button"
            accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
            style={styles.closeCircle}
          >
            <Ionicons name="close" size={20} color={arenaLight.text} />
          </Pressable>
        ) : (
          <View style={styles.safeTag}>
            <Ionicons name="shield-checkmark-outline" size={14} color="#047857" />
            <AppText weight="bold" size={11.5} color="#047857">
              Escrow protected
            </AppText>
          </View>
        )}
      </View>

      <View style={{ gap: 4 }}>
        <AppText weight="extrabold" size={20} color={arenaLight.text}>
          {categoryTitle}
        </AppText>
        <AppText weight="medium" size={13} color={arenaLight.textMuted}>
          {room.title || `Room #${room.seq}`} · {room.teamSize.replace('vs', 'v')}
        </AppText>
      </View>

      {/* Clean Icon-Prefixed Metadata Lines */}
      <View style={styles.infoList}>
        <MetaLine icon="person-circle-outline" text={seatSummaryText} bold={!!activeSeat} />
        <MetaLine
          icon="time-outline"
          text={
            room.startsAt
              ? `${formatScheduleStamp(room.startsAt, locale)}${countdown ? ` · Starts in ${countdown}` : ''}`
              : t('stake.instantStart')
          }
        />
        <MetaLine
          icon="trophy-outline"
          text={
            room.playersPerSide > 1
              ? `${t('stake.teamPrizeReviewLabel')}: ${room.teamPrizeCoins} coins (${room.prizePerWinnerCoins}/player)`
              : `${t('stake.headlineSoloPrize')}: ${room.teamPrizeCoins} coins`
          }
          accent="#047857"
        />
        <MetaLine
          icon="shield-checkmark-outline"
          text={
            room.platformFeePercent > 0
              ? `${room.platformFeePercent}% commission fee · Auto-refund on underfill or tie`
              : `${t('stake.zeroFeeLabel')} · Auto-refund on underfill or tie`
          }
        />
      </View>

      <View style={styles.divider} />

      {/* BOOKING DETAILS Ledger Summary */}
      <View style={{ gap: 10 }}>
        <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
          BOOKING DETAILS
        </AppText>

        <View style={styles.ledgerRow}>
          <AppText weight="medium" size={13.5} color={arenaLight.textMuted} style={{ flex: 1 }}>
            {t('stake.entryPerPlayer')}
          </AppText>
          <View style={styles.coinInline}>
            <CoinIcon size={15} />
            <AppText numeric weight="extrabold" size={15} color={arenaLight.text}>
              {room.entryCoins} {t('common.coins')}
            </AppText>
          </View>
        </View>

        <View style={styles.ledgerRow}>
          <AppText weight="medium" size={13.5} color={arenaLight.textMuted} style={{ flex: 1 }}>
            {t('stake.eligibleBalanceLabel')}
          </AppText>
          <AppText numeric weight="bold" size={14} color={arenaLight.text}>
            {eligibleCoins} {t('common.coins')}
          </AppText>
        </View>

        {!room.mySeat && (
          <View style={styles.ledgerRow}>
            <AppText weight="bold" size={13.5} color={arenaLight.text} style={{ flex: 1 }}>
              {t('stake.balanceAfterLabel')}
            </AppText>
            <AppText
              numeric
              weight="extrabold"
              size={15}
              color={insufficientCoins ? '#B91C1C' : '#047857'}
            >
              {balanceAfter} {t('common.coins')}
            </AppText>
          </View>
        )}
      </View>

      {/* Non-cancellable escrow & automatic refund policy notice */}
      <AppText weight="medium" size={12} color={arenaLight.textFaint} style={styles.policyNote}>
        {locale === 'hi' && detail.rules.cancellationPolicyHi
          ? detail.rules.cancellationPolicyHi
          : detail.rules.cancellationPolicyEn || t('stake.lockedEscrowNotice')}
      </AppText>

      {/* Immediate Live Progress Card (prevents ambiguity during confirm delay) */}
      {isBookingBusy && (
        <Animated.View
          style={[styles.progressBox, { opacity: pulse }]}
          testID="booking-progress-banner"
          accessibilityLiveRegion="assertive"
        >
          <View style={styles.successHeader}>
            <ActivityIndicator size="small" color={obsidian.bg} />
            <AppText weight="extrabold" size={14} color={arenaLight.text}>
              {t('stake.confirmingBannerTitle')}
            </AppText>
          </View>
          <AppText size={12.5} color={arenaLight.textMuted}>
            {t('stake.confirmingBannerBody', { coins: room.entryCoins })}
          </AppText>
        </Animated.View>
      )}

      {/* Uncertain Network Reconciliation State */}
      {uncertaintyKey && !isBookingBusy && (
        <View style={styles.warnBox} testID="booking-reconcile-banner">
          <AppText weight="bold" size={14} color="#92400E">
            {t('stake.networkUncertainTitle')}
          </AppText>
          <AppText size={12.5} color="#78350F">
            {t('stake.networkUncertainBody')}
          </AppText>
          <Pressable
            onPress={() => reconcileMut.mutate(uncertaintyKey)}
            disabled={reconcileMut.isPending}
            style={styles.reconcileBtn}
            accessibilityRole="button"
          >
            <AppText weight="bold" size={13} color={obsidian.text}>
              {reconcileMut.isPending ? t('stake.reconcilingBooking') : t('stake.verifyBookingStatus')}
            </AppText>
          </Pressable>
        </View>
      )}

      {/* Actionable Error / Conflict Recovery */}
      {feedbackError && !isBookingBusy && (
        <View style={styles.errorBox} testID="booking-error-banner">
          <AppText weight="bold" size={14} color="#991B1B">
            {feedbackError.title}
          </AppText>
          <AppText size={12.5} color="#B91C1C">
            {feedbackError.body}
          </AppText>
        </View>
      )}

      {/* Confirmation Success State */}
      {(confirmedResult || room.mySeat) && !isBookingBusy && (
        <View style={styles.successBox} testID="booking-confirmed-banner">
          <View style={styles.successHeader}>
            <Ionicons name="checkmark-circle" size={18} color="#047857" />
            <AppText weight="extrabold" size={14} color="#065F46">
              {t('stake.bookingConfirmedTitle')}
            </AppText>
          </View>
          <AppText size={12.5} color="#047857">
            {t('stake.bookingConfirmedBody', { coins: room.entryCoins })}
          </AppText>
        </View>
      )}

      {/* Explicit Action CTA (no manual user cancel button once confirmed!) */}
      {room.mySeat ? (
        <View style={styles.bookedActions}>
          {canEnterLive && room.duelId && (
            <Pressable
              onPress={() => {
                onCloseSheet?.();
                router.push(`/duels/play?duelId=${room.duelId}` as never);
              }}
              style={[styles.primaryBtn, styles.confirmEnabled]}
              accessibilityRole="button"
            >
              <Ionicons name="play" size={16} color={obsidian.text} />
              <AppText weight="bold" size={14} color={obsidian.text}>
                {t('stake.enterMatch')}
              </AppText>
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              onCloseSheet?.();
              router.push('/duels/bookings' as never);
            }}
            style={styles.secondaryBtn}
            accessibilityRole="button"
          >
            <AppText weight="bold" size={13.5} color={arenaLight.text}>
              {t('stake.viewAllBookings')}
            </AppText>
          </Pressable>
        </View>
      ) : !detail.category.eligible ? (
        <View style={styles.disabledBtn}>
          <AppText weight="bold" size={14} color="#B91C1C">
            {locale === 'hi'
              ? (detail.category.ineligibleReasonHi ?? 'Not eligible')
              : (detail.category.ineligibleReasonEn ?? 'Not eligible')}
          </AppText>
        </View>
      ) : !room.canJoin ? (
        <View style={styles.disabledBtn}>
          <AppText weight="bold" size={14} color={arenaLight.textMuted}>
            {room.unavailableReason || t(`stake.lifecycle.${room.lifecycleState}`)}
          </AppText>
        </View>
      ) : insufficientCoins ? (
        <Pressable
          onPress={() => {
            onCloseSheet?.();
            router.push('/wallet' as never);
          }}
          style={styles.walletBtn}
          accessibilityRole="button"
          testID="insufficient-coins-wallet-btn"
        >
          <Ionicons name="wallet-outline" size={17} color="#92400E" />
          <AppText weight="bold" size={14} color="#92400E">
            {t('stake.insufficientCoinsTitle')} · {t('stake.earnCoinsCta')} →
          </AppText>
        </Pressable>
      ) : (
        <Pressable
          disabled={!selectedSeat || selectedSeat.roomId !== room.id || isBookingBusy || !!uncertaintyKey}
          onPress={handleConfirmPress}
          accessibilityRole="button"
          accessibilityLabel={t('stake.confirmBookingCta', { coins: room.entryCoins })}
          style={({ pressed }) => [
            styles.primaryBtn,
            (!selectedSeat || selectedSeat.roomId !== room.id || !!uncertaintyKey)
              ? styles.confirmDisabled
              : styles.confirmEnabled,
            pressed && { opacity: 0.9 },
          ]}
          testID="confirm-booking-cta"
        >
          {isBookingBusy ? (
            <View style={styles.spinnerRow}>
              <ActivityIndicator size="small" color={obsidian.text} />
              <AppText weight="bold" size={14} color={obsidian.text}>
                {t('stake.confirmingBooking', { coins: room.entryCoins })}
              </AppText>
            </View>
          ) : (
            <AppText
              weight="bold"
              size={15}
              color={!selectedSeat || selectedSeat.roomId !== room.id ? arenaLight.textFaint : obsidian.text}
            >
              {!selectedSeat || selectedSeat.roomId !== room.id
                ? 'Select an available seat to review'
                : t('stake.confirmBookingCta', { coins: room.entryCoins })}
            </AppText>
          )}
        </Pressable>
      )}
    </View>
  );
}

function MetaLine({
  icon,
  text,
  bold,
  accent,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
  bold?: boolean;
  accent?: string;
}) {
  return (
    <View style={styles.metaLine}>
      <Ionicons name={icon} size={17} color={accent || arenaLight.textFaint} />
      <AppText
        weight={bold ? 'bold' : 'medium'}
        size={13.5}
        color={accent || (bold ? arenaLight.text : arenaLight.textMuted)}
        style={{ flex: 1 }}
      >
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: arenaLight.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 20,
    gap: 16,
  },
  panelTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  emblemSquare: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  infoList: {
    gap: 10,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  divider: {
    height: 1,
    backgroundColor: arenaLight.surfaceAlt,
  },
  eyebrow: {
    letterSpacing: 0.8,
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  coinInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  policyNote: {
    lineHeight: 17,
  },
  progressBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
    gap: 5,
  },
  warnBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    gap: 6,
  },
  reconcileBtn: {
    marginTop: 4,
    backgroundColor: obsidian.bg,
    minHeight: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 12,
    gap: 4,
  },
  successBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 14,
    gap: 4,
  },
  successHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  bookedActions: {
    gap: 8,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
  },
  confirmEnabled: {
    backgroundColor: obsidian.bg,
  },
  confirmDisabled: {
    backgroundColor: arenaLight.surfaceAlt,
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  spinnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  disabledBtn: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
});
