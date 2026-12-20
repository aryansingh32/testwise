import type { AuthResponse, LoginInput, MeDto, OnboardingInput, PublicAppConfig, RegisterInput } from '@testwise/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { currentLanguage, setAppLanguage, type AppLanguage } from '../i18n';
import { Platform } from 'react-native';
import { api, clearSession, loadTokens, saveSession, setSignedOutHandler } from './api';
import { firebaseSignOut } from './firebaseAuth';
import { registerForPush, unregisterPush } from './push';
import { storage } from './storage';

const PUBLIC_CONFIG_CACHE_KEY = 'tw_public_config_v1';

async function readCachedPublicConfig(): Promise<PublicAppConfig | null> {
  try {
    const raw = await storage.get(PUBLIC_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as PublicAppConfig) : null;
  } catch {
    return null;
  }
}

interface SessionValue {
  ready: boolean;
  user: MeDto | null;
  sessionUnavailable: boolean;
  sessionRecovering: boolean;
  config: PublicAppConfig | null;
  configError: boolean;
  language: AppLanguage;
  login(input: LoginInput): Promise<void>;
  /** Google / phone sign-in: exchange a Firebase ID token for our session. */
  loginWithFirebase(idToken: string): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>;
  onboard(input: OnboardingInput): Promise<void>;
  setLanguage(lang: AppLanguage): Promise<void>;
  reloadConfig(): Promise<void>;
  retrySession(): Promise<void>;
  refreshUser(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<MeDto | null>(null);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [sessionRecovering, setSessionRecovering] = useState(false);
  const [config, setConfig] = useState<PublicAppConfig | null>(null);
  const [configError, setConfigError] = useState(false);
  const [language, setLang] = useState<AppLanguage>(currentLanguage());
  const restoreInProgress = useRef<Promise<void> | null>(null);
  const languageRequestId = useRef(0);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = language === 'HI' ? 'hi' : 'en';
  }, [language]);

  const applyUser = useCallback((u: MeDto | null) => {
    setUser(u);
    setSessionUnavailable(false);
    if (u) {
      setAppLanguage(u.language);
      setLang(u.language);
      // Re-register the push token each session (no prompt here; Home asks once with an explanation).
      if (u.onboarded) void registerForPush(false);
    }
  }, []);

  const reloadConfig = useCallback(async () => {
    try {
      const next = await api<PublicAppConfig>('/v1/app/config', { auth: false });
      setConfig(next);
      setConfigError(false);
      void storage.set(PUBLIC_CONFIG_CACHE_KEY, JSON.stringify(next));
    } catch {
      setConfigError(true);
    }
  }, []);

  const restoreUser = useCallback((): Promise<void> => {
    if (restoreInProgress.current) return restoreInProgress.current;
    const pending = (async () => {
      setSessionRecovering(true);
      try {
        applyUser(await api<MeDto>('/v1/me'));
      } catch {
        // A rejected refresh clears the saved tokens. A transient failure leaves them in place,
        // so keep the user on a recovery screen instead of sending them to sign-in.
        if (await loadTokens()) setSessionUnavailable(true);
        else setSessionUnavailable(false);
      } finally {
        setSessionRecovering(false);
        restoreInProgress.current = null;
      }
    })();
    restoreInProgress.current = pending;
    return pending;
  }, [applyUser]);

  useEffect(() => {
    setSignedOutHandler(() => {
      setUser(null);
      setSessionUnavailable(false);
      qc.clear();
    });
    void (async () => {
      const [hasTokens, cachedCfg] = await Promise.all([
        loadTokens().then(Boolean),
        readCachedPublicConfig(),
      ]);
      if (cachedCfg) {
        // Hydrate public non-secret config immediately so cold refresh doesn't block behind 76 KB config fetch.
        setConfig(cachedCfg);
        setConfigError(false);
        void reloadConfig();
        if (hasTokens) await restoreUser();
      } else {
        await Promise.all([
          reloadConfig(),
          hasTokens ? restoreUser() : Promise.resolve(),
        ]);
      }
      setReady(true);
    })();
  }, [qc, reloadConfig, restoreUser]);

  const onAuth = useCallback(
    async (r: AuthResponse) => {
      await saveSession(r);
      // Keep the language picked before sign-up if the account has never chosen one.
      applyUser(r.user);
    },
    [applyUser],
  );

  const value = useMemo<SessionValue>(
    () => ({
      ready,
      user,
      sessionUnavailable,
      sessionRecovering,
      config,
      configError,
      language,
      reloadConfig,
      async retrySession() {
        if (!(await loadTokens())) {
          setSessionUnavailable(false);
          return;
        }
        await restoreUser();
      },
      async refreshUser() {
        applyUser(await api<MeDto>('/v1/me'));
      },
      async login(input) {
        await onAuth(await api<AuthResponse>('/v1/auth/login', { method: 'POST', body: input, auth: false }));
      },
      async loginWithFirebase(idToken) {
        const r = await api<AuthResponse>('/v1/auth/firebase', { method: 'POST', body: { idToken }, auth: false });
        await saveSession(r);
        applyUser(r.user);
      },
      async register(input) {
        const r = await api<AuthResponse>('/v1/auth/register', { method: 'POST', body: input, auth: false });
        await saveSession(r);
        // New accounts adopt the language chosen on the intro screens.
        applyUser(r.user);
        if (language !== r.user.language) {
          try {
            applyUser(await api<MeDto>('/v1/me/preferences', { method: 'PATCH', body: { language } }));
          } catch {
            // Registration has already succeeded. Keep the chosen language for onboarding,
            // where the preference is saved with the rest of the account setup.
            setAppLanguage(language);
            setLang(language);
          }
        }
      },
      async logout() {
        // Remote cleanup must not trap a student in a session when offline.
        await Promise.allSettled([unregisterPush(), firebaseSignOut()]);
        await clearSession();
        setUser(null);
        setSessionUnavailable(false);
        qc.clear();
      },
      async onboard(input) {
        applyUser(await api<MeDto>('/v1/me/onboarding', { method: 'PATCH', body: input }));
        void qc.invalidateQueries();
      },
      async setLanguage(lang) {
        if (lang === language) return;
        const requestId = ++languageRequestId.current;
        const previous = language;
        setAppLanguage(lang);
        setLang(lang);
        if (user) {
          try {
            const updated = await api<MeDto>('/v1/me/preferences', { method: 'PATCH', body: { language: lang } });
            if (requestId === languageRequestId.current) applyUser(updated);
          } catch (error) {
            if (requestId === languageRequestId.current) {
              setAppLanguage(previous);
              setLang(previous);
            }
            throw error;
          }
        }
      },
    }),
    [ready, user, sessionUnavailable, sessionRecovering, config, configError, language, reloadConfig, restoreUser, onAuth, applyUser, qc],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession outside SessionProvider');
  return ctx;
}
