/**
 * Revenue Optimizer — Selects ethical, eligible, consent-respecting actions
 * using verified user readiness, relevance, free/low-friction discovery,
 * positive feedback history, and weighted/assigned variant selection.
 */
import {
  petRouteMatches,
  petRouteMode,
  type ABExperiment,
  type CollectiveLearningModel,
  type MessageTemplate,
  type MessageVariant,
  type PetBehaviorProfile,
  type PetConfig,
  type PetContextDto,
  type PetFunnelGoal,
  type PetMicroEventId,
  type RevenueCampaign,
  type UserPsychologyProfile,
} from '@testwise/shared';
import { storage } from '../lib/storage';
import { createPetRng, type PetRng } from './rng';

export interface RevenueAction {
  id: string;
  type: 'topup' | 'contest_entry' | 'duel' | 'series_purchase' | 'referral' | 'retention' | 'cross_sell';
  funnel: PetFunnelGoal;
  ruleId: PetMicroEventId;
  priority: number;
  expectedRevenue: number;
  confidence: number;
  messageTemplateId: string;
  variantId: string;
  messageEn: string;
  messageHi: string;
  actionRoute: string;
  actionLabelEn: string;
  actionLabelHi: string;
  secondaryActionRoute?: string;
  secondaryActionLabelEn?: string;
  secondaryActionLabelHi?: string;
  scrollAnchorId?: string;
  animation: string;
  campaignId?: string;
  experimentId?: string;
  banditContext?: string;
}

export interface OptimizationContext {
  user: UserPsychologyProfile;
  context: PetContextDto;
  config: PetConfig;
  behaviorProfile: PetBehaviorProfile;
  activeCampaigns: RevenueCampaign[];
  activeExperiments: ABExperiment[];
  collectiveModel: CollectiveLearningModel | null;
  currentRoute: string;
  subTab?: string;
  viewState?: string;
  timeContext: TimeContext;
  personalizationConsent?: boolean;
  promotionsDisabled?: boolean;
  allowBaselineWhenDisabled?: boolean;
}

export interface TimeContext {
  hour: number;
  dayOfWeek: number;
  isWeekend: boolean;
  isPeakHour: boolean;
}

interface CampaignCapRecord {
  lastImpressionAt: number | null;
  dailyDate: string;
  dailyCount: number;
  dismissals: number;
  lastDismissedAt: number | null;
}

type PersistedCampaignCaps = Record<string, CampaignCapRecord>;

const CATEGORY_BY_ACTION_TYPE: Record<RevenueAction['type'], MessageTemplate['category'][]> = {
  topup: ['topup', 'personalized_offer'],
  contest_entry: ['contest'],
  duel: ['duel', 'social_proof'],
  series_purchase: ['series', 'skill_gap'],
  referral: ['referral'],
  retention: ['retention', 'streak_risk'],
  cross_sell: ['personalized_offer', 'series', 'contest'],
};

let capUserId = 'anonymous';
let persistedCaps: PersistedCampaignCaps = {};
const sessionImpressions = new Map<string, number>();

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function capStorageKey(userId: string): string {
  return `pet:rev_caps:${userId}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isMinorTopUpBlocked(ctx: PetContextDto): boolean {
  return Boolean(ctx.user.isMinor && ctx.user.minorTopUpAllowed === false);
}

function isMinorPaidBlocked(ctx: PetContextDto): boolean {
  return Boolean(ctx.user.isMinor && ctx.user.minorPaidEntryAllowed === false);
}

function canRecommendPaidDuel(ctx: PetContextDto): boolean {
  return Boolean(
    ctx.duels.enabled &&
      ctx.duels.paidEnabled &&
      ctx.duels.eligibleForPaid !== false &&
      !isMinorPaidBlocked(ctx) &&
      (ctx.duels.cheapestPaidOffer ? ctx.duels.cheapestPaidOffer.eligible !== false : true),
  );
}

function isPaidDuelCampaign(campaign: RevenueCampaign): boolean {
  return Boolean(
    campaign.id.toLowerCase().includes('coin') ||
      campaign.messageTemplates.some((t) => t.toLowerCase().includes('coin')) ||
      campaign.name.toLowerCase().includes('coin'),
  );
}

function resolveRuleAndFunnel(
  type: RevenueAction['type'],
  actionRoute: string,
  context: PetContextDto,
): { ruleId: PetMicroEventId; funnel: PetFunnelGoal } {
  switch (type) {
    case 'topup':
      return { ruleId: 'topup_conversion_nudge', funnel: 'topup' };
    case 'series_purchase':
      return { ruleId: 'series_purchase_recommendation', funnel: 'series_purchase' };
    case 'contest_entry': {
      const hasFreeContest = contextHasFreeContest(context);
      return {
        ruleId: hasFreeContest ? 'contest_promoted' : 'contest_entry_optimization',
        funnel: 'contest',
      };
    }
    case 'duel':
      if (actionRoute.includes('tab=coin') && canRecommendPaidDuel(context)) {
        return { ruleId: 'coin_duel_promoted', funnel: 'coin_duel' };
      }
      return { ruleId: 'quiz_battle_promoted', funnel: 'quiz_battle' };
    case 'referral':
      return { ruleId: 'referral_viral_prompt', funnel: 'referral' };
    case 'retention':
      return { ruleId: 'retention_reengagement', funnel: 'retention' };
    case 'cross_sell':
    default:
      return { ruleId: 'revenue_optimization', funnel: 'series_purchase' };
  }
}

function getEligibleContest(context: PetContextDto) {
  const minorPaidBlocked = isMinorPaidBlocked(context);
  return (context.competitions.featuredContests ?? []).find(
    (c) => !c.registered && c.seatsLeft > 0 && c.eligible === true && (c.entryMode === 'FREE' || !minorPaidBlocked),
  );
}

function getUnownedSeries(context: PetContextDto) {
  const owned = new Set(context.commerce?.ownedSeriesIds ?? []);
  return (context.commerce?.recommendedSeries ?? []).filter((s) => !owned.has(s.id));
}

/** Loads persisted daily campaign impressions and dismissal history for a user. */
export async function initRevenueCapTracking(userId: string): Promise<void> {
  if (!userId) return;
  if (capUserId !== userId) {
    sessionImpressions.clear();
  }
  capUserId = userId;
  persistedCaps = {};
  try {
    const raw = await storage.get(capStorageKey(userId));
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const day = todayKey();
        const cleaned: PersistedCampaignCaps = {};
        for (const [cid, rec] of Object.entries(parsed as Record<string, Partial<CampaignCapRecord>>)) {
          if (!rec || typeof rec !== 'object') continue;
          const sameDay = rec.dailyDate === day;
          cleaned[cid] = {
            lastImpressionAt:
              typeof rec.lastImpressionAt === 'number' && Number.isFinite(rec.lastImpressionAt) ? rec.lastImpressionAt : null,
            dailyDate: day,
            dailyCount:
              sameDay && typeof rec.dailyCount === 'number' && Number.isFinite(rec.dailyCount) ? rec.dailyCount : 0,
            dismissals: typeof rec.dismissals === 'number' && Number.isFinite(rec.dismissals) ? rec.dismissals : 0,
            lastDismissedAt:
              typeof rec.lastDismissedAt === 'number' && Number.isFinite(rec.lastDismissedAt) ? rec.lastDismissedAt : null,
          };
        }
        persistedCaps = cleaned;
      }
    }
  } catch {
    persistedCaps = {};
  }
}

export function resetRevenueSessionCaps(): void {
  sessionImpressions.clear();
}

function persistCaps(userId: string): void {
  if (!userId) return;
  void storage.set(capStorageKey(userId), JSON.stringify(persistedCaps)).catch(() => undefined);
}

function ensureCapRecord(campaignId: string): CampaignCapRecord {
  const day = todayKey();
  const existing = persistedCaps[campaignId];
  if (!existing) {
    const fresh: CampaignCapRecord = {
      lastImpressionAt: null,
      dailyDate: day,
      dailyCount: 0,
      dismissals: 0,
      lastDismissedAt: null,
    };
    persistedCaps[campaignId] = fresh;
    return fresh;
  }
  if (existing.dailyDate !== day) {
    existing.dailyDate = day;
    existing.dailyCount = 0;
  }
  return existing;
}

/** Records a campaign impression for cooldown, daily cap, and session cap tracking. */
export function recordCampaignImpression(campaignId: string, userId = capUserId): void {
  if (!campaignId) return;
  if (userId && userId !== capUserId) {
    capUserId = userId;
  }
  const rec = ensureCapRecord(campaignId);
  rec.lastImpressionAt = Date.now();
  rec.dailyCount += 1;
  sessionImpressions.set(campaignId, (sessionImpressions.get(campaignId) ?? 0) + 1);
  persistCaps(capUserId);
}

/** Records a user dismissal on a campaign so hideAfterDismissals can suppress it. */
export function recordCampaignDismissal(campaignId: string, userId = capUserId): void {
  if (!campaignId) return;
  if (userId && userId !== capUserId) {
    capUserId = userId;
  }
  const rec = ensureCapRecord(campaignId);
  rec.dismissals += 1;
  rec.lastDismissedAt = Date.now();
  persistCaps(capUserId);
}

function getLastCampaignImpression(campaignId: string): number | null {
  return persistedCaps[campaignId]?.lastImpressionAt ?? null;
}

function getDailyCampaignImpressions(campaignId: string): number {
  const rec = persistedCaps[campaignId];
  if (!rec || rec.dailyDate !== todayKey()) return 0;
  return rec.dailyCount;
}

function getSessionCampaignImpressions(campaignId: string): number {
  return sessionImpressions.get(campaignId) ?? 0;
}

function getCampaignDismissals(campaignId: string): number {
  return persistedCaps[campaignId]?.dismissals ?? 0;
}

function interpolateTemplate(template: string, ctx: PetContextDto): string {
  const eligibleContest = getEligibleContest(ctx);
  const vars: Record<string, string | number> = {
    name: ctx.user.firstName || 'there',
    coins: ctx.wallet.availableCoins,
    streak: ctx.user.streakDays,
    contestName: eligibleContest?.titleEn ?? 'Live Contest',
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (k in vars ? String(vars[k]) : ''));
}

/**
 * Main entry point: selects optimal, eligible, policy-compliant actions for current context.
 */
export function selectRevenueActions(optCtx: OptimizationContext): RevenueAction[] {
  if (optCtx.promotionsDisabled) return [];
  const revEnabled = optCtx.config.revenueOptimization?.enabled === true;
  if (!revEnabled && !optCtx.allowBaselineWhenDisabled) return [];

  const routeMode = petRouteMode(optCtx.currentRoute);
  if (routeMode === 'blocked' || routeMode === 'quiet_help_only') return [];

  const actions: RevenueAction[] = [];
  const rng = createPetRng();

  if (revEnabled) {
    const eligibleCampaigns = getEligibleCampaigns(optCtx);

    for (const campaign of eligibleCampaigns) {
      const scored = scoreCampaign(campaign, optCtx, rng);
      if (scored) actions.push(scored);
    }
  }

  const baselineActions = generateBaselineActions(optCtx, rng);
  actions.push(...baselineActions);

  const explorationRate = optCtx.config.collectiveLearning?.explorationRate ?? 0.1;
  const exploredActions = applyBanditExploration(actions, explorationRate, rng);

  exploredActions.sort((a, b) => {
    const scoreA = a.expectedRevenue + a.confidence * 10 + a.priority * 0.35;
    const scoreB = b.expectedRevenue + b.confidence * 10 + b.priority * 0.35;
    return scoreB - scoreA;
  });

  return exploredActions.slice(0, 7);
}

function getEligibleCampaigns(optCtx: OptimizationContext): RevenueCampaign[] {
  const { context, user, activeCampaigns, currentRoute, timeContext, personalizationConsent } = optCtx;
  const now = Date.now();
  const minorTopUpBlocked = isMinorTopUpBlocked(context);

  return activeCampaigns.filter((campaign) => {
    if (campaign.status !== 'ACTIVE') return false;

    if (campaign.type === 'topup' && (minorTopUpBlocked || !context.wallet.topUpEnabled || context.learning.testsCompleted === 0)) {
      return false;
    }
    if (campaign.type === 'contest_entry' && !getEligibleContest(context)) {
      return false;
    }
    if (campaign.type === 'duel') {
      if (!context.duels.enabled) return false;
      if (isPaidDuelCampaign(campaign) && !canRecommendPaidDuel(context)) return false;
    }

    if (campaign.startsAt && new Date(campaign.startsAt).getTime() > now) return false;
    if (campaign.endsAt && new Date(campaign.endsAt).getTime() < now) return false;

    if (campaign.targetSegments.length > 0) {
      if (personalizationConsent === false) return false;
      const matchesSegment = campaign.targetSegments.some((seg) => user.segments.includes(seg));
      if (!matchesSegment) return false;
    }

    if (campaign.targetTraits) {
      if (personalizationConsent === false) return false;
      const matchesTraits = Object.entries(campaign.targetTraits).every(([trait, range]) => {
        const value = user.traits[trait as keyof typeof user.traits];
        return value >= range.min && value <= range.max;
      });
      if (!matchesTraits) return false;
    }

    if (campaign.targetRoutes?.length) {
      const matchesRoute = campaign.targetRoutes.some((r) => petRouteMatches(r, currentRoute) || currentRoute.startsWith(r));
      if (!matchesRoute) return false;
    }

    if (campaign.triggers.length > 0) {
      const matchesTrigger = campaign.triggers.some((trigger) =>
        evaluateTrigger(trigger, context, user, timeContext, currentRoute),
      );
      if (!matchesTrigger) return false;
    }

    if (getCampaignDismissals(campaign.id) >= (campaign.hideAfterDismissals ?? 2)) {
      return false;
    }

    const lastImpression = getLastCampaignImpression(campaign.id);
    if (lastImpression && now - lastImpression < campaign.cooldownSeconds * 1000) return false;

    if (getDailyCampaignImpressions(campaign.id) >= campaign.maxImpressionsPerDay) return false;
    if (getSessionCampaignImpressions(campaign.id) >= campaign.maxImpressionsPerSession) return false;

    return true;
  });
}

function evaluateTrigger(
  trigger: RevenueCampaign['triggers'][number],
  context: PetContextDto,
  user: UserPsychologyProfile,
  timeContext: TimeContext,
  currentRoute: string,
): boolean {
  if (!trigger.conditions || trigger.conditions.length === 0) return true;

  return trigger.conditions.every((cond) => {
    let fieldValue: unknown;

    switch (cond.field) {
      case 'route':
        fieldValue = currentRoute;
        break;
      case 'hour':
        fieldValue = timeContext.hour;
        break;
      case 'dayOfWeek':
        fieldValue = timeContext.dayOfWeek;
        break;
      case 'isWeekend':
        fieldValue = timeContext.isWeekend;
        break;
      case 'isPeakHour':
        fieldValue = timeContext.isPeakHour;
        break;
      case 'availableCoins':
        fieldValue = context.wallet.availableCoins;
        break;
      case 'testsCompleted':
        fieldValue = context.learning.testsCompleted;
        break;
      case 'streakDays':
        fieldValue = context.user.streakDays;
        break;
      case 'motivationLevel':
        fieldValue = user.currentState.motivationLevel;
        break;
      case 'frustrationLevel':
        fieldValue = user.currentState.frustrationLevel;
        break;
      case 'urgencySignals':
        fieldValue = user.currentState.urgencySignals;
        break;
      case 'traits.competitiveness':
        fieldValue = user.traits.competitiveness;
        break;
      case 'traits.conscientiousness':
        fieldValue = user.traits.conscientiousness;
        break;
      case 'traits.openness':
        fieldValue = user.traits.openness;
        break;
      default:
        return true;
    }

    if (cond.field === 'route' && typeof cond.value === 'string') {
      if (cond.operator === 'eq') {
        return fieldValue === cond.value || petRouteMatches(cond.value, currentRoute);
      }
      if (cond.operator === 'neq') {
        return fieldValue !== cond.value && !petRouteMatches(cond.value, currentRoute);
      }
      if (cond.operator === 'contains') {
        return typeof fieldValue === 'string' && fieldValue.includes(cond.value);
      }
    }

    switch (cond.operator) {
      case 'eq':
        return fieldValue === cond.value;
      case 'neq':
        return fieldValue !== cond.value;
      case 'gt':
        return typeof fieldValue === 'number' && typeof cond.value === 'number' && fieldValue > cond.value;
      case 'gte':
        return typeof fieldValue === 'number' && typeof cond.value === 'number' && fieldValue >= cond.value;
      case 'lt':
        return typeof fieldValue === 'number' && typeof cond.value === 'number' && fieldValue < cond.value;
      case 'lte':
        return typeof fieldValue === 'number' && typeof cond.value === 'number' && fieldValue <= cond.value;
      case 'in':
        return Array.isArray(cond.value) && cond.value.includes(fieldValue);
      case 'nin':
        return Array.isArray(cond.value) && !cond.value.includes(fieldValue);
      case 'contains':
        return (
          (Array.isArray(fieldValue) && fieldValue.includes(cond.value)) ||
          (typeof fieldValue === 'string' && typeof cond.value === 'string' && fieldValue.includes(cond.value))
        );
      default:
        return true;
    }
  });
}

function selectMatchingTemplate(
  candidates: MessageTemplate[],
  user: UserPsychologyProfile,
  currentRoute: string,
  collectiveModel: CollectiveLearningModel | null,
  assignedVariants?: Record<string, string>,
  rng?: PetRng,
): MessageTemplate | null {
  const eligible = candidates.filter((t) => {
    if (!t.enabled || t.variants.length === 0) return false;
    if (t.targetRoutes.length > 0 && !t.targetRoutes.some((r) => petRouteMatches(r, currentRoute) || currentRoute.startsWith(r))) {
      return false;
    }
    if (t.targetSegments.length > 0 && !t.targetSegments.some((s) => user.segments.includes(s))) {
      return false;
    }
    return true;
  });

  if (eligible.length === 0) return null;

  // Prefer templates explicitly targeted via server assignedVariants if present.
  const assignedHit = eligible.find((t) => Boolean(assignedVariants?.[t.id]));
  if (assignedHit) return assignedHit;

  // Score across all eligible templates using effectiveness & priority, breaking ties cleanly.
  const scored = eligible
    .map((t) => {
      const eff = collectiveModel?.messageEffectiveness?.[t.id];
      const ctrBoost = eff && eff.impressions >= 10 ? eff.ctr * 20 : 0;
      const routeBoost = t.targetRoutes.length > 0 ? 5 : 0;
      const segBoost = t.targetSegments.length > 0 ? 3 : 0;
      return { template: t, score: t.priority + ctrBoost + routeBoost + segBoost };
    })
    .sort((a, b) => b.score - a.score);

  const topScore = scored[0].score;
  const tied = scored.filter((item) => item.score === topScore).map((item) => item.template);
  return tied.length > 1 && rng ? rng.pick(tied) : tied[0];
}

function scoreCampaign(
  campaign: RevenueCampaign,
  optCtx: OptimizationContext,
  rng: PetRng,
): RevenueAction | null {
  const { user, context, config, collectiveModel, currentRoute, behaviorProfile, personalizationConsent } = optCtx;
  const assignedVariants = context.promotionAuth?.assignedVariants;

  const campaignTemplates = (config.messageTemplates ?? []).filter((t) =>
    campaign.messageTemplates.includes(t.id),
  );
  const template = selectMatchingTemplate(
    campaignTemplates,
    user,
    currentRoute,
    collectiveModel,
    assignedVariants,
    rng,
  );
  if (!template) return null;

  const variant = selectVariant(template, assignedVariants, campaign.id, rng);
  if (!variant) return null;

  const expectedRevenue = calculateExpectedRevenue(
    campaign.type,
    user,
    context,
    collectiveModel,
    behaviorProfile,
    personalizationConsent,
  );
  const confidence = calculateConfidence(campaign, user, collectiveModel);
  const optimizedRevenue = applyRevenueOptimization(
    expectedRevenue,
    campaign.type,
    user,
    config,
    context,
    behaviorProfile,
  );

  const rawMsgEn = variant.textEn?.trim() || getDefaultMessage(campaign.type, context, false);
  const rawMsgHi = variant.textHi?.trim() || getDefaultMessage(campaign.type, context, true);
  const actionRoute = variant.actionRoute || getDefaultRoute(campaign.type, context);
  const { ruleId, funnel } = resolveRuleAndFunnel(campaign.type, actionRoute, context);

  return {
    id: `rev:${campaign.id}:${variant.id}`,
    type: campaign.type,
    funnel,
    ruleId,
    priority: Math.max(15, campaign.priority),
    expectedRevenue: optimizedRevenue,
    confidence,
    messageTemplateId: template.id,
    variantId: variant.id,
    messageEn: interpolateTemplate(rawMsgEn, context),
    messageHi: interpolateTemplate(rawMsgHi, context),
    actionRoute,
    actionLabelEn: variant.actionLabelEn || getDefaultLabel(campaign.type, false),
    actionLabelHi: variant.actionLabelHi || getDefaultLabel(campaign.type, true),
    secondaryActionRoute: variant.secondaryActionRoute,
    secondaryActionLabelEn: variant.secondaryActionLabelEn,
    secondaryActionLabelHi: variant.secondaryActionLabelHi,
    scrollAnchorId: currentRoute === '/home' ? getScrollAnchorForCampaign(campaign.type) : undefined,
    animation: variant.animation ?? 'Thinking',
    campaignId: campaign.id,
    banditContext: `${campaign.type}:${user.segments[0] || 'general'}`,
  };
}

/**
 * Selects a variant using server `assignedVariants` when provided, otherwise weighted
 * random across ALL variants (fixing the `variants[0]` lock bug).
 */
export function selectVariant(
  template: MessageTemplate,
  assignedVariants?: Record<string, string>,
  campaignId?: string,
  rng?: PetRng,
): MessageVariant | null {
  const variants = template.variants;
  if (!variants.length) return null;

  const assignedId = assignedVariants?.[template.id] ?? (campaignId ? assignedVariants?.[campaignId] : undefined);
  if (assignedId) {
    const assigned = variants.find((v) => v.id === assignedId);
    if (assigned) return assigned;
  }

  if (variants.length === 1) return variants[0];

  const generator = rng ?? createPetRng();
  const weights = variants.map((v) => (typeof v.weight === 'number' && Number.isFinite(v.weight) ? Math.max(0, v.weight) : 100));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  if (totalWeight <= 0) {
    return generator.pick(variants);
  }

  let threshold = generator.next() * totalWeight;
  for (let i = 0; i < variants.length; i++) {
    threshold -= weights[i];
    if (threshold <= 0) {
      return variants[i];
    }
  }
  return variants[variants.length - 1];
}

function calculateExpectedRevenue(
  type: RevenueAction['type'],
  user: UserPsychologyProfile,
  context: PetContextDto,
  collectiveModel: CollectiveLearningModel | null,
  behaviorProfile?: PetBehaviorProfile,
  personalizationConsent?: boolean,
  funnelOverride?: PetFunnelGoal,
  subTab?: string,
  currentRoute?: string,
): number {
  const baseRevenue = getBaseRevenueForType(type, context, funnelOverride);
  if (baseRevenue <= 0) return 0;

  let segmentRate = 0.15;
  if (collectiveModel?.segmentResponseRates && user.segments.length > 0) {
    const segment = user.segments[0];
    const rates = collectiveModel.segmentResponseRates[segment];
    if (rates && typeof rates[type] === 'number') {
      segmentRate = rates[type];
    }
  }

  const propensityMap: Record<RevenueAction['type'], number> = {
    topup: user.revenuePropensity.topupProbability,
    contest_entry: user.revenuePropensity.contestEntryProbability,
    duel: user.revenuePropensity.duelProbability,
    series_purchase: user.revenuePropensity.seriesPurchaseProbability,
    referral: user.revenuePropensity.referralProbability,
    retention: 0.35,
    cross_sell: Math.max(
      user.revenuePropensity.seriesPurchaseProbability,
      user.revenuePropensity.contestEntryProbability,
      0.2,
    ),
  };
  const propensity = Math.max(0.15, propensityMap[type] || 0.15);

  // Ethical relevance adjustment using consented behavioral traits.
  let relevanceModifier = 1.0;
  if (personalizationConsent !== false) {
    if (type === 'topup') {
      relevanceModifier *= 1 + user.traits.conscientiousness * 0.15 + user.traits.instantGratification * 0.12;
    } else if (type === 'contest_entry') {
      relevanceModifier *= 1 + user.traits.competitiveness * 0.3 + user.traits.extraversion * 0.1;
    } else if (type === 'duel') {
      relevanceModifier *= 1 + user.traits.competitiveness * 0.25 + user.traits.instantGratification * 0.15;
    } else if (type === 'series_purchase') {
      relevanceModifier *= 1 + user.traits.conscientiousness * 0.25 + user.traits.openness * 0.2;
    } else if (type === 'referral') {
      relevanceModifier *= 1 + user.traits.extraversion * 0.3 + user.traits.agreeableness * 0.2;
    } else if (type === 'retention') {
      relevanceModifier *= 1 + user.traits.lossAversion * 0.25 + user.traits.conscientiousness * 0.15;
    }
  }

  // Readiness, sub-tab context & server intelligence hints alignment.
  let readinessModifier = 1.0;
  if (context.learning.testsCompleted >= 2) {
    readinessModifier *= 1.15;
  } else if (context.learning.testsCompleted === 0 && type === 'topup') {
    readinessModifier *= 0;
  }

  if (user.currentState.urgencySignals.includes('contest_starting_soon') && type === 'contest_entry') {
    readinessModifier *= 1.25;
  }
  if (user.currentState.urgencySignals.includes('streak_at_risk') && type === 'retention') {
    readinessModifier *= 1.25;
  }
  if (user.currentState.frustrationLevel > 0.7 && type === 'topup') {
    readinessModifier *= 0.6;
  }
  if (user.currentState.motivationLevel === 'high') {
    readinessModifier *= 1.12;
  }

  const hints = context.intelligenceHints;
  const resolvedFunnel = funnelOverride ?? resolveRuleAndFunnel(type, getDefaultRoute(type, context), context).funnel;
  if (hints?.primaryFunnel && hints.primaryFunnel === resolvedFunnel) {
    readinessModifier *= 1.3;
  }
  if ((subTab === 'coin' || subTab === 'stake_duel') && (resolvedFunnel === 'coin_duel' || type === 'topup')) {
    readinessModifier *= 1.25;
  } else if ((subTab === 'duels' || subTab === 'quiz_battle') && resolvedFunnel === 'quiz_battle') {
    readinessModifier *= 1.25;
  } else if ((subTab === 'tournaments' || subTab === 'test_wars') && resolvedFunnel === 'contest') {
    readinessModifier *= 1.25;
  } else if (currentRoute?.startsWith('/store') && type === 'series_purchase') {
    readinessModifier *= 1.2;
  }

  const shows = behaviorProfile?.recommendationShows ?? 0;
  const follows = behaviorProfile?.recommendationFollows ?? 0;
  const followRate = shows > 0 ? clamp(follows / shows, 0, 1) : 0;
  const dismissals = behaviorProfile?.dismissalCounts?.[`revenue:${type}`] ?? 0;
  const feedbackModifier = clamp(1 + followRate * 0.25 - dismissals * 0.2, 0.4, 1.3);

  return baseRevenue * segmentRate * propensity * relevanceModifier * readinessModifier * feedbackModifier;
}

/**
 * Converts coin-denominated opportunities into INR consistently (`coins * (coinValuePaise / 100)`),
 * plus calibrated non-zero engagement/LTV proxies for eligible free contests, free 1v1 battles,
 * free-sample series, and retention so free experiences are never starved.
 */
function getBaseRevenueForType(
  type: RevenueAction['type'],
  context: PetContextDto,
  funnelOverride?: PetFunnelGoal,
): number {
  const coinToRupees = Math.max(1, context.wallet.coinValuePaise ?? 10) / 100;
  const eligibleContest = getEligibleContest(context);
  const unownedSeries = getUnownedSeries(context)[0];

  switch (type) {
    case 'topup':
      return (context.wallet.cheapestPack?.pricePaise ?? 0) / 100;
    case 'contest_entry':
      if (!eligibleContest) return 0;
      if (eligibleContest.entryMode === 'PAID') {
        return eligibleContest.entryCoins * coinToRupees;
      }
      return Math.max(10, Math.min(24, (eligibleContest.prizePoolCoins || 50) * coinToRupees * 0.3));
    case 'duel':
      if (!context.duels.enabled) return 0;
      if (funnelOverride === 'quiz_battle') {
        return 12;
      }
      if (funnelOverride === 'coin_duel') {
        return canRecommendPaidDuel(context)
          ? Math.max(10, (context.duels.cheapestPaidOffer?.entryCoins ?? 20) * coinToRupees)
          : 0;
      }
      if (canRecommendPaidDuel(context) && context.duels.cheapestPaidOffer) {
        return Math.max(10, context.duels.cheapestPaidOffer.entryCoins * coinToRupees);
      }
      return 12;
    case 'series_purchase':
      if (!unownedSeries) return 0;
      if (unownedSeries.pricePaise > 0) return unownedSeries.pricePaise / 100;
      return unownedSeries.freeTestCount > 0 ? 10 : 8;
    case 'referral':
      return Math.max(8, (context.referral.referrerSignupBonusCoins ?? 0) * coinToRupees);
    case 'retention':
      return 9;
    case 'cross_sell':
      return (
        (unownedSeries?.pricePaise ?? 0) / 100 ||
        (eligibleContest && eligibleContest.entryMode === 'PAID' ? eligibleContest.entryCoins * coinToRupees : 10)
      );
    default:
      return 0;
  }
}

function calculateConfidence(
  campaign: RevenueCampaign,
  user: UserPsychologyProfile,
  collectiveModel: CollectiveLearningModel | null,
): number {
  let confidence = 0.5;

  const impressions = campaign.impressions || 0;
  if (impressions > 1000) confidence += 0.2;
  else if (impressions > 100) confidence += 0.1;
  else if (impressions > 10) confidence += 0.05;

  const cvr = campaign.conversions / Math.max(1, campaign.clicks || 1);
  if (cvr > 0.1) confidence += 0.2;
  else if (cvr > 0.05) confidence += 0.1;

  if (user.segments.some((s) => campaign.targetSegments.includes(s as (typeof campaign.targetSegments)[number]))) {
    confidence += 0.1;
  }

  if (collectiveModel?.messageEffectiveness) {
    const templateEff = collectiveModel.messageEffectiveness[campaign.messageTemplates[0]];
    if (templateEff && templateEff.impressions > 100) {
      confidence += 0.1;
    }
  }

  return Math.min(1, confidence);
}

function applyRevenueOptimization(
  expectedRevenue: number,
  type: RevenueAction['type'],
  user: UserPsychologyProfile,
  config: PetConfig,
  context: PetContextDto,
  behaviorProfile?: PetBehaviorProfile,
): number {
  const optimization = config.revenueOptimization;
  if (!optimization?.enabled) return expectedRevenue;

  let multiplier = 1.0;

  if (type === 'topup' && optimization.topup.enabled) {
    if (optimization.topup.socialProofEnabled && user.traits.agreeableness > 0.5) {
      multiplier *= 1.1;
    }
    if ((behaviorProfile?.recommendationFollows ?? 0) > 0) {
      multiplier *= 1.05;
    }
  }

  if (type === 'contest_entry' && optimization.contests.enabled) {
    if (optimization.contests.freeEntryPriority && contextHasFreeContest(context)) {
      multiplier *= 1.25;
    }
  }

  if (type === 'series_purchase' && optimization.series.enabled) {
    if (optimization.series.freePreviewHook && contextHasFreePreview(context)) {
      multiplier *= 1.25;
    }
    if (contextHasWithinBalanceSeries(context)) {
      multiplier *= 1.15;
    }
  }

  if (type === 'referral' && optimization.referrals.enabled) {
    if (optimization.referrals.milestoneRewards && user.revenuePropensity.referralProbability > 0.3) {
      multiplier *= 1.15;
    }
  }

  return expectedRevenue * multiplier;
}

function contextHasFreeContest(context: PetContextDto): boolean {
  return (
    context.competitions.featuredContests?.some(
      (c) => !c.registered && c.seatsLeft > 0 && c.eligible === true && c.entryMode === 'FREE',
    ) ?? false
  );
}

function contextHasFreePreview(context: PetContextDto): boolean {
  return getUnownedSeries(context).some((s) => s.freeTestCount > 0);
}

function contextHasWithinBalanceSeries(context: PetContextDto): boolean {
  return getUnownedSeries(context).some(
    (s) => s.priceCoins > 0 && s.priceCoins <= context.wallet.availableCoins,
  );
}

function getScrollAnchorForCampaign(type: RevenueAction['type']): string {
  switch (type) {
    case 'topup':
      return 'home.wallet_strip';
    case 'contest_entry':
      return 'home.tournaments';
    case 'duel':
      return 'home.quick_actions';
    case 'series_purchase':
      return 'home.exams';
    case 'referral':
      return 'home.referral';
    case 'retention':
      return 'home.missions';
    case 'cross_sell':
    default:
      return 'home.hero_carousel';
  }
}

function generateBaselineActions(optCtx: OptimizationContext, rng: PetRng): RevenueAction[] {
  const { user, context, config, collectiveModel, currentRoute, subTab, behaviorProfile, personalizationConsent } = optCtx;
  const actions: RevenueAction[] = [];

  const paidOfferNeed = canRecommendPaidDuel(context) ? (context.duels.cheapestPaidOffer?.entryCoins ?? 0) : 0;
  const topSeriesNeed = getUnownedSeries(context)[0]?.priceCoins ?? 0;
  const topupThreshold = Math.max(200, paidOfferNeed, topSeriesNeed);

  if (
    context.wallet.enabled &&
    context.wallet.topUpEnabled &&
    !isMinorTopUpBlocked(context) &&
    context.learning.testsCompleted > 0 &&
    context.wallet.cheapestPack &&
    context.wallet.availableCoins < topupThreshold
  ) {
    actions.push(
      createBaselineAction(
        'topup',
        user,
        context,
        config,
        collectiveModel,
        currentRoute,
        rng,
        behaviorProfile,
        personalizationConsent,
        'topup',
        subTab,
      ),
    );
  }

  if (getEligibleContest(context)) {
    actions.push(
      createBaselineAction(
        'contest_entry',
        user,
        context,
        config,
        collectiveModel,
        currentRoute,
        rng,
        behaviorProfile,
        personalizationConsent,
        'contest',
        subTab,
      ),
    );
  }

  if (context.duels.enabled) {
    actions.push(
      createBaselineAction(
        'duel',
        user,
        context,
        config,
        collectiveModel,
        currentRoute,
        rng,
        behaviorProfile,
        personalizationConsent,
        'quiz_battle',
        subTab,
      ),
    );
    if (canRecommendPaidDuel(context)) {
      actions.push(
        createBaselineAction(
          'duel',
          user,
          context,
          config,
          collectiveModel,
          currentRoute,
          rng,
          behaviorProfile,
          personalizationConsent,
          'coin_duel',
          subTab,
        ),
      );
    }
  }

  if (getUnownedSeries(context).length > 0) {
    actions.push(
      createBaselineAction(
        'series_purchase',
        user,
        context,
        config,
        collectiveModel,
        currentRoute,
        rng,
        behaviorProfile,
        personalizationConsent,
        'series_purchase',
        subTab,
      ),
    );
  }

  if (context.referral.enabled && context.referral.totalFriends < 5) {
    actions.push(
      createBaselineAction(
        'referral',
        user,
        context,
        config,
        collectiveModel,
        currentRoute,
        rng,
        behaviorProfile,
        personalizationConsent,
        'referral',
        subTab,
      ),
    );
  }

  if (context.learning.mistakesCount > 0 || (context.learning.daysSinceLastActivity ?? 0) >= 1) {
    actions.push(
      createBaselineAction(
        'retention',
        user,
        context,
        config,
        collectiveModel,
        currentRoute,
        rng,
        behaviorProfile,
        personalizationConsent,
        'practice',
        subTab,
      ),
    );
  }

  return actions;
}

function defaultBaselinePriority(type: RevenueAction['type'], funnel: PetFunnelGoal, context: PetContextDto): number {
  if (type === 'topup') return context.wallet.availableCoins < 50 ? 21 : 19;
  if (type === 'contest_entry') return contextHasFreeContest(context) ? 20 : 18;
  if (type === 'duel') return funnel === 'coin_duel' ? 19 : 18;
  if (type === 'series_purchase') return contextHasFreePreview(context) ? 20 : 18;
  if (type === 'referral') return 17;
  if (type === 'retention') return 18;
  return 18;
}

function createBaselineAction(
  type: RevenueAction['type'],
  user: UserPsychologyProfile,
  context: PetContextDto,
  config: PetConfig,
  collectiveModel: CollectiveLearningModel | null,
  currentRoute: string,
  rng: PetRng,
  behaviorProfile?: PetBehaviorProfile,
  personalizationConsent?: boolean,
  funnelOverride?: PetFunnelGoal,
  subTab?: string,
): RevenueAction {
  const categories = CATEGORY_BY_ACTION_TYPE[type];
  const matchingTemplates = (config.messageTemplates ?? []).filter((t) => categories.includes(t.category));
  const assignedVariants = context.promotionAuth?.assignedVariants;
  const template = selectMatchingTemplate(matchingTemplates, user, currentRoute, collectiveModel, assignedVariants, rng);
  const variant = template ? selectVariant(template, assignedVariants, undefined, rng) : null;

  const isCoinDuel = type === 'duel' && funnelOverride === 'coin_duel';
  const defaultRoute = isCoinDuel ? '/arena?tab=coin' : getDefaultRoute(type, context);
  const actionRoute = variant?.actionRoute && !isCoinDuel ? variant.actionRoute : defaultRoute;
  const { ruleId, funnel } = resolveRuleAndFunnel(type, actionRoute, context);
  const resolvedFunnel = funnelOverride ?? funnel;
  const resolvedRuleId: PetMicroEventId = isCoinDuel
    ? 'coin_duel_promoted'
    : type === 'duel'
      ? 'quiz_battle_promoted'
      : ruleId;

  const rawMsgEn = variant?.textEn?.trim() || getDefaultMessage(type, context, false, resolvedFunnel);
  const rawMsgHi = variant?.textHi?.trim() || getDefaultMessage(type, context, true, resolvedFunnel);

  const actionLabelEn =
    isCoinDuel
      ? 'Play Coin Battle'
      : variant?.actionLabelEn || getDefaultLabel(type, false, resolvedFunnel);
  const actionLabelHi =
    isCoinDuel
      ? 'कॉइन मुकाबला खेलें'
      : variant?.actionLabelHi || getDefaultLabel(type, true, resolvedFunnel);

  return {
    id: variant ? `baseline:${resolvedFunnel}:${variant.id}` : `baseline:${resolvedFunnel}`,
    type,
    funnel: resolvedFunnel,
    ruleId: resolvedRuleId,
    priority: Math.max(template?.priority ?? 0, defaultBaselinePriority(type, resolvedFunnel, context)),
    expectedRevenue: calculateExpectedRevenue(
      type,
      user,
      context,
      collectiveModel,
      behaviorProfile,
      personalizationConsent,
      resolvedFunnel,
      subTab,
      currentRoute,
    ),
    confidence: 0.45,
    messageTemplateId: template?.id ?? '',
    variantId: variant?.id ?? '',
    messageEn: interpolateTemplate(rawMsgEn, context),
    messageHi: interpolateTemplate(rawMsgHi, context),
    actionRoute,
    actionLabelEn,
    actionLabelHi,
    secondaryActionRoute: variant?.secondaryActionRoute,
    secondaryActionLabelEn: variant?.secondaryActionLabelEn,
    secondaryActionLabelHi: variant?.secondaryActionLabelHi,
    scrollAnchorId: currentRoute === '/home' ? getScrollAnchorForCampaign(type) : undefined,
    animation: variant?.animation ?? 'Thinking',
    banditContext: `baseline:${resolvedFunnel}:${user.segments[0] || 'general'}`,
  };
}

function getDefaultRoute(type: RevenueAction['type'], context?: PetContextDto): string {
  switch (type) {
    case 'topup':
      return '/wallet/topup';
    case 'contest_entry': {
      const c = context ? getEligibleContest(context) : undefined;
      return c ? `/tournament/${c.slug}` : '/arena';
    }
    case 'duel':
      return '/arena?tab=duels';
    case 'series_purchase': {
      const s = context ? getUnownedSeries(context)[0] : undefined;
      return s ? `/series/${s.slug}` : '/store';
    }
    case 'referral':
      return '/wallet/referral';
    case 'retention':
      return (context?.learning.mistakesCount ?? 0) > 0 ? '/mistakes' : '/store';
    case 'cross_sell':
    default:
      return '/home';
  }
}

function getDefaultLabel(type: RevenueAction['type'], hi: boolean, funnel?: PetFunnelGoal): string {
  if (type === 'duel' && funnel === 'coin_duel') {
    return hi ? 'कॉइन मुकाबला खेलें' : 'Play Coin Battle';
  }
  const labels: Record<RevenueAction['type'], { en: string; hi: string }> = {
    topup: { en: 'Top Up Coins', hi: 'कॉइन टॉप-अप' },
    contest_entry: { en: 'Join Contest', hi: 'प्रतियोगिता जॉइन करें' },
    duel: { en: 'Play 1v1 Battle', hi: '1v1 मुकाबला खेलें' },
    series_purchase: { en: 'Browse Series', hi: 'सीरीज़ देखें' },
    referral: { en: 'Invite Friends', hi: 'दोस्तों को बुलाएँ' },
    retention: { en: 'Fix Mistakes', hi: 'गलतियाँ सुधारें' },
    cross_sell: { en: 'Explore Now', hi: 'अभी देखें' },
  };
  return hi ? labels[type].hi : labels[type].en;
}

function getDefaultMessage(
  type: RevenueAction['type'],
  context: PetContextDto,
  hi: boolean,
  funnel?: PetFunnelGoal,
): string {
  const name = context.user.firstName || (hi ? 'दोस्त' : 'there');
  const coins = context.wallet.availableCoins;
  switch (type) {
    case 'topup':
      return hi
        ? `${name}, आपके वॉलेट में ${coins} कॉइन हैं। पेड प्रतियोगिताओं और सीरीज़ के लिए कॉइन पैक देखें।`
        : `${name}, you have ${coins} Coins in your wallet. Check top-up packs when you're ready for paid contests, Coin Battles, or series.`;
    case 'contest_entry': {
      const contest = getEligibleContest(context);
      const titleEn = contest?.titleEn ?? 'a live contest';
      const titleHi = contest?.titleHi || titleEn;
      return hi
        ? `${name}, "${titleHi}" अभी खुला है — नियम और इनाम देखने के लिए प्रतियोगिता खोलें।`
        : `${name}, "${titleEn}" is open now — inspect the rules, schedule, and prize details.`;
    }
    case 'duel':
      if (funnel === 'coin_duel' && context.duels.cheapestPaidOffer) {
        const offer = context.duels.cheapestPaidOffer;
        return hi
          ? `${name}, ${offer.entryCoins} कॉइन में "${offer.titleHi || offer.titleEn}" कॉइन बैटल खेलें और ${offer.prizeCoins} कॉइन तक जीतें।`
          : `${name}, join "${offer.titleEn}" Coin Battle for ${offer.entryCoins} Coins (${offer.prizeCoins} Coins prize pool).`;
      }
      return hi
        ? `${name}, अपनी रैंक और गति बढ़ाने के लिए एक ईएलओ 1v1 अभ्यास मुकाबला खेलें।`
        : `${name}, test your speed in an Elo-rated 1v1 Battle to climb the leagues.`;
    case 'series_purchase': {
      const series = getUnownedSeries(context)[0];
      const sTitleEn = series?.titleEn ?? 'curated mock series';
      const sTitleHi = series?.titleHi || sTitleEn;
      return hi
        ? `${name}, "${sTitleHi}" में मुफ़्त झलक टेस्ट और पूरे मॉक पेपर देखें।`
        : `${name}, explore "${sTitleEn}" with free preview papers and full-length mocks.`;
    }
    case 'referral':
      return hi
        ? `${name}, दोस्तों को आमंत्रित करने से पहले रेफ़रल नियम और इनाम की शर्तें देखें।`
        : `${name}, explore the referral program and current bonus terms before inviting friends.`;
    case 'retention':
      return hi
        ? `${name}, अपनी सटीकता बढ़ाने के लिए गलत प्रश्नों की समीक्षा या एक छोटा अभ्यास टेस्ट हल करें।`
        : `${name}, sharpen your accuracy by fixing missed questions or taking a quick practice paper.`;
    case 'cross_sell':
    default:
      return hi
        ? `${name}, अपनी परीक्षा तैयारी के लिए नए मॉक टेस्ट और लाइव प्रतियोगिताएँ देखें।`
        : `${name}, explore recommended test series and upcoming contests matched to your goal.`;
  }
}

function applyBanditExploration(
  actions: RevenueAction[],
  explorationRate: number,
  rng: PetRng,
): RevenueAction[] {
  if (rng.next() > explorationRate) return actions;

  const explorable = actions.filter((a) => a.priority < 50);
  if (explorable.length === 0) return actions;

  const randomAction = rng.pick(explorable);
  return actions.map((a) => {
    if (a.id === randomAction.id) {
      return { ...a, expectedRevenue: a.expectedRevenue * 1.5, confidence: a.confidence * 0.8 };
    }
    return a;
  });
}
