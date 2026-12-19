import { Ionicons } from '@expo/vector-icons';
import type { CompeteBootstrapDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton } from '../../pet/PetProvider';
import { useSession } from '../../lib/session';
import { obsidian, palette, radius } from '../../theme/tokens';
import { CoinIcon, fmtCoins } from '../Wallet';
import { AppText, MIN_TOUCH_TARGET, arena } from '../ui';

interface CompeteHeaderProps {
  bootstrap?: CompeteBootstrapDto;
  onOpenStats: () => void;
  compactWidth: boolean;
}

export function CompeteHeader({ bootstrap, onOpenStats, compactWidth }: CompeteHeaderProps) {
  const { t } = useTranslation();
  const { config } = useSession();

  const walletCfg = config?.['wallet.settings'];
  const ageCfg = config?.['policy.age'];
  const hubCfg = config?.['compete.hub'];
  const profile = bootstrap?.profile;
  const wallet = bootstrap?.wallet;
  const elig = bootstrap?.eligibility;

  const canTopUp = Boolean(
    walletCfg?.enabled &&
      walletCfg?.topUpEnabled &&
      (!elig?.isMinor || walletCfg?.minorTopUpAllowed || !ageCfg?.ageVerificationEnabled),
  );

  const ratingVal = Number.isFinite(profile?.rating) ? profile!.rating : 1200;
  const divisionName = profile?.tier?.name || 'Bronze';
  const rawTierColor = profile?.tier?.color || palette.amber;
  const divisionColor = rawTierColor.toLowerCase() === '#b45309' ? '#FDBA74' : rawTierColor;
  const streakVal = Number.isFinite(profile?.streak) ? profile!.streak : 0;

  return (
    <View style={styles.wrap}>
      <View style={styles.topRow}>
        <PetAnchor id="arena.overview" route="/arena" label={t('compete.title')} style={styles.title}>
          <AppText
            variant="page"
            size={compactWidth ? 22 : 26}
            theme={arena}
            accessibilityRole="header"
            numberOfLines={1}
            style={{
              letterSpacing: 0.3,
              ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
            }}
          >
            {t('compete.title')}
          </AppText>
        </PetAnchor>

        <View style={styles.actionsRow}>
          {hubCfg?.cosmeticsEnabled !== false && walletCfg?.enabled !== false && (
            <PetAnchor id="compete.wallet" route="/arena" label={t('common.coins')}>
              <View style={styles.walletGroup}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open Wallet"
                  onPress={() => router.push('/wallet')}
                  style={({ pressed }) => [styles.coinBtn, pressed && { opacity: 0.78 }]}
                >
                  <CoinIcon size={16} />
                  <AppText numeric weight="extrabold" size={13} color="#FFFFFF" numberOfLines={1}>
                    {wallet?.available && typeof wallet.totalCoins === 'number'
                      ? fmtCoins(wallet.totalCoins)
                      : '—'}
                  </AppText>
                </Pressable>
                {canTopUp && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('compete.topUp')}
                    onPress={() => router.push('/wallet/topup?returnTo=/arena')}
                    style={({ pressed }) => [styles.topUpBtn, pressed && { opacity: 0.78 }]}
                  >
                    <Ionicons name="add" size={16} color={palette.ink} />
                  </Pressable>
                )}
              </View>
            </PetAnchor>
          )}
          <PetHelpButton dark label={!compactWidth} />
        </View>
      </View>

      <View style={styles.metaRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${divisionName} ${ratingVal} rating details`}
          onPress={onOpenStats}
          style={({ pressed }) => [styles.ratingPill, pressed && { opacity: 0.8 }]}
        >
          <View style={[styles.tierDot, { backgroundColor: divisionColor }]} />
          <AppText weight="bold" size={12} color="#FFFFFF">
            {divisionName}
          </AppText>
          <View style={styles.dotSep} />
          <AppText numeric weight="extrabold" size={13} color={palette.amber}>
            {ratingVal}
          </AppText>
          {profile?.isProvisional && (
            <View style={styles.provTag}>
              <AppText weight="bold" size={11} color="rgba(255,255,255,0.82)">
                {t('compete.provisionalBadge')}
              </AppText>
            </View>
          )}
          <Ionicons name="chevron-forward" size={14} color="rgba(255,255,255,0.55)" />
        </Pressable>

        {streakVal > 0 && (
          <PetAnchor id="compete.streak" route="/arena">
            <View style={styles.streakPill}>
              <Ionicons name="flame-outline" size={14} color="#F5B841" />
              <AppText numeric weight="bold" size={12} color={obsidian.text}>
                {t('compete.streakCount', { n: streakVal })}
              </AppText>
            </View>
          </PetAnchor>
        )}

        {bootstrap?.eligibility?.stakeDuelAllowed === false && bootstrap?.eligibility?.jurisdictionCode ? (
          <View style={styles.geoPill}>
            <Ionicons name="shield-checkmark-outline" size={12} color="rgba(255,255,255,0.65)" />
            <AppText size={11} color="rgba(255,255,255,0.65)">
              {bootstrap.eligibility.jurisdictionCode}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: 2, paddingBottom: 4, gap: 8 },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { flex: 1, flexBasis: 136, minWidth: 0 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  walletGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  coinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 10,
    minHeight: MIN_TOUCH_TARGET - 4,
    justifyContent: 'center',
  },
  topUpBtn: {
    width: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET - 4,
    backgroundColor: '#FAF9F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
  },
  tierDot: { width: 8, height: 8, borderRadius: 4 },
  dotSep: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.28)' },
  provTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  geoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
});
