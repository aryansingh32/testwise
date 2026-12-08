import { Ionicons } from '@expo/vector-icons';
import type { ExamDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glow, Reveal, Sparkle, useReducedMotion } from '../components/Depth';
import { PetAnchor } from '../pet/anchors';
import { PetHelpButton, usePetPage } from '../pet/PetProvider';
import { usePetScrollContainer } from '../pet/scroll';
import { AppText, Button, ErrorState, Input, Loading, Screen, arena } from '../components/ui';
import { CoinIcon } from '../components/Wallet';
import { Alert } from '../lib/alert';
import { api, ApiError } from '../lib/api';
import { useLocalized } from '../lib/format';
import { storage } from '../lib/storage';
import { useSession } from '../lib/session';
import { palette, radius } from '../theme/tokens';

type Step = 'language' | 'audience' | 'details';
const STEPS: Step[] = ['audience', 'details'];
const BOARDS = ['CBSE', 'ICSE', 'State Board', 'Other'];
const CURRENT_YEAR = new Date().getFullYear();
const TARGET_YEARS = Array.from({ length: 4 }, (_, i) => CURRENT_YEAR + i);

function parseDobInfo(raw: string, adultAge: number): { valid: boolean; age: number | null; isMinor: boolean } {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return { valid: false, age: null, isMinor: false };
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== trimmed || d > new Date()) {
    return { valid: false, age: null, isMinor: false };
  }
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  if (age < 5 || age > 100) return { valid: false, age: null, isMinor: false };
  return { valid: true, age, isMinor: age < adultAge };
}

/** Progress bar that glides to the new width instead of jumping. */
function ProgressBar({ value }: { value: number }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${value * 100}%` }]} />
    </View>
  );
}

/** Choice card with immediate press and selection feedback. */
function Option({
  selected,
  onPress,
  icon,
  title,
  body,
  badge,
  role = 'radio',
}: {
  selected: boolean;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  body?: string;
  badge?: string;
  role?: 'radio' | 'checkbox';
}) {
  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole={role}
        accessibilityState={role === 'radio' ? { selected } : { checked: selected }}
        style={({ pressed }) => [styles.option, selected && styles.optionOn, pressed && { opacity: 0.82 }]}
      >
        {icon && (
          <View style={[styles.optionIcon, selected && { backgroundColor: palette.amber }]}>
            <Ionicons name={icon} size={24} color={selected ? '#FFFFFF' : palette.amber} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppText weight="bold" size={16}>{title}</AppText>
            {badge && (
              <View style={styles.optionBadge}>
                <AppText size={10} weight="extrabold" color="#92400E">{badge}</AppText>
              </View>
            )}
          </View>
          {body && <AppText size={13} muted style={{ marginTop: 2 }}>{body}</AppText>}
        </View>
        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selected ? palette.amber : '#D1D5DB'} />
      </Pressable>
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[styles.chip, on && styles.optionOn]}>
      {on && <Ionicons name="checkmark" size={14} color={palette.amberDark} />}
      <AppText weight="bold" size={13} color={on ? palette.amberDark : palette.ink}>{label}</AppText>
    </Pressable>
  );
}

export default function Onboarding() {
  const reduced = useReducedMotion();
  const { t } = useTranslation();
  const L = useLocalized();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const compact = height < 680;
  const { user, config, language, setLanguage, onboard } = useSession();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('onboarding', 0);

  const [step, setStep] = useState<Step>('audience');
  const [audience, setAudience] = useState<'SCHOOL' | 'EXAM' | null>(null);
  const [classLevel, setClassLevel] = useState<number | null>(null);
  const [board, setBoard] = useState<string | null>(null);
  const [examIds, setExamIds] = useState<string[]>([]);
  const [targetYear, setTargetYear] = useState<number>(CURRENT_YEAR);
  const [dailyGoal, setDailyGoal] = useState<number>(25);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [showDob, setShowDob] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [showReferral, setShowReferral] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCelebration, setShowCelebration] = useState(false);
  usePetPage({ route: '/onboarding', pageKey: 'onboarding', subTab: step, scrollKey: 'onboarding', dark: true, mode: 'quiet_help_only' });
  const draftKey = `onboarding-v1:${user?.id ?? 'guest'}`;
  const [loadedDraftKey, setLoadedDraftKey] = useState<string | null>(null);

  const exams = useQuery({ queryKey: ['catalog-exams'], queryFn: () => api<ExamDto[]>('/v1/catalog/exams', { auth: false }) });

  // Save study preferences.
  useEffect(() => {
    let active = true;
    void storage.get(draftKey).then((raw) => {
      if (!active) return;
      try {
        const draft = raw ? JSON.parse(raw) : null;
        if (draft && (draft.audience === 'SCHOOL' || draft.audience === 'EXAM')) {
          setAudience(draft.audience);
          if (Number.isInteger(draft.classLevel) && draft.classLevel >= 6 && draft.classLevel <= 12) setClassLevel(draft.classLevel);
          if (BOARDS.includes(draft.board)) setBoard(draft.board);
          if (Array.isArray(draft.examIds)) setExamIds(draft.examIds.filter((id: unknown) => typeof id === 'string').slice(0, 10));
          if (TARGET_YEARS.includes(draft.targetYear)) setTargetYear(draft.targetYear);
          if ([10, 25, 50].includes(draft.dailyGoal)) setDailyGoal(draft.dailyGoal);
          if (typeof draft.dateOfBirth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(draft.dateOfBirth)) {
            setDateOfBirth(draft.dateOfBirth);
            setShowDob(true);
          }
          if (typeof draft.guardianConsent === 'boolean') setGuardianConsent(draft.guardianConsent);
          if (STEPS.includes(draft.step)) setStep(draft.step);
        }
      } catch { /* A corrupt draft must not block onboarding. */ }
      setLoadedDraftKey(draftKey);
    });
    return () => { active = false; };
  }, [draftKey]);

  useEffect(() => {
    if (loadedDraftKey !== draftKey || !user || user.onboarded) return;
    void storage.set(
      draftKey,
      JSON.stringify({ audience, classLevel, board, examIds, targetYear, dailyGoal, dateOfBirth, guardianConsent, step }),
    );
  }, [audience, classLevel, board, examIds, targetYear, dailyGoal, dateOfBirth, guardianConsent, step, draftKey, loadedDraftKey, user]);

  useEffect(() => {
    void storage.get('pending-referral').then((code) => {
      if (code && /^[A-Z0-9]{2,20}$/.test(code)) { setReferralCode(code); setShowReferral(true); }
    });
  }, []);

  if (!user) return <Redirect href="/intro" />;
  if (user.onboarded && !showCelebration && !busy) return <Redirect href="/home" />;
  if (loadedDraftKey !== draftKey) return <Screen><Loading /></Screen>;

  const index = STEPS.indexOf(step);
  const visibleExams = (exams.data ?? []).filter((e) => (audience === 'SCHOOL' ? e.category === 'SCHOOL' : e.category === 'COMPETITIVE'));

  const agePolicy = config?.['policy.age'];
  const adultAge = agePolicy?.adultAge ?? 18;
  const dobRequired = Boolean(agePolicy?.ageVerificationEnabled);
  const minorRequiresConsent = agePolicy?.minorRequiresGuardianConsent ?? true;
  const trimmedDob = dateOfBirth.trim();
  const dobInfo = parseDobInfo(trimmedDob, adultAge);
  const dobError = trimmedDob.length > 0 && !dobInfo.valid ? t('onboarding.dobInvalid') : undefined;
  const needsGuardianConsent = minorRequiresConsent && dobInfo.valid && dobInfo.isMinor;

  const canNext =
    step === 'language' ||
    (step === 'audience' && !!audience) ||
    (step === 'details' &&
      (audience === 'SCHOOL' ? classLevel != null : true) &&
      (!dobRequired || dobInfo.valid) &&
      (!trimmedDob || dobInfo.valid) &&
      (!needsGuardianConsent || guardianConsent));

  async function changeLanguage(next: 'EN' | 'HI') {
    try {
      await setLanguage(next);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('common.error'));
    }
  }

  async function next() {
    if (busy || !canNext) return;
    if (step !== 'details') {
      setStep(STEPS[index + 1]);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onboard({
        audience: audience!,
        classLevel: audience === 'SCHOOL' ? classLevel : null,
        board: audience === 'SCHOOL' ? board : null,
        examIds: audience === 'SCHOOL' ? [] : examIds,
        dateOfBirth: dobInfo.valid ? trimmedDob : null,
        guardianConsent: needsGuardianConsent ? guardianConsent : false,
        language,
        referralCode: referralCode.trim() || null,
        targetYear,
        dailyGoalQuestions: dailyGoal,
      });
      await storage.remove(draftKey);
      await storage.remove('pending-referral');
      setShowCelebration(true);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 0 ? t('common.offline') : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const toggleExam = (id: string) => setExamIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const head: { icon: keyof typeof Ionicons.glyphMap; title: string; sub?: string } =
    step === 'language'
      ? { icon: 'language', title: t('onboarding.languageTitle'), sub: t('onboarding.languageSubtitle') }
      : step === 'audience'
        ? { icon: 'compass', title: t('onboarding.audienceTitle'), sub: language === 'HI' ? 'अपनी पसंद चुनें। इन्हें बाद में बदल सकते हैं।' : 'Choose your starting point. You can change your preferences later.' }
        : step === 'details'
          ? audience === 'SCHOOL'
            ? { icon: 'school', title: t('onboarding.classTitle') }
            : { icon: 'trophy', title: t('onboarding.examsTitle'), sub: t('onboarding.examsSubtitle') }
          : { icon: 'compass', title: t('onboarding.audienceTitle') };

  return (
    <Screen theme={arena} edges={['top']}>
      {/* atmosphere */}
      <Glow size={300} color="rgba(245,158,11,0.24)" style={{ top: -110, right: -90 }} />
      <Glow size={260} color="rgba(96,165,250,0.2)" style={{ top: 40, left: -130 }} />
      <Sparkle left="10%" top="9%" color="#FCD34D" />
      <Sparkle left="86%" top="20%" size={5} />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          {index > 0 ? (
            <PetAnchor id="onboarding.back">
              <Pressable disabled={busy} onPress={() => { if (!busy) setStep(STEPS[index - 1]); }} style={styles.back} accessibilityRole="button" accessibilityLabel={t('common.back')}>
                <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
              </Pressable>
            </PetAnchor>
          ) : (
            <View style={{ width: 44 }} />
          )}
          <View style={{ flex: 1 }}>
            <ProgressBar value={(index + 1) / STEPS.length} />
          </View>
          <AppText size={12} weight="semibold" color="rgba(255,255,255,0.7)" numberOfLines={1} style={{ textAlign: 'right' }}>
            {t('onboarding.step', { n: index + 1, total: STEPS.length })}
          </AppText>
          <PetHelpButton dark />
        </View>

        <View style={[styles.hero, compact && styles.heroCompact]}>
          <Reveal trigger={`${step}-${audience}`} from={10}>
            <View>
              <View style={[styles.badge, compact && styles.badgeCompact]}>
                <Ionicons name={head.icon} size={compact ? 24 : 30} color={palette.amber} />
              </View>
            </View>
          </Reveal>
          <Reveal trigger={`${step}-${audience}`} delay={90}>
            <PetAnchor id="onboarding.overview">
              <AppText weight="extrabold" size={compact ? 22 : 26} color="#FFFFFF" style={styles.heroTitle} accessibilityRole="header">{head.title}</AppText>
            </PetAnchor>
            {head.sub && <AppText size={14} color="rgba(255,255,255,0.7)" style={styles.heroSub}>{head.sub}</AppText>}
          </Reveal>
        </View>

        <View style={styles.sheet}>
          <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={[styles.content, compact && styles.contentCompact]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Reveal trigger={`${step}-${audience}`} delay={160} from={14}>
              {/* Step 1: Language */}
              {step === 'language' && (
                <View style={{ gap: 12 }}>
                  <Option selected={language === 'EN'} onPress={() => void changeLanguage('EN')} icon="text" title="English" body="Questions and app in English" />
                  <Option selected={language === 'HI'} onPress={() => void changeLanguage('HI')} icon="language" title="हिन्दी" body="प्रश्न और ऐप हिन्दी में" />
                </View>
              )}

              {/* Step 2: Stream / Audience */}
              {step === 'audience' && (
                <View style={{ gap: 12 }}>
                  <PetAnchor id="onboarding.language" style={styles.chips}>
                    <Chip label="English" on={language === 'EN'} onPress={() => void changeLanguage('EN')} />
                    <Chip label="हिन्दी" on={language === 'HI'} onPress={() => void changeLanguage('HI')} />
                  </PetAnchor>
                  <PetAnchor id="onboarding.audience" style={{ gap: 12 }}>
                    <Option selected={audience === 'SCHOOL'} onPress={() => { setAudience('SCHOOL'); setExamIds([]); }} icon="school" title={t('onboarding.school')} body={t('onboarding.schoolDesc')} />
                    <Option selected={audience === 'EXAM'} onPress={() => { setAudience('EXAM'); setExamIds([]); setClassLevel(null); }} icon="briefcase" title={t('onboarding.exam')} body={t('onboarding.examDesc')} />
                  </PetAnchor>
                </View>
              )}

              {/* Step 3: Details */}
              {step === 'details' && (
                <>
                  <PetAnchor id="onboarding.details">
                    {audience === 'SCHOOL' && (
                      <>
                        <View style={styles.grid}>
                          {[6, 7, 8, 9, 10, 11, 12].map((c) => (
                            <Pressable key={c} onPress={() => setClassLevel(c)} style={[styles.classBox, classLevel === c && styles.optionOn]} accessibilityRole="radio" accessibilityLabel={String(c)} accessibilityState={{ selected: classLevel === c }}>
                              <AppText weight="extrabold" size={24} color={classLevel === c ? palette.amberDark : palette.ink}>{c}</AppText>
                            </Pressable>
                          ))}
                        </View>
                        <AppText weight="semibold" size={13} muted style={styles.label}>{t('onboarding.board')}</AppText>
                        <View style={styles.chips}>
                          {BOARDS.map((b) => <Chip key={b} label={b} on={board === b} onPress={() => setBoard(board === b ? null : b)} />)}
                        </View>
                        {visibleExams.length > 0 && (
                          <>
                            <AppText weight="semibold" size={13} muted style={styles.label}>{t('onboarding.examsSubtitle')}</AppText>
                            <View style={styles.chips}>
                              {visibleExams.map((e) => <Chip key={e.id} label={L(e.nameEn, e.nameHi) ?? e.nameEn} on={examIds.includes(e.id)} onPress={() => toggleExam(e.id)} />)}
                            </View>
                          </>
                        )}
                      </>
                    )}

                    {audience === 'EXAM' && (
                      exams.isLoading ? (
                        <Loading />
                      ) : exams.error ? (
                        <ErrorState error={exams.error} onRetry={() => exams.refetch()} />
                      ) : (
                        <View style={{ gap: 12 }}>
                          <AppText size={14} muted>{language === 'HI' ? 'अभी सिर्फ देखना चाहते हैं? बिना परीक्षा चुने जारी रखें।' : 'Just exploring? Continue without choosing an exam.'}</AppText>
                        <View style={styles.examGrid}>
                          {visibleExams.map((e) => {
                            const on = examIds.includes(e.id);
                            return (
                              <Pressable key={e.id} onPress={() => toggleExam(e.id)} style={[styles.examBox, on && styles.optionOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                                <View style={[styles.examDot, { backgroundColor: e.color + '22' }]}>
                                  <AppText weight="extrabold" size={14} color={e.color}>{e.nameEn.slice(0, 2).toUpperCase()}</AppText>
                                </View>
                                <AppText weight="bold" size={13} style={{ textAlign: 'center' }}>{L(e.nameEn, e.nameHi)}</AppText>
                                {on && <Ionicons name="checkmark-circle" size={20} color={palette.amber} style={{ position: 'absolute', top: 8, right: 8 }} />}
                              </Pressable>
                            );
                          })}
                        </View>
                        </View>
                      )
                    )}
                  </PetAnchor>

                  {/* Step 3: Date of Birth, Study Goal & Referral (never shown on audience step) */}
                  <View style={{ gap: 16, marginTop: 20 }}>
                    <PetAnchor id="onboarding.dob">
                      {(dobRequired || showDob) ? (
                        <View style={styles.dobCard}>
                          <Input
                            label={t('onboarding.dobTitle')}
                            hint={dobRequired ? t('onboarding.dobRequiredHint') : t('onboarding.dobSubtitle')}
                            error={dobError}
                            icon="calendar-outline"
                            value={dateOfBirth}
                            onChangeText={(v) => {
                              const clean = v.replace(/[^0-9-]/g, '').slice(0, 10);
                              setDateOfBirth(clean);
                              const nextDob = parseDobInfo(clean, adultAge);
                              if (!nextDob.isMinor) setGuardianConsent(false);
                            }}
                            placeholder={t('onboarding.dobPlaceholder')}
                            keyboardType="numbers-and-punctuation"
                            maxLength={10}
                          />
                          {needsGuardianConsent && (
                            <View style={{ marginTop: 12, gap: 8 }}>
                              <AppText weight="bold" size={13}>
                                {t('onboarding.guardianTitle')}
                              </AppText>
                              <AppText size={12} muted>
                                {t('onboarding.guardianBody', { age: adultAge })}
                              </AppText>
                              <Option
                                role="checkbox"
                                selected={guardianConsent}
                                onPress={() => setGuardianConsent((v) => !v)}
                                title={t('onboarding.guardianCheck')}
                              />
                            </View>
                          )}
                        </View>
                      ) : (
                        <Button
                          variant="secondary"
                          title={t('onboarding.dobOptionalToggle')}
                          onPress={() => setShowDob(true)}
                        />
                      )}
                    </PetAnchor>

                    <PetAnchor id="onboarding.goal" style={{ gap: 16 }}>
                      <Button variant="secondary" title={language === 'HI' ? 'अभ्यास का लक्ष्य (वैकल्पिक)' : 'Set a practice goal (optional)'} onPress={() => setShowPreferences(!showPreferences)} />
                      {showPreferences && (
                        <View style={{ gap: 16 }}>
                          <AppText weight="bold" size={14} muted>{t('onboarding.targetYearTitle')}</AppText>
                          <View style={styles.yearRow}>
                            {TARGET_YEARS.map((y) => (
                              <Pressable key={y} onPress={() => setTargetYear(y)} style={[styles.yearBox, targetYear === y && styles.optionOn]}>
                                <AppText weight="extrabold" size={16} color={targetYear === y ? palette.amberDark : palette.ink}>{y}</AppText>
                              </Pressable>
                            ))}
                          </View>

                          <AppText weight="bold" size={14} muted style={{ marginTop: 8 }}>{t('onboarding.dailyTargetTitle')}</AppText>
                          <Option
                            selected={dailyGoal === 10}
                            onPress={() => setDailyGoal(10)}
                            icon="flash-outline"
                            title={t('onboarding.starterGoal')}
                            body={t('onboarding.starterGoalDesc')}
                          />
                          <Option
                            selected={dailyGoal === 25}
                            onPress={() => setDailyGoal(25)}
                            icon="flame-outline"
                            title={t('onboarding.achieverGoal')}
                            body={t('onboarding.achieverGoalDesc')}
                            badge={language === 'HI' ? 'नियमित अभ्यास' : 'BUILD A HABIT'}
                          />
                          <Option
                            selected={dailyGoal === 50}
                            onPress={() => setDailyGoal(50)}
                            icon="trophy-outline"
                            title={t('onboarding.championGoal')}
                            body={t('onboarding.championGoalDesc')}
                          />
                        </View>
                      )}
                    </PetAnchor>

                    <PetAnchor id="onboarding.invite" style={{ gap: 16 }}>
                      <Button variant="secondary" title={language === 'HI' ? 'निमंत्रण कोड जोड़ें (वैकल्पिक)' : 'Add an invite code (optional)'} onPress={() => setShowReferral(!showReferral)} />
                      {showReferral && (
                        <View style={{ gap: 16 }}>
                          <View style={styles.rewardBanner}>
                            <CoinIcon size={32} />
                            <View style={{ flex: 1 }}>
                              <AppText weight="extrabold" size={15} color="#92400E">{language === 'HI' ? 'निमंत्रण कोड (वैकल्पिक)' : 'Invite code (optional)'}</AppText>
                              <AppText size={12} color="#B45309" style={{ marginTop: 2 }}>
                                {language === 'HI' ? 'कोड है तो जोड़ें। लागू पुरस्कार और शर्तें ऐप के नियमों के अनुसार हैं।' : 'Have a code? Add it here. Any rewards depend on the current programme rules.'}
                              </AppText>
                            </View>
                          </View>

                          <Input
                            label={t('onboarding.referralTitle')}
                            icon="gift-outline"
                            value={referralCode}
                            onChangeText={(v) => setReferralCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
                            placeholder={t('onboarding.referralPlaceholder')}
                            autoCapitalize="characters"
                          />
                        </View>
                      )}
                    </PetAnchor>
                  </View>
                </>
              )}

                  {error && <AppText size={13} color={palette.red} style={{ marginTop: 16 }}>{error}</AppText>}
            </Reveal>
          </ScrollView>

          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            <PetAnchor id="onboarding.submit" style={styles.footerButton}>
              <Button title={step === 'details' ? t('onboarding.finish') : t('common.continue')} onPress={next} style={{ width: '100%' }} disabled={!canNext} loading={busy} />
            </PetAnchor>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Newcomer Welcome Celebration Modal */}
      <Modal visible={showCelebration} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={() => router.replace('/home')}>
        <View style={styles.celebrationBackdrop}>
          <View style={styles.celebrationCard}>
            <View>
              <View style={styles.celebrationBadge}>
                <Ionicons name="trophy" size={48} color={palette.amber} />
              </View>
            </View>
            <AppText weight="extrabold" size={24} style={{ textAlign: 'center', marginTop: 12 }}>
              {t('onboarding.welcomeTitle')}
            </AppText>
            <AppText size={14} muted style={{ textAlign: 'center', marginTop: 4, marginBottom: 20 }}>
              {t('onboarding.welcomeReady')}
            </AppText>

            <View style={styles.giftList}>
              <View style={styles.giftRow}>
                <CoinIcon size={24} />
                <AppText weight="bold" size={14} color="#92400E" style={{ flex: 1 }}>
                  {language === 'HI' ? 'अपने पुरस्कार और लेन-देन वॉलेट में देखें।' : 'Your wallet shows your rewards and transactions.'}
                </AppText>
              </View>
              <View style={styles.giftRow}>
                <Ionicons name="flame" size={24} color="#EF4444" />
                <AppText weight="bold" size={14} color="#991B1B" style={{ flex: 1 }}>
                  {language === 'HI' ? 'पहला अभ्यास चुनें और अपनी प्रगति शुरू करें।' : 'Choose your first practice and start tracking progress.'}
                </AppText>
              </View>
            </View>

            <Button
              title={t('onboarding.startLearning')}
              onPress={() => router.replace('/home')}
              style={{ marginTop: 24, width: '100%' }}
            />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'nowrap', gap: 10, paddingHorizontal: 16, paddingVertical: 6 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: palette.amber },
  hero: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 8, paddingBottom: 22, maxWidth: 560, width: '100%', alignSelf: 'center' },
  heroCompact: { paddingTop: 4, paddingBottom: 14 },
  badge: { width: 64, height: 64, borderRadius: 20, backgroundColor: 'rgba(245,158,11,0.16)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.4)', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  badgeCompact: { width: 44, height: 44, borderRadius: 14, marginBottom: 10 },
  heroTitle: { textAlign: 'center' },
  heroSub: { textAlign: 'center', marginTop: 6 },
  sheet: { flex: 1, backgroundColor: '#FFFFFF', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden', width: '100%', maxWidth: 640, alignSelf: 'center' },
  content: { padding: 24, paddingTop: 28, width: '100%', maxWidth: 560, alignSelf: 'center' },
  contentCompact: { padding: 20, paddingTop: 16 },
  label: { marginTop: 24, marginBottom: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, minHeight: 72, borderRadius: radius.lg, borderWidth: 2, borderColor: '#EEF0F3', backgroundColor: '#FFFFFF' },
  optionOn: { borderColor: palette.amber, backgroundColor: '#FFFBEB' },
  optionIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: '#FFF4E0', alignItems: 'center', justifyContent: 'center' },
  optionBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: '#FEF3C7' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  classBox: { width: 72, height: 72, borderRadius: 18, borderWidth: 2, borderColor: '#EEF0F3', alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 14, borderWidth: 2, borderColor: '#EEF0F3' },
  examGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  examBox: { width: '47%', flexGrow: 1, alignItems: 'center', gap: 10, padding: 16, minHeight: 112, borderRadius: radius.lg, borderWidth: 2, borderColor: '#EEF0F3' },
  examDot: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  yearRow: { flexDirection: 'row', gap: 10 },
  yearBox: { flex: 1, height: 50, borderRadius: 14, borderWidth: 2, borderColor: '#EEF0F3', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  rewardBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.lg, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A' },
  dobCard: { padding: 14, borderRadius: radius.lg, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  footer: { paddingHorizontal: 20, paddingTop: 10, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#F1F2F4', backgroundColor: '#FFFFFF' },
  celebrationBackdrop: { flex: 1, backgroundColor: 'rgba(5,10,26,0.85)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  footerButton: { width: '100%', maxWidth: 520 },
  celebrationCard: { width: '100%', maxWidth: 440, backgroundColor: '#FFFFFF', borderRadius: 24, padding: 28, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.25, shadowRadius: 20 },
  celebrationBadge: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FDE68A' },
  giftList: { width: '100%', gap: 10 },
  giftRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FEF3C7' },
});
