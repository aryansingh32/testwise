/**
 * Psychology Profiler — Ethical, consent-respecting behavioral understanding.
 * Runs strictly on-device without calling admin-restricted endpoints.
 */
import type { PetBehaviorProfile, PetContextDto, UserPsychologyProfile } from '@testwise/shared';
import { storage } from '../lib/storage';

export const TRAIT_NAMES = [
  'openness',
  'conscientiousness',
  'extraversion',
  'agreeableness',
  'neuroticism',
  'competitiveness',
  'lossAversion',
  'instantGratification',
] as const;

type TraitName = (typeof TRAIT_NAMES)[number];

export interface PetConsentOptions {
  personalizationConsent?: boolean;
  telemetryConsent?: boolean;
}

interface BehavioralSignals {
  streakActive: boolean;
  streakAtRisk: boolean;
  mistakesCount: number;
  mistakesVisits: number;
  bookmarkedCount: number;
  expiringEnrollments: number;
  discountEventClicks: number;
  topupVisits: number;
  coinStage: number;
  duelActions: number;
  rewardVisits: number;
  avgDwellSec: number;
  dailyRewardClaimable: boolean;
}

interface BehavioralFeatures {
  rfm: {
    recencyDays: number | null;
    accountAgeDays: number | null;
    frequencyPerWeek: number;
    monetaryLifetime: number;
    paidOrdersCount: number;
  };
  engagement: { sessionLengthAvg: number; petInteractionRate: number; featureAdoption: number };
  skill: { accuracyTrend: number; ratingTrend: number; duelWinRate: number | null; hasMatchHistory: boolean };
  social: { referralCount: number; duelFrequency: number; sharingRate: number };
  pet: { dismissalRate: number; clickThroughRate: number; conversionRate: number; preferredActions: string[] };
  signals?: BehavioralSignals;
  psychology: Record<TraitName, number>;
}

const DYNAMIC_SEGMENTS = new Set<string>([
  'newly_registered',
  'beginner_needs_guidance',
  'returning',
  'experienced',
  'active_free_learner',
  'unfinished_activity',
  'exam_specific',
  'premium_interested',
  'first_time_customer',
  'existing_customer',
  'topup_explorer',
  'referral_participant',
  'eligible_rewarded_ad',
  'pending_support',
  'event_interested',
  'inactive',
  'promotions_opted_out',
]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function neutralTraits(overrides?: Partial<Record<TraitName, number>>): Record<TraitName, number> {
  return {
    openness: overrides?.openness ?? 0.5,
    conscientiousness: overrides?.conscientiousness ?? 0.5,
    extraversion: overrides?.extraversion ?? 0.5,
    agreeableness: overrides?.agreeableness ?? 0.5,
    neuroticism: overrides?.neuroticism ?? 0.5,
    competitiveness: overrides?.competitiveness ?? 0.5,
    lossAversion: overrides?.lossAversion ?? 0.5,
    instantGratification: overrides?.instantGratification ?? 0.5,
  };
}

/** Creates complete finite defaults for BehavioralFeatures without fabricated placeholders. */
export function createDefaultBehavioralFeatures(
  traits?: Partial<Record<TraitName, number>>,
): BehavioralFeatures {
  return {
    rfm: { recencyDays: null, accountAgeDays: null, frequencyPerWeek: 0, monetaryLifetime: 0, paidOrdersCount: 0 },
    engagement: { sessionLengthAvg: 0, petInteractionRate: 0, featureAdoption: 0 },
    skill: { accuracyTrend: 0, ratingTrend: 0, duelWinRate: null, hasMatchHistory: false },
    social: { referralCount: 0, duelFrequency: 0, sharingRate: 0 },
    pet: { dismissalRate: 0, clickThroughRate: 0, conversionRate: 0, preferredActions: [] },
    psychology: neutralTraits(traits),
  };
}

/** Computes behavioral features strictly from verified context and local history. */
export function computeBehavioralFeatures(
  ctx: PetContextDto | null,
  behaviorProfile: PetBehaviorProfile | null,
  _petContext: PetContextDto | null,
  consent?: PetConsentOptions,
): BehavioralFeatures {
  if (consent?.personalizationConsent === false) {
    return createDefaultBehavioralFeatures();
  }

  const accountAgeDays =
    typeof ctx?.user.accountAgeDays === 'number' && Number.isFinite(ctx.user.accountAgeDays)
      ? Math.max(0, ctx.user.accountAgeDays)
      : null;
  const testsCompleted = ctx?.learning.testsCompleted ?? 0;
  const walletEnabled = ctx?.wallet.enabled ?? false;
  const referralFriends = ctx?.referral.totalFriends ?? 0;
  const daysSinceActive =
    ctx?.learning.daysSinceLastActivity !== undefined ? ctx.learning.daysSinceLastActivity : null;
  const duelEnabled = ctx?.duels.enabled ?? false;

  const arenaVisits = behaviorProfile?.routeVisits['/arena'] ?? 0;
  const homeVisits = behaviorProfile?.routeVisits['/home'] ?? 0;

  const totalDismissals = Object.values(behaviorProfile?.dismissalCounts ?? {}).reduce((a, b) => a + b, 0);
  const totalInteractions = behaviorProfile?.interactionCounts?.reduce((a, b) => a + b, 0) ?? 0;
  const totalExposures = totalInteractions + totalDismissals;
  const dismissalRate = totalExposures > 0 ? clamp(totalDismissals / totalExposures, 0, 1) : 0;

  const recommendationsFollowed = behaviorProfile?.recommendationFollows ?? 0;
  const recommendationsShown = behaviorProfile?.recommendationShows ?? 0;
  const clickThroughRate = recommendationsShown > 0 ? clamp(recommendationsFollowed / recommendationsShown, 0, 1) : 0;

  const conversions = behaviorProfile?.conversions ?? 0;
  const conversionRate = recommendationsFollowed > 0 ? clamp(conversions / recommendationsFollowed, 0, 1) : 0;

  const actionCounts = behaviorProfile?.actionCounts ?? {};
  const preferredActions = Object.entries(actionCounts)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 5)
    .map(([action]) => action);

  const frequencyPerWeek =
    accountAgeDays !== null
      ? accountAgeDays >= 7
        ? testsCompleted / (accountAgeDays / 7)
        : testsCompleted
      : 0;
  const paidOrdersCount = ctx?.commerce?.paidOrdersCount ?? 0;
  const monetaryLifetime =
    walletEnabled && ctx?.commerce?.lastOrder?.status === 'PAID'
      ? Math.max(0, ctx.commerce.lastOrder.amountPaise / 100)
      : 0;

  const sessionLengthAvg =
    typeof behaviorProfile?.avgSessionLengthMs === 'number' &&
    Number.isFinite(behaviorProfile.avgSessionLengthMs) &&
    behaviorProfile.avgSessionLengthMs > 0
      ? behaviorProfile.avgSessionLengthMs
      : 0;
  const petInteractionRate = homeVisits > 0 ? clamp(totalInteractions / homeVisits, 0, 1) : 0;
  const featureAdoption = clamp(Object.keys(behaviorProfile?.routeVisits ?? {}).length / 10, 0, 1);

  const accuracyTrend = behaviorProfile?.accuracyTrend ?? 0;
  const ratingTrend = behaviorProfile?.ratingTrend ?? 0;
  const duelWins = ctx?.duels.wins ?? 0;
  const duelLosses = ctx?.duels.losses ?? 0;
  const duelDraws = ctx?.duels.draws ?? 0;
  const duelsPlayed = duelWins + duelLosses + duelDraws;
  const duelWinRate = duelsPlayed > 0 ? duelWins / duelsPlayed : null;

  const duelFrequency =
    duelEnabled && arenaVisits > 0 && accountAgeDays !== null
      ? arenaVisits / Math.max(1, accountAgeDays / 7)
      : 0;
  const sharingRate = totalInteractions > 0 ? clamp((behaviorProfile?.shares ?? 0) / totalInteractions, 0, 1) : 0;
  const routeVisits = behaviorProfile?.routeVisits ?? {};
  const anchorClicks = behaviorProfile?.anchorClicks ?? {};

  const signals: BehavioralSignals = {
    streakActive: (ctx?.user.streakDays ?? 0) > 0,
    streakAtRisk: (ctx?.user.streakDays ?? 0) > 0 && ctx?.user.goalCompletedToday === false,
    mistakesCount: ctx?.learning.mistakesCount ?? 0,
    mistakesVisits: (routeVisits['/mistakes'] ?? 0) + (routeVisits['/analysis'] ?? 0) + (anchorClicks['home.mistakes'] ?? 0),
    bookmarkedCount: ctx?.commerce?.bookmarkedSeries?.length ?? 0,
    expiringEnrollments: ctx?.commerce?.expiringEnrollments?.length ?? 0,
    discountEventClicks:
      (anchorClicks['store.events'] ?? 0) +
      (anchorClicks['series.coupon'] ?? 0) +
      (anchorClicks['series.bookmark'] ?? 0),
    topupVisits: (behaviorProfile?.topupVisits ?? 0) + (routeVisits['/wallet/topup'] ?? 0) + (anchorClicks['home.coins'] ?? 0),
    coinStage: behaviorProfile?.coinStage ?? 0,
    duelActions:
      (behaviorProfile?.arenaActions ?? 0) +
      (anchorClicks['duel.find'] ?? 0) +
      (anchorClicks['coin.offers'] ?? 0) +
      duelsPlayed,
    rewardVisits:
      (routeVisits['/wallet/rewards'] ?? 0) +
      (anchorClicks['home.rewards'] ?? 0) +
      (anchorClicks['home.rewards_claim'] ?? 0),
    avgDwellSec: ctx?.intelligenceHints?.activeSignals?.avgPageDwellSec ?? 0,
    dailyRewardClaimable: Boolean(ctx?.dailyRewards?.dailyClaimable),
  };

  const baseFeatures: BehavioralFeatures = {
    rfm: {
      recencyDays: daysSinceActive,
      accountAgeDays,
      frequencyPerWeek,
      monetaryLifetime,
      paidOrdersCount,
    },
    engagement: { sessionLengthAvg, petInteractionRate, featureAdoption },
    skill: { accuracyTrend, ratingTrend, duelWinRate, hasMatchHistory: duelsPlayed > 0 },
    social: { referralCount: referralFriends, duelFrequency, sharingRate },
    pet: { dismissalRate, clickThroughRate, conversionRate, preferredActions },
    signals,
    psychology: neutralTraits(),
  };
  baseFeatures.psychology = inferTraits(baseFeatures);
  return baseFeatures;
}

/**
 * Infers non-exploitative behavioral tendencies from verified route, practice,
 * duel, bookmark, and streak signals.
 */
export function inferTraits(features: BehavioralFeatures): Record<TraitName, number> {
  const traits = neutralTraits();
  const sig = features.signals;

  traits.openness = clamp(
    0.35 +
      features.engagement.featureAdoption * 0.3 +
      (features.pet.preferredActions.includes('explore') ? 0.2 : 0) +
      (features.rfm.frequencyPerWeek > 2 ? 0.1 : 0),
    0,
    1,
  );

  traits.conscientiousness = clamp(
    0.35 +
      (features.rfm.frequencyPerWeek > 1 ? 0.2 : 0) +
      (features.engagement.sessionLengthAvg > 600_000 ? 0.15 : 0) +
      (features.skill.accuracyTrend > 0 ? 0.15 : 0) +
      (features.rfm.recencyDays !== null && features.rfm.recencyDays <= 1 ? 0.1 : 0),
    0,
    1,
  );

  traits.extraversion = clamp(
    0.35 +
      (features.social.duelFrequency > 0.5 ? 0.25 : 0) +
      (features.social.referralCount > 0 ? 0.2 : 0) +
      (features.social.sharingRate > 0.1 ? 0.15 : 0) +
      (features.pet.preferredActions.includes('duel') ? 0.1 : 0),
    0,
    1,
  );

  traits.agreeableness = clamp(
    0.35 +
      (features.social.referralCount > 2 ? 0.25 : 0) +
      (features.pet.clickThroughRate > 0.3 ? 0.15 : 0) +
      (features.pet.conversionRate > 0.2 ? 0.1 : 0),
    0,
    1,
  );

  traits.neuroticism = clamp(
    0.3 +
      (features.rfm.recencyDays !== null && features.rfm.recencyDays > 3 ? 0.2 : 0) +
      (features.pet.dismissalRate > 0.5 ? 0.2 : 0) +
      (features.skill.hasMatchHistory && features.skill.duelWinRate !== null && features.skill.duelWinRate < 0.3 ? 0.15 : 0),
    0,
    1,
  );

  traits.competitiveness = clamp(
    0.35 +
      (features.skill.ratingTrend > 0 ? 0.25 : 0) +
      (features.rfm.frequencyPerWeek > 3 ? 0.2 : 0) +
      (features.pet.preferredActions.includes('contest') ? 0.15 : 0) +
      (features.pet.preferredActions.includes('duel') ? 0.15 : 0),
    0,
    1,
  );

  traits.lossAversion = clamp(
    0.32 +
      (sig?.streakActive && sig?.streakAtRisk ? 0.16 : sig?.streakActive ? 0.08 : 0) +
      (sig && (sig.mistakesCount > 0 || sig.mistakesVisits > 0)
        ? Math.min(0.18, 0.06 + sig.mistakesVisits * 0.04)
        : 0) +
      (sig && (sig.bookmarkedCount > 0 || sig.expiringEnrollments > 0) ? 0.14 : 0) +
      (sig && sig.discountEventClicks > 0 ? Math.min(0.12, sig.discountEventClicks * 0.04) : 0) -
      (features.pet.dismissalRate > 0.45 ? 0.08 : 0),
    0.1,
    0.95,
  );

  traits.instantGratification = clamp(
    0.32 +
      (sig && sig.duelActions > 0 ? Math.min(0.22, sig.duelActions * 0.04) : 0) +
      (sig && (sig.rewardVisits > 0 || sig.dailyRewardClaimable) ? 0.12 : 0) +
      (sig && (sig.topupVisits > 0 || sig.coinStage >= 2) ? Math.min(0.16, 0.08 + sig.topupVisits * 0.04) : 0) +
      (features.engagement.sessionLengthAvg > 0 && features.engagement.sessionLengthAvg < 300_000
        ? 0.1
        : sig && sig.avgDwellSec > 0 && sig.avgDwellSec < 45
          ? 0.08
          : 0) +
      (features.pet.clickThroughRate > 0.25 ? 0.06 : 0),
    0.1,
    0.95,
  );

  return traits;
}

/**
 * Recomputes active behavioral segments while pruning stale lifecycle tags
 * (`newly_registered`, `inactive`, etc.) instead of monotonically accumulating forever.
 */
export function assignSegments(
  traits: Record<TraitName, number>,
  features: BehavioralFeatures,
  existingSegments: string[] = [],
  ctx: PetContextDto | null = null,
): string[] {
  const segments = new Set<string>(existingSegments.filter((seg) => !DYNAMIC_SEGMENTS.has(seg)));

  if (features.rfm.accountAgeDays !== null && features.rfm.accountAgeDays <= 3) {
    segments.add('newly_registered');
  }

  if (ctx ? ctx.learning.testsCompleted < 2 : features.rfm.frequencyPerWeek === 0 && features.rfm.paidOrdersCount === 0) {
    segments.add('beginner_needs_guidance');
  }

  if (features.rfm.recencyDays !== null && features.rfm.recencyDays >= 4) {
    segments.add('inactive');
  } else if (
    (features.rfm.recencyDays !== null && features.rfm.recencyDays >= 1) ||
    (traits.conscientiousness > 0.7 && features.rfm.recencyDays !== null && features.rfm.recencyDays <= 1)
  ) {
    segments.add('returning');
  }

  if ((ctx?.learning.testsCompleted ?? 0) >= 5 || (ctx?.user.level ?? 0) >= 4 || (traits.competitiveness > 0.7 && features.skill.ratingTrend > 0)) {
    segments.add('experienced');
  }

  if (
    features.rfm.paidOrdersCount === 0 &&
    ((ctx?.learning.testsCompleted ?? 0) >= 2 || traits.conscientiousness > 0.65)
  ) {
    segments.add('active_free_learner');
  }

  if (ctx?.learning.unfinishedAttempt || (ctx?.learning.enrolledSeries && ctx.learning.enrolledSeries.completedTests < ctx.learning.enrolledSeries.totalTests)) {
    segments.add('unfinished_activity');
  }

  if ((ctx?.user.examNames.length ?? 0) > 0) {
    segments.add('exam_specific');
  }

  if (traits.openness > 0.65 && features.engagement.featureAdoption > 0.4) {
    segments.add('premium_interested');
  }

  if (features.rfm.paidOrdersCount === 1) {
    segments.add('first_time_customer');
  } else if (features.rfm.paidOrdersCount >= 2) {
    segments.add('existing_customer');
  }

  if (
    (ctx ? ctx.referral.enabled : true) &&
    ((traits.extraversion > 0.65 && features.social.referralCount > 0) ||
      (ctx?.referral.totalFriends ?? 0) > 0 ||
      (ctx?.referral.pendingFriends ?? 0) > 0)
  ) {
    segments.add('referral_participant');
  }

  if ((ctx?.support.openTicketsCount ?? 0) > 0) {
    segments.add('pending_support');
  }

  if (
    (ctx?.competitions.upcomingRegistered.length ?? 0) > 0 ||
    (traits.competitiveness > 0.65 && (features.skill.ratingTrend > 0 || features.social.duelFrequency > 0))
  ) {
    segments.add('event_interested');
  }

  return Array.from(segments);
}

/**
 * Computes readiness-based action propensity without manipulative urgency traits.
 */
export function computeRevenuePropensity(
  traits: Record<TraitName, number>,
  features: BehavioralFeatures,
  ctx: PetContextDto | null,
  consent?: PetConsentOptions,
): UserPsychologyProfile['revenuePropensity'] {
  const walletEnabled = ctx?.wallet.enabled ?? false;
  const canMinorTopUp = !(ctx?.user.isMinor && ctx?.user.minorTopUpAllowed === false);
  const canMinorPaid = !(ctx?.user.isMinor && ctx?.user.minorPaidEntryAllowed === false);
  const topupEnabled = Boolean(walletEnabled && ctx?.wallet.topUpEnabled && canMinorTopUp);
  const contestsEnabled = Boolean(
    ctx?.competitions.featuredContests?.some(
      (c) => !c.registered && c.eligible === true && (c.entryMode === 'FREE' || canMinorPaid),
    ),
  );
  const duelsEnabled = Boolean(ctx?.duels.enabled);
  const seriesEnabled = Boolean(walletEnabled && (ctx?.commerce?.recommendedSeries?.length ?? 0) > 0);
  const referralsEnabled = Boolean(ctx?.referral.enabled);

  if (consent?.personalizationConsent === false) {
    return {
      topupProbability: topupEnabled ? 0.5 : 0,
      contestEntryProbability: contestsEnabled ? 0.5 : 0,
      duelProbability: duelsEnabled ? 0.5 : 0,
      seriesPurchaseProbability: seriesEnabled ? 0.5 : 0,
      referralProbability: referralsEnabled ? 0.5 : 0,
      ltvPrediction: 0,
    };
  }

  const baseTopup = traits.conscientiousness * 0.4 + traits.competitiveness * 0.35 + traits.openness * 0.25;
  const baseContest = traits.competitiveness * 0.5 + traits.extraversion * 0.25 + traits.conscientiousness * 0.25;
  const baseDuel = traits.competitiveness * 0.45 + traits.extraversion * 0.35 + traits.openness * 0.2;
  const baseSeries = traits.conscientiousness * 0.5 + traits.openness * 0.35 + traits.agreeableness * 0.15;
  const baseReferral = traits.extraversion * 0.5 + traits.agreeableness * 0.35 + traits.openness * 0.15;

  const topupProbability = topupEnabled && (ctx?.learning.testsCompleted ?? 0) > 0
    ? clamp(baseTopup + (features.rfm.paidOrdersCount > 0 ? 0.1 : 0), 0, 1)
    : 0;
  const contestEntryProbability = contestsEnabled
    ? clamp(baseContest + (features.skill.duelWinRate ?? 0) * 0.15, 0, 1)
    : 0;
  const duelProbability = duelsEnabled
    ? clamp(baseDuel + Math.min(0.2, features.social.duelFrequency * 0.2), 0, 1)
    : 0;
  const seriesPurchaseProbability = seriesEnabled
    ? clamp(baseSeries + features.engagement.featureAdoption * 0.15, 0, 1)
    : 0;
  const referralProbability = referralsEnabled
    ? clamp(baseReferral + (features.social.referralCount > 0 ? 0.15 : 0), 0, 1)
    : 0;

  const ltvPrediction =
    features.rfm.monetaryLifetime +
    features.rfm.frequencyPerWeek * 25 +
    referralProbability * 50;

  return {
    topupProbability,
    contestEntryProbability,
    duelProbability,
    seriesPurchaseProbability,
    referralProbability,
    ltvPrediction,
  };
}

/**
 * Computes current motivational/contextual state (never emits exploitative `low_balance` signals).
 */
export function computeCurrentState(
  _traits: Record<TraitName, number>,
  features: BehavioralFeatures,
  ctx: PetContextDto | null,
  consent?: PetConsentOptions,
): UserPsychologyProfile['currentState'] {
  if (consent?.personalizationConsent === false) {
    return {
      motivationLevel: 'medium',
      frustrationLevel: 0,
      confidenceLevel: 0.5,
      urgencySignals: [],
    };
  }

  let motivationLevel: 'low' | 'medium' | 'high' = 'medium';
  if (features.rfm.recencyDays === 0 && features.rfm.frequencyPerWeek > 2) motivationLevel = 'high';
  else if (features.rfm.recencyDays !== null && features.rfm.recencyDays > 2) motivationLevel = 'low';

  let frustrationLevel = 0;
  frustrationLevel += features.pet.dismissalRate * 0.35;
  frustrationLevel += features.skill.accuracyTrend < -0.1 ? 0.25 : 0;
  frustrationLevel += features.rfm.recencyDays !== null && features.rfm.recencyDays > 1 && features.rfm.recencyDays <= 3 ? 0.15 : 0;
  if (features.skill.hasMatchHistory && features.skill.duelWinRate !== null && features.skill.duelWinRate < 0.3) {
    frustrationLevel += 0.15;
  }
  frustrationLevel = clamp(frustrationLevel, 0, 1);

  let confidenceLevel = 0.5;
  if (features.skill.accuracyTrend > 0.1) confidenceLevel += 0.2;
  if (features.skill.ratingTrend > 0) confidenceLevel += 0.15;
  if (features.skill.hasMatchHistory && features.skill.duelWinRate !== null && features.skill.duelWinRate > 0.5) {
    confidenceLevel += 0.15;
  }
  confidenceLevel = clamp(confidenceLevel, 0, 1);

  const urgencySignals: string[] = [];
  if (ctx?.competitions.upcomingRegistered.some((c) => c.minutesUntilStart <= 60)) {
    urgencySignals.push('contest_starting_soon');
  }
  if ((ctx?.user.streakDays ?? 0) > 0 && !ctx?.user.goalCompletedToday) {
    urgencySignals.push('streak_at_risk');
  }
  if (ctx?.dailyRewards?.dailyClaimable) {
    urgencySignals.push('daily_reward_ready');
  }
  if ((ctx?.learning.mistakesCount ?? 0) > 5) {
    urgencySignals.push('mistakes_pending');
  }

  return {
    motivationLevel,
    frustrationLevel,
    confidenceLevel,
    urgencySignals,
  };
}

/**
 * Main entry point: builds a consent-respecting behavioral profile locally.
 */
export function buildPsychologyProfile(
  ctx: PetContextDto | null,
  behaviorProfile: PetBehaviorProfile | null,
  existingProfile: UserPsychologyProfile | null,
  consent?: PetConsentOptions,
): UserPsychologyProfile {
  if (consent?.personalizationConsent === false) {
    const neutral = neutralTraits();
    const neutralFeatures = createDefaultBehavioralFeatures(neutral);
    return {
      userId: ctx?.user.id ?? existingProfile?.userId ?? 'unknown',
      traits: neutral,
      segments: [],
      revenuePropensity: computeRevenuePropensity(neutral, neutralFeatures, ctx, consent),
      currentState: computeCurrentState(neutral, neutralFeatures, ctx, consent),
      updatedAt: Date.now(),
      version: (existingProfile?.version ?? 0) + 1,
    };
  }

  const features = computeBehavioralFeatures(ctx, behaviorProfile, ctx, consent);
  const traits = inferTraits(features);
  const segments = assignSegments(traits, features, existingProfile?.segments ?? [], ctx);
  const revenuePropensity = computeRevenuePropensity(traits, features, ctx, consent);
  const currentState = computeCurrentState(traits, features, ctx, consent);

  return {
    userId: ctx?.user.id ?? 'unknown',
    traits,
    segments,
    revenuePropensity,
    currentState,
    updatedAt: Date.now(),
    version: (existingProfile?.version ?? 0) + 1,
  };
}

function rebalancePropensityWithoutContext(
  prev: UserPsychologyProfile['revenuePropensity'],
  prevTraits: Record<TraitName, number>,
  nextTraits: Record<TraitName, number>,
): UserPsychologyProfile['revenuePropensity'] {
  const deltaComp = nextTraits.competitiveness - prevTraits.competitiveness;
  const deltaCons = nextTraits.conscientiousness - prevTraits.conscientiousness;
  const deltaOpen = nextTraits.openness - prevTraits.openness;
  const deltaExtra = nextTraits.extraversion - prevTraits.extraversion;
  const deltaAgree = nextTraits.agreeableness - prevTraits.agreeableness;

  const shift = (cur: number, delta: number) => (cur > 0 ? clamp(cur + delta, 0, 1) : 0);

  return {
    topupProbability: shift(prev.topupProbability, deltaCons * 0.4 + deltaComp * 0.35 + deltaOpen * 0.25),
    contestEntryProbability: shift(prev.contestEntryProbability, deltaComp * 0.5 + deltaExtra * 0.25 + deltaCons * 0.25),
    duelProbability: shift(prev.duelProbability, deltaComp * 0.45 + deltaExtra * 0.35 + deltaOpen * 0.2),
    seriesPurchaseProbability: shift(prev.seriesPurchaseProbability, deltaCons * 0.5 + deltaOpen * 0.35 + deltaAgree * 0.15),
    referralProbability: shift(prev.referralProbability, deltaExtra * 0.5 + deltaAgree * 0.35 + deltaOpen * 0.15),
    ltvPrediction: prev.ltvPrediction,
  };
}

/**
 * Updates profile incrementally on significant events without wiping `revenuePropensity`
 * when `ctx` is omitted, and prunes `inactive` on live engagement.
 */
export function updateProfileIncrementally(
  currentProfile: UserPsychologyProfile,
  eventType: string,
  _eventData: Record<string, unknown> = {},
  ctx: PetContextDto | null = null,
  consent?: PetConsentOptions,
): UserPsychologyProfile {
  if (consent?.personalizationConsent === false) {
    const neutral = neutralTraits();
    const neutralFeatures = createDefaultBehavioralFeatures(neutral);
    return {
      ...currentProfile,
      traits: neutral,
      segments: [],
      revenuePropensity: computeRevenuePropensity(neutral, neutralFeatures, ctx, consent),
      currentState: computeCurrentState(neutral, neutralFeatures, ctx, consent),
      updatedAt: Date.now(),
      version: currentProfile.version + 1,
    };
  }

  const updatedTraits = {
    ...currentProfile.traits,
  };
  const learningRate = 0.05;

  switch (eventType) {
    case 'contest_won':
      updatedTraits.competitiveness = clamp(updatedTraits.competitiveness + learningRate, 0, 1);
      break;
    case 'contest_lost':
      updatedTraits.neuroticism = clamp(updatedTraits.neuroticism + learningRate * 0.5, 0, 1);
      break;
    case 'duel_won':
      updatedTraits.competitiveness = clamp(updatedTraits.competitiveness + learningRate, 0, 1);
      updatedTraits.extraversion = clamp(updatedTraits.extraversion + learningRate, 0, 1);
      updatedTraits.instantGratification = clamp(updatedTraits.instantGratification + learningRate * 0.6, 0.1, 0.95);
      break;
    case 'referral_completed':
      updatedTraits.extraversion = clamp(updatedTraits.extraversion + learningRate, 0, 1);
      updatedTraits.agreeableness = clamp(updatedTraits.agreeableness + learningRate, 0, 1);
      break;
    case 'daily_goal_completed':
      updatedTraits.conscientiousness = clamp(updatedTraits.conscientiousness + learningRate, 0, 1);
      break;
    case 'streak_broken':
      updatedTraits.neuroticism = clamp(updatedTraits.neuroticism + learningRate, 0, 1);
      updatedTraits.lossAversion = clamp(updatedTraits.lossAversion + learningRate * 0.8, 0.1, 0.95);
      break;
    case 'mistakes_reviewed':
      updatedTraits.conscientiousness = clamp(updatedTraits.conscientiousness + learningRate * 0.6, 0, 1);
      updatedTraits.lossAversion = clamp(updatedTraits.lossAversion + learningRate * 0.6, 0.1, 0.95);
      break;
    case 'coin_shortfall':
    case 'reward_claimed':
    case 'topup_completed':
      updatedTraits.instantGratification = clamp(updatedTraits.instantGratification + learningRate * 0.8, 0.1, 0.95);
      break;
    case 'pet_dismissed':
      updatedTraits.neuroticism = clamp(updatedTraits.neuroticism + learningRate * 0.5, 0, 1);
      updatedTraits.instantGratification = clamp(updatedTraits.instantGratification - learningRate * 0.3, 0.1, 0.95);
      break;
    case 'recommendation_followed':
      updatedTraits.agreeableness = clamp(updatedTraits.agreeableness + learningRate, 0, 1);
      updatedTraits.openness = clamp(updatedTraits.openness + learningRate * 0.5, 0, 1);
      updatedTraits.instantGratification = clamp(updatedTraits.instantGratification + learningRate * 0.3, 0.1, 0.95);
      break;
  }

  const activeFeatures = ctx
    ? computeBehavioralFeatures(ctx, null, ctx, consent)
    : {
        ...createDefaultBehavioralFeatures(updatedTraits),
        rfm: {
          recencyDays: 0,
          accountAgeDays: null,
          frequencyPerWeek: 0,
          monetaryLifetime: 0,
          paidOrdersCount: 0,
        },
      };

  const segments = ctx
    ? assignSegments(updatedTraits, activeFeatures, currentProfile.segments, ctx)
    : currentProfile.segments.filter((s) => s !== 'inactive');

  const revenuePropensity = ctx
    ? computeRevenuePropensity(updatedTraits, activeFeatures, ctx, consent)
    : rebalancePropensityWithoutContext(currentProfile.revenuePropensity, currentProfile.traits, updatedTraits);

  return {
    ...currentProfile,
    traits: updatedTraits,
    segments,
    revenuePropensity,
    currentState: currentProfile.currentState,
    updatedAt: Date.now(),
    version: currentProfile.version + 1,
  };
}

function psychologyStorageKey(userId: string): string {
  return `pet:psychology:${userId}`;
}

/** Clears locally persisted psychology profile when personalization consent is revoked. */
export async function clearPsychologyProfile(userId: string): Promise<void> {
  if (!userId || userId === 'unknown') return;
  await storage.remove(psychologyStorageKey(userId)).catch(() => undefined);
}

/** Loads cached psychology profile strictly from local storage (never calls admin endpoints). */
export async function fetchPsychologyProfile(
  userId: string,
  consent?: PetConsentOptions,
): Promise<UserPsychologyProfile | null> {
  if (!userId) return null;
  if (consent?.personalizationConsent === false) {
    await clearPsychologyProfile(userId);
    return null;
  }
  try {
    const raw = await storage.get(psychologyStorageKey(userId));
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && typeof (parsed as UserPsychologyProfile).userId === 'string') {
        return parsed as UserPsychologyProfile;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Persists psychology profile strictly locally (never calls student PUT /v1/pet/psychology). */
export async function syncPsychologyProfile(
  profile: UserPsychologyProfile,
  consent?: PetConsentOptions,
): Promise<void> {
  if (!profile.userId || profile.userId === 'unknown') return;
  if (consent?.personalizationConsent === false) {
    await storage.remove(psychologyStorageKey(profile.userId)).catch(() => undefined);
    return;
  }
  await storage.set(psychologyStorageKey(profile.userId), JSON.stringify(profile)).catch(() => undefined);
}
