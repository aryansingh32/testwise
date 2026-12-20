/**
 * PetProvider — Context-aware companion lifecycle, motion trajectory, micro-event
 * engine, bilingual dialogue, notification reactions, behavioral psychology tracking,
 * auto-scroll walkthroughs and integrated support flow.
 */
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import {
  isPetDarkRoute,
  normalizePetRoute,
  PET_DEFAULT_CONFIG,
  PET_DEFAULT_PREFERENCES,
  PET_PEEK_ZONES,
  petCohort,
  petRouteMatches,
  petRouteMode,
  resolvePetPageEntry,
  type PetConfig,
  type PetContextDto,
  type PetPeekZone,
  type PetPreferences,
  type PetTutorial,
  type TicketDto,
  type UserPsychologyProfile,
} from '@testwise/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, usePathname } from 'expo-router';
import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  AppState,
  Dimensions,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useAnimatedValue, useAnimatedValueXY } from '../lib/animated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../components/Motion';
import { AppText } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { useSession } from '../lib/session';
import { storage } from '../lib/storage';
import { setTelemetryConsent, setTelemetryPageContext, trackTelemetryFunnel } from '../lib/telemetry';
import { resolveUserLevel } from '../lib/progression';
import { arena, light, palette, semanticColor } from '../theme/tokens';
import { PetAnimation, warmPetSequences } from './PetAnimation';
import {
  PetBubble,
  type PetMessageCard,
  type PetQuickReply,
  type PetRecommendation,
  type PetStarterQuestItem,
  type SupportTicketPayload,
} from './PetBubble';
import { AnchorContext, PetAnchorRegistry, type Rect } from './anchors';
import { type AnimationName, manifest } from './assets';
import { PetBehaviorEngine, animationForState } from './behavior';
import { evaluatePetDecision, type PetDecisionResult } from './decisionEngine';
import { PetEventQueue, type PetMicroEvent } from './events';
import {
  answerQuickSupportQuestion,
  buildContextualAssistantView,
  buildPaymentFailureEvent,
  buildPaymentSuccessEvent,
  buildShortfallEvent,
  deriveArenaPageContextEvents,
  deriveContextEvents,
  deriveHomePageContextEvents,
  deriveStorePageContextEvents,
  knowledgeForRoute,
  pageLabel,
  renderPetTemplate,
  ruleById,
  type PetContextualQuickReply,
} from './intelligence';
import { subscribePetIntent, type PetCoinShortfallIntent } from './intent';
import {
  beside,
  dockPosition,
  fallbackBubblePlacement,
  hidingSlideTargetX,
  isLeftPeekZone,
  peekZoneY,
  rightEdgePeekX,
  speechPlacement,
  visible,
} from './position';
import { createPetRng } from './rng';
import { subscribePetScrollActivity } from './scroll';
import {
  advanceCoinStage,
  createInitialBehaviorProfile,
  dismissCategory,
  normalizeBehaviorProfile,
  recordAnchorInteraction,
  recordConversion,
  recordRecommendationFollowed,
  recordRecommendationShown,
  recordRouteVisit,
  recordShare,
  updateLearningTrends,
  type PetBehaviorProfile,
} from './tracker';
import {
  buildPsychologyProfile,
  clearPsychologyProfile,
  fetchPsychologyProfile,
  syncPsychologyProfile,
  updateProfileIncrementally,
} from './psychologyProfiler';
import {
  initRevenueCapTracking,
  recordCampaignDismissal,
  recordCampaignImpression,
  resetRevenueSessionCaps,
  selectRevenueActions,
  type RevenueAction,
} from './revenueOptimizer';
import {
  disposeCollectiveLearning,
  initializeCollectiveLearning,
  recordAnalyticsEvent,
  setCollectiveTelemetryConsent,
  type CollectiveLearningModel,
} from './collectiveLearning';
import { canShowCommercial } from './promotionPolicy';

type History = Record<string, string>;
type PetApi = { help: () => void; available: boolean };
type HideReason =
  | 'none'
  | 'user_dismissed'
  | 'preference_disabled'
  | 'blocked_route'
  | 'backgrounded'
  | 'natural_retreat'
  | 'initialising';

const JUMP_ARC_TOTAL_MS = manifest.animations.Jump_and_Landing.frames.reduce((s, f) => s + f.durationMs, 0);
const JUMP_TAKEOFF_DELAY_MS = 130;
const JUMP_ASCENT_MS = 340;
const JUMP_DESCENT_MS = 380;
const WALK_CYCLE_MS = manifest.animations.Walking.frames.reduce((s, f) => s + f.durationMs, 0);
const HIDE_TOTAL_MS = manifest.animations.Corner_Hiding.frames.reduce((s, f) => s + f.durationMs, 0);
const PEEK_TOTAL_MS = manifest.animations.Corner_Peeking.frames.reduce((s, f) => s + f.durationMs, 0);

const TAB_RAIL_ROUTES = new Set(['/home', '/arena', '/tests', '/store', '/profile']);

function responsiveSize(windowWidth: number, assetConfig?: PetConfig['assetConfig']): number {
  const isDesktop = Platform.OS === 'web' && windowWidth >= 768;
  const raw = isDesktop ? (assetConfig?.scaleDesktop ?? 96) : (assetConfig?.scaleMobile ?? 80);
  return Math.max(56, Math.min(140, Math.round(raw)));
}

function safeAnimation(requested: AnimationName, assetConfig?: PetConfig['assetConfig']): AnimationName {
  if (assetConfig?.disabledAnimations?.includes(requested)) {
    if (!assetConfig.disabledAnimations.includes('Idle_and_Blinking')) return 'Idle_and_Blinking';
  }
  return requested;
}

function walkDuration(from: { x: number; y: number }, to: { x: number; y: number }, speed: number): number {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const safeSpeed = Math.max(0.25, speed);
  return Math.max(320, Math.min(2400, Math.round((Math.max(dist, 60) / 220) * 1000 / safeSpeed)));
}

function createDeliveryId(): string {
  return `dlv_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// Session ID for analytics (consistently generated once and persisted across calls)
let sessionIdCache: string | null = null;
let sessionInitPromise: Promise<string> | null = null;

function createSessionId(): string {
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

async function initSessionId(): Promise<string> {
  if (sessionIdCache) return sessionIdCache;
  if (sessionInitPromise) return sessionInitPromise;
  sessionInitPromise = (async () => {
    try {
      const stored = await storage.get('pet_session_id');
      if (stored) {
        sessionIdCache = stored;
        return stored;
      }
    } catch {}
    const nextId = sessionIdCache ?? createSessionId();
    sessionIdCache = nextId;
    try {
      await storage.set('pet_session_id', nextId);
    } catch {}
    return nextId;
  })().finally(() => {
    sessionInitPromise = null;
  });
  return sessionInitPromise;
}

function getSessionIdSync(): string {
  if (sessionIdCache) return sessionIdCache;
  const nextId = createSessionId();
  sessionIdCache = nextId;
  void storage.set('pet_session_id', nextId).catch(() => undefined);
  return nextId;
}

function revenueClickEventName(action: RevenueAction): string {
  if (action.campaignId) return 'campaign_clicked';
  switch (action.type) {
    case 'topup':
      return 'topup_clicked';
    case 'contest_entry':
      return 'contest_clicked';
    case 'duel':
      return 'duel_clicked';
    case 'referral':
      return 'referral_clicked';
    case 'series_purchase':
      return 'premium_series_viewed';
    default:
      return 'recommendation_followed';
  }
}

function isEditableFocused(): boolean {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

function isEdgeUiAnchor(anchorId: string): boolean {
  return anchorId.startsWith('nav.') || anchorId === 'home.coins' || anchorId === 'home.notifications' || anchorId === 'contest.action';
}

function normalizeArenaSubTab(raw?: string | null): string {
  const v = (raw ?? '').toLowerCase();
  if (v === 'coin' || v === 'stake_duel' || v === 'stake') return 'stake_duel';
  if (v === 'duels' || v === 'quiz_battle') return 'quiz_battle';
  if (v === 'tournaments' || v === 'test_wars') return 'test_wars';
  if (v === 'leagues' || v === 'leaderboard') return 'leaderboard';
  return v;
}

function eventForAnchorClick(anchorId: string): string | null {
  if (anchorId === 'home.referral' || anchorId === 'wallet.referral' || anchorId === 'referral.overview') return 'referral_clicked';
  if (anchorId === 'home.coins' || anchorId === 'home.topup' || anchorId === 'wallet.actions' || anchorId === 'store.wallet') return 'topup_clicked';
  if (anchorId === 'home.event_ads' || anchorId === 'home.banners' || anchorId === 'store.carousel') return 'ad_clicked';
  if (anchorId === 'home.contest' || anchorId === 'arena.list' || anchorId === 'contest.action') return 'contest_clicked';
  if (anchorId === 'home.battle' || anchorId === 'home.stake' || anchorId === 'duel.find' || anchorId === 'duel.challenge' || anchorId === 'coin.offers') return 'duel_clicked';
  if (anchorId.startsWith('store.') || anchorId.startsWith('series.')) return 'premium_series_viewed';
  return 'element_clicked';
}

export interface PetPageOptions {
  route: string;
  pageKey?: string;
  subTab?: string;
  viewState?: string;
  scrollKey?: string;
  dark?: boolean;
  mode?: 'blocked' | 'quiet_help_only' | 'contextual_full';
}

type PetPageController = {
  registerPage: (token: string, opts: PetPageOptions) => void;
  clearPage: (token: string) => void;
};

const PetContext = createContext<PetApi>({ help: () => {}, available: false });
const PetOptionalContext = createContext<PetApi | null>(null);
const PetPageControllerContext = createContext<PetPageController | null>(null);

export function usePetOptional(): PetApi | null {
  return useContext(PetOptionalContext);
}

/** Whether Pet guidance (companion + header guide triggers) is active for the current user/admin config/route. */
export function usePetAvailable(): boolean {
  return useContext(PetContext).available;
}

/**
 * Declares active route, sub-tab, view-state, scroll container key, theme, and companion mode
 * for the focused screen so multi-tab anchoring, scroll clipping, telemetry, and guidance stay scoped.
 */
export function usePetPage(opts: PetPageOptions): void {
  const controller = useContext(PetPageControllerContext);
  const token = useId();
  const normRoute = normalizePetRoute(opts.route || '/');
  const { pageKey, subTab, viewState, scrollKey, dark, mode } = opts;

  useFocusEffect(
    useCallback(() => {
      if (!controller) return undefined;
      controller.registerPage(token, {
        route: normRoute,
        pageKey,
        subTab,
        viewState,
        scrollKey,
        dark,
        mode,
      });
      return () => {
        controller.clearPage(token);
      };
    }, [controller, token, normRoute, pageKey, subTab, viewState, scrollKey, dark, mode]),
  );
}

export function PetHelpButton({
  dark = false,
  compact,
  label = false,
}: {
  dark?: boolean;
  compact?: boolean;
  label?: boolean;
}) {
  const { help, available } = useContext(PetContext);
  const { t } = useTranslation();
  const path = usePathname();
  const { width } = useWindowDimensions();
  if (!available) return null;
  const onDark = dark || isPetDarkRoute(path);
  const showLabel = compact === false || (label && width >= 768 && compact !== true);
  return (
    <Pressable
      onPress={help}
      accessibilityRole="button"
      accessibilityLabel={t('pet.pageGuideButton')}
      testID="pet-help-button"
      hitSlop={4}
      style={({ pressed }) => [
        showLabel ? petHelpStyles.pill : petHelpStyles.circle,
        onDark ? petHelpStyles.darkSurface : petHelpStyles.lightSurface,
        pressed && { opacity: 0.72 },
      ]}
    >
      <Ionicons name="compass-outline" size={18} color={onDark ? arena.primary : '#92400E'} />
      {showLabel ? (
        <AppText size={12} weight="bold" color={onDark ? arena.primary : '#92400E'} numberOfLines={1}>
          {t('pet.pageGuideButton')}
        </AppText>
      ) : null}
    </Pressable>
  );
}

const petHelpStyles = StyleSheet.create({
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pill: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexShrink: 0,
  },
  lightSurface: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  darkSurface: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderColor: 'rgba(255,255,255,0.18)',
  },
});

class PetBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function PetProvider({ children }: { children: ReactNode }) {
  const { user, config } = useSession();
  const [anchors] = useState(() => new PetAnchorRegistry());
  const [help, setHelp] = useState<() => void>(() => () => {});
  const [companionAvailable, setCompanionAvailable] = useState<boolean | null>(null);
  const [pageContext, setPageContext] = useState<PetPageOptions | null>(null);
  const activePageTokenRef = useRef<string | null>(null);

  const registerPage = useCallback((token: string, opts: PetPageOptions) => {
    activePageTokenRef.current = token;
    setPageContext((prev) => {
      if (
        prev &&
        prev.route === opts.route &&
        prev.pageKey === opts.pageKey &&
        prev.subTab === opts.subTab &&
        prev.viewState === opts.viewState &&
        prev.scrollKey === opts.scrollKey &&
        prev.dark === opts.dark &&
        prev.mode === opts.mode
      ) {
        return prev;
      }
      return opts;
    });
  }, []);

  const clearPage = useCallback((token: string) => {
    if (activePageTokenRef.current === token) {
      activePageTokenRef.current = null;
      setPageContext(null);
    }
  }, []);

  const initialAvailable = Boolean(user) && (config?.['pet.published']?.enabled ?? true);
  const available = Boolean(user) && (companionAvailable ?? initialAvailable);
  const pageController = useMemo(() => ({ registerPage, clearPage }), [registerPage, clearPage]);
  const value = useMemo(() => ({ help: () => help(), available }), [help, available]);
  return (
    <AnchorContext.Provider value={anchors}>
      <PetPageControllerContext.Provider value={pageController}>
        <PetContext.Provider value={value}>
          <PetOptionalContext.Provider value={value}>
            {children}
            <PetBoundary>
              <Companion
                anchors={anchors}
                registerHelp={setHelp}
                registerAvailable={setCompanionAvailable}
                pageContext={pageContext}
              />
            </PetBoundary>
          </PetOptionalContext.Provider>
        </PetContext.Provider>
      </PetPageControllerContext.Provider>
    </AnchorContext.Provider>
  );
}

function Companion({
  anchors,
  registerHelp,
  registerAvailable,
  pageContext,
}: {
  anchors: PetAnchorRegistry;
  registerHelp: (fn: () => () => void) => void;
  registerAvailable: (avail: boolean) => void;
  pageContext: PetPageOptions | null;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { user, config, language, reloadConfig } = useSession();
  const userId = user?.id;
  const path = usePathname();
  const hi = language === 'HI';

  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [measuredRoot, setMeasuredRoot] = useState<{ w: number; h: number } | null>(null);
  const width =
    measuredRoot && measuredRoot.w > 0
      ? measuredRoot.w
      : Platform.OS === 'web'
        ? Math.min(window.width, 1180)
        : window.width;
  const height = measuredRoot && measuredRoot.h > 0 ? measuredRoot.h : window.height;
  const offset = Platform.OS === 'web' ? Math.max(0, (window.width - width) / 2) : 0;

  const [engine] = useState(() => new PetBehaviorEngine());
  const [eventQueue] = useState(() => new PetEventQueue());
  const [rng] = useState(() => createPetRng());
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);

  const jumpStart = useRef({ x: 0, y: 0 });
  const pointing = useRef<'POINTING_LEFT' | 'POINTING_RIGHT'>('POINTING_LEFT');
  const rootOrigin = useRef({ x: offset, y: 0 });
  const root = useRef<View>(null);
  const petTriggerRef = useRef<View>(null);
  const tutorialRef = useRef<PetTutorial | null>(null);
  const currentPath = useRef(path);
  const appearances = useRef(0);
  const lastAppearance = useRef(0);
  const unsolicitedShownRef = useRef(0);
  const lastUnsolicitedAtRef = useRef(0);
  const sessionPromosShownRef = useRef(0);
  const activeShortfallRef = useRef<PetCoinShortfallIntent | null>(null);
  const recordedExpiredIdsRef = useRef<Set<string>>(new Set());
  const greetingStatusRef = useRef<'idle' | 'pending' | 'done'>('idle');
  const pendingHomeTutorialRef = useRef(false);
  const pendingReplayStepRef = useRef<PetTutorial | null>(null);
  const pendingTourRef = useRef<{
    step: PetTutorial;
    targetRoute: string;
    targetSubTab?: string;
    targetAnchorId?: string;
    createdAt: number;
  } | null>(null);
  const [pendingTourVersion, setPendingTourVersion] = useState(0);
  const [pendingTourUi, setPendingTourUi] = useState<{
    step: PetTutorial;
    targetRoute: string;
    targetSubTab?: string;
    targetAnchorId?: string;
  } | null>(null);
  const [uiIntelligence, setUiIntelligence] = useState<{
    revenueActions: RevenueAction[];
    decision: PetDecisionResult | null;
    psychologyProfile: UserPsychologyProfile | null;
  }>({ revenueActions: [], decision: null, psychologyProfile: null });
  const weeklyPromosShownRef = useRef(0);
  const weeklyPromoWeekStartRef = useRef(0);
  const sessionStartedAtRef = useRef(0);
  const menuShownLoggedRef = useRef(false);
  const lastDecisionRef = useRef<PetDecisionResult | null>(null);
  const [supportComposePrefill, setSupportComposePrefill] = useState<{ subject?: string; view?: 'overview' | 'compose' | 'confirm' }>({});
  const dynamicGuideMapRef = useRef<Map<string, PetTutorial>>(new Map());
  const [activeGuideSteps, setActiveGuideSteps] = useState<string[]>([]);
  const autoScrolledStepRef = useRef('');
  const walkDurationRef = useRef(WALK_CYCLE_MS);
  const walkStartedAtRef = useRef(0);
  const walkDestRef = useRef<{ x: number; y: number } | null>(null);
  const activeWalkStopRef = useRef<(() => void) | null>(null);
  const walkedTargetKeyRef = useRef('');
  const pendingWalkActionRef = useRef<{ nextState: 'IDLE' | 'POINTING_LEFT' | 'POINTING_RIGHT' | 'THINKING' | 'HIDING' } | null>(null);
  const thinkingReqIdRef = useRef(0);
  const pendingMessageRef = useRef<PetMessageCard | null>(null);
  const thinkingActionRef = useRef<'message' | 'support'>('message');
  const peekReturnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastContextFetchRef = useRef(0);
  const contextInflightRef = useRef<Promise<PetContextDto | null> | null>(null);
  const lastRuntimeSyncRef = useRef(0);
  const contextLoadedRef = useRef(false);
  const seenUnreadIdsRef = useRef<Set<string>>(new Set());
  const skippedNotifIdsRef = useRef<Set<string>>(new Set());
  const prevContextRef = useRef<PetContextDto | null>(null);
  const contextBaselineDoneRef = useRef(false);
  const wasBlockedRef = useRef(false);
  const prevXp = useRef<number | null>(null);
  const lastCelebratedLevelRef = useRef<number | null>(null);
  const prevAcc = useRef<string | undefined>(undefined);
  const prevPeekZoneRef = useRef<PetPeekZone>('lower-right');
  const ranPathKeyRef = useRef<string>('');
  const lastTrackedRouteRef = useRef<string>('');
  const behaviorProfileRef = useRef<PetBehaviorProfile>(createInitialBehaviorProfile());
  const eventVariantMapRef = useRef<Map<string, string>>(new Map());
  const activeDeliveryRef = useRef<{
    deliveryId: string;
    sourceKind: string;
    sourceId: string;
    campaignId?: string;
    variantId?: string;
    actionId?: string;
  } | null>(null);

  const [hideReasonState, setHideReasonState] = useState<HideReason>('initialising');
  const hideReasonRef = useRef<HideReason>('initialising');
  const setHideReason = useCallback((r: HideReason) => {
    hideReasonRef.current = r;
    setHideReasonState(r);
  }, []);

  const [prefs, setPrefs] = useState<PetPreferences>(PET_DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [history, setHistory] = useState<History>({});
  const [petContext, setPetContext] = useState<PetContextDto | null>(null);
  const userXp = user?.xp;
  const ctxXp = petContext?.user.xp;
  const [behaviorProfile, setBehaviorProfile] = useState<PetBehaviorProfile>(() => createInitialBehaviorProfile());
  const [active, setActive] = useState(() =>
    Platform.OS === 'web'
      ? typeof document === 'undefined' || document.visibilityState !== 'hidden'
      : AppState.currentState === 'active',
  );
  const [thinkingPending, setThinkingPending] = useState(false);

  const [bubbleHeight, setBubbleHeight] = useState(140);
  const [destination, setDestination] = useState({ x: 0, y: 0 });
  const [menu, setMenu] = useState(false);
  const [supportFromMenu, setSupportFromMenu] = useState(false);
  const [tutorial, setTutorial] = useState<PetTutorial | null>(null);
  const [target, setTarget] = useState<Rect | null>(null);
  const [targetOffscreen, setTargetOffscreen] = useState(false);
  const [messageCard, setMessageCard] = useState<PetMessageCard | null>(null);
  const [activeEvent, setActiveEvent] = useState<PetMicroEvent | null>(null);
  const [peekZone, setPeekZone] = useState<PetPeekZone>('lower-right');

  const [supportOpen, setSupportOpen] = useState(false);
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [supportSuccessId, setSupportSuccessId] = useState<string | null>(null);

  // Merge runtimeSettings from GET /v1/pet/context on top of config['pet.published']
  // so redacted public config never strips runtime behavior and kill switches apply immediately.
  const baseSettings = config?.['pet.published'] ?? PET_DEFAULT_CONFIG;
  const rt = petContext?.runtimeSettings;
  const killSwitchOff = petContext?.companionEnabled === false || rt?.enabled === false;
  const settings = useMemo<PetConfig>(() => {
    if (!rt && petContext?.companionEnabled === undefined) return baseSettings;
    return {
      ...baseSettings,
      ...(rt
        ? {
            enabled: rt.enabled,
            promotionsEnabled: rt.promotionsEnabled,
            recommendations: rt.recommendations,
            celebrate: rt.celebrate,
            peekingEnabled: rt.peekingEnabled,
            autonomyEnabled: rt.autonomyEnabled,
            notificationsEnabled: rt.notificationsEnabled,
            scrollSuggestionsEnabled: rt.scrollSuggestionsEnabled,
            supportEnabled: rt.supportEnabled,
            speed: rt.speed,
            greetingHours: rt.greetingHours,
            greetingDelayMs: rt.greetingDelayMs,
            alwaysGreetOnOpen: rt.alwaysGreetOnOpen,
            cooldownSeconds: rt.cooldownSeconds,
            maxAppearances: rt.maxAppearances,
            maxUnsolicitedPerSession: rt.maxUnsolicitedPerSession,
            minSecondsBetweenUnsolicited: rt.minSecondsBetweenUnsolicited,
            maxPromotionsPerDay: rt.maxPromotionsPerDay,
            maxPromotionsPerSession: rt.maxPromotionsPerSession,
            quietAfterDismissals: rt.quietAfterDismissals,
            idleSeconds: rt.idleSeconds,
            idlePeekSeconds: rt.idlePeekSeconds,
            peekProbability: rt.peekProbability,
            dock: rt.dock,
            rolloutPercent: rt.rolloutPercent,
            peekZones: rt.peekZones?.length ? rt.peekZones : baseSettings.peekZones,
            safeZones: (rt.safeZones?.length ? rt.safeZones : baseSettings.safeZones) as PetConfig['safeZones'],
            ...(rt.arbitration ? { arbitration: rt.arbitration } : {}),
            ...(rt.assetConfig ? { assetConfig: rt.assetConfig } : {}),
            ...(rt.analyticsEnabled !== undefined
              ? { analytics: { ...baseSettings.analytics, enabled: rt.analyticsEnabled } }
              : {}),
            ...(rt.psychologyEnabled !== undefined
              ? { psychologyProfiling: { ...baseSettings.psychologyProfiling, enabled: rt.psychologyEnabled } }
              : {}),
            ...(rt.collectiveEnabled !== undefined
              ? { collectiveLearning: { ...baseSettings.collectiveLearning, enabled: rt.collectiveEnabled } }
              : {}),
            ...(rt.revenueEnabled !== undefined
              ? { revenueOptimization: { ...baseSettings.revenueOptimization, enabled: rt.revenueEnabled } }
              : {}),
          }
        : {}),
      ...(killSwitchOff ? { enabled: false } : {}),
    };
  }, [baseSettings, rt, killSwitchOff, petContext?.companionEnabled]);

  const size = responsiveSize(width, settings.assetConfig);

  // ===== NEW INTELLIGENCE STATE =====
  const psychologyProfileRef = useRef<UserPsychologyProfile | null>(null);
  const collectiveModelRef = useRef<CollectiveLearningModel | null>(null);
  const revenueActionsRef = useRef<RevenueAction[]>([]);
  const intelligenceInitializedRef = useRef(false);
  const intelligenceInitPromiseRef = useRef<Promise<void> | null>(null);

  const effectivePageCtx = useMemo(() => {
    if (!pageContext) return null;
    return petRouteMatches(pageContext.route, path) ? pageContext : null;
  }, [pageContext, path]);

  const activeRoute = effectivePageCtx?.route ?? path;
  const activeSubTab = effectivePageCtx?.subTab;
  const activeViewState = effectivePageCtx?.viewState;
  const activeScrollKey = effectivePageCtx?.scrollKey;

  const position = useAnimatedValueXY({ x: 0, y: 0 });
  const visualScale = useAnimatedValue(1);
  const dark = effectivePageCtx?.dark !== undefined ? effectivePageCtx.dark : isPetDarkRoute(path);
  const routeMode = effectivePageCtx?.mode !== undefined ? effectivePageCtx.mode : petRouteMode(path);
  const quietOnly = routeMode === 'quiet_help_only';
  const hasNavRail = width >= 768 && TAB_RAIL_ROUTES.has(path);

  const duelQuestionActive = useSyncExternalStore(
    useCallback((listener) => anchors.onRegister(() => listener()), [anchors]),
    () => path === '/duels/play' && (anchors.has('duel.question.timer') || anchors.has('duel.question.card')),
    () => false,
  );

  const systemReducedMotion = useReducedMotion();
  const motionReduced = systemReducedMotion || prefs.reducedMotion;
  const spritePaused = motionReduced || !active || prefs.paused;

  const prevStateForScaleRef = useRef(state.state);
  useEffect(() => {
    const prev = prevStateForScaleRef.current;
    prevStateForScaleRef.current = state.state;
    if (motionReduced) {
      visualScale.setValue(1);
      return;
    }
    if (state.state === 'CELEBRATING' && prev !== 'CELEBRATING') {
      Animated.sequence([
        Animated.timing(visualScale, {
          toValue: 1.05,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== 'web',
          isInteraction: false,
        }),
        Animated.timing(visualScale, {
          toValue: 1,
          duration: 240,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: Platform.OS !== 'web',
          isInteraction: false,
        }),
      ]).start();
    } else if (state.state !== 'CELEBRATING') {
      visualScale.setValue(1);
    }
  }, [state.state, motionReduced, visualScale]);

  const explicitBlockedRoute =
    routeMode === 'blocked' || /^\/(exam|tournament\/[^/]+\/(join|register|entry))(\/|$)/.test(path);
  const petAvailable =
    Boolean(user) &&
    settings.enabled &&
    !explicitBlockedRoute &&
    !duelQuestionActive &&
    petCohort(user?.id ?? '', settings.experiment) < settings.rolloutPercent;
  const blocked =
    !petAvailable ||
    (!active && Platform.OS !== 'web');

  useEffect(() => {
    registerAvailable(petAvailable);
  }, [registerAvailable, petAvailable]);

  const dock = useMemo(
    () => dockPosition(width, height, size, settings.dock === 'left', insets.bottom, hasNavRail),
    [width, height, size, settings.dock, insets.bottom, hasNavRail],
  );

  const destinationRef = useRef(destination);
  useEffect(() => {
    destinationRef.current = destination;
  }, [destination]);

  // Persistent cross-page context memory so Twi always knows where it came from,
  // what tips were dismissed/seen, and what revenue step to gently offer next.
  interface PetNavMemory {
    lastRoute: string | null;
    lastSubTab: string | null;
    visitedRoutes: string[];
    dismissedTipIds: string[];
    seenWelcomeGuide: boolean;
    lastProactiveAt: number;
    lastDraggedAwayAt: number;
  }
  const navMemoryRef = useRef<PetNavMemory>({
    lastRoute: null,
    lastSubTab: null,
    visitedRoutes: [],
    dismissedTipIds: [],
    seenWelcomeGuide: false,
    lastProactiveAt: 0,
    lastDraggedAwayAt: 0,
  });
  const [navMemoryUi, setNavMemoryUi] = useState<PetNavMemory>(() => ({
    lastRoute: null,
    lastSubTab: null,
    visitedRoutes: [],
    dismissedTipIds: [],
    seenWelcomeGuide: false,
    lastProactiveAt: 0,
    lastDraggedAwayAt: 0,
  }));

  const persistNavMemory = useCallback(
    (patch: Partial<PetNavMemory>) => {
      const next: PetNavMemory = {
        ...navMemoryRef.current,
        ...patch,
      };
      navMemoryRef.current = next;
      setNavMemoryUi(next);
      if (userId) void storage.set(`pet_nav_memory_${userId}`, JSON.stringify(next));
    },
    [userId],
  );

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void storage.get(`pet_nav_memory_${userId}`).then((raw) => {
      if (!alive || !raw) return;
      try {
        const parsed = JSON.parse(raw) as Partial<PetNavMemory>;
        const hydrated: PetNavMemory = {
          lastRoute: typeof parsed.lastRoute === 'string' ? parsed.lastRoute : null,
          lastSubTab: typeof parsed.lastSubTab === 'string' ? parsed.lastSubTab : null,
          visitedRoutes: Array.isArray(parsed.visitedRoutes) ? parsed.visitedRoutes.slice(-12) : [],
          dismissedTipIds: Array.isArray(parsed.dismissedTipIds) ? parsed.dismissedTipIds.slice(-40) : [],
          seenWelcomeGuide: Boolean(parsed.seenWelcomeGuide),
          lastProactiveAt: typeof parsed.lastProactiveAt === 'number' ? parsed.lastProactiveAt : 0,
          lastDraggedAwayAt: typeof parsed.lastDraggedAwayAt === 'number' ? parsed.lastDraggedAwayAt : 0,
        };
        navMemoryRef.current = hydrated;
        setNavMemoryUi(hydrated);
      } catch {}
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  // Full-viewport draggable mascot with guaranteed run-back physics on release (Web pointer + Native PanResponder).
  const dragStartRef = useRef({ x: 0, y: 0 });
  const dragPosRef = useRef({ x: 0, y: 0 });
  const movedRef = useRef(false);
  const runBackFlipLeftRef = useRef(false);
  const [runBackFlipLeft, setRunBackFlipLeft] = useState(false);
  const dragSuppressClickUntilRef = useRef(0);
  const dragRunBackAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const sizeRef = useRef(size);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);

  const moveRef = useRef<(to: { x: number; y: number }, duration?: number, linear?: boolean) => () => void>(() => () => {});
  const dockRef = useRef(dock);
  const widthRef = useRef(width);
  const heightRef = useRef(height);
  const insetsTopRef = useRef(insets.top);
  const insetsBottomRef = useRef(insets.bottom);
  const motionReducedRef = useRef(motionReduced);
  const settingsRef = useRef(settings);
  const historyRef = useRef(history);
  const availableRef = useRef<PetTutorial[]>([]);
  const pathRef = useRef(path);
  const blockedRef = useRef(blocked);
  const quietOnlyRef = useRef(quietOnly);
  const hasNavRailRef = useRef(hasNavRail);
  const explicitBlockedRouteRef = useRef(explicitBlockedRoute);
  const prefsRef = useRef(prefs);
  const hiRef = useRef(hi);
  const petContextRef = useRef(petContext);
  const appConfigRef = useRef(config);
  const activeRouteRef = useRef(activeRoute);
  const activeSubTabRef = useRef(activeSubTab);
  const activeViewStateRef = useRef(activeViewState);

  useEffect(() => {
    dockRef.current = dock;
    widthRef.current = width;
    heightRef.current = height;
    insetsTopRef.current = insets.top;
    insetsBottomRef.current = insets.bottom;
    motionReducedRef.current = motionReduced;
    settingsRef.current = settings;
    historyRef.current = history;
    pathRef.current = path;
    blockedRef.current = blocked;
    quietOnlyRef.current = quietOnly;
    hasNavRailRef.current = hasNavRail;
    explicitBlockedRouteRef.current = explicitBlockedRoute;
    prefsRef.current = prefs;
    hiRef.current = hi;
    petContextRef.current = petContext;
    appConfigRef.current = config;
    behaviorProfileRef.current = behaviorProfile;
    activeRouteRef.current = activeRoute;
    activeSubTabRef.current = activeSubTab;
    activeViewStateRef.current = activeViewState;
  }, [dock, width, height, insets.top, insets.bottom, motionReduced, settings, history, path, blocked, quietOnly, hasNavRail, explicitBlockedRoute, prefs, hi, petContext, config, behaviorProfile, activeRoute, activeSubTab, activeViewState]);

  // Synchronize anchor registry & client telemetry with active screen/sub-tab/scroll-container context.
  useEffect(() => {
    anchors.setActiveContext({
      route: activeRoute,
      subTab: activeSubTab,
      scrollKey: activeScrollKey,
    });
    setTelemetryPageContext(activeRoute, activeSubTab);
  }, [anchors, activeRoute, activeSubTab, activeScrollKey]);

  const overlayOpenRef = useRef(false);
  useEffect(() => {
    overlayOpenRef.current = Boolean(menu || tutorial || messageCard || supportOpen);
  }, [menu, tutorial, messageCard, supportOpen]);

  // Initialize session ID on mount
  useEffect(() => {
    void initSessionId();
  }, []);

  const canSendTelemetry = useCallback(
    () =>
      Boolean(
        userId &&
          prefsRef.current.telemetryConsent !== false &&
          petContextRef.current?.runtimeSettings?.analyticsEnabled !== false,
      ),
    [userId],
  );

  const track = useCallback(
    (
      event: string,
      tutorialId?: string,
      dedupeKey?: string,
      meta?: Record<string, string | number | boolean | null>,
      extra?: { campaignId?: string; variantId?: string; deliveryId?: string },
    ) => {
      if (!canSendTelemetry()) return;
      const rawRoute = pathRef.current || '/';
      const safeRoute = /^\/[a-zA-Z0-9/_-]*$/.test(rawRoute) ? rawRoute.slice(0, 180) : '/';
      const safeTutorialId = tutorialId
        ? tutorialId.toLowerCase().replace(/[^a-z0-9_.-]/g, '_').slice(0, 80) || undefined
        : undefined;
      const safeDedupeKey = dedupeKey
        ? dedupeKey.replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 120) || undefined
        : undefined;
      void api('/v1/pet/events', {
        method: 'POST',
        body: {
          event,
          sessionId: getSessionIdSync(),
          ...(safeTutorialId ? { tutorialId: safeTutorialId } : {}),
          ...(extra?.campaignId ? { campaignId: extra.campaignId } : {}),
          ...(extra?.variantId ? { variantId: extra.variantId } : {}),
          ...(extra?.deliveryId ? { deliveryId: extra.deliveryId } : {}),
          route: safeRoute,
          experiment: settingsRef.current.experiment,
          ...(safeDedupeKey ? { dedupeKey: safeDedupeKey, dedupeWindowSeconds: 1800 } : {}),
          ...(meta ? { meta } : {}),
        },
      }).catch(() => undefined);
    },
    [canSendTelemetry],
  );

  const serverDeliveryIdsRef = useRef<Map<string, string>>(new Map());

  const sendDelivery = useCallback(
    (
      phase: 'shown' | 'click' | 'dismiss',
      payload: {
        deliveryId: string;
        sourceKind: string;
        sourceId: string;
        campaignId?: string;
        variantId?: string;
        actionId?: string;
      },
    ) => {
      if (!canSendTelemetry()) return;
      const rawRoute = pathRef.current || '/';
      const safeRoute = /^\/[a-zA-Z0-9/_:-]*$/.test(rawRoute) ? rawRoute.slice(0, 180) : '/';
      const existingServerId = serverDeliveryIdsRef.current.get(payload.deliveryId);
      void api<{ ok?: boolean; deliveryId?: string | null }>('/v1/pet/delivery', {
        method: 'POST',
        body: {
          action: phase,
          ...(existingServerId ? { deliveryId: existingServerId } : {}),
          sessionId: getSessionIdSync(),
          sourceKind: payload.sourceKind.slice(0, 40),
          sourceId: payload.sourceId.slice(0, 80),
          ...(payload.variantId ? { variantId: payload.variantId.slice(0, 80) } : {}),
          ...(payload.actionId ? { actionId: payload.actionId.slice(0, 80) } : {}),
          route: safeRoute,
        },
      })
        .then((res) => {
          if (res?.deliveryId) {
            serverDeliveryIdsRef.current.set(payload.deliveryId, res.deliveryId);
          }
        })
        .catch(() => undefined);
    },
    [canSendTelemetry],
  );

  const ensurePsychologyProfile = useCallback((): UserPsychologyProfile => {
    const consent = {
      personalizationConsent: prefsRef.current.personalizationConsent !== false,
      telemetryConsent: prefsRef.current.telemetryConsent !== false,
    };
    if (psychologyProfileRef.current && consent.personalizationConsent) {
      return psychologyProfileRef.current;
    }
    const built = buildPsychologyProfile(petContextRef.current, behaviorProfileRef.current, null, consent);
    psychologyProfileRef.current = built;
    return built;
  }, []);

  const updateBehaviorProfile = useCallback((updater: (prev: PetBehaviorProfile) => PetBehaviorProfile) => {
    setBehaviorProfile((prev) => {
      const next = updater(prev);
      behaviorProfileRef.current = next;
      return next;
    });
  }, []);

  const move = useCallback(
    (to: { x: number; y: number }, duration = 650, linear = false) => {
      const effectiveDuration = motionReducedRef.current || prefsRef.current.hidden ? 0 : duration;
      if (effectiveDuration <= 0) {
        position.stopAnimation();
        position.setValue(to);
        setDestination(to);
        return () => {};
      }
      const anim = Animated.timing(position, {
        toValue: to,
        duration: effectiveDuration,
        easing: linear ? Easing.inOut(Easing.sin) : Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
        isInteraction: false,
      });
      anim.start(({ finished }) => {
        if (finished) setDestination(to);
      });
      return () => anim.stop();
    },
    [position],
  );

  useEffect(() => {
    moveRef.current = move;
  }, [move]);

  const selectPeekZone = useCallback(
    (preferred?: PetPeekZone): PetPeekZone => {
      const allowed = settingsRef.current.peekZones?.length ? settingsRef.current.peekZones : [...PET_PEEK_ZONES];
      if (preferred && allowed.includes(preferred)) {
        prevPeekZoneRef.current = preferred;
        return preferred;
      }
      const others = allowed.filter((z) => z !== prevPeekZoneRef.current);
      const chosen = rng.pick(others.length ? others : allowed);
      prevPeekZoneRef.current = chosen;
      return chosen;
    },
    [rng],
  );

  const clearTransientOverlays = useCallback(() => {
    setMenu(false);
    setSupportFromMenu(false);
    setTutorial(null);
    setTarget(null);
    setTargetOffscreen(false);
    setMessageCard(null);
    setActiveEvent(null);
    setSupportOpen(false);
    setSupportError(null);
    setSupportSuccessId(null);
  }, []);

  const showMessage = useCallback((card: PetMessageCard) => {
    setActiveEvent(null);
    setMessageCard(card);
  }, []);

  const triggerPeekZone = useCallback(
    (zone: PetPeekZone, ev?: PetMicroEvent | null) => {
      if (blockedRef.current || quietOnlyRef.current || prefsRef.current.hidden || prefsRef.current.paused) return;
      if (settingsRef.current.assetConfig?.disabledAnimations?.includes('Corner_Peeking')) return;
      const pSize = responsiveSize(widthRef.current, settingsRef.current.assetConfig);
      const leftPeek = isLeftPeekZone(zone);
      const railOffset = leftPeek && hasNavRailRef.current ? 112 : 0;
      const px = rightEdgePeekX(widthRef.current, pSize, leftPeek, railOffset);
      const py = peekZoneY(zone, heightRef.current, pSize, insetsTopRef.current, insetsBottomRef.current);
      const tuckedX = leftPeek ? px - 22 : px + 22;
      setPeekZone(zone);
      position.setValue({ x: tuckedX, y: py });
      setDestination({ x: tuckedX, y: py });
      if (ev) setActiveEvent(ev);
      engine.request('PEEKING', ev ? ev.priority : 2);
    },
    [engine, position],
  );

  // ===== INTELLIGENCE INITIALIZATION & RE-EVALUATION =====
  const evaluateContextualIntelligence = useCallback(
    (ctxOverride?: PetContextDto | null) => {
      const ctx = ctxOverride ?? petContextRef.current;
      const curSettings = settingsRef.current;
      if (!ctx || blockedRef.current || quietOnlyRef.current || !userId) return;

      const personalizationAllowed = prefsRef.current.personalizationConsent !== false;
      const consent = {
        personalizationConsent: personalizationAllowed,
        telemetryConsent: prefsRef.current.telemetryConsent !== false,
      };
      const profile = buildPsychologyProfile(
        ctx,
        behaviorProfileRef.current,
        personalizationAllowed ? psychologyProfileRef.current : null,
        consent,
      );
      psychologyProfileRef.current = profile;
      void syncPsychologyProfile(profile, consent);

      const nowDate = new Date();
      const revenueActionsList = selectRevenueActions({
        user: profile,
        context: ctx,
        config: curSettings,
        behaviorProfile: behaviorProfileRef.current,
        activeCampaigns: curSettings.revenueCampaigns || [],
        activeExperiments: curSettings.experiments || [],
        collectiveModel: collectiveModelRef.current,
        currentRoute: activeRouteRef.current,
        subTab: activeSubTabRef.current,
        viewState: activeViewStateRef.current,
        personalizationConsent: personalizationAllowed,
        promotionsDisabled: Boolean(prefsRef.current.promotionsDisabled),
        allowBaselineWhenDisabled: true,
        timeContext: {
          hour: nowDate.getHours(),
          dayOfWeek: nowDate.getDay(),
          isWeekend: [0, 6].includes(nowDate.getDay()),
          isPeakHour: nowDate.getHours() >= 18 && nowDate.getHours() <= 22,
        },
      });
      revenueActionsRef.current = revenueActionsList;
      setUiIntelligence({
        revenueActions: revenueActionsList,
        decision: lastDecisionRef.current,
        psychologyProfile: profile,
      });

      if (curSettings.revenueOptimization?.enabled && !prefsRef.current.promotionsDisabled) {
        const authorized =
          curSettings.promotionsEnabled &&
          Boolean(ctx.promotionAuth?.authorized) &&
          ctx.promotionAuth?.cohort !== 'control';
        const gateState = {
          enabled: curSettings.promotionsEnabled,
          optedOut: Boolean(prefsRef.current.promotionsDisabled),
          route: activeRouteRef.current,
          context: ctx,
          authorized,
          sessionPromosShown: sessionPromosShownRef.current,
          maxPromotionsPerSession: curSettings.maxPromotionsPerSession,
          maxPromotionsPerDay: curSettings.maxPromotionsPerDay,
          profile: behaviorProfileRef.current,
          quietAfterDismissals: curSettings.quietAfterDismissals,
        };

        const createdAt = Date.now();
        for (const action of revenueActionsList) {
          if (action.variantId) {
            eventVariantMapRef.current.set(action.id, action.variantId);
          }
          const ruleId = action.ruleId ?? 'revenue_optimization';
          const rule = ruleById(curSettings, ruleId) ?? ruleById(curSettings, 'revenue_optimization');
          const dismissKey =
            action.funnel === 'coin_duel'
              ? 'revenue:coin_duel'
              : action.funnel === 'quiz_battle'
                ? 'quiz_battle_promoted'
                : `revenue:${action.type}`;
          const event: PetMicroEvent = {
            id: action.id,
            ruleId,
            priority: action.priority,
            dedupeKey: `${action.id}:${activeRouteRef.current}:${activeSubTabRef.current ?? ''}`,
            createdAt,
            expiresAt: createdAt + 5 * 60 * 1000,
            animation: 'Thinking',
            messageEn: action.messageEn,
            messageHi: action.messageHi,
            actionLabelEn: action.actionLabelEn,
            actionLabelHi: action.actionLabelHi,
            actionRoute: action.actionRoute,
            secondaryActionLabelEn: action.secondaryActionLabelEn,
            secondaryActionLabelHi: action.secondaryActionLabelHi,
            secondaryActionRoute: action.secondaryActionRoute,
            scrollAnchorId: action.scrollAnchorId,
            dismissCategory: dismissKey,
            trackClickEvent: revenueClickEventName(action),
            campaignId: action.campaignId,
            explicitUserIntent: false,
          };
          if (canShowCommercial(event, gateState).allowed) {
            eventQueue.enqueue(event, rule, createdAt);
          }
        }
      }
    },
    [userId, eventQueue],
  );

  const initializeIntelligence = useCallback(async () => {
    if (
      intelligenceInitializedRef.current ||
      !petContextRef.current ||
      blockedRef.current ||
      quietOnlyRef.current ||
      !userId
    ) {
      return;
    }
    if (intelligenceInitPromiseRef.current) return intelligenceInitPromiseRef.current;

    const job = (async () => {
      const ctx = petContextRef.current;
      const curSettings = settingsRef.current;
      if (!ctx || blockedRef.current || quietOnlyRef.current) return;

      const consent = {
        personalizationConsent: prefsRef.current.personalizationConsent !== false,
        telemetryConsent: prefsRef.current.telemetryConsent !== false,
        analyticsEnabled: ctx.runtimeSettings?.analyticsEnabled !== false,
      };

      await initRevenueCapTracking(userId);
      const existingPsych =
        (consent.personalizationConsent ? psychologyProfileRef.current : null) ??
        (await fetchPsychologyProfile(userId, consent));
      if (existingPsych) {
        psychologyProfileRef.current = existingPsych;
      }

      const model = await initializeCollectiveLearning(curSettings, userId, consent);
      if (model) {
        collectiveModelRef.current = model;
      }

      intelligenceInitializedRef.current = true;
      evaluateContextualIntelligence(ctx);
    })().finally(() => {
      intelligenceInitPromiseRef.current = null;
    });

    intelligenceInitPromiseRef.current = job;
    return job;
  }, [userId, evaluateContextualIntelligence]);

  const fetchContext = useCallback(
    async (force = false): Promise<PetContextDto | null> => {
      if (!userId || explicitBlockedRouteRef.current) return null;
      const now = Date.now();
      if (!force && petContextRef.current && now - lastContextFetchRef.current < 15_000) {
        contextLoadedRef.current = true;
        return petContextRef.current;
      }
      // Coalesce concurrent callers so boot/focus/action triggers share one /v1/pet/context request.
      if (!force && contextInflightRef.current) {
        return contextInflightRef.current;
      }
      lastContextFetchRef.current = now;
      let job!: Promise<PetContextDto | null>;
      job = (async (): Promise<PetContextDto | null> => {
      try {
        const ctx = await api<PetContextDto>('/v1/pet/context');
        contextLoadedRef.current = true;
        if (!contextBaselineDoneRef.current) {
          contextBaselineDoneRef.current = true;
          lastCelebratedLevelRef.current = ctx.user.level;
          if (!wasBlockedRef.current && prevXp.current !== null && ctx.user.xp > prevXp.current) {
            // Sync initial login/onboarding XP silently so Greeting/Welcome tour isn't preempted on startup.
            prevXp.current = ctx.user.xp;
          }
        }
        setPetContext(ctx);
        for (const camp of ctx.promotionAuth?.campaigns ?? []) {
          const vid = camp.variantId ?? ctx.promotionAuth?.assignedVariants?.[camp.id];
          if (vid) eventVariantMapRef.current.set(`camp:${camp.id}`, vid);
        }

        const effectiveEnabled = ctx.companionEnabled !== false && ctx.runtimeSettings?.enabled !== false;
        if (!effectiveEnabled || quietOnlyRef.current || blockedRef.current) {
          prevContextRef.current = ctx;
          return ctx;
        }

        const prevCtxSnapshot = prevContextRef.current;
        if (prevCtxSnapshot) {
          if (ctx.learning.testsCompleted > prevCtxSnapshot.learning.testsCompleted) {
            updateBehaviorProfile((p) => recordConversion(p, 'practice', now));
          }
          if ((ctx.commerce?.paidOrdersCount ?? 0) > (prevCtxSnapshot.commerce?.paidOrdersCount ?? 0)) {
            updateBehaviorProfile((p) => recordConversion(p, 'series_purchase', now));
          }
          if (ctx.competitions.upcomingRegistered.length > prevCtxSnapshot.competitions.upcomingRegistered.length) {
            updateBehaviorProfile((p) => recordConversion(p, 'contest', now));
          }
          const prevMatches =
            prevCtxSnapshot.duels.wins + (prevCtxSnapshot.duels.losses ?? 0) + (prevCtxSnapshot.duels.draws ?? 0);
          const curMatches = ctx.duels.wins + (ctx.duels.losses ?? 0) + (ctx.duels.draws ?? 0);
          if (curMatches > prevMatches) {
            updateBehaviorProfile((p) => recordConversion(p, 'duel', now));
          }
          if (ctx.referral.totalFriends > prevCtxSnapshot.referral.totalFriends) {
            updateBehaviorProfile((p) => recordConversion(p, 'referral', now));
          }
        }

        const latestAttempt = ctx.learning.recentAttempts?.[0];
        const accuracyTrend =
          latestAttempt && ctx.learning.averageAccuracy > 0
            ? Math.round((latestAttempt.scorePercent - ctx.learning.averageAccuracy) * 10) / 10
            : undefined;
        const ratingTrend = prevCtxSnapshot ? ctx.duels.rating - prevCtxSnapshot.duels.rating : undefined;
        const avgSessionLengthMs = Math.max(0, now - (sessionStartedAtRef.current || now));
        updateBehaviorProfile((p) =>
          updateLearningTrends(p, { accuracyTrend, ratingTrend, avgSessionLengthMs }, now),
        );

        const suppressed = new Set<string>([...seenUnreadIdsRef.current, ...skippedNotifIdsRef.current]);
        const derived = deriveContextEvents(
          ctx,
          settingsRef.current,
          suppressed,
          prevContextRef.current,
          now,
          behaviorProfileRef.current,
          activeRouteRef.current,
        );
        const homeDerived = deriveHomePageContextEvents(
          ctx,
          settingsRef.current,
          behaviorProfileRef.current,
          now,
          activeRouteRef.current,
        );
        const storeDerived = deriveStorePageContextEvents(
          ctx,
          settingsRef.current,
          behaviorProfileRef.current,
          now,
          activeRouteRef.current,
        );
        const arenaDerived = deriveArenaPageContextEvents(
          ctx,
          settingsRef.current,
          behaviorProfileRef.current,
          now,
          activeRouteRef.current,
          activeSubTabRef.current,
        );
        prevContextRef.current = ctx;
        for (const n of ctx.notifications.recentUnread) seenUnreadIdsRef.current.add(n.id);

        for (const ev of [...derived, ...homeDerived, ...storeDerived, ...arenaDerived]) {
          if (ev.ruleId === 'level_up' && lastCelebratedLevelRef.current !== null && ctx.user.level <= lastCelebratedLevelRef.current) {
            continue;
          }
          const rule = ruleById(settingsRef.current, ev.ruleId);
          eventQueue.enqueue(ev, rule, now);
        }
        if (!intelligenceInitializedRef.current) {
          void initializeIntelligence();
        } else {
          evaluateContextualIntelligence(ctx);
        }
        return ctx;
      } catch {
        contextLoadedRef.current = true;
        return petContextRef.current;
      } finally {
        if (contextInflightRef.current === job) contextInflightRef.current = null;
      }
      })();
      contextInflightRef.current = job;
      return job;
    },
    [userId, eventQueue, initializeIntelligence, evaluateContextualIntelligence, updateBehaviorProfile],
  );

  const syncRuntimeConfigAndContext = useCallback(
    async (force = false) => {
      if (!userId || explicitBlockedRouteRef.current) return;
      const now = Date.now();
      if (!force && now - lastRuntimeSyncRef.current < 15_000) return;
      lastRuntimeSyncRef.current = now;
      await Promise.all([reloadConfig(), fetchContext(force)]);
    },
    [userId, reloadConfig, fetchContext],
  );

  // Present queued micro-events safely via unified Decision Engine (Silence is a valid winning outcome).
  const dispatchQueuedEvent = useCallback(() => {
    if (blockedRef.current || quietOnlyRef.current || !ready || prefsRef.current.hidden || prefsRef.current.paused) return;
    if (menu || tutorial || supportOpen || messageCard || isEditableFocused()) return;
    if (pendingHomeTutorialRef.current && pathRef.current === '/home') return;
    const snap = engine.getSnapshot();
    if (snap.state !== 'IDLE') return;

    const candidates = eventQueue.peekAll();
    if (candidates.length === 0) return;

    const decision = evaluatePetDecision({
      candidates,
      context: petContextRef.current,
      settings: settingsRef.current,
      prefs: prefsRef.current,
      profile: behaviorProfileRef.current,
      route: activeRouteRef.current,
      subTab: activeSubTabRef.current,
      viewState: activeViewStateRef.current,
      isEditableFocused: isEditableFocused(),
      unsolicitedShownSession: unsolicitedShownRef.current,
      lastUnsolicitedAt: lastUnsolicitedAtRef.current,
      sessionPromosShown: sessionPromosShownRef.current,
      weeklyPromosShown: weeklyPromosShownRef.current,
      psychologyProfile: psychologyProfileRef.current,
      intelligenceHints: petContextRef.current?.intelligenceHints,
    });
    lastDecisionRef.current = decision;
    setUiIntelligence((prev) => ({
      ...prev,
      decision,
      psychologyProfile: psychologyProfileRef.current ?? prev.psychologyProfile,
    }));

    if (decision.decision !== 'ACT' || !decision.selected) {
      if (candidates.length > 0 && decision.reason !== 'no_candidates') {
        track('silence_chosen', undefined, `silence:${pathRef.current}:${Math.floor(Date.now() / 600_000)}`, {
          reason: decision.reason,
        });
      }
      return;
    }

    const ev = decision.selected;
    if (ev.ruleId === 'level_up') {
      const curLevel = petContextRef.current?.user.level;
      if (curLevel !== undefined && lastCelebratedLevelRef.current !== null && curLevel <= lastCelebratedLevelRef.current) {
        eventQueue.remove(ev.id);
        return;
      }
      if (curLevel !== undefined) lastCelebratedLevelRef.current = curLevel;
    }

    eventQueue.markHandled(ev);
    eventQueue.remove(ev.id);

    const now = Date.now();
    if (!ev.explicitUserIntent) {
      unsolicitedShownRef.current++;
      lastUnsolicitedAtRef.current = now;
    }

    const deliveryId = createDeliveryId();
    const variantId = eventVariantMapRef.current.get(ev.id);
    const sourceKind = ev.campaignId ? 'campaign' : ev.ruleId === 'revenue_optimization' ? 'revenue' : 'rule';
    const sourceId = ev.campaignId ?? ev.ruleId;
    const deliveryMeta = {
      deliveryId,
      sourceKind,
      sourceId,
      campaignId: ev.campaignId,
      variantId,
      actionId: ev.actionId,
    };
    activeDeliveryRef.current = deliveryMeta;
    sendDelivery('shown', deliveryMeta);

    const eventExtra = { campaignId: ev.campaignId, variantId, deliveryId };
    const promoMeta = ev.campaignId ? { campaignId: ev.campaignId } : undefined;
    const isCommercialImpression = Boolean(
      ev.campaignId ||
        [
          'revenue_optimization',
          'ad_promoted',
          'referral_prompt',
          'duel_invite',
          'topup_conversion_nudge',
          'series_purchase_recommendation',
          'coin_duel_promoted',
          'contest_entry_optimization',
          'referral_viral_prompt',
        ].includes(ev.ruleId),
    );
    if (ev.campaignId) {
      sessionPromosShownRef.current++;
      recordCampaignImpression(ev.campaignId, userId);
      track('campaign_impression', ev.campaignId, ev.dedupeKey, promoMeta, eventExtra);
    } else if (ev.ruleId === 'revenue_optimization' || ev.ruleId === 'topup_conversion_nudge' || ev.ruleId === 'series_purchase_recommendation' || ev.ruleId === 'coin_duel_promoted' || ev.ruleId === 'contest_entry_optimization' || ev.ruleId === 'referral_viral_prompt') {
      sessionPromosShownRef.current++;
      track('campaign_impression', ev.id, ev.dedupeKey, undefined, eventExtra);
    } else if (ev.ruleId === 'ad_promoted') {
      sessionPromosShownRef.current++;
      track('ad_suggested', ev.trackAdId, ev.dedupeKey, undefined, eventExtra);
    } else if (ev.ruleId === 'topup_hint' || ev.ruleId === 'coin_shortfall_detected') {
      track('topup_suggested', undefined, ev.dedupeKey, promoMeta, eventExtra);
    } else if (ev.ruleId === 'referral_prompt') {
      sessionPromosShownRef.current++;
      track('referral_suggested', undefined, ev.dedupeKey, undefined, eventExtra);
    } else if (ev.ruleId === 'duel_invite' || ev.ruleId === 'quiz_battle_promoted' || ev.ruleId === 'contest_promoted') {
      if (ev.ruleId === 'duel_invite') sessionPromosShownRef.current++;
      track('contest_suggested', undefined, ev.dedupeKey, undefined, eventExtra);
    }

    if (isCommercialImpression && !ev.explicitUserIntent) {
      weeklyPromosShownRef.current += 1;
      if (userId) {
        void storage
          .set(
            `pet_weekly_promos_${userId}`,
            JSON.stringify({
              weekStart: weeklyPromoWeekStartRef.current || Date.now(),
              count: weeklyPromosShownRef.current,
            }),
          )
          .catch(() => undefined);
      }
    }

    updateBehaviorProfile((p) => recordRecommendationShown(p));

    if (ev.ruleId === 'coin_stage_intro') {
      const nextStage: 0 | 1 | 2 | 3 =
        ev.id === 'coin:stage0' ? 1 : ev.id === 'coin:stage1' ? 2 : 3;
      updateBehaviorProfile((p) => advanceCoinStage(p, nextStage));
      track('coin_stage_advanced', ev.id, ev.dedupeKey, { stage: nextStage }, eventExtra);
    }

    const msgText = hiRef.current ? ev.messageHi : ev.messageEn;
    const actionLabel = hiRef.current ? ev.actionLabelHi : ev.actionLabelEn;
    const secondaryActionLabel = hiRef.current ? ev.secondaryActionLabelHi : ev.secondaryActionLabelEn;
    const isNotification = ev.ruleId === 'notification_arrived';
    const isSkippable =
      isNotification ||
      ev.ruleId === 'competition_approaching' ||
      ev.ruleId === 'competition_urgent' ||
      ev.ruleId === 'unfinished_activity' ||
      ev.ruleId === 'scroll_discovery' ||
      ev.ruleId === 'weak_topic_ready' ||
      ev.ruleId === 'ad_promoted' ||
      ev.ruleId === 'coin_stage_intro' ||
      ev.ruleId === 'referral_prompt' ||
      ev.ruleId === 'topup_hint' ||
      ev.ruleId === 'coin_shortfall_detected' ||
      ev.ruleId === 'campaign_impression' ||
      ev.ruleId === 'daily_reward_hint' ||
      ev.ruleId === 'checkout_resumed' ||
      ev.ruleId === 'payment_failed' ||
      ev.ruleId === 'duel_invite' ||
      ev.ruleId === 'idle_practice_nudge' ||
      ev.ruleId === 'revenue_optimization' ||
      ev.ruleId === 'topup_conversion_nudge' ||
      ev.ruleId === 'series_purchase_recommendation' ||
      ev.ruleId === 'coin_duel_promoted' ||
      ev.ruleId === 'quiz_battle_promoted' ||
      ev.ruleId === 'contest_promoted' ||
      ev.ruleId === 'contest_entry_optimization' ||
      ev.ruleId === 'referral_viral_prompt' ||
      ev.ruleId === 'retention_reengagement';

    const currentPsychology = ensurePsychologyProfile();

    if (canSendTelemetry()) {
      void recordAnalyticsEvent({
        userId: userId ?? 'anonymous',
        sessionId: getSessionIdSync(),
        timestamp: Date.now(),
        eventType: 'impression',
        context: {
          route: pathRef.current,
          petState: engine.getSnapshot().state,
          triggerId: ev.ruleId,
          variantId: variantId ?? ev.id,
          experimentId: ev.campaignId,
        },
        userPsychology: currentPsychology,
        outcome: undefined,
      });
    }

    const card: PetMessageCard | null = msgText
      ? {
          text: msgText,
          ...(actionLabel && ev.actionRoute
            ? {
                actionLabel,
                onAction: () => {
                  const clickTime = Date.now();
                  sendDelivery('click', deliveryMeta);
                  activeDeliveryRef.current = null;
                  updateBehaviorProfile((p) => recordRecommendationFollowed(p, ev.ruleId, clickTime));
                  if (prefsRef.current.personalizationConsent !== false) {
                    const clickPsychology = ensurePsychologyProfile();
                    const updatedPsych = updateProfileIncrementally(
                      clickPsychology,
                      'recommendation_followed',
                      { route: ev.actionRoute, ruleId: ev.ruleId },
                      petContextRef.current,
                      { personalizationConsent: true },
                    );
                    psychologyProfileRef.current = updatedPsych;
                    void syncPsychologyProfile(updatedPsych, { personalizationConsent: true });
                  }

                  if (canSendTelemetry()) {
                    void recordAnalyticsEvent({
                      userId: userId ?? 'anonymous',
                      sessionId: getSessionIdSync(),
                      timestamp: clickTime,
                      eventType: 'click',
                      context: {
                        route: pathRef.current,
                        petState: engine.getSnapshot().state,
                        triggerId: ev.ruleId,
                        variantId: variantId ?? ev.id,
                        experimentId: ev.campaignId,
                      },
                      userPsychology: ensurePsychologyProfile(),
                      outcome: {
                        action: ev.actionRoute ?? '/home',
                        timeToAction: Math.max(0, clickTime - ev.createdAt),
                      },
                    });
                  }

                  if (isNotification) track('notification_opened', undefined, ev.dedupeKey, undefined, eventExtra);
                  else if (ev.ruleId === 'unfinished_activity') track('unfinished_resumed', undefined, ev.dedupeKey, undefined, eventExtra);
                  else if (ev.trackClickEvent) track(ev.trackClickEvent, ev.campaignId ?? ev.trackAdId, ev.dedupeKey, promoMeta, eventExtra);
                  else track('recommendation_followed', undefined, ev.dedupeKey, promoMeta, eventExtra);

                  if (ev.trackAdId) {
                    updateBehaviorProfile((p) => ({
                      ...p,
                      clickedAdIds: p.clickedAdIds.includes(ev.trackAdId!) ? p.clickedAdIds : [...p.clickedAdIds, ev.trackAdId!].slice(-30),
                    }));
                  }
                  clearTransientOverlays();
                  router.push(ev.actionRoute as never);
                },
              }
            : {}),
          ...(secondaryActionLabel && ev.secondaryActionRoute
            ? {
                secondaryActionLabel,
                onSecondaryAction: () => {
                  sendDelivery('click', deliveryMeta);
                  activeDeliveryRef.current = null;
                  updateBehaviorProfile((p) => recordRecommendationFollowed(p, `${ev.ruleId}:sec`));
                  track(
                    ev.secondaryActionRoute === '/wallet/referral' ? 'referral_clicked' : 'recommendation_followed',
                    undefined,
                    `${ev.dedupeKey}:sec`,
                    promoMeta,
                    eventExtra,
                  );
                  clearTransientOverlays();
                  router.push(ev.secondaryActionRoute as never);
                },
              }
            : {}),
          ...(ev.copyText
            ? {
                copyLabel: hiRef.current ? ev.copyLabelHi || 'कोड कॉपी करें' : ev.copyLabelEn || 'Copy code',
                onCopy: () => {
                  void Clipboard.setStringAsync(ev.copyText!);
                  updateBehaviorProfile((p) => recordShare(p));
                  track('referral_code_copied', undefined, `copy:${ev.dedupeKey}`, undefined, eventExtra);
                },
              }
            : {}),
          ...(ev.shareText
            ? {
                shareLabel: hiRef.current ? 'लिंक साझा करें' : 'Share invite',
                onShare: () => {
                  updateBehaviorProfile((p) => recordShare(p));
                  track('referral_shared', undefined, `share:${ev.dedupeKey}`, undefined, eventExtra);
                  void Share.share({ message: ev.shareText! }).catch(() => undefined);
                },
              }
            : {}),
          ...(ev.scrollAnchorId
            ? {
                scrollLabel: hiRef.current ? 'वहाँ जाएँ' : 'Scroll there',
                onScroll: () => {
                  sendDelivery('click', deliveryMeta);
                  activeDeliveryRef.current = null;
                  track('scroll_suggested', ev.scrollAnchorId, ev.dedupeKey, undefined, eventExtra);
                  clearTransientOverlays();
                  anchors.scrollToAnchor(ev.scrollAnchorId!, !motionReducedRef.current);
                  moveRef.current(dockRef.current, 320);
                  engine.request('IDLE', 10);
                },
              }
            : {}),
          ...(isSkippable
            ? {
                skipLabel: hiRef.current ? 'छोड़ें' : 'Skip',
                onSkip: () => {
                  sendDelivery('dismiss', deliveryMeta);
                  activeDeliveryRef.current = null;
                  if (isNotification) {
                    for (const n of petContextRef.current?.notifications.recentUnread ?? []) {
                      skippedNotifIdsRef.current.add(n.id);
                      seenUnreadIdsRef.current.add(n.id);
                    }
                    eventQueue.clearRule('notification_arrived');
                    track('notification_skipped', undefined, ev.dedupeKey, undefined, eventExtra);
                  } else {
                    if (ev.dismissCategory) {
                      updateBehaviorProfile((p) => dismissCategory(p, ev.dismissCategory!));
                    }
                    if (prefsRef.current.personalizationConsent !== false) {
                      const nextPsych = updateProfileIncrementally(
                        ensurePsychologyProfile(),
                        'pet_dismissed',
                        { ruleId: ev.ruleId },
                        petContextRef.current,
                        { personalizationConsent: true },
                      );
                      psychologyProfileRef.current = nextPsych;
                      void syncPsychologyProfile(nextPsych, { personalizationConsent: true });
                    }
                    if (ev.campaignId) {
                      recordCampaignDismissal(ev.campaignId, userId);
                      track('campaign_dismissed', ev.campaignId, ev.dedupeKey, promoMeta, eventExtra);
                    } else {
                      track('tutorial_skipped', ev.ruleId, ev.dedupeKey, undefined, eventExtra);
                    }
                  }
                  clearTransientOverlays();
                  moveRef.current(dockRef.current, 300);
                  engine.request('IDLE', 10);
                },
              }
            : {}),
        }
      : null;

    // Smart proactive delivery: show meaningful moments immediately when pacing allows,
    // never repeat dismissed tips, and never interrupt active focus/dragging.
    const tipKey = ev.dedupeKey || ev.id;
    const recentlyDragged = Date.now() - navMemoryRef.current.lastDraggedAwayAt < 30_000;
    const alreadyDismissed = navMemoryRef.current.dismissedTipIds.includes(tipKey);
    const allowProactiveShow =
      !alreadyDismissed &&
      !recentlyDragged &&
      !isEditableFocused() &&
      !overlayOpenRef.current;

    if (isNotification) {
      if (card && allowProactiveShow) {
        persistNavMemory({ lastProactiveAt: Date.now() });
        showMessage(card);
      }
      moveRef.current(dockRef.current, 240);
      engine.request('IDLE', ev.priority);
      return;
    }

    if (ev.animation === 'Celebration') {
      if (card && allowProactiveShow) {
        persistNavMemory({ lastProactiveAt: Date.now() });
        showMessage(card);
      }
      moveRef.current(dockRef.current, 200);
      engine.request('CELEBRATING', ev.priority);
      if (ev.ruleId === 'level_up') track('level_up', undefined, ev.dedupeKey, undefined, eventExtra);
      else if (ev.ruleId === 'personal_best') track('personal_best', undefined, ev.dedupeKey, undefined, eventExtra);
      else if (ev.ruleId === 'daily_goal_completed') track('daily_goal_completed', undefined, ev.dedupeKey, undefined, eventExtra);
      return;
    }

    if (card && allowProactiveShow) {
      persistNavMemory({ lastProactiveAt: Date.now() });
      showMessage(card);
    }
    engine.request('IDLE', ev.priority);
  }, [
    userId,
    ready,
    menu,
    tutorial,
    supportOpen,
    messageCard,
    engine,
    eventQueue,
    track,
    sendDelivery,
    canSendTelemetry,
    clearTransientOverlays,
    anchors,
    showMessage,
    triggerPeekZone,
    selectPeekZone,
    updateBehaviorProfile,
    ensurePsychologyProfile,
  ]);

  const fetchContextRef = useRef(fetchContext);
  const dispatchQueuedEventRef = useRef(dispatchQueuedEvent);
  const syncRuntimeRef = useRef(syncRuntimeConfigAndContext);
  useEffect(() => {
    fetchContextRef.current = fetchContext;
    dispatchQueuedEventRef.current = dispatchQueuedEvent;
    syncRuntimeRef.current = syncRuntimeConfigAndContext;
  }, [fetchContext, dispatchQueuedEvent, syncRuntimeConfigAndContext]);

  // Foreground / background visibility listener (Web + Native) + live config/context sync on resume.
  const prevActiveRef = useRef(active);
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return;
      const win = typeof globalThis !== 'undefined' ? (globalThis as unknown as Window) : undefined;
      const sync = () => {
        const nextActive = document.visibilityState !== 'hidden';
        setActive(nextActive);
        if (nextActive && !prevActiveRef.current) {
          void syncRuntimeRef.current(true);
        }
        prevActiveRef.current = nextActive;
      };
      const onFocus = () => {
        void syncRuntimeRef.current(false);
      };
      sync();
      document.addEventListener('visibilitychange', sync);
      win?.addEventListener?.('focus', onFocus);
      return () => {
        document.removeEventListener('visibilitychange', sync);
        win?.removeEventListener?.('focus', onFocus);
      };
    }
    const sub = AppState.addEventListener('change', (s) => {
      const nextActive = s === 'active';
      setActive(nextActive);
      if (nextActive && !prevActiveRef.current) {
        void syncRuntimeRef.current(true);
      }
      prevActiveRef.current = nextActive;
    });
    return () => sub.remove();
  }, []);

  // Measure root overlay origin on mount, resize, Dimensions change, and Web ResizeObserver
  // (keeps spotlight/pointing aligned even when desktop browser width stays >= 1180px).
  const measureRootOrigin = useCallback(() => {
    if (Platform.OS === 'web') {
      const dom = root.current as unknown as { getBoundingClientRect?: () => DOMRect } | null;
      if (dom && typeof dom.getBoundingClientRect === 'function') {
        const r = dom.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) {
          rootOrigin.current = { x: r.left, y: r.top };
          setMeasuredRoot((prev) =>
            prev && Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1
              ? prev
              : { w: r.width, h: r.height },
          );
          return;
        }
      }
    }
    root.current?.measureInWindow((x, y) => {
      rootOrigin.current = { x, y };
    });
  }, []);

  useEffect(() => {
    measureRootOrigin();
  }, [measureRootOrigin, window.width, window.height, path, blocked, ready]);

  useEffect(() => {
    const dimSub = Dimensions.addEventListener('change', measureRootOrigin);
    const win = typeof globalThis !== 'undefined' ? (globalThis as unknown as Window) : undefined;
    if (Platform.OS !== 'web' || !win?.addEventListener) {
      return () => dimSub.remove();
    }
    win.addEventListener('resize', measureRootOrigin, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => measureRootOrigin());
      if (typeof document !== 'undefined' && document.body) observer.observe(document.body);
      const dom = root.current as unknown as Element | null;
      if (dom && typeof dom.getBoundingClientRect === 'function') observer.observe(dom);
    }
    return () => {
      dimSub.remove();
      win.removeEventListener('resize', measureRootOrigin);
      observer?.disconnect();
    };
  }, [measureRootOrigin]);

  // Listen for genuine user-initiated purchase shortfalls, payment failures & top-up confirmations.
  useEffect(() => {
    return subscribePetIntent((ev) => {
      if (quietOnlyRef.current) return;
      const now = Date.now();
      if (ev.type === 'coin_shortfall') {
        activeShortfallRef.current = ev;
        const cardEv = buildShortfallEvent(ev, petContextRef.current, settingsRef.current, now);
        eventQueue.enqueue(cardEv, ruleById(settingsRef.current, 'coin_shortfall_detected'), now);
        track('coin_shortfall_detected', ev.slugOrId, cardEv.dedupeKey, {
          kind: ev.kind,
          price: ev.verifiedPriceCoins,
          shortfall: Math.max(1, ev.verifiedPriceCoins - (petContextRef.current?.wallet.availableCoins ?? ev.availableCoins)),
        });
        if (prefsRef.current.personalizationConsent !== false) {
          const nextPsych = updateProfileIncrementally(
            ensurePsychologyProfile(),
            'coin_shortfall',
            { kind: ev.kind },
            petContextRef.current,
            { personalizationConsent: true },
          );
          psychologyProfileRef.current = nextPsych;
          void syncPsychologyProfile(nextPsych, { personalizationConsent: true });
        }
      } else if (ev.type === 'payment_failed') {
        const cardEv = buildPaymentFailureEvent(ev, now);
        eventQueue.enqueue(cardEv, ruleById(settingsRef.current, 'payment_failed'), now);
        track('payment_failed', ev.orderId, cardEv.dedupeKey);
      } else if (ev.type === 'payment_succeeded') {
        activeShortfallRef.current = null;
        const cardEv = buildPaymentSuccessEvent(ev, now);
        eventQueue.enqueue(cardEv, ruleById(settingsRef.current, 'payment_succeeded'), now);
        track('payment_succeeded', ev.orderId, cardEv.dedupeKey, { coinsAdded: ev.coinsAdded });
        updateBehaviorProfile((p) => recordConversion(p, 'topup', now));
        if (prefsRef.current.personalizationConsent !== false) {
          const nextPsych = updateProfileIncrementally(
            ensurePsychologyProfile(),
            'topup_completed',
            { coinsAdded: ev.coinsAdded },
            petContextRef.current,
            { personalizationConsent: true },
          );
          psychologyProfileRef.current = nextPsych;
          void syncPsychologyProfile(nextPsych, { personalizationConsent: true });
        }
        void fetchContextRef.current(true);
      }
      setTimeout(() => dispatchQueuedEventRef.current(), 350);
    });
  }, [eventQueue, track, ensurePsychologyProfile, updateBehaviorProfile]);

  useEffect(() => {
    currentPath.current = path;
    tutorialRef.current = tutorial;
  }, [path, tutorial]);

  // Record route visits into local behavioral profile + deduplicated server telemetry.
  useEffect(() => {
    if (!userId || !ready || blocked) return;
    if (lastTrackedRouteRef.current === path) return;
    lastTrackedRouteRef.current = path;
    if (prefsRef.current.personalizationConsent !== false) {
      updateBehaviorProfile((p) => {
        const next = recordRouteVisit(p, path, petContextRef.current);
        track('navigation_step', undefined, `nav:${path}`, { persona: next.persona, coinStage: next.coinStage });
        return next;
      });
    } else {
      track('navigation_step', undefined, `nav:${path}`);
    }
  }, [path, userId, ready, blocked, updateBehaviorProfile, track]);

  const syncPrefsFromExternal = useCallback(
    (incoming: Partial<PetPreferences>) => {
      const nextPrefs: PetPreferences = { ...PET_DEFAULT_PREFERENCES, ...incoming };
      const prev = prefsRef.current;
      const changed =
        nextPrefs.hidden !== prev.hidden ||
        nextPrefs.paused !== prev.paused ||
        nextPrefs.reducedMotion !== prev.reducedMotion ||
        nextPrefs.promotionsDisabled !== prev.promotionsDisabled ||
        nextPrefs.personalizationConsent !== prev.personalizationConsent ||
        nextPrefs.telemetryConsent !== prev.telemetryConsent;
      if (!changed) return;

      prefsRef.current = nextPrefs;
      setPrefs(nextPrefs);
      setTelemetryConsent(nextPrefs.telemetryConsent !== false);
      setCollectiveTelemetryConsent(
        nextPrefs.telemetryConsent !== false,
        petContextRef.current?.runtimeSettings?.analyticsEnabled !== false,
      );

      if (nextPrefs.promotionsDisabled && !prev.promotionsDisabled) {
        eventQueue.clearAll();
      }
      if (nextPrefs.personalizationConsent === false && prev.personalizationConsent !== false) {
        revenueActionsRef.current = [];
        eventQueue.clearRule('revenue_optimization');
        disposeCollectiveLearning();
        if (userId) void clearPsychologyProfile(userId);
      }
      if (nextPrefs.hidden && !prev.hidden) {
        clearTransientOverlays();
        setHideReason('user_dismissed');
        engine.request('HIDDEN', 100);
      } else if (!nextPrefs.hidden && prev.hidden) {
        setHideReason('none');
        if (engine.getSnapshot().state === 'HIDDEN') {
          position.setValue(dockRef.current);
          setDestination(dockRef.current);
          engine.request('IDLE', 10);
        }
      } else if (nextPrefs.paused && !prev.paused) {
        moveRef.current(dockRef.current, motionReducedRef.current ? 0 : 250);
        engine.request('PAUSED', 15);
      } else if (!nextPrefs.paused && prev.paused && !nextPrefs.hidden) {
        engine.request('IDLE', 15);
      }
    },
    [userId, eventQueue, clearTransientOverlays, setHideReason, engine, position],
  );

  // Subscribe to React Query cache updates: live sync with Settings ['pet-me'] & app queries without extra polling.
  useEffect(() => {
    if (!userId || !ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = qc.getQueryCache().subscribe((event) => {
      const key = String(event.query.queryKey[0] ?? '');
      if (key === 'pet-me') {
        if (event.type === 'updated' || event.type === 'added') {
          const cached = qc.getQueryData<{ preferences?: Partial<PetPreferences> }>(['pet-me']);
          if (cached?.preferences) {
            syncPrefsFromExternal(cached.preferences);
          }
        }
        return;
      }
      if (blocked || quietOnly) return;
      if (event.type !== 'updated' || event.action?.type !== 'success') return;
      if (!['home', 'notifications', 'analytics', 'tickets', 'my-history', 'wallet', 'referral-stats', 'result', 'duel-profile', 'paid-duels'].includes(key)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void fetchContext(true).then(() => dispatchQueuedEvent());
      }, 900);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [qc, userId, ready, blocked, quietOnly, fetchContext, dispatchQueuedEvent, syncPrefsFromExternal]);

  // Keep IDLE pet anchored cleanly when dock dimensions change (resize/orientation).
  const prevDockRef = useRef(dock);
  useEffect(() => {
    const moved = prevDockRef.current.x !== dock.x || prevDockRef.current.y !== dock.y;
    prevDockRef.current = dock;
    if (!moved || !ready || blocked || state.state !== 'IDLE') return;
    position.setValue(dock);
    setDestination(dock);
  }, [dock, ready, blocked, state.state, position]);

  // Account initialization resets cached user-scoped pet state cleanly on sign-in/switch.
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(false);
    setHistory({});
    setPetContext(null);
    const freshProfile = createInitialBehaviorProfile();
    behaviorProfileRef.current = freshProfile;
    setBehaviorProfile(freshProfile);
    prevContextRef.current = null;
    contextBaselineDoneRef.current = false;
    contextLoadedRef.current = false;
    wasBlockedRef.current = false;
    lastCelebratedLevelRef.current = null;
    seenUnreadIdsRef.current.clear();
    skippedNotifIdsRef.current.clear();
    eventVariantMapRef.current.clear();
    activeDeliveryRef.current = null;
    eventQueue.clearAll();
    setPrefs(PET_DEFAULT_PREFERENCES);
    clearTransientOverlays();
    setThinkingPending(false);
    pendingMessageRef.current = null;
    pendingWalkActionRef.current = null;
    thinkingReqIdRef.current++;
    greetingStatusRef.current = 'idle';
    pendingHomeTutorialRef.current = false;
    pendingReplayStepRef.current = null;
    pendingTourRef.current = null;
    setPendingTourUi(null);
    weeklyPromosShownRef.current = 0;
    weeklyPromoWeekStartRef.current = Date.now();
    sessionStartedAtRef.current = Date.now();
    dynamicGuideMapRef.current.clear();
    setActiveGuideSteps([]);
    autoScrolledStepRef.current = '';
    ranPathKeyRef.current = '';
    lastTrackedRouteRef.current = '';
    intelligenceInitializedRef.current = false;
    intelligenceInitPromiseRef.current = null;
    psychologyProfileRef.current = null;
    collectiveModelRef.current = null;
    revenueActionsRef.current = [];
    setUiIntelligence({ revenueActions: [], decision: null, psychologyProfile: null });
    resetRevenueSessionCaps();
    disposeCollectiveLearning();
    engine.request('HIDDEN', 100);
    setHideReason('initialising');

    if (!userId) return;
    const id = userId;
    void warmPetSequences(
      [
        'Greetings',
        'Idle_and_Blinking',
        'Jump_and_Landing',
        'Thinking',
        'Celebration',
        'Walking',
        'Pointing_Left',
        'Pointing_Right',
        'Corner_Peeking',
        'Corner_Hiding',
      ],
      responsiveSize(widthRef.current, settingsRef.current.assetConfig),
    );

    void (async () => {
      const [raw, rawBehavior, rawWeekly] = await Promise.all([
        storage.get(`pet_${id}`),
        storage.get(`pet_behavior_${id}`),
        storage.get(`pet_weekly_promos_${id}`),
      ]);
      let local: { preferences?: PetPreferences; history?: History } = {};
      try {
        local = raw ? JSON.parse(raw) : {};
      } catch {}

      try {
        if (rawWeekly) {
          const parsedWeekly = JSON.parse(rawWeekly) as { weekStart?: number; count?: number };
          const ws = typeof parsedWeekly.weekStart === 'number' ? parsedWeekly.weekStart : Date.now();
          if (Date.now() - ws < 7 * 86_400_000) {
            weeklyPromoWeekStartRef.current = ws;
            weeklyPromosShownRef.current = typeof parsedWeekly.count === 'number' ? Math.max(0, parsedWeekly.count) : 0;
          }
        }
      } catch {}

      let parsedBehavior = createInitialBehaviorProfile();
      try {
        if (rawBehavior) {
          parsedBehavior = normalizeBehaviorProfile(JSON.parse(rawBehavior));
          parsedBehavior.sessions += 1;
        }
      } catch {}

      const migrated: History = { ...local.history };
      for (const page of ['home', 'practice', 'arena', 'wallet']) {
        if ((await storage.get(`guide_dismissed_v2_${id}_${page}`)) === 'true') {
          for (let i = 1; i <= 3; i++) migrated[`${page}.${i}`] = 'dismissed';
        }
      }

      let resolvedPrefs = { ...PET_DEFAULT_PREFERENCES, ...local.preferences };
      let resolvedHistory = migrated;

      try {
        const remote = await api<{ preferences: PetPreferences; history: History }>('/v1/pet/me');
        resolvedPrefs = {
          ...PET_DEFAULT_PREFERENCES, ...remote.preferences,
        };
        resolvedHistory = { ...migrated, ...remote.history };
        for (const [tid, status] of Object.entries(migrated)) {
          if (!remote.history[tid]) {
            void api('/v1/pet/history', { method: 'PUT', body: { tutorialId: tid, status } }).catch(() => undefined);
          }
        }
      } catch {}

      if (!alive) return;
      behaviorProfileRef.current = parsedBehavior;
      setBehaviorProfile(parsedBehavior);
      prefsRef.current = resolvedPrefs;
      setPrefs(resolvedPrefs);
      setTelemetryConsent(resolvedPrefs.telemetryConsent !== false);
      setCollectiveTelemetryConsent(resolvedPrefs.telemetryConsent !== false);
      if (resolvedPrefs.personalizationConsent === false) {
        void clearPsychologyProfile(id);
      }
      qc.setQueryData<{ preferences: PetPreferences; history: History }>(['pet-me'], {
        preferences: resolvedPrefs,
        history: resolvedHistory,
      });
      setHistory(resolvedHistory);
      if (resolvedPrefs.hidden) setHideReason('user_dismissed');
      setReady(true);
    })();

    return () => {
      alive = false;
      disposeCollectiveLearning();
    };
  }, [userId, engine, eventQueue, clearTransientOverlays, setHideReason, qc]);

  useEffect(() => {
    if (userId && ready) {
      void storage.set(`pet_${userId}`, JSON.stringify({ preferences: prefs, history }));
    }
  }, [userId, ready, prefs, history]);

  useEffect(() => {
    if (userId && ready) {
      void storage.set(`pet_behavior_${userId}`, JSON.stringify(behaviorProfile));
    }
  }, [userId, ready, behaviorProfile]);

  const updatePreferences = useCallback(
    (patch: Partial<PetPreferences>) => {
      if (patch.promotionsDisabled) {
        eventQueue.clearAll();
      }
      if (patch.personalizationConsent === false) {
        revenueActionsRef.current = [];
        eventQueue.clearRule('revenue_optimization');
        disposeCollectiveLearning();
        if (userId) void clearPsychologyProfile(userId);
      }
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        prefsRef.current = next;
        setTelemetryConsent(next.telemetryConsent !== false);
        setCollectiveTelemetryConsent(
          next.telemetryConsent !== false,
          petContextRef.current?.runtimeSettings?.analyticsEnabled !== false,
        );
        qc.setQueryData<{ preferences: PetPreferences; history?: History }>(['pet-me'], (old) => ({
          ...(old ?? {}),
          preferences: next,
        }));
        void api<PetPreferences>('/v1/pet/preferences', { method: 'PUT', body: patch })
          .then((saved) => {
            qc.setQueryData<{ preferences: PetPreferences; history?: History }>(['pet-me'], (old) => ({
              ...(old ?? {}),
              preferences: saved,
            }));
            void qc.invalidateQueries({ queryKey: ['pet-me'] });
          })
          .catch(() => undefined);
        return next;
      });
    },
    [eventQueue, qc, userId],
  );

  const record = useCallback(
    (step: PetTutorial, status: string) => {
      if (!step.id.startsWith('guide:')) {
        setHistory((old) => ({
          ...old,
          [step.id]: status === 'started' && old[step.id] ? old[step.id] : status,
        }));
        void api('/v1/pet/history', { method: 'PUT', body: { tutorialId: step.id, status } }).catch(() => undefined);
      }
      track(`tutorial_${status}`, step.id);
    },
    [track],
  );

  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now), 60000);
    return () => clearInterval(id);
  }, []);
  const available = useMemo(() => {
    return settings.tutorials
      .filter(
        (t) =>
          !(t.route.startsWith('/store') && config?.['features.flags'].store === false) &&
          !(t.route.startsWith('/duels') && config?.['features.flags'].duels === false) &&
          !(t.route.startsWith('/tournament') && config?.['features.flags'].tournaments === false) &&
          t.enabled &&
          (!t.expiresAt || new Date(t.expiresAt).getTime() > nowMs) &&
          petRouteMatches(t.route, activeRoute) &&
          (!t.subTab || !activeSubTab || t.subTab === activeSubTab) &&
          t.minXp <= (user?.xp ?? 0) &&
          (t.audience === 'ALL' || t.audience === user?.audience),
      )
      .sort((a, b) => b.priority - a.priority);
  }, [settings.tutorials, activeRoute, activeSubTab, user?.xp, user?.audience, config, nowMs]);

  // Mark started tutorials that have since expired cleanly once per tutorial ID.
  useEffect(() => {
    if (!ready) return;
    const nowMs = Date.now();
    for (const t of settings.tutorials) {
      if (
        t.expiresAt &&
        new Date(t.expiresAt).getTime() <= nowMs &&
        historyRef.current[t.id] === 'started' &&
        !recordedExpiredIdsRef.current.has(t.id)
      ) {
        recordedExpiredIdsRef.current.add(t.id);
        record(t, 'expired');
      }
    }
  }, [ready, settings.tutorials, record]);

  useEffect(() => {
    availableRef.current = available;
  }, [available]);

  const dismissToIdle = useCallback(
    (status?: string) => {
      if (tutorialRef.current && status) record(tutorialRef.current, status);
      if (status === 'dismissed') {
        pendingTourRef.current = null;
        setPendingTourUi(null);
        setPendingTourVersion((v) => v + 1);
      }
      if (status === 'dismissed' && activeEvent?.dedupeKey) {
        persistNavMemory({
          dismissedTipIds: Array.from(new Set([...navMemoryRef.current.dismissedTipIds, activeEvent.dedupeKey])).slice(-40),
        });
      }
      if (status === 'dismissed' && activeDeliveryRef.current) {
        sendDelivery('dismiss', activeDeliveryRef.current);
        activeDeliveryRef.current = null;
      }
      menuShownLoggedRef.current = false;
      setSupportComposePrefill({});
      clearTransientOverlays();
      setActiveGuideSteps([]);
      pendingWalkActionRef.current = null;
      autoScrolledStepRef.current = '';
      setThinkingPending(false);
      pendingMessageRef.current = null;
      thinkingReqIdRef.current++;
      moveRef.current(dockRef.current, 420);
      engine.request('IDLE', 10);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const activeEl = document.activeElement as HTMLElement | null;
        const speechEl = document.getElementById('pet-speech');
        if (activeEl && speechEl?.contains(activeEl)) {
          requestAnimationFrame(() => {
            (petTriggerRef.current as unknown as { focus?: () => void })?.focus?.();
          });
        }
      }
    },
    [clearTransientOverlays, engine, record, sendDelivery],
  );

  // Close dialogue cleanly on Web Escape key.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof globalThis.window === 'undefined') return;
    if (!menu && !tutorial && !messageCard && !supportOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissToIdle('dismissed');
    };
    globalThis.window.addEventListener('keydown', onKey);
    return () => globalThis.window.removeEventListener('keydown', onKey);
  }, [menu, tutorial, messageCard, supportOpen, dismissToIdle]);

  const openRef = useRef<(step?: PetTutorial, fromRecall?: boolean) => void>(() => {});
  const open = useCallback(
    (step?: PetTutorial, fromRecall = false) => {
      if (blockedRef.current || !ready) return;
      if (pathRef.current === '/home') greetingStatusRef.current = 'done';
      pendingHomeTutorialRef.current = false;
      autoScrolledStepRef.current = '';
      clearTransientOverlays();
      if (!step) {
        setActiveGuideSteps([]);
        setUiIntelligence({
          revenueActions: revenueActionsRef.current,
          decision: lastDecisionRef.current,
          psychologyProfile: psychologyProfileRef.current,
        });
      }
      setMenu(!step);
      setTutorial(step ?? null);
      setHideReason('none');
      void syncRuntimeRef.current(true);

      const currentState = engine.getSnapshot().state;
      if (fromRecall || currentState === 'HIDDEN') {
        const zone = selectPeekZone('lower-right');
        const pSize = responsiveSize(widthRef.current, settingsRef.current.assetConfig);
        const leftPeek = isLeftPeekZone(zone);
        const railOffset = leftPeek && hasNavRailRef.current ? 112 : 0;
        const startPos = {
          x: rightEdgePeekX(widthRef.current, pSize, leftPeek, railOffset),
          y: peekZoneY(zone, heightRef.current, pSize, insetsTopRef.current, insetsBottomRef.current),
        };
        setPeekZone(zone);
        position.setValue(startPos);
        setDestination(startPos);
        engine.request('PEEKING', 10);
      } else if ((!step || !step.anchor) && currentState !== 'IDLE') {
        moveRef.current(dockRef.current, 350);
        engine.request('IDLE', 10);
      }
      track('interaction');
      if (step) record(step, 'started');
    },
    [ready, engine, position, track, record, setHideReason, clearTransientOverlays, selectPeekZone],
  );
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const startPageGuide = useCallback(async () => {
    if (blockedRef.current || !ready) return;
    const curPath = activeRouteRef.current;
    const curSubTab = activeSubTabRef.current;
    const configured = availableRef.current;
    const mountedConfigured: PetTutorial[] = [];
    for (const step of configured) {
      if (!step.anchor) {
        mountedConfigured.push(step);
      } else if (await anchors.measure(step.anchor)) {
        mountedConfigured.push(step);
      }
    }
    if (mountedConfigured.length > 0) {
      const chain: PetTutorial[] = mountedConfigured.map((step, i) => ({
        ...step,
        next:
          step.next ||
          (step.continueRoute
            ? ''
            : i + 1 < mountedConfigured.length
              ? mountedConfigured[i + 1].id
              : ''),
      }));
      dynamicGuideMapRef.current.clear();
      for (const s of chain) dynamicGuideMapRef.current.set(s.id, s);
      setActiveGuideSteps(chain.map((s) => s.id));
      openRef.current(chain[0]);
      return;
    }

    const pageEntry = resolvePetPageEntry(curPath);
    const normSubTab = curPath === '/arena' ? normalizeArenaSubTab(curSubTab) : curSubTab;
    const mountedSpecs: NonNullable<typeof pageEntry>['anchors'][number][] = [];
    for (const spec of pageEntry?.anchors ?? []) {
      if (spec.id.endsWith('.greeting') || spec.id.endsWith('.overview')) continue;
      const specSub = spec.subTab && curPath === '/arena' ? normalizeArenaSubTab(spec.subTab) : spec.subTab;
      if (specSub && normSubTab && specSub !== normSubTab) continue;
      if (await anchors.measure(spec.id)) {
        mountedSpecs.push(spec);
      }
    }

    if (mountedSpecs.length > 0) {
      const kb = knowledgeForRoute(
        curPath,
        settingsRef.current,
        appConfigRef.current,
        petContextRef.current?.support.ticketsEnabled ?? true,
      );
      const steps: PetTutorial[] = mountedSpecs.slice(0, 5).map((spec, idx, arr) => {
        const kbEn = idx === 0 && kb?.summaryEn ? ` — ${kb.summaryEn}` : '';
        const kbHi = idx === 0 && kb?.summaryHi ? ` — ${kb.summaryHi}` : '';
        return {
          id: `guide:${curPath}:${idx}`,
          route: curPath,
          anchor: spec.id,
          en: `${spec.labelEn}${kbEn}`,
          hi: `${spec.labelHi}${kbHi}`,
          animation: 'Pointing_Left',
          trigger: 'manual',
          completion: 'acknowledge',
          next: idx + 1 < arr.length ? `guide:${curPath}:${idx + 1}` : '',
          priority: 10,
          minXp: 0,
          audience: 'ALL',
          enabled: true,
        };
      });
      dynamicGuideMapRef.current.clear();
      for (const s of steps) dynamicGuideMapRef.current.set(s.id, s);
      setActiveGuideSteps(steps.map((s) => s.id));
      openRef.current(steps[0]);
      return;
    }

    // Fallback: open clean contextual card when no walkthrough anchors are currently visible.
    openRef.current();
  }, [anchors, ready]);

  const explain = useCallback(() => {
    void startPageGuide();
  }, [startPageGuide]);

  useEffect(() => {
    registerHelp(() => explain);
  }, [registerHelp, explain]);

  // Blocked effect.
  useEffect(() => {
    engine.setBlocked(blocked);
    if (blocked) {
      if (explicitBlockedRoute) wasBlockedRef.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      clearTransientOverlays();
      setActiveGuideSteps([]);
      pendingWalkActionRef.current = null;
      pendingHomeTutorialRef.current = false;
      setThinkingPending(false);
      pendingMessageRef.current = null;
      thinkingReqIdRef.current++;
      if (!user || !settings.enabled) setHideReason('preference_disabled');
      else if (explicitBlockedRoute || duelQuestionActive) setHideReason('blocked_route');
      else if (!active) setHideReason('backgrounded');
    }
    return () => position.stopAnimation();
  }, [blocked, engine, position, user, settings.enabled, explicitBlockedRoute, duelQuestionActive, active, clearTransientOverlays, setHideReason]);

  // Record real cross-page context memory on every route/subTab transition (ignoring transient auth/redirect shells).
  const prevTrackedRouteRef = useRef<{ route: string; subTab: string | null } | null>(null);
  useEffect(() => {
    const ignoredPrev = new Set(['/', '/intro', '/login', '/register', '/phone', '/onboarding']);
    const prev = prevTrackedRouteRef.current;
    const normCurrent = normalizePetRoute(path);
    const curSub = activeSubTab ?? null;
    if (!prev || prev.route !== normCurrent || prev.subTab !== curSub) {
      const visited = ignoredPrev.has(normCurrent)
        ? navMemoryRef.current.visitedRoutes
        : Array.from(new Set([...navMemoryRef.current.visitedRoutes, normCurrent])).slice(-12);
      const validPrev = prev && prev.route !== normCurrent && !ignoredPrev.has(prev.route);
      persistNavMemory({
        lastRoute: validPrev ? prev.route : navMemoryRef.current.lastRoute,
        lastSubTab: validPrev ? prev.subTab : navMemoryRef.current.lastSubTab,
        visitedRoutes: visited,
      });
      prevTrackedRouteRef.current = { route: normCurrent, subTab: curSub };
    }
  }, [path, activeSubTab, persistNavMemory]);

  // Navigation effect: cancel outdated tutorials, sync config/context (15s throttled), and resume cross-route guide.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    clearTransientOverlays();
    pendingWalkActionRef.current = null;
    autoScrolledStepRef.current = '';
    setThinkingPending(false);
    pendingMessageRef.current = null;
    thinkingReqIdRef.current++;
    void syncRuntimeRef.current(false);

    const snap = engine.getSnapshot();
    if (
      ['WALKING', 'POINTING_LEFT', 'POINTING_RIGHT', 'THINKING', 'PEEKING', 'CELEBRATING'].includes(snap.state) ||
      (path !== '/home' && ['GREETING', 'JUMPING', 'LANDING'].includes(snap.state))
    ) {
      moveRef.current(dockRef.current, 300);
      engine.request('IDLE', 5);
    }

    if (
      ready &&
      !blocked &&
      pendingReplayStepRef.current &&
      petRouteMatches(pendingReplayStepRef.current.route, path)
    ) {
      const resumeStep = pendingReplayStepRef.current;
      pendingReplayStepRef.current = null;
      const t = setTimeout(() => {
        if (!blockedRef.current) openRef.current(resumeStep);
      }, 280);
      return () => clearTimeout(t);
    }
  }, [path, ready, blocked, engine, clearTransientOverlays]);

  // Re-evaluate contextual intelligence when screen sub-tab or view-state changes (without re-triggering Home greeting).
  const prevSubTabStateRef = useRef<string | undefined>(undefined);
  const prevViewStateRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ready || blocked || quietOnly || !petContextRef.current) {
      prevSubTabStateRef.current = activeSubTab;
      prevViewStateRef.current = activeViewState;
      return;
    }
    const subChanged = prevSubTabStateRef.current !== activeSubTab;
    const viewChanged = prevViewStateRef.current !== activeViewState;
    prevSubTabStateRef.current = activeSubTab;
    prevViewStateRef.current = activeViewState;
    if (!subChanged && !viewChanged) return;

    const ctx = petContextRef.current;
    const now = Date.now();
    const arenaDerived = deriveArenaPageContextEvents(
      ctx,
      settingsRef.current,
      behaviorProfileRef.current,
      now,
      activeRoute,
      activeSubTab,
    );
    const storeDerived = deriveStorePageContextEvents(
      ctx,
      settingsRef.current,
      behaviorProfileRef.current,
      now,
      activeRoute,
    );
    for (const ev of [...arenaDerived, ...storeDerived]) {
      const rule = ruleById(settingsRef.current, ev.ruleId);
      eventQueue.enqueue(ev, rule, now);
    }
    evaluateContextualIntelligence(ctx);
    if (subChanged && activeSubTab) {
      const t = setTimeout(() => {
        dispatchQueuedEventRef.current();
      }, 450);
      return () => clearTimeout(t);
    }
  }, [activeRoute, activeSubTab, activeViewState, ready, blocked, quietOnly, eventQueue, evaluateContextualIntelligence]);

  // Cross-page & cross-tab Tour Continuation Engine: waits up to ~3s for destination screen + anchor to mount and measure.
  useEffect(() => {
    const pending = pendingTourRef.current;
    if (!pending || !ready || blocked) return;

    if (Date.now() - pending.createdAt > 30_000) {
      pendingTourRef.current = null;
      setPendingTourUi(null);
      setPendingTourVersion((v) => v + 1);
      return;
    }

    if (!petRouteMatches(pending.targetRoute, activeRoute)) return;
    if (
      pending.targetSubTab &&
      activeSubTab &&
      normalizeArenaSubTab(pending.targetSubTab) !== normalizeArenaSubTab(activeSubTab)
    ) {
      return;
    }

    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let unsubReg: (() => void) | undefined;

    const launchStep = () => {
      if (cancelled || pendingTourRef.current !== pending || blockedRef.current) return;
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
      unsubReg?.();
      pendingTourRef.current = null;
      setPendingTourUi(null);
      setPendingTourVersion((v) => v + 1);
      openRef.current(pending.step);
    };

    if (!pending.targetAnchorId) {
      pollTimer = setTimeout(launchStep, 260);
      return () => {
        cancelled = true;
        if (pollTimer) clearTimeout(pollTimer);
      };
    }

    const anchorId = pending.targetAnchorId;
    unsubReg = anchors.onRegister((regId) => {
      if (regId === anchorId && !cancelled) {
        void anchors.measure(anchorId).then((r) => {
          if (r) launchStep();
        });
      }
    });

    let attempts = 0;
    const poll = async () => {
      if (cancelled || pendingTourRef.current !== pending) return;
      const r = await anchors.measure(anchorId);
      if (r) {
        launchStep();
        return;
      }
      attempts += 1;
      if (attempts >= 20) {
        cancelled = true;
        unsubReg?.();
        pendingTourRef.current = null;
        setPendingTourUi(null);
        setPendingTourVersion((v) => v + 1);
        return;
      }
      pollTimer = setTimeout(() => void poll(), 150);
    };
    pollTimer = setTimeout(() => void poll(), 120);

    return () => {
      cancelled = true;
      unsubReg?.();
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [activeRoute, activeSubTab, ready, blocked, pendingTourVersion, anchors]);

  // Single atomic greeting & startup visibility coordinator.
  useEffect(() => {
    if (!ready || !userId || blocked) {
      if (blocked) ranPathKeyRef.current = '';
      return;
    }

    if (prefs.hidden) {
      ranPathKeyRef.current = '';
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHideReason('user_dismissed');
      const current = engine.getSnapshot().state;
      const walkingToHide = current === 'WALKING' && pendingWalkActionRef.current?.nextState === 'HIDING';
      if (current !== 'HIDING' && current !== 'HIDDEN' && !walkingToHide) {
        engine.request('HIDDEN', 100);
      }
      return;
    }

    if (hideReasonRef.current === 'user_dismissed') return;
    const runKey = `${userId}:${path}`;
    if (ranPathKeyRef.current === runKey) return;
    ranPathKeyRef.current = runKey;

    let cancelled = false;
    let tutorialTimer: ReturnType<typeof setTimeout> | undefined;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let contextTimer: ReturnType<typeof setTimeout> | undefined;
    let unregisterAnchorListener: (() => void) | undefined;

    const showIdleFallback = () => {
      if (cancelled) return;
      const snap = engine.getSnapshot();
      if (snap.state === 'HIDDEN' && hideReasonRef.current !== 'user_dismissed') {
        setHideReason('none');
        position.setValue(dockRef.current);
        setDestination(dockRef.current);
        engine.request('IDLE', 1);
      }
    };

    const scheduleContextEval = (delayMs = 800) => {
      if (contextTimer) clearTimeout(contextTimer);
      contextTimer = setTimeout(() => {
        if (cancelled) return;
        void fetchContextRef.current(false).then(() => {
          if (!cancelled) dispatchQueuedEventRef.current();
        });
      }, delayMs);
    };

    const run = async () => {
      // Quiet help routes render unobtrusively on tap only — never greet, peek, or auto-tour.
      if (quietOnlyRef.current) {
        showIdleFallback();
        return;
      }

      if (path === '/home' && greetingStatusRef.current === 'idle') {
        greetingStatusRef.current = 'pending';
        const effectiveHours = settingsRef.current.alwaysGreetOnOpen ? 0 : settingsRef.current.greetingHours;
        const last = Number((await storage.get(`pet_greeting_${userId}`)) || 0);
        const cooldownElapsed = Date.now() - last >= effectiveHours * 3600_000;

        if (cancelled) {
          if (greetingStatusRef.current === 'pending') greetingStatusRef.current = 'idle';
          return;
        }

        if (cooldownElapsed) {
          const measureHomeAnchor = async (): Promise<Rect | null> => {
            const direct = await anchors.measure('home.greeting');
            if (direct) return direct;
            return new Promise<Rect | null>((resolve) => {
              let settled = false;
              const finish = (rect: Rect | null) => {
                if (settled) return;
                settled = true;
                unregisterAnchorListener?.();
                if (pollTimer) clearTimeout(pollTimer);
                resolve(rect);
              };

              unregisterAnchorListener = anchors.onRegister((id) => {
                if (id === 'home.greeting' && !cancelled) {
                  void anchors.measure('home.greeting').then((r) => {
                    if (r) finish(r);
                  });
                }
              });

              let attempts = 0;
              const step = async () => {
                if (cancelled || settled) return finish(null);
                const r = await anchors.measure('home.greeting');
                if (r) return finish(r);
                attempts++;
                if (attempts >= 30) return finish(null);
                pollTimer = setTimeout(() => void step(), 150);
              };
              pollTimer = setTimeout(() => void step(), 120);
            });
          };

          const anchor = await measureHomeAnchor();
          if (cancelled) {
            if (greetingStatusRef.current === 'pending') greetingStatusRef.current = 'idle';
            return;
          }

          greetingStatusRef.current = 'done';

          if (anchor) {
            const greetSize = responsiveSize(widthRef.current, settingsRef.current.assetConfig);
            const [xpAnchor, coinsAnchor, heroAnchor] = await Promise.all([
              anchors.measure('home.xp').catch(() => null),
              anchors.measure('home.coins').catch(() => null),
              anchors.measure('home.daily_progress').catch(() => null),
            ]);
            const topHeaderFloorY = Math.max(
              insetsTopRef.current + 68,
              coinsAnchor ? Math.round(coinsAnchor.y + coinsAnchor.height - rootOrigin.current.y + 10) : 0,
            );
            const afterHelloX = anchor.x - rootOrigin.current.x + anchor.width + 8;
            const xpSameRow = Boolean(xpAnchor && Math.abs(xpAnchor.y - anchor.y) < 64);
            const maxClearX =
              xpSameRow && xpAnchor
                ? xpAnchor.x - rootOrigin.current.x - greetSize - 8
                : widthRef.current - greetSize - 12;
            const candidateY = Math.max(
              topHeaderFloorY,
              Math.round(anchor.y - rootOrigin.current.y + (anchor.height - greetSize) / 2),
            );
            const overlapsHeroCard = Boolean(
              heroAnchor &&
                afterHelloX < heroAnchor.x - rootOrigin.current.x + heroAnchor.width + 4 &&
                afterHelloX + greetSize > heroAnchor.x - rootOrigin.current.x - 4 &&
                candidateY < heroAnchor.y - rootOrigin.current.y + heroAnchor.height + 4 &&
                candidateY + greetSize > heroAnchor.y - rootOrigin.current.y - 4,
            );
            const canStandBesideGreeting =
              widthRef.current >= 768 && afterHelloX <= maxClearX && !overlapsHeroCard;
            const start = canStandBesideGreeting
              ? {
                  x: Math.max(8, Math.min(widthRef.current - greetSize - 8, Math.round(afterHelloX))),
                  y: candidateY,
                }
              : {
                  // On mobile 390px or inside a full-width hero card, dock cleanly in lower-right safe padding above the tab bar.
                  ...dockRef.current,
                };
            jumpStart.current = start;
            position.setValue(start);
            setDestination(start);
            setHideReason('none');

            // Mark unseen Home tour as pending so after Greeting -> Jump -> Land settles into IDLE, newcomers still get their Home welcome walkthrough!
            const unseenHome = availableRef.current.find((t) => t.trigger === 'visit' && !historyRef.current[t.id]);
            if (unseenHome) pendingHomeTutorialRef.current = true;

            if (prefsRef.current.hidden || motionReducedRef.current) {
              moveRef.current(dockRef.current, 0);
              engine.request('IDLE', 1);
            } else {
              engine.request('GREETING');
              track('greeting', undefined, 'greeting:open');
            }
            void storage.set(`pet_greeting_${userId}`, String(Date.now()));
            scheduleContextEval(3800);
            return;
          }

          showIdleFallback();
          scheduleContextEval(1000);
          return;
        } else {
          greetingStatusRef.current = 'done';
        }
      }

      // Immediately ground companion in IDLE before awaiting context or tutorial evaluation so pages never stay HIDDEN.
      showIdleFallback();

      // Wait until /v1/pet/context has finished loading before evaluating testsDone < 3 auto-tour rules.
      if (!contextLoadedRef.current) {
        await fetchContextRef.current(false);
        if (cancelled || blockedRef.current || quietOnlyRef.current) return;
      }

      const first = availableRef.current.find((t) => t.trigger === 'visit' && !historyRef.current[t.id]);
      const testsDone = petContextRef.current?.learning.testsCompleted ?? ((userXp ?? 0) > 100 ? 3 : 0);
      const enoughGapSinceLast =
        Date.now() - lastUnsolicitedAtRef.current >= (settingsRef.current.minSecondsBetweenUnsolicited ?? 90) * 1000;
      const canAutoTour =
        Boolean(first) &&
        !prefsRef.current.hidden &&
        !prefsRef.current.paused &&
        !isEditableFocused() &&
        appearances.current < settingsRef.current.maxAppearances &&
        unsolicitedShownRef.current < (settingsRef.current.maxUnsolicitedPerSession ?? 2) &&
        enoughGapSinceLast &&
        Date.now() - lastAppearance.current > settingsRef.current.cooldownSeconds * 1000 &&
        (first!.id === 'home.welcome' || first!.id === 'results.1' || testsDone < 3);

      if (first && canAutoTour) {
        const cooldownOk =
          !navMemoryRef.current.lastProactiveAt ||
          Date.now() - navMemoryRef.current.lastProactiveAt > settingsRef.current.cooldownSeconds * 1000;
        if (cooldownOk && !navMemoryRef.current.dismissedTipIds.includes(`tour:${first.id}`)) {
          tutorialTimer = setTimeout(() => {
            if (cancelled || overlayOpenRef.current || prefsRef.current.paused || prefsRef.current.hidden || isEditableFocused()) return;
            appearances.current++;
            lastAppearance.current = Date.now();
            unsolicitedShownRef.current++;
            lastUnsolicitedAtRef.current = Date.now();
            persistNavMemory({ lastProactiveAt: Date.now() });
            openRef.current(first);
          }, 1200);
          scheduleContextEval(2600);
          return;
        }
      }

      scheduleContextEval(1000);
    };

    void run();
    return () => {
      cancelled = true;
      unregisterAnchorListener?.();
      if (tutorialTimer) clearTimeout(tutorialTimer);
      if (pollTimer) clearTimeout(pollTimer);
      if (contextTimer) clearTimeout(contextTimer);
    };
  }, [ready, userId, userXp, blocked, path, prefs.hidden, anchors, engine, position, track, setHideReason]);

  // State machine spatial trajectories, post-greeting newcomer tour launch, corner peeking, and autonomous idle micro-behaviors.
  useEffect(() => {
    if (state.state === 'HIDING' && motionReduced) {
      engine.complete(state.token);
      return;
    }

    if (state.state === 'WALKING') {
      if (false) {
        activeWalkStopRef.current?.();
        activeWalkStopRef.current = null;
        if (walkStartedAtRef.current > 0) {
          const elapsed = Date.now() - walkStartedAtRef.current;
          walkDurationRef.current = Math.max(80, walkDurationRef.current - elapsed);
          walkStartedAtRef.current = 0;
        }
        return;
      }
      if (motionReduced && walkDestRef.current) {
        position.setValue(walkDestRef.current);
        setDestination(walkDestRef.current);
      } else if (!activeWalkStopRef.current && walkDestRef.current) {
        activeWalkStopRef.current = move(walkDestRef.current, walkDurationRef.current, true);
      }
      const dur = motionReduced ? 80 : walkDurationRef.current;
      walkStartedAtRef.current = Date.now();
      const t = setTimeout(() => {
        if (engine.getSnapshot().token !== state.token) return;
        walkStartedAtRef.current = 0;
        if (walkDestRef.current) {
          position.setValue(walkDestRef.current);
          setDestination(walkDestRef.current);
          walkDestRef.current = null;
        }
        activeWalkStopRef.current = null;
        const action = pendingWalkActionRef.current;
        pendingWalkActionRef.current = null;
        if (action?.nextState === 'HIDING') {
          engine.request('HIDING', 100);
        } else if (action?.nextState === 'IDLE') {
          setRunBackFlipLeft(false);
          engine.complete(state.token);
          engine.request('IDLE', 100);
        } else {
          engine.request(action?.nextState ?? pointing.current, 10);
        }
      }, dur);
      return () => {
        clearTimeout(t);
        if (walkStartedAtRef.current > 0) {
          const elapsed = Date.now() - walkStartedAtRef.current;
          walkDurationRef.current = Math.max(80, walkDurationRef.current - elapsed);
          walkStartedAtRef.current = 0;
        }
      };
    }

    if (state.state === 'JUMPING') {
      if (motionReduced) {
        const stop = move(dock, 0);
        const t = setTimeout(() => {
          if (engine.getSnapshot().token === state.token) engine.complete(state.token);
        }, Math.round(JUMP_ARC_TOTAL_MS / Math.max(0.25, settings.speed)));
        return () => {
          stop();
          clearTimeout(t);
        };
      }

      const spd = Math.max(0.25, settings.speed);
      const mid = {
        x: (jumpStart.current.x + dock.x) / 2,
        y: Math.max(insets.top + 8, Math.min(jumpStart.current.y, dock.y) - 48),
      };
      const anim = Animated.sequence([
        Animated.delay(Math.round(JUMP_TAKEOFF_DELAY_MS / spd)),
        Animated.timing(position, {
          toValue: mid,
          duration: Math.round(JUMP_ASCENT_MS / spd),
          easing: Easing.out(Easing.quad),
          useNativeDriver: Platform.OS !== 'web',
          isInteraction: false,
        }),
        Animated.timing(position, {
          toValue: dock,
          duration: Math.round(JUMP_DESCENT_MS / spd),
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: Platform.OS !== 'web',
          isInteraction: false,
        }),
      ]);
      anim.start(({ finished }) => {
        if (finished) setDestination(dock);
      });
      return () => anim.stop();
    }

    if (state.state === 'LANDING') {
      const landingWait = Math.round(240 / Math.max(0.25, settings.speed));
      const stopSettle = move(dock, Math.min(120, Math.round(landingWait * 0.55)), false);
      const t = setTimeout(() => {
        position.setValue(dock);
        setDestination(dock);
        engine.complete(state.token);
      }, landingWait);
      return () => {
        stopSettle();
        clearTimeout(t);
      };
    }

    if (state.state === 'HIDING') {
      const leftDock = settings.dock === 'left';
      const railOffset = leftDock && hasNavRail ? 112 : 0;
      const targetX = hidingSlideTargetX(width, size, leftDock, railOffset);
      return move({ x: targetX, y: destinationRef.current.y || dock.y }, HIDE_TOTAL_MS / Math.max(0.25, settings.speed), true);
    }

    if (state.state === 'PEEKING') {
      const pSize = responsiveSize(width, settings.assetConfig);
      const leftPeek = isLeftPeekZone(peekZone);
      const railOffset = leftPeek && hasNavRail ? 112 : 0;
      const px = rightEdgePeekX(width, pSize, leftPeek, railOffset);
      const py = peekZoneY(peekZone, height, pSize, insets.top, insets.bottom);
      const stop = move({ x: px, y: py }, 260 / Math.max(0.25, settings.speed));
      if (!menu && !supportOpen) {
        const settleDelay = activeEvent || messageCard ? Math.round(PEEK_TOTAL_MS + 8200) : Math.round(PEEK_TOTAL_MS + 1400);
        // Gentle corner peeks glide back to dock if unclicked.
        peekReturnTimerRef.current = setTimeout(() => {
          if (engine.getSnapshot().token === state.token) {
            setActiveEvent(null);
            setMessageCard(null);
            moveRef.current(dockRef.current, 420);
            engine.request('IDLE', 2);
          }
        }, settleDelay);
      }
      return () => {
        stop();
        if (peekReturnTimerRef.current) {
          clearTimeout(peekReturnTimerRef.current);
          peekReturnTimerRef.current = null;
        }
      };
    }

    if (state.state === 'IDLE' && !quietOnly && !menu && !tutorial && !messageCard && !supportOpen && !prefs.paused && !prefs.hidden) {
      // Launch deferred home newcomer walkthrough smoothly once greeting has settled at dock,
      // ahead of passive queued micro-events (so onboarding notifications don't hijack home.welcome).
      let homeTourTimer: ReturnType<typeof setTimeout> | undefined;
      const firstHome =
        pendingHomeTutorialRef.current && path === '/home' && !isEditableFocused()
          ? availableRef.current.find((t) => t.trigger === 'visit' && !historyRef.current[t.id])
          : undefined;
      if (pendingHomeTutorialRef.current && path === '/home' && !firstHome) {
        pendingHomeTutorialRef.current = false;
      }
      if (firstHome) {
        pendingHomeTutorialRef.current = false;
      }

      // Check queued micro-events, scroll-below suggestions, or gentle autonomous corner peek.
      const queuedTimer = setTimeout(() => {
        if (engine.getSnapshot().token !== state.token) return;
        if (eventQueue.peek()) {
          dispatchQueuedEvent();
        }
      }, 650);

      let scrollTimer: ReturnType<typeof setTimeout> | undefined;
      if (
        settings.scrollSuggestionsEnabled &&
        settings.autonomyEnabled &&
        unsolicitedShownRef.current < (settings.maxUnsolicitedPerSession ?? 2) &&
        !isEditableFocused()
      ) {
        scrollTimer = setTimeout(() => {
          if (
            engine.getSnapshot().token !== state.token ||
            menu ||
            tutorial ||
            messageCard ||
            supportOpen ||
            isEditableFocused() ||
            unsolicitedShownRef.current >= (settingsRef.current.maxUnsolicitedPerSession ?? 2) ||
            Date.now() - lastUnsolicitedAtRef.current < (settingsRef.current.minSecondsBetweenUnsolicited ?? 90) * 1000
          ) {
            return;
          }
          const rule = ruleById(settings, 'scroll_discovery');
          if (!eventQueue.canSchedule(rule, `scroll:${path}`)) return;
          void anchors.findBelowViewport(height, width < 768 ? 56 : 12).then((found) => {
            if (!found || engine.getSnapshot().token !== state.token) return;
            const entry = settings.knowledge.find((k) => k.anchor === found.id && k.enabled);
            const labelEn = entry?.titleEn ?? found.id.split('.').pop()?.replace(/_/g, ' ') ?? 'more sections';
            const labelHi = entry?.titleHi ?? 'नीचे और विकल्प';
            eventQueue.enqueue(
              {
                id: `scroll:${found.id}`,
                ruleId: 'scroll_discovery',
                priority: rule?.priority ?? 8,
                dedupeKey: `scroll:${path}:${found.id}`,
                createdAt: Date.now(),
                expiresAt: Date.now() + 90_000,
                animation: 'Corner_Peeking',
                messageEn: renderPetTemplate(settings.customStrings.scrollPromptEn, { label: labelEn }),
                messageHi: renderPetTemplate(settings.customStrings.scrollPromptHi, { label: labelHi }),
                scrollAnchorId: found.id,
                peekZone: 'lower-right',
              },
              rule,
            );
            dispatchQueuedEvent();
          });
        }, 20_000);
      }

      let idlePeekTimer: ReturnType<typeof setTimeout> | undefined;
      if (
        settings.peekingEnabled &&
        settings.autonomyEnabled &&
        !settings.assetConfig?.disabledAnimations?.includes('Corner_Peeking')
      ) {
        const waitSec = Math.max(30, Math.round(settings.idlePeekSeconds * rng.range(0.75, 1.35)));
        idlePeekTimer = setTimeout(() => {
          if (engine.getSnapshot().token !== state.token || menu || tutorial || messageCard || supportOpen || isEditableFocused()) {
            return;
          }
          if (rng.chance(settings.peekProbability)) {
            triggerPeekZone(selectPeekZone(), null);
          }
        }, waitSec * 1000);
      }

      return () => {
        if (homeTourTimer) clearTimeout(homeTourTimer);
        clearTimeout(queuedTimer);
        if (scrollTimer) clearTimeout(scrollTimer);
        if (idlePeekTimer) clearTimeout(idlePeekTimer);
      };
    }
  }, [
    state,
    move,
    dock,
    engine,
    settings,
    width,
    height,
    menu,
    tutorial,
    messageCard,
    supportOpen,
    activeEvent,
    peekZone,
    motionReduced,
    quietOnly,
    hasNavRail,
    prefs.hidden,
    insets.top,
    insets.bottom,
    position,
    size,
    path,
    anchors,
    eventQueue,
    dispatchQueuedEvent,
    rng,
    triggerPeekZone,
    selectPeekZone,
    prefs.paused,
  ]);

  // Measure targets without changing the reading position; scrolling requires the explicit user tap.
  useEffect(() => {
    if (!tutorial?.anchor || blocked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(null);
    setTargetOffscreen(false);
    let alive = true;
    const isNav = isEdgeUiAnchor(tutorial.anchor);

    const measure = async () => {
      measureRootOrigin();
      const r = await anchors.measure(tutorial.anchor);
      if (!alive) return;
      const local: Rect | null = r
        ? {
            ...r,
            x: r.x - rootOrigin.current.x,
            y: r.y - rootOrigin.current.y,
            ...(r.clipTop !== undefined ? { clipTop: r.clipTop - rootOrigin.current.y } : {}),
            ...(r.clipBottom !== undefined ? { clipBottom: r.clipBottom - rootOrigin.current.y } : {}),
            ...(r.clipLeft !== undefined ? { clipLeft: r.clipLeft - rootOrigin.current.x } : {}),
            ...(r.clipRight !== undefined ? { clipRight: r.clipRight - rootOrigin.current.x } : {}),
          }
        : null;
      const inView = visible(local, width, height, insets.top, isNav);

      setTargetOffscreen(Boolean(local && !inView));
      setTarget((old) => {
        const nextRect = inView ? local : null;
        return JSON.stringify(old) === JSON.stringify(nextRect) ? old : nextRect;
      });
    };

    void measure();
    const unsubScroll = anchors.onScrollChange(() => void measure());
    const unsubNativeScroll = subscribePetScrollActivity(() => void measure());
    const unsubReg = anchors.onRegister((id) => {
      if (id === tutorial.anchor) void measure();
    });
    const timer = setInterval(measure, 420);
    return () => {
      alive = false;
      unsubScroll();
      unsubNativeScroll();
      unsubReg();
      clearInterval(timer);
    };
  }, [tutorial, anchors, blocked, width, height, insets.top, measureRootOrigin]);

  // Walk & auto-correct trajectory dynamically toward moving/scrolled element ID.
  useEffect(() => {
    if (!tutorial) {
      walkedTargetKeyRef.current = '';
      activeWalkStopRef.current?.();
      activeWalkStopRef.current = null;
      return;
    }

    if (!target) {
      walkedTargetKeyRef.current = '';
      if (targetOffscreen && !['IDLE', 'PEEKING'].includes(engine.getSnapshot().state)) {
        activeWalkStopRef.current?.();
        activeWalkStopRef.current = null;
        move(dockRef.current, 320);
        engine.request('IDLE', 10);
      }
      return;
    }

    const isNav = tutorial.anchor.startsWith('nav.');

    // Bucket positions into 6px grid during rapid smooth scrolls to track cleanly without walk-cycle jitter.
    const pointSize = responsiveSize(width, settings.assetConfig);
    const qx = Math.round(target.x / 6) * 6;
    const qy = Math.round(target.y / 6) * 6;
    const targetKey = `${tutorial.id}:${qx},${qy},${Math.round(target.width)},${Math.round(target.height)},${Math.round(width)},${Math.round(height)}`;
    if (walkedTargetKeyRef.current === targetKey) return;
    const wasAlreadyAtPose =
      walkedTargetKeyRef.current.startsWith(`${tutorial.id}:`) &&
      ['POINTING_LEFT', 'POINTING_RIGHT', 'THINKING'].includes(engine.getSnapshot().state);
    walkedTargetKeyRef.current = targetKey;

    const preferredSide = tutorial.animation === 'Pointing_Left' ? 'left' : tutorial.animation === 'Pointing_Right' ? 'right' : undefined;
    const p = beside(target, width, height, pointSize, preferredSide, insets.top, insets.bottom, isNav, hasNavRail);

    const dest = p ?? (() => {
      const aboveY = target.y - pointSize - 12;
      const belowY = target.y + target.height + 12;
      const maxY = height - insets.bottom - (width < 768 ? 84 : 20) - pointSize;
      const minSafeY = Math.max(insets.top + 8, path === '/home' ? insets.top + 72 : 8);
      return aboveY >= minSafeY
        ? { x: dockRef.current.x, y: aboveY, side: 'left' as const }
        : belowY <= maxY
          ? { x: dockRef.current.x, y: belowY, side: 'left' as const }
          : { ...dockRef.current, side: 'left' as const };
    })();

    const finalPose: 'POINTING_LEFT' | 'POINTING_RIGHT' | 'THINKING' =
      tutorial.animation === 'Thinking' ? 'THINKING' : dest.side === 'left' ? 'POINTING_LEFT' : 'POINTING_RIGHT';
    const prevPoint = pointing.current;
    if (finalPose === 'POINTING_LEFT' || finalPose === 'POINTING_RIGHT') {
      pointing.current = finalPose;
    }

    activeWalkStopRef.current?.();
    activeWalkStopRef.current = null;

    if (prefsRef.current.hidden || motionReducedRef.current) {
      move(dest, 0);
      engine.request(finalPose, 10);
      return;
    }

    const dist = Math.hypot(dest.x - destinationRef.current.x, dest.y - destinationRef.current.y);
    // Scroll follow adjustment while already posed: glide smoothly without breaking pose unless direction flips.
    if (wasAlreadyAtPose && dist < 140) {
      activeWalkStopRef.current = move(dest, Math.max(140, Math.round(dist * 1.8)));
      if (prevPoint !== finalPose) engine.request(finalPose, 10);
      return;
    }

    const dur = walkDuration(destinationRef.current, dest, settingsRef.current.speed);
    walkDurationRef.current = dur;
    walkDestRef.current = dest;
    pendingWalkActionRef.current = { nextState: finalPose };
    activeWalkStopRef.current = move(dest, dur, true);
    engine.request('WALKING', 10);
  }, [target, targetOffscreen, tutorial, engine, move, width, height, path, insets.top, insets.bottom, hasNavRail, settings.assetConfig]);

  const findTutorialStep = useCallback(
    (
      id: string,
      currentRoute: string,
      allowCrossRoute: boolean,
      tutorialsList: PetTutorial[],
    ): PetTutorial | undefined => {
      const fromSettings = tutorialsList.find((t) => t.id === id && t.enabled);
      if (!fromSettings) return undefined;
      return allowCrossRoute || petRouteMatches(fromSettings.route, currentRoute) ? fromSettings : undefined;
    },
    [],
  );

  const computeContinuationStep = useCallback(
    (
      step: PetTutorial,
      currentRoute: string,
      currentSubTab: string | undefined,
      tutorialsList: PetTutorial[],
    ): { step: PetTutorial; targetRoute: string; targetSubTab?: string; targetAnchorId?: string } | null => {
      const resolvedNext = step.next ? findTutorialStep(step.next, currentRoute, true, tutorialsList) : undefined;
      if (resolvedNext) {
        const isDifferentPage = !petRouteMatches(resolvedNext.route, currentRoute);
        const isDifferentTab = Boolean(resolvedNext.subTab && resolvedNext.subTab !== currentSubTab);
        if (isDifferentPage || isDifferentTab || step.continueRoute || step.continueTab) {
          return {
            step: resolvedNext,
            targetRoute: step.continueRoute || resolvedNext.route,
            targetSubTab: step.continueTab || resolvedNext.subTab,
            targetAnchorId: step.continueAnchorId || resolvedNext.anchor || undefined,
          };
        }
        return null;
      }

      if (step.continueRoute || step.continueTab || step.continueAnchorId) {
        const targetRoute = step.continueRoute || currentRoute;
        const targetSubTab = step.continueTab;
        const targetAnchorId = step.continueAnchorId || undefined;
        const matchInTutorials = tutorialsList.find(
          (t) =>
            t.enabled &&
            petRouteMatches(t.route, targetRoute) &&
            (!targetSubTab || !t.subTab || t.subTab === targetSubTab) &&
            (!targetAnchorId || t.anchor === targetAnchorId),
        );
        if (matchInTutorials) {
          return {
            step: matchInTutorials,
            targetRoute,
            targetSubTab: targetSubTab || matchInTutorials.subTab,
            targetAnchorId: targetAnchorId || matchInTutorials.anchor || undefined,
          };
        }
        const targetEntry = resolvePetPageEntry(targetRoute);
        const anchorSpec = targetAnchorId
          ? targetEntry?.anchors.find((a) => a.id === targetAnchorId)
          : targetEntry?.anchors.find(
              (a) =>
                !a.id.endsWith('.greeting') &&
                !a.id.endsWith('.overview') &&
                (!targetSubTab || !a.subTab || a.subTab === targetSubTab),
            );
        const destLabelEn = anchorSpec?.labelEn || targetEntry?.titleEn || pageLabel(targetRoute, false);
        const destLabelHi = anchorSpec?.labelHi || targetEntry?.titleHi || pageLabel(targetRoute, true);
        const syntheticStep: PetTutorial = {
          id: `cont:${step.id}->${targetRoute}:${targetSubTab ?? ''}:${anchorSpec?.id ?? targetAnchorId ?? ''}`,
          route: targetRoute,
          ...(targetSubTab ? { subTab: targetSubTab } : {}),
          anchor: anchorSpec?.id ?? targetAnchorId ?? '',
          ...(step.funnel ? { funnel: step.funnel } : {}),
          en: anchorSpec
            ? `Here is ${destLabelEn}. Tap "Got it" or interact to continue.`
            : `Welcome to ${destLabelEn}. Let’s continue from here!`,
          hi: anchorSpec
            ? `यहाँ "${destLabelHi}" है। आगे बढ़ने के लिए "समझ गया" दबाएँ।`
            : `${destLabelHi} में स्वागत है। यहाँ से आगे बढ़ें!`,
          animation: anchorSpec ? 'Pointing_Left' : 'Greetings',
          trigger: 'manual',
          completion: 'acknowledge',
          next: '',
          priority: step.priority,
          minXp: 0,
          audience: 'ALL',
          enabled: true,
        };
        return {
          step: syntheticStep,
          targetRoute,
          targetSubTab,
          targetAnchorId: syntheticStep.anchor || undefined,
        };
      }
      return null;
    },
    [findTutorialStep],
  );

  const resolveStepById = useCallback(
    (id: string, allowCrossRoute = true): PetTutorial | undefined => {
      const curRoute = activeRouteRef.current;
      const dyn = dynamicGuideMapRef.current.get(id);
      if (dyn && (allowCrossRoute || petRouteMatches(dyn.route, curRoute))) return dyn;
      return findTutorialStep(id, curRoute, allowCrossRoute, settingsRef.current.tutorials);
    },
    [findTutorialStep],
  );

  const navigateToTourStep = useCallback(
    (cont: { step: PetTutorial; targetRoute: string; targetSubTab?: string; targetAnchorId?: string }) => {
      dynamicGuideMapRef.current.set(cont.step.id, cont.step);
      pendingTourRef.current = {
        ...cont,
        createdAt: Date.now(),
      };
      setPendingTourUi({
        step: cont.step,
        targetRoute: cont.targetRoute,
        targetSubTab: cont.targetSubTab,
        targetAnchorId: cont.targetAnchorId,
      });
      setPendingTourVersion((v) => v + 1);
      menuShownLoggedRef.current = false;
      setSupportComposePrefill({});
      clearTransientOverlays();
      const normalizedTarget = cont.targetRoute.replace(/\/\*$/, '') || '/home';
      const url =
        cont.targetSubTab && !normalizedTarget.includes('?')
          ? `${normalizedTarget}?tab=${encodeURIComponent(cont.targetSubTab)}`
          : normalizedTarget;
      trackTelemetryFunnel(cont.step.funnel ?? 'tour', 'tour_continue', normalizedTarget, {
        tab: cont.targetSubTab,
        stepId: cont.step.id,
      });
      if (!petRouteMatches(normalizedTarget, activeRouteRef.current) || cont.targetSubTab) {
        router.push(url as never);
      }
    },
    [clearTransientOverlays],
  );

  const advanceInteractiveStep = useCallback(
    (step: PetTutorial): boolean => {
      const cont = computeContinuationStep(
        step,
        activeRouteRef.current,
        activeSubTabRef.current,
        settingsRef.current.tutorials,
      );
      if (cont) {
        navigateToTourStep(cont);
        return true;
      }
      const samePageNext = step.next ? resolveStepById(step.next, false) : undefined;
      if (samePageNext) {
        openRef.current(samePageNext);
        return true;
      }
      return false;
    },
    [computeContinuationStep, navigateToTourStep, resolveStepById],
  );

  // Real target interaction tracking across ALL anchored UI elements (clicks, choices, psychology) + interactive tutorial completion.
  useEffect(
    () =>
      anchors.onInteraction((id) => {
        if (prefsRef.current.personalizationConsent !== false) {
          updateBehaviorProfile((prev) => {
            const next = recordAnchorInteraction(prev, id, petContextRef.current);
            const specificEvent = eventForAnchorClick(id);
            if (specificEvent) {
              track(specificEvent, id, `click:${id}`, { persona: next.persona, coinStage: next.coinStage });
            }
            return next;
          });
        } else {
          const specificEvent = eventForAnchorClick(id);
          if (specificEvent) track(specificEvent, id, `click:${id}`);
        }

        const step = tutorialRef.current;
        if (step?.completion === 'interact' && step.anchor === id) {
          track('target_interacted', step.id);
          record(step, 'completed');
          if (advanceInteractiveStep(step)) {
            return;
          }
          clearTransientOverlays();
          moveRef.current(dockRef.current, 450);
          engine.request('IDLE', 10);
        }
      }),
    [anchors, track, record, clearTransientOverlays, engine, updateBehaviorProfile, advanceInteractiveStep],
  );

  // Genuine XP / milestone Celebration reaction (deduped against context level_up events).
  useEffect(() => {
    const xp =
      contextBaselineDoneRef.current && ctxXp !== undefined && userXp !== undefined
        ? Math.max(userXp, ctxXp)
        : (userXp ?? ctxXp);
    if (prevAcc.current !== userId) {
      prevAcc.current = userId;
      prevXp.current = xp ?? null;
      return;
    }
    if (xp === undefined) {
      prevXp.current = null;
      return;
    }
    if (blocked || quietOnly) return;
    const prev = prevXp.current;
    prevXp.current = xp;
    if (prev !== null && xp > prev && !blocked && !quietOnly && !prefs.hidden && !prefs.paused && settings.celebrate) {
      const oldLevel = resolveUserLevel(prev, config).level;
      const newLevel = resolveUserLevel(xp, config).level;
      const isLevelUp = newLevel > oldLevel;

      if (isLevelUp) {
        if (lastCelebratedLevelRef.current !== null && newLevel <= lastCelebratedLevelRef.current) {
          return;
        }
        lastCelebratedLevelRef.current = newLevel;
        eventQueue.clearRule('level_up');
        track('level_up', undefined, `lvl:${newLevel}`);
      }

      clearTransientOverlays();
      move(dock, 0);
      const text = isLevelUp
        ? renderPetTemplate(hi ? settings.customStrings.celebrateLevelHi : settings.customStrings.celebrateLevelEn, {
            level: newLevel,
            xp,
          })
        : renderPetTemplate(hi ? settings.customStrings.celebrateXpHi : settings.customStrings.celebrateXpEn, { xp });
      showMessage({ text });
      engine.request('CELEBRATING', 25);
    }
  }, [
    userXp,
    ctxXp,
    userId,
    blocked,
    quietOnly,
    prefs.hidden,
    prefs.paused,
    settings.celebrate,
    settings.customStrings,
    config,
    move,
    dock,
    hi,
    engine,
    eventQueue,
    track,
    clearTransientOverlays,
    showMessage,
  ]);

  const next = () => {
    if (!tutorial || tutorial.completion !== 'acknowledge') return;
    record(tutorial, 'acknowledged');
    const cont = computeContinuationStep(tutorial, activeRoute, activeSubTab, settings.tutorials);
    if (cont) {
      navigateToTourStep(cont);
      return;
    }
    const following = tutorial.next ? resolveStepById(tutorial.next, false) : undefined;
    if (following) open(following);
    else dismissToIdle();
  };

  const skipEntireTour = () => {
    if (!tutorial) return;
    let cur: PetTutorial | undefined = tutorial;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      record(cur, 'skipped');
      cur = cur.next ? resolveStepById(cur.next, true) : undefined;
    }
    pendingTourRef.current = null;
    setPendingTourUi(null);
    setPendingTourVersion((v) => v + 1);
    dismissToIdle();
  };

  const replayBeginnerGuide = () => {
    if (quietOnly) {
      void startPageGuide();
      return;
    }
    const startStep =
      available.find((t) => t.id === 'home.welcome') ??
      available.find((t) => t.id === 'home.1') ??
      available[0] ??
      settings.tutorials.find((t) => t.id === 'home.welcome') ??
      settings.tutorials.find((t) => t.id === 'home.1');
    if (startStep) {
      if (!petRouteMatches(startStep.route, activeRoute)) {
        pendingReplayStepRef.current = startStep;
        clearTransientOverlays();
        router.push(startStep.route as never);
      } else {
        open(startStep);
      }
    } else {
      void startPageGuide();
    }
  };
  void replayBeginnerGuide;

  const handleSubmitSupport = async (payload: SupportTicketPayload) => {
    setSupportBusy(true);
    setSupportError(null);
    try {
      const tk = await api<TicketDto>('/v1/me/tickets', {
        method: 'POST',
        body: { category: payload.category, subject: payload.subject, message: payload.message },
      });
      track('support_submitted', tk.id, `ticket:${tk.id}`);
      setSupportSuccessId(tk.id);
      void qc.invalidateQueries({ queryKey: ['tickets'] });
      void fetchContext(true);
    } catch (e) {
      setSupportError(
        e instanceof ApiError && e.status > 0 ? e.message : t('pet.supportErrorNetwork'),
      );
    } finally {
      setSupportBusy(false);
    }
  };

  const openQuickReplyRef = useRef<(qr: PetContextualQuickReply, siblings: PetContextualQuickReply[]) => void>(() => {});
  const openQuickReply = useCallback(
    (qr: PetContextualQuickReply, siblings: PetContextualQuickReply[]) => {
      const followUps: PetQuickReply[] = siblings
        .filter((s) => s.id !== qr.id)
        .slice(0, 3)
        .map((s) => ({
          id: s.id,
          label: hi ? s.labelHi : s.labelEn,
          onPress: () => openQuickReplyRef.current(s, siblings),
        }));

      const targetRoute = qr.route
        ? qr.subTab && !qr.route.includes('?')
          ? `${qr.route}?tab=${encodeURIComponent(qr.subTab)}`
          : qr.route
        : undefined;

      trackTelemetryFunnel(qr.funnel ?? 'assistant', 'quick_reply', activeRouteRef.current, {
        id: qr.id,
        targetRoute,
      });
      if (qr.funnel) {
        updateBehaviorProfile((p) => recordRecommendationFollowed(p, `qr:${qr.id}`));
      }

      clearTransientOverlays();
      showMessage({
        text: hi ? qr.replyHi : qr.replyEn,
        ...(targetRoute && (qr.actionLabelEn || qr.actionLabelHi)
          ? {
              actionLabel: hi ? qr.actionLabelHi || qr.actionLabelEn : qr.actionLabelEn || qr.actionLabelHi,
              onAction: () => {
                clearTransientOverlays();
                router.push(targetRoute as never);
              },
            }
          : qr.scrollAnchorId
            ? {
                actionLabel: hi ? qr.actionLabelHi || 'वहाँ दिखाएँ' : qr.actionLabelEn || 'Show me',
                onAction: () => {
                  clearTransientOverlays();
                  anchors.scrollToAnchor(qr.scrollAnchorId!, !motionReducedRef.current);
                },
              }
            : {}),
        ...(followUps.length > 0 ? { quickReplies: followUps } : {}),
      });
    },
    [anchors, clearTransientOverlays, hi, showMessage, updateBehaviorProfile],
  );
  useEffect(() => {
    openQuickReplyRef.current = openQuickReply;
  }, [openQuickReply]);

  const handleQuickQuestion = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (!trimmed) return;
      const res = answerQuickSupportQuestion(
        trimmed,
        petContextRef.current,
        settingsRef.current,
        activeRouteRef.current,
        hi,
        activeSubTabRef.current,
      );
      trackTelemetryFunnel('support', 'quick_question', activeRouteRef.current, {
        answered: res.answered,
        len: trimmed.length,
        subTab: activeSubTabRef.current,
      });

      const followUps: PetQuickReply[] = (res.quickReplies ?? []).slice(0, 3).map((qr) => ({
        id: qr.id,
        label: hi ? qr.labelHi : qr.labelEn,
        onPress: () => openQuickReplyRef.current(qr, res.quickReplies ?? []),
      }));

      clearTransientOverlays();
      const canSupportTicket =
        settingsRef.current.supportEnabled && (petContextRef.current?.support.ticketsEnabled ?? true);
      showMessage({
        text: res.text,
        ...(res.actionLabel && res.actionRoute
          ? {
              actionLabel: res.actionLabel,
              onAction: () => {
                clearTransientOverlays();
                router.push(res.actionRoute as never);
              },
            }
          : {}),
        ...(canSupportTicket
          ? {
              secondaryActionLabel: res.secondaryLabel || (hi ? 'सहायता टिकट बनाएँ' : 'Ask Support'),
              onSecondaryAction: () => {
                setSupportComposePrefill({ subject: trimmed.slice(0, 120), view: 'compose' });
                setSupportFromMenu(true);
                clearTransientOverlays();
                setSupportOpen(true);
                track('support_started');
                void fetchContextRef.current(true);
              },
            }
          : res.secondaryLabel && res.secondaryRoute
            ? {
                secondaryActionLabel: res.secondaryLabel,
                onSecondaryAction: () => {
                  clearTransientOverlays();
                  router.push(res.secondaryRoute as never);
                },
              }
            : {}),
        ...(followUps.length > 0 ? { quickReplies: followUps } : {}),
      });
    },
    [clearTransientOverlays, hi, showMessage, track],
  );

  const pageEntry = resolvePetPageEntry(activeRoute);
  const pageTitle = pageEntry ? (hi ? pageEntry.titleHi : pageEntry.titleEn) : pageLabel(activeRoute, hi);

  const { contextSummary, subTabLabel, recommendations, menuQuickReplies } = useMemo(() => {
    if (quietOnly) {
      const kb = knowledgeForRoute(activeRoute, settings, config, petContext?.support.ticketsEnabled ?? true);
      const quietSummary = kb
        ? (hi ? kb.summaryHi || kb.summaryEn : kb.summaryEn) || t('pet.quietSummary')
        : t('pet.quietSummary');
      return {
        contextSummary: quietSummary,
        subTabLabel: undefined as string | undefined,
        recommendations: [] as PetRecommendation[],
        menuQuickReplies: [] as PetQuickReply[],
      };
    }

    const view = buildContextualAssistantView(
      activeRoute,
      petContext,
      behaviorProfile,
      settings,
      prefs,
      hi,
      {
        subTab: activeSubTab,
        viewState: activeViewState,
        revenueActions: uiIntelligence.revenueActions,
        decision: uiIntelligence.decision,
        psychologyProfile: uiIntelligence.psychologyProfile,
      },
    );

    const mappedRecs: PetRecommendation[] = view.actions.slice(0, 3).map((act) => ({
      id: act.id,
      title: hi ? act.titleHi || act.titleEn || act.labelHi : act.titleEn || act.labelEn,
      detail: hi ? act.detailHi || act.detailEn : act.detailEn || act.detailHi,
      badge: hi ? act.badgeHi || act.badgeEn : act.badgeEn || act.badgeHi,
      actionLabel: hi ? act.labelHi : act.labelEn,
      onPress: () => {
        updateBehaviorProfile((p) => recordRecommendationFollowed(p, act.id));
        trackTelemetryFunnel(act.funnel ?? 'assistant', 'pet_rec_click', activeRouteRef.current, {
          id: act.id,
          targetRoute: act.route,
          subTab: act.subTab,
        });
        if (act.campaignId || act.id.startsWith('opt:') || act.id.startsWith('hint:') || act.id.startsWith('dec:')) {
          sendDelivery('click', {
            deliveryId: `menu:${act.id}`,
            sourceKind: act.campaignId ? 'campaign' : 'menu_recommendation',
            sourceId: act.campaignId ?? act.id,
            campaignId: act.campaignId,
            variantId: act.variantId,
            actionId: act.id,
          });
        }
        clearTransientOverlays();
        if (
          act.scrollAnchorId &&
          (!act.route || petRouteMatches(act.route, activeRouteRef.current)) &&
          (!act.subTab || act.subTab === activeSubTabRef.current)
        ) {
          anchors.scrollToAnchor(act.scrollAnchorId, !motionReducedRef.current);
          return;
        }
        if (act.route) {
          const target =
            act.subTab && !act.route.includes('?')
              ? `${act.route}?tab=${encodeURIComponent(act.subTab)}`
              : act.route;
          router.push(target as never);
        }
      },
    }));

    const replyList = view.quickReplies ?? [];
    const mappedQuickReplies: PetQuickReply[] = replyList.slice(0, 4).map((qr) => ({
      id: qr.id,
      label: hi ? qr.labelHi : qr.labelEn,
      onPress: () => openQuickReplyRef.current(qr, replyList),
    }));

    const prevRoute = navMemoryUi.lastRoute;
    const prevLabel = prevRoute && prevRoute !== activeRoute ? pageLabel(prevRoute, hi) : null;
    const baseSummary = hi ? view.summaryHi : view.summaryEn;
    const memorySummary = prevLabel
      ? hi
        ? `पिछला पेज: ${prevLabel} · ${baseSummary}`
        : `From ${prevLabel} · ${baseSummary}`
      : baseSummary;

    return {
      contextSummary: memorySummary,
      subTabLabel: hi ? view.subTabLabelHi || view.subTabLabelEn : view.subTabLabelEn || view.subTabLabelHi,
      recommendations: mappedRecs.slice(0, 3),
      menuQuickReplies: mappedQuickReplies,
    };
  }, [
    quietOnly,
    activeRoute,
    activeSubTab,
    activeViewState,
    hi,
    t,
    petContext,
    behaviorProfile,
    settings,
    prefs,
    uiIntelligence,
    navMemoryUi,
    clearTransientOverlays,
    anchors,
    updateBehaviorProfile,
    sendDelivery,
  ]);

  useEffect(() => {
    if (menu && !menuShownLoggedRef.current && recommendations.length > 0) {
      menuShownLoggedRef.current = true;
      updateBehaviorProfile((p) => recordRecommendationShown(p));
    }
    if (!menu) {
      menuShownLoggedRef.current = false;
    }
  }, [menu, recommendations.length, updateBehaviorProfile]);

  const menuContinueTourLabel = useMemo(() => {
    if (quietOnly) return undefined;
    if (pendingTourUi) {
      const destEntry = resolvePetPageEntry(pendingTourUi.targetRoute);
      const destTitle = destEntry
        ? hi
          ? destEntry.titleHi
          : destEntry.titleEn
        : pageLabel(pendingTourUi.targetRoute, hi);
      return t('pet.continueTour', { page: destTitle });
    }

    for (const candidate of available) {
      const cont = computeContinuationStep(candidate, activeRoute, activeSubTab, settings.tutorials);
      if (cont) {
        const destEntry = resolvePetPageEntry(cont.targetRoute);
        const destTitle = destEntry
          ? hi
            ? destEntry.titleHi
            : destEntry.titleEn
          : pageLabel(cont.targetRoute, hi);
        return t('pet.continueTour', { page: destTitle });
      }
    }
    return undefined;
  }, [quietOnly, pendingTourUi, available, activeRoute, activeSubTab, settings.tutorials, hi, t, computeContinuationStep]);

  const handleContinueTourPress = useCallback(() => {
    setMenu(false);
    const pending = pendingTourRef.current;
    if (pending) {
      if (
        petRouteMatches(pending.targetRoute, activeRouteRef.current) &&
        (!pending.targetSubTab || pending.targetSubTab === activeSubTabRef.current)
      ) {
        const step = pending.step;
        pendingTourRef.current = null;
        setPendingTourUi(null);
        setPendingTourVersion((v) => v + 1);
        open(step);
      } else {
        navigateToTourStep(pending);
      }
      return;
    }

    for (const candidate of availableRef.current) {
      const cont = computeContinuationStep(
        candidate,
        activeRouteRef.current,
        activeSubTabRef.current,
        settingsRef.current.tutorials,
      );
      if (cont) {
        record(candidate, 'started');
        navigateToTourStep(cont);
        return;
      }
    }
  }, [open, navigateToTourStep, computeContinuationStep, record]);

  const tutorialNextContinuation = tutorial
    ? computeContinuationStep(tutorial, activeRoute, activeSubTab, settings.tutorials)
    : null;
  const tutorialNextLabel = tutorialNextContinuation
    ? (() => {
        const destEntry = resolvePetPageEntry(tutorialNextContinuation.targetRoute);
        const destTitle = destEntry
          ? hi
            ? destEntry.titleHi
            : destEntry.titleEn
          : pageLabel(tutorialNextContinuation.targetRoute, hi);
        return t('pet.continueTour', { page: destTitle });
      })()
    : undefined;

  const canGuideHere =
    available.length > 0 ||
    (pageEntry?.anchors?.some(
      (a) =>
        !a.id.endsWith('.greeting') &&
        !a.id.endsWith('.overview') &&
        (!a.subTab || !activeSubTab || normalizeArenaSubTab(a.subTab) === normalizeArenaSubTab(activeSubTab)),
    ) ?? false);

  // Derive the opt-in Starter Guide Checklist dynamically from Admin-configured settings.tutorials
  // (zero hardcoded labels, routes, or steps — strictly respects feature flags & Admin config).
  const starterQuests = useMemo<PetStarterQuestItem[]>(() => {
    const visited = new Set(navMemoryUi.visitedRoutes);
    const flags = config?.['features.flags'];
    const walletEnabled = Boolean(config?.['wallet.settings']?.enabled);
    const refEnabled = Boolean(walletEnabled && config?.['referral.settings']?.enabled);
    const duelsEnabled = flags?.duels !== false;
    const storeEnabled = flags?.store !== false;
    const seen = new Set<string>();
    const items: PetStarterQuestItem[] = [];

    for (const step of settings.tutorials) {
      if (items.length >= 5) break;
      if (!step.enabled) continue;
      const targetRoute = normalizePetRoute(step.continueRoute || step.route);
      if (!targetRoute || targetRoute === '/home' || seen.has(targetRoute)) continue;
      if (targetRoute.startsWith('/wallet/referral') && !refEnabled) continue;
      if (targetRoute.startsWith('/wallet') && !walletEnabled) continue;
      if (targetRoute.startsWith('/arena') && !duelsEnabled && flags?.tournaments === false) continue;
      if (targetRoute.startsWith('/store') && !storeEnabled) continue;
      const reg = resolvePetPageEntry(targetRoute);
      if (!reg) continue;
      seen.add(targetRoute);
      const label = hi ? reg.titleHi : reg.titleEn;
      items.push({
        id: `quest:${step.id}`,
        label,
        done: visited.has(targetRoute) || Boolean(history[step.id]),
        onPress: () => {
          clearTransientOverlays();
          const dest =
            step.continueRoute ||
            (step.continueTab ? `${targetRoute}?tab=${encodeURIComponent(step.continueTab)}` : targetRoute);
          router.push(dest as never);
        },
      });
    }
    return items;
  }, [clearTransientOverlays, config, hi, history, navMemoryUi.visitedRoutes, settings.tutorials]);

  const runBackToDock = useCallback(
    (fromX: number, fromY: number) => {
      const home = dockRef.current;
      dragRunBackAnimRef.current?.stop();
      activeWalkStopRef.current?.();
      activeWalkStopRef.current = null;
      const dist = Math.hypot(home.x - fromX, home.y - fromY);
      const goLeft = home.x < fromX - 4;
      runBackFlipLeftRef.current = goLeft;
      setRunBackFlipLeft(goLeft);

      if (motionReducedRef.current || dist < 6) {
        position.setValue(home);
        visualScale.setValue(1);
        setDestination(home);
        setRunBackFlipLeft(false);
        walkDestRef.current = null;
        pendingWalkActionRef.current = null;
        engine.complete(engine.getSnapshot().token);
        engine.request('IDLE', 100);
        return;
      }

      const dur = Math.max(260, Math.min(500, Math.round(dist * 1.05)));
      // Coordinate with the WALKING state effect so nothing overwrites our return trajectory!
      walkDestRef.current = home;
      walkDurationRef.current = dur;
      pendingWalkActionRef.current = { nextState: 'IDLE' };
      engine.request('WALKING', 25);

      const anim = Animated.parallel([
        Animated.timing(position, {
          toValue: home,
          duration: dur,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== 'web',
          isInteraction: false,
        }),
        Animated.timing(visualScale, {
          toValue: 1,
          duration: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: Platform.OS !== 'web',
          isInteraction: false,
        }),
      ]);
      activeWalkStopRef.current = () => anim.stop();
      dragRunBackAnimRef.current = anim;
      anim.start(({ finished }) => {
        dragRunBackAnimRef.current = null;
        activeWalkStopRef.current = null;
        setRunBackFlipLeft(false);
        if (finished) {
          position.setValue(home);
          setDestination(home);
          walkDestRef.current = null;
          pendingWalkActionRef.current = null;
          engine.complete(engine.getSnapshot().token);
          engine.request('IDLE', 100);
        }
      });
    },
    [engine, position, visualScale],
  );

  // Direct Web pointer dragging (uses globalThis.window so it is never shadowed by useWindowDimensions).
  const handleWebPointerDown = useCallback(
    (evt: { nativeEvent: { clientX?: number; clientY?: number; pointerId?: number } }) => {
      const domWin = globalThis.window;
      if (Platform.OS !== 'web' || !domWin) return;
      const startClientX = evt.nativeEvent.clientX ?? 0;
      const startClientY = evt.nativeEvent.clientY ?? 0;
      dragRunBackAnimRef.current?.stop();
      activeWalkStopRef.current?.();
      activeWalkStopRef.current = null;

      let startX = destinationRef.current.x;
      let startY = destinationRef.current.y;
      position.stopAnimation((val) => {
        if (Number.isFinite(val.x) && Number.isFinite(val.y)) {
          startX = val.x;
          startY = val.y;
        }
      });
      dragStartRef.current = { x: startX, y: startY };
      dragPosRef.current = { x: startX, y: startY };
      movedRef.current = false;

      const onMove = (e: PointerEvent) => {
        const dx = e.clientX - startClientX;
        const dy = e.clientY - startClientY;
        if (Math.hypot(dx, dy) >= 7 && !movedRef.current) {
          movedRef.current = true;
          clearTransientOverlays();
          persistNavMemory({ lastDraggedAwayAt: Date.now() });
          if (!motionReducedRef.current) {
            Animated.timing(visualScale, {
              toValue: 1.09,
              duration: 110,
              useNativeDriver: false,
              isInteraction: false,
            }).start();
          }
          engine.request('IDLE', 30);
        }
        if (!movedRef.current) return;
        e.preventDefault();
        const pSize = sizeRef.current;
        const minX = 8;
        const maxX = Math.max(minX, widthRef.current - pSize - 8);
        const minY = Math.max(8, insetsTopRef.current + 8);
        const maxY = Math.max(minY, heightRef.current - pSize - insetsBottomRef.current - 12);
        const nextX = Math.max(minX, Math.min(maxX, startX + dx));
        const nextY = Math.max(minY, Math.min(maxY, startY + dy));
        dragPosRef.current = { x: nextX, y: nextY };
        position.setValue({ x: nextX, y: nextY });
      };

      const finish = () => {
        domWin.removeEventListener('pointermove', onMove);
        domWin.removeEventListener('pointerup', finish);
        domWin.removeEventListener('pointercancel', finish);
        if (movedRef.current) {
          movedRef.current = false;
          dragSuppressClickUntilRef.current = Date.now() + 260;
          runBackToDock(dragPosRef.current.x, dragPosRef.current.y);
        } else {
          visualScale.setValue(1);
        }
      };

      domWin.addEventListener('pointermove', onMove, { passive: false });
      domWin.addEventListener('pointerup', finish);
      domWin.addEventListener('pointercancel', finish);
    },
    [clearTransientOverlays, engine, persistNavMemory, position, runBackToDock, visualScale],
  );

  const petBoxRef = useRef<View>(null);

  // Direct DOM pointerdown listener on Web guarantees real mouse/trackpad/touch dragging
  // regardless of React Native Web Pressable responder interception.
  useEffect(() => {
    const domWin = globalThis.window;
    if (Platform.OS !== 'web' || !domWin || blocked || !ready) return;
    const node = petBoxRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') return;

    const onDown = (evt: PointerEvent) => {
      if (evt.button !== 0 && evt.pointerType === 'mouse') return;
      handleWebPointerDown({
        nativeEvent: { clientX: evt.clientX, clientY: evt.clientY, pointerId: evt.pointerId },
      });
    };

    node.addEventListener('pointerdown', onDown, true);
    return () => {
      node.removeEventListener('pointerdown', onDown, true);
    };
  }, [blocked, ready, handleWebPointerDown, state.state]);

  const dragHandlersRef = useRef<{
    grant: () => void;
    move: (dx: number, dy: number) => void;
    release: () => void;
    terminate: () => void;
  }>({ grant: () => undefined, move: () => undefined, release: () => undefined, terminate: () => undefined });

  useEffect(() => {
    dragHandlersRef.current = {
      grant: () => {
        dragRunBackAnimRef.current?.stop();
        activeWalkStopRef.current?.();
        activeWalkStopRef.current = null;
        dragStartRef.current = { x: destinationRef.current.x, y: destinationRef.current.y };
        dragPosRef.current = { x: destinationRef.current.x, y: destinationRef.current.y };
        position.stopAnimation((val) => {
          if (Number.isFinite(val.x) && Number.isFinite(val.y)) {
            dragStartRef.current = { x: val.x, y: val.y };
            dragPosRef.current = { x: val.x, y: val.y };
          }
        });
        movedRef.current = false;
        if (!motionReducedRef.current) {
          Animated.timing(visualScale, {
            toValue: 1.09,
            duration: 110,
            useNativeDriver: Platform.OS !== 'web',
            isInteraction: false,
          }).start();
        }
      },
      move: (dx: number, dy: number) => {
        if (Math.hypot(dx, dy) >= 6 && !movedRef.current) {
          movedRef.current = true;
          clearTransientOverlays();
          persistNavMemory({ lastDraggedAwayAt: Date.now() });
          engine.request('IDLE', 30);
        }
        const pSize = sizeRef.current;
        const minX = 8;
        const maxX = Math.max(minX, widthRef.current - pSize - 8);
        const minY = Math.max(8, insetsTopRef.current + 8);
        const maxY = Math.max(minY, heightRef.current - pSize - insetsBottomRef.current - 12);
        const nextX = Math.max(minX, Math.min(maxX, dragStartRef.current.x + dx));
        const nextY = Math.max(minY, Math.min(maxY, dragStartRef.current.y + dy));
        dragPosRef.current = { x: nextX, y: nextY };
        position.setValue({ x: nextX, y: nextY });
      },
      release: () => {
        if (!movedRef.current) {
          visualScale.setValue(1);
          openRef.current();
          return;
        }
        movedRef.current = false;
        dragSuppressClickUntilRef.current = Date.now() + 260;
        runBackToDock(dragPosRef.current.x, dragPosRef.current.y);
      },
      terminate: () => {
        movedRef.current = false;
        runBackToDock(dragPosRef.current.x, dragPosRef.current.y);
      },
    };
  }, [clearTransientOverlays, engine, persistNavMemory, position, runBackToDock, visualScale]);

  const [dragPanResponder, setDragPanResponder] = useState<ReturnType<typeof PanResponder.create> | null>(null);
  useEffect(() => {
    setDragPanResponder(
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, g) => Platform.OS !== 'web' && Math.hypot(g.dx, g.dy) >= 6,
        onMoveShouldSetPanResponderCapture: (_evt, g) => Platform.OS !== 'web' && Math.hypot(g.dx, g.dy) >= 6,
        onPanResponderGrant: () => dragHandlersRef.current.grant(),
        onPanResponderMove: (_evt, g) => dragHandlersRef.current.move(g.dx, g.dy),
        onPanResponderRelease: () => dragHandlersRef.current.release(),
        onPanResponderTerminate: () => dragHandlersRef.current.terminate(),
      }),
    );
  }, []);

  if (blocked || !ready) return null;

  const hidden = state.state === 'HIDDEN';
  const isLanding = state.state === 'LANDING';
  const isPointing = state.state === 'POINTING_LEFT' || state.state === 'POINTING_RIGHT';
  const isPeeking = state.state === 'PEEKING';
  const holdAtEnd =
    ((isPointing || state.state === 'THINKING' || state.state === 'CELEBRATING') && Boolean(tutorial)) ||
    (isPeeking && Boolean(menu || messageCard || activeEvent || supportOpen));
  const rawAnimName = (animationForState[state.state] ?? 'Idle_and_Blinking') as AnimationName;
  const animName = safeAnimation(rawAnimName, settings.assetConfig);
  const bubbleWidth = Math.min(300, Math.max(220, width - 32));
  const bubbleMaxHeight = Math.min(height * 0.44, 340);
  const recallTheme = dark ? arena : light;
  const railInset = hasNavRail ? 116 : 0;
  const topHeaderReserve =
    path === '/home' || path.startsWith('/arena') || path.startsWith('/exams') || path.startsWith('/store')
      ? 72
      : 12;
  const bottomBarReserve = width < 768 ? 88 : 20;
  const bubbleViewport = {
    x: railInset,
    y: insets.top + topHeaderReserve,
    width: width - railInset,
    height: Math.max(180, height - insets.top - topHeaderReserve - insets.bottom - bottomBarReserve),
  };

  const hasBubbleContent = Boolean(menu || tutorial || messageCard || supportOpen);
  const strictPlacement = speechPlacement(
    { ...destination, width: size, height: size },
    bubbleViewport,
    { width: bubbleWidth, height: Math.min(bubbleHeight, bubbleMaxHeight) },
    target,
  );
  const placement =
    strictPlacement ??
    (hasBubbleContent
      ? fallbackBubblePlacement(
          { ...destination, width: size, height: size },
          bubbleViewport,
          { width: bubbleWidth, height: Math.min(bubbleHeight, bubbleMaxHeight) },
          target,
        )
      : null);

  const showBubble =
    !hidden &&
    Boolean(placement) &&
    hasBubbleContent &&
    !['HIDING', 'WALKING', 'JUMPING', 'GREETING'].includes(state.state) &&
    !(isPeeking && !menu && !messageCard && !activeEvent && !supportOpen);

  // Only show full-screen light dismiss for explicit user-opened menus/support, never intercepting taps on proactive tips.
  const showLightDismiss = showBubble && Boolean(menu || supportOpen);

  const guideIdx = tutorial ? activeGuideSteps.indexOf(tutorial.id) : -1;
  const tutorialStepIndex = guideIdx >= 0 ? guideIdx + 1 : undefined;
  const tutorialTotalSteps = guideIdx >= 0 ? activeGuideSteps.length : undefined;

  return (
    <View
      ref={root}
      pointerEvents="box-none"
      onLayout={measureRootOrigin}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', zIndex: 80 }]}
      testID="pet-overlay"
    >
      {Boolean(target && tutorial) && target && (
        <View
          pointerEvents="none"
          testID="pet-spotlight"
          style={{
            position: 'absolute',
            left: target.x - 4,
            top: target.y - 4,
            width: target.width + 8,
            height: target.height + 8,
            borderWidth: 2,
            borderColor: palette.amberDark,
            borderRadius: 16,
          }}
        />
      )}

      {showLightDismiss && (
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={() => dismissToIdle('dismissed')}
        />
      )}

      {showBubble && Boolean(placement) && placement && (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <PetBubble
            hi={hi}
            dark={dark}
            width={bubbleWidth}
            maxHeight={bubbleMaxHeight}
            petSize={size}
            petX={destination.x}
            petY={destination.y}
            bubbleLeft={placement.x}
            bubbleY={placement.y}
            tail={placement.tail}
            currentRoute={activeRoute}
            pageTitle={pageTitle}
            subTabLabel={subTabLabel}
            contextSummary={contextSummary}
            onLayoutHeight={setBubbleHeight}
            tutorial={tutorial}
            tutorialStepIndex={tutorialStepIndex}
            tutorialTotalSteps={tutorialTotalSteps}
            tutorialNextLabel={tutorialNextLabel}
            targetOffscreen={targetOffscreen}
            onScrollToTutorial={() => {
              if (tutorial?.anchor) anchors.scrollToAnchor(tutorial.anchor, !motionReduced);
            }}
            onNextTutorial={next}
            onDismissTutorial={() => dismissToIdle('dismissed')}
            onSkipTutorialTour={skipEntireTour}
            messageCard={messageCard}
            onCloseMessage={() => dismissToIdle('dismissed')}
            menuOpen={menu}
            petName={settings.name}
            starterQuests={starterQuests}
            recommendations={recommendations}
            quickReplies={menuQuickReplies}
            canGuideHere={canGuideHere}
            onGuideHere={() => void startPageGuide()}
            continueTourLabel={menuContinueTourLabel}
            onContinueTour={menuContinueTourLabel ? handleContinueTourPress : undefined}
            supportEnabled={settings.supportEnabled}
            onOpenSupportPanel={() => {
              setSupportComposePrefill({ view: 'overview' });
              setSupportFromMenu(true);
              setMenu(false);
              setSupportOpen(true);
              track('support_started');
              void fetchContext(true);
            }}
            onAskQuestion={handleQuickQuestion}
            quietMotion={prefs.reducedMotion}
            onCloseMenu={() => dismissToIdle()}
            supportOpen={supportOpen}
            supportContext={petContext?.support ?? null}
            supportBusy={supportBusy}
            supportError={supportError}
            supportSuccessId={supportSuccessId}
            initialSupportSubject={supportComposePrefill.subject}
            initialSupportView={supportComposePrefill.view}
            onSubmitSupport={(p) => void handleSubmitSupport(p)}
            onOpenSupportPage={() => {
              clearTransientOverlays();
              router.push('/support' as never);
            }}
            onOpenTicket={(id) => {
              clearTransientOverlays();
              router.push({ pathname: '/support/[id]', params: { id } } as never);
            }}
            onBackToMenu={
              supportFromMenu
                ? () => {
                    setSupportOpen(false);
                    setSupportFromMenu(false);
                    setMenu(true);
                  }
                : undefined
            }
            onCloseSupport={() => dismissToIdle()}
          />
        </View>
      )}

      {hidden ? (
        hideReasonState === 'user_dismissed' ? (
          <Pressable
            testID="pet-recall"
            accessibilityRole="button"
            accessibilityState={{ expanded: false }}
            accessibilityLabel={t('pet.recallLabel')}
            onPress={() => {
              setHideReason('none');
              updatePreferences({ hidden: false });
              track('recalled');
              open(undefined, true);
            }}
            style={{
              position: 'absolute',
              right: 8,
              bottom: insets.bottom + (width < 768 ? 80 : 20),
              minWidth: 44,
              minHeight: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                minHeight: 36,
                paddingHorizontal: 10,
                borderRadius: 18,
                backgroundColor: recallTheme.surface,
                borderWidth: 1,
                borderColor: dark ? arena.primary : recallTheme.border,
                boxShadow: '0 4px 12px rgba(15,23,42,0.16)',
              }}
            >
              <Ionicons name="sparkles-outline" size={16} color={dark ? arena.primary : semanticColor.actionText} />
              <AppText size={12} weight="bold" color={dark ? arena.primary : recallTheme.text}>
                {t('pet.recallHelp')}
              </AppText>
            </View>
          </Pressable>
        ) : null
      ) : (
        <Animated.View
          ref={petBoxRef}
          testID={`pet-state-${state.state}`}
          {...(Platform.OS === 'web' || !dragPanResponder ? {} : dragPanResponder.panHandlers)}
          style={[
            {
              position: 'absolute',
              left: 0,
              top: 0,
              transform: [...position.getTranslateTransform(), { scale: visualScale }],
            },
            Platform.OS === 'web'
              ? ({ touchAction: 'none', cursor: 'grab', userSelect: 'none' } as object)
              : null,
          ]}
        >
          <Pressable
            ref={petTriggerRef}
            accessibilityRole="button"
            accessibilityState={{ expanded: hasBubbleContent }}
            accessibilityLabel={t('pet.askCompanion')}
            accessibilityHint={t('pet.askCompanionHint')}
            onPress={() => {
              if (movedRef.current || Date.now() < dragSuppressClickUntilRef.current) return;
              open();
            }}
          >
            <PetAnimation
              name={animName}
              token={state.token}
              size={size}
              paused={spritePaused}
              reducedMotion={motionReduced}
              preferredReducedMotionPose={settings.assetConfig?.preferredReducedMotionPose}
              speed={settings.speed}
              greetingDelayMs={settings.greetingDelayMs}
              holdLastFrame={isLanding}
              holdAtEnd={holdAtEnd}
              flipX={
                state.state === 'WALKING' && runBackFlipLeft
                  ? true
                  : state.state === 'PEEKING'
                    ? isLeftPeekZone(peekZone)
                    : settings.dock === 'left' && state.state === 'HIDING'
              }
              thinking={state.state === 'THINKING' && thinkingPending}
              onComplete={() => {
                if (engine.getSnapshot().token !== state.token) return;
                if (state.state === 'WALKING') {
                  const action = pendingWalkActionRef.current;
                  pendingWalkActionRef.current = null;
                  if (action?.nextState === 'IDLE') {
                    setRunBackFlipLeft(false);
                    engine.complete(state.token);
                    engine.request('IDLE', 100);
                  } else {
                    engine.request(action?.nextState ?? pointing.current, action?.nextState === 'HIDING' ? 100 : 10);
                  }
                } else if (state.state === 'THINKING') {
                  if (thinkingActionRef.current === 'support') {
                    setSupportOpen(true);
                  } else {
                    const resolved = pendingMessageRef.current;
                    pendingMessageRef.current = null;
                    if (resolved) setMessageCard(resolved);
                  }
                  setThinkingPending(false);
                  engine.resolveThinking(state.token);
                } else {
                  engine.complete(state.token);
                }
              }}
              onFailure={() => track('asset_failure')}
            />
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}
