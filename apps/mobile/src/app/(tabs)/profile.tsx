import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton } from '../../pet/PetProvider';
import { Ionicons } from '@expo/vector-icons';
import type { ExamDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Avatar, Card, Screen } from '../../components/ui';
import { Alert } from '../../lib/alert';
import { api, ApiError } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';

function Row({ icon, label, right, onPress, danger, accessibilityLabel }: { icon: keyof typeof Ionicons.glyphMap; label: string; right?: React.ReactNode; onPress?: () => void; danger?: boolean; accessibilityLabel?: string }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#F6F7F9' }]} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}>
      <View style={[styles.rowIcon, danger && { backgroundColor: '#FEF2F2' }]}>
        <Ionicons name={icon} size={18} color={danger ? palette.red : palette.ink} />
      </View>
      <AppText weight="semibold" size={15} color={danger ? palette.red : undefined} style={{ flex: 1, minWidth: 0 }}>{label}</AppText>
      {right ?? <Ionicons name="chevron-forward" size={18} color="#6B7280" />}
    </Pressable>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 28 }}>
      <AppText variant="section" style={{ marginBottom: 12, marginLeft: 4 }}>{title}</AppText>
      <Card style={{ paddingVertical: 4 }}>{children}</Card>
    </View>
  );
}

export default function Profile() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { user, language, setLanguage, logout, config } = useSession();
  const exams = useQuery({ queryKey: ['catalog-exams'], queryFn: () => api<ExamDto[]>('/v1/catalog/exams', { auth: false }) });
  const analytics = useQuery({ queryKey: ['analytics'], queryFn: () => api<{ testsTaken: number }>('/v1/me/analytics') });
  if (!user) return null;
  const mine = exams.data?.filter((e) => user.examIds.includes(e.id)) ?? [];

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <View style={styles.hero}>
          <Avatar name={user.displayName} size={72} ring={0} />
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <AppText weight="extrabold" size={20} color="#FFFFFF" accessibilityRole="header">{user.displayName}</AppText>
            <AppText size={13} color="rgba(255,255,255,0.7)">
              {user.audience === 'SCHOOL' ? t('profile.audienceSchool', { n: user.classLevel }) : t('profile.audienceExam')}
            </AppText>
            <AppText size={12} color="rgba(255,255,255,0.7)" numberOfLines={1}>{user.email}</AppText>
          </View>
        </View>

        <PetAnchor id="profile.overview" style={styles.stats}>
          {[
            { k: t('profile.streak'), v: String(user.streakDays), icon: 'flame' as const },
            { k: 'XP', v: String(user.xp), icon: 'flash' as const },
            { k: t('analysis.testsTaken'), v: String(analytics.data?.testsTaken ?? '—'), icon: 'document-text' as const },
          ].map((s) => (
            <Card key={s.k} style={styles.stat}>
              <Ionicons name={s.icon} size={18} color={palette.amber} />
              <AppText variant="metric">{s.v}</AppText>
              <AppText size={11} muted style={styles.statLabel}>{s.k}</AppText>
            </Card>
          ))}
        </PetAnchor>
        <View style={{ marginTop: 8 }}><PetHelpButton /></View>

        {mine.length > 0 && (
          <View style={{ marginTop: 28 }}>
            <AppText weight="bold" size={13} muted style={{ marginBottom: 10 }}>{t('profile.targetExams')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {mine.map((e) => (
                <View key={e.id} style={[styles.examTag, { backgroundColor: e.color + '1A' }]}>
                  <AppText weight="bold" size={12} color={e.color}>{L(e.nameEn, e.nameHi)}</AppText>
                </View>
              ))}
            </View>
          </View>
        )}

        <PetAnchor id="profile.analytics"><Group title={t('profile.sectionProgress')}>
          <Row icon="analytics-outline" label={t('analysis.title')} onPress={() => router.push('/analysis')} />
          {config?.['wallet.settings']?.enabled && (
            <PetAnchor id="profile.wallet">
              <Row icon="wallet-outline" label={t('wallet.title')} onPress={() => router.push('/wallet')} />
            </PetAnchor>
          )}
          {config?.['wallet.settings']?.enabled && config?.['wallet.settings']?.automaticCoinGrantsEnabled && config?.['referral.settings']?.enabled && (
            <PetAnchor id="profile.referral">
              <Row icon="people-outline" label={t('wallet.referralTitle')} onPress={() => router.push('/wallet/referral' as never)} />
            </PetAnchor>
          )}
          <Row icon="receipt-outline" label={t('orders.title')} onPress={() => router.push('/orders')} />
        </Group></PetAnchor>

        <Group title={t('profile.sectionSettings')}>
          <PetAnchor id="profile.language">
            <Row
              icon="language"
              label={t('profile.language')}
              accessibilityLabel={`${t('profile.language')}: ${language === 'EN' ? 'English' : 'हिन्दी'}`}
              onPress={() => {
                const next = language === 'EN' ? 'HI' : 'EN';
                void setLanguage(next).catch((e) => Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('common.error')));
              }}
              right={
                <View style={styles.langSwitch}>
                  {(['EN', 'HI'] as const).map((l) => (
                    <View key={l} style={[styles.langOpt, language === l && styles.langOn]}>
                      <AppText weight="bold" size={12} color={language === l ? palette.ink : '#6B7280'}>{l === 'EN' ? 'EN' : 'हि'}</AppText>
                    </View>
                  ))}
                </View>
              }
            />
          </PetAnchor>
          <Row icon="notifications-outline" label={t('push.settings')} onPress={() => router.push('/notification-settings')} />
          <Row icon="settings-outline" label={t('profile.settings')} onPress={() => router.push('/settings')} />
          <Row icon="shield-checkmark-outline" label={t('profile.privacy')} onPress={() => router.push('/privacy')} />
        </Group>

        <PetAnchor id="profile.help">
          <Group title={t('profile.sectionHelp')}>
            <Row icon="help-circle-outline" label={t('profile.help')} onPress={() => router.push('/support')} />
          </Group>
        </PetAnchor>

        <Card style={{ marginTop: 16, paddingVertical: 4 }}>
          <Row icon="log-out-outline" label={t('profile.logout')} onPress={logout} danger right={<View />} />
        </Card>
        <AppText size={11} muted style={{ textAlign: 'center', marginTop: 20 }}>{t('profile.version', { v: Constants.expoConfig?.version })}</AppText>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20, borderRadius: radius.lg, backgroundColor: '#0B1530' },
  stats: { flexDirection: 'row', gap: 12, marginTop: 16 },
  stat: { flex: 1, alignItems: 'center', gap: 2, minWidth: 0, paddingHorizontal: 8, paddingVertical: 14 },
  statLabel: { textAlign: 'center' },
  examTag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 10 },
  rowIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#F6F7F9', alignItems: 'center', justifyContent: 'center' },
  langSwitch: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 10, padding: 3 },
  langOpt: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  langOn: { backgroundColor: palette.amber },
});
