import { PetProvider } from '../pet/PetProvider';
import { useReducedMotion } from '../components/Motion';
import '../i18n';
import {
  NotoSansDevanagari_400Regular,
  NotoSansDevanagari_700Bold,
} from '@expo-google-fonts/noto-sans-devanagari';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppText, Button, Screen, StateView, arena } from '../components/ui';
import { SpeederLoader } from '../components/SpeederLoader';
import { obsidian } from '../theme/tokens';
import { WebShell } from '../components/WebShell';
import { STUDENT_ROUTES } from '../lib/routes';
import { AlertHost } from '../lib/alert';
import { ApiError } from '../lib/api';
import { SessionProvider, useSession } from '../lib/session';
import { startPushListeners } from '../lib/push';
import { duelSocket } from '../lib/duelSocket';
import { startTelemetry, trackTelemetryRoute } from '../lib/telemetry';

void SplashScreen.preventAutoHideAsync();

// React Native has no window focus: tell React Query when the app returns to the foreground so stale screens
// (a tournament that went live while the phone was locked) refetch on their own.
if (Platform.OS !== 'web') AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));

function versionLess(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  }
  return false;
}

/** Handles notification taps (including the one that launched the app) once signed in. */
function PushBridge() {
  const { user } = useSession();
  useEffect(() => (user?.onboarded ? startPushListeners() : undefined), [user?.id, user?.onboarded]);
  return null;
}

const DOMAIN_QUERY_KEYS: Record<string, string[][]> = {
  wallet: [['wallet'], ['wallet-txns'], ['redemptions']],
  notifications: [['notifications']],
  home: [['home']],
  compete: [['compete-bootstrap'], ['duel-history'], ['my-duel-history']],
  'paid-duels': [['paid-duels'], ['stake', 'categories'], ['stake', 'bookings'], ['my-stake-bookings']],
  store: [['store-browse'], ['store-marketplace'], ['enrollments'], ['my-series']],
  progress: [['analytics'], ['mistakes'], ['notebook'], ['my-history'], ['my-tournaments']],
  tickets: [['tickets'], ['ticket']],
};

/**
 * Listens for strictly user-scoped `user:invalidate` socket events so wallet balances,
 * notifications, test progress, and duel state update in real time without rapid polling.
 */
function RealtimeInvalidator({ queryClient }: { queryClient: QueryClient }) {
  const { user } = useSession();
  useEffect(() => {
    if (!user?.onboarded) return;
    let sock: ReturnType<typeof duelSocket> | null = null;
    try {
      sock = duelSocket();
    } catch {
      return;
    }
    if (!sock.connected) sock.connect();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const onInvalidate = (payload: { domains?: string[] } | null) => {
      const domains = payload?.domains;
      if (!Array.isArray(domains)) return;
      for (const d of domains) {
        if (d === 'pet' || timers.has(d)) continue;
        timers.set(
          d,
          setTimeout(() => {
            timers.delete(d);
            const keys = DOMAIN_QUERY_KEYS[d];
            if (!keys) return;
            for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
          }, 250),
        );
      }
    };
    sock.on('user:invalidate', onInvalidate);
    return () => {
      sock?.off('user:invalidate', onInvalidate);
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, [user?.id, user?.onboarded, queryClient]);
  return null;
}

/** Captures route changes, clicks, scroll milestones, heartbeats, and API errors cleanly. */
function TelemetryBridge() {
  const pathname = usePathname();
  useEffect(() => startTelemetry(), []);
  useEffect(() => {
    if (pathname) trackTelemetryRoute(pathname);
  }, [pathname]);
  return null;
}

/** Shown strictly during initial cold app boot before navigation chrome mounts. */
function InitialBootScreen() {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4_000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Screen
      theme={arena}
      edges={['top', 'bottom']}
      style={{
        flex: 1,
        backgroundColor: obsidian.bg,
        ...(Platform.OS === 'web' ? ({ minHeight: '100dvh' } as object) : {}),
      }}
    >
      <View
        style={{
          flex: 1,
          width: '100%',
          backgroundColor: obsidian.bg,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 24,
          gap: 14,
        }}
        accessibilityRole="progressbar"
        accessibilityLabel={t('common.loading')}
        accessibilityState={{ busy: true }}
        testID="initial-boot-loader"
      >
        <SpeederLoader theme={arena} />
        {slow ? (
          <AppText
            size={13}
            weight="medium"
            theme={arena}
            muted
            accessibilityLiveRegion="polite"
            style={{ textAlign: 'center', maxWidth: 280 }}
          >
            Connecting to Testwise… slow network detected, hang tight.
          </AppText>
        ) : null}
      </View>
    </Screen>
  );
}

/** Blocks the app for maintenance mode or a forced update, both controlled from admin. */
function Gate({ children }: { children: React.ReactNode }) {
  const { ready, config, configError, language, reloadConfig, sessionUnavailable, sessionRecovering, retrySession, logout } = useSession();
  const { t } = useTranslation();
  const [initialBootDone, setInitialBootDone] = useState(false);

  if (ready && !initialBootDone) setInitialBootDone(true);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready && !initialBootDone) return <InitialBootScreen />;
  if (!ready) return null;

  const renderPostBoot = () => {
    if (sessionUnavailable) {
      return (
        <Screen theme={arena}>
          <View style={{ flex: 1, justifyContent: 'center', gap: 12 }}>
            <StateView
              theme={arena}
              icon="person-circle-outline"
              title={t('common.sessionUnavailable')}
              body={t('common.sessionUnavailableBody')}
              action={t('common.retry')}
              loading={sessionRecovering}
              onAction={retrySession}
            />
            <Button
              title={t('profile.logout')}
              variant="secondary"
              size="md"
              disabled={sessionRecovering}
              onPress={() => void logout()}
              style={{ alignSelf: 'center', minWidth: 160 }}
            />
          </View>
        </Screen>
      );
    }

    if (!config && configError) {
      return (
        <Screen theme={arena}>
          <StateView theme={arena} title={t('common.offline')} action={t('common.retry')} onAction={reloadConfig} />
        </Screen>
      );
    }

    const status = config?.['app.status'];
    if (status?.maintenance) {
      return (
        <Screen theme={arena}>
          <StateView
            theme={arena}
            icon="construct-outline"
            title={t('maintenance.title')}
            body={language === 'HI' ? status.maintenanceMessageHi : status.maintenanceMessageEn}
            action={t('common.retry')}
            onAction={reloadConfig}
          />
        </Screen>
      );
    }

    const appVersion = Constants.expoConfig?.version ?? '0.0.0';
    if (Platform.OS !== 'web' && status && versionLess(appVersion, status.minAppVersion)) {
      return (
        <Screen theme={arena}>
          <StateView theme={arena} icon="arrow-up-circle-outline" title={t('update.title')} body={t('update.body')} />
        </Screen>
      );
    }

    return children;
  };

  return <WebShell>{renderPostBoot()}</WebShell>;
}

/**
 * Expo Router renders this instead of a crash/blank screen when any screen throws while rendering.
 * Answers in an exam are persisted locally and saved to the server continuously, so nothing typed is lost.
 */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  if (__DEV__) console.error('Screen error', error);
  useEffect(() => { void SplashScreen.hideAsync(); }, []);
  return (
    <SafeAreaProvider
      style={{
        flex: 1,
        backgroundColor: obsidian.bg,
        ...(Platform.OS === 'web' ? ({ minHeight: '100dvh' } as object) : {}),
      }}
    >
      <Screen>
        <StateView
          icon="warning-outline"
          title="Something went wrong · कुछ गड़बड़ हो गई"
          body="Your saved answers are safe. Tap to reload this screen. · आपके सहेजे गए उत्तर सुरक्षित हैं।"
          action="Try again · दोबारा कोशिश करें"
          onAction={retry}
        />
      </Screen>
    </SafeAreaProvider>
  );
}

function SessionStack() {
  const reduced = useReducedMotion();
  const { user } = useSession();
  return (
    <Stack screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'slide_from_right' }}>
      <Stack.Screen name="index" options={{ animation: 'none' }} />
      <Stack.Screen name="+not-found" />
      <Stack.Protected guard={!user}>
        <Stack.Screen name="(auth)" options={{ animation: reduced ? 'none' : 'fade' }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="onboarding" options={{ animation: reduced ? 'none' : 'fade', gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user?.onboarded}>
        <Stack.Screen name="(tabs)" options={{ animation: reduced ? 'none' : 'fade' }} />
        {STUDENT_ROUTES.map((name) => <Stack.Screen key={name} name={name} options={name === 'exam/[attemptId]' || name === 'duels/play' ? { gestureEnabled: false, animation: reduced ? 'none' : 'fade' } : undefined} />)}
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Retry only failures a retry can fix (no connection, timeout, overload). A 403/404/400 is the answer, not a glitch.
          queries: {
            retry: (failures, error) => failures < 2 && error instanceof ApiError && error.transient,
            staleTime: 45_000,
            gcTime: 10 * 60_000,
          },
        },
      }),
  );
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) void SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  // Do NOT block API bootstrap (loadTokens, /v1/app/config, /v1/me) behind 7 font downloads.
  return (
    <SafeAreaProvider
      style={{
        flex: 1,
        backgroundColor: obsidian.bg,
        ...(Platform.OS === 'web' ? ({ minHeight: '100dvh' } as object) : {}),
      }}
    >
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <Gate>
            <StatusBar style="auto" />
            <TelemetryBridge />
            <PushBridge />
            <RealtimeInvalidator queryClient={queryClient} />
            <AlertHost />
            <PetProvider><SessionStack /></PetProvider>
          </Gate>
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

