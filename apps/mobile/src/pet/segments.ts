import type { PetContextDto, PetPreferences, PetSegmentId } from '@testwise/shared';
import type { PetBehaviorProfile } from './tracker';

export interface SegmentEvaluation {
  segments: PetSegmentId[];
  reasons: Partial<Record<PetSegmentId, string>>;
}

/**
 * Deterministic, explainable audience segmentation computed strictly from verified
 * backend context, user preferences, and local interaction telemetry.
 */
export function evaluateSegments(
  ctx: PetContextDto | null,
  profile: PetBehaviorProfile | null,
  prefs?: Pick<PetPreferences, 'promotionsDisabled'> | null,
): SegmentEvaluation {
  const segments: PetSegmentId[] = [];
  const reasons: Partial<Record<PetSegmentId, string>> = {};

  const add = (id: PetSegmentId, reason: string) => {
    if (!reasons[id]) {
      segments.push(id);
      reasons[id] = reason;
    }
  };

  if (prefs?.promotionsDisabled) {
    add('promotions_opted_out', 'User disabled promotional messages');
  }
  if (!ctx) return { segments, reasons };

  const accountAgeDays = ctx.user.accountAgeDays ?? (ctx.learning.testsCompleted === 0 && ctx.user.xp < 50 ? 1 : 7);
  const paidOrders = ctx.commerce?.paidOrdersCount ?? 0;

  if (accountAgeDays <= 3) {
    add('newly_registered', `Account age ${accountAgeDays}d <= 3d`);
  }
  if (ctx.learning.testsCompleted < 2) {
    add('beginner_needs_guidance', `${ctx.learning.testsCompleted} completed tests`);
  }
  if (ctx.learning.daysSinceLastActivity !== null && ctx.learning.daysSinceLastActivity >= 4) {
    add('inactive', `${ctx.learning.daysSinceLastActivity}d since last test`);
  } else if (ctx.user.streakDays >= 2 || (ctx.learning.daysSinceLastActivity !== null && ctx.learning.daysSinceLastActivity >= 1)) {
    add('returning', `Streak ${ctx.user.streakDays}d / recent return`);
  }
  if (ctx.learning.testsCompleted >= 5 || ctx.user.level >= 4) {
    add('experienced', `${ctx.learning.testsCompleted} tests, level ${ctx.user.level}`);
  }
  if (ctx.learning.testsCompleted >= 2 && paidOrders === 0) {
    add('active_free_learner', `${ctx.learning.testsCompleted} tests completed with 0 paid orders`);
  }

  const enrolledIncomplete =
    ctx.learning.enrolledSeries && ctx.learning.enrolledSeries.completedTests < ctx.learning.enrolledSeries.totalTests;
  if (ctx.learning.unfinishedAttempt || enrolledIncomplete) {
    add('unfinished_activity', ctx.learning.unfinishedAttempt ? 'Unfinished test attempt' : 'Unfinished enrolled series');
  }

  if (ctx.user.examNames.length > 0) {
    add('exam_specific', `${ctx.user.examNames.length} exam target(s) configured`);
  }

  const storeVisits = profile?.routeVisits['/store'] ?? 0;
  if (
    storeVisits > 0 ||
    (ctx.commerce?.recommendedSeries?.length ?? 0) > 0 && (ctx.learning.testsCompleted >= 1 || profile?.persona === 'scholar')
  ) {
    add('premium_interested', 'Store interest or eligible exam series match');
  }

  if (paidOrders === 1) {
    add('first_time_customer', '1 confirmed paid order');
  } else if (paidOrders >= 2) {
    add('existing_customer', `${paidOrders} confirmed paid orders`);
  }

  if ((profile?.topupVisits ?? 0) > 0 || (profile?.coinStage ?? 0) >= 1) {
    add('topup_explorer', 'Visited coin/top-up surfaces');
  }

  if (ctx.referral.enabled && (ctx.referral.totalFriends > 0 || (ctx.referral.pendingFriends ?? 0) > 0)) {
    add('referral_participant', `${ctx.referral.totalFriends} credited / ${ctx.referral.pendingFriends ?? 0} pending referrals`);
  }

  if (ctx.rewardedAds?.available && ctx.rewardedAds.dailyRemaining > 0 && ctx.rewardedAds.cooldownRemainingSeconds <= 0) {
    add('eligible_rewarded_ad', 'Configured rewarded-ad provider ready');
  }

  if (ctx.support.openTicketsCount > 0) {
    add('pending_support', `${ctx.support.openTicketsCount} open support ticket(s)`);
  }

  if (
    ctx.competitions.upcomingRegistered.length > 0 ||
    (profile?.routeVisits['/arena'] ?? 0) > 0 ||
    profile?.persona === 'competitor'
  ) {
    add('event_interested', 'Arena engagement or upcoming registration');
  }

  return { segments, reasons };
}
