import type {
  BehaviorRule,
  PetActionId,
  PetCampaignSummary,
  PetCampaignType,
  PetConfig,
  PetContextDto,
  PetFunnelGoal,
  PetSegmentId,
  PetServerRecommendation,
  RevenueCampaign,
} from '@testwise/shared';
import { petCohort, petRouteMatches } from '@testwise/shared';

export const TRAIT_KEYS = [
  'openness',
  'conscientiousness',
  'extraversion',
  'agreeableness',
  'neuroticism',
  'competitiveness',
  'lossAversion',
  'instantGratification',
] as const;

export type TraitKey = (typeof TRAIT_KEYS)[number];

export const CANONICAL_FUNNELS = [
  'topup',
  'series_purchase',
  'coin_duel',
  'quiz_battle',
  'contest',
  'practice',
  'referral',
  'retention',
] as const;

export type CanonicalFunnel = (typeof CANONICAL_FUNNELS)[number];

export const BUSINESS_FUNNELS = [
  'topup',
  'series_purchase',
  'coin_duel',
  'quiz_battle',
  'contest',
  'practice',
  'referral',
] as const satisfies readonly PetFunnelGoal[];

export interface BanditArmEntry {
  pulls: number;
  rewards: number;
  avgReward: number;
  ucb: number;
  impressions: number;
  clicks: number;
  conversions: number;
  dismissals: number;
  revenuePaise: number;
  context: string;
  action: string;
}

export interface SegmentActionEntry {
  impressions: number;
  clicks: number;
  conversions: number;
  dismissals: number;
  revenuePaise: number;
  cvr: number;
}

export interface SegmentStatsEntry {
  samples: number;
  impressions: number;
  clicks: number;
  conversions: number;
  dismissals: number;
  revenuePaise: number;
  ctr: number;
  cvr: number;
  actions: Record<string, SegmentActionEntry>;
}

export interface OptimalTimingWindow {
  hourIst: number;
  label: string;
  conversionRate: number;
  lift: number;
  samples: number;
}

export interface OptimalTimingEntry {
  hours: number[];
  daysOfWeek: number[];
  frequencyPerDay: number;
  bestWindows?: OptimalTimingWindow[];
  peakLift?: number;
}

export interface CollectiveFunnelDriver {
  funnel: string;
  conversions: number;
  clicks: number;
  impressions: number;
  conversionRate: number;
  ratePct: number;
  revenuePaise: number;
  avgDwellMs: number;
  topRoute?: string;
}

export interface CollectiveElementDriver {
  elementId: string;
  route: string;
  elementTag?: string | null;
  label?: string | null;
  funnel: string;
  category: string;
  clicks: number;
  clickCount: number;
  conversions: number;
  conversionRate: number;
  ratePct: number;
  lift: number;
  revenuePaise: number;
}

export interface CollectiveTrainingSummary {
  reason?: string;
  actorId?: string | null;
  usersProfiled: number;
  telemetryEventsProcessed: number;
  dwellRoutesAnalyzed: number;
  elementSignalsAnalyzed: number;
  deliveriesProcessed: number;
  attributionsProcessed: number;
  previousVersion: number;
  topFunnels: CollectiveFunnelDriver[];
  elementConversionDrivers: CollectiveElementDriver[];
}

export interface CollectiveTrainingMeta {
  optimalTiming: Record<string, OptimalTimingEntry>;
  trainingSummary: CollectiveTrainingSummary;
}

export const IMPRESSION_EVENTS = new Set([
  'impression',
  'campaign_impression',
  'ad_suggested',
  'topup_suggested',
  'referral_suggested',
  'contest_suggested',
  'duel_suggested',
  'greeting',
  'daily_reward_hint',
]);

export const CLICK_EVENTS = new Set([
  'click',
  'campaign_clicked',
  'ad_clicked',
  'topup_clicked',
  'referral_clicked',
  'referral_shared',
  'contest_clicked',
  'duel_clicked',
  'recommendation_followed',
  'element_clicked',
  'target_interacted',
]);

export const DISMISS_EVENTS = new Set(['dismiss', 'campaign_dismissed', 'tutorial_dismissed', 'tutorial_skipped']);

export const CONVERSION_EVENTS = new Set([
  'conversion',
  'revenue',
  'campaign_converted',
  'payment_succeeded',
  'tutorial_completed',
  'unfinished_resumed',
  'rewarded_ad_completed',
]);

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

export function zeroTraits(): Record<TraitKey, number> {
  return {
    openness: 0,
    conscientiousness: 0,
    extraversion: 0,
    agreeableness: 0,
    neuroticism: 0,
    competitiveness: 0,
    lossAversion: 0,
    instantGratification: 0,
  };
}

export function inferPersonaFromTraits(traits: Record<TraitKey, number>): string {
  if (traits.competitiveness >= 0.65) return 'competitor';
  if (traits.conscientiousness >= 0.65) return 'scholar';
  if (traits.extraversion >= 0.65) return 'socializer';
  if (traits.lossAversion >= 0.65) return 'cautious_value_seeker';
  if (traits.instantGratification >= 0.65) return 'achiever';
  return 'explorer';
}

export function toIstParts(date: Date | string | number): { hour: number; dayOfWeek: number; isoDay: string } {
  const ms = date instanceof Date ? date.getTime() : typeof date === 'number' ? date : Date.parse(date);
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  const ist = new Date(safeMs + 330 * 60_000);
  return {
    hour: ist.getUTCHours(),
    dayOfWeek: ist.getUTCDay(),
    isoDay: ist.toISOString().slice(0, 10),
  };
}

export function normalizeBaseRoute(route: string | null | undefined): string {
  if (!route) return '/';
  const base = route.split('?')[0]?.split('#')[0]?.trim() || '/';
  return base.length > 1 && base.endsWith('/') ? base.slice(0, -1) : base;
}

export function inferCanonicalFunnel(input: {
  actionId?: string | null;
  sourceId?: string | null;
  sourceKind?: string | null;
  route?: string | null;
  elementId?: string | null;
  funnelName?: string | null;
  conversionKind?: string | null;
  orderKind?: string | null;
  eventName?: string | null;
}): CanonicalFunnel {
  const conv = (input.conversionKind || '').toUpperCase();
  const orderKind = (input.orderKind || '').toUpperCase();
  if (conv === 'ORDER') {
    if (orderKind === 'COIN_TOPUP') return 'topup';
    if (orderKind === 'SERIES_PURCHASE') return 'series_purchase';
    if (orderKind === 'TOURNAMENT_ENTRY') return 'contest';
  }
  if (conv === 'REGISTRATION') return 'contest';
  if (conv === 'DUEL_ENTRY') return 'coin_duel';
  if (conv === 'DUEL') return 'quiz_battle';
  if (conv === 'ATTEMPT') return 'practice';
  if (conv === 'REFERRAL_COMMISSION') return 'referral';

  const funnelHint = (input.funnelName || '').toLowerCase();
  if (funnelHint) {
    if (funnelHint.includes('topup') || funnelHint.includes('coin_pack')) return 'topup';
    if (funnelHint.includes('series') || funnelHint.includes('store') || funnelHint.includes('checkout')) return 'series_purchase';
    if (funnelHint.includes('coin_duel') || funnelHint.includes('coin_battle')) return 'coin_duel';
    if (funnelHint.includes('quiz_battle') || funnelHint.includes('duel')) return 'quiz_battle';
    if (funnelHint.includes('contest') || funnelHint.includes('tournament')) return 'contest';
    if (funnelHint.includes('referral')) return 'referral';
    if (funnelHint.includes('practice') || funnelHint.includes('attempt') || funnelHint.includes('mistake')) return 'practice';
  }

  const combined = `${input.actionId ?? ''} ${input.sourceId ?? ''} ${input.elementId ?? ''} ${input.eventName ?? ''}`.toLowerCase();
  if (
    combined.includes('topup') ||
    combined.includes('shortfall') ||
    combined.includes('home.coins') ||
    combined.includes('wallet.topup')
  ) {
    return 'topup';
  }
  if (
    combined.includes('coin_duel') ||
    combined.includes('open_coin_duels') ||
    combined.includes('coin.offer') ||
    combined.includes('coin.join') ||
    combined.includes('tab.coin')
  ) {
    return 'coin_duel';
  }
  if (
    combined.includes('quiz_battle') ||
    combined.includes('open_quiz_battles') ||
    combined.includes('duel.') ||
    combined.includes('duel_invite') ||
    combined.includes('tab.duels')
  ) {
    return 'quiz_battle';
  }
  if (
    combined.includes('contest') ||
    combined.includes('tournament') ||
    combined.includes('open_event_details') ||
    combined.includes('show_active_events') ||
    combined.includes('arena.list')
  ) {
    return 'contest';
  }
  if (
    combined.includes('referral') ||
    combined.includes('copy_referral') ||
    combined.includes('share_referral')
  ) {
    return 'referral';
  }
  if (
    combined.includes('series') ||
    combined.includes('store.') ||
    combined.includes('bookmark') ||
    combined.includes('coupon') ||
    combined.includes('discount') ||
    combined.includes('show_active_offer') ||
    input.sourceKind === 'series'
  ) {
    return 'series_purchase';
  }
  if (
    combined.includes('practice') ||
    combined.includes('mistake') ||
    combined.includes('analysis') ||
    combined.includes('resume_learning') ||
    combined.includes('unfinished')
  ) {
    return 'practice';
  }

  const route = (input.route || '').toLowerCase();
  if (route.includes('/wallet/topup')) return 'topup';
  if (route.includes('/wallet/referral') || route.startsWith('/join')) return 'referral';
  if (route.startsWith('/store') || route.startsWith('/series')) return 'series_purchase';
  if (route.startsWith('/tournament')) return 'contest';
  if (route.startsWith('/arena')) {
    if (route.includes('tab=coin')) return 'coin_duel';
    if (route.includes('tab=duels')) return 'quiz_battle';
    return 'contest';
  }
  if (route.startsWith('/duels')) return 'quiz_battle';
  if (
    route.startsWith('/exam') ||
    route.startsWith('/mistakes') ||
    route.startsWith('/analysis') ||
    route.startsWith('/result') ||
    route.startsWith('/tests')
  ) {
    return 'practice';
  }
  return 'retention';
}

export interface EmpiricalPsychologyInput {
  now: Date;
  user: {
    xp?: number;
    streakDays?: number;
    duelRating?: number;
    duelWins?: number;
    duelLosses?: number;
    duelDraws?: number;
    duelStreak?: number;
    totalActiveMs?: bigint | number | null;
    createdAt?: Date | string | null;
    lastActiveOn?: Date | string | null;
  } | null;
  userExams: { exam?: { id: string; slug?: string | null; nameEn?: string | null } | null }[];
  routeStats: {
    route: string;
    visitCount?: number | null;
    totalActiveMs?: bigint | number | null;
    maxScrollDepth?: number | null;
    clickCount?: number | null;
    lastVisitedAt?: Date | string | null;
  }[];
  elementStats: {
    route: string;
    elementId: string;
    elementTag?: string | null;
    label?: string | null;
    clickCount?: number | null;
    lastClickedAt?: Date | string | null;
  }[];
  telemetryEvents: {
    eventType: string;
    route: string;
    elementId?: string | null;
    durationMs?: number | null;
    scrollDepth?: number | null;
    meta?: unknown;
    createdAt: Date | string;
  }[];
  attempts: {
    id: string;
    status: string;
    score?: number | null;
    maxScore?: number | null;
    correctCount?: number | null;
    wrongCount?: number | null;
    skippedCount?: number | null;
    accuracy?: number | null;
    timeTakenSec?: number | null;
    startedAt?: Date | string | null;
    submittedAt?: Date | string | null;
    deadlineAt?: Date | string | null;
    test?: { examId?: string | null; exam?: { slug?: string | null } | null } | null;
  }[];
  attemptAnswers: {
    questionId: string;
    isCorrect?: boolean | null;
    timeSpentSec?: number | null;
    changeCount?: number | null;
    question?: {
      subject?: { slug?: string | null; nameEn?: string | null } | null;
      topic?: { slug?: string | null; nameEn?: string | null } | null;
      exam?: { slug?: string | null } | null;
    } | null;
  }[];
  orders: {
    id: string;
    kind: string;
    refId?: string | null;
    status: string;
    provider?: string | null;
    amountPaise?: number | null;
    createdAt: Date | string;
    paidAt?: Date | string | null;
  }[];
  duels: {
    id: string;
    mode?: string | null;
    status?: string | null;
    winner?: string | null;
    playerAId?: string | null;
    playerBId?: string | null;
    createdAt?: Date | string | null;
  }[];
  duelRooms: {
    id: string;
    status: string;
    entryCoins?: number | null;
    updatedAt?: Date | string | null;
  }[];
  registrations: {
    id: string;
    status: string;
    createdAt?: Date | string | null;
    tournament?: { slug?: string | null; entryMode?: string | null } | null;
  }[];
  referralCount: number;
  referralCommissions: { id: string; coinsAwarded?: number | null; createdAt?: Date | string | null }[];
  seriesViews: {
    seriesId: string;
    viewedAt?: Date | string | null;
    series?: { slug?: string | null; exam?: { slug?: string | null } | null } | null;
  }[];
  deliveries: {
    id: string;
    sourceId: string;
    actionId?: string | null;
    route: string;
    shownAt: Date | string;
    clickedAt?: Date | string | null;
    dismissedAt?: Date | string | null;
    ignoredAt?: Date | string | null;
  }[];
  petEvents: { event: string; route: string; createdAt?: Date | string | null }[];
  existingState?: {
    topicInterests?: unknown;
    abandonedFlows?: unknown;
  } | null;
}

export interface EmpiricalPsychologyResult {
  traits: Record<TraitKey, number>;
  segment: string;
  persona: string;
  confidence: number;
  sampleCount: number;
  features: Record<string, unknown>;
  topicInterests: Record<string, number>;
  abandonedFlows: Record<string, { count: number; lastRoute: string; lastAt: string }>;
}

function sanitizeJsonNumberMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeAbandonedFlowsMap(
  raw: unknown,
): Record<string, { count: number; lastRoute: string; lastAt: string }> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, { count: number; lastRoute: string; lastAt: string }> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const obj = v as { count?: unknown; lastRoute?: unknown; lastAt?: unknown };
      if (typeof obj.count === 'number' && obj.count > 0 && typeof obj.lastRoute === 'string') {
        out[k] = {
          count: Math.floor(obj.count),
          lastRoute: obj.lastRoute,
          lastAt: typeof obj.lastAt === 'string' ? obj.lastAt : new Date().toISOString(),
        };
      }
    }
  }
  return out;
}

/**
 * Computes empirical Big-Five + behavioral traits, funnel propensities, topic interests,
 * and abandoned flow signals from real server telemetry and domain activity tables.
 */
export function computeEmpiricalPsychology(input: EmpiricalPsychologyInput): EmpiricalPsychologyResult {
  const nowMs = input.now.getTime();
  const routeDwellMs: Record<string, number> = {};
  let totalRouteMs = 0;
  let totalRouteVisits = 0;
  let storeDwellMs = 0;
  let seriesDwellMs = 0;
  let topupDwellMs = 0;
  let walletDwellMs = 0;
  let arenaDwellMs = 0;
  let analysisDwellMs = 0;
  let mistakesDwellMs = 0;
  let referralDwellMs = 0;

  for (const rs of input.routeStats) {
    const base = normalizeBaseRoute(rs.route);
    const ms = Math.max(0, Number(rs.totalActiveMs ?? 0));
    const visits = Math.max(0, Number(rs.visitCount ?? 0));
    routeDwellMs[base] = (routeDwellMs[base] ?? 0) + ms;
    totalRouteMs += ms;
    totalRouteVisits += visits;

    if (base === '/store') storeDwellMs += ms;
    else if (base.startsWith('/series')) seriesDwellMs += ms;
    else if (base === '/wallet/topup') topupDwellMs += ms;
    else if (base.startsWith('/wallet/referral')) referralDwellMs += ms;
    else if (base.startsWith('/wallet')) walletDwellMs += ms;
    else if (base === '/arena' || base.startsWith('/tournament') || base.startsWith('/duels')) arenaDwellMs += ms;
    else if (base === '/analysis' || base.startsWith('/result')) analysisDwellMs += ms;
    else if (base === '/mistakes') mistakesDwellMs += ms;
  }

  // Fallback dwell aggregation from page_dwell telemetry when routeStats are not yet materialized
  if (input.routeStats.length === 0) {
    for (const ev of input.telemetryEvents) {
      if (ev.eventType === 'page_dwell' || ev.eventType === 'route_change') {
        const base = normalizeBaseRoute(ev.route);
        const metaObj = (ev.meta && typeof ev.meta === 'object' ? ev.meta : {}) as Record<string, unknown>;
        const ms = Math.max(0, Number(metaObj.activeMs ?? ev.durationMs ?? 0));
        routeDwellMs[base] = (routeDwellMs[base] ?? 0) + ms;
        totalRouteMs += ms;
        totalRouteVisits += 1;
        if (base === '/store') storeDwellMs += ms;
        else if (base.startsWith('/series')) seriesDwellMs += ms;
        else if (base === '/wallet/topup') topupDwellMs += ms;
        else if (base.startsWith('/wallet/referral')) referralDwellMs += ms;
        else if (base.startsWith('/wallet')) walletDwellMs += ms;
        else if (base === '/arena' || base.startsWith('/tournament') || base.startsWith('/duels')) arenaDwellMs += ms;
        else if (base === '/analysis' || base.startsWith('/result')) analysisDwellMs += ms;
        else if (base === '/mistakes') mistakesDwellMs += ms;
      }
    }
  }

  let filterClicks = 0;
  let bookmarkClicks = 0;
  let couponClicks = 0;
  let duelClicks = 0;
  let coinBattleClicks = 0;
  let topupClicks = 0;
  let referralClicks = 0;
  let contestClicks = 0;

  const classifyElementClick = (elementId: string, route: string, weight: number) => {
    const el = elementId.toLowerCase();
    const rt = route.toLowerCase();
    if (el.includes('filter') || el.includes('search') || el.includes('sort')) filterClicks += weight;
    if (el.includes('bookmark') || el.includes('saved')) bookmarkClicks += weight;
    if (el.includes('coupon') || el.includes('discount') || el.includes('offer') || el.includes('store.events')) {
      couponClicks += weight;
    }
    if (el.includes('coin.') || el.includes('coin_duel') || el.includes('tab.coin')) coinBattleClicks += weight;
    else if (el.includes('duel.') || el.includes('quiz_battle') || el.includes('tab.duels')) duelClicks += weight;
    if (el.includes('topup') || el.includes('home.coins') || rt.includes('/wallet/topup')) topupClicks += weight;
    if (el.includes('referral') || rt.includes('/wallet/referral')) referralClicks += weight;
    if (el.includes('contest') || el.includes('tournament') || el.includes('arena.list')) contestClicks += weight;
  };

  for (const es of input.elementStats) {
    classifyElementClick(es.elementId, es.route, Math.max(1, Number(es.clickCount ?? 1)));
  }

  let searches = 0;
  let filters = 0;
  let funnelSteps = 0;
  let checkoutOpens = 0;
  let checkoutCancels = 0;
  let rapidBounces = 0;

  const istHourCounts = new Map<number, number>();
  const bumpHour = (ts: Date | string | null | undefined) => {
    if (!ts) return;
    const { hour } = toIstParts(ts);
    istHourCounts.set(hour, (istHourCounts.get(hour) ?? 0) + 1);
  };

  const topicInterests = sanitizeJsonNumberMap(input.existingState?.topicInterests);
  const bumpTopic = (slug: string | null | undefined, inc: number) => {
    const clean = slug?.trim().toLowerCase().slice(0, 80);
    if (!clean) return;
    topicInterests[clean] = Math.round(((topicInterests[clean] ?? 0) + inc) * 100) / 100;
  };

  const abandonedFlows = sanitizeAbandonedFlowsMap(input.existingState?.abandonedFlows);
  const bumpAbandoned = (flow: string, route: string, at: string) => {
    const cleanFlow = flow.trim().slice(0, 80);
    if (!cleanFlow) return;
    const prev = abandonedFlows[cleanFlow];
    abandonedFlows[cleanFlow] = {
      count: (prev?.count ?? 0) + 1,
      lastRoute: route,
      lastAt: at,
    };
  };

  for (const ue of input.userExams) {
    bumpTopic(ue.exam?.slug, 3);
  }
  for (const sv of input.seriesViews) {
    bumpTopic(sv.series?.exam?.slug, 1.5);
  }

  for (const ev of input.telemetryEvents) {
    bumpHour(ev.createdAt);
    const meta = (ev.meta && typeof ev.meta === 'object' ? ev.meta : {}) as Record<string, unknown>;
    if (ev.eventType === 'search') {
      searches += 1;
      if (typeof meta.searchQuery === 'string') bumpTopic(meta.searchQuery, 0.5);
    } else if (ev.eventType === 'filter') {
      filters += 1;
    } else if (ev.eventType === 'click' && input.elementStats.length === 0 && ev.elementId) {
      classifyElementClick(ev.elementId, ev.route, 1);
    }
    if (typeof meta.topic === 'string') bumpTopic(meta.topic, 1);

    if ((ev.eventType === 'page_dwell' || ev.eventType === 'route_change') && (ev.durationMs ?? 0) > 0 && (ev.durationMs ?? 0) < 3000) {
      rapidBounces += 1;
    }

    if (ev.eventType === 'funnel_step' || ev.eventType === 'purchase_intent') {
      funnelSteps += 1;
      const step = String(meta.funnelStep ?? '').toLowerCase();
      const flow = String(meta.funnelName ?? normalizeBaseRoute(ev.route));
      if (step.includes('open') || step.includes('start') || step.includes('checkout') || step.includes('view')) {
        checkoutOpens += 1;
      }
      if (step.includes('cancel') || step.includes('abandon') || step.includes('close') || step.includes('fail')) {
        checkoutCancels += 1;
        bumpAbandoned(flow, normalizeBaseRoute(ev.route), new Date(ev.createdAt).toISOString());
      }
    }
  }

  let testsCompleted = 0;
  let unfinishedAttempts = 0;
  let totalScoreAcc = 0;
  let scoredCount = 0;
  for (const att of input.attempts) {
    bumpHour(att.startedAt ?? att.submittedAt);
    bumpTopic(att.test?.exam?.slug, 1.5);
    if (att.status === 'SUBMITTED' || att.status === 'AUTO_SUBMITTED') {
      testsCompleted += 1;
      if (typeof att.accuracy === 'number') {
        totalScoreAcc += att.accuracy > 1 ? att.accuracy / 100 : att.accuracy;
        scoredCount += 1;
      } else if ((att.maxScore ?? 0) > 0) {
        totalScoreAcc += Math.max(0, Math.min(1, (att.score ?? 0) / (att.maxScore ?? 1)));
        scoredCount += 1;
      }
    } else if (att.status === 'IN_PROGRESS') {
      if (!att.deadlineAt || new Date(att.deadlineAt).getTime() > nowMs) {
        unfinishedAttempts += 1;
        bumpAbandoned('practice', '/tests', new Date(att.startedAt ?? input.now).toISOString());
      }
    }
  }

  let totalAnswerTimeSec = 0;
  let totalChanges = 0;
  let answeredCorrect = 0;
  let answeredCount = 0;
  for (const ans of input.attemptAnswers) {
    answeredCount += 1;
    totalAnswerTimeSec += Math.max(0, Number(ans.timeSpentSec ?? 0));
    totalChanges += Math.max(0, Number(ans.changeCount ?? 0));
    if (ans.isCorrect === true) answeredCorrect += 1;
    bumpTopic(ans.question?.subject?.slug, ans.isCorrect === false ? 1.5 : 0.75);
    bumpTopic(ans.question?.topic?.slug, ans.isCorrect === false ? 1.5 : 0.5);
    bumpTopic(ans.question?.exam?.slug, 0.5);
  }
  const avgTimePerQuestionSec = answeredCount > 0 ? Math.round((totalAnswerTimeSec / answeredCount) * 10) / 10 : 0;
  const answerChangeRate = answeredCount > 0 ? Math.round((totalChanges / answeredCount) * 100) / 100 : 0;
  const avgAccuracy =
    scoredCount > 0
      ? totalScoreAcc / scoredCount
      : answeredCount > 0
        ? answeredCorrect / answeredCount
        : 0;

  let paidOrdersCount = 0;
  let topupOrdersCount = 0;
  let seriesOrdersCount = 0;
  let refundedOrdersCount = 0;
  let failedOrdersCount = 0;
  for (const ord of input.orders) {
    bumpHour(ord.paidAt ?? ord.createdAt);
    if (ord.status === 'PAID') {
      paidOrdersCount += 1;
      if (ord.kind === 'COIN_TOPUP') topupOrdersCount += 1;
      else if (ord.kind === 'SERIES_PURCHASE') seriesOrdersCount += 1;
    } else if (ord.status === 'REFUNDED' || ord.status === 'REFUND_PENDING') {
      refundedOrdersCount += 1;
    } else if (ord.status === 'FAILED' || ord.status === 'CREATED') {
      failedOrdersCount += 1;
      const ordFunnel = inferCanonicalFunnel({ orderKind: ord.kind, conversionKind: 'ORDER' });
      const route = ordFunnel === 'topup' ? '/wallet/topup' : ordFunnel === 'series_purchase' ? '/store' : '/arena';
      bumpAbandoned(ordFunnel, route, new Date(ord.createdAt).toISOString());
    }
  }

  const confirmedRegistrations = input.registrations.filter((r) => r.status === 'CONFIRMED').length;
  const pendingRegistrations = input.registrations.filter((r) => r.status === 'PENDING_PAYMENT').length;
  if (pendingRegistrations > 0) {
    bumpAbandoned('contest', '/arena', input.now.toISOString());
  }

  const waitingDuelRooms = input.duelRooms.filter((r) => r.status === 'WAITING').length;
  if (waitingDuelRooms > 0) {
    bumpAbandoned('coin_duel', '/arena?tab=coin', input.now.toISOString());
  }

  const deliveriesShown = input.deliveries.length;
  const deliveriesClicked = input.deliveries.filter((d) => Boolean(d.clickedAt)).length;
  const deliveriesDismissed = input.deliveries.filter((d) => Boolean(d.dismissedAt)).length;
  for (const d of input.deliveries) {
    if (d.clickedAt) bumpHour(d.clickedAt);
  }

  const eventClickCount = input.petEvents.filter((e) => CLICK_EVENTS.has(e.event)).length;
  const eventDismissCount = input.petEvents.filter((e) => DISMISS_EVENTS.has(e.event)).length;

  const user = input.user;
  const streakDays = user?.streakDays ?? 0;
  const duelWins = user?.duelWins ?? 0;
  const duelLosses = user?.duelLosses ?? 0;
  const duelDraws = user?.duelDraws ?? 0;
  const totalDuels = Math.max(input.duels.length, duelWins + duelLosses + duelDraws);
  const paidDuelRoomsCount = input.duelRooms.length;
  const duelRating = user?.duelRating ?? 1200;
  const daysSinceActive = user?.lastActiveOn
    ? Math.max(0, Math.floor((nowMs - new Date(user.lastActiveOn).getTime()) / 86_400_000))
    : 0;
  const accountAgeDays = user?.createdAt
    ? Math.max(0, Math.floor((nowMs - new Date(user.createdAt).getTime()) / 86_400_000))
    : 0;

  const totalClickCount = deliveriesClicked + eventClickCount;
  const totalDismissCount = deliveriesDismissed + eventDismissCount;
  const distinctRoutesCount = new Set([
    ...Object.keys(routeDwellMs),
    ...input.petEvents.map((e) => normalizeBaseRoute(e.route)),
  ]).size;
  const totalActiveMs = Math.max(totalRouteMs, Number(user?.totalActiveMs ?? 0));
  const avgDwellSec = totalRouteVisits > 0 ? Math.round((totalRouteMs / 1000 / totalRouteVisits) * 10) / 10 : 0;

  // Empirical traits (Big Five + Behavioral Economics)
  const traits: Record<TraitKey, number> = {
    openness: clampUnit(
      0.34 +
        Math.min(0.25, distinctRoutesCount * 0.04) +
        Math.min(0.2, (searches + filters + filterClicks) * 0.03) +
        Math.min(0.15, input.seriesViews.length * 0.04) +
        (testsCompleted >= 2 ? 0.08 : 0),
    ),
    conscientiousness: clampUnit(
      0.3 +
        Math.min(0.25, streakDays * 0.04) +
        Math.min(0.15, testsCompleted * 0.03) +
        Math.min(0.18, ((analysisDwellMs + mistakesDwellMs) / 120_000) * 0.12) +
        (avgTimePerQuestionSec >= 20 ? 0.08 : 0) -
        Math.min(0.12, unfinishedAttempts * 0.06),
    ),
    extraversion: clampUnit(
      0.28 +
        Math.min(0.25, (totalDuels + paidDuelRoomsCount) * 0.04) +
        Math.min(0.22, (input.referralCount + input.referralCommissions.length) * 0.08) +
        Math.min(0.15, (referralClicks + duelClicks) * 0.03) +
        Math.min(0.1, confirmedRegistrations * 0.05),
    ),
    agreeableness: clampUnit(
      0.38 +
        Math.min(0.2, input.referralCount * 0.06) +
        (totalClickCount > totalDismissCount ? 0.16 : 0) +
        (deliveriesShown > 0 && deliveriesDismissed === 0 ? 0.08 : 0) -
        Math.min(0.18, totalDismissCount * 0.04),
    ),
    neuroticism: clampUnit(
      0.2 +
        Math.min(0.22, totalDismissCount * 0.05) +
        Math.min(0.18, answerChangeRate * 0.25) +
        Math.min(0.18, (checkoutCancels + failedOrdersCount + refundedOrdersCount) * 0.07) +
        Math.min(0.12, rapidBounces * 0.04) +
        (daysSinceActive > 3 ? 0.1 : 0),
    ),
    competitiveness: clampUnit(
      0.3 +
        Math.min(0.22, duelWins * 0.05) +
        (duelRating > 1250 ? 0.14 : 0) +
        Math.min(0.18, (duelClicks + coinBattleClicks + contestClicks) * 0.04) +
        Math.min(0.12, (arenaDwellMs / 120_000) * 0.1) +
        Math.min(0.1, confirmedRegistrations * 0.05),
    ),
    lossAversion: clampUnit(
      0.38 +
        Math.min(0.18, refundedOrdersCount * 0.1) +
        Math.min(0.18, (couponClicks + bookmarkClicks) * 0.04) +
        Math.min(0.15, (checkoutCancels + failedOrdersCount) * 0.06) +
        (paidOrdersCount === 0 && (testsCompleted >= 2 || input.seriesViews.length > 0) ? 0.14 : paidOrdersCount > 0 ? -0.08 : 0),
    ),
    instantGratification: clampUnit(
      0.38 +
        Math.min(0.2, (coinBattleClicks + paidDuelRoomsCount) * 0.06) +
        Math.min(0.18, topupClicks * 0.05 + (topupDwellMs / 60_000) * 0.08) +
        ((user?.duelStreak ?? 0) > 0 ? 0.12 : 0) +
        (streakDays >= 1 ? 0.08 : 0) +
        (avgTimePerQuestionSec > 0 && avgTimePerQuestionSec < 25 ? 0.08 : 0) +
        Math.min(0.08, rapidBounces * 0.03),
    ),
  };

  // Funnel propensities (0..1)
  const funnelPropensities: Record<CanonicalFunnel, number> = {
    topup: clampUnit(
      0.15 +
        Math.min(0.3, topupDwellMs / 90_000) +
        Math.min(0.25, topupClicks * 0.08) +
        Math.min(0.2, topupOrdersCount * 0.15) +
        (abandonedFlows.topup ? 0.18 : 0) +
        traits.instantGratification * 0.12,
    ),
    series_purchase: clampUnit(
      0.18 +
        Math.min(0.28, (storeDwellMs + seriesDwellMs) / 120_000) +
        Math.min(0.2, (bookmarkClicks + couponClicks + input.seriesViews.length) * 0.05) +
        Math.min(0.15, seriesOrdersCount * 0.12) +
        (abandonedFlows.series_purchase ? 0.14 : 0) +
        traits.conscientiousness * 0.12,
    ),
    coin_duel: clampUnit(
      0.14 +
        Math.min(0.28, coinBattleClicks * 0.08 + paidDuelRoomsCount * 0.1) +
        Math.min(0.2, arenaDwellMs / 120_000) +
        traits.competitiveness * 0.22 +
        traits.instantGratification * 0.14,
    ),
    quiz_battle: clampUnit(
      0.22 +
        Math.min(0.25, duelClicks * 0.07 + totalDuels * 0.05) +
        Math.min(0.15, arenaDwellMs / 120_000) +
        traits.competitiveness * 0.25 +
        traits.extraversion * 0.12,
    ),
    contest: clampUnit(
      0.2 +
        Math.min(0.25, contestClicks * 0.07 + confirmedRegistrations * 0.12) +
        Math.min(0.2, arenaDwellMs / 120_000) +
        traits.competitiveness * 0.2 +
        traits.conscientiousness * 0.1,
    ),
    practice: clampUnit(
      0.32 +
        Math.min(0.25, (analysisDwellMs + mistakesDwellMs) / 120_000) +
        Math.min(0.18, testsCompleted * 0.04 + unfinishedAttempts * 0.12) +
        traits.conscientiousness * 0.2 +
        (avgAccuracy < 0.75 && testsCompleted > 0 ? 0.12 : 0),
    ),
    referral: clampUnit(
      0.16 +
        Math.min(0.25, (referralClicks + input.referralCount + input.referralCommissions.length) * 0.08) +
        Math.min(0.2, referralDwellMs / 60_000) +
        traits.extraversion * 0.2 +
        traits.agreeableness * 0.15,
    ),
    retention: clampUnit(
      0.25 +
        (daysSinceActive >= 2 ? 0.25 : 0) +
        (streakDays > 0 ? 0.15 : 0) +
        Math.min(0.2, walletDwellMs / 90_000),
    ),
  };

  const preferredRoutes = Object.entries(routeDwellMs)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 6)
    .map(([r]) => r);

  const preferredIstHour =
    istHourCounts.size > 0
      ? [...istHourCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
      : null;

  const segment =
    paidOrdersCount >= 2
      ? 'existing_customer'
      : paidOrdersCount === 1
        ? 'first_time_customer'
        : daysSinceActive >= 4
          ? 'inactive'
          : topupDwellMs >= 15_000 || topupClicks >= 2
            ? 'topup_explorer'
            : seriesDwellMs >= 20_000 || bookmarkClicks >= 1 || input.seriesViews.length >= 2
              ? 'premium_interested'
              : testsCompleted >= 2
                ? 'active_free_learner'
                : accountAgeDays <= 3
                  ? 'newly_registered'
                  : 'general';

  const persona = inferPersonaFromTraits(traits);
  const sampleCount =
    input.routeStats.length +
    input.elementStats.length +
    input.telemetryEvents.length +
    input.attempts.length +
    input.orders.length +
    input.duels.length +
    input.duelRooms.length +
    input.registrations.length +
    input.seriesViews.length +
    input.deliveries.length +
    input.petEvents.length;

  const confidence = clampUnit(0.15 + Math.min(0.83, Math.log1p(sampleCount) * 0.16));

  const cappedTopicInterests = Object.fromEntries(
    Object.entries(topicInterests)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 30),
  );

  const features: Record<string, unknown> = {
    preferredRoutes,
    routeDwellMs,
    avgDwellSec,
    totalActiveMs,
    preferredIstHour,
    funnelPropensities,
    elementSignals: {
      filterClicks,
      bookmarkClicks,
      couponClicks,
      duelClicks,
      coinBattleClicks,
      topupClicks,
      referralClicks,
      contestClicks,
    },
    telemetryCounts: {
      searches,
      filters,
      funnelSteps,
      checkoutOpens,
      checkoutCancels,
      rapidBounces,
    },
    behavioralCounts: {
      testsCompleted,
      unfinishedAttempts,
      avgAccuracy: Math.round(avgAccuracy * 1000) / 1000,
      avgTimePerQuestionSec,
      answerChangeRate,
      paidOrdersCount,
      topupOrdersCount,
      seriesOrdersCount,
      refundedOrdersCount,
      failedOrdersCount,
      freeDuelsCount: totalDuels,
      paidDuelRoomsCount,
      confirmedRegistrations,
      referralCount: input.referralCount,
      referralCommissionsCount: input.referralCommissions.length,
      seriesViewsCount: input.seriesViews.length,
      deliveriesShown,
      deliveriesClicked,
      deliveriesDismissed,
    },
    hydratedAt: input.now.toISOString(),
  };

  return {
    traits,
    segment,
    persona,
    confidence,
    sampleCount,
    features,
    topicInterests: cappedTopicInterests,
    abandonedFlows,
  };
}

export function ensureArmEntry(
  arms: Record<string, BanditArmEntry>,
  armKey: string,
  context: string,
  action: string,
): BanditArmEntry {
  if (!arms[armKey]) {
    arms[armKey] = {
      pulls: 0,
      rewards: 0,
      avgReward: 0,
      ucb: 1,
      impressions: 0,
      clicks: 0,
      conversions: 0,
      dismissals: 0,
      revenuePaise: 0,
      context,
      action,
    };
  }
  return arms[armKey];
}

export function ensureSegmentEntry(
  segmentStats: Record<string, SegmentStatsEntry>,
  seg: string,
  objective: string,
): { segEntry: SegmentStatsEntry; actionEntry: SegmentActionEntry } {
  if (!segmentStats[seg]) {
    segmentStats[seg] = {
      samples: 0,
      impressions: 0,
      clicks: 0,
      conversions: 0,
      dismissals: 0,
      revenuePaise: 0,
      ctr: 0,
      cvr: 0,
      actions: {},
    };
  }
  const segEntry = segmentStats[seg];
  if (!segEntry.actions[objective]) {
    segEntry.actions[objective] = {
      impressions: 0,
      clicks: 0,
      conversions: 0,
      dismissals: 0,
      revenuePaise: 0,
      cvr: 0,
    };
  }
  return { segEntry, actionEntry: segEntry.actions[objective] };
}

function applyArmMetrics(
  arm: BanditArmEntry,
  flags: { isImp: boolean; isClk: boolean; isDis: boolean; isConv: boolean; revenuePaise: number; reward?: number; countAsPull: boolean },
) {
  if (flags.isImp) arm.impressions += 1;
  if (flags.isClk) arm.clicks += 1;
  if (flags.isDis) arm.dismissals += 1;
  if (flags.isConv) arm.conversions += 1;
  if (flags.revenuePaise > 0) arm.revenuePaise += flags.revenuePaise;
  if (flags.reward !== undefined) {
    arm.pulls += 1;
    arm.rewards += flags.reward;
  } else if (flags.countAsPull && (flags.isClk || flags.isConv || flags.isDis)) {
    arm.pulls += 1;
    arm.rewards += flags.isConv ? 1 : flags.isClk ? 0.3 : -0.3;
  }
}

export function recomputeUcb(arms: Record<string, BanditArmEntry>): void {
  const totalPulls = Object.values(arms).reduce((sum, a) => sum + Math.max(0, a.pulls), 0);
  for (const arm of Object.values(arms)) {
    arm.rewards = Math.round(arm.rewards * 10000) / 10000;
    arm.avgReward = arm.pulls > 0 ? Math.round((arm.rewards / arm.pulls) * 10000) / 10000 : 0;
    arm.ucb =
      arm.pulls > 0
        ? Math.round((arm.avgReward + Math.sqrt((2 * Math.log(totalPulls + 1)) / arm.pulls)) * 10000) / 10000
        : 1;
  }
}

export interface CollectiveTrainingInput {
  now: Date;
  previousVersion: number;
  usersProfiled: number;
  reason: string;
  actorId?: string | null;
  userSegment: Map<string, string>;
  deliveries: {
    id: string;
    userId: string;
    sourceKind: string;
    sourceId: string;
    variantId?: string | null;
    actionId?: string | null;
    route: string;
    shownAt: Date;
    clickedAt?: Date | null;
    dismissedAt?: Date | null;
  }[];
  attributions: {
    id: string;
    userId: string;
    deliveryId?: string | null;
    sourceKind: string;
    sourceId: string;
    variantId?: string | null;
    conversionKind: string;
    refId: string;
    grossPaise: number;
    cashPaise: number;
    coinAmount: number;
    refundedPaise: number;
    gatewayFeePaise: number;
    attributionType: string;
    attributedAt: Date;
  }[];
  petEvents: {
    userId: string;
    event: string;
    route: string;
    experiment: string;
    campaignId?: string | null;
    variantId?: string | null;
    meta: Record<string, unknown> | null;
    createdAt: Date;
  }[];
  routeStats: {
    userId: string;
    route: string;
    visitCount: number;
    totalActiveMs: bigint | number;
    clickCount: number;
  }[];
  elementStats: {
    userId: string;
    route: string;
    elementId: string;
    elementTag?: string | null;
    label?: string | null;
    clickCount: number;
    lastClickedAt: Date;
  }[];
  telemetryEvents: {
    userId: string | null;
    eventType: string;
    route: string;
    elementId?: string | null;
    elementTag?: string | null;
    elementText?: string | null;
    durationMs?: number | null;
    meta?: unknown;
    createdAt: Date;
  }[];
  orders: {
    id: string;
    userId: string;
    kind: string;
    status: string;
    provider?: string | null;
    amountPaise: number;
    paidAt?: Date | null;
    createdAt: Date;
    refunds?: { amountPaise: number }[];
  }[];
  duelRooms: {
    id: string;
    playerAId: string | null;
    playerBId: string | null;
    entryCoins: number;
    matchedAt?: Date | null;
    updatedAt: Date;
  }[];
  duels: {
    id: string;
    playerAId: string;
    playerBId: string | null;
    createdAt: Date;
  }[];
  registrations: {
    id: string;
    userId: string;
    createdAt: Date;
  }[];
  attempts: {
    id: string;
    userId: string;
    submittedAt?: Date | null;
    startedAt: Date;
  }[];
  commissions: {
    id: string;
    userId: string;
    coinsAwarded: number;
    createdAt: Date;
  }[];
  gatewayFeePercent: number;
}

/**
 * Trains normalized bandit arms (action-level & canonical funnel-level), segment response rates,
 * IST optimal conversion timing windows, and telemetry element conversion drivers.
 */
export function trainCollectiveArtifacts(input: CollectiveTrainingInput): {
  arms: Record<string, BanditArmEntry>;
  segmentStats: Record<string, SegmentStatsEntry>;
  optimalTiming: Record<string, OptimalTimingEntry>;
  trainingSummary: CollectiveTrainingSummary;
  sampleCount: number;
} {
  const arms: Record<string, BanditArmEntry> = {};
  const segmentStats: Record<string, SegmentStatsEntry> = {};
  const orderMap = new Map(input.orders.map((o) => [o.id, o]));
  const deliveryMap = new Map(input.deliveries.map((d) => [d.id, d]));

  interface TimingCell {
    impressions: number;
    clicks: number;
    conversions: number;
    revenuePaise: number;
    dwellMs: number;
  }
  const hourBuckets = new Map<CanonicalFunnel, Map<number, TimingCell>>();
  const dayBuckets = new Map<CanonicalFunnel, Map<number, TimingCell>>();
  const funnelTotals = new Map<
    CanonicalFunnel,
    { impressions: number; clicks: number; conversions: number; revenuePaise: number; dwellMs: number; dwellCount: number; routes: Map<string, number> }
  >();

  const getTimingCell = (map: Map<CanonicalFunnel, Map<number, TimingCell>>, funnel: CanonicalFunnel, key: number) => {
    let fMap = map.get(funnel);
    if (!fMap) {
      fMap = new Map<number, TimingCell>();
      map.set(funnel, fMap);
    }
    let cell = fMap.get(key);
    if (!cell) {
      cell = { impressions: 0, clicks: 0, conversions: 0, revenuePaise: 0, dwellMs: 0 };
      fMap.set(key, cell);
    }
    return cell;
  };

  const getFunnelAgg = (funnel: CanonicalFunnel) => {
    let agg = funnelTotals.get(funnel);
    if (!agg) {
      agg = { impressions: 0, clicks: 0, conversions: 0, revenuePaise: 0, dwellMs: 0, dwellCount: 0, routes: new Map() };
      funnelTotals.set(funnel, agg);
    }
    return agg;
  };

  const recordTiming = (
    funnel: CanonicalFunnel,
    ts: Date | string,
    delta: { impressions?: number; clicks?: number; conversions?: number; revenuePaise?: number; dwellMs?: number; route?: string },
  ) => {
    const { hour, dayOfWeek } = toIstParts(ts);
    const hc = getTimingCell(hourBuckets, funnel, hour);
    const dc = getTimingCell(dayBuckets, funnel, dayOfWeek);
    const ft = getFunnelAgg(funnel);
    const imp = delta.impressions ?? 0;
    const clk = delta.clicks ?? 0;
    const cnv = delta.conversions ?? 0;
    const rev = delta.revenuePaise ?? 0;
    const dw = delta.dwellMs ?? 0;

    hc.impressions += imp;
    hc.clicks += clk;
    hc.conversions += cnv;
    hc.revenuePaise += rev;
    hc.dwellMs += dw;

    dc.impressions += imp;
    dc.clicks += clk;
    dc.conversions += cnv;
    dc.revenuePaise += rev;
    dc.dwellMs += dw;

    ft.impressions += imp;
    ft.clicks += clk;
    ft.conversions += cnv;
    ft.revenuePaise += rev;
    if (dw > 0) {
      ft.dwellMs += dw;
      ft.dwellCount += 1;
    }
    if (delta.route) {
      const base = normalizeBaseRoute(delta.route);
      ft.routes.set(base, (ft.routes.get(base) ?? 0) + 1);
    }
  };

  const recordDualSignal = (sig: {
    action: string;
    variant: string;
    funnel: CanonicalFunnel;
    context: string;
    segment: string;
    eventName: string;
    reward?: number;
    revenuePaise: number;
    countAsPull: boolean;
  }) => {
    const isImp = IMPRESSION_EVENTS.has(sig.eventName);
    const isClk = CLICK_EVENTS.has(sig.eventName);
    const isDis = DISMISS_EVENTS.has(sig.eventName);
    const isConv = CONVERSION_EVENTS.has(sig.eventName) || (sig.reward !== undefined && sig.reward > 0 && !isClk);

    const actionArmKey = `${sig.action}:${sig.variant}`;
    const actionArm = ensureArmEntry(arms, actionArmKey, sig.context, sig.action);
    applyArmMetrics(actionArm, {
      isImp,
      isClk,
      isDis,
      isConv,
      revenuePaise: sig.revenuePaise,
      reward: sig.reward,
      countAsPull: sig.countAsPull,
    });

    const funnelArmKey = `${sig.funnel}:${sig.variant}`;
    if (funnelArmKey !== actionArmKey) {
      const funnelArm = ensureArmEntry(arms, funnelArmKey, sig.funnel, sig.funnel);
      applyArmMetrics(funnelArm, {
        isImp,
        isClk,
        isDis,
        isConv,
        revenuePaise: sig.revenuePaise,
        reward: sig.reward,
        countAsPull: sig.countAsPull,
      });
    }

    const { segEntry, actionEntry } = ensureSegmentEntry(segmentStats, sig.segment, sig.funnel);
    segEntry.samples += 1;
    if (isImp) {
      segEntry.impressions += 1;
      actionEntry.impressions += 1;
    }
    if (isClk) {
      segEntry.clicks += 1;
      actionEntry.clicks += 1;
    }
    if (isDis) {
      segEntry.dismissals += 1;
      actionEntry.dismissals += 1;
    }
    if (isConv) {
      segEntry.conversions += 1;
      actionEntry.conversions += 1;
    }
    if (sig.revenuePaise > 0) {
      segEntry.revenuePaise += sig.revenuePaise;
      actionEntry.revenuePaise += sig.revenuePaise;
    }
  };

  // 1. PetDelivery + PetAttribution signals
  if (input.deliveries.length > 0) {
    for (const d of input.deliveries) {
      const action = d.actionId || d.sourceId;
      const variant = d.variantId || 'default';
      const funnel = inferCanonicalFunnel({ actionId: d.actionId, sourceId: d.sourceId, sourceKind: d.sourceKind, route: d.route });
      const segment = input.userSegment.get(d.userId) || 'general';
      recordTiming(funnel, d.shownAt, { impressions: 1, route: d.route });

      recordDualSignal({
        action,
        variant,
        funnel,
        context: d.route || 'default',
        segment,
        eventName: 'impression',
        revenuePaise: 0,
        countAsPull: false,
      });

      if (d.clickedAt) {
        recordTiming(funnel, d.clickedAt, { clicks: 1, route: d.route });
        recordDualSignal({
          action,
          variant,
          funnel,
          context: d.route || 'default',
          segment,
          eventName: 'click',
          reward: 0.3,
          revenuePaise: 0,
          countAsPull: true,
        });
      }
      if (d.dismissedAt) {
        recordDualSignal({
          action,
          variant,
          funnel,
          context: d.route || 'default',
          segment,
          eventName: 'dismiss',
          reward: -0.3,
          revenuePaise: 0,
          countAsPull: true,
        });
      }
    }

    for (const attr of input.attributions) {
      const deliv = attr.deliveryId ? deliveryMap.get(attr.deliveryId) : undefined;
      const linkedOrder = attr.conversionKind === 'ORDER' ? orderMap.get(attr.refId) : undefined;
      const action = deliv?.actionId || attr.sourceId;
      const variant = attr.variantId || deliv?.variantId || 'default';
      const funnel = inferCanonicalFunnel({
        actionId: deliv?.actionId,
        sourceId: attr.sourceId,
        sourceKind: attr.sourceKind,
        route: deliv?.route,
        conversionKind: attr.conversionKind,
        orderKind: linkedOrder?.kind,
      });
      const segment = input.userSegment.get(attr.userId) || 'general';
      const netCashPaise = Math.max(0, attr.cashPaise - attr.refundedPaise - attr.gatewayFeePaise);
      const refundPenalty = attr.refundedPaise > 0 ? 0.5 * Math.min(1, attr.refundedPaise / Math.max(1, attr.grossPaise)) : 0;
      const cashLift = netCashPaise > 0 ? Math.min(1.5, 0.75 + netCashPaise / 100 / 100) : 0.65;
      const reward = Math.round((cashLift - refundPenalty) * 1000) / 1000;

      recordTiming(funnel, attr.attributedAt, { conversions: 1, revenuePaise: netCashPaise, route: deliv?.route });
      recordDualSignal({
        action,
        variant,
        funnel,
        context: deliv?.route || 'default',
        segment,
        eventName: 'conversion',
        reward,
        revenuePaise: netCashPaise,
        countAsPull: true,
      });
    }
  } else {
    // Fallback for PetEvent-only training runs
    const exposedUsers = new Set<string>();
    const userFirstAction = new Map<string, { at: Date; action: string; variant: string; funnel: CanonicalFunnel; segment: string; route: string }>();

    for (const ev of input.petEvents) {
      exposedUsers.add(ev.userId);
      const meta = (ev.meta ?? {}) as Record<string, unknown>;
      const action =
        (typeof meta.actionId === 'string' && meta.actionId) ||
        (typeof meta.templateId === 'string' && meta.templateId) ||
        ev.campaignId ||
        (typeof meta.campaignId === 'string' && meta.campaignId) ||
        ev.event;
      const variant = ev.variantId || (typeof meta.variant === 'string' && meta.variant) || 'default';
      const funnel = inferCanonicalFunnel({ actionId: action, sourceId: ev.campaignId, route: ev.route, eventName: ev.event });
      const context = (typeof meta.category === 'string' && meta.category) || ev.route || 'default';
      const metaSegs = Array.isArray(meta.segments) ? meta.segments : [];
      const segment =
        (typeof meta.segment === 'string' && meta.segment) ||
        (typeof metaSegs[0] === 'string' && metaSegs[0]) ||
        input.userSegment.get(ev.userId) ||
        'general';

      if (IMPRESSION_EVENTS.has(ev.event)) recordTiming(funnel, ev.createdAt, { impressions: 1, route: ev.route });
      if (CLICK_EVENTS.has(ev.event)) recordTiming(funnel, ev.createdAt, { clicks: 1, route: ev.route });

      recordDualSignal({
        action,
        variant,
        funnel,
        context,
        segment,
        eventName: ev.event,
        revenuePaise: 0,
        countAsPull: true,
      });

      if ((IMPRESSION_EVENTS.has(ev.event) || CLICK_EVENTS.has(ev.event)) && !userFirstAction.has(ev.userId)) {
        userFirstAction.set(ev.userId, { at: new Date(ev.createdAt), action, variant, funnel, segment, route: ev.route });
      }
    }

    for (const order of input.orders) {
      if (order.status !== 'PAID' || order.provider === 'COINS' || order.provider === 'NONE') continue;
      const ref = userFirstAction.get(order.userId);
      if (!ref) continue;
      const diffMs = new Date(order.createdAt).getTime() - ref.at.getTime();
      if (diffMs < 0 || diffMs > 72 * 3600_000) continue;
      const netPaise = Math.max(0, order.amountPaise - Math.round((order.amountPaise * input.gatewayFeePercent) / 100));
      recordTiming(ref.funnel, order.paidAt ?? order.createdAt, { conversions: 1, revenuePaise: netPaise, route: ref.route });
      recordDualSignal({
        action: ref.action,
        variant: ref.variant,
        funnel: ref.funnel,
        context: ref.route,
        segment: ref.segment,
        eventName: 'conversion',
        reward: 1,
        revenuePaise: netPaise,
        countAsPull: true,
      });
    }
  }

  // 2. Rapid <3s bounce annoyance penalties & route dwell timing from UserTelemetryEvent + UserRouteStat
  const deliveriesByUser = new Map<string, typeof input.deliveries>();
  for (const d of input.deliveries) {
    const arr = deliveriesByUser.get(d.userId) ?? [];
    arr.push(d);
    deliveriesByUser.set(d.userId, arr);
  }

  for (const rs of input.routeStats) {
    const funnel = inferCanonicalFunnel({ route: rs.route });
    const ft = getFunnelAgg(funnel);
    const dw = Math.max(0, Number(rs.totalActiveMs ?? 0));
    ft.dwellMs += dw;
    ft.dwellCount += Math.max(1, Number(rs.visitCount ?? 1));
    const base = normalizeBaseRoute(rs.route);
    ft.routes.set(base, (ft.routes.get(base) ?? 0) + Math.max(1, Number(rs.visitCount ?? 1)));
  }

  for (const ev of input.telemetryEvents) {
    const meta = (ev.meta && typeof ev.meta === 'object' ? ev.meta : {}) as Record<string, unknown>;
    const funnel = inferCanonicalFunnel({
      route: ev.route,
      elementId: ev.elementId,
      funnelName: typeof meta.funnelName === 'string' ? meta.funnelName : null,
    });
    const activeMs = Math.max(0, Number(meta.activeMs ?? ev.durationMs ?? 0));
    if (ev.eventType === 'page_dwell' || ev.eventType === 'route_change') {
      recordTiming(funnel, ev.createdAt, { dwellMs: activeMs, route: ev.route });
      if (activeMs > 0 && activeMs < 3000 && ev.userId) {
        const evMs = new Date(ev.createdAt).getTime();
        const userDelivs = deliveriesByUser.get(ev.userId) ?? [];
        const recentDeliv = userDelivs.find((d) => {
          const refMs = new Date(d.clickedAt ?? d.shownAt).getTime();
          return evMs >= refMs && evMs - refMs <= 60_000 && normalizeBaseRoute(d.route) === normalizeBaseRoute(ev.route);
        });
        if (recentDeliv) {
          const action = recentDeliv.actionId || recentDeliv.sourceId;
          const variant = recentDeliv.variantId || 'default';
          const segment = input.userSegment.get(ev.userId) || 'general';
          recordDualSignal({
            action,
            variant,
            funnel,
            context: recentDeliv.route,
            segment,
            eventName: 'dismiss',
            reward: -0.25,
            revenuePaise: 0,
            countAsPull: true,
          });
        }
      }
    } else if (ev.eventType === 'click') {
      recordTiming(funnel, ev.createdAt, { clicks: 1, route: ev.route });
    }
  }

  // 3. Organic domain conversions enrich optimalTiming & canonical organic arms
  const userFunnelConversions = new Map<string, { funnel: CanonicalFunnel; at: Date; revenuePaise: number }[]>();
  const addUserConv = (userId: string | null | undefined, funnel: CanonicalFunnel, at: Date, revenuePaise = 0) => {
    if (!userId) return;
    const list = userFunnelConversions.get(userId) ?? [];
    list.push({ funnel, at, revenuePaise });
    userFunnelConversions.set(userId, list);
  };

  for (const o of input.orders) {
    if (o.status !== 'PAID' && o.status !== 'REFUNDED' && o.status !== 'REFUND_PENDING') continue;
    const isCash = o.provider !== 'COINS' && o.provider !== 'NONE';
    const cashPaise = isCash ? o.amountPaise : 0;
    const refunded = Array.isArray(o.refunds) ? o.refunds.reduce((s, r) => s + (r.amountPaise ?? 0), 0) : o.status === 'REFUNDED' ? cashPaise : 0;
    const fee = cashPaise > 0 ? Math.round((cashPaise * input.gatewayFeePercent) / 100) : 0;
    const netPaise = Math.max(0, cashPaise - refunded - fee);
    const funnel = inferCanonicalFunnel({ conversionKind: 'ORDER', orderKind: o.kind });
    const ts = o.paidAt ?? o.createdAt;
    addUserConv(o.userId, funnel, new Date(ts), netPaise);
    if (input.attributions.length === 0 || !input.attributions.some((a) => a.conversionKind === 'ORDER' && a.refId === o.id)) {
      recordTiming(funnel, ts, { conversions: 1, revenuePaise: netPaise });
      const seg = input.userSegment.get(o.userId) || 'general';
      const refundPenalty = refunded > 0 ? 0.4 : 0;
      const lift = netPaise > 0 ? Math.min(1.4, 0.7 + netPaise / 100 / 100) : 0.6;
      recordDualSignal({
        action: funnel,
        variant: 'organic',
        funnel,
        context: funnel,
        segment: seg,
        eventName: 'conversion',
        reward: Math.round((lift - refundPenalty) * 1000) / 1000,
        revenuePaise: netPaise,
        countAsPull: true,
      });
    }
  }

  for (const reg of input.registrations) {
    addUserConv(reg.userId, 'contest', new Date(reg.createdAt), 0);
    if (!input.attributions.some((a) => a.conversionKind === 'REGISTRATION' && a.refId === reg.id)) {
      recordTiming('contest', reg.createdAt, { conversions: 1 });
    }
  }
  for (const rm of input.duelRooms) {
    const ts = new Date(rm.matchedAt ?? rm.updatedAt);
    if (rm.playerAId) addUserConv(rm.playerAId, 'coin_duel', ts, 0);
    if (rm.playerBId) addUserConv(rm.playerBId, 'coin_duel', ts, 0);
    recordTiming('coin_duel', ts, { conversions: 1 });
  }
  for (const d of input.duels) {
    addUserConv(d.playerAId, 'quiz_battle', new Date(d.createdAt), 0);
    if (d.playerBId) addUserConv(d.playerBId, 'quiz_battle', new Date(d.createdAt), 0);
    recordTiming('quiz_battle', d.createdAt, { conversions: 1 });
  }
  for (const att of input.attempts) {
    const ts = new Date(att.submittedAt ?? att.startedAt);
    addUserConv(att.userId, 'practice', ts, 0);
    if (!input.attributions.some((a) => a.conversionKind === 'ATTEMPT' && a.refId === att.id)) {
      recordTiming('practice', ts, { conversions: 1 });
    }
  }
  for (const comm of input.commissions) {
    addUserConv(comm.userId, 'referral', new Date(comm.createdAt), 0);
    if (!input.attributions.some((a) => a.conversionKind === 'REFERRAL_COMMISSION' && a.refId === comm.id)) {
      recordTiming('referral', comm.createdAt, { conversions: 1 });
    }
  }

  // 4. Finalize segmentStats & Bandit UCB
  for (const segEntry of Object.values(segmentStats)) {
    segEntry.ctr = segEntry.impressions > 0 ? Math.round((segEntry.clicks / segEntry.impressions) * 10000) / 10000 : 0;
    const segDenom = segEntry.impressions > 0 ? segEntry.impressions : Math.max(1, segEntry.samples);
    segEntry.cvr = Math.min(1, Math.round((segEntry.conversions / segDenom) * 10000) / 10000);
    for (const act of Object.values(segEntry.actions)) {
      const denom = act.impressions > 0 ? act.impressions : act.clicks > 0 ? act.clicks : Math.max(1, act.conversions);
      act.cvr = act.impressions > 0 || act.clicks > 0
        ? Math.min(1, Math.round((act.conversions / denom) * 10000) / 10000)
        : 0;
    }
  }
  recomputeUcb(arms);

  // 5. Build real optimalTiming per canonical funnel
  const optimalTiming: Record<string, OptimalTimingEntry> = {};
  for (const funnel of CANONICAL_FUNNELS) {
    const hMap = hourBuckets.get(funnel);
    const dMap = dayBuckets.get(funnel);
    const tot = funnelTotals.get(funnel);
    if (!hMap && !dMap && !tot) continue;

    const totalImpsOrClicks = Math.max(1, (tot?.impressions ?? 0) + (tot?.clicks ?? 0));
    const baselineCvr = Math.max(0.02, (tot?.conversions ?? 0) / totalImpsOrClicks);

    const scoredHours = [...(hMap?.entries() ?? [])]
      .map(([hourIst, c]) => {
        const samples = c.impressions + c.clicks + c.conversions + (c.dwellMs > 0 ? 1 : 0);
        const denom = Math.max(1, c.impressions + c.clicks);
        const cvr = Math.min(1, c.conversions / denom);
        const lift = Math.round((cvr / baselineCvr) * 100) / 100;
        const score = c.conversions * 3 + c.clicks * 0.6 + c.dwellMs / 60_000 + c.impressions * 0.2;
        return {
          hourIst,
          label: `${String(hourIst).padStart(2, '0')}:00 IST`,
          conversionRate: Math.round(cvr * 10000) / 10000,
          lift,
          samples,
          score,
        };
      })
      .sort((a, b) => b.score - a.score || b.conversionRate - a.conversionRate || a.hourIst - b.hourIst);

    const hours = scoredHours.slice(0, 3).map((h) => h.hourIst);
    const daysOfWeek = [...(dMap?.entries() ?? [])]
      .map(([day, c]) => ({
        day,
        score: c.conversions * 3 + c.clicks * 0.6 + c.dwellMs / 60_000 + c.impressions * 0.2,
      }))
      .sort((a, b) => b.score - a.score || a.day - b.day)
      .slice(0, 3)
      .map((d) => d.day);

    const bestWindows: OptimalTimingWindow[] = scoredHours.slice(0, 3).map(({ hourIst, label, conversionRate, lift, samples }) => ({
      hourIst,
      label,
      conversionRate,
      lift,
      samples,
    }));

    const dismissPenalty = Object.values(arms)
      .filter((a) => a.context === funnel || inferCanonicalFunnel({ actionId: a.action }) === funnel)
      .reduce((sum, a) => sum + a.dismissals, 0);
    const convCount = tot?.conversions ?? 0;
    const rawFreq = convCount > dismissPenalty ? 1.5 + Math.min(1.5, convCount / 10) : 1;

    optimalTiming[funnel] = {
      hours: hours.length > 0 ? hours : [19, 20, 21],
      daysOfWeek: daysOfWeek.length > 0 ? daysOfWeek : [0, 5, 6],
      frequencyPerDay: Math.round(Math.max(0.5, Math.min(3, rawFreq)) * 10) / 10,
      bestWindows,
      peakLift: bestWindows[0]?.lift ?? 1,
    };
  }

  // 6. Compute elementConversionDrivers from UserElementStat + UserTelemetryEvent
  const elementAgg = new Map<
    string,
    {
      elementId: string;
      route: string;
      elementTag: string | null;
      label: string | null;
      funnel: CanonicalFunnel;
      clicks: number;
      users: Map<string, Date[]>;
    }
  >();

  const ensureElementAgg = (route: string, elementId: string, elementTag?: string | null, label?: string | null) => {
    const cleanRoute = normalizeBaseRoute(route);
    const key = `${cleanRoute}::${elementId}`;
    let entry = elementAgg.get(key);
    if (!entry) {
      entry = {
        elementId,
        route: cleanRoute,
        elementTag: elementTag ?? null,
        label: label ?? null,
        funnel: inferCanonicalFunnel({ route: cleanRoute, elementId }),
        clicks: 0,
        users: new Map(),
      };
      elementAgg.set(key, entry);
    }
    if (elementTag && !entry.elementTag) entry.elementTag = elementTag;
    if (label && !entry.label) entry.label = label;
    return entry;
  };

  for (const es of input.elementStats) {
    const entry = ensureElementAgg(es.route, es.elementId, es.elementTag, es.label);
    entry.clicks += Math.max(1, Number(es.clickCount ?? 1));
    const list = entry.users.get(es.userId) ?? [];
    list.push(new Date(es.lastClickedAt));
    entry.users.set(es.userId, list);
  }

  for (const ev of input.telemetryEvents) {
    if (ev.eventType !== 'click' || !ev.elementId) continue;
    const entry = ensureElementAgg(ev.route, ev.elementId, ev.elementTag, ev.elementText);
    if (input.elementStats.length === 0) {
      entry.clicks += 1;
    }
    if (ev.userId) {
      const list = entry.users.get(ev.userId) ?? [];
      list.push(new Date(ev.createdAt));
      entry.users.set(ev.userId, list);
    }
  }

  const activeUsersDenominator = Math.max(1, input.userSegment.size || userFunnelConversions.size);
  const totalConvsByFunnel = new Map<CanonicalFunnel, number>();
  for (const list of userFunnelConversions.values()) {
    for (const c of list) {
      totalConvsByFunnel.set(c.funnel, (totalConvsByFunnel.get(c.funnel) ?? 0) + 1);
    }
  }

  const evClicksPresent = input.telemetryEvents.some((ev) => ev.eventType === 'click' && Boolean(ev.elementId));

  const elementConversionDrivers: CollectiveElementDriver[] = [...elementAgg.values()]
    .map((entry) => {
      let conversions = 0;
      let revenuePaise = 0;
      const convertedUsers = new Set<string>();
      for (const [uid, clickDates] of entry.users) {
        const userConvs = userFunnelConversions.get(uid) ?? [];
        for (const uc of userConvs) {
          if (uc.funnel !== entry.funnel && entry.funnel !== 'retention') continue;
          const matchesWindow = clickDates.some((cd) => {
            const diff = uc.at.getTime() - cd.getTime();
            return evClicksPresent ? diff >= -5 * 60_000 && diff <= 72 * 3600_000 : Math.abs(diff) <= 72 * 3600_000;
          });
          if (matchesWindow) {
            conversions += 1;
            revenuePaise += uc.revenuePaise;
            convertedUsers.add(uid);
          }
        }
      }
      const clickUsersCount = Math.max(1, entry.users.size);
      const conversionRate = Math.min(1, Math.round((convertedUsers.size / clickUsersCount) * 10000) / 10000);
      const baselineRate = Math.max(0.02, (totalConvsByFunnel.get(entry.funnel) ?? 0) / activeUsersDenominator);
      const lift = Math.round((conversionRate / baselineRate) * 100) / 100;
      return {
        elementId: entry.elementId,
        route: entry.route,
        elementTag: entry.elementTag,
        label: entry.label,
        funnel: entry.funnel,
        category: entry.funnel,
        clicks: entry.clicks,
        clickCount: entry.clicks,
        conversions,
        conversionRate,
        ratePct: Math.round(conversionRate * 1000) / 10,
        lift,
        revenuePaise,
      };
    })
    .sort((a, b) => b.conversions - a.conversions || b.revenuePaise - a.revenuePaise || b.lift - a.lift || b.clicks - a.clicks)
    .slice(0, 20);

  const topFunnels: CollectiveFunnelDriver[] = [...funnelTotals.entries()]
    .map(([funnel, agg]) => {
      const denom = Math.max(1, agg.impressions > 0 ? agg.impressions : agg.clicks > 0 ? agg.clicks : agg.conversions);
      const conversionRate = Math.min(1, Math.round((agg.conversions / denom) * 10000) / 10000);
      const topRoute = [...agg.routes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        funnel,
        conversions: agg.conversions,
        clicks: agg.clicks,
        impressions: agg.impressions,
        conversionRate,
        ratePct: Math.round(conversionRate * 1000) / 10,
        revenuePaise: agg.revenuePaise,
        avgDwellMs: agg.dwellCount > 0 ? Math.round(agg.dwellMs / agg.dwellCount) : 0,
        ...(topRoute ? { topRoute } : {}),
      };
    })
    .sort((a, b) => b.conversions - a.conversions || b.revenuePaise - a.revenuePaise || b.clicks - a.clicks);

  const sampleCount =
    input.deliveries.length > 0
      ? input.deliveries.length + input.attributions.length + input.telemetryEvents.length + input.routeStats.length
      : input.petEvents.length + input.telemetryEvents.length + input.routeStats.length + input.orders.length;

  const trainingSummary: CollectiveTrainingSummary = {
    reason: input.reason,
    actorId: input.actorId ?? null,
    usersProfiled: input.usersProfiled,
    telemetryEventsProcessed: input.telemetryEvents.length > 0 ? input.telemetryEvents.length : input.petEvents.length,
    dwellRoutesAnalyzed: input.routeStats.length,
    elementSignalsAnalyzed: input.elementStats.length,
    deliveriesProcessed: input.deliveries.length,
    attributionsProcessed: input.attributions.length,
    previousVersion: input.previousVersion,
    topFunnels,
    elementConversionDrivers,
  };

  return {
    arms,
    segmentStats,
    optimalTiming,
    trainingSummary,
    sampleCount,
  };
}

export function formatCollectiveModel(
  row: {
    version: number;
    status: string;
    sampleCount: number;
    explorationRate: number;
    arms: unknown;
    segmentStats: unknown;
    trainedAt: Date;
  },
  runtimeMeta?: CollectiveTrainingMeta | null,
) {
  const rawArms = (row.arms && typeof row.arms === 'object' ? row.arms : {}) as Record<string, Partial<BanditArmEntry>>;
  const arms: Record<string, BanditArmEntry> = {};
  for (const [k, v] of Object.entries(rawArms)) {
    arms[k] = {
      pulls: Number(v.pulls ?? 0),
      rewards: Number(v.rewards ?? 0),
      avgReward: Number(v.avgReward ?? 0),
      ucb: Number(v.ucb ?? 0),
      impressions: Number(v.impressions ?? 0),
      clicks: Number(v.clicks ?? 0),
      conversions: Number(v.conversions ?? 0),
      dismissals: Number(v.dismissals ?? 0),
      revenuePaise: Number(v.revenuePaise ?? 0),
      context: String(v.context ?? (k.split(':')[0] || 'default')),
      action: String(v.action ?? k),
    };
  }

  const rawSegmentsObj = (row.segmentStats && typeof row.segmentStats === 'object' ? row.segmentStats : {}) as Record<
    string,
    unknown
  >;
  const embeddedMeta =
    rawSegmentsObj.__trainingMeta && typeof rawSegmentsObj.__trainingMeta === 'object'
      ? (rawSegmentsObj.__trainingMeta as Partial<CollectiveTrainingMeta>)
      : null;

  const segmentStats: Record<string, SegmentStatsEntry> = {};
  const segmentResponseRates: Record<string, Record<string, number>> = {};
  const revenueDrivers: { condition: string; action: string; lift: number; confidence: number; samples: number }[] = [];

  for (const [seg, rawVal] of Object.entries(rawSegmentsObj)) {
    if (seg === '__trainingMeta' || !rawVal || typeof rawVal !== 'object') continue;
    const s = rawVal as Partial<SegmentStatsEntry>;
    const impressions = Number(s.impressions ?? 0);
    const clicks = Number(s.clicks ?? 0);
    const conversions = Number(s.conversions ?? 0);
    const dismissals = Number(s.dismissals ?? 0);
    const revenuePaise = Number(s.revenuePaise ?? 0);
    const actions = (s.actions && typeof s.actions === 'object' ? s.actions : {}) as Record<string, SegmentActionEntry>;
    const samples = Number(s.samples ?? impressions + clicks + conversions);
    segmentStats[seg] = {
      samples,
      impressions,
      clicks,
      conversions,
      dismissals,
      revenuePaise,
      ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 10000 : 0,
      cvr: impressions > 0 ? Math.min(1, Math.round((conversions / impressions) * 10000) / 10000) : samples > 0 ? Math.min(1, Math.round((conversions / samples) * 10000) / 10000) : 0,
      actions,
    };
    segmentResponseRates[seg] = {};
    for (const [action, ast] of Object.entries(actions)) {
      const rate =
        ast.impressions > 0
          ? Math.min(1, ast.conversions / ast.impressions)
          : ast.clicks > 0
            ? Math.min(1, ast.conversions / ast.clicks)
            : typeof ast.cvr === 'number'
              ? Math.min(1, Math.max(0, ast.cvr))
              : 0;
      segmentResponseRates[seg][action] = Math.round(rate * 10000) / 10000;
      if (ast.impressions >= 10 && ast.conversions >= 1) {
        revenueDrivers.push({
          condition: `segment:${seg}`,
          action,
          lift: Math.round((ast.revenuePaise / 100 / Math.max(1, ast.impressions)) * 100) / 100,
          confidence: Math.min(1, ast.impressions / 1000),
          samples: ast.impressions,
        });
      }
    }
  }

  const banditArms: Record<string, { context: string; arms: { action: string; reward: number; pulls: number; ucb: number }[] }> = {};
  const messageEffectiveness: Record<
    string,
    { impressions: number; clicks: number; conversions: number; revenue: number; ctr: number; cvr: number; rpm: number }
  > = {};

  for (const [armId, arm] of Object.entries(arms)) {
    const ctx = arm.context || 'default';
    if (!banditArms[ctx]) banditArms[ctx] = { context: ctx, arms: [] };
    banditArms[ctx].arms.push({
      action: arm.action || armId,
      reward: arm.avgReward,
      pulls: arm.pulls,
      ucb: arm.ucb,
    });
    const revInr = arm.revenuePaise / 100;
    messageEffectiveness[armId] = {
      impressions: arm.impressions,
      clicks: arm.clicks,
      conversions: arm.conversions,
      revenue: revInr,
      ctr: arm.impressions > 0 ? Math.min(1, Math.round((arm.clicks / arm.impressions) * 10000) / 10000) : 0,
      cvr: arm.clicks > 0 ? Math.min(1, Math.round((arm.conversions / arm.clicks) * 10000) / 10000) : 0,
      rpm: arm.impressions > 0 ? Math.round((revInr / (arm.impressions / 1000)) * 100) / 100 : 0,
    };
  }

  const optimalTiming = runtimeMeta?.optimalTiming ?? embeddedMeta?.optimalTiming ?? {};
  const trainingSummary = runtimeMeta?.trainingSummary ?? embeddedMeta?.trainingSummary;
  const trainedAtIso = new Date(row.trainedAt).toISOString();

  return {
    modelVersion: row.version,
    version: row.version,
    status: row.status,
    sampleCount: row.sampleCount,
    trainingSamples: row.sampleCount,
    explorationRate: row.explorationRate,
    arms,
    segmentStats,
    segmentResponseRates,
    optimalTiming,
    messageEffectiveness,
    revenueDrivers,
    banditArms,
    ...(trainingSummary ? { trainingSummary, elementConversionDrivers: trainingSummary.elementConversionDrivers } : {}),
    trainedAt: trainedAtIso,
    updatedAt: trainedAtIso,
  };
}

function mapRevenueActionToCampaignMeta(type: RevenueCampaign['type']): {
  campaignType: PetCampaignType;
  actionId: PetActionId;
  defaultRoute: string;
  funnel: PetFunnelGoal;
  fallbackEn: { title: string; body: string; cta: string };
  fallbackHi: { title: string; body: string; cta: string };
} {
  switch (type) {
    case 'topup':
      return {
        campaignType: 'topup_conversion',
        actionId: 'SHOW_TOPUP_OPTIONS',
        defaultRoute: '/wallet/topup',
        funnel: 'topup',
        fallbackEn: { title: 'Add Coins', body: 'Compare Coin packs and bonus details in Wallet.', cta: 'View packs' },
        fallbackHi: { title: 'कॉइन जोड़ें', body: 'वॉलेट में कॉइन पैक और बोनस विवरण देखें।', cta: 'पैक देखें' },
      };
    case 'series_purchase':
    case 'cross_sell':
      return {
        campaignType: 'premium_series',
        actionId: 'SHOW_TEST_SERIES',
        defaultRoute: '/store',
        funnel: 'series_purchase',
        fallbackEn: { title: 'Practice Series', body: 'Explore exam-matched mock tests and free sample papers.', cta: 'Browse series' },
        fallbackHi: { title: 'अभ्यास सीरीज़', body: 'परीक्षा के अनुसार मॉक टेस्ट और मुफ़्त सैंपल पेपर देखें।', cta: 'सीरीज़ देखें' },
      };
    case 'duel':
      return {
        campaignType: 'repeat_purchase',
        actionId: 'OPEN_COIN_DUELS',
        defaultRoute: '/arena?tab=coin',
        funnel: 'coin_duel',
        fallbackEn: { title: 'Arena Battles', body: 'Join an Elo-rated 1v1 match or Coin Battle when eligible.', cta: 'Open Arena' },
        fallbackHi: { title: 'अखाड़ा मुकाबले', body: 'पात्र होने पर 1v1 ईएलओ मैच या कॉइन मुकाबला खेलें।', cta: 'अखाड़ा खोलें' },
      };
    case 'contest_entry':
      return {
        campaignType: 'event_promotion',
        actionId: 'OPEN_CONTESTS',
        defaultRoute: '/arena?tab=tournaments',
        funnel: 'contest',
        fallbackEn: { title: 'Upcoming Contests', body: 'Check open seats, entry rules, and prize tiers.', cta: 'See contests' },
        fallbackHi: { title: 'आगामी प्रतियोगिताएँ', body: 'उपलब्ध सीटें, नियम और इनाम तालिका देखें।', cta: 'प्रतियोगिता देखें' },
      };
    case 'referral':
      return {
        campaignType: 'referral_growth',
        actionId: 'SHOW_REFERRAL_PROGRAM',
        defaultRoute: '/wallet/referral',
        funnel: 'referral',
        fallbackEn: { title: 'Refer & Earn', body: 'Review referral terms and share your invite code.', cta: 'Open Referral' },
        fallbackHi: { title: 'रेफ़र और कमाएँ', body: 'रेफ़रल नियम देखें और अपना कोड साझा करें।', cta: 'रेफ़रल खोलें' },
      };
    case 'retention':
    default:
      return {
        campaignType: 'retention_comeback',
        actionId: 'RESUME_LEARNING',
        defaultRoute: '/tests',
        funnel: 'retention',
        fallbackEn: { title: 'Keep Your Streak', body: 'Continue your study streak with a quick practice check.', cta: 'Continue' },
        fallbackHi: { title: 'स्ट्रीक जारी रखें', body: 'त्वरित अभ्यास के साथ अपनी पढ़ाई की लय बनाए रखें।', cta: 'जारी रखें' },
      };
  }
}

export function evaluateRevenueCampaigns(input: {
  now: Date;
  userId: string;
  petCfg: PetConfig;
  activeRoute?: string;
  segments: PetSegmentId[];
  psychologyTraits: Record<TraitKey, number> | null;
  personalizationConsent: boolean;
  dismissalsByCamp: Record<string, number>;
  impressionsByCamp: Record<string, number>;
  sessionImpressionsByCamp: Record<string, number>;
  lastShownAtByCamp: Record<string, number>;
  gates: {
    minorTopUpAllowed: boolean;
    walletTopUpEnabled: boolean;
    duelsEnabled: boolean;
    paidDuelsEligible: boolean;
    tournamentsEnabled: boolean;
    storeEnabled: boolean;
    referralEnabled: boolean;
  };
}): PetCampaignSummary[] {
  const templatesById = new Map((input.petCfg.messageTemplates ?? []).map((t) => [t.id, t]));
  const out: PetCampaignSummary[] = [];

  for (const rc of input.petCfg.revenueCampaigns ?? []) {
    if (rc.status !== 'ACTIVE') continue;
    if (rc.startsAt && new Date(rc.startsAt).getTime() > input.now.getTime()) continue;
    if (rc.endsAt && new Date(rc.endsAt).getTime() <= input.now.getTime()) continue;
    if (rc.targetSegments.length > 0 && !rc.targetSegments.some((s) => input.segments.includes(s))) continue;
    if (input.activeRoute && rc.targetRoutes.length > 0 && !rc.targetRoutes.some((r) => r === '*' || petRouteMatches(r, input.activeRoute!))) {
      continue;
    }
    if (rc.targetTraits && Object.keys(rc.targetTraits).length > 0) {
      if (!input.personalizationConsent || !input.psychologyTraits) continue;
      let ok = true;
      for (const [k, range] of Object.entries(rc.targetTraits)) {
        const v = input.psychologyTraits[k as TraitKey];
        if (v === undefined || v < range.min || v > range.max) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }
    if ((input.dismissalsByCamp[rc.id] ?? 0) >= (rc.hideAfterDismissals ?? 2)) continue;
    if ((input.impressionsByCamp[rc.id] ?? 0) >= (rc.maxImpressionsPerDay ?? 1)) continue;
    if ((input.sessionImpressionsByCamp[rc.id] ?? 0) >= (rc.maxImpressionsPerSession ?? 1)) continue;
    const lastShown = input.lastShownAtByCamp[rc.id];
    if (lastShown && input.now.getTime() - lastShown < (rc.cooldownSeconds ?? 3600) * 1000) continue;

    const meta = mapRevenueActionToCampaignMeta(rc.type);
    const tpl = rc.messageTemplates.map((id) => templatesById.get(id)).find(Boolean);
    const variants = tpl?.variants ?? [];
    let selectedVariant = variants[0];
    if (variants.length > 1) {
      const weights = variants.map((v) => Math.max(0, rc.variantWeights?.[v.id] ?? v.weight ?? 1));
      const sum = weights.reduce((a, b) => a + b, 0) || variants.length;
      let cursor = (petCohort(input.userId, `${rc.id}:variant`) / 100) * sum;
      for (let i = 0; i < variants.length; i++) {
        cursor -= weights[i] || 1;
        if (cursor <= 0) {
          selectedVariant = variants[i];
          break;
        }
      }
    }

    const actionRoute = selectedVariant?.actionRoute || meta.defaultRoute;
    const isFreeQuizBattle = rc.type === 'duel' && actionRoute.includes('tab=duels');
    if (rc.type === 'topup' && (!input.gates.minorTopUpAllowed || !input.gates.walletTopUpEnabled)) continue;
    if (rc.type === 'duel' && (!input.gates.duelsEnabled || (!isFreeQuizBattle && !input.gates.paidDuelsEligible))) continue;
    if (rc.type === 'contest_entry' && !input.gates.tournamentsEnabled) continue;
    if ((rc.type === 'series_purchase' || rc.type === 'cross_sell') && !input.gates.storeEnabled) continue;
    if (rc.type === 'referral' && !input.gates.referralEnabled) continue;

    out.push({
      id: rc.id,
      name: rc.name,
      type: meta.campaignType,
      priority: rc.priority,
      titleEn: tpl?.name ?? meta.fallbackEn.title,
      titleHi: meta.fallbackHi.title,
      bodyEn: selectedVariant?.textEn ?? meta.fallbackEn.body,
      bodyHi: selectedVariant?.textHi ?? meta.fallbackHi.body,
      ctaLabelEn: selectedVariant?.actionLabelEn ?? meta.fallbackEn.cta,
      ctaLabelHi: selectedVariant?.actionLabelHi ?? meta.fallbackHi.cta,
      actionId: isFreeQuizBattle ? 'OPEN_QUIZ_BATTLES' : meta.actionId,
      actionRoute,
      routes: rc.targetRoutes,
      linkedPackId: '',
      linkedSeriesSlug: '',
      linkedTournamentSlug: '',
      couponCode: '',
      cooldownSeconds: rc.cooldownSeconds,
      maxImpressionsPerDay: rc.maxImpressionsPerDay,
      maxImpressionsPerSession: rc.maxImpressionsPerSession,
      hideAfterDismissals: rc.hideAfterDismissals,
      variantId: selectedVariant?.id ?? 'A',
    });
  }

  return out;
}

export interface ServerRankingInput {
  now: Date;
  activeRoute?: string;
  segments: PetSegmentId[];
  authorizedForPromos: boolean;
  suppressed: boolean;
  personalizationConsent: boolean;
  petCfg: PetConfig;
  user: {
    firstName: string;
    language: 'EN' | 'HI';
    streakDays: number;
    answeredToday: number;
    goal: number;
    isMinor: boolean;
    minorTopUpAllowed: boolean;
    minorPaidEntryAllowed: boolean;
    totalActiveMs: number;
    referralCode: string | null;
  };
  wallet: {
    enabled: boolean;
    topUpEnabled: boolean;
    frozen: boolean;
    availableCoins: number;
    earnedCoins: number;
    cheapestPack: { id: string; titleEn: string; coins: number; bonusCoins: number; pricePaise: number } | null;
  };
  learning: {
    testsCompleted: number;
    unfinishedAttempt: { attemptId: string; titleEn: string; titleHi: string | null; deadlineAt: string | null } | null;
    enrolledSeries: { slug: string; titleEn: string; titleHi: string | null; completedTests: number; totalTests: number } | null;
    weakSubject: { nameEn: string; nameHi: string | null; accuracy: number } | null;
    weakTopic: { nameEn: string; nameHi: string | null; accuracy: number } | null;
    mistakesCount: number;
  };
  commerce: {
    pendingOrFailedOrder: { id: string; kind: string; status: string; amountPaise: number } | null;
    recommendedSeries: {
      slug: string;
      titleEn: string;
      titleHi: string | null;
      pricePaise: number;
      basePricePaise?: number;
      priceCoins: number;
      freeTestCount: number;
      totalTests: number;
      activeDiscountEventSlug?: string | null;
    }[];
    bookmarkedSeries: { slug: string; titleEn: string; pricePaise: number }[];
    expiringEnrollments: { slug: string; titleEn: string; daysRemaining: number }[];
    activeCoupons: { code: string; percentOff: number | null; amountOffPaise: number | null; stackWithCoupon: boolean }[];
  };
  duels: {
    enabled: boolean;
    paidEnabled: boolean;
    eligibleForPaid: boolean;
    rating: number;
    tierName: string;
    pendingFriendInvites: number;
    cheapestPaidOffer: {
      id: string;
      titleEn: string;
      titleHi: string | null;
      entryCoins: number;
      prizeCoins: number;
      questionCount: number;
      openRooms: number;
      waitingRooms: number;
      eligible: boolean;
    } | null;
  };
  competitions: {
    enabled: boolean;
    upcomingRegistered: { slug: string; titleEn: string; titleHi: string | null; minutesUntilStart: number }[];
    featuredContests: {
      slug: string;
      titleEn: string;
      titleHi: string | null;
      entryMode: 'FREE' | 'PAID';
      entryCoins: number;
      prizePoolCoins: number;
      seatsLeft: number;
      minutesUntilStart: number;
      registered: boolean;
      eligible: boolean;
    }[];
  };
  referral: {
    enabled: boolean;
    signupBonusCoins: number;
    referrerSignupBonusCoins: number;
    totalFriends: number;
  };
  routeStats: { route: string; visitCount?: number | null; totalActiveMs?: bigint | number | null }[];
  psychologyProfile: {
    segment?: string;
    traits?: Record<TraitKey, number> | null;
    features?: Record<string, unknown> | null;
  } | null;
  abandonedFlows: Record<string, { count: number; lastRoute: string }>;
  collectiveModel: {
    arms?: Record<string, Partial<BanditArmEntry>>;
    segmentStats?: Record<string, unknown>;
    optimalTiming?: Record<string, Partial<OptimalTimingEntry>>;
  } | null;
  matchedRuleIds: string[];
  behaviorRules: BehaviorRule[];
  campaigns: PetCampaignSummary[];
  dismissals: Record<string, number>;
}

/**
 * Ranks grounded, verified, eligibility-checked next-best actions across all 7 business funnels
 * using real DB state, user route dwell, psychology traits, and collective bandit intelligence.
 */
export function rankServerRecommendations(input: ServerRankingInput): NonNullable<PetContextDto['intelligenceHints']> {
  const routeDwellByRoute: Record<string, number> = {};
  let sumRouteMs = 0;
  let sumVisits = 0;
  for (const rs of input.routeStats) {
    const base = normalizeBaseRoute(rs.route);
    const ms = Math.max(0, Number(rs.totalActiveMs ?? 0));
    const v = Math.max(0, Number(rs.visitCount ?? 0));
    routeDwellByRoute[base] = (routeDwellByRoute[base] ?? 0) + ms;
    sumRouteMs += ms;
    sumVisits += v;
  }

  const totalActiveMs = Math.max(sumRouteMs, input.user.totalActiveMs);
  const topRoutes = Object.entries(routeDwellByRoute)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 5)
    .map(([r]) => r);
  const avgPageDwellSec = sumVisits > 0 ? Math.round((sumRouteMs / 1000 / sumVisits) * 10) / 10 : 0;
  const primaryRoute = topRoutes[0] ?? input.activeRoute ?? null;
  const preferredSurface = primaryRoute
    ? primaryRoute.startsWith('/store') || primaryRoute.startsWith('/series')
      ? 'store'
      : primaryRoute.startsWith('/arena') || primaryRoute.startsWith('/tournament') || primaryRoute.startsWith('/duels')
        ? 'arena'
        : primaryRoute.startsWith('/wallet')
          ? 'wallet'
          : primaryRoute.startsWith('/analysis') || primaryRoute.startsWith('/mistakes')
            ? 'analysis'
            : 'home'
    : null;

  const activeSignals = {
    totalActiveMinutes: Math.round((totalActiveMs / 60_000) * 10) / 10,
    avgPageDwellSec,
    topRoutes,
    preferredSurface,
  };

  if (input.suppressed) {
    return {
      primaryFunnel: null,
      bestHourIst: null,
      recommendations: [],
      activeSignals: {
        ...activeSignals,
        topRoutes: [],
      },
    };
  }

  const istNow = toIstParts(input.now);
  const psychFeatures = (input.psychologyProfile?.features ?? {}) as Record<string, unknown>;
  const propensities = (psychFeatures.funnelPropensities ?? {}) as Record<string, number>;
  const traits = input.personalizationConsent ? input.psychologyProfile?.traits ?? null : null;
  const segKey = input.psychologyProfile?.segment || input.segments[0] || 'general';
  const modelSegRaw = input.collectiveModel?.segmentStats?.[segKey] as
    | { actions?: Record<string, Partial<SegmentActionEntry>> }
    | undefined;
  const optimalTiming = input.collectiveModel?.optimalTiming ?? {};
  const banditArms = input.collectiveModel?.arms ?? {};

  const candidates: PetServerRecommendation[] = [];

  // 1. TOPUP
  const topupAllowed =
    input.authorizedForPromos &&
    input.wallet.enabled &&
    input.wallet.topUpEnabled &&
    !input.wallet.frozen &&
    input.user.minorTopUpAllowed &&
    Boolean(input.wallet.cheapestPack) &&
    (input.learning.testsCompleted > 0 || input.commerce.pendingOrFailedOrder?.kind === 'COIN_TOPUP');

  if (topupAllowed && input.wallet.cheapestPack) {
    const pack = input.wallet.cheapestPack;
    const paidDuelNeed = input.duels.eligibleForPaid && input.duels.cheapestPaidOffer?.eligible
      ? Math.max(0, input.duels.cheapestPaidOffer.entryCoins - input.wallet.availableCoins)
      : 0;
    const paidContest = input.competitions.featuredContests.find((c) => c.eligible && !c.registered && c.entryMode === 'PAID');
    const paidContestNeed = paidContest ? Math.max(0, paidContest.entryCoins - input.wallet.availableCoins) : 0;
    const shortfall = Math.max(paidDuelNeed, paidContestNeed);
    const hasPendingTopup = input.commerce.pendingOrFailedOrder?.kind === 'COIN_TOPUP';
    const basePriority = hasPendingTopup ? 28 : shortfall > 0 ? 25 : 17;
    const inrRupees = Math.round(pack.pricePaise / 100);
    const totalCoins = pack.coins + pack.bonusCoins;

    candidates.push({
      id: 'srv:topup',
      funnel: 'topup',
      titleEn: shortfall > 0 ? `Add ${shortfall} Coins to unlock entry` : `Top up Coins from Rs ${inrRupees}`,
      titleHi: shortfall > 0 ? `प्रवेश के लिए ${shortfall} कॉइन जोड़ें` : `Rs ${inrRupees} से कॉइन पैक देखें`,
      bodyEn: hasPendingTopup
        ? `Your previous Rs ${Math.round((input.commerce.pendingOrFailedOrder?.amountPaise ?? pack.pricePaise) / 100)} top-up is unfinished. Review pack options in Wallet.`
        : shortfall > 0
          ? `You have ${input.wallet.availableCoins} Coins and need ${shortfall} more. ${pack.titleEn} adds ${totalCoins} Coins for Rs ${inrRupees}.`
          : `${pack.titleEn} offers ${totalCoins} Coins for Rs ${inrRupees}. Review Coin Pack terms before purchasing.`,
      bodyHi: hasPendingTopup
        ? 'आपका पिछला कॉइन टॉप-अप अधूरा है। वॉलेट में पैक विकल्प जाँचें।'
        : shortfall > 0
          ? `आपके पास ${input.wallet.availableCoins} कॉइन हैं और ${shortfall} और चाहिए। ${pack.titleEn} में Rs ${inrRupees} में ${totalCoins} कॉइन मिलते हैं।`
          : `${pack.titleEn} में Rs ${inrRupees} में ${totalCoins} कॉइन उपलब्ध हैं।`,
      ctaEn: 'View packs',
      ctaHi: 'पैक देखें',
      route: '/wallet/topup',
      anchorId: 'wallet.topup.packs',
      actionId: 'SHOW_TOPUP_OPTIONS',
      priority: basePriority,
      reasonCode: hasPendingTopup ? 'unfinished_topup_order' : shortfall > 0 ? 'coin_shortfall_detected' : 'pack_available',
    });
  }

  // 2. SERIES PURCHASE
  const targetSeries =
    input.commerce.recommendedSeries.find((s) => input.commerce.bookmarkedSeries.some((b) => b.slug === s.slug)) ??
    input.commerce.recommendedSeries[0] ??
    null;
  const expiring = input.commerce.expiringEnrollments[0] ?? null;
  const freeOnlySeries = input.commerce.recommendedSeries.find((s) => s.pricePaise === 0 || s.freeTestCount > 0) ?? null;
  if (expiring || (targetSeries && (input.authorizedForPromos || freeOnlySeries))) {
    const chosen = targetSeries ?? freeOnlySeries;
    const isFreeHook = !input.authorizedForPromos && Boolean(freeOnlySeries);
    const coupon = input.commerce.activeCoupons[0];
    const hasSale = Boolean(chosen?.activeDiscountEventSlug || (chosen?.basePricePaise && chosen.basePricePaise > chosen.pricePaise));
    const canMentionCoupon = Boolean(coupon && (!hasSale || coupon.stackWithCoupon));
    const route = expiring ? `/series/${expiring.slug}` : chosen ? `/series/${chosen.slug}` : '/store';

    candidates.push({
      id: 'srv:series_purchase',
      funnel: 'series_purchase',
      titleEn: expiring
        ? `${expiring.titleEn} expires in ${expiring.daysRemaining}d`
        : chosen
          ? isFreeHook
            ? `Try free papers in ${chosen.titleEn}`
            : chosen.titleEn
          : 'Practice Test Series',
      titleHi: expiring
        ? `${expiring.titleEn} की वैधता ${expiring.daysRemaining} दिन में समाप्त`
        : chosen?.titleHi || chosen?.titleEn || 'टेस्ट सीरीज़ देखें',
      bodyEn: expiring
        ? `Your access ends in ${expiring.daysRemaining} day(s). Review remaining mocks or renewal details.`
        : chosen
          ? `${chosen.totalTests} mocks (${chosen.freeTestCount} free preview) at Rs ${Math.round(chosen.pricePaise / 100)} (${chosen.priceCoins} Coins)${canMentionCoupon ? ` — coupon ${coupon!.code} eligible` : ''}.`
          : 'Browse exam-matched mock test series in Store.',
      bodyHi: expiring
        ? `आपकी सदस्यता ${expiring.daysRemaining} दिन में समाप्त हो रही है।`
        : chosen
          ? `${chosen.totalTests} मॉक टेस्ट (${chosen.freeTestCount} मुफ़्त झलक) — Rs ${Math.round(chosen.pricePaise / 100)} (${chosen.priceCoins} कॉइन)।`
          : 'अपनी परीक्षा के अनुसार टेस्ट सीरीज़ देखें।',
      ctaEn: isFreeHook ? 'Try free preview' : 'Inspect series',
      ctaHi: isFreeHook ? 'मुफ़्त झलक देखें' : 'सीरीज़ देखें',
      route,
      anchorId: chosen || expiring ? 'series.hero' : 'store.recommended',
      actionId: 'SHOW_TEST_SERIES',
      priority: expiring ? 25 : hasSale ? 23 : 19,
      reasonCode: expiring ? 'expiring_enrollment' : hasSale ? 'discounted_series' : 'recommended_series',
    });
  }

  // 3. COIN DUEL
  const paidOffer = input.duels.cheapestPaidOffer;
  if (
    input.authorizedForPromos &&
    input.duels.enabled &&
    input.duels.paidEnabled &&
    input.duels.eligibleForPaid &&
    paidOffer &&
    paidOffer.eligible
  ) {
    const canAfford = input.wallet.availableCoins >= paidOffer.entryCoins;
    const roomsLive = paidOffer.openRooms + paidOffer.waitingRooms;
    candidates.push({
      id: 'srv:coin_duel',
      funnel: 'coin_duel',
      titleEn: `${paidOffer.titleEn} (${paidOffer.entryCoins} Coins)`,
      titleHi: paidOffer.titleHi || `${paidOffer.titleEn} (${paidOffer.entryCoins} कॉइन)`,
      bodyEn: canAfford
        ? `${paidOffer.questionCount} questions — win up to ${paidOffer.prizeCoins} Coins (${roomsLive} rooms active).`
        : `Entry is ${paidOffer.entryCoins} Coins for a ${paidOffer.prizeCoins}-Coin prize pool (need ${paidOffer.entryCoins - input.wallet.availableCoins} more Coins).`,
      bodyHi: `${paidOffer.questionCount} प्रश्न — ${paidOffer.entryCoins} कॉइन प्रवेश पर ${paidOffer.prizeCoins} कॉइन तक इनाम।`,
      ctaEn: 'Open Coin Battles',
      ctaHi: 'कॉइन मुकाबला देखें',
      route: '/arena',
      subTab: 'coin',
      anchorId: 'coin.offers',
      actionId: 'OPEN_COIN_DUELS',
      priority: canAfford ? (roomsLive > 0 ? 22 : 19) : 13,
      reasonCode: canAfford ? 'eligible_coin_duel' : 'coin_duel_shortfall',
    });
  }

  // 4. QUIZ BATTLE (free 1v1 Elo match)
  if (input.duels.enabled) {
    candidates.push({
      id: 'srv:quiz_battle',
      funnel: 'quiz_battle',
      titleEn: input.duels.pendingFriendInvites > 0 ? 'Pending 1v1 Battle Invite' : `Free 1v1 Battle (${input.duels.tierName})`,
      titleHi: input.duels.pendingFriendInvites > 0 ? 'लंबित 1v1 चुनौती' : 'मुफ़्त 1v1 मुकाबला',
      bodyEn: `Test your speed at ${input.duels.rating} Elo rating in a free 1v1 quiz battle — zero coin entry fee.`,
      bodyHi: `${input.duels.rating} ईएलओ रेटिंग के साथ बिना किसी शुल्क के मुफ़्त 1v1 मुकाबला खेलें।`,
      ctaEn: 'Find 1v1 match',
      ctaHi: '1v1 खेलें',
      route: '/arena',
      subTab: 'duels',
      anchorId: 'duel.find',
      actionId: 'OPEN_QUIZ_BATTLES',
      priority: input.duels.pendingFriendInvites > 0 ? 22 : 16,
      reasonCode: input.duels.pendingFriendInvites > 0 ? 'pending_friend_duel' : 'free_quiz_battle',
    });
  }

  // 5. CONTEST
  if (input.competitions.enabled) {
    const regSoon = input.competitions.upcomingRegistered[0];
    const openContest = input.competitions.featuredContests.find(
      (c) => c.eligible && !c.registered && c.seatsLeft > 0 && (c.entryMode === 'FREE' || input.authorizedForPromos),
    );
    const contest = regSoon
      ? {
          slug: regSoon.slug,
          titleEn: regSoon.titleEn,
          titleHi: regSoon.titleHi,
          minutesUntilStart: regSoon.minutesUntilStart,
          registered: true,
          entryMode: 'FREE' as const,
          entryCoins: 0,
          prizePoolCoins: 0,
          seatsLeft: 1,
        }
      : openContest;

    if (contest) {
      const urgent = contest.minutesUntilStart <= 120;
      candidates.push({
        id: 'srv:contest',
        funnel: 'contest',
        titleEn: contest.registered ? `Registered: ${contest.titleEn}` : contest.titleEn,
        titleHi: contest.titleHi || contest.titleEn,
        bodyEn: contest.registered
          ? `Starts in ${contest.minutesUntilStart} min. Review rules and readiness before launch.`
          : `${contest.entryMode === 'FREE' ? 'Free entry' : `${contest.entryCoins} Coins entry`} · ${contest.prizePoolCoins} Coins prize pool · ${contest.seatsLeft} seats left.`,
        bodyHi: contest.registered
          ? `${contest.minutesUntilStart} मिनट में शुरू होगा। नियम जाँचें।`
          : `${contest.entryMode === 'FREE' ? 'निःशुल्क प्रवेश' : `${contest.entryCoins} कॉइन प्रवेश`} · ${contest.seatsLeft} सीटें शेष।`,
        ctaEn: contest.registered ? 'Open contest' : 'Check contest',
        ctaHi: 'प्रतियोगिता देखें',
        route: `/tournament/${contest.slug}`,
        anchorId: contest.registered ? 'contest.hero' : 'contest.action',
        actionId: 'OPEN_EVENT_DETAILS',
        priority: urgent ? 27 : 20,
        reasonCode: contest.registered ? 'registered_contest_approaching' : urgent ? 'urgent_contest' : 'eligible_contest',
      });
    }
  }

  // 6. PRACTICE (unfinished attempt, mistakes, weak subject/topic, enrolled continuation)
  const weakLabel = input.learning.weakTopic ?? input.learning.weakSubject;
  const practiceRoute = input.learning.unfinishedAttempt
    ? '/tests'
    : input.learning.mistakesCount > 0 || weakLabel
      ? '/mistakes'
      : input.learning.enrolledSeries
        ? `/series/${input.learning.enrolledSeries.slug}`
        : '/store';
  const practiceAnchor = input.learning.unfinishedAttempt
    ? 'tests.list'
    : practiceRoute === '/mistakes'
      ? 'mistakes.overview'
      : practiceRoute.startsWith('/series/')
        ? 'series.tests'
        : 'store.free';

  candidates.push({
    id: 'srv:practice',
    funnel: 'practice',
    titleEn: input.learning.unfinishedAttempt
      ? `Resume ${input.learning.unfinishedAttempt.titleEn}`
      : weakLabel
        ? `Strengthen ${weakLabel.nameEn} (${weakLabel.accuracy}%)`
        : input.learning.mistakesCount > 0
          ? `Review ${input.learning.mistakesCount} Mistake(s)`
          : 'Keep Daily Practice Going',
    titleHi: input.learning.unfinishedAttempt
      ? `${input.learning.unfinishedAttempt.titleHi || input.learning.unfinishedAttempt.titleEn} जारी रखें`
      : weakLabel
        ? `${weakLabel.nameHi || weakLabel.nameEn} सुधारें (${weakLabel.accuracy}%)`
        : 'दैनिक अभ्यास जारी रखें',
    bodyEn: input.learning.unfinishedAttempt
      ? 'You have an in-progress attempt waiting before its deadline.'
      : weakLabel
        ? `Your recent accuracy in ${weakLabel.nameEn} is ${weakLabel.accuracy}%. Targeted practice builds speed.`
        : `Answer ${Math.max(1, input.user.goal - input.user.answeredToday)} more question(s) to hit today’s goal.`,
    bodyHi: input.learning.unfinishedAttempt
      ? 'आपका एक टेस्ट अधूरा है—समय सीमा से पहले पूरा करें।'
      : 'आज का अभ्यास लक्ष्य पूरा करने के लिए छोटा टेस्ट हल करें।',
    ctaEn: input.learning.unfinishedAttempt ? 'Resume test' : 'Practice now',
    ctaHi: input.learning.unfinishedAttempt ? 'टेस्ट जारी रखें' : 'अभ्यास करें',
    route: practiceRoute,
    anchorId: practiceAnchor,
    actionId: input.learning.unfinishedAttempt ? 'RESUME_LEARNING' : 'RECOMMEND_PRACTICE',
    priority: input.learning.unfinishedAttempt ? 29 : weakLabel && weakLabel.accuracy < 65 ? 24 : 18,
    reasonCode: input.learning.unfinishedAttempt ? 'unfinished_attempt' : weakLabel ? 'weak_skill_gap' : 'daily_goal_practice',
  });

  // 7. REFERRAL
  if (input.authorizedForPromos && input.referral.enabled && input.user.referralCode) {
    candidates.push({
      id: 'srv:referral',
      funnel: 'referral',
      titleEn: 'Refer & Earn Coins',
      titleHi: 'रेफ़र करें और कॉइन कमाएँ',
      bodyEn: `Share invite code ${input.user.referralCode} under active program terms (${input.referral.referrerSignupBonusCoins} referrer / ${input.referral.signupBonusCoins} friend bonus Coins when eligible).`,
      bodyHi: `पात्र शर्तों के अंतर्गत कोड ${input.user.referralCode} साझा करें (${input.referral.referrerSignupBonusCoins} / ${input.referral.signupBonusCoins} बोनस कॉइन)।`,
      ctaEn: 'Open Referrals',
      ctaHi: 'रेफ़रल खोलें',
      route: '/wallet/referral',
      anchorId: 'referral.overview',
      actionId: 'SHOW_REFERRAL_PROGRAM',
      priority: input.referral.totalFriends > 0 ? 18 : 14,
      reasonCode: 'referral_program_active',
    });
  }

  // Score and enrich each verified candidate with collective ML + psychology + route context
  const scored = candidates.map((rec) => {
    let evScore = rec.priority / 10;

    // Contextual route relevance
    if (input.activeRoute) {
      if (rec.funnel === 'series_purchase' && (input.activeRoute.startsWith('/store') || input.activeRoute.startsWith('/series'))) evScore += 0.9;
      else if ((rec.funnel === 'coin_duel' || rec.funnel === 'quiz_battle' || rec.funnel === 'contest') && input.activeRoute.startsWith('/arena')) evScore += 0.8;
      else if ((rec.funnel === 'topup' || rec.funnel === 'referral') && input.activeRoute.startsWith('/wallet')) evScore += 0.8;
      else if (rec.funnel === 'practice' && (input.activeRoute.startsWith('/analysis') || input.activeRoute.startsWith('/mistakes') || input.activeRoute.startsWith('/tests'))) evScore += 0.8;
    }

    // Route dwell affinity
    const dwellSignalMs =
      rec.funnel === 'topup'
        ? routeDwellByRoute['/wallet/topup'] ?? 0
        : rec.funnel === 'series_purchase'
          ? (routeDwellByRoute['/store'] ?? 0) + Object.entries(routeDwellByRoute).filter(([r]) => r.startsWith('/series')).reduce((s, [, v]) => s + v, 0)
          : rec.funnel === 'coin_duel' || rec.funnel === 'quiz_battle' || rec.funnel === 'contest'
            ? routeDwellByRoute['/arena'] ?? 0
            : rec.funnel === 'referral'
              ? routeDwellByRoute['/wallet/referral'] ?? 0
              : (routeDwellByRoute['/mistakes'] ?? 0) + (routeDwellByRoute['/analysis'] ?? 0);
    evScore += Math.min(0.8, dwellSignalMs / 60_000);

    // Abandoned flow high-intent signal
    if (input.abandonedFlows[rec.funnel]) {
      evScore += Math.min(1.0, 0.4 + input.abandonedFlows[rec.funnel].count * 0.25);
    }

    // Empirical propensity & trait alignment (consent-gated)
    if (input.personalizationConsent) {
      const prop = typeof propensities[rec.funnel] === 'number' ? propensities[rec.funnel] : 0;
      evScore += prop * 1.2;
      if (traits) {
        if (['contest', 'coin_duel', 'quiz_battle'].includes(rec.funnel)) evScore += traits.competitiveness * 0.5;
        if (['practice', 'series_purchase'].includes(rec.funnel)) evScore += traits.conscientiousness * 0.45;
        if (rec.funnel === 'referral') evScore += traits.extraversion * 0.45;
        if (['topup', 'coin_duel'].includes(rec.funnel)) evScore += traits.instantGratification * 0.35;
      }
    }

    // Collective Learning Model UCB + segment CVR + optimal IST timing
    const funnelTiming = optimalTiming[rec.funnel];
    if (funnelTiming?.hours?.includes(istNow.hour)) {
      evScore += 0.55;
    }
    const segCvr = modelSegRaw?.actions?.[rec.funnel]?.cvr;
    if (typeof segCvr === 'number' && segCvr > 0) {
      evScore += Math.min(0.8, segCvr * 2);
    }
    const matchingArms = Object.values(banditArms).filter(
      (a) => a.context === rec.funnel || a.action === rec.actionId || a.action === rec.funnel,
    );
    if (matchingArms.length > 0) {
      const bestArm = [...matchingArms].sort((a, b) => Number(b.ucb ?? 0) - Number(a.ucb ?? 0))[0];
      evScore += Math.min(0.8, Math.max(-0.4, Number(bestArm.avgReward ?? 0)));
    }

    // Behavior rules & active campaign attribution
    const matchedCampaign = input.campaigns.find(
      (c) => inferCanonicalFunnel({ actionId: c.actionId, sourceId: c.id, route: c.actionRoute }) === rec.funnel,
    );
    const matchedRule = input.behaviorRules.find(
      (r) =>
        input.matchedRuleIds.includes(r.id) &&
        ((r.action.route && r.action.route === rec.route) ||
          (r.action.elementAnchor && r.action.elementAnchor === rec.anchorId) ||
          (matchedCampaign && r.action.campaignId === matchedCampaign.id)),
    );
    if (matchedCampaign) evScore += 0.5;
    if (matchedRule) evScore += 0.4;

    const dismissCount =
      (matchedCampaign ? input.dismissals[matchedCampaign.id] ?? 0 : 0) + (input.dismissals[rec.funnel] ?? 0);
    evScore -= dismissCount * 0.65;

    const roundedScore = Math.round(evScore * 100) / 100;
    return {
      ...rec,
      priority: Math.max(1, Math.min(100, Math.round(rec.priority + (roundedScore - rec.priority / 10) * 5))),
      ...(matchedCampaign ? { campaignId: matchedCampaign.id, variantId: matchedCampaign.variantId ?? 'A' } : {}),
      ...(matchedRule ? { ruleId: matchedRule.id } : {}),
      expectedValueScore: roundedScore,
    };
  });

  scored.sort((a, b) => (b.expectedValueScore ?? 0) - (a.expectedValueScore ?? 0) || b.priority - a.priority);
  const primaryFunnel = scored[0]?.funnel ?? null;
  const bestHourIst =
    (primaryFunnel ? optimalTiming[primaryFunnel]?.hours?.[0] : undefined) ??
    (typeof psychFeatures.preferredIstHour === 'number' ? psychFeatures.preferredIstHour : null);

  return {
    primaryFunnel,
    bestHourIst,
    recommendations: scored.slice(0, 7),
    activeSignals,
  };
}
