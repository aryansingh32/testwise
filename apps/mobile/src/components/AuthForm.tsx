import { Ionicons } from '@expo/vector-icons';
import { loginSchema, registerSchema } from '@testwise/shared';
import { Link, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Alert } from '../lib/alert';
import { ApiError } from '../lib/api';
import { FirebaseUnavailable, googleIdToken } from '../lib/firebaseAuth';
import { useSession } from '../lib/session';
import { storage } from '../lib/storage';
import { palette, semanticColor } from '../theme/tokens';
import { AppText, Button, Input, MIN_TOUCH_TARGET, Screen } from './ui';

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { t } = useTranslation();
  const { login, register, loginWithFirebase, config } = useSession();
  const configuredMethods = config?.['auth.methods'] ?? { emailPassword: true, google: false, phoneOtp: false };
  const methods = { ...configuredMethods, google: Platform.OS !== 'web' && configuredMethods.google, phoneOtp: Platform.OS !== 'web' && configuredMethods.phoneOtp };
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<TextInput>(null);
  const passRef = useRef<TextInput>(null);
  const isLogin = mode === 'login';

  useEffect(() => {
    if (isLogin) return;
    let active = true;
    void storage.get('pending-referral').then((saved) => {
      if (!active || !saved) return;
      const clean = saved.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      if (clean) setReferralCode((prev) => prev || clean);
    });
    return () => {
      active = false;
    };
  }, [isLogin]);

  async function submit() {
    if (busy) return;
    setFormError(null);
    const input = isLogin
      ? { email, password }
      : { email, password, displayName: name, referralCode: referralCode.trim() || undefined };
    const parsed = (isLogin ? loginSchema : registerSchema).safeParse(input);
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const i of parsed.error.issues) e[String(i.path[0])] ??= i.message;
      setErrors(e);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      if (isLogin) await login(parsed.data as { email: string; password: string });
      else {
        await register(parsed.data as { email: string; password: string; displayName: string; referralCode?: string });
        if (referralCode.trim()) await storage.remove('pending-referral');
      }
      // Layout redirects once the session has a user.
    } catch (e) {
      setFormError(e instanceof ApiError && e.status === 0 ? t('common.offline') : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    if (busy) return;
    setFormError(null);
    setBusy(true);
    try {
      await loginWithFirebase(await googleIdToken());
    } catch (e) {
      if (e instanceof FirebaseUnavailable) Alert.alert(t('auth.methodUnavailable'), e.message);
      else if ((e as Error).message !== 'Google sign-in was cancelled') setFormError(e instanceof ApiError && e.status === 0 ? t('common.offline') : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/intro'))} style={styles.back} hitSlop={10} accessibilityLabel={t('common.back')}>
            <Ionicons name="chevron-back" size={22} color={palette.ink} />
          </Pressable>

          <View style={styles.logo}>
            <Ionicons name="trophy" size={22} color="#FFFFFF" />
          </View>
          <AppText variant="page" style={{ marginTop: 20 }}>
            {isLogin ? t('auth.loginTitle') : t('auth.registerTitle')}
          </AppText>
          <AppText muted size={14} style={{ marginTop: 4, marginBottom: 28 }}>
            {isLogin ? t('auth.loginSubtitle') : t('auth.registerSubtitle')}
          </AppText>

              {formError && (
                <View style={styles.formError}>
                  <Ionicons name="alert-circle" size={16} color={palette.red} />
                  <AppText size={13} color={palette.red} style={{ flex: 1 }}>{formError}</AppText>
                </View>
              )}

          {!methods.emailPassword && !methods.google && !methods.phoneOtp && <AppText accessibilityRole="alert">{t('auth.useMobileSignIn')}</AppText>}
          {methods.emailPassword && (
            <View style={{ gap: 16 }}>
              {!isLogin && (
                <Input label={t('auth.name')} icon="person-outline" value={name} onChangeText={setName} autoComplete="name" textContentType="name" returnKeyType="next" onSubmitEditing={() => emailRef.current?.focus()} error={errors.displayName} />
              )}
              <Input ref={emailRef} label={t('auth.email')} icon="mail-outline" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={() => passRef.current?.focus()} error={errors.email} />
              <Input ref={passRef} label={t('auth.password')} icon="lock-closed-outline" value={password} onChangeText={setPassword} secureTextEntry autoComplete={isLogin ? 'current-password' : 'new-password'} textContentType={isLogin ? 'password' : 'newPassword'} returnKeyType={isLogin ? 'go' : 'next'} onSubmitEditing={() => isLogin ? submit() : undefined} hint={isLogin ? undefined : t('auth.passwordHint')} error={errors.password} />
              {!isLogin && (
                <Input
                  label={t('onboarding.referralTitle')}
                  icon="gift-outline"
                  value={referralCode}
                  onChangeText={(v) => setReferralCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
                  autoCapitalize="characters"
                  placeholder={t('onboarding.referralPlaceholder')}
                  hint={t('auth.optionalInvite')}
                  returnKeyType="go"
                  onSubmitEditing={submit}
                />
              )}
              {isLogin && (
                <Pressable accessibilityRole="button" onPress={() => { const email = config?.['support.contact']?.email; if (email) void Linking.openURL(`mailto:${email}?subject=${encodeURIComponent('Testwise sign-in help')}`).catch(() => setFormError(t('auth.contactHelp', { email }))); else setFormError(t('auth.methodUnavailable')); }} style={styles.helpLink}>
                  <AppText weight="bold" size={13} color={semanticColor.actionText}>{t('auth.forgot')}</AppText>
                </Pressable>
              )}
              <Button title={isLogin ? t('auth.signIn') : t('auth.signUp')} onPress={submit} loading={busy} style={{ marginTop: 4 }} />
            </View>
          )}

          {(methods.google || methods.phoneOtp) && (
            <>
              <View style={styles.divider}>
                <View style={styles.line} />
                <AppText size={12} muted>{t('auth.or')}</AppText>
                <View style={styles.line} />
              </View>
              <View style={{ gap: 12 }}>
                {methods.google && <Button title={t('auth.google')} variant="secondary" icon="logo-google" onPress={google} loading={busy} />}
                {methods.phoneOtp && <Button title={t('auth.phone')} variant="secondary" icon="call-outline" onPress={() => router.push('/phone')} />}
              </View>
            </>
          )}

          <View style={styles.switch}>
            <AppText size={14} muted>{isLogin ? t('auth.noAccount') : t('auth.haveAccount')}</AppText>
            <Link href={isLogin ? '/register' : '/login'} replace asChild>
              <Pressable accessibilityRole="link" style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
                <AppText weight="bold" size={14} color={semanticColor.actionText}>{isLogin ? t('auth.createOne') : t('auth.signInLink')}</AppText>
              </Pressable>
            </Link>
          </View>
          {!!config?.['legal.links']?.termsUrl && !!config?.['legal.links']?.privacyUrl && <View style={{ marginTop: 16, gap: 8 }}>
            <AppText size={11} muted style={{ textAlign: 'center' }}>{t('auth.terms')}</AppText>
            <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 12 }}>
              <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => void Linking.openURL(config['legal.links'].termsUrl).catch(() => setFormError(t('common.error')))}><AppText size={13} color={semanticColor.actionText}>{t('auth.termsLink')}</AppText></Pressable>
              <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => void Linking.openURL(config['legal.links'].privacyUrl).catch(() => setFormError(t('common.error')))}><AppText size={13} color={semanticColor.actionText}>{t('auth.privacyLink')}</AppText></Pressable>
            </View>
          </View>}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 24, paddingTop: 8, flexGrow: 1, maxWidth: 480, width: '100%', alignSelf: 'center' },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F6F7F9', alignItems: 'center', justifyContent: 'center' },
  logo: { width: 48, height: 48, borderRadius: 14, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  formError: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#FEF2F2', padding: 12, borderRadius: 12 },
  helpLink: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', alignSelf: 'flex-end' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 24 },
  line: { flex: 1, height: 1, backgroundColor: '#EEF0F3' },
  switch: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 'auto', paddingTop: 28 },
});
