import { Ionicons } from '@expo/vector-icons';
import { coinsToPaise, formatRupees } from '@testwise/shared';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSession } from '../lib/session';
import { PetAnchor } from '../pet/anchors';
import { palette, radius, semanticColor } from '../theme/tokens';
import { MotionCue } from './Motion';
import { AppText } from './ui';
import { CoinIcon, fmtCoins, useCoinName, useWallet } from './Wallet';

interface WalletStripProps {
  edgePadding?: number;
  containerStyle?: StyleProp<ViewStyle>;
}

/**
 * Daylight Wallet summary panel: balance header, typographic breakdown, and integrated action strip.
 * Keeps Wallet, Top up, Redeem, and Refer & Earn in one surface without nested cards.
 */
export function WalletStrip({ edgePadding = 20, containerStyle }: WalletStripProps) {
  const { t } = useTranslation();
  const { config } = useSession();
  const coinName = useCoinName();
  const walletSettings = config?.['wallet.settings'];
  const walletEnabled = walletSettings?.enabled;
  const w = useWallet();
  const wallet = w.data?.wallet;
  const coinValuePaise = walletSettings?.coinValuePaise ?? 10;
  const topUpEnabled = walletSettings?.topUpEnabled;
  const redemptionsEnabled = walletSettings?.redemptionsEnabled;
  const referralSettings = config?.['referral.settings'];
  const referralEnabled = referralSettings?.enabled;
  const referralBonus = referralSettings?.referrerSignupBonusCoins ?? 0;
  const showReferralBonus = !!walletSettings?.automaticCoinGrantsEnabled && referralBonus > 0;

  if (!walletEnabled || !wallet) return null;

  const worth = formatRupees(coinsToPaise(wallet.available, coinValuePaise));
  const canRedeem = !!redemptionsEnabled && wallet.withdrawable > 0;

  const actions: { key: string; node: ReactNode }[] = [];
  if (topUpEnabled) {
    actions.push({
      key: 'topup',
      node: (
        <PetAnchor id="home.topup" route="/home" label={t('wallet.topUp')} funnel="topup" style={styles.footerAnchor}>
          <FooterAction
            icon="add-circle-outline"
            label={t('wallet.topUp')}
            onPress={() => router.push('/wallet/topup')}
          />
        </PetAnchor>
      ),
    });
  }
  if (redemptionsEnabled) {
    actions.push({
      key: 'redeem',
      node: (
        <PetAnchor id="home.rewards_link" route="/home" label={t('wallet.rewards')} style={styles.footerAnchor}>
          <FooterAction
            icon="gift-outline"
            label={t('wallet.rewards')}
            tag={canRedeem ? t('wallet.ready') : undefined}
            tagTone="success"
            onPress={() => router.push('/wallet/rewards')}
          />
        </PetAnchor>
      ),
    });
  }
  if (referralEnabled) {
    actions.push({
      key: 'referral',
      node: (
        <PetAnchor id="home.referral" route="/home" label={t('referral.title')} funnel="referral" style={styles.footerAnchor}>
          <FooterAction
            icon="people-outline"
            label={t('referral.title')}
            tag={showReferralBonus ? `+${fmtCoins(referralBonus)}` : undefined}
            tagTone="amber"
            onPress={() => router.push('/wallet/referral')}
          />
        </PetAnchor>
      ),
    });
  }

  return (
    <PetAnchor id="home.wallet_strip" route="/home" style={containerStyle}>
      <View style={{ paddingHorizontal: edgePadding }}>
        <View style={styles.panel}>
          {/* Warm daylight header band */}
          <View style={styles.headerBand}>
            <View style={styles.balanceCol}>
              <AppText weight="semibold" size={12} color="#64748B">
                {t('wallet.available', { coin: coinName })}
              </AppText>
              <View style={styles.balanceRow}>
                <CoinIcon size={22} />
                <MotionCue trigger={wallet.available} distance={3}>
                  <AppText numeric weight="extrabold" size={24} color={palette.ink}>
                    {fmtCoins(wallet.available)}
                  </AppText>
                </MotionCue>
                <AppText numeric weight="semibold" size={12} color="#64748B">
                  {t('coinTools.worth', { amount: worth })}
                </AppText>
              </View>
            </View>
            <View style={styles.walletBtnWrap}>
              <PetAnchor id="home.wallet" route="/home" label={t('wallet.title')} funnel="topup">
                <Pressable
                  onPress={() => router.push('/wallet')}
                  style={({ pressed }) => [styles.walletPill, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('wallet.title')}. ${t('wallet.viewDetails')}`}
                >
                  <AppText weight="bold" size={13} color={palette.ink}>
                    {t('wallet.title')}
                  </AppText>
                  <Ionicons name="chevron-forward" size={14} color={palette.ink} />
                </Pressable>
              </PetAnchor>
            </View>
          </View>

          {/* Hairline-divided typographic breakdown */}
          <View style={styles.splitRow}>
            <SplitColumn label={t('wallet.purchased')} value={wallet.purchased} />
            <View style={styles.verticalHairline} />
            <SplitColumn label={t('wallet.earned')} value={wallet.earned} />
            <View style={styles.verticalHairline} />
            <SplitColumn label={t('wallet.onHold')} value={wallet.held} />
          </View>

          {/* Integrated action dock: every column locks a centered 36x36 medallion & shared label baseline */}
          {actions.length > 0 && (
            <View style={styles.footerRow}>
              {actions.map((action, index) => (
                <View key={action.key} style={styles.footerCellGroup}>
                  {index > 0 && <View style={styles.footerDivider} />}
                  {action.node}
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
    </PetAnchor>
  );
}

function SplitColumn({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.splitCol}>
      <AppText size={11} weight="medium" color="#64748B" numberOfLines={1}>
        {label}
      </AppText>
      <AppText numeric weight="extrabold" size={15} color={palette.ink}>
        {fmtCoins(value)}
      </AppText>
    </View>
  );
}

interface FooterActionProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  tag?: string;
  tagTone?: 'success' | 'amber';
  onPress: () => void;
}

function FooterAction({ icon, label, tag, tagTone = 'amber', onPress }: FooterActionProps) {
  const webAction = Platform.OS === 'web' ? { dataSet: { walletAction: 'true' } } : {};
  const webWell = Platform.OS === 'web' ? { dataSet: { actionWell: 'true' } } : {};
  return (
    <Pressable
      {...webAction}
      onPress={onPress}
      style={({ pressed }) => [styles.footerAction, pressed && styles.footerActionPressed]}
      accessibilityRole="button"
      accessibilityLabel={tag ? `${label}, ${tag}` : label}
    >
      <View {...webWell} style={styles.footerIconWell}>
        <Ionicons name={icon} size={18} color={semanticColor.actionText} />
      </View>
      <AppText weight="bold" size={12} color={palette.ink} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.footerLabel}>
        {label}
      </AppText>
      {tag && (
        <View style={[styles.footerTag, tagTone === 'success' ? styles.footerTagSuccess : styles.footerTagAmber]}>
          <AppText
            numeric
            weight="extrabold"
            size={10}
            color={tagTone === 'success' ? semanticColor.successText : semanticColor.actionText}
            numberOfLines={1}
          >
            {tag}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
  },
  headerBand: {
    backgroundColor: '#FFFDF8',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3EFE6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  balanceCol: { flex: 1, minWidth: 0 },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  walletBtnWrap: { flexShrink: 0 },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: palette.amber,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: '#FFFFFF',
  },
  splitCol: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 2,
  },
  verticalHairline: {
    width: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 10,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  footerCellGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  footerDivider: {
    width: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 10,
  },
  footerAnchor: {
    flex: 1,
    minWidth: 0,
  },
  footerAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 78,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 5,
    paddingTop: 11,
    paddingBottom: 11,
    paddingHorizontal: 6,
  },
  footerActionPressed: {
    backgroundColor: '#F8FAFC',
  },
  footerIconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerTag: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: radius.pill,
  },
  footerTagSuccess: {
    backgroundColor: '#ECFDF5',
  },
  footerTagAmber: {
    backgroundColor: '#FEF3C7',
  },
  footerLabel: {
    textAlign: 'center',
  },
});
