import { Ionicons } from '@expo/vector-icons';
import type { CoinRewardsDto } from '@testwise/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../lib/alert';
import { api, ApiError } from '../lib/api';
import { useSession } from '../lib/session';
import { PetAnchor } from '../pet/anchors';
import { obsidian, palette, radius, semanticColor } from '../theme/tokens';
import { MotionCue } from './Motion';
import { AppText } from './ui';

/**
 * Daily check-in, streak and level. The app displays what the server reports and asks to claim; the amount, the day and
 * the daily cap are all decided on the server, so a modified app cannot mint coins.
 */
export function RewardsCard({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { config } = useSession();
  const walletSettings = config?.['wallet.settings'];
  const on = config?.['gamification.coins']?.enabled && walletSettings?.enabled && walletSettings.automaticCoinGrantsEnabled;
  const q = useQuery({ queryKey: ['coin-rewards'], queryFn: () => api<CoinRewardsDto>('/v1/me/coin-rewards'), enabled: !!on });
  const [busy, setBusy] = useState(false);
  if (!on || !q.data?.enabled) return null;
  const r = q.data;

  async function claim() {
    setBusy(true);
    try {
      const res = await api<CoinRewardsDto & { granted: number }>('/v1/me/coin-rewards/daily/claim', { method: 'POST' });
      qc.setQueryData(['coin-rewards'], res);
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      if (res.granted > 0) void AccessibilityInfo.announceForAccessibility(t('rewards.coinsAdded', { coins: res.granted }));
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const next = r.milestones.find((m) => !m.reached);
  const claimButton = (
    <MotionCue trigger={r.daily.claimedToday}>
      <Pressable
        accessibilityRole="button"
        disabled={!r.daily.claimable || busy}
        onPress={claim}
        accessibilityState={{ busy, disabled: !r.daily.claimable || busy }}
        style={({ pressed }) => [styles.claim, compact && styles.claimCompact, (!r.daily.claimable || busy) && { opacity: 0.55 }, pressed && { opacity: 0.8 }]}
      >
        <Ionicons name={r.daily.claimable ? 'gift' : 'checkmark-circle'} size={18} color="#1F2937" />
        <AppText weight="extrabold" size={14} color="#1F2937">{r.daily.claimable ? t('rewards.claim', { coins: r.daily.todayCoins }) : t('rewards.claimed')}</AppText>
      </Pressable>
    </MotionCue>
  );

  // Home screen: warm light card when claimable, collapsing to a slim 1-row status strip once claimed.
  if (compact) {
    if (!r.daily.claimable) {
      return (
        <View style={styles.compactClaimed}>
          <View style={styles.compactClaimedLeft}>
            <Ionicons name="gift-outline" size={16} color={palette.amberDark} />
            <AppText weight="bold" size={13} color={palette.ink}>
              {t('rewards.dailyCheckIn')}
            </AppText>
            {r.daily.streak > 0 && (
              <>
                <AppText size={12} color="#9CA3AF">·</AppText>
                <View style={styles.streakInline}>
                  <Ionicons name="flame-outline" size={14} color={palette.amberDark} />
                  <AppText numeric weight="bold" size={12} color="#92400E">
                    {t('rewards.streakShort', { n: r.daily.streak })}
                  </AppText>
                </View>
              </>
            )}
          </View>
          <View style={styles.claimedPill}>
            <Ionicons name="checkmark-circle-outline" size={14} color={semanticColor.successText} />
            <AppText weight="bold" size={12} color={semanticColor.successText}>
              {t('rewards.claimedShort')}
            </AppText>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.compactCard}>
        <View style={styles.compactBadge}>
          <Ionicons name="gift-outline" size={20} color="#92400E" />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <AppText weight="extrabold" size={14} color={palette.ink}>
            {t('rewards.title')}
          </AppText>
          {r.daily.streak > 0 ? (
            <View style={styles.streakInline}>
              <Ionicons name="flame-outline" size={13} color={palette.amberDark} />
              <AppText numeric size={12} color="#78350F" numberOfLines={1}>
                {t('rewards.streak', { n: r.daily.streak })}
              </AppText>
            </View>
          ) : (
            <AppText size={12} color="#78350F" numberOfLines={2}>
              {t('rewards.compactHint')}
            </AppText>
          )}
        </View>
        <PetAnchor id="home.rewards_claim" route="/home" label={t('rewards.claim', { coins: r.daily.todayCoins })}>
          <MotionCue trigger={r.daily.claimedToday}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={claim}
              accessibilityState={{ busy, disabled: busy }}
              style={({ pressed }) => [styles.claim, styles.claimCompact, busy && { opacity: 0.6 }, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="gift-outline" size={16} color={palette.ink} />
              <AppText weight="extrabold" size={13} color={palette.ink}>
                {t('rewards.claim', { coins: r.daily.todayCoins })}
              </AppText>
            </Pressable>
          </MotionCue>
        </PetAnchor>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.levelBadge}><AppText weight="extrabold" size={16} color="#1F2937">{r.level.level}</AppText></View>
        <View style={{ flex: 1 }}>
          <AppText weight="extrabold" size={15} color="#FFFFFF">{t('rewards.level', { n: r.level.level })}</AppText>
          <View style={styles.xpTrack}><View style={[styles.xpFill, { width: `${r.level.progressPct}%` }]} /></View>
          <AppText size={11} color="rgba(255,255,255,0.65)">{t('rewards.xpToNext', { xp: r.level.xpForNext - r.level.xpIntoLevel, next: r.level.level + 1 })}</AppText>
        </View>
        {r.daily.streak > 0 && <View style={styles.streak}><Ionicons name="flame-outline" size={14} color={palette.amber} /><AppText weight="extrabold" size={13} color="#FFFFFF">{r.daily.streak}</AppText></View>}
      </View>

      <View style={styles.days}>
        {r.daily.rewards.map((coins, i) => {
          const day = i + 1;
          const done = day < r.daily.cycleDay || (day === r.daily.cycleDay && r.daily.claimedToday);
          const today = day === r.daily.cycleDay;
          return (
            <View key={day} style={[styles.day, today && styles.dayToday, done && styles.dayDone]} accessible accessibilityLabel={`${t('rewards.day', { n: day })}: ${coins}`}>
              <AppText size={11} color={done ? '#1F2937' : '#CBD5E1'}>{day}</AppText>
              {done ? <Ionicons name="checkmark" size={14} color="#1F2937" /> : <AppText weight="extrabold" size={12} color={today ? palette.amber : '#FFFFFF'}>{coins}</AppText>}
            </View>
          );
        })}
      </View>

      <View>
        {claimButton}
      </View>
      <AppText size={11} color="rgba(255,255,255,0.6)">
        {next ? t('rewards.milestone', { days: next.days, coins: next.coins }) + ' · ' : ''}{t('rewards.earnedToday', { coins: r.earnedTodayCoins, cap: r.dailyEarnCap })}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 12, borderRadius: radius.lg, backgroundColor: obsidian.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  levelBadge: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  xpTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden', marginVertical: 4 },
  xpFill: { height: '100%', borderRadius: 3, backgroundColor: palette.green },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(245,158,11,0.15)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  days: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.06)' },
  dayToday: { borderWidth: 1.5, borderColor: palette.amber },
  dayDone: { backgroundColor: palette.green },
  compactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  compactBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  compactClaimed: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  compactClaimedLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  streakInline: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  claimedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: '#ECFDF5',
    flexShrink: 0,
  },
  claimCompact: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill },
  claim: { height: 46, borderRadius: radius.md, backgroundColor: palette.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
