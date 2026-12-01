/**
 * PetProvider — Context-aware companion lifecycle, motion trajectory, micro-event
 * engine, bilingual dialogue, notification reactions, behavioral psychology tracking,
 * auto-scroll walkthroughs and integrated support flow.
 */
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import {
  PET_DEFAULT_CONFIG,
  PET_DEFAULT_PREFERENCES,
  PET_PEEK_ZONES,
  petCohort,
  petProtectedRoute,
  petRouteMatches,
  type PetContextDto,
  type PetPeekZone,
  type PetPreferences,
  type PetTutorial,
  type TicketDto,
} from '@testwise/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  Animated,
  AppState,
  Easing,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../components/Motion';
import { AppText } from '../components/ui';
import { ApiError, api } from '../lib/api';
import { useSession } from '../lib/session';
import { storage } from '../lib/storage';
import { arena, light, palette, semanticColor } from '../theme/tokens';
import { PetAnimation, warmPetSequences } from './PetAnimation';
import { PetBubble, type PetMenuItem, type PetMessageCard, type SupportTicketPayload } from './PetBubble';
import { AnchorContext, PetAnchorRegistry, type Rect } from './anchors';
import { type AnimationName, manifest } from './assets';
import { PetBehaviorEngine, animationForState } from './behavior';
import { evaluatePetDecision } from './decisionEngine';
import { PetEventQueue, type PetMicroEvent } from './events';
import {
  buildAdvertisementAdvice,
  buildCoinsAndReferralAdvice,
  buildContestAdvice,
  buildNextPracticeAdvice,
  buildPaymentFailureEvent,
  buildPaymentSuccessEvent,
  buildProgressAdvice,
  buildShortfallEvent,
  deriveContextEvents,
  knowledgeForRoute,
  pageLabel,
  renderPetTemplate,
  ruleById,
} from './intelligence';
import { subscribePetIntent, type PetCoinShortfallIntent } from './intent';
import {
  beside,
  dockPosition,
  fallbackBubblePlacement,
  hidingSlideTargetX,
  hidingStartX,
  peekZoneY,
  rightEdgePeekX,
  speechPlacement,
  visible,
} from './position';
import { createPetRng } from './rng';
import {
  advanceCoinStage,
  createInitialBehaviorProfile,
  dismissCategory,
  normalizeBehaviorProfile,
  recordAnchorInteraction,
  recordRouteVisit,
  type PetBehaviorProfile,
} from './tracker';

type History = Record<string, string>;
type PetApi = { help: () => void };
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

function responsiveSize(windowWidth: number, _state?: string): number {
  const isDesktop = Platform.OS === 'web' && windowWidth >= 768;
  return isDesktop ? 96 : 80;
}

function walkDuration(from: { x: number; y: number }, to: { x: number; y: number }, speed: number): number {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const safeSpeed = Math.max(0.25, speed);
  return Math.max(320, Math.min(2400, Math.round((Math.max(dist, 60) / 220) * 1000 / safeSpeed)));
}

function pageKeyFromPath(path: string): string {
  if (path === '/home') return 'home';
  if (path.startsWith('/store') || path.startsWith('/series')) return 'practice';
  if (path.startsWith('/arena') || path.startsWith('/tournament') || path.startsWith('/duels')) return 'arena';
  if (path.startsWith('/wallet') || path.startsWith('/orders')) return 'wallet';
  if (path.startsWith('/tests') || path.startsWith('/result')) return 'tests';
  return 'home';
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

function eventForAnchorClick(anchorId: string): string | null {
  if (anchorId === 'home.referral' || anchorId === 'wallet.referral' || anchorId === 'referral.overview') return 'referral_clicked';
  if (anchorId === 'home.coins' || anchorId === 'wallet.actions') return 'topup_clicked';
  if (anchorId === 'home.event_ads' || anchorId === 'home.banners') return 'ad_clicked';
  if (anchorId === 'home.contest' || anchorId === 'arena.list' || anchorId === 'contest.action') return 'contest_clicked';
  if (anchorId === 'home.battle' || anchorId === 'duel.find' || anchorId === 'duel.challenge' || anchorId === 'coin.offers') return 'duel_clicked';
  return 'element_clicked';
}

const PetContext = createContext<PetApi>({ help: () => {} });

export function PetHelpButton({ dark = false }: { dark?: boolean }) {
  const { help } = useContext(PetContext);
  const { language } = useSession();
  const path = usePathname();
  // Testwise renders all screens except dark Arena using light surfaces regardless of OS GTK/mobile colorScheme.
  const onDark = dark || path === '/arena';
  return (
    <Pressable
      onPress={help}
      accessibilityRole="button"
      style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
    >
      <AppText size={13} weight="bold" color={onDark ? arena.primary : semanticColor.actionText}>
        {language === 'HI' ? 'पेज गाइड देखें' : 'Show me around'}
      </AppText>
    </Pressable>
  );
}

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
  const [anchors] = useState(() => new PetAnchorRegistry());
  const [help, setHelp] = useState<() => void>(() => () => {});
  const value = useMemo(() => ({ help: () => help() }), [help]);
  return (
    <AnchorContext.Provider value={anchors}>
      <PetContext.Provider value={value}>
        {children}
        <PetBoundary>
          <Companion anchors={anchors} registerHelp={setHelp} />
        </PetBoundary>
      </PetContext.Provider>
    </AnchorContext.Provider>
  );
}

function Companion({
  anchors,
  registerHelp,
}: {
  anchors: PetAnchorRegistry;
  registerHelp: (fn: () => () => void) => void;
}) {
  const qc = useQueryClient();
  const { user, config, language } = useSession();
  const userId = user?.id;
  const path = usePathname();
  const hi = language === 'HI';

  const settings = config?.['pet.published'] ?? PET_DEFAULT_CONFIG;
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const width = Platform.OS === 'web' ? Math.min(window.width, 1180) : window.width;
  const height = window.height;
  const offset = (window.width - width) / 2;

  const [engine] = useState(() => new PetBehaviorEngine());
  const [eventQueue] = useState(() => new PetEventQueue());
  const [rng] = useState(() => createPetRng());
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const size = responsiveSize(width, state.state);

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
  const autoScrolledStepRef = useRef('');
  const walkDurationRef = useRef(WALK_CYCLE_MS);
  const walkStartedAtRef = useRef(0);
  const walkDestRef = useRef<{ x: number; y: number } | null>(null);
  const activeWalkStopRef = useRef<(() => void) | null>(null);
  const walkedTargetKeyRef = useRef('');
  const pendingWalkActionRef = useRef<{ nextState: 'POINTING_LEFT' | 'POINTING_RIGHT' | 'THINKING' | 'HIDING' } | null>(null);
  const thinkingReqIdRef = useRef(0);
  const pendingMessageRef = useRef<PetMessageCard | null>(null);
  const thinkingActionRef = useRef<'message' | 'support'>('message');
  const peekReturnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastContextFetchRef = useRef(0);
  const seenUnreadIdsRef = useRef<Set<string>>(new Set());
  const skippedNotifIdsRef = useRef<Set<string>>(new Set());
  const prevContextRef = useRef<PetContextDto | null>(null);
  const contextBaselineDoneRef = useRef(false);
  const wasBlockedRef = useRef(false);
  const prevXp = useRef<number | null>(null);
  const prevAcc = useRef<string | undefined>(undefined);
  const prevPeekZoneRef = useRef<PetPeekZone>('lower-right');
  const ranPathKeyRef = useRef<string>('');
  const lastTrackedRouteRef = useRef<string>('');
  const behaviorProfileRef = useRef<PetBehaviorProfile>(createInitialBehaviorProfile());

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

  const [position] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const [visualScale] = useState(() => new Animated.Value(1));
  const dark = path === '/arena';

  const systemReducedMotion = useReducedMotion();
  const motionReduced = systemReducedMotion || prefs.reducedMotion;
  const spritePaused = prefs.paused || motionReduced || !active;

  const prevStateForScaleRef = useRef(state.state);
  useEffect(() => {
    const prev = prevStateForScaleRef.current;
    prevStateForScaleRef.current = state.state;
    if (motionReduced || prefs.paused) {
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
  }, [state.state, motionReduced, prefs.paused, visualScale]);

  const blocked =
    !user ||
    !settings.enabled ||
    petProtectedRoute(path) ||
    (!active && Platform.OS !== 'web') ||
    petCohort(user?.id ?? '', settings.experiment) >= settings.rolloutPercent;

  const dock = useMemo(
    () => dockPosition(width, height, size, settings.dock === 'left', insets.bottom),
    [width, height, size, settings.dock, insets.bottom],
  );

  const destinationRef = useRef(destination);
  useEffect(() => {
    destinationRef.current = destination;
  }, [destination]);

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
  const prefsRef = useRef(prefs);
  const hiRef = useRef(hi);
  const petContextRef = useRef(petContext);
  const appConfigRef = useRef(config);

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
    prefsRef.current = prefs;
    hiRef.current = hi;
    petContextRef.current = petContext;
    appConfigRef.current = config;
    behaviorProfileRef.current = behaviorProfile;
  }, [dock, width, height, insets.top, insets.bottom, motionReduced, settings, history, path, blocked, prefs, hi, petContext, config, behaviorProfile]);

  const track = useCallback(
    (event: string, tutorialId?: string, dedupeKey?: string, meta?: Record<string, string | number | boolean | null>) => {
      if (!userId) return;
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
          ...(safeTutorialId ? { tutorialId: safeTutorialId } : {}),
          route: safeRoute,
          experiment: settingsRef.current.experiment,
          ...(safeDedupeKey ? { dedupeKey: safeDedupeKey, dedupeWindowSeconds: 1800 } : {}),
          ...(meta ? { meta } : {}),
        },
      }).catch(() => undefined);
    },
    [userId],
  );

  const updateBehaviorProfile = useCallback((updater: (prev: PetBehaviorProfile) => PetBehaviorProfile) => {
    setBehaviorProfile((prev) => {
      const next = updater(prev);
      behaviorProfileRef.current = next;
      return next;
    });
  }, []);

  const move = useCallback(
    (to: { x: number; y: number }, duration = 650, linear = false) => {
      const effectiveDuration = motionReducedRef.current || prefsRef.current.paused ? 0 : duration;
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
      if (blockedRef.current || prefsRef.current.hidden || prefsRef.current.paused) return;
      const pSize = responsiveSize(widthRef.current, 'PEEKING');
      const leftDock = settingsRef.current.dock === 'left';
      const px = rightEdgePeekX(widthRef.current, pSize, leftDock);
      const py = peekZoneY(zone, heightRef.current, pSize, insetsTopRef.current, insetsBottomRef.current);
      const tuckedX = leftDock ? px - 22 : px + 22;
      setPeekZone(zone);
      position.setValue({ x: tuckedX, y: py });
      setDestination({ x: tuckedX, y: py });
      if (ev) setActiveEvent(ev);
      engine.request('PEEKING', ev ? ev.priority : 2);
    },
    [engine, position],
  );

  const fetchContext = useCallback(
    async (force = false): Promise<PetContextDto | null> => {
      if (!userId || blockedRef.current) return null;
      const now = Date.now();
      if (!force && petContextRef.current && now - lastContextFetchRef.current < 45_000) {
        return petContextRef.current;
      }
      lastContextFetchRef.current = now;
      try {
        const ctx = await api<PetContextDto>('/v1/pet/context');
        if (!contextBaselineDoneRef.current) {
          contextBaselineDoneRef.current = true;
          if (!wasBlockedRef.current && prevXp.current !== null && ctx.user.xp > prevXp.current) {
            // Sync initial login/onboarding XP silently so Greeting/Welcome tour isn't preempted on startup.
            prevXp.current = ctx.user.xp;
          }
        }
        setPetContext(ctx);
        const suppressed = new Set<string>([...seenUnreadIdsRef.current, ...skippedNotifIdsRef.current]);
        const derived = deriveContextEvents(
          ctx,
          settingsRef.current,
          suppressed,
          prevContextRef.current,
          now,
          behaviorProfileRef.current,
          pathRef.current,
        );
        prevContextRef.current = ctx;
        for (const n of ctx.notifications.recentUnread) seenUnreadIdsRef.current.add(n.id);

        for (const ev of derived) {
          const rule = ruleById(settingsRef.current, ev.ruleId);
          eventQueue.enqueue(ev, rule, now);
        }
        return ctx;
      } catch {
        return petContextRef.current;
      }
    },
    [userId, eventQueue],
  );

  // Present queued micro-events safely via unified Decision Engine (Silence is a valid winning outcome).
  const dispatchQueuedEvent = useCallback(() => {
    if (blockedRef.current || !ready || prefsRef.current.hidden || prefsRef.current.paused) return;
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
      route: pathRef.current,
      isEditableFocused: isEditableFocused(),
      unsolicitedShownSession: unsolicitedShownRef.current,
      lastUnsolicitedAt: lastUnsolicitedAtRef.current,
      sessionPromosShown: sessionPromosShownRef.current,
    });

    if (decision.decision !== 'ACT' || !decision.selected) {
      if (candidates.length > 0 && decision.reason !== 'no_candidates') {
        track('silence_chosen', undefined, `silence:${pathRef.current}:${Math.floor(Date.now() / 600_000)}`, {
          reason: decision.reason,
        });
      }
      return;
    }

    const ev = decision.selected;
    eventQueue.markHandled(ev);
    eventQueue.remove(ev.id);

    const now = Date.now();
    if (!ev.explicitUserIntent) {
      unsolicitedShownRef.current++;
      lastUnsolicitedAtRef.current = now;
    }

    const promoMeta = ev.campaignId ? { campaignId: ev.campaignId } : undefined;
    if (ev.campaignId) {
      sessionPromosShownRef.current++;
      track('campaign_impression', ev.campaignId, ev.dedupeKey, promoMeta);
    } else if (ev.ruleId === 'ad_promoted') {
      sessionPromosShownRef.current++;
      track('ad_suggested', ev.trackAdId, ev.dedupeKey);
    } else if (ev.ruleId === 'topup_hint' || ev.ruleId === 'coin_shortfall_detected') {
      track('topup_suggested', undefined, ev.dedupeKey, promoMeta);
    } else if (ev.ruleId === 'referral_prompt') {
      sessionPromosShownRef.current++;
      track('referral_suggested', undefined, ev.dedupeKey);
    } else if (ev.ruleId === 'duel_invite') {
      sessionPromosShownRef.current++;
      track('contest_suggested', undefined, ev.dedupeKey);
    }

    if (ev.ruleId === 'coin_stage_intro') {
      const nextStage: 0 | 1 | 2 | 3 =
        ev.id === 'coin:stage0' ? 1 : ev.id === 'coin:stage1' ? 2 : 3;
      updateBehaviorProfile((p) => advanceCoinStage(p, nextStage));
      track('coin_stage_advanced', ev.id, ev.dedupeKey, { stage: nextStage });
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
      ev.ruleId === 'idle_practice_nudge';

    const card: PetMessageCard | null = msgText
      ? {
          text: msgText,
          ...(actionLabel && ev.actionRoute
            ? {
                actionLabel,
                onAction: () => {
                  if (isNotification) track('notification_opened', undefined, ev.dedupeKey);
                  else if (ev.ruleId === 'unfinished_activity') track('unfinished_resumed', undefined, ev.dedupeKey);
                  else if (ev.trackClickEvent) track(ev.trackClickEvent, ev.campaignId ?? ev.trackAdId, ev.dedupeKey, promoMeta);
                  else track('recommendation_followed', undefined, ev.dedupeKey, promoMeta);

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
                  track(ev.secondaryActionRoute === '/wallet/referral' ? 'referral_clicked' : 'recommendation_followed', undefined, `${ev.dedupeKey}:sec`, promoMeta);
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
                  track('referral_code_copied', undefined, `copy:${ev.dedupeKey}`);
                },
              }
            : {}),
          ...(ev.shareText
            ? {
                shareLabel: hiRef.current ? 'लिंक साझा करें' : 'Share invite',
                onShare: () => {
                  track('referral_shared', undefined, `share:${ev.dedupeKey}`);
                  void Share.share({ message: ev.shareText! }).catch(() => undefined);
                },
              }
            : {}),
          ...(ev.scrollAnchorId
            ? {
                scrollLabel: hiRef.current ? 'वहाँ जाएँ' : 'Scroll there',
                onScroll: () => {
                  track('scroll_suggested', ev.scrollAnchorId, ev.dedupeKey);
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
                  if (isNotification) {
                    for (const n of petContextRef.current?.notifications.recentUnread ?? []) {
                      skippedNotifIdsRef.current.add(n.id);
                      seenUnreadIdsRef.current.add(n.id);
                    }
                    eventQueue.clearRule('notification_arrived');
                    track('notification_skipped', undefined, ev.dedupeKey);
                  } else {
                    if (ev.dismissCategory) {
                      updateBehaviorProfile((p) => dismissCategory(p, ev.dismissCategory!));
                    }
                    if (ev.campaignId) {
                      track('campaign_dismissed', ev.campaignId, ev.dedupeKey, promoMeta);
                    } else {
                      track('tutorial_skipped', ev.ruleId, ev.dedupeKey);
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

    if (isNotification) {
      // Notifications keep the companion settled cleanly down in the bottom dock with explicit Skip.
      if (card) showMessage(card);
      moveRef.current(dockRef.current, 240);
      engine.request('IDLE', ev.priority);
      return;
    }

    if (ev.animation === 'Celebration') {
      if (card) showMessage(card);
      moveRef.current(dockRef.current, 200);
      engine.request('CELEBRATING', ev.priority);
      if (ev.ruleId === 'level_up') track('level_up', undefined, ev.dedupeKey);
      else if (ev.ruleId === 'personal_best') track('personal_best', undefined, ev.dedupeKey);
      else if (ev.ruleId === 'daily_goal_completed') track('daily_goal_completed', undefined, ev.dedupeKey);
      return;
    }

    if (ev.animation === 'Corner_Peeking' && settingsRef.current.peekingEnabled) {
      if (card) setMessageCard(card);
      triggerPeekZone(selectPeekZone(ev.peekZone), ev);
      return;
    }

    if (card) showMessage(card);
    if (ev.animation !== 'Idle_and_Blinking') {
      engine.request(ev.animation === 'Pointing_Left' ? 'POINTING_LEFT' : ev.animation === 'Pointing_Right' ? 'POINTING_RIGHT' : ev.animation === 'Thinking' ? 'THINKING' : 'IDLE', ev.priority);
    }
  }, [ready, menu, tutorial, supportOpen, messageCard, engine, eventQueue, track, clearTransientOverlays, anchors, showMessage, triggerPeekZone, selectPeekZone, updateBehaviorProfile]);

  const fetchContextRef = useRef(fetchContext);
  const dispatchQueuedEventRef = useRef(dispatchQueuedEvent);
  useEffect(() => {
    fetchContextRef.current = fetchContext;
    dispatchQueuedEventRef.current = dispatchQueuedEvent;
  }, [fetchContext, dispatchQueuedEvent]);

  // Listen for genuine user-initiated purchase shortfalls, payment failures & top-up confirmations.
  useEffect(() => {
    return subscribePetIntent((ev) => {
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
      } else if (ev.type === 'payment_failed') {
        const cardEv = buildPaymentFailureEvent(ev, now);
        eventQueue.enqueue(cardEv, ruleById(settingsRef.current, 'payment_failed'), now);
        track('payment_failed', ev.orderId, cardEv.dedupeKey);
      } else if (ev.type === 'payment_succeeded') {
        activeShortfallRef.current = null;
        const cardEv = buildPaymentSuccessEvent(ev, now);
        eventQueue.enqueue(cardEv, ruleById(settingsRef.current, 'payment_succeeded'), now);
        track('payment_succeeded', ev.orderId, cardEv.dedupeKey, { coinsAdded: ev.coinsAdded });
        void fetchContextRef.current(true);
      }
      setTimeout(() => dispatchQueuedEventRef.current(), 350);
    });
  }, [eventQueue, track]);

  // Foreground / background visibility listener (Web + Native).
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return;
      const sync = () => setActive(document.visibilityState !== 'hidden');
      sync();
      document.addEventListener('visibilitychange', sync);
      return () => document.removeEventListener('visibilitychange', sync);
    }
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    currentPath.current = path;
    tutorialRef.current = tutorial;
  }, [path, tutorial]);

  // Record route visits into local behavioral profile + deduplicated server telemetry.
  useEffect(() => {
    if (!userId || !ready || blocked) return;
    if (lastTrackedRouteRef.current === path) return;
    lastTrackedRouteRef.current = path;
    updateBehaviorProfile((p) => {
      const next = recordRouteVisit(p, path, petContextRef.current);
      track('navigation_step', undefined, `nav:${path}`, { persona: next.persona, coinStage: next.coinStage });
      return next;
    });
  }, [path, userId, ready, blocked, updateBehaviorProfile, track]);

  // Subscribe to React Query cache updates (reuses Home / Notifications / Analytics / Support / Wallet fetches without extra polling).
  useEffect(() => {
    if (!userId || !ready || blocked) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = qc.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action?.type !== 'success') return;
      const key = String(event.query.queryKey[0] ?? '');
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
  }, [qc, userId, ready, blocked, fetchContext, dispatchQueuedEvent]);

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
    wasBlockedRef.current = false;
    seenUnreadIdsRef.current.clear();
    skippedNotifIdsRef.current.clear();
    eventQueue.clearAll();
    setPrefs(PET_DEFAULT_PREFERENCES);
    clearTransientOverlays();
    setThinkingPending(false);
    pendingMessageRef.current = null;
    pendingWalkActionRef.current = null;
    thinkingReqIdRef.current++;
    greetingStatusRef.current = 'idle';
    pendingHomeTutorialRef.current = false;
    autoScrolledStepRef.current = '';
    ranPathKeyRef.current = '';
    lastTrackedRouteRef.current = '';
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
      responsiveSize(widthRef.current, 'IDLE'),
    );

    void (async () => {
      const [raw, rawBehavior] = await Promise.all([
        storage.get(`pet_${id}`),
        storage.get(`pet_behavior_${id}`),
      ]);
      let local: { preferences?: PetPreferences; history?: History } = {};
      try {
        local = raw ? JSON.parse(raw) : {};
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
          promotionsDisabled: Boolean(local.preferences?.promotionsDisabled || remote.preferences.promotionsDisabled),
        };
        if (resolvedPrefs.promotionsDisabled && !remote.preferences.promotionsDisabled) {
          void api('/v1/pet/preferences', { method: 'PUT', body: resolvedPrefs }).catch(() => undefined);
        }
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
      setPrefs(resolvedPrefs);
      setHistory(resolvedHistory);
      if (resolvedPrefs.hidden) setHideReason('user_dismissed');
      else if (resolvedPrefs.reducedMotion || resolvedPrefs.paused) setHideReason('preference_disabled');
      setReady(true);
    })();

    return () => {
      alive = false;
    };
  }, [userId, engine, eventQueue, clearTransientOverlays, setHideReason]);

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

  const savePrefs = (next: PetPreferences) => {
    setPrefs(next);
    void api('/v1/pet/preferences', { method: 'PUT', body: next }).catch(() => undefined);
  };

  const record = useCallback(
    (step: PetTutorial, status: string) => {
      setHistory((old) => ({
        ...old,
        [step.id]: status === 'started' && old[step.id] ? old[step.id] : status,
      }));
      void api('/v1/pet/history', { method: 'PUT', body: { tutorialId: step.id, status } }).catch(() => undefined);
      track(`tutorial_${status}`, step.id);
    },
    [track],
  );

  const available = useMemo(() => {
    const nowMs = Date.now();
    return settings.tutorials
      .filter(
        (t) =>
          !(t.route.startsWith('/store') && config?.['features.flags'].store === false) &&
          !(t.route.startsWith('/duels') && config?.['features.flags'].duels === false) &&
          !(t.route.startsWith('/tournament') && config?.['features.flags'].tournaments === false) &&
          t.enabled &&
          (!t.expiresAt || new Date(t.expiresAt).getTime() > nowMs) &&
          petRouteMatches(t.route, path) &&
          t.minXp <= (user?.xp ?? 0) &&
          (t.audience === 'ALL' || t.audience === user?.audience),
      )
      .sort((a, b) => b.priority - a.priority);
  }, [settings.tutorials, path, user?.xp, user?.audience, config]);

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
      clearTransientOverlays();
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
    [clearTransientOverlays, engine, record],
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
      setMenu(!step);
      setTutorial(step ?? null);
      setHideReason('none');
      void fetchContext(false);

      const currentState = engine.getSnapshot().state;
      if (fromRecall || currentState === 'HIDDEN') {
        const zone = selectPeekZone('lower-right');
        const pSize = responsiveSize(widthRef.current, 'PEEKING');
        const startPos = {
          x: rightEdgePeekX(widthRef.current, pSize, settingsRef.current.dock === 'left'),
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
    [ready, engine, position, track, record, setHideReason, clearTransientOverlays, fetchContext, selectPeekZone],
  );
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const runThinkingLookup = useCallback(
    (mode: 'tip' | 'next' | 'progress' | 'contests' | 'coins' | 'ads' | 'support') => {
      if (blockedRef.current || !ready) return;
      const reqId = ++thinkingReqIdRef.current;
      pendingMessageRef.current = null;
      thinkingActionRef.current = mode === 'support' ? 'support' : 'message';
      clearTransientOverlays();
      setThinkingPending(true);
      moveRef.current(dockRef.current, 250);
      engine.request('THINKING', 20);
      track(mode === 'support' ? 'support_started' : 'interaction');

      const finish = (card: PetMessageCard | null, openSupportPanel = false) => {
        if (reqId !== thinkingReqIdRef.current) return;
        if (prefsRef.current.paused || motionReducedRef.current) {
          if (openSupportPanel) setSupportOpen(true);
          else if (card) setMessageCard(card);
          setThinkingPending(false);
          engine.request('IDLE', 20);
          return;
        }
        if (openSupportPanel) {
          thinkingActionRef.current = 'support';
        } else {
          pendingMessageRef.current = card;
        }
        setThinkingPending(false);
      };

      if (mode === 'tip') {
        const entry = knowledgeForRoute(
          pathRef.current,
          settingsRef.current,
          appConfigRef.current,
          petContextRef.current?.support.ticketsEnabled ?? true,
        );
        if (entry) {
          const title = hiRef.current ? entry.titleHi : entry.titleEn;
          const summary = hiRef.current ? entry.summaryHi : entry.summaryEn;
          const actLabel = hiRef.current ? entry.actionLabelHi : entry.actionLabelEn;
          track('feature_discovered', entry.id, `know:${entry.id}`);
          finish({
            text: `${title}\n${summary}`,
            ...(actLabel && entry.actionRoute && !petRouteMatches(entry.actionRoute, pathRef.current)
              ? {
                  actionLabel: actLabel,
                  onAction: () => {
                    clearTransientOverlays();
                    router.push(entry.actionRoute as never);
                  },
                }
              : {}),
          });
          return;
        }

        void api<{ title?: string; subtitle?: string; tips?: string[] }>('/v1/student/ai/page-guide', {
          method: 'POST',
          body: { page: pageKeyFromPath(pathRef.current), language: hiRef.current ? 'HI' : 'EN' },
        })
          .then((res) => {
            const tip = res?.tips?.[0] || res?.subtitle || res?.title || '';
            finish({
              text:
                tip ||
                (hiRef.current
                  ? 'यह पेज आपकी तैयारी और प्रगति के लिए है। मुख्य विकल्प ऊपर से चुनें।'
                  : 'Explore the primary actions above to continue your preparation.'),
            });
          })
          .catch(() => {
            finish({
              text: hiRef.current
                ? 'अभी सुझाव लोड नहीं हो सका। बाद में फिर प्रयास करें।'
                : 'Could not load a tip right now. Try again shortly.',
            });
          });
        return;
      }

      void fetchContext(true)
        .then((ctx) => {
          if (mode === 'support') {
            finish(null, true);
            return;
          }
          const advice =
            mode === 'ads'
              ? buildAdvertisementAdvice(ctx, hiRef.current)
              : mode === 'next'
              ? buildNextPracticeAdvice(ctx, appConfigRef.current, hiRef.current)
              : mode === 'progress'
                ? buildProgressAdvice(ctx, hiRef.current, behaviorProfileRef.current)
                : mode === 'coins'
                  ? buildCoinsAndReferralAdvice(ctx, appConfigRef.current, hiRef.current, activeShortfallRef.current)
                  : buildContestAdvice(ctx, hiRef.current);

          finish({
            text: advice.text,
            ...(advice.actionLabel && advice.actionRoute
              ? {
                  actionLabel: advice.actionLabel,
                  onAction: () => {
                    track(mode === 'coins' ? 'topup_clicked' : 'recommendation_followed', mode, `rec:${mode}`);
                    clearTransientOverlays();
                    router.push(advice.actionRoute as never);
                  },
                }
              : {}),
            ...(advice.secondaryActionLabel && advice.secondaryActionRoute
              ? {
                  secondaryActionLabel: advice.secondaryActionLabel,
                  onSecondaryAction: () => {
                    track(advice.secondaryActionRoute === '/wallet/referral' ? 'referral_clicked' : 'recommendation_followed', mode, `rec:${mode}:sec`);
                    clearTransientOverlays();
                    router.push(advice.secondaryActionRoute as never);
                  },
                }
              : {}),
            ...(advice.copyLabel && advice.copyText
              ? {
                  copyLabel: advice.copyLabel,
                  onCopy: () => {
                    void Clipboard.setStringAsync(advice.copyText!);
                    track('referral_code_copied', undefined, `copy:${mode}`);
                  },
                }
              : {}),
            ...(advice.shareLabel && advice.shareText
              ? {
                  shareLabel: advice.shareLabel,
                  onShare: () => {
                    track('referral_shared', undefined, `share:${mode}`);
                    void Share.share({ message: advice.shareText! }).catch(() => undefined);
                  },
                }
              : {}),
          });
        })
        .catch(() => {
          finish({
            text: hiRef.current
              ? 'नेटवर्क धीमा है, अभी जानकारी नहीं मिल सकी। कृपया दोबारा कोशिश करें।'
              : 'Network seems slow right now. Please try again shortly.',
          });
        });
    },
    [ready, clearTransientOverlays, engine, track, fetchContext],
  );

  const explain = useCallback(() => {
    const first = availableRef.current[0];
    if (first) openRef.current(first);
    else runThinkingLookup('tip');
  }, [runThinkingLookup]);

  useEffect(() => {
    registerHelp(() => explain);
  }, [registerHelp, explain]);

  // Blocked effect.
  useEffect(() => {
    engine.setBlocked(blocked);
    if (blocked) {
      if (petProtectedRoute(path)) wasBlockedRef.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      clearTransientOverlays();
      pendingWalkActionRef.current = null;
      pendingHomeTutorialRef.current = false;
      setThinkingPending(false);
      pendingMessageRef.current = null;
      thinkingReqIdRef.current++;
      if (!user || !settings.enabled) setHideReason('preference_disabled');
      else if (petProtectedRoute(path)) setHideReason('blocked_route');
      else if (!active) setHideReason('backgrounded');
    }
    return () => position.stopAnimation();
  }, [blocked, engine, position, user, settings.enabled, path, active, clearTransientOverlays, setHideReason]);

  // Navigation effect: cancel outdated tutorials and reposition safely without hiding.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    clearTransientOverlays();
    pendingWalkActionRef.current = null;
    autoScrolledStepRef.current = '';
    setThinkingPending(false);
    pendingMessageRef.current = null;
    thinkingReqIdRef.current++;

    const snap = engine.getSnapshot();
    if (
      ['WALKING', 'POINTING_LEFT', 'POINTING_RIGHT', 'THINKING', 'PEEKING', 'CELEBRATING'].includes(snap.state) ||
      (path !== '/home' && ['GREETING', 'JUMPING', 'LANDING'].includes(snap.state))
    ) {
      moveRef.current(dockRef.current, 300);
      engine.request('IDLE', 5);
    }
  }, [path, engine, clearTransientOverlays]);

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
            const greetSize = responsiveSize(widthRef.current, 'GREETING');
            const start = {
              x: Math.max(4, Math.min(widthRef.current - greetSize - 4, anchor.x - rootOrigin.current.x)),
              y: Math.max(
                insetsTopRef.current + 4,
                anchor.y - rootOrigin.current.y + (anchor.height - greetSize) / 2,
              ),
            };
            jumpStart.current = start;
            position.setValue(start);
            setDestination(start);
            setHideReason('none');

            // Mark unseen Home tour as pending so after Greeting -> Jump -> Land settles into IDLE, newcomers still get their Home welcome walkthrough!
            const unseenHome = availableRef.current.find((t) => t.trigger === 'visit' && !historyRef.current[t.id]);
            if (unseenHome) pendingHomeTutorialRef.current = true;

            if (prefsRef.current.paused || motionReducedRef.current) {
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

      // Immediately ground companion in IDLE before awaiting any optional tutorial timer so non-home pages never stay HIDDEN.
      showIdleFallback();

      // Auto-trigger first visit tutorial only if eligible, within quiet session budget, and not experienced-tab-nagging.
      const first = availableRef.current.find((t) => t.trigger === 'visit' && !historyRef.current[t.id]);
      const testsDone = petContextRef.current?.learning.testsCompleted ?? 0;
      const enoughGapSinceLast =
        Date.now() - lastUnsolicitedAtRef.current >= (settingsRef.current.minSecondsBetweenUnsolicited ?? 90) * 1000;
      const canAutoTour =
        Boolean(first) &&
        !prefsRef.current.paused &&
        !isEditableFocused() &&
        appearances.current < settingsRef.current.maxAppearances &&
        unsolicitedShownRef.current < (settingsRef.current.maxUnsolicitedPerSession ?? 2) &&
        enoughGapSinceLast &&
        Date.now() - lastAppearance.current > settingsRef.current.cooldownSeconds * 1000 &&
        (first!.id === 'home.welcome' || first!.id === 'results.1' || testsDone < 3);

      if (first && canAutoTour) {
        tutorialTimer = setTimeout(() => {
          if (cancelled || isEditableFocused() || engine.getSnapshot().state === 'CELEBRATING') return;
          appearances.current++;
          lastAppearance.current = Date.now();
          unsolicitedShownRef.current++;
          lastUnsolicitedAtRef.current = Date.now();
          openRef.current(first);
        }, 1200);
        scheduleContextEval(2600);
        return;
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
  }, [ready, userId, blocked, path, prefs.hidden, anchors, engine, position, track, setHideReason]);

  // State machine spatial trajectories, post-greeting newcomer tour launch, corner peeking, and autonomous idle micro-behaviors.
  useEffect(() => {
    if (state.state === 'HIDING' && (motionReduced || prefs.paused)) {
      engine.complete(state.token);
      return;
    }

    if (state.state === 'WALKING') {
      if (prefs.paused) {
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
      if (motionReduced || prefs.paused) {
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
      const targetX = hidingSlideTargetX(width, size, settings.dock === 'left');
      return move({ x: targetX, y: destinationRef.current.y || dock.y }, HIDE_TOTAL_MS / Math.max(0.25, settings.speed), true);
    }

    if (state.state === 'PEEKING') {
      const pSize = responsiveSize(width, 'PEEKING');
      const px = rightEdgePeekX(width, pSize, settings.dock === 'left');
      const py = peekZoneY(peekZone, height, pSize, insets.top, insets.bottom);
      const stop = move({ x: px, y: py }, 260 / Math.max(0.25, settings.speed));
      if (!menu && !supportOpen) {
        const settleDelay = activeEvent || messageCard ? Math.round(PEEK_TOTAL_MS + 8200) : Math.round(PEEK_TOTAL_MS + 1400);
        // Gentle corner peeks (both autonomous idle peeks and passive prompt peeks) glide back to dock if unclicked.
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

    if (state.state === 'IDLE' && !menu && !tutorial && !messageCard && !supportOpen && !prefs.paused) {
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
        homeTourTimer = setTimeout(() => {
          pendingHomeTutorialRef.current = false;
          if (engine.getSnapshot().token !== state.token || menu || tutorial || messageCard || supportOpen || isEditableFocused()) {
            return;
          }
          appearances.current++;
          lastAppearance.current = Date.now();
          unsolicitedShownRef.current++;
          lastUnsolicitedAtRef.current = Date.now();
          openRef.current(firstHome);
        }, 650);
        return () => {
          if (homeTourTimer) clearTimeout(homeTourTimer);
        };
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
      if (settings.peekingEnabled && settings.autonomyEnabled) {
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
    prefs.paused,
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
  ]);

  // Measure targets without changing the reading position; scrolling requires the explicit action.
  useEffect(() => {
    if (!tutorial?.anchor || blocked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(null);
    setTargetOffscreen(false);
    let alive = true;
    const isNav = isEdgeUiAnchor(tutorial.anchor);

    const measure = async () => {
      const r = await anchors.measure(tutorial.anchor);
      if (!alive) return;
      const local = r ? { ...r, x: r.x - rootOrigin.current.x, y: r.y - rootOrigin.current.y } : null;
      const inView = visible(local, width, height, insets.top, isNav);

      setTargetOffscreen(Boolean(local && !inView));
      setTarget((old) => {
        const nextRect = inView ? local : null;
        return JSON.stringify(old) === JSON.stringify(nextRect) ? old : nextRect;
      });
    };

    void measure();
    const unsubScroll = anchors.onScrollChange(() => void measure());
    const unsubReg = anchors.onRegister((id) => {
      if (id === tutorial.anchor) void measure();
    });
    const timer = setInterval(measure, 420);
    return () => {
      alive = false;
      unsubScroll();
      unsubReg();
      clearInterval(timer);
    };
  }, [tutorial, anchors, blocked, width, height, insets.top]);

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
    const requestedState: 'POINTING_LEFT' | 'POINTING_RIGHT' | 'THINKING' =
      tutorial.animation === 'Thinking'
        ? 'THINKING'
        : tutorial.animation === 'Pointing_Right'
          ? 'POINTING_RIGHT'
          : 'POINTING_LEFT';

    // Bucket positions into 6px grid during rapid smooth scrolls to track cleanly without walk-cycle jitter.
    const pointSize = responsiveSize(width, requestedState);
    const qx = Math.round(target.x / 6) * 6;
    const qy = Math.round(target.y / 6) * 6;
    const targetKey = `${tutorial.id}:${qx},${qy},${Math.round(target.width)},${Math.round(target.height)},${Math.round(width)},${Math.round(height)}`;
    if (walkedTargetKeyRef.current === targetKey) return;
    const wasAlreadyAtPose =
      walkedTargetKeyRef.current.startsWith(`${tutorial.id}:`) &&
      ['POINTING_LEFT', 'POINTING_RIGHT', 'THINKING'].includes(engine.getSnapshot().state);
    walkedTargetKeyRef.current = targetKey;

    const preferredSide = tutorial.animation === 'Pointing_Left' ? 'left' : tutorial.animation === 'Pointing_Right' ? 'right' : undefined;
    const p = beside(target, width, height, pointSize, preferredSide, insets.top, insets.bottom, isNav);

    const dest = p ?? (() => {
      const aboveY = target.y - pointSize - 12;
      const belowY = target.y + target.height + 12;
      const maxY = height - insets.bottom - (width < 768 ? 80 : 20) - pointSize;
      const minSafeY = Math.max(insets.top + 8, path === '/home' ? 148 : 8);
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

    if (prefsRef.current.paused || motionReducedRef.current) {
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
  }, [target, targetOffscreen, tutorial, engine, move, width, height, path, insets.top, insets.bottom]);

  // Real target interaction tracking across ALL anchored UI elements (clicks, choices, psychology) + interactive tutorial completion.
  useEffect(
    () =>
      anchors.onInteraction((id) => {
        updateBehaviorProfile((prev) => {
          const next = recordAnchorInteraction(prev, id, petContextRef.current);
          const specificEvent = eventForAnchorClick(id);
          if (specificEvent) {
            track(specificEvent, id, `click:${id}`, { persona: next.persona, coinStage: next.coinStage });
          }
          return next;
        });

        const step = tutorialRef.current;
        if (step?.completion === 'interact' && step.anchor === id) {
          track('target_interacted', step.id);
          record(step, 'completed');
          clearTransientOverlays();
          moveRef.current(dockRef.current, 450);
          engine.request('IDLE', 10);
        }
      }),
    [anchors, track, record, clearTransientOverlays, engine, updateBehaviorProfile],
  );

  // Genuine XP / milestone Celebration reaction.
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
    if (blocked) return;
    const prev = prevXp.current;
    prevXp.current = xp;
    if (prev !== null && xp > prev && !blocked && !prefs.hidden && !prefs.paused && settings.celebrate) {
      clearTransientOverlays();
      move(dock, 0);
      const levelCap = config?.['gamification.coins']?.xpPerLevel ?? 100;
      const oldLevel = Math.floor(prev / Math.max(1, levelCap)) + 1;
      const newLevel = Math.floor(xp / Math.max(1, levelCap)) + 1;
      const text =
        newLevel > oldLevel
          ? renderPetTemplate(hi ? settings.customStrings.celebrateLevelHi : settings.customStrings.celebrateLevelEn, {
              level: newLevel,
              xp,
            })
          : renderPetTemplate(hi ? settings.customStrings.celebrateXpHi : settings.customStrings.celebrateXpEn, { xp });
      showMessage({ text });
      engine.request('CELEBRATING', 25);
    }
  }, [userXp, ctxXp, userId, blocked, prefs.hidden, prefs.paused, settings.celebrate, settings.customStrings, config, move, dock, hi, engine, clearTransientOverlays, showMessage]);

  const hideCompanion = () => {
    if (tutorial) record(tutorial, 'dismissed');
    clearTransientOverlays();
    setThinkingPending(false);
    pendingMessageRef.current = null;
    thinkingReqIdRef.current++;
    setHideReason('user_dismissed');
    track('hidden');

    const startEdge = hidingStartX(width, size, settings.dock === 'left');
    const distToEdge = Math.abs(destinationRef.current.x - startEdge);
    if (!motionReduced && !prefs.paused && distToEdge > 36) {
      const edgeTarget = { x: startEdge, y: dock.y };
      const dur = walkDuration(destinationRef.current, edgeTarget, settings.speed);
      walkDurationRef.current = dur;
      walkDestRef.current = edgeTarget;
      pendingWalkActionRef.current = { nextState: 'HIDING' };
      move(edgeTarget, dur, true);
      engine.request('WALKING', 100);
    } else {
      position.setValue({ x: startEdge, y: destinationRef.current.y || dock.y });
      setDestination({ x: startEdge, y: destinationRef.current.y || dock.y });
      engine.request('HIDING', 100);
    }
    savePrefs({ ...prefs, hidden: true });
  };

  const next = () => {
    if (!tutorial || tutorial.completion !== 'acknowledge') return;
    record(tutorial, 'acknowledged');
    const following = settings.tutorials.find(
      (t) => t.id === tutorial.next && t.enabled && petRouteMatches(t.route, path),
    );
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
      cur = cur.next ? settings.tutorials.find((t) => t.id === cur!.next && petRouteMatches(t.route, path)) : undefined;
    }
    dismissToIdle();
  };

  const replayBeginnerGuide = () => {
    const startStep =
      available.find((t) => t.id === 'home.welcome') ??
      available.find((t) => t.id === 'home.1') ??
      available[0] ??
      settings.tutorials.find((t) => t.id === 'home.welcome') ??
      settings.tutorials.find((t) => t.id === 'home.1');
    if (startStep) {
      if (startStep.route !== path) {
        clearTransientOverlays();
        router.push(startStep.route as never);
      } else {
        open(startStep);
      }
    } else {
      runThinkingLookup('tip');
    }
  };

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
        e instanceof ApiError && e.status > 0
          ? e.message
          : hi
            ? 'संदेश भेजा नहीं जा सका — इंटरनेट जाँचकर दोबारा प्रयास करें। आपका विवरण सुरक्षित है।'
            : 'Could not send — check your connection and tap Retry. Your message is saved.',
      );
    } finally {
      setSupportBusy(false);
    }
  };

  const unfinishedAttempt = petContext?.learning.unfinishedAttempt;
  const unreadCount = petContext?.notifications.unreadCount ?? 0;
  const contestsEnabled = config?.['features.flags']?.tournaments !== false || config?.['features.flags']?.duels !== false;
  const walletEnabled = Boolean(config?.['wallet.settings']?.enabled);
  const firstName = petContext?.user.firstName ?? user?.displayName.split(' ')[0] ?? '';
  const coinsAvailable = petContext?.wallet.availableCoins;
  const explainLabel = hi ? `${pageLabel(path, true)} समझाएँ` : 'Explain this page';
  const menuHeaderNote = firstName
    ? coinsAvailable !== undefined && walletEnabled
      ? hi
        ? `नमस्ते ${firstName} · ${coinsAvailable} कॉइन`
        : `Hi ${firstName} · ${coinsAvailable} Coins`
      : hi
        ? `नमस्ते ${firstName}`
        : `Hi ${firstName}`
    : undefined;

  const pendingOrder = petContext?.commerce?.pendingOrFailedOrder ?? null;

  const menuItems: PetMenuItem[] = [
    ...(pendingOrder
      ? [
          {
            id: 'recover-order',
            icon: 'card-outline' as const,
            label: hi ? 'लंबित / विफल भुगतान देखें' : 'Check pending / failed order',
            badge: pendingOrder.status === 'FAILED' ? '!' : undefined,
            onPress: () => {
              clearTransientOverlays();
              router.push(`/orders/${pendingOrder.id}` as never);
            },
          },
        ]
      : []),
    {
      id: 'promotion-preference',
      icon: 'options-outline',
      label: prefs.promotionsDisabled
        ? (hi ? 'प्रचार संदेश चालू करें' : 'Allow promotions')
        : (hi ? 'प्रचार संदेश बंद करें' : 'Turn off promotions'),
      onPress: () => {
        const nextDisabled = !prefs.promotionsDisabled;
        savePrefs({ ...prefs, promotionsDisabled: nextDisabled });
        if (nextDisabled) {
          track('promotions_opted_out', undefined, `optout:${Math.floor(Date.now() / 60_000)}`);
          eventQueue.clearAll();
        }
        clearTransientOverlays();
      },
    },
    {
      id: 'ads',
      icon: 'megaphone-outline',
      label: hi ? 'प्रचार और इवेंट देखें' : 'Explore promotions & events',
      onPress: () => runThinkingLookup('ads'),
    },
    {
      id: 'explain',
      icon: 'compass-outline',
      label: explainLabel,
      onPress: explain,
    },
    ...(walletEnabled
      ? [
          {
            id: 'coins',
            icon: 'wallet-outline' as const,
            label: hi ? 'कॉइन, रेफ़रल और टॉप-अप' : 'Coins, referral & top-up',
            onPress: () => runThinkingLookup('coins'),
          },
        ]
      : []),
    ...(contestsEnabled
      ? [
          {
            id: 'contests',
            icon: 'trophy-outline' as const,
            label: hi ? 'प्रतियोगिता, नियम और 1v1' : 'Contests, rules & 1v1',
            onPress: () => runThinkingLookup('contests'),
          },
        ]
      : []),
    {
      id: 'next',
      icon: 'sparkles-outline',
      label: hi ? 'आगे क्या अभ्यास करें?' : 'What should I practise next?',
      onPress: () => runThinkingLookup('next'),
    },
    unfinishedAttempt
      ? {
          id: 'continue',
          icon: 'play-circle-outline',
          label: hi ? 'अधूरा टेस्ट जारी रखें' : 'Continue unfinished test',
          onPress: () => {
            clearTransientOverlays();
            router.push(`/exam/${unfinishedAttempt.attemptId}` as never);
          },
        }
      : {
          id: 'progress',
          icon: 'stats-chart-outline',
          label: hi ? 'मेरी प्रगति व स्तर' : 'Show my progress',
          onPress: () => runThinkingLookup('progress'),
        },
    ...(settings.notificationsEnabled
      ? [
          {
            id: 'notifications',
            icon: 'notifications-outline' as const,
            label: hi ? 'सूचनाएँ देखें' : 'Show notifications',
            ...(unreadCount > 0 ? { badge: unreadCount > 9 ? '9+' : String(unreadCount) } : {}),
            onPress: () => {
              clearTransientOverlays();
              router.push('/notifications' as never);
            },
          },
        ]
      : []),
    ...(settings.supportEnabled
      ? [
          {
            id: 'support',
            icon: 'help-buoy-outline' as const,
            label: hi ? 'सहायता से संपर्क करें' : 'Contact support',
            onPress: () => runThinkingLookup('support'),
          },
        ]
      : []),
  ];

  if (blocked || !ready) return null;

  const hidden = state.state === 'HIDDEN';
  const isLanding = state.state === 'LANDING';
  const isPointing = state.state === 'POINTING_LEFT' || state.state === 'POINTING_RIGHT';
  const isPeeking = state.state === 'PEEKING';
  const holdAtEnd =
    ((isPointing || state.state === 'THINKING' || state.state === 'CELEBRATING') && Boolean(tutorial)) ||
    (isPeeking && Boolean(menu || messageCard || activeEvent || supportOpen));
  const animName = (animationForState[state.state] ?? 'Idle_and_Blinking') as AnimationName;
  const bubbleWidth = Math.min(supportOpen || menu ? 292 : 272, width - 24);
  const recallTheme = dark ? arena : light;
  const hasLeftRail = Platform.OS === 'web' && width >= 768 && ['/home', '/arena', '/tests', '/store', '/profile'].includes(path);
  const railInset = hasLeftRail ? 116 : 0;
  const bubbleViewport = {
    x: railInset,
    y: insets.top,
    width: width - railInset,
    height: height - insets.top - insets.bottom - (width < 768 ? 76 : 16),
  };

  const hasBubbleContent = Boolean(menu || tutorial || messageCard || supportOpen);
  const strictPlacement = speechPlacement(
    { ...destination, width: size, height: size },
    bubbleViewport,
    { width: bubbleWidth, height: bubbleHeight },
    target,
  );
  const placement = strictPlacement ?? (hasBubbleContent ? fallbackBubblePlacement({ ...destination, width: size, height: size }, bubbleViewport, { width: bubbleWidth, height: bubbleHeight }, target) : null);

  const showBubble =
    !hidden &&
    Boolean(placement) &&
    hasBubbleContent &&
    !['HIDING', 'WALKING', 'JUMPING', 'GREETING'].includes(state.state) &&
    !(isPeeking && !menu && !messageCard && !activeEvent && !supportOpen);

  const bubbleLeft = (placement?.x ?? 0) - destination.x;
  const bubbleY = (placement?.y ?? 0) - destination.y;

  const showDebugOverlay =
    __DEV__ &&
    Platform.OS === 'web' &&
    typeof globalThis.location?.search === 'string' &&
    globalThis.location.search.includes('petDebug=1');

  return (
    <View
      ref={root}
      pointerEvents="box-none"
      onLayout={() =>
        root.current?.measureInWindow((x, y) => {
          rootOrigin.current = { x, y };
        })
      }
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

      {showBubble && Boolean(placement) && placement && (
        <Animated.View
          pointerEvents="box-none"
          style={{ position: 'absolute', left: 0, top: 0, transform: position.getTranslateTransform() }}
        >
          <PetBubble
            hi={hi}
            dark={dark}
            width={bubbleWidth}
            petSize={size}
            bubbleLeft={bubbleLeft}
            bubbleY={bubbleY}
            tail={placement.tail}
            currentRoute={path}
            onLayoutHeight={setBubbleHeight}
            tutorial={tutorial}
            targetOffscreen={targetOffscreen}
            onScrollToTutorial={() => {
              if (tutorial?.anchor) anchors.scrollToAnchor(tutorial.anchor, !motionReduced);
            }}
            onNextTutorial={next}
            onDismissTutorial={() => dismissToIdle('dismissed')}
            onSkipTutorialTour={skipEntireTour}
            messageCard={messageCard}
            onCloseMessage={() => dismissToIdle()}
            menuOpen={menu}
            petName={settings.name}
            menuHeaderNote={menuHeaderNote}
            menuItems={menuItems}
            paused={prefs.paused}
            quietMotion={prefs.reducedMotion}
            onTogglePause={() => savePrefs({ ...prefs, paused: !prefs.paused })}
            onToggleQuiet={() => savePrefs({ ...prefs, reducedMotion: !prefs.reducedMotion })}
            onReplayGuide={replayBeginnerGuide}
            onOpenSettings={() => {
              clearTransientOverlays();
              router.push('/settings' as never);
            }}
            onHide={hideCompanion}
            onCloseMenu={() => dismissToIdle()}
            supportOpen={supportOpen}
            supportContext={petContext?.support ?? null}
            supportBusy={supportBusy}
            supportError={supportError}
            supportSuccessId={supportSuccessId}
            onSubmitSupport={(p) => void handleSubmitSupport(p)}
            onOpenSupportPage={() => {
              clearTransientOverlays();
              router.push('/support' as never);
            }}
            onOpenTicket={(id) => {
              clearTransientOverlays();
              router.push({ pathname: '/support/[id]', params: { id } } as never);
            }}
            onCloseSupport={() => dismissToIdle()}
          />
        </Animated.View>
      )}

      {hidden ? (
        hideReasonState === 'user_dismissed' ? (
          <Pressable
            testID="pet-recall"
            accessibilityRole="button"
            accessibilityState={{ expanded: false }}
            accessibilityLabel={hi ? 'साथी को बुलाएँ' : 'Recall companion'}
            onPress={() => {
              setHideReason('none');
              savePrefs({ ...prefs, hidden: false });
              track('recalled');
              open(undefined, true);
            }}
            style={{
              position: 'absolute',
              right: 6,
              bottom: insets.bottom + (width < 768 ? 80 : 20),
              width: 44,
              height: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: recallTheme.surface,
                borderWidth: 1,
                borderColor: dark ? arena.primary : recallTheme.border,
                boxShadow: '0 4px 12px rgba(15,23,42,0.14)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="help-outline" size={18} color={dark ? arena.primary : recallTheme.text} />
            </View>
          </Pressable>
        ) : null
      ) : (
        <Animated.View
          testID={`pet-state-${state.state}`}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: [...position.getTranslateTransform(), { scale: visualScale }],
          }}
        >
          <Pressable
            ref={petTriggerRef}
            accessibilityRole="button"
            accessibilityState={{ expanded: hasBubbleContent }}
            accessibilityLabel={hi ? 'साथी से मदद लें' : 'Ask your companion'}
            accessibilityHint={hi ? 'गाइड, सुझाव या सहायता खोलने के लिए दबाएँ' : 'Opens quick help, guides, or support'}
            onPress={() => open()}
          >
            <PetAnimation
              name={animName}
              token={state.token}
              size={size}
              paused={spritePaused}
              speed={settings.speed}
              greetingDelayMs={settings.greetingDelayMs}
              holdLastFrame={isLanding}
              holdAtEnd={holdAtEnd}
              flipX={settings.dock === 'left' && (state.state === 'PEEKING' || state.state === 'HIDING')}
              thinking={state.state === 'THINKING' && thinkingPending}
              onComplete={() => {
                if (engine.getSnapshot().token !== state.token) return;
                if (state.state === 'WALKING') {
                  const action = pendingWalkActionRef.current;
                  pendingWalkActionRef.current = null;
                  engine.request(action?.nextState ?? pointing.current, action?.nextState === 'HIDING' ? 100 : 10);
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

          {showDebugOverlay && (
            <PetDevOverlay
              state={state.state}
              token={state.token}
              animName={animName}
              size={size}
              destination={destination}
              dock={dock}
              reduced={motionReduced}
              paused={prefs.paused}
              hideReason={hideReasonState}
              thinking={thinkingPending}
              target={target}
            />
          )}
        </Animated.View>
      )}
    </View>
  );
}

function PetDevOverlay({
  state,
  token,
  animName,
  size,
  destination,
  dock,
  reduced,
  paused,
  hideReason,
  thinking,
  target,
}: {
  state: string;
  token: number;
  animName: string;
  size: number;
  destination: { x: number; y: number };
  dock: { x: number; y: number };
  reduced: boolean;
  paused: boolean;
  hideReason: string;
  thinking: boolean;
  target: Rect | null;
}) {
  const dx = Math.round(destination.x - dock.x);
  const dy = Math.round(destination.y - dock.y);
  const atDock = Math.abs(dx) < 2 && Math.abs(dy) < 2;
  const lines = [
    `▶ ${state}  #${token}`,
    `🎬 ${animName}`,
    `📐 ${size}px`,
    `📍 (${Math.round(destination.x)},${Math.round(destination.y)}) ${atDock ? '✓dock' : `Δ(${dx},${dy})`}`,
    `🎯 ${target ? `${Math.round(target.width)}×${Math.round(target.height)}@(${Math.round(target.x)},${Math.round(target.y)})` : 'none'}`,
    `🔇 reduced=${reduced} paused=${paused} 💭=${thinking}`,
    `👁 ${hideReason}`,
  ];
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: size + 2,
        left: 0,
        backgroundColor: 'rgba(0,0,0,0.82)',
        borderRadius: 6,
        padding: 5,
        minWidth: 210,
      }}
    >
      {lines.map((line, i) => (
        <Text
          key={i}
          style={{
            color: '#00FF88',
            fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
            fontSize: 9,
            lineHeight: 14,
          }}
        >
          {line}
        </Text>
      ))}
    </View>
  );
}
