import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  computeLevelProgress,
  paiseToCoins,
  petCohort,
  PET_DEFAULT_CONFIG,
  PET_DEFAULT_PREFERENCES,
  PET_PEEK_ZONES,
  petRouteMatches,
  type BehaviorRule,
  type CompeteTaxonomyPreferenceDto,
  type Eligibility,
  type PetCampaignSummary,
  type PetConfig,
  type PetContextDto,
  type PetPreferencesPatch,
  type PetPromotionSummary,
  type PetSegmentId,
  type PrizeTier,
} from '@testwise/shared';
import { createHash } from 'crypto';
import { AppConfigService } from '../app-config/app-config.service';
import { AttemptsService } from '../attempts/attempts.service';
import { isMinor as isUserMinor } from '../auth/user-mapper';
import type { AuditActor } from '../common/audit.service';
import { audienceReason } from '../common/eligibility';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { TelemetryService } from '../telemetry/telemetry.service';
import { countAnsweredToday, istDateKey, istDayStart, MissionsService } from '../engagement/engagement.services';
import { NotificationsService } from '../notifications/notifications.service';
import {
  CLICK_EVENTS,
  clampUnit,
  computeEmpiricalPsychology,
  DISMISS_EVENTS,
  evaluateRevenueCampaigns,
  formatCollectiveModel,
  inferPersonaFromTraits,
  rankServerRecommendations,
  TRAIT_KEYS,
  trainCollectiveArtifacts,
  zeroTraits,
  type TraitKey,
} from './pet-training';

export interface AnalyticsBatchEventInput {
  event?: string;
  eventType?: string;
  route?: string;
  category?: string;
  actionId?: string;
  templateId?: string;
  campaignId?: string;
  variant?: string;
  variantId?: string;
  deliveryId?: string;
  sessionId?: string;
  experiment?: string;
  tutorialId?: string;
  outcome?:
    | string
    | {
        action?: string;
        reward?: number;
        revenue?: number;
        coinsSpent?: number;
        timeToAction?: number;
      };
  reward?: number;
  revenuePaise?: number;
  timestamp?: number | string;
  context?: {
    route?: string;
    petState?: string;
    triggerId?: string;
    variantId?: string;
    experimentId?: string;
  };
  userPsychology?: {
    segments?: string[];
    [key: string]: unknown;
  };
  meta?: Record<string, unknown>;
}

export interface AnalyticsBatchInput {
  sessionId?: string;
  events: AnalyticsBatchEventInput[];
}

export interface DeliveryRecordInput {
  action: 'shown' | 'click' | 'dismiss' | 'ignore';
  sourceKind: string;
  sourceId: string;
  variantId?: string;
  actionId?: string;
  route: string;
  sessionId: string;
  deliveryId?: string;
}

export interface PsychologyPatchInput {
  openness?: number;
  conscientiousness?: number;
  extraversion?: number;
  agreeableness?: number;
  neuroticism?: number;
  competitiveness?: number;
  lossAversion?: number;
  instantGratification?: number;
  traits?: Partial<Record<TraitKey, number>>;
  segment?: string;
  segments?: string[];
  persona?: string;
  confidence?: number;
  sampleCount?: number;
  features?: Record<string, unknown>;
  revenuePropensity?: Record<string, number>;
  currentState?: Record<string, unknown>;
}

const PROMO_SOURCE_KINDS = new Set(['campaign', 'revenue_campaign', 'banner']);
const PSYCHOLOGY_STALE_MS = 6 * 3600_000;
const SCHEDULED_RETRAIN_CHECK_MS = 6 * 3_600_000;
const CONVERSION_OUTCOME_PRIORITY: Record<string, number> = {
  ORDER: 6,
  REGISTRATION: 5,
  DUEL_ENTRY: 4,
  DUEL: 3,
  REFERRAL_COMMISSION: 2,
  ATTEMPT: 1,
};

function normalizeBatchEventName(ev: AnalyticsBatchEventInput): string {
  if (ev.event) return ev.event;
  switch (ev.eventType) {
    case 'impression':
      return 'campaign_impression';
    case 'click':
      return 'campaign_clicked';
    case 'dismiss':
      return 'campaign_dismissed';
    default:
      return ev.eventType || '';
  }
}

function parseEventTimestamp(ts: number | string | undefined): Date {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    const ms = ts < 1e12 ? ts * 1000 : ts;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d;
  } else if (typeof ts === 'string' && ts.trim()) {
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

const SAFE_INTERACTION_BATCH_EVENTS = new Set([
  'impression',
  'click',
  'dismiss',
  'campaign_impression',
  'campaign_clicked',
  'campaign_dismissed',
]);

function resolvePetConfig(raw: unknown): PetConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return PET_DEFAULT_CONFIG;
  }
  const obj = raw as Partial<PetConfig>;
  return {
    ...PET_DEFAULT_CONFIG,
    ...obj,
    arbitration: {
      ...PET_DEFAULT_CONFIG.arbitration,
      ...(obj.arbitration ?? {}),
      recommendationWeights: {
        ...PET_DEFAULT_CONFIG.arbitration.recommendationWeights,
        ...(obj.arbitration?.recommendationWeights ?? {}),
      },
    },
    assetConfig: {
      ...PET_DEFAULT_CONFIG.assetConfig,
      ...(obj.assetConfig ?? {}),
    },
    analytics: {
      ...PET_DEFAULT_CONFIG.analytics,
      ...(obj.analytics ?? {}),
    },
    psychologyProfiling: {
      ...PET_DEFAULT_CONFIG.psychologyProfiling,
      ...(obj.psychologyProfiling ?? {}),
    },
    collectiveLearning: {
      ...PET_DEFAULT_CONFIG.collectiveLearning,
      ...(obj.collectiveLearning ?? {}),
      featureFlags: {
        ...PET_DEFAULT_CONFIG.collectiveLearning.featureFlags,
        ...(obj.collectiveLearning?.featureFlags ?? {}),
      },
    },
    revenueOptimization: {
      ...PET_DEFAULT_CONFIG.revenueOptimization,
      ...(obj.revenueOptimization ?? {}),
    },
    messageTemplates: Array.isArray(obj.messageTemplates) ? obj.messageTemplates : PET_DEFAULT_CONFIG.messageTemplates,
    campaigns: Array.isArray(obj.campaigns) ? obj.campaigns : PET_DEFAULT_CONFIG.campaigns,
    revenueCampaigns: Array.isArray(obj.revenueCampaigns) ? obj.revenueCampaigns : PET_DEFAULT_CONFIG.revenueCampaigns,
    experiments: Array.isArray(obj.experiments) ? obj.experiments : PET_DEFAULT_CONFIG.experiments,
    behaviorRules: Array.isArray(obj.behaviorRules) ? obj.behaviorRules : PET_DEFAULT_CONFIG.behaviorRules,
    tutorials: Array.isArray(obj.tutorials) ? obj.tutorials : PET_DEFAULT_CONFIG.tutorials,
  };
}

function computeConfigDigest(cfg: PetConfig): string {
  return createHash('sha256').update(JSON.stringify(cfg)).digest('hex').slice(0, 16);
}

function sanitizeDismissalCounts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = Math.floor(v);
    }
  }
  return out;
}

function isWithinIstQuietHours(now: Date, startHour: number, endHour: number): boolean {
  const istHour = new Date(now.getTime() + 330 * 60_000).getUTCHours();
  if (startHour === endHour) return false;
  if (startHour < endHour) return istHour >= startHour && istHour < endHour;
  return istHour >= startHour || istHour < endHour;
}

function serializePsychology(row: {
  userId: string;
  openness: number;
  conscientiousness: number;
  extraversion: number;
  agreeableness: number;
  neuroticism: number;
  competitiveness: number;
  lossAversion: number;
  instantGratification: number;
  segment: string;
  persona: string;
  confidence: number;
  sampleCount: number;
  features: unknown;
  updatedAt: Date;
}) {
  return {
    userId: row.userId,
    openness: row.openness,
    conscientiousness: row.conscientiousness,
    extraversion: row.extraversion,
    agreeableness: row.agreeableness,
    neuroticism: row.neuroticism,
    competitiveness: row.competitiveness,
    lossAversion: row.lossAversion,
    instantGratification: row.instantGratification,
    traits: {
      openness: row.openness,
      conscientiousness: row.conscientiousness,
      extraversion: row.extraversion,
      agreeableness: row.agreeableness,
      neuroticism: row.neuroticism,
      competitiveness: row.competitiveness,
      lossAversion: row.lossAversion,
      instantGratification: row.instantGratification,
    },
    segment: row.segment,
    persona: row.persona,
    confidence: row.confidence,
    sampleCount: row.sampleCount,
    features: (row.features ?? null) as Record<string, unknown> | null,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : new Date(row.updatedAt).toISOString(),
  };
}

function clipSummary(value: string | null | undefined, max = 180): string | null {
  if (!value) return null;
  const clean = value.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

interface DiscountEventRow {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  badgeEn: string | null;
  badgeHi: string | null;
  scopeType: string;
  examId: string | null;
  discountType: string;
  percentOff: number | null;
  amountOffPaise: number | null;
  stackWithCoupon: boolean;
  priority: number;
  endsAt: Date | string;
  items?: { seriesId: string }[];
  itemSeriesIds?: Set<string>;
}

function resolveSeriesDiscount(
  series: { id: string; examId?: string | null; pricePaise: number },
  events: DiscountEventRow[],
): { effectivePricePaise: number; winningEventSlug: string | null } {
  if (series.pricePaise <= 0 || events.length === 0) {
    return { effectivePricePaise: series.pricePaise, winningEventSlug: null };
  }
  let best: { priority: number; effectivePricePaise: number; slug: string } | null = null;
  for (const ev of events) {
    const itemIds = ev.itemSeriesIds ?? new Set((ev.items ?? []).map((i) => i.seriesId));
    const matches =
      ev.scopeType === 'ALL' ||
      (ev.scopeType === 'EXAM' && Boolean(ev.examId) && series.examId === ev.examId) ||
      (ev.scopeType === 'SELECTED' && itemIds.has(series.id));
    if (!matches) continue;

    let rawPrice: number | null = null;
    if (ev.discountType === 'PERCENT' && ev.percentOff != null && ev.percentOff > 0) {
      rawPrice = Math.round((series.pricePaise * (100 - ev.percentOff)) / 100);
    } else if (ev.discountType === 'FLAT_PAISE' && ev.amountOffPaise != null && ev.amountOffPaise > 0) {
      rawPrice = series.pricePaise - ev.amountOffPaise;
    }
    if (rawPrice === null) continue;
    const effective = Math.max(0, Math.min(series.pricePaise, rawPrice));
    if (effective >= series.pricePaise) continue;

    if (!best || ev.priority > best.priority || (ev.priority === best.priority && effective < best.effectivePricePaise)) {
      best = { priority: ev.priority, effectivePricePaise: effective, slug: ev.slug };
    }
  }
  return best ? { effectivePricePaise: best.effectivePricePaise, winningEventSlug: best.slug } : { effectivePricePaise: series.pricePaise, winningEventSlug: null };
}

function deriveServerSegments(input: {
  accountAgeDays: number;
  testsCompleted: number;
  paidOrdersCount: number;
  hasUnfinished: boolean;
  examCount: number;
  totalFriends: number;
  openTicketsCount: number;
  daysSinceLastActivity: number | null;
  streakDays: number;
  level: number;
  upcomingRegisteredCount: number;
  optedOut: boolean;
  recommendedSeriesCount: number;
}): PetSegmentId[] {
  const segs: PetSegmentId[] = [];
  if (input.optedOut) segs.push('promotions_opted_out');
  if (input.accountAgeDays <= 3) segs.push('newly_registered');
  if (input.testsCompleted < 2) segs.push('beginner_needs_guidance');
  if (input.daysSinceLastActivity !== null && input.daysSinceLastActivity >= 4) segs.push('inactive');
  else if (input.streakDays >= 2 || (input.daysSinceLastActivity !== null && input.daysSinceLastActivity >= 1)) segs.push('returning');
  if (input.testsCompleted >= 5 || input.level >= 4) segs.push('experienced');
  if (input.testsCompleted >= 2 && input.paidOrdersCount === 0) segs.push('active_free_learner');
  if (input.hasUnfinished) segs.push('unfinished_activity');
  if (input.examCount > 0) segs.push('exam_specific');
  if (input.recommendedSeriesCount > 0 && input.testsCompleted >= 1) segs.push('premium_interested');
  if (input.paidOrdersCount === 1) segs.push('first_time_customer');
  else if (input.paidOrdersCount >= 2) segs.push('existing_customer');
  if (input.totalFriends > 0) segs.push('referral_participant');
  if (input.openTicketsCount > 0) segs.push('pending_support');
  if (input.upcomingRegisteredCount > 0) segs.push('event_interested');
  return segs;
}

function evaluateBehaviorRules(
  rules: BehaviorRule[],
  ctx: {
    now: Date;
    activeRoute?: string;
    segments: PetSegmentId[];
    urgencySignals: string[];
    psychology?: Record<TraitKey, number> | null;
  },
): { matchedRuleIds: string[]; suppressedByRule: boolean } {
  const ist = new Date(ctx.now.getTime() + 330 * 60_000);
  const istHour = ist.getUTCHours();
  const istDay = ist.getUTCDay();
  const sorted = [...rules].filter((r) => r.enabled).sort((a, b) => b.priority - a.priority);
  const matchedRuleIds: string[] = [];
  let suppressedByRule = false;

  for (const rule of sorted) {
    const cond = rule.condition;
    if (cond.segments && cond.segments.length > 0 && !cond.segments.some((s) => ctx.segments.includes(s))) {
      continue;
    }
    if (cond.context?.route) {
      if (!ctx.activeRoute) continue;
      if (cond.context.route !== '*' && !petRouteMatches(cond.context.route, ctx.activeRoute)) continue;
    }
    if (cond.context?.timeOfDay) {
      const { min, max } = cond.context.timeOfDay;
      const inRange = min <= max ? istHour >= min && istHour <= max : istHour >= min || istHour <= max;
      if (!inRange) continue;
    }
    if (cond.context?.dayOfWeek && cond.context.dayOfWeek.length > 0 && !cond.context.dayOfWeek.includes(istDay)) {
      continue;
    }
    if (cond.userState?.urgencySignals && cond.userState.urgencySignals.length > 0) {
      if (!cond.userState.urgencySignals.some((sig) => ctx.urgencySignals.includes(sig))) continue;
    }
    if (cond.traits) {
      if (!ctx.psychology) continue;
      let traitsOk = true;
      for (const [k, range] of Object.entries(cond.traits)) {
        const val = ctx.psychology[k as TraitKey];
        if (val === undefined || val < range.min || val > range.max) {
          traitsOk = false;
          break;
        }
      }
      if (!traitsOk) continue;
    }
    matchedRuleIds.push(rule.id);
    if (rule.action.type === 'suppress_pet') {
      suppressedByRule = true;
    }
  }

  return { matchedRuleIds, suppressedByRule };
}

@Injectable()
export class PetService implements OnModuleInit, OnModuleDestroy {
  private static readonly SHARED_CATALOG_TTL_MS = 30_000;
  private retrainTimer: ReturnType<typeof setInterval> | null = null;
  private retrainStartupTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly sharedCatalogCache = new Map<string, { value: unknown; exp: number }>();
  private readonly sharedCatalogInflight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly attempts: AttemptsService,
    private readonly notifications: NotificationsService,
    private readonly missions: MissionsService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly telemetry?: TelemetryService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined) return;
    this.retrainTimer = setInterval(() => {
      void this.maybeRunScheduledRetrain().catch(() => undefined);
    }, SCHEDULED_RETRAIN_CHECK_MS);
    this.retrainTimer.unref?.();

    this.retrainStartupTimer = setTimeout(() => {
      void this.maybeRunScheduledRetrain().catch(() => undefined);
    }, 600_000);
    this.retrainStartupTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.retrainTimer) {
      clearInterval(this.retrainTimer);
      this.retrainTimer = null;
    }
    if (this.retrainStartupTimer) {
      clearTimeout(this.retrainStartupTimer);
      this.retrainStartupTimer = null;
    }
  }

  invalidateSharedCatalogCache() {
    this.sharedCatalogCache.clear();
  }

  private async loadSharedCatalogSlice(
    tournamentsEnabled: boolean,
    storeEnabled: boolean,
    paidDuelsEnabled: boolean,
    now: Date,
  ) {
    const key = `${tournamentsEnabled ? 1 : 0}:${storeEnabled ? 1 : 0}:${paidDuelsEnabled ? 1 : 0}`;
    const hit = this.sharedCatalogCache.get(key);
    if (hit && hit.exp > Date.now()) {
      return hit.value as ReturnType<typeof fetchSlice> extends Promise<infer T> ? T : never;
    }
    const existing = this.sharedCatalogInflight.get(key);
    if (existing) {
      return existing as ReturnType<typeof fetchSlice>;
    }
    const fetchSlice = async () => {
      const [
        liveCount,
        upcomingCount,
        featuredTournaments,
        publishedSeriesRows,
        activeDiscountEventsRaw,
        activeCouponsRaw,
        activeBanners,
        cheapestPack,
        allPacksRows,
        duelOffersRows,
        faqs,
        activeRewards,
        activeCollectiveRow,
      ] = await Promise.all([
        tournamentsEnabled ? this.prisma.tournament.count({ where: { status: 'LIVE' } }) : Promise.resolve(0),
        tournamentsEnabled ? this.prisma.tournament.count({ where: { status: { in: ['REG_OPEN', 'SCHEDULED'] } } }) : Promise.resolve(0),
        tournamentsEnabled
          ? (this.prisma.tournament.findMany?.({
              where: { status: { in: ['LIVE', 'REG_OPEN', 'SCHEDULED'] }, endsAt: { gt: now } },
              orderBy: [{ featured: 'desc' }, { startsAt: 'asc' }],
              take: 6,
              select: {
                slug: true,
                examId: true,
                titleEn: true,
                titleHi: true,
                status: true,
                format: true,
                entryMode: true,
                entryFeePaise: true,
                prizePoolPaise: true,
                prizeTiers: true,
                maxParticipants: true,
                registrationClosesAt: true,
                startsAt: true,
                endsAt: true,
                questionCount: true,
                durationMinutes: true,
                proctorMode: true,
                eligibility: true,
                rulesEn: true,
                rulesHi: true,
                _count: {
                  select: {
                    registrations: {
                      where: {
                        OR: [
                          { status: 'CONFIRMED' },
                          { status: 'PENDING_PAYMENT', order: { status: 'CREATED', expiresAt: { gt: now } } },
                        ],
                      },
                    },
                  },
                },
              },
            }) ?? Promise.resolve([]))
          : Promise.resolve([]),
        storeEnabled
          ? (this.prisma.testSeries?.findMany?.({
              where: { status: 'PUBLISHED' },
              orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }],
              take: 12,
              select: {
                id: true,
                slug: true,
                titleEn: true,
                titleHi: true,
                examId: true,
                pricePaise: true,
                mrpPaise: true,
                exam: { select: { nameEn: true, nameHi: true } },
                tests: { where: { test: { status: 'PUBLISHED' } }, select: { freePreview: true } },
              },
            }) ?? Promise.resolve([]))
          : Promise.resolve([]),
        storeEnabled
          ? (this.prisma.storeDiscountEvent?.findMany?.({
              where: { active: true, startsAt: { lte: now }, endsAt: { gt: now } },
              include: { items: { select: { seriesId: true } } },
              orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
            }) ?? Promise.resolve([]))
          : Promise.resolve([]),
        storeEnabled
          ? (this.prisma.coupon?.findMany?.({
              where: {
                active: true,
                appliesTo: { in: ['ALL', 'SERIES'] },
                AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
              },
              orderBy: { createdAt: 'desc' },
              take: 10,
            }) ?? Promise.resolve([]))
          : Promise.resolve([]),
        this.prisma.banner?.findMany?.({
          where: {
            active: true,
            placement: { in: ['EVENT_AD', 'HERO_CAROUSEL', 'HOME_CAROUSEL', 'STORE_CAROUSEL'] },
            AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
          take: 15,
          select: {
            id: true,
            placement: true,
            tagEn: true,
            tagHi: true,
            titleEn: true,
            titleHi: true,
            subtitleEn: true,
            subtitleHi: true,
            ctaEn: true,
            ctaHi: true,
            linkType: true,
            linkTarget: true,
            active: true,
            videoUrl: true,
            interactiveOverlay: true,
          },
        }) ?? Promise.resolve([]),
        this.prisma.coinPack?.findFirst?.({
          where: { active: true },
          orderBy: [{ pricePaise: 'asc' }, { sortOrder: 'asc' }],
          select: { id: true, titleEn: true, titleHi: true, coins: true, bonusCoins: true, pricePaise: true },
        }) ?? Promise.resolve(null),
        this.prisma.coinPack?.findMany?.({
          where: { active: true },
          orderBy: [{ pricePaise: 'asc' }, { sortOrder: 'asc' }],
          select: { id: true, titleEn: true, titleHi: true, coins: true, bonusCoins: true, pricePaise: true, badgeEn: true, badgeHi: true },
        }) ?? Promise.resolve([]),
        paidDuelsEnabled
          ? (this.prisma.duelOffer?.findMany
              ? this.prisma.duelOffer.findMany({
                  where: { status: 'LIVE' },
                  orderBy: { entryCoins: 'asc' },
                  include: { rooms: { select: { id: true, status: true, playerAId: true, playerBId: true, duelId: true } } },
                })
              : this.prisma.duelOffer?.findFirst
                ? this.prisma.duelOffer
                    .findFirst({
                      where: { status: 'LIVE' },
                      orderBy: { entryCoins: 'asc' },
                      select: { id: true, titleEn: true, titleHi: true, entryCoins: true, prizeCoins: true, questionCount: true },
                    })
                    .then((row) => (row ? [row] : []))
                : Promise.resolve([]))
          : Promise.resolve([]),
        this.prisma.faq.findMany({
          where: { active: true },
          orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
          select: { id: true, category: true, questionEn: true, questionHi: true, answerEn: true, answerHi: true },
          take: 6,
        }),
        this.prisma.rewardItem?.findMany?.({
          where: { active: true },
          orderBy: [{ coinCost: 'asc' }, { sortOrder: 'asc' }],
          select: { id: true, kind: true, titleEn: true, titleHi: true, coinCost: true, stock: true, allowPurchasedCoins: true },
          take: 50,
        }) ?? Promise.resolve([]),
        this.prisma.collectiveLearningModel?.findFirst?.({
          where: { status: 'active' },
          orderBy: { version: 'desc' },
        }) ?? Promise.resolve(null),
      ]);
      return {
        liveCount,
        upcomingCount,
        featuredTournaments,
        publishedSeriesRows,
        activeDiscountEventsRaw,
        activeCouponsRaw,
        activeBanners,
        cheapestPack,
        allPacksRows,
        duelOffersRows,
        faqs,
        activeRewards,
        activeCollectiveRow,
      };
    };

    const p = fetchSlice()
      .then((val) => {
        this.sharedCatalogCache.set(key, { value: val, exp: Date.now() + PetService.SHARED_CATALOG_TTL_MS });
        return val;
      })
      .finally(() => {
        this.sharedCatalogInflight.delete(key);
      });
    this.sharedCatalogInflight.set(key, p);
    return p;
  }

  private async maybeRunScheduledRetrain() {
    const rawCfg = await Promise.resolve(this.config?.get?.('pet.published')).catch(() => null);
    const petCfg = resolvePetConfig(rawCfg);
    if (!petCfg.collectiveLearning?.enabled) return;
    const exec = async () => {
      const latest = await this.prisma.collectiveLearningModel?.findFirst?.({
        where: { status: 'active' },
        orderBy: { version: 'desc' },
        select: { trainedAt: true },
      });
      const intervalHours = Math.max(1, petCfg.collectiveLearning.retrainIntervalHours ?? 168);
      if (!latest || Date.now() - new Date(latest.trainedAt).getTime() >= intervalHours * 3600_000) {
        await this.retrainCollectiveModel('scheduled');
      }
    };
    if (this.redis?.withLock) {
      await this.redis.withLock('job:pet-collective-retrain', 300_000, exec);
    } else {
      await exec();
    }
  }

  async getMe(userId: string) {
    const [preferences, rows] = await Promise.all([
      this.prisma.petPreference.findUnique({
        where: { userId },
        select: {
          hidden: true,
          paused: true,
          reducedMotion: true,
          muted: true,
          promotionsDisabled: true,
          personalizationConsent: true,
          telemetryConsent: true,
        },
      }),
      this.prisma.petTutorialHistory.findMany({
        where: { userId },
        select: { tutorialId: true, status: true, version: true },
      }),
    ]);
    return {
      preferences: { ...PET_DEFAULT_PREFERENCES, ...(preferences ?? {}) },
      history: Object.fromEntries(rows.map((r) => [r.tutorialId, r.status])),
      historyVersions: Object.fromEntries(rows.map((r) => [r.tutorialId, r.version ?? 1])),
    };
  }

  async savePreferences(userId: string, body: PetPreferencesPatch) {
    const saved = await this.prisma.petPreference.upsert({
      where: { userId },
      create: { userId, ...PET_DEFAULT_PREFERENCES, ...body },
      update: body,
      select: {
        hidden: true,
        paused: true,
        reducedMotion: true,
        muted: true,
        promotionsDisabled: true,
        personalizationConsent: true,
        telemetryConsent: true,
      },
    });
    this.telemetry?.invalidateConsent(userId);
    if (body.personalizationConsent === false) {
      if (this.prisma.userPsychologyProfile?.deleteMany) {
        await this.prisma.userPsychologyProfile.deleteMany({ where: { userId } });
      } else if (this.prisma.userPsychologyProfile?.updateMany) {
        await this.prisma.userPsychologyProfile.updateMany({
          where: { userId },
          data: {
            openness: 0.5,
            conscientiousness: 0.5,
            extraversion: 0.5,
            agreeableness: 0.5,
            neuroticism: 0.3,
            competitiveness: 0.5,
            lossAversion: 0.5,
            instantGratification: 0.5,
            segment: 'general',
            persona: 'explorer',
            confidence: 0,
            sampleCount: 0,
            features: Prisma.DbNull,
          },
        });
      }
    }
    return saved;
  }

  async saveHistory(userId: string, tutorialId: string, status: string, version = 1) {
    if (status === 'started') {
      await this.prisma.petTutorialHistory.createMany({
        data: [{ userId, tutorialId, status, version }],
        skipDuplicates: true,
      });
    } else {
      await this.prisma.petTutorialHistory.upsert({
        where: { userId_tutorialId: { userId, tutorialId } },
        create: { userId, tutorialId, status, version },
        update: { status, version },
      });
    }
    return { ok: true };
  }

  async recordEvent(
    userId: string,
    input: {
      event: string;
      tutorialId?: string;
      route: string;
      experiment: string;
      dedupeKey?: string;
      dedupeWindowSeconds?: number;
      sessionId?: string;
      campaignId?: string;
      variantId?: string;
      deliveryId?: string;
      meta?: Record<string, string | number | boolean | null>;
    },
  ) {
    const pref = await this.prisma.petPreference?.findUnique?.({
      where: { userId },
      select: { telemetryConsent: true },
    });
    if (pref?.telemetryConsent === false) {
      return { ok: true, deduplicated: false, skipped: 'telemetry_opt_out' as const };
    }

    if (input.dedupeKey) {
      const windowSec = Math.max(10, Math.min(86400, input.dedupeWindowSeconds ?? 1800));
      const since = new Date(Date.now() - windowSec * 1000);
      const existing = await this.prisma.petEvent.findFirst({
        where: { userId, event: input.event, dedupeKey: input.dedupeKey, createdAt: { gte: since } },
        select: { id: true },
      });
      if (existing) return { ok: true, deduplicated: true };
    }
    const campaignId = input.campaignId ?? (typeof input.meta?.campaignId === 'string' ? input.meta.campaignId : null);
    const variantId = input.variantId ?? (typeof input.meta?.variantId === 'string' ? input.meta.variantId : null);
    await this.prisma.petEvent.create({
      data: {
        userId,
        event: input.event,
        tutorialId: input.tutorialId,
        route: input.route,
        experiment: input.experiment,
        dedupeKey: input.dedupeKey ?? null,
        sessionId: input.sessionId ?? null,
        campaignId,
        variantId,
        deliveryId: input.deliveryId ?? null,
        meta: input.meta ? (input.meta as Prisma.InputJsonValue) : Prisma.DbNull,
      },
    });
    return { ok: true, deduplicated: false };
  }

  async recordDelivery(userId: string, input: DeliveryRecordInput) {
    const now = new Date();
    const dayStart = istDayStart(now);
    const [rawCfg, prefRow, stateRow, todayDeliveries, lastSourceDelivery] = await Promise.all([
      Promise.resolve(this.config.get?.('pet.published')).catch(() => null),
      this.prisma.petPreference?.findUnique?.({
        where: { userId },
        select: { hidden: true, paused: true, promotionsDisabled: true },
      }) ?? Promise.resolve(null),
      this.prisma.petState?.findUnique?.({
        where: { userId },
      }) ?? Promise.resolve(null),
      this.prisma.petDelivery?.findMany?.({
        where: { userId, shownAt: { gte: dayStart } },
        orderBy: { shownAt: 'desc' },
      }) ?? Promise.resolve([]),
      this.prisma.petDelivery?.findFirst?.({
        where: { userId, sourceId: input.sourceId },
        orderBy: { shownAt: 'desc' },
        select: { id: true, shownAt: true },
      }) ?? Promise.resolve(null),
    ]);

    const petCfg = resolvePetConfig(rawCfg);
    const dismissalCounts = sanitizeDismissalCounts(stateRow?.dismissalCounts);
    const camp =
      petCfg.campaigns.find((c) => c.id === input.sourceId) ??
      petCfg.revenueCampaigns.find((c) => c.id === input.sourceId);

    if (input.action === 'shown') {
      const isPromo = PROMO_SOURCE_KINDS.has(input.sourceKind);
      const deny = (reason: string) => ({ ok: false, allowed: false, reason, deliveryId: null as string | null });

      if (petCfg.enabled === false) return deny('companion_disabled');
      if (prefRow?.hidden || prefRow?.paused) return deny('user_opt_out');
      if (isPromo && !petCfg.promotionsEnabled) return deny('promotion_kill_switch');
      if (isPromo && prefRow?.promotionsDisabled) return deny('promotions_opted_out');
      if (stateRow?.suppressedUntil && new Date(stateRow.suppressedUntil).getTime() > now.getTime()) {
        return deny('user_suppressed');
      }

      const hideAfterDismissals = camp?.hideAfterDismissals ?? petCfg.quietAfterDismissals ?? 2;
      if ((dismissalCounts[input.sourceId] ?? 0) >= hideAfterDismissals) {
        return deny('dismissal_suppressed');
      }

      if (isPromo) {
        const promoToday = todayDeliveries.filter((d) => PROMO_SOURCE_KINDS.has(d.sourceKind));
        const promoSession = promoToday.filter((d) => d.sessionId === input.sessionId);
        const dailyCap = petCfg.maxPromotionsPerDay ?? 2;
        const sessionCap = petCfg.maxPromotionsPerSession ?? 1;
        if (promoToday.length >= dailyCap) return deny('daily_promo_cap');
        if (promoSession.length >= sessionCap) return deny('session_promo_cap');
        const minIntervalMs = (petCfg.minSecondsBetweenUnsolicited ?? 90) * 1000;
        if (stateRow?.lastProactiveAt && now.getTime() - new Date(stateRow.lastProactiveAt).getTime() < minIntervalMs) {
          return deny('cooldown_active');
        }
      }

      const campDailyCap = camp?.maxImpressionsPerDay ?? petCfg.maxPromotionsPerDay ?? 2;
      const campSessionCap = camp?.maxImpressionsPerSession ?? petCfg.maxPromotionsPerSession ?? 1;
      const sourceToday = todayDeliveries.filter((d) => d.sourceId === input.sourceId);
      const sourceSession = sourceToday.filter((d) => d.sessionId === input.sessionId);
      if (sourceToday.length >= campDailyCap) return deny('source_daily_cap');
      if (sourceSession.length >= campSessionCap) return deny('source_session_cap');

      const cooldownMs = (camp?.cooldownSeconds ?? petCfg.cooldownSeconds ?? 180) * 1000;
      if (lastSourceDelivery && now.getTime() - new Date(lastSourceDelivery.shownAt).getTime() < cooldownMs) {
        return deny('source_cooldown');
      }

      const created = this.prisma.petDelivery?.create
        ? await this.prisma.petDelivery.create({
            data: {
              userId,
              sessionId: input.sessionId,
              sourceKind: input.sourceKind,
              sourceId: input.sourceId,
              variantId: input.variantId ?? null,
              actionId: input.actionId ?? null,
              route: input.route,
              shownAt: now,
            },
            select: { id: true },
          })
        : { id: `del-${now.getTime()}` };

      if (this.prisma.petState?.upsert) {
        await this.prisma.petState.upsert({
          where: { userId },
          create: {
            userId,
            sessionsCount: 1,
            lastRoute: input.route,
            lastProactiveAt: now,
            dismissalCounts: dismissalCounts as Prisma.InputJsonValue,
          },
          update: {
            lastRoute: input.route,
            lastProactiveAt: now,
          },
        });
      }

      return { ok: true, allowed: true, deliveryId: created.id };
    }

    // click | dismiss | ignore
    let targetId = input.deliveryId ?? null;
    const fieldPatch =
      input.action === 'click'
        ? { clickedAt: now }
        : input.action === 'dismiss'
          ? { dismissedAt: now }
          : { ignoredAt: now };

    if (targetId && this.prisma.petDelivery?.findFirst) {
      const owned = await this.prisma.petDelivery.findFirst({
        where: { id: targetId, userId },
        select: { id: true },
      });
      if (!owned) targetId = null;
    }
    if (!targetId && this.prisma.petDelivery?.findFirst) {
      const recent = await this.prisma.petDelivery.findFirst({
        where: { userId, sourceKind: input.sourceKind, sourceId: input.sourceId },
        orderBy: { shownAt: 'desc' },
        select: { id: true },
      });
      targetId = recent?.id ?? null;
    }

    if (targetId && this.prisma.petDelivery?.update) {
      await this.prisma.petDelivery.update({
        where: { id: targetId },
        data: fieldPatch,
      });
    } else if (this.prisma.petDelivery?.create) {
      const created = await this.prisma.petDelivery.create({
        data: {
          userId,
          sessionId: input.sessionId,
          sourceKind: input.sourceKind,
          sourceId: input.sourceId,
          variantId: input.variantId ?? null,
          actionId: input.actionId ?? null,
          route: input.route,
          shownAt: now,
          ...fieldPatch,
        },
        select: { id: true },
      });
      targetId = created.id;
    }

    if (input.action === 'dismiss') {
      dismissalCounts[input.sourceId] = (dismissalCounts[input.sourceId] ?? 0) + 1;
      const totalDismissals = Object.values(dismissalCounts).reduce((sum, n) => sum + n, 0);
      const quietLimit = petCfg.quietAfterDismissals ?? 2;
      const shouldQuiet = totalDismissals >= quietLimit && (totalDismissals % quietLimit === 0);
      const suppressedUntil = shouldQuiet
        ? new Date(now.getTime() + Math.max(60, petCfg.cooldownSeconds ?? 180) * 1000)
        : undefined;

      if (this.prisma.petState?.upsert) {
        await this.prisma.petState.upsert({
          where: { userId },
          create: {
            userId,
            sessionsCount: 1,
            lastRoute: input.route,
            dismissalCounts: dismissalCounts as Prisma.InputJsonValue,
            ...(suppressedUntil ? { suppressedUntil } : {}),
          },
          update: {
            lastRoute: input.route,
            dismissalCounts: dismissalCounts as Prisma.InputJsonValue,
            ...(suppressedUntil ? { suppressedUntil } : {}),
          },
        });
      }
    }

    return { ok: true, allowed: true, deliveryId: targetId, dismissalCounts };
  }

  async setKillSwitch(
    input: { target: 'companion' | 'promotions'; enabled: boolean; reason: string },
    actor: AuditActor = { type: 'ADMIN', id: null },
  ) {
    const currentRaw = await Promise.resolve(this.config.get?.('pet.published')).catch(() => null);
    const current = resolvePetConfig(currentRaw);
    const before = { enabled: current.enabled, promotionsEnabled: current.promotionsEnabled };
    const next: PetConfig = {
      ...current,
      ...(input.target === 'companion' ? { enabled: input.enabled } : { promotionsEnabled: input.enabled }),
    };

    const configSvc = this.config as unknown as {
      set?: (key: 'pet.published', value: PetConfig, actor?: AuditActor) => Promise<unknown>;
      update?: (key: 'pet.published', value: PetConfig, actor?: AuditActor) => Promise<unknown>;
    };
    if (typeof configSvc.set === 'function') {
      await configSvc.set('pet.published', next, actor);
    } else if (typeof configSvc.update === 'function') {
      await configSvc.update('pet.published', next, actor);
    }

    return {
      ok: true,
      target: input.target,
      enabled: input.enabled,
      reason: input.reason,
      before,
      after: { enabled: next.enabled, promotionsEnabled: next.promotionsEnabled },
    };
  }

  private buildRuntimeSettings(
    petCfg: PetConfig,
    telemetryConsent: boolean,
    personalizationConsent = true,
  ): NonNullable<PetContextDto['runtimeSettings']> {
    return {
      enabled: Boolean(petCfg.enabled),
      promotionsEnabled: Boolean(petCfg.promotionsEnabled),
      recommendations: Boolean(petCfg.recommendations),
      celebrate: Boolean(petCfg.celebrate),
      peekingEnabled: Boolean(petCfg.peekingEnabled),
      autonomyEnabled: Boolean(petCfg.autonomyEnabled),
      notificationsEnabled: Boolean(petCfg.notificationsEnabled),
      scrollSuggestionsEnabled: Boolean(petCfg.scrollSuggestionsEnabled),
      supportEnabled: Boolean(petCfg.supportEnabled),
      speed: petCfg.speed,
      greetingHours: petCfg.greetingHours,
      greetingDelayMs: petCfg.greetingDelayMs ?? 1400,
      alwaysGreetOnOpen: petCfg.alwaysGreetOnOpen ?? true,
      cooldownSeconds: petCfg.cooldownSeconds,
      maxAppearances: petCfg.maxAppearances,
      maxUnsolicitedPerSession: petCfg.maxUnsolicitedPerSession ?? 2,
      minSecondsBetweenUnsolicited: petCfg.minSecondsBetweenUnsolicited ?? 90,
      maxPromotionsPerDay: petCfg.maxPromotionsPerDay ?? 2,
      maxPromotionsPerSession: petCfg.maxPromotionsPerSession ?? 1,
      quietAfterDismissals: petCfg.quietAfterDismissals ?? 2,
      idleSeconds: petCfg.idleSeconds,
      idlePeekSeconds: petCfg.idlePeekSeconds ?? 90,
      peekProbability: petCfg.peekProbability ?? 0.35,
      dock: petCfg.dock,
      rolloutPercent: petCfg.rolloutPercent,
      peekZones: petCfg.peekZones ?? [...PET_PEEK_ZONES],
      safeZones: petCfg.safeZones ?? ['dock', 'upper-right', 'middle-right', 'lower-right', 'middle-left', 'upper-left'],
      arbitration: petCfg.arbitration ?? PET_DEFAULT_CONFIG.arbitration,
      assetConfig: petCfg.assetConfig ?? PET_DEFAULT_CONFIG.assetConfig,
      consentRequired: petCfg.analytics?.consentRequired ?? true,
      analyticsEnabled: (petCfg.analytics?.enabled ?? true) && telemetryConsent,
      psychologyEnabled: Boolean(petCfg.psychologyProfiling?.enabled) && personalizationConsent,
      collectiveEnabled: Boolean(petCfg.collectiveLearning?.enabled),
      revenueEnabled: Boolean(petCfg.revenueOptimization?.enabled) && Boolean(petCfg.promotionsEnabled),
    };
  }

  /**
   * Builds a strictly grounded, authorized student context snapshot without sending
   * raw database rows, triggering side-effect coin grants, or leaking unredacted PII.
   */
  async getContext(
    userId: string,
    route?: string,
    sessionId?: string,
    options?: { readOnly?: boolean },
  ): Promise<PetContextDto> {
    const now = new Date();
    const soonWindow = new Date(now.getTime() + 48 * 3600_000);
    const activeRoute = route && /^\/[a-zA-Z0-9/_:-]*$/.test(route) ? route.slice(0, 180) : undefined;
    const activeSessionId = sessionId && /^[a-zA-Z0-9_.:-]{1,120}$/.test(sessionId) ? sessionId : undefined;
    const dayStart = istDayStart(now);
    const dayKey = istDateKey(now);

    const [
      user,
      userExams,
      coinsCfg,
      walletCfg,
      referralCfg,
      duelsCfg,
      paidDuelsCfg,
      flagsCfg,
      supportCfg,
      ageCfg,
      moneyCfg,
      proctorCfg,
      publishedPetCfg,
      progCfg,
      petPrefRow,
      petStateRow,
    ] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          displayName: true,
          language: true,
          audience: true,
          classLevel: true,
          dateOfBirth: true,
          guardianConsent: true,
          onboardedAt: true,
          referredById: true,
          email: true,
          firebaseUid: true,
          authProvider: true,
          createdAt: true,
          xp: true,
          streakDays: true,
          dailyGoalQuestions: true,
          duelRating: true,
          duelWins: true,
          duelLosses: true,
          duelDraws: true,
          duelStreak: true,
          referralCode: true,
          lastActiveOn: true,
          totalActiveMs: true,
        },
      }),
      this.prisma.userExam.findMany({
        where: { userId },
        include: { exam: { select: { id: true, nameEn: true, nameHi: true } } },
      }),
      this.config.get('gamification.coins'),
      this.config.get('wallet.settings'),
      this.config.get('referral.settings'),
      this.config.get('duels.settings'),
      this.config.get('duels.paid'),
      this.config.get('features.flags'),
      this.config.get('support.contact'),
      this.config.get('policy.age'),
      Promise.resolve(this.config.get?.('policy.money')).catch(() => null),
      Promise.resolve(this.config.get?.('proctoring.policy')).catch(() => null),
      this.config.get('pet.published'),
      Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null),
      this.prisma.petPreference?.findUnique?.({
        where: { userId },
        select: {
          hidden: true,
          paused: true,
          promotionsDisabled: true,
          personalizationConsent: true,
          telemetryConsent: true,
        },
      }) ?? Promise.resolve(null),
      this.prisma.petState?.findUnique?.({
        where: { userId },
      }) ?? Promise.resolve(null),
    ]);

    const petCfg = resolvePetConfig(publishedPetCfg);
    const configDigest = computeConfigDigest(petCfg);
    const telemetryConsent = petPrefRow?.telemetryConsent !== false;
    const personalizationConsent = petPrefRow?.personalizationConsent !== false;
    const runtimeSettings = this.buildRuntimeSettings(petCfg, telemetryConsent, personalizationConsent);

    const adultAge = (ageCfg as { adultAge?: number } | null)?.adultAge ?? 18;
    const minorPaidEntryAllowed = Boolean((ageCfg as { minorPaidEntryAllowed?: boolean } | null)?.minorPaidEntryAllowed);
    const isMinor = isUserMinor({ dateOfBirth: user.dateOfBirth ?? null, audience: user.audience ?? null }, adultAge);
    const dobSet = Boolean(user.dateOfBirth);
    const minorTopUpAllowed = Boolean(walletCfg?.minorTopUpAllowed) || (dobSet && !isMinor);
    const emailVerified = Boolean(user.email && (user.firebaseUid || user.authProvider !== 'PASSWORD'));
    const firstName = user.displayName.trim().split(/\s+/)[0] || user.displayName;
    const levelInfo = computeLevelProgress(user.xp, coinsCfg?.xpPerLevel ?? 100, progCfg?.levelTitles);
    const goal = user.dailyGoalQuestions ?? 25;
    const coinValuePaise = Math.max(1, walletCfg?.coinValuePaise ?? 10);
    const createdAtDate = (user as { createdAt?: Date | string }).createdAt;
    const accountAgeDays = createdAtDate
      ? Math.max(0, Math.floor((now.getTime() - new Date(createdAtDate).getTime()) / 86_400_000))
      : 0;
    const daysSinceLastActivity = user.lastActiveOn
      ? Math.max(0, Math.floor((now.getTime() - new Date(user.lastActiveOn).getTime()) / 86_400_000))
      : null;

    const persistentDismissals = sanitizeDismissalCounts(petStateRow?.dismissalCounts);
    const baseMemory: NonNullable<PetContextDto['memory']> = {
      sessionsCount: petStateRow?.sessionsCount ?? 0,
      lastRoute: petStateRow?.lastRoute ?? activeRoute ?? null,
      dismissalCounts: persistentDismissals,
      suppressedUntil: petStateRow?.suppressedUntil ? new Date(petStateRow.suppressedUntil).toISOString() : null,
      lastProactiveAt: petStateRow?.lastProactiveAt ? new Date(petStateRow.lastProactiveAt).toISOString() : null,
    };

    const tiers = [...(duelsCfg?.tiers ?? [])].sort((a, b) => a.minRating - b.minRating);
    const rating = user.duelRating ?? 1200;
    const matchedTier = tiers.filter((t) => rating >= t.minRating).pop() ?? tiers[0] ?? { name: 'Bronze', nameHi: 'कांस्य' };

    const sessionCap = petCfg.maxPromotionsPerSession ?? 1;
    const dailyCap = petCfg.maxPromotionsPerDay ?? 2;
    const minIntervalSeconds = petCfg.minSecondsBetweenUnsolicited ?? 90;
    const cohortBucket = petCohort(userId, `${petCfg.experiment}:ab`);
    const cohort: 'control' | 'treatment' = petCfg.experiment.includes('-ab') && cohortBucket < 15 ? 'control' : 'treatment';

    // Immediate kill-switch / paused short-circuit
    if (petCfg.enabled === false || petPrefRow?.paused) {
      const disabledReason = petCfg.enabled === false ? 'companion_disabled' : 'user_paused';
      const dailyArr = (coinsCfg as { dailyRewards?: number[] } | null)?.dailyRewards ?? [10, 15, 20, 25, 30, 40, 50];
      const streakCount = Math.max(1, user.streakDays ?? 0);
      const cycleDay = ((streakCount - 1) % dailyArr.length) + 1;
      const streakMilestonesCfg = (coinsCfg as { streakMilestones?: { days: number; coins: number }[] } | null)?.streakMilestones ?? [];
      const referralEnabled = Boolean(referralCfg?.enabled && walletCfg?.enabled && walletCfg?.automaticCoinGrantsEnabled);
      return {
        generatedAt: now.toISOString(),
        companionEnabled: false,
        configDigest,
        runtimeSettings,
        user: {
          id: user.id,
          firstName,
          displayName: user.displayName,
          language: user.language,
          audience: user.audience,
          classLevel: user.classLevel,
          examNames: userExams.map((ue) => ({ en: ue.exam.nameEn, hi: ue.exam.nameHi })),
          xp: user.xp,
          level: levelInfo.level,
          xpForNextLevel: levelInfo.xpForNext,
          xpIntoLevel: levelInfo.xpIntoLevel,
          streakDays: user.streakDays,
          dailyGoalQuestions: goal,
          answeredToday: 0,
          goalCompletedToday: false,
          accountAgeDays,
          isMinor,
          minorTopUpAllowed,
          minorPaidEntryAllowed,
          onboarded: user.onboardedAt != null,
          guardianConsent: Boolean(user.guardianConsent),
          dobSet,
          emailVerified,
          referredByClaimed: Boolean(user.referredById),
        },
        learning: {
          testsCompleted: 0,
          averageAccuracy: 0,
          lastScorePercent: null,
          bestScorePercent: null,
          isLatestPersonalBest: false,
          daysSinceLastActivity,
          unfinishedAttempt: null,
          openAttemptsCount: 0,
          enrolledSeries: null,
          weakSubject: null,
          weakSubjects: [],
          weakTopics: [],
          recentAttempts: [],
          mistakesCount: 0,
          missions: [],
        },
        competitions: {
          liveCount: 0,
          upcomingCount: 0,
          upcomingRegistered: [],
          featuredContests: [],
        },
        duels: {
          enabled: flagsCfg?.duels !== false,
          paidEnabled: Boolean(paidDuelsCfg?.enabled && walletCfg?.enabled && flagsCfg?.duels !== false),
          rating,
          tierName: matchedTier.name,
          tierNameHi: matchedTier.nameHi || matchedTier.name,
          wins: user.duelWins ?? 0,
          streak: user.duelStreak ?? 0,
          losses: user.duelLosses ?? 0,
          draws: user.duelDraws ?? 0,
          cheapestPaidOffer: null,
        },
        promotions: { ads: [] },
        notifications: { unreadCount: 0, recentUnread: [] },
        support: {
          ticketsEnabled: supportCfg.ticketsEnabled,
          contactEmail: supportCfg.email,
          hoursEn: supportCfg.hoursEn,
          hoursHi: supportCfg.hoursHi,
          openTicketsCount: 0,
          latestTicket: null,
          faqs: [],
        },
        wallet: {
          enabled: Boolean(walletCfg?.enabled),
          coinBalanceSummaryVisible: Boolean(walletCfg?.enabled),
          availableCoins: 0,
          earnedCoins: 0,
          purchasedCoins: 0,
          withdrawableCoins: 0,
          heldCoins: 0,
          frozen: false,
          frozenReason: null,
          topUpEnabled: Boolean(walletCfg?.enabled && walletCfg?.topUpEnabled),
          redemptionsEnabled: Boolean(walletCfg?.enabled && walletCfg?.redemptionsEnabled),
          upiPayoutsEnabled: Boolean(walletCfg?.enabled && walletCfg?.upiPayoutsEnabled),
          coinValuePaise,
          minRedemptionCoins: walletCfg?.minRedemptionCoins ?? 0,
          maxRedemptionsPerDay: walletCfg?.maxRedemptionsPerDay ?? 3,
          maxTopUpPaisePerDay: walletCfg?.maxTopUpPaisePerDay ?? 200_000,
          automaticCoinGrantsEnabled: Boolean(walletCfg?.automaticCoinGrantsEnabled),
          minorTopUpAllowed,
          pendingRedemptionsCount: 0,
          cheapestPack: null,
        },
        referral: {
          enabled: referralEnabled,
          code: user.referralCode ?? null,
          totalFriends: 0,
          totalCoinsEarned: 0,
          signupBonusCoins: referralCfg?.signupBonusCoins ?? 0,
          referrerSignupBonusCoins: referralCfg?.referrerSignupBonusCoins ?? 0,
          tierAPercent: referralCfg?.tierAPercent ?? 0,
          tierBPercent: referralCfg?.tierBPercent ?? 0,
          tierCPercent: referralCfg?.tierCPercent ?? 0,
          pendingFriends: 0,
          qualifiedFriends: 0,
          minWithdrawalForCommissionPaise: referralCfg?.minWithdrawalForCommissionPaise ?? 25000,
          automaticCoinGrantsEnabled: Boolean(walletCfg?.automaticCoinGrantsEnabled),
          canClaimInviteCode: !user.referredById && Boolean(referralCfg?.enabled && walletCfg?.enabled),
          shareUrl: user.referralCode ? `/join?ref=${encodeURIComponent(user.referralCode)}` : '',
          termsSummaryEn: '',
          termsSummaryHi: '',
        },
        dailyRewards: {
          enabled: false,
          streakCount: user.streakDays ?? 0,
          dailyClaimable: false,
          nextDailyCoins: dailyArr[cycleDay - 1] ?? 10,
          earnedTodayCoins: 0,
          dailyEarnCap: (coinsCfg as { dailyEarnCap?: number } | null)?.dailyEarnCap ?? 0,
          claimableMissionsCount: 0,
          milestones: streakMilestonesCfg.map((m) => ({
            days: m.days,
            coins: m.coins,
            reached: (user.streakDays ?? 0) >= m.days,
          })),
        },
        rewardedAds: {
          available: false,
          provider: null,
          dailyRemaining: 0,
          dailyCap: 0,
          cooldownRemainingSeconds: 0,
          rewardCoins: 0,
        },
        memory: baseMemory,
        promotionAuth: {
          authorized: false,
          reason: disabledReason,
          sessionCap,
          dailyCap,
          usedToday: 0,
          minIntervalSeconds,
          cohort,
          experiment: petCfg.experiment,
          assignedVariants: {},
          matchedRuleIds: [],
          campaigns: [],
        },
      };
    }

    const tournamentsEnabled = flagsCfg?.tournaments !== false;
    const duelsEnabled = flagsCfg?.duels !== false;
    const storeEnabled = flagsCfg?.store !== false;
    const paidDuelsEnabled = Boolean(duelsEnabled && walletCfg?.enabled && paidDuelsCfg?.enabled);

    const canRaw = typeof this.prisma.$queryRaw === 'function';
    const [
      sharedCatalog,
      answeredToday,
      openAttempt,
      openAttemptsCount,
      recentAttemptsRows,
      recentTopicAggRows,
      recentAttemptAnswers,
      allEnrollments,
      analytics,
      mistakesTotalCount,
      missionsList,
      notifSummary,
      upcomingRegs,
      bookmarkedRows,
      viewedRows,
      walletRow,
      recentOrders,
      dailyClaimRow,
      earnedTodayAgg,
      duelEntriesTodayRows,
      pendingFriendInvites,
      referralCountsSql,
      tierARows,
      fallbackReferralCount,
      referralCommissionAgg,
      pendingRedemptionsCount,
      tickets,
      petPromoEventsToday,
      deliveriesToday,
      existingAssignments,
      psychologyRow,
      userRouteStats,
      openPracticeSession,
      openPracticeSessionsCount,
      recentPracticeSessions,
      topicMasteryRows,
      practiceWrongAnswers,
    ] = await Promise.all([
      this.loadSharedCatalogSlice(tournamentsEnabled, storeEnabled, paidDuelsEnabled, now),
      countAnsweredToday(this.prisma, userId, progCfg?.dailyGoalSources, now),
      this.prisma.attempt.findFirst({
        where: { userId, status: 'IN_PROGRESS', deadlineAt: { gt: now } },
        orderBy: { startedAt: 'desc' },
        ...(canRaw ? { omit: { paper: true } } : {}),
        include: {
          test: { select: { titleEn: true, titleHi: true } },
          tournament: { select: { titleEn: true, titleHi: true } },
          _count: { select: { answers: true } },
        },
      }),
      this.prisma.attempt?.count?.({
        where: { userId, status: 'IN_PROGRESS', deadlineAt: { gt: now } },
      }) ?? Promise.resolve(null),
      this.prisma.attempt?.findMany?.({
        where: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
        orderBy: { submittedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          score: true,
          maxScore: true,
          correctCount: true,
          wrongCount: true,
          skippedCount: true,
          submittedAt: true,
          test: { select: { titleEn: true, titleHi: true } },
          tournament: { select: { titleEn: true, titleHi: true } },
        },
      }) ?? Promise.resolve([]),
      canRaw
        ? this.prisma
            .$queryRaw<Array<{ id: string; nameEn: string; nameHi: string | null; subjectNameEn: string | null; attempted: number; correct: number }>>`
              WITH recent AS (
                SELECT aa."questionId", aa."isCorrect"
                FROM "AttemptAnswer" aa
                JOIN "Attempt" a ON a.id = aa."attemptId"
                WHERE a."userId" = ${userId}
                  AND a.status IN ('SUBMITTED', 'AUTO_SUBMITTED')
                ORDER BY aa."updatedAt" DESC
                LIMIT 300
              )
              SELECT t.id,
                     t."nameEn",
                     t."nameHi",
                     s."nameEn" AS "subjectNameEn",
                     COUNT(*)::int AS attempted,
                     COUNT(*) FILTER (WHERE r."isCorrect" = true)::int AS correct
              FROM recent r
              JOIN "Question" q ON q.id = r."questionId"
              JOIN "Topic" t ON t.id = q."topicId"
              LEFT JOIN "Subject" s ON s.id = q."subjectId"
              WHERE r."isCorrect" IS NOT NULL
              GROUP BY t.id, t."nameEn", t."nameHi", s."nameEn"
            `
            .catch(() => null)
        : Promise.resolve(null),
      canRaw
        ? Promise.resolve([])
        : (this.prisma.attemptAnswer?.findMany?.({
            where: { attempt: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } } },
            select: { questionId: true, isCorrect: true },
            orderBy: { updatedAt: 'desc' },
            take: 300,
          }) ?? Promise.resolve([])),
      this.prisma.enrollment.findMany?.({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
        select: {
          seriesId: true,
          expiresAt: true,
          series: {
            select: {
              slug: true,
              titleEn: true,
              titleHi: true,
              status: true,
              tests: { where: { test: { status: 'PUBLISHED' } }, select: { testId: true } },
            },
          },
        },
      }) ?? Promise.resolve([]),
      this.attempts.analytics(userId),
      typeof this.attempts.mistakesCount === 'function'
        ? this.attempts.mistakesCount(userId)
        : this.attempts.mistakes(userId).then((m) => m.length),
      this.missions?.readOnlyForUser ? this.missions.readOnlyForUser(user.id) : Promise.resolve([]),
      typeof this.notifications.unreadSummary === 'function'
        ? this.notifications.unreadSummary(userId, 3, user.createdAt)
        : Promise.all([this.notifications.unreadCount(userId), this.notifications.inbox(userId)]).then(([uc, list]) => ({
            unreadCount: uc,
            recentUnread: list
              .filter((n) => !n.read)
              .slice(0, 3)
              .map((n) => ({
                id: n.id,
                category: n.category ?? 'ACCOUNT',
                titleEn: n.titleEn,
                titleHi: n.titleHi,
                link: n.link,
                createdAt: n.createdAt,
              })),
          })),
      tournamentsEnabled
        ? this.prisma.registration.findMany({
            where: {
              userId,
              status: 'CONFIRMED',
              tournament: { status: { in: ['REG_OPEN', 'REG_CLOSED', 'SCHEDULED', 'LIVE'] }, endsAt: { gt: now }, startsAt: { lte: soonWindow } },
            },
            include: { tournament: { select: { slug: true, titleEn: true, titleHi: true, startsAt: true } } },
            orderBy: { tournament: { startsAt: 'asc' } },
            take: 3,
          })
        : Promise.resolve([]),
      storeEnabled
        ? (this.prisma.seriesBookmark?.findMany?.({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 6,
            include: { series: { select: { id: true, slug: true, titleEn: true, pricePaise: true, examId: true, status: true } } },
          }) ?? Promise.resolve([]))
        : Promise.resolve([]),
      storeEnabled
        ? (this.prisma.seriesView?.findMany?.({
            where: { userId },
            orderBy: { viewedAt: 'desc' },
            take: 6,
            include: { series: { select: { id: true, slug: true, titleEn: true, pricePaise: true, examId: true, status: true } } },
          }) ?? Promise.resolve([]))
        : Promise.resolve([]),
      this.prisma.wallet?.findUnique?.({
        where: { userId },
        select: { purchased: true, earned: true, held: true, frozen: true, frozenReason: true },
      }) ?? Promise.resolve(null),
      this.prisma.order?.findMany?.({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: { id: true, kind: true, status: true, amountPaise: true, descriptionEn: true, refId: true, expiresAt: true, createdAt: true, updatedAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.walletTxn?.findUnique?.({
        where: { idempotencyKey: `game:daily:${userId}:${dayKey}` },
        select: { id: true },
      }) ?? Promise.resolve(null),
      this.prisma.walletTxn?.aggregate?.({
        where: { userId, type: 'GAME_REWARD', createdAt: { gte: dayStart } },
        _sum: { earnedDelta: true },
      }) ?? Promise.resolve({ _sum: { earnedDelta: 0 } }),
      paidDuelsEnabled
        ? (this.prisma.walletTxn?.findMany?.({
            where: { userId, type: 'DUEL_ENTRY', createdAt: { gte: dayStart } },
            select: { purchasedDelta: true, earnedDelta: true },
          }) ?? Promise.resolve([]))
        : Promise.resolve([]),
      duelsEnabled
        ? (this.prisma.duel?.count?.({
            where: { mode: 'FRIEND', status: 'WAITING', playerAId: userId },
          }) ?? Promise.resolve(0))
        : Promise.resolve(0),
      canRaw
        ? this.prisma
            .$queryRaw<Array<{ total: number; pending: number }>>`
              WITH RECURSIVE tree AS (
                SELECT id, "onboardedAt", 1 AS depth
                FROM "User"
                WHERE "referredById" = ${userId}
                UNION ALL
                SELECT u.id, u."onboardedAt", t.depth + 1
                FROM "User" u
                JOIN tree t ON u."referredById" = t.id
                WHERE t.depth < 3
              )
              SELECT COUNT(*)::int AS total,
                     COUNT(*) FILTER (WHERE depth = 1 AND "onboardedAt" IS NULL)::int AS pending
              FROM tree
            `
            .then((rows) => rows[0] ?? { total: 0, pending: 0 })
            .catch(() => null)
        : Promise.resolve(null),
      canRaw
        ? Promise.resolve(null)
        : this.prisma.user?.findMany
          ? this.prisma.user.findMany({
              where: { referredById: userId },
              select: { id: true, onboardedAt: true },
            })
          : Promise.resolve(null),
      canRaw || typeof this.prisma.user?.findMany === 'function'
        ? Promise.resolve(0)
        : (this.prisma.user?.count?.({ where: { referredById: userId } }) ?? Promise.resolve(0)),
      this.prisma.referralCommission?.aggregate?.({
        where: { userId },
        _sum: { coinsAwarded: true },
      }) ?? Promise.resolve({ _sum: { coinsAwarded: 0 } }),
      this.prisma.redemption?.count?.({
        where: { userId, status: { in: ['PENDING', 'APPROVED'] } },
      }) ?? Promise.resolve(0),
      this.prisma.supportTicket.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, subject: true, category: true, status: true, updatedAt: true },
        take: 5,
      }),
      this.prisma.petEvent?.findMany?.({
        where: {
          userId,
          createdAt: { gte: dayStart },
          event: { in: ['campaign_impression', 'campaign_dismissed', 'ad_suggested', 'referral_suggested', 'topup_suggested', 'contest_suggested'] },
        },
        select: { event: true, meta: true, campaignId: true },
      }) ?? Promise.resolve([]),
      this.prisma.petDelivery?.findMany?.({
        where: { userId, shownAt: { gte: dayStart } },
        orderBy: { shownAt: 'desc' },
      }) ?? Promise.resolve([]),
      this.prisma.petExperimentAssignment?.findMany?.({
        where: { userId },
      }) ?? Promise.resolve([]),
      personalizationConsent
        ? (this.prisma.userPsychologyProfile?.findUnique?.({
            where: { userId },
          }) ?? Promise.resolve(null))
        : Promise.resolve(null),
      this.prisma.userRouteStat?.findMany?.({
        where: { userId },
        orderBy: { totalActiveMs: 'desc' },
        take: 50,
      }) ?? Promise.resolve([]),
      this.prisma.practiceSession?.findFirst?.({
        where: { userId, status: 'IN_PROGRESS' },
        orderBy: { startedAt: 'desc' },
        select: { id: true, titleEn: true, titleHi: true, answeredCount: true, totalQuestions: true },
      }) ?? Promise.resolve(null),
      this.prisma.practiceSession?.count?.({
        where: { userId, status: 'IN_PROGRESS' },
      }) ?? Promise.resolve(0),
      this.prisma.practiceSession?.findMany?.({
        where: { userId, status: 'COMPLETED' },
        orderBy: { completedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          titleEn: true,
          titleHi: true,
          score: true,
          maxScore: true,
          correctCount: true,
          answeredCount: true,
          totalQuestions: true,
          completedAt: true,
        },
      }) ?? Promise.resolve([]),
      this.prisma.userTopicMastery?.findMany?.({
        where: { userId },
        orderBy: [{ masteryScore: 'asc' }, { updatedAt: 'desc' }],
        take: 30,
        include: {
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          chapter: { select: { id: true, nameEn: true, nameHi: true } },
          topic: { select: { id: true, nameEn: true, nameHi: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.practiceAnswer?.findMany?.({
        where: { userId, isCorrect: false },
        distinct: ['questionId'],
        select: { questionId: true },
        take: 100,
      }) ?? Promise.resolve([]),
    ]);

    const {
      liveCount,
      upcomingCount,
      featuredTournaments,
      publishedSeriesRows,
      activeDiscountEventsRaw,
      activeCouponsRaw,
      activeBanners,
      cheapestPack,
      allPacksRows,
      duelOffersRows,
      faqs,
      activeRewards,
      activeCollectiveRow,
    } = sharedCatalog;

    // Update PetState session memory only when the session or route actually changed (avoids write lock on every GET).
    let resolvedSessionsCount = petStateRow?.sessionsCount ?? 0;
    let resolvedLastRoute = petStateRow?.lastRoute ?? activeRoute ?? null;
    if (!options?.readOnly && this.prisma.petState?.upsert) {
      const isNewSession =
        !petStateRow ||
        (activeSessionId
          ? !(await this.prisma.petEvent?.findFirst?.({ where: { userId, sessionId: activeSessionId }, select: { id: true } })) &&
            !deliveriesToday.some((d) => d.sessionId === activeSessionId)
          : petStateRow.updatedAt && now.getTime() - new Date(petStateRow.updatedAt).getTime() > 30 * 60_000);
      resolvedSessionsCount = petStateRow ? petStateRow.sessionsCount + (isNewSession ? 1 : 0) : 1;
      resolvedLastRoute = activeRoute ?? petStateRow?.lastRoute ?? null;
      const routeChanged = Boolean(activeRoute && activeRoute !== petStateRow?.lastRoute);
      if (isNewSession || routeChanged) {
        await this.prisma.petState.upsert({
          where: { userId },
          create: {
            userId,
            sessionsCount: 1,
            lastRoute: resolvedLastRoute,
            dismissalCounts: persistentDismissals as Prisma.InputJsonValue,
          },
          update: {
            ...(isNewSession ? { sessionsCount: { increment: 1 } } : {}),
            ...(routeChanged ? { lastRoute: activeRoute } : {}),
          },
        });
      }
    }

    const unreadCount = notifSummary.unreadCount;
    const recentUnreadNotifs = notifSummary.recentUnread;
    const latestEnrollment =
      (allEnrollments as Array<{
        seriesId: string;
        expiresAt?: Date | string;
        series?: { slug: string; titleEn: string; titleHi?: string | null; status: string; tests?: Array<{ testId: string }> } | null;
      }>).find((e) => e.series?.status === 'PUBLISHED') ?? null;

    // Referral Tier A/B/C counts (1 SQL recursive CTE when available; legacy fallback for unit mocks)
    let totalFriends = referralCountsSql ? Number(referralCountsSql.total) || 0 : (fallbackReferralCount ?? 0);
    let pendingFriends = referralCountsSql ? Number(referralCountsSql.pending) || 0 : 0;
    if (!referralCountsSql && Array.isArray(tierARows)) {
      const tierAIds = tierARows.map((r) => r.id);
      pendingFriends = tierARows.filter((r) => !r.onboardedAt).length;
      const tierBRows = tierAIds.length && this.prisma.user?.findMany
        ? await this.prisma.user.findMany({ where: { referredById: { in: tierAIds } }, select: { id: true } })
        : [];
      const tierBIds = tierBRows.map((r) => r.id);
      const tierCRows = tierBIds.length && this.prisma.user?.findMany
        ? await this.prisma.user.findMany({ where: { referredById: { in: tierBIds } }, select: { id: true } })
        : [];
      totalFriends = tierARows.length + tierBRows.length + tierCRows.length;
    }
    const qualifiedFriends = Math.max(0, totalFriends - pendingFriends);

    // Enrolled series progress + openAttempt question count (in parallel, zero full paper transfer)
    let enrolledSeries: PetContextDto['learning']['enrolledSeries'] = null;
    const openAttemptPaperLenPromise =
      canRaw && openAttempt?.id
        ? this.prisma
            .$queryRaw<Array<{ qCount: number }>>`
              SELECT jsonb_array_length(COALESCE(paper->'questions', '[]'::jsonb))::int AS "qCount"
              FROM "Attempt" WHERE id = ${openAttempt.id}
            `
            .then((rows) => Number(rows[0]?.qCount) || 0)
            .catch(() => 0)
        : Promise.resolve(
            Array.isArray(((openAttempt as unknown as { paper?: unknown } | null)?.paper as { questions?: unknown[] } | undefined)?.questions)
              ? ((openAttempt as unknown as { paper: { questions: unknown[] } }).paper.questions.length)
              : 0,
          );
    const enrolledTestIds = latestEnrollment?.series?.tests?.map((t) => t.testId) ?? [];
    const [openAttemptTotalQuestions, enrolledDone] = await Promise.all([
      openAttemptPaperLenPromise,
      latestEnrollment && enrolledTestIds.length
        ? this.prisma.attempt.groupBy({
            by: ['testId'],
            where: { userId, testId: { in: enrolledTestIds }, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
          })
        : Promise.resolve([]),
    ]);
    if (latestEnrollment?.series) {
      enrolledSeries = {
        slug: latestEnrollment.series.slug,
        titleEn: latestEnrollment.series.titleEn,
        titleHi: latestEnrollment.series.titleHi ?? null,
        completedTests: enrolledDone.length,
        totalTests: enrolledTestIds.length,
      };
    }

    const totalAnsweredToday = answeredToday ?? 0;

    // Weak topics from recent submitted answers (1 SQL aggregate when available) + UserTopicMastery
    let weakTopics: NonNullable<PetContextDto['learning']['weakTopics']> = [];
    const byWeakTopicId = new Map<
      string,
      { id: string; nameEn: string; nameHi: string | null; subjectNameEn: string; accuracy: number; attempted: number }
    >();
    if (Array.isArray(recentTopicAggRows)) {
      for (const t of recentTopicAggRows) {
        const attempted = Number(t.attempted) || 0;
        const correct = Number(t.correct) || 0;
        const accuracy = attempted > 0 ? Math.round((correct / attempted) * 1000) / 10 : 0;
        if (attempted >= 1 && accuracy < 80) {
          byWeakTopicId.set(t.id, {
            id: t.id,
            nameEn: t.nameEn,
            nameHi: t.nameHi,
            subjectNameEn: t.subjectNameEn ?? '',
            accuracy,
            attempted,
          });
        }
      }
    } else {
      const typedAns = (recentAttemptAnswers ?? []) as { questionId: string; isCorrect: boolean | null }[];
      const answerQIds = [...new Set(typedAns.map((a) => a.questionId))];
      if (answerQIds.length > 0 && this.prisma.question?.findMany) {
        const questionsMeta = await this.prisma.question.findMany({
          where: { id: { in: answerQIds } },
          select: {
            id: true,
            topic: { select: { id: true, nameEn: true, nameHi: true } },
            subject: { select: { nameEn: true } },
          },
        });
        const qTopicMap = new Map(questionsMeta.map((q) => [q.id, q]));
        const byTopic = new Map<string, { id: string; nameEn: string; nameHi: string | null; subjectNameEn: string; correct: number; attempted: number }>();
        for (const a of typedAns) {
          if (a.isCorrect == null) continue;
          const qm = qTopicMap.get(a.questionId);
          if (!qm?.topic) continue;
          const cur = byTopic.get(qm.topic.id) ?? {
            id: qm.topic.id,
            nameEn: qm.topic.nameEn,
            nameHi: qm.topic.nameHi,
            subjectNameEn: qm.subject?.nameEn ?? '',
            correct: 0,
            attempted: 0,
          };
          cur.attempted += 1;
          if (a.isCorrect) cur.correct += 1;
          byTopic.set(qm.topic.id, cur);
        }
        for (const t of byTopic.values()) {
          const accuracy = t.attempted > 0 ? Math.round((t.correct / t.attempted) * 1000) / 10 : 0;
          if (t.attempted >= 1 && accuracy < 80) {
            byWeakTopicId.set(t.id, {
              id: t.id,
              nameEn: t.nameEn,
              nameHi: t.nameHi,
              subjectNameEn: t.subjectNameEn,
              accuracy,
              attempted: t.attempted,
            });
          }
        }
      }
    }

    type MasteryRow = {
      examId?: string | null;
      subjectId: string;
      chapterId?: string | null;
      topicId?: string | null;
      masteryLevel?: string;
      masteryScore: number;
      attemptedCount: number;
      correctCount: number;
      accuracy: number;
      nextReviewDueAt?: Date | string | null;
      subject?: { id: string; nameEn: string; nameHi: string | null } | null;
      chapter?: { id: string; nameEn: string; nameHi: string | null } | null;
      topic?: { id: string; nameEn: string; nameHi: string | null } | null;
    };
    const typedMasteries = (topicMasteryRows ?? []) as MasteryRow[];
    const dueRevisionMasteries = typedMasteries
      .filter((m) => m.nextReviewDueAt && new Date(m.nextReviewDueAt).getTime() <= now.getTime())
      .map((m) => ({
        ...m,
        daysOverdue: Math.max(0, Math.floor((now.getTime() - new Date(m.nextReviewDueAt!).getTime()) / 86_400_000)),
      }))
      .sort((a, b) => b.daysOverdue - a.daysOverdue || a.masteryScore - b.masteryScore);

    const weakMasteries = typedMasteries
      .filter((m) => m.attemptedCount >= 1 && (m.accuracy < 80 || m.masteryLevel === 'NEEDS_REVISION' || m.masteryScore < 65))
      .sort((a, b) => a.accuracy - b.accuracy || a.masteryScore - b.masteryScore || b.attemptedCount - a.attemptedCount);

    for (const m of weakMasteries) {
      const targetId = m.topic?.id ?? m.topicId ?? m.chapter?.id ?? m.chapterId ?? m.subjectId;
      const targetNameEn = m.topic?.nameEn ?? m.chapter?.nameEn ?? m.subject?.nameEn ?? '';
      const targetNameHi = m.topic?.nameHi ?? m.chapter?.nameHi ?? m.subject?.nameHi ?? null;
      if (!targetId || !targetNameEn) continue;
      const roundedAcc = Math.round(m.accuracy * 10) / 10;
      const prev = byWeakTopicId.get(targetId);
      if (!prev || roundedAcc < prev.accuracy || m.attemptedCount > prev.attempted) {
        byWeakTopicId.set(targetId, {
          id: targetId,
          nameEn: targetNameEn,
          nameHi: targetNameHi,
          subjectNameEn: m.subject?.nameEn ?? '',
          accuracy: roundedAcc,
          attempted: m.attemptedCount,
        });
      }
    }

    weakTopics = [...byWeakTopicId.values()]
      .sort((a, b) => a.accuracy - b.accuracy || b.attempted - a.attempted)
      .slice(0, 5);

    type PracticeSessionRow = {
      id: string;
      titleEn: string;
      titleHi: string | null;
      score: number;
      maxScore: number;
      correctCount: number;
      answeredCount: number;
      totalQuestions: number;
      completedAt: Date | string | null;
    };
    const typedPracticeSessions = (recentPracticeSessions ?? []) as PracticeSessionRow[];
    const practicePercentsNewestFirst = typedPracticeSessions.map((ps) =>
      ps.answeredCount > 0
        ? Math.round((ps.correctCount / ps.answeredCount) * 1000) / 10
        : ps.maxScore > 0
          ? Math.round((ps.score / ps.maxScore) * 1000) / 10
          : 0,
    );
    const recentPracticeImprovement =
      practicePercentsNewestFirst.length >= 2
        ? Math.round((practicePercentsNewestFirst[0] - practicePercentsNewestFirst[1]) * 10) / 10
        : 0;

    const trendPercents =
      analytics.trend.length > 0
        ? analytics.trend.map((t) => t.percent)
        : [...practicePercentsNewestFirst].reverse();
    const lastScorePercent = trendPercents.length ? trendPercents[trendPercents.length - 1] : null;
    const bestScorePercent = trendPercents.length ? Math.max(...trendPercents) : null;
    const priorBest = trendPercents.length > 1 ? Math.max(...trendPercents.slice(0, -1)) : null;
    const isLatestPersonalBest =
      lastScorePercent !== null &&
      ((trendPercents.length === 1 && lastScorePercent > 0) || (priorBest !== null && lastScorePercent > priorBest));

    // Only populate weakSubject & weakSubjects when accuracy < 80%
    let weakSubjects = (analytics.subjects ?? [])
      .filter((s) => s.attempted >= 1 && s.accuracy < 80)
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 5)
      .map((s) => ({
        id: s.id,
        nameEn: s.nameEn,
        nameHi: s.nameHi,
        accuracy: s.accuracy,
        correct: s.correct,
        attempted: s.attempted,
      }));
    if (weakSubjects.length === 0 && (analytics.subjects ?? []).length === 0 && typedMasteries.length > 0) {
      const bySub = new Map<string, { id: string; nameEn: string; nameHi: string | null; correct: number; attempted: number }>();
      for (const m of typedMasteries) {
        const cur = bySub.get(m.subjectId) ?? {
          id: m.subjectId,
          nameEn: m.subject?.nameEn ?? 'Subject',
          nameHi: m.subject?.nameHi ?? null,
          correct: 0,
          attempted: 0,
        };
        cur.attempted += m.attemptedCount;
        cur.correct += m.correctCount;
        bySub.set(m.subjectId, cur);
      }
      weakSubjects = [...bySub.values()]
        .map((s) => ({
          ...s,
          accuracy: s.attempted > 0 ? Math.round((s.correct / s.attempted) * 1000) / 10 : 0,
        }))
        .filter((s) => s.attempted >= 1 && s.accuracy < 80)
        .sort((a, b) => a.accuracy - b.accuracy)
        .slice(0, 5);
    }
    const weak = weakSubjects[0] ?? null;

    const effectiveAverageAccuracy =
      analytics.questionsAnswered > 0
        ? analytics.averageAccuracy
        : typedMasteries.length > 0
          ? (() => {
              const totAtt = typedMasteries.reduce((s, m) => s + m.attemptedCount, 0);
              const totCor = typedMasteries.reduce((s, m) => s + m.correctCount, 0);
              return totAtt > 0 ? Math.round((totCor / totAtt) * 1000) / 10 : 0;
            })()
          : 0;

    const attemptHistoryRows = ((recentAttemptsRows ?? []) as {
      id: string;
      score: number | null;
      maxScore: number | null;
      correctCount: number | null;
      wrongCount: number | null;
      skippedCount: number | null;
      submittedAt: Date | null;
      test: { titleEn: string; titleHi: string | null };
      tournament: { titleEn: string; titleHi: string | null } | null;
    }[]).map((a) => ({
      attemptId: a.id,
      titleEn: a.tournament?.titleEn ?? a.test.titleEn,
      titleHi: a.tournament?.titleHi ?? a.test.titleHi,
      scorePercent: a.maxScore && a.maxScore > 0 ? Math.round(((a.score ?? 0) / a.maxScore) * 1000) / 10 : 0,
      totalQuestions: (a.correctCount ?? 0) + (a.wrongCount ?? 0) + (a.skippedCount ?? 0),
      submittedAt: (a.submittedAt ?? now).toISOString(),
    }));
    const practiceHistoryRows = typedPracticeSessions.map((ps, idx) => ({
      attemptId: ps.id,
      titleEn: ps.titleEn,
      titleHi: ps.titleHi,
      scorePercent: practicePercentsNewestFirst[idx] ?? 0,
      totalQuestions: ps.totalQuestions,
      submittedAt: (ps.completedAt ? new Date(ps.completedAt) : now).toISOString(),
    }));
    const recentAttempts = [...attemptHistoryRows, ...practiceHistoryRows]
      .sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))
      .slice(0, 5);

    const effectiveUnfinishedAttempt: PetContextDto['learning']['unfinishedAttempt'] = openAttempt
      ? {
          attemptId: openAttempt.id,
          titleEn: openAttempt.tournament?.titleEn ?? openAttempt.test.titleEn,
          titleHi: openAttempt.tournament?.titleHi ?? openAttempt.test.titleHi,
          answered: openAttempt._count.answers,
          total: openAttemptTotalQuestions,
          deadlineAt: openAttempt.deadlineAt ? new Date(openAttempt.deadlineAt).toISOString() : null,
        }
      : openPracticeSession
        ? {
            attemptId: openPracticeSession.id,
            titleEn: openPracticeSession.titleEn,
            titleHi: openPracticeSession.titleHi,
            answered: openPracticeSession.answeredCount,
            total: openPracticeSession.totalQuestions,
            deadlineAt: null,
          }
        : null;
    const effectiveOpenAttemptsCount =
      (openAttemptsCount ?? (openAttempt ? 1 : 0)) + (openPracticeSessionsCount ?? (openPracticeSession ? 1 : 0));
    const effectiveMistakesCount = mistakesTotalCount + (practiceWrongAnswers?.length ?? 0);

    const openTicketsCount = tickets.filter((t) => t.status !== 'CLOSED').length;

    // Competitions eligibility & seatsLeft
    const registeredSlugs = new Set(upcomingRegs.map((r) => r.tournament.slug));
    const userExamIds = userExams.map((e) => e.exam.id);
    const userExamIdSet = new Set(userExamIds);
    const sortedContests = [...(featuredTournaments ?? [])].sort((a, b) => {
      const aMatch = a.examId && userExamIdSet.has(a.examId) ? 0 : 1;
      const bMatch = b.examId && userExamIdSet.has(b.examId) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    });

    const featuredContests = sortedContests.map((t) => {
      const prizeTiers = (t.prizeTiers as unknown as PrizeTier[]) ?? [];
      const top = [...prizeTiers].sort((a, b) => a.fromRank - b.fromRank)[0];
      const el = ((t as { eligibility?: Partial<Eligibility> }).eligibility ?? {}) as Partial<Eligibility>;
      let reason = audienceReason(
        el,
        { audience: user.audience ?? null, classLevel: user.classLevel ?? null, dateOfBirth: user.dateOfBirth ?? null },
        userExamIds,
      );
      if (!reason && el.requiresVerifiedEmail && !emailVerified) {
        reason = { en: 'Requires a verified email address on your account.', hi: 'आपके खाते पर सत्यापित ईमेल पता आवश्यक है।' };
      }
      if (!reason && t.entryMode === 'PAID' && moneyCfg && (moneyCfg as { paidEntryEnabled?: boolean }).paidEntryEnabled === false) {
        reason = { en: 'Paid entry is currently disabled.', hi: 'सशुल्क प्रवेश वर्तमान में बंद है।' };
      }
      if (!reason && t.entryMode === 'PAID' && isMinor && !minorPaidEntryAllowed) {
        reason = { en: `Paid tournaments are for students aged ${adultAge}+.`, hi: `सशुल्क टूर्नामेंट ${adultAge}+ आयु के छात्रों के लिए हैं।` };
      }
      const pMode = (t as { proctorMode?: string | null }).proctorMode ?? null;
      const pCfg = proctorCfg as { enabled?: boolean; allowMinors?: boolean } | null;
      if (!reason && isMinor && (pMode === 'AI' || pMode === 'LIVE') && pCfg?.enabled && !pCfg?.allowMinors) {
        reason = { en: 'This tournament uses camera and microphone proctoring, which is open to adults only.', hi: 'इस टूर्नामेंट में कैमरा और माइक से निगरानी होती है, जो केवल वयस्कों के लिए है।' };
      }
      if (!reason && isMinor && (ageCfg as { minorRequiresGuardianConsent?: boolean } | null)?.minorRequiresGuardianConsent && !user.guardianConsent) {
        reason = { en: 'Parent or guardian consent is required.', hi: 'माता-पिता या अभिभावक की सहमति आवश्यक है।' };
      }
      const regClosesAt = (t as { registrationClosesAt?: Date | string | null }).registrationClosesAt;
      const endsAt = (t as { endsAt?: Date | string | null }).endsAt;

      return {
        slug: t.slug,
        titleEn: t.titleEn,
        titleHi: t.titleHi,
        status: t.status,
        format: t.format,
        entryMode: t.entryMode as 'FREE' | 'PAID',
        entryCoins: t.entryMode === 'FREE' ? 0 : paiseToCoins(t.entryFeePaise, coinValuePaise),
        prizePoolCoins: paiseToCoins(t.prizePoolPaise, coinValuePaise),
        topRewardEn: top?.rewardEn ?? null,
        topRewardHi: top?.rewardHi ?? null,
        startsAt: new Date(t.startsAt).toISOString(),
        registrationClosesAt: regClosesAt ? new Date(regClosesAt).toISOString() : null,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        proctorMode: pMode,
        minutesUntilStart: Math.max(0, Math.round((new Date(t.startsAt).getTime() - now.getTime()) / 60_000)),
        questionCount: t.questionCount,
        durationMinutes: t.durationMinutes,
        seatsLeft: Math.max(0, t.maxParticipants - (t._count?.registrations ?? 0)),
        rulesSummaryEn: clipSummary(t.rulesEn),
        rulesSummaryHi: clipSummary(t.rulesHi),
        registered: registeredSlugs.has(t.slug),
        eligible: !reason,
        ineligibleReasonEn: reason?.en ?? null,
        ineligibleReasonHi: reason?.hi ?? null,
      };
    });

    // Wallet & Rewards
    const purchasedCoins = walletRow?.purchased ?? 0;
    const earnedCoins = walletRow?.earned ?? 0;
    const heldCoins = (walletRow as { held?: number } | null)?.held ?? 0;
    const walletFrozen = Boolean((walletRow as { frozen?: boolean } | null)?.frozen);
    const walletFrozenReason = (walletRow as { frozenReason?: string | null } | null)?.frozenReason ?? null;
    const availableCoins = purchasedCoins + earnedCoins;
    const automaticCoinGrantsEnabled = Boolean(walletCfg?.automaticCoinGrantsEnabled);
    const upiPayoutsEnabled = Boolean(walletCfg?.enabled && walletCfg?.upiPayoutsEnabled);
    const cashRewardsEnabled = Boolean((moneyCfg as { cashRewardsEnabled?: boolean } | null)?.cashRewardsEnabled);
    const upiAllowed = upiPayoutsEnabled && cashRewardsEnabled;

    // Voucher stock check if available
    const rewardsRaw = (activeRewards ?? []) as {
      id: string;
      kind?: string;
      titleEn: string;
      titleHi: string | null;
      coinCost: number;
      stock?: number | null;
      allowPurchasedCoins?: boolean;
    }[];
    const voucherIds = rewardsRaw.filter((r) => r.kind === 'VOUCHER').map((r) => r.id);
    const voucherTotalById = new Map<string, number>();
    const voucherAvailById = new Map<string, number>();
    if (voucherIds.length > 0 && this.prisma.voucherCode?.groupBy) {
      const [totGroups, availGroups] = await Promise.all([
        this.prisma.voucherCode.groupBy({ by: ['rewardId'], where: { rewardId: { in: voucherIds } }, _count: { _all: true } }),
        this.prisma.voucherCode.groupBy({
          by: ['rewardId'],
          where: { rewardId: { in: voucherIds }, redemptionId: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          _count: { _all: true },
        }),
      ]);
      for (const g of totGroups) voucherTotalById.set(g.rewardId, g._count._all);
      for (const g of availGroups) voucherAvailById.set(g.rewardId, g._count._all);
    }

    const filteredRewards = rewardsRaw
      .filter((r) => {
        if (r.kind === 'UPI_CASH' && !upiAllowed) return false;
        if (r.stock !== undefined && r.stock !== null && r.stock <= 0) return false;
        if (r.kind === 'VOUCHER' && (voucherTotalById.get(r.id) ?? 0) > 0 && (voucherAvailById.get(r.id) ?? 0) <= 0) {
          return false;
        }
        return true;
      })
      .map((r) => {
        const isUpi = r.kind === 'UPI_CASH';
        const allowPurchased = r.allowPurchasedCoins !== false && !isUpi;
        const policyOk =
          !walletFrozen &&
          Boolean(walletCfg?.enabled && walletCfg?.redemptionsEnabled) &&
          (!isUpi || (upiAllowed && dobSet && !isMinor));
        return {
          id: r.id,
          titleEn: r.titleEn,
          titleHi: r.titleHi,
          coinCost: r.coinCost,
          kind: r.kind ?? 'OTHER',
          allowPurchasedCoins: allowPurchased,
          eligible: policyOk,
        };
      });
    const nextReward = filteredRewards.find((r) => r.coinCost > availableCoins) ?? filteredRewards[0] ?? null;

    // Duels (Read-Only)
    const typedOffers = (duelOffersRows ?? []) as {
      id: string;
      titleEn: string;
      titleHi: string | null;
      entryCoins: number;
      prizeCoins: number;
      questionCount: number;
      eligibility?: Partial<Eligibility>;
      rooms?: { id: string; status: string; playerAId: string | null; playerBId: string | null; duelId: string | null }[];
    }[];
    let openRoomsTotal = 0;
    let waitingRoomsTotal = 0;
    let activePaidRoom: { id: string; status: string; duelId: string | null } | null = null;
    for (const offer of typedOffers) {
      for (const rm of offer.rooms ?? []) {
        if (rm.status === 'OPEN') openRoomsTotal += 1;
        if (rm.status === 'WAITING') waitingRoomsTotal += 1;
        if (!activePaidRoom && (rm.playerAId === userId || rm.playerBId === userId) && ['WAITING', 'MATCHED', 'ACTIVE'].includes(rm.status)) {
          activePaidRoom = { id: rm.id, status: rm.status, duelId: rm.duelId ?? null };
        }
      }
    }
    const duelEntryTxns = (duelEntriesTodayRows ?? []) as { purchasedDelta: number; earnedDelta: number }[];
    const duelEntriesToday = duelEntryTxns.length;
    const duelCoinsToday = duelEntryTxns.reduce((sum, r) => sum - r.purchasedDelta - r.earnedDelta, 0);
    const maxDuelEntriesPerDay = (paidDuelsCfg as { maxEntriesPerDay?: number } | null)?.maxEntriesPerDay ?? null;
    const maxDuelEntryCoinsPerDay = (paidDuelsCfg as { maxEntryCoinsPerDay?: number } | null)?.maxEntryCoinsPerDay ?? null;

    let paidIneligible: { en: string; hi: string } | null = null;
    if (!paidDuelsEnabled) {
      paidIneligible = { en: 'Coin duels are not available right now.', hi: 'कॉइन मुकाबले अभी उपलब्ध नहीं हैं।' };
    } else if (walletFrozen) {
      paidIneligible = { en: 'Your wallet is frozen. Contact support.', hi: 'आपका वॉलेट फ़्रीज़ है। सहायता से संपर्क करें।' };
    } else if (
      isMinor &&
      (!(paidDuelsCfg as { minorsAllowed?: boolean } | null)?.minorsAllowed ||
        ((ageCfg as { minorRequiresGuardianConsent?: boolean } | null)?.minorRequiresGuardianConsent && !user.guardianConsent))
    ) {
      paidIneligible = {
        en: 'Coin duels need a parent or guardian’s consent for under-18 students.',
        hi: '18 वर्ष से कम उम्र के छात्रों के लिए कॉइन मुकाबलों हेतु अभिभावक की सहमति आवश्यक है।',
      };
    } else if (maxDuelEntriesPerDay !== null && duelEntriesToday >= maxDuelEntriesPerDay) {
      paidIneligible = { en: 'You have reached today’s coin duel limit. Come back tomorrow.', hi: 'आपने आज की कॉइन मुकाबले की सीमा पूरी कर ली है।' };
    } else if (activePaidRoom) {
      paidIneligible = { en: 'Finish your current coin duel first.', hi: 'पहले अपना वर्तमान कॉइन मुकाबला पूरा करें।' };
    }

    const firstOffer = typedOffers[0] ?? null;
    const firstOfferIssue = firstOffer
      ? audienceReason(
          firstOffer.eligibility,
          { audience: user.audience ?? null, classLevel: user.classLevel ?? null, dateOfBirth: user.dateOfBirth ?? null },
          userExamIds,
          'duel',
        )
      : null;
    const cheapestPaidOffer = firstOffer
      ? {
          id: firstOffer.id,
          titleEn: firstOffer.titleEn,
          titleHi: firstOffer.titleHi,
          entryCoins: firstOffer.entryCoins,
          prizeCoins: firstOffer.prizeCoins,
          questionCount: firstOffer.questionCount,
          openRooms: (firstOffer.rooms ?? []).filter((r) => r.status === 'OPEN').length,
          waitingRooms: (firstOffer.rooms ?? []).filter((r) => r.status === 'WAITING').length,
          eligible: !paidIneligible && !firstOfferIssue && (maxDuelEntryCoinsPerDay === null || duelCoinsToday + firstOffer.entryCoins <= maxDuelEntryCoinsPerDay),
        }
      : null;

    // Banners
    const placementPriority: Record<string, number> = { HERO_CAROUSEL: 0, EVENT_AD: 1, HOME_CAROUSEL: 2, STORE_CAROUSEL: 3 };
    const sortedBanners = [...(activeBanners ?? [])].sort(
      (a, b) => (placementPriority[a.placement] ?? 9) - (placementPriority[b.placement] ?? 9),
    );

    // Orders & Store
    const ordersList = (recentOrders ?? []) as {
      id: string;
      kind: string;
      status: 'CREATED' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
      amountPaise: number;
      descriptionEn: string;
      refId?: string | null;
      expiresAt?: Date | string | null;
      createdAt: Date;
      updatedAt: Date;
    }[];
    const paidOrders = ordersList.filter((o) => o.status === 'PAID');
    const paidOrdersCount = paidOrders.length;
    const topupOrdersCount = paidOrders.filter((o) => o.kind === 'COIN_TOPUP').length;
    const pendingOrFailed = ordersList.find(
      (o) =>
        (o.status === 'FAILED' || o.status === 'CREATED') &&
        now.getTime() - new Date(o.createdAt).getTime() <= 24 * 3600_000,
    );

    const typedEnrollments = (allEnrollments ?? []) as {
      seriesId: string;
      expiresAt?: Date | string;
      series?: { slug: string; titleEn: string; status: string } | null;
    }[];
    const ownedSeriesIds = typedEnrollments.map((e) => e.seriesId);
    const ownedSet = new Set(ownedSeriesIds);
    const sevenDaysMs = 7 * 86_400_000;
    const expiringEnrollments = typedEnrollments
      .filter((e) => {
        if (!e.expiresAt || !e.series || e.series.status === 'DRAFT') return false;
        const diff = new Date(e.expiresAt).getTime() - now.getTime();
        return diff > 0 && diff <= sevenDaysMs;
      })
      .map((e) => {
        const expDate = new Date(e.expiresAt!);
        return {
          slug: e.series!.slug,
          titleEn: e.series!.titleEn,
          expiresAt: expDate.toISOString(),
          daysRemaining: Math.max(0, Math.ceil((expDate.getTime() - now.getTime()) / 86_400_000)),
        };
      });

    const discountEvents = (activeDiscountEventsRaw ?? []) as DiscountEventRow[];
    const seriesList = (publishedSeriesRows ?? []) as unknown as {
      id: string;
      slug: string;
      titleEn: string;
      titleHi: string | null;
      examId: string | null;
      pricePaise: number;
      mrpPaise: number | null;
      exam: { nameEn: string; nameHi: string | null } | null;
      tests: { freePreview: boolean }[];
    }[];

    const recommendedSeries = storeEnabled
      ? seriesList
          .filter((s) => !ownedSet.has(s.id))
          .sort((a, b) => {
            const am = a.examId && userExamIdSet.has(a.examId) ? 0 : 1;
            const bm = b.examId && userExamIdSet.has(b.examId) ? 0 : 1;
            return am - bm;
          })
          .slice(0, 3)
          .map((s) => {
            const discount = resolveSeriesDiscount(s, discountEvents);
            return {
              id: s.id,
              slug: s.slug,
              titleEn: s.titleEn,
              titleHi: s.titleHi,
              pricePaise: discount.effectivePricePaise,
              basePricePaise: s.pricePaise,
              mrpPaise: s.mrpPaise,
              priceCoins: paiseToCoins(discount.effectivePricePaise, coinValuePaise),
              mrpCoins: s.mrpPaise ? paiseToCoins(s.mrpPaise, coinValuePaise) : null,
              freeTestCount: s.tests.filter((t) => t.freePreview).length,
              totalTests: s.tests.length,
              examNameEn: s.exam?.nameEn ?? null,
              examNameHi: s.exam?.nameHi ?? null,
              activeDiscountEventSlug: discount.winningEventSlug,
            };
          })
      : [];

    const activeDiscountEvents = storeEnabled
      ? discountEvents.map((ev) => {
          const itemIds = ev.itemSeriesIds ?? new Set((ev.items ?? []).map((i) => i.seriesId));
          const seriesCount =
            ev.scopeType === 'SELECTED'
              ? itemIds.size
              : seriesList.filter(
                  (s) => s.pricePaise > 0 && (ev.scopeType === 'ALL' || (ev.scopeType === 'EXAM' && s.examId === ev.examId)),
                ).length;
          return {
            id: ev.id,
            slug: ev.slug,
            titleEn: ev.titleEn,
            titleHi: ev.titleHi ?? null,
            badgeEn: ev.badgeEn ?? null,
            badgeHi: ev.badgeHi ?? null,
            discountType: (ev.discountType === 'FLAT_PAISE' ? 'FLAT_PAISE' : 'PERCENT') as 'PERCENT' | 'FLAT_PAISE',
            percentOff: ev.percentOff ?? null,
            amountOffPaise: ev.amountOffPaise ?? null,
            endsAt: new Date(ev.endsAt).toISOString(),
            seriesCount,
          };
        })
      : [];

    const couponsRaw = (activeCouponsRaw ?? []) as {
      code: string;
      percentOff: number | null;
      amountOffPaise: number | null;
      maxUses: number | null;
      usedCount: number;
      endsAt: Date | null;
    }[];
    const allowStackWithEvents = discountEvents.length === 0 || discountEvents.some((e) => e.stackWithCoupon);
    const activeCoupons = storeEnabled
      ? couponsRaw
          .filter((c) => c.maxUses == null || c.usedCount < c.maxUses)
          .map((c) => ({
            code: c.code,
            discountType: (c.percentOff != null && c.percentOff > 0 ? 'PERCENT' : 'FLAT_PAISE') as 'PERCENT' | 'FLAT_PAISE',
            percentOff: c.percentOff ?? null,
            amountOffPaise: c.amountOffPaise ?? null,
            endsAt: c.endsAt ? new Date(c.endsAt).toISOString() : null,
            stackWithCoupon: allowStackWithEvents,
          }))
      : [];

    const bookmarkedSeries = storeEnabled
      ? ((bookmarkedRows ?? []) as { series?: { id: string; slug: string; titleEn: string; pricePaise: number; examId: string | null; status: string } | null }[])
          .filter((b) => b.series && b.series.status === 'PUBLISHED' && !ownedSet.has(b.series.id))
          .map((b) => ({
            id: b.series!.id,
            slug: b.series!.slug,
            titleEn: b.series!.titleEn,
            pricePaise: resolveSeriesDiscount(b.series!, discountEvents).effectivePricePaise,
          }))
      : [];

    const recentlyViewedSeries = storeEnabled
      ? ((viewedRows ?? []) as { series?: { id: string; slug: string; titleEn: string; pricePaise: number; examId: string | null; status: string } | null }[])
          .filter((v) => v.series && v.series.status === 'PUBLISHED' && !ownedSet.has(v.series.id))
          .map((v) => ({
            id: v.series!.id,
            slug: v.series!.slug,
            titleEn: v.series!.titleEn,
            pricePaise: resolveSeriesDiscount(v.series!, discountEvents).effectivePricePaise,
          }))
      : [];

    const sanitizePack = (p: { id: string; titleEn: string; titleHi: string | null; coins: number; bonusCoins: number; pricePaise: number }) => ({
      id: p.id,
      titleEn: p.titleEn,
      titleHi: p.titleHi,
      coins: p.coins,
      bonusCoins: automaticCoinGrantsEnabled ? p.bonusCoins : 0,
      pricePaise: p.pricePaise,
    });

    const sanitizedCheapestPack = cheapestPack ? sanitizePack(cheapestPack) : null;
    const packsList = (
      (allPacksRows?.length ? allPacksRows : cheapestPack ? [{ ...cheapestPack, badgeEn: null, badgeHi: null }] : []) as {
        id: string;
        titleEn: string;
        titleHi: string | null;
        coins: number;
        bonusCoins: number;
        pricePaise: number;
        badgeEn: string | null;
        badgeHi: string | null;
      }[]
    ).map((p) => {
      const effectiveBonus = automaticCoinGrantsEnabled ? p.bonusCoins : 0;
      return {
        ...p,
        bonusCoins: effectiveBonus,
        coinsPerRupee: Math.round(((p.coins + effectiveBonus) / Math.max(1, p.pricePaise / 100)) * 10) / 10,
      };
    });

    // Daily rewards & claimable missions
    const dailyArr = (coinsCfg as { dailyRewards?: number[] } | null)?.dailyRewards ?? [10, 15, 20, 25, 30, 40, 50];
    const streakCount = Math.max(1, user.streakDays ?? 0);
    const cycleDay = ((streakCount - 1) % dailyArr.length) + 1;
    const dailyEnabled = Boolean(
      (coinsCfg as { enabled?: boolean } | null)?.enabled && walletCfg?.enabled && walletCfg?.automaticCoinGrantsEnabled,
    );
    const earnedTodayCoins = (earnedTodayAgg as { _sum?: { earnedDelta?: number | null } } | null)?._sum?.earnedDelta ?? 0;
    const rawDailyEarnCap = (coinsCfg as { dailyEarnCap?: number } | null)?.dailyEarnCap;
    const dailyEarnCap = rawDailyEarnCap ?? 0;
    const underEarnCap = rawDailyEarnCap === undefined || (rawDailyEarnCap > 0 && earnedTodayCoins < rawDailyEarnCap);
    const nextDailyCoins = dailyArr[cycleDay - 1] ?? 10;
    const dailyClaimable = Boolean(dailyEnabled && !dailyClaimRow && nextDailyCoins > 0 && underEarnCap);

    const missionCoins = (coinsCfg as { missionCoins?: number } | null)?.missionCoins ?? 0;
    const doneMissions = missionsList.filter((m) => m.done);
    let claimableMissionsCount = 0;
    if (dailyEnabled && missionCoins > 0 && underEarnCap && doneMissions.length > 0) {
      const expectedKeys = doneMissions.map((m) => `game:mission:${userId}:${m.id}:${dayKey}`);
      const claimedMissionRows = this.prisma.walletTxn?.findMany
        ? await this.prisma.walletTxn.findMany({
            where: { userId, idempotencyKey: { in: expectedKeys } },
            select: { idempotencyKey: true },
          })
        : [];
      const claimedSet = new Set(claimedMissionRows.map((r) => r.idempotencyKey));
      claimableMissionsCount = expectedKeys.filter((k) => !claimedSet.has(k)).length;
    }

    const streakMilestonesCfg = (coinsCfg as { streakMilestones?: { days: number; coins: number }[] } | null)?.streakMilestones ?? [];

    // Referral terms
    const referralEnabled = Boolean(referralCfg?.enabled && walletCfg?.enabled && walletCfg?.automaticCoinGrantsEnabled);
    const minWithdrawalPaise = referralCfg?.minWithdrawalForCommissionPaise ?? 25000;
    const refTermsEn = referralEnabled
      ? `Invite friends with code ${user.referralCode ?? 'your code'}: signup coin bonuses require automatic coin grants & valid claim, and 3-tier withdrawal commissions (A: ${referralCfg?.tierAPercent ?? 0}%, B: ${referralCfg?.tierBPercent ?? 0}%, C: ${referralCfg?.tierCPercent ?? 0}%) apply under active terms above Rs ${(minWithdrawalPaise / 100).toFixed(0)}.`
      : '';
    const refTermsHi = referralEnabled
      ? `कोड ${user.referralCode ?? ''} के तहत सक्रिय शर्तें: साइन-अप बोनस पात्र दावे पर और 3-स्तरीय निकासी कमीशन (A: ${referralCfg?.tierAPercent ?? 0}%, B: ${referralCfg?.tierBPercent ?? 0}%, C: ${referralCfg?.tierCPercent ?? 0}%) Rs ${(minWithdrawalPaise / 100).toFixed(0)}+ निकासी पर लागू।`
      : '';

    const segments = deriveServerSegments({
      accountAgeDays,
      testsCompleted: analytics.testsTaken,
      paidOrdersCount,
      hasUnfinished: Boolean(openAttempt),
      examCount: userExams.length,
      totalFriends,
      openTicketsCount,
      daysSinceLastActivity,
      streakDays: user.streakDays ?? 0,
      level: levelInfo.level,
      upcomingRegisteredCount: upcomingRegs.length,
      optedOut: Boolean(petPrefRow?.hidden),
      recommendedSeriesCount: recommendedSeries.length,
    });

    // Sticky A/B Experiment Assignments
    const assignmentByExp = new Map<string, string>(
      ((existingAssignments ?? []) as { experimentId: string; variantId: string }[]).map((a) => [a.experimentId, a.variantId]),
    );
    const assignedVariants: Record<string, string> = {};
    for (const exp of petCfg.experiments ?? []) {
      if (exp.status !== 'RUNNING') continue;
      if (exp.targetSegments.length > 0 && !exp.targetSegments.some((s) => segments.includes(s))) continue;
      if (exp.targetRoutes.length > 0 && activeRoute && !exp.targetRoutes.some((r) => r === '*' || petRouteMatches(r, activeRoute))) {
        continue;
      }
      const existingVar = assignmentByExp.get(exp.id);
      if (existingVar && exp.variants.some((v) => v.id === existingVar)) {
        assignedVariants[exp.id] = existingVar;
        continue;
      }
      const alloc = petCohort(userId, `${exp.id}:traffic`) / 100;
      if (alloc >= exp.trafficAllocation) continue;
      const totalWeight = exp.variants.reduce((sum, v) => sum + Math.max(0, v.weight), 0) || exp.variants.length;
      let cursor = (petCohort(userId, `${exp.id}:variant`) / 100) * totalWeight;
      let chosen = exp.variants[0]?.id;
      for (const v of exp.variants) {
        cursor -= Math.max(0, v.weight || 1);
        if (cursor <= 0) {
          chosen = v.id;
          break;
        }
      }
      if (!chosen) continue;
      assignedVariants[exp.id] = chosen;
      if (!options?.readOnly && this.prisma.petExperimentAssignment?.upsert) {
        await this.prisma.petExperimentAssignment.upsert({
          where: { experimentId_userId: { experimentId: exp.id, userId } },
          create: { experimentId: exp.id, userId, variantId: chosen },
          update: { variantId: chosen },
        });
      }
    }

    // Safely hydrate stale (>6h) UserPsychologyProfile & PetState.topicInterests when personalization consented
    let resolvedPsychology = psychologyRow;
    let resolvedPetState = petStateRow;
    const isPsychStale =
      !psychologyRow ||
      (psychologyRow.updatedAt ? now.getTime() - new Date(psychologyRow.updatedAt).getTime() > PSYCHOLOGY_STALE_MS : false);
    if (
      !options?.readOnly &&
      personalizationConsent &&
      isPsychStale &&
      typeof this.prisma.userPsychologyProfile?.upsert === 'function'
    ) {
      const hydrated = await this.hydrateUserPsychology(userId).catch(() => null);
      if (hydrated) {
        resolvedPsychology = hydrated as unknown as typeof psychologyRow;
        if (this.prisma.petState?.findUnique) {
          resolvedPetState = await this.prisma.petState.findUnique({ where: { userId } }).catch(() => petStateRow);
        }
      }
    }

    // Evaluate Behavior Rules
    const urgencySignals: string[] = [];
    if (openAttempt) urgencySignals.push('unfinished_activity');
    if (expiringEnrollments.length > 0) urgencySignals.push('expiring_access');
    if (upcomingRegs.length > 0) urgencySignals.push('upcoming_contest');
    if (dailyClaimable) urgencySignals.push('daily_reward');
    if (pendingOrFailed) urgencySignals.push('pending_checkout');

    const psychologyTraits =
      personalizationConsent && resolvedPsychology
        ? {
            openness: resolvedPsychology.openness,
            conscientiousness: resolvedPsychology.conscientiousness,
            extraversion: resolvedPsychology.extraversion,
            agreeableness: resolvedPsychology.agreeableness,
            neuroticism: resolvedPsychology.neuroticism,
            competitiveness: resolvedPsychology.competitiveness,
            lossAversion: resolvedPsychology.lossAversion,
            instantGratification: resolvedPsychology.instantGratification,
          }
        : null;

    const { matchedRuleIds, suppressedByRule } = evaluateBehaviorRules(petCfg.behaviorRules ?? [], {
      now,
      activeRoute,
      segments,
      urgencySignals,
      psychology: psychologyTraits,
    });

    // Deliveries & legacy PetEvent counts for promotion capping
    const promoEvents = (petPromoEventsToday ?? []) as { event: string; campaignId?: string | null; meta: Record<string, unknown> | null }[];
    const legacyUsedToday = promoEvents.filter((e) => e.event !== 'campaign_dismissed').length;
    const dismissalsByCamp: Record<string, number> = { ...persistentDismissals };
    const impressionsByCamp: Record<string, number> = {};
    const sessionImpressionsByCamp: Record<string, number> = {};
    const lastShownAtByCamp: Record<string, number> = {};

    for (const ev of promoEvents) {
      const cid = ev.campaignId || (typeof ev.meta?.campaignId === 'string' ? ev.meta.campaignId : '');
      if (!cid) continue;
      if (ev.event === 'campaign_dismissed') {
        dismissalsByCamp[cid] = Math.max(dismissalsByCamp[cid] ?? 0, (persistentDismissals[cid] ?? 0)) + 1;
      }
      if (ev.event === 'campaign_impression' && deliveriesToday.length === 0) {
        impressionsByCamp[cid] = (impressionsByCamp[cid] ?? 0) + 1;
      }
    }

    const promoDeliveriesToday = deliveriesToday.filter((d) => PROMO_SOURCE_KINDS.has(d.sourceKind));
    for (const d of deliveriesToday) {
      impressionsByCamp[d.sourceId] = (impressionsByCamp[d.sourceId] ?? 0) + 1;
      if (activeSessionId && d.sessionId === activeSessionId) {
        sessionImpressionsByCamp[d.sourceId] = (sessionImpressionsByCamp[d.sourceId] ?? 0) + 1;
      }
      const ts = new Date(d.shownAt).getTime();
      if (!lastShownAtByCamp[d.sourceId] || ts > lastShownAtByCamp[d.sourceId]) {
        lastShownAtByCamp[d.sourceId] = ts;
      }
    }

    const usedToday = promoDeliveriesToday.length > 0 ? promoDeliveriesToday.length : legacyUsedToday;
    const usedInSession = activeSessionId
      ? promoDeliveriesToday.filter((d) => d.sessionId === activeSessionId).length
      : 0;

    let authReason = 'authorized';
    let authorized = true;
    if (petPrefRow?.hidden) {
      authorized = false;
      authReason = 'user_opt_out';
    } else if (petPrefRow?.promotionsDisabled) {
      authorized = false;
      authReason = 'promotions_opted_out';
    } else if (!petCfg.promotionsEnabled) {
      authorized = false;
      authReason = 'promotion_kill_switch';
    } else if (petStateRow?.suppressedUntil && new Date(petStateRow.suppressedUntil).getTime() > now.getTime()) {
      authorized = false;
      authReason = 'user_suppressed';
    } else if (suppressedByRule) {
      authorized = false;
      authReason = 'behavior_rule_suppressed';
    } else if (
      petCfg.arbitration?.respectQuietHours &&
      isWithinIstQuietHours(now, petCfg.arbitration.quietHoursStartIst, petCfg.arbitration.quietHoursEndIst)
    ) {
      authorized = false;
      authReason = 'quiet_hours';
    } else if (analytics.testsTaken === 0) {
      authorized = false;
      authReason = 'beginner_journey';
    } else if (openTicketsCount > 0) {
      authorized = false;
      authReason = 'support_pending';
    } else if (usedToday >= dailyCap) {
      authorized = false;
      authReason = 'daily_promo_cap';
    } else if (usedInSession >= sessionCap) {
      authorized = false;
      authReason = 'session_promo_cap';
    } else if (cohort === 'control') {
      authorized = false;
      authReason = 'experiment_holdout_control';
    }

    const standardCampaigns: PetCampaignSummary[] = authorized
      ? (petCfg.campaigns ?? [])
          .filter((c) => {
            if (!c.enabled || c.status !== 'ACTIVE') return false;
            if (c.startsAt && new Date(c.startsAt).getTime() > now.getTime()) return false;
            if (c.endsAt && new Date(c.endsAt).getTime() <= now.getTime()) return false;
            if (c.minBalanceCoins !== null && availableCoins < c.minBalanceCoins) return false;
            if (c.maxBalanceCoins !== null && availableCoins > c.maxBalanceCoins) return false;
            if (c.targetSegments.length > 0 && !c.targetSegments.some((s) => segments.includes(s))) return false;
            if (activeRoute && c.routes.length > 0 && !c.routes.some((r) => r === '*' || petRouteMatches(r, activeRoute))) {
              return false;
            }
            if ((dismissalsByCamp[c.id] ?? 0) >= (c.hideAfterDismissals ?? 2)) return false;
            if ((impressionsByCamp[c.id] ?? 0) >= (c.maxImpressionsPerDay ?? 1)) return false;
            if ((sessionImpressionsByCamp[c.id] ?? 0) >= (c.maxImpressionsPerSession ?? 1)) return false;
            const lastShown = lastShownAtByCamp[c.id];
            if (lastShown && now.getTime() - lastShown < (c.cooldownSeconds ?? 3600) * 1000) return false;
            if (c.actionId === 'SHOW_TOPUP_OPTIONS' && (!minorTopUpAllowed || !walletCfg?.enabled || !walletCfg?.topUpEnabled)) return false;
            if ((c.actionId === 'SHOW_ACTIVE_EVENTS' || c.actionId === 'OPEN_EVENT_DETAILS' || Boolean(c.linkedTournamentSlug)) && !tournamentsEnabled) return false;
            if ((c.actionId === 'SHOW_TEST_SERIES' || c.type === 'premium_series' || Boolean(c.linkedSeriesSlug)) && !storeEnabled) return false;
            if ((c.actionId === 'SHOW_REFERRAL_PROGRAM' || c.actionId === 'COPY_REFERRAL_CODE' || c.actionId === 'SHARE_REFERRAL_LINK' || c.type === 'referral_growth') && !referralEnabled) return false;
            if (c.actionId === 'SHOW_REWARDED_AD') return false;
            return true;
          })
          .map((c) => ({
            id: c.id,
            name: c.name,
            type: c.type,
            priority: c.priority,
            titleEn: c.titleEn,
            titleHi: c.titleHi,
            bodyEn: c.bodyEn,
            bodyHi: c.bodyHi,
            ctaLabelEn: c.ctaLabelEn,
            ctaLabelHi: c.ctaLabelHi,
            actionId: c.actionId,
            actionRoute: c.actionRoute,
            routes: c.routes,
            linkedPackId: c.linkedPackId,
            linkedSeriesSlug: c.linkedSeriesSlug,
            linkedTournamentSlug: c.linkedTournamentSlug,
            couponCode: c.couponCode,
            cooldownSeconds: c.cooldownSeconds,
            maxImpressionsPerDay: c.maxImpressionsPerDay,
            maxImpressionsPerSession: c.maxImpressionsPerSession,
            hideAfterDismissals: c.hideAfterDismissals,
            variantId: c.variantAWeight < 100 ? (petCohort(userId, `${c.id}:variant`) < c.variantAWeight ? 'A' : 'B') : 'A',
          }))
      : [];

    const matchedRevCampaigns = authorized
      ? evaluateRevenueCampaigns({
          now,
          userId,
          petCfg,
          activeRoute,
          segments,
          psychologyTraits,
          personalizationConsent,
          dismissalsByCamp,
          impressionsByCamp,
          sessionImpressionsByCamp,
          lastShownAtByCamp,
          gates: {
            minorTopUpAllowed,
            walletTopUpEnabled: Boolean(walletCfg?.enabled && walletCfg?.topUpEnabled && !walletFrozen),
            duelsEnabled,
            paidDuelsEligible: Boolean(paidDuelsEnabled && !paidIneligible),
            tournamentsEnabled,
            storeEnabled,
            referralEnabled,
          },
        })
      : [];

    const seenCampIds = new Set<string>();
    const activeCampaigns: PetCampaignSummary[] = [...standardCampaigns, ...matchedRevCampaigns]
      .filter((c) => {
        if (seenCampIds.has(c.id)) return false;
        seenCampIds.add(c.id);
        return true;
      })
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 6);

    const activeCollectiveModel = activeCollectiveRow ? formatCollectiveModel(activeCollectiveRow) : null;
    const rawAbandoned =
      resolvedPetState?.abandonedFlows && typeof resolvedPetState.abandonedFlows === 'object' && !Array.isArray(resolvedPetState.abandonedFlows)
        ? (resolvedPetState.abandonedFlows as Record<string, { count: number; lastRoute: string }>)
        : {};
    const intelligenceHints = rankServerRecommendations({
      now,
      activeRoute,
      segments,
      authorizedForPromos: authorized,
      suppressed: Boolean(
        petPrefRow?.hidden ||
          suppressedByRule ||
          (petStateRow?.suppressedUntil && new Date(petStateRow.suppressedUntil).getTime() > now.getTime()),
      ),
      personalizationConsent,
      petCfg,
      user: {
        firstName,
        language: user.language,
        streakDays: user.streakDays,
        answeredToday: totalAnsweredToday,
        goal,
        isMinor,
        minorTopUpAllowed,
        minorPaidEntryAllowed,
        totalActiveMs: Number((user as { totalActiveMs?: bigint | number | null }).totalActiveMs ?? 0),
        referralCode: user.referralCode ?? null,
      },
      wallet: {
        enabled: Boolean(walletCfg?.enabled),
        topUpEnabled: Boolean(walletCfg?.enabled && walletCfg?.topUpEnabled),
        frozen: walletFrozen,
        availableCoins,
        earnedCoins,
        cheapestPack: sanitizedCheapestPack,
      },
      learning: {
        testsCompleted: analytics.testsTaken + typedPracticeSessions.length,
        unfinishedAttempt: effectiveUnfinishedAttempt
          ? {
              attemptId: effectiveUnfinishedAttempt.attemptId,
              titleEn: effectiveUnfinishedAttempt.titleEn,
              titleHi: effectiveUnfinishedAttempt.titleHi,
              deadlineAt: effectiveUnfinishedAttempt.deadlineAt ?? null,
            }
          : null,
        enrolledSeries,
        weakSubject: weak,
        weakTopic: weakTopics[0] ?? null,
        mistakesCount: effectiveMistakesCount,
      },
      commerce: {
        pendingOrFailedOrder: pendingOrFailed
          ? {
              id: pendingOrFailed.id,
              kind: pendingOrFailed.kind,
              status: pendingOrFailed.status,
              amountPaise: pendingOrFailed.amountPaise,
            }
          : null,
        recommendedSeries,
        bookmarkedSeries,
        expiringEnrollments,
        activeCoupons,
      },
      duels: {
        enabled: duelsEnabled,
        paidEnabled: paidDuelsEnabled,
        eligibleForPaid: !paidIneligible,
        rating,
        tierName: matchedTier.name,
        pendingFriendInvites,
        cheapestPaidOffer,
      },
      competitions: {
        enabled: tournamentsEnabled,
        upcomingRegistered: upcomingRegs.map((r) => ({
          slug: r.tournament.slug,
          titleEn: r.tournament.titleEn,
          titleHi: r.tournament.titleHi,
          minutesUntilStart: Math.max(0, Math.round((new Date(r.tournament.startsAt).getTime() - now.getTime()) / 60_000)),
        })),
        featuredContests,
      },
      referral: {
        enabled: referralEnabled,
        signupBonusCoins: referralCfg?.signupBonusCoins ?? 0,
        referrerSignupBonusCoins: referralCfg?.referrerSignupBonusCoins ?? 0,
        totalFriends,
      },
      routeStats: userRouteStats as { route: string; visitCount?: number | null; totalActiveMs?: bigint | number | null }[],
      psychologyProfile: resolvedPsychology
        ? {
            segment: resolvedPsychology.segment,
            traits: psychologyTraits,
            features:
              resolvedPsychology.features && typeof resolvedPsychology.features === 'object' && !Array.isArray(resolvedPsychology.features)
                ? (resolvedPsychology.features as Record<string, unknown>)
                : null,
          }
        : null,
      abandonedFlows: rawAbandoned,
      collectiveModel: activeCollectiveModel
        ? {
            arms: activeCollectiveModel.arms,
            segmentStats: activeCollectiveModel.segmentStats,
            optimalTiming: activeCollectiveModel.optimalTiming,
          }
        : null,
      matchedRuleIds,
      behaviorRules: petCfg.behaviorRules ?? [],
      campaigns: activeCampaigns,
      dismissals: dismissalsByCamp,
    });

    // Enrich practice recommendation with Spaced Repetition, Weak Mastery, and deep-linked /practice routes
    if (intelligenceHints.recommendations.length > 0 && !openAttempt) {
      const pIdx = intelligenceHints.recommendations.findIndex((r) => r.funnel === 'practice');
      if (pIdx >= 0) {
        const rec = intelligenceHints.recommendations[pIdx];
        const buildPracticeDeepLink = (mode: string, m?: { topicId?: string | null; chapterId?: string | null; subjectId?: string | null }) => {
          const qs = [`mode=${mode}`];
          if (m?.topicId) qs.push(`topicId=${encodeURIComponent(m.topicId)}`);
          else if (m?.chapterId) qs.push(`chapterId=${encodeURIComponent(m.chapterId)}`);
          else if (m?.subjectId) qs.push(`subjectId=${encodeURIComponent(m.subjectId)}`);
          return `/practice?${qs.join('&')}`;
        };

        if (openPracticeSession) {
          intelligenceHints.recommendations[pIdx] = {
            ...rec,
            titleEn: `Resume ${openPracticeSession.titleEn}`,
            titleHi: `${openPracticeSession.titleHi || openPracticeSession.titleEn} जारी रखें`,
            bodyEn: `Continue your practice session (${openPracticeSession.answeredCount}/${openPracticeSession.totalQuestions} done).`,
            bodyHi: `अपना अभ्यास सत्र जारी रखें (${openPracticeSession.answeredCount}/${openPracticeSession.totalQuestions} हल)।`,
            ctaEn: 'Resume practice',
            ctaHi: 'अभ्यास जारी रखें',
            route: `/practice?sessionId=${encodeURIComponent(openPracticeSession.id)}`,
            anchorId: 'practice.resume',
            actionId: 'RESUME_LEARNING',
            priority: Math.max(rec.priority, 28),
            reasonCode: 'unfinished_practice',
          };
        } else if (dueRevisionMasteries.length > 0) {
          const topDue = dueRevisionMasteries[0];
          const labelEn = topDue.topic?.nameEn ?? topDue.chapter?.nameEn ?? topDue.subject?.nameEn ?? 'Topic';
          const labelHi = topDue.topic?.nameHi ?? topDue.chapter?.nameHi ?? topDue.subject?.nameHi ?? labelEn;
          const isOverdue = topDue.daysOverdue >= 3;
          intelligenceHints.recommendations[pIdx] = {
            ...rec,
            titleEn: isOverdue
              ? `Revise ${labelEn} (${topDue.daysOverdue}d overdue)`
              : `Review ${labelEn} Today`,
            titleHi: isOverdue
              ? `${labelHi} दोहराएँ (${topDue.daysOverdue} दिन से बाकी)`
              : `आज ${labelHi} दोहराएँ`,
            bodyEn: `${dueRevisionMasteries.length} spaced-repetition topic(s) due — quick revision locks in long-term retention.`,
            bodyHi: `${dueRevisionMasteries.length} विषय दोहराने के लिए बाकी हैं — अभी छोटा अभ्यास करें।`,
            ctaEn: 'Start revision',
            ctaHi: 'दोहराएँ',
            route: buildPracticeDeepLink('REVISION', topDue),
            anchorId: 'practice.revision',
            actionId: 'RECOMMEND_PRACTICE',
            priority: Math.max(rec.priority, isOverdue ? 26 : 22),
            reasonCode: isOverdue ? 'spaced_repetition_overdue' : 'spaced_repetition_due',
          };
        } else if (weakMasteries.length > 0) {
          const topWeakM = weakMasteries[0];
          const labelEn = topWeakM.topic?.nameEn ?? topWeakM.chapter?.nameEn ?? topWeakM.subject?.nameEn ?? 'Topic';
          const labelHi = topWeakM.topic?.nameHi ?? topWeakM.chapter?.nameHi ?? topWeakM.subject?.nameHi ?? labelEn;
          const acc = Math.round(topWeakM.accuracy * 10) / 10;
          intelligenceHints.recommendations[pIdx] = {
            ...rec,
            titleEn: `Strengthen ${labelEn} (${acc}%)`,
            titleHi: `${labelHi} सुधारें (${acc}%)`,
            bodyEn: `Your accuracy in ${labelEn} is ${acc}%. Adaptive practice targets your exact gap.`,
            bodyHi: `${labelHi} में आपकी सटीकता ${acc}% है। अनुकूली अभ्यास से इसे सुधारें।`,
            ctaEn: 'Practice topic',
            ctaHi: 'विषय अभ्यास करें',
            route: buildPracticeDeepLink('ADAPTIVE', topWeakM),
            anchorId: 'practice.adaptive',
            actionId: 'RECOMMEND_PRACTICE',
            priority: Math.max(rec.priority, acc < 65 ? 24 : 20),
            reasonCode: 'weak_skill_gap',
          };
        } else if ((practiceWrongAnswers?.length ?? 0) > 0) {
          intelligenceHints.recommendations[pIdx] = {
            ...rec,
            titleEn: `Fix ${effectiveMistakesCount} Mistake(s)`,
            titleHi: `${effectiveMistakesCount} गलतियाँ सुधारें`,
            bodyEn: 'Targeted Mistake Intelligence drill turns missed questions into strengths.',
            bodyHi: 'गलत प्रश्नों का लक्षित अभ्यास कमज़ोरी को ताकत में बदलता है।',
            ctaEn: 'Drill mistakes',
            ctaHi: 'गलतियाँ सुधारें',
            route: '/practice?mode=MISTAKE',
            anchorId: 'practice.mistakes',
            actionId: 'RECOMMEND_PRACTICE',
            reasonCode: 'practice_mistakes_ready',
          };
        } else if (recentPracticeImprovement >= 5) {
          intelligenceHints.recommendations[pIdx] = {
            ...rec,
            titleEn: `Accuracy Up +${recentPracticeImprovement}%!`,
            titleHi: `सटीकता +${recentPracticeImprovement}% बढ़ी!`,
            bodyEn: 'Great momentum in recent practice sessions! Step up with an adaptive drill.',
            bodyHi: 'हाल के अभ्यास में शानदार सुधार! अगले स्तर के प्रश्नों के साथ लय बनाए रखें।',
            ctaEn: 'Keep momentum',
            ctaHi: 'अभ्यास करें',
            route: '/practice?mode=ADAPTIVE',
            anchorId: 'practice.adaptive',
            actionId: 'RECOMMEND_PRACTICE',
            reasonCode: 'practice_accuracy_improving',
          };
        }
      }
    }

    return {
      generatedAt: now.toISOString(),
      companionEnabled: true,
      configDigest,
      runtimeSettings,
      user: {
        id: user.id,
        firstName,
        displayName: user.displayName,
        language: user.language,
        audience: user.audience,
        classLevel: user.classLevel,
        examNames: userExams.map((ue) => ({ en: ue.exam.nameEn, hi: ue.exam.nameHi })),
        xp: user.xp,
        level: levelInfo.level,
        xpForNextLevel: levelInfo.xpForNext,
        xpIntoLevel: levelInfo.xpIntoLevel,
        streakDays: user.streakDays,
        dailyGoalQuestions: goal,
        answeredToday: totalAnsweredToday,
        goalCompletedToday: totalAnsweredToday >= goal,
        accountAgeDays,
        isMinor,
        minorTopUpAllowed,
        minorPaidEntryAllowed,
        onboarded: user.onboardedAt != null,
        guardianConsent: Boolean(user.guardianConsent),
        dobSet,
        emailVerified,
        referredByClaimed: Boolean(user.referredById),
      },
      learning: {
        testsCompleted: analytics.testsTaken,
        averageAccuracy: effectiveAverageAccuracy,
        lastScorePercent,
        bestScorePercent,
        isLatestPersonalBest,
        daysSinceLastActivity,
        unfinishedAttempt: effectiveUnfinishedAttempt,
        openAttemptsCount: effectiveOpenAttemptsCount,
        enrolledSeries,
        weakSubject: weak,
        weakSubjects,
        weakTopics,
        recentAttempts,
        mistakesCount: effectiveMistakesCount,
        missions: missionsList,
      },
      competitions: {
        liveCount,
        upcomingCount,
        upcomingRegistered: upcomingRegs.map((r) => ({
          slug: r.tournament.slug,
          titleEn: r.tournament.titleEn,
          titleHi: r.tournament.titleHi,
          startsAt: new Date(r.tournament.startsAt).toISOString(),
          minutesUntilStart: Math.max(0, Math.round((new Date(r.tournament.startsAt).getTime() - now.getTime()) / 60_000)),
        })),
        featuredContests,
      },
      duels: {
        enabled: duelsEnabled,
        paidEnabled: paidDuelsEnabled,
        rating,
        tierName: matchedTier.name,
        tierNameHi: matchedTier.nameHi || matchedTier.name,
        wins: user.duelWins ?? 0,
        streak: user.duelStreak ?? 0,
        losses: user.duelLosses ?? 0,
        draws: user.duelDraws ?? 0,
        waitingRoomsTotal,
        openRoomsTotal,
        eligibleForPaid: !paidIneligible,
        paidIneligibleReasonEn: paidIneligible?.en ?? null,
        paidIneligibleReasonHi: paidIneligible?.hi ?? null,
        duelEntriesToday,
        maxEntriesPerDay: maxDuelEntriesPerDay,
        maxEntryCoinsPerDay: maxDuelEntryCoinsPerDay,
        isEarnedOnly: paidDuelsCfg?.entrySource === 'EARNED_ONLY',
        pendingFriendInvites,
        activePaidRoom,
        cheapestPaidOffer,
        ...((await (async () => {
          try {
            const prefs = ((user as unknown as { competePreferences?: CompeteTaxonomyPreferenceDto | null }).competePreferences) ?? null;
            const [activeDuelRow, examRow, subjRow, topicRow] = await Promise.all([
              this.prisma.duel?.findFirst?.({
                where: { OR: [{ playerAId: userId }, { playerBId: userId }], status: 'ACTIVE' },
                select: { id: true },
              })?.catch(() => null) ?? Promise.resolve(null),
              prefs?.examId ? this.prisma.exam?.findUnique?.({ where: { id: prefs.examId }, select: { nameEn: true } })?.catch(() => null) : Promise.resolve(null),
              prefs?.subjectId ? this.prisma.subject?.findUnique?.({ where: { id: prefs.subjectId }, select: { nameEn: true } })?.catch(() => null) : Promise.resolve(null),
              prefs?.topicId ? this.prisma.topic?.findUnique?.({ where: { id: prefs.topicId }, select: { nameEn: true } })?.catch(() => null) : Promise.resolve(null),
            ]);
            return {
              activeBattleId: activeDuelRow?.id ?? null,
              selectedExamNameEn: examRow?.nameEn ?? null,
              selectedSubjectNameEn: subjRow?.nameEn ?? null,
              selectedTopicNameEn: topicRow?.nameEn ?? null,
            };
          } catch {
            return {};
          }
        })())),
      },
      promotions: {
        ads: sortedBanners.map((b) => ({
          id: b.id,
          placement: b.placement as 'HOME_CAROUSEL' | 'EVENT_AD' | 'HERO_CAROUSEL' | 'STORE_CAROUSEL',
          tagEn: b.tagEn,
          tagHi: b.tagHi,
          titleEn: b.titleEn,
          titleHi: b.titleHi,
          subtitleEn: b.subtitleEn,
          subtitleHi: b.subtitleHi,
          ctaEn: b.ctaEn,
          ctaHi: b.ctaHi,
          linkType: b.linkType,
          linkTarget: b.linkTarget,
          active: b.active ?? true,
          videoUrl: b.videoUrl ?? null,
          ...(b.interactiveOverlay
            ? { interactiveOverlay: b.interactiveOverlay as PetPromotionSummary['interactiveOverlay'] }
            : {}),
        })),
      },
      notifications: {
        unreadCount,
        recentUnread: recentUnreadNotifs,
      },
      support: {
        ticketsEnabled: supportCfg.ticketsEnabled,
        contactEmail: supportCfg.email,
        hoursEn: supportCfg.hoursEn,
        hoursHi: supportCfg.hoursHi,
        openTicketsCount,
        latestTicket: tickets[0]
          ? {
              id: tickets[0].id,
              subject: tickets[0].subject,
              category: tickets[0].category,
              status: tickets[0].status,
              updatedAt: tickets[0].updatedAt.toISOString(),
            }
          : null,
        faqs,
      },
      wallet: {
        enabled: Boolean(walletCfg?.enabled),
        coinBalanceSummaryVisible: Boolean(walletCfg?.enabled),
        availableCoins,
        earnedCoins,
        purchasedCoins,
        withdrawableCoins: earnedCoins, // only earned coins can be withdrawn
        heldCoins,
        frozen: walletFrozen,
        frozenReason: walletFrozenReason,
        topUpEnabled: Boolean(walletCfg?.enabled && walletCfg?.topUpEnabled),
        redemptionsEnabled: Boolean(walletCfg?.enabled && walletCfg?.redemptionsEnabled),
        upiPayoutsEnabled,
        coinValuePaise,
        minRedemptionCoins: walletCfg?.minRedemptionCoins ?? 0,
        maxRedemptionsPerDay: walletCfg?.maxRedemptionsPerDay ?? 3,
        maxTopUpPaisePerDay: walletCfg?.maxTopUpPaisePerDay ?? 200_000,
        automaticCoinGrantsEnabled,
        minorTopUpAllowed,
        pendingRedemptionsCount: pendingRedemptionsCount ?? 0,
        cheapestPack: sanitizedCheapestPack,
      },
      referral: {
        enabled: referralEnabled,
        code: user.referralCode ?? null,
        totalFriends,
        totalCoinsEarned: referralCommissionAgg?._sum?.coinsAwarded ?? 0,
        signupBonusCoins: referralCfg?.signupBonusCoins ?? 0,
        referrerSignupBonusCoins: referralCfg?.referrerSignupBonusCoins ?? 0,
        tierAPercent: referralCfg?.tierAPercent ?? 0,
        tierBPercent: referralCfg?.tierBPercent ?? 0,
        tierCPercent: referralCfg?.tierCPercent ?? 0,
        pendingFriends,
        qualifiedFriends,
        minWithdrawalForCommissionPaise: minWithdrawalPaise,
        automaticCoinGrantsEnabled,
        canClaimInviteCode: !user.referredById && Boolean(referralCfg?.enabled && walletCfg?.enabled),
        shareUrl: user.referralCode ? `/join?ref=${encodeURIComponent(user.referralCode)}` : '',
        termsSummaryEn: refTermsEn,
        termsSummaryHi: refTermsHi,
      },
      commerce: {
        paidOrdersCount,
        topupOrdersCount,
        lastOrder: ordersList[0]
          ? {
              id: ordersList[0].id,
              kind: ordersList[0].kind,
              status: ordersList[0].status,
              amountPaise: ordersList[0].amountPaise,
              descriptionEn: ordersList[0].descriptionEn,
              createdAt: new Date(ordersList[0].createdAt).toISOString(),
              updatedAt: new Date(ordersList[0].updatedAt).toISOString(),
            }
          : null,
        pendingOrFailedOrder: pendingOrFailed
          ? {
              id: pendingOrFailed.id,
              kind: pendingOrFailed.kind,
              status: pendingOrFailed.status as 'CREATED' | 'FAILED',
              amountPaise: pendingOrFailed.amountPaise,
              descriptionEn: pendingOrFailed.descriptionEn,
              createdAt: new Date(pendingOrFailed.createdAt).toISOString(),
              expiresAt: pendingOrFailed.expiresAt ? new Date(pendingOrFailed.expiresAt).toISOString() : null,
              refId: pendingOrFailed.refId ?? null,
            }
          : null,
        ownedSeriesIds,
        recommendedSeries,
        activeDiscountEvents,
        activeCoupons,
        bookmarkedSeries,
        recentlyViewedSeries,
        expiringEnrollments,
        packs: packsList,
        nextReward,
      },
      dailyRewards: {
        enabled: dailyEnabled,
        streakCount: user.streakDays ?? 0,
        dailyClaimable,
        nextDailyCoins,
        earnedTodayCoins,
        dailyEarnCap,
        claimableMissionsCount,
        milestones: streakMilestonesCfg.map((m) => ({
          days: m.days,
          coins: m.coins,
          reached: (user.streakDays ?? 0) >= m.days,
        })),
      },
      rewardedAds: {
        available: false,
        provider: null,
        dailyRemaining: 0,
        dailyCap: 0,
        cooldownRemainingSeconds: 0,
        rewardCoins: 0,
      },
      memory: {
        ...baseMemory,
        sessionsCount: resolvedSessionsCount,
        lastRoute: resolvedLastRoute,
      },
      promotionAuth: {
        authorized,
        reason: authReason,
        sessionCap,
        dailyCap,
        usedToday,
        minIntervalSeconds,
        cohort,
        experiment: petCfg.experiment,
        assignedVariants,
        matchedRuleIds,
        campaigns: activeCampaigns,
      },
      intelligenceHints,
    };
  }

  /**
   * Idempotently reconciles real PetDelivery impressions/clicks with real server conversion rows
   * (Order, Registration, DuelRoom/Duel, Attempt, ReferralCommission) in PetAttribution.
   */
  async syncRecentAttributions(since = new Date(Date.now() - 30 * 86_400_000)): Promise<{ synced: number }> {
    if (!this.prisma.petDelivery?.findMany || !this.prisma.petAttribution) {
      return { synced: 0 };
    }

    const deliveryLookback = new Date(since.getTime() - 72 * 3600_000);
    const deliveries = await this.prisma.petDelivery.findMany({
      where: { shownAt: { gte: deliveryLookback } },
      orderBy: { shownAt: 'desc' },
      take: 50_000,
    });
    if (deliveries.length === 0) return { synced: 0 };

    const byUser = new Map<string, typeof deliveries>();
    for (const d of deliveries) {
      const list = byUser.get(d.userId) ?? [];
      list.push(d);
      byUser.set(d.userId, list);
    }
    const exposedUsers = [...byUser.keys()];

    const [payCfg, walletCfg, orders, registrations, duelRooms, duels, attempts, commissions, existingAttrs] = await Promise.all([
      Promise.resolve(this.config.get?.('payments.policy')).catch(() => null),
      Promise.resolve(this.config.get?.('wallet.settings')).catch(() => null),
      this.prisma.order?.findMany?.({
        where: { userId: { in: exposedUsers }, status: { in: ['PAID', 'REFUND_PENDING', 'REFUNDED'] }, createdAt: { gte: since } },
        select: {
          id: true,
          userId: true,
          kind: true,
          status: true,
          provider: true,
          amountPaise: true,
          paidAt: true,
          createdAt: true,
          refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.registration?.findMany?.({
        where: { userId: { in: exposedUsers }, status: 'CONFIRMED', createdAt: { gte: since } },
        select: { id: true, userId: true, createdAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.duelRoom?.findMany?.({
        where: {
          OR: [{ playerAId: { in: exposedUsers } }, { playerBId: { in: exposedUsers } }],
          status: { in: ['WAITING', 'MATCHED', 'ACTIVE', 'FINISHED'] },
          updatedAt: { gte: since },
        },
        select: { id: true, cycle: true, entryCoins: true, playerAId: true, playerBId: true, matchedAt: true, updatedAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.duel?.findMany?.({
        where: {
          OR: [{ playerAId: { in: exposedUsers } }, { playerBId: { in: exposedUsers } }],
          createdAt: { gte: since },
        },
        select: { id: true, playerAId: true, playerBId: true, createdAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.attempt?.findMany?.({
        where: { userId: { in: exposedUsers }, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] }, submittedAt: { gte: since } },
        select: { id: true, userId: true, submittedAt: true, startedAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.referralCommission?.findMany?.({
        where: { userId: { in: exposedUsers }, createdAt: { gte: since } },
        select: { id: true, userId: true, coinsAwarded: true, createdAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.petAttribution.findMany?.({
        where: { attributedAt: { gte: since } },
        select: { id: true, conversionKind: true, refId: true, refundedPaise: true },
      }) ?? Promise.resolve([]),
    ]);

    const gatewayFeePct = (payCfg as { gatewayFeePercent?: number } | null)?.gatewayFeePercent ?? 2;
    const coinValuePaise = Math.max(1, (walletCfg as { coinValuePaise?: number } | null)?.coinValuePaise ?? 10);
    const existingMap = new Map(existingAttrs.map((a) => [`${a.conversionKind}:${a.refId}`, a]));
    const queuedKeys = new Set<string>();

    const matchDelivery = (userId: string, convertedAt: Date | string) => {
      const userDeliveries = byUser.get(userId);
      if (!userDeliveries?.length) return null;
      const convMs = new Date(convertedAt).getTime();

      let clickMatch: { delivery: (typeof deliveries)[number]; ms: number } | null = null;
      for (const d of userDeliveries) {
        if (!d.clickedAt) continue;
        const cMs = new Date(d.clickedAt).getTime();
        const diff = convMs - cMs;
        if (diff >= 0 && diff <= 72 * 3600_000 && (!clickMatch || cMs > clickMatch.ms)) {
          clickMatch = { delivery: d, ms: cMs };
        }
      }
      if (clickMatch) return { delivery: clickMatch.delivery, attributionType: 'CLICK_72H' as const };

      let viewMatch: { delivery: (typeof deliveries)[number]; ms: number } | null = null;
      for (const d of userDeliveries) {
        const sMs = new Date(d.shownAt).getTime();
        const diff = convMs - sMs;
        if (diff >= 0 && diff <= 24 * 3600_000 && (!viewMatch || sMs > viewMatch.ms)) {
          viewMatch = { delivery: d, ms: sMs };
        }
      }
      return viewMatch ? { delivery: viewMatch.delivery, attributionType: 'VIEW_24H' as const } : null;
    };

    const toCreate: Prisma.PetAttributionCreateManyInput[] = [];
    const toUpdateRefund: { id: string; refundedPaise: number }[] = [];
    const deliveryMap = new Map(deliveries.map((d) => [d.id, d]));
    const matchedDeliveryOutcomes = new Map<string, { outcomeKind: string; outcomeRefId: string }>();

    const recordDeliveryOutcome = (deliveryId: string | null | undefined, conversionKind: string, refId: string) => {
      if (!deliveryId) return;
      const existingOutcome = matchedDeliveryOutcomes.get(deliveryId);
      const nextScore = CONVERSION_OUTCOME_PRIORITY[conversionKind] ?? 0;
      const prevScore = existingOutcome ? (CONVERSION_OUTCOME_PRIORITY[existingOutcome.outcomeKind] ?? 0) : -1;
      if (nextScore >= prevScore) {
        matchedDeliveryOutcomes.set(deliveryId, { outcomeKind: conversionKind, outcomeRefId: refId });
      }
    };

    const queueAttr = (input: Omit<Prisma.PetAttributionCreateManyInput, 'attributedAt'> & { attributedAt: Date }) => {
      recordDeliveryOutcome(input.deliveryId, input.conversionKind, input.refId);
      const key = `${input.conversionKind}:${input.refId}`;
      if (queuedKeys.has(key)) return;
      const prev = existingMap.get(key);
      if (!prev) {
        queuedKeys.add(key);
        toCreate.push(input);
      } else if (input.conversionKind === 'ORDER' && prev.refundedPaise !== (input.refundedPaise ?? 0)) {
        queuedKeys.add(key);
        toUpdateRefund.push({ id: prev.id, refundedPaise: input.refundedPaise ?? 0 });
      }
    };

    for (const o of orders as {
      id: string;
      userId: string;
      status: string;
      provider?: string;
      amountPaise: number;
      paidAt?: Date | null;
      createdAt: Date;
      refunds?: { amountPaise: number }[];
    }[]) {
      const convDate = o.paidAt ?? o.createdAt;
      const m = matchDelivery(o.userId, convDate);
      if (!m) continue;
      const isCash = o.provider !== 'COINS' && o.provider !== 'NONE';
      const cashPaise = isCash ? o.amountPaise : 0;
      const coinAmount = o.provider === 'COINS' ? paiseToCoins(o.amountPaise, coinValuePaise) : 0;
      const refundRowsSum = Array.isArray(o.refunds) ? o.refunds.reduce((s, r) => s + (r.amountPaise ?? 0), 0) : 0;
      const refundedPaise = isCash
        ? refundRowsSum > 0
          ? Math.min(o.amountPaise, refundRowsSum)
          : o.status === 'REFUNDED'
            ? o.amountPaise
            : 0
        : 0;
      const gatewayFeePaise = cashPaise > 0 ? Math.round((cashPaise * gatewayFeePct) / 100) : 0;

      queueAttr({
        userId: o.userId,
        deliveryId: m.delivery.id,
        sourceKind: m.delivery.sourceKind,
        sourceId: m.delivery.sourceId,
        variantId: m.delivery.variantId ?? null,
        conversionKind: 'ORDER',
        refId: o.id,
        grossPaise: cashPaise,
        cashPaise,
        coinAmount,
        refundedPaise,
        gatewayFeePaise,
        attributionType: m.attributionType,
        attributedAt: new Date(convDate),
      });
    }

    for (const reg of registrations as { id: string; userId: string; createdAt: Date }[]) {
      const m = matchDelivery(reg.userId, reg.createdAt);
      if (!m) continue;
      queueAttr({
        userId: reg.userId,
        deliveryId: m.delivery.id,
        sourceKind: m.delivery.sourceKind,
        sourceId: m.delivery.sourceId,
        variantId: m.delivery.variantId ?? null,
        conversionKind: 'REGISTRATION',
        refId: reg.id,
        grossPaise: 0,
        cashPaise: 0,
        coinAmount: 0,
        refundedPaise: 0,
        gatewayFeePaise: 0,
        attributionType: m.attributionType,
        attributedAt: new Date(reg.createdAt),
      });
    }

    const exposedSet = new Set(exposedUsers);
    for (const room of duelRooms as {
      id: string;
      cycle: number;
      entryCoins: number;
      playerAId: string | null;
      playerBId: string | null;
      matchedAt: Date | null;
      updatedAt: Date;
    }[]) {
      const convDate = room.matchedAt ?? room.updatedAt;
      for (const pid of [room.playerAId, room.playerBId]) {
        if (!pid || !exposedSet.has(pid)) continue;
        const m = matchDelivery(pid, convDate);
        if (!m) continue;
        queueAttr({
          userId: pid,
          deliveryId: m.delivery.id,
          sourceKind: m.delivery.sourceKind,
          sourceId: m.delivery.sourceId,
          variantId: m.delivery.variantId ?? null,
          conversionKind: 'DUEL_ENTRY',
          refId: `${room.id}:${room.cycle}:${pid}`,
          grossPaise: 0,
          cashPaise: 0,
          coinAmount: room.entryCoins ?? 0,
          refundedPaise: 0,
          gatewayFeePaise: 0,
          attributionType: m.attributionType,
          attributedAt: new Date(convDate),
        });
      }
    }

    for (const duel of duels as { id: string; playerAId: string; playerBId: string | null; createdAt: Date }[]) {
      for (const pid of [duel.playerAId, duel.playerBId]) {
        if (!pid || !exposedSet.has(pid)) continue;
        const m = matchDelivery(pid, duel.createdAt);
        if (!m) continue;
        queueAttr({
          userId: pid,
          deliveryId: m.delivery.id,
          sourceKind: m.delivery.sourceKind,
          sourceId: m.delivery.sourceId,
          variantId: m.delivery.variantId ?? null,
          conversionKind: 'DUEL',
          refId: `${duel.id}:${pid}`,
          grossPaise: 0,
          cashPaise: 0,
          coinAmount: 0,
          refundedPaise: 0,
          gatewayFeePaise: 0,
          attributionType: m.attributionType,
          attributedAt: new Date(duel.createdAt),
        });
      }
    }

    for (const att of attempts as { id: string; userId: string; submittedAt: Date | null; startedAt: Date }[]) {
      const convDate = att.submittedAt ?? att.startedAt;
      const m = matchDelivery(att.userId, convDate);
      if (!m) continue;
      queueAttr({
        userId: att.userId,
        deliveryId: m.delivery.id,
        sourceKind: m.delivery.sourceKind,
        sourceId: m.delivery.sourceId,
        variantId: m.delivery.variantId ?? null,
        conversionKind: 'ATTEMPT',
        refId: att.id,
        grossPaise: 0,
        cashPaise: 0,
        coinAmount: 0,
        refundedPaise: 0,
        gatewayFeePaise: 0,
        attributionType: m.attributionType,
        attributedAt: new Date(convDate),
      });
    }

    for (const comm of commissions as { id: string; userId: string; coinsAwarded: number; createdAt: Date }[]) {
      const m = matchDelivery(comm.userId, comm.createdAt);
      if (!m) continue;
      queueAttr({
        userId: comm.userId,
        deliveryId: m.delivery.id,
        sourceKind: m.delivery.sourceKind,
        sourceId: m.delivery.sourceId,
        variantId: m.delivery.variantId ?? null,
        conversionKind: 'REFERRAL_COMMISSION',
        refId: comm.id,
        grossPaise: 0,
        cashPaise: 0,
        coinAmount: comm.coinsAwarded ?? 0,
        refundedPaise: 0,
        gatewayFeePaise: 0,
        attributionType: m.attributionType,
        attributedAt: new Date(comm.createdAt),
      });
    }

    if (toCreate.length > 0 && this.prisma.petAttribution.createMany) {
      await this.prisma.petAttribution.createMany({ data: toCreate, skipDuplicates: true });
    }
    if (toUpdateRefund.length > 0 && this.prisma.petAttribution.update) {
      await Promise.all(
        toUpdateRefund.map((u) =>
          this.prisma.petAttribution.update({ where: { id: u.id }, data: { refundedPaise: u.refundedPaise } }),
        ),
      );
    }
    if (matchedDeliveryOutcomes.size > 0 && this.prisma.petDelivery?.update) {
      const deliveryOutcomeUpdates: Promise<unknown>[] = [];
      for (const [deliveryId, outcome] of matchedDeliveryOutcomes) {
        const deliv = deliveryMap.get(deliveryId) as { outcomeKind?: string | null; outcomeRefId?: string | null } | undefined;
        if (deliv?.outcomeKind === outcome.outcomeKind && deliv?.outcomeRefId === outcome.outcomeRefId) continue;
        deliveryOutcomeUpdates.push(
          this.prisma.petDelivery
            .update({
              where: { id: deliveryId },
              data: { outcomeKind: outcome.outcomeKind, outcomeRefId: outcome.outcomeRefId },
            })
            .catch(() => undefined),
        );
      }
      if (deliveryOutcomeUpdates.length > 0) {
        await Promise.all(deliveryOutcomeUpdates);
      }
    }

    return { synced: toCreate.length + toUpdateRefund.length };
  }

  async getAnalytics() {
    const now = Date.now();
    const since = new Date(now - 30 * 86400000);
    const sevenDaysAgo = new Date(now - 7 * 86400000);

    await this.syncRecentAttributions(since);

    const [
      events,
      tutorials,
      recentEventRows,
      trendEventRows,
      silenceEventRows,
      distinctUsersRows,
      deliveriesRows,
      attributionRows,
      optOutCount,
      totalPrefsCount,
      payCfg,
      walletCfg,
      draftCfg,
      pubCfg,
    ] = await Promise.all([
      this.prisma.petEvent.groupBy({
        by: ['event', 'experiment'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.petTutorialHistory.groupBy({
        by: ['tutorialId', 'status'],
        _count: { _all: true },
      }),
      this.prisma.petEvent.findMany?.({
        where: { createdAt: { gte: since } },
        select: { id: true, userId: true, event: true, route: true, tutorialId: true, experiment: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }) ?? Promise.resolve([]),
      this.prisma.petEvent.findMany?.({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { userId: true, event: true, experiment: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 50_000,
      }) ?? Promise.resolve([]),
      this.prisma.petEvent.findMany?.({
        where: { createdAt: { gte: since }, event: 'silence_chosen' },
        select: { event: true, meta: true },
        orderBy: { createdAt: 'desc' },
        take: 10_000,
      }) ?? Promise.resolve([]),
      this.prisma.petEvent.findMany?.({
        where: { createdAt: { gte: since } },
        distinct: ['userId'],
        select: { userId: true },
      }) ?? Promise.resolve([]),
      this.prisma.petDelivery?.findMany?.({
        where: { shownAt: { gte: since } },
        orderBy: { shownAt: 'desc' },
        take: 50_000,
      }) ?? Promise.resolve([]),
      this.prisma.petAttribution?.findMany?.({
        where: { attributedAt: { gte: since } },
      }) ?? Promise.resolve([]),
      this.prisma.petPreference?.count?.({ where: { hidden: true } }) ?? Promise.resolve(0),
      this.prisma.petPreference?.count?.() ?? Promise.resolve(0),
      Promise.resolve(this.config.get('payments.policy')).catch(() => null),
      Promise.resolve(this.config.get('wallet.settings')).catch(() => null),
      Promise.resolve(this.config.get('pet.draft')).catch(() => null),
      Promise.resolve(this.config.get('pet.published')).catch(() => null),
    ]);

    const gatewayFeePct = (payCfg as { gatewayFeePercent?: number } | null)?.gatewayFeePercent ?? 2;
    const coinValuePaise = Math.max(1, (walletCfg as { coinValuePaise?: number } | null)?.coinValuePaise ?? 10);

    const exposedUsers = new Set<string>(
      (distinctUsersRows as { userId: string }[]).map((r) => r.userId).filter(Boolean),
    );
    for (const d of deliveriesRows) exposedUsers.add(d.userId);

    const expMap = new Map<string, { users: Set<string>; interactions: number; clicks: number; dismissals: number }>();
    let shortfallsDetected = 0;
    let assetFailures = 0;

    for (const g of events as { event: string; experiment: string; _count: { _all: number } }[]) {
      const count = g._count._all;
      if (g.event === 'coin_shortfall_detected') shortfallsDetected += count;
      if (g.event === 'asset_failure') assetFailures += count;
      let exp = expMap.get(g.experiment);
      if (!exp) {
        exp = { users: new Set(), interactions: 0, clicks: 0, dismissals: 0 };
        expMap.set(g.experiment, exp);
      }
      if (g.event === 'interaction' || g.event === 'greeting') exp.interactions += count;
      if (['topup_clicked', 'ad_clicked', 'campaign_clicked', 'referral_clicked', 'referral_shared', 'contest_clicked'].includes(g.event)) {
        exp.clicks += count;
      }
      if (['tutorial_dismissed', 'campaign_dismissed'].includes(g.event)) exp.dismissals += count;
    }

    type RawPetEventRow = {
      id?: string;
      userId: string;
      event: string;
      route?: string;
      tutorialId?: string | null;
      experiment: string;
      meta: Record<string, unknown> | null;
      createdAt: Date;
    };

    const silenceReasonCounts = new Map<string, number>();
    for (const row of silenceEventRows as { event?: string; meta: Record<string, unknown> | null }[]) {
      if (row.event && row.event !== 'silence_chosen') continue;
      const reason = typeof row.meta?.reason === 'string' && row.meta.reason ? row.meta.reason : 'unspecified';
      silenceReasonCounts.set(reason, (silenceReasonCounts.get(reason) ?? 0) + 1);
    }

    const dayBuckets = new Map<string, { date: string; interactions: number; clicks: number; dismissals: number; shortfalls: number; events: number }>();
    for (const row of trendEventRows as RawPetEventRow[]) {
      exposedUsers.add(row.userId);
      const exp = expMap.get(row.experiment);
      if (exp) exp.users.add(row.userId);

      const createdAtMs = new Date(row.createdAt).getTime();
      if (createdAtMs < sevenDaysAgo.getTime()) continue;
      const day = new Date(createdAtMs).toISOString().slice(0, 10);
      const bucket = dayBuckets.get(day) ?? { date: day, interactions: 0, clicks: 0, dismissals: 0, shortfalls: 0, events: 0 };
      bucket.events++;
      if (row.event === 'interaction' || row.event === 'greeting') bucket.interactions++;
      if (['topup_clicked', 'ad_clicked', 'campaign_clicked', 'referral_clicked', 'referral_shared', 'contest_clicked'].includes(row.event)) {
        bucket.clicks++;
      }
      if (['tutorial_dismissed', 'campaign_dismissed'].includes(row.event)) bucket.dismissals++;
      if (row.event === 'coin_shortfall_detected') bucket.shortfalls++;
      dayBuckets.set(day, bucket);
    }

    const campMap = new Map<
      string,
      {
        impressions: number;
        clicks: number;
        dismissals: number;
        paidOrders: number;
        grossPaise: number;
        cashPaise: number;
        coinAmount: number;
        refundedPaise: number;
        gatewayFeePaise: number;
        clickConversions: number;
        viewConversions: number;
        retentionActions: number;
      }
    >();

    const ensureCamp = (cid: string) => {
      let entry = campMap.get(cid);
      if (!entry) {
        entry = {
          impressions: 0,
          clicks: 0,
          dismissals: 0,
          paidOrders: 0,
          grossPaise: 0,
          cashPaise: 0,
          coinAmount: 0,
          refundedPaise: 0,
          gatewayFeePaise: 0,
          clickConversions: 0,
          viewConversions: 0,
          retentionActions: 0,
        };
        campMap.set(cid, entry);
      }
      return entry;
    };

    const expFinancials = new Map<string, { paidOrders: number; grossPaise: number; refundedPaise: number; gatewayFeesPaise: number }>();

    if (deliveriesRows.length > 0) {
      for (const d of deliveriesRows) {
        const entry = ensureCamp(d.sourceId);
        entry.impressions += 1;
        if (d.clickedAt) entry.clicks += 1;
        if (d.dismissedAt) entry.dismissals += 1;
      }
      for (const attr of attributionRows) {
        const entry = ensureCamp(attr.sourceId);
        if (attr.attributionType === 'CLICK_72H') entry.clickConversions += 1;
        else entry.viewConversions += 1;
        if (attr.conversionKind === 'ORDER') {
          if (attr.cashPaise > 0) entry.paidOrders += 1;
          entry.grossPaise += attr.grossPaise;
          entry.cashPaise += attr.cashPaise;
          entry.coinAmount += attr.coinAmount;
          entry.refundedPaise += attr.refundedPaise;
          entry.gatewayFeePaise += attr.gatewayFeePaise;
        } else {
          entry.coinAmount += attr.coinAmount;
          entry.retentionActions += 1;
        }
      }
    } else {
      // Fallback for legacy/mocked PetEvent-only tests with fixed refunded & cash-vs-coin math
      const userFirstPromoAt = new Map<string, { at: Date; experiment: string; campaignId?: string }>();
      for (const row of trendEventRows as RawPetEventRow[]) {
        const cid = typeof row.meta?.campaignId === 'string' ? row.meta.campaignId : '';
        if (cid) {
          const entry = ensureCamp(cid);
          if (row.event === 'campaign_impression') entry.impressions++;
          else if (row.event === 'campaign_clicked') entry.clicks++;
          else if (row.event === 'campaign_dismissed') entry.dismissals++;
        }
        if (
          ['topup_clicked', 'campaign_clicked', 'campaign_impression', 'ad_clicked', 'coin_shortfall_detected'].includes(row.event) &&
          !userFirstPromoAt.has(row.userId)
        ) {
          userFirstPromoAt.set(row.userId, { at: row.createdAt, experiment: row.experiment, ...(cid ? { campaignId: cid } : {}) });
        }
      }

      const attributedOrders =
        userFirstPromoAt.size > 0 && this.prisma.order?.findMany
          ? await this.prisma.order.findMany({
              where: {
                userId: { in: [...userFirstPromoAt.keys()] },
                status: { in: ['PAID', 'REFUNDED', 'REFUND_PENDING'] },
                createdAt: { gte: since },
              },
              select: { userId: true, status: true, provider: true, amountPaise: true, createdAt: true, refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } } },
            })
          : [];

      for (const o of attributedOrders as {
        userId: string;
        status: string;
        provider?: string;
        amountPaise: number;
        createdAt: Date;
        refunds?: { amountPaise: number }[];
      }[]) {
        const ref = userFirstPromoAt.get(o.userId);
        if (!ref) continue;
        const diffMs = new Date(o.createdAt).getTime() - new Date(ref.at).getTime();
        if (diffMs < 0 || diffMs > 72 * 3600_000) continue;

        const isCash = o.provider !== 'COINS' && o.provider !== 'NONE';
        const cashPaise = isCash ? o.amountPaise : 0;
        const coinAmount = o.provider === 'COINS' ? paiseToCoins(o.amountPaise, coinValuePaise) : 0;
        const refundSum = Array.isArray(o.refunds) ? o.refunds.reduce((s, r) => s + (r.amountPaise ?? 0), 0) : 0;
        const refundedPaise = isCash ? (refundSum > 0 ? Math.min(o.amountPaise, refundSum) : o.status === 'REFUNDED' ? o.amountPaise : 0) : 0;
        const gatewayFeesPaise = cashPaise > 0 ? Math.round((cashPaise * gatewayFeePct) / 100) : 0;

        const ef = expFinancials.get(ref.experiment) ?? { paidOrders: 0, grossPaise: 0, refundedPaise: 0, gatewayFeesPaise: 0 };
        if (cashPaise > 0) ef.paidOrders++;
        ef.grossPaise += cashPaise;
        ef.refundedPaise += refundedPaise;
        ef.gatewayFeesPaise += gatewayFeesPaise;
        expFinancials.set(ref.experiment, ef);

        if (ref.campaignId) {
          const cf = ensureCamp(ref.campaignId);
          if (cashPaise > 0) cf.paidOrders++;
          cf.grossPaise += cashPaise;
          cf.cashPaise += cashPaise;
          cf.coinAmount += coinAmount;
          cf.refundedPaise += refundedPaise;
          cf.gatewayFeePaise += gatewayFeesPaise;
        }
      }
    }

    const referralCostAgg =
      exposedUsers.size > 0 && this.prisma.referralCommission?.aggregate
        ? await this.prisma.referralCommission.aggregate({
            where: { userId: { in: [...exposedUsers] }, createdAt: { gte: since } },
            _sum: { coinsAwarded: true },
          })
        : { _sum: { coinsAwarded: 0 } };
    const totalCoinCostPaise = (referralCostAgg._sum.coinsAwarded ?? 0) * coinValuePaise;

    let tutStarted = 0;
    let tutDone = 0;
    for (const row of tutorials) {
      if (row.status === 'started') tutStarted += row._count._all;
      if (row.status === 'acknowledged' || row.status === 'completed') tutDone += row._count._all;
    }

    const parsedDraft = draftCfg && typeof draftCfg === 'object' ? (draftCfg as PetConfig) : PET_DEFAULT_CONFIG;
    const parsedPub = pubCfg && typeof pubCfg === 'object' ? (pubCfg as PetConfig) : PET_DEFAULT_CONFIG;
    const recentEvents = (recentEventRows as RawPetEventRow[])
      .slice(0, 40)
      .map((e, idx) => ({
        id: e.id ?? `evt-${idx}`,
        event: e.event,
        route: e.route ?? '/',
        tutorialId: e.tutorialId ?? null,
        experiment: e.experiment,
        meta: e.meta ?? null,
        createdAt: e.createdAt,
      }));

    return {
      since,
      attributionWindowHours: 72,
      events,
      tutorials,
      configStatus: {
        draftEnabled: parsedDraft.enabled ?? true,
        publishedEnabled: parsedPub.enabled ?? true,
        draftPromotionsEnabled: parsedDraft.promotionsEnabled ?? true,
        publishedPromotionsEnabled: parsedPub.promotionsEnabled ?? true,
        campaignsCount: parsedDraft.campaigns?.length ?? 0,
        activeCampaignsCount: (parsedDraft.campaigns ?? []).filter((c) => c.enabled && c.status === 'ACTIVE').length,
        tutorialsCount: parsedDraft.tutorials?.length ?? 0,
      },
      silenceReasons: [...silenceReasonCounts.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count),
      dailyTrend: [...dayBuckets.values()].sort((a, b) => a.date.localeCompare(b.date)),
      recentEvents,
      summary: {
        activeUsersExposed: exposedUsers.size,
        optOutUsers: optOutCount,
        optOutRatePct: totalPrefsCount > 0 ? Math.round((optOutCount / totalPrefsCount) * 1000) / 10 : 0,
        tutorialCompletionRatePct: tutStarted > 0 ? Math.min(100, Math.round((tutDone / tutStarted) * 1000) / 10) : 0,
        shortfallsDetected,
        assetFailures,
        referralCoinCostPaise: totalCoinCostPaise,
      },
      experiments: [...expMap.entries()].map(([experiment, stats]) => {
        const fin = expFinancials.get(experiment) ?? { paidOrders: 0, grossPaise: 0, refundedPaise: 0, gatewayFeesPaise: 0 };
        return {
          experiment,
          usersExposed: stats.users.size,
          interactions: stats.interactions,
          clicks: stats.clicks,
          dismissals: stats.dismissals,
          paidOrdersCount: fin.paidOrders,
          grossRevenuePaise: fin.grossPaise,
          refundedPaise: fin.refundedPaise,
          gatewayFeesPaise: fin.gatewayFeesPaise,
          netContributionPaise: fin.grossPaise - fin.refundedPaise - fin.gatewayFeesPaise,
        };
      }),
      campaigns: [...campMap.entries()].map(([campaignId, stats]) => ({
        campaignId,
        impressions: stats.impressions,
        clicks: stats.clicks,
        dismissals: stats.dismissals,
        ctrPct: stats.impressions > 0 ? Math.round((stats.clicks / stats.impressions) * 1000) / 10 : 0,
        paidOrdersCount: stats.paidOrders,
        grossRevenuePaise: stats.grossPaise,
        cashRevenuePaise: stats.cashPaise,
        coinSpendAmount: stats.coinAmount,
        refundedPaise: stats.refundedPaise,
        gatewayFeesPaise: stats.gatewayFeePaise,
        netContributionPaise: stats.grossPaise - stats.refundedPaise - stats.gatewayFeePaise,
        clickThroughConversions: stats.clickConversions,
        viewThroughConversions: stats.viewConversions,
        retentionConversions: stats.retentionActions,
      })),
    };
  }

  async simulate(input: {
    userId?: string;
    scenario: 'newcomer' | 'active_free' | 'shortfall_buyer' | 'minor' | 'pending_support' | 'opted_out';
    route: string;
    useDraft: boolean;
    draftConfig?: PetConfig;
  }) {
    const rawCfg = input.draftConfig ?? (await this.config.get(input.useDraft ? 'pet.draft' : 'pet.published'));
    const petCfg = resolvePetConfig(rawCfg);

    const scenarioDefaults: Record<
      string,
      {
        accountAgeDays: number;
        testsCompleted: number;
        paidOrdersCount: number;
        availableCoins: number;
        isMinor: boolean;
        openTicketsCount: number;
        optedOut: boolean;
        hasUnfinished: boolean;
        examCount: number;
        totalFriends: number;
      }
    > = {
      newcomer: { accountAgeDays: 0, testsCompleted: 0, paidOrdersCount: 0, availableCoins: 20, isMinor: false, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      active_free: { accountAgeDays: 10, testsCompleted: 4, paidOrdersCount: 0, availableCoins: 50, isMinor: false, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      shortfall_buyer: { accountAgeDays: 14, testsCompleted: 6, paidOrdersCount: 1, availableCoins: 30, isMinor: false, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 1 },
      minor: { accountAgeDays: 5, testsCompleted: 3, paidOrdersCount: 0, availableCoins: 40, isMinor: true, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      pending_support: { accountAgeDays: 8, testsCompleted: 2, paidOrdersCount: 1, availableCoins: 100, isMinor: false, openTicketsCount: 1, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      opted_out: { accountAgeDays: 20, testsCompleted: 7, paidOrdersCount: 1, availableCoins: 120, isMinor: false, openTicketsCount: 0, optedOut: true, hasUnfinished: false, examCount: 1, totalFriends: 2 },
    };

    const evalState = { ...(scenarioDefaults[input.scenario] ?? scenarioDefaults.active_free) };
    const decisionTrace: string[] = [
      `source=${input.draftConfig ? 'unsaved_studio_draft' : input.useDraft ? 'saved_pet.draft' : 'pet.published'}`,
      `route=${input.route}`,
      `petEnabled=${petCfg.enabled} promotionsEnabled=${petCfg.promotionsEnabled}`,
    ];
    let segments = deriveServerSegments({
      accountAgeDays: evalState.accountAgeDays,
      testsCompleted: evalState.testsCompleted,
      paidOrdersCount: evalState.paidOrdersCount,
      hasUnfinished: evalState.hasUnfinished,
      examCount: evalState.examCount,
      totalFriends: evalState.totalFriends,
      openTicketsCount: evalState.openTicketsCount,
      daysSinceLastActivity: 0,
      streakDays: evalState.testsCompleted > 0 ? 2 : 0,
      level: Math.max(1, evalState.testsCompleted),
      upcomingRegisteredCount: 0,
      optedOut: evalState.optedOut,
      recommendedSeriesCount: evalState.paidOrdersCount === 0 ? 1 : 0,
    });

    if (input.userId) {
      // Strictly read-only simulation: never mutate PetState, PetExperimentAssignment, Wallet, XpEvent, PetDelivery, or Notification
      const ctx = await this.getContext(input.userId, input.route, undefined, { readOnly: true });
      evalState.accountAgeDays = ctx.user.accountAgeDays ?? evalState.accountAgeDays;
      evalState.testsCompleted = ctx.learning.testsCompleted;
      evalState.paidOrdersCount = ctx.commerce?.paidOrdersCount ?? 0;
      evalState.availableCoins = ctx.wallet.availableCoins;
      evalState.isMinor = Boolean(ctx.user.isMinor);
      evalState.openTicketsCount = ctx.support.openTicketsCount;
      evalState.optedOut = ctx.promotionAuth?.reason === 'user_opt_out' || ctx.promotionAuth?.reason === 'promotions_opted_out';
      evalState.hasUnfinished = Boolean(ctx.learning.unfinishedAttempt);
      evalState.examCount = ctx.user.examNames.length;
      evalState.totalFriends = ctx.referral.totalFriends;

      segments = deriveServerSegments({
        accountAgeDays: evalState.accountAgeDays,
        testsCompleted: evalState.testsCompleted,
        paidOrdersCount: evalState.paidOrdersCount,
        hasUnfinished: evalState.hasUnfinished,
        examCount: evalState.examCount,
        totalFriends: evalState.totalFriends,
        openTicketsCount: evalState.openTicketsCount,
        daysSinceLastActivity: ctx.learning.daysSinceLastActivity,
        streakDays: ctx.user.streakDays,
        level: ctx.user.level,
        upcomingRegisteredCount: ctx.competitions.upcomingRegistered.length,
        optedOut: evalState.optedOut,
        recommendedSeriesCount: ctx.commerce?.recommendedSeries?.length ?? 0,
      });
      decisionTrace.push(
        `loadedRealUser=true balance=${evalState.availableCoins} minor=${evalState.isMinor} optedOut=${evalState.optedOut} openTickets=${evalState.openTicketsCount}`,
      );
    } else {
      decisionTrace.push(
        `scenario=${input.scenario} balance=${evalState.availableCoins} minor=${evalState.isMinor} optedOut=${evalState.optedOut} openTickets=${evalState.openTicketsCount}`,
      );
    }

    const matched: { id: string; name: string; priority: number }[] = [];
    const suppressed: { id: string; name: string; reason: string }[] = [];
    const now = Date.now();
    for (const c of petCfg.campaigns ?? []) {
      if (!petCfg.enabled) {
        suppressed.push({ id: c.id, name: c.name, reason: 'pet_disabled' });
      } else if (!c.enabled || c.status !== 'ACTIVE') {
        suppressed.push({ id: c.id, name: c.name, reason: `status_${c.status.toLowerCase()}` });
      } else if (!petCfg.promotionsEnabled) {
        suppressed.push({ id: c.id, name: c.name, reason: 'promotion_kill_switch' });
      } else if (evalState.optedOut) {
        suppressed.push({ id: c.id, name: c.name, reason: 'user_opt_out' });
      } else if (evalState.openTicketsCount > 0) {
        suppressed.push({ id: c.id, name: c.name, reason: 'support_pending' });
      } else if (evalState.testsCompleted === 0) {
        suppressed.push({ id: c.id, name: c.name, reason: 'beginner_journey' });
      } else if (evalState.isMinor && c.actionId === 'SHOW_TOPUP_OPTIONS') {
        suppressed.push({ id: c.id, name: c.name, reason: 'minor_restricted' });
      } else if (c.minBalanceCoins !== null && evalState.availableCoins < c.minBalanceCoins) {
        suppressed.push({ id: c.id, name: c.name, reason: 'below_min_balance' });
      } else if (c.maxBalanceCoins !== null && evalState.availableCoins > c.maxBalanceCoins) {
        suppressed.push({ id: c.id, name: c.name, reason: 'above_max_balance' });
      } else if (c.startsAt && new Date(c.startsAt).getTime() > now) {
        suppressed.push({ id: c.id, name: c.name, reason: 'not_started' });
      } else if (c.endsAt && new Date(c.endsAt).getTime() <= now) {
        suppressed.push({ id: c.id, name: c.name, reason: 'expired' });
      } else if (c.targetSegments.length > 0 && !c.targetSegments.some((seg) => segments.includes(seg))) {
        suppressed.push({ id: c.id, name: c.name, reason: 'segment_mismatch' });
      } else if (c.routes.length > 0 && !c.routes.some((r) => r === '*' || petRouteMatches(r, input.route))) {
        suppressed.push({ id: c.id, name: c.name, reason: 'route_mismatch' });
      } else {
        matched.push({ id: c.id, name: c.name, priority: c.priority });
      }
    }

    const matchingTutorials = petCfg.enabled
      ? petCfg.tutorials
          .filter((t) => t.enabled && petRouteMatches(t.route, input.route))
          .map((t) => ({ id: t.id, trigger: t.trigger, completion: t.completion, anchor: t.anchor }))
      : [];

    const finalDecision: 'ACT' | 'SILENCE' = petCfg.enabled && matched.length > 0 ? 'ACT' : 'SILENCE';
    decisionTrace.push(`segments=[${segments.join(', ')}]`);
    decisionTrace.push(`matched=${matched.length} suppressed=${suppressed.length} tutorials=${matchingTutorials.length} -> ${finalDecision}`);

    return {
      route: input.route,
      scenario: input.scenario,
      promotionsEnabled: petCfg.promotionsEnabled,
      segments,
      matchedCampaigns: matched.sort((a, b) => b.priority - a.priority),
      suppressedCampaigns: suppressed,
      matchingTutorials,
      finalDecision,
      decisionTrace,
    };
  }

  async getCollectiveModel() {
    const existing = await this.prisma.collectiveLearningModel?.findFirst?.({
      where: { status: 'active' },
      orderBy: { version: 'desc' },
    });
    if (existing) return formatCollectiveModel(existing);
    return this.retrainCollectiveModel();
  }

  async retrainCollectiveModel(reason = 'manual', actorId?: string) {
    const now = new Date();
    const since = new Date(now.getTime() - 30 * 86_400_000);
    await this.syncRecentAttributions(since);

    // 2. Collect up to 500 recently active users across telemetry, sessions, deliveries, attempts & orders
    const [telUsers, sessUsers, delivUsers, attUsers, ordUsers] = await Promise.all([
      this.prisma.userTelemetryEvent?.findMany?.({
        where: { userId: { not: null }, createdAt: { gte: since } },
        distinct: ['userId'],
        select: { userId: true },
        take: 250,
      }) ?? Promise.resolve([]),
      this.prisma.visitorSession?.findMany?.({
        where: { userId: { not: null }, lastSeenAt: { gte: since } },
        distinct: ['userId'],
        select: { userId: true },
        take: 250,
      }) ?? Promise.resolve([]),
      this.prisma.petDelivery?.findMany?.({
        where: { shownAt: { gte: since } },
        distinct: ['userId'],
        select: { userId: true },
        take: 250,
      }) ?? Promise.resolve([]),
      this.prisma.attempt?.findMany?.({
        where: { createdAt: { gte: since } },
        distinct: ['userId'],
        select: { userId: true },
        take: 250,
      }) ?? Promise.resolve([]),
      this.prisma.order?.findMany?.({
        where: { createdAt: { gte: since } },
        distinct: ['userId'],
        select: { userId: true },
        take: 250,
      }) ?? Promise.resolve([]),
    ]);

    const activeUserSet = new Set<string>();
    for (const rows of [telUsers, sessUsers, delivUsers, attUsers, ordUsers] as { userId?: string | null }[][]) {
      for (const r of rows) {
        if (r?.userId) activeUserSet.add(r.userId);
      }
    }
    const activeUserIds = [...activeUserSet].slice(0, 500);

    let usersProfiled = 0;
    if (
      activeUserIds.length > 0 &&
      typeof this.prisma.userPsychologyProfile?.upsert === 'function' &&
      typeof this.prisma.user?.findUnique === 'function'
    ) {
      const optedOutRows =
        (await (this.prisma.petPreference?.findMany?.({
          where: { userId: { in: activeUserIds }, personalizationConsent: false },
          select: { userId: true },
        }) ?? Promise.resolve([]))) as { userId: string }[];
      const optedOutSet = new Set(optedOutRows.map((r) => r.userId));
      const eligibleUsers = activeUserIds.filter((uid) => !optedOutSet.has(uid));

      for (let i = 0; i < eligibleUsers.length; i += 10) {
        const batch = eligibleUsers.slice(i, i + 10);
        const results = await Promise.all(batch.map((uid) => this.hydrateUserPsychology(uid).catch(() => null)));
        usersProfiled += results.filter(Boolean).length;
      }
    }

    // 3. Read deliveries, attributions, telemetry, dwell stats, element stats, and domain conversions
    const [
      rawEvents,
      deliveries,
      attributions,
      profiles,
      latestModel,
      routeStats,
      elementStats,
      telemetryEvents,
      orders,
      duelRooms,
      duels,
      registrations,
      attempts,
      commissions,
      payCfg,
      rawPetCfg,
    ] = await Promise.all([
      this.prisma.petEvent?.findMany?.({
        where: { createdAt: { gte: since } },
        select: { userId: true, event: true, route: true, experiment: true, campaignId: true, variantId: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 25_000,
      }) ?? Promise.resolve([]),
      this.prisma.petDelivery?.findMany?.({
        where: { shownAt: { gte: since } },
        orderBy: { shownAt: 'desc' },
        take: 25_000,
      }) ?? Promise.resolve([]),
      this.prisma.petAttribution?.findMany?.({
        where: { attributedAt: { gte: since } },
      }) ?? Promise.resolve([]),
      this.prisma.userPsychologyProfile?.findMany?.({
        select: { userId: true, segment: true },
        take: 25_000,
      }) ?? Promise.resolve([]),
      this.prisma.collectiveLearningModel?.findFirst?.({
        orderBy: { version: 'desc' },
        select: { version: true },
      }) ?? Promise.resolve(null),
      this.prisma.userRouteStat?.findMany?.({
        where: { lastVisitedAt: { gte: since } },
        select: { userId: true, route: true, visitCount: true, totalActiveMs: true, clickCount: true },
        take: 25_000,
      }) ?? Promise.resolve([]),
      this.prisma.userElementStat?.findMany?.({
        where: { lastClickedAt: { gte: since } },
        select: { userId: true, route: true, elementId: true, elementTag: true, label: true, clickCount: true, lastClickedAt: true },
        take: 25_000,
      }) ?? Promise.resolve([]),
      this.prisma.userTelemetryEvent?.findMany?.({
        where: { createdAt: { gte: since } },
        select: { userId: true, eventType: true, route: true, elementId: true, elementTag: true, elementText: true, durationMs: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 25_000,
      }) ?? Promise.resolve([]),
      this.prisma.order?.findMany?.({
        where: { status: { in: ['PAID', 'REFUNDED', 'REFUND_PENDING'] }, createdAt: { gte: since } },
        select: {
          id: true,
          userId: true,
          kind: true,
          status: true,
          provider: true,
          amountPaise: true,
          paidAt: true,
          createdAt: true,
          refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } },
        },
        take: 25_000,
      }) ?? Promise.resolve([]),
      this.prisma.duelRoom?.findMany?.({
        where: { status: { in: ['WAITING', 'MATCHED', 'ACTIVE', 'FINISHED'] }, updatedAt: { gte: since } },
        select: { id: true, playerAId: true, playerBId: true, entryCoins: true, matchedAt: true, updatedAt: true },
        take: 15_000,
      }) ?? Promise.resolve([]),
      this.prisma.duel?.findMany?.({
        where: { createdAt: { gte: since } },
        select: { id: true, playerAId: true, playerBId: true, createdAt: true },
        take: 15_000,
      }) ?? Promise.resolve([]),
      this.prisma.registration?.findMany?.({
        where: { status: 'CONFIRMED', createdAt: { gte: since } },
        select: { id: true, userId: true, createdAt: true },
        take: 15_000,
      }) ?? Promise.resolve([]),
      this.prisma.attempt?.findMany?.({
        where: { status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] }, submittedAt: { gte: since } },
        select: { id: true, userId: true, submittedAt: true, startedAt: true },
        take: 20_000,
      }) ?? Promise.resolve([]),
      this.prisma.referralCommission?.findMany?.({
        where: { createdAt: { gte: since } },
        select: { id: true, userId: true, coinsAwarded: true, createdAt: true },
        take: 15_000,
      }) ?? Promise.resolve([]),
      Promise.resolve(this.config?.get?.('payments.policy')).catch(() => null),
      Promise.resolve(this.config?.get?.('pet.published')).catch(() => null),
    ]);

    const userSegment = new Map<string, string>(
      (profiles as { userId: string; segment: string }[]).map((p) => [p.userId, p.segment || 'general']),
    );
    const typedEvents = [...(rawEvents as {
      userId: string;
      event: string;
      route: string;
      experiment: string;
      campaignId?: string | null;
      variantId?: string | null;
      meta: Record<string, unknown> | null;
      createdAt: Date;
    }[])].reverse();

    const gatewayFeePercent = (payCfg as { gatewayFeePercent?: number } | null)?.gatewayFeePercent ?? 2;
    const petCfg = resolvePetConfig(rawPetCfg);
    const previousVersion = latestModel?.version ?? 0;

    const artifacts = trainCollectiveArtifacts({
      now,
      previousVersion,
      usersProfiled,
      reason,
      actorId: actorId ?? null,
      userSegment,
      deliveries: deliveries as Parameters<typeof trainCollectiveArtifacts>[0]['deliveries'],
      attributions: attributions as Parameters<typeof trainCollectiveArtifacts>[0]['attributions'],
      petEvents: typedEvents,
      routeStats: routeStats as Parameters<typeof trainCollectiveArtifacts>[0]['routeStats'],
      elementStats: elementStats as Parameters<typeof trainCollectiveArtifacts>[0]['elementStats'],
      telemetryEvents: telemetryEvents as Parameters<typeof trainCollectiveArtifacts>[0]['telemetryEvents'],
      orders: orders as Parameters<typeof trainCollectiveArtifacts>[0]['orders'],
      duelRooms: duelRooms as Parameters<typeof trainCollectiveArtifacts>[0]['duelRooms'],
      duels: duels as Parameters<typeof trainCollectiveArtifacts>[0]['duels'],
      registrations: registrations as Parameters<typeof trainCollectiveArtifacts>[0]['registrations'],
      attempts: attempts as Parameters<typeof trainCollectiveArtifacts>[0]['attempts'],
      commissions: commissions as Parameters<typeof trainCollectiveArtifacts>[0]['commissions'],
      gatewayFeePercent,
    });

    const trainingMeta = {
      optimalTiming: artifacts.optimalTiming,
      trainingSummary: artifacts.trainingSummary,
    };
    const persistedSegmentStats = {
      ...artifacts.segmentStats,
      __trainingMeta: trainingMeta,
    };

    const nextVersion = previousVersion + 1;
    const payload = {
      version: nextVersion,
      status: 'active',
      sampleCount: artifacts.sampleCount,
      explorationRate: petCfg.collectiveLearning?.explorationRate ?? 0.1,
      arms: artifacts.arms as unknown as Prisma.InputJsonValue,
      segmentStats: persistedSegmentStats as unknown as Prisma.InputJsonValue,
      trainedAt: now,
    };

    if (!this.prisma.collectiveLearningModel?.create) {
      return formatCollectiveModel(payload, trainingMeta);
    }

    try {
      const saved = this.prisma.$transaction
        ? await this.prisma.$transaction(async (tx) => {
            await tx.collectiveLearningModel.updateMany({ where: { status: 'active' }, data: { status: 'archived' } });
            return tx.collectiveLearningModel.create({ data: payload });
          })
        : await this.prisma.collectiveLearningModel.create({ data: payload });
      return formatCollectiveModel(saved, trainingMeta);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const winner = await this.prisma.collectiveLearningModel.findFirst({
          where: { status: 'active' },
          orderBy: { version: 'desc' },
        });
        if (winner) return formatCollectiveModel(winner, trainingMeta);
      }
      throw e;
    }
  }

  /**
   * Records safe student interaction telemetry only (impression, click, dismiss).
   * Respects telemetryConsent and NEVER trusts client reward/revenue/conversion/psychology payloads.
   */
  async recordAnalyticsBatch(userId: string, input: AnalyticsBatchInput) {
    const pref = await this.prisma.petPreference?.findUnique?.({
      where: { userId },
      select: { telemetryConsent: true },
    });
    if (pref?.telemetryConsent === false) {
      return { ok: true, inserted: 0, banditUpdated: 0, skipped: 'telemetry_opt_out' as const };
    }

    const rows: {
      userId: string;
      event: string;
      tutorialId: string | null;
      route: string;
      experiment: string;
      sessionId: string | null;
      campaignId: string | null;
      variantId: string | null;
      deliveryId: string | null;
      meta: Prisma.InputJsonValue;
      createdAt: Date;
    }[] = [];

    for (const ev of input.events) {
      const eventName = normalizeBatchEventName(ev);
      if (!SAFE_INTERACTION_BATCH_EVENTS.has(eventName)) continue;

      const route = ev.route ?? ev.context?.route ?? '/';
      const experiment = ev.experiment ?? ev.context?.experimentId ?? 'companion-v1';
      const action = ev.actionId ?? ev.templateId ?? ev.campaignId ?? ev.context?.triggerId ?? eventName;
      const variantId = ev.variantId ?? ev.variant ?? ev.context?.variantId ?? null;
      const campaignId = ev.campaignId ?? (typeof ev.meta?.campaignId === 'string' ? ev.meta.campaignId : null);
      const deliveryId = ev.deliveryId ?? (typeof ev.meta?.deliveryId === 'string' ? ev.meta.deliveryId : null);
      const sessionId = ev.sessionId ?? input.sessionId ?? null;

      // Strip any untrusted financial/reward/psychology claims from meta
      const rawMeta = ev.meta && typeof ev.meta === 'object' ? { ...ev.meta } : {};
      delete rawMeta.reward;
      delete rawMeta.revenuePaise;
      delete rawMeta.revenue;
      delete rawMeta.conversion;
      delete rawMeta.userPsychology;
      delete rawMeta.outcome;

      const mergedMeta: Record<string, unknown> = {
        ...rawMeta,
        ...(ev.eventType && { eventType: ev.eventType }),
        ...(ev.category && { category: ev.category }),
        ...(action && { actionId: action }),
        ...(ev.templateId && { templateId: ev.templateId }),
        ...(campaignId && { campaignId }),
        ...(variantId && { variantId }),
      };

      rows.push({
        userId,
        event: eventName,
        tutorialId: ev.tutorialId ?? null,
        route,
        experiment,
        sessionId,
        campaignId,
        variantId,
        deliveryId,
        meta: mergedMeta as Prisma.InputJsonValue,
        createdAt: parseEventTimestamp(ev.timestamp),
      });
    }

    if (rows.length > 0) {
      if (this.prisma.petEvent?.createMany) {
        await this.prisma.petEvent.createMany({ data: rows });
      } else if (this.prisma.petEvent?.create) {
        await Promise.all(rows.map((data) => this.prisma.petEvent.create({ data })));
      }
    }

    return {
      ok: true,
      inserted: rows.length,
      banditUpdated: 0,
    };
  }

  async getPsychology(userId: string) {
    const existing = await this.prisma.userPsychologyProfile?.findUnique?.({ where: { userId } });
    if (existing) return serializePsychology(existing);
    const hydrated = await this.hydrateUserPsychology(userId);
    if (hydrated) return hydrated;
    return serializePsychology({
      userId,
      openness: 0.5,
      conscientiousness: 0.5,
      extraversion: 0.5,
      agreeableness: 0.5,
      neuroticism: 0.3,
      competitiveness: 0.5,
      lossAversion: 0.5,
      instantGratification: 0.5,
      segment: 'general',
      persona: 'explorer',
      confidence: 0,
      sampleCount: 0,
      features: null,
      updatedAt: new Date(),
    });
  }

  /**
   * Computes empirical Big-Five + behavioral traits from server telemetry & domain activity tables,
   * upserts UserPsychologyProfile, and updates PetState.topicInterests / abandonedFlows when consented.
   */
  async hydrateUserPsychology(userId: string, options?: { readOnly?: boolean }) {
    const pref = await (this.prisma.petPreference?.findUnique?.({
      where: { userId },
      select: { personalizationConsent: true },
    }) ?? Promise.resolve(null));
    if (pref?.personalizationConsent === false) {
      return null;
    }

    const now = new Date();
    const since30d = new Date(now.getTime() - 30 * 86_400_000);
    const [
      user,
      userExams,
      routeStats,
      elementStats,
      telemetryEvents,
      attempts,
      attemptAnswers,
      orders,
      duels,
      duelRooms,
      registrations,
      referralCount,
      referralCommissions,
      seriesViews,
      deliveries,
      petEvents,
      petStateRow,
      practiceAnswersPsych,
    ] = await Promise.all([
      this.prisma.user?.findUnique?.({
        where: { id: userId },
        select: {
          xp: true,
          streakDays: true,
          duelRating: true,
          duelWins: true,
          duelLosses: true,
          duelDraws: true,
          duelStreak: true,
          totalActiveMs: true,
          createdAt: true,
          lastActiveOn: true,
        },
      }) ?? Promise.resolve(null),
      this.prisma.userExam?.findMany?.({
        where: { userId },
        include: { exam: { select: { id: true, slug: true, nameEn: true } } },
      }) ?? Promise.resolve([]),
      this.prisma.userRouteStat?.findMany?.({
        where: { userId },
        orderBy: { totalActiveMs: 'desc' },
        take: 100,
      }) ?? Promise.resolve([]),
      this.prisma.userElementStat?.findMany?.({
        where: { userId },
        orderBy: { clickCount: 'desc' },
        take: 100,
      }) ?? Promise.resolve([]),
      this.prisma.userTelemetryEvent?.findMany?.({
        where: { userId, createdAt: { gte: since30d } },
        select: { eventType: true, route: true, elementId: true, durationMs: true, scrollDepth: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }) ?? Promise.resolve([]),
      this.prisma.attempt?.findMany?.({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          status: true,
          score: true,
          maxScore: true,
          correctCount: true,
          wrongCount: true,
          skippedCount: true,
          accuracy: true,
          timeTakenSec: true,
          startedAt: true,
          submittedAt: true,
          deadlineAt: true,
          test: { select: { examId: true, exam: { select: { slug: true } } } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.attemptAnswer?.findMany?.({
        where: { attempt: { userId } },
        select: {
          questionId: true,
          isCorrect: true,
          timeSpentSec: true,
          changeCount: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 300,
      }) ?? Promise.resolve([]),
      this.prisma.order?.findMany?.({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, kind: true, refId: true, status: true, provider: true, amountPaise: true, createdAt: true, paidAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.duel?.findMany?.({
        where: { OR: [{ playerAId: userId }, { playerBId: userId }] },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, mode: true, status: true, winner: true, playerAId: true, playerBId: true, createdAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.duelRoom?.findMany?.({
        where: { OR: [{ playerAId: userId }, { playerBId: userId }] },
        orderBy: { updatedAt: 'desc' },
        take: 50,
        select: { id: true, status: true, entryCoins: true, updatedAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.registration?.findMany?.({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, status: true, createdAt: true, tournament: { select: { slug: true, entryMode: true } } },
      }) ?? Promise.resolve([]),
      this.prisma.user?.count?.({ where: { referredById: userId } }) ?? Promise.resolve(0),
      this.prisma.referralCommission?.findMany?.({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, coinsAwarded: true, createdAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.seriesView?.findMany?.({
        where: { userId },
        orderBy: { viewedAt: 'desc' },
        take: 30,
        select: { seriesId: true, viewedAt: true, series: { select: { slug: true, exam: { select: { slug: true } } } } },
      }) ?? Promise.resolve([]),
      this.prisma.petDelivery?.findMany?.({
        where: { userId, shownAt: { gte: since30d } },
        orderBy: { shownAt: 'desc' },
        take: 100,
        select: { id: true, sourceId: true, actionId: true, route: true, shownAt: true, clickedAt: true, dismissedAt: true, ignoredAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.petEvent?.findMany?.({
        where: { userId },
        select: { event: true, route: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }) ?? Promise.resolve([]),
      this.prisma.petState?.findUnique?.({
        where: { userId },
        select: { topicInterests: true, abandonedFlows: true },
      }) ?? Promise.resolve(null),
      this.prisma.practiceAnswer?.findMany?.({
        where: { userId, skipped: false },
        select: { questionId: true, isCorrect: true, timeSpentSec: true },
        orderBy: { answeredAt: 'desc' },
        take: 200,
      }) ?? Promise.resolve([]),
    ]);

    const typedPracticePsych = (practiceAnswersPsych ?? []).map((a) => ({
      questionId: a.questionId,
      isCorrect: a.isCorrect,
      timeSpentSec: a.timeSpentSec,
      changeCount: 0,
    }));
    const typedAnsList = [...(attemptAnswers ?? []), ...typedPracticePsych] as {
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
    const qIdsForPsych = [...new Set(typedAnsList.filter((a) => !a.question).map((a) => a.questionId))];
    let enrichedAnswers = typedAnsList;
    if (qIdsForPsych.length > 0 && typeof this.prisma.question?.findMany === 'function') {
      const qMeta = await this.prisma.question.findMany({
        where: { id: { in: qIdsForPsych } },
        select: {
          id: true,
          subject: { select: { slug: true, nameEn: true } },
          topic: { select: { slug: true, nameEn: true } },
          exam: { select: { slug: true } },
        },
      });
      const qMetaMap = new Map(qMeta.map((q) => [q.id, q]));
      enrichedAnswers = typedAnsList.map((a) => ({
        ...a,
        question: a.question ?? qMetaMap.get(a.questionId) ?? null,
      }));
    }

    const empirical = computeEmpiricalPsychology({
      now,
      user: user as Parameters<typeof computeEmpiricalPsychology>[0]['user'],
      userExams: userExams as Parameters<typeof computeEmpiricalPsychology>[0]['userExams'],
      routeStats: routeStats as Parameters<typeof computeEmpiricalPsychology>[0]['routeStats'],
      elementStats: elementStats as Parameters<typeof computeEmpiricalPsychology>[0]['elementStats'],
      telemetryEvents: telemetryEvents as Parameters<typeof computeEmpiricalPsychology>[0]['telemetryEvents'],
      attempts: attempts as Parameters<typeof computeEmpiricalPsychology>[0]['attempts'],
      attemptAnswers: enrichedAnswers as Parameters<typeof computeEmpiricalPsychology>[0]['attemptAnswers'],
      orders: orders as Parameters<typeof computeEmpiricalPsychology>[0]['orders'],
      duels: duels as Parameters<typeof computeEmpiricalPsychology>[0]['duels'],
      duelRooms: duelRooms as Parameters<typeof computeEmpiricalPsychology>[0]['duelRooms'],
      registrations: registrations as Parameters<typeof computeEmpiricalPsychology>[0]['registrations'],
      referralCount: Number(referralCount ?? 0),
      referralCommissions: referralCommissions as Parameters<typeof computeEmpiricalPsychology>[0]['referralCommissions'],
      seriesViews: seriesViews as Parameters<typeof computeEmpiricalPsychology>[0]['seriesViews'],
      deliveries: deliveries as Parameters<typeof computeEmpiricalPsychology>[0]['deliveries'],
      petEvents: petEvents as Parameters<typeof computeEmpiricalPsychology>[0]['petEvents'],
      existingState: petStateRow,
    });

    const data = {
      ...empirical.traits,
      segment: empirical.segment,
      persona: empirical.persona,
      confidence: empirical.confidence,
      sampleCount: empirical.sampleCount,
      features: empirical.features as Prisma.InputJsonValue,
    };

    const saved =
      !options?.readOnly && this.prisma.userPsychologyProfile?.upsert
        ? await this.prisma.userPsychologyProfile.upsert({
            where: { userId },
            create: { userId, ...data },
            update: data,
          })
        : { userId, ...data, updatedAt: now };

    if (!options?.readOnly && this.prisma.petState?.upsert) {
      await this.prisma.petState
        .upsert({
          where: { userId },
          create: {
            userId,
            sessionsCount: 1,
            topicInterests: empirical.topicInterests as Prisma.InputJsonValue,
            abandonedFlows: empirical.abandonedFlows as Prisma.InputJsonValue,
          },
          update: {
            topicInterests: empirical.topicInterests as Prisma.InputJsonValue,
            abandonedFlows: empirical.abandonedFlows as Prisma.InputJsonValue,
          },
        })
        .catch(() => undefined);
    }

    return serializePsychology(saved);
  }

  async updatePsychology(userId: string, input: PsychologyPatchInput) {
    const existing = await this.prisma.userPsychologyProfile?.findUnique?.({ where: { userId } });
    const base: Record<TraitKey, number> = {
      openness: existing?.openness ?? 0.5,
      conscientiousness: existing?.conscientiousness ?? 0.5,
      extraversion: existing?.extraversion ?? 0.5,
      agreeableness: existing?.agreeableness ?? 0.5,
      neuroticism: existing?.neuroticism ?? 0.3,
      competitiveness: existing?.competitiveness ?? 0.5,
      lossAversion: existing?.lossAversion ?? 0.5,
      instantGratification: existing?.instantGratification ?? 0.5,
    };

    const mergedTraits = { ...base };
    for (const key of TRAIT_KEYS) {
      const val = input[key] ?? input.traits?.[key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        mergedTraits[key] = clampUnit(val);
      }
    }

    const segment = input.segment ?? input.segments?.[0] ?? existing?.segment ?? 'general';
    const persona = input.persona ?? inferPersonaFromTraits(mergedTraits);
    const confidence =
      input.confidence !== undefined
        ? clampUnit(input.confidence)
        : clampUnit(Math.max(existing?.confidence ?? 0.25, 0.35));
    const sampleCount = input.sampleCount ?? (existing?.sampleCount ?? 0) + 1;
    const prevFeatures =
      existing?.features && typeof existing.features === 'object' && !Array.isArray(existing.features)
        ? (existing.features as Record<string, unknown>)
        : {};
    const mergedFeatures: Record<string, unknown> = {
      ...prevFeatures,
      ...(input.features ?? {}),
      ...(input.segments && { segments: input.segments }),
      ...(input.revenuePropensity && { revenuePropensity: input.revenuePropensity }),
      ...(input.currentState && { currentState: input.currentState }),
    };

    const data = {
      ...mergedTraits,
      segment,
      persona,
      confidence,
      sampleCount,
      features: mergedFeatures as Prisma.InputJsonValue,
    };

    const saved = this.prisma.userPsychologyProfile?.upsert
      ? await this.prisma.userPsychologyProfile.upsert({
          where: { userId },
          create: { userId, ...data },
          update: data,
        })
      : { userId, ...data, updatedAt: new Date() };

    return serializePsychology(saved);
  }

  async getPsychologySummary() {
    const [profilesRaw, latestModel] = await Promise.all([
      this.prisma.userPsychologyProfile?.findMany?.({ take: 5000 }) ?? Promise.resolve([]),
      this.prisma.collectiveLearningModel?.findFirst?.({
        where: { status: 'active' },
        orderBy: { version: 'desc' },
        select: { trainedAt: true },
      }) ?? Promise.resolve(null),
    ]);

    const profiles = profilesRaw as {
      openness: number;
      conscientiousness: number;
      extraversion: number;
      agreeableness: number;
      neuroticism: number;
      competitiveness: number;
      lossAversion: number;
      instantGratification: number;
      segment: string;
      persona: string;
      confidence: number;
      sampleCount?: number;
    }[];

    const segmentCounts: Record<string, number> = {};
    const personaCounts: Record<string, number> = {};
    const traitSums = zeroTraits();
    const highCounts = zeroTraits();
    let hydratedUsers = 0;

    for (const p of profiles) {
      const seg = p.segment || 'general';
      const per = p.persona || 'explorer';
      segmentCounts[seg] = (segmentCounts[seg] ?? 0) + 1;
      personaCounts[per] = (personaCounts[per] ?? 0) + 1;
      if (p.sampleCount === undefined || p.sampleCount > 0) {
        hydratedUsers += 1;
      }
      for (const k of TRAIT_KEYS) {
        const val = Number(p[k] ?? 0);
        traitSums[k] += val;
        if (val >= 0.65) highCounts[k] += 1;
      }
    }

    const totalProfiles = profiles.length;
    const averageTraits = Object.fromEntries(
      TRAIT_KEYS.map((k) => [k, totalProfiles > 0 ? Math.round((traitSums[k] / totalProfiles) * 1000) / 1000 : 0]),
    ) as Record<TraitKey, number>;

    const topHighPropensityTraits = TRAIT_KEYS.map((trait) => ({
      trait,
      avgScore: averageTraits[trait],
      highScoreCount: highCounts[trait],
      highScorePct: totalProfiles > 0 ? Math.round((highCounts[trait] / totalProfiles) * 1000) / 10 : 0,
    })).sort((a, b) => b.highScoreCount - a.highScoreCount || b.avgScore - a.avgScore);

    return {
      totalProfiles,
      hydratedUsers,
      segmentCounts,
      personaCounts,
      segments: Object.entries(segmentCounts)
        .map(([segment, count]) => ({ segment, count }))
        .sort((a, b) => b.count - a.count),
      personas: Object.entries(personaCounts)
        .map(([persona, count]) => ({ persona, count }))
        .sort((a, b) => b.count - a.count),
      averageTraits,
      traitMeans: averageTraits,
      lastTrainedAt: latestModel?.trainedAt ? new Date(latestModel.trainedAt).toISOString() : null,
      topHighPropensityTraits,
    };
  }
}
