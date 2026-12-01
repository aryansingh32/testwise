import type { PetContextDto } from '@testwise/shared';
import type { PetMicroEvent } from './events';
import type { PetBehaviorProfile } from './tracker';

const commercialRules = new Set([
  'ad_promoted',
  'topup_hint',
  'referral_prompt',
  'coin_stage_intro',
  'duel_invite',
  'campaign_impression',
  'premium_series_viewed',
]);

export interface PromotionGateState {
  enabled: boolean;
  optedOut: boolean;
  route: string;
  context: PetContextDto | null;
  authorized: boolean;
  sessionPromosShown?: number;
  maxPromotionsPerSession?: number;
  maxPromotionsPerDay?: number;
  profile?: PetBehaviorProfile | null;
  quietAfterDismissals?: number;
}

/**
 * Shared eligibility, age-compliance, preference, safety, and frequency gate
 * applied to every commercial or promotional companion candidate.
 */
export function promotionDecision(
  event: PetMicroEvent,
  state: PromotionGateState,
): { allowed: boolean; reason: string; candidate: string } {
  const result = (allowed: boolean, reason: string) => ({ allowed, reason, candidate: event.id });
  const isCommercial = commercialRules.has(event.ruleId);

  // Explicit user-initiated assistance (e.g., user just hit verified coin shortfall on Buy/Join)
  // still respects protected checkout/exam routes and minor payment restrictions.
  if (event.explicitUserIntent) {
    if (/^\/(exam|duels\/play|support|orders\/[^/]+)(\/|$)/.test(state.route)) {
      return result(false, 'protected_task');
    }
    if (
      (event.ruleId === 'coin_shortfall_detected' || event.ruleId === 'topup_hint') &&
      state.context?.user.isMinor &&
      state.context.user.minorTopUpAllowed === false
    ) {
      return result(false, 'minor_restricted');
    }
    return result(true, 'explicit_intent_authorized');
  }

  if (!isCommercial) return result(true, 'noncommercial');
  if (state.optedOut) return result(false, 'user_opt_out');
  if (!state.enabled) return result(false, 'promotion_kill_switch');
  if (/^\/(exam|duels|support|orders|wallet\/topup|settings|onboarding)(\/|$)/.test(state.route)) {
    return result(false, 'protected_task');
  }
  if (!state.context || state.context.learning.testsCompleted === 0) return result(false, 'beginner_journey');
  if (state.context.support.openTicketsCount > 0) return result(false, 'support_pending');

  // Under-18 protection when paid top-ups / paid contests are disallowed.
  const isTopUpOrPaid =
    event.actionRoute?.startsWith('/wallet/topup') ||
    event.ruleId === 'topup_hint' ||
    (event.campaignId && event.actionId === 'SHOW_TOPUP_OPTIONS');
  if (isTopUpOrPaid && state.context.user.isMinor && state.context.user.minorTopUpAllowed === false) {
    return result(false, 'minor_restricted');
  }

  // Respect repeated user dismissals cleanly.
  const cat = event.dismissCategory ?? event.ruleId;
  const dismissals = state.profile?.dismissalCounts?.[cat] ?? 0;
  if (dismissals >= (state.quietAfterDismissals ?? 2)) {
    return result(false, 'dismissal_suppressed');
  }

  if (!state.authorized) return result(false, 'server_eligibility_unverified');

  // Frequency caps across session and daily server usage.
  const sessionCap = state.maxPromotionsPerSession ?? state.context.promotionAuth?.sessionCap ?? 1;
  const dailyCap = state.maxPromotionsPerDay ?? state.context.promotionAuth?.dailyCap ?? 2;
  const usedToday = state.context.promotionAuth?.usedToday ?? 0;
  if ((state.sessionPromosShown ?? 0) >= sessionCap) {
    return result(false, 'session_promo_cap');
  }
  if (usedToday >= dailyCap) {
    return result(false, 'daily_promo_cap');
  }

  return result(true, 'authorized');
}
