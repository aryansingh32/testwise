import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import {
  formatRupees,
  PET_ACTION_IDS,
  PET_ANIMATIONS,
  PET_DEFAULT_CONFIG,
  PET_DEFAULT_EVENT_RULES,
  PET_FEATURE_FLAGS,
  PET_PAGE_REGISTRY,
  PET_PEEK_ZONES,
  petConfigSchema,
  resolvePetPageEntry,
  type PetCampaign,
  type PetCampaignType,
  type PetConfig,
  type PetEventRule,
  type PetKnowledgeEntry,
  type PetPeekZone,
  type PetSegmentId,
  type PetTutorial,
} from '@testwise/shared';
import {
  Badge,
  Button,
  Card,
  CsvInput,
  DraftNumberInput,
  Empty,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  TabBar,
  Textarea,
  Toggle,
  cx,
  fmtDate,
  fromLocalInput,
  toLocalInput,
} from '../components/ui';
import { api, ApiError, can, type CollectiveModelResponse } from '../lib/api';
import {
  AnchorPickerField,
  BehaviorRulesPanel,
  CheckboxGroupFieldset,
  ExperimentsPanel,
  MessageTemplatesPanel,
  PetTable,
  PsychologyAndCollectivePanel,
  RevenueCampaignsPanel,
  RouteDatalist,
  SegmentSelectorFieldset,
  ValidatedField,
  sanitizeActionRoute,
  sanitizeRoutes,
  type ExperimentTelemetrySummary,
  type PanelFocusRequest,
} from '../components/PetStudioPanels';
import { formatDiagnosticsBundle, recordDiagnostic, summarizeDiagnostics, useDiagnosticsSnapshot } from '../lib/diagnostics-react';
import calibration from '../../../mobile/assets/pet/calibration.json';
import manifest from '../../../mobile/assets/pet/manifest.json';

const assets = import.meta.glob('../../../mobile/assets/pet/256/**/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const SAFE_ZONES = [
  'dock',
  'upper-right',
  'middle-right',
  'lower-right',
  'middle-left',
  'upper-left',
  'top-bell',
] as const;

const CAMPAIGN_TYPES: PetCampaignType[] = [
  'topup_conversion',
  'first_purchase_nudge',
  'repeat_purchase',
  'referral_growth',
  'event_promotion',
  'premium_series',
  'banner_ad',
  'retention_comeback',
];

/** Canonical horizontal torso center ratios synced with `apps/mobile/src/pet/bounds.ts`. */
const RAW_CENTER_X: Record<(typeof PET_ANIMATIONS)[number], number> = {
  Greetings: 0.512,
  Idle_and_Blinking: 0.473,
  Jump_and_Landing: 0.471,
  Pointing_Left: 0.525,
  Pointing_Right: 0.418,
  Walking: 0.46,
  Corner_Peeking: 0.584,
  Corner_Hiding: 0.658,
  Celebration: 0.473,
  Thinking: 0.471,
};
const BASE_CENTER_X = 0.473;

const BEHAVIOR_TOGGLES: readonly {
  key:
    | 'enabled'
    | 'alwaysGreetOnOpen'
    | 'celebrate'
    | 'recommendations'
    | 'promotionsEnabled'
    | 'peekingEnabled'
    | 'autonomyEnabled'
    | 'notificationsEnabled'
    | 'scrollSuggestionsEnabled'
    | 'supportEnabled';
  label: string;
  description: string;
}[] = [
  {
    key: 'enabled',
    label: 'Companion Master Switch',
    description: 'Show the Twi companion on eligible student screens when published.',
  },
  {
    key: 'alwaysGreetOnOpen',
    label: 'Greet on App Open',
    description: 'Play a welcome greeting on launch once the greeting interval elapses.',
  },
  {
    key: 'celebrate',
    label: 'Milestone & Score Celebrations',
    description: 'Celebrate XP level-ups, daily study goals, and personal-best scores.',
  },
  {
    key: 'recommendations',
    label: 'Smart Study Recommendations',
    description: 'Surface contextual study actions like unfinished tests or mistake review.',
  },
  {
    key: 'promotionsEnabled',
    label: 'Promotional & Revenue Nudges',
    description: 'Allow capped commercial offers (blocked for under-18, opt-outs, and open tickets).',
  },
  {
    key: 'peekingEnabled',
    label: 'Idle Edge Peeking',
    description: 'Allow Twi to peek gently from safe screen corners when the user is idle.',
  },
  {
    key: 'autonomyEnabled',
    label: 'Autonomous Idle Transitions',
    description: 'Permit subtle autonomous state changes between explicit events.',
  },
  {
    key: 'notificationsEnabled',
    label: 'Unread Notification Callouts',
    description: 'Alert students to unread notifications outside active exams and duels.',
  },
  {
    key: 'scrollSuggestionsEnabled',
    label: 'Scroll-Depth Discovery Hints',
    description: 'Point toward lower-page sections when students scroll down long screens.',
  },
  {
    key: 'supportEnabled',
    label: 'Contextual Help & Support Entry',
    description: 'Provide quick FAQ and ticket shortcuts when students seek help.',
  },
];

const RECOMMENDATION_WEIGHT_META: readonly {
  key: keyof PetConfig['arbitration']['recommendationWeights'];
  label: string;
  hint: string;
}[] = [
  { key: 'unfinishedAttempt', label: 'Unfinished Attempt', hint: 'Resume paused/open mock test' },
  { key: 'mistakeReview', label: 'Mistake Review', hint: 'Fix recent wrong answers' },
  { key: 'activeDiscount', label: 'Active Discount', hint: 'Live store discount events' },
  { key: 'freeSeries', label: 'Free Test Series', hint: 'Zero-cost practice packs' },
  { key: 'enrolledContinuation', label: 'Enrolled Continuation', hint: 'Next mock in owned series' },
  { key: 'upcomingContest', label: 'Upcoming Contest', hint: 'Registered/open tournament' },
  { key: 'freeDuel', label: 'Free 1v1 Duel', hint: 'Elo-matched practice battle' },
  { key: 'referral', label: 'Referral Program', hint: 'Invite & earn summary' },
];

type EventRuleCategory = 'all' | 'lifecycle' | 'learning' | 'home' | 'commerce' | 'contests' | 'system';

const EVENT_RULE_CATEGORIES: readonly { id: EventRuleCategory; label: string }[] = [
  { id: 'all', label: 'All Categories' },
  { id: 'lifecycle', label: 'Lifecycle & Greeting' },
  { id: 'learning', label: 'Study & Analysis' },
  { id: 'home', label: 'Home & Discovery' },
  { id: 'commerce', label: 'Store & Revenue' },
  { id: 'contests', label: 'Contests & Duels' },
  { id: 'system', label: 'System & Support' },
];

const EVENT_RULE_TITLES: Partial<Record<PetEventRule['id'], string>> = {
  app_opened: 'App Opened Greeting',
  page_first_visit: 'First Page Visit Guide',
  unfinished_activity: 'Unfinished Test Resume',
  weak_topic_ready: 'Weak Topic Mistake Review',
  notification_arrived: 'New Notification Arrived',
  competition_approaching: 'Competition Starting Soon',
  competition_urgent: 'Urgent Competition Countdown',
  test_completed: 'Test Completed Reflection',
  personal_best: 'Personal Best Score',
  level_up: 'XP Level Up Celebration',
  daily_goal_completed: 'Daily Goal Completed',
  achievement_unlocked: 'Achievement Unlocked',
  scroll_discovery: 'Scroll Section Discovery',
  user_inactivity: 'Idle Edge Peek',
  support_requested: 'Support Requested',
  network_error: 'Slow / Offline Network Reassurance',
  ad_promoted: 'Featured Event Announcement',
  coin_stage_intro: 'Wallet Coin Stage Intro',
  referral_prompt: 'Referral Rules Prompt',
  topup_hint: 'Top-Up Pack Comparison Hint',
  duel_invite: '1v1 Elo Battle Prompt',
  idle_practice_nudge: 'Idle Practice Paper Nudge',
  coin_shortfall_detected: 'Coin Shortfall Detected',
  payment_failed: 'Payment Failed Recovery',
  checkout_resumed: 'Pending Checkout Reminder',
  payment_succeeded: 'Payment Confirmed Celebration',
  daily_reward_hint: 'Daily Check-In Reward Ready',
  hero_carousel_spotlight: 'Home Hero Carousel Spotlight',
  wallet_strip_guidance: 'Home Wallet Strip Guide',
  quick_actions_smart: 'Home Quick Actions Pointer',
  continue_learning_guidance: 'Home Continue Learning Card',
  tournament_rail_spotlight: 'Home Tournament Rail Spotlight',
  exam_grid_guidance: 'Home Exam Category Grid',
  daily_missions_guidance: 'Home Daily Missions Guide',
  rewards_card_guidance: 'Home Daily Reward Card',
  next_goal_guidance: 'Home Next Coin Reward Goal',
  referral_card_guidance: 'Home Referral Summary Card',
  smart_welcome: 'Home Smart Personalized Welcome',
  store_carousel_spotlight: 'Store Featured Carousel',
  store_events_spotlight: 'Store Discount Events',
  store_recommended_nudge: 'Store Exam-Matched Recommendation',
  store_offers_savings: 'Store Bundles & Coupon Savings',
  store_within_balance: 'Store Affordable Within Balance',
  store_recent_resume: 'Store Recently Viewed Resume',
  store_free_sample_hook: 'Store Free Sample Paper Hook',
  revenue_optimization: 'Personalized Revenue Offer',
};

function formatEventRuleTitle(id: string): string {
  const mapped = EVENT_RULE_TITLES[id as PetEventRule['id']];
  if (mapped) return mapped;
  return id
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getEventRuleCategory(id: string): Exclude<EventRuleCategory, 'all'> {
  if (id === 'app_opened' || id === 'smart_welcome' || id === 'page_first_visit' || id === 'user_inactivity') {
    return 'lifecycle';
  }
  if (id === 'support_requested' || id === 'network_error' || id === 'notification_arrived') {
    return 'system';
  }
  if (id.includes('competition') || id.includes('duel') || id.includes('tournament')) {
    return 'contests';
  }
  if (
    id.startsWith('store_') ||
    id.includes('coin') ||
    id.includes('payment') ||
    id.includes('checkout') ||
    id.includes('topup') ||
    id.includes('referral') ||
    id.includes('revenue') ||
    id === 'ad_promoted'
  ) {
    return 'commerce';
  }
  if (
    id.includes('hero_') ||
    id.includes('wallet_strip') ||
    id.includes('quick_actions') ||
    id.includes('continue_learning') ||
    id.includes('exam_grid') ||
    id.includes('daily_missions') ||
    id.includes('rewards_card') ||
    id.includes('next_goal') ||
    id === 'scroll_discovery' ||
    id === 'daily_reward_hint'
  ) {
    return 'home';
  }
  return 'learning';
}

type StudioTab =
  | 'overview'
  | 'behavior'
  | 'campaigns'
  | 'templates'
  | 'experiments'
  | 'intelligence'
  | 'tutorials'
  | 'localization'
  | 'analytics'
  | 'admin';

type AnalyticsPayload = {
  since: string;
  attributionWindowHours?: number;
  configStatus?: {
    draftEnabled: boolean;
    publishedEnabled: boolean;
    draftPromotionsEnabled: boolean;
    publishedPromotionsEnabled: boolean;
    campaignsCount: number;
    activeCampaignsCount: number;
    tutorialsCount: number;
  };
  events: { event: string; experiment: string; _count: { _all: number } }[];
  tutorials: { tutorialId: string; status: string; _count: { _all: number } }[];
  silenceReasons?: { reason: string; count: number }[];
  dailyTrend?: { date: string; interactions: number; clicks: number; dismissals: number; shortfalls: number; events: number }[];
  recentEvents?: {
    id: string;
    event: string;
    route: string;
    tutorialId: string | null;
    experiment: string;
    meta: Record<string, unknown> | null;
    createdAt: string;
  }[];
  summary?: {
    activeUsersExposed: number;
    optOutUsers: number;
    optOutRatePct: number;
    tutorialCompletionRatePct: number;
    shortfallsDetected: number;
    assetFailures: number;
    referralCoinCostPaise: number;
  };
  experiments?: ExperimentTelemetrySummary[];
  campaigns?: {
    campaignId: string;
    impressions: number;
    clicks: number;
    dismissals: number;
    ctrPct: number;
    paidOrdersCount: number;
    grossRevenuePaise: number;
    cashRevenuePaise: number;
    coinSpendAmount: number;
    refundedPaise: number;
    gatewayFeesPaise: number;
    netContributionPaise: number;
    clickThroughConversions: number;
    viewThroughConversions: number;
    retentionConversions: number;
  }[];
};

type SimulationResult = {
  route: string;
  scenario: string;
  promotionsEnabled: boolean;
  segments: PetSegmentId[];
  matchedCampaigns: { id: string; name: string; priority: number }[];
  suppressedCampaigns: { id: string; name: string; reason: string }[];
  matchingTutorials: { id: string; trigger: string; completion: string; anchor: string }[];
  finalDecision: 'ACT' | 'SILENCE';
  decisionTrace?: string[];
};

type ConfigRow = { key: string; value: PetConfig; version: number; updatedAt?: string | null };

let seqCounter = 0;
function uniqueId(prefix: string, existing: { id: string }[]) {
  const taken = new Set(existing.map((e) => e.id));
  let candidate = `${prefix}.${Date.now().toString(36)}`;
  while (taken.has(candidate)) {
    seqCounter += 1;
    candidate = `${prefix}.${Date.now().toString(36)}_${seqCounter}`;
  }
  return candidate;
}

function deepMergePetConfig(raw?: Partial<PetConfig> | null): PetConfig {
  const base = structuredClone(PET_DEFAULT_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    peekZones: Array.isArray(raw.peekZones) && raw.peekZones.length > 0 ? raw.peekZones : base.peekZones,
    safeZones: Array.isArray(raw.safeZones) && raw.safeZones.length > 0 ? raw.safeZones : base.safeZones,
    customStrings: { ...base.customStrings, ...(raw.customStrings ?? {}) },
    knowledge: Array.isArray(raw.knowledge) ? structuredClone(raw.knowledge) : base.knowledge,
    eventRules: Array.isArray(raw.eventRules) ? structuredClone(raw.eventRules) : base.eventRules,
    campaigns: Array.isArray(raw.campaigns) ? structuredClone(raw.campaigns) : base.campaigns,
    tutorials: Array.isArray(raw.tutorials) ? structuredClone(raw.tutorials) : base.tutorials,
    messageTemplates: Array.isArray(raw.messageTemplates) ? structuredClone(raw.messageTemplates) : base.messageTemplates,
    revenueCampaigns: Array.isArray(raw.revenueCampaigns) ? structuredClone(raw.revenueCampaigns) : base.revenueCampaigns,
    experiments: Array.isArray(raw.experiments) ? structuredClone(raw.experiments) : base.experiments,
    behaviorRules: Array.isArray(raw.behaviorRules) ? structuredClone(raw.behaviorRules) : base.behaviorRules,
    psychologyProfiling: {
      ...base.psychologyProfiling,
      ...(raw.psychologyProfiling ?? {}),
      traits: Array.isArray(raw.psychologyProfiling?.traits) ? raw.psychologyProfiling.traits : base.psychologyProfiling.traits,
      segmentDefinitions: Array.isArray(raw.psychologyProfiling?.segmentDefinitions)
        ? structuredClone(raw.psychologyProfiling.segmentDefinitions)
        : base.psychologyProfiling.segmentDefinitions,
    },
    collectiveLearning: {
      ...base.collectiveLearning,
      ...(raw.collectiveLearning ?? {}),
      featureFlags: {
        ...base.collectiveLearning.featureFlags,
        ...(raw.collectiveLearning?.featureFlags ?? {}),
      },
    },
    analytics: {
      ...base.analytics,
      ...(raw.analytics ?? {}),
    },
    revenueOptimization: {
      ...base.revenueOptimization,
      ...(raw.revenueOptimization ?? {}),
      topup: { ...base.revenueOptimization.topup, ...(raw.revenueOptimization?.topup ?? {}) },
      contests: { ...base.revenueOptimization.contests, ...(raw.revenueOptimization?.contests ?? {}) },
      duels: { ...base.revenueOptimization.duels, ...(raw.revenueOptimization?.duels ?? {}) },
      series: { ...base.revenueOptimization.series, ...(raw.revenueOptimization?.series ?? {}) },
      referrals: { ...base.revenueOptimization.referrals, ...(raw.revenueOptimization?.referrals ?? {}) },
    },
    arbitration: {
      ...base.arbitration,
      ...(raw.arbitration ?? {}),
      recommendationWeights: {
        ...base.arbitration.recommendationWeights,
        ...(raw.arbitration?.recommendationWeights ?? {}),
      },
    },
    assetConfig: {
      ...base.assetConfig,
      ...(raw.assetConfig ?? {}),
      disabledAnimations: Array.isArray(raw.assetConfig?.disabledAnimations)
        ? [...raw.assetConfig.disabledAnimations]
        : [...base.assetConfig.disabledAnimations],
    },
  };
}

function extractTokens(s: string): string[] {
  return [...new Set([...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort();
}

function tabForErrorPath(path: string): StudioTab {
  if (path.startsWith('campaigns') || path.startsWith('revenueCampaigns') || path.startsWith('revenueOptimization')) {
    return 'campaigns';
  }
  if (path.startsWith('messageTemplates')) return 'templates';
  if (path.startsWith('experiments') || path.startsWith('behaviorRules')) return 'experiments';
  if (path.startsWith('knowledge') || path.startsWith('psychologyProfiling') || path.startsWith('collectiveLearning')) {
    return 'intelligence';
  }
  if (path.startsWith('tutorials')) return 'tutorials';
  if (path.startsWith('customStrings') || path.startsWith('eventRules')) return 'localization';
  return 'behavior';
}

function validatePetDraft(
  draft: PetConfig,
  experimentJsonErrors: Record<string, string>,
): {
  fieldErrors: Record<string, string>;
  issues: { path: string; message: string }[];
} {
  const fieldErrors: Record<string, string> = {};
  const issues: { path: string; message: string }[] = [];

  const pushIssue = (path: string, message: string) => {
    if (!fieldErrors[path]) fieldErrors[path] = message;
    issues.push({ path, message });
  };

  for (const [path, msg] of Object.entries(experimentJsonErrors)) {
    pushIssue(path, msg);
  }

  const parsed = petConfigSchema.safeParse(draft);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const p = issue.path.join('.') || 'name';
      pushIssue(p, issue.message);
    }
  }

  (draft.campaigns ?? []).forEach((c, idx) => {
    if (c.minBalanceCoins !== null && c.maxBalanceCoins !== null && c.minBalanceCoins > c.maxBalanceCoins) {
      pushIssue(`campaigns.${idx}.maxBalanceCoins`, 'Max balance coins must be >= Min balance coins.');
    }
    if (c.startsAt && c.endsAt && new Date(c.startsAt).getTime() >= new Date(c.endsAt).getTime()) {
      pushIssue(`campaigns.${idx}.endsAt`, 'End date/time must be after Start date/time.');
    }
  });

  (draft.revenueCampaigns ?? []).forEach((c, idx) => {
    if (c.startsAt && c.endsAt && new Date(c.startsAt).getTime() >= new Date(c.endsAt).getTime()) {
      pushIssue(`revenueCampaigns.${idx}.endsAt`, 'End date/time must be after Start date/time.');
    }
  });

  (draft.behaviorRules ?? []).forEach((r, idx) => {
    const conf = r.condition.userState?.confidenceLevel;
    if (conf && conf.min > conf.max) {
      pushIssue(`behaviorRules.${idx}.condition.userState.confidenceLevel`, 'Min confidence cannot exceed Max confidence.');
    }
  });

  return { fieldErrors, issues };
}

function Preview({
  speed,
  greetingDelayMs,
  assetConfig,
}: {
  speed: number;
  greetingDelayMs: number;
  assetConfig: PetConfig['assetConfig'];
}) {
  const [name, setName] = useState<(typeof PET_ANIMATIONS)[number]>('Greetings');
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [viewportMode, setViewportMode] = useState<'reference' | 'desktop' | 'mobile'>('reference');

  const animation = manifest.animations[name];
  const cal = (calibration.animations as Record<string, { scale: number; translateY: number }>)[name] ?? {
    scale: 1,
    translateY: 0,
  };
  const isCorner = name === 'Corner_Peeking' || name === 'Corner_Hiding';
  const scaledCenterX = 0.5 + (RAW_CENTER_X[name] - 0.5) * cal.scale;
  const alignX = isCorner ? 0 : Math.max(-0.045, Math.min(0.065, BASE_CENTER_X - scaledCenterX));

  const stagePx =
    viewportMode === 'desktop'
      ? assetConfig.scaleDesktop
      : viewportMode === 'mobile'
        ? assetConfig.scaleMobile
        : 192;

  const safeSpeed = Number.isFinite(speed) && speed > 0 ? Math.max(0.25, Math.min(3, speed)) : 1;
  const safeDelay = Number.isFinite(greetingDelayMs) ? Math.max(0, Math.min(3000, greetingDelayMs)) : 0;
  const isDisabled = assetConfig.disabledAnimations.includes(name);
  const isReducedPose = assetConfig.preferredReducedMotionPose === name;

  useEffect(() => {
    if (!playing) return;
    const baseMs = animation.frames[frame].durationMs;
    const extra = name === 'Greetings' && frame === 0 ? safeDelay : 0;
    const timer = setTimeout(() => {
      if (frame + 1 < animation.frames.length) setFrame(frame + 1);
      else if (animation.loop) setFrame(0);
      else setPlaying(false);
    }, Math.max(24, Math.round(baseMs / safeSpeed + extra)));
    return () => clearTimeout(timer);
  }, [playing, frame, animation, safeSpeed, name, safeDelay]);

  return (
    <Card title="Calibrated Animation Preview (10 sequences / 74 frames)">
      <div className="flex flex-wrap items-center gap-6">
        <div className="flex h-48 w-48 max-w-full shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50">
          <div
            className="relative flex items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300/70 dark:border-slate-600/70"
            style={{ width: `${stagePx}px`, height: `${stagePx}px` }}
          >
            <img
              alt={`${name}, frame ${frame + 1}`}
              width={stagePx}
              height={stagePx}
              style={{
                width: `${stagePx}px`,
                height: `${stagePx}px`,
                transform: `translate(${Math.round(alignX * stagePx)}px, ${Math.round(cal.translateY * stagePx)}px) scale(${cal.scale})`,
              }}
              src={assets[`../../../mobile/assets/pet/${animation.frames[frame].assets['256']}`]}
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-[6.6%] border-b border-dashed border-amber-500/60" />
          </div>
        </div>

        <div className="min-w-0 grow basis-64 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Animation sequence">
              <Select
                value={name}
                onChange={(e) => {
                  setName(e.target.value as typeof name);
                  setFrame(0);
                  setPlaying(true);
                }}
                className="max-w-xs"
              >
                {PET_ANIMATIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {assetConfig.disabledAnimations.includes(n) ? ' (disabled)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Render size preview">
              <Select
                value={viewportMode}
                onChange={(e) => setViewportMode(e.target.value as typeof viewportMode)}
                className="max-w-[200px]"
              >
                <option value="reference">Studio Reference (192px)</option>
                <option value="desktop">Desktop Runtime ({assetConfig.scaleDesktop}px)</option>
                <option value="mobile">Mobile Runtime ({assetConfig.scaleMobile}px)</option>
              </Select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono text-slate-600 dark:text-slate-300">
              Frame {frame + 1}/{animation.frames.length} · {animation.frames[frame].durationMs} ms · scale {cal.scale} · alignX{' '}
              {alignX.toFixed(3)} · ty {cal.translateY}
              {name === 'Greetings' && frame === 0 ? ` (+${safeDelay} ms hold)` : ''}
            </span>
            {isDisabled && <Badge tone="amber">Disabled in Asset Config (falls back to Idle_and_Blinking)</Badge>}
            {isReducedPose && <Badge tone="indigo">Reduced-Motion Static Pose</Badge>}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPlaying(!playing)}>
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFrame(0);
                setPlaying(true);
              }}
            >
              Replay
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setPlaying(false);
                setFrame((frame + 1) % animation.frames.length);
              }}
            >
              Next frame
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function DecisionSimulator({ draft, dirty }: { draft: PetConfig; dirty: boolean }) {
  const [scenario, setScenario] = useState<'newcomer' | 'active_free' | 'shortfall_buyer' | 'minor' | 'pending_support' | 'opted_out'>('active_free');
  const [route, setRoute] = useState('/home');
  const [userId, setUserId] = useState('');
  const [evalUnsaved, setEvalUnsaved] = useState(true);
  const simRouteDatalistId = useId();

  const resolvedRoute = resolvePetPageEntry(route);
  const routeError = !/^\/[a-zA-Z0-9/_:-]*$/.test(route.trim())
    ? 'Route must start with "/" and contain only valid path characters.'
    : undefined;

  const sim = useMutation({
    mutationFn: () => {
      const parsedDraft = evalUnsaved ? petConfigSchema.parse(draft) : undefined;
      return api<SimulationResult>('/v1/admin/pet/simulate', {
        method: 'POST',
        json: {
          scenario,
          route: route.trim() || '/home',
          useDraft: true,
          ...(userId.trim() ? { userId: userId.trim() } : {}),
          ...(parsedDraft ? { draftConfig: parsedDraft } : {}),
        },
      });
    },
  });

  return (
    <Card
      title="Server Decision & Eligibility Simulator"
      actions={
        <Button onClick={() => sim.mutate()} disabled={sim.isPending || Boolean(routeError)}>
          {sim.isPending ? 'Evaluating…' : 'Run Simulation'}
        </Button>
      }
    >
      <RouteDatalist id={simRouteDatalistId} />
      <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
        Evaluates segmentation, minor compliance, opt-outs, support holds, and campaign caps via the backend engine.
        {dirty ? ' Toggle below to simulate your unsaved local edits directly.' : ''}
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Scenario">
          <Select value={scenario} onChange={(e) => setScenario(e.target.value as typeof scenario)}>
            <option value="newcomer">Newcomer (0 tests)</option>
            <option value="active_free">Active Free Learner (4 tests, 0 paid)</option>
            <option value="shortfall_buyer">Shortfall Buyer (past customer, 30 coins)</option>
            <option value="minor">Under-18 Account (minor restricted)</option>
            <option value="pending_support">Pending Support Ticket</option>
            <option value="opted_out">Promotions Opted-Out User</option>
          </Select>
        </Field>
        <Field
          label="Route (44-route registry or concrete path)"
          hint={resolvedRoute ? `${resolvedRoute.titleEn} · mode=${resolvedRoute.mode}` : 'Custom concrete path'}
          error={routeError}
        >
          <Input
            list={simRouteDatalistId}
            value={route}
            onChange={(e) => setRoute(e.target.value)}
            placeholder="/home"
          />
        </Field>
        <Field label="Optional Real User ID">
          <Input placeholder="Leave blank for synthetic scenario" value={userId} onChange={(e) => setUserId(e.target.value)} />
        </Field>
      </div>

      <div className="mt-3">
        <Toggle checked={evalUnsaved} onChange={setEvalUnsaved} label="Simulate using current Studio editor state (including unsaved edits)" />
      </div>

      <div className="mt-3">
        <ErrorBox error={sim.error} />
      </div>

      {sim.data && (
        <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/50">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold">Outcome:</span>
            <Badge tone={sim.data.finalDecision === 'ACT' ? 'green' : 'gray'}>{sim.data.finalDecision}</Badge>
            <span className="text-xs text-slate-600 dark:text-slate-300">promotionsEnabled={String(sim.data.promotionsEnabled)}</span>
          </div>
          <p>
            <strong>Matched Segments:</strong> {sim.data.segments.join(', ') || 'None'}
          </p>
          <p>
            <strong>Matched Campaigns:</strong>{' '}
            {sim.data.matchedCampaigns.length ? sim.data.matchedCampaigns.map((c) => `${c.name} (p=${c.priority})`).join(', ') : 'None'}
          </p>
          {sim.data.suppressedCampaigns.length > 0 && (
            <p>
              <strong>Suppressed:</strong> {sim.data.suppressedCampaigns.map((c) => `${c.name}: ${c.reason}`).join(' · ')}
            </p>
          )}
          <p>
            <strong>Matching Tutorials:</strong>{' '}
            {sim.data.matchingTutorials.length ? sim.data.matchingTutorials.map((t) => `${t.id} [${t.trigger}/${t.completion}]`).join(', ') : 'None'}
          </p>
          {sim.data.decisionTrace && sim.data.decisionTrace.length > 0 && (
            <pre className="mt-2 overflow-x-auto rounded-lg bg-white p-2.5 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200">
              {sim.data.decisionTrace.join('\n')}
            </pre>
          )}
        </div>
      )}
    </Card>
  );
}

export function PetStudioPage() {
  const qc = useQueryClient();
  const writable = can('config.write');
  const diagEntries = useDiagnosticsSnapshot();
  const diagSummary = useMemo(() => summarizeDiagnostics(diagEntries), [diagEntries]);

  const [draft, setDraft] = useState<PetConfig>(() => deepMergePetConfig(null));
  const [baseline, setBaseline] = useState<PetConfig>(() => deepMergePetConfig(null));
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState<unknown>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [experimentJsonErrors, setExperimentJsonErrors] = useState<Record<string, string>>({});
  const [focusRequest, setFocusRequest] = useState<PanelFocusRequest | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<StudioTab>('overview');
  const [selectedTutorial, setSelectedTutorial] = useState(0);
  const [selectedKnowledge, setSelectedKnowledge] = useState(0);
  const [selectedCampaign, setSelectedCampaign] = useState(0);

  // Filters for event rules & recent telemetry stream
  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleCategory, setRuleCategory] = useState<EventRuleCategory>('all');
  const [eventStreamSearch, setEventStreamSearch] = useState('');

  // Live kill-switch modal + Reset Draft modal
  const [killSwitchModal, setKillSwitchModal] = useState<{ target: 'companion' | 'promotions'; nextEnabled: boolean } | null>(null);
  const [killReason, setKillReason] = useState('');
  const [killReasonSubmitted, setKillReasonSubmitted] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  const knowledgeRouteDatalistId = useId();
  const tutorialRouteDatalistId = useId();

  const configs = useQuery({ queryKey: ['pet-config'], queryFn: () => api<ConfigRow[]>('/v1/admin/config'), enabled: can('config.read') });
  const history = useQuery({ queryKey: ['pet-versions'], queryFn: () => api<{ version: number }[]>('/v1/admin/config/pet.published/history'), enabled: can('config.read') });
  const analytics = useQuery({
    queryKey: ['pet-analytics'],
    queryFn: () => api<AnalyticsPayload>('/v1/admin/pet/analytics'),
    enabled: can('config.read'),
  });
  const collectiveOverview = useQuery({
    queryKey: ['pet-collective-model'],
    queryFn: () => api<CollectiveModelResponse>('/v1/admin/pet/collective-model'),
    enabled: can('config.read'),
    retry: false,
  });

  const saved = configs.data?.find((c) => c.key === 'pet.draft');
  const published = configs.data?.find((c) => c.key === 'pet.published');
  const serverVersionKey = configs.data ? `${saved?.version ?? 0}:${published?.version ?? 0}` : null;
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(baseline), [draft, baseline]);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const publishedCompanionEnabled =
    analytics.data?.configStatus?.publishedEnabled ??
    published?.value?.enabled ??
    PET_DEFAULT_CONFIG.enabled;
  const publishedPromotionsEnabled =
    analytics.data?.configStatus?.publishedPromotionsEnabled ??
    published?.value?.promotionsEnabled ??
    PET_DEFAULT_CONFIG.promotionsEnabled;

  useEffect(() => {
    if (!configs.data || !serverVersionKey) return;
    if (loadedKey === null || (!dirtyRef.current && loadedKey !== serverVersionKey)) {
      const source = saved && saved.version > 0 ? saved.value : published?.value ?? saved?.value ?? null;
      const merged = deepMergePetConfig(source);
      setDraft(merged);
      setBaseline(merged);
      setLoadedKey(serverVersionKey);
    }
  }, [configs.data, saved, published, serverVersionKey, loadedKey]);

  const loaded = loadedKey !== null;

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Clear resolved inline validation errors dynamically as admin edits fields
  useEffect(() => {
    setFieldErrors((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const { fieldErrors: nextErrors } = validatePetDraft(draft, experimentJsonErrors);
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextErrors);
      if (prevKeys.length === nextKeys.length && nextKeys.every((k) => prev[k] === nextErrors[k])) {
        return prev;
      }
      return nextErrors;
    });
  }, [draft, experimentJsonErrors]);

  // Scroll & move focus to the first invalid control after tab/item switches settle
  useEffect(() => {
    if (!focusRequest) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const selector = `[data-field-path="${CSS.escape(focusRequest.path)}"]`;
        const container = document.querySelector<HTMLElement>(selector);
        if (!container) return;
        const target =
          container.querySelector<HTMLElement>(
            'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
          ) ?? container;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.focus();
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [focusRequest, tab, selectedCampaign, selectedKnowledge, selectedTutorial]);

  const invalidateAllPetQueries = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['pet-config'] }),
      qc.invalidateQueries({ queryKey: ['config'] }),
      qc.invalidateQueries({ queryKey: ['pet-versions'] }),
      qc.invalidateQueries({ queryKey: ['config-history', 'pet.published'] }),
      qc.invalidateQueries({ queryKey: ['config-history', 'pet.draft'] }),
      qc.invalidateQueries({ queryKey: ['pet-analytics'] }),
      qc.invalidateQueries({ queryKey: ['pet-collective-model'] }),
      qc.invalidateQueries({ queryKey: ['pet-psychology-summary'] }),
    ]);
  };

  const killSwitchMutation = useMutation({
    mutationFn: (payload: { target: 'companion' | 'promotions'; enabled: boolean; reason: string }) =>
      api<{ ok: boolean; target: string; enabled: boolean; after: { enabled: boolean; promotionsEnabled: boolean } }>(
        '/v1/admin/pet/kill-switch',
        {
          method: 'POST',
          json: payload,
        },
      ),
    onSuccess: async (res) => {
      await invalidateAllPetQueries();
      setKillSwitchModal(null);
      setKillReason('');
      setKillReasonSubmitted(false);
      const subject = res.target === 'companion' ? 'Live Companion' : 'Live Promotions';
      const stateLabel = res.enabled ? 'RE-ENABLED' : 'DISABLED IMMEDIATELY';
      setNotice(`${subject} ${stateLabel} in pet.published and logged to AuditEvent.`);
    },
  });

  async function forceReloadFromServer() {
    setConflict(false);
    setSaveError(null);
    setFieldErrors({});
    setLoadedKey(null);
    await configs.refetch();
    setNotice('Reloaded latest server configuration.');
  }

  async function save(publish = false) {
    setBusy(true);
    setNotice('');
    setSaveError(null);
    setConflict(false);

    const validation = validatePetDraft(draft, experimentJsonErrors);
    if (validation.issues.length > 0) {
      setFieldErrors(validation.fieldErrors);
      setSaveError({
        message: `Please fix ${validation.issues.length} validation issue${validation.issues.length === 1 ? '' : 's'} before ${publish ? 'publishing live' : 'saving draft'}:`,
        issues: validation.issues.map((i) => ({ path: i.path.split('.'), message: i.message })),
      });
      const firstPath = validation.issues[0].path;
      const targetTab = tabForErrorPath(firstPath);
      setTab(targetTab);
      if (firstPath.startsWith('campaigns.')) {
        const idx = Number(firstPath.split('.')[1]);
        if (Number.isInteger(idx) && idx >= 0) setSelectedCampaign(idx);
      } else if (firstPath.startsWith('tutorials.')) {
        const idx = Number(firstPath.split('.')[1]);
        if (Number.isInteger(idx) && idx >= 0) setSelectedTutorial(idx);
      } else if (firstPath.startsWith('knowledge.')) {
        const idx = Number(firstPath.split('.')[1]);
        if (Number.isInteger(idx) && idx >= 0) setSelectedKnowledge(idx);
      }
      setFocusRequest({ path: firstPath, nonce: Date.now() });
      setBusy(false);
      return;
    }

    try {
      const value = petConfigSchema.parse(draft);
      await api('/v1/admin/config/pet.draft', {
        method: 'PUT',
        json: { value, expectedVersion: saved?.version ?? 0 },
      });
      if (publish) {
        try {
          await api('/v1/admin/config/pet.published', {
            method: 'PUT',
            json: { value, expectedVersion: published?.version ?? 0 },
          });
        } catch (pubErr) {
          await invalidateAllPetQueries();
          throw pubErr;
        }
      }
      setFieldErrors({});
      setBaseline(structuredClone(value));
      setDraft(structuredClone(value));
      await invalidateAllPetQueries();
      setNotice(publish ? 'Published live. Student apps receive this configuration on next refresh.' : 'Draft saved.');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      setSaveError(e);
      recordDiagnostic({
        kind: e instanceof ApiError && e.status === 409 ? 'config_conflict' : e instanceof ApiError ? 'api_error' : 'validation',
        action: publish ? 'pet_studio.publish' : 'pet_studio.save_draft',
        status: e instanceof ApiError ? e.status : undefined,
        requestId: e instanceof ApiError ? e.requestId : undefined,
        message: e instanceof Error ? e.message : 'Save failed',
        reportToServer: true,
      });
    } finally {
      setBusy(false);
    }
  }

  async function restore(version: number) {
    setBusy(true);
    setSaveError(null);
    setConflict(false);
    try {
      await api('/v1/admin/config/pet.published/restore', {
        method: 'POST',
        json: { version, expectedVersion: published?.version ?? 0 },
      });
      await invalidateAllPetQueries();
      setNotice(`Restored published version v${version}. Draft remains separate — click "Load Published into Draft" if needed.`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      setSaveError(e);
    } finally {
      setBusy(false);
    }
  }

  const update = (patch: Partial<PetConfig>) => setDraft((d) => ({ ...d, ...patch }));
  const campaigns = draft.campaigns ?? [];
  const safeCampIdx = Math.min(selectedCampaign, Math.max(0, campaigns.length - 1));
  const camp = campaigns[safeCampIdx];
  const updateCamp = (patch: Partial<PetCampaign>) =>
    update({ campaigns: campaigns.map((c, i) => (i === safeCampIdx ? { ...c, ...patch } : c)) });

  const safeTutIdx = Math.min(selectedTutorial, Math.max(0, draft.tutorials.length - 1));
  const step = draft.tutorials[safeTutIdx];
  const updateStep = (patch: Partial<PetTutorial>) =>
    update({ tutorials: draft.tutorials.map((t, i) => (i === safeTutIdx ? { ...t, ...patch } : t)) });

  const safeKnowIdx = Math.min(selectedKnowledge, Math.max(0, draft.knowledge.length - 1));
  const knowledgeItem = draft.knowledge[safeKnowIdx];
  const updateKnowledge = (patch: Partial<PetKnowledgeEntry>) =>
    update({ knowledge: draft.knowledge.map((k, i) => (i === safeKnowIdx ? { ...k, ...patch } : k)) });

  const updateRule = (id: PetEventRule['id'], patch: Partial<PetEventRule>) =>
    update({ eventRules: draft.eventRules.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  const togglePeekZone = (zone: PetPeekZone) => {
    const next = draft.peekZones.includes(zone) ? draft.peekZones.filter((z) => z !== zone) : [...draft.peekZones, zone];
    if (next.length > 0) update({ peekZones: next });
  };

  const toggleSafeZone = (zone: (typeof SAFE_ZONES)[number]) => {
    const next = draft.safeZones.includes(zone) ? draft.safeZones.filter((z) => z !== zone) : [...draft.safeZones, zone];
    if (next.length > 0) update({ safeZones: next });
  };

  const toggleDisabledAnimation = (anim: (typeof PET_ANIMATIONS)[number]) => {
    const prev = draft.assetConfig.disabledAnimations;
    const next = prev.includes(anim) ? prev.filter((a) => a !== anim) : [...prev, anim];
    update({ assetConfig: { ...draft.assetConfig, disabledAnimations: next } });
  };

  const toggleCampaignSegment = (seg: PetSegmentId) => {
    if (!camp) return;
    const has = camp.targetSegments.includes(seg);
    updateCamp({ targetSegments: has ? camp.targetSegments.filter((s) => s !== seg) : [...camp.targetSegments, seg] });
  };

  const localizationIssues = useMemo(() => {
    const issues: string[] = [];
    const hasForbidden = (text: string) => /lifetime/i.test(text) || /आजीवन/.test(text) || /[<>]/.test(text);

    for (const [k, val] of Object.entries(draft.customStrings)) {
      if (k.endsWith('En')) {
        const hiKey = `${k.slice(0, -2)}Hi` as keyof PetConfig['customStrings'];
        const hiVal = draft.customStrings[hiKey];
        if (!hiVal?.trim()) issues.push(`Missing Hindi customString for ${k}`);
        const tEn = extractTokens(val);
        const tHi = extractTokens(hiVal ?? '');
        if (JSON.stringify(tEn) !== JSON.stringify(tHi)) {
          issues.push(`Variable mismatch in ${k}/${hiKey}: EN [${tEn.join(', ')}] vs HI [${tHi.join(', ')}]`);
        }
      }
      if (hasForbidden(val)) issues.push(`Forbidden phrasing or HTML tag in ${k}`);
    }

    for (const t of draft.tutorials) {
      if (!t.en.trim() || !t.hi.trim()) issues.push(`Tutorial ${t.id} missing EN/HI copy`);
      if (hasForbidden(t.en + t.hi)) issues.push(`Invalid wording/HTML in tutorial ${t.id}`);
    }

    for (const c of campaigns) {
      if (!c.titleEn.trim() || !c.titleHi.trim() || !c.bodyEn.trim() || !c.bodyHi.trim()) {
        issues.push(`Campaign "${c.name}" (${c.id}) missing EN/HI title or body`);
      }
      if (Boolean(c.ctaLabelEn.trim()) !== Boolean(c.ctaLabelHi.trim())) {
        issues.push(`Campaign "${c.name}" (${c.id}) CTA label missing EN or HI translation`);
      }
      if (hasForbidden(c.titleEn + c.titleHi + c.bodyEn + c.bodyHi + c.ctaLabelEn + c.ctaLabelHi)) {
        issues.push(`Invalid wording/HTML in campaign "${c.name}" (${c.id})`);
      }
    }

    for (const mt of draft.messageTemplates ?? []) {
      for (const v of mt.variants) {
        if (!v.textEn.trim() || !v.textHi.trim() || !v.actionLabelEn.trim() || !v.actionLabelHi.trim()) {
          issues.push(`Message template "${mt.name}" (${v.id}) missing EN/HI copy or CTA`);
        }
        const tEn = extractTokens(v.textEn);
        const tHi = extractTokens(v.textHi);
        if (JSON.stringify(tEn) !== JSON.stringify(tHi)) {
          issues.push(`Variable mismatch in template "${mt.name}" (${v.id}): EN [${tEn.join(', ')}] vs HI [${tHi.join(', ')}]`);
        }
        if (hasForbidden(v.textEn + v.textHi + v.actionLabelEn + v.actionLabelHi)) {
          issues.push(`Invalid wording/HTML in message template "${mt.name}" (${v.id})`);
        }
      }
    }

    for (const r of draft.eventRules ?? []) {
      const hasEn = Boolean(r.en.trim());
      const hasHi = Boolean(r.hi.trim());
      if (hasEn !== hasHi) {
        issues.push(`Event rule "${r.id}" has ${hasEn ? 'EN without HI' : 'HI without EN'} copy`);
      }
      if (hasEn && hasHi) {
        const tEn = extractTokens(r.en);
        const tHi = extractTokens(r.hi);
        if (JSON.stringify(tEn) !== JSON.stringify(tHi)) {
          issues.push(`Variable mismatch in event rule "${r.id}": EN [${tEn.join(', ')}] vs HI [${tHi.join(', ')}]`);
        }
      }
      if (hasForbidden(r.en + r.hi)) {
        issues.push(`Invalid wording/HTML in event rule "${r.id}"`);
      }
    }

    for (const k of draft.knowledge ?? []) {
      if (!k.titleEn.trim() || !k.titleHi.trim() || !k.summaryEn.trim() || !k.summaryHi.trim()) {
        issues.push(`Knowledge entry "${k.id}" missing EN/HI title or summary`);
      }
      if (Boolean(k.actionLabelEn.trim()) !== Boolean(k.actionLabelHi.trim())) {
        issues.push(`Knowledge entry "${k.id}" action label missing EN or HI translation`);
      }
      if (hasForbidden(k.titleEn + k.titleHi + k.summaryEn + k.summaryHi + k.actionLabelEn + k.actionLabelHi)) {
        issues.push(`Invalid wording/HTML in knowledge entry "${k.id}"`);
      }
    }

    for (const seg of draft.psychologyProfiling?.segmentDefinitions ?? []) {
      if (!seg.nameEn.trim() || !seg.nameHi.trim() || !seg.descriptionEn.trim() || !seg.descriptionHi.trim()) {
        issues.push(`Segment definition "${seg.id}" missing EN/HI name or description`);
      }
      if (hasForbidden(seg.nameEn + seg.nameHi + seg.descriptionEn + seg.descriptionHi)) {
        issues.push(`Invalid wording/HTML in segment definition "${seg.id}"`);
      }
    }

    const templateIdSet = new Set((draft.messageTemplates ?? []).map((m) => m.id));
    for (const rc of draft.revenueCampaigns ?? []) {
      for (const tmplId of rc.messageTemplates) {
        if (!templateIdSet.has(tmplId)) {
          issues.push(`Revenue campaign "${rc.name}" (${rc.id}) references missing message template "${tmplId}"`);
        }
      }
    }

    const campaignIdSet = new Set([
      ...campaigns.map((c) => c.id),
      ...(draft.revenueCampaigns ?? []).map((c) => c.id),
    ]);
    for (const br of draft.behaviorRules ?? []) {
      if (br.action.messageTemplateId && !templateIdSet.has(br.action.messageTemplateId)) {
        issues.push(`Behavior rule "${br.name}" (${br.id}) references missing template "${br.action.messageTemplateId}"`);
      }
      if (br.action.campaignId && !campaignIdSet.has(br.action.campaignId)) {
        issues.push(`Behavior rule "${br.name}" (${br.id}) references missing campaign "${br.action.campaignId}"`);
      }
    }

    return issues;
  }, [draft, campaigns]);

  const missingDefaultRules = useMemo(() => {
    const existing = new Set((draft.eventRules ?? []).map((r) => r.id));
    return PET_DEFAULT_EVENT_RULES.filter((r) => !existing.has(r.id));
  }, [draft.eventRules]);

  const filteredEventRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return (draft.eventRules ?? []).filter((rule) => {
      if (ruleCategory !== 'all' && getEventRuleCategory(rule.id) !== ruleCategory) return false;
      if (!q) return true;
      const title = formatEventRuleTitle(rule.id).toLowerCase();
      return (
        rule.id.toLowerCase().includes(q) ||
        title.includes(q) ||
        rule.en.toLowerCase().includes(q) ||
        rule.hi.toLowerCase().includes(q)
      );
    });
  }, [draft.eventRules, ruleSearch, ruleCategory]);

  const filteredRecentEvents = useMemo(() => {
    const rows = analytics.data?.recentEvents ?? [];
    const q = eventStreamSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const metaText = r.meta ? JSON.stringify(r.meta).toLowerCase() : '';
      return (
        r.event.toLowerCase().includes(q) ||
        r.route.toLowerCase().includes(q) ||
        (r.tutorialId ?? '').toLowerCase().includes(q) ||
        r.experiment.toLowerCase().includes(q) ||
        metaText.includes(q)
      );
    });
  }, [analytics.data?.recentEvents, eventStreamSearch]);

  if (!can('config.read')) {
    return (
      <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-6">
        <h1 className="text-xl font-bold">Access required</h1>
        <p className="mt-2 text-sm">Pet Growth Studio requires configuration read permission.</p>
      </div>
    );
  }

  const sum = analytics.data?.summary;
  const expTotals = (analytics.data?.experiments ?? []).reduce(
    (acc, e) => ({
      gross: acc.gross + e.grossRevenuePaise,
      net: acc.net + e.netContributionPaise,
      orders: acc.orders + e.paidOrdersCount,
    }),
    { gross: 0, net: 0, orders: 0 },
  );

  const addCampaign = (preset: 'topup' | 'referral' | 'series' | 'custom') => {
    const id = uniqueId(`camp.${preset}`, campaigns);
    const templates: Record<'topup' | 'referral' | 'series' | 'custom', PetCampaign> = {
      topup: {
        id,
        name: 'Active Free Learner Top-Up Pack Discovery',
        type: 'topup_conversion',
        enabled: true,
        status: 'ACTIVE',
        priority: 22,
        targetSegments: ['active_free_learner', 'event_interested'],
        routes: ['/home', '/arena', '/wallet'],
        titleEn: 'Unlock Paid Contests',
        titleHi: 'पेड प्रतियोगिताएँ खोलें',
        bodyEn: 'Hi {{name}}, explore starter Coin Packs in Wallet when joining upcoming paid contests.',
        bodyHi: '{{name}}, आगामी पेड प्रतियोगिताओं के लिए वॉलेट में शुरुआती कॉइन पैक देखें।',
        ctaLabelEn: 'View Coin Packs',
        ctaLabelHi: 'पैक देखें',
        actionId: 'SHOW_TOPUP_OPTIONS',
        actionRoute: '/wallet/topup',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: 40,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 3600,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
      referral: {
        id,
        name: 'Active Referral Growth Campaign',
        type: 'referral_growth',
        enabled: true,
        status: 'ACTIVE',
        priority: 18,
        targetSegments: ['returning', 'experienced'],
        routes: ['/home', '/wallet'],
        titleEn: 'Invite Friends to Testwise',
        titleHi: 'दोस्तों को Testwise पर बुलाएँ',
        bodyEn: 'Hi {{name}}, review active referral rules & signup bonus terms and invite friends.',
        bodyHi: '{{name}}, सक्रिय रेफ़रल नियम व बोनस शर्तें देखें और दोस्तों को आमंत्रित करें।',
        ctaLabelEn: 'Referral Terms',
        ctaLabelHi: 'रेफ़रल देखें',
        actionId: 'SHOW_REFERRAL_PROGRAM',
        actionRoute: '/wallet/referral',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: null,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 7200,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
      series: {
        id,
        name: 'Exam-Matched Premium Test Series Discovery',
        type: 'premium_series',
        enabled: true,
        status: 'ACTIVE',
        priority: 20,
        targetSegments: ['exam_specific', 'premium_interested'],
        routes: ['/home', '/store'],
        titleEn: 'Structured Mock Series for {{exam}}',
        titleHi: '{{exam}} के लिए मॉक टेस्ट सीरीज़',
        bodyEn: 'Hi {{name}}, check out exam-matched test series with free preview tests inside.',
        bodyHi: '{{name}}, मुफ़्त झलक टेस्ट के साथ अपनी परीक्षा के लिए टेस्ट सीरीज़ देखें।',
        ctaLabelEn: 'Browse Series',
        ctaLabelHi: 'सीरीज़ देखें',
        actionId: 'SHOW_TEST_SERIES',
        actionRoute: '/store',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: null,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 3600,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
      custom: {
        id,
        name: 'Custom Growth Campaign',
        type: 'event_promotion',
        enabled: false,
        status: 'DRAFT',
        priority: 15,
        targetSegments: [],
        routes: ['/home'],
        titleEn: 'Explore Upcoming Events',
        titleHi: 'आगामी प्रतियोगिताएँ देखें',
        bodyEn: 'Hi {{name}}, discover live tournaments and practice tests matching your goal.',
        bodyHi: '{{name}}, अपने लक्ष्य से मेल खाती प्रतियोगिताएँ और अभ्यास टेस्ट देखें।',
        ctaLabelEn: 'Explore',
        ctaLabelHi: 'देखें',
        actionId: 'NAVIGATE_TO_ROUTE',
        actionRoute: '/arena',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: null,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 3600,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
    };
    update({ campaigns: [...campaigns, templates[preset]] });
    setSelectedCampaign(campaigns.length);
  };

  const lockFields = !writable || busy || !loaded;

  const openKillSwitchModal = (target: 'companion' | 'promotions', nextEnabled: boolean) => {
    killSwitchMutation.reset();
    setKillReason('');
    setKillReasonSubmitted(false);
    setKillSwitchModal({ target, nextEnabled });
  };

  const renderLiveSafetyButtons = () => (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant={publishedCompanionEnabled ? 'danger' : 'secondary'}
        disabled={!writable || !loaded || killSwitchMutation.isPending}
        onClick={() => openKillSwitchModal('companion', !publishedCompanionEnabled)}
      >
        <ShieldAlert aria-hidden="true" className="h-4 w-4" />
        {publishedCompanionEnabled ? 'Emergency Disable Companion Live' : 'Re-enable Companion Live'}
      </Button>
      <Button
        size="sm"
        variant={publishedPromotionsEnabled ? 'danger' : 'secondary'}
        disabled={!writable || !loaded || killSwitchMutation.isPending}
        onClick={() => openKillSwitchModal('promotions', !publishedPromotionsEnabled)}
      >
        <AlertTriangle aria-hidden="true" className="h-4 w-4" />
        {publishedPromotionsEnabled ? 'Emergency Disable Promotions Live' : 'Re-enable Promotions Live'}
      </Button>
    </div>
  );

  const campBalanceError =
    camp && camp.minBalanceCoins !== null && camp.maxBalanceCoins !== null && camp.minBalanceCoins > camp.maxBalanceCoins
      ? 'Max balance coins must be >= Min balance coins.'
      : undefined;
  const campScheduleError =
    camp && camp.startsAt && camp.endsAt && new Date(camp.startsAt).getTime() >= new Date(camp.endsAt).getTime()
      ? 'End date/time must be after Start date/time.'
      : undefined;

  const trimmedReason = killReason.trim();
  const killReasonError =
    (killReasonSubmitted || killReason.length > 0) && trimmedReason.length < 5
      ? 'Audit reason must be at least 5 characters.'
      : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pet Growth Studio"
        subtitle={`Companion UX, quiet timing budgets, targeted campaigns, localization checks & net revenue attribution · Draft v${saved?.version ?? 0} · Published v${published?.version ?? 0}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {dirty && <Badge tone="amber">Unsaved changes</Badge>}
            {dirty && writable && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDraft(structuredClone(baseline))}>
                Discard changes
              </Button>
            )}
            <Button variant="secondary" disabled={!writable || busy || !loaded} onClick={() => void save(false)}>
              {busy ? 'Saving…' : 'Save draft'}
            </Button>
            <Button disabled={!writable || busy || !loaded} onClick={() => void save(true)}>
              {busy ? 'Publishing…' : 'Publish Live'}
            </Button>
          </div>
        }
      />

      {!writable && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Read-only access: your admin role has <span className="font-mono">config.read</span> without{' '}
          <span className="font-mono">config.write</span>. Controls are locked.
        </div>
      )}

      {configs.isLoading && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Loading Pet Studio configuration…</p>}

      {configs.isError && (
        <div className="space-y-3">
          <ErrorBox error={configs.error} />
          <Button variant="secondary" onClick={() => void configs.refetch()}>
            Retry loading settings
          </Button>
        </div>
      )}

      <ErrorBox error={saveError} />

      {conflict && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>Another admin or session updated this config on the server. Reload the latest version before saving.</span>
          <Button size="sm" variant="secondary" onClick={() => void forceReloadFromServer()}>
            Reload latest config
          </Button>
        </div>
      )}

      {notice && (
        <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          {notice}
        </p>
      )}

      {/* Top Production Live Safety Banner (Immediate Audited Kill Switches) */}
      <section
        aria-label="Live Production Safety Controls"
        className={cx(
          'flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4',
          !publishedCompanionEnabled
            ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/30'
            : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]',
        )}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              Live Production Status (v{published?.version ?? 0})
            </span>
            <Badge tone={publishedCompanionEnabled ? 'green' : 'red'}>
              Companion Live: {publishedCompanionEnabled ? 'ON' : 'DISABLED'}
            </Badge>
            <Badge tone={publishedPromotionsEnabled ? 'amber' : 'gray'}>
              Promotions Live: {publishedPromotionsEnabled ? 'ON' : 'OFF'}
            </Badge>
            {(draft.enabled !== publishedCompanionEnabled || draft.promotionsEnabled !== publishedPromotionsEnabled) && (
              <Badge tone="indigo">Draft differs from live</Badge>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Emergency switches mutate <span className="font-mono">pet.published</span> immediately with mandatory audit logging — no Publish step required.
          </p>
        </div>
        {renderLiveSafetyButtons()}
      </section>

      <TabBar
        label="Pet Growth Studio sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'behavior', label: 'Behavior & Safety' },
          { id: 'campaigns', label: `Campaigns (${campaigns.length + (draft.revenueCampaigns?.length ?? 0)})` },
          { id: 'templates', label: `Templates (${draft.messageTemplates?.length ?? 0})` },
          { id: 'experiments', label: `A/B & Rules (${(draft.experiments?.length ?? 0) + (draft.behaviorRules?.length ?? 0)})` },
          { id: 'intelligence', label: 'Psychology & ML' },
          { id: 'tutorials', label: `Tutorials (${draft.tutorials.length})` },
          { id: 'localization', label: `Greetings & Rules (${localizationIssues.length})` },
          { id: 'analytics', label: 'Attribution & Logs' },
          { id: 'admin', label: 'Versioning & Safety' },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Companion Status (Live / Draft)</p>
              <p className="mt-1 text-xl font-bold tabular-nums">
                {publishedCompanionEnabled ? 'Live On' : 'Live Off'}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Draft: {draft.enabled ? 'On' : 'Off'} · Live Promos: {publishedPromotionsEnabled ? 'On' : 'Off'}
              </p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Exposed Users (30d)</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{sum?.activeUsersExposed ?? 0}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">Tut done: {sum?.tutorialCompletionRatePct ?? 0}%</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Attributed Orders (30d)</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{expTotals.orders}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {campaigns.filter((c) => c.enabled && c.status === 'ACTIVE').length} active campaigns
              </p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Net Contribution (30d)</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{formatRupees(expTotals.net)}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">Gross {formatRupees(expTotals.gross)}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Promo Opt-Out Rate</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{sum?.optOutRatePct ?? 0}%</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">{sum?.optOutUsers ?? 0} users</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Diagnostics & Referral Cost</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{formatRupees(sum?.referralCoinCostPaise ?? 0)}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Asset err: {sum?.assetFailures ?? 0} · Shortfalls: {sum?.shortfallsDetected ?? 0} · Admin err: {diagSummary.errorCount}
              </p>
            </Card>
          </div>

          <Preview speed={draft.speed} greetingDelayMs={draft.greetingDelayMs} assetConfig={draft.assetConfig} />

          <Card
            title="Collective Bot Model & Psychology Trainer"
            actions={
              <Button size="sm" onClick={() => setTab('intelligence')}>
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                Open Psychology &amp; ML Trainer
              </Button>
            }
          >
            {collectiveOverview.data ? (
              <div className="grid gap-3 text-sm tabular-nums sm:grid-cols-4">
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                  <p className="text-xs text-slate-600 dark:text-slate-300">Active Bot Model</p>
                  <p className="mt-1 font-mono font-bold">v{collectiveOverview.data.version}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                  <p className="text-xs text-slate-600 dark:text-slate-300">Training Samples</p>
                  <p className="mt-1 font-mono font-bold">
                    {collectiveOverview.data.sampleCount.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                  <p className="text-xs text-slate-600 dark:text-slate-300">Learned Arms</p>
                  <p className="mt-1 font-mono font-bold">
                    {Object.keys(collectiveOverview.data.arms ?? {}).length}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                  <p className="text-xs text-slate-600 dark:text-slate-300">Last Trained</p>
                  <p className="mt-1 text-xs font-semibold">{fmtDate(collectiveOverview.data.trainedAt)}</p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Open the Psychology &amp; ML tab to train the collective bandit model, inspect optimal timing windows, and review element conversion drivers.
              </p>
            )}
          </Card>
        </div>
      )}

      {tab === 'behavior' && (
        <div className="space-y-6">
          <Card title="Behavior, Safety & Quiet Interruption Budgets">
            <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
              Unsolicited popups obey strict session and daily caps. Commercial offers still yield to user opt-outs, under-18 rules, open support tickets, and exams/duels/checkout.
            </p>
            <fieldset disabled={lockFields} className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {BEHAVIOR_TOGGLES.map((item) => (
                  <div key={item.key} className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/40">
                    <Toggle checked={draft[item.key]} disabled={lockFields} onChange={(val) => update({ [item.key]: val })} label={item.label} />
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{item.description}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <ValidatedField fieldPath="name" label="Companion Name" error={fieldErrors.name}>
                  <Input value={draft.name} maxLength={30} onChange={(e) => update({ name: e.target.value })} />
                </ValidatedField>
                <ValidatedField fieldPath="dock" label="Dock Side" error={fieldErrors.dock}>
                  <Select value={draft.dock} onChange={(e) => update({ dock: e.target.value as 'left' | 'right' })}>
                    <option value="left">left</option>
                    <option value="right">right</option>
                  </Select>
                </ValidatedField>
                <ValidatedField
                  fieldPath="experiment"
                  label="Experiment ID"
                  hint="Lowercase alphanumeric / _ / - (append -ab for 15% control)"
                  error={fieldErrors.experiment}
                >
                  <Input
                    value={draft.experiment}
                    maxLength={40}
                    onChange={(e) => update({ experiment: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })}
                  />
                </ValidatedField>

                {(
                  [
                    { key: 'speed', label: 'Animation speed (0.5–2)', min: 0.5, max: 2, step: 0.1, integer: false },
                    { key: 'greetingDelayMs', label: 'Greeting wave hold (ms)', min: 0, max: 3000, step: 100, integer: true },
                    { key: 'greetingHours', label: 'Hours between greetings', min: 1, max: 720, step: 1, integer: false },
                    { key: 'cooldownSeconds', label: 'Bubble cooldown (s)', min: 60, max: 86400, step: 10, integer: false },
                    { key: 'maxAppearances', label: 'Max appearances / session', min: 0, max: 10, step: 1, integer: true },
                    { key: 'maxUnsolicitedPerSession', label: 'Max unsolicited / session', min: 0, max: 10, step: 1, integer: true },
                    { key: 'minSecondsBetweenUnsolicited', label: 'Min seconds between popups', min: 15, max: 3600, step: 5, integer: true },
                    { key: 'maxPromotionsPerDay', label: 'Max promos / day', min: 0, max: 10, step: 1, integer: true },
                    { key: 'maxPromotionsPerSession', label: 'Max promos / session', min: 0, max: 5, step: 1, integer: true },
                    { key: 'quietAfterDismissals', label: 'Quiet after dismissals', min: 1, max: 10, step: 1, integer: true },
                    { key: 'idleSeconds', label: 'Idle sleep delay (s)', min: 10, max: 120, step: 1, integer: false },
                    { key: 'idlePeekSeconds', label: 'Idle peek interval (s)', min: 30, max: 1800, step: 10, integer: true },
                    { key: 'peekProbability', label: 'Peek probability (0–1)', min: 0, max: 1, step: 0.05, integer: false },
                    { key: 'rolloutPercent', label: 'Rollout % (0–100)', min: 0, max: 100, step: 1, integer: true },
                  ] as const
                ).map((cfg) => (
                  <ValidatedField key={cfg.key} fieldPath={cfg.key} label={cfg.label} error={fieldErrors[cfg.key]}>
                    <DraftNumberInput
                      ariaLabel={cfg.label}
                      value={draft[cfg.key]}
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      integer={cfg.integer}
                      disabled={lockFields}
                      onCommit={(val) => update({ [cfg.key]: val })}
                    />
                  </ValidatedField>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <CheckboxGroupFieldset legend="Allowed edge peeking zones (at least 1)" error={fieldErrors.peekZones}>
                  <div className="flex flex-wrap gap-3">
                    {PET_PEEK_ZONES.map((zone) => (
                      <label key={zone} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm dark:border-slate-700">
                        <input type="checkbox" checked={draft.peekZones.includes(zone)} onChange={() => togglePeekZone(zone)} />
                        {zone}
                      </label>
                    ))}
                  </div>
                </CheckboxGroupFieldset>

                <CheckboxGroupFieldset legend="Safe companion anchors (at least 1)" error={fieldErrors.safeZones}>
                  <div className="flex flex-wrap gap-3">
                    {SAFE_ZONES.map((zone) => (
                      <label key={zone} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm dark:border-slate-700">
                        <input type="checkbox" checked={draft.safeZones.includes(zone)} onChange={() => toggleSafeZone(zone)} />
                        {zone}
                      </label>
                    ))}
                  </div>
                </CheckboxGroupFieldset>
              </div>
            </fieldset>
          </Card>

          {/* Arbitration & Timing Budget */}
          <Card title="Arbitration Engine & Quiet Timing Budget">
            <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
              Controls centralized candidate scoring, IST quiet-hours suppression, weekly promo limits, and cross-surface priority weights.
            </p>
            <fieldset disabled={lockFields} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/40">
                  <Toggle
                    checked={draft.arbitration.respectQuietHours}
                    disabled={lockFields}
                    onChange={(respectQuietHours) =>
                      update({ arbitration: { ...draft.arbitration, respectQuietHours } })
                    }
                    label="Enforce IST Quiet Hours"
                  />
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Suppress unsolicited prompts between the configured IST start and end hours.
                  </p>
                </div>
                <ValidatedField
                  fieldPath="arbitration.quietHoursStartIst"
                  label="Quiet Hours Start (IST 0–23)"
                  error={fieldErrors['arbitration.quietHoursStartIst']}
                >
                  <DraftNumberInput
                    ariaLabel="Quiet hours start hour in IST (0 to 23)"
                    value={draft.arbitration.quietHoursStartIst}
                    integer
                    min={0}
                    max={23}
                    disabled={lockFields}
                    onCommit={(quietHoursStartIst) =>
                      update({ arbitration: { ...draft.arbitration, quietHoursStartIst } })
                    }
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath="arbitration.quietHoursEndIst"
                  label="Quiet Hours End (IST 0–23)"
                  error={fieldErrors['arbitration.quietHoursEndIst']}
                >
                  <DraftNumberInput
                    ariaLabel="Quiet hours end hour in IST (0 to 23)"
                    value={draft.arbitration.quietHoursEndIst}
                    integer
                    min={0}
                    max={23}
                    disabled={lockFields}
                    onCommit={(quietHoursEndIst) =>
                      update({ arbitration: { ...draft.arbitration, quietHoursEndIst } })
                    }
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath="arbitration.silenceThreshold"
                  label="Silence Threshold (0–100)"
                  hint="Minimum weighted priority score needed to speak"
                  error={fieldErrors['arbitration.silenceThreshold']}
                >
                  <DraftNumberInput
                    ariaLabel="Arbitration silence threshold (0 to 100)"
                    value={draft.arbitration.silenceThreshold}
                    min={0}
                    max={100}
                    step={0.5}
                    disabled={lockFields}
                    onCommit={(silenceThreshold) =>
                      update({ arbitration: { ...draft.arbitration, silenceThreshold } })
                    }
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath="arbitration.maxWeeklyPromotions"
                  label="Max Weekly Promotions (0–30)"
                  error={fieldErrors['arbitration.maxWeeklyPromotions']}
                >
                  <DraftNumberInput
                    ariaLabel="Maximum weekly promotions per user (0 to 30)"
                    value={draft.arbitration.maxWeeklyPromotions}
                    integer
                    min={0}
                    max={30}
                    disabled={lockFields}
                    onCommit={(maxWeeklyPromotions) =>
                      update({ arbitration: { ...draft.arbitration, maxWeeklyPromotions } })
                    }
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath="arbitration.mutualExclusionWindowSeconds"
                  label="Mutual Exclusion Window (0–3600s)"
                  hint="Minimum quiet gap after any prompt before another fires"
                  error={fieldErrors['arbitration.mutualExclusionWindowSeconds']}
                >
                  <DraftNumberInput
                    ariaLabel="Mutual exclusion cooldown window in seconds (0 to 3600)"
                    value={draft.arbitration.mutualExclusionWindowSeconds}
                    integer
                    min={0}
                    max={3600}
                    disabled={lockFields}
                    onCommit={(mutualExclusionWindowSeconds) =>
                      update({ arbitration: { ...draft.arbitration, mutualExclusionWindowSeconds } })
                    }
                  />
                </ValidatedField>
              </div>

              <div>
                <h3 className="mb-3 text-sm font-bold">Recommendation Scoring Weights (0.0–5.0)</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {RECOMMENDATION_WEIGHT_META.map((item) => (
                    <ValidatedField
                      key={item.key}
                      fieldPath={`arbitration.recommendationWeights.${item.key}`}
                      label={item.label}
                      hint={item.hint}
                      error={fieldErrors[`arbitration.recommendationWeights.${item.key}`]}
                    >
                      <DraftNumberInput
                        ariaLabel={`${item.label} recommendation weight (0 to 5)`}
                        value={draft.arbitration.recommendationWeights[item.key]}
                        min={0}
                        max={5}
                        step={0.05}
                        disabled={lockFields}
                        onCommit={(val) =>
                          update({
                            arbitration: {
                              ...draft.arbitration,
                              recommendationWeights: {
                                ...draft.arbitration.recommendationWeights,
                                [item.key]: val,
                              },
                            },
                          })
                        }
                      />
                    </ValidatedField>
                  ))}
                </div>
              </div>
            </fieldset>
          </Card>

          {/* Asset & Motion Controls */}
          <Card title="Sprite Sizing, Motion & Accessibility Pose Controls">
            <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
              Runtime box sizes across breakpoints, static pose for reduced-motion preferences, and animation circuit-breakers.
            </p>
            <fieldset disabled={lockFields} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <ValidatedField
                  fieldPath="assetConfig.scaleMobile"
                  label="Mobile Sprite Size (56–120 px)"
                  error={fieldErrors['assetConfig.scaleMobile']}
                >
                  <DraftNumberInput
                    ariaLabel="Mobile sprite size in pixels (56 to 120)"
                    value={draft.assetConfig.scaleMobile}
                    integer
                    min={56}
                    max={120}
                    disabled={lockFields}
                    onCommit={(scaleMobile) => update({ assetConfig: { ...draft.assetConfig, scaleMobile } })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath="assetConfig.scaleDesktop"
                  label="Desktop Sprite Size (64–140 px)"
                  error={fieldErrors['assetConfig.scaleDesktop']}
                >
                  <DraftNumberInput
                    ariaLabel="Desktop sprite size in pixels (64 to 140)"
                    value={draft.assetConfig.scaleDesktop}
                    integer
                    min={64}
                    max={140}
                    disabled={lockFields}
                    onCommit={(scaleDesktop) => update({ assetConfig: { ...draft.assetConfig, scaleDesktop } })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath="assetConfig.preferredReducedMotionPose"
                  label="Reduced-Motion Static Pose"
                  error={fieldErrors['assetConfig.preferredReducedMotionPose']}
                >
                  <Select
                    value={draft.assetConfig.preferredReducedMotionPose}
                    onChange={(e) =>
                      update({
                        assetConfig: {
                          ...draft.assetConfig,
                          preferredReducedMotionPose: e.target.value as (typeof PET_ANIMATIONS)[number],
                        },
                      })
                    }
                  >
                    {PET_ANIMATIONS.map((anim) => (
                      <option key={anim} value={anim}>
                        {anim}
                      </option>
                    ))}
                  </Select>
                </ValidatedField>
              </div>

              <CheckboxGroupFieldset
                legend="Disabled Animations (falls back to Idle_and_Blinking at runtime)"
                hint={
                  draft.assetConfig.disabledAnimations.includes(draft.assetConfig.preferredReducedMotionPose)
                    ? `Note: Selected reduced-motion pose (${draft.assetConfig.preferredReducedMotionPose}) is currently disabled.`
                    : undefined
                }
              >
                <div className="flex flex-wrap gap-2">
                  {PET_ANIMATIONS.map((anim) => (
                    <label
                      key={anim}
                      className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={draft.assetConfig.disabledAnimations.includes(anim)}
                        onChange={() => toggleDisabledAnimation(anim)}
                      />
                      {anim}
                    </label>
                  ))}
                </div>
              </CheckboxGroupFieldset>
            </fieldset>
          </Card>
        </div>
      )}

      {tab === 'campaigns' && (
        <div className="space-y-6">
          <Card
            title="Targeted Growth Campaigns"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={lockFields} onClick={() => addCampaign('topup')}>
                  + Top-Up Preset
                </Button>
                <Button size="sm" variant="secondary" disabled={lockFields} onClick={() => addCampaign('referral')}>
                  + Referral Preset
                </Button>
                <Button size="sm" variant="secondary" disabled={lockFields} onClick={() => addCampaign('series')}>
                  + Series Preset
                </Button>
                <Button size="sm" disabled={lockFields} onClick={() => addCampaign('custom')}>
                  + Custom
                </Button>
              </div>
            }
          >
            <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
              Server-verified commercial offers matched deterministically by segment, route, coin balance range, schedule window, and impression caps.
            </p>

            {campaigns.length === 0 ? (
              <Empty>No commercial campaigns configured yet. Add a preset or custom campaign above.</Empty>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Select
                    aria-label="Select campaign to edit"
                    className="max-w-md"
                    value={safeCampIdx}
                    onChange={(e) => setSelectedCampaign(Number(e.target.value))}
                  >
                    {campaigns.map((c, i) => (
                      <option key={`${c.id}-${i}`} value={i}>
                        [{c.status}] {c.name} (p={c.priority})
                      </option>
                    ))}
                  </Select>
                  {camp && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={lockFields}
                        onClick={() => {
                          const clone: PetCampaign = {
                            ...structuredClone(camp),
                            id: uniqueId(camp.id.slice(0, 40), campaigns),
                            name: `${camp.name} (copy)`,
                            status: 'DRAFT',
                          };
                          update({ campaigns: [...campaigns, clone] });
                          setSelectedCampaign(campaigns.length);
                        }}
                      >
                        Duplicate
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={lockFields}
                        onClick={() => {
                          update({ campaigns: campaigns.filter((_, i) => i !== safeCampIdx) });
                          setSelectedCampaign(Math.max(0, safeCampIdx - 1));
                        }}
                      >
                        Remove
                      </Button>
                    </>
                  )}
                </div>

                {camp && (
                  <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 px-3 py-1 sm:col-span-2 dark:bg-slate-800/60">
                      <Toggle checked={camp.enabled} disabled={lockFields} onChange={(val) => updateCamp({ enabled: val })} label="Campaign enabled" />
                    </div>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.id`}
                      label="Campaign ID"
                      error={fieldErrors[`campaigns.${safeCampIdx}.id`] ?? fieldErrors.campaigns}
                    >
                      <Input value={camp.id} maxLength={80} onChange={(e) => updateCamp({ id: e.target.value.replace(/[^a-zA-Z0-9_.-]/g, '') })} />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.name`}
                      label="Campaign Name"
                      error={fieldErrors[`campaigns.${safeCampIdx}.name`]}
                    >
                      <Input value={camp.name} maxLength={120} onChange={(e) => updateCamp({ name: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.type`} label="Type">
                      <Select value={camp.type} onChange={(e) => updateCamp({ type: e.target.value as PetCampaignType })}>
                        {CAMPAIGN_TYPES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.status`} label="Status">
                      <Select value={camp.status} onChange={(e) => updateCamp({ status: e.target.value as PetCampaign['status'] })}>
                        {(['ACTIVE', 'PAUSED', 'DRAFT', 'ARCHIVED'] as const).map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </Select>
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.titleEn`}
                      label="Title EN"
                      hint="Required, plain text"
                      error={fieldErrors[`campaigns.${safeCampIdx}.titleEn`]}
                    >
                      <Input value={camp.titleEn} onChange={(e) => updateCamp({ titleEn: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.titleHi`}
                      label="Title HI"
                      hint="Required, plain text"
                      error={fieldErrors[`campaigns.${safeCampIdx}.titleHi`]}
                    >
                      <Input className="hindi" value={camp.titleHi} onChange={(e) => updateCamp({ titleHi: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.bodyEn`}
                      label="Body EN"
                      error={fieldErrors[`campaigns.${safeCampIdx}.bodyEn`]}
                    >
                      <Textarea rows={2} value={camp.bodyEn} onChange={(e) => updateCamp({ bodyEn: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.bodyHi`}
                      label="Body HI"
                      error={fieldErrors[`campaigns.${safeCampIdx}.bodyHi`]}
                    >
                      <Textarea className="hindi" rows={2} value={camp.bodyHi} onChange={(e) => updateCamp({ bodyHi: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.ctaLabelEn`}
                      label="CTA Label EN"
                      error={fieldErrors[`campaigns.${safeCampIdx}.ctaLabelEn`]}
                    >
                      <Input value={camp.ctaLabelEn} onChange={(e) => updateCamp({ ctaLabelEn: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.ctaLabelHi`}
                      label="CTA Label HI"
                      error={fieldErrors[`campaigns.${safeCampIdx}.ctaLabelHi`]}
                    >
                      <Input className="hindi" value={camp.ctaLabelHi} onChange={(e) => updateCamp({ ctaLabelHi: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.actionId`} label="Action ID">
                      <Select value={camp.actionId} onChange={(e) => updateCamp({ actionId: e.target.value as PetCampaign['actionId'] })}>
                        {PET_ACTION_IDS.map((a) => (
                          <option key={a}>{a}</option>
                        ))}
                      </Select>
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.actionRoute`}
                      label="Action Route"
                      hint="Optional path like /wallet/topup"
                      error={fieldErrors[`campaigns.${safeCampIdx}.actionRoute`]}
                    >
                      <Input
                        value={camp.actionRoute}
                        onChange={(e) => updateCamp({ actionRoute: sanitizeActionRoute(e.target.value) })}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.routes`}
                      label="Eligible Routes (comma separated)"
                      hint="e.g. /home, /store, /wallet (leave blank for all routes)"
                      error={fieldErrors[`campaigns.${safeCampIdx}.routes`]}
                    >
                      <CsvInput
                        ariaLabel="Campaign eligible routes (comma separated)"
                        values={camp.routes}
                        disabled={lockFields}
                        placeholder="/home, /store"
                        onChange={(routes) => updateCamp({ routes: sanitizeRoutes(routes) })}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.priority`}
                      label="Priority (0..100)"
                      error={fieldErrors[`campaigns.${safeCampIdx}.priority`]}
                    >
                      <DraftNumberInput
                        ariaLabel="Campaign priority (0 to 100)"
                        value={camp.priority}
                        integer
                        min={0}
                        max={100}
                        disabled={lockFields}
                        onCommit={(priority) => updateCamp({ priority })}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.minBalanceCoins`}
                      label="Min Balance Coins (optional)"
                      error={fieldErrors[`campaigns.${safeCampIdx}.minBalanceCoins`]}
                    >
                      <Input
                        type="number"
                        min={0}
                        placeholder="No minimum"
                        value={camp.minBalanceCoins ?? ''}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          if (v === '') {
                            updateCamp({ minBalanceCoins: null });
                            return;
                          }
                          const n = Number(v);
                          if (Number.isFinite(n)) updateCamp({ minBalanceCoins: Math.max(0, Math.round(n)) });
                        }}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.maxBalanceCoins`}
                      label="Max Balance Coins (optional)"
                      error={campBalanceError ?? fieldErrors[`campaigns.${safeCampIdx}.maxBalanceCoins`]}
                    >
                      <Input
                        type="number"
                        min={0}
                        placeholder="No maximum"
                        value={camp.maxBalanceCoins ?? ''}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          if (v === '') {
                            updateCamp({ maxBalanceCoins: null });
                            return;
                          }
                          const n = Number(v);
                          if (Number.isFinite(n)) updateCamp({ maxBalanceCoins: Math.max(0, Math.round(n)) });
                        }}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.cooldownSeconds`}
                      label="Cooldown Seconds (60–604800)"
                      error={fieldErrors[`campaigns.${safeCampIdx}.cooldownSeconds`]}
                    >
                      <DraftNumberInput
                        ariaLabel="Campaign cooldown seconds (60 to 604800)"
                        value={camp.cooldownSeconds}
                        integer
                        min={60}
                        max={604800}
                        disabled={lockFields}
                        onCommit={(cooldownSeconds) => updateCamp({ cooldownSeconds })}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.maxImpressionsPerDay`}
                      label="Max Impressions / Day (1–10)"
                      error={fieldErrors[`campaigns.${safeCampIdx}.maxImpressionsPerDay`]}
                    >
                      <DraftNumberInput
                        ariaLabel="Campaign max impressions per day (1 to 10)"
                        value={camp.maxImpressionsPerDay}
                        integer
                        min={1}
                        max={10}
                        disabled={lockFields}
                        onCommit={(maxImpressionsPerDay) => updateCamp({ maxImpressionsPerDay })}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.maxImpressionsPerSession`}
                      label="Max Impressions / Session (1–5)"
                      error={fieldErrors[`campaigns.${safeCampIdx}.maxImpressionsPerSession`]}
                    >
                      <DraftNumberInput
                        ariaLabel="Campaign max impressions per session (1 to 5)"
                        value={camp.maxImpressionsPerSession}
                        integer
                        min={1}
                        max={5}
                        disabled={lockFields}
                        onCommit={(maxImpressionsPerSession) => updateCamp({ maxImpressionsPerSession })}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.hideAfterDismissals`}
                      label="Hide After Dismissals (1–10)"
                      error={fieldErrors[`campaigns.${safeCampIdx}.hideAfterDismissals`]}
                    >
                      <DraftNumberInput
                        ariaLabel="Campaign hide after dismissals count (1 to 10)"
                        value={camp.hideAfterDismissals}
                        integer
                        min={1}
                        max={10}
                        disabled={lockFields}
                        onCommit={(hideAfterDismissals) => updateCamp({ hideAfterDismissals })}
                      />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.linkedPackId`} label="Linked Coin Pack ID">
                      <Input value={camp.linkedPackId} maxLength={80} onChange={(e) => updateCamp({ linkedPackId: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.linkedSeriesSlug`} label="Linked Test Series Slug">
                      <Input value={camp.linkedSeriesSlug} maxLength={80} onChange={(e) => updateCamp({ linkedSeriesSlug: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.linkedTournamentSlug`} label="Linked Tournament Slug">
                      <Input value={camp.linkedTournamentSlug} maxLength={80} onChange={(e) => updateCamp({ linkedTournamentSlug: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.linkedBannerId`} label="Linked Banner ID" hint="Optional CMS banner ad ID">
                      <Input value={camp.linkedBannerId} maxLength={80} onChange={(e) => updateCamp({ linkedBannerId: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.couponCode`} label="Promo Coupon Code" hint="Optional promo coupon code">
                      <Input value={camp.couponCode} maxLength={40} onChange={(e) => updateCamp({ couponCode: e.target.value })} />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.variantAWeight`} label="Variant A Weight (0–100)">
                      <DraftNumberInput
                        ariaLabel="Campaign variant A weight (0 to 100)"
                        value={camp.variantAWeight}
                        integer
                        min={0}
                        max={100}
                        disabled={lockFields}
                        onCommit={(variantAWeight) => updateCamp({ variantAWeight })}
                      />
                    </ValidatedField>
                    <ValidatedField fieldPath={`campaigns.${safeCampIdx}.startsAt`} label="Starts At (optional)">
                      <Input
                        type="datetime-local"
                        value={toLocalInput(camp.startsAt)}
                        onChange={(e) => updateCamp({ startsAt: e.target.value ? fromLocalInput(e.target.value) || null : null })}
                      />
                    </ValidatedField>
                    <ValidatedField
                      fieldPath={`campaigns.${safeCampIdx}.endsAt`}
                      label="Ends At (optional)"
                      error={campScheduleError ?? fieldErrors[`campaigns.${safeCampIdx}.endsAt`]}
                    >
                      <Input
                        type="datetime-local"
                        value={toLocalInput(camp.endsAt)}
                        onChange={(e) => updateCamp({ endsAt: e.target.value ? fromLocalInput(e.target.value) || null : null })}
                      />
                    </ValidatedField>
                    <SegmentSelectorFieldset
                      legend="Target Audience Segments (empty = all non-opted-out users)"
                      selected={camp.targetSegments}
                      disabled={lockFields}
                      onToggle={toggleCampaignSegment}
                      className="sm:col-span-2"
                    />
                  </fieldset>
                )}
              </div>
            )}
          </Card>

          <RevenueCampaignsPanel
            revenueCampaigns={draft.revenueCampaigns ?? []}
            revenueOptimization={draft.revenueOptimization}
            messageTemplates={draft.messageTemplates ?? []}
            lockFields={lockFields}
            fieldErrors={fieldErrors}
            focusRequest={focusRequest}
            onChangeCampaigns={(revenueCampaigns) => update({ revenueCampaigns })}
            onChangeOptimization={(revenueOptimization) => update({ revenueOptimization })}
          />
        </div>
      )}

      {tab === 'templates' && (
        <MessageTemplatesPanel
          templates={draft.messageTemplates ?? []}
          lockFields={lockFields}
          fieldErrors={fieldErrors}
          focusRequest={focusRequest}
          onChange={(messageTemplates) => update({ messageTemplates })}
        />
      )}

      {tab === 'experiments' && (
        <div className="space-y-6">
          <ExperimentsPanel
            experiments={draft.experiments ?? []}
            experimentAnalytics={analytics.data?.experiments ?? []}
            lockFields={lockFields}
            fieldErrors={fieldErrors}
            focusRequest={focusRequest}
            onJsonErrorsChange={setExperimentJsonErrors}
            onChange={(experiments) => update({ experiments })}
          />
          <BehaviorRulesPanel
            rules={draft.behaviorRules ?? []}
            messageTemplates={draft.messageTemplates ?? []}
            revenueCampaigns={draft.revenueCampaigns ?? []}
            lockFields={lockFields}
            fieldErrors={fieldErrors}
            focusRequest={focusRequest}
            onChange={(behaviorRules) => update({ behaviorRules })}
          />
        </div>
      )}

      {tab === 'intelligence' && (
        <div className="space-y-6">
          <PsychologyAndCollectivePanel
            psychologyProfiling={draft.psychologyProfiling}
            collectiveLearning={draft.collectiveLearning}
            lockFields={lockFields}
            writable={writable}
            fieldErrors={fieldErrors}
            focusRequest={focusRequest}
            onChangePsychology={(psychologyProfiling) => update({ psychologyProfiling })}
            onChangeCollective={(collectiveLearning) => update({ collectiveLearning })}
          />

          <DecisionSimulator draft={draft} dirty={dirty} />

          <Card
            title="Application Knowledge Base & Feature Registry"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={lockFields}
                  onClick={() => {
                    const id = uniqueId('know.custom', draft.knowledge);
                    update({
                      knowledge: [
                        ...draft.knowledge,
                        {
                          id,
                          feature: 'custom',
                          routes: ['/home'],
                          anchor: '',
                          titleEn: 'New Feature Guide',
                          titleHi: 'नई सुविधा गाइड',
                          summaryEn: 'Clear explanation of this feature.',
                          summaryHi: 'इस सुविधा का स्पष्ट विवरण।',
                          actionRoute: '',
                          actionLabelEn: '',
                          actionLabelHi: '',
                          requiresFlag: 'none',
                          enabled: true,
                        },
                      ],
                    });
                    setSelectedKnowledge(draft.knowledge.length);
                  }}
                >
                  Add knowledge entry
                </Button>
                {knowledgeItem && draft.knowledge.length > 1 && (
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={lockFields}
                    onClick={() => {
                      update({ knowledge: draft.knowledge.filter((_, i) => i !== safeKnowIdx) });
                      setSelectedKnowledge(Math.max(0, safeKnowIdx - 1));
                    }}
                  >
                    Remove entry
                  </Button>
                )}
              </div>
            }
          >
            <RouteDatalist id={knowledgeRouteDatalistId} />
            <div className="mb-4">
              <Select
                aria-label="Select knowledge entry"
                className="max-w-lg"
                value={safeKnowIdx}
                onChange={(e) => setSelectedKnowledge(Number(e.target.value))}
              >
                {draft.knowledge.map((k, i) => (
                  <option key={`${k.id}-${i}`} value={i}>
                    {k.id} · {k.titleEn}
                  </option>
                ))}
              </Select>
            </div>
            {knowledgeItem && (
              <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.id`}
                  label="Knowledge ID"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.id`] ?? fieldErrors.knowledge}
                >
                  <Input
                    value={knowledgeItem.id}
                    maxLength={80}
                    onChange={(e) => updateKnowledge({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.feature`}
                  label="Feature key"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.feature`]}
                >
                  <Input
                    value={knowledgeItem.feature}
                    maxLength={40}
                    onChange={(e) => updateKnowledge({ feature: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.routes`}
                  label="Routes (comma separated)"
                  hint="At least 1 route starting with /"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.routes`]}
                >
                  <CsvInput
                    ariaLabel="Knowledge entry routes (comma separated)"
                    values={knowledgeItem.routes}
                    disabled={lockFields}
                    placeholder="/home, /store"
                    onChange={(routes) => {
                      const clean = sanitizeRoutes(routes);
                      updateKnowledge({ routes: clean.length ? clean : ['/home'] });
                    }}
                  />
                </ValidatedField>
                <AnchorPickerField
                  fieldPath={`knowledge.${safeKnowIdx}.anchor`}
                  label="Anchor target"
                  value={knowledgeItem.anchor}
                  disabled={lockFields}
                  error={fieldErrors[`knowledge.${safeKnowIdx}.anchor`]}
                  onChange={(anchor) => updateKnowledge({ anchor })}
                />
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.titleEn`}
                  label="Title (EN)"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.titleEn`]}
                >
                  <Input value={knowledgeItem.titleEn} onChange={(e) => updateKnowledge({ titleEn: e.target.value })} />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.titleHi`}
                  label="Title (HI)"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.titleHi`]}
                >
                  <Input className="hindi" value={knowledgeItem.titleHi} onChange={(e) => updateKnowledge({ titleHi: e.target.value })} />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.summaryEn`}
                  label="Summary (EN)"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.summaryEn`]}
                >
                  <Textarea rows={3} value={knowledgeItem.summaryEn} onChange={(e) => updateKnowledge({ summaryEn: e.target.value })} />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.summaryHi`}
                  label="Summary (HI)"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.summaryHi`]}
                >
                  <Textarea className="hindi" rows={3} value={knowledgeItem.summaryHi} onChange={(e) => updateKnowledge({ summaryHi: e.target.value })} />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.actionRoute`}
                  label="Action route"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.actionRoute`]}
                >
                  <Input
                    list={knowledgeRouteDatalistId}
                    value={knowledgeItem.actionRoute}
                    onChange={(e) => updateKnowledge({ actionRoute: sanitizeActionRoute(e.target.value) })}
                  />
                </ValidatedField>
                <ValidatedField fieldPath={`knowledge.${safeKnowIdx}.requiresFlag`} label="Requires feature flag">
                  <Select value={knowledgeItem.requiresFlag} onChange={(e) => updateKnowledge({ requiresFlag: e.target.value as PetKnowledgeEntry['requiresFlag'] })}>
                    {PET_FEATURE_FLAGS.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </Select>
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.actionLabelEn`}
                  label="Action label EN"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.actionLabelEn`]}
                >
                  <Input value={knowledgeItem.actionLabelEn} onChange={(e) => updateKnowledge({ actionLabelEn: e.target.value })} />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`knowledge.${safeKnowIdx}.actionLabelHi`}
                  label="Action label HI"
                  error={fieldErrors[`knowledge.${safeKnowIdx}.actionLabelHi`]}
                >
                  <Input className="hindi" value={knowledgeItem.actionLabelHi} onChange={(e) => updateKnowledge({ actionLabelHi: e.target.value })} />
                </ValidatedField>
                <div className="rounded-xl bg-slate-50 px-3 py-1 sm:col-span-2 dark:bg-slate-800/60">
                  <Toggle checked={knowledgeItem.enabled} disabled={lockFields} onChange={(enabled) => updateKnowledge({ enabled })} label="Knowledge entry enabled" />
                </div>
              </fieldset>
            )}
          </Card>
        </div>
      )}

      {tab === 'tutorials' && (
        <Card
          title="Tutorial Builder"
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={lockFields}
                onClick={() => {
                  const id = uniqueId('custom', draft.tutorials);
                  update({
                    tutorials: [
                      ...draft.tutorials,
                      {
                        id,
                        route: '/home',
                        anchor: 'home.overview',
                        en: 'Helpful explanation.',
                        hi: 'उपयोगी जानकारी।',
                        animation: 'Pointing_Left',
                        trigger: 'manual',
                        completion: 'acknowledge',
                        next: '',
                        priority: 1,
                        minXp: 0,
                        audience: 'ALL',
                        enabled: false,
                        version: 1,
                      },
                    ],
                  });
                  setSelectedTutorial(draft.tutorials.length);
                }}
              >
                Add tutorial
              </Button>
              {step && draft.tutorials.length > 1 && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={lockFields}
                  onClick={() => {
                    const removedId = step.id;
                    update({
                      tutorials: draft.tutorials
                        .filter((_, i) => i !== safeTutIdx)
                        .map((t) => (t.next === removedId ? { ...t, next: '' } : t)),
                    });
                    setSelectedTutorial(Math.max(0, safeTutIdx - 1));
                  }}
                >
                  Remove step
                </Button>
              )}
            </div>
          }
        >
          <RouteDatalist id={tutorialRouteDatalistId} />
          <div className="mb-4">
            <Select aria-label="Select tutorial step" className="max-w-lg" value={safeTutIdx} onChange={(e) => setSelectedTutorial(Number(e.target.value))}>
              {draft.tutorials.map((t, i) => (
                <option key={`${t.id}-${i}`} value={i}>
                  {t.id} · {t.route} ({t.trigger}/{t.completion})
                </option>
              ))}
            </Select>
          </div>
          {step && (
            <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
              <ValidatedField
                fieldPath={`tutorials.${safeTutIdx}.id`}
                label="Step ID"
                error={fieldErrors[`tutorials.${safeTutIdx}.id`] ?? fieldErrors.tutorials}
              >
                <Input value={step.id} maxLength={80} onChange={(e) => updateStep({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })} />
              </ValidatedField>
              <ValidatedField
                fieldPath={`tutorials.${safeTutIdx}.route`}
                label="Route"
                error={fieldErrors[`tutorials.${safeTutIdx}.route`]}
              >
                <Input
                  list={tutorialRouteDatalistId}
                  value={step.route}
                  onChange={(e) => updateStep({ route: e.target.value })}
                />
              </ValidatedField>
              <AnchorPickerField
                fieldPath={`tutorials.${safeTutIdx}.anchor`}
                label="Anchor target"
                value={step.anchor}
                disabled={lockFields}
                error={fieldErrors[`tutorials.${safeTutIdx}.anchor`]}
                onChange={(anchor) => updateStep({ anchor })}
              />
              <ValidatedField fieldPath={`tutorials.${safeTutIdx}.next`} label="Next step ID">
                <Select value={step.next} onChange={(e) => updateStep({ next: e.target.value })}>
                  <option value="">(none — end of flow)</option>
                  {draft.tutorials
                    .filter((t) => t.id !== step.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.id} ({t.route})
                      </option>
                    ))}
                </Select>
              </ValidatedField>
              <ValidatedField
                fieldPath={`tutorials.${safeTutIdx}.en`}
                label="Copy EN"
                error={fieldErrors[`tutorials.${safeTutIdx}.en`]}
              >
                <Textarea rows={3} value={step.en} onChange={(e) => updateStep({ en: e.target.value })} />
              </ValidatedField>
              <ValidatedField
                fieldPath={`tutorials.${safeTutIdx}.hi`}
                label="Copy HI"
                error={fieldErrors[`tutorials.${safeTutIdx}.hi`]}
              >
                <Textarea className="hindi" rows={3} value={step.hi} onChange={(e) => updateStep({ hi: e.target.value })} />
              </ValidatedField>
              {(['animation', 'trigger', 'completion', 'audience'] as const).map((key) => (
                <ValidatedField key={key} fieldPath={`tutorials.${safeTutIdx}.${key}`} label={key}>
                  <Select value={step[key]} onChange={(e) => updateStep({ [key]: e.target.value })}>
                    {(key === 'animation' ? PET_ANIMATIONS : key === 'trigger' ? ['visit', 'manual'] : key === 'completion' ? ['acknowledge', 'interact'] : ['ALL', 'SCHOOL', 'EXAM']).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </ValidatedField>
              ))}
              <ValidatedField
                fieldPath={`tutorials.${safeTutIdx}.priority`}
                label="Priority (0–10)"
                error={fieldErrors[`tutorials.${safeTutIdx}.priority`]}
              >
                <DraftNumberInput
                  ariaLabel="Tutorial priority (0 to 10)"
                  value={step.priority}
                  integer
                  min={0}
                  max={10}
                  disabled={lockFields}
                  onCommit={(priority) => updateStep({ priority })}
                />
              </ValidatedField>
              <ValidatedField
                fieldPath={`tutorials.${safeTutIdx}.minXp`}
                label="Minimum XP"
                error={fieldErrors[`tutorials.${safeTutIdx}.minXp`]}
              >
                <DraftNumberInput
                  ariaLabel="Tutorial minimum XP threshold"
                  value={step.minXp}
                  integer
                  min={0}
                  disabled={lockFields}
                  onCommit={(minXp) => updateStep({ minXp })}
                />
              </ValidatedField>
              <ValidatedField
                fieldPath={`tutorials.${safeTutIdx}.version`}
                label="Version (bump to re-show updated step)"
                error={fieldErrors[`tutorials.${safeTutIdx}.version`]}
              >
                <DraftNumberInput
                  ariaLabel="Tutorial version number"
                  value={step.version ?? 1}
                  integer
                  min={1}
                  disabled={lockFields}
                  onCommit={(version) => updateStep({ version: Math.max(1, version) })}
                />
              </ValidatedField>
              <ValidatedField fieldPath={`tutorials.${safeTutIdx}.expiresAt`} label="Expires at (optional)">
                <Input
                  type="datetime-local"
                  value={toLocalInput(step.expiresAt)}
                  onChange={(e) => updateStep({ expiresAt: e.target.value ? fromLocalInput(e.target.value) || undefined : undefined })}
                />
              </ValidatedField>
              <div className="rounded-xl bg-slate-50 px-3 py-1 sm:col-span-2 dark:bg-slate-800/60">
                <Toggle checked={step.enabled} disabled={lockFields} onChange={(enabled) => updateStep({ enabled })} label="Tutorial step enabled" />
              </div>
            </fieldset>
          )}
        </Card>
      )}

      {tab === 'localization' && (
        <div className="space-y-6">
          <div
            role="status"
            className={`rounded-2xl border p-4 text-sm ${
              localizationIssues.length ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            }`}
          >
            <h2 className="font-bold">Bilingual Quality, Reference & Compliance Validator</h2>
            {localizationIssues.length === 0 ? (
              <p className="mt-1">
                All custom strings, tutorials, campaigns, templates, event rules, knowledge entries, segment definitions, and template links passed checks.
              </p>
            ) : (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {localizationIssues.map((issue, idx) => (
                  <li key={`${idx}-${issue}`}>{issue}</li>
                ))}
              </ul>
            )}
          </div>

          <Card title="Bilingual Dialogue Templates (EN / HI)">
            <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
              {(Object.keys(draft.customStrings) as (keyof PetConfig['customStrings'])[]).map((k) => (
                <ValidatedField
                  key={k}
                  fieldPath={`customStrings.${k}`}
                  label={k}
                  error={fieldErrors[`customStrings.${k}`]}
                >
                  <Input
                    className={k.endsWith('Hi') ? 'hindi' : ''}
                    value={draft.customStrings[k]}
                    onChange={(e) => update({ customStrings: { ...draft.customStrings, [k]: e.target.value } })}
                  />
                </ValidatedField>
              ))}
            </fieldset>
          </Card>

          <Card
            title="Micro-event Triggers, Copy & Cooldowns"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {missingDefaultRules.length > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={lockFields}
                    onClick={() => {
                      update({
                        eventRules: [...draft.eventRules, ...structuredClone(missingDefaultRules)],
                      });
                      setNotice(`Added ${missingDefaultRules.length} missing default event rule(s) to draft.`);
                    }}
                  >
                    Add Missing Default Rules ({missingDefaultRules.length})
                  </Button>
                ) : (
                  <Badge tone="green">All default rules present</Badge>
                )}
              </div>
            }
          >
            <div className="mb-4 space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <Field label="Search event rules" className="min-w-[240px] flex-1">
                  <Input
                    value={ruleSearch}
                    onChange={(e) => setRuleSearch(e.target.value)}
                    placeholder="Filter by title, rule ID, or EN/HI copy…"
                  />
                </Field>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Showing {filteredEventRules.length} of {draft.eventRules.length} rules
                </p>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter event rules by category">
                {EVENT_RULE_CATEGORIES.map((cat) => {
                  const active = ruleCategory === cat.id;
                  return (
                    <Button
                      key={cat.id}
                      size="sm"
                      variant={active ? 'primary' : 'secondary'}
                      aria-pressed={active}
                      onClick={() => setRuleCategory(cat.id)}
                    >
                      {cat.label}
                    </Button>
                  );
                })}
              </div>
            </div>

            {filteredEventRules.length === 0 ? (
              <Empty>
                <div className="space-y-3">
                  <p>No micro-event rules match your current search or category filter.</p>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setRuleSearch('');
                      setRuleCategory('all');
                    }}
                  >
                    Clear filters
                  </Button>
                </div>
              </Empty>
            ) : (
              <div className="space-y-3">
                {filteredEventRules.map((rule) => {
                  const ruleIdx = draft.eventRules.findIndex((item) => item.id === rule.id);
                  const ruleTitle = formatEventRuleTitle(rule.id);
                  return (
                    <div key={rule.id} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-6 dark:border-slate-700">
                      <div className="flex flex-col justify-center gap-1 sm:col-span-2">
                        <Toggle
                          checked={rule.enabled}
                          disabled={lockFields}
                          onChange={(enabled) => updateRule(rule.id, { enabled })}
                          label={ruleTitle}
                        />
                        <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{rule.id}</span>
                      </div>
                      <ValidatedField
                        fieldPath={`eventRules.${ruleIdx}.priority`}
                        label="Priority (0–100)"
                        error={fieldErrors[`eventRules.${ruleIdx}.priority`]}
                      >
                        <DraftNumberInput
                          ariaLabel={`${ruleTitle} priority (0 to 100)`}
                          value={rule.priority}
                          integer
                          min={0}
                          max={100}
                          disabled={lockFields}
                          onCommit={(priority) => updateRule(rule.id, { priority })}
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`eventRules.${ruleIdx}.cooldownSeconds`}
                        label="Cooldown (0–86400s)"
                        error={fieldErrors[`eventRules.${ruleIdx}.cooldownSeconds`]}
                      >
                        <DraftNumberInput
                          ariaLabel={`${ruleTitle} cooldown in seconds (0 to 86400)`}
                          value={rule.cooldownSeconds}
                          integer
                          min={0}
                          max={86400}
                          disabled={lockFields}
                          onCommit={(cooldownSeconds) => updateRule(rule.id, { cooldownSeconds })}
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`eventRules.${ruleIdx}.animation`}
                        label="Animation"
                        className="sm:col-span-2"
                      >
                        <Select
                          disabled={lockFields}
                          value={rule.animation}
                          onChange={(e) => updateRule(rule.id, { animation: e.target.value as PetEventRule['animation'] })}
                        >
                          {PET_ANIMATIONS.map((a) => (
                            <option key={a}>{a}</option>
                          ))}
                        </Select>
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`eventRules.${ruleIdx}.en`}
                        label="Optional Copy EN"
                        error={fieldErrors[`eventRules.${ruleIdx}.en`]}
                        className="sm:col-span-3"
                      >
                        <Input disabled={lockFields} value={rule.en} onChange={(e) => updateRule(rule.id, { en: e.target.value })} />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`eventRules.${ruleIdx}.hi`}
                        label="Optional Copy HI"
                        error={fieldErrors[`eventRules.${ruleIdx}.hi`]}
                        className="sm:col-span-3"
                      >
                        <Input className="hindi" disabled={lockFields} value={rule.hi} onChange={(e) => updateRule(rule.id, { hi: e.target.value })} />
                      </ValidatedField>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Window: {analytics.data?.attributionWindowHours ?? 72}h conversion attribution · Config: Published{' '}
              {publishedCompanionEnabled ? 'On' : 'Off'} / Promos {publishedPromotionsEnabled ? 'On' : 'Off'}
            </p>
            <Button size="sm" variant="secondary" disabled={analytics.isFetching} onClick={() => void analytics.refetch()}>
              <RefreshCw aria-hidden="true" className={cx('h-3.5 w-3.5', analytics.isFetching && 'animate-spin')} />
              {analytics.isFetching ? 'Refreshing…' : 'Refresh analytics'}
            </Button>
          </div>
          {analytics.isError && <ErrorBox error={analytics.error} />}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Exposed Users (30d)</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{sum?.activeUsersExposed ?? 0}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">Tut done: {sum?.tutorialCompletionRatePct ?? 0}%</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Opt-Out Users</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{sum?.optOutUsers ?? 0}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">{sum?.optOutRatePct ?? 0}% of prefs</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Shortfalls Detected</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{sum?.shortfallsDetected ?? 0}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">Top-up intent signals</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Asset Load Failures</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{sum?.assetFailures ?? 0}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">Client sprite errors</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Referral Coin Cost (30d)</p>
              <p className="mt-1 text-xl font-bold tabular-nums">{formatRupees(sum?.referralCoinCostPaise ?? 0)}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">Attributed referral payouts</p>
            </Card>
          </div>

          <Card title="Experiment Revenue, Costs & Net Contribution Margin (72h Attribution)">
            {(analytics.data?.experiments ?? []).length === 0 ? (
              <Empty>No experiment attribution data recorded in the last 30 days.</Empty>
            ) : (
              <PetTable
                ariaLabel="Scrollable experiment revenue and net margin attribution table"
                head={['Experiment', 'Exposed', 'Interactions', 'Clicks', 'Dismissals', 'Orders', 'Gross Revenue', 'Refunds + Fees', 'Net Margin']}
              >
                {(analytics.data?.experiments ?? []).map((e) => (
                  <tr key={e.experiment}>
                    <td className="px-4 py-3 font-mono text-xs">{e.experiment}</td>
                    <td className="px-4 py-3">{e.usersExposed}</td>
                    <td className="px-4 py-3">{e.interactions}</td>
                    <td className="px-4 py-3">{e.clicks}</td>
                    <td className="px-4 py-3">{e.dismissals}</td>
                    <td className="px-4 py-3">{e.paidOrdersCount}</td>
                    <td className="px-4 py-3">{formatRupees(e.grossRevenuePaise)}</td>
                    <td className="px-4 py-3">{formatRupees(e.refundedPaise + e.gatewayFeesPaise)}</td>
                    <td className="px-4 py-3 font-bold text-emerald-700 dark:text-emerald-300">{formatRupees(e.netContributionPaise)}</td>
                  </tr>
                ))}
              </PetTable>
            )}
          </Card>

          <Card title="Per-Campaign ROI, Cash Revenue, Coin Spend & Conversion Types">
            {(analytics.data?.campaigns ?? []).length === 0 ? (
              <Empty>No campaign impressions or attributed conversions recorded in the last 30 days.</Empty>
            ) : (
              <PetTable
                ariaLabel="Scrollable campaign ROI, cash revenue, coin spend, and conversions table"
                head={[
                  'Campaign ID',
                  'Impressions',
                  'Clicks',
                  'CTR %',
                  'Dismissals',
                  'Orders',
                  'Cash Revenue',
                  'Coins Spent',
                  'Click Conv.',
                  'View Conv.',
                  'Retention Conv.',
                  'Net Margin',
                ]}
              >
                {(analytics.data?.campaigns ?? []).map((c) => (
                  <tr key={c.campaignId}>
                    <td className="px-4 py-3 font-mono text-xs">{c.campaignId}</td>
                    <td className="px-4 py-3">{c.impressions}</td>
                    <td className="px-4 py-3">{c.clicks}</td>
                    <td className="px-4 py-3">{c.ctrPct}%</td>
                    <td className="px-4 py-3">{c.dismissals}</td>
                    <td className="px-4 py-3">{c.paidOrdersCount}</td>
                    <td className="px-4 py-3 font-semibold">{formatRupees(c.cashRevenuePaise ?? 0)}</td>
                    <td className="px-4 py-3 font-mono">{(c.coinSpendAmount ?? 0).toLocaleString()}</td>
                    <td className="px-4 py-3">{c.clickThroughConversions ?? 0}</td>
                    <td className="px-4 py-3">{c.viewThroughConversions ?? 0}</td>
                    <td className="px-4 py-3">{c.retentionConversions ?? 0}</td>
                    <td className="px-4 py-3 font-bold text-emerald-700 dark:text-emerald-300">{formatRupees(c.netContributionPaise)}</td>
                  </tr>
                ))}
              </PetTable>
            )}
          </Card>

          <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
            <Card title="7-Day Companion Funnel Trend">
              {(analytics.data?.dailyTrend ?? []).length === 0 ? (
                <Empty>No daily companion funnel activity recorded in the last 7 days.</Empty>
              ) : (
                <PetTable
                  ariaLabel="Scrollable 7-day companion funnel trend table"
                  head={['Date', 'Events', 'Prompts', 'Clicks', 'Dismiss', 'Shortfall']}
                >
                  {(analytics.data?.dailyTrend ?? []).map((d) => (
                    <tr key={d.date}>
                      <td className="whitespace-nowrap px-2.5 py-2 font-mono text-xs">{d.date}</td>
                      <td className="px-2.5 py-2">{d.events}</td>
                      <td className="px-2.5 py-2">{d.interactions}</td>
                      <td className="px-2.5 py-2">{d.clicks}</td>
                      <td className="px-2.5 py-2">{d.dismissals}</td>
                      <td className="px-2.5 py-2">{d.shortfalls}</td>
                    </tr>
                  ))}
                </PetTable>
              )}
            </Card>

            <Card title="Silence & Suppression Breakdown (30d)">
              {(analytics.data?.silenceReasons ?? []).length === 0 ? (
                <Empty>No silence or suppression events recorded in the last 30 days.</Empty>
              ) : (
                <PetTable
                  ariaLabel="Scrollable silence and suppression breakdown table"
                  head={['Silence Reason', 'Count']}
                >
                  {(analytics.data?.silenceReasons ?? []).map((s) => (
                    <tr key={s.reason}>
                      <td className="px-3 py-2 font-mono text-xs">{s.reason}</td>
                      <td className="px-3 py-2 font-semibold">{s.count}</td>
                    </tr>
                  ))}
                </PetTable>
              )}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Last 30 Days Telemetry Events">
              {(analytics.data?.events ?? []).length === 0 ? (
                <Empty>No telemetry events recorded in the last 30 days.</Empty>
              ) : (
                <PetTable
                  ariaLabel="Scrollable 30-day telemetry events aggregate table"
                  head={['Event', 'Experiment', 'Count']}
                >
                  {(analytics.data?.events ?? []).map((e) => (
                    <tr key={`${e.event}-${e.experiment}`}>
                      <td className="px-4 py-2 font-mono text-xs">{e.event}</td>
                      <td className="px-4 py-2">{e.experiment}</td>
                      <td className="px-4 py-2">{e._count._all}</td>
                    </tr>
                  ))}
                </PetTable>
              )}
            </Card>

            <Card title="Tutorial Step Completion">
              {(analytics.data?.tutorials ?? []).length === 0 ? (
                <Empty>No tutorial step telemetry recorded in the last 30 days.</Empty>
              ) : (
                <PetTable
                  ariaLabel="Scrollable tutorial step completion table"
                  head={['Tutorial', 'Status', 'Count']}
                >
                  {(analytics.data?.tutorials ?? []).map((t) => (
                    <tr key={`${t.tutorialId}-${t.status}`}>
                      <td className="px-4 py-2 font-mono text-xs">{t.tutorialId}</td>
                      <td className="px-4 py-2">{t.status}</td>
                      <td className="px-4 py-2">{t._count._all}</td>
                    </tr>
                  ))}
                </PetTable>
              )}
            </Card>
          </div>

          <Card
            title="Recent Pet Decision & Telemetry Event Stream (Latest 40)"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="Filter recent telemetry events"
                  className="w-64"
                  value={eventStreamSearch}
                  onChange={(e) => setEventStreamSearch(e.target.value)}
                  placeholder="Filter by event, route, or meta…"
                />
                {eventStreamSearch && (
                  <Button size="sm" variant="ghost" onClick={() => setEventStreamSearch('')}>
                    Clear
                  </Button>
                )}
              </div>
            }
          >
            {filteredRecentEvents.length === 0 ? (
              <Empty>
                {(analytics.data?.recentEvents ?? []).length === 0
                  ? 'No recent companion telemetry events recorded yet.'
                  : 'No recent events match your filter query.'}
              </Empty>
            ) : (
              <PetTable
                ariaLabel="Scrollable recent pet telemetry event stream table"
                head={['When', 'Event', 'Route', 'Experiment', 'Tutorial / Meta']}
              >
                {filteredRecentEvents.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-600 dark:text-slate-300">{fmtDate(r.createdAt)}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.event}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.route}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.experiment}</td>
                    <td className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300">
                      {r.tutorialId ? `${r.tutorialId} · ` : ''}
                      {r.meta ? JSON.stringify(r.meta) : '—'}
                    </td>
                  </tr>
                ))}
              </PetTable>
            )}
          </Card>
        </div>
      )}

      {tab === 'admin' && (
        <div className="space-y-6">
          <Card title="Live Emergency Kill Switches & Draft Controls">
            <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
              Live emergency controls flip <span className="font-mono">pet.published</span> immediately with a mandatory audit reason. Restoring a published version or resetting the draft never overwrites the other unexpectedly.
            </p>
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Live Production Overrides
                </p>
                {renderLiveSafetyButtons()}
              </div>
              <div className="border-t border-slate-100 pt-4 dark:border-slate-700">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Local Draft Workspace
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="secondary"
                    disabled={lockFields}
                    onClick={() => {
                      if (published?.value) {
                        setDraft(deepMergePetConfig(published.value));
                        setFieldErrors({});
                        setNotice('Loaded currently published settings into the Draft editor (not saved yet).');
                      }
                    }}
                  >
                    Load Published into Draft
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={lockFields}
                    onClick={() => setResetModalOpen(true)}
                  >
                    Reset Draft to Safe Defaults
                  </Button>
                </div>
              </div>
            </div>
          </Card>

          <Card title="Published Configuration History">
            <div className="flex flex-wrap gap-2">
              {history.data?.map((v) => (
                <Button key={v.version} size="sm" variant="secondary" disabled={!writable || busy || !loaded} onClick={() => void restore(v.version)}>
                  Restore v{v.version}
                </Button>
              ))}
              {!history.data?.length && <Empty>No published versions recorded yet.</Empty>}
            </div>
          </Card>

          <Card
            title="Admin Client Diagnostics & Telemetry Buffer"
            actions={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(formatDiagnosticsBundle({ page: 'PetStudio' })).catch(() => undefined);
                  setNotice('Copied redacted Admin diagnostic JSON bundle to clipboard.');
                }}
              >
                Copy Debug Bundle
              </Button>
            }
          >
            <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
              Recent requests: {diagSummary.apiCalls} · Errors/conflicts: {diagSummary.errorCount} · p50 {diagSummary.p50Ms}ms / p95 {diagSummary.p95Ms}ms
            </p>
            {diagEntries.length === 0 ? (
              <Empty>No client diagnostic requests captured in this session yet.</Empty>
            ) : (
              <PetTable
                ariaLabel="Scrollable admin client diagnostics telemetry table"
                head={['When', 'Kind', 'Method / Route', 'Status', 'Message']}
              >
                {diagEntries.slice(-20).reverse().map((d) => (
                  <tr key={d.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-600 dark:text-slate-300">{fmtDate(d.ts)}</td>
                    <td className="px-4 py-2">
                      <Badge tone={d.kind === 'api' ? 'green' : d.kind === 'config_conflict' ? 'amber' : 'red'}>{d.kind}</Badge>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{d.path ?? d.action ?? d.route}</td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {d.status ?? '—'} {d.durationMs ? `(${d.durationMs}ms)` : ''}
                    </td>
                    <td className="px-4 py-2 text-xs">{d.message}</td>
                  </tr>
                ))}
              </PetTable>
            )}
          </Card>
        </div>
      )}

      {/* Live Emergency Kill-Switch Confirmation Modal */}
      <Modal
        open={Boolean(killSwitchModal)}
        onClose={() => {
          if (!killSwitchMutation.isPending) setKillSwitchModal(null);
        }}
        title={
          killSwitchModal
            ? killSwitchModal.target === 'companion'
              ? killSwitchModal.nextEnabled
                ? 'Confirm Re-enable Companion Live'
                : 'Confirm Emergency Disable Companion Live'
              : killSwitchModal.nextEnabled
                ? 'Confirm Re-enable Promotions Live'
                : 'Confirm Emergency Disable Promotions Live'
            : 'Confirm Kill Switch'
        }
      >
        {killSwitchModal && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setKillReasonSubmitted(true);
              if (trimmedReason.length < 5) return;
              killSwitchMutation.mutate({
                target: killSwitchModal.target,
                enabled: killSwitchModal.nextEnabled,
                reason: trimmedReason,
              });
            }}
          >
            <p className="text-sm text-slate-700 dark:text-slate-200">
              {killSwitchModal.target === 'companion'
                ? killSwitchModal.nextEnabled
                  ? 'This will immediately set pet.published.enabled = true across live student apps and record an AuditEvent.'
                  : 'This will immediately disable the Twi companion across all live student apps (pet.published.enabled = false) without publishing your draft.'
                : killSwitchModal.nextEnabled
                  ? 'This will immediately set pet.published.promotionsEnabled = true in live production and record an AuditEvent.'
                  : 'This will immediately stop all promotional nudges across live student apps (pet.published.promotionsEnabled = false) without touching your draft.'}
            </p>

            <Field
              label="Audit Reason (minimum 5 characters)"
              hint="Recorded verbatim in AuditEvent for incident review."
              error={killReasonError}
            >
              <Input
                value={killReason}
                maxLength={300}
                placeholder="e.g. Disabling promotional popups during live exam peak"
                onChange={(e) => setKillReason(e.target.value)}
              />
            </Field>

            <ErrorBox error={killSwitchMutation.error} />

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                disabled={killSwitchMutation.isPending}
                onClick={() => setKillSwitchModal(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={killSwitchModal.nextEnabled ? 'primary' : 'danger'}
                disabled={killSwitchMutation.isPending || trimmedReason.length < 5}
              >
                {killSwitchMutation.isPending
                  ? 'Applying Live…'
                  : killSwitchModal.nextEnabled
                    ? 'Confirm Live Re-enable'
                    : 'Confirm Live Disable'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Safe Draft Reset Confirmation Modal */}
      <Modal
        open={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
        title="Reset Draft to Safe Defaults"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200">
            This resets your local Pet Studio draft editor to <span className="font-mono">PET_DEFAULT_CONFIG</span> (promotions disabled, canonical rules &amp; defaults restored). Your live <span className="font-mono">pet.published</span> config remains untouched until you save and publish.
          </p>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setResetModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setDraft(deepMergePetConfig(null));
                setSelectedCampaign(0);
                setSelectedKnowledge(0);
                setSelectedTutorial(0);
                setFieldErrors({});
                setExperimentJsonErrors({});
                setSaveError(null);
                setResetModalOpen(false);
                setNotice('Reset local Studio draft to factory safe defaults (not saved yet).');
              }}
            >
              Reset Local Draft
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
