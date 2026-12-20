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
import type { Difficulty, Duel, DuelFormat, Language } from '@prisma/client';
import {
  playersToTeamSize,
  teamSizeToPlayers,
  type DuelFinishedDto,
  type DuelPlayerDto,
  type DuelPlayerRoundPointDto,
  type DuelQuestionDto,
  type DuelQuestionResultDto,
  type PaidDuelSettlementDto,
} from '@testwise/shared';
import { randomUUID } from 'crypto';
import type { Server, Socket } from 'socket.io';
import { AppConfigService } from '../app-config/app-config.service';
import { AdaptiveScheduler, type ScheduleHint } from '../common/adaptive-scheduler';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { runtimeMetrics, wakeBackgroundJob, type UserCacheDomain } from '../common/runtime-metrics';
import { TokensService } from '../common/tokens.service';
import { wsCorsOrigin } from '../common/ws-cors';
import { NotificationsService } from '../notifications/notifications.service';
import { classifyDuelMistake } from '../notebook/notebook-sync.helper';
import { Account, LedgerService } from '../payments/ledger.service';
import { gradeQuestionAnswer } from '../practice/intelligence.service';
import { CompetePolicyService } from './compete-policy.service';
import { CompeteService } from './compete.service';
import { answerPoints, botAnswer, pseudoId, seededRandom, tierFor } from './duel-logic';
import { DuelsService, type DuelQuestion } from './duels.service';
import { PaidDuelsService } from './paid-duels.service';
import { QuestionSelectionService } from './question-selection.service';

type Side = 'A' | 'B';
interface Player {
  userId: string | null; // null = bot or ghost
  pid: string; // opaque id shown to the other player
  name: string;
  rating: number;
  color: string;
  avatarUrl?: string | null;
  frameColor?: string | null;
  titleEn?: string | null;
  titleHi?: string | null;
  isProvisional?: boolean;
  side?: Side;
  slotNumber?: number;
  replacementBotId?: string;
}
interface Answer {
  label: string | null;
  numericValue?: number | null;
  timeMs: number;
  points: number;
  correct: boolean;
}
interface DuelScope {
  teamSize?: number;
  playersBySide?: { A: Player[]; B: Player[] };
  subjectId?: string | null;
  chapterId?: string | null;
  topicId?: string | null;
  subtopicId?: string | null;
  difficulty?: Difficulty | null;
  language?: Language | 'BILINGUAL' | null;
  format?: DuelFormat | null;
  ranked?: boolean;
  questionCount?: number;
  secondsPerQuestion?: number;
  pointsCorrect?: number;
  maxSpeedBonus?: number;
  isGhost?: boolean;
  ghostSourceDuelId?: string | null;
  presetQuestions?: DuelQuestion[];
  ghostAnswers?: Array<{ questionIndex: number; selectedLabels: string[]; numericValue: number | null; isCorrect: boolean; timeMs: number }>;
}
interface LiveDuel {
  duel: Duel;
  teamSize: number;
  questions: DuelQuestion[];
  players: Record<Side, Player>;
  playersBySide: { A: Player[]; B: Player[] };
  playerScores: Map<string, number>;
  index: number;
  qStartedAt: number;
  answers: Map<number, Map<string, Answer>>;
  scores: Record<Side, number>;
  timers: NodeJS.Timeout[];
  resolving: boolean;
  finishing: boolean;
  pendingRecords: Set<Promise<void>>;
  targetOutcome?: 'HUMAN_WIN' | 'BOT_WIN' | 'NATURAL';
  pointsCorrect?: number;
  maxSpeedBonus?: number;
  ghostAnswers?: Array<{ questionIndex: number; selectedLabels: string[]; numericValue: number | null; isCorrect: boolean; timeMs: number }>;
}
interface QueueEntry {
  userId: string;
  examId: string | null;
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  difficulty: Difficulty | null;
  language: Language;
  format: DuelFormat;
  questionCount: number | null;
  rating: number;
  matchRating: number;
  joinedAt: number;
  alternativesSent?: boolean;
}

const COLORS = ['#F97316', '#EC4899', '#8B5CF6', '#FACC15', '#22D3EE', '#10B981'];
const other = (s: Side): Side => (s === 'A' ? 'B' : 'A');
const playerKeyOf = (p: Player, side: Side): string => p.userId ?? (p.replacementBotId ? p.pid : side);

@WebSocketGateway({ namespace: '/duels', cors: { origin: wsCorsOrigin } })
export class DuelsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger('Duels');
  private readonly queue = new Map<string, QueueEntry>();
  private readonly live = new Map<string, LiveDuel>();
  private readonly userDuel = new Map<string, string>();
  private readonly online = new Map<string, number>();
  private readonly rematch = new Map<
    string,
    {
      players: Record<Side, Player>;
      mode: Duel['mode'];
      examId: string | null;
      scope: DuelScope;
      requested: Set<Side>;
      until: number;
      botPersonaId: string | null;
      botRating: number | null;
    }
  >();
  private readonly hostWaiting = new Set<string>();
  private readonly paidAnnounced = new Set<string>();
  private readonly finishingDuels = new Set<string>();
  private readonly localStreaks = new Map<string, { count: number; until: number }>();
  private matching = false;
  private matcher?: AdaptiveScheduler;
  private sweeper?: NodeJS.Timeout;
  private unsubRoomCancelled?: () => void;
  private unsubRoomUpdated?: () => void;
  private unsubRoomLobby?: () => void;
  private unsubUserBus?: () => void;
  private userRedisSubscribed = false;

  constructor(
    private readonly duels: DuelsService,
    private readonly tokens: TokensService,
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly notifications: NotificationsService,
    private readonly paid: PaidDuelsService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly ledger?: LedgerService,
    @Optional() private readonly questionSelection?: QuestionSelectionService,
    @Optional() private readonly competePolicy?: CompetePolicyService,
    @Optional() private readonly competeService?: CompeteService,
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
    this.unsubRoomUpdated?.();
    if (typeof this.paid.onRoomUpdated === 'function') {
      this.unsubRoomUpdated = this.paid.onRoomUpdated((userId, payload) => {
        this.paidAnnounced.delete(payload.id);
        if (this.online.has(userId)) {
          this.emit(userId, 'paid:room_state', payload);
        }
      });
    }
    this.unsubRoomLobby?.();
    if (typeof this.paid.onRoomLobby === 'function') {
      this.unsubRoomLobby = this.paid.onRoomLobby((payload) => {
        if (!this.server) return;
        this.server.to(`paid_room:${payload.roomId}`).emit('paid:lobby_update', payload);
        if (payload.categoryId) {
          this.server.to(`paid_category:${payload.categoryId}`).emit('paid:lobby_update', payload);
        }
        this.server.to(`paid_category:offer:${payload.offerId}`).emit('paid:lobby_update', payload);
      });
    }
    const deliverUserInvalidate = (payload: unknown) => {
      const p = payload as { userId?: string; domains?: UserCacheDomain[]; at?: number } | null;
      if (!p?.userId || !Array.isArray(p.domains) || !p.domains.length || !this.server) return;
      // Strictly room-scoped to the single target user — zero cross-user leakage.
      this.emit(p.userId, 'user:invalidate', { domains: p.domains, at: p.at ?? Date.now() });
    };
    this.unsubUserBus?.();
    runtimeMetrics.userBus.on('invalidate', deliverUserInvalidate);
    this.unsubUserBus = () => runtimeMetrics.userBus.off('invalidate', deliverUserInvalidate);
    if (!this.userRedisSubscribed && typeof this.redis?.subscribe === 'function') {
      this.userRedisSubscribed = true;
      await this.redis.subscribe('user:invalidate', deliverUserInvalidate);
    }
    if (process.env.NODE_ENV !== 'test') {
      // Keep stale crashed-instance sweep well above Neon's 5m autosuspend threshold when idle.
      this.sweeper = setInterval(() => void sweep(), 30 * 60_000);
      this.sweeper.unref?.();
      this.matcher = new AdaptiveScheduler({
        name: 'duels-matchmake',
        baseIntervalMs: 1_000,
        maxIdleIntervalMs: 1_800_000,
        initialDelayMs: 5_000,
        wakeKey: 'duels-matchmake',
        redis: this.redis,
        run: () => this.matchmake(),
      });
      this.matcher.start();
    }
  }

  onModuleDestroy() {
    this.unsubRoomCancelled?.();
    this.unsubRoomUpdated?.();
    this.unsubRoomLobby?.();
    this.unsubUserBus?.();
    this.matcher?.stop();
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
          const [user, revoked] = await Promise.all([
            this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, status: true, deletedAt: true } }),
            typeof this.redis?.getJson === 'function' ? this.redis.getJson(`revoked:user:${payload.sub}`).catch(() => null) : Promise.resolve(null),
          ]);
          if (!user || user.status !== 'ACTIVE' || user.deletedAt || revoked) throw new Error('inactive');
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
    if (paidRoom) {
      const state = typeof this.paid.roomStateFor === 'function' ? await this.paid.roomStateFor(userId, paidRoom.id).catch(() => null) : null;
      this.emit(userId, 'paid:matched', {
        roomId: paidRoom.id,
        duelId: paidRoom.duelId,
        startsAt: state?.startsAt ?? (paidRoom as { startsAt?: Date | null }).startsAt?.toISOString() ?? null,
        readyBy: state?.readyBy ?? paidRoom.readyBy?.toISOString() ?? null,
        teamSize: state?.teamSize ?? playersToTeamSize((paidRoom as { teamSize?: number }).teamSize ?? 1),
        seats: state?.seats,
      });
      wakeBackgroundJob('duels-matchmake', this.redis);
    } else if (typeof this.paid.waitingRoomFor === 'function' && (await this.paid.waitingRoomFor(userId))) {
      wakeBackgroundJob('duels-matchmake', this.redis);
    }
  }

  handleDisconnect(socket: Socket) {
    const userId = socket.data.userId as string | undefined;
    if (!userId) return;
    const n = (this.online.get(userId) ?? 1) - 1;
    if (n <= 0) {
      this.online.delete(userId);
      this.queue.delete(userId);
      this.hostWaiting.delete(userId);
      void this.prisma.matchmakingQueueEntry?.deleteMany({ where: { userId } }).catch(() => undefined);
    } else this.online.set(userId, n);
  }

  private emit(userId: string | null, event: string, data: unknown) {
    if (userId) this.server.to(`user:${userId}`).emit(event, data);
  }

  @SubscribeMessage('paid:subscribe_room')
  async subscribePaidRoom(@ConnectedSocket() socket: Socket, @MessageBody() body: { roomId?: string }) {
    const userId = socket.data.userId as string | undefined;
    if (!userId || !body?.roomId || typeof body.roomId !== 'string' || body.roomId.length > 80) {
      return { ok: false };
    }
    const room = await this.prisma.duelRoom.findUnique({
      where: { id: body.roomId },
      select: {
        id: true,
        status: true,
        playerAId: true,
        playerBId: true,
        seats: { select: { userId: true } },
      },
    }).catch(() => null);
    if (!room) return { ok: false };
    const isMember =
      room.playerAId === userId ||
      room.playerBId === userId ||
      room.seats.some((p) => p.userId === userId);
    if (!isMember && !['OPEN', 'WAITING'].includes(room.status)) {
      return { ok: false, error: 'forbidden' };
    }
    await socket.join(`paid_room:${room.id}`);
    return { ok: true };
  }

  @SubscribeMessage('paid:unsubscribe_room')
  async unsubscribePaidRoom(@ConnectedSocket() socket: Socket, @MessageBody() body: { roomId?: string }) {
    if (body?.roomId && typeof body.roomId === 'string') {
      await socket.leave(`paid_room:${body.roomId}`);
    }
    return { ok: true };
  }

  @SubscribeMessage('paid:subscribe_category')
  async subscribePaidCategory(@ConnectedSocket() socket: Socket, @MessageBody() body: { categoryId?: string }) {
    if (body?.categoryId && typeof body.categoryId === 'string') {
      await socket.join(`paid_category:${body.categoryId}`);
      return { ok: true };
    }
    return { ok: false };
  }

  @SubscribeMessage('paid:unsubscribe_category')
  async unsubscribePaidCategory(@ConnectedSocket() socket: Socket, @MessageBody() body: { categoryId?: string }) {
    if (body?.categoryId && typeof body.categoryId === 'string') {
      await socket.leave(`paid_category:${body.categoryId}`);
    }
    return { ok: true };
  }

  // ------------------------------------------------------------- Matchmaking

  @SubscribeMessage('queue:join')
  async joinQueue(
    @ConnectedSocket() socket: Socket,
    @MessageBody()
    body: {
      examId?: string | null;
      subjectId?: string | null;
      chapterId?: string | null;
      topicId?: string | null;
      subtopicId?: string | null;
      difficulty?: Difficulty | null;
      language?: 'EN' | 'HI' | 'BILINGUAL' | null;
      format?: DuelFormat | null;
      questionCount?: number | null;
    },
  ) {
    const userId = socket.data.userId as string;
    try {
      await this.duels.ensureEnabled(userId);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    if (this.userDuel.has(userId)) {
      this.sendState(userId, this.userDuel.get(userId)!);
      return { ok: true, resumed: true };
    }

    const reqLang = body?.language ?? 'EN';
    const prismaLang: Language = reqLang === 'HI' || reqLang === 'BILINGUAL' ? 'HI' : 'EN';
    const format: DuelFormat = body?.format ?? (body?.topicId ? 'TOPIC_BATTLE' : body?.chapterId ? 'CHAPTER_BATTLE' : body?.subjectId ? 'SUBJECT_BATTLE' : body?.examId ? 'EXAM_BATTLE' : 'QUICK_BATTLE');

    if (this.questionSelection) {
      const avail = await this.questionSelection.getAvailability({
        examId: body?.examId ?? null,
        subjectId: body?.subjectId ?? null,
        chapterId: body?.chapterId ?? null,
        topicId: body?.topicId ?? null,
        subtopicId: body?.subtopicId ?? null,
        difficulty: body?.difficulty ?? null,
        language: reqLang,
        format,
      });
      const needed = body?.questionCount ?? avail.minRequired;
      if (avail.eligibleCount < needed) {
        return {
          ok: false,
          error: avail.shortfallReasonEn ?? 'Insufficient verified questions for these filters.',
          availability: avail,
        };
      }
    }

    const [u, subjRating] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { duelRating: true } }),
      body?.subjectId ? this.duels.subjectRatingFor(userId, body.subjectId) : Promise.resolve(null),
    ]);
    const matchRating = subjRating ?? u.duelRating;

    const entry: QueueEntry = {
      userId,
      examId: body?.examId ?? null,
      subjectId: body?.subjectId ?? null,
      chapterId: body?.chapterId ?? null,
      topicId: body?.topicId ?? null,
      subtopicId: body?.subtopicId ?? null,
      difficulty: body?.difficulty ?? null,
      language: prismaLang,
      format,
      questionCount: body?.questionCount ?? null,
      rating: u.duelRating,
      matchRating,
      joinedAt: Date.now(),
    };
    this.queue.set(userId, entry);
    wakeBackgroundJob('duels-matchmake', this.redis);
    void this.prisma.matchmakingQueueEntry
      ?.upsert({
        where: { userId },
        create: {
          userId,
          examId: entry.examId,
          subjectId: entry.subjectId,
          chapterId: entry.chapterId,
          topicId: entry.topicId,
          subtopicId: entry.subtopicId,
          difficulty: entry.difficulty,
          language: entry.language,
          format: entry.format,
          rating: entry.rating,
          subjectRating: entry.matchRating,
          status: 'SEARCHING',
        },
        update: {
          examId: entry.examId,
          subjectId: entry.subjectId,
          chapterId: entry.chapterId,
          topicId: entry.topicId,
          subtopicId: entry.subtopicId,
          difficulty: entry.difficulty,
          language: entry.language,
          format: entry.format,
          rating: entry.rating,
          subjectRating: entry.matchRating,
          joinedAt: new Date(entry.joinedAt),
          status: 'SEARCHING',
        },
      })
      .catch(() => undefined);
    return { ok: true };
  }

  @SubscribeMessage('queue:leave')
  leaveQueue(@ConnectedSocket() socket: Socket) {
    const userId = socket.data.userId as string;
    this.queue.delete(userId);
    void this.prisma.matchmakingQueueEntry?.deleteMany({ where: { userId } }).catch(() => undefined);
    return { ok: true };
  }

  @SubscribeMessage('queue:start_ghost')
  async startGhostFromQueue(@ConnectedSocket() socket: Socket) {
    const userId = socket.data.userId as string;
    const entry = this.queue.get(userId);
    if (!entry || !this.competeService) return { ok: false, error: 'Queue entry not found' };
    const formats = await this.config.get('compete.formats').catch(() => null);
    if (!formats?.ghost?.enabled) return { ok: false, error: 'Ghost battles are disabled' };

    const candidate = await this.competeService.findGhostCandidate({
      examId: entry.examId,
      subjectId: entry.subjectId,
      chapterId: entry.chapterId,
      topicId: entry.topicId,
      excludeUserId: userId,
    });
    if (!candidate) return { ok: false, error: 'No recorded opponent match available for this category' };

    this.queue.delete(userId);
    void this.prisma.matchmakingQueueEntry?.deleteMany({ where: { userId } }).catch(() => undefined);
    const pa = await this.player(userId, COLORS[0], entry.subjectId);
    const pb: Player = {
      userId: null,
      pid: pseudoId(),
      name: candidate.opponentName,
      rating: candidate.opponentRating,
      color: COLORS[1],
      avatarUrl: candidate.opponentAvatarUrl,
    };
    const started = await this.start({ A: pa, B: pb }, 'RANKED', entry.examId, null, undefined, undefined, {
      subjectId: entry.subjectId,
      chapterId: entry.chapterId,
      topicId: entry.topicId,
      subtopicId: entry.subtopicId,
      difficulty: entry.difficulty,
      language: entry.language,
      format: 'GHOST_BATTLE',
      ranked: formats.ghost.affectsRating,
      isGhost: true,
      ghostSourceDuelId: candidate.sourceDuelId,
      presetQuestions: candidate.questionSnapshots,
      ghostAnswers: candidate.answers,
    });
    return { ok: started };
  }

  /** Coin-duel rooms with full sides (human or allowed 1v1 bot): announce readiness, wait for scheduled startsAt if set, and start once online. */
  private async startPaidRooms(): Promise<number> {
    const rooms = await this.paid.matchedRooms();
    const matchedIds = new Set(rooms.map((r) => r.id));
    for (const id of this.paidAnnounced) {
      if (!matchedIds.has(id)) this.paidAnnounced.delete(id);
    }
    const nowMs = Date.now();
    for (const r of rooms) {
      if (!r.duelId || this.live.has(r.duelId)) continue;
      const roomExtras = r as typeof r & {
        teamSize?: number;
        startsAt?: Date | null;
        seats?: Array<{ cycle: number; side: string; slotNumber: number; userId: string | null; botPersonaId: string | null }>;
      };
      const teamSize = Math.max(1, Math.min(4, roomExtras.teamSize ?? 1));
      const seats =
        roomExtras.seats
          ? roomExtras.seats.filter((seat) => seat.cycle === r.cycle)
          : this.prisma.duelRoomSeat
            ? await this.prisma.duelRoomSeat
                .findMany({ where: { roomId: r.id, cycle: r.cycle }, orderBy: { slotNumber: 'asc' } })
                .catch(() => [])
            : [];

      const sideAIds =
        seats.length > 0
          ? seats.filter((s) => s.side === 'A' && s.userId).map((s) => s.userId!)
          : r.playerAId
            ? [r.playerAId]
            : [];
      const sideBIds =
        seats.length > 0
          ? seats.filter((s) => s.side === 'B' && s.userId).map((s) => s.userId!)
          : r.playerBId
            ? [r.playerBId]
            : [];
      const isBot = teamSize === 1 && sideAIds.length === 1 && sideBIds.length === 0 && !!r.botPersonaId;
      // Scheduled rooms reach MATCHED only after the service validates the minimum human roster.
      const minimum = roomExtras.startsAt && teamSize > 1 ? 1 : teamSize;
      if (sideAIds.length < minimum || (!isBot && sideBIds.length < minimum)) continue;

      const humanIds = [...sideAIds, ...sideBIds];
      if (!this.paidAnnounced.has(r.id)) {
        this.paidAnnounced.add(r.id);
        for (const uid of humanIds) {
          this.emit(uid, 'paid:matched', {
            roomId: r.id,
            duelId: r.duelId,
            startsAt: roomExtras.startsAt?.toISOString() ?? null,
            teamSize: playersToTeamSize(teamSize),
          });
        }
      }

      // Scheduled rooms must wait until their configured opening time before launching the live match.
      if (roomExtras.startsAt && roomExtras.startsAt.getTime() > nowMs) continue;

      if (humanIds.some((uid) => !this.online.has(uid))) continue;

      const duel = await this.prisma.duel.findUnique({ where: { id: r.duelId } });
      if (!duel || duel.status !== 'WAITING') continue;

      const loadSide = (ids: string[], side: Side) => Promise.all(ids.map(async (uid, idx) => {
        const offset = side === 'A' ? 0 : teamSize;
        const player = await this.player(uid, COLORS[(offset + idx) % COLORS.length], duel.subjectId);
        const slotNumber = seats.find((seat) => seat.userId === uid)?.slotNumber ?? offset + idx + 1;
        return { ...player, side, slotNumber };
      }));
      const sideAPlayers: Player[] = await loadSide(sideAIds, 'A');
      let sideBPlayers: Player[];
      let botInfo: { botPersonaId: string; botRating: number } | undefined;

      if (isBot) {
        const bot = await this.prisma.botPersona.findUnique({ where: { id: r.botPersonaId! } });
        if (!bot) {
          await this.paid.cancelRoom(r.id, 'Opponent is unavailable').catch(() => undefined);
          this.paidAnnounced.delete(r.id);
          for (const uid of humanIds) {
            this.emit(uid, 'queue:error', { message: 'Opponent is unavailable. Your entry was refunded.' });
          }
          continue;
        }
        const botRating = duel.botRating ?? sideAPlayers[0]?.rating ?? 1200;
        sideBPlayers = [{ userId: null, pid: pseudoId(), name: bot.name, rating: botRating, color: bot.color, side: 'B', slotNumber: 2 }];
        botInfo = { botPersonaId: bot.id, botRating };
      } else {
        sideBPlayers = await loadSide(sideBIds, 'B');
        const replacements = seats.filter((seat) => !seat.userId && seat.botPersonaId);
        if (replacements.length) {
          const [personas, botConfig] = await Promise.all([
            this.prisma.botPersona.findMany({ where: { id: { in: replacements.map((seat) => seat.botPersonaId!) } } }),
            this.config.get('duels.bots'),
          ]);
          const byId = new Map(personas.map((persona) => [persona.id, persona]));
          for (const seat of replacements) {
            const bot = byId.get(seat.botPersonaId!);
            if (!bot || !bot.active || !botConfig.paidEnabled) continue;
            const side = seat.side === 'A' ? 'A' : 'B';
            const teammates = side === 'A' ? sideAPlayers : sideBPlayers;
            const target = teammates[0].rating;
            const rating = botConfig.paidAdaptiveToPlayerRating
              ? Math.max(100, target + Math.round((Math.random() - 0.5) * 100))
              : Math.round(bot.ratingMin + Math.random() * (bot.ratingMax - bot.ratingMin));
            teammates.push({ userId: null, pid: pseudoId(), name: bot.name, color: bot.color, rating,
              replacementBotId: bot.id, side, slotNumber: seat.slotNumber });
          }
        }
      }

      await this.start(
        { A: sideAPlayers[0], B: sideBPlayers[0] },
        'PAID',
        duel.examId,
        null,
        botInfo,
        duel.id,
        {
          teamSize,
          playersBySide: { A: sideAPlayers, B: sideBPlayers },
          subjectId: duel.subjectId,
          chapterId: duel.chapterId,
          topicId: duel.topicId,
          subtopicId: duel.subtopicId,
          difficulty: duel.difficulty,
          language: duel.language,
          format: duel.format,
          ranked: duel.ranked,
          questionCount: duel.questionCount,
          secondsPerQuestion: duel.secondsPerQuestion,
        },
        r.id,
      );
      this.paidAnnounced.delete(r.id);
    }
    return rooms.length;
  }

  /**
   * Keep the existing bot fallback for instant 1v1 duels. Scheduled team replacements are selected at kickoff.
   */
  private async fillPaidRoomsWithBots(): Promise<number> {
    const [bots, paidPolicy, walletSettings] = await Promise.all([
      this.config.get('duels.bots'),
      this.config.get('duels.paid'),
      this.config.get('wallet.settings').catch(() => null),
    ]);
    if (!bots.paidEnabled || !paidPolicy.enabled) return 0;

    const now = Date.now();
    const nowDate = new Date(now);
    const waitThreshold = new Date(now - bots.paidWaitSecondsBeforeBot * 1000);
    const readySeconds = Math.max(15, paidPolicy.readySeconds ?? 90);
    const coinValuePaise = Math.max(1, Number((walletSettings as { coinValuePaise?: number } | null)?.coinValuePaise ?? 10));

    const waitingRooms = await this.prisma.duelRoom.findMany({
      where: {
        status: 'WAITING',
        teamSize: 1,
        startsAt: null,
        playerAId: { not: null },
        playerBId: null,
        botPersonaId: null,
        updatedAt: { lte: waitThreshold },
        OR: [{ waitingUntil: null }, { waitingUntil: { gt: nowDate } }],
      },
      include: {
        offer: {
          select: {
            id: true,
            examId: true,
            subjectId: true,
            chapterId: true,
            topicId: true,
            subtopicId: true,
            difficulty: true,
            language: true,
            format: true,
            entryCoins: true,
            questionCount: true,
            secondsPerQuestion: true,
          },
        },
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

        if (tx.duelRoomSeat) {
          await tx.duelRoomSeat
            .create({
              data: {
                roomId: r.id,
                cycle: r.cycle,
                side: 'B',
                slotNumber: 2,
                botPersonaId: chosenBot.id,
              },
            })
            .catch(() => undefined);
        }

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
            teamSize: 1,
            examId: r.offer.examId,
            subjectId: r.offer.subjectId,
            chapterId: r.offer.chapterId,
            topicId: r.offer.topicId,
            subtopicId: r.offer.subtopicId,
            difficulty: r.offer.difficulty,
            language: r.offer.language ?? 'EN',
            format: r.offer.format ?? 'QUICK_BATTLE',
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
        this.emit(r.playerAId, 'paid:matched', { roomId: r.id, duelId: claimed.id, teamSize: '1vs1' });
      }
    }
    return waitingRooms.length;
  }

  private async matchmake(): Promise<ScheduleHint> {
    if (this.matching) return { active: true };
    this.matching = true;
    try {
      const nowMs = Date.now();
      // One lightweight indexed query inspects both MATCHED & WAITING paid rooms before touching config or starting rooms.
      const pendingPaidRooms =
        (await this.prisma.duelRoom
          ?.findMany({
            where: { status: { in: ['WAITING', 'MATCHED'] } },
            select: {
              id: true,
              status: true,
              teamSize: true,
              startsAt: true,
              updatedAt: true,
              waitingUntil: true,
              playerBId: true,
              botPersonaId: true,
            },
            take: 200,
          })
          .catch(() => [])) ?? [];
      const hasMatched = pendingPaidRooms.some((r) => r.status === 'MATCHED') || this.paidAnnounced.size > 0;
      const openWaiting = pendingPaidRooms.filter(
        (r) =>
          r.status === 'WAITING' &&
          !r.playerBId &&
          !r.botPersonaId &&
          !r.startsAt &&
          (r.teamSize ?? 1) === 1,
      );

      const matchedCount = hasMatched
        ? await this.startPaidRooms().catch((e) => {
            this.logger.error(`paid rooms: ${(e as Error).message}`);
            return 0;
          })
        : 0;

      const scheduledMatchedStarts = pendingPaidRooms
        .filter((r) => r.status === 'MATCHED' && r.startsAt && r.startsAt.getTime() > nowMs)
        .map((r) => r.startsAt!.getTime());
      let nextScheduledDelayMs: number | undefined;
      if (scheduledMatchedStarts.length > 0) {
        nextScheduledDelayMs = Math.max(500, Math.min(60_000, Math.min(...scheduledMatchedStarts) - nowMs));
      }

      let waitingPaidCount = 0;
      let nextPaidBotDelayMs: number | undefined;
      if (openWaiting.length > 0) {
        const [botsCfg, paidPolicy] = await Promise.all([
          this.config.get('duels.bots'),
          this.config.get('duels.paid'),
        ]);
        if (botsCfg.paidEnabled && paidPolicy.enabled) {
          const dueThresholdMs = nowMs - botsCfg.paidWaitSecondsBeforeBot * 1000;
          const anyDue = openWaiting.some((r) => r.updatedAt.getTime() <= dueThresholdMs);
          if (anyDue) {
            waitingPaidCount = await this.fillPaidRoomsWithBots().catch((e) => {
              this.logger.error(`fill paid bots: ${(e as Error).message}`);
              return 0;
            });
            // If due rooms remained unfilled (e.g. reconnect race or frequency roll), recheck promptly instead of 30m idle backoff.
            if (waitingPaidCount === 0) {
              nextPaidBotDelayMs = botsCfg.paidFrequencyPercent > 0 ? 2_000 : 15_000;
            }
          } else {
            const earliestFillAt = Math.min(...openWaiting.map((r) => r.updatedAt.getTime() + botsCfg.paidWaitSecondsBeforeBot * 1000));
            nextPaidBotDelayMs = Math.max(1_000, Math.min(60_000, earliestFillAt - nowMs));
          }
        }
      }

      if (!this.queue.size) {
        if (nextScheduledDelayMs !== undefined || nextPaidBotDelayMs !== undefined) {
          const nextDelay = Math.min(nextScheduledDelayMs ?? Infinity, nextPaidBotDelayMs ?? Infinity);
          return { active: true, nextDelayMs: nextDelay };
        }
        if (matchedCount > 0 || waitingPaidCount > 0) return { active: true };
        return { active: false };
      }
      const [s, bots, formatsCfg] = await Promise.all([
        this.duels.settings(),
        this.config.get('duels.bots'),
        this.config.get('compete.formats').catch(() => null),
      ]);
      const now = Date.now();
      const entries = [...this.queue.values()].sort((a, b) => a.joinedAt - b.joinedAt);
      const used = new Set<string>();
      const broadenDelaySec = formatsCfg?.broadenSuggestionDelaySeconds ?? 18;

      const compatible = (a: QueueEntry, b: QueueEntry) =>
        (a.examId ?? null) === (b.examId ?? null) &&
        (a.subjectId ?? null) === (b.subjectId ?? null) &&
        (a.chapterId ?? null) === (b.chapterId ?? null) &&
        (a.topicId ?? null) === (b.topicId ?? null) &&
        (a.subtopicId ?? null) === (b.subtopicId ?? null) &&
        (a.difficulty ?? null) === (b.difficulty ?? null) &&
        a.language === b.language &&
        a.format === b.format;

      for (const a of entries) {
        if (used.has(a.userId)) continue;
        const waited = (now - a.joinedAt) / 1000;
        const windowA = s.ratingWindow + s.ratingWindowGrowthPerSecond * waited;
        let best: QueueEntry | null = null;
        for (const b of entries) {
          if (b.userId === a.userId || used.has(b.userId) || !compatible(a, b)) continue;
          const windowB = s.ratingWindow + s.ratingWindowGrowthPerSecond * ((now - b.joinedAt) / 1000);
          const diff = Math.abs(a.matchRating - b.matchRating);
          if (diff <= Math.max(windowA, windowB) && (!best || diff < Math.abs(a.matchRating - best.matchRating))) best = b;
        }
        if (best) {
          used.add(a.userId).add(best.userId);
          this.queue.delete(a.userId);
          this.queue.delete(best.userId);
          void this.prisma.matchmakingQueueEntry?.deleteMany({ where: { userId: { in: [a.userId, best.userId] } } }).catch(() => undefined);
          void this.prisma.userTelemetryEvent?.createMany({
            data: [
              { userId: a.userId, eventType: 'duel_matchmaking_wait', route: '/duels/play', durationMs: Math.round(now - a.joinedAt) },
              { userId: best.userId, eventType: 'duel_matchmaking_wait', route: '/duels/play', durationMs: Math.round(now - best.joinedAt) },
            ],
          }).catch(() => undefined);
          void this.startHumanDuel(a, best);
        } else if (bots.enabled && waited >= bots.waitSecondsBeforeBot) {
          // CRITICAL INVARIANT: Automatic bot takeover preserved identically after configured wait time.
          used.add(a.userId);
          this.queue.delete(a.userId);
          void this.prisma.matchmakingQueueEntry?.deleteMany({ where: { userId: a.userId } }).catch(() => undefined);
          void this.startBotDuel(a, bots.adaptiveToPlayerRating);
        } else {
          if (!a.alternativesSent && waited >= broadenDelaySec && waited < bots.waitSecondsBeforeBot) {
            a.alternativesSent = true;
            void this.emitAlternatives(a, Boolean(formatsCfg?.ghost?.enabled)).catch(() => undefined);
          }
          this.emit(a.userId, 'queue:searching', {
            waitedSec: Math.floor(waited),
            format: a.format,
            ratingWindow: Math.round(windowA),
          });
        }
      }
      return { active: true };
    } finally {
      this.matching = false;
    }
  }

  private async emitAlternatives(a: QueueEntry, ghostEnabled: boolean) {
    let broaderScope = null;
    if (this.questionSelection && (a.subtopicId || a.topicId || a.chapterId || a.subjectId)) {
      const avail = await this.questionSelection.getAvailability({
        examId: a.examId,
        subjectId: a.subjectId,
        chapterId: a.chapterId,
        topicId: a.topicId,
        subtopicId: a.subtopicId,
        language: a.language,
      });
      broaderScope = avail.suggestedBroaderScope;
    }
    const ghostCandidate = ghostEnabled && this.competeService
      ? await this.competeService.findGhostCandidate({
          examId: a.examId,
          subjectId: a.subjectId,
          chapterId: a.chapterId,
          topicId: a.topicId,
          excludeUserId: a.userId,
        })
      : null;
    if (broaderScope || ghostCandidate) {
      this.emit(a.userId, 'queue:alternatives', {
        broaderScope,
        ghostAvailable: Boolean(ghostCandidate),
        ghostOpponentName: ghostCandidate?.opponentName ?? null,
      });
    }
  }

  private async player(userId: string, color: string, subjectId?: string | null): Promise<Player> {
    const [d, subjRating] = await Promise.all([
      this.duels.displayName(userId),
      subjectId ? this.duels.subjectRatingFor(userId, subjectId) : Promise.resolve(null),
    ]);
    return {
      userId,
      pid: userId,
      name: d.name,
      rating: subjRating ?? d.rating,
      color,
      avatarUrl: d.avatarUrl,
      frameColor: d.frameColor,
      titleEn: d.titleEn,
      titleHi: d.titleHi,
      isProvisional: d.isProvisional,
    };
  }

  private async startHumanDuel(a: QueueEntry, b: QueueEntry) {
    const [pa, pb] = await Promise.all([
      this.player(a.userId, COLORS[0], a.subjectId),
      this.player(b.userId, COLORS[1], b.subjectId),
    ]);
    await this.start({ A: pa, B: pb }, 'RANKED', a.examId, null, undefined, undefined, {
      subjectId: a.subjectId,
      chapterId: a.chapterId,
      topicId: a.topicId,
      subtopicId: a.subtopicId,
      difficulty: a.difficulty,
      language: a.language,
      format: a.format,
      questionCount: a.questionCount ?? undefined,
      ranked: true,
    });
  }

  private async startBotDuel(a: QueueEntry, adaptive: boolean) {
    const pa = await this.player(a.userId, COLORS[0], a.subjectId);
    const bot = await this.duels.randomPersona(pa.rating, adaptive);
    if (!bot) {
      this.emit(a.userId, 'queue:error', { message: 'No opponents are available right now. Please try again shortly.' });
      return;
    }
    const pb: Player = { userId: null, pid: pseudoId(), name: bot.persona.name, rating: bot.rating, color: bot.persona.color };
    await this.start({ A: pa, B: pb }, 'RANKED', a.examId, null, { botPersonaId: bot.persona.id, botRating: bot.rating }, undefined, {
      subjectId: a.subjectId,
      chapterId: a.chapterId,
      topicId: a.topicId,
      subtopicId: a.subtopicId,
      difficulty: a.difficulty,
      language: a.language,
      format: a.format,
      questionCount: a.questionCount ?? undefined,
      ranked: true,
    });
  }

  // ------------------------------------------------------------- Duel lifecycle

  private async start(
    players: Record<Side, Player>,
    mode: Duel['mode'],
    examId: string | null,
    rematchOfId: string | null,
    bot?: { botPersonaId: string; botRating: number },
    existingId?: string,
    scope?: DuelScope,
    paidRoomId?: string,
  ): Promise<boolean> {
    try {
      const [global, formatsCfg] = await Promise.all([
        this.duels.settings(),
        this.config.get('compete.formats').catch(() => null),
      ]);
      const planned = existingId
        ? await this.prisma.duel.findUnique({
            where: { id: existingId },
            select: {
              questionCount: true,
              secondsPerQuestion: true,
              examId: true,
              subjectId: true,
              chapterId: true,
              topicId: true,
              subtopicId: true,
              difficulty: true,
              language: true,
              format: true,
              ranked: true,
            },
          })
        : null;

      const effectiveFormat = scope?.format ?? planned?.format ?? 'QUICK_BATTLE';
      const fmtRule = formatsCfg?.formats?.find((f) => f.key === effectiveFormat);
      const effectiveSubjectId = scope?.subjectId !== undefined ? scope.subjectId : (planned?.subjectId ?? null);
      const effectiveChapterId = scope?.chapterId !== undefined ? scope.chapterId : (planned?.chapterId ?? null);
      const effectiveTopicId = scope?.topicId !== undefined ? scope.topicId : (planned?.topicId ?? null);
      const effectiveSubtopicId = scope?.subtopicId !== undefined ? scope.subtopicId : (planned?.subtopicId ?? null);
      const effectiveDifficulty = scope?.difficulty !== undefined ? scope.difficulty : (planned?.difficulty ?? null);
      const effectiveLanguage = (scope?.language ?? planned?.language ?? 'EN') as Language;
      const effectiveRanked = scope?.ranked ?? planned?.ranked ?? (mode === 'RANKED' || mode === 'FRIEND');

      const s = {
        ...global,
        questionCount: planned?.questionCount ?? scope?.questionCount ?? fmtRule?.questionCount ?? global.questionCount,
        secondsPerQuestion: planned?.secondsPerQuestion ?? scope?.secondsPerQuestion ?? fmtRule?.secondsPerQuestion ?? global.secondsPerQuestion,
        pointsCorrect: scope?.pointsCorrect ?? fmtRule?.pointsCorrect ?? global.pointsCorrect,
        maxSpeedBonus: scope?.maxSpeedBonus ?? fmtRule?.maxSpeedBonus ?? global.maxSpeedBonus,
      };
      const playersBySide = scope?.playersBySide ?? { A: [players.A], B: [players.B] };
      const teamSize = Math.max(1, Math.min(4, scope?.teamSize ?? Math.max(playersBySide.A.length, playersBySide.B.length)));
      const normalizedBySide: { A: Player[]; B: Player[] } = {
        A: playersBySide.A.map((p, idx) => ({ ...p, side: 'A', slotNumber: p.slotNumber ?? idx + 1 })),
        B: playersBySide.B.map((p, idx) => ({ ...p, side: 'B', slotNumber: p.slotNumber ?? teamSize + idx + 1 })),
      };
      const allHumans = [...normalizedBySide.A, ...normalizedBySide.B].filter((p) => Boolean(p.userId)).map((p) => p.userId!);

      const hasBots = Boolean(bot) || [...normalizedBySide.A, ...normalizedBySide.B].some((player) => player.replacementBotId);
      const botSeed = hasBots ? randomUUID() : null;
      const questions = scope?.presetQuestions?.length
        ? scope.presetQuestions
        : await this.duels.pickQuestions(planned?.examId ?? examId, s.questionCount, {
            subjectId: effectiveSubjectId,
            chapterId: effectiveChapterId,
            topicId: effectiveTopicId,
            subtopicId: effectiveSubtopicId,
            difficulty: effectiveDifficulty,
            language: effectiveLanguage,
            format: effectiveFormat,
            userIds: allHumans,
            allowNumeric: !hasBots, // Keep numeric support cleanly on human/ghost/format matches; botAnswer supports options reliably
          });

      const data = {
        mode,
        format: effectiveFormat,
        status: 'ACTIVE' as const,
        teamSize,
        examId: planned?.examId ?? examId,
        subjectId: effectiveSubjectId,
        chapterId: effectiveChapterId,
        topicId: effectiveTopicId,
        subtopicId: effectiveSubtopicId,
        difficulty: effectiveDifficulty,
        language: effectiveLanguage === 'HI' ? 'HI' : ('EN' as Language),
        ranked: effectiveRanked,
        isGhost: Boolean(scope?.isGhost),
        ghostSourceDuelId: scope?.ghostSourceDuelId ?? null,
        playerAId: normalizedBySide.A[0].userId!,
        playerBId: normalizedBySide.B[0]?.userId ?? null,
        botPersonaId: bot?.botPersonaId ?? null,
        botRating: bot?.botRating ?? null,
        botSeed,
        paper: questions as never,
        questionSnapshots: questions as never,
        questionCount: questions.length,
        secondsPerQuestion: s.secondsPerQuestion,
        ratingABefore: normalizedBySide.A[0].rating,
        ratingBBefore: normalizedBySide.B[0]?.rating ?? s.startingRating,
        rematchOfId,
        startedAt: new Date(),
      };
      const duel = paidRoomId && existingId
        ? await this.paid.startRoom(paidRoomId, existingId, data)
        : existingId
        ? await this.prisma.duel.update({ where: { id: existingId }, data })
        : await this.prisma.duel.create({ data });
      if (!duel) return false;

      if (this.prisma.duelParticipant && (teamSize > 1 || mode === 'PAID')) {
        const participantData = [
          ...normalizedBySide.A.map((p, idx) => ({
            duelId: duel.id,
            side: 'A',
            slotNumber: p.slotNumber ?? idx + 1,
            userId: p.userId,
            botPersonaId: p.replacementBotId ?? null,
          })),
          ...normalizedBySide.B.map((p, idx) => ({
            duelId: duel.id,
            side: 'B',
            slotNumber: p.slotNumber ?? teamSize + idx + 1,
            userId: p.userId,
            botPersonaId: p.replacementBotId ?? (p.userId ? null : bot?.botPersonaId ?? null),
          })),
        ];
        await this.prisma.duelParticipant
          .createMany({ data: participantData, skipDuplicates: true })
          .catch(() => undefined);
      }

      if (this.questionSelection && !scope?.presetQuestions?.length) {
        void this.questionSelection.recordExposure(
          allHumans,
          questions.map((q) => q.id),
          duel.id,
        );
      }

      let targetOutcome: 'HUMAN_WIN' | 'BOT_WIN' | 'NATURAL' = 'NATURAL';
      if (mode === 'PAID' && teamSize === 1 && !normalizedBySide.B[0]?.userId) {
        const bots = await this.config.get('duels.bots');
        const userWinStreak = players.A.userId ? await this.getStreakCounter(this.paidBotStreakKey(players.A.userId)) : 0;
        const botWinStreak = players.A.userId ? await this.getStreakCounter(this.paidBotLossStreakKey(players.A.userId)) : 0;

        if (bots.paidMaxConsecutiveWins > 0 && userWinStreak >= bots.paidMaxConsecutiveWins) {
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
      const playerScores = new Map<string, number>();
      for (const side of ['A', 'B'] as Side[]) {
        for (const p of normalizedBySide[side]) playerScores.set(playerKeyOf(p, side), 0);
      }

      const live: LiveDuel = {
        duel,
        teamSize,
        questions,
        players: { A: normalizedBySide.A[0], B: normalizedBySide.B[0] },
        playersBySide: normalizedBySide,
        playerScores,
        index: -1,
        qStartedAt: 0,
        answers: new Map(),
        scores: { A: 0, B: 0 },
        timers: [],
        resolving: false,
        finishing: false,
        pendingRecords: new Set(),
        targetOutcome,
        pointsCorrect: s.pointsCorrect,
        maxSpeedBonus: s.maxSpeedBonus,
        ghostAnswers: scope?.ghostAnswers,
      };
      this.live.set(duel.id, live);
      const startsAtIso = new Date(Date.now() + 3500).toISOString();
      const serverNowIso = new Date().toISOString();
      for (const side of ['A', 'B'] as Side[]) {
        const oppDtos = normalizedBySide[other(side)].map((m) => this.dto(m, s.tiers));
        for (const p of normalizedBySide[side]) {
          if (!p.userId) continue;
          const myKey = playerKeyOf(p, side);
          const teammates = normalizedBySide[side]
            .filter((m) => playerKeyOf(m, side) !== myKey)
            .map((m) => this.dto(m, s.tiers));
          this.userDuel.set(p.userId, duel.id);
          this.queue.delete(p.userId);
          this.emit(p.userId, 'duel:matched', {
            duelId: duel.id,
            you: this.dto(p, s.tiers),
            opponent: oppDtos[0],
            teamSize: playersToTeamSize(teamSize),
            yourSide: side,
            teammates,
            opponents: oppDtos,
            questionCount: questions.length,
            secondsPerQuestion: s.secondsPerQuestion,
            startsAt: startsAtIso,
            serverNow: serverNowIso,
            mode,
            format: effectiveFormat,
            ranked: effectiveRanked,
            isGhost: Boolean(duel.isGhost),
            subjectId: duel.subjectId,
          });
        }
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
      const allNotify = scope?.playersBySide ? [...scope.playersBySide.A, ...scope.playersBySide.B] : [players.A, players.B];
      for (const p of allNotify) {
        if (p.userId) this.userDuel.delete(p.userId);
        this.emit(p.userId, 'queue:error', { message });
        if (mode === 'PAID') this.emit(p.userId, 'paid:cancelled', { duelId: existingId ?? null, message });
      }
      return false;
    }
  }

  private dto(p: Player, tiers: { name: string; nameHi: string; minRating: number; color: string }[]): DuelPlayerDto {
    return {
      id: p.pid,
      name: p.name,
      rating: p.rating,
      color: p.color,
      tier: tierFor(p.rating, tiers).tier.name,
      avatarUrl: p.avatarUrl ?? null,
      frameColor: p.frameColor ?? null,
      titleEn: p.titleEn ?? null,
      titleHi: p.titleHi ?? null,
      isProvisional: p.isProvisional,
    };
  }

  private questionDto(l: LiveDuel, i: number): DuelQuestionDto {
    const q = l.questions[i];
    return {
      index: i,
      total: l.questions.length,
      textEn: q.textEn,
      textHi: q.textHi,
      imageUrl: q.imageUrl,
      contentBlocks: q.contentBlocks ?? null,
      contentBlocksHi: q.contentBlocksHi ?? null,
      passage: q.passage ?? null,
      type: q.type ?? 'MCQ_SINGLE',
      options: q.options,
      endsAt: new Date(l.qStartedAt + l.duel.secondsPerQuestion * 1000).toISOString(),
      serverNow: new Date().toISOString(),
    };
  }

  private async ask(duelId: string, i: number) {
    const l = this.live.get(duelId);
    if (!l) return;
    l.index = i;
    l.qStartedAt = Date.now();
    l.resolving = false;
    l.answers.set(i, new Map());
    const q = this.questionDto(l, i);
    for (const p of [...l.playersBySide.A, ...l.playersBySide.B]) {
      if (p.userId) this.emit(p.userId, 'duel:question', q);
    }

    if (l.teamSize === 1 && l.duel.isGhost && l.ghostAnswers) {
      const rec = l.ghostAnswers.find((ga) => ga.questionIndex === i);
      const delay = Math.min(l.duel.secondsPerQuestion * 1000 - 400, Math.max(800, rec?.timeMs ?? Math.round(l.duel.secondsPerQuestion * 500)));
      const label = rec?.selectedLabels[0] ?? null;
      const numericValue = rec?.numericValue ?? null;
      l.timers.push(setTimeout(() => void this.record(duelId, 'B', 'B', i, label, numericValue), delay));
    } else {
      const botPlayers = (['A', 'B'] as const).flatMap((side) =>
        l.playersBySide[side].filter((p) => p.replacementBotId || (l.teamSize === 1 && !p.userId))
          .map((player) => ({ side, player })),
      );
      if (botPlayers.length) {
        const bots = await this.config.get('duels.bots');
        if (l.finishing || !this.live.has(duelId) || l.index !== i) return;
        for (const { side, player } of botPlayers) {
          const qq = l.questions[i];
          const seed = (l.duel.botSeed ?? `${l.duel.id}:${i}`) + (player.replacementBotId ? `:${player.slotNumber}` : '');
          const profileRandom = seededRandom(`${seed}:profile`);
          const questionRandom = seededRandom(`${seed}:question:${i}`);
          const performanceOffset = (profileRandom() - 0.5) * 0.16;

          const isPaid = l.duel.mode === 'PAID';
          const botSettings = isPaid
            ? {
                knowsAnswers: true,
                adaptiveToPlayerRating: bots.paidAdaptiveToPlayerRating,
                accuracyEasy: bots.paidAccuracyEasy,
                accuracyMedium: bots.paidAccuracyMedium,
                accuracyHard: bots.paidAccuracyHard,
                minAnswerSeconds: bots.paidMinAnswerSeconds,
                maxAnswerSeconds: bots.paidMaxAnswerSeconds,
                skipProbability: bots.paidSkipProbability,
              }
            : bots;

          let a = botAnswer(
            { difficulty: qq.difficulty, labels: qq.options.map((o) => o.label), correct: qq.correct },
            botSettings,
            { playerRating: l.players[other(side)].rating, secondsPerQuestion: l.duel.secondsPerQuestion, performanceOffset },
            questionRandom,
          );

          if (isPaid && l.targetOutcome === 'HUMAN_WIN') {
            if (a.label === qq.correct && questionRandom() < 0.6) {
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

          l.timers.push(setTimeout(() => void this.record(duelId, side, playerKeyOf(player, side), i, a.label), a.timeMs));
        }
      }
    }
    l.timers.push(setTimeout(() => void this.resolve(duelId, i), l.duel.secondsPerQuestion * 1000 + 400));
  }

  private findLivePlayer(l: LiveDuel, userId: string): { side: Side; player: Player } | null {
    for (const side of ['A', 'B'] as Side[]) {
      const p = l.playersBySide[side].find((m) => m.userId === userId);
      if (p) return { side, player: p };
    }
    return null;
  }

  @SubscribeMessage('duel:answer')
  answer(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string; index: number; label: string | null; numericValue?: number | null }) {
    const userId = socket.data.userId as string;
    const l = this.live.get(body?.duelId);
    if (!l) return { ok: false, error: 'Duel not active' };
    const found = this.findLivePlayer(l, userId);
    if (!found) return { ok: false, error: 'Not your duel' };
    return this.record(l.duel.id, found.side, playerKeyOf(found.player, found.side), body.index, body.label ?? null, body.numericValue ?? null);
  }

  private async record(duelId: string, side: Side, playerKey: string, index: number, label: string | null, numericValue: number | null = null) {
    const l = this.live.get(duelId);
    if (!l || l.index !== index || l.resolving || l.finishing) return { ok: false, error: 'Question closed' };
    const slot = l.answers.get(index);
    if (!slot || slot.has(playerKey)) return { ok: false, error: slot ? 'Already answered' : 'Question closed' };
    const timeMs = Date.now() - l.qStartedAt;
    if (timeMs > l.duel.secondsPerQuestion * 1000 + 300) return { ok: false, error: 'Time is up' };
    const q = l.questions[index];

    let valid: string | null = null;
    let validNumeric: number | null = null;
    let correct = false;
    if (q.type === 'NUMERIC') {
      validNumeric = typeof numericValue === 'number' && Number.isFinite(numericValue) ? numericValue : null;
      if (validNumeric != null) {
        const res = gradeQuestionAnswer(
          {
            type: 'NUMERIC',
            correctLabels: [],
            correctNumeric: q.correctNumeric ?? null,
            numericTolerance: q.numericTolerance ?? 0,
            answerSpec: q.answerSpec,
          },
          { selectedLabels: [], numericValue: validNumeric },
        );
        correct = Boolean(res.isCorrect);
      }
    } else {
      valid = label && q.options.some((o) => o.label === label) ? label : null;
      correct = valid === q.correct;
    }

    const entry: Answer = { label: valid, numericValue: validNumeric, timeMs, correct, points: 0 };
    slot.set(playerKey, entry);
    const work = (async () => {
      const cfg = await this.duels.settings();
      entry.points = answerPoints(correct, timeMs, {
        pointsCorrect: l.pointsCorrect ?? cfg.pointsCorrect,
        maxSpeedBonus: l.maxSpeedBonus ?? cfg.maxSpeedBonus,
        secondsPerQuestion: l.duel.secondsPerQuestion,
      });
      l.playerScores.set(playerKey, (l.playerScores.get(playerKey) ?? 0) + entry.points);
      const mistakeCategory = !correct
        ? classifyDuelMistake({
            timeMs,
            secondsPerQuestion: l.duel.secondsPerQuestion,
            questionType: q.type ?? null,
            correctNumeric: q.correctNumeric ?? null,
            givenNumeric: validNumeric,
          })
        : null;
      await this.prisma.duelAnswer
        .create({
          data: {
            duelId,
            side,
            userId: l.playersBySide[side].find((player) => playerKeyOf(player, side) === playerKey)?.userId ?? null,
            playerKey,
            questionIndex: index,
            questionId: q.id,
            selectedLabels: valid ? [valid] : [],
            numericValue: validNumeric,
            isCorrect: correct,
            mistakeCategory,
            timeMs,
            points: entry.points,
          },
        })
        .catch(() => undefined);
      for (const opp of l.playersBySide[other(side)]) {
        if (opp.userId) this.emit(opp.userId, 'duel:opponent_answered', { index });
      }
    })();
    l.pendingRecords.add(work);
    try {
      await work;
    } finally {
      l.pendingRecords.delete(work);
    }
    const expectedCount = l.playersBySide.A.length + l.playersBySide.B.length;
    if (slot.size >= expectedCount && !l.resolving && !l.finishing && l.index === index) {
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

    const playerPoints: DuelPlayerRoundPointDto[] = [];
    for (const side of ['A', 'B'] as Side[]) {
      let sideRound = 0;
      for (const p of l.playersBySide[side]) {
        const key = playerKeyOf(p, side);
        const ans = slot.get(key);
        const pts = ans?.points ?? 0;
        sideRound += pts;
        playerPoints.push({
          pid: p.pid,
          name: p.name,
          side,
          points: pts,
          totalScore: l.playerScores.get(key) ?? 0,
          answered: Boolean(ans?.label),
          correct: ans?.correct ?? false,
        });
      }
      l.scores[side] += sideRound;
    }

    for (const side of ['A', 'B'] as Side[]) {
      const oppLead = l.playersBySide[other(side)][0];
      const oppAns = oppLead ? slot.get(playerKeyOf(oppLead, other(side))) : undefined;
      const oppSideRoundPoints = playerPoints.filter((pp) => pp.side === other(side)).reduce((acc, pp) => acc + pp.points, 0);
      for (const p of l.playersBySide[side]) {
        if (!p.userId) continue;
        const myAns = slot.get(playerKeyOf(p, side));
        const res: DuelQuestionResultDto = {
          index,
          correctLabels: [q.correct],
          yourLabels: myAns?.label ? [myAns.label] : [],
          yourPoints: myAns?.points ?? 0,
          opponentLabels: l.teamSize === 1 && oppAns?.label ? [oppAns.label] : [],
          opponentPoints: l.teamSize === 1 ? (oppAns?.points ?? 0) : oppSideRoundPoints,
          scores: { you: l.scores[side], opponent: l.scores[other(side)] },
          teamScores: { A: l.scores.A, B: l.scores.B },
          playerPoints,
        };
        this.emit(p.userId, 'duel:question_result', res);
      }
    }
    l.timers.push(setTimeout(() => (index + 1 < l.questions.length ? void this.ask(duelId, index + 1).catch((e) => this.logger.error(`ask ${duelId}: ${(e as Error).stack}`)) : void this.finish(duelId).catch((e) => this.logger.error(`finish ${duelId}: ${(e as Error).stack}`))), 2500));
  }

  @SubscribeMessage('duel:forfeit')
  async forfeit(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string }) {
    const userId = socket.data.userId as string;
    const l = this.live.get(body?.duelId);
    if (!l || l.finishing || this.finishingDuels.has(l.duel.id)) return { ok: false };
    const found = this.findLivePlayer(l, userId);
    if (!found) return { ok: false };
    // The player/team who forfeits loses: give the opposite side a winning margin.
    l.scores[other(found.side)] = Math.max(l.scores[other(found.side)], l.scores[found.side] + 1);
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

      const participantStats: Array<{
        pid: string;
        name: string;
        userId: string | null;
        side: Side;
        slotNumber: number;
        score: number;
        correctCount: number;
        totalTimeMs: number;
        accuracyPct: number;
      }> = [];
      const totalQuestions = Math.max(1, l.questions.length);
      for (const side of ['A', 'B'] as Side[]) {
        for (const [idx, p] of l.playersBySide[side].entries()) {
          const key = playerKeyOf(p, side);
          let score = 0;
          let correctCount = 0;
          let totalTimeMs = 0;
          for (const roundMap of l.answers.values()) {
            const ans = roundMap.get(key);
            if (!ans) continue;
            score += ans.points;
            totalTimeMs += ans.timeMs;
            if (ans.correct) correctCount += 1;
          }
          participantStats.push({
            pid: p.pid,
            name: p.name,
            userId: p.userId,
            side,
            slotNumber: p.slotNumber ?? (side === 'A' ? idx + 1 : l.teamSize + idx + 1),
            score,
            correctCount,
            totalTimeMs,
            accuracyPct: Math.round((correctCount / totalQuestions) * 1000) / 10,
          });
        }
      }

      const result = await this.duels.finish(l.duel, l.scores.A, l.scores.B, participantStats);
      if (result && l.duel.mode === 'PAID') {
        const isBotDuel = l.teamSize === 1 && !l.players.B.userId && !!l.duel.botPersonaId;
        if (isBotDuel && l.players.A.userId) {
          if (l.scores.A > l.scores.B) {
            await this.incrStreakCounter(this.paidBotStreakKey(l.players.A.userId));
            await this.resetStreakCounter(this.paidBotLossStreakKey(l.players.A.userId));
          } else if (l.scores.B > l.scores.A) {
            await this.resetStreakCounter(this.paidBotStreakKey(l.players.A.userId));
            await this.incrStreakCounter(this.paidBotLossStreakKey(l.players.A.userId));
          }
        } else {
          for (const p of [...l.playersBySide.A, ...l.playersBySide.B]) {
            if (!p.userId) continue;
            await this.resetStreakCounter(this.paidBotStreakKey(p.userId));
            await this.resetStreakCounter(this.paidBotLossStreakKey(p.userId));
          }
        }
      }
      const s = await this.duels.settings();
      // A coin duel is a one-off contest with escrowed entries: no free rematch of it.
      const paidDuel = l.duel.mode === 'PAID';
      const until = paidDuel ? Date.now() : Date.now() + s.rematchWindowSeconds * 1000;
      const rematchScope: DuelScope = {
        teamSize: l.teamSize,
        subjectId: l.duel.subjectId,
        chapterId: l.duel.chapterId,
        topicId: l.duel.topicId,
        subtopicId: l.duel.subtopicId,
        difficulty: l.duel.difficulty,
        language: l.duel.language,
        format: l.duel.format,
        ranked: l.duel.ranked,
        questionCount: l.duel.questionCount,
        secondsPerQuestion: l.duel.secondsPerQuestion,
      };
      if (!paidDuel && l.teamSize === 1) {
        this.rematch.set(duelId, {
          players: l.players,
          mode: l.duel.mode,
          examId: l.duel.examId,
          scope: rematchScope,
          requested: new Set(),
          until,
          botPersonaId: l.duel.botPersonaId,
          botRating: l.duel.botRating,
        });
        const rematchTimer = setTimeout(() => this.rematch.delete(duelId), s.rematchWindowSeconds * 1000 + 1000);
        rematchTimer.unref?.();
      }

      const playerScores = participantStats.map((ps) => ({
        pid: ps.pid,
        name: ps.name,
        side: ps.side,
        score: ps.score,
        accuracyPct: ps.accuracyPct,
      }));
      const paidRaw = result?.paidSettlement ?? null;
      const xpByUser = (result?.xpByUser ?? {}) as Record<string, number>;

      for (const side of ['A', 'B'] as Side[]) {
        const mine = l.scores[side];
        const theirs = l.scores[other(side)];
        const oppDtos = l.playersBySide[other(side)].map((m) => this.dto(m, s.tiers));
        for (const p of l.playersBySide[side]) {
          if (!p.userId) continue;
          this.userDuel.delete(p.userId);
          const before = side === 'A' && l.players.A.userId === p.userId ? (result?.ratedA ?? p.rating) : side === 'B' && l.players.B.userId === p.userId ? (result?.ratedB ?? p.rating) : p.rating;
          const after = side === 'A' && l.players.A.userId === p.userId ? (result?.afterA ?? p.rating) : side === 'B' && l.players.B.userId === p.userId ? (result?.afterB ?? p.rating) : p.rating;
          let paidSettlement: PaidDuelSettlementDto | null = null;
          if (paidRaw) {
            if (paidRaw.winnerSide === 'DRAW') {
              paidSettlement = {
                entryCoins: paidRaw.entryCoins,
                prizeCoins: paidRaw.entryCoins,
                feeCoins: 0,
                netCoins: 0,
                settledAt: paidRaw.settledAt,
                outcomeType: 'DRAW_REFUND',
                reason: 'Same score tie — 100% entry coins refunded',
              };
            } else if (paidRaw.winnerIds.includes(p.userId)) {
              paidSettlement = {
                entryCoins: paidRaw.entryCoins,
                prizeCoins: paidRaw.perWinnerCoins,
                feeCoins: paidRaw.feeCoins,
                netCoins: paidRaw.perWinnerCoins - paidRaw.entryCoins,
                settledAt: paidRaw.settledAt,
                outcomeType: 'WIN',
              };
            } else {
              paidSettlement = {
                entryCoins: paidRaw.entryCoins,
                prizeCoins: 0,
                feeCoins: paidRaw.feeCoins,
                netCoins: -paidRaw.entryCoins,
                settledAt: paidRaw.settledAt,
                outcomeType: 'LOSS',
              };
            }
          }
          const myKey = playerKeyOf(p, side);
          const teammates = l.playersBySide[side]
            .filter((m) => playerKeyOf(m, side) !== myKey)
            .map((m) => this.dto(m, s.tiers));
          const xpEarned = xpByUser[p.userId] ?? (side === 'A' ? (result?.xpA ?? 0) : (result?.xpB ?? 0));
          const dto: DuelFinishedDto = {
            duelId,
            outcome: mine === theirs ? 'DRAW' : mine > theirs ? 'WIN' : 'LOSS',
            scores: { you: mine, opponent: theirs },
            ratingBefore: before,
            ratingAfter: after,
            subjectRatingBefore: side === 'A' ? result?.subjectRatingABefore ?? null : result?.subjectRatingBBefore ?? null,
            subjectRatingAfter: side === 'A' ? result?.subjectRatingAAfter ?? null : result?.subjectRatingBAfter ?? null,
            subjectId: l.duel.subjectId,
            xpEarned,
            isGhost: Boolean(l.duel.isGhost),
            ranked: Boolean(l.duel.ranked),
            format: l.duel.format,
            teamSize: playersToTeamSize(l.teamSize),
            yourSide: side,
            teammates,
            opponents: oppDtos,
            playerScores,
            opponent: oppDtos[0],
            rematchAvailableUntil: new Date(until).toISOString(),
            paidSettlement,
          };
          this.emit(p.userId, 'duel:finished', dto);
        }
      }
    } finally {
      this.finishingDuels.delete(duelId);
    }
  }

  /** Re-send the current state after a reconnect. */
  private async sendState(userId: string, duelId: string) {
    const l = this.live.get(duelId);
    if (!l) return;
    const found = this.findLivePlayer(l, userId);
    if (!found) return;
    const { side, player } = found;
    const s = await this.duels.settings();
    const myKey = playerKeyOf(player, side);
    const teammates = l.playersBySide[side].filter((m) => playerKeyOf(m, side) !== myKey).map((m) => this.dto(m, s.tiers));
    const oppDtos = l.playersBySide[other(side)].map((m) => this.dto(m, s.tiers));
    this.emit(userId, 'duel:matched', {
      duelId,
      you: this.dto(player, s.tiers),
      opponent: oppDtos[0],
      teamSize: playersToTeamSize(l.teamSize),
      yourSide: side,
      teammates,
      opponents: oppDtos,
      questionCount: l.questions.length,
      secondsPerQuestion: l.duel.secondsPerQuestion,
      startsAt: new Date().toISOString(),
      serverNow: new Date().toISOString(),
      mode: l.duel.mode,
      format: l.duel.format,
      ranked: l.duel.ranked,
      isGhost: l.duel.isGhost,
      resumed: true,
      scores: { you: l.scores[side], opponent: l.scores[other(side)] },
    });
    if (l.index >= 0 && !l.resolving) {
      this.emit(userId, 'duel:question', { ...this.questionDto(l, l.index), alreadyAnswered: !!l.answers.get(l.index)?.has(myKey) });
    }
  }

  @SubscribeMessage('duel:state')
  async state(@ConnectedSocket() socket: Socket, @MessageBody() body?: { roomId?: string }) {
    const userId = socket.data.userId as string;
    const id = this.userDuel.get(userId);
    if (id) void this.sendState(userId, id);
    const paidRoom = await this.paid.roomStateFor(userId, body?.roomId).catch(() => null);
    if (paidRoom) {
      this.emit(userId, 'paid:room_state', paidRoom);
      if (paidRoom.status === 'MATCHED' && paidRoom.duelId) {
        this.emit(userId, 'paid:matched', {
          roomId: paidRoom.id,
          duelId: paidRoom.duelId,
          startsAt: paidRoom.startsAt,
          teamSize: paidRoom.teamSize,
        });
      }
    }
    return { active: !!id, duelId: id ?? null, paidRoom };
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
          const freshHuman = await this.player(r.players[side].userId!, r.players[side].color, r.scope.subjectId);
          const players: Record<Side, Player> = side === 'A'
            ? { A: freshHuman, B: r.players.B }
            : { A: r.players.A, B: freshHuman };
          await this.start(
            players,
            r.mode,
            r.examId,
            body.duelId,
            r.botPersonaId ? { botPersonaId: r.botPersonaId, botRating: r.botRating ?? r.players.B.rating } : undefined,
            undefined,
            r.scope,
          );
        })().catch((e) => this.logger.error(`bot rematch failed: ${(e as Error).message}`));
      }, 1500 + Math.random() * 2500);
      return { ok: true, waiting: true };
    }
    if (r.requested.size === 2) {
      this.rematch.delete(body.duelId);
      const [a, b] = await Promise.all([
        this.player(r.players.A.userId!, r.players.A.color, r.scope.subjectId),
        this.player(r.players.B.userId!, r.players.B.color, r.scope.subjectId),
      ]);
      await this.start({ A: a, B: b }, r.mode, r.examId, body.duelId, undefined, undefined, r.scope);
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
    if (!d || d.playerAId !== userId || d.status !== 'WAITING') return { ok: false, error: 'Challenge invite not found or already closed' };
    if (d.expiresAt && d.expiresAt < new Date()) {
      await this.duels.cancelChallenge(userId, d.id).catch(() => undefined);
      return { ok: false, error: 'This invite code has expired' };
    }
    this.hostWaiting.add(userId);
    if (d.playerBId && this.online.has(d.playerBId)) await this.startFriend(d);
    return {
      ok: true,
      code: d.inviteCode,
      opponentJoined: !!d.playerBId,
      questionCount: d.questionCount,
      ranked: d.ranked,
      expiresAt: d.expiresAt?.toISOString() ?? null,
    };
  }

  @SubscribeMessage('challenge:unwait')
  unwaitChallenge(@ConnectedSocket() socket: Socket) {
    const userId = socket.data.userId as string;
    this.hostWaiting.delete(userId);
    return { ok: true };
  }

  @SubscribeMessage('challenge:join')
  async joinChallenge(@ConnectedSocket() socket: Socket, @MessageBody() body: { code: string }) {
    const userId = socket.data.userId as string;
    try {
      const d = await this.duels.joinChallenge(userId, body?.code ?? '');
      if (this.online.has(d.playerAId) && this.hostWaiting.has(d.playerAId)) {
        await this.startFriend(d);
      } else {
        const host = await this.duels.displayName(d.playerAId).catch(() => ({ name: 'Host' }));
        this.emit(userId, 'challenge:joined', { duelId: d.id, waitingForHost: true, hostName: host.name });
      }
      return { ok: true, duelId: d.id };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  @SubscribeMessage('challenge:cancel')
  async cancelChallenge(@ConnectedSocket() socket: Socket, @MessageBody() body: { duelId: string }) {
    const userId = socket.data.userId as string;
    this.hostWaiting.delete(userId);
    const existing = body?.duelId
      ? await this.prisma.duel.findFirst({
          where: { id: body.duelId, playerAId: userId, mode: 'FRIEND', status: 'WAITING' },
          select: { playerBId: true },
        })
      : null;
    const res = await this.duels.cancelChallenge(userId, body?.duelId);
    if (res.ok && existing?.playerBId && this.online.has(existing.playerBId)) {
      this.emit(existing.playerBId, 'queue:error', { message: 'The host cancelled this friend challenge.' });
    }
    return res;
  }

  private async startFriend(d: Duel) {
    if (this.live.has(d.id) || !d.playerBId) return;
    this.hostWaiting.delete(d.playerAId);
    const [a, b] = await Promise.all([
      this.player(d.playerAId, COLORS[0], d.subjectId),
      this.player(d.playerBId, COLORS[1], d.subjectId),
    ]);
    await this.start({ A: a, B: b }, 'FRIEND', d.examId, null, undefined, d.id);
  }
}
