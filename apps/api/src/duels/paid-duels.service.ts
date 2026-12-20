import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { Prisma, type Difficulty, type DuelOffer, type DuelRoom } from '@prisma/client';
import {
  playersToTeamSize,
  teamSizeToPlayers,
  type AdminPaidDuelOfferDto,
  type AdminPaidDuelRoomDto,
  type DuelRoomSeatDto,
  type Eligibility,
  type PaidDuelBulkCreateInput,
  type PaidDuelJoinResultDto,
  type PaidDuelJoinSeatInput,
  type PaidDuelOfferDto,
  type PaidDuelOfferInput,
  type PaidDuelOfferUpdate,
  type PaidDuelRoomSummaryDto,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { isMinor } from '../auth/user-mapper';
import { AdaptiveScheduler, type ScheduleHint } from '../common/adaptive-scheduler';
import { AuditService, type AuditActor } from '../common/audit.service';
import { audienceReason } from '../common/eligibility';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { wakeBackgroundJob } from '../common/runtime-metrics';
import { istDayStart } from '../engagement/engagement.services';
import { NotificationsService } from '../notifications/notifications.service';
import { Account, LedgerService } from '../payments/ledger.service';
import { WalletService } from '../wallet/wallet.service';
import { CompetePolicyService } from './compete-policy.service';

import { minimumTeamHumans, roomTeams, teamPrize, teamRules } from './paid-team-rules';

export const PAID_ROOM_CANCELLED_CHANNEL = 'paid:room_cancelled';
export const PAID_ROOM_UPDATED_CHANNEL = 'paid:room_updated';
export const PAID_ROOM_LOBBY_CHANNEL = 'paid:room_lobby';

type Tx = Prisma.TransactionClient;

function nextCadenceStart(nowMs: number, cadenceMs: number, cutoffMinutes: number): number {
  const earliest = nowMs + Math.max(2, cutoffMinutes + 1) * 60_000;
  return Math.ceil(earliest / cadenceMs) * cadenceMs;
}
const IN_PLAY = ['WAITING', 'MATCHED', 'ACTIVE'] as const;

export type PaidRoomCancelledListener = (
  userId: string,
  payload: { duelId: string | null; roomId: string; message: string; refunded?: boolean },
) => void;

export type PaidRoomUpdatedListener = (
  userId: string,
  payload: PaidDuelRoomSummaryDto & { message?: string },
) => void;

export type PaidRoomLobbyListener = (payload: {
  roomId: string;
  offerId: string;
  categoryId: string | null;
}) => void;

export interface PaidOffersFilter {
  mine?: boolean;
  teamSize?: string;
  examId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  difficulty?: string;
  status?: string;
}

type SeatRowLike = {
  id?: string;
  roomId?: string;
  cycle: number;
  side: string;
  slotNumber: number;
  userId: string | null;
  botPersonaId: string | null;
  joinedAt?: Date | null;
  botPersona?: { name: string } | null;
};

type RoomLike = Pick<
  DuelRoom,
  'id' | 'seq' | 'status' | 'entryCoins' | 'prizeCoins' | 'playerAId' | 'playerBId' | 'botPersonaId' | 'duelId' | 'cycle' | 'winnerId' | 'waitingUntil' | 'readyBy'
> & {
  teamSize?: number;
  offer?: { teamRules?: unknown };
  winnerSide?: string | null;
  cancelReason?: string | null;
  startsAt?: Date | null;
  updatedAt?: Date | null;
  settledAt?: Date | null;
  seats?: SeatRowLike[];
  botPersona?: { id: string; name: string } | null;
};

type UserSummaryRow = {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  duelRating?: number;
};

/**
 * Admin-created 1vs1..4vs4 coin duels (instant or scheduled multi-room arenas).
 * The server is the only authority on money and results:
 *  - the app names an offer/room/seat; entry, prize and eligibility all come from the database;
 *  - the entry is moved into escrow in the same transaction that claims the seat (no seat without coins, no coins without a seat);
 *  - settlement runs once, from the server's own duel result, and every step is idempotent in the coin ledger;
 *  - a no-show, an abandoned duel, a cancelled/underfilled room or a same-score draw refunds every escrowed entry.
 */
@Injectable()
export class PaidDuelsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('PaidDuels');
  private readonly roomCancelledListeners: PaidRoomCancelledListener[] = [];
  private readonly roomUpdatedListeners: PaidRoomUpdatedListener[] = [];
  private readonly roomLobbyListeners: PaidRoomLobbyListener[] = [];
  private scheduler?: AdaptiveScheduler;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly wallet: WalletService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly redis: RedisService,
    @Optional() private readonly ledger?: LedgerService,
    @Optional() private readonly competePolicy?: CompetePolicyService,
  ) {}

  private async coinValuePaise(): Promise<number> {
    const ws = await this.wallet.settings().catch(() => null)
      ?? await this.config.get('wallet.settings').catch(() => null);
    return Math.max(1, Number((ws as { coinValuePaise?: number } | null)?.coinValuePaise ?? 10));
  }

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.DUELS_ENGINE_ENABLED === 'false') return;
    this.scheduler = new AdaptiveScheduler({
      name: 'paid-duels-sweep',
      baseIntervalMs: 5_000,
      maxIdleIntervalMs: 1_800_000,
      initialDelayMs: 5_000,
      lockName: 'job:paid-duels-sweep',
      lockTtlMs: 20_000,
      wakeKey: 'paid-duels-sweep',
      redis: this.redis,
      run: () => this.sweep(),
    });
    this.scheduler.start();
    if (typeof this.redis?.subscribe === 'function') {
      void this.redis.subscribe(PAID_ROOM_CANCELLED_CHANNEL, (raw) => {
        const evt = raw as { userId?: string; payload?: { duelId: string | null; roomId: string; message: string; refunded?: boolean } } | null;
        if (evt?.userId && evt.payload) {
          for (const cb of [...this.roomCancelledListeners]) {
            try {
              cb(evt.userId, evt.payload);
            } catch (e) {
              this.logger.warn(`roomCancelled redis listener failed: ${(e as Error).message}`);
            }
          }
        }
      });
      void this.redis.subscribe(PAID_ROOM_UPDATED_CHANNEL, (raw) => {
        const evt = raw as { userId?: string; payload?: PaidDuelRoomSummaryDto & { message?: string } } | null;
        if (evt?.userId && evt.payload) {
          for (const cb of [...this.roomUpdatedListeners]) {
            try {
              cb(evt.userId, evt.payload);
            } catch (e) {
              this.logger.warn(`roomUpdated redis listener failed: ${(e as Error).message}`);
            }
          }
        }
      });
      void this.redis.subscribe(PAID_ROOM_LOBBY_CHANNEL, (raw) => {
        const evt = raw as { roomId?: string; offerId?: string; categoryId?: string | null } | null;
        if (evt?.roomId && evt.offerId) {
          for (const cb of [...this.roomLobbyListeners]) {
            try {
              cb({ roomId: evt.roomId, offerId: evt.offerId, categoryId: evt.categoryId ?? null });
            } catch (e) {
              this.logger.warn(`roomLobby redis listener failed: ${(e as Error).message}`);
            }
          }
        }
      });
    }
  }

  onModuleDestroy() {
    this.scheduler?.stop();
  }

  onRoomCancelled(cb: PaidRoomCancelledListener): () => void {
    this.roomCancelledListeners.push(cb);
    return () => {
      const idx = this.roomCancelledListeners.indexOf(cb);
      if (idx >= 0) this.roomCancelledListeners.splice(idx, 1);
    };
  }

  onRoomUpdated(cb: PaidRoomUpdatedListener): () => void {
    this.roomUpdatedListeners.push(cb);
    return () => {
      const idx = this.roomUpdatedListeners.indexOf(cb);
      if (idx >= 0) this.roomUpdatedListeners.splice(idx, 1);
    };
  }

  onRoomLobby(cb: PaidRoomLobbyListener): () => void {
    this.roomLobbyListeners.push(cb);
    return () => {
      const idx = this.roomLobbyListeners.indexOf(cb);
      if (idx >= 0) this.roomLobbyListeners.splice(idx, 1);
    };
  }

  private notifyRoomLobby(payload: { roomId: string; offerId: string; categoryId: string | null }) {
    if (typeof this.redis?.publish === 'function' && this.redis.enabled) {
      void this.redis.publish(PAID_ROOM_LOBBY_CHANNEL, payload).catch(() => undefined);
      return;
    }
    for (const cb of [...this.roomLobbyListeners]) {
      try {
        cb(payload);
      } catch (e) {
        this.logger.warn(`roomLobby listener failed: ${(e as Error).message}`);
      }
    }
  }

  private notifyRoomCancelled(userId: string, payload: { duelId: string | null; roomId: string; message: string; refunded?: boolean }) {
    if (typeof this.redis?.publish === 'function' && this.redis.enabled) {
      void this.redis.publish(PAID_ROOM_CANCELLED_CHANNEL, { userId, payload }).catch(() => undefined);
      return;
    }
    for (const cb of [...this.roomCancelledListeners]) {
      try {
        cb(userId, payload);
      } catch (e) {
        this.logger.warn(`roomCancelled listener failed: ${(e as Error).message}`);
      }
    }
  }

  private notifyRoomUpdated(userId: string, payload: PaidDuelRoomSummaryDto & { message?: string }) {
    if (typeof this.redis?.publish === 'function' && this.redis.enabled) {
      void this.redis.publish(PAID_ROOM_UPDATED_CHANNEL, { userId, payload }).catch(() => undefined);
      return;
    }
    for (const cb of [...this.roomUpdatedListeners]) {
      try {
        cb(userId, payload);
      } catch (e) {
        this.logger.warn(`roomUpdated listener failed: ${(e as Error).message}`);
      }
    }
  }

  policy() {
    return this.config.get('duels.paid');
  }

  // ------------------------------------------------------------- Helpers

  private currentCycleSeats(room: RoomLike): SeatRowLike[] {
    const seats = (room.seats ?? []).filter((s) => s.cycle === room.cycle).sort((a, b) => a.slotNumber - b.slotNumber);
    if (seats.length > 0) return seats;
    const playersPerSide = teamSizeToPlayers(room.teamSize ?? 1);
    const fallback: SeatRowLike[] = [];
    if (room.playerAId) fallback.push({ cycle: room.cycle, side: 'A', slotNumber: 1, userId: room.playerAId, botPersonaId: null });
    if (room.playerBId) fallback.push({ cycle: room.cycle, side: 'B', slotNumber: playersPerSide + 1, userId: room.playerBId, botPersonaId: null });
    else if (room.botPersonaId) fallback.push({ cycle: room.cycle, side: 'B', slotNumber: playersPerSide + 1, userId: null, botPersonaId: room.botPersonaId });
    return fallback;
  }

  private humanUserIdsForRoom(room: RoomLike): string[] {
    const seats = this.currentCycleSeats(room);
    const ids = seats.map((s) => s.userId).filter(Boolean) as string[];
    if (ids.length > 0) return [...new Set(ids)];
    return [...new Set([room.playerAId, room.playerBId].filter(Boolean) as string[])];
  }

  buildRoomSeats(room: RoomLike, users: Map<string, UserSummaryRow>, viewerUserId?: string): DuelRoomSeatDto[] {
    const playersPerSide = teamSizeToPlayers(room.teamSize ?? 1);
    const maxPlayers = playersPerSide * 2;
    const occupied = new Map<number, SeatRowLike>();
    for (const s of this.currentCycleSeats(room)) occupied.set(s.slotNumber, s);

    const out: DuelRoomSeatDto[] = [];
    for (let slot = 1; slot <= maxPlayers; slot++) {
      const side: 'A' | 'B' = slot <= playersPerSide ? 'A' : 'B';
      const rec = occupied.get(slot);
      if (rec?.userId) {
        const u = users.get(rec.userId);
        out.push({
          slotNumber: slot,
          side,
          userId: rec.userId,
          displayName: u?.displayName ?? 'Player',
          avatarUrl: u?.avatarUrl ?? null,
          rating: u?.duelRating ?? null,
          isBot: false,
          isMe: viewerUserId ? rec.userId === viewerUserId : false,
          joinedAt: rec.joinedAt ? rec.joinedAt.toISOString() : null,
        });
      } else if (rec?.botPersonaId) {
        out.push({
          slotNumber: slot,
          side,
          userId: null,
          displayName: rec.botPersona?.name ?? room.botPersona?.name ?? 'Bot',
          avatarUrl: null,
          rating: null,
          isBot: true,
          isMe: false,
          joinedAt: rec.joinedAt ? rec.joinedAt.toISOString() : null,
        });
      } else {
        out.push({
          slotNumber: slot,
          side,
          userId: null,
          displayName: null,
          avatarUrl: null,
          rating: null,
          isBot: false,
          isMe: false,
          joinedAt: null,
        });
      }
    }
    return out;
  }

  buildRoomSummary(room: RoomLike, users: Map<string, UserSummaryRow>, viewerUserId?: string, rulesValue = room.offer?.teamRules): PaidDuelRoomSummaryDto {
    const playersPerSide = teamSizeToPlayers(room.teamSize ?? 1);
    const maxPlayers = playersPerSide * 2;
    const seats = this.buildRoomSeats(room, users, viewerUserId);
    const filled = seats.filter((s) => s.userId != null || s.isBot);
    const sideACount = filled.filter((s) => s.side === 'A').length;
    const sideBCount = filled.filter((s) => s.side === 'B').length;
    const mySeatRow = viewerUserId ? seats.find((s) => s.userId === viewerUserId) : undefined;
    const humanCounts = {
      A: seats.filter((seat) => seat.side === 'A' && seat.userId).length,
      B: seats.filter((seat) => seat.side === 'B' && seat.userId).length,
    };
    const minimumHumans = minimumTeamHumans(playersPerSide, Boolean(room.startsAt), rulesValue);
    const fundedPlayers = humanCounts.A + humanCounts.B;
    const viable = humanCounts.A >= minimumHumans && humanCounts.B >= minimumHumans;
    return {
      id: room.id,
      seq: room.seq ?? 1,
      status: room.status,
      teamSize: playersToTeamSize(playersPerSide),
      playersPerSide,
      maxPlayers,
      filledPlayers: filled.length,
      ...(playersPerSide > 1 && {
        teams: roomTeams(room.id, rulesValue),
        minimumHumans,
        fillWithBots: Boolean(room.startsAt && teamRules(rulesValue).fillWithBots),
        humanCounts,
        departureCancels: { A: viable && humanCounts.A === minimumHumans, B: viable && humanCounts.B === minimumHumans },
        projectedWinCoins: {
          A: humanCounts.A ? teamPrize(room.prizeCoins, room.entryCoins, fundedPlayers, humanCounts.A) / humanCounts.A : 0,
          B: humanCounts.B ? teamPrize(room.prizeCoins, room.entryCoins, fundedPlayers, humanCounts.B) / humanCounts.B : 0,
        },
      }),
      sideACount,
      sideBCount,
      entryCoins: room.entryCoins,
      prizeCoins: room.prizeCoins,
      prizePerWinnerCoins: Math.floor(room.prizeCoins / playersPerSide),
      startsAt: room.startsAt?.toISOString() ?? null,
      waitingUntil: room.waitingUntil?.toISOString() ?? null,
      readyBy: room.readyBy?.toISOString() ?? null,
      duelId: room.duelId ?? null,
      winnerSide: (room.winnerSide as 'A' | 'B' | 'DRAW' | null) ?? null,
      cancelReason: room.cancelReason ?? null,
      seats,
      mySeat: mySeatRow ? { side: mySeatRow.side, slotNumber: mySeatRow.slotNumber } : null,
    };
  }

  private async loadUsersMap(userIds: string[]): Promise<Map<string, UserSummaryRow>> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!unique.length || typeof this.prisma.user?.findMany !== 'function') return new Map();
    const rows = await this.prisma.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, displayName: true, avatarUrl: true, duelRating: true },
    });
    return new Map(rows.map((u) => [u.id, u]));
  }

  // ------------------------------------------------------------- Student side

  private async requireOn() {
    const [p, flags, ws] = await Promise.all([this.policy(), this.config.get('features.flags'), this.wallet.settings()]);
    if (!flags.duels || !ws.enabled || !p.enabled) throw new ForbiddenException('Coin duels are not available right now');
    return p;
  }

  private async eligibility(offer: DuelOffer, userId: string): Promise<{ en: string; hi: string } | null> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const el = (offer.eligibility ?? {}) as Partial<Eligibility>;
    const exams = el.examIds?.length ? (await this.prisma.userExam.findMany({ where: { userId }, select: { examId: true } })).map((e) => e.examId) : [];
    return audienceReason(el, user, exams, 'duel');
  }

  async offers(userId: string, filters?: PaidOffersFilter): Promise<PaidDuelOfferDto[]> {
    const p = await this.policy();
    if (!p.enabled && !filters?.mine) return [];
    const globalPolicy = this.competePolicy ? await this.competePolicy.evaluateUser(userId).catch(() => null) : null;
    const ownedRoom: Prisma.DuelRoomWhereInput = {
      status: { in: [...IN_PLAY] },
      OR: [{ playerAId: userId }, { playerBId: userId }, { seats: { some: { userId } } }],
    };
    const where: Prisma.DuelOfferWhereInput = filters?.mine ? { rooms: { some: ownedRoom } } : {
      status: 'LIVE',
      ...(filters?.teamSize ? { teamSize: teamSizeToPlayers(filters.teamSize) } : {}),
      ...(filters?.examId ? { examId: filters.examId } : {}),
      ...(filters?.subjectId ? { subjectId: filters.subjectId } : {}),
      ...(filters?.chapterId ? { chapterId: filters.chapterId } : {}),
      ...(filters?.topicId ? { topicId: filters.topicId } : {}),
      ...(filters?.difficulty && ['EASY', 'MEDIUM', 'HARD'].includes(filters.difficulty)
        ? { difficulty: filters.difficulty as Difficulty }
        : {}),
    };
    const nowMs = Date.now();
    const recentCutoff = new Date(nowMs - 12 * 3_600_000);
    const offers = await this.prisma.duelOffer.findMany({
      where,
      orderBy: [{ startsAt: 'asc' }, { createdAt: 'desc' }],
      include: {
        rooms: {
          where: filters?.mine ? ownedRoom : {
            OR: [
              { status: { in: ['OPEN', ...IN_PLAY] } },
              { settledAt: { gte: recentCutoff } },
            ],
          },
          orderBy: [{ startsAt: 'asc' }, { seq: 'asc' }],
          include: {
            seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } },
            botPersona: { select: { id: true, name: true } },
          },
        },
      },
    });
    const examIds = [...new Set(offers.map((o) => o.examId).filter(Boolean) as string[])];
    const subjectIds = [...new Set(offers.map((o) => o.subjectId).filter(Boolean) as string[])];
    const topicIds = [...new Set(offers.map((o) => o.topicId).filter(Boolean) as string[])];
    const [examRows, subjectRows, topicRows] = await Promise.all([
      examIds.length ? this.prisma.exam.findMany({ where: { id: { in: examIds } }, select: { id: true, nameEn: true, nameHi: true } }) : Promise.resolve([]),
      subjectIds.length ? this.prisma.subject.findMany({ where: { id: { in: subjectIds } }, select: { id: true, nameEn: true, nameHi: true } }) : Promise.resolve([]),
      topicIds.length ? this.prisma.topic.findMany({ where: { id: { in: topicIds } }, select: { id: true, nameEn: true, nameHi: true } }) : Promise.resolve([]),
    ]);
    const exams = new Map(examRows.map((e) => [e.id, { en: e.nameEn, hi: e.nameHi ?? e.nameEn }]));
    const subjects = new Map(subjectRows.map((s) => [s.id, { en: s.nameEn, hi: s.nameHi }]));
    const topics = new Map(topicRows.map((t) => [t.id, { en: t.nameEn, hi: t.nameHi }]));
    const [user, userExams] = offers.length
      ? await Promise.all([
          this.prisma.user.findUniqueOrThrow({
            where: { id: userId },
            select: { id: true, audience: true, classLevel: true, dateOfBirth: true },
          }),
          offers.some((o) => ((o.eligibility ?? {}) as Partial<Eligibility>).examIds?.length)
            ? this.prisma.userExam.findMany({ where: { userId }, select: { examId: true } })
            : Promise.resolve([]),
        ])
      : [null, []];
    const userExamIds = userExams.map((e) => e.examId);
    const policyBlock = globalPolicy && !globalPolicy.stakeDuelAllowed
      ? { en: globalPolicy.stakeDuelReasonEn ?? 'Stake Duel is restricted in your region or age bracket.', hi: globalPolicy.stakeDuelReasonHi ?? 'स्टेक ड्यूल प्रतिबंधित है।' }
      : null;

    const seatUserIds: string[] = [];
    for (const o of offers) {
      for (const r of o.rooms as RoomLike[]) {
        for (const s of this.currentCycleSeats(r)) {
          if (s.userId) seatUserIds.push(s.userId);
        }
      }
    }
    const usersMap = await this.loadUsersMap(seatUserIds);

    const out: PaidDuelOfferDto[] = [];
    for (const o of offers) {
      const playersPerSide = teamSizeToPlayers((o as DuelOffer & { teamSize?: number }).teamSize ?? 1);
      const rooms = ([...(o.rooms as RoomLike[])]).sort(
        (a, b) => (a.startsAt?.getTime() ?? Infinity) - (b.startsAt?.getTime() ?? Infinity) || (a.seq ?? 0) - (b.seq ?? 0),
      );
      const mine = rooms.find(
        (r) => (IN_PLAY as readonly string[]).includes(r.status) && this.humanUserIdsForRoom(r).includes(userId),
      );
      const mySeatInfo = mine ? this.currentCycleSeats(mine).find((s) => s.userId === userId) : undefined;
      const mineSide: 'A' | 'B' = mySeatInfo
        ? (mySeatInfo.side as 'A' | 'B')
        : mine?.playerAId === userId
          ? 'A'
          : 'B';
      const mineSlot = mySeatInfo?.slotNumber ?? (mineSide === 'A' ? 1 : playersPerSide + 1);

      if (filters?.mine && !mine) continue;
      const joinable = (r: RoomLike) => o.status === 'LIVE' && (r.status === 'OPEN' || r.status === 'WAITING') &&
        (!r.startsAt || r.startsAt.getTime() > nowMs + o.registrationCutoffMinutes * 60_000);
      const visibleRooms = rooms.filter((r) => {
        if (filters?.mine) return this.humanUserIdsForRoom(r).includes(userId);
        switch (filters?.status) {
          case 'upcoming': return Boolean(r.startsAt && r.startsAt.getTime() > nowMs) && r.status !== 'CANCELLED';
          case 'opening_soon': return Boolean(r.startsAt && r.startsAt.getTime() <= nowMs + 30 * 60_000) && joinable(r);
          case 'live': return r.status === 'ACTIVE';
          case 'completed': return r.status === 'FINISHED' || r.status === 'CANCELLED';
          default: return true;
        }
      });
      if (!visibleRooms.length && ['upcoming', 'opening_soon', 'live', 'completed'].includes(filters?.status ?? '')) continue;
      const count = (s: string) => visibleRooms.filter((r) => r.status === s).length;
      const nextFuture = visibleRooms.find((r) => r.startsAt && joinable(r))?.startsAt ?? null;

      const el = (o.eligibility ?? {}) as Partial<Eligibility>;
      const offerReason = user ? audienceReason(el, user, userExamIds, 'duel') : null;
      const reason = policyBlock ?? offerReason;
      const oExtra = o as DuelOffer & {
        teamSize?: number;
        startsAt?: Date | null;
        roomIntervalMinutes?: number;
        registrationCutoffMinutes?: number;
        autoReplenish?: boolean;
        autoCadenceMinutes?: number;
        autoRoomCount?: number;
        rulesEn?: string | null;
        rulesHi?: string | null;
        bannerColor?: string | null;
      };
      out.push({
        id: o.id,
        titleEn: o.titleEn,
        titleHi: o.titleHi,
        teamSize: playersToTeamSize(playersPerSide),
        playersPerSide,
        entryCoins: o.entryCoins,
        prizeCoins: o.prizeCoins,
        prizePerWinnerCoins: Math.floor(o.prizeCoins / playersPerSide),
        feeCoins: o.entryCoins * playersPerSide * 2 - o.prizeCoins,
        questionCount: o.questionCount,
        secondsPerQuestion: o.secondsPerQuestion,
        startsAt: oExtra.startsAt?.toISOString() ?? null,
        nextStartsAt: nextFuture?.toISOString() ?? null,
        roomIntervalMinutes: oExtra.roomIntervalMinutes ?? 0,
        registrationCutoffMinutes: oExtra.registrationCutoffMinutes ?? 0,
        autoReplenish: Boolean(oExtra.autoReplenish),
        autoCadenceMinutes: oExtra.autoCadenceMinutes ?? 30,
        autoRoomCount: oExtra.autoRoomCount ?? 4,
        rulesEn: oExtra.rulesEn ?? null,
        rulesHi: oExtra.rulesHi ?? null,
        bannerColor: oExtra.bannerColor ?? null,
        examName: o.examId ? exams.get(o.examId) ?? null : null,
        subjectId: o.subjectId ?? null,
        subjectName: o.subjectId ? subjects.get(o.subjectId) ?? null : null,
        chapterId: o.chapterId ?? null,
        topicId: o.topicId ?? null,
        topicName: o.topicId ? topics.get(o.topicId) ?? null : null,
        subtopicId: o.subtopicId ?? null,
        difficulty: o.difficulty ?? null,
        language: o.language ?? null,
        format: o.format ?? null,
        openRooms: visibleRooms.filter((r) => r.status === 'OPEN' && joinable(r)).length,
        waitingRooms: visibleRooms.filter((r) => r.status === 'WAITING' && joinable(r)).length,
        playingRooms: count('MATCHED') + count('ACTIVE'),
        finishedRooms: count('FINISHED'),
        cancelledRooms: count('CANCELLED'),
        eligible: !reason,
        ineligibleReasonEn: reason?.en ?? null,
        ineligibleReasonHi: reason?.hi ?? null,
        myRoom: mine
          ? {
              id: mine.id,
              seq: mine.seq ?? 1,
              status: mine.status as 'WAITING' | 'MATCHED' | 'ACTIVE',
              duelId: mine.duelId,
              waitingUntil: mine.waitingUntil?.toISOString() ?? null,
              startsAt: mine.startsAt?.toISOString() ?? null,
              side: mineSide,
              slotNumber: mineSlot,
            }
          : null,
        roomsList: visibleRooms.map((r) => this.buildRoomSummary(r, usersMap, userId, o.teamRules)),
      });
    }
    return out;
  }

  async roomDetail(userId: string, roomId: string) {
    const room = await this.prisma.duelRoom.findUnique({
      where: { id: roomId },
      include: {
        offer: {
          include: {
            exam: { select: { nameEn: true, nameHi: true } },
            subject: { select: { nameEn: true, nameHi: true } },
            topic: { select: { nameEn: true, nameHi: true } },
          },
        },
        ...(this.prisma.duelRoomSeat ? { seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } } } : {}),
        botPersona: { select: { id: true, name: true } },
      },
    });
    if (!room) throw new NotFoundException('Room not found');
    const typedRoom = room as unknown as RoomLike & {
      offer: DuelOffer & {
        exam: { nameEn: string; nameHi: string | null } | null;
        subject: { nameEn: string; nameHi: string | null } | null;
        topic: { nameEn: string; nameHi: string | null } | null;
      };
    };
    const usersMap = await this.loadUsersMap(this.humanUserIdsForRoom(typedRoom));
    const summary = this.buildRoomSummary(typedRoom, usersMap, userId, typedRoom.offer.teamRules);
    const o = typedRoom.offer;
    const playersPerSide = teamSizeToPlayers(o.teamSize ?? 1);
    return {
      ...summary,
      offer: {
        id: o.id,
        titleEn: o.titleEn,
        titleHi: o.titleHi,
        teamSize: playersToTeamSize(playersPerSide),
        playersPerSide,
        entryCoins: o.entryCoins,
        prizeCoins: o.prizeCoins,
        prizePerWinnerCoins: Math.floor(o.prizeCoins / playersPerSide),
        feeCoins: o.entryCoins * playersPerSide * 2 - o.prizeCoins,
        questionCount: o.questionCount,
        secondsPerQuestion: o.secondsPerQuestion,
        startsAt: o.startsAt?.toISOString() ?? null,
        registrationCutoffMinutes: o.registrationCutoffMinutes ?? 0,
        teamRules: teamRules(o.teamRules),
        autoReplenish: Boolean((o as DuelOffer & { autoReplenish?: boolean }).autoReplenish),
        autoCadenceMinutes: (o as DuelOffer & { autoCadenceMinutes?: number }).autoCadenceMinutes ?? 30,
        autoRoomCount: (o as DuelOffer & { autoRoomCount?: number }).autoRoomCount ?? 4,
        rulesEn: o.rulesEn ?? null,
        rulesHi: o.rulesHi ?? null,
        bannerColor: o.bannerColor ?? null,
        examName: o.exam ? { en: o.exam.nameEn, hi: o.exam.nameHi ?? o.exam.nameEn } : null,
        subjectName: o.subject ? { en: o.subject.nameEn, hi: o.subject.nameHi } : null,
        topicName: o.topic ? { en: o.topic.nameEn, hi: o.topic.nameHi } : null,
        difficulty: o.difficulty ?? null,
        language: o.language ?? null,
        format: o.format ?? null,
      },
    };
  }

  private async countActiveRoomsForUser(userId: string, tx: Tx): Promise<number> {
    if (typeof tx.duelRoomSeat?.findMany === 'function') {
      const [seatRows, legacyRooms] = await Promise.all([
        tx.duelRoomSeat.findMany({
          where: { userId, room: { status: { in: [...IN_PLAY] } } },
          select: { roomId: true, cycle: true, room: { select: { cycle: true } } },
        }),
        typeof tx.duelRoom.findMany === 'function'
          ? tx.duelRoom.findMany({
              where: { status: { in: [...IN_PLAY] }, OR: [{ playerAId: userId }, { playerBId: userId }] },
              select: { id: true },
            })
          : Promise.resolve([]),
      ]);
      const ids = new Set<string>(legacyRooms.map((r) => r.id));
      for (const s of seatRows) {
        if (s.cycle === s.room.cycle) ids.add(s.roomId);
      }
      return ids.size;
    }
    return (typeof tx.duelRoom.count === 'function' ? tx : this.prisma).duelRoom.count({
      where: { status: { in: [...IN_PLAY] }, OR: [{ playerAId: userId }, { playerBId: userId }] },
    });
  }

  async joinRoom(userId: string, roomId: string, seatInput?: PaidDuelJoinSeatInput): Promise<PaidDuelJoinResultDto> {
    const room = await this.prisma.duelRoom.findUnique({ where: { id: roomId }, select: { id: true, offerId: true } });
    if (!room) throw new NotFoundException('Room not found');
    return this.join(userId, room.offerId, { ...seatInput, roomId });
  }

  /**
   * Take a seat in the best room of an offer (or a specific room/side/slot):
   * prefers a partially-filled waiting room so the duel starts promptly, otherwise an empty one.
   * The seat and the escrowed entry are one transaction.
   */
  async join(userId: string, offerId: string, seatInput?: PaidDuelJoinSeatInput): Promise<PaidDuelJoinResultDto> {
    const p = await this.requireOn();
    if (this.competePolicy) await this.competePolicy.assertStakeDuelAllowed(userId);
    const [user, age, offer] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.config.get('policy.age'),
      this.prisma.duelOffer.findUnique({ where: { id: offerId } }),
    ]);
    if (!offer || offer.status !== 'LIVE') throw new NotFoundException('This duel is not open');
    if (offer.teamSize > 1 && (!seatInput?.roomId || !seatInput.side)) {
      throw new BadRequestException('Choose a team seat in a room before registering');
    }
    if (seatInput?.idempotencyKey && typeof this.prisma.duelBookingAttempt?.findUnique === 'function') {
      const prevAttempt = await this.prisma.duelBookingAttempt.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey: seatInput.idempotencyKey } },
      });
      if (prevAttempt?.status === 'CONFIRMED') {
        const existingRoom = await this.prisma.duelRoom.findUnique({
          where: { id: prevAttempt.roomId },
          include: { seats: true },
        });
        if (existingRoom) {
          const seats = existingRoom.seats.filter((s) => s.cycle === existingRoom.cycle);
          const mySeat = seats.find((s) => s.userId === userId);
          const walletState = await this.wallet.wallet(userId).catch(() => null);
          return {
            roomId: existingRoom.id,
            seq: existingRoom.seq,
            status: existingRoom.status === 'MATCHED' ? 'MATCHED' : 'WAITING',
            teamSize: playersToTeamSize(existingRoom.teamSize),
            side: (mySeat?.side === 'B' || prevAttempt.side === 'B') ? 'B' : 'A',
            slotNumber: mySeat?.slotNumber ?? prevAttempt.slotNumber ?? 1,
            seatsFilled: seats.length,
            seatsTotal: existingRoom.teamSize * 2,
            duelId: existingRoom.duelId ?? prevAttempt.duelId ?? null,
            startsAt: existingRoom.startsAt?.toISOString() ?? null,
            waitingUntil: existingRoom.waitingUntil?.toISOString() ?? null,
            balanceAfter: walletState?.available ?? 0,
          };
        }
      } else if (prevAttempt?.status === 'FAILED') {
        throw new ConflictException({
          code: prevAttempt.failureCode ?? 'BOOKING_FAILED',
          message: prevAttempt.failureMessage ?? 'This booking attempt already failed. Please review availability and retry.',
        });
      }
    }
    if (offer.teamSize <= 1 && seatInput) {
      seatInput = {
        roomId: seatInput.roomId,
        side: seatInput.side,
        slotNumber: seatInput.slotNumber,
        expectedEntryCoins: seatInput.expectedEntryCoins,
        expectedPrizeCoins: seatInput.expectedPrizeCoins,
        expectedStartsAt: seatInput.expectedStartsAt,
        idempotencyKey: seatInput.idempotencyKey,
        confirmTerms: seatInput.confirmTerms,
      };
    }
    if (user.status !== 'ACTIVE') throw new ForbiddenException('Your account cannot join duels');
    const minor = isMinor(user, age.adultAge);
    // Real-money coins can never fund a minor's entry, whatever the admin setting says.
    const source = minor || !user.dateOfBirth ? 'EARNED_ONLY' : p.entrySource;
    if (minor && (!p.minorsAllowed || (age.minorRequiresGuardianConsent && !user.guardianConsent))) throw new ForbiddenException('Coin duels need a parent or guardian’s consent for under-18 students');
    const reason = await this.eligibility(offer, userId);
    if (reason) throw new ForbiddenException(reason.en);

    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await this.prisma.$transaction(async (tx) => {
          if (typeof tx.$executeRaw === 'function') {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stake-duel-join:${userId}`}, 0))`;
          }
          // Re-check inside serialized user lock so concurrent identical double-submits replay cleanly.
          const attemptRepo = (tx as unknown as { duelBookingAttempt?: typeof tx.duelBookingAttempt }).duelBookingAttempt ?? this.prisma.duelBookingAttempt;
          if (seatInput?.idempotencyKey && typeof attemptRepo?.findUnique === 'function') {
            const lockedAttempt = await attemptRepo.findUnique({
              where: { userId_idempotencyKey: { userId, idempotencyKey: seatInput.idempotencyKey } },
            });
            if (lockedAttempt?.status === 'CONFIRMED') {
              const roomRepo = (tx as unknown as { duelRoom?: typeof tx.duelRoom }).duelRoom ?? this.prisma.duelRoom;
              const existingRoom = await roomRepo.findUnique({
                where: { id: lockedAttempt.roomId },
                include: { seats: true },
              });
              if (existingRoom) {
                const seats = (existingRoom.seats ?? []).filter((s) => s.cycle === existingRoom.cycle);
                const mySeat = seats.find((s) => s.userId === userId);
                const walletState = await this.wallet.wallet(userId).catch(() => null);
                return {
                  roomId: existingRoom.id,
                  seq: existingRoom.seq,
                  status: (existingRoom.status === 'MATCHED' ? 'MATCHED' : 'WAITING') as 'MATCHED' | 'WAITING',
                  teamSize: playersToTeamSize(existingRoom.teamSize),
                  side: ((mySeat?.side === 'B' || lockedAttempt.side === 'B') ? 'B' : 'A') as 'A' | 'B',
                  slotNumber: mySeat?.slotNumber ?? lockedAttempt.slotNumber ?? 1,
                  seatsFilled: seats.length,
                  seatsTotal: existingRoom.teamSize * 2,
                  duelId: existingRoom.duelId ?? lockedAttempt.duelId ?? null,
                  startsAt: existingRoom.startsAt?.toISOString() ?? null,
                  waitingUntil: existingRoom.waitingUntil?.toISOString() ?? null,
                  balanceAfter: walletState?.available ?? 0,
                };
              }
            } else if (lockedAttempt?.status === 'FAILED') {
              throw new ConflictException({
                code: lockedAttempt.failureCode ?? 'BOOKING_FAILED',
                message: lockedAttempt.failureMessage ?? 'This booking attempt already failed. Please review availability and retry.',
              });
            }
          }
          const active = await this.countActiveRoomsForUser(userId, tx);
          if (active >= p.maxActiveRoomsPerUser) throw new ConflictException('Finish your current coin duel first');
          const today = await this.wallet.duelEntriesToday(userId, istDayStart(), tx);
          if (today.count >= p.maxEntriesPerDay || today.coins + offer.entryCoins > p.maxEntryCoinsPerDay) {
            throw new ForbiddenException('You have reached today’s coin duel limit. Come back tomorrow.');
          }
          return this.takeSeat(tx, offer, userId, source, p.waitMinutes, p.readySeconds, seatInput);
        });
        this.notifyRoomLobby({ roomId: res.roomId, offerId: offer.id, categoryId: offer.categoryId ?? null });
        wakeBackgroundJob('paid-duels-sweep', this.redis);
        wakeBackgroundJob('duels-matchmake', this.redis);
        return res;
      } catch (e) {
        // Two students racing for the same seat: one loses the conditional update/lock and tries the next room/slot.
        if (e instanceof SeatTaken) continue;
        if (seatInput?.idempotencyKey && seatInput?.roomId && typeof this.prisma.duelBookingAttempt?.findUnique === 'function') {
          const msg = e instanceof Error ? e.message : 'Unable to complete booking';
          const failCode = e instanceof ConflictException ? 'CONFLICT' : e instanceof ForbiddenException ? 'FORBIDDEN' : 'BAD_REQUEST';
          const currentAttempt = await this.prisma.duelBookingAttempt.findUnique({
            where: { userId_idempotencyKey: { userId, idempotencyKey: seatInput.idempotencyKey } },
          }).catch(() => null);
          if (!currentAttempt) {
            await this.prisma.duelBookingAttempt.create({
              data: {
                userId,
                roomId: seatInput.roomId,
                idempotencyKey: seatInput.idempotencyKey,
                expectedEntryCoins: seatInput.expectedEntryCoins ?? offer.entryCoins,
                expectedPrizeCoins: seatInput.expectedPrizeCoins ?? null,
                expectedStartsAt: seatInput.expectedStartsAt ? new Date(seatInput.expectedStartsAt) : null,
                side: seatInput.side ?? null,
                slotNumber: seatInput.slotNumber ?? null,
                status: 'FAILED',
                failureCode: failCode,
                failureMessage: msg.slice(0, 240),
              },
            }).catch(() => undefined);
          } else if (currentAttempt.status !== 'CONFIRMED') {
            await this.prisma.duelBookingAttempt.updateMany({
              where: { id: currentAttempt.id, status: { not: 'CONFIRMED' } },
              data: { status: 'FAILED', failureCode: failCode, failureMessage: msg.slice(0, 240) },
            }).catch(() => undefined);
          }
        }
        throw e;
      }
    }
    throw new ConflictException('All rooms are busy right now. Try again in a moment.');
  }

  private async takeSeat(
    tx: Tx,
    offer: DuelOffer,
    userId: string,
    source: 'EARNED_ONLY' | 'EARNED_FIRST' | 'ANY',
    waitMinutes: number,
    readySeconds: number,
    seatInput?: PaidDuelJoinSeatInput,
  ): Promise<PaidDuelJoinResultDto> {
    let now = new Date();
    const playersPerSide = teamSizeToPlayers((offer as DuelOffer & { teamSize?: number }).teamSize ?? 1);
    const cutoffMs = ((offer as DuelOffer & { registrationCutoffMinutes?: number }).registrationCutoffMinutes ?? 0) * 60_000;

    // Legacy mock-tx compatibility path (unit test mocks without duelRoomSeat)
    if (!tx.duelRoomSeat && playersPerSide === 1 && !seatInput?.roomId && !seatInput?.side && !seatInput?.slotNumber) {
      const waiting = await tx.duelRoom.findFirst({ where: { offerId: offer.id, status: 'WAITING', playerAId: { not: userId }, playerBId: null, botPersonaId: null, waitingUntil: { gt: now } }, orderBy: { updatedAt: 'asc' } });
      if (waiting) {
        if (waiting.startsAt && now.getTime() >= waiting.startsAt.getTime() - cutoffMs) {
          throw new ConflictException('Registration closed — match starting/started');
        }
        const readyBy = waiting.startsAt ? new Date(waiting.startsAt.getTime() + readySeconds * 1000) : new Date(now.getTime() + readySeconds * 1000);
        const claimed = await tx.duelRoom.updateMany({
          where: { id: waiting.id, status: 'WAITING', playerBId: null, botPersonaId: null, playerAId: { not: userId } },
          data: { playerBId: userId, status: 'MATCHED', matchedAt: now, readyBy, waitingUntil: null },
        });
        if (!claimed.count) throw new SeatTaken();
        const hold = await this.wallet.holdDuelEntry(tx, userId, waiting.id, waiting.cycle, waiting.entryCoins, source);
        const duel = await tx.duel.create({
          data: {
            mode: 'PAID',
            format: offer.format ?? 'QUICK_BATTLE',
            teamSize: 1,
            status: 'WAITING',
            examId: offer.examId,
            subjectId: offer.subjectId ?? null,
            chapterId: offer.chapterId ?? null,
            topicId: offer.topicId ?? null,
            subtopicId: offer.subtopicId ?? null,
            difficulty: offer.difficulty ?? null,
            language: offer.language ?? 'EN',
            ranked: false,
            playerAId: waiting.playerAId!,
            playerBId: userId,
            questionCount: offer.questionCount,
            secondsPerQuestion: offer.secondsPerQuestion,
          },
        });
        await tx.duelRoom.update({ where: { id: waiting.id }, data: { duelId: duel.id } });
        return {
          roomId: waiting.id,
          seq: waiting.seq ?? 1,
          status: 'MATCHED',
          teamSize: '1vs1',
          side: 'B',
          slotNumber: 2,
          seatsFilled: 2,
          seatsTotal: 2,
          duelId: duel.id,
          startsAt: waiting.startsAt?.toISOString() ?? null,
          waitingUntil: null,
          balanceAfter: hold.balance,
        };
      }
      const open = await tx.duelRoom.findFirst({ where: { offerId: offer.id, status: 'OPEN' }, orderBy: { seq: 'asc' } });
      const target = open ?? (await tx.duelRoom.findFirst({ where: { offerId: offer.id, status: 'WAITING', waitingUntil: { lte: now } }, orderBy: { seq: 'asc' } }));
      if (!target) throw new ConflictException('No free rooms in this duel. Try another one or come back soon.');
      if (target.startsAt && now.getTime() >= target.startsAt.getTime() - cutoffMs) {
        throw new ConflictException('Registration closed — match starting/started');
      }
      const waitingUntil = target.startsAt ?? new Date(now.getTime() + waitMinutes * 60_000);
      const claimed = await tx.duelRoom.updateMany({
        where: { id: target.id, status: target.status, playerAId: target.playerAId, cycle: target.cycle },
        data: { status: 'WAITING', playerAId: userId, playerBId: null, waitingUntil, cycle: { increment: 1 } },
      });
      if (!claimed.count) throw new SeatTaken();
      if (target.status === 'WAITING' && target.playerAId) {
        await this.wallet.refundDuelEntry(tx, target.playerAId, target.id, target.cycle, 'No opponent joined in time');
      }
      const hold = await this.wallet.holdDuelEntry(tx, userId, target.id, target.cycle + 1, target.entryCoins, source);
      return {
        roomId: target.id,
        seq: target.seq ?? 1,
        status: 'WAITING',
        teamSize: '1vs1',
        side: 'A',
        slotNumber: 1,
        seatsFilled: 1,
        seatsTotal: 2,
        duelId: null,
        startsAt: target.startsAt?.toISOString() ?? null,
        waitingUntil: waitingUntil.toISOString(),
        balanceAfter: hold.balance,
      };
    }

    // Full DB path (supports 1vs1..4vs4, scheduled startsAt + cutoff, and explicit room/side/slot choice)
    let targetRoomId: string | null = seatInput?.roomId ?? null;
    if (!targetRoomId) {
      const candidates = await tx.duelRoom.findMany({
        where: { offerId: offer.id, status: { in: ['OPEN', 'WAITING'] }, botPersonaId: null },
        orderBy: [{ startsAt: 'asc' }, { seq: 'asc' }],
        ...(tx.duelRoomSeat ? { include: { seats: true } } : {}),
      });
      if (!candidates.length) throw new ConflictException('No free rooms in this duel. Try another one or come back soon.');

      const cutoffTime = now.getTime() + cutoffMs;
      const openTimeCandidates = (candidates as RoomLike[]).filter((r) => !r.startsAt || r.startsAt.getTime() > cutoffTime);
      if (!openTimeCandidates.length) {
        throw new ConflictException('Registration closed — match starting/started');
      }

      const activeWaiting: RoomLike[] = [];
      const openRooms: RoomLike[] = [];
      const lapsedUnscheduled: RoomLike[] = [];

      for (const r of openTimeCandidates) {
        if (r.status === 'OPEN') {
          openRooms.push(r);
        } else if (r.status === 'WAITING') {
          if (!r.startsAt && r.waitingUntil && r.waitingUntil <= now) {
            lapsedUnscheduled.push(r);
          } else {
            const seatsInCycle = this.currentCycleSeats(r);
            const rPlayersPerSide = teamSizeToPlayers(r.teamSize ?? playersPerSide);
            if (seatsInCycle.some((s) => s.userId === userId)) continue;
            if (seatInput?.slotNumber != null) {
              if (seatsInCycle.some((s) => s.slotNumber === seatInput.slotNumber)) continue;
            } else if (seatInput?.side) {
              const sideCount = seatsInCycle.filter((s) => s.side === seatInput.side).length;
              if (sideCount >= rPlayersPerSide) continue;
            }
            activeWaiting.push(r);
          }
        }
      }

      activeWaiting.sort(
        (a, b) =>
          (a.startsAt?.getTime() ?? Infinity) - (b.startsAt?.getTime() ?? Infinity) ||
          (a.updatedAt?.getTime() ?? 0) - (b.updatedAt?.getTime() ?? 0) ||
          a.seq - b.seq,
      );
      const chosen = activeWaiting[0] ?? openRooms[0] ?? lapsedUnscheduled[0];
      if (!chosen) throw new ConflictException('No matching free seats in this duel right now.');
      targetRoomId = chosen.id;
    }

    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE id = ${targetRoomId} FOR UPDATE`;
      const liveOffer = await tx.duelOffer.findUnique({ where: { id: offer.id }, select: { status: true, registrationCutoffMinutes: true, entryCoins: true } });
      if (liveOffer?.status !== 'LIVE') throw new ConflictException('This duel is no longer open');
      now = new Date();
      if (liveOffer.entryCoins !== offer.entryCoins) throw new ConflictException('The entry cost changed. Refresh the room and confirm the new cost.');
      if (liveOffer.registrationCutoffMinutes !== offer.registrationCutoffMinutes) throw new ConflictException('The room schedule changed. Refresh and try again.');
    }

    const room = await tx.duelRoom.findUnique({
      where: { id: targetRoomId },
      ...(tx.duelRoomSeat ? { include: { seats: true } } : {}),
    }) as (RoomLike & { offerId: string }) | null;
    if (!room || room.offerId !== offer.id) throw new NotFoundException('Room not found for this duel');
    const regOpensAt = (offer as DuelOffer & { regOpensAt?: Date | null }).regOpensAt;
    if (regOpensAt && now.getTime() < regOpensAt.getTime()) {
      throw new BadRequestException('Registration has not opened yet for this room.');
    }
    if (seatInput?.expectedEntryCoins != null && room.entryCoins !== seatInput.expectedEntryCoins) {
      throw new ConflictException('The entry cost changed. Refresh the room and confirm the new cost.');
    }
    if (seatInput?.expectedPrizeCoins != null && room.prizeCoins !== seatInput.expectedPrizeCoins) {
      throw new ConflictException('The reward pool changed while you were reviewing. Refresh the room and confirm the updated reward.');
    }
    if (seatInput?.expectedStartsAt !== undefined) {
      const expectedMs = seatInput.expectedStartsAt ? new Date(seatInput.expectedStartsAt).getTime() : null;
      const actualMs = room.startsAt ? room.startsAt.getTime() : null;
      if ((expectedMs == null) !== (actualMs == null) || (expectedMs != null && actualMs != null && Math.abs(expectedMs - actualMs) > 1000)) {
        throw new ConflictException('The scheduled start time changed while you were reviewing. Refresh and confirm the updated schedule.');
      }
    }


    if (room.startsAt && now.getTime() >= room.startsAt.getTime() - cutoffMs) {
      throw new ConflictException('Registration closed — match starting/started');
    }
    if (room.status !== 'OPEN' && room.status !== 'WAITING') {
      if (seatInput?.roomId) throw new ConflictException('This room is no longer accepting players');
      throw new SeatTaken();
    }
    if (room.botPersonaId) {
      if (seatInput?.roomId) throw new ConflictException('This room is already matched');
      throw new SeatTaken();
    }

    const roomPlayersPerSide = teamSizeToPlayers(room.teamSize ?? playersPerSide);
    const roomMaxPlayers = roomPlayersPerSide * 2;
    const isLapsedUnscheduled = room.status === 'WAITING' && !room.startsAt && !!room.waitingUntil && room.waitingUntil <= now;

    let activeCycle = room.cycle;
    let existingSeats: SeatRowLike[] = [];
    if (room.status === 'OPEN') {
      activeCycle = room.cycle + 1;
    } else if (isLapsedUnscheduled) {
      for (const uid of this.humanUserIdsForRoom(room)) {
        await this.wallet.refundDuelEntry(tx, uid, room.id, room.cycle, 'No opponent joined in time');
      }
      activeCycle = room.cycle + 1;
    } else {
      existingSeats = this.currentCycleSeats(room);
      if (existingSeats.some((s) => s.userId === userId)) {
        throw new ConflictException('You are already seated in this room');
      }
    }

    const takenSlots = new Set(existingSeats.map((s) => s.slotNumber));
    let chosenSlot: number | null = null;
    let chosenSide: 'A' | 'B' = 'A';

    if (seatInput?.slotNumber != null) {
      if (seatInput.slotNumber < 1 || seatInput.slotNumber > roomMaxPlayers) {
        throw new BadRequestException(`Slot number must be between 1 and ${roomMaxPlayers}`);
      }
      const derivedSide: 'A' | 'B' = seatInput.slotNumber <= roomPlayersPerSide ? 'A' : 'B';
      if (seatInput.side && seatInput.side !== derivedSide) {
        throw new BadRequestException(`Slot ${seatInput.slotNumber} belongs to side ${derivedSide}`);
      }
      if (takenSlots.has(seatInput.slotNumber)) {
        if (seatInput.roomId) throw new ConflictException('Selected seat is already taken');
        throw new SeatTaken();
      }
      chosenSlot = seatInput.slotNumber;
      chosenSide = derivedSide;
    } else {
      const sideACount = existingSeats.filter((s) => s.side === 'A').length;
      const sideBCount = existingSeats.filter((s) => s.side === 'B').length;
      if (seatInput?.side) {
        chosenSide = seatInput.side;
      } else if (sideACount < roomPlayersPerSide && (sideACount <= sideBCount || sideBCount >= roomPlayersPerSide)) {
        chosenSide = 'A';
      } else {
        chosenSide = 'B';
      }
      const startSlot = chosenSide === 'A' ? 1 : roomPlayersPerSide + 1;
      const endSlot = chosenSide === 'A' ? roomPlayersPerSide : roomMaxPlayers;
      for (let slot = startSlot; slot <= endSlot; slot++) {
        if (!takenSlots.has(slot)) {
          chosenSlot = slot;
          break;
        }
      }
      if (chosenSlot == null) {
        if (seatInput?.roomId) throw new ConflictException(`Side ${chosenSide} is full`);
        throw new SeatTaken();
      }
    }

    const hold = await this.wallet.holdDuelEntry(tx, userId, room.id, activeCycle, room.entryCoins, source);
    let createdSeatId: string | null = null;
    if (tx.duelRoomSeat) {
      if (existingSeats.length && !(room.seats ?? []).some((s) => s.cycle === activeCycle)) {
        await tx.duelRoomSeat.createMany({
          data: existingSeats.map(({ side, slotNumber, userId, botPersonaId }) => ({
            roomId: room.id, cycle: activeCycle, side, slotNumber, userId, botPersonaId,
          })),
          skipDuplicates: true,
        });
      }
      const createdSeat = await tx.duelRoomSeat.create({
        data: {
          roomId: room.id,
          cycle: activeCycle,
          side: chosenSide,
          slotNumber: chosenSlot,
          userId,
        },
      });
      createdSeatId = createdSeat?.id ?? null;
    }

    const allSeats: SeatRowLike[] = [
      ...existingSeats,
      { cycle: activeCycle, side: chosenSide, slotNumber: chosenSlot, userId, botPersonaId: null },
    ].sort((a, b) => a.slotNumber - b.slotNumber);
    const sideASeats = allSeats.filter((s) => s.side === 'A');
    const sideBSeats = allSeats.filter((s) => s.side === 'B');
    const playerAId = sideASeats[0]?.userId ?? null;
    const playerBId = sideBSeats[0]?.userId ?? null;
    const isMatched = sideASeats.length === roomPlayersPerSide && sideBSeats.length === roomPlayersPerSide;

    if (isMatched) {
      const readyBy = room.startsAt
        ? new Date(room.startsAt.getTime() + readySeconds * 1000)
        : new Date(now.getTime() + readySeconds * 1000);
      const duel = await this.createRoomDuel(tx, offer, roomPlayersPerSide, allSeats, playerAId!, playerBId);
      await tx.duelRoom.update({
        where: { id: room.id },
        data: {
          cycle: activeCycle,
          status: 'MATCHED',
          playerAId,
          playerBId,
          matchedAt: now,
          readyBy,
          waitingUntil: null,
          duelId: duel.id,
        },
      });
      if (tx.duelBookingAttempt && seatInput?.idempotencyKey) {
        await tx.duelBookingAttempt.upsert({
          where: { userId_idempotencyKey: { userId, idempotencyKey: seatInput.idempotencyKey } },
          create: {
            userId,
            roomId: room.id,
            idempotencyKey: seatInput.idempotencyKey,
            expectedEntryCoins: room.entryCoins,
            expectedPrizeCoins: room.prizeCoins,
            expectedStartsAt: room.startsAt ?? null,
            side: chosenSide,
            slotNumber: chosenSlot,
            status: 'CONFIRMED',
            seatId: createdSeatId,
            duelId: duel.id,
          },
          update: {
            status: 'CONFIRMED',
            seatId: createdSeatId,
            duelId: duel.id,
            side: chosenSide,
            slotNumber: chosenSlot,
          },
        });
      }
      return {
        roomId: room.id,
        seq: room.seq ?? 1,
        status: 'MATCHED',
        teamSize: playersToTeamSize(roomPlayersPerSide),
        side: chosenSide,
        slotNumber: chosenSlot,
        seatsFilled: allSeats.length,
        seatsTotal: roomMaxPlayers,
        duelId: duel.id,
        startsAt: room.startsAt?.toISOString() ?? null,
        waitingUntil: null,
        balanceAfter: hold.balance,
      };
    }

    const waitingUntil = room.startsAt ?? new Date(now.getTime() + waitMinutes * 60_000);
    await tx.duelRoom.update({
      where: { id: room.id },
      data: {
        cycle: activeCycle,
        status: 'WAITING',
        playerAId,
        playerBId,
        waitingUntil,
        duelId: null,
      },
    });
    if (tx.duelBookingAttempt && seatInput?.idempotencyKey) {
      await tx.duelBookingAttempt.upsert({
        where: { userId_idempotencyKey: { userId, idempotencyKey: seatInput.idempotencyKey } },
        create: {
          userId,
          roomId: room.id,
          idempotencyKey: seatInput.idempotencyKey,
          expectedEntryCoins: room.entryCoins,
          expectedPrizeCoins: room.prizeCoins,
          expectedStartsAt: room.startsAt ?? null,
          side: chosenSide,
          slotNumber: chosenSlot,
          status: 'CONFIRMED',
          seatId: createdSeatId,
          duelId: null,
        },
        update: {
          status: 'CONFIRMED',
          seatId: createdSeatId,
          duelId: null,
          side: chosenSide,
          slotNumber: chosenSlot,
        },
      });
    }
    return {
      roomId: room.id,
      seq: room.seq ?? 1,
      status: 'WAITING',
      teamSize: playersToTeamSize(roomPlayersPerSide),
      side: chosenSide,
      slotNumber: chosenSlot,
      seatsFilled: allSeats.length,
      seatsTotal: roomMaxPlayers,
      duelId: null,
      startsAt: room.startsAt?.toISOString() ?? null,
      waitingUntil: waitingUntil.toISOString(),
      balanceAfter: hold.balance,
    };
  }

  private async createRoomDuel(tx: Tx, offer: DuelOffer, size: number, seats: SeatRowLike[], playerAId: string, playerBId: string | null) {
    const duel = await tx.duel.create({
      data: {
        mode: 'PAID',
        format: offer.format ?? 'QUICK_BATTLE',
        teamSize: size,
        status: 'WAITING',
        examId: offer.examId,
        subjectId: offer.subjectId ?? null,
        chapterId: offer.chapterId ?? null,
        topicId: offer.topicId ?? null,
        subtopicId: offer.subtopicId ?? null,
        difficulty: offer.difficulty ?? null,
        language: offer.language ?? 'EN',
        ranked: false,
        playerAId,
        playerBId: playerBId,
        questionCount: offer.questionCount,
        secondsPerQuestion: offer.secondsPerQuestion,
      },
    });
    if (tx.duelParticipant) {
      await tx.duelParticipant.createMany({
        data: seats.map((s) => ({
          duelId: duel.id,
          side: s.side,
          slotNumber: s.slotNumber,
          userId: s.userId,
          botPersonaId: s.botPersonaId ?? null,
        })),
      });
    }
    return duel;
  }

  private async prepareScheduledTeams(roomId: string, cycle: number, readySeconds: number) {
    const bots = await this.config.get('duels.bots');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE id = ${roomId} FOR UPDATE`;
      const room = await tx.duelRoom.findUnique({ where: { id: roomId }, include: { offer: true, seats: true } });
      const now = new Date();
      if (!room || room.status !== 'WAITING' || room.cycle !== cycle || !room.startsAt || room.startsAt > now) return 'changed';
      if (room.offer.status === 'CLOSED' || room.teamSize <= 1) return 'underfilled';
      const seats = this.currentCycleSeats(room);
      const a = seats.filter((seat) => seat.side === 'A' && seat.userId);
      const b = seats.filter((seat) => seat.side === 'B' && seat.userId);
      const rules = teamRules(room.offer.teamRules);
      const minimum = minimumTeamHumans(room.teamSize, true, rules);
      if (a.length < minimum || b.length < minimum) return 'underfilled';
      if (rules.fillWithBots && bots.paidEnabled && Math.random() < bots.paidFrequencyPercent) {
        const available = await tx.botPersona.findMany({
          where: { active: true, paidDormant: false, coinBalance: { gte: room.entryCoins } },
          select: { id: true },
        });
        const occupied = new Set(seats.map((seat) => seat.slotNumber));
        const replacements: SeatRowLike[] = [];
        for (let slotNumber = 1; slotNumber <= room.teamSize * 2 && available.length; slotNumber++) {
          if (occupied.has(slotNumber)) continue;
          const [bot] = available.splice(randomInt(available.length), 1);
          replacements.push({ cycle, slotNumber, side: slotNumber <= room.teamSize ? 'A' : 'B', userId: null, botPersonaId: bot.id });
        }
        if (replacements.length) {
          await tx.duelRoomSeat.createMany({ data: replacements.map(({ slotNumber, side, botPersonaId }) => ({ cycle, slotNumber, side, botPersonaId, roomId, userId: null })) });
          seats.push(...replacements);
        }
      }
      const duel = await this.createRoomDuel(tx, room.offer, room.teamSize, seats, a[0].userId!, b[0].userId!);
      await tx.duelRoom.update({
        where: { id: roomId },
        data: { status: 'MATCHED', duelId: duel.id, matchedAt: now, waitingUntil: null, readyBy: new Date(now.getTime() + readySeconds * 1_000) },
      });
      return 'matched';
    });
  }

  /**
   * Leave a room while waiting for opponents, or while matched in a scheduled room more than 30s before startsAt:
   * refunds entry coins, deletes seat, and downgrades MATCHED -> WAITING (or OPEN if empty).
   */
  async leave(userId: string, roomId: string) {
    const p = await this.policy().catch(() => ({ waitMinutes: 10 }));
    const waitMinutes = p.waitMinutes ?? 10;
    const res = await this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE id = ${roomId} FOR UPDATE`;
      }
      const room = await tx.duelRoom.findUnique({
        where: { id: roomId },
        ...(tx.duelRoomSeat ? { include: { offer: { select: { teamRules: true } }, seats: true, botPersona: { select: { id: true, name: true } } } } : {}),
      }) as RoomLike | null;
      if (!room) return { ok: false as const };
      const now = new Date();
      const canLeaveMatched = room.status === 'MATCHED' && !!room.startsAt && room.startsAt.getTime() - now.getTime() > 30_000;
      if ((room.startsAt && room.startsAt <= now) || (room.status !== 'WAITING' && !canLeaveMatched)) return { ok: false as const };

      if (!tx.duelRoomSeat) {
        if (room.status === 'WAITING' && room.playerAId === userId && !room.playerBId) {
          const r = await tx.duelRoom.updateMany({ where: { id: roomId, status: 'WAITING', playerAId: userId, playerBId: null }, data: { status: 'OPEN', playerAId: null, waitingUntil: null } });
          if (!r.count) return { ok: false as const };
          await this.wallet.refundDuelEntry(tx, userId, roomId, room.cycle, 'Left the duel before it started');
          return { ok: true as const, wasMatched: false, remainingUserIds: [] as string[], updatedRoom: null as RoomLike | null };
        }
        if (canLeaveMatched && (room.playerAId === userId || room.playerBId === userId)) {
          const remainingId = room.playerAId === userId ? room.playerBId : room.playerAId;
          if (room.duelId) {
            await tx.duel.updateMany({ where: { id: room.duelId, status: 'WAITING' }, data: { status: 'CANCELLED', cancelledReason: 'A player left before start', finishedAt: now } });
          }
          await tx.duelRoom.update({
            where: { id: roomId },
            data: {
              status: remainingId ? 'WAITING' : 'OPEN',
              playerAId: remainingId ?? null,
              playerBId: null,
              duelId: null,
              matchedAt: null,
              readyBy: null,
              waitingUntil: remainingId ? (room.startsAt ?? new Date(now.getTime() + waitMinutes * 60_000)) : null,
            },
          });
          await this.wallet.refundDuelEntry(tx, userId, roomId, room.cycle, 'Left the duel before it started');
          return { ok: true as const, wasMatched: true, remainingUserIds: remainingId ? [remainingId] : [], updatedRoom: null as RoomLike | null };
        }
        return { ok: false as const };
      }

      const seats = this.currentCycleSeats(room);
      if (!seats.some((s) => s.userId === userId)) return { ok: false as const };

      const size = room.teamSize ?? 1;
      const minimum = minimumTeamHumans(size, Boolean(room.startsAt), room.offer?.teamRules);
      const leavingSeat = seats.find((seat) => seat.userId === userId)!;
      const ownHumans = seats.filter((seat) => seat.side === leavingSeat.side && seat.userId).length;
      const otherHumans = seats.filter((seat) => seat.side !== leavingSeat.side && seat.userId).length;
      const disband = Boolean(room.startsAt && size > 1 && ownHumans === minimum && otherHumans >= minimum);
      if (disband) {
        const reason = 'A team fell below the minimum player count after a withdrawal';
        if (room.duelId) {
          await tx.duel.updateMany({ where: { id: room.duelId, status: 'WAITING' }, data: { status: 'CANCELLED', cancelledReason: reason, finishedAt: now } });
        }
        await tx.duelRoom.update({ where: { id: roomId }, data: { status: 'CANCELLED', cancelReason: reason, settledAt: now, readyBy: null, waitingUntil: null } });
        const humanIds = this.humanUserIdsForRoom(room);
        for (const uid of humanIds) await this.wallet.refundDuelEntry(tx, uid, roomId, room.cycle, reason);
        return { ok: true as const, wasMatched: false, remainingUserIds: humanIds, updatedRoom: null, disbanded: true as const, duelId: room.duelId, entryCoins: room.entryCoins };
      }

      await tx.duelRoomSeat.deleteMany({ where: { roomId, cycle: room.cycle, userId } });
      const remaining = seats.filter((s) => s.userId !== userId);
      const remainingUserIds = remaining.map((s) => s.userId).filter(Boolean) as string[];
      const nextA = remaining.find((s) => s.side === 'A')?.userId ?? null;
      const nextB = remaining.find((s) => s.side === 'B')?.userId ?? null;

      if (room.status === 'MATCHED' && room.duelId) {
        await tx.duel.updateMany({
          where: { id: room.duelId, status: 'WAITING' },
          data: { status: 'CANCELLED', cancelledReason: 'A player left before start', finishedAt: now },
        });
      }

      const nextStatus = remaining.length === 0 ? 'OPEN' : 'WAITING';
      const nextWaitingUntil = remaining.length === 0 ? null : (room.startsAt ?? new Date(now.getTime() + waitMinutes * 60_000));
      const updated = await tx.duelRoom.update({
        where: { id: roomId },
        data: {
          status: nextStatus,
          playerAId: nextA,
          playerBId: nextB,
          duelId: null,
          matchedAt: null,
          readyBy: null,
          waitingUntil: nextWaitingUntil,
        },
        include: { offer: { select: { teamRules: true } }, seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } }, botPersona: { select: { id: true, name: true } } },
      }) as unknown as RoomLike;

      await this.wallet.refundDuelEntry(tx, userId, roomId, room.cycle, 'Left the duel before it started');
      return { ok: true as const, wasMatched: room.status === 'MATCHED', remainingUserIds, updatedRoom: updated };
    });

    if (!res.ok) throw new ConflictException('You can only leave while waiting for opponents (or more than 30s before scheduled start)');

    if ('disbanded' in res && res.disbanded) {
      await Promise.all(res.remainingUserIds.filter((uid) => uid !== userId).map(async (uid) => {
        this.notifyRoomCancelled(uid, { duelId: res.duelId, roomId, message: 'A team fell below the minimum. Your entry was refunded.', refunded: true });
        await this.notifications?.event?.('COINS_CREDITED', uid, {
          coins: res.entryCoins,
          reason: { en: 'The room fell below its player minimum. Your entry was refunded.', hi: 'खिलाड़ी कम होने पर प्रवेश के कॉइन लौटा दिए गए।' },
        }, { link: '/wallet' })?.catch(() => undefined);
      }));
    }
    if (res.remainingUserIds.length > 0 && res.updatedRoom && (res.wasMatched || res.updatedRoom.startsAt)) {
      const usersMap = await this.loadUsersMap(res.remainingUserIds);
      for (const uid of res.remainingUserIds) {
        const dto = this.buildRoomSummary(res.updatedRoom, usersMap, uid, res.updatedRoom.offer?.teamRules);
        this.notifyRoomUpdated(uid, { ...dto, message: 'A player left before start — waiting for replacement' });
      }
    }
    const leftRoomMeta = await this.prisma.duelRoom.findUnique({
      where: { id: roomId },
      select: { offerId: true, offer: { select: { categoryId: true } } },
    }).catch(() => null);
    if (leftRoomMeta) {
      this.notifyRoomLobby({ roomId, offerId: leftRoomMeta.offerId, categoryId: leftRoomMeta.offer?.categoryId ?? null });
    }
    wakeBackgroundJob('paid-duels-sweep', this.redis);
    wakeBackgroundJob('duels-matchmake', this.redis);
    return { ok: true };
  }

  // ------------------------------------------------------------- Engine hooks

  /** Claim the match and publish its paper in the same transaction. */
  async startRoom(roomId: string, duelId: string, data: Prisma.DuelUncheckedUpdateInput) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE id = ${roomId} FOR UPDATE`;
      const now = new Date();
      const room = await tx.duelRoom.updateMany({
        where: {
          id: roomId, duelId, status: 'MATCHED',
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ readyBy: null }, { readyBy: { gte: now } }] },
          ],
        },
        data: { status: 'ACTIVE', readyBy: null },
      });
      if (!room.count) return null;
      // The linked duel shares the room lock with leave and cancellation.
      return tx.duel.update({ where: { id: duelId, status: 'WAITING' }, data });
    });
  }

  roomForDuel(duelId: string) {
    return this.prisma.duelRoom.findUnique({ where: { duelId } });
  }

  /** A matched room this student is in, so a late-connecting app still learns its duel is ready. */
  async matchedRoomFor(userId: string) {
    if (typeof this.prisma.duelRoomSeat?.findMany === 'function' && typeof this.prisma.duelRoom.findMany === 'function') {
      const rooms = await this.prisma.duelRoom.findMany({
        where: {
          status: 'MATCHED',
          duelId: { not: null },
          OR: [{ playerAId: userId }, { playerBId: userId }, { seats: { some: { userId } } }],
        },
        include: { seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } }, botPersona: { select: { id: true, name: true } } },
        take: 10,
      });
      return rooms.find((r) => this.humanUserIdsForRoom(r as unknown as RoomLike).includes(userId)) ?? null;
    }
    return this.prisma.duelRoom.findFirst({ where: { status: 'MATCHED', duelId: { not: null }, OR: [{ playerAId: userId }, { playerBId: userId }] } });
  }

  async waitingRoomFor(userId: string) {
    if (typeof this.prisma.duelRoomSeat?.findMany === 'function' && typeof this.prisma.duelRoom.findMany === 'function') {
      const rooms = await this.prisma.duelRoom.findMany({
        where: {
          status: 'WAITING',
          OR: [{ playerAId: userId }, { playerBId: userId }, { seats: { some: { userId } } }],
        },
        include: { seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } }, botPersona: { select: { id: true, name: true } } },
        take: 10,
      });
      return rooms.find((r) => this.humanUserIdsForRoom(r as unknown as RoomLike).includes(userId)) ?? null;
    }
    return this.prisma.duelRoom.findFirst({ where: { status: 'WAITING', playerAId: userId, playerBId: null }, select: { id: true } });
  }

  matchedRooms() {
    return this.prisma.duelRoom.findMany({
      where: { status: 'MATCHED', duelId: { not: null } },
      orderBy: [{ readyBy: 'asc' }, { id: 'asc' }],
      ...(this.prisma.duelRoomSeat
        ? {
            include: {
              seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } },
              botPersona: { select: { id: true, name: true, color: true } },
            },
          }
        : {}),
      take: 200,
    });
  }

  async roomStateFor(userId: string, roomId?: string): Promise<PaidDuelRoomSummaryDto | null> {
    let room: RoomLike | null = null;
    if (roomId) {
      room = (await this.prisma.duelRoom.findUnique({
        where: { id: roomId },
        ...(this.prisma.duelRoomSeat ? { include: { offer: { select: { teamRules: true } }, seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } }, botPersona: { select: { id: true, name: true } } } } : {}),
      })) as RoomLike | null;
    } else {
      room = ((await this.matchedRoomFor(userId)) ?? (await this.waitingRoomFor(userId))) as RoomLike | null;
    }
    if (!room) return null;
    const usersMap = await this.loadUsersMap(this.humanUserIdsForRoom(room));
    return this.buildRoomSummary(room, usersMap, userId);
  }

  /**
   * Pay out from the duel's server-side result. Runs once per room (conditional update), so a retry or a second
   * instance cannot pay twice. A same-score draw refunds every human entry.
   */
  async settle(duelId: string, winner: 'A' | 'B' | 'DRAW') {
    const room = (await this.prisma.duelRoom.findUnique({
      where: { duelId },
      ...(this.prisma.duelRoomSeat ? { include: { seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } } } } : {}),
    })) as RoomLike | null;
    if (!room) return null;

    const cycleSeats = this.currentCycleSeats(room);
    const sideAUsers = cycleSeats.filter((s) => s.side === 'A' && s.userId).map((s) => s.userId!);
    const sideBUsers = cycleSeats.filter((s) => s.side === 'B' && s.userId).map((s) => s.userId!);
    const isBot = sideBUsers.length === 0 && !!room.botPersonaId && sideAUsers.length === 1;
    if (sideAUsers.length === 0 || (sideBUsers.length === 0 && !isBot)) return null;

    const winnerUserIds = winner === 'A' ? sideAUsers : winner === 'B' ? sideBUsers : [];
    const allHumanIds = [...sideAUsers, ...sideBUsers];
    const winnerId = isBot
      ? (winner === 'A' ? sideAUsers[0] : winner === 'B' ? room.botPersonaId! : null)
      : (winnerUserIds[0] ?? null);

    const fundedPrize = winner === 'DRAW' ? 0 : isBot ? room.prizeCoins
      : teamPrize(room.prizeCoins, room.entryCoins, allHumanIds.length, winnerUserIds.length);
    const coinValuePaise = await this.coinValuePaise();
    const settledAt = new Date();
    const claimed = await this.prisma.$transaction(async (tx) => {
      const c = await tx.duelRoom.updateMany({
        where: { id: room.id, cycle: room.cycle, duelId, status: { in: ['MATCHED', 'ACTIVE'] } },
        data: { status: 'FINISHED', winnerId, winnerSide: winner, settledAt },
      });
      if (!c.count) return false;

      if (isBot) {
        if (winner === 'A') {
          await this.wallet.payDuelPrize(tx, sideAUsers[0], room.id, room.cycle, room.prizeCoins, room.entryCoins, [sideAUsers[0]]);
          const bot = await tx.botPersona.findUnique({ where: { id: room.botPersonaId! } });
          if (bot) {
            await tx.botPersona.update({
              where: { id: bot.id },
              data: {
                paidLosses: { increment: 1 },
                paidDormant: bot.coinBalance <= 0,
              },
            });
          }
        } else if (winner === 'B') {
          await tx.botPersona.update({
            where: { id: room.botPersonaId! },
            data: {
              coinBalance: { increment: room.prizeCoins },
              paidWins: { increment: 1 },
              paidDormant: false,
            },
          });
          const entryPaise = room.entryCoins * coinValuePaise;
          if (entryPaise > 0 && this.ledger) {
            await this.ledger.post(
              [
                { account: Account.DUEL_ESCROW, debit: entryPaise * 2 },
                { account: Account.PLATFORM_PROMO_EXPENSE, credit: entryPaise },
                { account: Account.PLATFORM_REVENUE, credit: entryPaise },
              ],
              { memo: `bot duel win ${room.id} (cycle ${room.cycle})` },
              tx,
            );
          }
        } else {
          await this.wallet.refundDuelEntry(tx, sideAUsers[0], room.id, room.cycle, 'Same score tie: entry coins refunded');
          await tx.botPersona.update({
            where: { id: room.botPersonaId! },
            data: {
              coinBalance: { increment: room.entryCoins },
              paidDormant: false,
            },
          });
          const entryPaise = room.entryCoins * coinValuePaise;
          if (entryPaise > 0 && this.ledger) {
            await this.ledger.post(
              [
                { account: Account.DUEL_ESCROW, debit: entryPaise },
                { account: Account.PLATFORM_PROMO_EXPENSE, credit: entryPaise },
              ],
              { memo: `bot duel draw refund ${room.id} (cycle ${room.cycle})` },
              tx,
            );
          }
        }
      } else if (winner === 'DRAW') {
        for (const uid of allHumanIds) {
          await this.wallet.refundDuelEntry(tx, uid, room.id, room.cycle, 'Same score tie: entry coins refunded');
        }
      } else if (winnerUserIds.length === 1 && allHumanIds.length === 2) {
        await this.wallet.payDuelPrize(tx, winnerUserIds[0], room.id, room.cycle, fundedPrize, room.entryCoins, allHumanIds);
      } else {
        await this.wallet.payTeamDuelPrizes(tx, winnerUserIds, room.id, room.cycle, fundedPrize, room.entryCoins, allHumanIds);
      }
      return true;
    });

    if (claimed) {
      if (winner === 'DRAW') {
        for (const uid of allHumanIds) {
          await this.notifications
            .event(
              'COINS_CREDITED',
              uid,
              {
                coins: room.entryCoins,
                reason: {
                  en: 'Same score tie: your entry coins were refunded.',
                  hi: 'समान स्कोर टाई: आपके प्रवेश कॉइन वापस कर दिए गए।',
                },
              },
              { link: '/wallet' },
            )
            .catch(() => undefined);
        }
      } else if (winner === 'A' || (!isBot && winner === 'B')) {
        const perWinner = Math.floor(fundedPrize / Math.max(1, winnerUserIds.length));
        for (const wid of winnerUserIds) {
          await this.notifications
            .event(
              'COINS_CREDITED',
              wid,
              {
                coins: perWinner,
                reason: {
                  en: winnerUserIds.length > 1 ? 'Your team won a coin duel!' : 'You won a coin duel!',
                  hi: winnerUserIds.length > 1 ? 'आपकी टीम ने कॉइन मुकाबला जीता!' : 'आपने कॉइन मुकाबला जीता!',
                },
              },
              { link: '/wallet' },
            )
            .catch(() => undefined);
        }
      }
    }

    const wonHumanSide = winner === 'A' || (!isBot && winner === 'B');
    return claimed
      ? {
          winnerId,
          winnerSide: winner,
          winnerIds: wonHumanSide ? winnerUserIds : [],
          prize: wonHumanSide ? fundedPrize : 0,
          perWinnerCoins: wonHumanSide && winnerUserIds.length ? Math.floor(fundedPrize / winnerUserIds.length) : 0,
          entryCoins: room.entryCoins,
          feeCoins: winner === 'DRAW' ? 0 : room.entryCoins * (isBot ? 2 : allHumanIds.length) - fundedPrize,
          settledAt: settledAt.toISOString(),
        }
      : null;
  }

  /** Cancel a room that cannot be played and return every escrowed entry. */
  async cancelRoom(roomId: string, reason: string, actor?: AuditActor, expected?: Prisma.DuelRoomWhereInput) {
    const room = await this.prisma.duelRoom.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Room not found');
    const coinValuePaise = await this.coinValuePaise();
    const res = await this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE id = ${roomId} FOR UPDATE`;
      }
      const fresh = (await tx.duelRoom.findUnique({
        where: { id: roomId, AND: expected },
        ...(tx.duelRoomSeat ? { include: { seats: true } } : {}),
      })) as RoomLike | null;
      if (!fresh) return null;
      if (!['OPEN', 'WAITING', 'MATCHED', 'ACTIVE'].includes(fresh.status)) return null;
      if (fresh.duelId) {
        const duel = await tx.duel.findUnique({ where: { id: fresh.duelId }, select: { status: true } });
        if (duel?.status === 'FINISHED') return null;
        if (duel?.status === 'WAITING' || duel?.status === 'ACTIVE') {
          const duelCancelled = await tx.duel.updateMany({
            where: { id: fresh.duelId, status: { in: ['WAITING', 'ACTIVE'] } },
            data: { status: 'CANCELLED', cancelledReason: reason, finishedAt: new Date() },
          });
          if (!duelCancelled.count) return null;
        }
      }
      const c = await tx.duelRoom.updateMany({
        where: { id: roomId, status: { in: ['OPEN', 'WAITING', 'MATCHED', 'ACTIVE'] } },
        data: { status: 'CANCELLED', cancelReason: reason, cancelledAt: new Date(), settledAt: new Date(), waitingUntil: null, readyBy: null },
      });
      if (!c.count) return null;
      const humanIds = this.humanUserIdsForRoom(fresh);
      for (const uid of humanIds) {
        await this.wallet.refundDuelEntry(tx, uid, roomId, fresh.cycle, `Duel cancelled: ${reason}`);
      }
      if (fresh.botPersonaId) {
        await tx.botPersona.update({ where: { id: fresh.botPersonaId }, data: { coinBalance: { increment: fresh.entryCoins }, paidDormant: false } });
        const entryPaise = fresh.entryCoins * coinValuePaise;
        if (entryPaise > 0 && this.ledger) {
          await this.ledger.post(
            [
              { account: Account.DUEL_ESCROW, debit: entryPaise },
              { account: Account.PLATFORM_PROMO_EXPENSE, credit: entryPaise },
            ],
            { memo: `bot duel cancel refund ${roomId} (cycle ${fresh.cycle})` },
            tx,
          );
        }
      }
      return { fresh, humanIds };
    });

    if (res && actor) await this.audit.log(actor, { action: 'paidduel.room_cancel', entityType: 'DuelRoom', entityId: roomId, meta: { reason } });
    if (res) {
      wakeBackgroundJob('duels-matchmake', this.redis);
      const message = `Duel cancelled: ${reason}`;
      for (const uid of res.humanIds) {
        await this.notifications
          ?.event?.(
            'COINS_CREDITED',
            uid,
            {
              coins: res.fresh.entryCoins,
              reason: {
                en: `Your duel entry was refunded (${reason}).`,
                hi: `आपकी मुकाबला एंट्री वापस कर दी गई (${reason})।`,
              },
            },
            { link: '/wallet' },
          )
          ?.catch(() => undefined);
        this.notifyRoomCancelled(uid, { duelId: res.fresh.duelId ?? null, roomId, message, refunded: true });
      }
      this.notifyRoomLobby({
        roomId,
        offerId: (res.fresh as unknown as { offerId?: string }).offerId ?? '',
        categoryId: (res.fresh as unknown as { offer?: { categoryId?: string | null } }).offer?.categoryId ?? null,
      });
    }
    return { ok: !!res };
  }

  /**
   * Refund timeouts and enforce scheduled room rules:
   *  - 5-minute reminders for scheduled rooms
   *  - cancel OPEN scheduled rooms at startsAt
   *  - cancel & 100% refund WAITING scheduled rooms that did not fill both sides by startsAt
   *  - reopen unscheduled WAITING rooms past waitingUntil and refund seated contestants
   *  - cancel MATCHED rooms past readyBy
   *  - sync finished/abandoned linked duels
   */
  async sweep(): Promise<ScheduleHint & { reopened: number; noShow: number }> {
    const now = new Date();
    const nowMs = now.getTime();
    // One indexed query covers both in-play rooms and scheduled OPEN rooms waiting for their start gate.
    const candidates = (await this.prisma.duelRoom.findMany({
      where: {
        OR: [
          { status: { in: [...IN_PLAY] } },
          { status: 'OPEN', startsAt: { not: null } },
        ],
      },
      ...(this.prisma.duelRoomSeat
        ? {
            include: {
              offer: { select: { titleEn: true, titleHi: true, teamRules: true } },
              seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } },
            },
          }
        : {}),
      orderBy: [{ startsAt: 'asc' }, { updatedAt: 'asc' }],
      take: 200,
    })) as Array<RoomLike & { offer?: { titleEn?: string; titleHi?: string | null; teamRules?: unknown } }>;

    const handledRoomIds = new Set<string>();
    let reopenedCount = 0;
    let noShowCount = 0;

    // 1. 5-minute reminder notifications for scheduled WAITING/MATCHED rooms
    for (const r of candidates) {
      if ((r.status !== 'WAITING' && r.status !== 'MATCHED') || !r.startsAt) continue;
      const msUntilStart = r.startsAt.getTime() - nowMs;
      if (msUntilStart > 0 && msUntilStart <= 5 * 60_000) {
        const remKey = `duel:reminded:${r.id}:${r.cycle}:${r.startsAt.getTime()}`;
        const already = await this.redis?.getJson?.(remKey).catch(() => null);
        if (!already) {
          await this.redis?.setJson?.(remKey, { sent: true }, 600).catch(() => undefined);
          const humanIds = this.humanUserIdsForRoom(r);
          if (humanIds.length > 0 && typeof this.notifications?.writeForUsers === 'function') {
            const title = r.offer?.titleEn ?? 'Stake Duel';
            const titleHi = r.offer?.titleHi ?? title;
            const summary = (r.teamSize ?? 1) > 1 ? this.buildRoomSummary(r, new Map()) : null;
            const teams = summary?.teams;
            const counts = summary?.humanCounts;
            const minimum = summary?.minimumHumans ?? 1;
            const short = teams && counts ? (['A', 'B'] as const).filter((side) => counts[side] < summary!.playersPerSide) : [];
            await this.notifications
              .writeForUsers(
                humanIds,
                {
                  titleEn: 'Stake Duel starts soon',
                  titleHi: '⚔️ स्टेक ड्यूल जल्द शुरू होगा!',
                  bodyEn: short.length
                    ? `${short.map((side) => teams![side].name).join(', ')} still have open seats. Each team needs ${minimum} players at kickoff. Check your lobby for the current prize and withdrawal options.`
                    : `${title} (Room #${r.seq}) starts in less than 5 minutes. Open your lobby to check in.`,
                  bodyHi: short.length
                    ? `${short.map((side) => teams![side].name).join(', ')} में सीटें खाली हैं। शुरू होने के लिए हर टीम में ${minimum} खिलाड़ी चाहिए। इनाम और छोड़ने के विकल्प लॉबी में देखें।`
                    : `${titleHi} (रूम #${r.seq}) 5 मिनट से कम समय में शुरू होगा। चेक इन करने के लिए लॉबी खोलें।`,
                },
                { category: 'DUELS', eventKey: 'DUEL_REMINDER', push: true, inbox: true, link: '/duels' },
              )
              .catch(() => undefined);
          }
        }
      }
    }

    // 2. Scheduled OPEN rooms past startsAt -> mark CANCELLED
    for (const r of candidates) {
      if (r.status === 'OPEN' && r.startsAt && r.startsAt <= now) {
        handledRoomIds.add(r.id);
        await this.prisma.duelRoom
          .updateMany({
            where: { id: r.id, status: 'OPEN', cycle: r.cycle, startsAt: { lte: now } },
            data: { status: 'CANCELLED', cancelReason: 'No contestants joined by start time', settledAt: now, waitingUntil: null, readyBy: null },
          })
          .catch((e) => this.logger.error(e));
      }
    }

    // 3. Match eligible scheduled teams at kickoff and refund rooms below the minimum.
    const kickoff = candidates.filter((room) => room.status === 'WAITING' && room.startsAt && room.startsAt <= now);
    const readySeconds = kickoff.some((room) => (room.teamSize ?? 1) > 1) ? (await this.policy()).readySeconds : 0;
    for (const r of kickoff) {
      if (r.status === 'WAITING' && r.startsAt && r.startsAt <= now) {
        handledRoomIds.add(r.id);
        if ((r.teamSize ?? 1) > 1) {
          const decision = await this.prepareScheduledTeams(r.id, r.cycle, readySeconds).catch((error) => {
            this.logger.error(error);
            return 'retry';
          });
          if (decision === 'matched') {
            wakeBackgroundJob('duels-matchmake', this.redis);
            continue;
          }
          if (decision !== 'underfilled') continue;
        }
        const humanIds = this.humanUserIdsForRoom(r);
        const seatedCount = this.currentCycleSeats(r).length || humanIds.length;
        const cancelReason =
          seatedCount === 1
            ? 'Only 1 contestant remained by start time — entry refunded'
            : 'A team was below the minimum player count at start time — entries refunded';
        await this.cancelRoom(r.id, cancelReason, undefined, {
          status: 'WAITING', cycle: r.cycle, startsAt: { lte: now },
        }).catch((e) => this.logger.error(e));
        noShowCount++;
      }
    }

    // 4. Unscheduled WAITING rooms past waitingUntil -> reopen to OPEN and refund seated player(s)
    const lapsed = candidates.filter(
      (r) => !handledRoomIds.has(r.id) && r.status === 'WAITING' && !r.startsAt && r.waitingUntil && r.waitingUntil < now,
    );
    for (const r of lapsed) {
      try {
        const reopened = await this.prisma.$transaction(async (tx) => {
          if (typeof tx.$queryRaw === 'function') {
            await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE id = ${r.id} FOR UPDATE`;
          }
          const fresh = tx.duelRoomSeat ? await tx.duelRoom.findUnique({
            where: { id: r.id },
            include: { seats: true },
          }) : r;
          if (!fresh) return null;
          const humanIds = this.humanUserIdsForRoom(fresh);
          const c = await tx.duelRoom.updateMany({
            where: { id: r.id, cycle: r.cycle, status: 'WAITING', botPersonaId: null, startsAt: null, waitingUntil: { lte: now } },
            data: { status: 'OPEN', playerAId: null, playerBId: null, waitingUntil: null },
          });
          if (!c.count) return null;
          for (const uid of humanIds) {
            await this.wallet.refundDuelEntry(tx, uid, r.id, r.cycle, 'No opponent joined in time');
          }
          return humanIds;
        });
        if (reopened) {
          reopenedCount++;
          handledRoomIds.add(r.id);
          for (const uid of reopened) {
            await this.notifications
              ?.event?.(
                'COINS_CREDITED',
                uid,
                {
                  coins: r.entryCoins,
                  reason: {
                    en: 'No opponent joined in time. Your duel entry was refunded.',
                    hi: 'समय पर प्रतिद्वंद्वी नहीं मिला। आपकी मुकाबला एंट्री वापस कर दी गई।',
                  },
                },
                { link: '/wallet' },
              )
              ?.catch(() => undefined);
            this.notifyRoomCancelled(uid, { duelId: r.duelId ?? null, roomId: r.id, message: 'No opponent joined in time', refunded: true });
          }
        }
      } catch (e) {
        this.logger.error(e);
      }
    }

    // 5. MATCHED rooms past readyBy -> cancel & refund
    const noShow = candidates.filter((r) => !handledRoomIds.has(r.id) && r.status === 'MATCHED' && r.readyBy && r.readyBy < now);
    for (const r of noShow) {
      handledRoomIds.add(r.id);
      noShowCount++;
      await this.cancelRoom(r.id, 'Not all contestants checked in on time — entries refunded', undefined, {
        status: 'MATCHED', duelId: r.duelId, readyBy: { lt: now },
      }).catch((e) => this.logger.error(e));
    }

    // 6. Sync finished/abandoned linked duels and compute next wakeup deadline
    const remainingRooms = candidates.filter((r) => !handledRoomIds.has(r.id));
    const activeDuelIds = remainingRooms
      .filter((r) => r.duelId && (r.status === 'MATCHED' || r.status === 'ACTIVE'))
      .map((r) => r.duelId as string);
    const duelById = activeDuelIds.length
      ? new Map(
          (
            await this.prisma.duel.findMany({
              where: { id: { in: activeDuelIds } },
              select: { id: true, status: true, winner: true },
            })
          ).map((d) => [d.id, d]),
        )
      : new Map<string, { id: string; status: string; winner: string | null }>();

    let nextDueAt = Infinity;
    for (const r of remainingRooms) {
      const duel = r.duelId ? duelById.get(r.duelId) : undefined;
      if (duel && (r.status === 'MATCHED' || r.status === 'ACTIVE')) {
        if (duel.status === 'ABANDONED' || duel.status === 'CANCELLED') {
          await this.cancelRoom(r.id, 'the duel was abandoned').catch((e) => this.logger.error(e));
          continue;
        }
        if (duel.status === 'FINISHED' && duel.winner) {
          await this.settle(r.duelId!, duel.winner as 'A' | 'B' | 'DRAW').catch((e) => this.logger.error(e));
          continue;
        }
      }
      if (r.status === 'OPEN' && r.startsAt) {
        nextDueAt = Math.min(nextDueAt, r.startsAt.getTime());
      } else if (r.status === 'WAITING') {
        const dl = r.startsAt?.getTime() ?? r.waitingUntil?.getTime();
        if (dl) nextDueAt = Math.min(nextDueAt, dl);
        if (r.startsAt) {
          const remAt = r.startsAt.getTime() - 5 * 60_000;
          if (remAt > nowMs) nextDueAt = Math.min(nextDueAt, remAt);
        }
      } else if (r.status === 'MATCHED') {
        if (r.readyBy) nextDueAt = Math.min(nextDueAt, r.readyBy.getTime());
        if (r.startsAt) {
          const remAt = r.startsAt.getTime() - 5 * 60_000;
          if (remAt > nowMs) nextDueAt = Math.min(nextDueAt, remAt);
        }
      }
    }

    // 7. Auto-replenish scheduled rooms for LIVE offers that enable continuous scheduling
    if (typeof this.prisma.duelOffer?.findMany === 'function') {
      try {
        const autoOffers = await this.prisma.duelOffer.findMany({
          where: { status: 'LIVE', autoReplenish: true },
          select: { id: true },
        });
        for (const { id } of autoOffers) {
          try {
            const { created, nextStart } = await this.prisma.$transaction(async (tx) => {
              await tx.$queryRaw`SELECT id FROM "DuelOffer" WHERE id = ${id} FOR UPDATE`;
              const offer = await tx.duelOffer.findUnique({ where: { id } });
              if (offer?.status !== 'LIVE' || !offer.autoReplenish) return { created: 0, nextStart: Infinity };
              const now = new Date();
              const slots = await tx.duelRoom.aggregate({
                where: { offerId: id, status: { in: ['OPEN', 'WAITING', 'MATCHED'] }, startsAt: { gt: now } },
                _count: true,
                _min: { startsAt: true },
                _max: { startsAt: true },
              });
              const missing = offer.autoRoomCount - slots._count;
              if (missing <= 0) return { created: 0, nextStart: slots._min.startsAt?.getTime() ?? Infinity };
              const last = await tx.duelRoom.findFirst({
                where: { offerId: id }, orderBy: { seq: 'desc' }, select: { seq: true },
              });
              const cadence = offer.autoCadenceMinutes * 60_000;
              const latest = slots._max.startsAt?.getTime();
              const first = Math.max(
                nextCadenceStart(now.getTime(), cadence, offer.registrationCutoffMinutes),
                latest ? latest + cadence : 0,
              );
              const created = await tx.duelRoom.createMany({
                data: Array.from({ length: missing }, (_, index) => ({
                  offerId: id,
                  seq: (last?.seq ?? 0) + 1 + index,
                  teamSize: offer.teamSize,
                  entryCoins: offer.entryCoins,
                  prizeCoins: offer.prizeCoins,
                  startsAt: new Date(first + index * cadence),
                })),
              });
              return { created: created.count, nextStart: slots._min.startsAt?.getTime() ?? first };
            });
            reopenedCount += created;
            nextDueAt = Math.min(nextDueAt, nextStart);
          } catch (e) {
            this.logger.error(`autoReplenish ${id}: ${(e as Error).message}`);
          }
        }
      } catch (e) {
        this.logger.error(`autoReplenish: ${(e as Error).message}`);
      }
    }

    const inPlayRemaining = remainingRooms.filter((r) => r.status !== 'OPEN');
    const hasInPlay = inPlayRemaining.length > 0;
    const nextDelayMs = Number.isFinite(nextDueAt)
      ? Math.max(5_000, Math.min(1_800_000, nextDueAt - Date.now()))
      : hasInPlay
        ? 15_000
        : undefined;
    return {
      reopened: reopenedCount,
      noShow: noShowCount,
      active: handledRoomIds.size > 0 || hasInPlay,
      ...(nextDelayMs !== undefined ? { nextDelayMs } : {}),
    };
  }

  // ------------------------------------------------------------- Admin

  async createOffer(input: PaidDuelOfferInput, actor: AuditActor) {
    const {
      rooms,
      eligibility,
      format,
      teamSize,
      categoryId,
      regOpensAt,
      startsAt,
      roomIntervalMinutes,
      registrationCutoffMinutes,
      autoReplenish,
      autoCadenceMinutes,
      autoRoomCount,
      rulesEn,
      rulesHi,
      bannerColor,
      language,
      ...rest
    } = input;
    const playersPerSide = teamSizeToPlayers(teamSize ?? '1vs1');
    const totalPool = rest.entryCoins * playersPerSide * 2;
    if (rest.prizeCoins > totalPool || (playersPerSide > 1 && rest.prizeCoins % playersPerSide !== 0)) {
      throw new BadRequestException('Invalid prize configuration for this team size');
    }
    const baseStartsAt = startsAt
      ? new Date(startsAt)
      : autoReplenish
        ? new Date(nextCadenceStart(Date.now(), (autoCadenceMinutes ?? 30) * 60_000, registrationCutoffMinutes ?? 0))
        : null;
    const intervalMinutes = roomIntervalMinutes || (!startsAt && autoReplenish ? autoCadenceMinutes ?? 30 : 0);
    const intervalMs = intervalMinutes * 60_000;

    const offer = await this.prisma.$transaction(async (tx) => {
      const o = await tx.duelOffer.create({
        data: {
          ...rest,
          categoryId: categoryId || null,
          teamSize: playersPerSide,
          titleHi: rest.titleHi || null,
          examId: rest.examId || null,
          subjectId: rest.subjectId || null,
          chapterId: rest.chapterId || null,
          topicId: rest.topicId || null,
          subtopicId: rest.subtopicId || null,
          difficulty: rest.difficulty || null,
          language: language && language !== 'BILINGUAL' ? language : language === 'BILINGUAL' ? 'HI' : null,
          format: (format as Prisma.DuelOfferCreateInput['format']) || 'QUICK_BATTLE',
          regOpensAt: regOpensAt ? new Date(regOpensAt) : null,
          startsAt: baseStartsAt,
          roomIntervalMinutes: intervalMinutes,
          registrationCutoffMinutes: registrationCutoffMinutes ?? 0,
          autoReplenish: Boolean(autoReplenish),
          autoCadenceMinutes: autoCadenceMinutes ?? 30,
          autoRoomCount: autoRoomCount ?? 4,
          rulesEn: rulesEn?.trim() || null,
          rulesHi: rulesHi?.trim() || null,
          bannerColor: bannerColor || null,
          eligibility: eligibility as Prisma.InputJsonValue,
          createdById: actor.id ?? null,
        },
      });
      await tx.duelRoom.createMany({
        data: Array.from({ length: rooms }, (_, i) => ({
          offerId: o.id,
          seq: i + 1,
          teamSize: playersPerSide,
          entryCoins: o.entryCoins,
          prizeCoins: o.prizeCoins,
          startsAt: baseStartsAt ? new Date(baseStartsAt.getTime() + i * intervalMs) : null,
        })),
      });
      return o;
    });
    await this.audit.log(actor, { action: 'paidduel.offer_create', entityType: 'DuelOffer', entityId: offer.id, after: { ...input } });
    wakeBackgroundJob('paid-duels-sweep', this.redis);
    return offer;
  }

  /** Admin-only bulk creator: generates offers across multiple team modes (1vs1..4vs4) and/or scheduled windows in one atomic batch. */
  async createBulkOffers(input: PaidDuelBulkCreateInput, actor: AuditActor) {
    const startWindows: Array<Date | null> = input.startTimes?.length
      ? input.startTimes.map((s) => new Date(s))
      : input.firstStartAt || input.autoReplenish
        ? Array.from({ length: input.windowCount ?? 1 }, (_, i) =>
            new Date(
              (input.firstStartAt
                ? new Date(input.firstStartAt).getTime()
                : nextCadenceStart(Date.now(), (input.autoCadenceMinutes ?? 30) * 60_000, input.registrationCutoffMinutes ?? 0)
              ) + i * (input.windowIntervalMinutes ?? 30) * 60_000,
            ),
          )
        : Array.from({ length: Math.max(1, input.windowCount ?? 1) }, () => null);

    const uniqueModes = [...new Set(input.teamSizes)];
    const intervalMs = (input.roomIntervalMinutes ?? 0) * 60_000;
    const roomsCount = Math.max(1, Math.min(50, input.roomsPerOffer ?? 3));

    const createdOffers = await this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const windowStart of startWindows) {
        for (const mode of uniqueModes) {
          const playersPerSide = teamSizeToPlayers(mode);
          const prizeCoins = input.prizePerWinnerCoins * playersPerSide;
          const totalPool = input.entryCoins * playersPerSide * 2;
          if (prizeCoins > totalPool) {
            throw new BadRequestException(`Prize per winner exceeds 2x entry for ${mode}`);
          }
          const o = await tx.duelOffer.create({
            data: {
              categoryId: input.categoryId || null,
              titleEn: input.titleEn,
              titleHi: input.titleHi || null,
              examId: input.examId || null,
              subjectId: input.subjectId || null,
              chapterId: input.chapterId || null,
              topicId: input.topicId || null,
              subtopicId: input.subtopicId || null,
              difficulty: input.difficulty || null,
              language: input.language && input.language !== 'BILINGUAL' ? input.language : input.language === 'BILINGUAL' ? 'HI' : null,
              format: (input.format as Prisma.DuelOfferCreateInput['format']) || 'QUICK_BATTLE',
              teamSize: playersPerSide,
              entryCoins: input.entryCoins,
              prizeCoins,
              questionCount: input.questionCount,
              secondsPerQuestion: input.secondsPerQuestion,
              regOpensAt: input.regOpensAt ? new Date(input.regOpensAt) : null,
              startsAt: windowStart,
              roomIntervalMinutes: input.roomIntervalMinutes ?? 0,
              registrationCutoffMinutes: input.registrationCutoffMinutes ?? 0,
              teamRules: input.teamRules,
              autoReplenish: Boolean(input.autoReplenish),
              autoCadenceMinutes: input.autoCadenceMinutes ?? 30,
              autoRoomCount: input.autoRoomCount ?? 4,
              rulesEn: input.rulesEn?.trim() || null,
              rulesHi: input.rulesHi?.trim() || null,
              bannerColor: input.bannerColor || null,
              eligibility: input.eligibility as Prisma.InputJsonValue,
              status: input.status,
              createdById: actor.id ?? null,
            },
          });
          await tx.duelRoom.createMany({
            data: Array.from({ length: roomsCount }, (_, idx) => ({
              offerId: o.id,
              seq: idx + 1,
              teamSize: playersPerSide,
              entryCoins: o.entryCoins,
              prizeCoins: o.prizeCoins,
              startsAt: windowStart ? new Date(windowStart.getTime() + idx * intervalMs) : null,
            })),
          });
          results.push(o);
        }
      }
      return results;
    });

    await this.audit.log(actor, {
      action: 'paidduel.bulk_create',
      entityType: 'DuelOffer',
      entityId: createdOffers[0]?.id ?? 'bulk',
      after: { count: createdOffers.length, teamSizes: uniqueModes, windows: startWindows.length },
    });
    wakeBackgroundJob('paid-duels-sweep', this.redis);
    return { created: createdOffers.length, offers: createdOffers };
  }

  async updateOffer(id: string, patch: PaidDuelOfferUpdate, actor: AuditActor) {
    const {
      addRooms,
      eligibility,
      format,
      language,
      categoryId,
      regOpensAt,
      startsAt,
      roomIntervalMinutes,
      registrationCutoffMinutes,
      autoReplenish,
      autoCadenceMinutes,
      autoRoomCount,
      rulesEn,
      rulesHi,
      bannerColor,
      ...rest
    } = patch;

    const { waitMinutes, readySeconds } = await this.policy();
    const { offer, updated } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "DuelOffer" WHERE id = ${id} FOR UPDATE`;
      const offer = await tx.duelOffer.findUnique({ where: { id } });
      if (!offer) throw new NotFoundException('Offer not found');
      if (addRooms && (patch.status ?? offer.status) === 'CLOSED') throw new ConflictException('This offer is closed');
      const nextStartsAt = startsAt !== undefined ? (startsAt ? new Date(startsAt) : null) : offer.startsAt;
      const nextIntervalMin = roomIntervalMinutes !== undefined ? roomIntervalMinutes : (offer.roomIntervalMinutes ?? 0);
      const intervalMs = nextIntervalMin * 60_000;

      const prizeChanged = (patch.prizeCoins ?? offer.prizeCoins) !== offer.prizeCoins || (patch.entryCoins ?? offer.entryCoins) !== offer.entryCoins;
      const gameplayChanged = (patch.questionCount ?? offer.questionCount) !== offer.questionCount ||
        (patch.secondsPerQuestion ?? offer.secondsPerQuestion) !== offer.secondsPerQuestion;
      if (prizeChanged || gameplayChanged) {
        const entry = patch.entryCoins ?? offer.entryCoins;
        const prize = patch.prizeCoins ?? offer.prizeCoins;
        if (prize > entry * offer.teamSize * 2 || prize % offer.teamSize !== 0) {
          throw new BadRequestException('Prize must fit the full entry pool and divide evenly among team members');
        }
        await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE "offerId" = ${id} AND status IN ('OPEN', 'WAITING', 'MATCHED', 'ACTIVE') ORDER BY id FOR UPDATE`;
        const booked = await tx.duelRoom.count({ where: { offerId: id, status: { in: ['WAITING', 'MATCHED', 'ACTIVE'] } } });
        if (booked) throw new ConflictException('Cancel and refund booked rooms before changing their entry or play terms');
        if (prizeChanged) {
          await tx.duelRoom.updateMany({ where: { offerId: id, status: 'OPEN' }, data: { entryCoins: entry, prizeCoins: prize } });
        }
      }

      const saved = await tx.duelOffer.update({
        where: { id },
        data: {
          ...rest,
          ...(categoryId !== undefined && { categoryId: categoryId || null }),
          ...(regOpensAt !== undefined && { regOpensAt: regOpensAt ? new Date(regOpensAt) : null }),
          ...(startsAt !== undefined && { startsAt: nextStartsAt }),
          ...(roomIntervalMinutes !== undefined && { roomIntervalMinutes }),
          ...(registrationCutoffMinutes !== undefined && { registrationCutoffMinutes }),
          ...(autoReplenish !== undefined && { autoReplenish }),
          ...(autoCadenceMinutes !== undefined && { autoCadenceMinutes }),
          ...(autoRoomCount !== undefined && { autoRoomCount }),
          ...(rulesEn !== undefined && { rulesEn: rulesEn?.trim() || null }),
          ...(rulesHi !== undefined && { rulesHi: rulesHi?.trim() || null }),
          ...(bannerColor !== undefined && { bannerColor: bannerColor || null }),
          ...(language !== undefined && { language: language && language !== 'BILINGUAL' ? language : language === 'BILINGUAL' ? 'HI' : null }),
          ...(format !== undefined && { format: (format as Prisma.DuelOfferUpdateInput['format']) || 'QUICK_BATTLE' }),
          ...(eligibility && { eligibility: eligibility as Prisma.InputJsonValue }),
        },
      });

      // Update startsAt on OPEN/WAITING rooms that haven't started yet
      if (startsAt !== undefined || roomIntervalMinutes !== undefined) {
        const pendingRooms = await tx.duelRoom.findMany({
          where: { offerId: id, status: { in: ['OPEN', 'WAITING', 'MATCHED'] } },
          orderBy: { seq: 'asc' },
        });
        for (const r of pendingRooms) {
          const newRoomStartsAt = nextStartsAt ? new Date(nextStartsAt.getTime() + (r.seq - 1) * intervalMs) : null;
          if (r.status === 'MATCHED' && r.startsAt && r.startsAt <= new Date()) continue;
          if (r.status === 'MATCHED' && !newRoomStartsAt) throw new ConflictException('Keep a scheduled start for already matched rooms');
          await tx.duelRoom.updateMany({
            where: { id: r.id, status: r.status },
            data: {
              startsAt: newRoomStartsAt,
              ...(r.status === 'MATCHED' && newRoomStartsAt && { readyBy: new Date(newRoomStartsAt.getTime() + readySeconds * 1_000) }),
              ...(r.status === 'WAITING' && { waitingUntil: newRoomStartsAt ?? new Date(Date.now() + waitMinutes * 60_000) }),
            },
          });
        }
      }

      if (addRooms) {
        const lastRoom = await tx.duelRoom.findFirst({
          where: { offerId: id },
          orderBy: { seq: 'desc' },
          select: { seq: true, startsAt: true },
        });
        const from = (lastRoom?.seq ?? 0) + 1;
        const lastStartsAt = lastRoom?.startsAt ?? null;
        const earliestStart = Date.now() + (saved.registrationCutoffMinutes + 1) * 60_000;
        const firstStart = nextStartsAt
          ? Math.max(earliestStart, (lastStartsAt?.getTime() ?? nextStartsAt.getTime() + (from - 2) * intervalMs) + intervalMs)
          : saved.autoReplenish
            ? Math.max(
                nextCadenceStart(Date.now(), saved.autoCadenceMinutes * 60_000, saved.registrationCutoffMinutes),
                lastStartsAt ? lastStartsAt.getTime() + intervalMs : 0,
              )
            : null;
        await tx.duelRoom.createMany({
          data: Array.from({ length: addRooms }, (_, i) => {
            const roomStartsAt = firstStart === null ? null : new Date(firstStart + i * intervalMs);
            return {
              offerId: id,
              seq: from + i,
              teamSize: offer.teamSize ?? 1,
              entryCoins: saved.entryCoins,
              prizeCoins: saved.prizeCoins,
              startsAt: roomStartsAt,
            };
          }),
        });
      }

      return { offer, updated: saved };
    });

    if (patch.status === 'CLOSED') {
      // Closing returns every entry that is still waiting; duels already in play finish normally.
      const rooms = await this.prisma.duelRoom.findMany({ where: { offerId: id, status: { in: ['OPEN', 'WAITING', 'MATCHED'] } }, select: { id: true } });
      for (const r of rooms) await this.cancelRoom(r.id, 'this duel was closed', undefined, { status: { in: ['OPEN', 'WAITING', 'MATCHED'] } }).catch((e) => this.logger.error(e));
    }
    await this.audit.log(actor, { action: 'paidduel.offer_update', entityType: 'DuelOffer', entityId: id, before: { status: offer.status }, after: patch });
    wakeBackgroundJob('paid-duels-sweep', this.redis);
    wakeBackgroundJob('duels-matchmake', this.redis);
    return updated;
  }

  async rescheduleRoom(id: string, startsAt: string, actor: AuditActor) {
    const start = new Date(startsAt);
    const { readySeconds } = await this.policy();
    const humanIds = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "DuelRoom" WHERE id = ${id} FOR UPDATE`;
      const room = await tx.duelRoom.findUnique({ where: { id }, include: { offer: { select: { registrationCutoffMinutes: true, status: true, teamRules: true } }, seats: true } });
      if (!room) throw new NotFoundException('Room not found');
      if (room.offer.status === 'CLOSED' || !['OPEN', 'WAITING', 'MATCHED'].includes(room.status) ||
          (room.status === 'MATCHED' && room.startsAt && room.startsAt <= new Date())) {
        throw new ConflictException('Only rooms that have not started can be rescheduled');
      }
      if (start.getTime() - room.offer.registrationCutoffMinutes * 60_000 <= Date.now()) {
        throw new BadRequestException('Choose a start that leaves time before registration closes');
      }
      await tx.duelRoom.update({
        where: { id },
        data: {
          startsAt: start,
          waitingUntil: room.status === 'WAITING' ? start : null,
          readyBy: room.status === 'MATCHED' ? new Date(start.getTime() + readySeconds * 1_000) : null,
        },
      });
      return this.humanUserIdsForRoom(room);
    });
    if (humanIds.length) {
      const clock = (locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(start);
      await this.notifications?.writeForUsers?.(humanIds, {
        titleEn: 'Your Stake Duel start changed',
        titleHi: 'स्टेक ड्यूल का समय बदला',
        bodyEn: `Your room now starts on ${clock('en-IN')} IST. Your seat is still booked.`,
        bodyHi: `आपका रूम अब ${clock('hi-IN')} IST पर शुरू होगा। आपकी सीट बुक है।`,
      }, { category: 'DUELS', eventKey: 'DUEL_RESCHEDULED', inbox: true, push: true, link: '/arena?tab=stake_duel' })?.catch(() => undefined);
    }
    await this.audit.log(actor, { action: 'paidduel.room_reschedule', entityType: 'DuelRoom', entityId: id, after: { startsAt } });
    wakeBackgroundJob('paid-duels-sweep', this.redis);
    wakeBackgroundJob('duels-matchmake', this.redis);
    return { ok: true };
  }

  async adminOffers(): Promise<AdminPaidDuelOfferDto[]> {
    const offers = await this.prisma.duelOffer.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        rooms: {
          orderBy: { seq: 'asc' },
          include: {
            botPersona: { select: { id: true, name: true } },
            ...(this.prisma.duelRoomSeat ? { seats: { orderBy: { slotNumber: 'asc' }, include: { botPersona: { select: { name: true } } } } } : {}),
          },
        },
      },
    });
    const userIds = new Set<string>();
    const duelIds: string[] = [];
    for (const o of offers) {
      for (const r of o.rooms as RoomLike[]) {
        if (r.playerAId) userIds.add(r.playerAId);
        if (r.playerBId) userIds.add(r.playerBId);
        if (r.winnerId) userIds.add(r.winnerId);
        for (const s of r.seats ?? []) {
          if (s.userId) userIds.add(s.userId);
        }
        if (r.duelId) duelIds.push(r.duelId);
      }
    }
    const [usersList, examsList, subjectsList, topicsList, duelsList] = await Promise.all([
      userIds.size ? this.prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, displayName: true, avatarUrl: true, duelRating: true } }) : Promise.resolve([]),
      this.prisma.exam.findMany({ where: { id: { in: offers.map((o) => o.examId).filter(Boolean) as string[] } }, select: { id: true, nameEn: true, nameHi: true } }),
      this.prisma.subject.findMany({ where: { id: { in: offers.map((o) => o.subjectId).filter(Boolean) as string[] } }, select: { id: true, nameEn: true, nameHi: true } }),
      this.prisma.topic.findMany({ where: { id: { in: offers.map((o) => o.topicId).filter(Boolean) as string[] } }, select: { id: true, nameEn: true, nameHi: true } }),
      duelIds.length && typeof this.prisma.duel?.findMany === 'function'
        ? this.prisma.duel.findMany({ where: { id: { in: duelIds } }, select: { id: true, scoreA: true, scoreB: true } })
        : Promise.resolve([]),
    ]);
    const users = new Map<string, UserSummaryRow>(usersList.map((u) => [u.id, u]));
    const exams = new Map(examsList.map((e) => [e.id, { en: e.nameEn, hi: e.nameHi ?? e.nameEn }]));
    const subjects = new Map(subjectsList.map((s) => [s.id, { en: s.nameEn, hi: s.nameHi }]));
    const topics = new Map(topicsList.map((t) => [t.id, { en: t.nameEn, hi: t.nameHi }]));
    const duelScores = new Map(duelsList.map((d) => [d.id, { scoreA: d.scoreA, scoreB: d.scoreB }]));

    return offers.map((o) => {
      const playersPerSide = teamSizeToPlayers(o.teamSize ?? 1);
      const rooms = o.rooms as RoomLike[];
      const n = (s: string) => rooms.filter((r) => r.status === s).length;
      const heldEntries = (r: RoomLike) => this.currentCycleSeats(r).filter((seat) => seat.userId).length + (r.botPersonaId ? 1 : 0);
      const roomFee = (r: RoomLike) => {
        if (r.botPersonaId) return r.entryCoins * 2 - r.prizeCoins;
        const winners = this.currentCycleSeats(r).filter((seat) => seat.side === r.winnerSide && seat.userId).length;
        return r.entryCoins * heldEntries(r) - teamPrize(r.prizeCoins, r.entryCoins, heldEntries(r), winners);
      };
      const isWinningRoom = (r: RoomLike) =>
        r.status === 'FINISHED' && (r.winnerSide === 'A' || r.winnerSide === 'B' || (!r.winnerSide && !!r.winnerId));
      const joinableStarts = rooms
        .filter((r) => ['OPEN', 'WAITING', 'MATCHED'].includes(r.status) && r.startsAt != null)
        .map((r) => r.startsAt!.getTime())
        .sort((a, b) => a - b);

      const adminRooms: AdminPaidDuelRoomDto[] = rooms.map((r) => {
        const rPlayers = teamSizeToPlayers(r.teamSize ?? playersPerSide);
        const seats = this.buildRoomSeats(r, users);
        const scores = r.duelId ? duelScores.get(r.duelId) : undefined;
        const teams = rPlayers > 1 ? roomTeams(r.id, o.teamRules) : undefined;
        const sideANames = seats.filter((s) => s.side === 'A' && s.displayName).map((s) => s.isBot ? `${s.displayName} (Bot)` : s.displayName!);
        const sideBNames = seats.filter((s) => s.side === 'B' && s.displayName).map((s) => (s.isBot ? `${s.displayName} (Bot)` : s.displayName!));
        const winnerLabel =
          r.winnerSide === 'DRAW'
            ? 'Draw (Refunded)'
            : r.winnerSide === 'A' || r.winnerSide === 'B'
              ? (r.winnerSide === 'A' ? sideANames.join(', ') : sideBNames.join(', ')) || (r.winnerId ? users.get(r.winnerId)?.displayName ?? '—' : null)
              : r.winnerId
                ? (users.get(r.winnerId)?.displayName ?? (r.botPersona && r.winnerId === r.botPersona.id ? `${r.botPersona.name} (Bot)` : '—'))
                : null;
        return {
          id: r.id,
          seq: r.seq,
          title: (r as unknown as { title?: string | null }).title ?? null,
          status: r.status,
          teamSize: playersToTeamSize(rPlayers),
          playersPerSide: rPlayers,
          teams,
          playerA: sideANames.length ? sideANames.join(', ') : null,
          playerB: sideBNames.length ? sideBNames.join(', ') : null,
          winner: winnerLabel,
          winnerSide: (r.winnerSide as 'A' | 'B' | 'DRAW' | null) ?? null,
          cancelReason: r.cancelReason ?? null,
          startsAt: r.startsAt?.toISOString() ?? null,
          waitingUntil: r.waitingUntil?.toISOString() ?? null,
          readyBy: r.readyBy?.toISOString() ?? null,
          duelId: r.duelId ?? null,
          scoreA: scores?.scoreA ?? null,
          scoreB: scores?.scoreB ?? null,
          seats,
          isBot: seats.some((seat) => seat.isBot),
        };
      });

      return {
        id: o.id,
        categoryId: o.categoryId ?? null,
        titleEn: o.titleEn,
        titleHi: o.titleHi,
        teamSize: playersToTeamSize(playersPerSide),
        playersPerSide,
        entryCoins: o.entryCoins,
        prizeCoins: o.prizeCoins,
        prizePerWinnerCoins: Math.floor(o.prizeCoins / playersPerSide),
        feeCoins: o.entryCoins * playersPerSide * 2 - o.prizeCoins,
        questionCount: o.questionCount,
        secondsPerQuestion: o.secondsPerQuestion,
        startsAt: o.startsAt?.toISOString() ?? null,
        nextStartsAt: joinableStarts.length ? new Date(joinableStarts[0]).toISOString() : o.startsAt?.toISOString() ?? null,
        roomIntervalMinutes: o.roomIntervalMinutes ?? 0,
        registrationCutoffMinutes: o.registrationCutoffMinutes ?? 0,
        teamRules: teamRules(o.teamRules),
        autoReplenish: Boolean((o as DuelOffer & { autoReplenish?: boolean }).autoReplenish),
        autoCadenceMinutes: (o as DuelOffer & { autoCadenceMinutes?: number }).autoCadenceMinutes ?? 30,
        autoRoomCount: (o as DuelOffer & { autoRoomCount?: number }).autoRoomCount ?? 4,
        rulesEn: o.rulesEn ?? null,
        rulesHi: o.rulesHi ?? null,
        bannerColor: o.bannerColor ?? null,
        examName: o.examId ? exams.get(o.examId) ?? null : null,
        subjectId: o.subjectId ?? null,
        subjectName: o.subjectId ? subjects.get(o.subjectId) ?? null : null,
        chapterId: o.chapterId ?? null,
        topicId: o.topicId ?? null,
        topicName: o.topicId ? topics.get(o.topicId) ?? null : null,
        subtopicId: o.subtopicId ?? null,
        difficulty: o.difficulty ?? null,
        language: o.language ?? null,
        format: o.format ?? null,
        openRooms: n('OPEN'),
        waitingRooms: n('WAITING'),
        playingRooms: n('MATCHED') + n('ACTIVE'),
        finishedRooms: n('FINISHED'),
        cancelledRooms: n('CANCELLED'),
        status: o.status,
        examId: o.examId,
        eligibility: (o.eligibility ?? {}) as Eligibility,
        createdAt: o.createdAt.toISOString(),
        escrowCoins: rooms.filter((r) => (IN_PLAY as readonly string[]).includes(r.status)).reduce((s, r) => s + heldEntries(r) * r.entryCoins, 0),
        feesCoins: rooms.filter(isWinningRoom).reduce((sum, room) => sum + roomFee(room), 0),
        rooms: adminRooms,
      };
    });
  }
}

class SeatTaken extends Error {}
