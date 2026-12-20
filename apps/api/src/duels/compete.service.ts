import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CompeteActivityDto,
  CompeteBootstrapDto,
  CompeteCosmeticDto,
  CompeteDailyChallengeDto,
  CompeteLeaderboardResponseDto,
  CompeteRatingHistoryPointDto,
  CompeteRecommendationDto,
  CompeteRivalryDto,
  CompeteSeasonDto,
  CompeteTaxonomyPreferenceDto,
  CompeteWeeklyCrownDto,
  DuelLeaderRowDto,
  DuelResultDetailDto,
  DuelResultQuestionReviewDto,
} from '@testwise/shared';
import { computeLevelProgress, CONFIG_REGISTRY, paiseToCoins, playersToTeamSize, resolveCompetitiveTier } from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { isMinor } from '../auth/user-mapper';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { TtlCache } from '../common/ttl-cache';
import { publicName } from '../engagement/engagement.services';
import { Account, LedgerService } from '../payments/ledger.service';
import { toCard } from '../tournaments/tournaments.service';
import { WalletService } from '../wallet/wallet.service';
import { CompetePolicyService } from './compete-policy.service';
import { tierFor } from './duel-logic';
import { DuelsService, type DuelQuestion } from './duels.service';
import { QuestionSelectionService } from './question-selection.service';

function istDateKey(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function nextWeeklyResetIso(now = new Date(), resetDayIst = 1): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const day = ist.getUTCDay();
  const delta = (resetDayIst - day + 7) % 7 || 7;
  const target = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + delta, 0, 0, 0) - 330 * 60_000);
  return target.toISOString();
}

export function lastWeeklyResetAt(now = new Date(), resetDayIst = 1): Date {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const day = ist.getUTCDay();
  const daysSinceReset = (day - resetDayIst + 7) % 7;
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - daysSinceReset, 0, 0, 0) - 330 * 60_000);
}

@Injectable()
export class CompeteService {
  /** Global public slices shared across all students (30s single-flight TTL; user progress overlaid separately). */
  private readonly sharedCatalog = new TtlCache(30_000, 32);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly duels: DuelsService,
    private readonly selection: QuestionSelectionService,
    private readonly policy: CompetePolicyService,
    private readonly wallet: WalletService,
    private readonly audit: AuditService,
    @Optional() private readonly ledger?: LedgerService,
  ) {}

  /** Load or initialize Compete taxonomy preferences from student onboarding. */
  async getPreferences(userId: string): Promise<CompeteTaxonomyPreferenceDto> {
    const [user, formatsCfg, flags] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          language: true,
          competePreferences: true,
          exams: { select: { examId: true }, orderBy: { examId: 'asc' }, take: 1 },
        },
      }),
      this.config.get('compete.formats').catch(() => null),
      this.config.get('features.flags').catch(() => null),
    ]);

    const saved = (user.competePreferences && typeof user.competePreferences === 'object'
      ? user.competePreferences
      : {}) as Partial<CompeteTaxonomyPreferenceDto>;

    const defaultExamId = saved.examId !== undefined ? saved.examId : (user.exams[0]?.examId ?? null);
    let language: 'EN' | 'HI' | 'BILINGUAL' = saved.language ?? (user.language === 'HI' ? 'HI' : 'EN');
    if (!flags?.hindiContent && language !== 'EN') language = 'EN';

    return {
      examId: defaultExamId,
      subjectId: saved.subjectId ?? null,
      chapterId: saved.chapterId ?? null,
      topicId: saved.topicId ?? null,
      subtopicId: saved.subtopicId ?? null,
      difficulty: saved.difficulty ?? null,
      language,
      format: (saved.format as CompeteTaxonomyPreferenceDto['format']) ?? 'QUICK_BATTLE',
      questionCount: saved.questionCount ?? formatsCfg?.defaultQuestionCount ?? 5,
    };
  }

  /** Save taxonomy preferences, cleanly resetting incompatible child taxonomy nodes. */
  async savePreferences(userId: string, input: Partial<CompeteTaxonomyPreferenceDto>): Promise<CompeteTaxonomyPreferenceDto> {
    const current = await this.getPreferences(userId);
    const next: CompeteTaxonomyPreferenceDto = {
      examId: input.examId !== undefined ? input.examId : current.examId,
      subjectId: input.subjectId !== undefined ? input.subjectId : current.subjectId,
      chapterId: input.chapterId !== undefined ? input.chapterId : current.chapterId,
      topicId: input.topicId !== undefined ? input.topicId : current.topicId,
      subtopicId: input.subtopicId !== undefined ? input.subtopicId : current.subtopicId,
      difficulty: input.difficulty !== undefined ? input.difficulty : current.difficulty,
      language: input.language ?? current.language,
      format: input.format ?? current.format,
      questionCount: input.questionCount ?? current.questionCount,
    };

    if (input.examId !== undefined && input.examId !== current.examId) {
      if (input.subjectId === undefined) next.subjectId = null;
      if (input.chapterId === undefined) next.chapterId = null;
      if (input.topicId === undefined) next.topicId = null;
      if (input.subtopicId === undefined) next.subtopicId = null;
    }
    if (input.subjectId !== undefined && input.subjectId !== current.subjectId) {
      if (input.chapterId === undefined) next.chapterId = null;
      if (input.topicId === undefined) next.topicId = null;
      if (input.subtopicId === undefined) next.subtopicId = null;
    }
    if (input.chapterId !== undefined && input.chapterId !== current.chapterId) {
      if (input.topicId === undefined) next.topicId = null;
      if (input.subtopicId === undefined) next.subtopicId = null;
    }
    if (input.topicId !== undefined && input.topicId !== current.topicId) {
      if (input.subtopicId === undefined) next.subtopicId = null;
    }

    // Validate relational hierarchy so orphaned nodes never persist
    if (next.subtopicId) {
      const st = await this.prisma.subtopic.findUnique({ where: { id: next.subtopicId }, select: { topicId: true } });
      if (!st || (next.topicId && st.topicId !== next.topicId)) next.subtopicId = null;
    }
    if (next.topicId) {
      const t = await this.prisma.topic.findUnique({ where: { id: next.topicId }, select: { subjectId: true, chapterId: true } });
      if (!t || (next.subjectId && t.subjectId !== next.subjectId) || (next.chapterId && t.chapterId && t.chapterId !== next.chapterId)) {
        next.topicId = null;
        next.subtopicId = null;
      }
    }
    if (next.chapterId) {
      const c = await this.prisma.chapter.findUnique({ where: { id: next.chapterId }, select: { subjectId: true } });
      if (!c || (next.subjectId && c.subjectId !== next.subjectId)) {
        next.chapterId = null;
        next.topicId = null;
        next.subtopicId = null;
      }
    }

    const flags = await this.config.get('features.flags').catch(() => null);
    if (!flags?.hindiContent && next.language !== 'EN') next.language = 'EN';

    await this.prisma.user.update({
      where: { id: userId },
      data: { competePreferences: next as unknown as Prisma.InputJsonValue },
    });
    return next;
  }

  async bootstrap(userId: string): Promise<CompeteBootstrapDto> {
    const [preferences, hubCfg, profile, eligibility, walletRes] = await Promise.all([
      this.getPreferences(userId),
      this.config.get('compete.hub').catch(() => null),
      this.duels.profile(userId),
      this.policy.evaluateUser(userId),
      this.wallet.wallet(userId).catch(() => null),
    ]);

    const recentLimit = Math.max(3, Math.min(20, hubCfg?.recentActivityLimit ?? 5));
    const dateKey = istDateKey();

    const [
      availability,
      dailyChallengeMeta,
      weeklyCrownRows,
      activeSeasonRow,
      activeDuelRow,
      pendingChallengesRows,
      activePaidRoomRow,
      upcomingRegRows,
      recentResults,
      rivalryRows,
      cosmeticRows,
      ownedCosmetics,
      userEquipped,
      featuredTournamentRow,
    ] = await Promise.all([
      this.selection.getAvailability(preferences),
      this.prisma.dailyChallenge
        ? this.sharedCatalog.get(`daily:${dateKey}`, () =>
            this.prisma.dailyChallenge
              .findFirst({
                where: { dateKey, active: true },
                include: { subject: { select: { nameEn: true, nameHi: true } } },
              })
              .catch(() => null),
          )
        : Promise.resolve(null),
      this.prisma.weeklyTopicCrown
        ? this.sharedCatalog.get('crowns:8', () =>
            this.prisma.weeklyTopicCrown
              .findMany({
                orderBy: [{ awardedAt: 'desc' }, { rating: 'desc' }],
                take: 8,
                include: {
                  subject: { select: { nameEn: true, nameHi: true } },
                  user: { select: { displayName: true, avatarUrl: true } },
                },
              })
              .catch(() => []),
          )
        : Promise.resolve([]),
      this.prisma.competeSeason
        ? this.sharedCatalog.get('season:active', () =>
            this.prisma.competeSeason
              .findFirst({
                where: { active: true, endsAt: { gt: new Date() } },
                orderBy: { startsAt: 'desc' },
              })
              .catch(() => null),
          )
        : Promise.resolve(null),
      this.prisma.duel.findFirst({
        where: { OR: [{ playerAId: userId }, { playerBId: userId }], status: 'ACTIVE' },
        orderBy: { startedAt: 'desc' },
        omit: { paper: true, questionSnapshots: true },
        include: {
          exam: { select: { nameEn: true } },
          subject: { select: { nameEn: true } },
          botPersona: { select: { name: true } },
        },
      }),
      this.prisma.duel.findMany({
        where: { playerAId: userId, mode: 'FRIEND', status: 'WAITING', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        orderBy: { createdAt: 'desc' },
        take: 3,
        omit: { paper: true, questionSnapshots: true },
        include: {
          exam: { select: { nameEn: true } },
          subject: { select: { nameEn: true } },
          topic: { select: { nameEn: true } },
        },
      }),
      this.prisma.duelRoom.findFirst({
        where: {
          OR: [
            { playerAId: userId },
            { playerBId: userId },
            ...(this.prisma.duelRoomSeat ? [{ seats: { some: { userId } } }] : []),
          ],
          status: { in: ['WAITING', 'MATCHED', 'ACTIVE'] },
        },
        include: {
          offer: { select: { id: true, titleEn: true } },
          ...(this.prisma.duelRoomSeat ? { seats: { where: { userId }, select: { side: true } } } : {}),
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.registration.findMany({
        where: {
          userId,
          status: 'CONFIRMED',
          tournament: { status: { in: ['REG_OPEN', 'REG_CLOSED', 'LIVE', 'SCHEDULED'] } },
        },
        include: { tournament: true },
        orderBy: { tournament: { startsAt: 'asc' } },
        take: 3,
      }),
      this.duels.history(userId, { take: recentLimit }),
      this.prisma.friendRivalry
        ? this.prisma.friendRivalry.findMany({
            where: { OR: [{ userLowId: userId }, { userHighId: userId }] },
            orderBy: { lastPlayedAt: 'desc' },
            take: 8,
            include: {
              userLow: { select: { id: true, displayName: true, avatarUrl: true, duelRating: true } },
              userHigh: { select: { id: true, displayName: true, avatarUrl: true, duelRating: true } },
            },
          }).catch(() => [])
        : Promise.resolve([]),
      this.prisma.cosmeticItem
        ? this.sharedCatalog.get('cosmetics:active', () =>
            this.prisma.cosmeticItem.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { coinPrice: 'asc' }] }).catch(() => []),
          )
        : Promise.resolve([]),
      this.prisma.userCosmetic
        ? this.prisma.userCosmetic.findMany({ where: { userId } }).catch(() => [])
        : Promise.resolve([]),
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { equippedFrameId: true, equippedTitleId: true, equippedAvatarThemeId: true, equippedTwiCostumeId: true },
      }),
      this.sharedCatalog.get('tournament:featured', () =>
        this.prisma.tournament.findFirst({
          where: { status: { in: ['LIVE', 'REG_OPEN', 'SCHEDULED'] } },
          orderBy: [{ featured: 'desc' }, { startsAt: 'asc' }],
          include: {
            exam: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
            subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
            chapter: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
            topic: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
            sponsor: { select: { id: true, slug: true, name: true, logoUrl: true } },
            _count: { select: { registrations: { where: { status: 'CONFIRMED' } } } },
          },
        }),
      ),
    ]);

    const dailyProgressRow =
      dailyChallengeMeta && this.prisma.dailyChallengeProgress
        ? await this.prisma.dailyChallengeProgress
            .findUnique({ where: { challengeId_userId: { challengeId: dailyChallengeMeta.id, userId } } })
            .catch(() => null)
        : null;
    const dailyChallengeRow = dailyChallengeMeta
      ? { ...dailyChallengeMeta, progress: dailyProgressRow ? [dailyProgressRow] : [] }
      : null;

    let activeDuelOppName = 'Opponent';
    if (activeDuelRow) {
      const oppId = activeDuelRow.playerAId === userId ? activeDuelRow.playerBId : activeDuelRow.playerAId;
      if (oppId) activeDuelOppName = (await this.duels.displayName(oppId).catch(() => ({ name: 'Opponent' }))).name;
      else if (activeDuelRow.botPersona?.name) activeDuelOppName = activeDuelRow.botPersona.name;
    }

    const dailyChallenge: CompeteDailyChallengeDto | null = dailyChallengeRow
      ? {
          id: dailyChallengeRow.id,
          dateKey: dailyChallengeRow.dateKey,
          titleEn: dailyChallengeRow.titleEn,
          titleHi: dailyChallengeRow.titleHi,
          descriptionEn: dailyChallengeRow.descriptionEn,
          descriptionHi: dailyChallengeRow.descriptionHi,
          examId: dailyChallengeRow.examId,
          subjectId: dailyChallengeRow.subjectId,
          subjectNameEn: dailyChallengeRow.subject?.nameEn ?? null,
          subjectNameHi: dailyChallengeRow.subject?.nameHi ?? null,
          chapterId: dailyChallengeRow.chapterId,
          topicId: dailyChallengeRow.topicId,
          difficulty: dailyChallengeRow.difficulty,
          targetCount: dailyChallengeRow.targetCount,
          metric: dailyChallengeRow.metric,
          rewardXp: dailyChallengeRow.xpReward,
          rewardTitleEn: dailyChallengeRow.badgeLabelEn,
          rewardTitleHi: dailyChallengeRow.badgeLabelHi,
          completedCount: dailyChallengeRow.progress[0]?.progress ?? 0,
          completed: dailyChallengeRow.progress[0]?.completed ?? false,
          completedAt: dailyChallengeRow.progress[0]?.completedAt?.toISOString() ?? null,
        }
      : null;

    const weeklyCrowns: CompeteWeeklyCrownDto[] = weeklyCrownRows.map((c) => ({
      id: c.id,
      weekKey: c.weekKey,
      subjectId: c.subjectId,
      subjectNameEn: c.subject.nameEn,
      subjectNameHi: c.subject.nameHi,
      userId: c.userId,
      displayName: c.user.displayName,
      avatarUrl: c.user.avatarUrl,
      titleEn: c.titleEn,
      titleHi: c.titleHi,
      wins: c.winsCount,
      matchesPlayed: c.matchesCount,
      accuracyPct: Math.round(c.accuracy * 10) / 10,
      isMe: c.userId === userId,
    }));

    let activeSeason: CompeteSeasonDto | null = null;
    if (activeSeasonRow && this.prisma.seasonStanding) {
      const standing = await this.prisma.seasonStanding.findUnique({
        where: { seasonId_userId: { seasonId: activeSeasonRow.id, userId } },
      }).catch(() => null);
      const standingPlayed = standing ? standing.wins + standing.losses + standing.draws : 0;
      const seasonRank =
        standing && standingPlayed > 0
          ? (await this.prisma.seasonStanding.count({
              where: {
                seasonId: activeSeasonRow.id,
                user: { deletedAt: null, status: 'ACTIVE' },
                AND: [
                  { OR: [{ wins: { gt: 0 } }, { losses: { gt: 0 } }, { draws: { gt: 0 } }] },
                  {
                    OR: [
                      { rating: { gt: standing.rating } },
                      { rating: standing.rating, wins: { gt: standing.wins } },
                    ],
                  },
                ],
              },
            })) + 1
          : null;
      const rewardsCfg = (activeSeasonRow.rewardsConfig ?? {}) as { passPriceCoins?: number; certificateEnabled?: boolean };
      const passOwned = ownedCosmetics.some((uc) => {
        const item = cosmeticRows.find((ci) => ci.id === uc.cosmeticId);
        return item && item.seasonId === activeSeasonRow.id && item.isSeasonPass;
      });
      activeSeason = {
        id: activeSeasonRow.id,
        slug: activeSeasonRow.slug,
        titleEn: activeSeasonRow.nameEn,
        titleHi: activeSeasonRow.nameHi,
        startsAt: activeSeasonRow.startsAt.toISOString(),
        endsAt: activeSeasonRow.endsAt.toISOString(),
        active: activeSeasonRow.active,
        passPriceCoins: rewardsCfg.passPriceCoins ?? 299,
        certificateEnabled: rewardsCfg.certificateEnabled ?? true,
        myStanding: standing
          ? {
              rating: standing.rating,
              highestRating: standing.peakRating,
              wins: standing.wins,
              losses: standing.losses,
              draws: standing.draws,
              xp: standing.xpEarned,
              hasSeasonPass: passOwned,
              rank: seasonRank,
            }
          : null,
      };
    }

    const rivalries: CompeteRivalryDto[] = rivalryRows.map((r) => {
      const meLow = r.userLowId === userId;
      const opp = meLow ? r.userHigh : r.userLow;
      const sbRaw = (r.subjectBreakdown ?? {}) as Record<string, { lowWins?: number; highWins?: number; draws?: number }>;
      const subjectBreakdown: Record<string, { wins: number; losses: number; draws: number }> = {};
      for (const [sid, val] of Object.entries(sbRaw)) {
        subjectBreakdown[sid] = {
          wins: meLow ? (val.lowWins ?? 0) : (val.highWins ?? 0),
          losses: meLow ? (val.highWins ?? 0) : (val.lowWins ?? 0),
          draws: val.draws ?? 0,
        };
      }
      return {
        opponentUserId: opp.id,
        opponentName: opp.displayName,
        opponentAvatarUrl: opp.avatarUrl,
        opponentRating: opp.duelRating,
        matchesPlayed: r.matchesPlayed,
        wins: meLow ? r.lowWins : r.highWins,
        losses: meLow ? r.highWins : r.lowWins,
        draws: r.draws,
        lastDuelAt: r.lastPlayedAt?.toISOString() ?? null,
        subjectBreakdown,
      };
    });

    const ownedMap = new Map(ownedCosmetics.map((o) => [o.cosmeticId, o]));
    const cosmetics: CompeteCosmeticDto[] = cosmeticRows.map((c) => {
      const o = ownedMap.get(c.id);
      const eqMatch =
        userEquipped.equippedFrameId === c.id ||
        userEquipped.equippedTitleId === c.id ||
        userEquipped.equippedAvatarThemeId === c.id ||
        userEquipped.equippedTwiCostumeId === c.id;
      return {
        id: c.id,
        slug: c.slug,
        category: c.category,
        titleEn: c.titleEn,
        titleHi: c.titleHi,
        descriptionEn: c.descriptionEn,
        descriptionHi: c.descriptionHi,
        previewColor: c.previewColor,
        assetKey: c.assetKey,
        priceCoins: c.coinPrice,
        seasonPassOnly: c.isSeasonPass,
        owned: Boolean(o),
        equipped: Boolean(o?.equipped || eqMatch),
      };
    });

    const activity: CompeteActivityDto = {
      activeDuel: activeDuelRow
        ? {
            id: activeDuelRow.id,
            status: activeDuelRow.status,
            format: activeDuelRow.format,
            isPaid: activeDuelRow.mode === 'PAID',
            examNameEn: activeDuelRow.exam?.nameEn ?? null,
            subjectNameEn: activeDuelRow.subject?.nameEn ?? null,
            opponentName: activeDuelOppName,
            startedAt: activeDuelRow.startedAt?.toISOString() ?? null,
          }
        : null,
      pendingChallenges: pendingChallengesRows.map((c) => ({
        id: c.id,
        inviteCode: c.inviteCode ?? '',
        format: c.format,
        questionCount: c.questionCount,
        difficulty: c.difficulty,
        language: c.language,
        ranked: c.ranked,
        examNameEn: c.exam?.nameEn ?? null,
        subjectNameEn: c.subject?.nameEn ?? null,
        topicNameEn: c.topic?.nameEn ?? null,
        expiresAt: c.expiresAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
      })),
      activePaidRoom: activePaidRoomRow
        ? {
            roomId: activePaidRoomRow.id,
            offerId: activePaidRoomRow.offer.id,
            titleEn: activePaidRoomRow.offer.titleEn,
            status: activePaidRoomRow.status,
            teamSize: playersToTeamSize((activePaidRoomRow as { teamSize?: number }).teamSize ?? 1),
            startsAt: (activePaidRoomRow as { startsAt?: Date | null }).startsAt?.toISOString() ?? null,
            side: ((activePaidRoomRow as { seats?: Array<{ side: string }> }).seats?.[0]?.side as 'A' | 'B' | undefined) ?? (activePaidRoomRow.playerAId === userId ? 'A' : activePaidRoomRow.playerBId === userId ? 'B' : undefined),
            duelId: activePaidRoomRow.duelId,
            waitingUntil: activePaidRoomRow.waitingUntil?.toISOString() ?? null,
          }
        : null,
      upcomingRegisteredTournaments: upcomingRegRows.map((r) => ({
        id: r.tournament.id,
        slug: r.tournament.slug,
        titleEn: r.tournament.titleEn,
        titleHi: r.tournament.titleHi,
        status: r.tournament.status,
        startsAt: r.tournament.startsAt.toISOString(),
        endsAt: r.tournament.endsAt.toISOString(),
      })),
      recentResults,
    };

    return {
      preferences,
      availability,
      profile,
      dailyChallenge,
      weeklyCrowns,
      activeSeason,
      activity,
      rivalries,
      cosmetics,
      eligibility: {
        quizBattleAllowed: eligibility.quizBattleAllowed,
        quizBattleReasonEn: eligibility.quizBattleReasonEn,
        quizBattleReasonHi: eligibility.quizBattleReasonHi,
        stakeDuelAllowed: eligibility.stakeDuelAllowed,
        stakeDuelReasonEn: eligibility.stakeDuelReasonEn,
        stakeDuelReasonHi: eligibility.stakeDuelReasonHi,
        jurisdictionCode: eligibility.jurisdictionCode,
        ageVerified: eligibility.ageVerified,
        isMinor: eligibility.isMinor,
      },
      wallet: walletRes
        ? {
            available: true,
            totalCoins: Number.isFinite(walletRes.available) ? walletRes.available : 0,
            earnedCoins: Number.isFinite(walletRes.earned) ? walletRes.earned : 0,
            purchasedCoins: Number.isFinite(walletRes.purchased) ? walletRes.purchased : 0,
            promoCoins: 0,
          }
        : {
            available: false,
            totalCoins: null,
            earnedCoins: null,
            purchasedCoins: null,
            promoCoins: null,
          },
      featuredTournament: featuredTournamentRow ? toCard(featuredTournamentRow) : null,
    };
  }

  async stats(userId: string) {
    const [profile, historyRows, crowns, standingRows] = await Promise.all([
      this.duels.profile(userId),
      this.prisma.ratingHistory
        ? this.prisma.ratingHistory.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 40,
            include: { subject: { select: { nameEn: true } } },
          })
        : Promise.resolve([]),
      this.prisma.weeklyTopicCrown
        ? this.prisma.weeklyTopicCrown.findMany({
            where: { userId },
            orderBy: { awardedAt: 'desc' },
            take: 10,
            include: { subject: { select: { nameEn: true, nameHi: true } } },
          })
        : Promise.resolve([]),
      this.prisma.seasonStanding
        ? this.prisma.seasonStanding.findMany({
            where: { userId },
            orderBy: { updatedAt: 'desc' },
            take: 6,
            include: { season: { select: { id: true, slug: true, nameEn: true, nameHi: true } } },
          })
        : Promise.resolve([]),
    ]);

    const ratingHistory: CompeteRatingHistoryPointDto[] = historyRows.map((h) => ({
      id: h.id,
      duelId: h.duelId,
      subjectId: h.subjectId,
      subjectNameEn: h.subject?.nameEn ?? null,
      ratingBefore: h.ratingBefore,
      ratingAfter: h.ratingAfter,
      delta: h.delta,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    }));

    return {
      profile,
      ratingHistory,
      crowns: crowns.map((c) => ({
        id: c.id,
        weekKey: c.weekKey,
        subjectId: c.subjectId,
        subjectNameEn: c.subject.nameEn,
        titleEn: c.titleEn,
        accuracyPct: Math.round(c.accuracy * 10) / 10,
        wins: c.winsCount,
      })),
      seasons: standingRows.map((st) => ({
        seasonId: st.seasonId,
        slug: st.season.slug,
        nameEn: st.season.nameEn,
        rating: st.rating,
        peakRating: st.peakRating,
        wins: st.wins,
        losses: st.losses,
        draws: st.draws,
        xpEarned: st.xpEarned,
        finalRank: st.finalRank,
      })),
    };
  }

  /** Paginated, server-ranked leaderboard across overall, exam, subject, weekly, seasonal, friends & institution scopes. */
  async leaderboard(
    userId: string,
    opts: {
      category?: 'overall' | 'exam' | 'subject' | 'weekly' | 'seasonal' | 'friends' | 'institution';
      examId?: string | null;
      subjectId?: string | null;
      seasonId?: string | null;
      page?: number;
      pageSize?: number;
    },
  ): Promise<CompeteLeaderboardResponseDto> {
    const category = opts.category ?? 'overall';
    const page = Math.max(1, Number(opts.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(opts.pageSize) || 20));
    const [duelSettings, formatsCfg, progCfg, coinsCfg, resPolicy, ageCfg, me] = await Promise.all([
      this.duels.settings(),
      this.config.get('compete.formats').catch(() => null),
      Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null),
      Promise.resolve(this.config.get?.('gamification.coins')).catch(() => null),
      this.config.get('results.policy'),
      this.config.get('policy.age'),
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          displayName: true,
          avatarUrl: true,
          xp: true,
          duelRating: true,
          duelWins: true,
          duelLosses: true,
          duelDraws: true,
          institutionName: true,
          dateOfBirth: true,
          audience: true,
          referredById: true,
          equippedFrameId: true,
          equippedTitleId: true,
        },
      }),
    ]);

    const xpPerLevel = coinsCfg?.xpPerLevel ?? CONFIG_REGISTRY['gamification.coins'].default.xpPerLevel;
    const minMatches = Math.max(1, formatsCfg?.leaderboardMinMatches ?? 1);
    const provisionalThresh = formatsCfg?.provisionalMatchThreshold ?? 5;
    const minorMask = (u: { displayName: string; dateOfBirth: Date | null; audience: 'SCHOOL' | 'EXAM' | null }) =>
      publicName(u.displayName, isMinor(u, ageCfg.adultAge), resPolicy.hideMinorNames);

    const frameIds = new Map<string, string | null>();
    const titleEnIds = new Map<string, string | null>();
    const attachCosmetics = async (userIds: string[]) => {
      if (!userIds.length || !this.prisma.cosmeticItem) return;
      const users = await this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, equippedFrameId: true, equippedTitleId: true },
      });
      const cid = [...new Set(users.flatMap((u) => [u.equippedFrameId, u.equippedTitleId]).filter(Boolean) as string[])];
      if (!cid.length) return;
      const items = await this.prisma.cosmeticItem.findMany({ where: { id: { in: cid } } });
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const u of users) {
        frameIds.set(u.id, u.equippedFrameId ? (byId.get(u.equippedFrameId)?.previewColor ?? null) : null);
        titleEnIds.set(u.id, u.equippedTitleId ? (byId.get(u.equippedTitleId)?.titleEn ?? null) : null);
      }
    };

    const toRow = (
      rank: number,
      u: { id: string; displayName: string; avatarUrl: string | null; xp?: number | null; dateOfBirth: Date | null; audience: 'SCHOOL' | 'EXAM' | null },
      rating: number,
      wins: number,
      losses: number,
      played: number,
    ): DuelLeaderRowDto => {
      const resolvedTier = resolveCompetitiveTier(rating, duelSettings.tiers, {
        divisionsEnabled: progCfg?.divisionsEnabled ?? true,
        divisionsPerTier: progCfg?.divisionsPerTier ?? 3,
        rank: rank > 0 ? rank : null,
        grandmasterTopN: progCfg?.grandmasterTopN ?? 50,
        heroicMinRating: progCfg?.heroicMinRating ?? 2050,
      });
      const levelInfo = computeLevelProgress(u.xp ?? 0, xpPerLevel, progCfg?.levelTitles);
      return {
        rank,
        userId: u.id,
        name: minorMask(u),
        avatarUrl: u.avatarUrl,
        frameColor: frameIds.get(u.id) ?? null,
        titleEn: titleEnIds.get(u.id) ?? null,
        rating,
        tier: resolvedTier.majorName,
        displayTier: resolvedTier.displayLabel,
        tierColor: resolvedTier.color,
        level: levelInfo.level,
        wins,
        losses,
        matchesPlayed: played,
        isProvisional: played < provisionalThresh,
        isMe: u.id === userId,
      };
    };

    if (category === 'subject' && opts.subjectId && this.prisma.subjectRating) {
      const subjectWhere: Prisma.SubjectRatingWhereInput = {
        subjectId: opts.subjectId,
        matchesPlayed: { gte: minMatches },
        user: { deletedAt: null, status: 'ACTIVE' },
      };
      const [totalQualified, rows, mySubjectRow] = await Promise.all([
        this.prisma.subjectRating.count({ where: subjectWhere }),
        this.prisma.subjectRating.findMany({
          where: subjectWhere,
          orderBy: [{ rating: 'desc' }, { wins: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: { user: { select: { id: true, displayName: true, avatarUrl: true, xp: true, dateOfBirth: true, audience: true } } },
        }),
        this.prisma.subjectRating.findUnique({ where: { userId_subjectId: { userId, subjectId: opts.subjectId } } }),
      ]);
      await attachCosmetics([userId, ...rows.map((r) => r.userId)]);
      const myQualified = Boolean(mySubjectRow && mySubjectRow.matchesPlayed >= minMatches);
      const myRank = myQualified && mySubjectRow
        ? (await this.prisma.subjectRating.count({
            where: {
              ...subjectWhere,
              OR: [
                { rating: { gt: mySubjectRow.rating } },
                { rating: mySubjectRow.rating, wins: { gt: mySubjectRow.wins } },
              ],
            },
          })) + 1
        : null;
      return {
        category,
        examId: opts.examId ?? null,
        subjectId: opts.subjectId,
        seasonId: null,
        qualificationMinMatches: minMatches,
        resetAt: null,
        totalQualified,
        page,
        pageSize,
        items: rows.map((r, idx) => toRow((page - 1) * pageSize + idx + 1, r.user, r.rating, r.wins, r.losses, r.matchesPlayed)),
        me: {
          ...toRow(myRank ?? 0, me, mySubjectRow?.rating ?? duelSettings.startingRating, mySubjectRow?.wins ?? 0, mySubjectRow?.losses ?? 0, mySubjectRow?.matchesPlayed ?? 0),
          qualified: myQualified,
          matchesNeeded: Math.max(0, minMatches - (mySubjectRow?.matchesPlayed ?? 0)),
        },
      };
    }

    if (category === 'seasonal' && this.prisma.seasonStanding) {
      const season = opts.seasonId
        ? await this.prisma.competeSeason.findUnique({ where: { id: opts.seasonId } })
        : await this.prisma.competeSeason.findFirst({ where: { active: true }, orderBy: { startsAt: 'desc' } });
      if (!season) {
        return {
          category, examId: null, subjectId: null, seasonId: null, qualificationMinMatches: minMatches,
          resetAt: null, totalQualified: 0, page, pageSize, items: [], me: null,
        };
      }
      const sWhere: Prisma.SeasonStandingWhereInput = {
        seasonId: season.id,
        OR: [{ wins: { gt: 0 } }, { losses: { gt: 0 } }, { draws: { gt: 0 } }],
        user: { deletedAt: null, status: 'ACTIVE' },
      };
      const [totalQualified, rows, myRow] = await Promise.all([
        this.prisma.seasonStanding.count({ where: sWhere }),
        this.prisma.seasonStanding.findMany({
          where: sWhere,
          orderBy: [{ rating: 'desc' }, { wins: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: { user: { select: { id: true, displayName: true, avatarUrl: true, xp: true, dateOfBirth: true, audience: true } } },
        }),
        this.prisma.seasonStanding.findUnique({ where: { seasonId_userId: { seasonId: season.id, userId } } }),
      ]);
      await attachCosmetics([userId, ...rows.map((r) => r.userId)]);
      const myPlayed = (myRow?.wins ?? 0) + (myRow?.losses ?? 0) + (myRow?.draws ?? 0);
      const myQualified = myPlayed >= 1;
      const myRank =
        myQualified && myRow
          ? (await this.prisma.seasonStanding.count({
              where: {
                ...sWhere,
                AND: [
                  {
                    OR: [
                      { rating: { gt: myRow.rating } },
                      { rating: myRow.rating, wins: { gt: myRow.wins } },
                    ],
                  },
                ],
              },
            })) + 1
          : null;
      return {
        category,
        examId: null,
        subjectId: null,
        seasonId: season.id,
        qualificationMinMatches: 1,
        resetAt: season.endsAt.toISOString(),
        totalQualified,
        page,
        pageSize,
        items: rows.map((r, idx) => toRow((page - 1) * pageSize + idx + 1, r.user, r.rating, r.wins, r.losses, r.wins + r.losses + r.draws)),
        me: {
          ...toRow(myRank ?? 0, me, myRow?.rating ?? duelSettings.startingRating, myRow?.wins ?? 0, myRow?.losses ?? 0, myPlayed),
          qualified: myQualified,
          matchesNeeded: Math.max(0, 1 - myPlayed),
        },
      };
    }

    if (category === 'weekly') {
      const now = new Date();
      const weeklyResetDayIst = formatsCfg?.leaderboard?.weeklyResetDayIst ?? 1;
      const weekStart = lastWeeklyResetAt(now, weeklyResetDayIst);
      const statsByUser = new Map<string, { rating: number; wins: number; losses: number; draws: number }>();
      const bump = (uid: string, won: boolean, lost: boolean, draw: boolean, after: number | null) => {
        const cur = statsByUser.get(uid) ?? { rating: after ?? duelSettings.startingRating, wins: 0, losses: 0, draws: 0 };
        statsByUser.set(uid, {
          rating: after ?? cur.rating,
          wins: cur.wins + (won ? 1 : 0),
          losses: cur.losses + (lost ? 1 : 0),
          draws: cur.draws + (draw ? 1 : 0),
        });
      };

      const batchSize = 2000;
      let cursorId: string | undefined;
      while (true) {
        const batch = await this.prisma.duel.findMany({
          where: { status: 'FINISHED', finishedAt: { gte: weekStart }, ranked: true },
          orderBy: [{ finishedAt: 'asc' }, { id: 'asc' }],
          take: batchSize,
          ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
          select: {
            id: true,
            playerAId: true,
            playerBId: true,
            winner: true,
            ratingABefore: true,
            ratingAAfter: true,
            ratingBBefore: true,
            ratingBAfter: true,
          },
        });
        for (const d of batch) {
          bump(d.playerAId, d.winner === 'A', d.winner === 'B', d.winner === 'DRAW', d.ratingAAfter ?? d.ratingABefore);
          if (d.playerBId) bump(d.playerBId, d.winner === 'B', d.winner === 'A', d.winner === 'DRAW', d.ratingBAfter ?? d.ratingBBefore);
        }
        if (batch.length < batchSize) break;
        cursorId = batch[batch.length - 1]?.id;
        if (!cursorId) break;
      }

      const qualifiedIds = [...statsByUser.keys()];
      const usersList = qualifiedIds.length
        ? await this.prisma.user.findMany({
            where: { id: { in: qualifiedIds }, deletedAt: null, status: 'ACTIVE' },
            select: { id: true, displayName: true, avatarUrl: true, xp: true, dateOfBirth: true, audience: true },
          })
        : [];
      const sorted = usersList
        .map((u) => {
          const st = statsByUser.get(u.id)!;
          return { u, ...st, played: st.wins + st.losses + st.draws };
        })
        .sort((a, b) => b.wins - a.wins || b.rating - a.rating);
      const slice = sorted.slice((page - 1) * pageSize, page * pageSize);
      await attachCosmetics([userId, ...slice.map((s) => s.u.id)]);
      const myIdx = sorted.findIndex((s) => s.u.id === userId);
      const mySt = statsByUser.get(userId);
      return {
        category,
        examId: null,
        subjectId: null,
        seasonId: null,
        qualificationMinMatches: 1,
        resetAt: nextWeeklyResetIso(now, weeklyResetDayIst),
        totalQualified: sorted.length,
        page,
        pageSize,
        items: slice.map((s, idx) => toRow((page - 1) * pageSize + idx + 1, s.u, s.rating, s.wins, s.losses, s.played)),
        me: {
          ...toRow(myIdx >= 0 ? myIdx + 1 : 0, me, mySt?.rating ?? me.duelRating, mySt?.wins ?? 0, mySt?.losses ?? 0, mySt ? mySt.wins + mySt.losses + mySt.draws : 0),
          qualified: myIdx >= 0,
          matchesNeeded: myIdx >= 0 ? 0 : 1,
        },
      };
    }

    // Overall / Exam / Friends / Institution user table ranking (always server-ranked)
    let friendIds: string[] = [];
    if (category === 'friends') {
      const [refs, rivals] = await Promise.all([
        this.prisma.user.findMany({ where: { referredById: userId, deletedAt: null }, select: { id: true } }),
        this.prisma.friendRivalry
          ? this.prisma.friendRivalry.findMany({
              where: { OR: [{ userLowId: userId }, { userHighId: userId }] },
              select: { userLowId: true, userHighId: true },
            }).catch(() => [])
          : Promise.resolve([]),
      ]);
      friendIds = [
        userId,
        ...(me.referredById ? [me.referredById] : []),
        ...refs.map((r) => r.id),
        ...rivals.map((rv) => (rv.userLowId === userId ? rv.userHighId : rv.userLowId)),
      ];
    }

    const baseWhere: Prisma.UserWhereInput = {
      deletedAt: null,
      status: 'ACTIVE',
      ...(category === 'friends' ? { id: { in: [...new Set(friendIds)] } } : {}),
      ...(category === 'institution' && me.institutionName ? { institutionName: me.institutionName } : {}),
      ...(category === 'exam' && opts.examId ? { exams: { some: { examId: opts.examId } } } : {}),
      ...(category !== 'friends' ? { OR: [{ duelWins: { gt: 0 } }, { duelLosses: { gt: 0 } }, { duelDraws: { gt: 0 } }] } : {}),
    };

    if (category === 'institution' && !me.institutionName) {
      return {
        category, examId: null, subjectId: null, seasonId: null, qualificationMinMatches: minMatches,
        resetAt: null, totalQualified: 0, page, pageSize, items: [], me: null,
      };
    }

    const [totalQualified, rows] = await Promise.all([
      this.prisma.user.count({ where: baseWhere }),
      this.prisma.user.findMany({
        where: baseWhere,
        orderBy: [{ duelRating: 'desc' }, { duelWins: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, displayName: true, avatarUrl: true, xp: true, duelRating: true, duelWins: true, duelLosses: true, duelDraws: true, dateOfBirth: true, audience: true },
      }),
    ]);
    await attachCosmetics([userId, ...rows.map((r) => r.id)]);
    const myPlayed = me.duelWins + me.duelLosses + me.duelDraws;
    const myQualified = myPlayed > 0 || category === 'friends';
    const myRank = myQualified
      ? (await this.prisma.user.count({
          where: {
            AND: [
              baseWhere,
              {
                OR: [
                  { duelRating: { gt: me.duelRating } },
                  { duelRating: me.duelRating, duelWins: { gt: me.duelWins } },
                ],
              },
            ],
          },
        })) + 1
      : null;

    return {
      category,
      examId: opts.examId ?? null,
      subjectId: opts.subjectId ?? null,
      seasonId: null,
      qualificationMinMatches: 1,
      resetAt: null,
      totalQualified,
      page,
      pageSize,
      items: rows.map((u, i) => toRow((page - 1) * pageSize + i + 1, u, u.duelRating, u.duelWins, u.duelLosses, u.duelWins + u.duelLosses + u.duelDraws)),
      me: {
        ...toRow(myRank ?? 0, me, me.duelRating, me.duelWins, me.duelLosses, myPlayed),
        qualified: myQualified,
        matchesNeeded: myQualified ? 0 : 1,
      },
    };
  }

  /** Complete post-battle analysis, weak topics, solutions, Practice Engine sync & 1 relevant recommendation. */
  async duelResultDetail(duelId: string, userId: string): Promise<DuelResultDetailDto> {
    const duel = await this.prisma.duel.findUnique({
      where: { id: duelId },
      include: {
        answers: { orderBy: { questionIndex: 'asc' } },
        ...(this.prisma.duelParticipant ? { participants: { orderBy: { slotNumber: 'asc' } } } : {}),
        exam: { select: { id: true, nameEn: true, nameHi: true } },
        subject: { select: { id: true, nameEn: true, nameHi: true } },
        chapter: { select: { id: true, nameEn: true, nameHi: true } },
        topic: { select: { id: true, nameEn: true, nameHi: true } },
        botPersona: { select: { name: true, color: true } },
      },
    });
    const duelParticipants = ((duel as { participants?: Array<{ id: string; side: string; slotNumber: number; userId: string | null; botPersonaId: string | null; score: number; correctCount: number; totalTimeMs: number }> } | null)?.participants ?? []);
    const myParticipant = duelParticipants.find((p) => p.userId === userId);
    if (!duel || (duel.playerAId !== userId && duel.playerBId !== userId && !myParticipant)) {
      throw new NotFoundException('Battle result not found');
    }

    if (duel.status === 'FINISHED') {
      await this.duels.syncDuelTopicMastery(duel.id).catch(() => undefined);
    }

    const teamPlayers = Math.max(1, Math.min(4, (duel as { teamSize?: number }).teamSize ?? 1));
    const mine: 'A' | 'B' = myParticipant?.side === 'B' || (!myParticipant && duel.playerBId === userId) ? 'B' : 'A';
    const oppSide: 'A' | 'B' = mine === 'A' ? 'B' : 'A';
    const settings = await this.duels.settings();
    const oppUserId = mine === 'A' ? duel.playerBId : duel.playerAId;
    const oppInfo = oppUserId
      ? await this.duels.displayName(oppUserId)
      : {
          name: duel.botPersona?.name ?? 'Opponent',
          rating: duel.botRating ?? settings.startingRating,
          avatarUrl: null,
          frameColor: null,
          titleEn: null,
          titleHi: null,
          isProvisional: false,
        };

    const participantUserIds = [...new Set(duelParticipants.map((p) => p.userId).filter(Boolean) as string[])];
    const participantProfiles = new Map<string, Awaited<ReturnType<DuelsService['displayName']>>>();
    await Promise.all(
      participantUserIds.map(async (uid) => {
        participantProfiles.set(uid, await this.duels.displayName(uid));
      }),
    );

    const rawQuestions = (Array.isArray(duel.questionSnapshots) && duel.questionSnapshots.length > 0
      ? duel.questionSnapshots
      : Array.isArray(duel.paper)
        ? duel.paper
        : []) as unknown as DuelQuestion[];

    const qIds = rawQuestions.map((q) => q.id).filter(Boolean);
    const [dbQuestions, previousMistakes] = await Promise.all([
      qIds.length
        ? this.prisma.question.findMany({
            where: { id: { in: qIds } },
            select: {
              id: true,
              solutionEn: true,
              solutionHi: true,
              solutionDetails: true,
              subjectId: true,
              subject: { select: { nameEn: true } },
              chapterId: true,
              chapter: { select: { nameEn: true } },
              topicId: true,
              topic: { select: { nameEn: true } },
            },
          })
        : Promise.resolve([]),
      qIds.length
        ? this.prisma.practiceAnswer.findMany({
            where: { userId, questionId: { in: qIds }, isCorrect: false },
            select: { questionId: true },
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    const dbQMap = new Map(dbQuestions.map((q) => [q.id, q]));
    const prevWrongIds = new Set(previousMistakes.map((m) => m.questionId));

    let correctCount = 0;
    let incorrectCount = 0;
    let skippedCount = 0;
    let totalMs = 0;
    let answeredForTiming = 0;
    let oppCorrectCount = 0;
    let oppTotalMs = 0;
    let oppTimingCount = 0;

    const weakTopicAgg = new Map<
      string,
      { subjectId: string; subjectNameEn: string; chapterId: string | null; topicId: string | null; titleEn: string; titleHi: string | null; wrongCount: number; repeatedMistakeCount: number }
    >();

    const questions: DuelResultQuestionReviewDto[] = rawQuestions.map((q, index) => {
      const myAns =
        duel.answers.find((a) => (a as { userId?: string | null; playerKey?: string }).userId === userId && a.questionIndex === index) ??
        duel.answers.find((a) => (a as { playerKey?: string }).playerKey === userId && a.questionIndex === index) ??
        (teamPlayers === 1 ? duel.answers.find((a) => a.side === mine && a.questionIndex === index) : undefined);
      const oppAns = duel.answers.find((a) => a.side === oppSide && a.questionIndex === index);
      const dbMeta = dbQMap.get(q.id);
      const yourLabels = myAns?.selectedLabels ?? [];
      const yourNumeric = myAns?.numericValue ?? null;
      const attempted = yourLabels.length > 0 || yourNumeric != null;
      const yourCorrect = Boolean(myAns?.isCorrect);
      const opponentCorrect = Boolean(oppAns?.isCorrect);

      if (!attempted) skippedCount += 1;
      else if (yourCorrect) correctCount += 1;
      else incorrectCount += 1;

      if (myAns) {
        totalMs += myAns.timeMs;
        answeredForTiming += 1;
      }
      if (oppAns) {
        oppTotalMs += oppAns.timeMs;
        oppTimingCount += 1;
      }
      if (opponentCorrect) oppCorrectCount += 1;

      const isRepeatedMistake = !yourCorrect && attempted && prevWrongIds.has(q.id);
      const subjectId = q.subjectId ?? dbMeta?.subjectId ?? duel.subjectId ?? null;
      const subjectNameEn = q.subjectNameEn ?? dbMeta?.subject?.nameEn ?? duel.subject?.nameEn ?? 'General';
      const chapterId = q.chapterId ?? dbMeta?.chapterId ?? duel.chapterId ?? null;
      const chapterNameEn = q.chapterNameEn ?? dbMeta?.chapter?.nameEn ?? null;
      const topicId = q.topicId ?? dbMeta?.topicId ?? duel.topicId ?? null;
      const topicNameEn = q.topicNameEn ?? dbMeta?.topic?.nameEn ?? duel.topic?.nameEn ?? null;

      if (!yourCorrect && subjectId) {
        const key = `${subjectId}:${chapterId ?? ''}:${topicId ?? ''}`;
        const cur = weakTopicAgg.get(key) ?? {
          subjectId,
          subjectNameEn,
          chapterId,
          topicId,
          titleEn: topicNameEn ?? chapterNameEn ?? subjectNameEn,
          titleHi: null,
          wrongCount: 0,
          repeatedMistakeCount: 0,
        };
        cur.wrongCount += 1;
        if (isRepeatedMistake) cur.repeatedMistakeCount += 1;
        weakTopicAgg.set(key, cur);
      }

      return {
        index,
        questionId: q.id,
        type: q.type ?? 'MCQ_SINGLE',
        textEn: q.textEn,
        textHi: q.textHi,
        imageUrl: q.imageUrl,
        contentBlocks: q.contentBlocks ?? null,
        contentBlocksHi: q.contentBlocksHi ?? null,
        passage: q.passage ?? null,
        options: q.options,
        correctLabels: q.type === 'NUMERIC' ? [] : [q.correct],
        correctNumeric: q.correctNumeric ?? null,
        yourLabels,
        yourNumeric,
        opponentLabels: oppAns?.selectedLabels ?? [],
        yourCorrect,
        opponentCorrect,
        yourPoints: myAns?.points ?? 0,
        opponentPoints: oppAns?.points ?? 0,
        yourMs: myAns?.timeMs ?? 0,
        opponentMs: oppAns?.timeMs ?? 0,
        solutionEn: q.solutionEn ?? dbMeta?.solutionEn ?? null,
        solutionHi: q.solutionHi ?? dbMeta?.solutionHi ?? null,
        solutionDetails: (q.solutionDetails ?? dbMeta?.solutionDetails ?? null) as DuelResultQuestionReviewDto['solutionDetails'],
        subjectId,
        subjectNameEn,
        chapterId,
        chapterNameEn,
        topicId,
        topicNameEn,
        isRepeatedMistake,
      };
    });

    const totalQ = Math.max(1, rawQuestions.length);
    const accuracyPct = Math.round((correctCount / totalQ) * 1000) / 10;
    const opponentAccuracyPct = Math.round((oppCorrectCount / totalQ) * 1000) / 10;
    const weakTopics = [...weakTopicAgg.values()].sort((a, b) => b.wrongCount - a.wrongCount).slice(0, 4);

    // Stake duel settlement metadata
    let paidSettlement: DuelResultDetailDto['paidSettlement'] = null;
    if (duel.mode === 'PAID') {
      const room = await this.prisma.duelRoom.findUnique({
        where: { duelId: duel.id },
        ...(this.prisma.duelRoomSeat ? { include: { seats: true } } : {}),
      });
      if (room) {
        const roomSeats = ((room as { seats?: Array<{ cycle: number; side: string; userId: string | null }> }).seats ?? []).filter((s) => s.cycle === room.cycle);
        const playersPerSide = Math.max(1, (room as { teamSize?: number }).teamSize ?? teamPlayers);
        const roomWinnerSide = (room as { winnerSide?: string | null }).winnerSide;
        const cancelReason = (room as { cancelReason?: string | null }).cancelReason ?? null;
        const cancelled = room.status === 'CANCELLED' || duel.status === 'CANCELLED';
        const draw = !cancelled && (roomWinnerSide === 'DRAW' || (!room.winnerId && duel.winner === 'DRAW'));
        const onWinningSide = !cancelled && !draw && (roomWinnerSide === mine || room.winnerId === userId || roomSeats.some((s) => s.userId === userId && s.side === roomWinnerSide));
        const winningTeamSize = roomWinnerSide === 'A' || roomWinnerSide === 'B'
          ? Math.max(1, roomSeats.filter((s) => s.side === roomWinnerSide && s.userId).length || playersPerSide)
          : playersPerSide;
        const perWinnerCoins = Math.floor(room.prizeCoins / winningTeamSize);
        paidSettlement = {
          entryCoins: room.entryCoins,
          prizeCoins: onWinningSide ? perWinnerCoins : draw || cancelled ? room.entryCoins : 0,
          feeCoins: draw || cancelled ? 0 : room.entryCoins * playersPerSide * 2 - room.prizeCoins,
          netCoins: onWinningSide ? perWinnerCoins - room.entryCoins : draw || cancelled ? 0 : -room.entryCoins,
          settledAt: room.settledAt?.toISOString() ?? null,
          outcomeType: cancelled ? 'CANCEL_REFUND' : draw ? 'DRAW_REFUND' : onWinningSide ? 'WIN' : 'LOSS',
          reason: cancelled ? cancelReason ?? 'Room cancelled — entry refunded' : draw ? 'Same score tie — 100% entry coins refunded' : null,
        };
      }
    }

    // Rating history deltas for this duel (subject + overall)
    const ratingRows = this.prisma.ratingHistory
      ? await this.prisma.ratingHistory.findMany({ where: { duelId: duel.id, userId } }).catch(() => [])
      : [];
    const subjRatingRow = ratingRows.find((r) => r.scope === 'SUBJECT');

    // Optional single relevant commercial recommendation (only genuine published unowned courses, priced in Coins)
    const hubCfg = await this.config.get('compete.hub').catch(() => null);
    let recommendation: CompeteRecommendationDto | null = null;
    if (
      hubCfg?.commercialRecommendationsEnabled !== false &&
      (hubCfg?.maxRecommendationsPerResult ?? 1) > 0 &&
      typeof this.prisma.testSeries?.findFirst === 'function'
    ) {
      const recommendationExamId =
        duel.examId ??
        (typeof this.prisma.userExam?.findFirst === 'function'
          ? await this.prisma.userExam
              .findFirst({ where: { userId }, select: { examId: true } })
              .then((row) => row?.examId ?? null)
              .catch(() => null)
          : null);
      const recommendationSubjectId = weakTopics[0]?.subjectId ?? duel.subjectId ?? null;
      recommendation = await this.findRelevantCourseRecommendation({
        duelId: duel.id,
        userId,
        examId: recommendationExamId,
        strictExamScope: Boolean(duel.examId),
        subjectId: recommendationSubjectId,
        topicId: weakTopics[0]?.topicId ?? duel.topicId ?? null,
        fallbackLabel: weakTopics[0]?.titleEn ?? duel.subject?.nameEn ?? duel.exam?.nameEn ?? 'this exam',
      });
    }

    const progCfg = await Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null);
    const before = (mine === 'A' ? duel.ratingABefore : duel.ratingBBefore) ?? settings.startingRating;
    const after = (mine === 'A' ? duel.ratingAAfter : duel.ratingBAfter) ?? before;
    const tierOpts = {
      divisionsEnabled: progCfg?.divisionsEnabled ?? true,
      divisionsPerTier: progCfg?.divisionsPerTier ?? 3,
      grandmasterTopN: progCfg?.grandmasterTopN ?? 50,
      heroicMinRating: progCfg?.heroicMinRating ?? 2050,
    };
    const tierBeforeResolved = resolveCompetitiveTier(before, settings.tiers, tierOpts);
    const tierAfterResolved = resolveCompetitiveTier(after, settings.tiers, tierOpts);
    const demotionProtected = ratingRows.some(
      (r) => r.scope === 'OVERALL' && (r.reason === 'DUEL_DEMOTION_SHIELD' || r.reason === 'GHOST_DUEL_DEMOTION_SHIELD'),
    );
    const myScore = mine === 'A' ? duel.scoreA : duel.scoreB;
    const oppScore = mine === 'A' ? duel.scoreB : duel.scoreA;

    const xpRow = await this.prisma.xpEvent.findFirst({
      where: { userId, reason: 'duel', refId: duel.id },
      select: { amount: true },
    });

    const teammates = duelParticipants
      .filter((p) => p.side === mine && p.userId !== userId)
      .map((p, idx) => {
        const prof = p.userId ? participantProfiles.get(p.userId) : undefined;
        const rating = prof?.rating ?? settings.startingRating;
        return {
          id: p.userId ?? `tm_${p.slotNumber}`,
          name: prof?.name ?? `Teammate ${idx + 1}`,
          rating,
          color: '#22D3EE',
          tier: tierFor(rating, settings.tiers).tier.name,
          avatarUrl: prof?.avatarUrl ?? null,
          frameColor: prof?.frameColor ?? null,
          titleEn: prof?.titleEn ?? null,
          titleHi: prof?.titleHi ?? null,
        };
      });

    const opponents = duelParticipants
      .filter((p) => p.side === oppSide)
      .map((p, idx) => {
        const prof = p.userId ? participantProfiles.get(p.userId) : undefined;
        const rating = prof?.rating ?? duel.botRating ?? settings.startingRating;
        return {
          id: p.userId ?? `opp_${p.slotNumber}`,
          name: prof?.name ?? (duel.botPersona?.name ?? `Opponent ${idx + 1}`),
          rating,
          color: duel.botPersona?.color ?? '#F87171',
          tier: tierFor(rating, settings.tiers).tier.name,
          avatarUrl: prof?.avatarUrl ?? null,
          frameColor: prof?.frameColor ?? null,
          titleEn: prof?.titleEn ?? null,
          titleHi: prof?.titleHi ?? null,
        };
      });

    const playerScores = duelParticipants.map((p) => {
      const prof = p.userId ? participantProfiles.get(p.userId) : undefined;
      return {
        pid: p.userId ?? `slot_${p.slotNumber}`,
        name: prof?.name ?? duel.botPersona?.name ?? `Player ${p.slotNumber}`,
        side: p.side as 'A' | 'B',
        score: p.score,
        accuracyPct: Math.round((p.correctCount / totalQ) * 1000) / 10,
      };
    });

    return {
      duelId: duel.id,
      status: duel.status,
      format: duel.format,
      isPaid: duel.mode === 'PAID',
      isBot: !oppUserId && !duel.isGhost && teamPlayers === 1,
      isGhost: duel.isGhost,
      ranked: duel.ranked,
      teamSize: playersToTeamSize(teamPlayers),
      yourSide: mine,
      teammates,
      opponents,
      playerScores,
      outcome: duel.status === 'ABANDONED' ? 'ABANDONED' : duel.winner === 'DRAW' ? 'DRAW' : duel.winner === mine ? 'WIN' : 'LOSS',
      scores: { you: myScore, opponent: oppScore },
      ratingBefore: before,
      ratingAfter: after,
      tierBefore: tierBeforeResolved.displayLabel,
      tierAfter: tierAfterResolved.displayLabel,
      tierAfterColor: tierAfterResolved.color,
      divisionProgressPct: tierAfterResolved.progressPct,
      demotionProtected,
      subjectRatingBefore: subjRatingRow?.ratingBefore ?? null,
      subjectRatingAfter: subjRatingRow?.ratingAfter ?? null,
      xpEarned: xpRow?.amount ?? 0,
      accuracyPct,
      opponentAccuracyPct,
      avgResponseMs: answeredForTiming ? Math.round(totalMs / answeredForTiming) : 0,
      opponentAvgResponseMs: oppTimingCount ? Math.round(oppTotalMs / oppTimingCount) : 0,
      correctCount,
      incorrectCount,
      skippedCount,
      exam: duel.exam,
      subject: duel.subject,
      chapter: duel.chapter,
      topic: duel.topic,
      opponent: {
        id: oppUserId ?? 'opponent',
        userId: oppUserId ?? null,
        name: oppInfo.name,
        rating: (mine === 'A' ? duel.ratingBBefore : duel.ratingABefore) ?? oppInfo.rating ?? settings.startingRating,
        color: duel.botPersona?.color ?? '#2563EB',
        tier: tierFor((mine === 'A' ? duel.ratingBBefore : duel.ratingABefore) ?? oppInfo.rating ?? settings.startingRating, settings.tiers).tier.name,
        avatarUrl: oppInfo.avatarUrl,
        frameColor: oppInfo.frameColor,
        titleEn: oppInfo.titleEn,
        titleHi: oppInfo.titleHi,
      },
      weakTopics,
      questions,
      paidSettlement,
      recommendation,
      practiceSynced: Boolean(duel.practiceSyncedAt || duel.topicMasterySyncedAt),
      rematchAvailableUntil: null,
      finishedAt: duel.finishedAt?.toISOString() ?? null,
    };
  }

  /** Lookup a friend challenge by code + head-to-head rivalry stats. */
  async challengePreview(code: string, viewerId: string) {
    const clean = code.toUpperCase().trim();
    const d = await this.prisma.duel.findUnique({
      where: { inviteCode: clean },
      include: {
        exam: { select: { nameEn: true, nameHi: true } },
        subject: { select: { nameEn: true, nameHi: true } },
        topic: { select: { nameEn: true, nameHi: true } },
      },
    });
    if (!d) throw new NotFoundException('Challenge code not found');
    const host = await this.duels.displayName(d.playerAId);
    const [lowId, highId] = d.playerAId < viewerId ? [d.playerAId, viewerId] : [viewerId, d.playerAId];
    const rivalry = this.prisma.friendRivalry
      ? await this.prisma.friendRivalry.findUnique({ where: { userLowId_userHighId: { userLowId: lowId, userHighId: highId } } }).catch(() => null)
      : null;
    const meLow = lowId === viewerId;
    return {
      id: d.id,
      inviteCode: d.inviteCode,
      status: d.status,
      expired: Boolean(d.expiresAt && d.expiresAt < new Date()),
      expiresAt: d.expiresAt?.toISOString() ?? null,
      questionCount: d.questionCount,
      secondsPerQuestion: d.secondsPerQuestion,
      difficulty: d.difficulty,
      language: d.language,
      ranked: d.ranked,
      examNameEn: d.exam?.nameEn ?? null,
      subjectNameEn: d.subject?.nameEn ?? null,
      topicNameEn: d.topic?.nameEn ?? null,
      host: { id: d.playerAId, name: host.name, avatarUrl: host.avatarUrl, rating: host.rating },
      rivalry: rivalry
        ? {
            matchesPlayed: rivalry.matchesPlayed,
            yourWins: meLow ? rivalry.lowWins : rivalry.highWins,
            hostWins: meLow ? rivalry.highWins : rivalry.lowWins,
            draws: rivalry.draws,
          }
        : null,
    };
  }

  /** Check whether a verified recorded historical battle exists for optional Ghost Battle fallback. */
  async findGhostCandidate(filters: { examId?: string | null; subjectId?: string | null; chapterId?: string | null; topicId?: string | null; excludeUserId: string }) {
    const duel = await this.prisma.duel.findFirst({
      where: {
        status: 'FINISHED',
        isGhost: false,
        playerAId: { not: filters.excludeUserId },
        ...(filters.examId ? { examId: filters.examId } : {}),
        ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
        ...(filters.chapterId ? { chapterId: filters.chapterId } : {}),
        ...(filters.topicId ? { topicId: filters.topicId } : {}),
        questionSnapshots: { not: Prisma.DbNull },
      },
      orderBy: { finishedAt: 'desc' },
      include: { answers: { where: { side: 'A' }, orderBy: { questionIndex: 'asc' } } },
    });
    if (!duel || duel.answers.length === 0) return null;
    const host = await this.duels.displayName(duel.playerAId).catch(() => null);
    return {
      sourceDuelId: duel.id,
      opponentName: host?.name ?? 'Past Challenger',
      opponentRating: duel.ratingABefore ?? host?.rating ?? 1200,
      opponentAvatarUrl: host?.avatarUrl ?? null,
      questionSnapshots: duel.questionSnapshots as unknown as DuelQuestion[],
      answers: duel.answers,
    };
  }

  async acquireCosmetic(userId: string, cosmeticId: string) {
    const [hubCfg, item] = await Promise.all([
      this.config.get('compete.hub').catch(() => null),
      this.prisma.cosmeticItem.findUnique({ where: { id: cosmeticId } }),
    ]);
    if (hubCfg && !hubCfg.cosmeticsEnabled) throw new ForbiddenException('Cosmetics shop is disabled');
    if (!item || !item.active) throw new NotFoundException('Cosmetic item not found');

    const already = await this.prisma.userCosmetic.findUnique({ where: { userId_cosmeticId: { userId, cosmeticId } } });
    if (already) return { ok: true, owned: true, equipped: already.equipped };

    const coinValuePaise = Math.max(1, Number((await this.wallet.settings().catch(() => null))?.coinValuePaise ?? 10));
    await this.prisma.$transaction(async (tx) => {
      if (item.coinPrice > 0) {
        const w = await this.wallet.wallet(userId);
        if (w.available < item.coinPrice) throw new BadRequestException('Not enough coins for this cosmetic');
        const fromEarned = Math.min(w.earned, item.coinPrice);
        const fromPurchased = item.coinPrice - fromEarned;
        await this.wallet.move(
          tx,
          userId,
          'ADMIN_DEBIT',
          { earned: -fromEarned, purchased: -fromPurchased },
          { memo: `Cosmetic unlock: ${item.titleEn}`, refType: 'CosmeticItem', refId: item.id, idempotencyKey: `cosmetic:${userId}:${item.id}` },
        );
        if (this.ledger) {
          const lines = [
            ...(fromPurchased > 0 ? [{ account: Account.COIN_LIABILITY_PURCHASED, debit: fromPurchased * coinValuePaise }] : []),
            ...(fromEarned > 0 ? [{ account: Account.COIN_LIABILITY_EARNED, debit: fromEarned * coinValuePaise }] : []),
            { account: Account.PLATFORM_REVENUE, credit: item.coinPrice * coinValuePaise },
          ];
          await this.ledger.post(lines, { memo: `cosmetic unlock ${item.slug}` }, tx);
        }
      }
      await tx.userCosmetic.create({
        data: { userId, cosmeticId: item.id, acquiredVia: item.coinPrice > 0 ? 'PURCHASE' : 'ACHIEVEMENT', equipped: false },
      });
    });

    await this.equipCosmetic(userId, cosmeticId);
    return { ok: true, owned: true, equipped: true };
  }

  async equipCosmetic(userId: string, cosmeticId: string) {
    const owned = await this.prisma.userCosmetic.findUnique({
      where: { userId_cosmeticId: { userId, cosmeticId } },
      include: { cosmetic: true },
    });
    if (!owned) throw new ForbiddenException('You have not unlocked this item yet');

    const cat = owned.cosmetic.category;
    const sameCatItems = await this.prisma.cosmeticItem.findMany({ where: { category: cat }, select: { id: true } });
    const idsInCategory = sameCatItems.map((c) => c.id);

    await this.prisma.$transaction(async (tx) => {
      await tx.userCosmetic.updateMany({
        where: { userId, cosmeticId: { in: idsInCategory } },
        data: { equipped: false },
      });
      await tx.userCosmetic.update({
        where: { id: owned.id },
        data: { equipped: true },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(cat === 'FRAME' ? { equippedFrameId: cosmeticId } : {}),
          ...(cat === 'TITLE' ? { equippedTitleId: cosmeticId } : {}),
          ...(cat === 'AVATAR_THEME' ? { equippedAvatarThemeId: cosmeticId } : {}),
          ...(cat === 'TWI_COSTUME' ? { equippedTwiCostumeId: cosmeticId } : {}),
        },
      });
    });
    return { ok: true, equippedId: cosmeticId, category: cat };
  }

  /** Find 1 real, published, unowned course matching the duel scope and convert price strictly to Coins. */
  private async findRelevantCourseRecommendation(opts: {
    duelId: string;
    userId: string;
    examId: string | null;
    strictExamScope: boolean;
    subjectId: string | null;
    topicId: string | null;
    fallbackLabel: string;
  }): Promise<CompeteRecommendationDto | null> {
    const now = new Date();
    const baseWhere: Prisma.TestSeriesWhereInput = {
      status: 'PUBLISHED',
      slug: { not: '' },
      NOT: { slug: { startsWith: 'qa-' } },
      tests: { some: { test: { status: 'PUBLISHED' } } },
      enrollments: { none: { userId: opts.userId, revokedAt: null, expiresAt: { gt: now } } },
    };
    const subjectFilter = (subjectId: string): Prisma.TestSeriesWhereInput => ({
      tests: {
        some: {
          test: {
            status: 'PUBLISHED',
            questions: { some: { question: { subjectId } } },
          },
        },
      },
    });
    const select = { id: true, slug: true, titleEn: true, titleHi: true, pricePaise: true } as const;
    const orderBy: Prisma.TestSeriesOrderByWithRelationInput[] = [
      { featured: 'desc' },
      { sortOrder: 'asc' },
      { pricePaise: 'asc' },
    ];

    const attempts: Prisma.TestSeriesWhereInput[] = [];
    if (opts.examId && opts.subjectId) {
      attempts.push({ ...baseWhere, examId: opts.examId, ...subjectFilter(opts.subjectId) });
    }
    if (opts.examId) {
      attempts.push({ ...baseWhere, examId: opts.examId });
    }
    if (!opts.strictExamScope && opts.subjectId) {
      attempts.push({ ...baseWhere, ...subjectFilter(opts.subjectId) });
    }
    if (!opts.strictExamScope && !opts.examId) {
      attempts.push({ ...baseWhere, featured: true });
      attempts.push(baseWhere);
    }

    let series: { id: string; slug: string; titleEn: string; titleHi: string | null; pricePaise: number } | null = null;
    for (const where of attempts) {
      series = await this.prisma.testSeries.findFirst({ where, orderBy, select }).catch(() => null);
      if (series) break;
    }
    if (!series) return null;

    const walletCfg = await this.wallet.settings().catch(() => null);
    const coinValuePaise = Math.max(1, walletCfg?.coinValuePaise ?? 10);
    const seriesIsFree = series.pricePaise <= 0;
    const priceCoins = seriesIsFree ? 0 : paiseToCoins(series.pricePaise, coinValuePaise);

    return {
      kind: seriesIsFree ? 'SAMPLE_TEST' : 'TEST_SERIES',
      titleEn: series.titleEn,
      titleHi: series.titleHi ?? series.titleEn,
      subtitleEn: `Targeted drills for ${opts.fallbackLabel}`,
      subtitleHi: `${opts.fallbackLabel} के लिए लक्षित अभ्यास श्रृंखला`,
      route: `/series/${series.slug}`,
      slug: series.slug,
      priceCoins,
      seriesId: series.id,
      subjectId: opts.subjectId,
      topicId: opts.topicId,
      dismissKey: `duel_rec_${opts.duelId}`,
    };
  }

  /** Record user interaction or recommendation attribution cleanly in UserTelemetryEvent. */
  async trackEvent(userId: string, eventType: string, meta?: Record<string, unknown>) {
    await this.prisma.userTelemetryEvent.create({
      data: {
        userId,
        eventType,
        route: '/arena',
        meta: (meta ?? {}) as Prisma.InputJsonValue,
      },
    }).catch(() => undefined);
    return { ok: true };
  }
}
