import { petRouteMode, type PetContextDto } from '@testwise/shared';
import type { PetMicroEvent } from './events';
import type { PetBehaviorProfile } from './tracker';

export const commercialRules = new Set<string>([
  'ad_promoted',
  'topup_hint',
  'topup_pack_compared',
  'referral_prompt',
  'coin_stage_intro',
  'duel_invite',
  'campaign_impression',
  'premium_series_viewed',
  'event_discovered',
  'rewarded_ad_shown',
  // Home promotional, wallet, rewards & spotlight nudges
  'hero_carousel_spotlight',
  'wallet_strip_guidance',
  'tournament_rail_spotlight',
  'rewards_card_guidance',
  'next_goal_guidance',
  'referral_card_guidance',
  // Store promotional, discount & monetization nudges
  'store_carousel_spotlight',
  'store_events_spotlight',
  'store_recommended_nudge',
  'store_offers_savings',
  'store_within_balance',
  'store_recent_resume',
  'store_free_sample_hook',
  // Revenue optimization & monetization campaigns
  'revenue_optimization',
  'topup_conversion_nudge',
  'contest_entry_optimization',
  'duel_matchmaking_nudge',
  'coin_duel_promoted',
  'series_purchase_recommendation',
  'referral_viral_prompt',
  'social_proof_showcase',
  'loss_aversion_trigger',
  'urgency_countdown',
  'personalized_pack_offer',
  'win_probability_boost',
  'referral_milestone_reward',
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
 * Shared eligibility, route-mode, age-compliance, preference, safety, and frequency gate
 * applied to every commercial, promotional, or monetization companion candidate.
 */
export function promotionDecision(
  event: PetMicroEvent,
  state: PromotionGateState,
): { allowed: boolean; reason: string; candidate: string } {
  const result = (allowed: boolean, reason: string) => ({ allowed, reason, candidate: event.id });
  const isCommercial = commercialRules.has(event.ruleId);
  const routeMode = petRouteMode(state.route);

  // Explicit user-initiated assistance (e.g., user just hit verified coin shortfall on Buy/Join)
  // still respects blocked/protected checkout/exam routes and minor payment restrictions.
  if (event.explicitUserIntent) {
    if (routeMode === 'blocked' || /^\/(exam|duels\/play|support|orders\/[^/]+)(\/|$)/.test(state.route)) {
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
  if (
    routeMode === 'blocked' ||
    routeMode === 'quiet_help_only' ||
    /^\/(exam|duels|support|orders|wallet\/topup|settings|onboarding)(\/|$)/.test(state.route)
  ) {
    return result(false, 'protected_task');
  }
  if (!state.context || state.context.learning.testsCompleted === 0) return result(false, 'beginner_journey');
  if (state.context.support.openTicketsCount > 0) return result(false, 'support_pending');

  // Under-18 protection when paid top-ups / paid contests / paid duels are disallowed.
  const isTopUp =
    event.actionRoute?.startsWith('/wallet/topup') ||
    event.secondaryActionRoute?.startsWith('/wallet/topup') ||
    event.ruleId === 'topup_hint' ||
    event.ruleId === 'topup_conversion_nudge' ||
    event.ruleId === 'topup_pack_compared' ||
    event.dismissCategory === 'revenue:topup' ||
    (Boolean(event.campaignId) && event.actionId === 'SHOW_TOPUP_OPTIONS');
  if (isTopUp && state.context.user.isMinor && state.context.user.minorTopUpAllowed === false) {
    return result(false, 'minor_restricted');
  }

  const isPaidArena =
    event.ruleId === 'coin_duel_promoted' ||
    event.actionRoute?.includes('tab=coin') ||
    event.secondaryActionRoute?.includes('tab=coin') ||
    event.dismissCategory === 'revenue:coin_duel' ||
    event.dismissCategory === 'revenue:duel_paid' ||
    (event.ruleId === 'contest_entry_optimization' &&
      !state.context.competitions.featuredContests.some(
        (c) => !c.registered && c.eligible === true && c.entryMode === 'FREE',
      ));
  if (isPaidArena && state.context.user.isMinor && state.context.user.minorPaidEntryAllowed === false) {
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

/** Shared commercial gate helper for rule IDs or full micro-events. */
export function canShowCommercial(
  eventOrRules: PetMicroEvent | Set<string> | string,
  stateOrRuleId: PromotionGateState | string,
  maybeState?: PromotionGateState,
): { allowed: boolean; reason: string; candidate: string } {
  const state = (typeof stateOrRuleId === 'string' ? maybeState : stateOrRuleId) as PromotionGateState;
  if (eventOrRules instanceof Set) {
    const ruleId = typeof stateOrRuleId === 'string' ? stateOrRuleId : 'revenue_optimization';
    if (!eventOrRules.has(ruleId)) return { allowed: true, reason: 'noncommercial', candidate: ruleId };
    return promotionDecision(
      {
        id: ruleId,
        ruleId: ruleId as PetMicroEvent['ruleId'],
        priority: 15,
        dedupeKey: ruleId,
        createdAt: Date.now(),
        expiresAt: Date.now() + 60_000,
        animation: 'Thinking',
        messageEn: '',
        messageHi: '',
      },
      state,
    );
  }
  if (typeof eventOrRules === 'string') {
    return promotionDecision(
      {
        id: eventOrRules,
        ruleId: eventOrRules as PetMicroEvent['ruleId'],
        priority: 15,
        dedupeKey: eventOrRules,
        createdAt: Date.now(),
        expiresAt: Date.now() + 60_000,
        animation: 'Thinking',
        messageEn: '',
        messageHi: '',
      },
      state,
    );
  }
  return promotionDecision(eventOrRules, state);
}
