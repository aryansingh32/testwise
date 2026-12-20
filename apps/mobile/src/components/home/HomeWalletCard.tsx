import { Ionicons } from '@expo/vector-icons';
import { coinsToPaise, formatRupees } from '@testwise/shared';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, palette, radius, semanticColor } from '../../theme/tokens';
import { CoinIcon } from '../CoinIcon';
import { AppText, MIN_TOUCH_TARGET } from '../ui';
import { fmtCoins, useCoinName, useWallet } from '../Wallet';

interface HomeWalletCardProps {
  edgePadding?: number;
  /** Auto-expand the 3-step Coin & Revenue guide for newcomers with zero activity. */
  defaultExpanded?: boolean;
}

/**
 * Business-critical Coin Economy & Growth Hub placed immediately after the Home Hero card.
 * Shows real balance & rupee value, equal-weight Top up / Redeem / Refer actions,
 * and an Admin-config-driven 3-step guide explaining how Coins, Stake Duels, Redeem, and Referrals work.
 */
export const HomeWalletCard = memo(function HomeWalletCard({
  edgePadding = 0,
  defaultExpanded = false,
}: HomeWalletCardProps) {
  const { t } = useTranslation();
  const { config, user } = useSession();
  const coinName = useCoinName();
  const w = useWallet();
  const walletSettings = config?.['wallet.settings'];
  const referralSettings = config?.['referral.settings'];
  const paidDuels = config?.['duels.paid'];

  const [guideOpen, setGuideOpen] = useState(defaultExpanded);

  if (!walletSettings?.enabled) return null;

  const wallet = w.data?.wallet;
  const available = wallet?.available ?? 0;
  const earned = wallet?.earned ?? 0;
  const held = wallet?.held ?? 0;
  const hasBalance = available > 0 || held > 0;

  const coinValuePaise = walletSettings.coinValuePaise ?? 10;
  const coinsPerRupee = Math.max(1, Math.round(100 / Math.max(1, coinValuePaise)));
  const worth = formatRupees(coinsToPaise(available, coinValuePaise));
  const rateLabel = `${coinsPerRupee} ${coinName} = ₹1`;

  const showTopUp = Boolean(walletSettings.topUpEnabled && (!user?.isMinor || walletSettings.minorTopUpAllowed));
  const showRedeem = Boolean(walletSettings.redemptionsEnabled);
  const showRefer = Boolean(referralSettings?.enabled);
  const referBonus = referralSettings?.enabled ? referralSettings.referrerSignupBonusCoins ?? 0 : 0;
  const tierAPct = referralSettings?.enabled ? referralSettings.tierAPercent ?? 0 : 0;
  const earnedOnly = paidDuels?.entrySource === 'EARNED_ONLY';

  return (
    <PetAnchor id="home.wallet_strip" route="/home" style={{ paddingHorizontal: edgePadding }}>
      <View style={styles.card}>
        {/* Top Row: Live Balance + Value + How Coins Work link */}
        <View style={styles.topRow}>
          <PetAnchor id="home.wallet" route="/home" label={t('wallet.title')} funnel="topup" style={{ flex: 1, minWidth: 0 }}>
            <Pressable
              onPress={() => router.push('/wallet')}
              accessibilityRole="button"
              accessibilityLabel={`${t('wallet.title')}: ${fmtCoins(available)} ${coinName}`}
              style={({ pressed }) => [styles.balanceTap, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.coinWell}>
                <CoinIcon size={22} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <View style={styles.balanceLine}>
                  <AppText numeric weight="extrabold" size={17} color={obsidian.bg}>
                    {t('home.walletCompact.balanceLabel', { coins: fmtCoins(available), coin: coinName })}
                  </AppText>
                  {hasBalance && (
                    <AppText numeric weight="semibold" size={12} color={arenaLight.textMuted}>
                      · {t('coinTools.worth', { amount: worth })}
                    </AppText>
                  )}
                </View>
                <AppText size={11.5} color={arenaLight.textMuted} numberOfLines={1}>
                  {hasBalance
                    ? held > 0
                      ? `${t('wallet.earned')}: ${fmtCoins(earned)} · ${t('wallet.onHold')}: ${fmtCoins(held)}`
                      : `${t('wallet.earned')}: ${fmtCoins(earned)} · ${rateLabel}`
                    : t('home.walletCompact.zeroPrompt', { rate: rateLabel })}
                </AppText>
              </View>
            </Pressable>
          </PetAnchor>

          <PetAnchor id="home.coinGuide" route="/home" label={t('home.walletCompact.guideLink')}>
            <Pressable
              onPress={() => router.push('/wallet/guide')}
              accessibilityRole="button"
              accessibilityLabel={t('home.walletCompact.guideLink')}
              style={({ pressed }) => [styles.guideBtn, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="help-circle-outline" size={16} color="#92400E" />
            </Pressable>
          </PetAnchor>
        </View>

        {/* Primary Revenue Action Row: Top up / Redeem / Refer (equal weight, zero truncation) */}
        {(showTopUp || showRedeem || showRefer) && (
          <View style={styles.actionsGrid}>
            {showTopUp && (
              <PetAnchor id="home.topup" route="/home" label={t('wallet.topUp')} funnel="topup" style={styles.actionCell}>
                <Pressable
                  onPress={() => router.push('/wallet/topup')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionTile, styles.topUpTile, pressed && { opacity: 0.88 }]}
                >
                  <Ionicons name="add-circle" size={16} color={obsidian.bg} />
                  <AppText weight="extrabold" size={12.5} color={obsidian.bg} numberOfLines={1}>
                    {t('wallet.topUp')}
                  </AppText>
                </Pressable>
              </PetAnchor>
            )}
            {showRedeem && (
              <PetAnchor id="home.rewards_link" route="/home" label={t('home.walletCompact.redeemShort')} style={styles.actionCell}>
                <Pressable
                  onPress={() => router.push('/wallet/rewards')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionTile, styles.redeemTile, pressed && { opacity: 0.88 }]}
                >
                  <Ionicons name="gift-outline" size={15} color="#047857" />
                  <AppText weight="bold" size={12.5} color="#065F46" numberOfLines={1}>
                    {t('home.walletCompact.redeemShort')}
                  </AppText>
                </Pressable>
              </PetAnchor>
            )}
            {showRefer && (
              <PetAnchor id="home.referral" route="/home" label={t('referral.title')} funnel="referral" style={styles.actionCell}>
                <Pressable
                  onPress={() => router.push('/wallet/referral')}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.actionTile, styles.referTile, pressed && { opacity: 0.88 }]}
                >
                  <Ionicons name="people-outline" size={15} color="#6D28D9" />
                  <AppText weight="bold" size={12.5} color="#5B21B6" numberOfLines={1}>
                    {t('home.walletCompact.referShort')}
                  </AppText>
                  {referBonus > 0 && (
                    <View style={styles.bonusCorner}>
                      <AppText numeric weight="extrabold" size={9} color="#FFFFFF">
                        {t('home.walletCompact.referBonus', { coins: referBonus })}
                      </AppText>
                    </View>
                  )}
                </Pressable>
              </PetAnchor>
            )}
          </View>
        )}

        {/* Collapsible 3-Step Coin, Stake Duel, Redeem & Referral Journey Guide */}
        <View style={styles.guideSection}>
          <Pressable
            onPress={() => setGuideOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: guideOpen }}
            style={styles.guideToggle}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="sparkles-outline" size={14} color="#B45309" />
              <AppText weight="bold" size={12} color="#92400E">
                {guideOpen ? t('home.walletCompact.hideGuide') : t('home.walletCompact.showGuide')}
              </AppText>
            </View>
            <Ionicons name={guideOpen ? 'chevron-up' : 'chevron-down'} size={15} color="#92400E" />
          </Pressable>

          {guideOpen && (
            <View style={styles.stepsList}>
              <View style={styles.stepRow}>
                <View style={[styles.stepNum, { backgroundColor: '#FEF3C7' }]}>
                  <AppText numeric weight="extrabold" size={10.5} color="#92400E">1</AppText>
                </View>
                <View style={styles.stepText}>
                  <AppText weight="bold" size={12.5} color={obsidian.bg}>
                    {t('home.walletCompact.step1Title')}
                  </AppText>
                  <AppText size={11.5} color={arenaLight.textMuted} numberOfLines={2}>
                    {referBonus > 0
                      ? t('home.walletCompact.step1Body', { bonus: `${referBonus} ${coinName}` })
                      : t('home.walletCompact.step1BodyNoBonus')}
                  </AppText>
                </View>
              </View>

              <View style={styles.stepDivider} />

              <View style={styles.stepRow}>
                <View style={[styles.stepNum, { backgroundColor: '#DBEAFE' }]}>
                  <AppText numeric weight="extrabold" size={10.5} color="#1D4ED8">2</AppText>
                </View>
                <View style={styles.stepText}>
                  <AppText weight="bold" size={12.5} color={obsidian.bg}>
                    {t('home.walletCompact.step2Title')}
                  </AppText>
                  <AppText size={11.5} color={arenaLight.textMuted} numberOfLines={2}>
                    {earnedOnly
                      ? t('home.walletCompact.step2BodyEarned', { coin: coinName })
                      : t('home.walletCompact.step2BodyAny')}
                  </AppText>
                </View>
              </View>

              <View style={styles.stepDivider} />

              <View style={styles.stepRow}>
                <View style={[styles.stepNum, { backgroundColor: '#ECFDF5' }]}>
                  <AppText numeric weight="extrabold" size={10.5} color="#047857">3</AppText>
                </View>
                <View style={styles.stepText}>
                  <AppText weight="bold" size={12.5} color={obsidian.bg}>
                    {t('home.walletCompact.step3Title')}
                  </AppText>
                  <AppText size={11.5} color={arenaLight.textMuted} numberOfLines={2}>
                    {tierAPct > 0
                      ? t('home.walletCompact.step3BodyTier', { pct: tierAPct })
                      : t('home.walletCompact.step3BodySimple', { coin: coinName })}
                  </AppText>
                </View>
              </View>
            </View>
          )}
        </View>
      </View>
    </PetAnchor>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 13,
    gap: 11,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  balanceTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_TOUCH_TARGET - 4,
  },
  coinWell: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  balanceLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 5,
  },
  guideBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionsGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  actionCell: {
    flex: 1,
    minWidth: 0,
  },
  actionTile: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
  },
  topUpTile: {
    backgroundColor: palette.amber,
    borderColor: palette.amber,
  },
  redeemTile: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  referTile: {
    backgroundColor: '#F5F3FF',
    borderColor: '#DDD6FE',
    position: 'relative',
  },
  bonusCorner: {
    position: 'absolute',
    top: -7,
    right: -4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 7,
    backgroundColor: '#6D28D9',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  guideSection: {
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
    paddingTop: 8,
    gap: 8,
  },
  guideToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 28,
  },
  stepsList: {
    backgroundColor: '#FAF9F5',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 7,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  stepNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  stepText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  stepDivider: {
    height: 1,
    backgroundColor: '#ECE9E0',
    marginLeft: 29,
  },
});
