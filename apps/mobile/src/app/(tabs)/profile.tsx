import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetAvailable, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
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
import { arenaLight, obsidian, palette, radius } from '../../theme/tokens';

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
  const petAvailable = usePetAvailable();
  usePetPage({ route: '/profile', pageKey: 'profile', scrollKey: 'profile' });
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('profile', 0);
  const exams = useQuery({ queryKey: ['catalog-exams'], queryFn: () => api<ExamDto[]>('/v1/catalog/exams', { auth: false }) });
  const analytics = useQuery({ queryKey: ['analytics'], queryFn: () => api<{ testsTaken: number }>('/v1/me/analytics') });
  if (!user) return null;
  const mine = exams.data?.filter((e) => user.examIds.includes(e.id)) ?? [];

  return (
    <Screen>
      <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <PetAnchor id="profile.hero" route="/profile" label={user.displayName}>
          <View style={styles.hero}>
            <Avatar name={user.displayName} size={64} ring={0} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <AppText weight="extrabold" size={20} color="#FFFFFF" numberOfLines={1} accessibilityRole="header">{user.displayName}</AppText>
              <AppText size={13} color="rgba(255,255,255,0.7)" numberOfLines={1}>
                {user.audience === 'SCHOOL' ? t('profile.audienceSchool', { n: user.classLevel }) : t('profile.audienceExam')}
              </AppText>
              <AppText size={12} color="rgba(255,255,255,0.7)" numberOfLines={1}>{user.email}</AppText>
            </View>
            {petAvailable && (
              <PetAnchor id="profile.overview" route="/profile" label={t('pet.pageGuideButton')} style={{ alignSelf: 'flex-start' }}>
                <PetHelpButton dark />
              </PetAnchor>
            )}
          </View>
        </PetAnchor>

        <View style={styles.stats}>
          {[
            { k: t('profile.streak'), v: String(user.streakDays), icon: 'flame-outline' as const, tone: '#D97706' },
            { k: 'XP', v: String(user.xp), icon: 'flash-outline' as const, tone: '#2563EB' },
            { k: t('analysis.testsTaken'), v: String(analytics.data?.testsTaken ?? '—'), icon: 'document-text-outline' as const, tone: '#047857' },
          ].map((s) => (
            <Card key={s.k} style={styles.stat}>
              <View style={[styles.statIconWell, { backgroundColor: s.tone + '14', borderColor: s.tone + '32' }]}>
                <Ionicons name={s.icon} size={18} color={s.tone} />
              </View>
              <AppText variant="metric">{s.v}</AppText>
              <AppText size={11} muted style={styles.statLabel}>{s.k}</AppText>
            </Card>
          ))}
        </View>

        {mine.length > 0 && (
          <PetAnchor id="profile.exams" route="/profile" label={t('profile.targetExams')} style={{ marginTop: 28 }}>
            <AppText weight="bold" size={13} muted style={{ marginBottom: 10 }}>{t('profile.targetExams')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {mine.map((e) => (
                <View key={e.id} style={[styles.examTag, { backgroundColor: e.color + '1A' }]}>
                  <AppText weight="bold" size={12} color={e.color}>{L(e.nameEn, e.nameHi)}</AppText>
                </View>
              ))}
            </View>
          </PetAnchor>
        )}

        <Group title={t('profile.sectionProgress')}>
          <PetAnchor id="profile.analytics" route="/profile" label={t('analysis.title')}>
            <Row icon="analytics-outline" label={t('analysis.title')} onPress={() => router.push('/analysis')} />
          </PetAnchor>
          {config?.['wallet.settings']?.enabled && (
            <PetAnchor id="profile.wallet" route="/profile" label={t('wallet.title')} funnel="topup">
              <Row icon="wallet-outline" label={t('wallet.title')} onPress={() => router.push('/wallet')} />
            </PetAnchor>
          )}
          {config?.['wallet.settings']?.enabled && config?.['wallet.settings']?.automaticCoinGrantsEnabled && config?.['referral.settings']?.enabled && (
            <PetAnchor id="profile.referral" route="/profile" label={t('wallet.referralTitle')} funnel="referral">
              <Row icon="people-outline" label={t('wallet.referralTitle')} onPress={() => router.push('/wallet/referral' as never)} />
            </PetAnchor>
          )}
          <PetAnchor id="profile.orders" route="/profile" label={t('orders.title')}>
            <Row icon="receipt-outline" label={t('orders.title')} onPress={() => router.push('/orders')} />
          </PetAnchor>
        </Group>

        <Group title={t('profile.sectionSettings')}>
          <PetAnchor id="profile.language" route="/profile" label={t('profile.language')}>
            <Row
              icon="language-outline"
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
          <PetAnchor id="profile.notifications" route="/profile" label={t('push.settings')}>
            <Row icon="notifications-outline" label={t('push.settings')} onPress={() => router.push('/notification-settings')} />
          </PetAnchor>
          <PetAnchor id="profile.settings" route="/profile" label={t('profile.settings')}>
            <Row icon="settings-outline" label={t('profile.settings')} onPress={() => router.push('/settings')} />
          </PetAnchor>
          <PetAnchor id="profile.privacy" route="/profile" label={t('profile.privacy')}>
            <Row icon="shield-checkmark-outline" label={t('profile.privacy')} onPress={() => router.push('/privacy')} />
          </PetAnchor>
        </Group>

        <Group title={t('profile.sectionHelp')}>
          <PetAnchor id="profile.help" route="/profile" label={t('profile.help')}>
            <Row icon="help-circle-outline" label={t('profile.help')} onPress={() => router.push('/support')} />
          </PetAnchor>
        </Group>

        <Card style={{ marginTop: 16, paddingVertical: 4 }}>
          <PetAnchor id="profile.logout" route="/profile" label={t('profile.logout')}>
            <Row icon="log-out-outline" label={t('profile.logout')} onPress={logout} danger right={<View />} />
          </PetAnchor>
        </Card>
        <AppText size={11} muted style={{ textAlign: 'center', marginTop: 20 }}>{t('profile.version', { v: Constants.expoConfig?.version })}</AppText>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20, borderRadius: radius.lg, backgroundColor: obsidian.bg },
  stats: { flexDirection: 'row', gap: 12, marginTop: 16 },
  stat: { flex: 1, alignItems: 'center', gap: 4, minWidth: 0, paddingHorizontal: 8, paddingVertical: 14 },
  statIconWell: { width: 34, height: 34, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  statLabel: { textAlign: 'center' },
  examTag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 10 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: arenaLight.surfaceAlt, borderWidth: 1, borderColor: arenaLight.border, alignItems: 'center', justifyContent: 'center' },
  langSwitch: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 10, padding: 3 },
  langOpt: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  langOn: { backgroundColor: palette.amber },
});
