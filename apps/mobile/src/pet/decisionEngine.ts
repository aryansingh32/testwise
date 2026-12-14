import {
  petArbitrationConfigSchema,
  petProtectedRoute,
  petRouteMatches,
  petRouteMode,
  type BehaviorRule,
  type PetArbitrationConfig,
  type PetConfig,
  type PetContextDto,
  type PetFunnelGoal,
  type PetPreferences,
  type PetSegmentId,
  type UserPsychologyProfile,
} from '@testwise/shared';
import type { PetMicroEvent } from './events';
import { commercialRules, promotionDecision } from './promotionPolicy';
import { evaluateSegments, matchesTargetSegments } from './segments';
import type { PetBehaviorProfile } from './tracker';

export interface PetDecisionInput {
  candidates: PetMicroEvent[];
  context: PetContextDto | null;
  settings: PetConfig;
  prefs: PetPreferences;
  profile: PetBehaviorProfile | null;
  route: string;
  subTab?: string;
  viewState?: string;
  now?: number;
  isEditableFocused?: boolean;
  unsolicitedShownSession?: number;
  lastUnsolicitedAt?: number;
  sessionPromosShown?: number;
  weeklyPromosShown?: number;
  psychologyProfile?: UserPsychologyProfile | null;
  intelligenceHints?: PetContextDto['intelligenceHints'];
}

export interface PetDecisionTraceItem {
  id: string;
  ruleId: string;
  eligible: boolean;
  reason: string;
  score: number;
}

export interface PetDecisionResult {
  decision: 'ACT' | 'SILENCE';
  reason: string;
  segments: PetSegmentId[];
  selected: PetMicroEvent | null;
  trace: PetDecisionTraceItem[];
  timestamp: number;
  matchedRuleIds?: string[];
  assignedVariants?: Record<string, string>;
}

const DEFAULT_ARBITRATION = petArbitrationConfigSchema.parse({});

function getIstTimeParts(nowMs: number): { hour: number; dayOfWeek: number } {
  const ist = new Date(nowMs + 330 * 60_000);
  return { hour: ist.getUTCHours(), dayOfWeek: ist.getUTCDay() };
}

function isWithinQuietHoursIst(hour: number, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

function resolveArbitration(settings: PetConfig, ctx: PetContextDto | null): PetArbitrationConfig {
  const runtimeArb = ctx?.runtimeSettings?.arbitration;
  const cfgArb = settings.arbitration;
  return {
    ...DEFAULT_ARBITRATION,
    ...(cfgArb ?? {}),
    ...(runtimeArb ?? {}),
    recommendationWeights: {
      ...DEFAULT_ARBITRATION.recommendationWeights,
      ...(cfgArb?.recommendationWeights ?? {}),
      ...(runtimeArb?.recommendationWeights ?? {}),
    },
  };
}

function inferCandidateFunnel(cand: PetMicroEvent): PetFunnelGoal | null {
  switch (cand.ruleId) {
    case 'topup_hint':
    case 'topup_conversion_nudge':
    case 'coin_shortfall_detected':
    case 'topup_pack_compared':
    case 'personalized_pack_offer':
      return 'topup';
    case 'series_purchase_recommendation':
    case 'store_recommended_nudge':
    case 'store_offers_savings':
    case 'store_within_balance':
    case 'store_recent_resume':
    case 'store_free_sample_hook':
    case 'store_events_spotlight':
      return 'series_purchase';
    case 'coin_duel_promoted':
      return 'coin_duel';
    case 'quiz_battle_promoted':
    case 'duel_matchmaking_nudge':
      return 'quiz_battle';
    case 'duel_invite':
      return cand.actionRoute?.includes('tab=coin') ? 'coin_duel' : cand.id.startsWith('contest:') ? 'contest' : 'quiz_battle';
    case 'contest_promoted':
    case 'contest_entry_optimization':
    case 'competition_approaching':
    case 'competition_urgent':
    case 'tournament_rail_spotlight':
      return 'contest';
    case 'weak_topic_ready':
    case 'unfinished_activity':
    case 'idle_practice_nudge':
    case 'continue_learning_guidance':
      return 'practice';
    case 'retention_reengagement':
      return 'retention';
    case 'referral_prompt':
    case 'referral_card_guidance':
    case 'referral_viral_prompt':
    case 'referral_milestone_reward':
      return 'referral';
    default:
      if (cand.actionRoute?.startsWith('/wallet/topup')) return 'topup';
      if (cand.actionRoute?.startsWith('/wallet/referral')) return 'referral';
      if (cand.actionRoute?.includes('tab=coin')) return 'coin_duel';
      if (cand.actionRoute?.includes('tab=duels')) return 'quiz_battle';
      if (cand.actionRoute?.startsWith('/tournament/')) return 'contest';
      if (cand.actionRoute?.startsWith('/series/') || cand.actionRoute?.startsWith('/store')) return 'series_purchase';
      return null;
  }
}

function resolveRecommendationWeight(
  cand: PetMicroEvent,
  weights: PetArbitrationConfig['recommendationWeights'],
): number {
  switch (cand.ruleId) {
    case 'unfinished_activity':
      return weights.unfinishedAttempt;
    case 'continue_learning_guidance':
      return cand.id.startsWith('continue:series:') ? weights.enrolledContinuation : weights.unfinishedAttempt;
    case 'weak_topic_ready':
    case 'retention_reengagement':
      return weights.mistakeReview;
    case 'store_events_spotlight':
    case 'store_offers_savings':
    case 'series_purchase_recommendation':
    case 'store_recommended_nudge':
      return weights.activeDiscount;
    case 'store_free_sample_hook':
    case 'store_within_balance':
      return weights.freeSeries;
    case 'competition_approaching':
    case 'competition_urgent':
    case 'tournament_rail_spotlight':
    case 'contest_entry_optimization':
    case 'contest_promoted':
      return weights.upcomingContest;
    case 'duel_invite':
      return cand.id.startsWith('contest:invite:') ? weights.upcomingContest : weights.freeDuel;
    case 'quiz_battle_promoted':
    case 'duel_matchmaking_nudge':
      return weights.freeDuel;
    case 'coin_duel_promoted':
    case 'topup_conversion_nudge':
      return 1.05;
    case 'referral_prompt':
    case 'referral_card_guidance':
    case 'referral_viral_prompt':
    case 'referral_milestone_reward':
      return weights.referral;
    default:
      return 1;
  }
}

export function evaluateBehaviorRuleCondition(
  rule: BehaviorRule,
  route: string,
  segments: PetSegmentId[],
  istTime: { hour: number; dayOfWeek: number },
  profile: PetBehaviorProfile | null,
  psychologyProfile: UserPsychologyProfile | null | undefined,
  personalizationConsent: boolean,
): boolean {
  if (!rule.enabled) return false;
  const cond = rule.condition;
  if (!cond) return true;

  if (cond.segments && cond.segments.length > 0 && !matchesTargetSegments(segments, cond.segments)) {
    return false;
  }

  if (cond.context) {
    if (cond.context.route && !petRouteMatches(cond.context.route, route) && route !== cond.context.route) {
      return false;
    }
    if (cond.context.timeOfDay) {
      const { min, max } = cond.context.timeOfDay;
      const inRange = min <= max ? istTime.hour >= min && istTime.hour <= max : istTime.hour >= min || istTime.hour <= max;
      if (!inRange) return false;
    }
    if (cond.context.dayOfWeek && cond.context.dayOfWeek.length > 0 && !cond.context.dayOfWeek.includes(istTime.dayOfWeek)) {
      return false;
    }
    if (cond.context.recentActions && cond.context.recentActions.length > 0) {
      const combined = new Set([
        ...(profile?.recentTrail ?? []),
        ...Object.keys(profile?.actionCounts ?? {}),
        ...Object.keys(profile?.anchorClicks ?? {}),
      ]);
      if (!cond.context.recentActions.some((act) => combined.has(act))) return false;
    }
  }

  if (cond.userState) {
    if (!personalizationConsent || !psychologyProfile) return false;
    const st = psychologyProfile.currentState;
    if (cond.userState.motivationLevel && st.motivationLevel !== cond.userState.motivationLevel) return false;
    if (
      cond.userState.frustrationLevel &&
      (st.frustrationLevel < cond.userState.frustrationLevel.min || st.frustrationLevel > cond.userState.frustrationLevel.max)
    ) {
      return false;
    }
    if (
      cond.userState.confidenceLevel &&
      (st.confidenceLevel < cond.userState.confidenceLevel.min || st.confidenceLevel > cond.userState.confidenceLevel.max)
    ) {
      return false;
    }
    if (
      cond.userState.urgencySignals &&
      cond.userState.urgencySignals.length > 0 &&
      !cond.userState.urgencySignals.some((sig) => st.urgencySignals.includes(sig))
    ) {
      return false;
    }
  }

  if (cond.traits) {
    if (!personalizationConsent || !psychologyProfile) return false;
    for (const [trait, range] of Object.entries(cond.traits)) {
      if (!range) continue;
      const val = psychologyProfile.traits[trait as keyof UserPsychologyProfile['traits']];
      if (typeof val !== 'number' || val < range.min || val > range.max) return false;
    }
  }

  return true;
}

function mergeDismissalProfile(
  profile: PetBehaviorProfile | null,
  ctx: PetContextDto | null,
): PetBehaviorProfile | null {
  const serverDismissals = ctx?.memory?.dismissalCounts;
  if (!serverDismissals || Object.keys(serverDismissals).length === 0) return profile;
  const mergedCounts: Record<string, number> = { ...(profile?.dismissalCounts ?? {}) };
  for (const [cat, count] of Object.entries(serverDismissals)) {
    if (typeof count === 'number' && Number.isFinite(count) && count > (mergedCounts[cat] ?? 0)) {
      mergedCounts[cat] = Math.floor(count);
    }
  }
  if (!profile) {
    return {
      sessions: ctx?.memory?.sessionsCount ?? 1,
      coinStage: 0,
      routeVisits: {},
      anchorClicks: {},
      topupVisits: 0,
      arenaVisits: 0,
      arenaActions: 0,
      dismissedCategories: {},
      dismissalCounts: mergedCounts,
      clickedAdIds: [],
      recentTrail: [],
      persona: 'newcomer',
      updatedAt: Date.now(),
    };
  }
  return { ...profile, dismissalCounts: mergedCounts };
}

/**
 * Centralized deterministic intelligence decision pipeline:
 * safety & route-mode check -> segmentation & behaviorRules -> quiet-hours / mutual-exclusion /
 * weekly-promo arbitration -> commercial gate -> recommendationWeights scoring -> ACT or SILENCE.
 */
export function evaluatePetDecision(input: PetDecisionInput): PetDecisionResult {
  const now = input.now ?? Date.now();
  const seg = evaluateSegments(input.context, input.profile, input.prefs);
  const trace: PetDecisionTraceItem[] = [];
  const arbitration = resolveArbitration(input.settings, input.context);
  const assignedVariants = input.context?.promotionAuth?.assignedVariants;
  const serverMatchedRuleIds = input.context?.promotionAuth?.matchedRuleIds ?? [];
  const personalizationConsent = input.prefs.personalizationConsent !== false;
  const istTime = getIstTimeParts(now);

  const matchedBehaviorRules = (input.settings.behaviorRules ?? []).filter((r) =>
    evaluateBehaviorRuleCondition(
      r,
      input.route,
      seg.segments,
      istTime,
      input.profile,
      input.psychologyProfile,
      personalizationConsent,
    ),
  );
  const matchedRuleIds = Array.from(
    new Set([...serverMatchedRuleIds, ...matchedBehaviorRules.map((r) => r.id)]),
  );

  const routeMode = petRouteMode(input.route);

  if (!input.settings.enabled || input.prefs.hidden || input.prefs.paused) {
    return {
      decision: 'SILENCE',
      reason: 'companion_disabled_or_paused',
      segments: seg.segments,
      selected: null,
      trace,
      timestamp: now,
      matchedRuleIds,
      assignedVariants,
    };
  }
  if (input.isEditableFocused) {
    return {
      decision: 'SILENCE',
      reason: 'editable_input_focused',
      segments: seg.segments,
      selected: null,
      trace,
      timestamp: now,
      matchedRuleIds,
      assignedVariants,
    };
  }
  if (routeMode === 'blocked' || petProtectedRoute(input.route)) {
    return {
      decision: 'SILENCE',
      reason: 'protected_route',
      segments: seg.segments,
      selected: null,
      trace,
      timestamp: now,
      matchedRuleIds,
      assignedVariants,
    };
  }

  const suppressByRule = matchedBehaviorRules.some((r) => r.action.type === 'suppress_pet');
  const inQuietHours =
    arbitration.respectQuietHours &&
    isWithinQuietHoursIst(istTime.hour, arbitration.quietHoursStartIst, arbitration.quietHoursEndIst);
  const memorySuppressedMs = input.context?.memory?.suppressedUntil
    ? Date.parse(input.context.memory.suppressedUntil)
    : NaN;
  const isMemorySuppressed = Number.isFinite(memorySuppressedMs) && memorySuppressedMs > now;

  const maxUnsolicited = input.settings.maxUnsolicitedPerSession ?? 2;
  const minGapMs = (input.settings.minSecondsBetweenUnsolicited ?? 90) * 1000;
  const mutualExclusionMs = arbitration.mutualExclusionWindowSeconds * 1000;
  const serverLastProactiveMs = input.context?.memory?.lastProactiveAt
    ? Date.parse(input.context.memory.lastProactiveAt)
    : NaN;
  const lastProactiveAt = Math.max(
    input.lastUnsolicitedAt ?? 0,
    Number.isFinite(serverLastProactiveMs) ? serverLastProactiveMs : 0,
  );
  const unsolicitedUsed = input.unsolicitedShownSession ?? 0;
  const elapsedSinceLast = lastProactiveAt > 0 ? now - lastProactiveAt : Infinity;

  const authorized =
    input.settings.promotionsEnabled &&
    Boolean(input.context?.promotionAuth?.authorized) &&
    input.context?.promotionAuth?.cohort !== 'control';

  const effectiveProfile = mergeDismissalProfile(input.profile, input.context);
  const weeklyUsed = Math.max(
    input.weeklyPromosShown ?? 0,
    input.context?.promotionAuth?.usedToday ?? 0,
    input.sessionPromosShown ?? 0,
  );
  const hints = input.intelligenceHints ?? input.context?.intelligenceHints;
  const effectiveThreshold =
    personalizationConsent && (input.psychologyProfile?.currentState.frustrationLevel ?? 0) > 0.7
      ? Math.max(arbitration.silenceThreshold, 20)
      : arbitration.silenceThreshold;

  let best: { event: PetMicroEvent; score: number } | null = null;

  for (const cand of input.candidates) {
    if (cand.expiresAt <= now) {
      trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'expired', score: -1 });
      continue;
    }

    if (!cand.explicitUserIntent) {
      if (suppressByRule) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'behavior_rule_suppressed', score: 0 });
        continue;
      }
      if (isMemorySuppressed) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'memory_suppressed_until', score: 0 });
        continue;
      }
      if (inQuietHours) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'quiet_hours_ist', score: 0 });
        continue;
      }
      if (routeMode === 'quiet_help_only' && !['payment_failed', 'payment_succeeded', 'checkout_resumed'].includes(cand.ruleId)) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'quiet_help_only_route', score: 0 });
        continue;
      }
      if (unsolicitedUsed >= maxUnsolicited) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'session_unsolicited_budget_exhausted', score: 0 });
        continue;
      }
      if (elapsedSinceLast < mutualExclusionMs || (elapsedSinceLast < minGapMs && cand.priority < 28)) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'mutual_exclusion_cooldown', score: 0 });
        continue;
      }
    }

    const isCommercial = commercialRules.has(cand.ruleId);
    if (isCommercial && !cand.explicitUserIntent && weeklyUsed >= arbitration.maxWeeklyPromotions) {
      trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'weekly_promo_cap', score: 0 });
      continue;
    }

    const gate = promotionDecision(cand, {
      enabled: input.settings.promotionsEnabled,
      optedOut: Boolean(input.prefs.promotionsDisabled),
      route: input.route,
      context: input.context,
      authorized,
      sessionPromosShown: input.sessionPromosShown ?? 0,
      maxPromotionsPerSession: input.settings.maxPromotionsPerSession,
      maxPromotionsPerDay: input.settings.maxPromotionsPerDay,
      profile: effectiveProfile,
      quietAfterDismissals: input.settings.quietAfterDismissals,
    });

    if (!gate.allowed) {
      trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: gate.reason, score: 0 });
      continue;
    }

    // Enforce assignedVariants for campaign-backed revenue candidates when specified by server.
    if (assignedVariants && cand.campaignId && assignedVariants[cand.campaignId] && cand.id.startsWith('rev:')) {
      const assignedSuffix = `:${assignedVariants[cand.campaignId]}`;
      if (!cand.id.endsWith(assignedSuffix)) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'unassigned_variant', score: 0 });
        continue;
      }
    }

    // Score expected customer usefulness vs interruption cost using centralized weights.
    const weight = resolveRecommendationWeight(cand, arbitration.recommendationWeights);
    let score = cand.priority * weight;
    if (cand.explicitUserIntent) score += 25;
    if (cand.ruleId === 'unfinished_activity' && input.route === '/home') score += 8;
    if (cand.ruleId === 'competition_urgent') score += 12;
    if (cand.ruleId === 'scroll_discovery') score -= 4;

    if (
      serverMatchedRuleIds.includes(cand.ruleId) ||
      (cand.campaignId && serverMatchedRuleIds.includes(cand.campaignId)) ||
      serverMatchedRuleIds.includes(cand.id)
    ) {
      score += 6;
    }

    for (const rule of matchedBehaviorRules) {
      const act = rule.action;
      const matchesAction =
        (act.campaignId && act.campaignId === cand.campaignId) ||
        (act.elementAnchor && act.elementAnchor === cand.scrollAnchorId) ||
        (act.route && act.route === cand.actionRoute) ||
        (act.messageTemplateId && cand.id.includes(act.messageTemplateId));
      if (matchesAction) {
        score += Math.min(15, Math.max(2, rule.priority * 0.25));
      }
    }

    const cat = cand.dismissCategory ?? cand.ruleId;
    const pastDismissals = effectiveProfile?.dismissalCounts?.[cat] ?? 0;
    score -= pastDismissals * 12;

    const candFunnel = inferCandidateFunnel(cand);
    if (hints?.primaryFunnel && candFunnel === hints.primaryFunnel) {
      score += 8;
    }
    if (
      typeof hints?.bestHourIst === 'number' &&
      Math.abs(istTime.hour - hints.bestHourIst) <= 1 &&
      isCommercial
    ) {
      score += 4;
    }
    if (hints?.recommendations?.length && candFunnel) {
      const serverRec = hints.recommendations.find(
        (r) =>
          r.funnel === candFunnel ||
          (cand.campaignId && r.campaignId === cand.campaignId) ||
          (cand.actionRoute && r.route === cand.actionRoute),
      );
      if (serverRec) {
        score += Math.min(12, Math.max(4, Math.round((serverRec.expectedValueScore ?? 1) * 4)));
      }
    }

    if (input.subTab) {
      if ((input.subTab === 'coin' || input.subTab === 'stake_duel') && (candFunnel === 'coin_duel' || candFunnel === 'topup')) score += 8;
      else if ((input.subTab === 'duels' || input.subTab === 'quiz_battle') && candFunnel === 'quiz_battle') score += 8;
      else if ((input.subTab === 'tournaments' || input.subTab === 'test_wars') && candFunnel === 'contest') score += 8;
      else if (input.subTab === 'browse' && candFunnel === 'series_purchase') score += 6;
    }

    if (personalizationConsent && input.psychologyProfile && candFunnel) {
      const rp = input.psychologyProfile.revenuePropensity;
      const prop =
        candFunnel === 'topup'
          ? rp.topupProbability
          : candFunnel === 'contest'
            ? rp.contestEntryProbability
            : candFunnel === 'coin_duel' || candFunnel === 'quiz_battle'
              ? rp.duelProbability
              : candFunnel === 'series_purchase'
                ? rp.seriesPurchaseProbability
                : candFunnel === 'referral'
                  ? rp.referralProbability
                  : 0;
      score += Math.round(prop * 6);
    }

    if (score < effectiveThreshold) {
      trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'below_usefulness_threshold', score });
      continue;
    }

    trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: true, reason: gate.reason, score });
    if (!best || score > best.score) {
      best = { event: cand, score };
    }
  }

  if (!best) {
    return {
      decision: 'SILENCE',
      reason: trace.some((t) => !t.eligible) ? 'all_candidates_suppressed_or_low_value' : 'no_candidates',
      segments: seg.segments,
      selected: null,
      trace,
      timestamp: now,
      matchedRuleIds,
      assignedVariants,
    };
  }

  return {
    decision: 'ACT',
    reason: `selected:${best.event.ruleId}`,
    segments: seg.segments,
    selected: best.event,
    trace,
    timestamp: now,
    matchedRuleIds,
    assignedVariants,
  };
}
