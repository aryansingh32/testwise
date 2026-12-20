import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Prisma, type Attempt, type ProctorSession } from '@prisma/client';
import {
  resolveFeatures,
  type AnswerSpec,
  type AttemptPaperDto,
  type AttemptResultDto,
  type ContentBlock,
  type PaperQuestion,
  type ProctorFeatures,
  type ProctorOptions,
  type QuestionPassageDto,
  type QuestionReview,
  type SaveAnswersInput,
  type SolutionDetails,
  type TestCardDto,
} from '@testwise/shared';
import { randomUUID } from 'crypto';
import { AppConfigService } from '../app-config/app-config.service';
import { AdaptiveScheduler, type ScheduleHint } from '../common/adaptive-scheduler';
import { RedisService } from '../common/redis.service';
import { PrismaService } from '../common/prisma.service';
import { wakeBackgroundJob } from '../common/runtime-metrics';
import { TtlCache } from '../common/ttl-cache';
import { TokensService } from '../common/tokens.service';
import { MissionsService, touchStudyStreak, XpService } from '../engagement/engagement.services';
import { NotificationsService } from '../notifications/notifications.service';
import {
  isAttemptAnswerKeyReleased,
  isMyDuelAnswer,
  mapAttemptToNotebookSource,
  NOTEBOOK_SOURCE_LABELS,
  upsertNotebookMistakeBatch,
  type DiscoveredNotebookOccurrence,
  type QuestionTaxonomyMeta,
} from '../notebook/notebook-sync.helper';
import {
  buildMasteryScopeKey,
  classifyMistake,
  computeMasteryUpdate,
  parseAnswerSpec,
} from '../practice/intelligence.service';
import { remapAnswerSpec, remapSolutionDetails, scorePaper, seededShuffle, type FrozenPaper, type PaperKeyQuestion, type QuestionScore } from './scoring';

const FINISHED = ['SUBMITTED', 'AUTO_SUBMITTED'] as const;

@Injectable()
export class AttemptsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AttemptsService.name);
  private scheduler?: AdaptiveScheduler;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly xp: XpService,
    private readonly notifications: NotificationsService,
    private readonly redis: RedisService,
    private readonly tokens: TokensService,
    @Optional() private readonly missions?: MissionsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.scheduler = new AdaptiveScheduler({
      name: 'auto-submit',
      baseIntervalMs: 15_000,
      maxIdleIntervalMs: 1_800_000,
      initialDelayMs: 15_000,
      lockName: 'job:auto-submit',
      lockTtlMs: 60_000,
      wakeKey: 'auto-submit',
      redis: this.redis,
      run: () => this.autoSubmitDueScheduled(),
    });
    this.scheduler.start();
  }

  onModuleDestroy() {
    this.scheduler?.stop();
  }

  // ------------------------------------------------------------- Paper

  /**
   * The test content is identical for every student; only the shuffle differs. When a tournament opens, thousands of
   * students start within seconds, so the 5-level read is shared (single-flight) for a few seconds. The tree is only
   * read, never mutated (seededShuffle copies).
   */
  private readonly testTrees = new TtlCache(10_000, 100);
  private loadTestTree(testId: string) {
    return this.testTrees.get(testId, () =>
      this.prisma.test.findUniqueOrThrow({
        where: { id: testId },
        include: {
          sections: {
            orderBy: { sortOrder: 'asc' },
            include: {
              questions: {
                orderBy: { sortOrder: 'asc' },
                include: { question: { include: { options: { orderBy: { sortOrder: 'asc' } }, passage: true } } },
              },
            },
          },
        },
      }),
    );
  }

  private async freezePaper(testId: string, seed: string): Promise<FrozenPaper & { test: { shuffleQuestions: boolean } }> {
    const test = await this.loadTestTree(testId);
    const sections = test.sections.map((s) => ({ id: s.id, titleEn: s.titleEn, titleHi: s.titleHi }));
    const questions: PaperKeyQuestion[] = [];
    const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
    for (const s of test.sections) {
      const qs = test.shuffleQuestions ? seededShuffle(s.questions, `${seed}:${s.id}`) : s.questions;
      for (const tq of qs) {
        const q = tq.question as typeof tq.question & {
          contentBlocks?: ContentBlock[] | null;
          passageId?: string | null;
          passage?: QuestionPassageDto | null;
          expectedTimeSec?: number | null;
          answerSpec?: AnswerSpec | null;
          solutionImageUrl?: string | null;
          solutionBlocks?: ContentBlock[] | null;
          solutionDetails?: SolutionDetails | null;
          misconceptionTags?: string[];
        };
        const rawOptions = q.options.map((o) => {
          const opt = o as typeof o & { imageUrl?: string | null; contentBlocks?: ContentBlock[] | null };
          return {
            label: opt.label,
            textEn: opt.textEn,
            textHi: opt.textHi,
            imageUrl: opt.imageUrl ?? null,
            contentBlocks: (opt.contentBlocks ?? null) as ContentBlock[] | null,
          };
        });
        const shuffled = test.shuffleOptions ? seededShuffle(rawOptions, `${seed}:${q.id}`) : rawOptions;
        const oldToNew = new Map<string, string>();
        const options = shuffled.map((o, idx) => {
          const newLabel = LETTERS[idx] ?? o.label;
          oldToNew.set(o.label, newLabel);
          return {
            label: newLabel,
            textEn: o.textEn,
            textHi: o.textHi,
            ...(o.imageUrl != null && { imageUrl: o.imageUrl }),
            ...(o.contentBlocks != null && { contentBlocks: o.contentBlocks }),
          };
        });
        const correctLabels = (q.correctLabels ?? []).map((cl) => oldToNew.get(cl) ?? cl);
        const answerSpec = q.answerSpec ? remapAnswerSpec(q.answerSpec as AnswerSpec, oldToNew) : null;
        const solutionDetails = q.solutionDetails ? remapSolutionDetails(q.solutionDetails as SolutionDetails, oldToNew) : null;
        const passage: QuestionPassageDto | null = q.passage
          ? {
              id: q.passage.id,
              refId: q.passage.refId ?? null,
              titleEn: q.passage.titleEn ?? null,
              titleHi: q.passage.titleHi ?? null,
              bodyEn: q.passage.bodyEn,
              bodyHi: q.passage.bodyHi ?? null,
              contentBlocks: (q.passage.contentBlocks ?? null) as ContentBlock[] | null,
              contentBlocksHi: (q.passage.contentBlocksHi ?? null) as ContentBlock[] | null,
              subjectId: q.passage.subjectId ?? null,
            }
          : null;
        questions.push({
          id: q.id,
          sectionId: s.id,
          type: q.type,
          textEn: q.textEn,
          textHi: q.textHi,
          imageUrl: q.imageUrl,
          contentBlocks: (q.contentBlocks ?? null) as ContentBlock[] | null,
          passageId: q.passageId ?? null,
          passage,
          expectedTimeSec: q.expectedTimeSec ?? null,
          options,
          marks: tq.marks ?? q.marks,
          negativeMarks: tq.negativeMarks ?? q.negativeMarks,
          correctLabels,
          correctNumeric: q.correctNumeric,
          numericTolerance: q.numericTolerance,
          answerSpec,
          solutionEn: q.solutionEn,
          solutionHi: q.solutionHi,
          solutionImageUrl: q.solutionImageUrl ?? null,
          solutionBlocks: (q.solutionBlocks ?? null) as ContentBlock[] | null,
          solutionDetails,
          misconceptionTags: q.misconceptionTags ?? [],
        });
      }
    }
    if (!questions.length) throw new ConflictException('This test has no questions yet');
    const { multiSelectScoring } = await this.config.get('results.policy');
    return { sections, questions, scoringPolicy: multiSelectScoring, test: { shuffleQuestions: test.shuffleQuestions } };
  }

  async paperDto(attemptId: string, userId: string): Promise<AttemptPaperDto> {
    const a = await this.prisma.attempt.findUnique({ where: { id: attemptId }, include: { test: true, answers: true, proctor: true } });
    if (!a || a.userId !== userId) throw new NotFoundException('Attempt not found');
    return this.buildPaperDto(a, a.test, a.answers, a.proctor);
  }

  /** The student-facing paper (answer keys stripped), built from data the caller already holds. */
  private buildPaperDto(
    a: Attempt,
    test: { titleEn: string; titleHi: string | null; instructionsEn: string | null; instructionsHi: string | null; allowLanguageSwitch: boolean },
    answers: { questionId: string; selectedLabels: string[]; numericValue: number | null; markedForReview: boolean; timeSpentSec: number }[],
    proctor: Pick<ProctorSession, 'mode' | 'status' | 'liveRequested' | 'features'> | null,
  ): AttemptPaperDto {
    const paper = a.paper as unknown as FrozenPaper;
    const begun = a.beganAt != null;
    return {
      attemptId: a.id,
      testId: a.testId,
      tournamentId: a.tournamentId,
      titleEn: test.titleEn,
      titleHi: test.titleHi,
      instructionsEn: test.instructionsEn,
      instructionsHi: test.instructionsHi,
      status: a.status,
      language: a.language,
      allowLanguageSwitch: test.allowLanguageSwitch,
      startedAt: a.startedAt.toISOString(),
      deadlineAt: a.deadlineAt.toISOString(),
      serverNow: new Date().toISOString(),
      begun,
      questionCount: paper.questions.length,
      totalMarks: paper.questions.reduce((sum, q) => sum + q.marks, 0),
      // Before Start the clock has not begun: the real window is deadline - start, and the questions stay on the server.
      durationMinutes: Math.max(1, Math.round((a.deadlineAt.getTime() - a.startedAt.getTime()) / 60_000)),
      sections: paper.sections,
      // Strip answer keys, answerSpec, and solutions. Question text is withheld until the student taps Start.
      questions: begun ? paper.questions.map((q) => this.toPaperQuestion(q)) : [],
      answers: answers.map((x) => ({
        questionId: x.questionId, selectedLabels: x.selectedLabels, numericValue: x.numericValue, markedForReview: x.markedForReview, timeSpentSec: x.timeSpentSec,
      })),
      proctor: proctor && proctor.mode !== 'OFF' ? { mode: proctor.mode, status: proctor.status, liveRequested: proctor.liveRequested, features: (proctor.features as ProctorFeatures | null) ?? null } : null,
    };
  }

  /**
   * The student tapped Start on the instructions screen: the timer starts now. Idempotent — a second call (app restart,
   * double tap) returns the running paper and never moves the deadline.
   */
  async begin(attemptId: string, userId: string): Promise<AttemptPaperDto> {
    const a = await this.prisma.attempt.findUnique({ where: { id: attemptId }, omit: { paper: true }, include: { test: true, tournament: true } });
    if (!a || a.userId !== userId) throw new NotFoundException('Attempt not found');
    if (a.status !== 'IN_PROGRESS') throw new ConflictException('This attempt has been submitted');
    if (!a.beganAt) {
      const { gracePeriodSeconds } = await this.config.get('exam.integrity');
      if (Date.now() > a.deadlineAt.getTime() + gracePeriodSeconds * 1000) {
        await this.submit(a.id, userId, true);
        throw new ConflictException('This attempt expired before it was started.');
      }
      const now = Date.now();
      const minutes = a.tournament?.durationMinutes ?? a.test.durationMinutes;
      const deadline = new Date(a.tournament ? Math.min(now + minutes * 60_000, a.tournament.endsAt.getTime()) : now + minutes * 60_000);
      if (deadline.getTime() <= now) throw new ConflictException('The test window has closed');
      await this.prisma.attempt.updateMany({ where: { id: a.id, beganAt: null }, data: { beganAt: new Date(now), startedAt: new Date(now), deadlineAt: deadline } });
    }
    return this.paperDto(attemptId, userId);
  }

  // ------------------------------------------------------------- Access

  /** Practice access: the test must be in a published series the student is enrolled in, or a free preview. */
  async practiceAccess(userId: string, testId: string) {
    const links = await this.prisma.seriesTest.findMany({
      where: { testId, series: { status: 'PUBLISHED' } },
      include: { series: { include: { enrollments: { where: { userId, revokedAt: null, expiresAt: { gt: new Date() } } } } } },
    });
    return links.some((l) => l.freePreview || l.series.enrollments.length > 0 || l.series.pricePaise === 0);
  }

  private async create(
    userId: string,
    testId: string,
    tournamentId: string | null,
    deadline: Date,
    attemptNo: number,
    language: 'EN' | 'HI',
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const seed = randomUUID();
    const { test: _t, ...paper } = await this.freezePaper(testId, seed);
    try {
      // `omit`: Prisma would otherwise return (and re-parse) the whole paper JSON we just wrote; we already hold it.
      const row = await tx.attempt.create({
        data: { userId, testId, tournamentId, attemptNo, deadlineAt: deadline, language, paper: paper as unknown as Prisma.InputJsonValue },
        omit: { paper: true },
      });
      this.papers.set(row.id, paper);
      wakeBackgroundJob('auto-submit', this.redis);
      return { ...row, paper } as unknown as Attempt;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Attempt already started');
      throw e;
    }
  }

  // ------------------------------------------------------------- Proctoring gate

  /** Effective proctoring mode: the tournament's (or test's) mode, unless proctoring is switched off globally. */
  async effectiveMode(mode: 'OFF' | 'BASIC' | 'AI' | 'LIVE') {
    if (mode === 'OFF') return 'OFF' as const;
    const policy = await this.config.get('proctoring.policy');
    if (!policy.enabled) return 'OFF' as const;
    if (mode === 'LIVE' && !policy.liveEnabled) return 'AI' as const;
    return mode;
  }

  /**
   * AI and LIVE modes need a fresh clearance from the device pre-check (consent, permissions,
   * no blocked apps). BASIC needs none. Returns the session fields to record.
   */
  private async clearance(userId: string, ref: string, mode: 'OFF' | 'BASIC' | 'AI' | 'LIVE', options: unknown, token?: string | null) {
    if (mode === 'OFF') return null;
    // BASIC needs no camera consent, but device attestation (when required) still gates the start; there is no token-free path then.
    const policy = await this.config.get('proctoring.policy');
    const features = resolveFeatures(mode, (options as ProctorOptions) ?? {}, policy);
    if (mode === 'BASIC' && !token && !policy.requireAttestation) return { mode, consentVersion: 'basic', deviceId: null, device: null, integrity: null, attestation: null, consent: null, network: null, liveRoom: null, features };
    if (!token) throw new ForbiddenException({ message: 'This test is proctored. Complete the device check first.', code: 'PROCTOR_CHECK_REQUIRED', mode, features });
    const c = await this.tokens.verifyProctor(token);
    if (c.sub !== userId || c.ref !== ref) throw new ForbiddenException('This device check was for a different test');
    return { mode, consentVersion: c.consentVersion, deviceId: c.deviceId, device: c.device, integrity: c.integrity, attestation: c.attestation ?? null, consent: c.consent ?? null, network: c.network ?? null, liveRoom: c.liveRoom ?? null, features: c.features ?? null };
  }

  private async openSession(a: Attempt, c: NonNullable<Awaited<ReturnType<AttemptsService['clearance']>>>) {
    const json = (v: unknown) => (v == null ? Prisma.DbNull : (v as Prisma.InputJsonValue));
    await this.prisma.proctorSession.upsert({
      where: { attemptId: a.id },
      create: {
        attemptId: a.id, userId: a.userId, tournamentId: a.tournamentId, testId: a.testId, mode: c.mode, consentAt: new Date(), consentVersion: c.consentVersion,
        deviceId: c.deviceId, device: json(c.device), integrity: json(c.integrity), lastSeenAt: new Date(),
        attestation: json(c.attestation), attestedAt: c.attestation ? new Date() : null,
        consent: json(c.consent), network: json(c.network), liveRoom: c.liveRoom ?? null, features: json(c.features),
      },
      // Resuming (e.g. after an app restart) refreshes the device report; a different device is flagged by the proctor gateway.
      update: { status: 'ACTIVE', ...(c.integrity != null && { integrity: json(c.integrity) }), ...(c.device != null && { device: json(c.device) }), ...(c.attestation != null && { attestation: json(c.attestation), attestedAt: new Date() }), ...(c.liveRoom && { liveRoom: c.liveRoom }), ...(c.features != null && { features: json(c.features) }) },
    });
    wakeBackgroundJob('proctor-offline', this.redis);
  }

  async startPractice(userId: string, testId: string, proctorToken?: string | null) {
    const test = await this.prisma.test.findUnique({ where: { id: testId } });
    if (!test || test.status !== 'PUBLISHED') throw new NotFoundException('Test not available');
    if (!(await this.practiceAccess(userId, testId))) throw new ForbiddenException('Enroll in a test series that includes this test');
    const clearance = await this.clearance(userId, testId, await this.effectiveMode(test.proctorMode), test.proctorOptions, proctorToken);
    const expiredOpen = await this.prisma.attempt.findFirst({ where: { userId, testId, tournamentId: null, status: 'IN_PROGRESS', deadlineAt: { lte: new Date() } } });
    if (expiredOpen) await this.submit(expiredOpen.id, userId, true);

    const { a, isExisting } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      const open = await tx.attempt.findFirst({ where: { userId, testId, tournamentId: null, status: 'IN_PROGRESS', deadlineAt: { gt: new Date() } } });
      if (open) {
        return { a: open, isExisting: true };
      }
      const used = await tx.attempt.count({ where: { userId, testId, tournamentId: null } });
      if (used >= test.maxAttempts) throw new ConflictException(`You have used all ${test.maxAttempts} attempt(s) for this test`);
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const created = await this.create(userId, testId, null, new Date(Date.now() + test.durationMinutes * 60_000), used + 1, user.language, tx);
      return { a: created, isExisting: false };
    });
    if (isExisting) {
      if (clearance) await this.openSession(a, clearance);
      return this.paperDto(a.id, userId);
    }
    if (clearance) await this.openSession(a, clearance);
    const proctor = clearance ? await this.prisma.proctorSession.findUnique({ where: { attemptId: a.id } }) : null;
    return this.buildPaperDto(a, test, [], proctor);
  }

  async startTournament(userId: string, slug: string, proctorToken?: string | null) {
    const t = await this.prisma.tournament.findUnique({ where: { slug }, include: { test: true } });
    if (!t) throw new NotFoundException('Tournament not found');
    if (t.status !== 'LIVE') throw new ConflictException('This tournament is not live');
    if (!t.test) throw new ConflictException('No test attached');
    const reg = await this.prisma.registration.findUnique({ where: { tournamentId_userId: { tournamentId: t.id, userId } } });
    if (reg?.status !== 'CONFIRMED') throw new ForbiddenException('You are not registered for this tournament');
    const existing = await this.prisma.attempt.findFirst({ where: { userId, tournamentId: t.id } });
    if (existing && existing.status !== 'IN_PROGRESS') throw new ConflictException('You have already submitted this test');
    const clearance = await this.clearance(userId, slug, await this.effectiveMode(t.proctorMode), t.proctorOptions, proctorToken);
    if (existing) {
      if (clearance) await this.openSession(existing, clearance);
      return this.paperDto(existing.id, userId);
    }
    const now = Date.now();
    if (now >= t.endsAt.getTime()) throw new ConflictException('The test window has closed');
    const deadline = new Date(Math.min(now + t.durationMinutes * 60_000, t.endsAt.getTime()));
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await this.prisma.registration.update({ where: { id: reg.id }, data: { checkedInAt: reg.checkedInAt ?? new Date() } });
    const a = await this.create(userId, t.test.id, t.id, deadline, 1, user.language);
    if (clearance) await this.openSession(a, clearance);
    const proctor = clearance ? await this.prisma.proctorSession.findUnique({ where: { attemptId: a.id } }) : null;
    return this.buildPaperDto(a, t.test, [], proctor);
  }

  // ------------------------------------------------------------- Answers

  /** A frozen paper never changes after the attempt starts, so it is safe to keep in memory; saves would otherwise re-read and re-parse it every ~15 s per student. */
  private readonly papers = new TtlCache(10 * 60_000, 400);
  private paperOf(attemptId: string) {
    return this.papers.get(attemptId, async () => {
      const row = await this.prisma.attempt.findUniqueOrThrow({ where: { id: attemptId }, select: { paper: true } });
      return row.paper as unknown as FrozenPaper;
    });
  }

  private async ownedOpen(attemptId: string, userId: string) {
    const a = await this.prisma.attempt.findUnique({ where: { id: attemptId }, omit: { paper: true } });
    if (!a || a.userId !== userId) throw new NotFoundException('Attempt not found');
    if (a.status !== 'IN_PROGRESS') throw new ConflictException('This attempt has been submitted');
    const { gracePeriodSeconds } = await this.config.get('exam.integrity');
    if (Date.now() > a.deadlineAt.getTime() + gracePeriodSeconds * 1000) {
      await this.submit(a.id, userId, true);
      throw new ConflictException('Time is up. Your answers were submitted.');
    }
    return a;
  }

  async saveAnswers(attemptId: string, userId: string, input: SaveAnswersInput) {
    const a = await this.ownedOpen(attemptId, userId);
    const paper = await this.paperOf(attemptId);
    const valid = new Map(paper.questions.map((q) => [q.id, q]));
    const rows: Prisma.Sql[] = [];
    const seen = new Set<string>();
    for (const ans of input.answers) {
      const q = valid.get(ans.questionId);
      if (!q || seen.has(ans.questionId)) continue; // a repeated question in one request would make the multi-row upsert ambiguous: last write wins below
      seen.add(ans.questionId);
      const last = [...input.answers].reverse().find((x) => x.questionId === ans.questionId)!;
      const labels = q.type === 'NUMERIC' ? [] : last.selectedLabels.filter((l) => q.options.some((o) => o.label === l));
      const numeric = q.type === 'NUMERIC' ? last.numericValue ?? null : null;
      // changeCount on first insert mirrors the old logic (counts as a change only when something is selected).
      const firstChange = labels.length > 0 || numeric != null ? 1 : 0;
      rows.push(Prisma.sql`(${'c' + randomUUID().replace(/-/g, '')}, ${attemptId}, ${ans.questionId}, ${labels}::text[], ${numeric}::double precision, ${last.markedForReview}::boolean, ${last.timeSpentSec}::int, ${firstChange}::int)`);
    }
    const { gracePeriodSeconds } = await this.config.get('exam.integrity');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Attempt" WHERE id = ${attemptId} FOR UPDATE`;
      const current = await tx.attempt.findUnique({ where: { id: attemptId }, omit: { paper: true } });
      if (!current || current.userId !== userId) throw new NotFoundException('Attempt not found');
      if (current.status !== 'IN_PROGRESS') throw new ConflictException('This attempt has been submitted');
      if (!current.beganAt) throw new ConflictException('Begin the attempt before saving answers');
      if (Date.now() > current.deadlineAt.getTime() + gracePeriodSeconds * 1000) {
        throw new ConflictException('Time is up. Answers can no longer be changed.');
      }
      if (rows.length) {
        // One atomic statement for the whole autosave (was: read all answers, then N upserts in a transaction).
        await tx.$executeRaw`
          INSERT INTO "AttemptAnswer" ("id", "attemptId", "questionId", "selectedLabels", "numericValue", "markedForReview", "timeSpentSec", "changeCount", "updatedAt")
          SELECT v.id, v.aid, v.qid, v.labels, v.num, v.mark, v.secs, v.chg, NOW()
          FROM (VALUES ${Prisma.join(rows)}) AS v(id, aid, qid, labels, num, mark, secs, chg)
          ON CONFLICT ("attemptId", "questionId") DO UPDATE SET
            "selectedLabels" = EXCLUDED."selectedLabels",
            "numericValue" = EXCLUDED."numericValue",
            "markedForReview" = EXCLUDED."markedForReview",
            "timeSpentSec" = GREATEST("AttemptAnswer"."timeSpentSec", EXCLUDED."timeSpentSec"),
            "changeCount" = "AttemptAnswer"."changeCount" + CASE
              WHEN "AttemptAnswer"."selectedLabels" IS DISTINCT FROM EXCLUDED."selectedLabels"
                OR "AttemptAnswer"."numericValue" IS DISTINCT FROM EXCLUDED."numericValue" THEN 1 ELSE 0 END,
            "updatedAt" = NOW()`;
      }
      if (input.language && input.language !== current.language) {
        await tx.attempt.update({ where: { id: attemptId }, data: { language: input.language } });
        await tx.attemptEvent.create({ data: { attemptId, type: 'LANGUAGE_SWITCH', meta: { to: input.language } } });
      }
    });
    return { saved: input.answers.length, serverNow: new Date().toISOString(), deadlineAt: a.deadlineAt.toISOString() };
  }

  async logEvent(
    attemptId: string,
    userId: string,
    event: {
      type: string;
      clientSessionId?: string;
      eventId?: string;
      sequence?: number;
      clientAt?: string;
      platform?: 'android' | 'ios' | 'web';
      appVersion?: string | null;
      osVersion?: string | null;
      deviceModel?: string | null;
      meta?: { to?: 'EN' | 'HI'; enabled?: boolean; signal?: string; confidence?: number };
    },
  ) {
    const a = await this.ownedOpen(attemptId, userId);
    const riskPoints: Record<string, number> = {
      APP_BACKGROUND: 3,
      OFFLINE: 1,
      SCREEN_CAPTURE_STATE: event.meta?.enabled === true ? 5 : 0,
      SCREENSHOT_TAKEN: 8,
      CAMERA_SIGNAL: event.meta?.signal === 'MULTIPLE_FACES' ? Math.round(8 * Number(event.meta?.confidence ?? 0)) : event.meta?.signal === 'FACE_MISSING' ? Math.round(2 * Number(event.meta?.confidence ?? 0)) : 0,
      MIC_SIGNAL: event.meta?.signal === 'ANSWER_SPOKEN' ? Math.round(8 * Number(event.meta?.confidence ?? 0)) : event.meta?.signal === 'VOICE_DETECTED' ? Math.round(2 * Number(event.meta?.confidence ?? 0)) : 0,
      DEVICE_CHECK: 1,
    };
    try {
      await this.prisma.attemptEvent.create({
        data: {
          attemptId,
          type: event.type,
          meta: (event.meta ?? {}) as Prisma.InputJsonValue,
          clientSessionId: event.clientSessionId ?? null,
          eventId: event.eventId ?? null,
          sequence: event.sequence ?? null,
          clientAt: event.clientAt ? new Date(event.clientAt) : null,
          platform: event.platform ?? null,
          appVersion: event.appVersion ?? null,
          osVersion: event.osVersion ?? null,
          deviceModel: event.deviceModel ?? null,
          riskPoints: riskPoints[event.type] ?? 0,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && (event.eventId || event.sequence !== undefined)) {
        return { accepted: true, duplicate: true, autoSubmitted: false };
      }
      throw e;
    }
    if (event.type === 'APP_BACKGROUND') {
      const { autoSubmitAfterBackgroundCount } = await this.config.get('exam.integrity');
      if (autoSubmitAfterBackgroundCount > 0) {
        const baseline = await this.prisma.proctorAction
          ?.findFirst?.({
            where: { session: { attemptId }, type: 'REINSTATE' },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true },
          })
          .catch(() => null);
        const n = await this.prisma.attemptEvent.count({
          where: {
            attemptId,
            type: 'APP_BACKGROUND',
            ...(baseline?.createdAt ? { at: { gt: baseline.createdAt } } : {}),
          },
        });
        if (n >= autoSubmitAfterBackgroundCount) {
          await this.submit(a.id, userId, true);
          return { autoSubmitted: true, backgroundCount: n };
        }
        return { autoSubmitted: false, backgroundCount: n, limit: autoSubmitAfterBackgroundCount };
      }
    }
    return { accepted: true, duplicate: false, autoSubmitted: false };
  }

  // ------------------------------------------------------------- Submit & score

  /** Score server-side and close the attempt. Idempotent. */
  async submit(attemptId: string, userId: string | null, auto = false): Promise<Omit<Attempt, 'paper'>> {
    const a = await this.prisma.attempt.findUnique({ where: { id: attemptId }, include: { answers: true }, omit: { paper: true } });
    if (!a || (userId && a.userId !== userId)) throw new NotFoundException('Attempt not found');
    if (a.status !== 'IN_PROGRESS') return a;
    const paper = await this.paperOf(attemptId);
    const multiSelectScoring = paper.scoringPolicy ?? (await this.config.get('results.policy')).multiSelectScoring;
    const txOutcome = await this.prisma.$transaction(async (tx) => {
      // Same lock as autosave: grade the answers that actually committed before submission.
      await tx.$queryRaw`SELECT id FROM "Attempt" WHERE id = ${attemptId} FOR UPDATE`;
      const current = await tx.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true }, omit: { paper: true } });
      if (current.status !== 'IN_PROGRESS') return null;
      const result = scorePaper(paper, current.answers, multiSelectScoring);
      const now = new Date();
      const end = now < current.deadlineAt ? now : current.deadlineAt;
      const timeTakenSec = Math.max(0, Math.round((end.getTime() - (current.beganAt ?? current.startedAt).getTime()) / 1000));
      const byQ = new Map(result.perQuestion.map((p) => [p.questionId, p]));
      const res = await tx.attempt.updateMany({
        where: { id: a.id, status: 'IN_PROGRESS' },
        data: {
          status: auto ? 'AUTO_SUBMITTED' : 'SUBMITTED',
          submittedAt: now,
          score: result.score,
          maxScore: result.maxScore,
          correctCount: result.correct,
          wrongCount: result.wrong,
          skippedCount: result.skipped,
          accuracy: result.accuracy,
          timeTakenSec,
        },
      });
      if (!res.count) return null; // submitted concurrently
      await tx.proctorSession.updateMany({ where: { attemptId: a.id, status: 'ACTIVE' }, data: { status: 'ENDED', endedAt: now, liveRequested: false } });
      // One statement for all answers (a per-answer UPDATE loop held a pooled connection for ~N round trips per submit).
      const graded = current.answers.flatMap((ans) => {
        const s = byQ.get(ans.questionId);
        return s ? [Prisma.sql`(${ans.id}, ${s.isCorrect}::boolean, ${s.marksAwarded}::double precision)`] : [];
      });
      if (graded.length) {
        await tx.$executeRaw`UPDATE "AttemptAnswer" AS t SET "isCorrect" = v.ic, "marksAwarded" = v.m, "updatedAt" = NOW()
          FROM (VALUES ${Prisma.join(graded)}) AS v(id, ic, m) WHERE t.id = v.id`;
      }
      const xp = await this.config.get('gamification.xp');
      await this.xp.award(a.userId, xp.perTestCompleted, 'test', a.id, tx);
      await this.xp.award(a.userId, xp.perCorrectAnswer * result.correct, 'correct', a.id, tx);
      await touchStudyStreak(tx, a.userId, now);
      const attempt = await tx.attempt.findUniqueOrThrow({ where: { id: a.id }, omit: { paper: true } });
      return { attempt, answers: current.answers, perQuestion: result.perQuestion };
    });
    if (txOutcome) {
      const updated = txOutcome.attempt;
      this.papers.delete(a.id);
      wakeBackgroundJob('answer-analysis', this.redis);
      await this.missions?.forUser(a.userId).catch(() => undefined);
      const test = await this.prisma.test.findUnique({
        where: { id: a.testId },
        select: {
          id: true,
          titleEn: true,
          titleHi: true,
          examId: true,
          kind: true,
          answerKeyPolicy: true,
          series: { select: { seriesId: true }, take: 1 },
        },
      });
      const name = { en: test?.titleEn ?? 'your test', hi: test?.titleHi ?? test?.titleEn ?? 'आपका टेस्ट' };
      if (auto) await this.notifications.event('ATTEMPT_AUTO_SUBMITTED', a.userId, { test: name }, { link: `/result/${a.id}` });
      else if (!a.tournamentId) await this.notifications.event('TEST_RESULT_READY', a.userId, { test: name, score: `${updated.score}/${updated.maxScore}` }, { link: `/result/${a.id}` });
      await this.syncPostSubmitInsights(updated, test, txOutcome.answers, txOutcome.perQuestion).catch(() => undefined);
      return updated;
    }
    return this.prisma.attempt.findUniqueOrThrow({ where: { id: a.id }, omit: { paper: true } });
  }

  /** Updates UserTopicMastery and idempotently syncs released wrong AttemptAnswers into NotebookEntry. */
  private async syncPostSubmitInsights(
    attempt: Omit<Attempt, 'paper'>,
    test: {
      id?: string;
      titleEn?: string;
      titleHi?: string | null;
      examId?: string | null;
      kind?: string | null;
      answerKeyPolicy?: string | null;
      series?: Array<{ seriesId: string }>;
    } | null,
    answers: Array<{
      id: string;
      questionId: string;
      selectedLabels: string[];
      numericValue: number | null;
      timeSpentSec: number;
    }>,
    perQuestion: QuestionScore[],
  ): Promise<void> {
    if (!answers.length || typeof this.prisma.question?.findMany !== 'function') return;
    const byQ = new Map(perQuestion.map((p) => [p.questionId, p]));
    const attemptedIds = answers.filter((ans) => byQ.get(ans.questionId)?.attempted).map((ans) => ans.questionId);
    if (!attemptedIds.length) return;

    const qRows = await this.prisma.question.findMany({
      where: { id: { in: attemptedIds } },
      select: {
        id: true,
        examId: true,
        subjectId: true,
        chapterId: true,
        topicId: true,
        subtopicId: true,
        expectedTimeSec: true,
        type: true,
        correctNumeric: true,
        answerSpec: true,
      },
    });
    if (!qRows?.length) return;
    const qMetaMap = new Map(qRows.map((q) => [q.id, q]));
    const now = attempt.submittedAt ? new Date(attempt.submittedAt) : new Date();

    if (
      typeof this.prisma.userTopicMastery?.findUnique === 'function' &&
      typeof this.prisma.userTopicMastery?.upsert === 'function'
    ) {
      for (const ans of answers) {
        const s = byQ.get(ans.questionId);
        if (!s?.attempted || s.isCorrect === null) continue;
        const qMeta = qMetaMap.get(ans.questionId);
        if (!qMeta?.subjectId) continue;
        const effectiveExamId = test?.examId ?? qMeta.examId ?? null;
        const scopeKey = buildMasteryScopeKey(
          effectiveExamId,
          qMeta.subjectId,
          qMeta.chapterId,
          qMeta.topicId,
          qMeta.subtopicId,
        );
        const prev = await this.prisma.userTopicMastery.findUnique({
          where: { userId_scopeKey: { userId: attempt.userId, scopeKey } },
        });
        const nextMastery = computeMasteryUpdate(prev, {
          isCorrect: s.isCorrect,
          hintsUsed: 0,
          timeSpentSec: ans.timeSpentSec ?? 0,
          expectedTimeSec: qMeta.expectedTimeSec,
          now,
        });
        await this.prisma.userTopicMastery
          .upsert({
            where: { userId_scopeKey: { userId: attempt.userId, scopeKey } },
            create: {
              userId: attempt.userId,
              scopeKey,
              examId: effectiveExamId,
              subjectId: qMeta.subjectId,
              chapterId: qMeta.chapterId,
              topicId: qMeta.topicId,
              subtopicId: qMeta.subtopicId,
              ...nextMastery,
            },
            update: nextMastery,
          })
          .catch(() => undefined);
      }
    }

    if (!this.prisma.notebookEntry || !this.prisma.notebookOccurrence || !test) return;
    const tournament = attempt.tournamentId
      ? await (this.prisma.tournament?.findUnique?.({
          where: { id: attempt.tournamentId },
          select: { status: true, endsAt: true, titleEn: true, titleHi: true, examId: true },
        }) ?? Promise.resolve(null))
      : null;

    if (!isAttemptAnswerKeyReleased({ tournamentId: attempt.tournamentId, tournament }, test.answerKeyPolicy)) {
      return;
    }

    const sourceMode = mapAttemptToNotebookSource({
      tournamentId: attempt.tournamentId,
      testKind: test.kind,
      hasSeries: (test.series?.length ?? 0) > 0,
    });
    const fallback = NOTEBOOK_SOURCE_LABELS[sourceMode];
    const discovered: DiscoveredNotebookOccurrence[] = [];
    const taxonomyMap = new Map<string, QuestionTaxonomyMeta>();

    for (const ans of answers) {
      const s = byQ.get(ans.questionId);
      if (!s?.attempted || s.isCorrect !== false) continue;
      const qMeta = qMetaMap.get(ans.questionId);
      if (!qMeta?.subjectId) continue;
      taxonomyMap.set(qMeta.id, qMeta);
      discovered.push({
        questionId: ans.questionId,
        sourceType: 'ATTEMPT_ANSWER',
        sourceRefId: ans.id,
        sourceMode,
        sourceLabelEn: tournament?.titleEn ?? test.titleEn ?? fallback.en,
        sourceLabelHi: tournament?.titleHi ?? test.titleHi ?? fallback.hi,
        examId: tournament?.examId ?? test.examId ?? qMeta.examId ?? null,
        selectedLabels: ans.selectedLabels ?? [],
        numericValue: ans.numericValue ?? null,
        isCorrect: false,
        mistakeCategory: classifyMistake({
          questionType: qMeta.type,
          expectedTimeSec: qMeta.expectedTimeSec,
          correctNumeric: qMeta.correctNumeric,
          answerSpec: parseAnswerSpec(qMeta.answerSpec),
          givenNumeric: ans.numericValue,
          timeSpentSec: ans.timeSpentSec ?? 0,
        }),
        occurredAt: now,
      });
    }

    if (discovered.length) {
      await upsertNotebookMistakeBatch(this.prisma, attempt.userId, discovered, taxonomyMap);
    }
  }

  private async autoSubmitDueScheduled(): Promise<ScheduleHint> {
    // One indexed scan over IN_PROGRESS attempts ordered by deadlineAt finds both overdue attempts and next deadline.
    const open = await this.prisma.attempt.findMany({
      where: { status: 'IN_PROGRESS' },
      orderBy: { deadlineAt: 'asc' },
      select: { id: true, deadlineAt: true },
      take: 500,
    });
    if (!open.length) return { active: false };
    const { gracePeriodSeconds } = await this.config.get('exam.integrity');
    const graceMs = gracePeriodSeconds * 1000;
    const cutoffMs = Date.now() - graceMs;
    const due = open.filter((a) => a.deadlineAt.getTime() < cutoffMs);
    for (const { id } of due) await this.submit(id, null, true);
    if (due.length > 0) return { active: true };
    const dueAtMs = open[0].deadlineAt.getTime() + graceMs;
    return {
      active: true,
      nextDelayMs: Math.max(15_000, Math.min(1_800_000, dueAtMs - Date.now())),
    };
  }

  async autoSubmitDue(where: Prisma.AttemptWhereInput = {}) {
    const { gracePeriodSeconds } = await this.config.get('exam.integrity');
    const due = await this.prisma.attempt.findMany({
      where: { status: 'IN_PROGRESS', deadlineAt: { lt: new Date(Date.now() - gracePeriodSeconds * 1000) }, ...where },
      select: { id: true },
      take: 500,
    });
    for (const { id } of due) await this.submit(id, null, true);
    return due.length;
  }

  /** Force-submit every open attempt of a tournament (used when the window ends). */
  async closeTournament(tournamentId: string) {
    const open = await this.prisma.attempt.findMany({ where: { tournamentId, status: 'IN_PROGRESS' }, select: { id: true } });
    for (const { id } of open) await this.submit(id, null, true);
    return open.length;
  }

  // ------------------------------------------------------------- Results

  private keyRelease(a: Omit<Attempt, 'paper'> & { tournament: { status: string; endsAt: Date } | null }, policy: string): { released: boolean; en: string | null; hi: string | null } {
    if (policy === 'NEVER') return { released: false, en: 'Solutions are not published for this test.', hi: 'इस टेस्ट के समाधान प्रकाशित नहीं किए जाते।' };
    if (!a.tournament || policy === 'ON_SUBMIT') return { released: true, en: null, hi: null };
    if (policy === 'AFTER_WINDOW') {
      return a.tournament.endsAt <= new Date()
        ? { released: true, en: null, hi: null }
        : { released: false, en: 'Answer key unlocks when the test window closes.', hi: 'टेस्ट विंडो बंद होने पर उत्तर कुंजी खुलेगी।' };
    }
    return ['FINAL', 'REWARDS_APPROVED', 'CLOSED'].includes(a.tournament.status)
      ? { released: true, en: null, hi: null }
      : { released: false, en: 'Answer key unlocks when results are final.', hi: 'परिणाम अंतिम होने पर उत्तर कुंजी खुलेगी।' };
  }

  private toPaperQuestion(q: PaperKeyQuestion): PaperQuestion {
    return {
      id: q.id,
      sectionId: q.sectionId,
      type: q.type,
      textEn: q.textEn,
      textHi: q.textHi,
      imageUrl: q.imageUrl,
      contentBlocks: q.contentBlocks ?? null,
      passageId: q.passageId ?? null,
      passage: q.passage ?? null,
      expectedTimeSec: q.expectedTimeSec ?? null,
      options: q.options.map((o) => ({
        label: o.label,
        textEn: o.textEn,
        textHi: o.textHi,
        ...(o.imageUrl !== undefined && { imageUrl: o.imageUrl }),
        ...(o.contentBlocks !== undefined && { contentBlocks: o.contentBlocks }),
      })),
      marks: q.marks,
      negativeMarks: q.negativeMarks,
    };
  }

  private toQuestionReview(
    q: PaperKeyQuestion,
    ans: { selectedLabels: string[]; numericValue: number | null } | undefined,
    isCorrect: boolean | null,
    marksAwarded: number,
  ): QuestionReview {
    return {
      ...this.toPaperQuestion(q),
      selectedLabels: ans?.selectedLabels ?? [],
      numericValue: ans?.numericValue ?? null,
      isCorrect,
      marksAwarded,
      correctLabels: q.correctLabels,
      correctNumeric: q.correctNumeric,
      solutionEn: q.solutionEn,
      solutionHi: q.solutionHi,
      solutionImageUrl: q.solutionImageUrl ?? null,
      solutionBlocks: q.solutionBlocks ?? null,
      solutionDetails: q.solutionDetails ?? null,
      misconceptionTags: q.misconceptionTags ?? [],
      answerSpec: q.answerSpec ?? null,
    };
  }

  async result(attemptId: string, userId: string): Promise<AttemptResultDto> {
    const a = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: { test: true, answers: true, tournament: { select: { status: true, endsAt: true, slug: true } } },
      omit: { paper: true },
    });
    if (!a || a.userId !== userId) throw new NotFoundException('Attempt not found');
    if (a.status === 'IN_PROGRESS') throw new ConflictException('Submit the test to see your result');
    const paper = await this.paperOf(attemptId);
    const multiSelectScoring = paper.scoringPolicy ?? (await this.config.get('results.policy')).multiSelectScoring;
    const scored = scorePaper(paper, a.answers, multiSelectScoring);
    const release = this.keyRelease(a, a.test.answerKeyPolicy);
    const byQ = new Map(a.answers.map((x) => [x.questionId, x]));
    const per = new Map(scored.perQuestion.map((p) => [p.questionId, p]));
    const review: QuestionReview[] | null = release.released
      ? paper.questions.map((q) => {
          const s = per.get(q.id)!;
          return this.toQuestionReview(q, byQ.get(q.id), s.isCorrect, s.marksAwarded);
        })
      : null;
    const xp = await this.prisma.xpEvent.aggregate({ where: { userId, refId: a.id }, _sum: { amount: true } });
    return {
      attemptId: a.id,
      testId: a.testId,
      tournamentId: a.tournamentId,
      tournamentSlug: a.tournament?.slug ?? null,
      titleEn: a.test.titleEn,
      titleHi: a.test.titleHi,
      status: a.status,
      submittedAt: a.submittedAt?.toISOString() ?? null,
      score: a.score ?? scored.score,
      maxScore: a.maxScore ?? scored.maxScore,
      correct: a.correctCount ?? scored.correct,
      wrong: a.wrongCount ?? scored.wrong,
      skipped: a.skippedCount ?? scored.skipped,
      accuracy: a.accuracy ?? scored.accuracy,
      timeTakenSec: a.timeTakenSec ?? 0,
      sections: scored.sections,
      review,
      answerKeyMessageEn: release.en,
      answerKeyMessageHi: release.hi,
      xpEarned: xp._sum.amount ?? 0,
    };
  }

  /** Test cards for a series or a list of tests, with the student's attempt state. */
  async testCards(userId: string, links: { testId: string; freePreview: boolean }[], enrolled: boolean): Promise<TestCardDto[]> {
    const ids = links.map((l) => l.testId);
    const [tests, attempts] = await Promise.all([
      this.prisma.test.findMany({ where: { id: { in: ids }, status: 'PUBLISHED' }, include: { questions: { include: { question: { select: { marks: true } } } } } }),
      this.prisma.attempt.findMany({ where: { userId, testId: { in: ids }, tournamentId: null }, orderBy: { startedAt: 'desc' } }),
    ]);
    const byId = new Map(tests.map((t) => [t.id, t]));
    return links
      .filter((l) => byId.has(l.testId))
      .map((l) => {
        const t = byId.get(l.testId)!;
        const mine = attempts.filter((x) => x.testId === t.id);
        const open = mine.find((x) => x.status === 'IN_PROGRESS' && x.deadlineAt > new Date());
        const last = mine.find((x) => (FINISHED as readonly string[]).includes(x.status));
        return {
          id: t.id,
          titleEn: t.titleEn,
          titleHi: t.titleHi,
          kind: t.kind,
          durationMinutes: t.durationMinutes,
          questionCount: t.questions.length,
          totalMarks: t.questions.reduce((s, q) => s + (q.marks ?? q.question.marks), 0),
          maxAttempts: t.maxAttempts,
          attemptsUsed: mine.length,
          locked: !enrolled && !l.freePreview,
          freePreview: l.freePreview,
          inProgressAttemptId: open?.id ?? null,
          lastAttempt: last ? { id: last.id, score: last.score, maxScore: last.maxScore, submittedAt: last.submittedAt?.toISOString() ?? null } : null,
        };
      });
  }

  async history(userId: string) {
    const rows = await this.prisma.attempt.findMany({
      where: { userId, status: { in: [...FINISHED] } },
      orderBy: { submittedAt: 'desc' },
      take: 50,
      include: { test: { select: { titleEn: true, titleHi: true } }, tournament: { select: { slug: true, titleEn: true, titleHi: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      titleEn: r.tournament?.titleEn ?? r.test.titleEn,
      titleHi: r.tournament?.titleHi ?? r.test.titleHi,
      tournamentSlug: r.tournament?.slug ?? null,
      score: r.score,
      maxScore: r.maxScore,
      accuracy: r.accuracy,
      submittedAt: r.submittedAt?.toISOString() ?? null,
    }));
  }

  /** Aggregate performance for the Analysis view. */
  async analytics(userId: string) {
    const canRaw = typeof this.prisma.$queryRaw === 'function';
    const [testsTaken, trendRows, subjectRows] = await Promise.all([
      typeof this.prisma.attempt.count === 'function'
        ? this.prisma.attempt.count({ where: { userId, status: { in: [...FINISHED] } } })
        : this.prisma.attempt.findMany({ where: { userId, status: { in: [...FINISHED] } }, select: { id: true } }).then((r) => r.length),
      this.prisma.attempt.findMany({
        where: { userId, status: { in: [...FINISHED] }, submittedAt: { not: null } },
        orderBy: { submittedAt: 'desc' },
        take: 10,
        select: { id: true, score: true, maxScore: true, submittedAt: true },
      }),
      canRaw
        ? this.prisma.$queryRaw<Array<{ id: string; nameEn: string; nameHi: string | null; attempted: number; correct: number }>>`
            SELECT s.id,
                   s."nameEn",
                   s."nameHi",
                   COUNT(aa.id)::int AS attempted,
                   COUNT(aa.id) FILTER (WHERE aa."isCorrect" = true)::int AS correct
            FROM "AttemptAnswer" aa
            JOIN "Attempt" a ON a.id = aa."attemptId"
            JOIN "Question" q ON q.id = aa."questionId"
            JOIN "Subject" s ON s.id = q."subjectId"
            WHERE a."userId" = ${userId}
              AND a.status IN ('SUBMITTED', 'AUTO_SUBMITTED')
              AND aa."isCorrect" IS NOT NULL
            GROUP BY s.id, s."nameEn", s."nameHi"
          `
        : Promise.resolve(null),
    ]);

    let subjects: Array<{ id: string; nameEn: string; nameHi: string | null; correct: number; attempted: number; accuracy: number }>;
    if (subjectRows) {
      subjects = subjectRows
        .map((s) => ({
          id: s.id,
          nameEn: s.nameEn,
          nameHi: s.nameHi,
          correct: Number(s.correct) || 0,
          attempted: Number(s.attempted) || 0,
          accuracy: s.attempted ? Math.round((Number(s.correct) / Number(s.attempted)) * 1000) / 10 : 0,
        }))
        .sort((a, b) => a.accuracy - b.accuracy);
    } else {
      const answers = await this.prisma.attemptAnswer.findMany({ where: { attempt: { userId, status: { in: [...FINISHED] } } }, select: { attemptId: true, questionId: true, isCorrect: true } });
      const qIds = [...new Set(answers.map((a) => a.questionId))];
      const qs = qIds.length
        ? await this.prisma.question.findMany({ where: { id: { in: qIds } }, select: { id: true, subject: { select: { id: true, nameEn: true, nameHi: true } } } })
        : [];
      const subj = new Map(qs.map((q) => [q.id, q.subject]));
      const bySubject = new Map<string, { nameEn: string; nameHi: string | null; correct: number; attempted: number }>();
      for (const a of answers) {
        if (a.isCorrect == null) continue;
        const s = subj.get(a.questionId);
        if (!s) continue;
        const row = bySubject.get(s.id) ?? { nameEn: s.nameEn, nameHi: s.nameHi, correct: 0, attempted: 0 };
        row.attempted++;
        if (a.isCorrect) row.correct++;
        bySubject.set(s.id, row);
      }
      subjects = [...bySubject.entries()]
        .map(([id, s]) => ({ id, ...s, accuracy: s.attempted ? Math.round((s.correct / s.attempted) * 1000) / 10 : 0 }))
        .sort((a, b) => a.accuracy - b.accuracy);
    }

    const totalAttempted = subjects.reduce((t, s) => t + s.attempted, 0);
    const totalCorrect = subjects.reduce((t, s) => t + s.correct, 0);
    return {
      testsTaken,
      averageAccuracy: totalAttempted ? Math.round((totalCorrect / totalAttempted) * 1000) / 10 : 0,
      questionsAnswered: totalAttempted,
      subjects,
      trend: trendRows
        .filter((a) => a.submittedAt)
        .sort((a, b) => a.submittedAt!.getTime() - b.submittedAt!.getTime())
        .map((a) => ({ attemptId: a.id, percent: a.maxScore ? Math.round(((a.score ?? 0) / a.maxScore) * 1000) / 10 : 0, submittedAt: a.submittedAt!.toISOString() })),
    };
  }

  /** Lightweight released-mistake count without transferring frozen Attempt.paper or Duel.questionSnapshots blobs. */
  async mistakesCount(userId: string): Promise<number> {
    const [wrong, duelAnswers] = await Promise.all([
      this.prisma.attemptAnswer.findMany({
        where: { isCorrect: false, attempt: { userId, status: { in: [...FINISHED] } } },
        orderBy: { updatedAt: 'desc' },
        take: 100,
        select: {
          questionId: true,
          attempt: { select: { id: true, test: { select: { answerKeyPolicy: true } }, tournament: { select: { status: true, endsAt: true } } } },
        },
      }),
      this.prisma.duelAnswer
        ? this.prisma.duelAnswer.findMany({
            where: {
              isCorrect: false,
              duel: { status: 'FINISHED' },
              OR: [
                { userId },
                {
                  userId: null,
                  duel: {
                    OR: [
                      { playerAId: userId },
                      { playerBId: userId },
                      { participants: { some: { userId } } },
                    ],
                  },
                },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: {
              side: true,
              userId: true,
              playerKey: true,
              questionIndex: true,
              questionId: true,
              duel: { select: { id: true, teamSize: true, playerAId: true, playerBId: true } },
            },
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    const seen = new Set<string>();
    for (const w of wrong) {
      if (seen.has(w.questionId)) continue;
      const release = this.keyRelease({ ...(w.attempt as unknown as Attempt), tournament: w.attempt.tournament }, w.attempt.test.answerKeyPolicy);
      if (!release.released) continue;
      seen.add(w.questionId);
    }

    const legacyDuelIds = new Set<string>();
    const pendingLegacy: Array<{ duelId: string; questionIndex: number }> = [];
    for (const da of duelAnswers) {
      if (!da.duel || !isMyDuelAnswer(da, userId)) continue;
      if (da.questionId) {
        seen.add(da.questionId);
      } else {
        legacyDuelIds.add(da.duel.id);
        pendingLegacy.push({ duelId: da.duel.id, questionIndex: da.questionIndex });
      }
    }
    if (legacyDuelIds.size > 0 && typeof this.prisma.duel?.findMany === 'function') {
      const legacyDuels = await this.prisma.duel.findMany({
        where: { id: { in: [...legacyDuelIds] } },
        select: { id: true, questionSnapshots: true, paper: true },
      }).catch(() => []);
      const snapMap = new Map(legacyDuels.map((d) => [d.id, d]));
      for (const p of pendingLegacy) {
        const d = snapMap.get(p.duelId);
        const snaps = (Array.isArray(d?.questionSnapshots) && d.questionSnapshots.length > 0
          ? d.questionSnapshots
          : Array.isArray(d?.paper)
            ? d.paper
            : []) as Array<{ id?: string }>;
        const qId = snaps[p.questionIndex]?.id;
        if (qId) seen.add(qId);
      }
    }

    return seen.size;
  }

  /** Wrong answers for the revision notebook (unified across finished Tests and Compete Battles).
   *  Fetches each distinct Attempt.paper and Duel snapshot blob once instead of JOIN-duplicating per wrong row. */
  async mistakes(userId: string) {
    const [wrong, duelAnswers] = await Promise.all([
      this.prisma.attemptAnswer.findMany({
        where: { isCorrect: false, attempt: { userId, status: { in: [...FINISHED] } } },
        orderBy: { updatedAt: 'desc' },
        take: 100,
        select: {
          questionId: true,
          selectedLabels: true,
          numericValue: true,
          marksAwarded: true,
          attempt: { select: { id: true, test: { select: { answerKeyPolicy: true } }, tournament: { select: { status: true, endsAt: true } } } },
        },
      }),
      this.prisma.duelAnswer
        ? this.prisma.duelAnswer.findMany({
            where: {
              isCorrect: false,
              duel: { status: 'FINISHED' },
              OR: [
                { userId },
                {
                  userId: null,
                  duel: {
                    OR: [
                      { playerAId: userId },
                      { playerBId: userId },
                      { participants: { some: { userId } } },
                    ],
                  },
                },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: {
              side: true,
              userId: true,
              playerKey: true,
              questionIndex: true,
              questionId: true,
              selectedLabels: true,
              numericValue: true,
              duel: { select: { id: true, teamSize: true, playerAId: true, playerBId: true } },
            },
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    type AttemptWithOptionalPaper = (typeof wrong)[number]['attempt'] & { paper?: unknown };
    type DuelWithOptionalPaper = NonNullable<(typeof duelAnswers)[number]['duel']> & { questionSnapshots?: unknown; paper?: unknown };

    // Identify unique released attempt IDs and eligible duel IDs needing frozen blobs.
    const candidateWrong = wrong.filter((w) => {
      const policy = w.attempt.test.answerKeyPolicy;
      return this.keyRelease({ ...(w.attempt as unknown as Attempt), tournament: w.attempt.tournament }, policy).released;
    });
    const missingPaperAttemptIds = [
      ...new Set(
        candidateWrong
          .filter((w) => (w.attempt as AttemptWithOptionalPaper).paper === undefined)
          .map((w) => w.attempt.id),
      ),
    ];
    const candidateDuels = duelAnswers.filter((da) => da.duel && isMyDuelAnswer(da, userId));
    const missingSnapDuelIds = [
      ...new Set(
        candidateDuels
          .filter((da) => {
            const d = da.duel as DuelWithOptionalPaper;
            return d.questionSnapshots === undefined && d.paper === undefined;
          })
          .map((da) => da.duel!.id),
      ),
    ];

    const [attemptPapers, duelPapers] = await Promise.all([
      missingPaperAttemptIds.length && typeof this.prisma.attempt.findMany === 'function'
        ? this.prisma.attempt.findMany({ where: { id: { in: missingPaperAttemptIds } }, select: { id: true, paper: true } })
        : Promise.resolve([]),
      missingSnapDuelIds.length && typeof this.prisma.duel?.findMany === 'function'
        ? this.prisma.duel.findMany({ where: { id: { in: missingSnapDuelIds } }, select: { id: true, questionSnapshots: true, paper: true } }).catch(() => [])
        : Promise.resolve([]),
    ]);

    const paperByAttempt = new Map<string, FrozenPaper>();
    for (const ap of attemptPapers) paperByAttempt.set(ap.id, ap.paper as unknown as FrozenPaper);

    const out: (QuestionReview & { attemptId: string })[] = [];
    const seen = new Set<string>();
    for (const w of candidateWrong) {
      if (seen.has(w.questionId)) continue;
      const paper = ((w.attempt as AttemptWithOptionalPaper).paper as unknown as FrozenPaper | undefined) ?? paperByAttempt.get(w.attempt.id);
      const q = paper?.questions?.find((x) => x.id === w.questionId);
      if (!q) continue;
      seen.add(w.questionId);
      out.push({
        ...this.toQuestionReview(q, w, false, w.marksAwarded ?? 0),
        attemptId: w.attempt.id,
      });
    }

    const snapByDuel = new Map<string, { questionSnapshots?: unknown; paper?: unknown }>();
    for (const dp of duelPapers) snapByDuel.set(dp.id, dp);

    for (const da of candidateDuels) {
      const duel = da.duel as DuelWithOptionalPaper;
      const blob = snapByDuel.get(duel.id) ?? duel;
      const snaps = (Array.isArray(blob.questionSnapshots) && blob.questionSnapshots.length > 0
        ? blob.questionSnapshots
        : Array.isArray(blob.paper)
          ? blob.paper
          : []) as unknown as Array<{
        id: string;
        type?: PaperQuestion['type'];
        textEn: string;
        textHi: string | null;
        imageUrl: string | null;
        contentBlocks?: ContentBlock[] | null;
        options: PaperQuestion['options'];
        correct?: string;
        correctNumeric?: number | null;
        solutionEn?: string | null;
        solutionHi?: string | null;
        solutionDetails?: SolutionDetails | null;
      }>;
      const q = snaps[da.questionIndex];
      const qId = da.questionId ?? q?.id;
      if (!q || !qId || seen.has(qId)) continue;
      seen.add(qId);
      out.push({
        id: qId,
        sectionId: 'duel',
        type: q.type ?? 'MCQ_SINGLE',
        textEn: q.textEn,
        textHi: q.textHi,
        imageUrl: q.imageUrl,
        contentBlocks: q.contentBlocks ?? null,
        options: q.options ?? [],
        marks: 1,
        negativeMarks: 0,
        selectedLabels: da.selectedLabels ?? [],
        numericValue: da.numericValue ?? null,
        correctLabels: q.correct ? [q.correct] : [],
        correctNumeric: q.correctNumeric ?? null,
        isCorrect: false,
        marksAwarded: 0,
        solutionEn: q.solutionEn ?? null,
        solutionHi: q.solutionHi ?? null,
        solutionDetails: q.solutionDetails ?? null,
        attemptId: `duel:${duel.id}`,
      });
    }

    return out;
  }
}
