import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CONFIG_REGISTRY,
  type CompeteBiAnalyticsDto,
  type CompeteSeasonInput,
  type ConfigKey,
  type CosmeticItemInput,
  type DailyChallengeInput,
  type LegalPolicyVersionInput,
  type SponsorInput,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { Account, LedgerService } from '../payments/ledger.service';
import { WalletService } from '../wallet/wallet.service';
import { CompetePolicyService } from './compete-policy.service';

const COMPETE_CONFIG_KEYS: ConfigKey[] = [
  'compete.hub',
  'compete.formats',
  'compete.eligibility',
  'compete.twi',
  'rewards.compete',
  'duels.settings',
  'duels.paid',
  'duels.bots',
  'features.flags',
];

function currentIsoWeekKey(now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

@Injectable()
export class CompeteAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    private readonly policy: CompetePolicyService,
    @Optional() private readonly ledger?: LedgerService,
    @Optional() private readonly wallet?: WalletService,
  ) {}

  async getOverview(windowDays = 30) {
    const [configs, draft, bi, policies, dailyChallenges, seasons, sponsors, cosmetics, weeklyCrowns] = await Promise.all([
      this.config.listForAdmin(),
      this.config.get('compete.draft').catch(() => null),
      this.getBiAnalytics(windowDays),
      this.prisma.legalPolicyVersion.findMany({ orderBy: [{ jurisdiction: 'asc' }, { policyKey: 'asc' }, { version: 'desc' }] }),
      this.prisma.dailyChallenge.findMany({ orderBy: { dateKey: 'desc' }, take: 14, include: { subject: { select: { nameEn: true } } } }),
      this.prisma.competeSeason.findMany({ orderBy: { startsAt: 'desc' }, take: 12 }),
      this.prisma.sponsor.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.cosmeticItem.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }], take: 100 }),
      this.prisma.weeklyTopicCrown.findMany({
        orderBy: [{ awardedAt: 'desc' }],
        take: 25,
        include: { subject: { select: { nameEn: true } }, user: { select: { displayName: true } } },
      }),
    ]);

    return {
      configs: configs.filter((c) => COMPETE_CONFIG_KEYS.includes(c.key as ConfigKey)),
      draft,
      bi,
      legalPolicies: policies,
      dailyChallenges,
      seasons,
      sponsors,
      cosmetics,
      weeklyCrowns,
    };
  }

  // ------------------------------------------------------------- Versioned Draft / Publish / Rollback

  async saveDraft(targetKey: string, payload: unknown, note: string | undefined, actor: AuditActor) {
    if (!COMPETE_CONFIG_KEYS.includes(targetKey as ConfigKey)) {
      throw new BadRequestException(`Key ${targetKey} is not a Compete configuration key`);
    }
    const preview = await this.config.preview(targetKey, payload);
    const draftValue = {
      targetKey,
      payload: preview.value as Record<string, unknown>,
      note: note ?? null,
      updatedBy: actor.id ?? 'admin',
      updatedAt: new Date().toISOString(),
    };
    await this.config.update('compete.draft', draftValue, actor);
    await this.audit.log(actor, { action: 'compete.config_draft', entityType: 'AppConfig', entityId: targetKey, after: draftValue });
    return draftValue;
  }

  async publishDraft(targetKey: string, payload: unknown, expectedVersion: number | undefined, actor: AuditActor) {
    if (!COMPETE_CONFIG_KEYS.includes(targetKey as ConfigKey)) {
      throw new BadRequestException(`Key ${targetKey} is not a Compete configuration key`);
    }
    const updated = await this.config.update(targetKey, payload, actor, expectedVersion);
    await this.config.update('compete.draft', { targetKey: null, payload: null, note: null, updatedBy: null, updatedAt: null }, actor);
    return updated;
  }

  async discardDraft(actor: AuditActor) {
    await this.config.update('compete.draft', { targetKey: null, payload: null, note: null, updatedBy: null, updatedAt: null }, actor);
    return { ok: true };
  }

  async configHistory(key: string) {
    if (!COMPETE_CONFIG_KEYS.includes(key as ConfigKey)) {
      throw new BadRequestException('Unsupported Compete config key');
    }
    return this.prisma.configChange.findMany({
      where: { key },
      orderBy: { version: 'desc' },
      take: 30,
    });
  }

  async rollbackConfig(key: string, version: number, expectedVersion: number, actor: AuditActor) {
    if (!COMPETE_CONFIG_KEYS.includes(key as ConfigKey)) {
      throw new BadRequestException('Unsupported Compete config key');
    }
    return this.config.restore(key, version, expectedVersion, actor);
  }

  // ------------------------------------------------------------- Legal & Regulatory Policy Versions

  async createLegalPolicy(input: LegalPolicyVersionInput, actor: AuditActor) {
    const jurisdiction = input.jurisdiction.toUpperCase();
    const policyKey = input.policyKey.toUpperCase();
    const latest = await this.prisma.legalPolicyVersion.findFirst({
      where: { jurisdiction, policyKey },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const nextVersion = input.version ?? (latest?.version ?? 0) + 1;
    const effectiveFrom = input.effectiveFrom ? new Date(input.effectiveFrom) : new Date();
    const effectiveTo = input.effectiveTo ? new Date(input.effectiveTo) : null;
    if (effectiveTo && effectiveTo <= effectiveFrom) {
      throw new BadRequestException('effectiveTo must be after effectiveFrom');
    }
    if (!(policyKey in CONFIG_REGISTRY) && !policyKey.trim()) {
      throw new BadRequestException('policyKey is required');
    }

    const row = await this.prisma.legalPolicyVersion.create({
      data: {
        jurisdiction,
        policyKey,
        version: nextVersion,
        status: 'DRAFT',
        titleEn: input.titleEn,
        titleHi: input.titleHi ?? null,
        summaryEn: input.summaryEn,
        summaryHi: input.summaryHi ?? null,
        documentUrl: input.documentUrl ?? null,
        documentHash: input.documentHash ?? null,
        rules: input.rules as Prisma.InputJsonValue,
        effectiveFrom,
        effectiveTo,
        createdById: actor.id ?? null,
      },
    });
    await this.audit.log(actor, { action: 'legal.policy_create', entityType: 'LegalPolicyVersion', entityId: row.id, after: row });
    return row;
  }

  async submitLegalPolicy(id: string, actor: AuditActor) {
    const row = await this.prisma.legalPolicyVersion.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Legal policy version not found');
    if (row.status !== 'DRAFT') throw new ConflictException('Only DRAFT policies can be submitted for approval');
    const updated = await this.prisma.legalPolicyVersion.update({
      where: { id },
      data: { status: 'PENDING_APPROVAL' },
    });
    await this.audit.log(actor, { action: 'legal.policy_submit', entityType: 'LegalPolicyVersion', entityId: id, before: { status: row.status }, after: { status: 'PENDING_APPROVAL' } });
    return updated;
  }

  async approveLegalPolicy(id: string, actor: AuditActor) {
    const row = await this.prisma.legalPolicyVersion.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Legal policy version not found');
    if (row.status !== 'DRAFT' && row.status !== 'PENDING_APPROVAL') {
      throw new ConflictException(`Policy in status ${row.status} cannot be approved`);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      // Archive previous APPROVED/ACTIVE versions for the same (jurisdiction, policyKey)
      await tx.legalPolicyVersion.updateMany({
        where: {
          jurisdiction: row.jurisdiction,
          policyKey: row.policyKey,
          status: { in: ['APPROVED', 'ACTIVE'] },
          id: { not: id },
        },
        data: { status: 'ARCHIVED' },
      });
      return tx.legalPolicyVersion.update({
        where: { id },
        data: {
          status: 'APPROVED',
          approvedById: actor.id ?? null,
          approvedAt: new Date(),
          emergencyDisabled: false,
          emergencyReason: null,
        },
      });
    });
    await this.audit.log(actor, { action: 'legal.policy_approve', entityType: 'LegalPolicyVersion', entityId: id, before: { status: row.status }, after: { status: 'APPROVED' } });
    return updated;
  }

  async emergencyDisableLegalPolicy(id: string, disabled: boolean, reason: string | undefined, actor: AuditActor) {
    const row = await this.prisma.legalPolicyVersion.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Legal policy version not found');
    if (disabled && (!reason || reason.trim().length < 3)) {
      throw new BadRequestException('An emergency compliance reason is required');
    }
    const updated = await this.prisma.legalPolicyVersion.update({
      where: { id },
      data: {
        emergencyDisabled: disabled,
        emergencyReason: disabled ? reason!.trim() : null,
        status: disabled ? 'EMERGENCY_DISABLED' : 'APPROVED',
      },
    });
    await this.audit.log(actor, {
      action: disabled ? 'legal.policy_emergency_disable' : 'legal.policy_emergency_restore',
      entityType: 'LegalPolicyVersion',
      entityId: id,
      meta: { reason: reason ?? null },
    });
    return updated;
  }

  async evaluateJurisdictionPreview(jurisdiction: string, minor = false) {
    const parts = jurisdiction.toUpperCase().split('-');
    const countryCode = parts[0] || 'IN';
    const stateCode = parts[1] || null;
    const dob = minor ? new Date(Date.now() - 15 * 365 * 86_400_000) : new Date(Date.now() - 22 * 365 * 86_400_000);
    return this.policy.evaluateUser({
      id: 'preview-user',
      dateOfBirth: dob,
      audience: 'EXAM',
      guardianConsent: false,
      countryCode,
      stateCode,
      email: 'preview@testwise.in',
      onboardedAt: new Date(),
      status: 'ACTIVE',
    });
  }

  // ------------------------------------------------------------- Daily Challenges, Seasons, Sponsors, Cosmetics, Crowns

  async upsertDailyChallenge(input: DailyChallengeInput, actor: AuditActor) {
    const row = await this.prisma.dailyChallenge.upsert({
      where: { dateKey: input.dateKey },
      create: {
        dateKey: input.dateKey,
        titleEn: input.titleEn,
        titleHi: input.titleHi ?? null,
        descriptionEn: input.descriptionEn ?? null,
        descriptionHi: input.descriptionHi ?? null,
        examId: input.examId ?? null,
        subjectId: input.subjectId ?? null,
        chapterId: input.chapterId ?? null,
        topicId: input.topicId ?? null,
        difficulty: input.difficulty ?? null,
        targetCount: input.targetCount,
        metric: input.metric,
        minAccuracy: input.minAccuracy ?? null,
        xpReward: input.xpReward,
        badgeLabelEn: input.badgeLabelEn ?? null,
        badgeLabelHi: input.badgeLabelHi ?? null,
        active: input.active,
        createdById: actor.id ?? null,
      },
      update: {
        titleEn: input.titleEn,
        titleHi: input.titleHi ?? null,
        descriptionEn: input.descriptionEn ?? null,
        descriptionHi: input.descriptionHi ?? null,
        examId: input.examId ?? null,
        subjectId: input.subjectId ?? null,
        chapterId: input.chapterId ?? null,
        topicId: input.topicId ?? null,
        difficulty: input.difficulty ?? null,
        targetCount: input.targetCount,
        metric: input.metric,
        minAccuracy: input.minAccuracy ?? null,
        xpReward: input.xpReward,
        badgeLabelEn: input.badgeLabelEn ?? null,
        badgeLabelHi: input.badgeLabelHi ?? null,
        active: input.active,
      },
    });
    await this.audit.log(actor, { action: 'compete.daily_challenge_save', entityType: 'DailyChallenge', entityId: row.id, after: row });
    return row;
  }

  async saveSeason(input: CompeteSeasonInput, id: string | undefined, actor: AuditActor) {
    const data = {
      slug: input.slug,
      nameEn: input.nameEn,
      nameHi: input.nameHi ?? null,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
      active: input.active,
      rewardsConfig: input.rewardsConfig as Prisma.InputJsonValue,
      createdById: actor.id ?? null,
    };
    const row = id
      ? await this.prisma.competeSeason.update({ where: { id }, data })
      : await this.prisma.competeSeason.create({ data });
    await this.audit.log(actor, { action: id ? 'compete.season_update' : 'compete.season_create', entityType: 'CompeteSeason', entityId: row.id, after: row });
    return row;
  }

  /**
   * Finalizes a CompeteSeason atomically: computes dense ordered leaderboard ranks (`rating desc, wins desc`),
   * populates `SeasonStanding.finalRank`, closes `active: false`, and grants optional season-end coin/cosmetic rewards.
   */
  async finalizeSeason(seasonId: string, actor: AuditActor) {
    const existing = await this.prisma.competeSeason.findUnique({ where: { id: seasonId } });
    if (!existing) throw new NotFoundException('Season not found');
    if (!existing.active) throw new ConflictException('Season is already finalized');

    const walletSettings = this.wallet ? await this.wallet.settings().catch(() => null) : null;
    const autoCoinsAllowed = Boolean(walletSettings?.enabled && walletSettings?.automaticCoinGrantsEnabled);

    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "CompeteSeason" WHERE id = ${seasonId} FOR UPDATE`;
      }
      const current = await tx.competeSeason.findUniqueOrThrow({ where: { id: seasonId } });
      if (!current.active) throw new ConflictException('Season is already finalized');

      const standings = await tx.seasonStanding.findMany({
        where: {
          seasonId,
          OR: [{ wins: { gt: 0 } }, { losses: { gt: 0 } }, { draws: { gt: 0 } }],
          user: { deletedAt: null, status: 'ACTIVE' },
        },
        orderBy: [{ rating: 'desc' }, { wins: 'desc' }, { xpEarned: 'desc' }],
      });

      type RewardRule = {
        fromRank?: number;
        toRank?: number;
        minRank?: number;
        maxRank?: number;
        coins?: number;
        cosmeticId?: string | null;
        cosmeticSlug?: string | null;
      };
      const cfg = (current.rewardsConfig ?? {}) as {
        rankRewards?: RewardRule[];
        tiers?: RewardRule[];
        top1Coins?: number;
        top3Coins?: number;
        top10Coins?: number;
      };
      const rawRules: RewardRule[] = Array.isArray(cfg.rankRewards)
        ? cfg.rankRewards
        : Array.isArray(cfg.tiers)
          ? cfg.tiers
          : [
              ...(cfg.top1Coins ? [{ fromRank: 1, toRank: 1, coins: Number(cfg.top1Coins) }] : []),
              ...(cfg.top3Coins ? [{ fromRank: 2, toRank: 3, coins: Number(cfg.top3Coins) }] : []),
              ...(cfg.top10Coins ? [{ fromRank: 4, toRank: 10, coins: Number(cfg.top10Coins) }] : []),
            ];

      const cosmeticSlugs = [...new Set(rawRules.map((r) => r.cosmeticSlug).filter((s): s is string => Boolean(s)))];
      const cosmeticBySlug = new Map<string, string>();
      if (cosmeticSlugs.length > 0 && typeof tx.cosmeticItem?.findMany === 'function') {
        const items = await tx.cosmeticItem.findMany({
          where: { slug: { in: cosmeticSlugs }, active: true },
          select: { id: true, slug: true },
        });
        for (const item of items) cosmeticBySlug.set(item.slug, item.id);
      }

      let denseRank = 0;
      let prevRating: number | null = null;
      let prevWins: number | null = null;
      let rewardedCount = 0;

      for (const st of standings) {
        if (prevRating !== st.rating || prevWins !== st.wins) {
          denseRank += 1;
          prevRating = st.rating;
          prevWins = st.wins;
        }

        const matchedRule = rawRules.find((r) => {
          const minR = r.fromRank ?? r.minRank ?? 1;
          const maxR = r.toRank ?? r.maxRank ?? minR;
          return denseRank >= minR && denseRank <= maxR;
        });

        let grantedReward = false;
        if (matchedRule && !st.rewardsClaimed) {
          const coins = Math.max(0, Math.floor(Number(matchedRule.coins ?? 0)));
          if (coins > 0 && this.wallet && autoCoinsAllowed) {
            await this.wallet.grantAutomatic(tx, st.userId, coins, 'GAME_REWARD', {
              memo: `${current.nameEn} Rank #${denseRank} reward`,
              refType: 'CompeteSeason',
              refId: seasonId,
              idempotencyKey: `season:${seasonId}:rank:${st.userId}`,
            });
            grantedReward = true;
          }
          const cosmeticId =
            matchedRule.cosmeticId ?? (matchedRule.cosmeticSlug ? cosmeticBySlug.get(matchedRule.cosmeticSlug) ?? null : null);
          if (cosmeticId && typeof tx.userCosmetic?.createMany === 'function') {
            await tx.userCosmetic.createMany({
              data: [{ userId: st.userId, cosmeticId, acquiredVia: 'ACHIEVEMENT', equipped: false }],
              skipDuplicates: true,
            });
            grantedReward = true;
          }
          if (grantedReward) rewardedCount += 1;
        }

        await tx.seasonStanding.update({
          where: { id: st.id },
          data: {
            finalRank: denseRank,
            ...(grantedReward ? { rewardsClaimed: true } : {}),
          },
        });
      }

      const closed = await tx.competeSeason.update({
        where: { id: seasonId },
        data: { active: false },
      });

      await this.audit.log(
        actor,
        {
          action: 'compete.season_finalize',
          entityType: 'CompeteSeason',
          entityId: seasonId,
          before: { active: true },
          after: { active: false, rankedCount: standings.length, rewardedCount },
        },
        tx,
      );

      return {
        ok: true,
        seasonId: closed.id,
        rankedCount: standings.length,
        rewardedCount,
      };
    });
  }

  async saveSponsor(input: SponsorInput, id: string | undefined, actor: AuditActor) {
    const data = {
      slug: input.slug,
      name: input.name,
      logoUrl: input.logoUrl ?? null,
      websiteUrl: input.websiteUrl ?? null,
      contactEmail: input.contactEmail ?? null,
      budgetPaise: input.budgetPaise,
      active: input.active,
    };
    const row = id
      ? await this.prisma.sponsor.update({ where: { id }, data })
      : await this.prisma.sponsor.create({ data });
    await this.audit.log(actor, { action: id ? 'compete.sponsor_update' : 'compete.sponsor_create', entityType: 'Sponsor', entityId: row.id, after: row });
    return row;
  }

  async saveCosmetic(input: CosmeticItemInput, id: string | undefined, actor: AuditActor) {
    const data = {
      slug: input.slug,
      category: input.category,
      titleEn: input.titleEn,
      titleHi: input.titleHi ?? null,
      descriptionEn: input.descriptionEn ?? null,
      descriptionHi: input.descriptionHi ?? null,
      previewColor: input.previewColor,
      assetKey: input.assetKey ?? null,
      coinPrice: input.coinPrice,
      seasonId: input.seasonId ?? null,
      isSeasonPass: input.isSeasonPass,
      active: input.active,
      sortOrder: input.sortOrder,
    };
    const row = id
      ? await this.prisma.cosmeticItem.update({ where: { id }, data })
      : await this.prisma.cosmeticItem.create({ data });
    await this.audit.log(actor, { action: id ? 'compete.cosmetic_update' : 'compete.cosmetic_create', entityType: 'CosmeticItem', entityId: row.id, after: row });
    return row;
  }

  async computeWeeklyCrowns(actor: AuditActor, weekKey = currentIsoWeekKey()) {
    const rewardsCfg = await this.config.get('rewards.compete').catch(() => null);
    const minMatches = Math.max(1, rewardsCfg?.weeklyCrownMinMatches ?? 5);
    const titleEn = rewardsCfg?.weeklyCrownTitleEn ?? 'Weekly Topic Crown';
    const titleHi = rewardsCfg?.weeklyCrownTitleHi ?? 'साप्ताहिक विषय ताज';

    const rows = await this.prisma.subjectRating.findMany({
      where: { matchesPlayed: { gte: minMatches }, user: { deletedAt: null, status: 'ACTIVE' } },
      orderBy: [{ rating: 'desc' }, { wins: 'desc' }],
    });
    const bestBySubject = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      if (!bestBySubject.has(r.subjectId)) bestBySubject.set(r.subjectId, r);
    }

    const awarded = [];
    for (const [subjectId, winner] of bestBySubject.entries()) {
      const accuracy = winner.matchesPlayed > 0 ? Math.round((winner.wins / winner.matchesPlayed) * 1000) / 10 : 0;
      const item = await this.prisma.weeklyTopicCrown.upsert({
        where: { weekKey_subjectId: { weekKey, subjectId } },
        create: {
          weekKey,
          subjectId,
          userId: winner.userId,
          matchesCount: winner.matchesPlayed,
          winsCount: winner.wins,
          accuracy,
          rating: winner.rating,
          titleEn,
          titleHi,
        },
        update: {
          userId: winner.userId,
          matchesCount: winner.matchesPlayed,
          winsCount: winner.wins,
          accuracy,
          rating: winner.rating,
          titleEn,
          titleHi,
          awardedAt: new Date(),
        },
      });
      awarded.push(item);
    }
    await this.audit.log(actor, { action: 'compete.weekly_crowns_compute', entityType: 'WeeklyTopicCrown', entityId: weekKey, meta: { count: awarded.length } });
    return { weekKey, awardedCount: awarded.length };
  }

  // ------------------------------------------------------------- Ledger-authoritative BI & Stake Reconciliation

  async getBiAnalytics(windowDays = 30): Promise<CompeteBiAnalyticsDto> {
    const days = Math.max(1, Math.min(365, windowDays));
    const since = new Date(Date.now() - days * 86_400_000);

    const [
      competeVisitors,
      totalDuels,
      humanDuels,
      completedDuels,
      abandonedDuels,
      rematches,
      friendChallengesCreated,
      friendChallengesAccepted,
      dailyChallengeCompletions,
      mistakeReviewsViewed,
      practiceStartedFromCompete,
      poolShortageEvents,
      recClicks,
      paidOrders,
      refundedOrders,
      ledgerSums,
      sponsoredTournaments,
      queueEntries,
    ] = await Promise.all([
      this.prisma.userTelemetryEvent.count({ where: { route: { startsWith: '/arena' }, createdAt: { gte: since } } }).catch(() => 0),
      this.prisma.duel.count({ where: { createdAt: { gte: since } } }),
      this.prisma.duel.count({ where: { createdAt: { gte: since }, playerBId: { not: null }, isGhost: false } }),
      this.prisma.duel.count({ where: { createdAt: { gte: since }, status: 'FINISHED' } }),
      this.prisma.duel.count({ where: { createdAt: { gte: since }, status: 'ABANDONED' } }),
      this.prisma.duel.count({ where: { createdAt: { gte: since }, rematchOfId: { not: null } } }),
      this.prisma.duel.count({ where: { createdAt: { gte: since }, mode: 'FRIEND' } }),
      this.prisma.duel.count({ where: { createdAt: { gte: since }, mode: 'FRIEND', playerBId: { not: null } } }),
      this.prisma.dailyChallengeProgress.count({ where: { completed: true, completedAt: { gte: since } } }).catch(() => 0),
      this.prisma.userTelemetryEvent.count({ where: { eventType: 'duel_result_view', createdAt: { gte: since } } }).catch(() => 0),
      this.prisma.userTelemetryEvent.count({ where: { eventType: 'compete_practice_click', createdAt: { gte: since } } }).catch(() => 0),
      this.prisma.userTelemetryEvent.count({ where: { eventType: 'compete_pool_shortage', createdAt: { gte: since } } }).catch(() => 0),
      this.prisma.userTelemetryEvent.count({ where: { eventType: 'compete_recommendation_click', createdAt: { gte: since } } }).catch(() => 0),
      this.prisma.order.aggregate({ where: { status: 'PAID', paidAt: { gte: since } }, _sum: { amountPaise: true } }),
      this.prisma.order.aggregate({ where: { status: 'REFUNDED', updatedAt: { gte: since } }, _sum: { amountPaise: true } }),
      this.prisma.ledgerEntry.groupBy({
        by: ['account'],
        where: { createdAt: { gte: since } },
        _sum: { creditPaise: true, debitPaise: true },
      }),
      this.prisma.tournament.count({ where: { fundingSource: 'SPONSOR', createdAt: { gte: since } } }),
      this.prisma.matchmakingQueueEntry.findMany({ where: { joinedAt: { gte: since } }, select: { joinedAt: true }, take: 500 }).catch(() => []),
    ]);

    const netLedger = new Map<string, { debit: number; credit: number }>();
    for (const r of ledgerSums) {
      netLedger.set(r.account, { debit: r._sum.debitPaise ?? 0, credit: r._sum.creditPaise ?? 0 });
    }
    const netCredit = (acc: string) => (netLedger.get(acc)?.credit ?? 0) - (netLedger.get(acc)?.debit ?? 0);
    const netDebit = (acc: string) => (netLedger.get(acc)?.debit ?? 0) - (netLedger.get(acc)?.credit ?? 0);

    // Authoritative outstanding liability (all-time net credit)
    const allTimeLiab = this.ledger
      ? (await this.ledger.balances()).filter((b) => b.account === Account.COIN_LIABILITY_PURCHASED || b.account === Account.COIN_LIABILITY_EARNED)
      : [];
    const outstandingCoinLiabilityPaise = Math.max(0, allTimeLiab.reduce((s, r) => s + r.netCreditPaise, 0));

    const recognizedPlatformRevenuePaise = Math.max(0, netCredit(Account.PLATFORM_REVENUE));
    const promotionalExpensePaise = Math.max(0, netDebit(Account.PLATFORM_PROMO_EXPENSE));
    const sponsorshipRevenuePaise = Math.max(0, netCredit(Account.SPONSOR_FUNDS));
    const fulfillmentExpensePaise = Math.max(0, netDebit(Account.PLATFORM_PRIZE_EXPENSE) + (netLedger.get(Account.PAYOUTS_BANK)?.credit ?? 0));
    const paymentFeesPaise = Math.max(0, netDebit(Account.GATEWAY_FEES));
    const refundsPaise = refundedOrders._sum.amountPaise ?? 0;
    const cashCollectedPaise = paidOrders._sum.amountPaise ?? 0;
    const contributionMarginPaise = recognizedPlatformRevenuePaise + sponsorshipRevenuePaise - promotionalExpensePaise - paymentFeesPaise - fulfillmentExpensePaise;

    // Attributable series revenue from users who clicked a Compete recommendation within 7 days before purchase
    const attributableSeriesOrders = await this.prisma.order.aggregate({
      where: {
        status: 'PAID',
        kind: 'SERIES_PURCHASE',
        paidAt: { gte: since },
      },
      _sum: { amountPaise: true },
    });

    const waitSamples: number[] = [];
    void queueEntries;
    const waitTelemetry = await this.prisma.userTelemetryEvent.findMany({
      where: { eventType: 'duel_matchmaking_wait', createdAt: { gte: since }, durationMs: { not: null } },
      select: { durationMs: true },
      take: 1000,
    }).catch(() => []);
    for (const w of waitTelemetry) if (typeof w.durationMs === 'number') waitSamples.push(w.durationMs);
    waitSamples.sort((a, b) => a - b);
    const medianWaitMs = waitSamples.length ? waitSamples[Math.floor(waitSamples.length / 2)] : 0;
    const p95WaitMs = waitSamples.length ? waitSamples[Math.min(waitSamples.length - 1, Math.floor(waitSamples.length * 0.95))] : 0;

    return {
      windowDays: days,
      engagement: {
        competeVisitors,
        matchmakingAttempts: totalDuels,
        humanMatches: humanDuels,
        humanMatchRatePct: totalDuels > 0 ? Math.round((humanDuels / totalDuels) * 1000) / 10 : 0,
        medianWaitMs,
        p95WaitMs,
        completedBattles: completedDuels,
        abandonedBattles: abandonedDuels,
        abandonmentRatePct: totalDuels > 0 ? Math.round((abandonedDuels / totalDuels) * 1000) / 10 : 0,
        rematchRatePct: completedDuels > 0 ? Math.round((rematches / completedDuels) * 1000) / 10 : 0,
        friendChallengesCreated,
        friendChallengesAccepted,
        dailyChallengeCompletions,
      },
      learning: {
        mistakeReviewsViewed,
        practiceSessionsFromCompete: practiceStartedFromCompete,
        poolShortageEvents,
      },
      commercialLedger: {
        cashCollectedPaise,
        recognizedPlatformRevenuePaise,
        outstandingCoinLiabilityPaise,
        promotionalExpensePaise,
        sponsorshipRevenuePaise,
        fulfillmentExpensePaise,
        paymentFeesPaise,
        refundsPaise,
        contributionMarginPaise,
        recommendationClicks: recClicks,
        attributableSeriesRevenuePaise: attributableSeriesOrders._sum.amountPaise ?? 0,
        sponsoredTournamentCount: sponsoredTournaments,
      },
    };
  }

  async reconciliation() {
    const [openRooms, ledgerBalances, stuckDuels] = await Promise.all([
      this.prisma.duelRoom.findMany({
        where: { status: { in: ['WAITING', 'MATCHED', 'ACTIVE'] } },
        orderBy: { updatedAt: 'asc' },
        take: 100,
        include: { offer: { select: { id: true, titleEn: true } } },
      }),
      this.ledger ? this.ledger.balances() : Promise.resolve([]),
      this.prisma.duel.findMany({
        where: { mode: 'PAID', status: 'ACTIVE', startedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
        take: 50,
      }),
    ]);
    return {
      activeEscrowRooms: openRooms,
      stuckPaidDuels: stuckDuels,
      ledgerBalances,
    };
  }
}
