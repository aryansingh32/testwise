import { Ionicons } from '@expo/vector-icons';
import { formatRupees, type TournamentCardDto } from '@testwise/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../lib/api';
import { compact, formatDateTime, useCountdown, useLocalized } from '../lib/format';
import { useSession } from '../lib/session';
import { arenaLight, obsidian, palette, radius } from '../theme/tokens';
import { AppText, MIN_TOUCH_TARGET } from './ui';
import { useCoinPrice } from './Wallet';

/** Every query whose payload carries a tournament's status; refreshed when a countdown runs out. */
const STATUS_QUERIES = ['tournament', 'tournaments', 'tournament-me', 'home', 'my-tournaments', 'exam-hub'];

/** Which countdown matters most for a tournament right now. */
export function useTournamentClock(
  t: Pick<
    TournamentCardDto,
    'slug' | 'status' | 'registrationOpensAt' | 'registrationClosesAt' | 'startsAt' | 'endsAt'
  >,
) {
  const { t: tr } = useTranslation();
  const qc = useQueryClient();
  const target =
    t.status === 'LIVE'
      ? t.endsAt
      : t.status === 'SCHEDULED'
        ? t.registrationOpensAt
        : t.status === 'REG_OPEN'
          ? t.registrationClosesAt
          : t.startsAt;
  const label =
    t.status === 'LIVE'
      ? tr('tournament.endsIn')
      : t.status === 'SCHEDULED'
        ? tr('tournament.regOpensIn')
        : t.status === 'REG_OPEN'
          ? tr('tournament.regClosesIn')
          : tr('tournament.startsIn');
  const c = useCountdown(target);
  const active = ['LIVE', 'SCHEDULED', 'REG_OPEN', 'REG_CLOSED'].includes(t.status);
  // The server moves the status a few seconds after the target time. Without this the screen sits on 00:00:00 until a manual refresh.
  const expired = active && c.done;
  useEffect(() => {
    if (!expired) return;
    const sync = () =>
      void qc.invalidateQueries({
        predicate: (q) => STATUS_QUERIES.includes(q.queryKey[0] as string),
      });
    sync();
    const id = setInterval(sync, 3000);
    return () => clearInterval(id);
  }, [expired, t.status, qc]);
  return { label, value: c.label, active };
}

function resolveStatusMeta(
  status: TournamentCardDto['status'],
  format: TournamentCardDto['format'],
  tr: (key: string) => string,
) {
  if (status === 'CANCELLED') {
    return {
      label: tr('tournament.refundedBadge'),
      bg: '#FEE2E2',
      fg: '#B91C1C',
      dot: '#DC2626',
    };
  }
  if (status === 'LIVE') {
    return {
      label: tr('tournament.live'),
      bg: '#FEE2E2',
      fg: '#B91C1C',
      dot: '#DC2626',
    };
  }
  if (status === 'REG_OPEN') {
    return {
      label: tr('tournament.formats.' + format),
      bg: '#ECFDF5',
      fg: '#047857',
      dot: '#10B981',
    };
  }
  if (status === 'SCHEDULED' || status === 'REG_CLOSED') {
    return {
      label: tr('tournament.upcoming'),
      bg: '#FFFBEB',
      fg: '#B45309',
      dot: '#D97706',
    };
  }
  return {
    label: tr('tournament.past'),
    bg: '#F1F5F9',
    fg: '#475569',
    dot: '#64748B',
  };
}

export function TournamentCard({ t, width }: { t: TournamentCardDto; width?: number }) {
  const { t: tr } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const clock = useTournamentClock(t);
  const coinPrice = useCoinPrice();

  const maxP = Math.max(1, Number(t.maxParticipants) || 0);
  const joinedP = Math.max(0, Number(t.participantCount) || 0);
  const fill = maxP > 0 && Number.isFinite(joinedP / maxP) ? Math.min(1, joinedP / maxP) : 0;
  const remainingSeats = Math.max(0, maxP - joinedP);
  const bannerUri = resolveMediaUrl(t.bannerImageUrl);
  const reward = t.prizePoolPaise > 0 ? formatRupees(t.prizePoolPaise) : L(t.topRewardEn, t.topRewardHi);
  const cancelled = t.status === 'CANCELLED';
  const finished = ['FINAL', 'CLOSED', 'REWARDS_APPROVED', 'IN_REVIEW'].includes(t.status);

  const statusMeta = resolveStatusMeta(t.status, t.format, tr);
  const accentHex =
    t.bannerColor && /^#[0-9A-Fa-f]{6}$/.test(t.bannerColor) ? t.bannerColor : obsidian.bg;

  const taxonomyLabel = [
    t.exam ? L(t.exam.nameEn, t.exam.nameHi) : null,
    t.subject ? L(t.subject.nameEn, t.subject.nameHi) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const actionLabel = cancelled
    ? tr('tournament.cancelled')
    : t.status === 'LIVE'
      ? t.isRegistered
        ? tr('compete.joinNow')
        : tr('compete.viewDetails')
      : t.isRegistered
        ? tr('compete.registered')
        : finished
          ? tr('compete.viewResults')
          : tr('tournament.register');

  const scheduleText = t.startsAt ? formatDateTime(t.startsAt, language) : '';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/tournament/[slug]', params: { slug: t.slug } })}
      {...(Platform.OS === 'web' ? ({ dataSet: { stakeCard: 'true' } } as object) : {})}
      style={({ pressed }) => [
        styles.card,
        width ? { width } : { width: '100%' },
        pressed && styles.pressed,
      ]}
    >
      {/* Top hairline accent band */}
      <View style={[styles.accentStripe, { backgroundColor: accentHex }]} />

      {bannerUri ? (
        <Image source={{ uri: bannerUri }} style={styles.subtleThumb} resizeMode="cover" />
      ) : null}

      {/* Header row: status + taxonomy badges on left, fee pill on right */}
      <View style={styles.topRow}>
        <View style={styles.badgeGroup}>
          <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
            <View style={[styles.statusDot, { backgroundColor: statusMeta.dot }]} />
            <AppText weight="bold" size={11} color={statusMeta.fg} numberOfLines={1}>
              {statusMeta.label}
            </AppText>
          </View>
          {t.teamSize ? (
            <View style={styles.neutralTag}>
              <AppText weight="bold" size={11} color={arenaLight.text}>
                {t.teamSize}
              </AppText>
            </View>
          ) : null}
          {t.isRegistered && !cancelled ? (
            <View style={[styles.neutralTag, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
              <AppText weight="bold" size={11} color="#047857">
                {tr('compete.registered')}
              </AppText>
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.feeBadge,
            t.entryMode === 'FREE' ? styles.feeBadgeFree : styles.feeBadgePaid,
          ]}
        >
          <AppText
            numeric
            weight="extrabold"
            size={11.5}
            color={t.entryMode === 'FREE' ? '#047857' : '#92400E'}
          >
            {t.entryMode === 'FREE' ? tr('common.free') : coinPrice(t.entryFeePaise)}
          </AppText>
        </View>
      </View>

      {/* Title & Classification (uniform vertical rhythm) */}
      <View style={styles.titleBlock}>
        {taxonomyLabel || t.sponsorName ? (
          <AppText size={11.5} weight="semibold" color={arenaLight.textMuted} numberOfLines={1}>
            {[taxonomyLabel, t.sponsorName ? `By ${t.sponsorName}` : null].filter(Boolean).join(' · ')}
          </AppText>
        ) : (
          <AppText size={11.5} weight="semibold" color={arenaLight.textFaint} numberOfLines={1}>
            {tr(`tournament.formats.${t.format}`)}
          </AppText>
        )}
        <AppText
          weight="extrabold"
          size={15.5}
          color={arenaLight.text}
          numberOfLines={2}
          style={styles.titleText}
        >
          {L(t.titleEn, t.titleHi) || t.titleEn}
        </AppText>
      </View>

      {/* Tabular stats & schedule row */}
      <View style={styles.metaLine}>
        <View style={styles.metaItem}>
          <Ionicons name="help-circle-outline" size={13} color={arenaLight.textFaint} />
          <AppText numeric size={12} color={arenaLight.textMuted}>
            {tr('tournament.questions', { count: t.questionCount || 0 })}
          </AppText>
        </View>
        <View style={styles.metaDot} />
        <View style={styles.metaItem}>
          <Ionicons name="timer-outline" size={13} color={arenaLight.textFaint} />
          <AppText numeric size={12} color={arenaLight.textMuted}>
            {tr('tournament.minutes', { count: t.durationMinutes || 0 })}
          </AppText>
        </View>
        {scheduleText ? (
          <>
            <View style={styles.metaDot} />
            <AppText numeric size={11.5} color={arenaLight.textMuted} numberOfLines={1} style={{ flexShrink: 1 }}>
              {scheduleText}
            </AppText>
          </>
        ) : null}
      </View>

      {/* Prize strip (consistent slot across cards) */}
      <View style={[styles.prizeRow, !reward && styles.prizeRowMuted]}>
        <Ionicons
          name={reward ? 'trophy-outline' : 'ribbon-outline'}
          size={14}
          color={reward ? '#B45309' : arenaLight.textFaint}
        />
        <AppText
          numeric
          weight={reward ? 'bold' : 'medium'}
          size={12}
          color={reward ? '#78350F' : arenaLight.textMuted}
          numberOfLines={1}
          style={{ flex: 1 }}
        >
          {reward || tr('tournament.noPrizes')}
        </AppText>
        {clock.active ? (
          <View style={styles.clockChip}>
            <Ionicons name="time-outline" size={12} color={obsidian.bg} />
            <AppText numeric weight="extrabold" size={11} color={obsidian.bg}>
              {clock.value}
            </AppText>
          </View>
        ) : null}
      </View>

      {/* Footer: fill bar + CTA */}
      <View style={styles.footer}>
        <View style={styles.fillCol}>
          <View style={styles.bar}>
            <View
              style={[
                styles.barFill,
                {
                  width: `${Math.max(fill * 100, joinedP > 0 ? 4 : 0)}%`,
                  backgroundColor: cancelled ? '#EF4444' : '#D97706',
                },
              ]}
            />
          </View>
          <AppText numeric size={11} color={arenaLight.textMuted} numberOfLines={1}>
            {tr('tournament.registered', { joined: compact(joinedP), max: compact(maxP) })}
            {remainingSeats > 0 && !finished && !cancelled
              ? ` · ${tr('tournament.seatsLeft', { seats: compact(remainingSeats) })}`
              : ''}
          </AppText>
        </View>

        <View
          style={[
            styles.ctaBtn,
            t.status === 'LIVE' && styles.ctaBtnLive,
            cancelled && styles.ctaBtnCancelled,
            finished && styles.ctaBtnSecondary,
          ]}
        >
          <AppText
            weight="bold"
            size={12}
            color={
              cancelled
                ? '#B91C1C'
                : finished
                  ? arenaLight.text
                  : '#FFFFFF'
            }
            numberOfLines={1}
          >
            {actionLabel}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 15,
    paddingTop: 17,
    minHeight: 224,
    justifyContent: 'space-between',
    gap: 10,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.9 },
  accentStripe: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
  subtleThumb: {
    position: 'absolute',
    right: 0,
    top: 4,
    width: 96,
    height: 96,
    opacity: 0.06,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  neutralTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: arenaLight.surfaceAlt,
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  feeBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    flexShrink: 0,
  },
  feeBadgeFree: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  feeBadgePaid: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  titleBlock: {
    gap: 3,
  },
  titleText: {
    minHeight: 42,
    lineHeight: 21,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#CBD5E1',
  },
  prizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  prizeRowMuted: {
    backgroundColor: '#FAF9F5',
    borderColor: arenaLight.border,
  },
  clockChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F3F1EC',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F1EFE8',
  },
  fillCol: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  bar: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#EBE8E0',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
  },
  ctaBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  ctaBtnLive: {
    backgroundColor: '#B91C1C',
  },
  ctaBtnCancelled: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  ctaBtnSecondary: {
    backgroundColor: arenaLight.surfaceAlt,
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
});
