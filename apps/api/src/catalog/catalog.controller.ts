import {
  BadRequestException,
  Body,
  type CanActivate,
  ConflictException,
  Controller,
  Delete,
  type ExecutionContext,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma, type User } from '@prisma/client';
import {
  chapterSchema,
  examSchema,
  examSubjectSchema,
  examSyllabusNodeSchema,
  Permission,
  subjectSchema,
  subtopicSchema,
  topicSchema,
  type SyllabusNodeDto,
} from '@testwise/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { AppConfigService } from '../app-config/app-config.service';
import { EXAM_PUBLIC_SELECT, invalidateHomeCache } from '../cms/cms.service';
import { AdminActor, AdminAuthGuard, CurrentUser, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';
import { TokensService } from '../common/tokens.service';
import { TtlCache } from '../common/ttl-cache';
import { ZodPipe } from '../common/zod.pipe';
import { StakeDuelCategoriesService } from '../duels/stake-duel-categories.service';
import { PracticeService } from '../practice/practice.service';
import { StoreService } from '../store/store.service';
import { TournamentsService } from '../tournaments/tournaments.service';
import {
  examFollowBodySchema,
  examHubPyqsQuerySchema,
  ExamHubService,
  type ExamHubPyqsQueryInput,
} from './exam-hub.service';

const catalogCache = new TtlCache(60_000, 100);

type OptionalAuthRequest = Request & { user?: { id: string } };

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    @Optional() @Inject(TokensService) private readonly tokens?: TokensService,
    @Optional() @Inject(PrismaService) private readonly prisma?: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<OptionalAuthRequest>();
    const auth = req.headers?.authorization;
    if (auth?.startsWith('Bearer ') && this.tokens) {
      try {
        const payload = await this.tokens.verifyAccess('USER', auth.slice(7));
        if (this.prisma?.user?.findUnique) {
          const user = await this.prisma.user.findUnique({
            where: { id: payload.sub },
            select: { id: true, status: true, deletedAt: true },
          });
          req.user = user && user.status === 'ACTIVE' && !user.deletedAt ? { id: user.id } : undefined;
        } else {
          req.user = { id: payload.sub };
        }
      } catch {
        req.user = undefined;
      }
    }
    return true;
  }
}

const chapterUpdateSchema = chapterSchema.partial();
const topicUpdateSchema = topicSchema.partial();
const subtopicUpdateSchema = subtopicSchema.partial();
const examSubjectUpdateSchema = examSubjectSchema.partial();
const examSyllabusNodeUpdateSchema = examSyllabusNodeSchema.partial();

type ExamCountRow = {
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  gs: number;
  gc: number;
  gt: number;
  gst: number;
  cnt: number;
};

type TaxonomyCountRow = {
  level: string;
  entityId: string;
  totalCount: number;
  eligibleCount: number;
};

@Controller(['v1/catalog', 'v1'])
export class CatalogController {
  private fallbackHub?: ExamHubService;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly examHub?: ExamHubService,
    @Optional() private readonly config?: AppConfigService,
    @Optional() private readonly store?: StoreService,
    @Optional() private readonly tournaments?: TournamentsService,
    @Optional() private readonly stakeCategories?: StakeDuelCategoriesService,
    @Optional() private readonly tokens?: TokensService,
    @Optional() private readonly practice?: PracticeService,
  ) {}

  private get hub(): ExamHubService {
    if (this.examHub) return this.examHub;
    return (this.fallbackHub ??= new ExamHubService(
      this.prisma,
      this.config,
      this.store,
      this.tournaments,
      this.stakeCategories,
    ));
  }

  private async resolveOptionalUserId(req: OptionalAuthRequest): Promise<string | undefined> {
    if (req.user?.id) return req.user.id;
    const auth = req.headers?.authorization;
    if (auth?.startsWith('Bearer ') && this.tokens) {
      try {
        const payload = await this.tokens.verifyAccess('USER', auth.slice(7));
        const user = await this.prisma.user?.findUnique?.({
          where: { id: payload.sub },
          select: { id: true, status: true, deletedAt: true },
        });
        if (!user || (user.status === 'ACTIVE' && !user.deletedAt)) {
          return payload.sub;
        }
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  @Get('exams')
  exams() {
    return catalogCache.get('exams', () => this.hub.listPublicExams());
  }

  @Get('exams/:slug/hub')
  @UseGuards(OptionalJwtAuthGuard)
  async examHubDetail(@Param('slug') slug: string, @Req() req: OptionalAuthRequest) {
    const userId = await this.resolveOptionalUserId(req);
    return this.hub.getExamHub(slug, userId);
  }

  @Get('exams/:slug/pyqs')
  @UseGuards(OptionalJwtAuthGuard)
  async examPyqs(
    @Param('slug') slug: string,
    @Query(new ZodPipe(examHubPyqsQuerySchema)) query: ExamHubPyqsQueryInput,
    @Req() req: OptionalAuthRequest,
  ) {
    const userId = await this.resolveOptionalUserId(req);
    return this.hub.getExamPyqs(slug, query, userId);
  }

  @Post('exams/:slug/pyqs/practice')
  @UseGuards(UserAuthGuard)
  async startPyqPractice(
    @Param('slug') slug: string,
    @CurrentUser() user: User,
    @Body(new ZodPipe(examHubPyqsQuerySchema)) filters: ExamHubPyqsQueryInput,
  ) {
    if (!this.practice) throw new NotFoundException('Practice is unavailable');
    const [exam, selection] = await Promise.all([
      this.prisma.exam.findUnique({ where: { slug }, select: { id: true, nameEn: true } }),
      this.hub.getExamPyqs(slug, { ...filters, page: 1, pageSize: 15 }, user.id, true),
    ]);
    if (!exam || !selection.items.length) throw new NotFoundException('No questions match the selected filters');
    return this.practice.createSession(user.id, {
      mode: 'PYQ',
      examId: exam.id,
      examYear: filters.year,
      subjectId: filters.subjectId,
      chapterId: filters.chapterId,
      topicId: filters.topicId,
      questionIds: selection.items.map((question) => question.id),
      count: selection.items.length,
      titleEn: [exam.nameEn, 'Past questions', filters.year].filter(Boolean).join(' · ').slice(0, 160),
      language: user.language,
      includeSolved: true,
      onlyBookmarked: false,
      bilingualOnly: false,
      hasShortcut: false,
    });
  }

  @Post('exams/:slug/follow')
  @UseGuards(UserAuthGuard)
  followExam(
    @Param('slug') slug: string,
    @CurrentUser() user: User,
    @Body(new ZodPipe(examFollowBodySchema)) body: { following?: boolean },
  ) {
    return this.hub.toggleFollowExam(slug, user.id, body?.following);
  }

  /** Public 5-level exam syllabus tree with live publishEligible & APPROVED question counts. */
  @Get('exams/:slug/syllabus')
  async examSyllabus(@Param('slug') slug: string) {
    return catalogCache.get(`syllabus:${slug}`, async () => {
      const exam = await this.prisma.exam.findUnique({ where: { slug }, select: { ...EXAM_PUBLIC_SELECT, active: true } });
      if (!exam || !exam.active) throw new NotFoundException('Exam not found');

    const [examSubjects, rawNodes, countRows] = await Promise.all([
      this.prisma.examSubject.findMany({
        where: { examId: exam.id, active: true },
        orderBy: [{ sortOrder: 'asc' }, { subject: { nameEn: 'asc' } }],
        include: { subject: true },
      }),
      this.prisma.examSyllabusNode.findMany({
        where: { examId: exam.id, active: true },
        orderBy: [{ sortOrder: 'asc' }, { titleEn: 'asc' }],
      }),
      this.prisma
        .$queryRaw<ExamCountRow[]>`
          WITH matched AS (
            SELECT DISTINCT
              q.id AS "questionId",
              COALESCE(qc."subjectId", q."subjectId") AS "subjectId",
              COALESCE(qc."chapterId", q."chapterId", tp."chapterId") AS "chapterId",
              COALESCE(qc."topicId", q."topicId") AS "topicId",
              COALESCE(qc."subtopicId", q."subtopicId") AS "subtopicId"
            FROM "Question" q
            LEFT JOIN "QuestionClassification" qc
              ON qc."questionId" = q.id
             AND qc."examId" = ${exam.id}
             AND qc."status" != 'REJECTED'
            LEFT JOIN "Topic" tp
              ON tp.id = COALESCE(qc."topicId", q."topicId")
            WHERE q."status" = 'APPROVED'
              AND q."publishEligible" = true
              AND (q."examId" = ${exam.id} OR qc.id IS NOT NULL)
          )
          SELECT
            "subjectId",
            "chapterId",
            "topicId",
            "subtopicId",
            GROUPING("subjectId")::int AS gs,
            GROUPING("chapterId")::int AS gc,
            GROUPING("topicId")::int AS gt,
            GROUPING("subtopicId")::int AS gst,
            COUNT(DISTINCT "questionId")::int AS cnt
          FROM matched
          GROUP BY GROUPING SETS ((), ("subjectId"), ("chapterId"), ("topicId"), ("subtopicId"))
        `
        .catch(() => [] as ExamCountRow[]),
    ]);

    let totalQuestions = 0;
    const subjectCounts = new Map<string, number>();
    const chapterCounts = new Map<string, number>();
    const topicCounts = new Map<string, number>();
    const subtopicCounts = new Map<string, number>();

    for (const r of countRows) {
      if (r.gs === 1 && r.gc === 1 && r.gt === 1 && r.gst === 1) totalQuestions = r.cnt;
      else if (r.gs === 0 && r.subjectId) subjectCounts.set(r.subjectId, r.cnt);
      else if (r.gc === 0 && r.chapterId) chapterCounts.set(r.chapterId, r.cnt);
      else if (r.gt === 0 && r.topicId) topicCounts.set(r.topicId, r.cnt);
      else if (r.gst === 0 && r.subtopicId) subtopicCounts.set(r.subtopicId, r.cnt);
    }

    const fallbackSubjectIds = new Set<string>();
    if (!examSubjects.length) {
      for (const n of rawNodes) if (n.subjectId) fallbackSubjectIds.add(n.subjectId);
      for (const sid of subjectCounts.keys()) fallbackSubjectIds.add(sid);
    }
    const fallbackSubjects = fallbackSubjectIds.size
      ? await this.prisma.subject.findMany({ where: { id: { in: [...fallbackSubjectIds] } }, orderBy: { nameEn: 'asc' } })
      : [];

    const subjectEntries = examSubjects.length
      ? examSubjects.map((es) => ({
          id: es.id,
          subjectId: es.subjectId,
          slug: es.subject.slug,
          nameEn: es.displayNameEn || es.subject.nameEn,
          nameHi: es.displayNameHi || es.subject.nameHi,
          displayNameEn: es.displayNameEn,
          displayNameHi: es.displayNameHi,
          sortOrder: es.sortOrder,
        }))
      : fallbackSubjects.map((s, idx) => ({
          id: s.id,
          subjectId: s.id,
          slug: s.slug,
          nameEn: s.nameEn,
          nameHi: s.nameHi,
          displayNameEn: null,
          displayNameHi: null,
          sortOrder: idx,
        }));

    const subjectIds = subjectEntries.map((s) => s.subjectId);
    const [chapters, ungroupedTopics] = subjectIds.length
      ? await Promise.all([
          this.prisma.chapter.findMany({
            where: { subjectId: { in: subjectIds } },
            orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
            include: {
              topics: {
                orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
                include: { subtopics: { orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }] } },
              },
            },
          }),
          this.prisma.topic.findMany({
            where: { subjectId: { in: subjectIds }, chapterId: null },
            orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
            include: { subtopics: { orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }] } },
          }),
        ])
      : [[], []];

    const chaptersBySubject = new Map<string, typeof chapters>();
    for (const ch of chapters) {
      const list = chaptersBySubject.get(ch.subjectId) ?? [];
      list.push(ch);
      chaptersBySubject.set(ch.subjectId, list);
    }
    const ungroupedBySubject = new Map<string, typeof ungroupedTopics>();
    for (const tp of ungroupedTopics) {
      const list = ungroupedBySubject.get(tp.subjectId) ?? [];
      list.push(tp);
      ungroupedBySubject.set(tp.subjectId, list);
    }

    const mapTopic = (tp: (typeof chapters)[number]['topics'][number]) => ({
      id: tp.id,
      slug: tp.slug,
      nameEn: tp.nameEn,
      nameHi: tp.nameHi,
      sortOrder: tp.sortOrder,
      questionCount: topicCounts.get(tp.id) ?? 0,
      subtopics: tp.subtopics.map((st) => ({
        id: st.id,
        slug: st.slug,
        nameEn: st.nameEn,
        nameHi: st.nameHi,
        sortOrder: st.sortOrder,
        questionCount: subtopicCounts.get(st.id) ?? 0,
      })),
    });

    const subjects = subjectEntries.map((s) => ({
      ...s,
      examId: exam.id,
      questionCount: subjectCounts.get(s.subjectId) ?? 0,
      chapters: (chaptersBySubject.get(s.subjectId) ?? []).map((ch) => ({
        id: ch.id,
        slug: ch.slug,
        nameEn: ch.nameEn,
        nameHi: ch.nameHi,
        description: ch.description,
        sortOrder: ch.sortOrder,
        questionCount: chapterCounts.get(ch.id) ?? 0,
        topics: ch.topics.map(mapTopic),
      })),
      ungroupedTopics: (ungroupedBySubject.get(s.subjectId) ?? []).map(mapTopic),
    }));

    const childrenByParent = new Map<string, typeof rawNodes>();
    for (const node of rawNodes) {
      const key = node.parentId ?? '__root__';
      const list = childrenByParent.get(key) ?? [];
      list.push(node);
      childrenByParent.set(key, list);
    }

    const buildNodeTree = (parentKey: string): SyllabusNodeDto[] =>
      (childrenByParent.get(parentKey) ?? []).map((n) => {
        const children = buildNodeTree(n.id);
        let directCount: number | undefined;
        if (n.nodeType === 'SUBTOPIC' && n.subtopicId) directCount = subtopicCounts.get(n.subtopicId) ?? 0;
        else if (n.nodeType === 'TOPIC' && n.topicId) directCount = topicCounts.get(n.topicId) ?? 0;
        else if (n.nodeType === 'CHAPTER' && n.chapterId) directCount = chapterCounts.get(n.chapterId) ?? 0;
        else if (n.nodeType === 'SUBJECT' && n.subjectId) directCount = subjectCounts.get(n.subjectId) ?? 0;

        const childSum = children.reduce((acc, c) => acc + (c.questionCount ?? 0), 0);
        return {
          id: n.id,
          examId: n.examId,
          parentId: n.parentId,
          nodeType: n.nodeType,
          subjectId: n.subjectId,
          chapterId: n.chapterId,
          topicId: n.topicId,
          subtopicId: n.subtopicId,
          titleEn: n.titleEn,
          titleHi: n.titleHi,
          officialCode: n.officialCode,
          weightagePercent: n.weightagePercent,
          sortOrder: n.sortOrder,
          questionCount: directCount ?? childSum,
          children,
        };
      });

      const { active: _active, ...publicExam } = exam;
      return {
        exam: publicExam,
        totalQuestions,
        subjects,
        syllabusNodes: buildNodeTree('__root__'),
      };
    });
  }
}

function uniqueGuard(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    throw new ConflictException('Slug or mapping already in use');
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw new NotFoundException();
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') {
    throw new ConflictException('This item is in use and cannot be deleted');
  }
  throw e;
}

function examWriteData(body: z.infer<typeof examSchema>) {
  const { hubConfig, ...rest } = body;
  return {
    ...rest,
    nameHi: body.nameHi || null,
    taglineEn: body.taglineEn || null,
    taglineHi: body.taglineHi || null,
    descriptionEn: body.descriptionEn || null,
    descriptionHi: body.descriptionHi || null,
    imageUrl: body.imageUrl || null,
    heroColor: body.heroColor || null,
    ...(hubConfig !== undefined && {
      hubConfig: hubConfig === null ? Prisma.DbNull : (hubConfig as Prisma.InputJsonValue),
    }),
  };
}

@Controller('v1/admin/taxonomy')
@UseGuards(AdminAuthGuard)
export class AdminTaxonomyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly storage?: StorageService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private invalidateCatalog() {
    catalogCache.clear();
    invalidateHomeCache(this.redis);
  }

  @Get()
  @RequirePermission(Permission.CONTENT_READ)
  async all() {
    const [exams, subjects] = await Promise.all([
      this.prisma.exam.findMany({ orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }], include: { _count: { select: { questions: true } } } }),
      this.prisma.subject.findMany({ orderBy: { nameEn: 'asc' }, include: { topics: { orderBy: { nameEn: 'asc' } }, _count: { select: { questions: true } } } }),
    ]);
    return { exams, subjects };
  }

  /** Full 5-level taxonomy tree with canonical chapters, topics, subtopics, exam mappings, and live question counts. */
  @Get('tree')
  @RequirePermission(Permission.CONTENT_READ)
  async tree() {
    const [exams, subjects, examSubjects, countRows] = await Promise.all([
      this.prisma.exam.findMany({ orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }] }),
      this.prisma.subject.findMany({
        orderBy: { nameEn: 'asc' },
        include: {
          chapters: {
            orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
            include: {
              topics: {
                orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
                include: { subtopics: { orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }] } },
              },
            },
          },
          topics: {
            orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
            include: { subtopics: { orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }] } },
          },
        },
      }),
      this.prisma.examSubject.findMany({
        orderBy: [{ examId: 'asc' }, { sortOrder: 'asc' }],
        include: {
          exam: { select: { id: true, slug: true, nameEn: true } },
          subject: { select: { id: true, slug: true, nameEn: true } },
        },
      }),
      this.prisma
        .$queryRaw<TaxonomyCountRow[]>`
          SELECT 'EXAM' AS level, eid AS "entityId",
            COUNT(DISTINCT qid)::int AS "totalCount",
            COUNT(DISTINCT CASE WHEN eligible THEN qid END)::int AS "eligibleCount"
          FROM (
            SELECT q.id AS qid, q."examId" AS eid, (q.status = 'APPROVED' AND q."publishEligible") AS eligible
            FROM "Question" q WHERE q."examId" IS NOT NULL
            UNION
            SELECT qc."questionId" AS qid, qc."examId" AS eid, (q.status = 'APPROVED' AND q."publishEligible") AS eligible
            FROM "QuestionClassification" qc JOIN "Question" q ON q.id = qc."questionId"
            WHERE qc."examId" IS NOT NULL AND qc.status != 'REJECTED'
          ) e GROUP BY eid
          UNION ALL
          SELECT 'SUBJECT', "subjectId", COUNT(*)::int, COUNT(*) FILTER (WHERE status = 'APPROVED' AND "publishEligible")::int
          FROM "Question" GROUP BY "subjectId"
          UNION ALL
          SELECT 'CHAPTER', "chapterId", COUNT(*)::int, COUNT(*) FILTER (WHERE status = 'APPROVED' AND "publishEligible")::int
          FROM "Question" WHERE "chapterId" IS NOT NULL GROUP BY "chapterId"
          UNION ALL
          SELECT 'TOPIC', "topicId", COUNT(*)::int, COUNT(*) FILTER (WHERE status = 'APPROVED' AND "publishEligible")::int
          FROM "Question" WHERE "topicId" IS NOT NULL GROUP BY "topicId"
          UNION ALL
          SELECT 'SUBTOPIC', "subtopicId", COUNT(*)::int, COUNT(*) FILTER (WHERE status = 'APPROVED' AND "publishEligible")::int
          FROM "Question" WHERE "subtopicId" IS NOT NULL GROUP BY "subtopicId"
        `
        .catch(() => [] as TaxonomyCountRow[]),
    ]);

    const countMap = new Map<string, { totalCount: number; eligibleCount: number }>();
    for (const r of countRows) countMap.set(`${r.level}:${r.entityId}`, { totalCount: r.totalCount, eligibleCount: r.eligibleCount });
    const countsFor = (level: string, id: string) => countMap.get(`${level}:${id}`) ?? { totalCount: 0, eligibleCount: 0 };

    const examSubjectsByExam = new Map<string, typeof examSubjects>();
    for (const es of examSubjects) {
      const list = examSubjectsByExam.get(es.examId) ?? [];
      list.push(es);
      examSubjectsByExam.set(es.examId, list);
    }

    const mapTopic = (tp: (typeof subjects)[number]['topics'][number]) => {
      const tc = countsFor('TOPIC', tp.id);
      return {
        ...tp,
        questionCount: tc.totalCount,
        publishEligibleCount: tc.eligibleCount,
        subtopics: tp.subtopics.map((st) => {
          const sc = countsFor('SUBTOPIC', st.id);
          return { ...st, questionCount: sc.totalCount, publishEligibleCount: sc.eligibleCount };
        }),
      };
    };

    return {
      exams: exams.map((e) => {
        const ec = countsFor('EXAM', e.id);
        return {
          ...e,
          questionCount: ec.totalCount,
          publishEligibleCount: ec.eligibleCount,
          examSubjects: examSubjectsByExam.get(e.id) ?? [],
        };
      }),
      subjects: subjects.map((s) => {
        const sc = countsFor('SUBJECT', s.id);
        return {
          ...s,
          questionCount: sc.totalCount,
          publishEligibleCount: sc.eligibleCount,
          chapters: s.chapters.map((ch) => {
            const cc = countsFor('CHAPTER', ch.id);
            return {
              ...ch,
              questionCount: cc.totalCount,
              publishEligibleCount: cc.eligibleCount,
              topics: ch.topics.map(mapTopic),
            };
          }),
          topics: s.topics.map(mapTopic),
          ungroupedTopics: s.topics.filter((t) => !t.chapterId).map(mapTopic),
        };
      }),
      examSubjects,
    };
  }

  // Exams
  @Post('exams/image')
  @RequirePermission(Permission.CONTENT_WRITE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadExamImage(@UploadedFile() file?: { originalname: string; buffer: Buffer }) {
    if (!file) throw new BadRequestException('Attach an image as "file"');
    if (!this.storage) throw new BadRequestException('Storage service unavailable');
    return { url: await this.storage.saveImage(file.originalname, file.buffer, 'exams') };
  }

  @Post('exams')
  @RequirePermission(Permission.CONTENT_WRITE)
  async createExam(@Body(new ZodPipe(examSchema)) body: z.infer<typeof examSchema>, @AdminActor() actor: AuditActor) {
    const exam = await this.prisma.exam.create({ data: examWriteData(body) }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'exam.create', entityType: 'Exam', entityId: exam.id, after: exam });
    return exam;
  }

  @Put('exams/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async updateExam(@Param('id') id: string, @Body(new ZodPipe(examSchema)) body: z.infer<typeof examSchema>, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.exam.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Exam not found');
    const exam = await this.prisma.exam.update({ where: { id }, data: examWriteData(body) }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'exam.update', entityType: 'Exam', entityId: id, before, after: exam });
    return exam;
  }

  @Delete('exams/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async deleteExam(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.exam.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Exam not found');

    const [questionsCount, testsCount, tournamentsCount, seriesCount, attemptsCount] = await Promise.all([
      this.prisma.question.count({ where: { examId: id } }),
      this.prisma.test.count({ where: { examId: id } }),
      this.prisma.tournament.count({ where: { examId: id } }),
      this.prisma.testSeries.count({ where: { examId: id } }),
      this.prisma.attempt.count({
        where: { OR: [{ test: { examId: id } }, { tournament: { examId: id } }] },
      }),
    ]);

    const linked: string[] = [];
    if (questionsCount > 0) linked.push(`${questionsCount} question${questionsCount === 1 ? '' : 's'}`);
    if (testsCount > 0) linked.push(`${testsCount} test${testsCount === 1 ? '' : 's'}`);
    if (tournamentsCount > 0) linked.push(`${tournamentsCount} tournament${tournamentsCount === 1 ? '' : 's'}`);
    if (seriesCount > 0) linked.push(`${seriesCount} test series`);
    if (attemptsCount > 0) linked.push(`${attemptsCount} attempt${attemptsCount === 1 ? '' : 's'}`);

    if (linked.length > 0) {
      throw new BadRequestException(
        `Cannot delete exam "${before.nameEn}" because it has linked ${linked.join(', ')}. Deactivate it or unlink those records first.`,
      );
    }

    await this.prisma.exam.delete({ where: { id } }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'exam.delete', entityType: 'Exam', entityId: id, before });
    return { ok: true };
  }

  // Subjects
  @Post('subjects')
  @RequirePermission(Permission.CONTENT_WRITE)
  async createSubject(@Body(new ZodPipe(subjectSchema)) body: z.infer<typeof subjectSchema>, @AdminActor() actor: AuditActor) {
    const subject = await this.prisma.subject.create({ data: body }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'subject.create', entityType: 'Subject', entityId: subject.id, after: subject });
    return subject;
  }

  @Put('subjects/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async updateSubject(@Param('id') id: string, @Body(new ZodPipe(subjectSchema)) body: z.infer<typeof subjectSchema>, @AdminActor() actor: AuditActor) {
    const subject = await this.prisma.subject.update({ where: { id }, data: body }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'subject.update', entityType: 'Subject', entityId: id, after: subject });
    return subject;
  }

  @Delete('subjects/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async deleteSubject(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    await this.prisma.subject.delete({ where: { id } }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'subject.delete', entityType: 'Subject', entityId: id });
    return { ok: true };
  }

  // Chapters
  @Get('chapters')
  @RequirePermission(Permission.CONTENT_READ)
  chapters(@Query('subjectId') subjectId?: string) {
    return this.prisma.chapter.findMany({
      where: { ...(subjectId && { subjectId }) },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      include: { _count: { select: { topics: true, questions: true } } },
    });
  }

  @Post('chapters')
  @RequirePermission(Permission.CONTENT_WRITE)
  async createChapter(@Body(new ZodPipe(chapterSchema)) body: z.infer<typeof chapterSchema>, @AdminActor() actor: AuditActor) {
    const subject = await this.prisma.subject.findUnique({ where: { id: body.subjectId } });
    if (!subject) throw new BadRequestException('Unknown subject');
    const chapter = await this.prisma.chapter
      .create({ data: { ...body, nameHi: body.nameHi || null, description: body.description || null } })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'chapter.create', entityType: 'Chapter', entityId: chapter.id, after: chapter });
    return chapter;
  }

  @Put('chapters/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async updateChapter(
    @Param('id') id: string,
    @Body(new ZodPipe(chapterUpdateSchema)) body: z.infer<typeof chapterUpdateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.chapter.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Chapter not found');
    if (body.subjectId) {
      const subject = await this.prisma.subject.findUnique({ where: { id: body.subjectId } });
      if (!subject) throw new BadRequestException('Unknown subject');
    }
    const chapter = await this.prisma.chapter
      .update({
        where: { id },
        data: {
          ...(body.subjectId !== undefined && { subjectId: body.subjectId }),
          ...(body.slug !== undefined && { slug: body.slug }),
          ...(body.nameEn !== undefined && { nameEn: body.nameEn }),
          ...(body.nameHi !== undefined && { nameHi: body.nameHi || null }),
          ...(body.description !== undefined && { description: body.description || null }),
          ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
        },
      })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'chapter.update', entityType: 'Chapter', entityId: id, before, after: chapter });
    return chapter;
  }

  @Delete('chapters/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async deleteChapter(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    await this.prisma.chapter.delete({ where: { id } }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'chapter.delete', entityType: 'Chapter', entityId: id });
    return { ok: true };
  }

  // Topics
  @Post('topics')
  @RequirePermission(Permission.CONTENT_WRITE)
  async createTopic(@Body(new ZodPipe(topicSchema)) body: z.infer<typeof topicSchema>, @AdminActor() actor: AuditActor) {
    const subject = await this.prisma.subject.findUnique({ where: { id: body.subjectId } });
    if (!subject) throw new BadRequestException('Unknown subject');
    if (body.chapterId) {
      const ch = await this.prisma.chapter.findUnique({ where: { id: body.chapterId } });
      if (!ch || ch.subjectId !== body.subjectId) throw new BadRequestException('Chapter does not belong to the selected subject');
    }
    const topic = await this.prisma.topic
      .create({ data: { ...body, chapterId: body.chapterId || null, nameHi: body.nameHi || null } })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'topic.create', entityType: 'Topic', entityId: topic.id, after: topic });
    return topic;
  }

  @Put('topics/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async updateTopic(
    @Param('id') id: string,
    @Body(new ZodPipe(topicUpdateSchema)) body: z.infer<typeof topicUpdateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.topic.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Topic not found');
    const targetSubjectId = body.subjectId ?? before.subjectId;
    if (body.subjectId) {
      const subject = await this.prisma.subject.findUnique({ where: { id: body.subjectId } });
      if (!subject) throw new BadRequestException('Unknown subject');
    }
    if (body.chapterId) {
      const ch = await this.prisma.chapter.findUnique({ where: { id: body.chapterId } });
      if (!ch || ch.subjectId !== targetSubjectId) {
        throw new BadRequestException('Chapter does not belong to the selected subject');
      }
    }
    const topic = await this.prisma.topic
      .update({
        where: { id },
        data: {
          ...(body.subjectId !== undefined && { subjectId: body.subjectId }),
          ...(body.chapterId !== undefined && { chapterId: body.chapterId || null }),
          ...(body.slug !== undefined && { slug: body.slug }),
          ...(body.nameEn !== undefined && { nameEn: body.nameEn }),
          ...(body.nameHi !== undefined && { nameHi: body.nameHi || null }),
          ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
        },
      })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'topic.update', entityType: 'Topic', entityId: id, before, after: topic });
    return topic;
  }

  @Delete('topics/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async deleteTopic(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    await this.prisma.topic.delete({ where: { id } }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'topic.delete', entityType: 'Topic', entityId: id });
    return { ok: true };
  }

  @Get('topics')
  @RequirePermission(Permission.CONTENT_READ)
  topics(@Query('subjectId') subjectId?: string, @Query('chapterId') chapterId?: string) {
    return this.prisma.topic.findMany({
      where: { ...(subjectId && { subjectId }), ...(chapterId && { chapterId }) },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
    });
  }

  // Subtopics
  @Get('subtopics')
  @RequirePermission(Permission.CONTENT_READ)
  subtopics(@Query('topicId') topicId?: string) {
    return this.prisma.subtopic.findMany({
      where: { ...(topicId && { topicId }) },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
    });
  }

  @Post('subtopics')
  @RequirePermission(Permission.CONTENT_WRITE)
  async createSubtopic(@Body(new ZodPipe(subtopicSchema)) body: z.infer<typeof subtopicSchema>, @AdminActor() actor: AuditActor) {
    const topic = await this.prisma.topic.findUnique({ where: { id: body.topicId } });
    if (!topic) throw new BadRequestException('Unknown topic');
    const subtopic = await this.prisma.subtopic
      .create({ data: { ...body, nameHi: body.nameHi || null } })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'subtopic.create', entityType: 'Subtopic', entityId: subtopic.id, after: subtopic });
    return subtopic;
  }

  @Put('subtopics/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async updateSubtopic(
    @Param('id') id: string,
    @Body(new ZodPipe(subtopicUpdateSchema)) body: z.infer<typeof subtopicUpdateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.subtopic.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Subtopic not found');
    if (body.topicId) {
      const topic = await this.prisma.topic.findUnique({ where: { id: body.topicId } });
      if (!topic) throw new BadRequestException('Unknown topic');
    }
    const subtopic = await this.prisma.subtopic
      .update({
        where: { id },
        data: {
          ...(body.topicId !== undefined && { topicId: body.topicId }),
          ...(body.slug !== undefined && { slug: body.slug }),
          ...(body.nameEn !== undefined && { nameEn: body.nameEn }),
          ...(body.nameHi !== undefined && { nameHi: body.nameHi || null }),
          ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
        },
      })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'subtopic.update', entityType: 'Subtopic', entityId: id, before, after: subtopic });
    return subtopic;
  }

  @Delete('subtopics/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async deleteSubtopic(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    await this.prisma.subtopic.delete({ where: { id } }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'subtopic.delete', entityType: 'Subtopic', entityId: id });
    return { ok: true };
  }

  // ExamSubjects
  @Get('exam-subjects')
  @RequirePermission(Permission.CONTENT_READ)
  examSubjects(@Query('examId') examId?: string) {
    return this.prisma.examSubject.findMany({
      where: { ...(examId && { examId }) },
      orderBy: [{ sortOrder: 'asc' }, { subject: { nameEn: 'asc' } }],
      include: {
        exam: { select: { id: true, slug: true, nameEn: true } },
        subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
      },
    });
  }

  @Post('exam-subjects')
  @RequirePermission(Permission.CONTENT_WRITE)
  async createExamSubject(@Body(new ZodPipe(examSubjectSchema)) body: z.infer<typeof examSubjectSchema>, @AdminActor() actor: AuditActor) {
    const [exam, subject] = await Promise.all([
      this.prisma.exam.findUnique({ where: { id: body.examId } }),
      this.prisma.subject.findUnique({ where: { id: body.subjectId } }),
    ]);
    if (!exam) throw new BadRequestException('Unknown exam');
    if (!subject) throw new BadRequestException('Unknown subject');
    const es = await this.prisma.examSubject
      .create({
        data: {
          ...body,
          displayNameEn: body.displayNameEn || null,
          displayNameHi: body.displayNameHi || null,
        },
        include: { subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } } },
      })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'exam_subject.create', entityType: 'ExamSubject', entityId: es.id, after: es });
    return es;
  }

  @Put('exam-subjects/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async updateExamSubject(
    @Param('id') id: string,
    @Body(new ZodPipe(examSubjectUpdateSchema)) body: z.infer<typeof examSubjectUpdateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.examSubject.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('ExamSubject not found');
    const es = await this.prisma.examSubject
      .update({
        where: { id },
        data: {
          ...(body.displayNameEn !== undefined && { displayNameEn: body.displayNameEn || null }),
          ...(body.displayNameHi !== undefined && { displayNameHi: body.displayNameHi || null }),
          ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
          ...(body.active !== undefined && { active: body.active }),
        },
      })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'exam_subject.update', entityType: 'ExamSubject', entityId: id, before, after: es });
    return es;
  }

  @Delete('exam-subjects/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async deleteExamSubject(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    await this.prisma.examSubject.delete({ where: { id } }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'exam_subject.delete', entityType: 'ExamSubject', entityId: id });
    return { ok: true };
  }

  // ExamSyllabusNodes
  @Get('syllabus-nodes')
  @RequirePermission(Permission.CONTENT_READ)
  syllabusNodes(@Query('examId') examId?: string, @Query('includeInactive') includeInactive?: string) {
    return this.prisma.examSyllabusNode.findMany({
      where: {
        ...(examId && { examId }),
        ...(includeInactive !== 'true' && { active: true }),
      },
      orderBy: [{ sortOrder: 'asc' }, { titleEn: 'asc' }],
      include: {
        subject: { select: { id: true, slug: true, nameEn: true } },
        chapter: { select: { id: true, slug: true, nameEn: true } },
        topic: { select: { id: true, slug: true, nameEn: true } },
        subtopic: { select: { id: true, slug: true, nameEn: true } },
      },
    });
  }

  private async assertSyllabusNodeRefs(
    data: {
      examId: string;
      parentId?: string | null;
      subjectId?: string | null;
      chapterId?: string | null;
      topicId?: string | null;
      subtopicId?: string | null;
    },
    selfId?: string,
  ) {
    if (selfId && data.parentId === selfId) {
      throw new BadRequestException('A syllabus node cannot be its own parent');
    }
    const [exam, parent, subject, chapter, topic, subtopic] = await Promise.all([
      this.prisma.exam.findUnique({ where: { id: data.examId }, select: { id: true } }),
      data.parentId ? this.prisma.examSyllabusNode.findUnique({ where: { id: data.parentId }, select: { id: true, examId: true } }) : Promise.resolve(null),
      data.subjectId ? this.prisma.subject.findUnique({ where: { id: data.subjectId }, select: { id: true } }) : Promise.resolve(null),
      data.chapterId ? this.prisma.chapter.findUnique({ where: { id: data.chapterId }, select: { id: true } }) : Promise.resolve(null),
      data.topicId ? this.prisma.topic.findUnique({ where: { id: data.topicId }, select: { id: true } }) : Promise.resolve(null),
      data.subtopicId ? this.prisma.subtopic.findUnique({ where: { id: data.subtopicId }, select: { id: true } }) : Promise.resolve(null),
    ]);
    if (!exam) throw new BadRequestException('Unknown exam');
    if (data.parentId && (!parent || parent.examId !== data.examId)) {
      throw new BadRequestException('Parent syllabus node must belong to the same exam');
    }
    if (data.subjectId && !subject) throw new BadRequestException('Unknown subject');
    if (data.chapterId && !chapter) throw new BadRequestException('Unknown chapter');
    if (data.topicId && !topic) throw new BadRequestException('Unknown topic');
    if (data.subtopicId && !subtopic) throw new BadRequestException('Unknown subtopic');
  }

  @Post('syllabus-nodes')
  @RequirePermission(Permission.CONTENT_WRITE)
  async createSyllabusNode(
    @Body(new ZodPipe(examSyllabusNodeSchema)) body: z.infer<typeof examSyllabusNodeSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    await this.assertSyllabusNodeRefs(body);
    const node = await this.prisma.examSyllabusNode
      .create({
        data: {
          ...body,
          parentId: body.parentId || null,
          subjectId: body.subjectId || null,
          chapterId: body.chapterId || null,
          topicId: body.topicId || null,
          subtopicId: body.subtopicId || null,
          titleHi: body.titleHi || null,
          officialCode: body.officialCode || null,
          weightagePercent: body.weightagePercent ?? null,
        },
      })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'syllabus_node.create', entityType: 'ExamSyllabusNode', entityId: node.id, after: node });
    return node;
  }

  @Put('syllabus-nodes/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async updateSyllabusNode(
    @Param('id') id: string,
    @Body(new ZodPipe(examSyllabusNodeUpdateSchema)) body: z.infer<typeof examSyllabusNodeUpdateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.examSyllabusNode.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Syllabus node not found');
    await this.assertSyllabusNodeRefs(
      {
        examId: body.examId ?? before.examId,
        parentId: body.parentId !== undefined ? body.parentId : before.parentId,
        subjectId: body.subjectId !== undefined ? body.subjectId : before.subjectId,
        chapterId: body.chapterId !== undefined ? body.chapterId : before.chapterId,
        topicId: body.topicId !== undefined ? body.topicId : before.topicId,
        subtopicId: body.subtopicId !== undefined ? body.subtopicId : before.subtopicId,
      },
      id,
    );
    const node = await this.prisma.examSyllabusNode
      .update({
        where: { id },
        data: {
          ...(body.examId !== undefined && { examId: body.examId }),
          ...(body.parentId !== undefined && { parentId: body.parentId || null }),
          ...(body.nodeType !== undefined && { nodeType: body.nodeType }),
          ...(body.subjectId !== undefined && { subjectId: body.subjectId || null }),
          ...(body.chapterId !== undefined && { chapterId: body.chapterId || null }),
          ...(body.topicId !== undefined && { topicId: body.topicId || null }),
          ...(body.subtopicId !== undefined && { subtopicId: body.subtopicId || null }),
          ...(body.titleEn !== undefined && { titleEn: body.titleEn }),
          ...(body.titleHi !== undefined && { titleHi: body.titleHi || null }),
          ...(body.officialCode !== undefined && { officialCode: body.officialCode || null }),
          ...(body.weightagePercent !== undefined && { weightagePercent: body.weightagePercent ?? null }),
          ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
          ...(body.active !== undefined && { active: body.active }),
        },
      })
      .catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'syllabus_node.update', entityType: 'ExamSyllabusNode', entityId: id, before, after: node });
    return node;
  }

  @Delete('syllabus-nodes/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async deleteSyllabusNode(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    await this.prisma.examSyllabusNode.delete({ where: { id } }).catch(uniqueGuard);
    this.invalidateCatalog();
    await this.audit.log(actor, { action: 'syllabus_node.delete', entityType: 'ExamSyllabusNode', entityId: id });
    return { ok: true };
  }
}
