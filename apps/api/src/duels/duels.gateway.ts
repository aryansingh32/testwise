import { Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Duel } from '@prisma/client';
import type { DuelFinishedDto, DuelPlayerDto, DuelQuestionDto, DuelQuestionResultDto } from '@testwise/shared';
import { randomUUID } from 'crypto';
import type { Server, Socket } from 'socket.io';
import { AppConfigService } from '../app-config/app-config.service';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { TokensService } from '../common/tokens.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Account, LedgerService } from '../payments/ledger.service';
import { answerPoints, botAnswer, pseudoId, seededRandom, tierFor } from './duel-logic';
import { DuelsService, type DuelQuestion } from './duels.service';
import { PaidDuelsService } from './paid-duels.service';

type Side = 'A' | 'B';
interface Player {
  userId: string | null; // null = bot
  pid: string; // opaque id shown to the other player
  name: string;
  rating: number;
  color: string;
}
interface Answer {
  label: string | null;
  timeMs: number;
  points: number;
  correct: boolean;
}
interface LiveDuel {
  duel: Duel;
  questions: DuelQuestion[];
  players: Record<Side, Player>;
  index: number;
  qStartedAt: number;
  answers: Map<number, Partial<Record<Side, Answer>>>;
  scores: Record<Side, number>;
  timers: NodeJS.Timeout[];
  resolving: boolean;
  finishing: boolean;
  pendingRecords: Set<Promise<void>>;
  targetOutcome?: 'HUMAN_WIN' | 'BOT_WIN' | 'NATURAL';
}
interface QueueEntry {
  userId: string;
  examId: string | null;
  rating: number;
  joinedAt: number;
}

const COLORS = ['#F97316', '#EC4899', '#8B5CF6', '#FACC15', '#22D3EE', '#10B981'];
const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');

@WebSocketGateway({ namespace: '/duels', cors: { origin: true } })
export class DuelsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger('Duels');
  private readonly queue = new Map<string, QueueEntry>();
  private readonly live = new Map<string, LiveDuel>();
  private readonly userDuel = new Map<string, string>();
  private readonly online = new Map<string, number>();
  private readonly rematch = new Map<string, { players: Record<Side, Player>; mode: Duel['mode']; examId: string | null; requested: Set<Side>; until: number; botPersonaId: string | null; botRating: number | null }>();
  private readonly hostWaiting = new Set<string>();
  private readonly paidAnnounced = new Set<string>();
  private readonly finishingDuels = new Set<string>();
  private readonly localStreaks = new Map<string, { count: number; until: number }>();
  private matching = false;
  private ticker?: NodeJS.Timeout;
  private sweeper?: NodeJS.Timeout;
  private unsubRoomCancelled?: () => void;

  constructor(
    private readonly duels: DuelsService,
    private readonly tokens: TokensService,
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly notifications: NotificationsService,
    private readonly paid: PaidDuelsService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly ledger?: LedgerService,
  ) {}

  private paidBotStreakKey(userId: string) {
    return `duel:paid-bot-streak:${userId}`;
  }

  private paidBotLossStreakKey(userId: string) {
    return `duel:paid-bot-loss-streak:${userId}`;
  }

  private async getStreakCounter(key: string): Promise<number> {
    if (this.redis) return this.redis.counter(key);
    const hit = this.localStreaks.get(key);
    return hit && hit.until > Date.now() ? hit.count : 0;
  }

  private async incrStreakCounter(key: string, windowSeconds = 21_600): Promise<number> {
    if (this.redis) return this.redis.incr(key, windowSeconds);
    const hit = this.localStreaks.get(key);
    const live = hit && hit.until > Date.now();
    const count = live ? hit.count + 1 : 1;
    this.localStreaks.set(key, { count, until: live ? hit.until : Date.now() + windowSeconds * 1000 });
    return count;
  }

  private async resetStreakCounter(key: string): Promise<void> {
    this.localStreaks.delete(key);
    if (this.redis) await this.redis.resetCounter(key);
  }

  async onModuleInit() {
    const role = process.env.DUELS_ENGINE_ENABLED;
    if (process.env.NODE_ENV === 'production' && role !== 'true' && role !== 'false') {
      throw new Error('Set DUELS_ENGINE_ENABLED=true on the dedicated duel engine and false on every horizontally scaled API replica');
    }
    if (role === 'false') return;
    // Live duel state is held by the instance that started it. Duels left ACTIVE long after
    // they could have finished belong to a crashed instance: mark them abandoned. Recent ones
    // may be running on another instance, so they are left alone.
    const sweep = () =>
      this.prisma.duel.updateMany({ where: { status: 'ACTIVE', startedAt: { lt: new Date(Date.now() - 15 * 60_000) } }, data: { status: 'ABANDONED', finishedAt: new Date() } }).catch(() => undefined);
    await sweep();
    this.unsubRoomCancelled?.();
    this.unsubRoomCancelled = this.paid.onRoomCancelled((userId, payload) => {
      if (payload.duelId && this.userDuel.get(userId) === payload.duelId) {
        this.userDuel.delete(userId);
      }
      this.paidAnnounced.delete(payload.roomId);
      if (this.online.has(userId)) {
        this.emit(userId, 'paid:cancelled', payload);
      }
    });
    if (process.env.NODE_ENV !== 'test') this.sweeper = setInterval(() => void sweep(), 5 * 60_000);
    if (process.env.NODE_ENV !== 'test') this.ticker = setInterval(() => void this.matchmake(), 1000);
  }

  onModuleDestroy() {
    this.unsubRoomCancelled?.();
    if (this.ticker) clearInterval(this.ticker);
    if (this.sweeper) clearInterval(this.sweeper);
    for (const l of this.live.values()) l.timers.forEach(clearTimeout);
  }

  // ------------------------------------------------------------- Connections

  /** Authenticate in middleware so no message is handled before the user is known. */
  afterInit(server: Server) {
    server.use((socket, next) => {
      if (process.env.DUELS_ENGINE_ENABLED === 'false') {
        next(new Error('Duel sockets are served by the dedicated duel engine'));
        return;
      }
      void (async () => {
        try {
          const token = (socket.handshake.auth?.token as string) ?? '';
          const payload = await this.tokens.verifyAccess('USER', token);
          const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, status: true } });
          if (!user || user.status !== 'ACTIVE') throw new Error('inactive');
          socket.data.userId = user.id;
          next();
        } catch {
          next(new Error('Unauthorized'));
        }
      })();
    });
  }

  async handleConnection(socket: Socket) {
    const userId = socket.data.userId as string | undefined;
    if (!userId) return socket.disconnect(true);
    await socket.join(`user:${userId}`);
    this.online.set(userId, (this.online.get(userId) ?? 0) + 1);
    const duelId = this.userDuel.get(userId);
    if (duelId) void this.sendState(userId, duelId);
    const paidRoom = await this.paid.matchedRoomFor(userId);
    if (paidRoom) this.emit(userId, 'paid:matched', { roomId: paidRoom.id, duelId: paidRoom.duelId });
  }

  handleDisconnect(socket: Socket) {
    const userId = socket.data.userId as string | undefined;
    if (!userId) return;
    const n = (this.online.get(userId) ?? 1) - 1;
    if (n <= 0) {
      this.online.delete(userId);
      this.queue.delete(userId);
      this.hostWaiting.delete(userId);
    } else this.online.set(userId, n);
  }

  private emit(userId: string | null, event: string, data: unknown) {
    if (userId) this.server.to(`user:${userId}`).emit(event, data);
  }

  // ------------------------------------------------------------- Matchmaking

  @SubscribeMessage('queue:join')
  async joinQueue(@ConnectedSocket() socket: Socket, @MessageBody() body: { examId?: string | null }) {
    const userId = socket.data.userId as string;
    try {
      await this.duels.ensureEnabled();
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    if (this.userDuel.has(userId)) {
      this.sendState(userId, this.userDuel.get(userId)!);
      return { ok: true, resumed: true };
    }
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { duelRating: true } });
    this.queue.set(userId, { userId, examId: body?.examId ?? null, rating: u.duelRating, joinedAt: Date.now() });
    return { ok: true };
  }

  @SubscribeMessage('queue:leave')
  leaveQueue(@ConnectedSocket() socket: Socket) {
    this.queue.delete(socket.data.userId as string);
    return { ok: true };
  }

  /** Coin-duel rooms with two players (human or bot): tell the waiting player, and start once ready. */
  private async startPaidRooms() {
    const rooms = await this.paid.matchedRooms();
    for (const r of rooms) {
      if (!r.duelId || !r.playerAId || this.live.has(r.duelId)) continue;
      const isBot = !r.playerBId && !!r.botPersonaId;
      if (!r.playerBId && !isBot) continue;

      if (!this.paidAnnounced.has(r.id)) {
        this.paidAnnounced.add(r.id);
        this.emit(r.playerAId, 'paid:matched', { roomId: r.id, duelId: r.duelId });
        if (!isBot && r.playerBId) this.emit(r.playerBId, 'paid:matched', { roomId: r.id, duelId: r.duelId });
      }

      if (!this.online.has(r.playerAId)) continue;
      if (!isBot && (!r.playerBId || !this.online.has(r.playerBId))) continue;

      const duel = await this.prisma.duel.findUnique({ where: { id: r.duelId } });
      if (!duel || duel.status !== 'WAITING') continue;

      const pa = await this.player(r.playerAId, COLORS[0]);
      let pb: Player;
      let botInfo: { botPersonaId: string; botRating: number } | undefined;

      if (isBot) {
        const bot = await this.prisma.botPersona.findUnique({ where: { id: r.botPersonaId! } });
        if (!bot) {
          await this.paid.cancelRoom(r.id, 'Opponent is unavailable').catch(() => undefined);
          this.paidAnnounced.delete(r.id);
          this.emit(r.playerAId, 'queue:error', { message: 'Opponent is unavailable. Your entry was refunded.' });
          continue;
        }
        const botRating = duel.botRating ?? pa.rating;
        pb = { userId: null, pid: pseudoId(), name: bot.name, rating: botRating, color: bot.color };
        botInfo = { botPersonaId: bot.id, botRating };
      } else {
        pb = await this.player(r.playerBId!, COLORS[1]);
      }

      const started = await this.start({ A: pa, B: pb }, 'PAID', duel.examId, null, botInfo, duel.id);
      if (started) {
        await this.paid.markActive(r.id);
      }
      this.paidAnnounced.delete(r.id);
    }
  }

  /**
   * When live human opponents are missing in paid coin duels, an eligible bot persona
   * can take the seat, controlled by admin panel frequency, delay, balance and intelligence.
   */
  private async fillPaidRoomsWithBots() {
    const [bots, paidPolicy, walletSettings] = await Promise.all([
      this.config.get('duels.bots'),
      this.config.get('duels.paid'),
      this.config.get('wallet.settings').catch(() => null),
    ]);
    if (!bots.paidEnabled || !paidPolicy.enabled) return;

    const now = Date.now();
    const nowDate = new Date(now);
    const waitThreshold = new Date(now - bots.paidWaitSecondsBeforeBot * 1000);
    const readySeconds = Math.max(15, paidPolicy.readySeconds ?? 90);
    const coinValuePaise = Math.max(1, Number((walletSettings as { coinValuePaise?: number } | null)?.coinValuePaise ?? 10));

    const waitingRooms = await this.prisma.duelRoom.findMany({
      where: {
        status: 'WAITING',
        playerAId: { not: null },
        playerBId: null,
        botPersonaId: null,
        updatedAt: { lte: waitThreshold },
        OR: [{ waitingUntil: null }, { waitingUntil: { gt: nowDate } }],
      },
      include: {
        offer: { select: { id: true, examId: true, entryCoins: true, questionCount: true, secondsPerQuestion: true } },
      },
      take: 20,
    });

    for (const r of waitingRooms) {
      if (!r.playerAId || !this.online.has(r.playerAId)) continue;

      // Enforce per-user consecutive paid-bot win fairness throttle
      if (bots.paidMaxConsecutiveWins > 0) {
        const winStreak = await this.getStreakCounter(this.paidBotStreakKey(r.playerAId));
        if (winStreak >= bots.paidMaxConsecutiveWins) continue;
      }

      // Frequency roll (0.0 to 1.0)
      if (Math.random() > bots.paidFrequencyPercent) continue;

      // Check if another active (non-expired) human is waiting for the same offer
      const otherHumanWaiting = await this.prisma.duelRoom.findFirst({
        where: {
          offerId: r.offerId,
          status: 'WAITING',
          id: { not: r.id },
          playerAId: { not: null, notIn: [r.playerAId] },
          playerBId: null,
          botPersonaId: null,
          OR: [{ waitingUntil: null }, { waitingUntil: { gt: nowDate } }],
        },
      });
      if (otherHumanWaiting) continue;

      // Find active, non-dormant bots with enough coin balance
      const eligibleBots = await this.prisma.botPersona.findMany({
        where: {
          active: true,
          paidDormant: false,
          coinBalance: { gte: r.entryCoins },
        },
      });
      if (!eligibleBots.length) continue;

      const pa = await this.prisma.user.findUnique({ where: { id: r.playerAId }, select: { duelRating: true } });
      const playerRating = pa?.duelRating ?? 1200;

      const fitting = eligibleBots.filter((b) => playerRating >= b.ratingMin - 100 && playerRating <= b.ratingMax + 100);
      const chosenBot = (fitting.length ? fitting : eligibleBots)[Math.floor(Math.random() * (fitting.length || eligibleBots.length))];
      const botRating = bots.paidAdaptiveToPlayerRating
        ? Math.max(100, playerRating + Math.round((Math.random() - 0.5) * 100))
        : Math.round(chosenBot.ratingMin + Math.random() * (chosenBot.ratingMax - chosenBot.ratingMin));

      const claimed = await this.prisma.$transaction(async (tx) => {
        const freshBot = await tx.botPersona.findUnique({ where: { id: chosenBot.id } });
        if (!freshBot || freshBot.paidDormant || freshBot.coinBalance < r.entryCoins) return null;

        const updateRoom = await tx.duelRoom.updateMany({
          where: { id: r.id, status: 'WAITING', playerBId: null, botPersonaId: null, cycle: r.cycle },
          data: {
            botPersonaId: chosenBot.id,
            status: 'MATCHED',
            matchedAt: new Date(),
            readyBy: new Date(now + readySeconds * 1000),
            waitingUntil: null,
          },
        });
        if (!updateRoom.count) return null;

        // Deduct entry coins from bot persona and credit DUEL_ESCROW in ledger
        const newBalance = freshBot.coinBalance - r.entryCoins;
        await tx.botPersona.update({
          where: { id: chosenBot.id },
          data: {
            coinBalance: newBalance,
            paidDormant: newBalance <= 0,
          },
        });

        const entryPaise = r.entryCoins * coinValuePaise;
        if (entryPaise > 0 && this.ledger) {
          await this.ledger.post(
            [
              { account: Account.PLATFORM_PROMO_EXPENSE, debit: entryPaise },
              { account: Account.DUEL_ESCROW, credit: entryPaise },
            ],
            { memo: `bot duel entry ${r.id} (cycle ${r.cycle})` },
            tx,
          );
        }

        const duel = await tx.duel.create({
          data: {
            mode: 'PAID',
            status: 'WAITING',
            examId: r.offer.examId,
            playerAId: r.playerAId!,
            playerBId: null,
            botPersonaId: chosenBot.id,
            botRating,
            botSeed: randomUUID(),
            questionCount: r.offer.questionCount,
            secondsPerQuestion: r.offer.secondsPerQuestion,
          },
        });

        await tx.duelRoom.update({ where: { id: r.id }, data: { duelId: duel.id } });
        return duel;
      });

      if (claimed) {
        this.emit(r.playerAId, 'paid:matched', { roomId: r.id, duelId: claimed.id });
      }
    }
  }

  private async matchmake() {
    if (this.matching) return;
    this.matching = true;
    try {
      await this.startPaidRooms().catch((e) => this.logger.error(`paid rooms: ${(e as Error).message}`));
      await this.fillPaidRoomsWithBots().catch((e) => this.logger.error(`fill paid bots: ${(e as Error).message}`));
      if (!this.queue.size) return;
      const [s, bots] = await Promise.all([this.duels.settings(), this.config.get('duels.bots')]);
      const now = Date.now();
      const entries = [...this.queue.values()].sort((a, b) => a.joinedAt - b.joinedAt);
      const used = new Set<string>();
      for (const a of entries) {
        if (used.has(a.userId)) continue;
        const waited = (now - a.joinedAt) / 1000;
        const windowA = s.ratingWindow + s.ratingWindowGrowthPerSecond * waited;
        let best: QueueEntry | null = null;
        for (const b of entries) {
          if (b.userId === a.userId || used.has(b.userId) || b.examId !== a.examId) continue;
          const windowB = s.ratingWindow + s.ratingWindowGrowthPerSecond * ((now - b.joinedAt) / 1000);
          const diff = Math.abs(a.rating - b.rating);
          if (diff <= Math.max(windowA, windowB) && (!best || diff < Math.abs(a.rating - best.rating))) best = b;
        }
        if (best) {
          used.add(a.userId).add(best.userId);
          this.queue.delete(a.userId);
          this.queue.delete(best.userId);
          void this.startHumanDuel(a, best);
        } else if (bots.enabled && waited >= bots.waitSecondsBeforeBot) {
          // Bots only ever join free, no-reward ranked duels (all duels are free to play).
          used.add(a.userId);
          this.queue.delete(a.userId);
          void this.startBotDuel(a, bots.adaptiveToPlayerRating);
        } else {
          this.emit(a.userId, 'queue:searching', { waitedSec: Math.floor(waited) });
        }
      }
    } finally {
      this.matching = false;
    }
  }

  private async player(userId: string, color: string): Promise<Player> {
    const d = await this.duels.displayName(userId);
    return { userId, pid: userId, name: d.name, rating: d.rating, color };
  }

  private async startHumanDuel(a: QueueEntry, b: QueueEntry) {
    const [pa, pb] = await Promise.all([this.player(a.userId, COLORS[0]), this.player(b.userId, COLORS[1])]);
    await this.start({ A: pa, B: pb }, 'RANKED', a.examId, null);
  }

  private async startBotDuel(a: QueueEntry, adaptive: boolean) {
    const pa = await this.player(a.userId, COLORS[0]);
    const bot = await this.duels.randomPersona(pa.rating, adaptive);
    if (!bot) {
      this.emit(a.userId, 'queue:error', { message: 'No opponents are available right now. Please try again shortly.' });
      return;
    }
    const pb: Player = { userId: null, pid: pseudoId(), name: bot.persona.name, rating: bot.rating, color: bot.persona.color };
    await this.start({ A: pa, B: pb }, 'RANKED', a.examId, null, { botPersonaId: bot.persona.id, botRating: bot.rating });
  }

  // ------------------------------------------------------------- Duel lifecycle

  private async start(players: Record<Side, Player>, mode: Duel['mode'], examId: string | null, rematchOfId: string | null, bot?: { botPersonaId: string; botRating: number }, existingId?: string): Promise<boolean> {
    try {
      const global = await this.duels.settings();
      // A duel that already has a row (coin duel, friend challenge) keeps the length and pace it was created with:
      // for coin duels that is what the admin set on the offer.
      const planned = existingId ? await this.prisma.duel.findUnique({ where: { id: existingId }, select: { questionCount: true, secondsPerQuestion: true } }) : null;
      const s = { ...global, questionCount: planned?.questionCount ?? global.questionCount, secondsPerQuestion: planned?.secondsPerQuestion ?? global.secondsPerQuestion };
      const botSeed = bot ? randomUUID() : null;
      const questions = await this.duels.pickQuestions(examId, s.questionCount);
      const data = {
        mode, status: 'ACTIVE' as const, examId, playerAId: players.A.userId!, playerBId: players.B.userId, botPersonaId: bot?.botPersonaId ?? null,
        botRating: bot?.botRating ?? null, botSeed, paper: questions as never, questionCount: questions.length, secondsPerQuestion: s.secondsPerQuestion,
        ratingABefore: players.A.rating, ratingBBefore: players.B.rating, rematchOfId, startedAt: new Date(),
      };
      const duel = existingId ? await this.prisma.duel.update({ where: { id: existingId }, data }) : await this.prisma.duel.create({ data });
      let targetOutcome: 'HUMAN_WIN' | 'BOT_WIN' | 'NATURAL' = 'NATURAL';
      if (mode === 'PAID' && !players.B.userId) {
        const bots = await this.config.get('duels.bots');
        const userWinStreak = players.A.userId ? await this.getStreakCounter(this.paidBotStreakKey(players.A.userId)) : 0;
        const botWinStreak = players.A.userId ? await this.getStreakCounter(this.paidBotLossStreakKey(players.A.userId)) : 0;

        if (bots.paidMaxConsecutiveWins > 0 && userWinStreak >= bots.paidMaxConsecutiveWins) {
          // Fairness throttle: do not let FORCE_HUMAN_WIN / AUTO_TARGET grant another win bypass
          targetOutcome = bots.paidWinLossMode === 'FORCE_BOT_WIN' ? 'BOT_WIN' : 'NATURAL';
        } else if (bots.paidMaxConsecutiveWins > 0 && botWinStreak >= bots.paidMaxConsecutiveWins && bots.paidWinLossMode !== 'FORCE_BOT_WIN') {
          targetOutcome = 'HUMAN_WIN';
        } else if (bots.paidWinLossMode === 'FORCE_HUMAN_WIN') {
          targetOutcome = 'HUMAN_WIN';
        } else if (bots.paidWinLossMode === 'FORCE_BOT_WIN') {
          targetOutcome = 'BOT_WIN';
        } else if (bots.paidWinLossMode === 'AUTO_TARGET') {
          const botRecord = bot?.botPersonaId ? await this.prisma.botPersona.findUnique({ where: { id: bot.botPersonaId } }) : null;
          const totalBotPaidDuels = (botRecord?.paidWins ?? 0) + (botRecord?.paidLosses ?? 0);
          const currentWinRate = totalBotPaidDuels > 0 ? (botRecord?.paidWins ?? 0) / totalBotPaidDuels : 0.5;
          if (currentWinRate > bots.paidTargetWinRate) {
            targetOutcome = 'HUMAN_WIN';
          } else if (currentWinRate < bots.paidTargetWinRate * 0.8) {
            targetOutcome = 'BOT_WIN';
          } else {
            targetOutcome = 'NATURAL';
          }
        }
      }
      const live: LiveDuel = {
        duel,
        questions,
        players,
        index: -1,
        qStartedAt: 0,
        answers: new Map(),
        scores: { A: 0, B: 0 },
        timers: [],
        resolving: false,
        finishing: false,
        pendingRecords: new Set(),
        targetOutcome,
      };
      this.live.set(duel.id, live);
      for (const side of ['A', 'B'] as Side[]) {
        const p = players[side];
        if (!p.userId) continue;
        this.userDuel.set(p.userId, duel.id);
        this.queue.delete(p.userId);
        this.emit(p.userId, 'duel:matched', {
          duelId: duel.id, you: this.dto(p, s.tiers), opponent: this.dto(players[other(side)], s.tiers),
          questionCount: questions.length, secondsPerQuestion: s.secondsPerQuestion, startsAt: new Date(Date.now() + 3500).toISOString(), mode,
        });
      }
      live.timers.push(setTimeout(() => void this.ask(duel.id, 0), 3500));
      return true;
    } catch (e) {
      const message = (e as Error).message || 'Unable to start duel';
      this.logger.error(`start duel failed (${mode}${existingId ? `:${existingId}` : ''}): ${message}`);
      if (mode === 'PAID' && existingId) {
        const room = await this.paid.roomForDuel(existingId).catch(() => null);
        if (room) {
          await this.paid.cancelRoom(room.id, message).catch((err) => this.logger.error(`cancelRoom ${room.id}: ${(err as Error).message}`));
          this.paidAnnounced.delete(room.id);
        } else {
          await this.prisma.duel.updateMany({ where: { id: existingId, status: { in: ['WAITING', 'ACTIVE'] } }, data: { status: 'CANCELLED', finishedAt: new Date() } }).catch(() => undefined);
        }
      } else if (existingId) {
        await this.prisma.duel.updateMany({ where: { id: existingId, status: { in: ['WAITING', 'ACTIVE'] } }, data: { status: 'CANCELLED', finishedAt: new Date() } }).catch(() => undefined);
      }
      for (const p of [players.A, players.B]) {
        if (p.userId) this.userDuel.delete(p.userId);
        this.emit(p.userId, 'queue:error', { message });
        if (mode === 'PAID') this.emit(p.userId, 'paid:cancelled', { duelId: existingId ?? null, message });
      }
      return false;
    }
  }

  private dto(p: Player, tiers: { name: string; nameHi: string; minRating: number; color: string }[]): DuelPlayerDto {
    return { id: p.pid, name: p.name, rating: p.rating, color: p.color, tier: tierFor(p.rating, tiers).tier.name };
  }

  private questionDto(l: LiveDuel, i: number): DuelQuestionDto {
    const q = l.questions[i];
    return {
      index: i, total: l.questions.length, textEn: q.textEn, textHi: q.textHi, imageUrl: q.imageUrl, options: q.options,
      endsAt: new Date(l.qStartedAt + l.duel.secondsPerQuestion * 1000).toISOString(), serverNow: new Date().toISOString(),
    };
  }

  private async ask(duelId: string, i: number) {
    const l = this.live.get(duelId);
    if (!l) return;
    l.index = i;
    l.qStartedAt = Date.now();
    l.resolving = false;
    l.answers.set(i, {});
    const q = this.questionDto(l, i);
    this.emit(l.players.A.userId, 'duel:question', q);
    this.emit(l.players.B.userId, 'duel:question', q);
    if (!l.players.B.userId) {
      const bots = await this.config.get('duels.bots');
      if (l.finishing || !this.live.has(duelId) || l.index !== i) return;
      const qq = l.questions[i];
      const seed = l.duel.botSeed ?? `${l.duel.id}:${i}`;
      const profileRandom = seededRandom(`${seed}:profile`);
      const questionRandom = seededRandom(`${seed}:question:${i}`);
      const performanceOffset = (profileRandom() - 0.5) * 0.16;

      const isPaid = l.duel.mode === 'PAID';
      const botSettings = isPaid ? {
        knowsAnswers: true,
        adaptiveToPlayerRating: bots.paidAdaptiveToPlayerRating,
        accuracyEasy: bots.paidAccuracyEasy,
        accuracyMedium: bots.paidAccuracyMedium,
        accuracyHard: bots.paidAccuracyHard,
        minAnswerSeconds: bots.paidMinAnswerSeconds,
        maxAnswerSeconds: bots.paidMaxAnswerSeconds,
        skipProbability: bots.paidSkipProbability,
      } : bots;

      let a = botAnswer(
        { difficulty: qq.difficulty, labels: qq.options.map((o) => o.label), correct: qq.correct },
        botSettings,
        { playerRating: l.players.A.rating, secondsPerQuestion: l.duel.secondsPerQuestion, performanceOffset },
        questionRandom,
      );

      if (isPaid && l.targetOutcome === 'HUMAN_WIN') {
        if (a.label === qq.correct && questionRandom() < 0.60) {
          const wrong = qq.options.map((o) => o.label).filter((lb) => lb !== qq.correct);
          a = { ...a, label: wrong[Math.floor(questionRandom() * wrong.length)] ?? null };
        }
        a.timeMs = Math.min(l.duel.secondsPerQuestion * 1000 - 500, Math.round(a.timeMs * 1.25));
      } else if (isPaid && l.targetOutcome === 'BOT_WIN') {
        a = {
          timeMs: Math.max(2000, Math.round(a.timeMs * 0.75)),
          label: questionRandom() < 0.95 ? qq.correct : a.label,
        };
      }

      l.timers.push(setTimeout(() => void this.record(duelId, 'B', i, a.label), a.timeMs));
    }
    l.timers.push(setTimeout(() => void this.resolve(duelId, i), l.duel.secondsPerQuestion * 1000 + 400));
  }

  @SubscribeMessage('duel:answer')
  answer(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string; index: number; label: string | null }) {
    const userId = socket.data.userId as string;
    const l = this.live.get(body?.duelId);
    if (!l) return { ok: false, error: 'Duel not active' };
    const side: Side | null = l.players.A.userId === userId ? 'A' : l.players.B.userId === userId ? 'B' : null;
    if (!side) return { ok: false, error: 'Not your duel' };
    return this.record(l.duel.id, side, body.index, body.label ?? null);
  }

  private async record(duelId: string, side: Side, index: number, label: string | null) {
    const l = this.live.get(duelId);
    if (!l || l.index !== index || l.resolving || l.finishing) return { ok: false, error: 'Question closed' };
    const slot = l.answers.get(index);
    if (!slot || slot[side]) return { ok: false, error: slot ? 'Already answered' : 'Question closed' };
    const timeMs = Date.now() - l.qStartedAt;
    if (timeMs > l.duel.secondsPerQuestion * 1000 + 300) return { ok: false, error: 'Time is up' };
    const q = l.questions[index];
    const valid = label && q.options.some((o) => o.label === label) ? label : null;
    const correct = valid === q.correct;
    // Reserve the slot synchronously before awaiting config/DB so duplicate submissions cannot race.
    const entry: Answer = { label: valid, timeMs, correct, points: 0 };
    slot[side] = entry;
    const work = (async () => {
      const cfg = await this.duels.settings();
      entry.points = answerPoints(correct, timeMs, {
        pointsCorrect: cfg.pointsCorrect,
        maxSpeedBonus: cfg.maxSpeedBonus,
        secondsPerQuestion: l.duel.secondsPerQuestion,
      });
      await this.prisma.duelAnswer
        .create({ data: { duelId, side, questionIndex: index, selectedLabels: valid ? [valid] : [], isCorrect: correct, timeMs, points: entry.points } })
        .catch(() => undefined);
      this.emit(l.players[other(side)].userId, 'duel:opponent_answered', { index });
    })();
    l.pendingRecords.add(work);
    try {
      await work;
    } finally {
      l.pendingRecords.delete(work);
    }
    if (slot.A && slot.B && !l.resolving && !l.finishing && l.index === index) {
      void this.resolve(duelId, index);
    }
    return { ok: true };
  }

  private async resolve(duelId: string, index: number) {
    const l = this.live.get(duelId);
    if (!l || l.index !== index || l.resolving || l.finishing) return;
    l.resolving = true;
    if (l.pendingRecords.size > 0) {
      await Promise.allSettled([...l.pendingRecords]);
    }
    if (l.finishing || !this.live.has(duelId) || l.index !== index) return;
    const slot = l.answers.get(index)!;
    const q = l.questions[index];
    for (const side of ['A', 'B'] as Side[]) l.scores[side] += slot[side]?.points ?? 0;
    for (const side of ['A', 'B'] as Side[]) {
      const res: DuelQuestionResultDto = {
        index, correctLabels: [q.correct],
        yourLabels: slot[side]?.label ? [slot[side]!.label!] : [], yourPoints: slot[side]?.points ?? 0,
        opponentLabels: slot[other(side)]?.label ? [slot[other(side)]!.label!] : [], opponentPoints: slot[other(side)]?.points ?? 0,
        scores: { you: l.scores[side], opponent: l.scores[other(side)] },
      };
      this.emit(l.players[side].userId, 'duel:question_result', res);
    }
    l.timers.push(setTimeout(() => (index + 1 < l.questions.length ? void this.ask(duelId, index + 1).catch((e) => this.logger.error(`ask ${duelId}: ${(e as Error).stack}`)) : void this.finish(duelId).catch((e) => this.logger.error(`finish ${duelId}: ${(e as Error).stack}`))), 2500));
  }

  @SubscribeMessage('duel:forfeit')
  async forfeit(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string }) {
    const userId = socket.data.userId as string;
    const l = this.live.get(body?.duelId);
    if (!l || l.finishing || this.finishingDuels.has(l.duel.id)) return { ok: false };
    const side: Side | null = l.players.A.userId === userId ? 'A' : l.players.B.userId === userId ? 'B' : null;
    if (!side) return { ok: false };
    // The player who leaves loses: give the opponent a winning margin.
    l.scores[other(side)] = Math.max(l.scores[other(side)], l.scores[side] + 1);
    await this.finish(l.duel.id);
    return { ok: true };
  }

  private async finish(duelId: string) {
    if (this.finishingDuels.has(duelId)) return;
    const l = this.live.get(duelId);
    if (!l || l.finishing) return;
    l.finishing = true;
    this.finishingDuels.add(duelId);
    this.live.delete(duelId);
    l.timers.forEach(clearTimeout);
    try {
      if (l.pendingRecords.size > 0) {
        await Promise.allSettled([...l.pendingRecords]);
      }
      const result = await this.duels.finish(l.duel, l.scores.A, l.scores.B);
      if (result && l.duel.mode === 'PAID') {
        const isBotDuel = !l.players.B.userId && !!l.duel.botPersonaId;
        if (isBotDuel && l.players.A.userId) {
          if (l.scores.A > l.scores.B) {
            await this.incrStreakCounter(this.paidBotStreakKey(l.players.A.userId));
            await this.resetStreakCounter(this.paidBotLossStreakKey(l.players.A.userId));
          } else if (l.scores.B > l.scores.A) {
            await this.resetStreakCounter(this.paidBotStreakKey(l.players.A.userId));
            await this.incrStreakCounter(this.paidBotLossStreakKey(l.players.A.userId));
          }
        } else {
          if (l.players.A.userId) {
            await this.resetStreakCounter(this.paidBotStreakKey(l.players.A.userId));
            await this.resetStreakCounter(this.paidBotLossStreakKey(l.players.A.userId));
          }
          if (l.players.B.userId) {
            await this.resetStreakCounter(this.paidBotStreakKey(l.players.B.userId));
            await this.resetStreakCounter(this.paidBotLossStreakKey(l.players.B.userId));
          }
        }
      }
      const s = await this.duels.settings();
      // A coin duel is a one-off contest with escrowed entries: no free rematch of it.
      const paidDuel = l.duel.mode === 'PAID';
      const until = paidDuel ? Date.now() : Date.now() + s.rematchWindowSeconds * 1000;
      if (!paidDuel) this.rematch.set(duelId, { players: l.players, mode: l.duel.mode, examId: l.duel.examId, requested: new Set(), until, botPersonaId: l.duel.botPersonaId, botRating: l.duel.botRating });
      if (!paidDuel) setTimeout(() => this.rematch.delete(duelId), s.rematchWindowSeconds * 1000 + 1000);
      for (const side of ['A', 'B'] as Side[]) {
        const p = l.players[side];
        if (!p.userId) continue;
        this.userDuel.delete(p.userId);
        const before = side === 'A' ? result?.ratedA ?? p.rating : result?.ratedB ?? p.rating;
        const after = side === 'A' ? result?.afterA ?? p.rating : result?.afterB ?? p.rating;
        const mine = l.scores[side];
        const theirs = l.scores[other(side)];
        const dto: DuelFinishedDto = {
          duelId, outcome: mine === theirs ? 'DRAW' : mine > theirs ? 'WIN' : 'LOSS', scores: { you: mine, opponent: theirs },
          ratingBefore: before, ratingAfter: after, xpEarned: side === 'A' ? result?.xpA ?? 0 : result?.xpB ?? 0,
          opponent: this.dto(l.players[other(side)], s.tiers), rematchAvailableUntil: new Date(until).toISOString(),
        };
        this.emit(p.userId, 'duel:finished', dto);
      }
    } finally {
      this.finishingDuels.delete(duelId);
    }
  }

  /** Re-send the current state after a reconnect. */
  private async sendState(userId: string, duelId: string) {
    const l = this.live.get(duelId);
    if (!l) return;
    const s = await this.duels.settings();
    const side: Side = l.players.A.userId === userId ? 'A' : 'B';
    this.emit(userId, 'duel:matched', {
      duelId, you: this.dto(l.players[side], s.tiers), opponent: this.dto(l.players[other(side)], s.tiers),
      questionCount: l.questions.length, secondsPerQuestion: l.duel.secondsPerQuestion, startsAt: new Date().toISOString(), mode: l.duel.mode, resumed: true,
      scores: { you: l.scores[side], opponent: l.scores[other(side)] },
    });
    if (l.index >= 0 && !l.resolving) {
      this.emit(userId, 'duel:question', { ...this.questionDto(l, l.index), alreadyAnswered: !!l.answers.get(l.index)?.[side] });
    }
  }

  @SubscribeMessage('duel:state')
  state(@ConnectedSocket() socket: Socket) {
    const userId = socket.data.userId as string;
    const id = this.userDuel.get(userId);
    if (id) void this.sendState(userId, id);
    return { active: !!id, duelId: id ?? null };
  }

  // ------------------------------------------------------------- Rematch

  @SubscribeMessage('rematch:request')
  async requestRematch(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string }) {
    const userId = socket.data.userId as string;
    const r = this.rematch.get(body?.duelId);
    if (!r || Date.now() > r.until) return { ok: false, error: 'Rematch window closed' };
    const side: Side | null = r.players.A.userId === userId ? 'A' : r.players.B.userId === userId ? 'B' : null;
    if (!side) return { ok: false };
    r.requested.add(side);
    const opp = r.players[other(side)];
    if (!opp.userId) {
      // Bot opponents accept after a short, human-like pause.
      setTimeout(() => {
        void (async () => {
          if (!this.rematch.has(body.duelId)) return;
          this.rematch.delete(body.duelId);
          const freshHuman = await this.player(r.players[side].userId!, r.players[side].color);
          const players: Record<Side, Player> = side === 'A'
            ? { A: freshHuman, B: r.players.B }
            : { A: r.players.A, B: freshHuman };
          await this.start(
            players,
            r.mode,
            r.examId,
            body.duelId,
            r.botPersonaId ? { botPersonaId: r.botPersonaId, botRating: r.botRating ?? r.players.B.rating } : undefined,
          );
        })().catch((e) => this.logger.error(`bot rematch failed: ${(e as Error).message}`));
      }, 1500 + Math.random() * 2500);
      return { ok: true, waiting: true };
    }
    if (r.requested.size === 2) {
      this.rematch.delete(body.duelId);
      const [a, b] = await Promise.all([this.player(r.players.A.userId!, r.players.A.color), this.player(r.players.B.userId!, r.players.B.color)]);
      await this.start({ A: a, B: b }, r.mode, r.examId, body.duelId);
      return { ok: true, started: true };
    }
    this.emit(opp.userId, 'rematch:offer', { duelId: body.duelId, from: r.players[side].name, until: new Date(r.until).toISOString() });
    if (!this.online.has(opp.userId)) await this.notifications.event('DUEL_REMATCH_REQUEST', opp.userId, { opponent: r.players[side].name }, { link: '/duels' });
    return { ok: true, waiting: true };
  }

  @SubscribeMessage('rematch:decline')
  declineRematch(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string }) {
    const r = this.rematch.get(body?.duelId);
    if (!r) return { ok: false };
    this.rematch.delete(body.duelId);
    for (const p of [r.players.A, r.players.B]) if (p.userId && p.userId !== socket.data.userId) this.emit(p.userId, 'rematch:declined', { duelId: body.duelId });
    return { ok: true };
  }

  // ------------------------------------------------------------- Friend challenges

  @SubscribeMessage('challenge:wait')
  async waitChallenge(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string }) {
    const userId = socket.data.userId as string;
    const d = await this.prisma.duel.findUnique({ where: { id: body?.duelId } });
    if (!d || d.playerAId !== userId || d.status !== 'WAITING') return { ok: false, error: 'Challenge not found' };
    this.hostWaiting.add(userId);
    if (d.playerBId && this.online.has(d.playerBId)) await this.startFriend(d);
    return { ok: true, code: d.inviteCode, opponentJoined: !!d.playerBId };
  }

  @SubscribeMessage('challenge:join')
  async joinChallenge(@ConnectedSocket() socket: Socket, @MessageBody() body: { code: string }) {
    const userId = socket.data.userId as string;
    try {
      const d = await this.duels.joinChallenge(userId, body?.code ?? '');
      if (this.online.has(d.playerAId)) await this.startFriend(d);
      else this.emit(userId, 'challenge:joined', { duelId: d.id, waitingForHost: true });
      return { ok: true, duelId: d.id };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  private async startFriend(d: Duel) {
    if (this.live.has(d.id) || !d.playerBId) return;
    this.hostWaiting.delete(d.playerAId);
    const [a, b] = await Promise.all([this.player(d.playerAId, COLORS[0]), this.player(d.playerBId, COLORS[1])]);
    await this.start({ A: a, B: b }, 'FRIEND', d.examId, null, undefined, d.id);
  }
}
