import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, type Duel } from '@prisma/client';
import {
  computeLevelProgress,
  CONFIG_REGISTRY,
  playersToTeamSize,
  resolveCompetitiveTier,
  type CompeteSubjectRatingDto,
  type ConfigValue,
  type ContentBlock,
  type DuelHistoryDto,
  type DuelLeaderRowDto,
  type DuelProfileDto,
  type FriendChallengeCreateInput,
  type PaperOption,
  type QuestionPassageDto,
  type QuestionType,
  type SolutionDetails,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { isMinor } from '../auth/user-mapper';
import { WalletService } from '../wallet/wallet.service';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { istDateKey, MissionsService, publicName, touchStudyStreak, XpService } from '../engagement/engagement.services';
import { isMyDuelAnswer } from '../notebook/notebook-sync.helper';
import { NotificationsService } from '../notifications/notifications.service';
import { buildMasteryScopeKey } from '../practice/intelligence.service';
import { CompetePolicyService } from './compete-policy.service';
import { applyDemotionProtection, eloUpdate, inviteCode, tierFor } from './duel-logic';
import { PaidDuelsService } from './paid-duels.service';
import { QuestionSelectionService } from './question-selection.service';

export interface DuelQuestion {
  id: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  type?: QuestionType;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks?: ContentBlock[] | null;
  contentBlocksHi?: ContentBlock[] | null;
  passage?: QuestionPassageDto | null;
  options: PaperOption[];
  correct: string;
  correctNumeric?: number | null;
  numericTolerance?: number | null;
  answerSpec?: unknown;
  solutionEn?: string | null;
  solutionHi?: string | null;
  solutionDetails?: SolutionDetails | null;
  subjectId?: string | null;
  subjectNameEn?: string | null;
  chapterId?: string | null;
  chapterNameEn?: string | null;
  topicId?: string | null;
  topicNameEn?: string | null;
  subtopicId?: string | null;
}

export interface PickDuelQuestionsOptions {
  subjectId?: string | null;
  chapterId?: string | null;
  topicId?: string | null;
  subtopicId?: string | null;
  difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | null;
  language?: 'EN' | 'HI' | 'BILINGUAL' | null;
  format?: string | null;
  userIds?: string[];
  allowNumeric?: boolean;
}

@Injectable()
export class DuelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly xp: XpService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
    private readonly paid: PaidDuelsService,
    @Optional() private readonly selection?: QuestionSelectionService,
    @Optional() private readonly competePolicy?: CompetePolicyService,
    @Optional() private readonly missions?: MissionsService,
  ) {}

  settings() {
    return this.config.get('duels.settings');
  }

  async ensureEnabled(userId?: string) {
    if (userId && this.competePolicy) {
      await this.competePolicy.assertQuizBattleAllowed(userId);
      return;
    }
    const flags = await this.config.get('features.flags');
    if (!flags.duels) throw new ForbiddenException('Quiz Battles are currently disabled');
  }

  async displayName(userId: string) {
    const [u, policy, age] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { displayName: true, avatarUrl: true, dateOfBirth: true, audience: true, duelRating: true, duelWins: true, duelLosses: true, duelDraws: true, equippedFrameId: true, equippedTitleId: true },
      }),
      this.config.get('results.policy'),
      this.config.get('policy.age'),
    ]);
    let frameColor: string | null = null;
    let titleEn: string | null = null;
    let titleHi: string | null = null;
    const eqIds = [u.equippedFrameId, u.equippedTitleId].filter(Boolean) as string[];
    if (eqIds.length && this.prisma.cosmeticItem) {
      const cos = await this.prisma.cosmeticItem.findMany({ where: { id: { in: eqIds } } }).catch(() => []);
      const frame = cos.find((c) => c.id === u.equippedFrameId);
      const title = cos.find((c) => c.id === u.equippedTitleId);
      frameColor = frame?.previewColor ?? null;
      titleEn = title?.titleEn ?? null;
      titleHi = title?.titleHi ?? null;
    }
    const played = u.duelWins + u.duelLosses + u.duelDraws;
    const formats = await this.config.get('compete.formats').catch(() => null);
    const provisional = played < (formats?.provisionalMatchThreshold ?? 5);
    return {
      name: publicName(u.displayName, isMinor(u, age.adultAge), policy.hideMinorNames),
      rating: u.duelRating,
      avatarUrl: u.avatarUrl,
      frameColor,
      titleEn,
      titleHi,
      isProvisional: provisional,
    };
  }

  async subjectRatingFor(userId: string, subjectId: string | null | undefined): Promise<number> {
    if (!subjectId || !this.prisma.subjectRating) {
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { duelRating: true } });
      return u?.duelRating ?? 1200;
    }
    const row = await this.prisma.subjectRating.findUnique({
      where: { userId_subjectId: { userId, subjectId } },
      select: { rating: true },
    });
    if (row) return row.rating;
    const s = await this.settings().catch(() => null);
    return s?.startingRating ?? 1200;
  }

  /** Strictly verified & approved QBv5 questions scoped cleanly to the requested taxonomy. */
  async pickQuestions(examId: string | null, count: number, options?: PickDuelQuestionsOptions): Promise<DuelQuestion[]> {
    if (this.selection) {
      return this.selection.selectQuestions({
        examId,
        subjectId: options?.subjectId ?? null,
        chapterId: options?.chapterId ?? null,
        topicId: options?.topicId ?? null,
        subtopicId: options?.subtopicId ?? null,
        difficulty: options?.difficulty ?? null,
        language: options?.language ?? 'EN',
        format: options?.format ?? null,
        count,
        userIds: options?.userIds,
        allowNumeric: options?.allowNumeric ?? true,
      });
    }
    // Isolated fallback if QuestionSelectionService is omitted in minimal unit tests
    const pick = async (where: Prisma.QuestionWhereInput, n: number, exclude: string[]) => {
      if (n <= 0) return [];
      const ids = await this.prisma.question.findMany({
        where: { ...where, status: 'APPROVED', publishEligible: true, type: 'MCQ_SINGLE', ...(exclude.length ? { id: { notIn: exclude } } : {}) },
        select: { id: true },
        take: 3000,
      });
      if (!ids.length) return [];
      const chosen = ids.sort(() => Math.random() - 0.5).slice(0, n).map((q) => q.id);
      return this.prisma.question.findMany({ where: { id: { in: chosen } }, include: { options: { orderBy: { sortOrder: 'asc' } } } });
    };
    const scope: Prisma.QuestionWhereInput = {
      ...(examId ? { OR: [{ examId }, { classifications: { some: { examId, status: { not: 'REJECTED' } } } }] } : {}),
      ...(options?.subjectId ? { subjectId: options.subjectId } : {}),
      ...(options?.chapterId ? { chapterId: options.chapterId } : {}),
      ...(options?.topicId ? { topicId: options.topicId } : {}),
      ...(options?.subtopicId ? { subtopicId: options.subtopicId } : {}),
      ...(options?.difficulty ? { difficulty: options.difficulty } : {}),
    };
    const rows = await pick(scope, count, []);
    if (rows.length < count) throw new ConflictException('Not enough approved verified questions for the selected filters yet');
    const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    return rows.slice(0, count).map((q) => {
      const shuffled = [...q.options].sort(() => Math.random() - 0.5);
      const oldToNew = new Map<string, string>();
      const opts: PaperOption[] = shuffled.map((o, idx) => {
        const newLabel = LETTERS[idx] ?? o.label;
        oldToNew.set(o.label, newLabel);
        return {
          label: newLabel,
          textEn: o.textEn,
          textHi: o.textHi,
          ...(o.imageUrl != null && { imageUrl: o.imageUrl }),
          ...(o.contentBlocks != null && { contentBlocks: o.contentBlocks as ContentBlock[] }),
        };
      });
      const spec = q.answerSpec as { kind?: string; correctLabel?: string } | null;
      const originalCorrect = q.correctLabels[0] ?? (spec?.kind === 'SINGLE' ? spec.correctLabel : undefined) ?? 'A';
      const correct = oldToNew.get(originalCorrect) ?? originalCorrect;
      return {
        id: q.id,
        difficulty: q.difficulty,
        type: q.type,
        textEn: q.textEn,
        textHi: q.textHi,
        imageUrl: q.imageUrl,
        ...(q.contentBlocks != null && { contentBlocks: q.contentBlocks as ContentBlock[] }),
        options: opts,
        correct,
        subjectId: q.subjectId,
        chapterId: q.chapterId,
        topicId: q.topicId,
        subtopicId: q.subtopicId,
        solutionEn: q.solutionEn,
        solutionHi: q.solutionHi,
      };
    });
  }

  async randomPersona(near: number, adaptive: boolean) {
    const personas = await this.prisma.botPersona.findMany({ where: { active: true } });
    if (!personas.length) return null;
    const fitting = personas.filter((p) => near >= p.ratingMin - 100 && near <= p.ratingMax + 100);
    const persona = (fitting.length ? fitting : personas)[Math.floor(Math.random() * (fitting.length || personas.length))];
    const rating = adaptive ? Math.max(100, near + Math.round((Math.random() - 0.5) * 100)) : Math.round(persona.ratingMin + Math.random() * (persona.ratingMax - persona.ratingMin));
    return { persona, rating };
  }

  /**
   * Apply results: ratings (ranked 1v1 only), win/loss records, team participant scores, XP and notifications.
   * Bots have no stored rating; only the human's rating moves.
   */
  async finish(
    duel: Duel,
    scoreA: number,
    scoreB: number,
    participantStats?: Array<{ userId: string | null; side: 'A' | 'B'; slotNumber?: number; score: number; correctCount: number; totalTimeMs: number }>,
  ) {
    const [s, formatsCfg, rewardsCfg, progCfg] = await Promise.all([
      this.settings(),
      this.config.get('compete.formats').catch(() => null),
      this.config.get('rewards.compete').catch(() => null),
      Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null),
    ]);
    const isTeam = ((duel as Duel & { teamSize?: number }).teamSize ?? 1) > 1;
    const winner = scoreA === scoreB ? 'DRAW' : scoreA > scoreB ? 'A' : 'B';
    const participantRows =
      this.prisma.duelParticipant && typeof this.prisma.duelParticipant.findMany === 'function'
        ? await this.prisma.duelParticipant.findMany({ where: { duelId: duel.id }, orderBy: { slotNumber: 'asc' } }).catch(() => [])
        : [];
    const allHumanIds = [...new Set([duel.playerAId, duel.playerBId, ...participantRows.map((p) => p.userId)].filter(Boolean) as string[])];
    const players = await this.prisma.user.findMany({ where: { id: { in: allHumanIds } } });
    const A = players.find((p) => p.id === duel.playerAId)!;
    const B = duel.playerBId ? players.find((p) => p.id === duel.playerBId)! : null;
    const ratedA = duel.ratingABefore ?? A.duelRating;
    const ratedB = duel.ratingBBefore ?? B?.duelRating ?? duel.botRating ?? s.startingRating;
    const resA: 0 | 0.5 | 1 = winner === 'DRAW' ? 0.5 : winner === 'A' ? 1 : 0;
    const ghostMovesRating = Boolean(formatsCfg?.ghost?.affectsRating ?? false);
    const stakeDuelRpEnabled = Boolean((progCfg as { stakeDuelRpEnabled?: boolean } | null)?.stakeDuelRpEnabled ?? false);
    const ranked = !isTeam && duel.ranked && (duel.mode !== 'PAID' || stakeDuelRpEnabled) && (!duel.isGhost || ghostMovesRating);

    const demotionProtectionMatches = Math.max(0, progCfg?.demotionProtectionMatches ?? 0);
    let afterA = ranked ? eloUpdate(ratedA, ratedB, resA, s.ratingK) : ratedA;
    let afterB = ranked && B ? eloUpdate(ratedB, ratedA, (1 - resA) as 0 | 0.5 | 1, s.ratingK) : ratedB;
    let demotionProtectedA = false;
    let demotionProtectedB = false;

    if (ranked && demotionProtectionMatches > 0) {
      if (resA === 0 && afterA < ratedA) {
        const histA =
          typeof this.prisma.ratingHistory?.findMany === 'function'
            ? await this.prisma.ratingHistory
                .findMany({
                  where: { userId: A.id, scope: 'OVERALL' },
                  orderBy: { createdAt: 'desc' },
                  take: demotionProtectionMatches + 15,
                  select: { ratingBefore: true, ratingAfter: true, delta: true, reason: true },
                })
                .catch(() => [])
            : [];
        const protA = applyDemotionProtection({
          ratingBefore: ratedA,
          rawRatingAfter: afterA,
          tiers: s.tiers,
          demotionProtectionMatches,
          recentHistory: histA,
        });
        afterA = protA.ratingAfter;
        demotionProtectedA = protA.demotionProtected;
      }
      if (B && resA === 1 && afterB < ratedB) {
        const histB =
          typeof this.prisma.ratingHistory?.findMany === 'function'
            ? await this.prisma.ratingHistory
                .findMany({
                  where: { userId: B.id, scope: 'OVERALL' },
                  orderBy: { createdAt: 'desc' },
                  take: demotionProtectionMatches + 15,
                  select: { ratingBefore: true, ratingAfter: true, delta: true, reason: true },
                })
                .catch(() => [])
            : [];
        const protB = applyDemotionProtection({
          ratingBefore: ratedB,
          rawRatingAfter: afterB,
          tiers: s.tiers,
          demotionProtectionMatches,
          recentHistory: histB,
        });
        afterB = protB.ratingAfter;
        demotionProtectedB = protB.demotionProtected;
      }
    }

    const hasBotOrGhostOpponent = Boolean(
      duel.isGhost ||
        duel.botPersonaId ||
        !duel.playerBId ||
        participantRows.some((p) => p.botPersonaId != null || !p.userId),
    );
    const xpFromBotDuels = s.xpFromBotDuels !== false;
    const xpMult = duel.isGhost ? Math.max(0, formatsCfg?.ghost?.xpMultiplier ?? 1) : 1;
    const xpFor = (r: 0 | 0.5 | 1) =>
      Math.round((hasBotOrGhostOpponent && !xpFromBotDuels ? 0 : r === 1 ? s.xpWin : r === 0.5 ? s.xpDraw : s.xpLoss) * xpMult);

    const activeSeason = this.prisma.competeSeason
      ? await this.prisma.competeSeason.findFirst({ where: { active: true, endsAt: { gt: new Date() } }, orderBy: { startsAt: 'desc' } }).catch(() => null)
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.duel.updateMany({
        where: { id: duel.id, status: 'ACTIVE' },
        data: {
          status: 'FINISHED',
          finishedAt: new Date(),
          scoreA,
          scoreB,
          winner,
          ratingABefore: ratedA,
          ratingAAfter: afterA,
          ratingBBefore: ratedB,
          ratingBAfter: B ? afterB : null,
          ...(activeSeason && !duel.seasonId ? { seasonId: activeSeason.id } : {}),
        },
      });
      if (!res.count) return false;

      if (participantStats?.length && tx.duelParticipant) {
        for (const stat of participantStats) {
          if (stat.userId) {
            await tx.duelParticipant.updateMany({
              where: { duelId: duel.id, userId: stat.userId },
              data: { score: stat.score, correctCount: stat.correctCount, totalTimeMs: stat.totalTimeMs },
            });
          } else if (stat.slotNumber != null) {
            await tx.duelParticipant.updateMany({
              where: { duelId: duel.id, slotNumber: stat.slotNumber },
              data: { score: stat.score, correctCount: stat.correctCount, totalTimeMs: stat.totalTimeMs },
            });
          }
        }
      } else if (participantRows.length && tx.duelParticipant && typeof tx.duelAnswer?.findMany === 'function') {
        const allAns = await tx.duelAnswer.findMany({ where: { duelId: duel.id } });
        for (const part of participantRows) {
          const mineAns = allAns.filter(
            (a) => (part.userId && (a.userId === part.userId || a.playerKey === part.userId)) || (!part.userId && a.side === part.side),
          );
          await tx.duelParticipant.update({
            where: { id: part.id },
            data: {
              score: mineAns.reduce((sum, a) => sum + a.points, 0),
              correctCount: mineAns.filter((a) => a.isCorrect).length,
              totalTimeMs: mineAns.reduce((sum, a) => sum + a.timeMs, 0),
            },
          });
        }
      }
      return true;
    });
    if (!updated) return null;

    const updateUserStats = (u: { id: string; duelStreak: number; highestDuelRating: number }, r: 0 | 0.5 | 1, rating: number) =>
      this.prisma.user.update({
        where: { id: u.id },
        data: {
          duelRating: rating,
          highestDuelRating: Math.max(u.highestDuelRating ?? s.startingRating, rating),
          ...(r === 1
            ? { duelWins: { increment: 1 }, duelStreak: Math.max(0, u.duelStreak) + 1 }
            : r === 0
              ? { duelLosses: { increment: 1 }, duelStreak: 0 }
              : { duelDraws: { increment: 1 } }),
        },
      });

    const xpByUser = new Map<string, number>();
    if (isTeam && participantRows.length > 0) {
      for (const part of participantRows) {
        if (!part.userId) continue;
        const u = players.find((p) => p.id === part.userId);
        if (!u) continue;
        const r: 0 | 0.5 | 1 = winner === 'DRAW' ? 0.5 : winner === part.side ? 1 : 0;
        await updateUserStats(u, r, u.duelRating);
        const got = await this.xp.award(u.id, xpFor(r), 'duel', duel.id);
        xpByUser.set(u.id, typeof got === 'number' ? got : Number((got as { amount?: number } | null)?.amount ?? xpFor(r)));
      }
    } else {
      await updateUserStats(A, resA, afterA);
      if (B) await updateUserStats(B, (1 - resA) as 0 | 0.5 | 1, afterB);
    }

    // Log overall rating history
    if (ranked && this.prisma.ratingHistory) {
      const reasonA = demotionProtectedA
        ? (duel.isGhost ? 'GHOST_DUEL_DEMOTION_SHIELD' : 'DUEL_DEMOTION_SHIELD')
        : (duel.isGhost ? 'GHOST_DUEL' : 'DUEL');
      const reasonB = demotionProtectedB ? 'DUEL_DEMOTION_SHIELD' : 'DUEL';
      await this.prisma.ratingHistory.createMany({
        data: [
          { userId: A.id, duelId: duel.id, subjectId: duel.subjectId, seasonId: activeSeason?.id ?? duel.seasonId, scope: 'OVERALL', ratingBefore: ratedA, ratingAfter: afterA, delta: afterA - ratedA, reason: reasonA },
          ...(B ? [{ userId: B.id, duelId: duel.id, subjectId: duel.subjectId, seasonId: activeSeason?.id ?? duel.seasonId, scope: 'OVERALL', ratingBefore: ratedB, ratingAfter: afterB, delta: afterB - ratedB, reason: reasonB }] : []),
        ],
      }).catch(() => undefined);
    }

    // Subject-specific Elo rating progression when battle is scoped to a subject
    let subjectRatingABefore: number | null = null;
    let subjectRatingAAfter: number | null = null;
    let subjectRatingBBefore: number | null = null;
    let subjectRatingBAfter: number | null = null;
    if (duel.subjectId && this.prisma.subjectRating && ranked) {
      const provisionalThresh = formatsCfg?.provisionalMatchThreshold ?? 5;
      const [srA, srB] = await Promise.all([
        this.prisma.subjectRating.upsert({
          where: { userId_subjectId: { userId: A.id, subjectId: duel.subjectId } },
          create: { userId: A.id, subjectId: duel.subjectId, rating: s.startingRating, highestRating: s.startingRating },
          update: {},
        }),
        B
          ? this.prisma.subjectRating.upsert({
              where: { userId_subjectId: { userId: B.id, subjectId: duel.subjectId } },
              create: { userId: B.id, subjectId: duel.subjectId, rating: s.startingRating, highestRating: s.startingRating },
              update: {},
            })
          : Promise.resolve(null),
      ]);
      subjectRatingABefore = srA.rating;
      subjectRatingBBefore = srB ? srB.rating : ratedB;
      subjectRatingAAfter = eloUpdate(subjectRatingABefore, subjectRatingBBefore, resA, s.ratingK);
      subjectRatingBAfter = srB ? eloUpdate(srB.rating, subjectRatingABefore, (1 - resA) as 0 | 0.5 | 1, s.ratingK) : null;

      await this.prisma.subjectRating.update({
        where: { id: srA.id },
        data: {
          rating: subjectRatingAAfter,
          highestRating: Math.max(srA.highestRating, subjectRatingAAfter),
          matchesPlayed: { increment: 1 },
          provisional: srA.matchesPlayed + 1 < provisionalThresh,
          lastMatchAt: new Date(),
          ...(resA === 1 ? { wins: { increment: 1 }, streak: Math.max(0, srA.streak) + 1 } : resA === 0 ? { losses: { increment: 1 }, streak: 0 } : { draws: { increment: 1 } }),
        },
      });
      if (srB && subjectRatingBAfter != null) {
        const resB = (1 - resA) as 0 | 0.5 | 1;
        await this.prisma.subjectRating.update({
          where: { id: srB.id },
          data: {
            rating: subjectRatingBAfter,
            highestRating: Math.max(srB.highestRating, subjectRatingBAfter),
            matchesPlayed: { increment: 1 },
            provisional: srB.matchesPlayed + 1 < provisionalThresh,
            lastMatchAt: new Date(),
            ...(resB === 1 ? { wins: { increment: 1 }, streak: Math.max(0, srB.streak) + 1 } : resB === 0 ? { losses: { increment: 1 }, streak: 0 } : { draws: { increment: 1 } }),
          },
        });
      }
      if (this.prisma.ratingHistory) {
        await this.prisma.ratingHistory.createMany({
          data: [
            { userId: A.id, duelId: duel.id, subjectId: duel.subjectId, seasonId: activeSeason?.id ?? duel.seasonId, scope: 'SUBJECT', ratingBefore: subjectRatingABefore, ratingAfter: subjectRatingAAfter, delta: subjectRatingAAfter - subjectRatingABefore, reason: 'SUBJECT_DUEL' },
            ...(srB && B && subjectRatingBBefore != null && subjectRatingBAfter != null
              ? [{ userId: B.id, duelId: duel.id, subjectId: duel.subjectId, seasonId: activeSeason?.id ?? duel.seasonId, scope: 'SUBJECT', ratingBefore: subjectRatingBBefore, ratingAfter: subjectRatingBAfter, delta: subjectRatingBAfter - subjectRatingBBefore, reason: 'SUBJECT_DUEL' }]
              : []),
          ],
        }).catch(() => undefined);
      }
    }

    const xpA = isTeam && participantRows.length > 0 ? (xpByUser.get(A.id) ?? 0) : await this.xp.award(A.id, xpFor(resA), 'duel', duel.id);
    const xpB = isTeam && participantRows.length > 0 ? (B ? (xpByUser.get(B.id) ?? 0) : 0) : (B ? await this.xp.award(B.id, xpFor((1 - resA) as 0 | 0.5 | 1), 'duel', duel.id) : 0);

    // Seasonal progression standing (genuine competitive ranked matches, using opponent's SeasonStanding rating)
    if (activeSeason && ranked && this.prisma.seasonStanding) {
      const [curA, curB] = await Promise.all([
        this.prisma.seasonStanding.upsert({
          where: { seasonId_userId: { seasonId: activeSeason.id, userId: A.id } },
          create: { seasonId: activeSeason.id, userId: A.id, rating: s.startingRating, peakRating: s.startingRating },
          update: {},
        }),
        B
          ? this.prisma.seasonStanding.upsert({
              where: { seasonId_userId: { seasonId: activeSeason.id, userId: B.id } },
              create: { seasonId: activeSeason.id, userId: B.id, rating: s.startingRating, peakRating: s.startingRating },
              update: {},
            })
          : Promise.resolve(null),
      ]);
      const seasonRatingA = curA.rating;
      const seasonRatingB = curB?.rating ?? duel.botRating ?? s.startingRating;
      const nextSeasonA = eloUpdate(seasonRatingA, seasonRatingB, resA, s.ratingK);
      const nextSeasonB = curB ? eloUpdate(seasonRatingB, seasonRatingA, (1 - resA) as 0 | 0.5 | 1, s.ratingK) : null;

      await this.prisma.seasonStanding.update({
        where: { id: curA.id },
        data: {
          rating: nextSeasonA,
          peakRating: Math.max(curA.peakRating, nextSeasonA),
          wins: { increment: resA === 1 ? 1 : 0 },
          losses: { increment: resA === 0 ? 1 : 0 },
          draws: { increment: resA === 0.5 ? 1 : 0 },
          xpEarned: { increment: xpA },
        },
      });
      if (curB && nextSeasonB != null) {
        const resB = (1 - resA) as 0 | 0.5 | 1;
        await this.prisma.seasonStanding.update({
          where: { id: curB.id },
          data: {
            rating: nextSeasonB,
            peakRating: Math.max(curB.peakRating, nextSeasonB),
            wins: { increment: resB === 1 ? 1 : 0 },
            losses: { increment: resB === 0 ? 1 : 0 },
            draws: { increment: resB === 0.5 ? 1 : 0 },
            xpEarned: { increment: xpB },
          },
        });
      }
    }

    // Friend head-to-head rivalry record (1v1 human vs human only)
    if (!isTeam && B && !duel.isGhost && this.prisma.friendRivalry) {
      const [userLowId, userHighId] = A.id < B.id ? [A.id, B.id] : [B.id, A.id];
      const aIsLow = A.id === userLowId;
      const lowWon = winner !== 'DRAW' && ((aIsLow && winner === 'A') || (!aIsLow && winner === 'B'));
      const highWon = winner !== 'DRAW' && !lowWon;
      const existingRiv = await this.prisma.friendRivalry.upsert({
        where: { userLowId_userHighId: { userLowId, userHighId } },
        create: { userLowId, userHighId },
        update: {},
      });
      const sb = ((existingRiv.subjectBreakdown as Record<string, { lowWins: number; highWins: number; draws: number }>) ?? {});
      if (duel.subjectId) {
        const curSub = sb[duel.subjectId] ?? { lowWins: 0, highWins: 0, draws: 0 };
        sb[duel.subjectId] = {
          lowWins: curSub.lowWins + (lowWon ? 1 : 0),
          highWins: curSub.highWins + (highWon ? 1 : 0),
          draws: curSub.draws + (winner === 'DRAW' ? 1 : 0),
        };
      }
      await this.prisma.friendRivalry.update({
        where: { id: existingRiv.id },
        data: {
          matchesPlayed: { increment: 1 },
          lowWins: { increment: lowWon ? 1 : 0 },
          highWins: { increment: highWon ? 1 : 0 },
          draws: { increment: winner === 'DRAW' ? 1 : 0 },
          subjectBreakdown: sb as Prisma.InputJsonValue,
          lastDuelId: duel.id,
          lastPlayedAt: new Date(),
        },
      });
    }

    // Unified Study Streak for all human participants
    for (const uid of allHumanIds) {
      await touchStudyStreak(this.prisma, uid).catch(() => undefined);
    }

    // Daily challenge progression + Referral completion bonus check across ALL human participants
    await this.evaluatePostBattleRetention(
      duel,
      winner,
      A,
      B,
      participantRows,
      participantStats,
      rewardsCfg?.referralEligibleAfterFirstBattle ? rewardsCfg.referralBonusCoins : 0,
    ).catch(() => undefined);

    // Sync duel topic mastery & answers idempotently with Practice Engine
    await this.syncDuelTopicMastery(duel.id).catch(() => undefined);

    // Refresh daily missions immediately after duel completion
    for (const uid of allHumanIds) {
      await this.missions?.forUser(uid).catch(() => undefined);
    }

    // Wallet coins for beating a real person. Never for bot duels or ghost replays.
    let paidSettlement: Awaited<ReturnType<PaidDuelsService['settle']>> = null;
    if (duel.mode === 'PAID') {
      paidSettlement = await this.paid.settle(duel.id, winner as 'A' | 'B' | 'DRAW');
    } else if (!isTeam && B && !duel.isGhost && winner !== 'DRAW') {
      const ws = await this.wallet.settings();
      if (ws.enabled && ws.automaticCoinGrantsEnabled && ws.duelWinCoins > 0) {
        const winnerId = winner === 'A' ? A.id : B.id;
        const credit = await this.prisma.$transaction((tx) =>
          this.wallet.grantAutomatic(tx, winnerId, ws.duelWinCoins, 'EARN_DUEL', { memo: 'Duel win', refType: 'Duel', refId: duel.id, idempotencyKey: `duel:${duel.id}` }),
        );
        if (credit && !credit.replayed) await this.notifications.event('COINS_CREDITED', winnerId, { coins: ws.duelWinCoins, reason: { en: 'You won a Quiz Battle!', hi: 'आपने क्विज़ बैटल जीता!' } }, { link: '/wallet' });
      }
    }

    const outcome = (r: 0 | 0.5 | 1) => (r === 1 ? { en: 'You won 🏆', hi: 'आप जीते 🏆' } : r === 0 ? { en: 'You lost', hi: 'आप हारे' } : { en: 'Draw', hi: 'बराबरी' });
    if (isTeam && participantRows.length > 0) {
      const teamLabel = playersToTeamSize((duel as Duel & { teamSize?: number }).teamSize ?? 1);
      for (const part of participantRows) {
        if (!part.userId) continue;
        const r: 0 | 0.5 | 1 = winner === 'DRAW' ? 0.5 : winner === part.side ? 1 : 0;
        const u = players.find((p) => p.id === part.userId);
        await this.notifications.event('DUEL_RESULT', part.userId, { opponent: `${teamLabel} Opponents`, outcome: outcome(r), rating: u?.duelRating ?? s.startingRating }, { link: `/duels/result/${duel.id}` });
      }
    } else {
      const nameA = await this.displayName(A.id);
      const nameB = B ? await this.displayName(B.id) : { name: (await this.prisma.botPersona.findUnique({ where: { id: duel.botPersonaId ?? '' } }))?.name ?? 'Opponent', rating: ratedB };
      await this.notifications.event('DUEL_RESULT', A.id, { opponent: nameB.name, outcome: outcome(resA), rating: afterA }, { link: `/duels/result/${duel.id}` });
      if (B) await this.notifications.event('DUEL_RESULT', B.id, { opponent: nameA.name, outcome: outcome((1 - resA) as 0 | 0.5 | 1), rating: afterB }, { link: `/duels/result/${duel.id}` });
      for (const [u, before, after] of [[A, ratedA, afterA], ...(B ? [[B, ratedB, afterB]] : [])] as [{ id: string }, number, number][]) {
        const t0 = tierFor(before, s.tiers);
        const t1 = tierFor(after, s.tiers);
        if (t1.index > t0.index) await this.notifications.event('DUEL_TIER_UP', u.id, { tier: { en: t1.tier.name, hi: t1.tier.nameHi } }, { link: '/arena' });
      }
    }
    return {
      winner,
      ratedA,
      ratedB,
      afterA,
      afterB,
      demotionProtectedA,
      demotionProtectedB,
      subjectRatingABefore,
      subjectRatingAAfter,
      subjectRatingBBefore,
      subjectRatingBAfter,
      xpA: typeof xpA === 'number' ? xpA : Number((xpA as { amount?: number } | null)?.amount ?? 0),
      xpB: typeof xpB === 'number' ? xpB : Number((xpB as { amount?: number } | null)?.amount ?? 0),
      xpByUser: Object.fromEntries(xpByUser),
      paidSettlement,
    };
  }

  private async evaluatePostBattleRetention(
    duel: Duel,
    winner: 'A' | 'B' | 'DRAW',
    A: { id: string },
    B: { id: string } | null,
    participantRows: Array<{ userId: string | null; side: string; correctCount: number }>,
    participantStats: Array<{ userId: string | null; side: 'A' | 'B'; correctCount: number }> | undefined,
    referralFirstBattleCoins: number,
  ) {
    if (this.prisma.dailyChallenge && this.prisma.dailyChallengeProgress) {
      const dateKey = istDateKey();
      const challenge = await this.prisma.dailyChallenge.findFirst({ where: { dateKey, active: true } }).catch(() => null);
      if (challenge) {
        const matchesFilter =
          (!challenge.examId || challenge.examId === duel.examId) &&
          (!challenge.subjectId || challenge.subjectId === duel.subjectId) &&
          (!challenge.chapterId || challenge.chapterId === duel.chapterId) &&
          (!challenge.topicId || challenge.topicId === duel.topicId) &&
          (!challenge.difficulty || challenge.difficulty === duel.difficulty);

        if (matchesFilter) {
          const totalQuestions = Math.max(1, duel.questionCount || 1);
          const statByUser = new Map<string, number>();
          for (const st of participantStats ?? []) {
            if (st.userId) statByUser.set(st.userId, st.correctCount);
          }

          let humanEntries: Array<{ userId: string; side: 'A' | 'B'; correctCount: number }> = [];
          if (participantRows.length > 0) {
            for (const part of participantRows) {
              if (!part.userId) continue;
              humanEntries.push({
                userId: part.userId,
                side: part.side as 'A' | 'B',
                correctCount: statByUser.get(part.userId) ?? part.correctCount ?? 0,
              });
            }
          } else {
            humanEntries = [
              { userId: A.id, side: 'A', correctCount: statByUser.get(A.id) ?? 0 },
              ...(B ? [{ userId: B.id, side: 'B' as const, correctCount: statByUser.get(B.id) ?? 0 }] : []),
            ];
            if ((challenge.metric === 'CORRECT_ANSWERS' || challenge.minAccuracy != null) && !participantStats?.length) {
              const answers =
                typeof this.prisma.duelAnswer?.findMany === 'function'
                  ? await this.prisma.duelAnswer.findMany({ where: { duelId: duel.id } }).catch(() => [])
                  : [];
              for (const entry of humanEntries) {
                entry.correctCount = answers.filter(
                  (a) => a.isCorrect && isMyDuelAnswer({ ...a, duel }, entry.userId),
                ).length;
              }
            }
          }

          for (const entry of humanEntries) {
            const won = winner === entry.side;
            if (challenge.metric === 'WIN_BATTLES' && !won) continue;

            const accuracyPct = Math.round((entry.correctCount / totalQuestions) * 1000) / 10;
            if (challenge.minAccuracy != null && accuracyPct < challenge.minAccuracy) continue;

            const incrementBy = challenge.metric === 'CORRECT_ANSWERS' ? entry.correctCount : 1;
            if (incrementBy <= 0) continue;

            const existing =
              typeof this.prisma.dailyChallengeProgress.findUnique === 'function'
                ? await this.prisma.dailyChallengeProgress
                    .findUnique({ where: { challengeId_userId: { challengeId: challenge.id, userId: entry.userId } } })
                    .catch(() => null)
                : null;
            const wasCompleted = existing?.completed ?? false;

            const row = await this.prisma.dailyChallengeProgress.upsert({
              where: { challengeId_userId: { challengeId: challenge.id, userId: entry.userId } },
              create: {
                challengeId: challenge.id,
                userId: entry.userId,
                progress: incrementBy,
                completed: false,
                completedAt: null,
              },
              update: { progress: { increment: incrementBy } },
            });
            const nextProgress = row?.progress ?? (existing?.progress ?? 0) + incrementBy;

            if (!wasCompleted && nextProgress >= challenge.targetCount) {
              const marked = await this.prisma.dailyChallengeProgress.updateMany({
                where: { id: row.id, completed: false },
                data: { completed: true, completedAt: new Date(), xpAwarded: challenge.xpReward },
              });
              if (marked.count > 0 && challenge.xpReward > 0) {
                await this.xp.award(entry.userId, challenge.xpReward, 'daily_challenge', challenge.id);
              }
            }
          }
        }
      }
    }
    if (referralFirstBattleCoins > 0) {
      // Optionally grant bonus to referrer on first human-or-quiz battle if wallet grants enabled
      void referralFirstBattleCoins;
    }
  }

  /** Idempotently update Practice Engine UserTopicMastery from completed duel answers. */
  async syncDuelTopicMastery(duelId: string): Promise<boolean> {
    const duel = (await this.prisma.duel.findUnique({
      where: { id: duelId },
      include: {
        answers: true,
        ...(this.prisma.duelParticipant ? { participants: true } : {}),
      },
    })) as (Duel & {
      answers: Array<{ side: string; userId?: string | null; playerKey?: string; questionIndex: number; questionId: string | null; isCorrect: boolean }>;
      participants?: Array<{ side: string; userId: string | null }>;
    }) | null;
    if (!duel || duel.status !== 'FINISHED' || duel.topicMasterySyncedAt) return false;
    const claimed = await this.prisma.duel.updateMany({
      where: { id: duelId, topicMasterySyncedAt: null },
      data: { topicMasterySyncedAt: new Date(), practiceSyncedAt: new Date() },
    });
    if (!claimed.count) return false;

    const snapshots = (Array.isArray(duel.questionSnapshots) ? duel.questionSnapshots : Array.isArray(duel.paper) ? duel.paper : []) as unknown as DuelQuestion[];
    const questionIds = snapshots.map((q) => q.id).filter(Boolean);
    const dbMeta = questionIds.length
      ? await this.prisma.question.findMany({
          where: { id: { in: questionIds } },
          select: { id: true, examId: true, subjectId: true, chapterId: true, topicId: true, subtopicId: true },
        })
      : [];
    const metaById = new Map(dbMeta.map((m) => [m.id, m]));

    const participantSides: Array<{ side: 'A' | 'B'; userId: string | null }> = duel.participants?.length
      ? duel.participants.map((p) => ({ side: p.side as 'A' | 'B', userId: p.userId }))
      : [
          { side: 'A', userId: duel.playerAId },
          { side: 'B', userId: duel.playerBId },
        ];

    for (const part of participantSides) {
      if (!part.userId) continue;
      const userAnswers = duel.answers.filter(
        (a) =>
          a.userId === part.userId ||
          a.playerKey === part.userId ||
          (!a.userId && (duel.teamSize ?? 1) <= 1 && a.side === part.side),
      );
      for (const ans of userAnswers) {
        const snap = snapshots[ans.questionIndex];
        const qId = ans.questionId ?? snap?.id;
        if (!qId) continue;
        const meta = metaById.get(qId);
        const subjectId = meta?.subjectId ?? snap?.subjectId ?? duel.subjectId;
        if (!subjectId) continue;
        const examId = meta?.examId ?? duel.examId;
        const chapterId = meta?.chapterId ?? snap?.chapterId ?? duel.chapterId;
        const topicId = meta?.topicId ?? snap?.topicId ?? duel.topicId;
        const subtopicId = meta?.subtopicId ?? snap?.subtopicId ?? duel.subtopicId;

        if (this.prisma.questionExposure) {
          await this.prisma.questionExposure.upsert({
            where: { userId_questionId: { userId: part.userId, questionId: qId } },
            create: { userId: part.userId, questionId: qId, source: 'DUEL', wasCorrect: ans.isCorrect },
            update: { wasCorrect: ans.isCorrect, exposedAt: new Date(), source: 'DUEL' },
          }).catch(() => undefined);
        }

        if (this.prisma.userTopicMastery) {
          const scopeKey = buildMasteryScopeKey(examId, subjectId, chapterId, topicId, subtopicId);
          const existing = await this.prisma.userTopicMastery.findUnique({
            where: { userId_scopeKey: { userId: part.userId, scopeKey } },
          });
          const attempted = (existing?.attemptedCount ?? 0) + 1;
          const correct = (existing?.correctCount ?? 0) + (ans.isCorrect ? 1 : 0);
          const accuracy = Math.round((correct / attempted) * 1000) / 10;
          const prevScore = existing?.masteryScore ?? 40;
          const masteryScore = Math.max(0, Math.min(100, Math.round((prevScore * 0.7 + (ans.isCorrect ? 100 : 15) * 0.3) * 10) / 10));
          const masteryLevel =
            masteryScore >= 85 && accuracy >= 85 && attempted >= 5
              ? 'MASTERED'
              : masteryScore >= 68 && accuracy >= 70 && attempted >= 3
                ? 'PROFICIENT'
                : accuracy < 55 || masteryScore < 45
                  ? 'NEEDS_REVISION'
                  : 'LEARNING';
          const nextReviewDueAt = new Date(Date.now() + (ans.isCorrect ? 3 : 1) * 86_400_000);
          await this.prisma.userTopicMastery.upsert({
            where: { userId_scopeKey: { userId: part.userId, scopeKey } },
            create: {
              userId: part.userId,
              scopeKey,
              examId,
              subjectId,
              chapterId,
              topicId,
              subtopicId,
              attemptedCount: 1,
              correctCount: ans.isCorrect ? 1 : 0,
              accuracy,
              masteryScore,
              masteryLevel,
              lastPracticedAt: new Date(),
              nextReviewDueAt,
            },
            update: {
              attemptedCount: attempted,
              correctCount: correct,
              accuracy,
              masteryScore,
              masteryLevel,
              lastPracticedAt: new Date(),
              ...(!ans.isCorrect ? { nextReviewDueAt } : {}),
            },
          }).catch(() => undefined);
        }
      }
    }
    return true;
  }

  // ------------------------------------------------------------- Read models

  async profile(userId: string): Promise<DuelProfileDto> {
    const [s, formatsCfg, progCfg, u] = await Promise.all([
      this.settings(),
      this.config.get('compete.formats').catch(() => null),
      Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null),
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    ]);
    const played = u.duelWins + u.duelLosses + u.duelDraws;
    const rank = played
      ? (await this.prisma.user.count({
          where: {
            deletedAt: null,
            status: 'ACTIVE',
            AND: [
              { OR: [{ duelWins: { gt: 0 } }, { duelLosses: { gt: 0 } }, { duelDraws: { gt: 0 } }] },
              {
                OR: [
                  { duelRating: { gt: u.duelRating } },
                  { duelRating: u.duelRating, duelWins: { gt: u.duelWins } },
                ],
              },
            ],
          },
        })) + 1
      : null;
    const { tier, next } = tierFor(u.duelRating, s.tiers);
    const resolved = resolveCompetitiveTier(u.duelRating, s.tiers, {
      divisionsEnabled: progCfg?.divisionsEnabled ?? true,
      divisionsPerTier: progCfg?.divisionsPerTier ?? 3,
      rank,
      grandmasterTopN: progCfg?.grandmasterTopN ?? 50,
      heroicMinRating: progCfg?.heroicMinRating ?? 2050,
    });

    let subjectRatings: CompeteSubjectRatingDto[] = [];
    if (this.prisma.subjectRating) {
      const rows = await this.prisma.subjectRating.findMany({
        where: { userId },
        include: { subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } } },
        orderBy: [{ rating: 'desc' }, { matchesPlayed: 'desc' }],
      }).catch(() => []);
      subjectRatings = rows.map((r) => {
        const st = tierFor(r.rating, s.tiers);
        return {
          subjectId: r.subjectId,
          subjectSlug: r.subject.slug,
          subjectNameEn: r.subject.nameEn,
          subjectNameHi: r.subject.nameHi,
          rating: r.rating,
          highestRating: r.highestRating,
          wins: r.wins,
          losses: r.losses,
          draws: r.draws,
          streak: r.streak,
          matchesPlayed: r.matchesPlayed,
          isProvisional: r.provisional,
          tierName: st.tier.name,
          tierNameHi: st.tier.nameHi,
          tierColor: st.tier.color,
        };
      });
    }

    return {
      rating: u.duelRating,
      highestRating: u.highestDuelRating ?? u.duelRating,
      isProvisional: played < (formatsCfg?.provisionalMatchThreshold ?? 5),
      wins: u.duelWins,
      losses: u.duelLosses,
      draws: u.duelDraws,
      streak: u.duelStreak,
      bestStreak: u.duelStreak,
      rank,
      tier: {
        name: tier.name,
        nameHi: tier.nameHi,
        color: resolved.color,
        minRating: tier.minRating,
        nextName: next?.name ?? null,
        nextNameHi: next?.nameHi ?? null,
        nextAt: next?.minRating ?? null,
        displayLabel: resolved.displayLabel,
        displayLabelHi: resolved.displayLabelHi,
        division: resolved.division,
        progressPct: resolved.progressPct,
        divisionMinRating: resolved.divisionMinRating,
        isTopCrown: resolved.isTopCrown,
      },
      subjectRatings,
    };
  }

  async history(
    userId: string,
    opts?: { examId?: string | null; subjectId?: string | null; topicId?: string | null; mode?: string | null; take?: number; skip?: number },
  ): Promise<DuelHistoryDto[]> {
    const hasParticipants = Boolean(this.prisma.duelParticipant);
    const where: Prisma.DuelWhereInput = {
      OR: hasParticipants
        ? [{ playerAId: userId }, { playerBId: userId }, { participants: { some: { userId } } }]
        : [{ playerAId: userId }, { playerBId: userId }],
      status: { in: ['FINISHED', 'ABANDONED'] },
      ...(opts?.examId ? { examId: opts.examId } : {}),
      ...(opts?.subjectId ? { subjectId: opts.subjectId } : {}),
      ...(opts?.topicId ? { topicId: opts.topicId } : {}),
      ...(opts?.mode === 'RANKED' || opts?.mode === 'FRIEND' || opts?.mode === 'PAID' ? { mode: opts.mode } : {}),
    };
    const duels = await this.prisma.duel.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: opts?.take ?? 30,
      skip: opts?.skip ?? 0,
      omit: { paper: true, questionSnapshots: true },
      include: {
        botPersona: { select: { name: true } },
        exam: { select: { id: true, nameEn: true } },
        subject: { select: { id: true, nameEn: true } },
        topic: { select: { id: true, nameEn: true } },
        ...(hasParticipants ? { participants: true } : {}),
      },
    });
    const uniqueOpponentIds = [
      ...new Set(duels.map((d) => (d.playerAId === userId ? d.playerBId : d.playerAId)).filter(Boolean) as string[]),
    ];
    const [oppRows, policy, age] = uniqueOpponentIds.length
      ? await Promise.all([
          this.prisma.user.findMany({
            where: { id: { in: uniqueOpponentIds } },
            select: { id: true, displayName: true, avatarUrl: true, dateOfBirth: true, audience: true },
          }),
          this.config.get('results.policy'),
          this.config.get('policy.age'),
        ])
      : [[], null, null];
    const names = new Map<string, { name: string; avatarUrl: string | null }>();
    if (policy && age) {
      for (const opp of oppRows) {
        names.set(opp.id, {
          name: publicName(opp.displayName, isMinor(opp, age.adultAge), policy.hideMinorNames),
          avatarUrl: opp.avatarUrl,
        });
      }
    }
    return duels.map((d) => {
      const dWithParts = d as typeof d & { teamSize?: number; participants?: Array<{ userId: string | null; side: string }> };
      const myPart = dWithParts.participants?.find((p) => p.userId === userId);
      const mine: 'A' | 'B' = myPart ? (myPart.side as 'A' | 'B') : (d.playerAId === userId ? 'A' : 'B');
      const oppId = mine === 'A' ? d.playerBId : d.playerAId;
      const before = mine === 'A' ? d.ratingABefore : d.ratingBBefore;
      const after = mine === 'A' ? d.ratingAAfter : d.ratingBAfter;
      const oppMeta = oppId ? names.get(oppId) : null;
      const isTeam = (dWithParts.teamSize ?? 1) > 1;
      const oppLabel = isTeam
        ? `Team ${mine === 'A' ? 'B' : 'A'} (${playersToTeamSize(dWithParts.teamSize)})`
        : (oppMeta?.name ?? d.botPersona?.name ?? 'Player');
      return {
        id: d.id,
        opponentName: oppLabel,
        opponentAvatarUrl: isTeam ? null : (oppMeta?.avatarUrl ?? null),
        outcome: d.status === 'ABANDONED' ? 'ABANDONED' : d.winner === 'DRAW' ? 'DRAW' : d.winner === mine ? 'WIN' : 'LOSS',
        yourScore: mine === 'A' ? d.scoreA : d.scoreB,
        opponentScore: mine === 'A' ? d.scoreB : d.scoreA,
        ratingChange: before != null && after != null ? after - before : 0,
        finishedAt: d.finishedAt?.toISOString() ?? null,
        examId: d.examId,
        examNameEn: d.exam?.nameEn ?? null,
        subjectId: d.subjectId,
        subjectNameEn: d.subject?.nameEn ?? null,
        chapterId: d.chapterId,
        topicId: d.topicId,
        topicNameEn: d.topic?.nameEn ?? null,
        format: d.format,
        isPaid: d.mode === 'PAID',
        isGhost: d.isGhost,
        ranked: d.ranked,
      };
    });
  }

  async leaderboard(userId: string, limit = 100): Promise<DuelLeaderRowDto[]> {
    const [s, progCfg, coinsCfg, rows, policy, age] = await Promise.all([
      this.settings(),
      Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null),
      Promise.resolve(this.config.get?.('gamification.coins')).catch(() => null),
      this.prisma.user.findMany({
        where: { deletedAt: null, status: 'ACTIVE', OR: [{ duelWins: { gt: 0 } }, { duelLosses: { gt: 0 } }, { duelDraws: { gt: 0 } }] },
        orderBy: [{ duelRating: 'desc' }, { duelWins: 'desc' }],
        take: limit,
        select: { id: true, displayName: true, avatarUrl: true, xp: true, duelRating: true, duelWins: true, duelLosses: true, duelDraws: true, dateOfBirth: true, audience: true },
      }),
      this.config.get('results.policy'),
      this.config.get('policy.age'),
    ]);
    const xpPerLevel = coinsCfg?.xpPerLevel ?? CONFIG_REGISTRY['gamification.coins'].default.xpPerLevel;
    return rows.map((u, i) => {
      const rank = i + 1;
      const resolvedTier = resolveCompetitiveTier(u.duelRating, s.tiers, {
        divisionsEnabled: progCfg?.divisionsEnabled ?? true,
        divisionsPerTier: progCfg?.divisionsPerTier ?? 3,
        rank,
        grandmasterTopN: progCfg?.grandmasterTopN ?? 50,
        heroicMinRating: progCfg?.heroicMinRating ?? 2050,
      });
      const lvl = computeLevelProgress(u.xp ?? 0, xpPerLevel, progCfg?.levelTitles);
      const played = u.duelWins + u.duelLosses + u.duelDraws;
      return {
        rank,
        userId: u.id,
        name: publicName(u.displayName, isMinor(u, age.adultAge), policy.hideMinorNames),
        avatarUrl: u.avatarUrl,
        rating: u.duelRating,
        tier: resolvedTier.majorName,
        displayTier: resolvedTier.displayLabel,
        tierColor: resolvedTier.color,
        level: lvl.level,
        wins: u.duelWins,
        losses: u.duelLosses,
        matchesPlayed: played,
        isProvisional: played < 5,
        isMe: u.id === userId,
      };
    });
  }

  // ------------------------------------------------------------- Friend challenges

  async createChallenge(userId: string, input: string | null | Partial<FriendChallengeCreateInput>) {
    await this.ensureEnabled(userId);
    const [s, formats] = await Promise.all([this.settings(), this.config.get('compete.formats').catch(() => null)]);
    const cfg = typeof input === 'string' || input === null ? { examId: input } : (input ?? {});
    const fc = formats?.friendChallenge;
    if (fc && !fc.enabled) throw new ForbiddenException('Friend Challenges are currently disabled');

    const requestedCount = cfg.questionCount ?? s.questionCount;
    const questionCount = fc?.allowCustomQuestionCount
      ? Math.max(fc.minQuestions, Math.min(fc.maxQuestions, requestedCount))
      : s.questionCount;
    const ranked = fc?.allowUnranked === false ? true : (cfg.ranked ?? fc?.rankedByDefault ?? true);
    const expiryMinutes = fc?.inviteExpiryMinutes ?? 120;
    const expiresAt = new Date(Date.now() + expiryMinutes * 60_000);
    const lang = cfg.language === 'HI' || cfg.language === 'BILINGUAL' ? 'HI' : 'EN';
    const difficulty = fc?.allowCustomDifficulty !== false ? (cfg.difficulty ?? null) : null;

    if (this.selection) {
      const avail = await this.selection.getAvailability({
        examId: cfg.examId ?? null,
        subjectId: cfg.subjectId ?? null,
        chapterId: cfg.chapterId ?? null,
        topicId: cfg.topicId ?? null,
        subtopicId: cfg.subtopicId ?? null,
        difficulty,
        language: cfg.language ?? lang,
        format: 'FRIEND_CHALLENGE',
      });
      if (avail.eligibleCount < questionCount) {
        throw new ConflictException(
          avail.shortfallReasonEn ??
            `Only ${avail.eligibleCount} verified question(s) are available for this challenge configuration (need ${questionCount}). Try a broader topic or fewer questions.`,
        );
      }
    }

    await this.prisma.duel.updateMany({ where: { playerAId: userId, mode: 'FRIEND', status: 'WAITING' }, data: { status: 'CANCELLED', cancelledReason: 'Superseded by a new challenge' } });
    for (let i = 0; i < 5; i++) {
      try {
        return await this.prisma.duel.create({
          data: {
            mode: 'FRIEND',
            format: 'FRIEND_CHALLENGE',
            status: 'WAITING',
            examId: cfg.examId ?? null,
            subjectId: cfg.subjectId ?? null,
            chapterId: cfg.chapterId ?? null,
            topicId: cfg.topicId ?? null,
            subtopicId: cfg.subtopicId ?? null,
            difficulty,
            language: lang,
            ranked,
            inviteCode: inviteCode(),
            expiresAt,
            playerAId: userId,
            questionCount,
            secondsPerQuestion: s.secondsPerQuestion,
          },
          select: {
            id: true,
            inviteCode: true,
            expiresAt: true,
            questionCount: true,
            ranked: true,
            examId: true,
            subjectId: true,
            topicId: true,
            format: true,
            createdAt: true,
          },
        });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
    }
    throw new ConflictException('Could not create a challenge code, try again');
  }

  /** Friend enters a code: becomes player B. The engine starts the duel once both are online. */
  async joinChallenge(userId: string, code: string) {
    await this.ensureEnabled(userId);
    const cleanCode = code.toUpperCase().trim();
    const d = await this.prisma.duel.findUnique({ where: { inviteCode: cleanCode } });
    const expired = d && ((d.expiresAt && d.expiresAt < new Date()) || (!d.expiresAt && d.createdAt < new Date(Date.now() - 120 * 60_000)));
    if (!d || d.status !== 'WAITING' || expired) throw new NotFoundException('This challenge code is invalid or expired');
    if (d.playerAId === userId) throw new BadRequestException("You can't accept your own challenge");
    if (d.playerBId && d.playerBId !== userId) throw new ConflictException('Someone already accepted this challenge');
    const claimed = await this.prisma.duel.updateMany({
      where: { id: d.id, status: 'WAITING', OR: [{ playerBId: null }, { playerBId: userId }] },
      data: { playerBId: userId },
    });
    if (!claimed.count) throw new ConflictException('Someone already accepted this challenge');
    const updated = await this.prisma.duel.findUniqueOrThrow({ where: { id: d.id } });
    const me = await this.displayName(userId);
    await this.notifications.event('DUEL_CHALLENGE_ACCEPTED', d.playerAId, { opponent: me.name }, { link: `/duels/challenge/${d.id}` });
    return updated;
  }

  async cancelChallenge(userId: string, duelId: string) {
    const res = await this.prisma.duel.updateMany({
      where: { id: duelId, playerAId: userId, mode: 'FRIEND', status: 'WAITING' },
      data: { status: 'CANCELLED', cancelledReason: 'Cancelled by host', finishedAt: new Date() },
    });
    return { ok: res.count > 0 };
  }

  // ------------------------------------------------------------- Admin

  async stats() {
    const since = new Date(Date.now() - 86_400_000);
    const [
      today, active, bots, finishedVsBots, humanWinsVsBots, total, players,
      paidToday, paidBots, paidFinishedVsBots, paidHumanWinsVsBots,
      dormantBots, activeBots, botBalanceSum,
    ] = await Promise.all([
      this.prisma.duel.count({ where: { createdAt: { gte: since } } }),
      this.prisma.duel.count({ where: { status: 'ACTIVE' } }),
      this.prisma.duel.count({ where: { createdAt: { gte: since }, botPersonaId: { not: null } } }),
      this.prisma.duel.count({ where: { status: 'FINISHED', botPersonaId: { not: null } } }),
      this.prisma.duel.count({ where: { status: 'FINISHED', botPersonaId: { not: null }, winner: 'A' } }),
      this.prisma.duel.count({ where: { status: 'FINISHED' } }),
      this.prisma.user.count({ where: { OR: [{ duelWins: { gt: 0 } }, { duelLosses: { gt: 0 } }, { duelDraws: { gt: 0 } }] } }),
      this.prisma.duel.count({ where: { mode: 'PAID', createdAt: { gte: since } } }),
      this.prisma.duel.count({ where: { mode: 'PAID', createdAt: { gte: since }, botPersonaId: { not: null } } }),
      this.prisma.duel.count({ where: { mode: 'PAID', status: 'FINISHED', botPersonaId: { not: null } } }),
      this.prisma.duel.count({ where: { mode: 'PAID', status: 'FINISHED', botPersonaId: { not: null }, winner: 'A' } }),
      this.prisma.botPersona.count({ where: { paidDormant: true } }),
      this.prisma.botPersona.count({ where: { active: true, paidDormant: false } }),
      this.prisma.botPersona.aggregate({ _sum: { coinBalance: true } }),
    ]);
    return {
      duelsLast24h: today,
      activeNow: active,
      botShareLast24h: today ? Math.round((bots / today) * 1000) / 10 : 0,
      humanWinRateVsBots: finishedVsBots ? Math.round((humanWinsVsBots / finishedVsBots) * 1000) / 10 : 0,
      totalFinished: total,
      players,
      paidDuelsLast24h: paidToday,
      paidBotShareLast24h: paidToday ? Math.round((paidBots / paidToday) * 1000) / 10 : 0,
      paidHumanWinRateVsBots: paidFinishedVsBots ? Math.round((paidHumanWinsVsBots / paidFinishedVsBots) * 1000) / 10 : 0,
      paidBotsActive: activeBots,
      paidBotsDormant: dormantBots,
      totalBotBalance: botBalanceSum._sum.coinBalance ?? 0,
    };
  }

  async recent() {
    const duels = await this.prisma.duel.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      omit: { paper: true, questionSnapshots: true, botSeed: true },
      include: { botPersona: { select: { name: true } } },
    });
    const ids = [...new Set(duels.flatMap((d) => [d.playerAId, d.playerBId]).filter(Boolean) as string[])];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true, email: true } });
    const byId = new Map(users.map((u) => [u.id, u]));
    return duels.map((d) => ({ ...d, playerA: byId.get(d.playerAId) ?? null, playerB: d.playerBId ? byId.get(d.playerBId) ?? null : null, isBot: !!d.botPersonaId }));
  }

  personas() {
    return this.prisma.botPersona.findMany({ orderBy: { createdAt: 'asc' }, include: { _count: { select: { duels: true } } } });
  }

  async savePersona(id: string | null, data: { name: string; city?: string | null; color: string; ratingMin: number; ratingMax: number; active: boolean; coinBalance?: number; paidDormant?: boolean }, actor: AuditActor) {
    const p = id ? await this.prisma.botPersona.update({ where: { id }, data }) : await this.prisma.botPersona.create({ data });
    await this.audit.log(actor, { action: id ? 'bot.update' : 'bot.create', entityType: 'BotPersona', entityId: p.id, after: p });
    return p;
  }

  async topUpBot(id: string, coins: number, actor: AuditActor) {
    const bot = await this.prisma.botPersona.findUnique({ where: { id } });
    if (!bot) throw new NotFoundException('Bot persona not found');
    const newBalance = Math.max(0, bot.coinBalance + coins);
    const updated = await this.prisma.botPersona.update({
      where: { id },
      data: {
        coinBalance: newBalance,
        paidDormant: newBalance <= 0,
      },
    });
    await this.audit.log(actor, {
      action: 'bot.topup',
      entityType: 'BotPersona',
      entityId: id,
      meta: { addedCoins: coins, newBalance },
    });
    return updated;
  }

  async topUpAllBots(coins: number, actor: AuditActor) {
    const updated = await this.prisma.botPersona.updateMany({
      data: {
        coinBalance: { increment: coins },
        paidDormant: false,
      },
    });
    await this.audit.log(actor, {
      action: 'bot.topup_all',
      entityType: 'BotPersona',
      entityId: 'all',
      meta: { addedCoins: coins, affected: updated.count },
    });
    return { ok: true, count: updated.count };
  }

  async deletePersona(id: string, actor: AuditActor) {
    const used = await this.prisma.duel.count({ where: { botPersonaId: id } });
    if (used) await this.prisma.botPersona.update({ where: { id }, data: { active: false } });
    else await this.prisma.botPersona.delete({ where: { id } });
    await this.audit.log(actor, { action: 'bot.delete', entityType: 'BotPersona', entityId: id, meta: { deactivatedInstead: !!used } });
    return { ok: true, deactivated: !!used };
  }

  async botConfig() {
    return this.config.get('duels.bots');
  }

  async updateBotConfig(patch: Partial<ConfigValue<'duels.bots'>>, actor: AuditActor, expectedVersion?: number) {
    const current = await this.config.get('duels.bots');
    const updated = { ...current, ...patch };
    await this.config.update('duels.bots', updated, actor, expectedVersion);
    return updated;
  }
}
