import { Ionicons } from '@expo/vector-icons';
import { coinsToPaise, formatRupees, type CompeteBootstrapDto, type ExamDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { CoinIcon } from '../../components/CoinIcon';
import { ProgressBar } from '../../components/home/ProgressBar';
import { AppText, Avatar, Screen } from '../../components/ui';
import { fmtCoins, useCoinName, useWallet } from '../../components/Wallet';
import { Alert } from '../../lib/alert';
import { api, ApiError } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { resolveTierInk, resolveUserLevel, resolveUserTier } from '../../lib/progression';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetAvailable, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { arenaLight, obsidian, palette, radius, semanticColor } from '../../theme/tokens';

function Row({
  icon,
  label,
  right,
  onPress,
  danger,
  last,
  accessibilityLabel,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  right?: React.ReactNode;
  onPress?: () => void;
  danger?: boolean;
  last?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !last && styles.rowDivider,
        pressed && { backgroundColor: '#FAF9F5' },
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
    >
      <View style={[styles.rowIcon, danger && styles.rowIconDanger]}>
        <Ionicons name={icon} size={18} color={danger ? semanticColor.dangerText : obsidian.bg} />
      </View>
      <AppText weight="semibold" size={14.5} color={danger ? semanticColor.dangerText : arenaLight.text} style={{ flex: 1, minWidth: 0 }}>
        {label}
      </AppText>
      {right ?? <Ionicons name="chevron-forward" size={17} color="#94A3B8" />}
    </Pressable>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.groupWrap}>
      <AppText weight="bold" size={12} color={arenaLight.textFaint} style={styles.groupTitle}>
        {title.toUpperCase()}
      </AppText>
      <View style={styles.groupCard}>{children}</View>
    </View>
  );
}

export default function Profile() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { user, language, setLanguage, logout, config } = useSession();
  const petAvailable = usePetAvailable();
  const coinName = useCoinName();
  const walletQ = useWallet();
  usePetPage({ route: '/profile', pageKey: 'profile', scrollKey: 'profile' });
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('profile', 0);
  const exams = useQuery({
    queryKey: ['catalog-exams'],
    queryFn: () => api<ExamDto[]>('/v1/catalog/exams', { auth: false }),
  });
  const analytics = useQuery({
    queryKey: ['analytics'],
    queryFn: () => api<{ testsTaken: number }>('/v1/me/analytics'),
  });
  const duelsEnabled = config?.['features.flags']?.duels !== false;
  const competeQ = useQuery({
    queryKey: ['compete-bootstrap'],
    queryFn: () => api<CompeteBootstrapDto>('/v1/compete/bootstrap'),
    enabled: Boolean(user && duelsEnabled),
  });
  const { width } = useWindowDimensions();
  const isWide = width >= 760;

  if (!user) return null;

  const mine = exams.data?.filter((e) => user.examIds.includes(e.id)) ?? [];
  const levelProg = resolveUserLevel(user.xp, config);
  const levelTitle = language === 'HI' ? levelProg.titleHi : levelProg.titleEn;
  const competeProfile = competeQ.data?.profile;
  const rankTier = resolveUserTier(competeProfile?.rating, config, competeProfile?.rank ?? null);
  const rankLabel = language === 'HI' ? rankTier.displayLabelHi : rankTier.displayLabel;
  const rankColor = resolveTierInk(competeProfile?.tier?.color || rankTier.color, false);

  const walletCfg = config?.['wallet.settings'];
  const refCfg = config?.['referral.settings'];
  const walletEnabled = Boolean(walletCfg?.enabled);
  const showTopUp = Boolean(walletEnabled && walletCfg?.topUpEnabled && (!user.isMinor || walletCfg?.minorTopUpAllowed));
  const showRedeem = Boolean(walletEnabled && walletCfg?.redemptionsEnabled);
  const showRefer = Boolean(walletEnabled && refCfg?.enabled);
  const walletLoaded = Boolean(walletQ.data?.wallet);
  const availableCoins = walletQ.data?.wallet.available ?? 0;
  const worthStr = formatRupees(coinsToPaise(availableCoins, walletCfg?.coinValuePaise ?? 10));

  return (
    <Screen style={{ backgroundColor: arenaLight.bg }}>
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.inner}>
          {/* Obsidian Identity & Career Level Hero */}
          <PetAnchor id="profile.hero" route="/profile" label={user.displayName}>
            <View style={styles.hero}>
              <View style={styles.heroTop}>
                <Avatar name={user.displayName} size={62} ring={0} />
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <AppText weight="extrabold" size={21} color="#FFFFFF" numberOfLines={1} accessibilityRole="header">
                    {user.displayName}
                  </AppText>
                  <AppText size={12.5} color="rgba(255,255,255,0.74)" numberOfLines={1}>
                    {user.audience === 'SCHOOL'
                      ? t('profile.audienceSchool', { n: user.classLevel })
                      : t('profile.audienceExam')}
                  </AppText>
                  {user.email ? (
                    <AppText size={12} color="rgba(255,255,255,0.62)" numberOfLines={1}>
                      {user.email}
                    </AppText>
                  ) : null}
                </View>
                {petAvailable && (
                  <PetAnchor id="profile.overview" route="/profile" label={t('pet.pageGuideButton')}>
                    <PetHelpButton dark />
                  </PetAnchor>
                )}
              </View>

              <View style={styles.heroLevelBand}>
                <View style={styles.heroLevelRow}>
                  <View style={styles.heroLevelPill}>
                    <View style={[styles.levelDot, { backgroundColor: levelProg.badgeColor }]} />
                    <AppText numeric weight="extrabold" size={12.5} color="#FFFFFF">
                      {t('home.hero.levelPrefix', { level: levelProg.level })} · {levelTitle}
                    </AppText>
                  </View>
                  <AppText numeric size={12} color="rgba(255,255,255,0.82)">
                    {t('home.hero.xpProgress', { current: levelProg.xpIntoLevel, total: levelProg.xpForNext })}
                  </AppText>
                </View>
                <ProgressBar
                  progressPct={levelProg.progressPct}
                  fillColor={palette.amber}
                  trackColor="rgba(255,255,255,0.14)"
                  height={6}
                  accessibilityLabel={t('profile.careerLevel')}
                />
                <AppText numeric size={11.5} color="rgba(255,255,255,0.7)">
                  {t('home.hero.xpRemaining', { xp: levelProg.xpRemaining, next: levelProg.level + 1 })}
                </AppText>
              </View>
            </View>
          </PetAnchor>

          {/* Flat Hairline-Divided Stats Band (No nested heavy borders) */}
          <View style={styles.statsCard}>
            <View style={styles.statItem}>
              <Ionicons name="flame" size={17} color="#D97706" />
              <AppText numeric weight="extrabold" size={18} color={obsidian.bg}>
                {user.streakDays}d
              </AppText>
              <AppText size={11} color={arenaLight.textMuted} numberOfLines={1}>
                {t('profile.streak')}
              </AppText>
            </View>
            <View style={styles.statHairline} />
            <Pressable
              onPress={() => router.push('/analysis')}
              style={styles.statItem}
              accessibilityRole="button"
            >
              <Ionicons name="document-text-outline" size={17} color="#047857" />
              <AppText numeric weight="extrabold" size={18} color={obsidian.bg}>
                {analytics.data?.testsTaken ?? '—'}
              </AppText>
              <AppText size={11} color={arenaLight.textMuted} numberOfLines={1}>
                {t('analysis.testsTaken')}
              </AppText>
            </Pressable>
            {duelsEnabled && (
              <>
                <View style={styles.statHairline} />
                <Pressable
                  onPress={() => router.push('/arena')}
                  style={styles.statItem}
                  accessibilityRole="button"
                >
                  <Ionicons name="shield-checkmark-outline" size={17} color={rankColor} />
                  <AppText numeric weight="extrabold" size={15} color={obsidian.bg} numberOfLines={1}>
                    {rankLabel}
                  </AppText>
                  <AppText numeric size={11} color={rankColor} weight="bold" numberOfLines={1}>
                    {competeProfile?.rank ? `#${competeProfile.rank} · ` : ''}{rankTier.rating} RP
                  </AppText>
                </Pressable>
              </>
            )}
          </View>

          {/* Wallet, Redeem & Refer Quick Hub */}
          {walletEnabled && (
            <PetAnchor id="profile.wallet" route="/profile" label={t('profile.walletTitle')} funnel="topup">
              <View style={styles.walletCard}>
                <Pressable
                  onPress={() => router.push('/wallet')}
                  style={styles.walletTop}
                  accessibilityRole="button"
                >
                  <View style={styles.coinWell}>
                    <CoinIcon size={22} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <AppText weight="extrabold" size={16} color={obsidian.bg}>
                      {walletLoaded ? `${fmtCoins(availableCoins)} ${coinName}` : walletQ.isError ? t('common.error') : '—'}
                    </AppText>
                    <AppText size={12} color={arenaLight.textMuted} numberOfLines={1}>
                      {walletLoaded && availableCoins > 0 ? `≈ ${worthStr} · ${t('profile.walletTitle')}` : t('profile.walletTitle')}
                    </AppText>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color="#94A3B8" />
                </Pressable>

                {(showTopUp || showRedeem || showRefer) && (
                  <View style={styles.walletBtns}>
                    {showTopUp && (
                      <Pressable
                        onPress={() => router.push('/wallet/topup')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.wBtn, styles.wBtnPrimary, pressed && { opacity: 0.88 }]}
                      >
                        <Ionicons name="add-circle" size={15} color={obsidian.bg} />
                        <AppText weight="extrabold" size={12.5} color={obsidian.bg}>
                          {t('profile.topUpShort')}
                        </AppText>
                      </Pressable>
                    )}
                    {showRedeem && (
                      <Pressable
                        onPress={() => router.push('/wallet/rewards')}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.wBtn, styles.wBtnEmerald, pressed && { opacity: 0.88 }]}
                      >
                        <Ionicons name="gift-outline" size={14} color="#047857" />
                        <AppText weight="bold" size={12.5} color="#065F46">
                          {t('profile.redeemShort')}
                        </AppText>
                      </Pressable>
                    )}
                    {showRefer && (
                      <Pressable
                        onPress={() => router.push('/wallet/referral' as never)}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.wBtn, styles.wBtnViolet, pressed && { opacity: 0.88 }]}
                      >
                        <Ionicons name="people-outline" size={14} color="#92400E" />
                        <AppText weight="bold" size={12.5} color="#78350F">
                          {t('profile.referShort')}
                        </AppText>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            </PetAnchor>
          )}

          {/* Target Exams Chips */}
          {mine.length > 0 && (
            <PetAnchor id="profile.exams" route="/profile" label={t('profile.targetExams')}>
              <View style={styles.groupWrap}>
                <AppText weight="bold" size={12} color={arenaLight.textFaint} style={styles.groupTitle}>
                  {t('profile.targetExams').toUpperCase()}
                </AppText>
                <View style={styles.examsRow}>
                  {mine.map((e) => (
                    <Pressable
                      key={e.id}
                      onPress={() => router.push({ pathname: '/exams/[slug]', params: { slug: e.slug } } as never)}
                      style={[styles.examTag, { backgroundColor: '#FFFFFF', borderColor: arenaLight.border }]}
                      accessibilityRole="button"
                    >
                      <View style={[styles.examDot, { backgroundColor: e.color || palette.amber }]} />
                      <AppText weight="bold" size={12.5} color={obsidian.bg}>
                        {L(e.nameEn, e.nameHi)}
                      </AppText>
                      <Ionicons name="chevron-forward" size={13} color="#94A3B8" />
                    </Pressable>
                  ))}
                </View>
              </View>
            </PetAnchor>
          )}

          {/* Two-Column Balanced Groups on Desktop */}
          <View style={isWide ? styles.groupsGrid : styles.groupsStack}>
            <View style={isWide ? { flex: 1, minWidth: 0 } : undefined}>
              <Group title={t('profile.sectionProgress')}>
                <PetAnchor id="profile.analytics" route="/profile" label={t('analysis.title')}>
                  <Row icon="analytics-outline" label={t('analysis.title')} onPress={() => router.push('/analysis')} />
                </PetAnchor>
                <Row
                  icon="book-outline"
                  label={t('notebook.title')}
                  onPress={() => router.push('/mistakes')}
                />
                {showRefer && (
                  <PetAnchor id="profile.referral" route="/profile" label={t('wallet.referralTitle')} funnel="referral">
                    <Row
                      icon="people-outline"
                      label={t('wallet.referralTitle')}
                      onPress={() => router.push('/wallet/referral' as never)}
                    />
                  </PetAnchor>
                )}
                <PetAnchor id="profile.orders" route="/profile" label={t('orders.title')}>
                  <Row
                    icon="receipt-outline"
                    label={t('orders.title')}
                    onPress={() => router.push('/orders')}
                    last
                  />
                </PetAnchor>
              </Group>
            </View>

            <View style={isWide ? { flex: 1, minWidth: 0 } : undefined}>
              <Group title={t('profile.sectionSettings')}>
                <PetAnchor id="profile.language" route="/profile" label={t('profile.language')}>
                  <Row
                    icon="language-outline"
                    label={t('profile.language')}
                    accessibilityLabel={`${t('profile.language')}: ${language === 'EN' ? 'English' : 'हिन्दी'}`}
                    onPress={() => {
                      const next = language === 'EN' ? 'HI' : 'EN';
                      void setLanguage(next).catch((e) =>
                        Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('common.error')),
                      );
                    }}
                    right={
                      <View style={styles.langSwitch}>
                        {(['EN', 'HI'] as const).map((l) => (
                          <View key={l} style={[styles.langOpt, language === l && styles.langOn]}>
                            <AppText weight="bold" size={12} color={language === l ? obsidian.bg : '#6B7280'}>
                              {l === 'EN' ? 'EN' : 'हि'}
                            </AppText>
                          </View>
                        ))}
                      </View>
                    }
                  />
                </PetAnchor>
                <PetAnchor id="profile.notifications" route="/profile" label={t('push.settings')}>
                  <Row
                    icon="notifications-outline"
                    label={t('push.settings')}
                    onPress={() => router.push('/notification-settings')}
                  />
                </PetAnchor>
                <PetAnchor id="profile.settings" route="/profile" label={t('profile.settings')}>
                  <Row
                    icon="settings-outline"
                    label={t('profile.settings')}
                    onPress={() => router.push('/settings')}
                  />
                </PetAnchor>
                <PetAnchor id="profile.privacy" route="/profile" label={t('profile.privacy')}>
                  <Row
                    icon="shield-checkmark-outline"
                    label={t('profile.privacy')}
                    onPress={() => router.push('/privacy')}
                    last
                  />
                </PetAnchor>
              </Group>
            </View>
          </View>

          <Group title={t('profile.sectionHelp')}>
            <PetAnchor id="profile.help" route="/profile" label={t('profile.help')}>
              <Row icon="help-circle-outline" label={t('profile.help')} onPress={() => router.push('/support')} />
            </PetAnchor>
            <PetAnchor id="profile.logout" route="/profile" label={t('profile.logout')}>
              <Row
                icon="log-out-outline"
                label={t('profile.logout')}
                onPress={logout}
                danger
                last
                right={<View />}
              />
            </PetAnchor>
          </Group>

          <AppText size={11} muted style={{ textAlign: 'center', marginTop: 12 }}>
            {t('profile.version', { v: Constants.expoConfig?.version })}
          </AppText>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: 20,
    paddingBottom: 110,
  },
  inner: {
    width: '100%',
    maxWidth: 880,
    alignSelf: 'center',
    gap: 16,
  },
  hero: {
    padding: 18,
    borderRadius: radius.lg,
    backgroundColor: obsidian.bg,
    gap: 14,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroLevelBand: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
    gap: 6,
  },
  heroLevelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  heroLevelPill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  levelDot: { width: 8, height: 8, borderRadius: 4 },
  statsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    paddingVertical: 14,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 8,
    minWidth: 0,
  },
  statHairline: {
    width: 1,
    height: 40,
    backgroundColor: arenaLight.border,
  },
  walletCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    gap: 12,
  },
  walletTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  coinWell: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  walletBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  wBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 8,
  },
  wBtnPrimary: { backgroundColor: palette.amber, borderColor: palette.amber },
  wBtnEmerald: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  wBtnViolet: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  groupWrap: { gap: 8 },
  groupTitle: { marginLeft: 4, letterSpacing: 0.7 },
  groupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  groupsGrid: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  groupsStack: { gap: 16 },
  examsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  examTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  examDot: { width: 8, height: 8, borderRadius: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 10,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F2EFE8',
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowIconDanger: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  langSwitch: { flexDirection: 'row', backgroundColor: '#F3F1EC', borderRadius: 10, padding: 3 },
  langOpt: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  langOn: { backgroundColor: palette.amber },
});
