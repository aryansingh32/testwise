import {
  petProtectedRoute,
  type PetConfig,
  type PetContextDto,
  type PetPreferences,
  type PetSegmentId,
} from '@testwise/shared';
import type { PetMicroEvent } from './events';
import { promotionDecision } from './promotionPolicy';
import { evaluateSegments } from './segments';
import type { PetBehaviorProfile } from './tracker';

export interface PetDecisionInput {
  candidates: PetMicroEvent[];
  context: PetContextDto | null;
  settings: PetConfig;
  prefs: PetPreferences;
  profile: PetBehaviorProfile | null;
  route: string;
  now?: number;
  isEditableFocused?: boolean;
  unsolicitedShownSession?: number;
  lastUnsolicitedAt?: number;
  sessionPromosShown?: number;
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
}

const SILENCE_SCORE_THRESHOLD = 14;

/**
 * Common deterministic intelligence decision pipeline:
 * safety check -> segmentation -> candidate scoring & commercial gate ->
 * interruption budget check -> ACT or SILENCE (silence is a valid outcome).
 */
export function evaluatePetDecision(input: PetDecisionInput): PetDecisionResult {
  const now = input.now ?? Date.now();
  const seg = evaluateSegments(input.context, input.profile, input.prefs);
  const trace: PetDecisionTraceItem[] = [];

  if (!input.settings.enabled || input.prefs.hidden || input.prefs.paused) {
    return { decision: 'SILENCE', reason: 'companion_disabled_or_paused', segments: seg.segments, selected: null, trace, timestamp: now };
  }
  if (input.isEditableFocused) {
    return { decision: 'SILENCE', reason: 'editable_input_focused', segments: seg.segments, selected: null, trace, timestamp: now };
  }
  if (petProtectedRoute(input.route)) {
    return { decision: 'SILENCE', reason: 'protected_route', segments: seg.segments, selected: null, trace, timestamp: now };
  }

  const maxUnsolicited = input.settings.maxUnsolicitedPerSession ?? 2;
  const minGapMs = (input.settings.minSecondsBetweenUnsolicited ?? 90) * 1000;
  const unsolicitedUsed = input.unsolicitedShownSession ?? 0;
  const elapsedSinceLast = input.lastUnsolicitedAt ? now - input.lastUnsolicitedAt : Infinity;

  const authorized =
    input.settings.promotionsEnabled &&
    Boolean(input.context?.promotionAuth?.authorized) &&
    input.context?.promotionAuth?.cohort !== 'control';

  let best: { event: PetMicroEvent; score: number } | null = null;

  for (const cand of input.candidates) {
    if (cand.expiresAt <= now) {
      trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'expired', score: -1 });
      continue;
    }

    // Explicit user intent (shortfall after Buy/Register tap, payment failure, payment success)
    // bypasses passive unsolicited throttling while still obeying safety gates.
    if (!cand.explicitUserIntent) {
      if (unsolicitedUsed >= maxUnsolicited) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'session_unsolicited_budget_exhausted', score: 0 });
        continue;
      }
      if (elapsedSinceLast < minGapMs && cand.priority < 28) {
        trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: 'unsolicited_interval_cooldown', score: 0 });
        continue;
      }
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
      profile: input.profile,
      quietAfterDismissals: input.settings.quietAfterDismissals,
    });

    if (!gate.allowed) {
      trace.push({ id: cand.id, ruleId: cand.ruleId, eligible: false, reason: gate.reason, score: 0 });
      continue;
    }

    // Score expected customer usefulness vs interruption cost.
    let score = cand.priority;
    if (cand.explicitUserIntent) score += 25;
    if (cand.ruleId === 'unfinished_activity' && input.route === '/home') score += 8;
    if (cand.ruleId === 'competition_urgent') score += 12;
    if (cand.ruleId === 'scroll_discovery') score -= 4;
    const cat = cand.dismissCategory ?? cand.ruleId;
    const pastDismissals = input.profile?.dismissalCounts?.[cat] ?? 0;
    score -= pastDismissals * 12;

    if (score < SILENCE_SCORE_THRESHOLD) {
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
    };
  }

  return {
    decision: 'ACT',
    reason: `selected:${best.event.ruleId}`,
    segments: seg.segments,
    selected: best.event,
    trace,
    timestamp: now,
  };
}
