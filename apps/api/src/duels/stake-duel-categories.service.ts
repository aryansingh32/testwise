import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, type DuelCategory, type DuelOffer } from '@prisma/client';
import {
  playersToTeamSize,
  teamSizeToPlayers,
  type AdminDuelCategoryDto,
  type AdminPaidDuelRoomUpdateInput,
  type BookingReconcileDto,
  type DuelCategoryCreateInput,
  type DuelCategoryDetailDto,
  type DuelCategorySummaryDto,
  type DuelCategoryUpdateInput,
  type DuelRoomLifecycleState,
  type DuelRoomSeatDto,
  type DuelTeamSize,
  type Eligibility,
  type MyStakeBookingDto,
  type StakeCategoryHeadlinePrizeDto,
  type StakeFormatSummaryDto,
  type StakeRoomInstanceDto,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { isMinor } from '../auth/user-mapper';
import { AuditService, type AuditActor } from '../common/audit.service';
import { audienceReason } from '../common/eligibility';
import { PrismaService } from '../common/prisma.service';
import { WalletService } from '../wallet/wallet.service';
import { CompetePolicyService } from './compete-policy.service';
import { PaidDuelsService } from './paid-duels.service';
import { minimumTeamHumans, roomTeams, teamPrize, teamRules } from './paid-team-rules';

export interface StakeCategoriesFilter {
  q?: string;
  format?: string;
  availability?: string;
  status?: string;
  examId?: string;
  subjectId?: string;
  minEntry?: number;
  maxEntry?: number;
  date?: string;
  minSeats?: number;
  sort?: 'soonest' | 'newest' | 'fee_asc' | 'fee_desc';
}

type OfferWithRelations = DuelOffer & {
  exam: { id: string; nameEn: string; nameHi: string | null } | null;
  subject: { id: string; nameEn: string; nameHi: string | null } | null;
  rooms: Array<{
    id: string;
    offerId: string;
    seq: number;
    title: string | null;
    status: string;
    teamSize: number;
    entryCoins: number;
    prizeCoins: number;
    playerAId: string | null;
    playerBId: string | null;
    botPersonaId: string | null;
    duelId: string | null;
    cycle: number;
    winnerSide: string | null;
    cancelReason: string | null;
    cancelledAt: Date | null;
    startsAt: Date | null;
    waitingUntil: Date | null;
    readyBy: Date | null;
    matchedAt: Date | null;
    settledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    botPersona: { id: string; name: string } | null;
    seats: Array<{
      id: string;
      roomId: string;
      cycle: number;
      side: string;
      slotNumber: number;
      userId: string | null;
      botPersonaId: string | null;
      joinedAt: Date;
      botPersona: { name: string } | null;
    }>;
  }>;
};

type CategoryWithRelations = DuelCategory & {
  exam: { id: string; nameEn: string; nameHi: string | null } | null;
  subject: { id: string; nameEn: string; nameHi: string | null } | null;
  chapter: { id: string; nameEn: string; nameHi: string | null } | null;
  topic: { id: string; nameEn: string; nameHi: string | null } | null;
  offers: OfferWithRelations[];
};

const roomInclude = {
  orderBy: [{ startsAt: 'asc' as const }, { seq: 'asc' as const }],
  include: {
    botPersona: { select: { id: true, name: true } },
    seats: {
      orderBy: { slotNumber: 'asc' as const },
      include: { botPersona: { select: { name: true } } },
    },
  },
};

@Injectable()
export class StakeDuelCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly wallet: WalletService,
    private readonly audit: AuditService,
    private readonly paidDuels: PaidDuelsService,
    @Optional() private readonly competePolicy?: CompetePolicyService,
  ) {}

  private slugify(input: string): string {
    return input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 52) || 'stake-category';
  }

  private roomCycleSeats(room: OfferWithRelations['rooms'][number], now: Date) {
    const expiredWaiting = room.status === 'WAITING' && !room.startsAt && !!room.waitingUntil && room.waitingUntil <= now;
    if (room.status === 'OPEN' || expiredWaiting) return [];
    const current = room.seats.filter((s) => s.cycle === room.cycle);
    if (current.length) return current;
    if (room.teamSize === 1 && room.status !== 'OPEN') {
      const synthesized: typeof current = [];
      if (room.playerAId) {
        synthesized.push({
          id: `legacy-${room.id}-1`,
          roomId: room.id,
          cycle: room.cycle,
          side: 'A',
          slotNumber: 1,
          userId: room.playerAId,
          botPersonaId: null,
          joinedAt: room.createdAt,
          botPersona: null,
        });
      }
      if (room.playerBId || room.botPersonaId) {
        synthesized.push({
          id: `legacy-${room.id}-2`,
          roomId: room.id,
          cycle: room.cycle,
          side: 'B',
          slotNumber: 2,
          userId: room.playerBId,
          botPersonaId: room.botPersonaId,
          joinedAt: room.createdAt,
          botPersona: room.botPersona ? { name: room.botPersona.name } : null,
        });
      }
      return synthesized;
    }
    return [];
  }

  private computeRoomLifecycle(
    room: OfferWithRelations['rooms'][number],
    offer: Pick<OfferWithRelations, 'registrationCutoffMinutes' | 'regOpensAt' | 'teamRules' | 'status'>,
    activeSeats: OfferWithRelations['rooms'][number]['seats'],
    now: Date,
    refundedRoomCycle = false,
  ): {
    lifecycleState: DuelRoomLifecycleState;
    canJoin: boolean;
    unavailableReason: string | null;
    regOpensAt: string | null;
    regClosesAt: string | null;
  } {
    const playersPerSide = teamSizeToPlayers(room.teamSize ?? 1);
    const maxPlayers = playersPerSide * 2;
    const cutoffMs = (offer.registrationCutoffMinutes ?? 0) * 60_000;
    const regClosesDate = room.startsAt ? new Date(room.startsAt.getTime() - cutoffMs) : null;
    const regOpensDate = offer.regOpensAt ?? null;
    const nowMs = now.getTime();
    const isFull = activeSeats.length >= maxPlayers;

    if (room.status === 'CANCELLED') {
      return {
        lifecycleState: refundedRoomCycle ? 'REFUNDED' : 'CANCELLED',
        canJoin: false,
        unavailableReason: room.cancelReason || 'This room was cancelled and entries are refunded.',
        regOpensAt: regOpensDate?.toISOString() ?? null,
        regClosesAt: regClosesDate?.toISOString() ?? null,
      };
    }
    if (room.status === 'FINISHED') {
      return {
        lifecycleState: 'COMPLETED',
        canJoin: false,
        unavailableReason: 'Match completed',
        regOpensAt: regOpensDate?.toISOString() ?? null,
        regClosesAt: regClosesDate?.toISOString() ?? null,
      };
    }
    if (room.status === 'ACTIVE') {
      return {
        lifecycleState: 'LIVE',
        canJoin: false,
        unavailableReason: 'Match is currently live',
        regOpensAt: regOpensDate?.toISOString() ?? null,
        regClosesAt: regClosesDate?.toISOString() ?? null,
      };
    }
    if (room.status === 'MATCHED') {
      return {
        lifecycleState: 'PREPARING',
        canJoin: false,
        unavailableReason: 'All seats are filled and players are getting ready',
        regOpensAt: regOpensDate?.toISOString() ?? null,
        regClosesAt: regClosesDate?.toISOString() ?? null,
      };
    }
    if (offer.status !== 'LIVE') {
      return {
        lifecycleState: 'REGISTRATION_CLOSED',
        canJoin: false,
        unavailableReason: 'Registration is currently paused for this format',
        regOpensAt: regOpensDate?.toISOString() ?? null,
        regClosesAt: regClosesDate?.toISOString() ?? null,
      };
    }
    if (regOpensDate && nowMs < regOpensDate.getTime()) {
      return {
        lifecycleState: 'UPCOMING',
        canJoin: false,
        unavailableReason: 'Registration opens soon',
        regOpensAt: regOpensDate.toISOString(),
        regClosesAt: regClosesDate?.toISOString() ?? null,
      };
    }
    if (regClosesDate && nowMs >= regClosesDate.getTime()) {
      return {
        lifecycleState: 'REGISTRATION_CLOSED',
        canJoin: false,
        unavailableReason: 'Registration closed before match kickoff',
        regOpensAt: regOpensDate?.toISOString() ?? null,
        regClosesAt: regClosesDate.toISOString(),
      };
    }
    if (isFull) {
      return {
        lifecycleState: 'FULL',
        canJoin: false,
        unavailableReason: 'All seats in this room are filled',
        regOpensAt: regOpensDate?.toISOString() ?? null,
        regClosesAt: regClosesDate?.toISOString() ?? null,
      };
    }
    return {
      lifecycleState: 'REGISTRATION_OPEN',
      canJoin: true,
      unavailableReason: null,
      regOpensAt: regOpensDate?.toISOString() ?? null,
      regClosesAt: regClosesDate?.toISOString() ?? null,
    };
  }

  private async getUserEligibilityContext(userId: string) {
    const [user, wallet, policy, age, examRows, policyCheck] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, status: true, audience: true, classLevel: true, dateOfBirth: true, guardianConsent: true },
      }),
      this.wallet.wallet(userId),
      this.config.get('duels.paid'),
      this.config.get('policy.age'),
      this.prisma.userExam.findMany({ where: { userId }, select: { examId: true } }),
      this.competePolicy ? this.competePolicy.evaluateUser(userId).catch(() => null) : Promise.resolve(null),
    ]);
    const userExamIds = new Set(examRows.map((e) => e.examId));
    const minor = user ? isMinor(user, age.adultAge) : false;
    const effectiveSource = minor || !user?.dateOfBirth ? 'EARNED_ONLY' : policy.entrySource;
    const eligibleCoins = effectiveSource === 'EARNED_ONLY' ? wallet.earned : wallet.available;
    let globalBlock: { en: string; hi: string } | null = null;
    if (!policy.enabled) {
      globalBlock = { en: 'Stake Duels are currently disabled.', hi: 'स्टेक ड्यूल अभी बंद हैं।' };
    } else if (!user || user.status !== 'ACTIVE') {
      globalBlock = { en: 'Your account is not eligible for Stake Duels.', hi: 'आपका खाता स्टेक ड्यूल के लिए पात्र नहीं है।' };
    } else if (minor && (!policy.minorsAllowed || (age.minorRequiresGuardianConsent && !user.guardianConsent))) {
      globalBlock = {
        en: 'Guardian consent is required for under-18 players.',
        hi: '18 वर्ष से कम आयु के खिलाड़ियों के लिए अभिभावक की सहमति आवश्यक है।',
      };
    } else if (policyCheck && !policyCheck.stakeDuelAllowed) {
      globalBlock = {
        en: policyCheck.stakeDuelReasonEn ?? 'Stake Duels are unavailable for your region or age profile.',
        hi: policyCheck.stakeDuelReasonHi ?? 'आपकी प्रोफ़ाइल या क्षेत्र के लिए स्टेक ड्यूल उपलब्ध नहीं हैं।',
      };
    }
    return {
      user,
      wallet,
      policy,
      userExamIds,
      effectiveSource,
      eligibleCoins,
      globalBlock,
    };
  }

  private evaluateItemEligibility(
    eligibilityRaw: unknown,
    ctx: Awaited<ReturnType<StakeDuelCategoriesService['getUserEligibilityContext']>>,
  ): { eligible: boolean; en: string | null; hi: string | null } {
    if (ctx.globalBlock) return { eligible: false, ...ctx.globalBlock };
    const elig = (eligibilityRaw ?? {}) as Eligibility;
    if (!ctx.user) return { eligible: false, en: 'Sign in required.', hi: 'लॉगिन आवश्यक है।' };
    const reason = audienceReason(elig, ctx.user, Array.from(ctx.userExamIds), 'stake duel');
    if (reason) return { eligible: false, ...reason };
    return { eligible: true, en: null, hi: null };
  }

  private computeHeadlinePrize(formats: StakeFormatSummaryDto[]): StakeCategoryHeadlinePrizeDto | null {
    if (!formats.length) return null;
    // Prefer 4v4 winning team prize whenever 4v4 is enabled with available/active rooms (or configured).
    const desc = [...formats].sort((a, b) => b.teamSize - a.teamSize);
    const fourVsFour = desc.find((f) => f.formatKey === '4vs4');
    const candidate =
      (fourVsFour && (fourVsFour.openRoomCount > 0 || fourVsFour.upcomingRoomCount > 0) ? fourVsFour : null) ??
      desc.find((f) => f.openRoomCount > 0 || f.upcomingRoomCount > 0) ??
      fourVsFour ??
      desc[0];
    if (!candidate) return null;
    return {
      format: candidate.formatKey,
      teamSize: candidate.teamSize,
      minTeamCoins: candidate.teamPrizeMin,
      maxTeamCoins: candidate.teamPrizeMax,
      perPlayerMinCoins: candidate.perPlayerPrizeMin,
      perPlayerMaxCoins: candidate.perPlayerPrizeMax,
      isTeamFormat: candidate.teamSize > 1,
    };
  }

  private toCategorySummaryAndRooms(
    cat: {
      id: string;
      slug: string;
      isVirtualOffer: boolean;
      titleEn: string;
      titleHi: string | null;
      descriptionEn: string | null;
      descriptionHi: string | null;
      icon: string;
      imageUrl: string | null;
      accentColor: string;
      sortOrder: number;
      visible: boolean;
      featured: boolean;
      examId: string | null;
      exam: { id: string; nameEn: string; nameHi: string | null } | null;
      subjectId: string | null;
      subject: { id: string; nameEn: string; nameHi: string | null } | null;
      chapterId: string | null;
      topicId: string | null;
      questionCount: number;
      secondsPerQuestion: number;
      matchDurationSec: number;
      platformFeePercent: number;
      eligibility: unknown;
    },
    offers: OfferWithRelations[],
    usersMap: Map<string, { displayName: string; avatarUrl: string | null; rating: number | null }>,
    eligCtx: Awaited<ReturnType<StakeDuelCategoriesService['getUserEligibilityContext']>>,
    userId: string,
    now: Date,
  ): { summary: DuelCategorySummaryDto; rooms: StakeRoomInstanceDto[] } {
    const rooms: StakeRoomInstanceDto[] = [];
    const formatsMap = new Map<
      DuelTeamSize,
      {
        teamSize: number;
        formatKey: DuelTeamSize;
        offerId: string;
        entryCoinsMin: number;
        entryCoinsMax: number;
        teamPrizeMin: number;
        teamPrizeMax: number;
        perPlayerPrizeMin: number;
        perPlayerPrizeMax: number;
        openRoomCount: number;
        fullRoomCount: number;
        upcomingRoomCount: number;
        liveRoomCount: number;
        totalRoomCount: number;
        seatsAvailable: number;
        nextStartsAt: string | null;
      }
    >();

    let myBookingCount = 0;

    for (const offer of offers) {
      if (offer.status === 'DRAFT') continue;
      const playersPerSide = teamSizeToPlayers(offer.teamSize ?? 1);
      const formatKey = playersToTeamSize(playersPerSide);
      const rules = teamRules(offer.teamRules);

      let formatRow = formatsMap.get(formatKey);
      if (!formatRow) {
        formatRow = {
          teamSize: playersPerSide,
          formatKey,
          offerId: offer.id,
          entryCoinsMin: offer.entryCoins,
          entryCoinsMax: offer.entryCoins,
          teamPrizeMin: offer.prizeCoins,
          teamPrizeMax: offer.prizeCoins,
          perPlayerPrizeMin: Math.floor(offer.prizeCoins / playersPerSide),
          perPlayerPrizeMax: Math.floor(offer.prizeCoins / playersPerSide),
          openRoomCount: 0,
          fullRoomCount: 0,
          upcomingRoomCount: 0,
          liveRoomCount: 0,
          totalRoomCount: 0,
          seatsAvailable: 0,
          nextStartsAt: null,
        };
        formatsMap.set(formatKey, formatRow);
      }

      for (const room of offer.rooms) {
        const rPlayersPerSide = teamSizeToPlayers(room.teamSize ?? playersPerSide);
        const rFormatKey = playersToTeamSize(rPlayersPerSide);
        const rMaxPlayers = rPlayersPerSide * 2;
        const activeSeats = this.roomCycleSeats(room, now);
        const lifecycle = this.computeRoomLifecycle(room, offer, activeSeats, now, false);
        const minHumans = minimumTeamHumans(rPlayersPerSide, Boolean(room.startsAt), offer.teamRules);
        const teams = roomTeams(room.id, offer.teamRules);

        const sideACount = activeSeats.filter((s) => s.side === 'A').length;
        const sideBCount = activeSeats.filter((s) => s.side === 'B').length;
        const humanCounts = {
          A: activeSeats.filter((s) => s.side === 'A' && !!s.userId).length,
          B: activeSeats.filter((s) => s.side === 'B' && !!s.userId).length,
        };
        const seatDtos: DuelRoomSeatDto[] = activeSeats.map((s) => {
          const u = s.userId ? usersMap.get(s.userId) : null;
          return {
            slotNumber: s.slotNumber,
            side: s.side === 'B' ? 'B' : 'A',
            userId: s.userId ? (s.userId === userId ? s.userId : null) : null,
            displayName: s.userId
              ? (u?.displayName ?? 'Player')
              : (s.botPersona?.name ?? 'Practice opponent'),
            avatarUrl: s.userId && s.userId === userId ? (u?.avatarUrl ?? null) : null,
            rating: u?.rating ?? null,
            isBot: Boolean(s.botPersonaId && !s.userId),
            isMe: s.userId === userId,
            joinedAt: s.joinedAt.toISOString(),
          };
        });
        const mySeatRow = activeSeats.find((s) => s.userId === userId);
        if (mySeatRow && ['WAITING', 'MATCHED', 'ACTIVE'].includes(room.status)) {
          myBookingCount += 1;
        }

        const perWinnerCoins = Math.floor(room.prizeCoins / rPlayersPerSide);
        const seatsRemaining = Math.max(0, rMaxPlayers - activeSeats.length);
        const totalPool = room.entryCoins * rMaxPlayers;
        const computedFeePct =
          cat.platformFeePercent > 0
            ? cat.platformFeePercent
            : totalPool > 0
              ? Math.round(((totalPool - room.prizeCoins) / totalPool) * 1000) / 10
              : 0;

        rooms.push({
          id: room.id,
          offerId: offer.id,
          categoryId: cat.id,
          seq: room.seq,
          title: room.title?.trim() || `Room #${room.seq}`,
          status: room.status,
          lifecycleState: lifecycle.lifecycleState,
          canJoin: lifecycle.canJoin,
          unavailableReason: lifecycle.unavailableReason,
          teamSize: rFormatKey,
          formatLabel: `${rPlayersPerSide}v${rPlayersPerSide}`,
          playersPerSide: rPlayersPerSide,
          maxPlayers: rMaxPlayers,
          filledPlayers: activeSeats.length,
          seatsRemaining,
          sideACount,
          sideBCount,
          teamAFilled: sideACount,
          teamBFilled: sideBCount,
          teamCapacity: rPlayersPerSide,
          entryCoins: room.entryCoins,
          prizeCoins: room.prizeCoins,
          teamPrizeCoins: room.prizeCoins,
          prizePerWinnerCoins: perWinnerCoins,
          platformFeePercent: computedFeePct,
          startsAt: room.startsAt?.toISOString() ?? null,
          regOpensAt: lifecycle.regOpensAt,
          regClosesAt: lifecycle.regClosesAt,
          waitingUntil: room.waitingUntil?.toISOString() ?? null,
          readyBy: room.readyBy?.toISOString() ?? null,
          cancelledAt: room.cancelledAt?.toISOString() ?? null,
          duelId: room.duelId,
          winnerSide: (room.winnerSide as 'A' | 'B' | 'DRAW' | null) ?? null,
          cancelReason: room.cancelReason,
          teams,
          minimumHumans: minHumans,
          fillWithBots: Boolean(rules.fillWithBots),
          allowBots: Boolean(rules.fillWithBots),
          humanCounts,
          projectedWinCoins: {
            A: humanCounts.A ? Math.floor(teamPrize(room.prizeCoins, room.entryCoins, humanCounts.A + humanCounts.B, humanCounts.A) / humanCounts.A) : perWinnerCoins,
            B: humanCounts.B ? Math.floor(teamPrize(room.prizeCoins, room.entryCoins, humanCounts.A + humanCounts.B, humanCounts.B) / humanCounts.B) : perWinnerCoins,
          },
          departureCancels: {
            A: humanCounts.A - 1 < minHumans,
            B: humanCounts.B - 1 < minHumans,
          },
          seats: seatDtos,
          mySeat: mySeatRow ? { side: mySeatRow.side === 'B' ? 'B' : 'A', slotNumber: mySeatRow.slotNumber } : null,
        });

        formatRow.totalRoomCount += 1;
        formatRow.entryCoinsMin = Math.min(formatRow.entryCoinsMin, room.entryCoins);
        formatRow.entryCoinsMax = Math.max(formatRow.entryCoinsMax, room.entryCoins);
        formatRow.teamPrizeMin = Math.min(formatRow.teamPrizeMin, room.prizeCoins);
        formatRow.teamPrizeMax = Math.max(formatRow.teamPrizeMax, room.prizeCoins);
        formatRow.perPlayerPrizeMin = Math.min(formatRow.perPlayerPrizeMin, perWinnerCoins);
        formatRow.perPlayerPrizeMax = Math.max(formatRow.perPlayerPrizeMax, perWinnerCoins);

        if (lifecycle.lifecycleState === 'REGISTRATION_OPEN') {
          formatRow.openRoomCount += 1;
          formatRow.seatsAvailable += seatsRemaining;
          if (room.startsAt) {
            const iso = room.startsAt.toISOString();
            if (!formatRow.nextStartsAt || iso < formatRow.nextStartsAt) formatRow.nextStartsAt = iso;
          }
        } else if (lifecycle.lifecycleState === 'UPCOMING') {
          formatRow.upcomingRoomCount += 1;
          if (room.startsAt) {
            const iso = room.startsAt.toISOString();
            if (!formatRow.nextStartsAt || iso < formatRow.nextStartsAt) formatRow.nextStartsAt = iso;
          }
        } else if (lifecycle.lifecycleState === 'FULL' || lifecycle.lifecycleState === 'PREPARING') {
          formatRow.fullRoomCount += 1;
        } else if (lifecycle.lifecycleState === 'LIVE') {
          formatRow.liveRoomCount += 1;
        }
      }
    }

    const formats = Array.from(formatsMap.values()).sort((a, b) => a.teamSize - b.teamSize);
    const openRoomCount = formats.reduce((acc, f) => acc + f.openRoomCount, 0);
    const fullRoomCount = formats.reduce((acc, f) => acc + f.fullRoomCount, 0);
    const upcomingRoomCount = formats.reduce((acc, f) => acc + f.upcomingRoomCount, 0);
    const liveRoomCount = formats.reduce((acc, f) => acc + f.liveRoomCount, 0);
    const totalRoomCount = rooms.length;
    const completedRoomCount = rooms.filter((r) => r.lifecycleState === 'COMPLETED').length;
    const totalSeatsAvailable = formats.reduce((acc, f) => acc + f.seatsAvailable, 0);
    const totalSeatsCount = rooms.reduce((acc, r) => acc + r.maxPlayers, 0);
    const occupiedSeatsCount = rooms.reduce((acc, r) => acc + r.filledPlayers, 0);

    const startsList = rooms
      .filter((r) => ['REGISTRATION_OPEN', 'UPCOMING', 'FULL', 'PREPARING'].includes(r.lifecycleState) && r.startsAt)
      .map((r) => r.startsAt!)
      .sort();
    const nextStartsAt = startsList[0] ?? null;

    const availabilityStatus: DuelCategorySummaryDto['availabilityStatus'] =
      openRoomCount > 0 ? 'AVAILABLE' : upcomingRoomCount > 0 ? 'UPCOMING' : fullRoomCount > 0 || liveRoomCount > 0 ? 'FULL' : 'COMPLETED';

    const entryCoinsMin = formats.length ? Math.min(...formats.map((f) => f.entryCoinsMin)) : 0;
    const entryCoinsMax = formats.length ? Math.max(...formats.map((f) => f.entryCoinsMax)) : 0;
    const eligCheck = this.evaluateItemEligibility(
      Object.keys((cat.eligibility ?? {}) as object).length ? cat.eligibility : (offers[0]?.eligibility ?? {}),
      eligCtx,
    );

    const lifecycleOrder: Record<DuelRoomLifecycleState, number> = {
      REGISTRATION_OPEN: 1,
      UPCOMING: 2,
      PREPARING: 3,
      FULL: 4,
      LIVE: 5,
      REGISTRATION_CLOSED: 6,
      COMPLETED: 7,
      CANCELLED: 8,
      REFUNDED: 9,
    };

    rooms.sort((a, b) => {
      const aMine = a.mySeat ? 0 : 1;
      const bMine = b.mySeat ? 0 : 1;
      if (aMine !== bMine) return aMine - bMine;
      const lo = (lifecycleOrder[a.lifecycleState] ?? 9) - (lifecycleOrder[b.lifecycleState] ?? 9);
      if (lo !== 0) return lo;
      const aStart = a.startsAt ? Date.parse(a.startsAt) : Number.MAX_SAFE_INTEGER;
      const bStart = b.startsAt ? Date.parse(b.startsAt) : Number.MAX_SAFE_INTEGER;
      if (aStart !== bStart) return aStart - bStart;
      return a.seq - b.seq;
    });

    const summary: DuelCategorySummaryDto = {
      id: cat.id,
      slug: cat.slug,
      isVirtualOffer: cat.isVirtualOffer,
      titleEn: cat.titleEn,
      titleHi: cat.titleHi,
      descriptionEn: cat.descriptionEn,
      descriptionHi: cat.descriptionHi,
      icon: cat.icon,
      imageUrl: cat.imageUrl,
      accentColor: cat.accentColor,
      sortOrder: cat.sortOrder,
      visible: cat.visible,
      featured: cat.featured,
      examId: cat.examId,
      examName: cat.exam ? { en: cat.exam.nameEn, hi: cat.exam.nameHi ?? cat.exam.nameEn } : null,
      subjectId: cat.subjectId,
      subjectName: cat.subject ? { en: cat.subject.nameEn, hi: cat.subject.nameHi } : null,
      chapterId: cat.chapterId,
      topicId: cat.topicId,
      questionCount: cat.questionCount,
      secondsPerQuestion: cat.secondsPerQuestion,
      matchDurationSec: cat.matchDurationSec,
      platformFeePercent: cat.platformFeePercent,
      formats,
      headlinePrize: this.computeHeadlinePrize(formats),
      entryCoinsMin,
      entryCoinsMax,
      openRoomCount,
      fullRoomCount,
      upcomingRoomCount,
      liveRoomCount,
      completedRoomCount,
      totalRoomCount,
      totalSeatsAvailable,
      occupiedSeatsCount,
      totalSeatsCount,
      nextStartsAt,
      availabilityStatus,
      eligible: eligCheck.eligible,
      ineligibleReasonEn: eligCheck.en,
      ineligibleReasonHi: eligCheck.hi,
      myBookingCount,
    };

    return { summary, rooms };
  }

  private async loadUsersMap(offersList: OfferWithRelations[], myUserId: string) {
    const userIds = new Set<string>([myUserId]);
    for (const offer of offersList) {
      for (const room of offer.rooms) {
        if (room.playerAId) userIds.add(room.playerAId);
        if (room.playerBId) userIds.add(room.playerBId);
        for (const s of room.seats) {
          if (s.userId) userIds.add(s.userId);
        }
      }
    }
    const rows = await this.prisma.user.findMany({
      where: { id: { in: Array.from(userIds) } },
      select: { id: true, displayName: true, avatarUrl: true, duelRating: true },
    });
    return new Map(rows.map((u) => [u.id, { displayName: u.displayName, avatarUrl: u.avatarUrl, rating: u.duelRating ?? null }]));
  }

  private buildVirtualCategoryFromOffer(o: OfferWithRelations): CategoryWithRelations {
    const playersPerSide = teamSizeToPlayers(o.teamSize ?? 1);
    const totalPool = o.entryCoins * playersPerSide * 2;
    const feePct = totalPool > 0 ? Math.max(0, Math.round(((totalPool - o.prizeCoins) / totalPool) * 1000) / 10) : 0;
    return {
      id: `offer:${o.id}`,
      slug: `offer-${o.id}`,
      titleEn: o.titleEn,
      titleHi: o.titleHi,
      descriptionEn: o.rulesEn,
      descriptionHi: o.rulesHi,
      icon: 'flash-outline',
      imageUrl: null,
      accentColor: o.bannerColor ?? '#F59E0B',
      sortOrder: 900,
      visible: o.status !== 'CLOSED' && o.status !== 'DRAFT',
      featured: false,
      examId: o.examId,
      subjectId: o.subjectId,
      chapterId: o.chapterId,
      topicId: o.topicId,
      questionCount: o.questionCount,
      secondsPerQuestion: o.secondsPerQuestion,
      matchDurationSec: o.questionCount * o.secondsPerQuestion,
      rulesEn: o.rulesEn,
      rulesHi: o.rulesHi,
      scoringRulesEn: null,
      scoringRulesHi: null,
      tiePolicyEn: null,
      tiePolicyHi: null,
      cancellationPolicyEn: null,
      cancellationPolicyHi: null,
      joiningRestrictionsEn: null,
      joiningRestrictionsHi: null,
      minParticipationNoteEn: null,
      minParticipationNoteHi: null,
      platformFeePercent: feePct,
      eligibility: o.eligibility,
      createdById: o.createdById,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      exam: o.exam,
      subject: o.subject,
      chapter: null,
      topic: null,
      offers: [o],
    };
  }

  async listCategories(userId: string, filters: StakeCategoriesFilter = {}) {
    const now = new Date();
    const [eligCtx, categories, orphanOffers] = await Promise.all([
      this.getUserEligibilityContext(userId),
      this.prisma.duelCategory.findMany({
        where: {
          visible: true,
          ...(filters.examId ? { examId: filters.examId } : {}),
          ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
        },
        orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
        include: {
          exam: { select: { id: true, nameEn: true, nameHi: true } },
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          chapter: { select: { id: true, nameEn: true, nameHi: true } },
          topic: { select: { id: true, nameEn: true, nameHi: true } },
          offers: {
            where: { status: { in: ['LIVE', 'PAUSED', 'CLOSED'] } },
            include: {
              exam: { select: { id: true, nameEn: true, nameHi: true } },
              subject: { select: { id: true, nameEn: true, nameHi: true } },
              rooms: roomInclude,
            },
          },
        },
      }),
      this.prisma.duelOffer.findMany({
        where: {
          categoryId: null,
          status: { in: ['LIVE', 'PAUSED'] },
          ...(filters.examId ? { examId: filters.examId } : {}),
          ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
        },
        orderBy: [{ startsAt: 'asc' }, { createdAt: 'desc' }],
        include: {
          exam: { select: { id: true, nameEn: true, nameHi: true } },
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          rooms: roomInclude,
        },
      }),
    ]);

    const allOffers: OfferWithRelations[] = [
      ...categories.flatMap((c) => c.offers as unknown as OfferWithRelations[]),
      ...(orphanOffers as unknown as OfferWithRelations[]),
    ];
    const usersMap = await this.loadUsersMap(allOffers, userId);

    const combined: Array<{ isVirtualOffer: boolean; cat: CategoryWithRelations }> = [
      ...categories.map((cat) => ({ isVirtualOffer: false, cat: cat as unknown as CategoryWithRelations })),
      ...(orphanOffers as unknown as OfferWithRelations[]).map((o) => ({
        isVirtualOffer: true,
        cat: this.buildVirtualCategoryFromOffer(o),
      })),
    ];

    let summaries = combined
      .map(({ isVirtualOffer, cat }) => {
        const built = this.toCategorySummaryAndRooms(
          { ...cat, isVirtualOffer },
          cat.offers as unknown as OfferWithRelations[],
          usersMap,
          eligCtx,
          userId,
          now,
        );
        return built;
      })
      .filter((item) => item.summary.totalRoomCount > 0 || !item.summary.isVirtualOffer);

    // Server-side filters
    const q = filters.q?.trim().toLowerCase();
    if (q) {
      summaries = summaries.filter(({ summary, rooms }) => {
        const hay = [
          summary.titleEn,
          summary.titleHi ?? '',
          summary.descriptionEn ?? '',
          summary.examName?.en ?? '',
          summary.subjectName?.en ?? '',
          ...rooms.map((r) => r.title ?? ''),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    if (filters.format && filters.format !== 'all') {
      summaries = summaries.filter(({ summary }) => summary.formats.some((f) => f.formatKey === filters.format));
    }

    if (filters.availability && filters.availability !== 'all') {
      if (filters.availability === 'mine') {
        summaries = summaries.filter(({ summary }) => summary.myBookingCount > 0);
      } else if (filters.availability === 'open') {
        summaries = summaries.filter(({ summary }) => summary.openRoomCount > 0);
      } else if (filters.availability === 'upcoming') {
        summaries = summaries.filter(({ summary }) => summary.upcomingRoomCount > 0 || (summary.nextStartsAt && Date.parse(summary.nextStartsAt) > now.getTime()));
      } else if (filters.availability === 'full') {
        summaries = summaries.filter(({ summary }) => summary.fullRoomCount > 0 || summary.availabilityStatus === 'FULL');
      } else if (filters.availability === 'completed') {
        summaries = summaries.filter(({ summary }) => summary.completedRoomCount > 0 || summary.availabilityStatus === 'COMPLETED');
      }
    }

    if (filters.status && filters.status !== 'all') {
      const targetStates: Record<string, DuelRoomLifecycleState[]> = {
        open: ['REGISTRATION_OPEN'],
        upcoming: ['UPCOMING'],
        full: ['FULL', 'PREPARING'],
        live: ['LIVE'],
        completed: ['COMPLETED'],
        cancelled: ['CANCELLED', 'REFUNDED'],
      };
      const allowed = targetStates[filters.status];
      if (allowed) {
        summaries = summaries.filter(({ rooms }) => rooms.some((r) => allowed.includes(r.lifecycleState)));
      }
    }

    if (filters.minEntry != null) {
      summaries = summaries.filter(({ summary }) => summary.entryCoinsMax >= filters.minEntry!);
    }
    if (filters.maxEntry != null) {
      summaries = summaries.filter(({ summary }) => summary.entryCoinsMin <= filters.maxEntry!);
    }
    if (filters.minSeats != null && filters.minSeats > 0) {
      summaries = summaries.filter(({ rooms }) => rooms.some((r) => r.canJoin && r.seatsRemaining >= filters.minSeats!));
    }
    if (filters.date === 'today') {
      const endOfDay = new Date(now);
      endOfDay.setHours(23, 59, 59, 999);
      summaries = summaries.filter(({ rooms }) =>
        rooms.some((r) => r.startsAt && Date.parse(r.startsAt) <= endOfDay.getTime() && ['REGISTRATION_OPEN', 'UPCOMING', 'FULL', 'PREPARING'].includes(r.lifecycleState)),
      );
    }

    const resultList = summaries.map((s) => s.summary);
    const sort = filters.sort ?? 'soonest';
    resultList.sort((a, b) => {
      if (sort === 'fee_asc') return a.entryCoinsMin - b.entryCoinsMin || a.sortOrder - b.sortOrder;
      if (sort === 'fee_desc') return b.entryCoinsMax - a.entryCoinsMax || a.sortOrder - b.sortOrder;
      if (sort === 'newest') return a.sortOrder - b.sortOrder;
      // 'soonest': prioritize joinable & upcoming categories by soonest start / order
      const aOpen = a.openRoomCount > 0 ? 0 : a.upcomingRoomCount > 0 ? 1 : 2;
      const bOpen = b.openRoomCount > 0 ? 0 : b.upcomingRoomCount > 0 ? 1 : 2;
      if (aOpen !== bOpen) return aOpen - bOpen;
      const aTime = a.nextStartsAt ? Date.parse(a.nextStartsAt) : Number.MAX_SAFE_INTEGER;
      const bTime = b.nextStartsAt ? Date.parse(b.nextStartsAt) : Number.MAX_SAFE_INTEGER;
      if (aTime !== bTime) return aTime - bTime;
      return a.sortOrder - b.sortOrder;
    });

    return {
      categories: resultList,
      totalCount: resultList.length,
      wallet: {
        eligibleCoins: eligCtx.eligibleCoins,
        earnedCoins: eligCtx.wallet.earned,
        purchasedCoins: eligCtx.wallet.purchased,
        entrySource: eligCtx.effectiveSource,
      },
      serverNow: now.toISOString(),
    };
  }

  async getCategoryDetail(userId: string, idOrSlug: string): Promise<DuelCategoryDetailDto> {
    const now = new Date();
    const eligCtx = await this.getUserEligibilityContext(userId);
    let isVirtual = false;
    let catRecord: CategoryWithRelations | null = null;

    if (idOrSlug.startsWith('offer:')) {
      const offerId = idOrSlug.slice(6);
      const o = await this.prisma.duelOffer.findUnique({
        where: { id: offerId },
        include: {
          exam: { select: { id: true, nameEn: true, nameHi: true } },
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          rooms: roomInclude,
        },
      });
      if (o) {
        isVirtual = true;
        catRecord = this.buildVirtualCategoryFromOffer(o as unknown as OfferWithRelations);
      }
    } else {
      const found = await this.prisma.duelCategory.findFirst({
        where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
        include: {
          exam: { select: { id: true, nameEn: true, nameHi: true } },
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          chapter: { select: { id: true, nameEn: true, nameHi: true } },
          topic: { select: { id: true, nameEn: true, nameHi: true } },
          offers: {
            where: { status: { in: ['LIVE', 'PAUSED', 'CLOSED'] } },
            include: {
              exam: { select: { id: true, nameEn: true, nameHi: true } },
              subject: { select: { id: true, nameEn: true, nameHi: true } },
              rooms: roomInclude,
            },
          },
        },
      });
      if (found) {
        catRecord = found as unknown as CategoryWithRelations;
      } else {
        const o = await this.prisma.duelOffer.findUnique({
          where: { id: idOrSlug },
          include: {
            exam: { select: { id: true, nameEn: true, nameHi: true } },
            subject: { select: { id: true, nameEn: true, nameHi: true } },
            rooms: roomInclude,
          },
        });
        if (o) {
          isVirtual = true;
          catRecord = this.buildVirtualCategoryFromOffer(o as unknown as OfferWithRelations);
        }
      }
    }

    if (!catRecord) throw new NotFoundException('Stake Duel category not found');

    const offers = catRecord.offers as unknown as OfferWithRelations[];
    const usersMap = await this.loadUsersMap(offers, userId);
    const { summary, rooms } = this.toCategorySummaryAndRooms(
      { ...catRecord, isVirtualOffer: isVirtual },
      offers,
      usersMap,
      eligCtx,
      userId,
      now,
    );

    const minEntry = summary.entryCoinsMin;
    return {
      category: summary,
      rules: {
        generalEn: catRecord.rulesEn ?? offers.find((o) => o.rulesEn)?.rulesEn ?? null,
        generalHi: catRecord.rulesHi ?? offers.find((o) => o.rulesHi)?.rulesHi ?? null,
        scoringEn: catRecord.scoringRulesEn,
        scoringHi: catRecord.scoringRulesHi,
        tiePolicyEn: catRecord.tiePolicyEn,
        tiePolicyHi: catRecord.tiePolicyHi,
        cancellationPolicyEn: catRecord.cancellationPolicyEn,
        cancellationPolicyHi: catRecord.cancellationPolicyHi,
        joiningRestrictionsEn: catRecord.joiningRestrictionsEn,
        joiningRestrictionsHi: catRecord.joiningRestrictionsHi,
        minParticipationNoteEn: catRecord.minParticipationNoteEn,
        minParticipationNoteHi: catRecord.minParticipationNoteHi,
        platformFeePercent: summary.platformFeePercent,
      },
      rooms,
      wallet: {
        eligibleCoins: eligCtx.eligibleCoins,
        earnedCoins: eligCtx.wallet.earned,
        purchasedCoins: eligCtx.wallet.purchased,
        entrySource: eligCtx.effectiveSource,
        canAffordMinEntry: minEntry > 0 && eligCtx.eligibleCoins >= minEntry,
      },
      serverNow: now.toISOString(),
    };
  }

  async myBookings(userId: string): Promise<{
    active: MyStakeBookingDto[];
    history: MyStakeBookingDto[];
    serverNow: string;
  }> {
    const now = new Date();
    const seatRows = await this.prisma.duelRoomSeat.findMany({
      where: { userId },
      orderBy: { joinedAt: 'desc' },
      take: 60,
      include: {
        room: {
          include: {
            seats: true,
            offer: {
              include: {
                category: { select: { id: true, titleEn: true, titleHi: true } },
              },
            },
          },
        },
      },
    });

    const cancelledKeys = seatRows
      .filter((s) => s.room.status === 'CANCELLED')
      .map((s) => `duel:refund:${s.roomId}:${s.cycle}:${userId}`);
    const refunds = cancelledKeys.length
      ? await this.prisma.walletTxn.findMany({
          where: { userId, type: 'DUEL_REFUND', idempotencyKey: { in: cancelledKeys } },
          select: { idempotencyKey: true },
        })
      : [];
    const refundedSet = new Set(refunds.map((r) => r.idempotencyKey));

    const seenKeys = new Set<string>();
    const active: MyStakeBookingDto[] = [];
    const history: MyStakeBookingDto[] = [];

    for (const s of seatRows) {
      const dedupeKey = `${s.roomId}:${s.cycle}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const room = s.room;
      const offer = room.offer;
      const playersPerSide = teamSizeToPlayers(room.teamSize ?? 1);
      const formatKey = playersToTeamSize(playersPerSide);
      const totalSeats = playersPerSide * 2;
      const isCurrentCycle = s.cycle === room.cycle;
      const cycleSeats = room.seats.filter((rs) => rs.cycle === s.cycle);
      const side = s.side === 'B' ? 'B' : 'A';
      const refundKey = `duel:refund:${room.id}:${s.cycle}:${userId}`;
      const isRefunded = refundedSet.has(refundKey);
      const refundStatus: MyStakeBookingDto['refundStatus'] =
        room.status === 'CANCELLED' ? (isRefunded ? 'REFUNDED' : 'REFUND_PENDING') : 'NONE';

      // Older cycles of a reopened room belong to historical/refunded ledger rather than current cycle
      let lifecycleState: DuelRoomLifecycleState;
      if (!isCurrentCycle && room.status !== 'FINISHED' && room.status !== 'CANCELLED') {
        lifecycleState = 'REFUNDED';
      } else {
        lifecycleState = this.computeRoomLifecycle(
          room as unknown as OfferWithRelations['rooms'][number],
          offer as unknown as OfferWithRelations,
          cycleSeats as unknown as OfferWithRelations['rooms'][number]['seats'],
          now,
          isRefunded,
        ).lifecycleState;
      }

      const categoryId = offer.category?.id ?? `offer:${offer.id}`;
      const categoryTitleEn = offer.category?.titleEn ?? offer.titleEn;
      const categoryTitleHi = offer.category?.titleHi ?? offer.titleHi;
      const cutoffMs = (offer.registrationCutoffMinutes ?? 0) * 60_000;
      const regClosesAt = room.startsAt ? new Date(room.startsAt.getTime() - cutoffMs) : null;
      const won =
        room.status === 'FINISHED' && room.winnerSide
          ? room.winnerSide === 'DRAW'
            ? null
            : room.winnerSide === side
          : null;

      // Confirmed room seats cannot be cancelled manually by users once locked in escrow;
      // refunds trigger automatically only via admin cancellation or unmet room/tie conditions.
      const canCancel = false;
      const canJoinMatch =
        isCurrentCycle && (room.status === 'MATCHED' || room.status === 'ACTIVE') && !!room.duelId;
      const canViewResult = room.status === 'FINISHED' && !!room.duelId;

      const dto: MyStakeBookingDto = {
        bookingId: s.id,
        roomId: room.id,
        offerId: offer.id,
        categoryId,
        categoryTitleEn,
        categoryTitleHi,
        roomTitle: room.title?.trim() || `Room #${room.seq}`,
        roomSeq: room.seq,
        duelId: isCurrentCycle ? room.duelId : null,
        teamSize: playersPerSide,
        formatKey,
        side,
        slotNumber: s.slotNumber,
        entryCoins: room.entryCoins,
        teamPrizeCoins: room.prizeCoins,
        perPlayerPrizeCoins: Math.floor(room.prizeCoins / playersPerSide),
        lifecycleState,
        rawStatus: room.status,
        refundStatus,
        cancelReason: room.cancelReason,
        startsAt: room.startsAt?.toISOString() ?? null,
        regClosesAt: regClosesAt?.toISOString() ?? null,
        readyBy: room.readyBy?.toISOString() ?? null,
        settledAt: room.settledAt?.toISOString() ?? null,
        bookedAt: s.joinedAt.toISOString(),
        canCancel,
        canJoinMatch,
        canViewResult,
        filledSeats: cycleSeats.length,
        totalSeats,
        winnerSide: room.winnerSide,
        won,
      };

      const isActive =
        isCurrentCycle &&
        (['WAITING', 'MATCHED', 'ACTIVE'].includes(room.status) ||
          (room.status === 'CANCELLED' && refundStatus === 'REFUND_PENDING'));
      if (isActive) active.push(dto);
      else history.push(dto);
    }

    active.sort((a, b) => {
      const aTime = a.startsAt ? Date.parse(a.startsAt) : Number.MAX_SAFE_INTEGER;
      const bTime = b.startsAt ? Date.parse(b.startsAt) : Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    });

    return { active, history, serverNow: now.toISOString() };
  }

  async reconcileBooking(userId: string, idempotencyKey: string): Promise<BookingReconcileDto> {
    const attempt = await this.prisma.duelBookingAttempt.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
    });
    if (!attempt) {
      return { status: 'NOT_FOUND', idempotencyKey };
    }
    let booking: MyStakeBookingDto | null = null;
    if (attempt.status === 'CONFIRMED') {
      const mine = await this.myBookings(userId);
      booking =
        mine.active.find((b) => b.roomId === attempt.roomId) ??
        mine.history.find((b) => b.roomId === attempt.roomId) ??
        null;
    }
    return {
      status: attempt.status as BookingReconcileDto['status'],
      idempotencyKey,
      roomId: attempt.roomId,
      categoryId: booking?.categoryId,
      seatId: attempt.seatId ?? undefined,
      duelId: attempt.duelId ?? booking?.duelId ?? null,
      failureCode: attempt.failureCode,
      failureMessage: attempt.failureMessage,
      booking,
    };
  }

  // ------------------------------------------------------------- Admin Categories & Rooms

  async adminCategories(): Promise<AdminDuelCategoryDto[]> {
    const cats = await this.prisma.duelCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      include: {
        exam: { select: { nameEn: true } },
        subject: { select: { nameEn: true } },
        offers: {
          include: {
            rooms: { select: { status: true } },
          },
        },
      },
    });
    return cats.map((c) => {
      const activeOffers = c.offers.filter((o) => o.status === 'LIVE');
      const allRooms = c.offers.flatMap((o) => o.rooms);
      const openRooms = allRooms.filter((r) => r.status === 'OPEN' || r.status === 'WAITING');
      const formats = Array.from(
        new Set(c.offers.map((o) => playersToTeamSize(teamSizeToPlayers(o.teamSize ?? 1)))),
      ).sort();
      return {
        id: c.id,
        slug: c.slug,
        titleEn: c.titleEn,
        titleHi: c.titleHi,
        descriptionEn: c.descriptionEn,
        descriptionHi: c.descriptionHi,
        icon: c.icon,
        imageUrl: c.imageUrl,
        accentColor: c.accentColor,
        sortOrder: c.sortOrder,
        visible: c.visible,
        featured: c.featured,
        examId: c.examId,
        examName: c.exam?.nameEn ?? null,
        subjectId: c.subjectId,
        subjectName: c.subject?.nameEn ?? null,
        chapterId: c.chapterId,
        topicId: c.topicId,
        questionCount: c.questionCount,
        secondsPerQuestion: c.secondsPerQuestion,
        matchDurationSec: c.matchDurationSec,
        rulesEn: c.rulesEn,
        rulesHi: c.rulesHi,
        scoringRulesEn: c.scoringRulesEn,
        scoringRulesHi: c.scoringRulesHi,
        tiePolicyEn: c.tiePolicyEn,
        tiePolicyHi: c.tiePolicyHi,
        cancellationPolicyEn: c.cancellationPolicyEn,
        cancellationPolicyHi: c.cancellationPolicyHi,
        joiningRestrictionsEn: c.joiningRestrictionsEn,
        joiningRestrictionsHi: c.joiningRestrictionsHi,
        minParticipationNoteEn: c.minParticipationNoteEn,
        minParticipationNoteHi: c.minParticipationNoteHi,
        platformFeePercent: c.platformFeePercent,
        eligibility: (c.eligibility ?? {}) as Eligibility,
        createdAt: c.createdAt.toISOString(),
        offerCount: c.offers.length,
        activeOfferCount: activeOffers.length,
        totalRoomCount: allRooms.length,
        openRoomCount: openRooms.length,
        formats,
      };
    });
  }

  async createCategory(input: DuelCategoryCreateInput, actor: AuditActor) {
    const baseSlug = input.slug?.trim() || this.slugify(input.titleEn);
    let slug = baseSlug;
    const collision = await this.prisma.duelCategory.findUnique({ where: { slug }, select: { id: true } });
    if (collision) {
      slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    }
    const created = await this.prisma.duelCategory.create({
      data: {
        slug,
        titleEn: input.titleEn.trim(),
        titleHi: input.titleHi?.trim() || null,
        descriptionEn: input.descriptionEn?.trim() || null,
        descriptionHi: input.descriptionHi?.trim() || null,
        icon: input.icon || 'swords',
        imageUrl: input.imageUrl?.trim() || null,
        accentColor: input.accentColor || '#F59E0B',
        sortOrder: input.sortOrder ?? 0,
        visible: input.visible ?? true,
        featured: input.featured ?? false,
        examId: input.examId || null,
        subjectId: input.subjectId || null,
        chapterId: input.chapterId || null,
        topicId: input.topicId || null,
        questionCount: input.questionCount ?? 10,
        secondsPerQuestion: input.secondsPerQuestion ?? 20,
        matchDurationSec: input.matchDurationSec ?? (input.questionCount ?? 10) * (input.secondsPerQuestion ?? 20),
        rulesEn: input.rulesEn?.trim() || null,
        rulesHi: input.rulesHi?.trim() || null,
        scoringRulesEn: input.scoringRulesEn?.trim() || null,
        scoringRulesHi: input.scoringRulesHi?.trim() || null,
        tiePolicyEn: input.tiePolicyEn?.trim() || null,
        tiePolicyHi: input.tiePolicyHi?.trim() || null,
        cancellationPolicyEn: input.cancellationPolicyEn?.trim() || null,
        cancellationPolicyHi: input.cancellationPolicyHi?.trim() || null,
        joiningRestrictionsEn: input.joiningRestrictionsEn?.trim() || null,
        joiningRestrictionsHi: input.joiningRestrictionsHi?.trim() || null,
        minParticipationNoteEn: input.minParticipationNoteEn?.trim() || null,
        minParticipationNoteHi: input.minParticipationNoteHi?.trim() || null,
        platformFeePercent: input.platformFeePercent ?? 0,
        eligibility: (input.eligibility ?? {}) as Prisma.InputJsonValue,
        createdById: actor.id ?? null,
      },
    });
    await this.audit.log(actor, {
      action: 'paidduel.category_create',
      entityType: 'DuelCategory',
      entityId: created.id,
      after: { titleEn: created.titleEn, slug: created.slug },
    });
    return created;
  }

  async updateCategory(id: string, patch: DuelCategoryUpdateInput, actor: AuditActor) {
    const existing = await this.prisma.duelCategory.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Stake Duel category not found');
    const updated = await this.prisma.duelCategory.update({
      where: { id },
      data: {
        ...(patch.slug !== undefined && { slug: patch.slug }),
        ...(patch.titleEn !== undefined && { titleEn: patch.titleEn.trim() }),
        ...(patch.titleHi !== undefined && { titleHi: patch.titleHi?.trim() || null }),
        ...(patch.descriptionEn !== undefined && { descriptionEn: patch.descriptionEn?.trim() || null }),
        ...(patch.descriptionHi !== undefined && { descriptionHi: patch.descriptionHi?.trim() || null }),
        ...(patch.icon !== undefined && { icon: patch.icon }),
        ...(patch.imageUrl !== undefined && { imageUrl: patch.imageUrl?.trim() || null }),
        ...(patch.accentColor !== undefined && { accentColor: patch.accentColor }),
        ...(patch.sortOrder !== undefined && { sortOrder: patch.sortOrder }),
        ...(patch.visible !== undefined && { visible: patch.visible }),
        ...(patch.featured !== undefined && { featured: patch.featured }),
        ...(patch.examId !== undefined && { examId: patch.examId || null }),
        ...(patch.subjectId !== undefined && { subjectId: patch.subjectId || null }),
        ...(patch.chapterId !== undefined && { chapterId: patch.chapterId || null }),
        ...(patch.topicId !== undefined && { topicId: patch.topicId || null }),
        ...(patch.questionCount !== undefined && { questionCount: patch.questionCount }),
        ...(patch.secondsPerQuestion !== undefined && { secondsPerQuestion: patch.secondsPerQuestion }),
        ...(patch.matchDurationSec !== undefined && { matchDurationSec: patch.matchDurationSec }),
        ...(patch.rulesEn !== undefined && { rulesEn: patch.rulesEn?.trim() || null }),
        ...(patch.rulesHi !== undefined && { rulesHi: patch.rulesHi?.trim() || null }),
        ...(patch.scoringRulesEn !== undefined && { scoringRulesEn: patch.scoringRulesEn?.trim() || null }),
        ...(patch.scoringRulesHi !== undefined && { scoringRulesHi: patch.scoringRulesHi?.trim() || null }),
        ...(patch.tiePolicyEn !== undefined && { tiePolicyEn: patch.tiePolicyEn?.trim() || null }),
        ...(patch.tiePolicyHi !== undefined && { tiePolicyHi: patch.tiePolicyHi?.trim() || null }),
        ...(patch.cancellationPolicyEn !== undefined && { cancellationPolicyEn: patch.cancellationPolicyEn?.trim() || null }),
        ...(patch.cancellationPolicyHi !== undefined && { cancellationPolicyHi: patch.cancellationPolicyHi?.trim() || null }),
        ...(patch.joiningRestrictionsEn !== undefined && { joiningRestrictionsEn: patch.joiningRestrictionsEn?.trim() || null }),
        ...(patch.joiningRestrictionsHi !== undefined && { joiningRestrictionsHi: patch.joiningRestrictionsHi?.trim() || null }),
        ...(patch.minParticipationNoteEn !== undefined && { minParticipationNoteEn: patch.minParticipationNoteEn?.trim() || null }),
        ...(patch.minParticipationNoteHi !== undefined && { minParticipationNoteHi: patch.minParticipationNoteHi?.trim() || null }),
        ...(patch.platformFeePercent !== undefined && { platformFeePercent: patch.platformFeePercent }),
        ...(patch.eligibility !== undefined && { eligibility: patch.eligibility as Prisma.InputJsonValue }),
      },
    });
    if (patch.applyFeeToOpenOffers && patch.platformFeePercent !== undefined) {
      const targetFee = Math.min(50, Math.max(0, patch.platformFeePercent));
      const linkedOffers = await this.prisma.duelOffer.findMany({
        where: { categoryId: id, status: { in: ['LIVE', 'PAUSED', 'DRAFT'] } },
        select: { id: true, entryCoins: true, teamSize: true },
      });
      await this.prisma.$transaction(async (tx) => {
        for (const o of linkedOffers) {
          const perSide = teamSizeToPlayers(o.teamSize ?? 1);
          const totalPool = o.entryCoins * perSide * 2;
          const rawPrize = Math.max(0, Math.floor((totalPool * (100 - targetFee)) / 100));
          const alignedPrize = perSide > 1 ? rawPrize - (rawPrize % perSide) : rawPrize;
          await tx.duelOffer.update({ where: { id: o.id }, data: { prizeCoins: alignedPrize } });
          // Safely update only completely unbooked OPEN rooms so existing confirmed players never experience mid-flight term drift
          await tx.duelRoom.updateMany({
            where: { offerId: o.id, status: 'OPEN', seats: { none: {} } },
            data: { prizeCoins: alignedPrize },
          });
        }
      });
    }
    await this.audit.log(actor, {
      action: 'paidduel.category_update',
      entityType: 'DuelCategory',
      entityId: id,
      before: { titleEn: existing.titleEn, visible: existing.visible, platformFeePercent: existing.platformFeePercent },
      after: { titleEn: updated.titleEn, visible: updated.visible, platformFeePercent: updated.platformFeePercent, applyFeeToOpenOffers: Boolean(patch.applyFeeToOpenOffers) },
    });
    return updated;
  }

  async deleteCategory(id: string, actor: AuditActor) {
    const activeBookedRooms = await this.prisma.duelRoom.count({
      where: { offer: { categoryId: id }, status: { in: ['WAITING', 'MATCHED', 'ACTIVE'] } },
    });
    if (activeBookedRooms > 0) {
      throw new ConflictException('Cancel or settle booked rooms before deleting this category.');
    }
    await this.prisma.duelCategory.delete({ where: { id } });
    await this.audit.log(actor, {
      action: 'paidduel.category_delete',
      entityType: 'DuelCategory',
      entityId: id,
    });
    return { ok: true };
  }

  async updateAdminRoom(roomId: string, patch: AdminPaidDuelRoomUpdateInput, actor: AuditActor) {
    const room = await this.prisma.duelRoom.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Room not found');
    if (patch.startsAt) {
      await this.paidDuels.rescheduleRoom(roomId, patch.startsAt, actor);
    }
    if (patch.title !== undefined) {
      const updated = await this.prisma.duelRoom.update({
        where: { id: roomId },
        data: { title: patch.title?.trim() || null },
      });
      await this.audit.log(actor, {
        action: 'paidduel.room_rename',
        entityType: 'DuelRoom',
        entityId: roomId,
        after: { title: updated.title },
      });
    }
    return { ok: true };
  }
}
