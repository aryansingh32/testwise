import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Header } from '../../components/Header';
import { AppText, Button, Card, Screen } from '../../components/ui';
import { useCoinName } from '../../components/Wallet';
import { useSession } from '../../lib/session';
import { palette } from '../../theme/tokens';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** Plain-language "what are coins and how do I use them" page, linked from Home, the wallet and the top-up screen. */
export default function CoinGuide() {
  const { t } = useTranslation();
  const { config } = useSession();
  const coin = useCoinName();
  const s = config?.['wallet.settings'];
  const earn = config?.['gamification.coins'];
  const steps: { icon: Icon; color: string; title: string; body: string; action?: { label: string; to: string } }[] = [
    { icon: 'help-circle', color: palette.blue, title: t('coinGuide.whatTitle', { coin }), body: t('coinGuide.whatBody', { coin }) },
    {
      icon: 'gift', color: palette.green, title: t('coinGuide.earnTitle'),
      body: [t('coinGuide.earnBody', { coin }), earn?.enabled ? t('coinGuide.earnDaily', { coin, max: Math.max(...earn.dailyRewards) }) : ''].filter(Boolean).join('\n'),
    },
    ...(s?.topUpEnabled ? [{ icon: 'add-circle' as const, color: palette.amber, title: t('coinGuide.buyTitle'), body: t('coinGuide.buyBody', { coin }), action: { label: t('wallet.topUp'), to: '/wallet/topup' } }] : []),
    { icon: 'trophy', color: palette.violet, title: t('coinGuide.useTitle'), body: t('coinGuide.useBody', { coin }) },
    ...(s?.redemptionsEnabled
      ? [{ icon: 'cash' as const, color: '#0EA5E9', title: t('coinGuide.withdrawTitle'), body: t(s.upiPayoutsEnabled ? 'coinGuide.withdrawBody' : 'coinGuide.withdrawNoUpi', { coin }), action: { label: t('wallet.rewards'), to: '/wallet/rewards' } }]
      : []),
  ];
  return (
    <Screen>
      <Header title={t('coinGuide.title', { coin })} fallback="/wallet" />
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 14, paddingBottom: 40, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        {steps.map((x, i) => (
          <Card key={x.title} style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.icon, { backgroundColor: x.color }]}><Ionicons name={x.icon} size={22} color="#FFFFFF" /></View>
              <View style={{ flex: 1 }}>
                <AppText size={11} weight="bold" muted>{t('coinGuide.step', { n: i + 1 })}</AppText>
                <AppText weight="extrabold" size={16}>{x.title}</AppText>
              </View>
            </View>
            <AppText size={14} style={{ lineHeight: 21 }}>{x.body}</AppText>
            {x.action && <Button title={x.action.label} variant="secondary" size="md" onPress={() => router.push(x.action!.to as never)} />}
          </Card>
        ))}
        <Card style={{ gap: 6, backgroundColor: '#FFFBEB' }}>
          <AppText weight="bold" size={14}>{t('coinGuide.safeTitle')}</AppText>
          <AppText size={13} muted style={{ lineHeight: 20 }}>{t('coinGuide.safeBody')}</AppText>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
