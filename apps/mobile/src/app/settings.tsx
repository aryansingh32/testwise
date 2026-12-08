import { Ionicons } from '@expo/vector-icons';
import { PET_DEFAULT_PREFERENCES, type PetPreferences } from '@testwise/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Header } from '../components/Header';
import { AppText, Button, Card, Input, Screen } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useLocalized } from '../lib/format';
import { useSession } from '../lib/session';
import { PetAnchor } from '../pet/anchors';
import { PetHelpButton, usePetPage } from '../pet/PetProvider';
import { usePetScrollContainer } from '../pet/scroll';
import { palette, radius, semanticColor } from '../theme/tokens';

function parseDobInfo(raw: string, adultAge: number): { valid: boolean; isMinor: boolean } {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return { valid: false, isMinor: false };
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== trimmed || d > new Date()) {
    return { valid: false, isMinor: false };
  }
  const now = new Date();
  let age = now.getFullYear() - d.getUTCFullYear();
  const m = now.getMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getUTCDate())) age--;
  if (age < 5 || age > 100) return { valid: false, isMinor: false };
  return { valid: true, isMinor: age < adultAge };
}

export default function Settings() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { user, config, language, setLanguage, refreshUser } = useSession();
  const qc = useQueryClient();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('settings', 0);
  usePetPage({ route: '/settings', pageKey: 'settings', scrollKey: 'settings' });
  const [goal, setGoal] = useState(user?.dailyGoalQuestions ?? 25);
  const [name, setName] = useState(user?.displayName ?? '');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const petMe = useQuery({
    queryKey: ['pet-me'],
    queryFn: () => api<{ preferences: PetPreferences }>('/v1/pet/me'),
  });
  const [petError, setPetError] = useState<string | null>(null);
  const [savingPref, setSavingPref] = useState<keyof PetPreferences | null>(null);
  const petPrefs = petMe.data?.preferences ?? PET_DEFAULT_PREFERENCES;

  const agePolicy = config?.['policy.age'];
  const adultAge = agePolicy?.adultAge ?? 18;
  const minorRequiresConsent = agePolicy?.minorRequiresGuardianConsent ?? true;
  const trimmedDob = dateOfBirth.trim();
  const dobInfo = parseDobInfo(trimmedDob, adultAge);
  const dobError = !user?.dateOfBirth && trimmedDob.length > 0 && !dobInfo.valid ? t('onboarding.dobInvalid') : undefined;
  const isEnteredMinor = !user?.dateOfBirth && dobInfo.valid && dobInfo.isMinor;
  const needsGuardianConsent = isEnteredMinor && minorRequiresConsent;

  const trimmedName = name.trim();
  const hasChanges =
    trimmedName !== (user?.displayName ?? '') ||
    goal !== (user?.dailyGoalQuestions ?? 25) ||
    (!user?.dateOfBirth && dobInfo.valid);
  const dobBlocking =
    !user?.dateOfBirth &&
    trimmedDob.length > 0 &&
    (!dobInfo.valid || (needsGuardianConsent && !guardianConsent));
  const saveDisabled = trimmedName.length < 2 || !hasChanges || dobBlocking;

  async function save() {
    if (busy || saveDisabled) return;
    setBusy(true);
    setMsg(null);
    try {
      const body: Record<string, unknown> = {
        displayName: trimmedName,
        dailyGoalQuestions: goal,
      };
      if (!user?.dateOfBirth && dobInfo.valid) {
        body.dateOfBirth = trimmedDob;
        body.guardianConsent = needsGuardianConsent ? guardianConsent : false;
      }
      await api('/v1/me/preferences', { method: 'PATCH', body });
      await refreshUser();
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      setDateOfBirth('');
      setGuardianConsent(false);
      setMsg(t('settings.saved'));
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function changeLanguage(next: 'EN' | 'HI') {
    setMsg(null);
    try {
      await setLanguage(next);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : t('common.error'));
    }
  }

  async function togglePetPref(key: keyof PetPreferences, nextValue: boolean) {
    if (petMe.isLoading || savingPref) return;
    const prevPrefs = petPrefs;
    setPetError(null);
    setSavingPref(key);
    qc.setQueryData<{ preferences: PetPreferences }>(['pet-me'], (old) => ({
      preferences: { ...(old?.preferences ?? PET_DEFAULT_PREFERENCES), [key]: nextValue },
    }));
    try {
      const saved = await api<PetPreferences>('/v1/pet/preferences', {
        method: 'PUT',
        body: { [key]: nextValue },
      });
      qc.setQueryData<{ preferences: PetPreferences }>(['pet-me'], { preferences: saved });
    } catch (e) {
      qc.setQueryData<{ preferences: PetPreferences }>(['pet-me'], { preferences: prevPrefs });
      setPetError(e instanceof ApiError ? e.message : t('common.error'));
    } finally {
      setSavingPref(null);
    }
  }

  const companionControls: {
    key: keyof PetPreferences;
    label: string;
    desc: string;
    value: boolean;
    onValueChange: (v: boolean) => void;
  }[] = [
    {
      key: 'hidden',
      label: L('Show Companion', 'साथी दिखाएँ'),
      desc: L('Display your study buddy across practice & arena screens.', 'अभ्यास और प्रतियोगिता स्क्रीन पर अपना अध्ययन साथी दिखाएँ।'),
      value: !petPrefs.hidden,
      onValueChange: (v) => void togglePetPref('hidden', !v),
    },
    {
      key: 'paused',
      label: L('Quiet Mode', 'शांत मोड'),
      desc: L('Pause proactive nudges; help stays available when you tap.', 'स्वतः मिलने वाले सुझाव रोकें; मदद मांगने पर हमेशा उपलब्ध रहेगी।'),
      value: petPrefs.paused,
      onValueChange: (v) => void togglePetPref('paused', v),
    },
    {
      key: 'reducedMotion',
      label: L('Reduce Companion Motion', 'साथी एनीमेशन कम करें'),
      desc: L('Use still poses instead of walking and jumping animations.', 'चलने और कूदने की जगह स्थिर मुद्राएँ दिखाएँ।'),
      value: petPrefs.reducedMotion,
      onValueChange: (v) => void togglePetPref('reducedMotion', v),
    },
    {
      key: 'promotionsDisabled',
      label: L('Optional Promo Suggestions', 'वैकल्पिक ऑफ़र सुझाव'),
      desc: L('Allow occasional test series and event tips from your companion.', 'साथी से कभी-कभार टेस्ट सीरीज़ व इवेंट सुझाव प्राप्त करें।'),
      value: !petPrefs.promotionsDisabled,
      onValueChange: (v) => void togglePetPref('promotionsDisabled', !v),
    },
    {
      key: 'personalizationConsent',
      label: L('Personalization Consent', 'व्यक्तिगत सुझाव सहमति'),
      desc: L('Tailor study tips to your recent topics and goals.', 'अपनी हालिया प्रगति और लक्ष्यों के अनुसार सुझाव पाएँ।'),
      value: petPrefs.personalizationConsent,
      onValueChange: (v) => void togglePetPref('personalizationConsent', v),
    },
    {
      key: 'telemetryConsent',
      label: L('Telemetry & Analytics Consent', 'विश्लेषण और सुधार सहमति'),
      desc: L('Share anonymous companion interactions to improve guidance quality.', 'सहायता की गुणवत्ता सुधारने हेतु अनाम उपयोग डेटा साझा करें।'),
      value: petPrefs.telemetryConsent,
      onValueChange: (v) => void togglePetPref('telemetryConsent', v),
    },
  ];

  return (
    <Screen>
      <Header title={t('settings.title')} fallback="/profile" petAnchorId="settings.overview" right={<PetHelpButton />} />
      <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 40, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <PetAnchor id="settings.preferences" style={{ gap: 16 }}>
          <Card style={{ gap: 14 }}>
            <Input
              label={t('settings.name')}
              value={name}
              onChangeText={(v) => { setName(v); setMsg(null); }}
              icon="person-outline"
            />
            <AppText weight="bold">{t('onboarding.dailyTargetTitle')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[10, 25, 50].map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: goal === value }}
                  aria-checked={goal === value}
                  onPress={() => { setGoal(value); setMsg(null); }}
                  style={[styles.lang, goal === value && styles.langOn]}
                >
                  <AppText weight="bold">{value}</AppText>
                </Pressable>
              ))}
            </View>

            {user?.dateOfBirth ? (
              <View style={styles.dobReadOnly}>
                <View style={styles.dobIcon}>
                  <Ionicons name="calendar-outline" size={18} color={semanticColor.successText} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText size={12} muted weight="semibold">{t('settings.dobLabel')}</AppText>
                  <AppText numeric weight="bold" size={15}>{user.dateOfBirth}</AppText>
                  <AppText size={12} color={semanticColor.successText}>
                    {t('settings.dobVerifiedNote')}
                    {user.isMinor && user.guardianConsent ? ` · ${t('settings.dobMinorConsentNote')}` : ''}
                  </AppText>
                </View>
                <Ionicons name="checkmark-circle" size={20} color={semanticColor.successText} />
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <Input
                  label={t('onboarding.dobTitle')}
                  hint={t('onboarding.dobSubtitle')}
                  error={dobError}
                  icon="calendar-outline"
                  value={dateOfBirth}
                  onChangeText={(v) => {
                    const clean = v.replace(/[^0-9-]/g, '').slice(0, 10);
                    setDateOfBirth(clean);
                    setMsg(null);
                    const nextDob = parseDobInfo(clean, adultAge);
                    if (!nextDob.isMinor) setGuardianConsent(false);
                  }}
                  placeholder={t('onboarding.dobPlaceholder')}
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                />
                {isEnteredMinor && (
                  <View style={styles.consentBox} accessibilityLiveRegion="polite">
                    <AppText weight="bold" size={13} color={palette.ink}>
                      {t('onboarding.guardianTitle')}
                    </AppText>
                    <AppText size={12} color="#78350F">
                      {t('onboarding.guardianBody', { age: adultAge })}
                    </AppText>
                    {minorRequiresConsent && (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: guardianConsent }}
                        onPress={() => { setGuardianConsent((v) => !v); setMsg(null); }}
                        style={[styles.consentCheck, guardianConsent && styles.langOn]}
                      >
                        <Ionicons
                          name={guardianConsent ? 'checkbox' : 'square-outline'}
                          size={22}
                          color={guardianConsent ? palette.amberDark : '#6B7280'}
                        />
                        <AppText size={13} weight="semibold" style={{ flex: 1 }}>
                          {t('onboarding.guardianCheck')}
                        </AppText>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            )}

            {msg && <AppText accessibilityLiveRegion="polite" size={13} color={msg === t('settings.saved') ? '#047857' : '#B91C1C'}>{msg}</AppText>}
            <PetAnchor id="settings.saveButton">
              <Button title={t('common.save')} onPress={save} loading={busy} disabled={saveDisabled} size="md" />
            </PetAnchor>
          </Card>
          <PetAnchor id="settings.language">
            <Card style={{ gap: 12 }}>
              <AppText weight="semibold" size={12} muted>{t('profile.language')}</AppText>
              <View style={styles.langs}>
                {(['EN', 'HI'] as const).map((l) => (
                  <Pressable key={l} onPress={() => void changeLanguage(l)} style={[styles.lang, language === l && styles.langOn]} accessibilityRole="radio" accessibilityState={{ selected: language === l }} aria-checked={language === l}>
                    <AppText weight="bold" size={15} color={language === l ? '#92400E' : palette.ink}>{l === 'EN' ? 'English' : 'हिन्दी'}</AppText>
                  </Pressable>
                ))}
              </View>
            </Card>
          </PetAnchor>
        </PetAnchor>

        <PetAnchor id="settings.companionPrivacy">
          <Card style={{ gap: 6, paddingVertical: 14 }}>
            <AppText variant="section">{L('Companion & Privacy', 'साथी और गोपनीयता')}</AppText>
            <AppText size={12} muted style={{ marginBottom: 4 }}>
              {L('Control companion visibility, motion, suggestions, and privacy consent.', 'साथी की दृश्यता, गति, सुझाव और गोपनीयता सहमति नियंत्रित करें।')}
            </AppText>
            {petMe.isError && (
              <View style={styles.petErrRow}>
                <AppText size={12} color="#B91C1C" style={{ flex: 1 }}>
                  {L('Could not load saved companion preferences.', 'सहेजी गई साथी सेटिंग्स लोड नहीं हो सकीं।')}
                </AppText>
                <Pressable onPress={() => void petMe.refetch()} accessibilityRole="button">
                  <AppText size={12} weight="bold" color={semanticColor.actionText}>{t('common.retry')}</AppText>
                </Pressable>
              </View>
            )}
            {companionControls.map((item, i) => (
              <View key={item.key} style={[styles.switchRow, i > 0 && styles.switchDivider]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText weight="semibold" size={15}>{item.label}</AppText>
                  <AppText size={12} muted>{item.desc}</AppText>
                </View>
                <Switch
                  value={item.value}
                  disabled={petMe.isLoading || savingPref !== null}
                  onValueChange={item.onValueChange}
                  trackColor={{ true: palette.amber, false: '#E5E7EB' }}
                  thumbColor="#FFFFFF"
                  accessibilityLabel={item.label}
                />
              </View>
            ))}
            {petError && (
              <AppText accessibilityLiveRegion="polite" size={12} color="#B91C1C" style={{ marginTop: 6 }}>
                {petError}
              </AppText>
            )}
          </Card>
        </PetAnchor>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  langs: { flexDirection: 'row', gap: 12 },
  lang: { flex: 1, minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 14, borderRadius: 14, borderWidth: 2, borderColor: '#EEF0F3' },
  langOn: { borderColor: palette.amber, backgroundColor: '#FFFBEB' },
  dobReadOnly: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  dobIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#ECFDF5', alignItems: 'center', justifyContent: 'center' },
  consentBox: { padding: 12, borderRadius: radius.md, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', gap: 8 },
  consentCheck: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, padding: 10, borderRadius: 12, borderWidth: 1.5, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  switchDivider: { borderTopWidth: 1, borderTopColor: '#F1F2F4' },
  petErrRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
});
