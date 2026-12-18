import { Ionicons } from '@expo/vector-icons';
import { formatRupees, type TournamentCardDto } from '@testwise/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { useEffect } from 'react';
import { Pressable, Image, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../lib/api';
import { compact, useCountdown, useLocalized } from '../lib/format';
import { palette, radius } from '../theme/tokens';
import { AppText, Pill } from './ui';
import { useCoinPrice } from './Wallet';

/** Every query whose payload carries a tournament's status; refreshed when a countdown runs out. */
const STATUS_QUERIES = ['tournament', 'tournaments', 'tournament-me', 'home', 'my-tournaments'];

/** Which countdown matters most for a tournament right now. */
export function useTournamentClock(t: Pick<TournamentCardDto, 'slug' | 'status' | 'registrationOpensAt' | 'registrationClosesAt' | 'startsAt' | 'endsAt'>) {
  const { t: tr } = useTranslation();
  const qc = useQueryClient();
  const target =
    t.status === 'LIVE' ? t.endsAt : t.status === 'SCHEDULED' ? t.registrationOpensAt : t.status === 'REG_OPEN' ? t.registrationClosesAt : t.startsAt;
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
    const sync = () => void qc.invalidateQueries({ predicate: (q) => STATUS_QUERIES.includes(q.queryKey[0] as string) });
    sync();
    const id = setInterval(sync, 3000); // stops on its own: once the status changes, `expired` flips back to false
    return () => clearInterval(id);
  }, [expired, t.status, qc]);
  return { label, value: c.label, active };
}

export function TournamentCard({ t, width }: { t: TournamentCardDto; width?: number }) {
  const { t: tr } = useTranslation();
  const L = useLocalized();
  const clock = useTournamentClock(t);
  const coinPrice = useCoinPrice();
  const maxP = Math.max(1, Number(t.maxParticipants) || 0);
  const joinedP = Math.max(0, Number(t.participantCount) || 0);
  const fill = maxP > 0 && Number.isFinite(joinedP / maxP) ? Math.min(1, joinedP / maxP) : 0;
  const remainingSeats = Math.max(0, maxP - joinedP);
  const bannerUri = resolveMediaUrl(t.bannerImageUrl);
  const reward = t.prizePoolPaise > 0 ? formatRupees(t.prizePoolPaise) : L(t.topRewardEn, t.topRewardHi);
  const cancelled = t.status === 'CANCELLED';
  const actionLabel = cancelled
    ? tr('tournament.cancelled')
    : t.status === 'LIVE'
      ? (t.isRegistered ? tr('compete.joinNow') : tr('compete.viewDetails'))
      : t.isRegistered
        ? tr('compete.registered')
        : ['FINAL', 'CLOSED', 'REWARDS_APPROVED'].includes(t.status)
          ? tr('compete.viewResults')
          : tr('tournament.register');

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/tournament/[slug]', params: { slug: t.slug } })}
      style={({ pressed }) => [{ width, opacity: pressed ? 0.92 : 1 }]}
    >
      <LinearGradient colors={[t.bannerColor || '#1E3A8A', '#0B1530']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        {bannerUri ? (
          <Image
            source={{ uri: bannerUri }}
            style={styles.bannerImg}
            resizeMode="cover"
          />
        ) : (
          <View style={styles.glow} />
        )}
        <View style={styles.row}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', flex: 1, gap: 6 }}>
            {cancelled ? (
              <Pill label={tr('tournament.refundedBadge')} color={palette.red} textColor="#FFFFFF" icon="return-up-back" />
            ) : t.status === 'LIVE' ? (
              <Pill label={tr('tournament.live')} color={palette.red} icon="radio-button-on" />
            ) : (
              <Pill label={tr(`tournament.formats.${t.format}`)} color="rgba(255,255,255,0.18)" />
            )}
            {t.teamSize && <Pill label={t.teamSize} color={palette.amber} />}
            {(t.roomCount ?? 0) > 1 && (
              <Pill label={tr('tournament.nRooms', { count: t.roomCount })} color="rgba(59,130,246,0.28)" textColor="#93C5FD" />
            )}
            {t.exam && <Pill label={L(t.exam.nameEn, t.exam.nameHi) ?? ''} color="rgba(255,255,255,0.12)" />}
            {t.subject && <Pill label={L(t.subject.nameEn, t.subject.nameHi) ?? ''} color="rgba(255,255,255,0.12)" />}
            {t.sponsorName && <Pill label={t.sponsorName} color="rgba(245,158,11,0.22)" textColor="#FDE68A" />}
            {t.isRegistered && !cancelled && <Pill label={tr('compete.registered')} color="rgba(16,185,129,0.25)" textColor="#6EE7B7" />}
          </View>
          <AppText weight="extrabold" size={12} color={t.entryMode === 'FREE' ? '#6EE7B7' : '#FCD34D'}>
            {t.entryMode === 'FREE' ? tr('common.free') : coinPrice(t.entryFeePaise)}
          </AppText>
        </View>

        <AppText variant="card" color="#FFFFFF" numberOfLines={2} style={{ marginTop: 10 }}>
          {L(t.titleEn, t.titleHi)}
        </AppText>
        <AppText size={12} color="rgba(255,255,255,0.72)" style={{ marginTop: 3 }}>
          {tr('tournament.questions', { count: t.questionCount })} · {tr('tournament.minutes', { count: t.durationMinutes })}
          {remainingSeats > 0 ? ` · ${tr('tournament.seatsLeft', { seats: compact(remainingSeats) })}` : ''}
        </AppText>

        {reward && (
          <View style={styles.reward}>
            <Ionicons name="trophy" size={14} color={palette.amber} />
            <AppText weight="bold" size={12} color="#FFFFFF" numberOfLines={1} style={{ flex: 1 }}>
              {reward}
            </AppText>
          </View>
        )}

        <View style={{ marginTop: 'auto', paddingTop: 10 }}>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${Math.max(fill * 100, 2)}%` }]} />
          </View>
          <View style={[styles.row, { marginTop: 8 }]}>
            <AppText size={11} color="rgba(255,255,255,0.72)">
              {tr('tournament.registered', { joined: compact(joinedP), max: compact(maxP) })}
            </AppText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {clock.active && (
                <View style={styles.clock}>
                  <Ionicons name="time-outline" size={12} color="#FFFFFF" />
                  <AppText weight="bold" size={11} color="#FFFFFF" style={{ fontVariant: ['tabular-nums'] }}>
                    {clock.value}
                  </AppText>
                </View>
              )}
              <View style={[styles.ctaChip, cancelled && styles.ctaChipCancelled]}>
                <AppText weight="bold" size={11} color={cancelled ? '#FCA5A5' : palette.ink}>{actionLabel}</AppText>
              </View>
            </View>
          </View>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, padding: 16, minHeight: 196, overflow: 'hidden' },
  bannerImg: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0.16 },
  glow: { position: 'absolute', width: 160, height: 160, borderRadius: 80, right: -50, top: -50, backgroundColor: 'rgba(255,255,255,0.07)' },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  reward: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    marginBottom: 8,
    backgroundColor: 'rgba(0,0,0,0.28)',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  bar: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3, backgroundColor: palette.amber },
  clock: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  ctaChip: { backgroundColor: palette.amber, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  ctaChipCancelled: { backgroundColor: 'rgba(239,68,68,0.22)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.4)' },
});
