import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, type DuelOffer, type DuelRoom } from '@prisma/client';
import type { AdminPaidDuelOfferDto, Eligibility, PaidDuelJoinResultDto, PaidDuelOfferDto, PaidDuelOfferInput, PaidDuelOfferUpdate } from '@testwise/shared';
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

export const PAID_ROOM_CANCELLED_CHANNEL = 'paid:room_cancelled';

type Tx = Prisma.TransactionClient;
const IN_PLAY = ['WAITING', 'MATCHED', 'ACTIVE'] as const;

export type PaidRoomCancelledListener = (
  userId: string,
  payload: { duelId: string | null; roomId: string; message: string },
) => void;

/**
 * Admin-created 1v1 coin duels. The server is the only authority on money and results:
 *  - the app names a room; entry, prize and eligibility all come from the database;
 *  - the entry is moved into escrow in the same transaction that claims the seat (no seat without coins, no coins without a seat);
 *  - settlement runs once, from the server's own duel result, and every step is idempotent in the coin ledger;
 *  - a no-show, an abandoned duel, a cancelled room or a draw refunds the escrowed entries.
 */
@Injectable()
export class PaidDuelsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('PaidDuels');
  private readonly roomCancelledListeners: PaidRoomCancelledListener[] = [];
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
        const evt = raw as { userId?: string; payload?: { duelId: string | null; roomId: string; message: string } } | null;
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

  private notifyRoomCancelled(userId: string, payload: { duelId: string | null; roomId: string; message: string }) {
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

  policy() {
    return this.config.get('duels.paid');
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

  async offers(userId: string): Promise<PaidDuelOfferDto[]> {
    const p = await this.policy();
    if (!p.enabled) return [];
    const globalPolicy = this.competePolicy ? await this.competePolicy.evaluateUser(userId).catch(() => null) : null;
    const offers = await this.prisma.duelOffer.findMany({ where: { status: 'LIVE' }, orderBy: { createdAt: 'desc' }, include: { rooms: { select: { id: true, status: true, playerAId: true, playerBId: true, duelId: true, waitingUntil: true } } } });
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
          this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
          offers.some((o) => ((o.eligibility ?? {}) as Partial<Eligibility>).examIds?.length)
            ? this.prisma.userExam.findMany({ where: { userId }, select: { examId: true } })
            : Promise.resolve([]),
        ])
      : [null, []];
    const userExamIds = userExams.map((e) => e.examId);
    const policyBlock = globalPolicy && !globalPolicy.stakeDuelAllowed
      ? { en: globalPolicy.stakeDuelReasonEn ?? 'Stake Duel is restricted in your region or age bracket.', hi: globalPolicy.stakeDuelReasonHi ?? 'स्टेक ड्यूल प्रतिबंधित है।' }
      : null;
    const out: PaidDuelOfferDto[] = [];
    for (const o of offers) {
      const count = (s: string) => o.rooms.filter((r) => r.status === s).length;
      const mine = o.rooms.find((r) => (r.playerAId === userId || r.playerBId === userId) && (IN_PLAY as readonly string[]).includes(r.status));
      const el = (o.eligibility ?? {}) as Partial<Eligibility>;
      const offerReason = user ? audienceReason(el, user, userExamIds, 'duel') : null;
      const reason = policyBlock ?? offerReason;
      out.push({
        id: o.id, titleEn: o.titleEn, titleHi: o.titleHi, entryCoins: o.entryCoins, prizeCoins: o.prizeCoins, feeCoins: o.entryCoins * 2 - o.prizeCoins,
        questionCount: o.questionCount, secondsPerQuestion: o.secondsPerQuestion, examName: o.examId ? exams.get(o.examId) ?? null : null,
        subjectId: o.subjectId ?? null,
        subjectName: o.subjectId ? subjects.get(o.subjectId) ?? null : null,
        chapterId: o.chapterId ?? null,
        topicId: o.topicId ?? null,
        topicName: o.topicId ? topics.get(o.topicId) ?? null : null,
        subtopicId: o.subtopicId ?? null,
        difficulty: o.difficulty ?? null,
        language: o.language ?? null,
        format: o.format ?? null,
        openRooms: count('OPEN'), waitingRooms: count('WAITING'), playingRooms: count('MATCHED') + count('ACTIVE'), finishedRooms: count('FINISHED'),
        eligible: !reason, ineligibleReasonEn: reason?.en ?? null, ineligibleReasonHi: reason?.hi ?? null,
        myRoom: mine ? { id: mine.id, status: mine.status as 'WAITING' | 'MATCHED' | 'ACTIVE', duelId: mine.duelId, waitingUntil: mine.waitingUntil?.toISOString() ?? null } : null,
      });
    }
    return out;
  }

  /**
   * Take a seat in the best room of an offer: a room with one player waiting first (so the duel starts at once),
   * otherwise an empty one. The seat and the escrowed entry are one transaction.
   */
  async join(userId: string, offerId: string): Promise<PaidDuelJoinResultDto> {
    const p = await this.requireOn();
    if (this.competePolicy) await this.competePolicy.assertStakeDuelAllowed(userId);
    const [user, age, offer] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.config.get('policy.age'),
      this.prisma.duelOffer.findUnique({ where: { id: offerId } }),
    ]);
    if (!offer || offer.status !== 'LIVE') throw new NotFoundException('This duel is not open');
    if (user.status !== 'ACTIVE') throw new ForbiddenException('Your account cannot join duels');
    const minor = isMinor(user, age.adultAge);
    // Real-money coins can never fund a minor's entry, whatever the admin setting says.
    const source = minor || !user.dateOfBirth ? 'EARNED_ONLY' : p.entrySource;
    if (minor && (!p.minorsAllowed || (age.minorRequiresGuardianConsent && !user.guardianConsent))) throw new ForbiddenException('Coin duels need a parent or guardian’s consent for under-18 students');
    const reason = await this.eligibility(offer, userId);
    if (reason) throw new ForbiddenException(reason.en);

    const active = await this.prisma.duelRoom.count({ where: { status: { in: [...IN_PLAY] }, OR: [{ playerAId: userId }, { playerBId: userId }] } });
    if (active >= p.maxActiveRoomsPerUser) throw new ConflictException('Finish your current coin duel first');
    const today = await this.wallet.duelEntriesToday(userId, istDayStart());
    if (today.count >= p.maxEntriesPerDay || today.coins + offer.entryCoins > p.maxEntryCoinsPerDay) throw new ForbiddenException('You have reached today’s coin duel limit. Come back tomorrow.');

    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await this.prisma.$transaction(async (tx) => this.takeSeat(tx, offer, userId, source, p.waitMinutes, p.readySeconds));
        wakeBackgroundJob('paid-duels-sweep', this.redis);
        wakeBackgroundJob('duels-matchmake', this.redis);
        return res;
      } catch (e) {
        // Two students racing for the same seat: one loses the conditional update and tries the next room.
        if (e instanceof SeatTaken) continue;
        throw e;
      }
    }
    throw new ConflictException('All rooms are busy right now. Try again in a moment.');
  }

  private async takeSeat(tx: Tx, offer: DuelOffer, userId: string, source: 'EARNED_ONLY' | 'EARNED_FIRST' | 'ANY', waitMinutes: number, readySeconds: number): Promise<PaidDuelJoinResultDto> {
    const now = new Date();
    const waiting = await tx.duelRoom.findFirst({ where: { offerId: offer.id, status: 'WAITING', playerAId: { not: userId }, playerBId: null, botPersonaId: null, waitingUntil: { gt: now } }, orderBy: { updatedAt: 'asc' } });
    if (waiting) {
      const claimed = await tx.duelRoom.updateMany({
        where: { id: waiting.id, status: 'WAITING', playerBId: null, botPersonaId: null, playerAId: { not: userId } },
        data: { playerBId: userId, status: 'MATCHED', matchedAt: now, readyBy: new Date(now.getTime() + readySeconds * 1000), waitingUntil: null },
      });
      if (!claimed.count) throw new SeatTaken();
      const hold = await this.wallet.holdDuelEntry(tx, userId, waiting.id, waiting.cycle, waiting.entryCoins, source);
      const duel = await tx.duel.create({
        data: {
          mode: 'PAID',
          format: offer.format ?? 'QUICK_BATTLE',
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
      return { roomId: waiting.id, status: 'MATCHED', duelId: duel.id, waitingUntil: null, balanceAfter: hold.balance };
    }
    const open = await tx.duelRoom.findFirst({ where: { offerId: offer.id, status: 'OPEN' }, orderBy: { seq: 'asc' } });
    // A waiting room whose timer lapsed is reopened by the sweeper; treat it as open here too.
    const target = open ?? (await tx.duelRoom.findFirst({ where: { offerId: offer.id, status: 'WAITING', waitingUntil: { lte: now } }, orderBy: { seq: 'asc' } }));
    if (!target) throw new ConflictException('No free rooms in this duel. Try another one or come back soon.');
    const waitingUntil = new Date(now.getTime() + waitMinutes * 60_000);
    const claimed = await tx.duelRoom.updateMany({
      where: { id: target.id, status: target.status, playerAId: target.playerAId, cycle: target.cycle },
      data: { status: 'WAITING', playerAId: userId, playerBId: null, waitingUntil, cycle: { increment: 1 } },
    });
    if (!claimed.count) throw new SeatTaken();
    if (target.status === 'WAITING' && target.playerAId) {
      await this.wallet.refundDuelEntry(tx, target.playerAId, target.id, target.cycle, 'No opponent joined in time');
    }
    const hold = await this.wallet.holdDuelEntry(tx, userId, target.id, target.cycle + 1, target.entryCoins, source);
    return { roomId: target.id, status: 'WAITING', duelId: null, waitingUntil: waitingUntil.toISOString(), balanceAfter: hold.balance };
  }

  /** Leave a room where nobody has joined you yet: the entry comes back and the room reopens. */
  async leave(userId: string, roomId: string) {
    const done = await this.prisma.$transaction(async (tx) => {
      const room = await tx.duelRoom.findUnique({ where: { id: roomId } });
      const r = await tx.duelRoom.updateMany({ where: { id: roomId, status: 'WAITING', playerAId: userId, playerBId: null }, data: { status: 'OPEN', playerAId: null, waitingUntil: null } });
      if (!r.count || !room) return false;
      await this.wallet.refundDuelEntry(tx, userId, roomId, room.cycle, 'Left the duel before it started');
      return true;
    });
    if (!done) throw new ConflictException('You can only leave while waiting for an opponent');
    wakeBackgroundJob('paid-duels-sweep', this.redis);
    wakeBackgroundJob('duels-matchmake', this.redis);
    return { ok: true };
  }

  // ------------------------------------------------------------- Engine hooks

  /** The engine has started the duel. */
  markActive(roomId: string) {
    return this.prisma.duelRoom.updateMany({ where: { id: roomId, status: 'MATCHED' }, data: { status: 'ACTIVE', readyBy: null } });
  }

  roomForDuel(duelId: string) {
    return this.prisma.duelRoom.findUnique({ where: { duelId } });
  }

  /** Rooms matched but not started yet, for the engine to start once both players are online. */
  /** A matched room this student is in, so a late-connecting app still learns its duel is ready. */
  matchedRoomFor(userId: string) {
    return this.prisma.duelRoom.findFirst({ where: { status: 'MATCHED', duelId: { not: null }, OR: [{ playerAId: userId }, { playerBId: userId }] } });
  }

  waitingRoomFor(userId: string) {
    return this.prisma.duelRoom.findFirst({ where: { status: 'WAITING', playerAId: userId, playerBId: null }, select: { id: true } });
  }

  matchedRooms() {
    return this.prisma.duelRoom.findMany({ where: { status: 'MATCHED', duelId: { not: null } }, take: 200 });
  }

  /**
   * Pay out from the duel's server-side result. Runs once per room (conditional update), so a retry or a second
   * instance cannot pay twice. A draw refunds both entries.
   */
  async settle(duelId: string, winner: 'A' | 'B' | 'DRAW') {
    const room = await this.prisma.duelRoom.findUnique({ where: { duelId } });
    if (!room || !room.playerAId) return null;
    const isBot = !room.playerBId && !!room.botPersonaId;
    if (!room.playerBId && !isBot) return null;

    const winnerId = isBot
      ? (winner === 'A' ? room.playerAId : winner === 'B' ? room.botPersonaId : null)
      : (winner === 'A' ? room.playerAId : winner === 'B' ? room.playerBId : null);

    const coinValuePaise = await this.coinValuePaise();
    const claimed = await this.prisma.$transaction(async (tx) => {
      const c = await tx.duelRoom.updateMany({
        where: { id: room.id, status: { in: ['MATCHED', 'ACTIVE'] } },
        data: { status: 'FINISHED', winnerId, settledAt: new Date() },
      });
      if (!c.count) return false;

      if (isBot) {
        if (winner === 'A') {
          // Human player A won
          await this.wallet.payDuelPrize(tx, room.playerAId!, room.id, room.cycle, room.prizeCoins, room.entryCoins, [room.playerAId!]);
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
          // Bot won: release both human & bot escrow cleanly so DUEL_ESCROW never stays stranded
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
          // Draw: refund human and bot
          await this.wallet.refundDuelEntry(tx, room.playerAId!, room.id, room.cycle, 'Draw: duel entry refunded');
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
      } else {
        // Human vs Human
        if (winnerId) await this.wallet.payDuelPrize(tx, winnerId, room.id, room.cycle, room.prizeCoins, room.entryCoins, [room.playerAId!, room.playerBId!]);
        else {
          await this.wallet.refundDuelEntry(tx, room.playerAId!, room.id, room.cycle, 'Draw: duel entry refunded');
          await this.wallet.refundDuelEntry(tx, room.playerBId!, room.id, room.cycle, 'Draw: duel entry refunded');
        }
      }
      return true;
    });

    if (claimed && winner === 'A') {
      await this.notifications.event('COINS_CREDITED', room.playerAId, { coins: room.prizeCoins, reason: { en: 'You won a coin duel!', hi: 'आपने कॉइन मुकाबला जीता!' } }, { link: '/wallet' }).catch(() => undefined);
    } else if (claimed && !isBot && winner === 'B' && room.playerBId) {
      await this.notifications.event('COINS_CREDITED', room.playerBId, { coins: room.prizeCoins, reason: { en: 'You won a coin duel!', hi: 'आपने कॉइन मुकाबला जीता!' } }, { link: '/wallet' }).catch(() => undefined);
    }
    return claimed ? { winnerId, prize: (winner === 'A' || (!isBot && winner === 'B')) ? room.prizeCoins : 0 } : null;
  }

  /** Cancel a room that cannot be played and return every escrowed entry. */
  async cancelRoom(roomId: string, reason: string, actor?: AuditActor) {
    const room = await this.prisma.duelRoom.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('Room not found');
    const coinValuePaise = await this.coinValuePaise();
    const cancelledRoom = await this.prisma.$transaction(async (tx) => {
      const fresh = await tx.duelRoom.findUnique({ where: { id: roomId } });
      if (!fresh) return null;
      const c = await tx.duelRoom.updateMany({ where: { id: roomId, status: { in: ['OPEN', 'WAITING', 'MATCHED', 'ACTIVE'] } }, data: { status: 'CANCELLED', settledAt: new Date(), waitingUntil: null, readyBy: null } });
      if (!c.count) return null;
      for (const uid of [fresh.playerAId, fresh.playerBId]) if (uid) await this.wallet.refundDuelEntry(tx, uid, roomId, fresh.cycle, `Duel cancelled: ${reason}`);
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
      if (fresh.duelId) await tx.duel.updateMany({ where: { id: fresh.duelId, status: { in: ['WAITING', 'ACTIVE'] } }, data: { status: 'CANCELLED', finishedAt: new Date() } });
      return fresh;
    });
    if (cancelledRoom && actor) await this.audit.log(actor, { action: 'paidduel.room_cancel', entityType: 'DuelRoom', entityId: roomId, meta: { reason } });
    if (cancelledRoom) {
      wakeBackgroundJob('duels-matchmake', this.redis);
      const message = `Duel cancelled: ${reason}`;
      for (const uid of [cancelledRoom.playerAId, cancelledRoom.playerBId]) {
        if (!uid) continue;
        await this.notifications?.event?.('COINS_CREDITED', uid, { coins: cancelledRoom.entryCoins, reason: { en: 'Your duel entry was refunded.', hi: 'आपकी मुकाबला एंट्री वापस कर दी गई।' } }, { link: '/wallet' })?.catch(() => undefined);
        this.notifyRoomCancelled(uid, { duelId: cancelledRoom.duelId ?? null, roomId, message });
      }
    }
    return { ok: !!cancelledRoom };
  }

  /** Refund timeouts: a lone player who waited too long, a matched pair where someone never showed, an abandoned duel. */
  async sweep(): Promise<ScheduleHint & { reopened: number; noShow: number }> {
    const now = new Date();
    // One indexed in-play query replaces 3 separate room scans plus historical duel N+1 queries.
    const inPlayRooms = await this.prisma.duelRoom.findMany({
      where: { status: { in: [...IN_PLAY] } },
      take: 200,
    });
    const lapsed = inPlayRooms.filter((r) => r.status === 'WAITING' && r.waitingUntil && r.waitingUntil < now);
    const handledRoomIds = new Set<string>();
    for (const r of lapsed) {
      try {
        const reopened = await this.prisma.$transaction(async (tx) => {
          const c = await tx.duelRoom.updateMany({ where: { id: r.id, cycle: r.cycle, status: 'WAITING', playerBId: null, botPersonaId: null }, data: { status: 'OPEN', playerAId: null, waitingUntil: null } });
          if (!c.count) return false;
          if (r.playerAId) await this.wallet.refundDuelEntry(tx, r.playerAId, r.id, r.cycle, 'No opponent joined in time');
          return true;
        });
        if (reopened) {
          handledRoomIds.add(r.id);
          if (r.playerAId) {
            await this.notifications?.event?.('COINS_CREDITED', r.playerAId, { coins: r.entryCoins, reason: { en: 'No opponent joined in time. Your duel entry was refunded.', hi: 'समय पर प्रतिद्वंद्वी नहीं मिला। आपकी मुकाबला एंट्री वापस कर दी गई।' } }, { link: '/wallet' })?.catch(() => undefined);
            this.notifyRoomCancelled(r.playerAId, { duelId: r.duelId ?? null, roomId: r.id, message: 'No opponent joined in time' });
          }
        }
      } catch (e) {
        this.logger.error(e);
      }
    }
    const noShow = inPlayRooms.filter((r) => r.status === 'MATCHED' && r.readyBy && r.readyBy < now);
    for (const r of noShow) {
      handledRoomIds.add(r.id);
      await this.cancelRoom(r.id, 'a player did not come online in time').catch((e) => this.logger.error(e));
    }
    const remainingRooms = inPlayRooms.filter((r) => !handledRoomIds.has(r.id));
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
      const deadline = r.status === 'WAITING' ? r.waitingUntil?.getTime() : r.status === 'MATCHED' ? r.readyBy?.getTime() : undefined;
      if (deadline && deadline < nextDueAt) nextDueAt = deadline;
    }
    const hasInPlay = remainingRooms.length > 0;
    const nextDelayMs = Number.isFinite(nextDueAt)
      ? Math.max(5_000, Math.min(1_800_000, nextDueAt - Date.now()))
      : hasInPlay
        ? 15_000
        : undefined;
    return {
      reopened: lapsed.length,
      noShow: noShow.length,
      active: lapsed.length > 0 || noShow.length > 0 || hasInPlay,
      ...(nextDelayMs !== undefined ? { nextDelayMs } : {}),
    };
  }

  // ------------------------------------------------------------- Admin

  async createOffer(input: PaidDuelOfferInput, actor: AuditActor) {
    const { rooms, eligibility, format, ...rest } = input;
    const offer = await this.prisma.$transaction(async (tx) => {
      const o = await tx.duelOffer.create({
        data: {
          ...rest,
          titleHi: rest.titleHi || null,
          examId: rest.examId || null,
          subjectId: rest.subjectId || null,
          chapterId: rest.chapterId || null,
          topicId: rest.topicId || null,
          subtopicId: rest.subtopicId || null,
          difficulty: rest.difficulty || null,
          language: rest.language && rest.language !== 'BILINGUAL' ? rest.language : rest.language === 'BILINGUAL' ? 'HI' : null,
          format: (format as Prisma.DuelOfferCreateInput['format']) || 'QUICK_BATTLE',
          eligibility: eligibility as Prisma.InputJsonValue,
          createdById: actor.id ?? null,
        },
      });
      await tx.duelRoom.createMany({ data: Array.from({ length: rooms }, (_, i) => ({ offerId: o.id, seq: i + 1, entryCoins: o.entryCoins, prizeCoins: o.prizeCoins })) });
      return o;
    });
    await this.audit.log(actor, { action: 'paidduel.offer_create', entityType: 'DuelOffer', entityId: offer.id, after: { ...input } });
    return offer;
  }

  async updateOffer(id: string, patch: PaidDuelOfferUpdate, actor: AuditActor) {
    const offer = await this.prisma.duelOffer.findUnique({ where: { id } });
    if (!offer) throw new NotFoundException('Offer not found');
    const { addRooms, eligibility, format, language, ...rest } = patch;
    if (addRooms) {
      if (offer.status === 'CLOSED') throw new ConflictException('This offer is closed');
      const last = await this.prisma.duelRoom.aggregate({ where: { offerId: id }, _max: { seq: true } });
      const from = (last._max.seq ?? 0) + 1;
      await this.prisma.duelRoom.createMany({ data: Array.from({ length: addRooms }, (_, i) => ({ offerId: id, seq: from + i, entryCoins: offer.entryCoins, prizeCoins: offer.prizeCoins })) });
    }
    const updated = await this.prisma.duelOffer.update({
      where: { id },
      data: {
        ...rest,
        ...(language !== undefined && { language: language && language !== 'BILINGUAL' ? language : language === 'BILINGUAL' ? 'HI' : null }),
        ...(format !== undefined && { format: (format as Prisma.DuelOfferUpdateInput['format']) || 'QUICK_BATTLE' }),
        ...(eligibility && { eligibility: eligibility as Prisma.InputJsonValue }),
      },
    });
    if (patch.status === 'CLOSED') {
      // Closing returns every entry that is still waiting; duels already in play finish normally.
      const rooms = await this.prisma.duelRoom.findMany({ where: { offerId: id, status: { in: ['OPEN', 'WAITING'] } }, select: { id: true } });
      for (const r of rooms) await this.cancelRoom(r.id, 'this duel was closed').catch((e) => this.logger.error(e));
    }
    await this.audit.log(actor, { action: 'paidduel.offer_update', entityType: 'DuelOffer', entityId: id, before: { status: offer.status }, after: patch });
    return updated;
  }

  async adminOffers(): Promise<AdminPaidDuelOfferDto[]> {
    const offers = await this.prisma.duelOffer.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        rooms: {
          orderBy: { seq: 'asc' },
          include: { botPersona: { select: { id: true, name: true } } },
        },
      },
    });
    const userIds = [...new Set(offers.flatMap((o) => o.rooms.flatMap((r) => [r.playerAId, r.playerBId, r.winnerId])).filter(Boolean) as string[])];
    const [usersList, examsList, subjectsList, topicsList] = await Promise.all([
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } }) : Promise.resolve([]),
      this.prisma.exam.findMany({ where: { id: { in: offers.map((o) => o.examId).filter(Boolean) as string[] } }, select: { id: true, nameEn: true, nameHi: true } }),
      this.prisma.subject.findMany({ where: { id: { in: offers.map((o) => o.subjectId).filter(Boolean) as string[] } }, select: { id: true, nameEn: true, nameHi: true } }),
      this.prisma.topic.findMany({ where: { id: { in: offers.map((o) => o.topicId).filter(Boolean) as string[] } }, select: { id: true, nameEn: true, nameHi: true } }),
    ]);
    const users = new Map(usersList.map((u) => [u.id, u.displayName]));
    const exams = new Map(examsList.map((e) => [e.id, { en: e.nameEn, hi: e.nameHi ?? e.nameEn }]));
    const subjects = new Map(subjectsList.map((s) => [s.id, { en: s.nameEn, hi: s.nameHi }]));
    const topics = new Map(topicsList.map((t) => [t.id, { en: t.nameEn, hi: t.nameHi }]));
    return offers.map((o) => {
      const n = (s: string) => o.rooms.filter((r) => r.status === s).length;
      const heldEntries = (r: (typeof o.rooms)[number]) => (r.playerAId ? 1 : 0) + (r.playerBId ? 1 : 0) + (r.botPersonaId ? 1 : 0);
      return {
        id: o.id, titleEn: o.titleEn, titleHi: o.titleHi, entryCoins: o.entryCoins, prizeCoins: o.prizeCoins, feeCoins: o.entryCoins * 2 - o.prizeCoins,
        questionCount: o.questionCount, secondsPerQuestion: o.secondsPerQuestion, examName: o.examId ? exams.get(o.examId) ?? null : null,
        subjectId: o.subjectId ?? null,
        subjectName: o.subjectId ? subjects.get(o.subjectId) ?? null : null,
        chapterId: o.chapterId ?? null,
        topicId: o.topicId ?? null,
        topicName: o.topicId ? topics.get(o.topicId) ?? null : null,
        subtopicId: o.subtopicId ?? null,
        difficulty: o.difficulty ?? null,
        language: o.language ?? null,
        format: o.format ?? null,
        openRooms: n('OPEN'), waitingRooms: n('WAITING'), playingRooms: n('MATCHED') + n('ACTIVE'), finishedRooms: n('FINISHED'), cancelledRooms: n('CANCELLED'),
        status: o.status, examId: o.examId, eligibility: (o.eligibility ?? {}) as Eligibility, createdAt: o.createdAt.toISOString(),
        escrowCoins: o.rooms.filter((r) => (IN_PLAY as readonly string[]).includes(r.status)).reduce((s, r) => s + heldEntries(r) * r.entryCoins, 0),
        feesCoins: o.rooms.filter((r) => r.status === 'FINISHED' && r.winnerId).reduce((s, r) => s + r.entryCoins * 2 - r.prizeCoins, 0),
        rooms: o.rooms.map((r) => ({
          id: r.id, seq: r.seq, status: r.status,
          playerA: r.playerAId ? users.get(r.playerAId) ?? '—' : null,
          playerB: r.playerBId ? users.get(r.playerBId) ?? '—' : r.botPersona ? `${r.botPersona.name} (Bot)` : null,
          winner: r.winnerId ? (users.get(r.winnerId) ?? (r.botPersona && r.winnerId === r.botPersona.id ? `${r.botPersona.name} (Bot)` : '—')) : null,
          waitingUntil: r.waitingUntil?.toISOString() ?? null,
        })),
      };
    });
  }
}

class SeatTaken extends Error {}
