import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { MyStakeBookingDto } from '@testwise/shared';
import { formatScheduleStamp, formatServerCountdown, runHeroViewTransition, useServerNow } from '../../lib/stakeBookingStore';
import { arena, arenaLight, obsidian, palette, radius } from '../../theme/tokens';
import { AppText, MIN_TOUCH_TARGET } from '../ui';

const FORMAT_LABELS: Record<string, string> = {
  '1vs1': '1v1',
  '2vs2': '2v2',
  '3vs3': '3v3',
  '4vs4': '4v4',
};

function statusAccent(state: MyStakeBookingDto['lifecycleState'], dark: boolean) {
  switch (state) {
    case 'LIVE':
    case 'PREPARING':
      return { bg: dark ? 'rgba(21,128,61,0.28)' : '#DCFCE7', text: dark ? '#86EFAC' : '#166534' };
    case 'REGISTRATION_OPEN':
    case 'FULL':
    case 'UPCOMING':
      return { bg: dark ? 'rgba(180,83,9,0.28)' : '#FEF3C7', text: dark ? '#FCD34D' : '#92400E' };
    case 'REFUNDED':
    case 'CANCELLED':
      return { bg: dark ? 'rgba(185,28,28,0.28)' : '#FEE2E2', text: dark ? '#FCA5A5' : '#991B1B' };
    default:
      return { bg: dark ? 'rgba(255,255,255,0.1)' : '#E2E8F0', text: dark ? '#E2E8F0' : '#334155' };
  }
}

export function MyBookingsSection({
  bookings,
  variant = 'arena',
  onChanged,
  maxItems = 3,
}: {
  bookings: MyStakeBookingDto[];
  variant?: 'light' | 'arena';
  onChanged?: () => void;
  maxItems?: number;
}) {
  const { t, i18n } = useTranslation();
  const dark = variant === 'arena';
  const locale = i18n.language?.startsWith('hi') ? 'hi' : 'en';
  const hasTimed = bookings.some((b) => !!b.startsAt || !!b.readyBy);
  const nowMs = useServerNow(hasTimed, 1000);

  // Never render an empty My Bookings box on Home or Stake Duels.
  if (!bookings || bookings.length === 0) return null;

  const visible = bookings.slice(0, maxItems);
  const cardBg = dark ? '#1C2029' : arenaLight.surface;
  const cardBorder = dark ? 'rgba(255,255,255,0.12)' : arenaLight.border;
  const titleColor = dark ? '#F8F7F4' : arenaLight.text;
  const mutedColor = dark ? '#C7CCD6' : arenaLight.textMuted;
  const linkColor = dark ? '#F5B841' : '#92400E';

  return (
    <View style={styles.wrap} testID="my-bookings-section">
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <AppText weight="extrabold" size={16} color={titleColor} accessibilityRole="header">
            {t('stake.myBookingsTitle')}
          </AppText>
          <View style={[styles.countChip, { backgroundColor: dark ? 'rgba(245,158,11,0.16)' : '#FEF3C7' }]}>
            <AppText numeric weight="bold" size={12} color={dark ? '#FCD34D' : '#92400E'}>
              {bookings.length}
            </AppText>
          </View>
        </View>
        <Pressable
          onPress={() => router.push('/duels/bookings' as never)}
          style={styles.historyLink}
          accessibilityRole="button"
        >
          <AppText weight="bold" size={13} color={linkColor}>
            {t('stake.viewAllBookings')}
          </AppText>
          <Ionicons name="chevron-forward" size={15} color={linkColor} />
        </Pressable>
      </View>

      <View style={styles.list}>
        {visible.map((b) => {
          const badge = statusAccent(b.lifecycleState, dark);
          const countdownTarget = b.lifecycleState === 'PREPARING' && b.readyBy ? b.readyBy : b.startsAt;
          const countdown = formatServerCountdown(countdownTarget, nowMs);
          const catTitle = locale === 'hi' && b.categoryTitleHi ? b.categoryTitleHi : b.categoryTitleEn;
          const formatLabel = FORMAT_LABELS[b.formatKey] ?? b.formatKey;
          const seatLabel = b.teamSize > 1
            ? `Team ${b.side} · Seat ${b.slotNumber}`
            : `Player ${b.side}`;

          return (
            <View
              key={b.bookingId}
              style={[
                styles.card,
                { backgroundColor: cardBg, borderColor: cardBorder },
              ]}
            >
              <View style={styles.topLine}>
                <View style={styles.titleBlock}>
                  <AppText weight="bold" size={15} color={titleColor} numberOfLines={1}>
                    {catTitle}
                  </AppText>
                  <AppText weight="medium" size={12} color={mutedColor} numberOfLines={1}>
                    {b.roomTitle} · {formatLabel} · {seatLabel}
                  </AppText>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                  <AppText weight="bold" size={11} color={badge.text}>
                    {t(`stake.lifecycle.${b.lifecycleState}`)}
                  </AppText>
                </View>
              </View>

              <View style={styles.metaRow}>
                <AppText numeric weight="semibold" size={12} color={mutedColor}>
                  {b.startsAt ? formatScheduleStamp(b.startsAt, locale) : t('stake.instantStart')}
                </AppText>
                {countdown ? (
                  <View style={[styles.timerPill, { backgroundColor: dark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}>
                    <Ionicons name="time-outline" size={13} color={linkColor} />
                    <AppText numeric weight="bold" size={12} color={titleColor}>
                      {countdown}
                    </AppText>
                  </View>
                ) : null}
                <AppText numeric weight="bold" size={12} color={titleColor}>
                  {b.entryCoins} {t('common.coins')}
                </AppText>
              </View>

              {b.refundStatus === 'REFUNDED' ? (
                <AppText weight="semibold" size={12} color={dark ? '#86EFAC' : '#166534'}>
                  {t('stake.refundCompleted', { coins: b.entryCoins })}
                </AppText>
              ) : b.refundStatus === 'REFUND_PENDING' ? (
                <AppText weight="semibold" size={12} color={dark ? '#FCD34D' : '#92400E'}>
                  {t('stake.refundPending')}
                </AppText>
              ) : null}

              <View style={styles.actionsRow}>
                {b.canJoinMatch && b.duelId ? (
                  <Pressable
                    onPress={() => router.push(`/duels/play?duelId=${b.duelId}` as never)}
                    style={[styles.primaryBtn, { backgroundColor: dark ? palette.amber : obsidian.bg }]}
                    accessibilityRole="button"
                  >
                    <Ionicons name="play" size={15} color={dark ? arena.bg : obsidian.text} />
                    <AppText weight="bold" size={13} color={dark ? arena.bg : obsidian.text}>
                      {t('stake.enterMatch')}
                    </AppText>
                  </Pressable>
                ) : b.canViewResult && b.duelId ? (
                  <Pressable
                    onPress={() => router.push(`/duels/result/${b.duelId}` as never)}
                    style={[styles.secondaryBtn, { borderColor: cardBorder, backgroundColor: dark ? 'rgba(255,255,255,0.06)' : arenaLight.surfaceAlt }]}
                    accessibilityRole="button"
                  >
                    <AppText weight="bold" size={13} color={titleColor}>
                      {t('stake.viewResult')}
                    </AppText>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={() =>
                      runHeroViewTransition(b.categoryId, () => {
                        router.push(`/duels/stake/${encodeURIComponent(b.categoryId)}?format=${b.formatKey}&room=${encodeURIComponent(b.roomId)}` as never);
                      })
                    }
                    style={[styles.primaryBtn, { backgroundColor: dark ? 'rgba(255,255,255,0.1)' : obsidian.bg }]}
                    accessibilityRole="button"
                  >
                    <AppText weight="bold" size={13} color={obsidian.text}>
                      {t('stake.viewRoom')}
                    </AppText>
                  </Pressable>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  countChip: { minWidth: 24, height: 24, paddingHorizontal: 7, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 6 },
  list: { gap: 10 },
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  topLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  titleBlock: { flex: 1, minWidth: 0, gap: 2 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  timerPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: radius.md,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  inlineConfirm: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dangerBtn: {
    backgroundColor: '#B91C1C',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissBtn: { minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 10, justifyContent: 'center' },
});
