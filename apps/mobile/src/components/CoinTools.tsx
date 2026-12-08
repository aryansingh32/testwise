import { Ionicons } from '@expo/vector-icons';
import { coinsToPaise, formatRupees, type RewardDto, type WalletDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useLocalized } from '../lib/format';
import { useSession } from '../lib/session';
import { palette, radius } from '../theme/tokens';
import { CoinIcon, fmtCoins, useCoinName, useRewards, useWallet } from './Wallet';
import { AppText, Card, useFont } from './ui';

/** Coin → rupee rate from the admin's wallet settings. Everything on screen derives from this one number. */
export function useCoinRate() {
  const { config } = useSession();
  const paisePerCoin = config?.['wallet.settings']?.coinValuePaise ?? 10;
  return { paisePerCoin, rupees: (coins: number) => formatRupees(coinsToPaise(Math.max(0, coins), paisePerCoin)) };
}

/**
 * "How close am I to a reward?" A concrete goal is what makes a balance feel worth collecting: it shows the nearest
 * reward the student cannot yet afford, or invites them to redeem one they already can.
 */
export function NextGoal({ wallet }: { wallet: WalletDto }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const coin = useCoinName();
  const rewards = useRewards();
  const list = (rewards.data ?? []).filter((r: RewardDto) => r.active && r.inStock && r.coinCost > 0).sort((a, b) => a.coinCost - b.coinCost);
  if (!list.length) return null;
  const goal = list.find((r) => r.coinCost > wallet.available);
  const reward = goal ?? list[list.length - 1];
  const pct = goal ? Math.min(100, Math.round((wallet.available / goal.coinCost) * 100)) : 100;
  return (
    <Pressable onPress={() => router.push('/wallet/rewards')} style={({ pressed }) => [styles.goal, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={t('coinTools.goalCta')}>
      <View style={styles.goalIcon}><Ionicons name={goal ? 'flag' : 'gift'} size={18} color={palette.blue} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <AppText weight="bold" size={14}>{t('coinTools.goalTitle')}</AppText>
        <AppText numeric size={12} muted numberOfLines={2}>
          {goal ? t('coinTools.goalMore', { coins: fmtCoins(goal.coinCost - wallet.available), coin, reward: L(reward.titleEn, reward.titleHi) }) : t('coinTools.goalReady', { reward: L(reward.titleEn, reward.titleHi) })}
        </AppText>
        <View style={styles.bar}><View style={[styles.barFill, { width: `${pct}%` }]} /></View>
      </View>
      <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
    </Pressable>
  );
}

const CHIPS = [100, 500, 1000, 5000];

/** Type a coin amount, see what it is worth, and see exactly which of the student's coins can be cashed out. */
export function CoinConverter({ wallet, upiPayouts }: { wallet: WalletDto; upiPayouts: boolean }) {
  const font = useFont();
  const { t } = useTranslation();
  const coin = useCoinName();
  const { paisePerCoin, rupees } = useCoinRate();
  const [text, setText] = useState('100');
  const coins = Math.min(10_000_000, parseInt(text.replace(/\D/g, ''), 10) || 0);
  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.row}>
        <Ionicons name="swap-horizontal" size={20} color={palette.amberDark} />
        <AppText variant="section" style={{ flex: 1 }}>{t('coinTools.converterTitle')}</AppText>
        <AppText size={12} muted>{t('coinTools.rate', { coin, amount: formatRupees(paisePerCoin) })}</AppText>
      </View>
      <View style={styles.inputRow}>
        <CoinIcon size={26} />
        <TextInput
          value={text}
          onChangeText={(v) => setText(v.replace(/\D/g, '').slice(0, 8))}
          keyboardType="number-pad"
          inputMode="numeric"
          accessibilityLabel={t('coinTools.enter')}
          style={[styles.input, { fontFamily: font('bold') }]}
          maxLength={8}
        />
        <AppText weight="extrabold" size={20} color={palette.green}>= {rupees(coins)}</AppText>
      </View>
      <View style={styles.row}>
        {CHIPS.map((c) => (
          <Pressable key={c} onPress={() => setText(String(c))} style={[styles.chip, coins === c && styles.chipOn]} accessibilityRole="button" accessibilityLabel={`${c}`}>
            <AppText weight="bold" size={12} color={coins === c ? '#92400E' : '#6B7280'}>{fmtCoins(c)}</AppText>
          </Pressable>
        ))}
      </View>
      <View style={styles.rule}>
        <AppText size={13} weight="semibold">{t('coinTools.yourBalance', { amount: rupees(wallet.available) })}</AppText>
        {upiPayouts && wallet.withdrawable > 0 && <AppText size={13} color={palette.green} weight="bold">{t('coinTools.cashReady', { amount: rupees(wallet.withdrawable) })}</AppText>}
        <AppText size={12} muted>{upiPayouts ? t('coinTools.cashRule') : t('coinTools.noCash')}</AppText>
      </View>
    </Card>
  );
}

/** Plain-language list of how to earn coins, built from the live admin settings so it never goes out of date. */
export function EarnWays() {
  const { t } = useTranslation();
  const coin = useCoinName();
  const { config } = useSession();
  const g = config?.['gamification.coins'];
  const w = useWallet().data?.settings;
  const duel = config?.['wallet.settings']?.duelWinCoins ?? 0;
  if (!w?.automaticCoinGrantsEnabled) return null;
  const lines: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [];
  if (g?.enabled && g.dailyEarnCap > 0) {
    if (g.dailyRewards.some((x) => x > 0)) lines.push({ icon: 'gift', text: t('coinTools.earnDaily', { min: Math.min(...g.dailyRewards), max: Math.max(...g.dailyRewards), coin }) });
    for (const m of g.streakMilestones.slice(0, 3)) lines.push({ icon: 'flame', text: t('coinTools.earnStreak', { days: m.days, coins: m.coins }) });
    if (g.missionCoins > 0) lines.push({ icon: 'checkmark-circle', text: t('coinTools.earnMission', { coins: g.missionCoins }) });
    if (g.levelUpCoinsBase > 0 && g.levelUpCoinsMax > 0) lines.push({ icon: 'trending-up', text: t('coinTools.earnLevel', { base: g.levelUpCoinsBase, max: g.levelUpCoinsMax }) });
  }
  if (duel > 0) lines.push({ icon: 'flash', text: t('coinTools.earnDuel', { coins: duel }) });
  if (!lines.length) return null;
  return (
    <Card style={{ gap: 10 }}>
      <AppText variant="section">{t('coinTools.earnTitle', { coin })}</AppText>
      {lines.map((l) => (
        <View key={l.text} style={styles.row}>
          <View style={styles.earnIcon}><Ionicons name={l.icon} size={16} color={palette.amberDark} /></View>
          <AppText size={14} style={{ flex: 1 }}>{l.text}</AppText>
        </View>
      ))}
      {!!g?.enabled && g.dailyEarnCap > 0 && <AppText size={12} muted>{t('coinTools.earnCap', { cap: g.dailyEarnCap, coin })}</AppText>}
    </Card>
  );
}

const styles = StyleSheet.create({
  goal: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 56, borderRadius: radius.md, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB' },
  goalIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#EFF6FF', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3, backgroundColor: palette.blue },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: 56, borderRadius: radius.md, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' },
  input: { flex: 1, fontSize: 22,  color: palette.ink, padding: 0 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#F3F4F6' },
  chipOn: { backgroundColor: '#FDE68A' },
  rule: { gap: 4, padding: 12, borderRadius: radius.md, backgroundColor: '#F9FAFB' },
  earnIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
});
