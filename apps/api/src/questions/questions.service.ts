import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  type AdminUser,
  type AssetKind,
  type AssetStatus,
  type ClassificationMethod,
  type ClassificationStatus,
  type ErrorReportStatus,
  type Language,
  type LicenceStatus,
  type QuestionRelationType,
  type QuestionStatus,
  type TranslationStatus,
} from '@prisma/client';
import {
  computeCanonicalHash,
  hasPermission,
  type AnswerSpec,
  type ContentBlock,
  type QuestionErrorReportResolveInput,
  type QuestionInput,
  type QuestionPassageInput,
  type QuestionSourceUpsertInput,
  type SolutionDetails,
} from '@testwise/shared';
import { randomUUID } from 'crypto';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';

export const questionInclude = {
  options: { orderBy: { sortOrder: 'asc' } },
  exam: { select: { id: true, slug: true, nameEn: true } },
  subject: { select: { id: true, slug: true, nameEn: true } },
  chapter: { select: { id: true, slug: true, nameEn: true } },
  topic: { select: { id: true, slug: true, nameEn: true } },
  subtopic: { select: { id: true, slug: true, nameEn: true } },
  passage: { select: { id: true, refId: true, titleEn: true, titleHi: true } },
} satisfies Prisma.QuestionInclude;

export const questionDetailInclude = {
  options: { orderBy: { sortOrder: 'asc' } },
  exam: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  chapter: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  topic: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  subtopic: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  passage: true,
  classifications: {
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    include: {
      exam: { select: { id: true, slug: true, nameEn: true } },
      subject: { select: { id: true, slug: true, nameEn: true } },
      chapter: { select: { id: true, slug: true, nameEn: true } },
      topic: { select: { id: true, slug: true, nameEn: true } },
      subtopic: { select: { id: true, slug: true, nameEn: true } },
    },
  },
  sources: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      questionId: true,
      examSlug: true,
      rawSubject: true,
      rawChapter: true,
      rawTopic: true,
      rawSubtopic: true,
      paperName: true,
      examYear: true,
      shiftLabel: true,
      sourceUrl: true,
      sourceQuestionId: true,
      datasetName: true,
      datasetSha256: true,
      licenceName: true,
      licenceUrl: true,
      originalAnswerRaw: true,
      createdAt: true,
    },
  },
  assets: { orderBy: [{ kind: 'asc' }, { position: 'asc' }] },
  translations: { orderBy: { language: 'asc' } },
  relationsFrom: {
    orderBy: { score: 'desc' },
    include: {
      relatedQuestion: { select: { id: true, refId: true, textEn: true, type: true, difficulty: true, status: true } },
    },
  },
  relationsTo: {
    orderBy: { score: 'desc' },
    include: {
      question: { select: { id: true, refId: true, textEn: true, type: true, difficulty: true, status: true } },
    },
  },
  errorReports: {
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: { user: { select: { id: true, displayName: true } } },
  },
  versions: {
    orderBy: { version: 'desc' },
    select: { id: true, version: true, reason: true, changeKind: true, changedById: true, createdAt: true },
  },
} satisfies Prisma.QuestionInclude;

export type QuestionWithRelations = Prisma.QuestionGetPayload<{ include: typeof questionInclude }>;

export interface QuestionFilters {
  q?: string;
  status?: QuestionStatus;
  examId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  subtopicId?: string;
  difficulty?: string;
  type?: string;
  licenceStatus?: LicenceStatus;
  contentVerified?: boolean;
  publishEligible?: boolean;
  hasSolution?: boolean;
  missingHindi?: boolean;
  translationStatus?: TranslationStatus;
  classificationStatus?: ClassificationStatus;
  hasImages?: boolean;
  examYear?: number;
  paperName?: string;
  importBatchId?: string;
  importJobId?: string;
  cursor?: string;
  page: number;
  pageSize: number;
}

export interface ExtendedQuestionInput extends QuestionInput {
  classifications?: {
    examId?: string | null;
    subjectId: string;
    chapterId?: string | null;
    topicId?: string | null;
    subtopicId?: string | null;
    syllabusNodeId?: string | null;
    isPrimary?: boolean;
    confidence?: number;
    method?: ClassificationMethod;
    evidence?: string | null;
    status?: ClassificationStatus;
  }[];
  sources?: {
    examSlug: string;
    rawSubject?: string | null;
    rawChapter?: string | null;
    rawTopic?: string | null;
    rawSubtopic?: string | null;
    paperName?: string | null;
    examYear?: number | null;
    shiftLabel?: string | null;
    sourceUrl?: string | null;
    sourceQuestionId: string;
    datasetName?: string | null;
    datasetSha256?: string | null;
    licenceName?: string | null;
    licenceUrl?: string | null;
    originalAnswerRaw?: string | null;
  }[];
  assets?: {
    optionId?: string | null;
    passageId?: string | null;
    kind: AssetKind;
    position?: number;
    sha256: string;
    mimeType: string;
    width?: number | null;
    height?: number | null;
    byteSize?: number;
    storageKey: string;
    url: string;
    sourceUrl?: string | null;
    altText?: string | null;
    status?: AssetStatus;
  }[];
  translations?: {
    language: Language;
    text: string;
    contentBlocks?: ContentBlock[] | null;
    optionsJson?: unknown;
    solutionText?: string | null;
    solutionBlocks?: ContentBlock[] | null;
    solutionDetails?: SolutionDetails | null;
    status?: TranslationStatus;
    provider?: string | null;
    model?: string | null;
    sourceHash?: string;
    reviewNote?: string | null;
  }[];
  relations?: {
    relatedQuestionId: string;
    relationType: QuestionRelationType;
    score?: number;
    reason?: string | null;
  }[];
}

export interface BulkLicenceInput {
  ids: string[];
  licenceStatus?: LicenceStatus;
  contentVerified?: boolean;
  licence?: string | null;
  note?: string;
}

export interface BulkClassifyInput {
  classificationIds?: string[];
  questionIds?: string[];
  examId?: string | null;
  subjectId?: string;
  chapterId?: string | null;
  topicId?: string | null;
  subtopicId?: string | null;
  syllabusNodeId?: string | null;
  status?: ClassificationStatus;
  isPrimary?: boolean;
  syncPrimaryQuestionColumns?: boolean;
}

type Tx = Prisma.TransactionClient;

const toJsonOrDbNull = (val: unknown) =>
  val === null ? Prisma.DbNull : (val as Prisma.InputJsonValue);

export function computePublishEligible(
  status: QuestionStatus,
  contentVerified: boolean,
  licenceStatus: LicenceStatus,
): boolean {
  return status === 'APPROVED' && contentVerified && (licenceStatus === 'CLEARED' || licenceStatus === 'OWNED');
}

/** Fields copied into a question row from validated input (options handled separately; omitted optional fields are preserved on update). */
export function questionData(input: QuestionInput) {
  return {
    refId: input.refId || null,
    type: input.type,
    difficulty: input.difficulty,
    examId: input.examId || null,
    subjectId: input.subjectId,
    ...(input.chapterId !== undefined && { chapterId: input.chapterId || null }),
    topicId: input.topicId || null,
    ...(input.subtopicId !== undefined && { subtopicId: input.subtopicId || null }),
    ...(input.passageId !== undefined && { passageId: input.passageId || null }),
    classLevel: input.classLevel ?? null,
    textEn: input.textEn,
    textHi: input.textHi || null,
    solutionEn: input.solutionEn || null,
    solutionHi: input.solutionHi || null,
    imageUrl: input.imageUrl || null,
    solutionImageUrl: input.solutionImageUrl || null,
    ...(input.contentBlocks !== undefined && { contentBlocks: toJsonOrDbNull(input.contentBlocks) }),
    ...(input.solutionBlocks !== undefined && { solutionBlocks: toJsonOrDbNull(input.solutionBlocks) }),
    ...(input.solutionDetails !== undefined && { solutionDetails: toJsonOrDbNull(input.solutionDetails) }),
    ...(input.answerSpec !== undefined && { answerSpec: toJsonOrDbNull(input.answerSpec as AnswerSpec | null) }),
    ...(input.expectedTimeSec !== undefined && { expectedTimeSec: input.expectedTimeSec ?? null }),
    ...(input.misconceptionTags !== undefined && { misconceptionTags: input.misconceptionTags }),
    ...(input.canonicalQuestionId !== undefined && { canonicalQuestionId: input.canonicalQuestionId || null }),
    ...(input.sourceDifficulty !== undefined && { sourceDifficulty: input.sourceDifficulty ?? null }),
    ...(input.estimatedDifficulty !== undefined && { estimatedDifficulty: input.estimatedDifficulty ?? null }),
    ...(input.licenceStatus !== undefined && { licenceStatus: input.licenceStatus }),
    ...(input.contentVerified !== undefined && { contentVerified: input.contentVerified }),
    canonicalHash: computeCanonicalHash({ text: input.textEn, options: input.options, type: input.type }),
    correctLabels: input.type === 'NUMERIC' ? [] : input.correctLabels,
    correctNumeric: input.type === 'NUMERIC' ? input.correctNumeric ?? null : null,
    numericTolerance: input.type === 'NUMERIC' ? input.numericTolerance ?? null : null,
    marks: input.marks,
    negativeMarks: input.negativeMarks,
    tags: input.tags,
    source: input.source || null,
    licence: input.licence || null,
  };
}

export function optionRows(input: QuestionInput) {
  if (input.type === 'NUMERIC') return [];
  return input.options.map((o, i) => ({
    label: o.label,
    textEn: o.textEn,
    textHi: o.textHi || null,
    imageUrl: o.imageUrl || null,
    ...(o.contentBlocks !== undefined && { contentBlocks: toJsonOrDbNull(o.contentBlocks) }),
    sortOrder: i,
  }));
}

/** Plain JSON snapshot of a question for version history. */
export function snapshot(q: QuestionWithRelations | Prisma.QuestionGetPayload<{ include: { options: true } }>) {
  return JSON.parse(JSON.stringify(q)) as Prisma.InputJsonValue;
}

@Injectable()
export class QuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async resolveSearchIds(q: string): Promise<string[] | null> {
    if (typeof this.prisma.$queryRaw !== 'function') return null;
    try {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Question"
        WHERE "refId" = ${q}
           OR "id" = ${q}
           OR to_tsvector('english', "textEn") @@ websearch_to_tsquery('english', ${q})
        LIMIT 5000
      `;
      if (!Array.isArray(rows) || rows.length === 0 || rows.length >= 5000) return null;
      return rows.map((r) => r.id);
    } catch {
      return null;
    }
  }

  async list(f: QuestionFilters) {
    const andClauses: Prisma.QuestionWhereInput[] = [];

    const taxonomyFilter: {
      examId?: string;
      subjectId?: string;
      chapterId?: string;
      topicId?: string;
      subtopicId?: string;
    } = {
      ...(f.examId && { examId: f.examId }),
      ...(f.subjectId && { subjectId: f.subjectId }),
      ...(f.chapterId && { chapterId: f.chapterId }),
      ...(f.topicId && { topicId: f.topicId }),
      ...(f.subtopicId && { subtopicId: f.subtopicId }),
    };
    if (f.classificationStatus) {
      andClauses.push({
        classifications: {
          some: {
            status: f.classificationStatus,
            ...taxonomyFilter,
          },
        },
      });
    } else if (Object.keys(taxonomyFilter).length > 0) {
      andClauses.push({
        OR: [
          taxonomyFilter,
          {
            classifications: {
              some: {
                status: { not: 'REJECTED' },
                ...taxonomyFilter,
              },
            },
          },
        ],
      });
    }

    if (f.hasSolution === true) {
      andClauses.push({
        OR: [
          { AND: [{ solutionEn: { not: null } }, { solutionEn: { not: '' } }] },
          { AND: [{ solutionHi: { not: null } }, { solutionHi: { not: '' } }] },
          { solutionImageUrl: { not: null } },
          { solutionBlocks: { not: Prisma.DbNull } },
        ],
      });
    } else if (f.hasSolution === false) {
      andClauses.push({
        AND: [
          { OR: [{ solutionEn: null }, { solutionEn: '' }] },
          { OR: [{ solutionHi: null }, { solutionHi: '' }] },
          { solutionImageUrl: null },
          { solutionBlocks: { equals: Prisma.DbNull } },
        ],
      });
    }

    if (f.missingHindi === true) {
      andClauses.push({ OR: [{ textHi: null }, { textHi: '' }] });
    } else if (f.missingHindi === false) {
      andClauses.push({ AND: [{ textHi: { not: null } }, { textHi: { not: '' } }] });
    }

    if (f.translationStatus) {
      if (f.translationStatus === 'MISSING') {
        andClauses.push({
          OR: [
            { translations: { some: { language: 'HI', status: 'MISSING' } } },
            { AND: [{ OR: [{ textHi: null }, { textHi: '' }] }, { translations: { none: { language: 'HI' } } }] },
          ],
        });
      } else {
        andClauses.push({ translations: { some: { status: f.translationStatus } } });
      }
    }

    if (f.hasImages === true) {
      andClauses.push({
        OR: [
          { imageUrl: { not: null } },
          { solutionImageUrl: { not: null } },
          { assets: { some: {} } },
          { options: { some: { imageUrl: { not: null } } } },
        ],
      });
    } else if (f.hasImages === false) {
      andClauses.push({
        AND: [
          { imageUrl: null },
          { solutionImageUrl: null },
          { assets: { none: {} } },
          { options: { every: { imageUrl: null } } },
        ],
      });
    }

    if (f.examYear != null || f.paperName?.trim()) {
      andClauses.push({
        sources: {
          some: {
            ...(f.examYear != null && { examYear: f.examYear }),
            ...(f.paperName?.trim() && {
              paperName: { contains: f.paperName.trim(), mode: 'insensitive' },
            }),
          },
        },
      });
    }

    const trimmedQ = f.q?.trim();
    if (trimmedQ) {
      if (/^[a-f0-9]{64}$/i.test(trimmedQ)) {
        andClauses.push({ canonicalHash: trimmedQ.toLowerCase() });
      } else {
        const ftsIds = trimmedQ.length >= 2 ? await this.resolveSearchIds(trimmedQ) : null;
        if (ftsIds) {
          andClauses.push({
            OR: [
              { id: { in: ftsIds } },
              { refId: { contains: trimmedQ, mode: 'insensitive' } },
              { tags: { has: trimmedQ } },
            ],
          });
        } else {
          andClauses.push({
            OR: [
              { refId: { contains: trimmedQ, mode: 'insensitive' } },
              { textEn: { contains: trimmedQ, mode: 'insensitive' } },
              { textHi: { contains: trimmedQ, mode: 'insensitive' } },
              { tags: { has: trimmedQ } },
            ],
          });
        }
      }
    }

    const where: Prisma.QuestionWhereInput = {
      ...(f.status && { status: f.status }),
      ...(f.difficulty && { difficulty: f.difficulty as Prisma.EnumDifficultyFilter['equals'] }),
      ...(f.type && { type: f.type as Prisma.EnumQuestionTypeFilter['equals'] }),
      ...(f.licenceStatus && { licenceStatus: f.licenceStatus }),
      ...(typeof f.contentVerified === 'boolean' && { contentVerified: f.contentVerified }),
      ...(typeof f.publishEligible === 'boolean' && { publishEligible: f.publishEligible }),
      ...(f.importBatchId && { importBatchId: f.importBatchId }),
      ...(f.importJobId && { importJobId: f.importJobId }),
      ...(andClauses.length > 0 && { AND: andClauses }),
    };

    const listSelect = {
      id: true,
      refId: true,
      type: true,
      difficulty: true,
      status: true,
      examId: true,
      subjectId: true,
      chapterId: true,
      topicId: true,
      subtopicId: true,
      passageId: true,
      textEn: true,
      textHi: true,
      imageUrl: true,
      solutionImageUrl: true,
      marks: true,
      negativeMarks: true,
      tags: true,
      source: true,
      licence: true,
      licenceStatus: true,
      contentVerified: true,
      publishEligible: true,
      canonicalHash: true,
      canonicalQuestionId: true,
      expectedTimeSec: true,
      attemptCount: true,
      empiricalAccuracy: true,
      empiricalDifficulty: true,
      version: true,
      importBatchId: true,
      importJobId: true,
      createdAt: true,
      updatedAt: true,
      exam: { select: { id: true, slug: true, nameEn: true } },
      subject: { select: { id: true, slug: true, nameEn: true } },
      chapter: { select: { id: true, slug: true, nameEn: true } },
      topic: { select: { id: true, slug: true, nameEn: true } },
      subtopic: { select: { id: true, slug: true, nameEn: true } },
      options: {
        orderBy: { sortOrder: 'asc' as const },
        select: { id: true, label: true, textEn: true, textHi: true, imageUrl: true, sortOrder: true },
      },
      sources: {
        orderBy: [{ examYear: 'desc' as const }, { createdAt: 'asc' as const }],
        select: {
          id: true,
          examSlug: true,
          examYear: true,
          paperName: true,
          shiftLabel: true,
          sourceQuestionId: true,
          createdAt: true,
        },
      },
      _count: { select: { classifications: true, sources: true, assets: true, translations: true, errorReports: true } },
    } satisfies Prisma.QuestionSelect;

    if (f.cursor) {
      const rows = await this.prisma.question.findMany({
        where,
        select: listSelect,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        cursor: { id: f.cursor },
        skip: 1,
        take: f.pageSize + 1,
      });
      const hasMore = rows.length > f.pageSize;
      const items = hasMore ? rows.slice(0, f.pageSize) : rows;
      const nextCursor = hasMore ? items[items.length - 1]?.id ?? null : null;
      return { items, total: null as number | null, page: f.page, pageSize: f.pageSize, hasMore, nextCursor };
    }

    const [items, total] = await Promise.all([
      this.prisma.question.findMany({
        where,
        select: listSelect,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (f.page - 1) * f.pageSize,
        take: f.pageSize,
      }),
      this.prisma.question.count({ where }),
    ]);
    const hasMore = f.page * f.pageSize < total;
    const nextCursor = hasMore ? items[items.length - 1]?.id ?? null : null;
    return { items, total, page: f.page, pageSize: f.pageSize, hasMore, nextCursor };
  }

  /** Fast aggregated KPIs for the 80k+ Question Bank Manager dashboard. */
  async summary() {
    const [
      statusGroups,
      licenceGroups,
      publishEligible,
      contentVerified,
      missingSolutions,
      missingHindi,
      pendingClassifications,
      openErrorReports,
      activeImportJobs,
    ] = await Promise.all([
      this.prisma.question.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.question.groupBy({ by: ['licenceStatus'], _count: { _all: true } }),
      this.prisma.question.count({ where: { publishEligible: true } }),
      this.prisma.question.count({ where: { contentVerified: true } }),
      this.prisma.question.count({
        where: {
          AND: [
            { OR: [{ solutionEn: null }, { solutionEn: '' }] },
            { OR: [{ solutionHi: null }, { solutionHi: '' }] },
            { solutionImageUrl: null },
            { solutionBlocks: { equals: Prisma.DbNull } },
          ],
        },
      }),
      this.prisma.question.count({ where: { OR: [{ textHi: null }, { textHi: '' }] } }),
      this.prisma.questionClassification.count({ where: { status: 'PENDING' } }),
      this.prisma.questionErrorReport.count({ where: { status: { in: ['OPEN', 'TRIAGED'] } } }),
      this.prisma.importJob.count({
        where: { status: { in: ['PENDING', 'STAGING', 'VALIDATING', 'CLASSIFYING', 'IMPORTING', 'PAUSED'] } },
      }),
    ]);

    const byStatus: Record<QuestionStatus, number> = {
      DRAFT: 0,
      IN_REVIEW: 0,
      APPROVED: 0,
      REJECTED: 0,
      RETIRED: 0,
    };
    let total = 0;
    for (const row of statusGroups) {
      byStatus[row.status] = row._count._all;
      total += row._count._all;
    }

    const byLicenceStatus: Record<LicenceStatus, number> = {
      UNVERIFIED: 0,
      PENDING_REVIEW: 0,
      CLEARED: 0,
      RESTRICTED: 0,
      OWNED: 0,
    };
    for (const row of licenceGroups) {
      byLicenceStatus[row.licenceStatus] = row._count._all;
    }

    return {
      total,
      byStatus,
      byLicenceStatus,
      publishEligible,
      contentVerified,
      missingSolutions,
      missingHindi,
      pendingClassifications,
      openErrorReports,
      activeImportJobs,
    };
  }

  /** List canonical hash duplicate groups and multi-source canonical questions. */
  async duplicates(opts: { mode?: string; page: number; pageSize: number }) {
    const mode = opts.mode === 'hash' || opts.mode === 'multisource' ? opts.mode : 'all';
    const offset = (opts.page - 1) * opts.pageSize;

    const hashGroupPromise =
      mode === 'multisource'
        ? Promise.resolve([] as { canonicalHash: string; cnt: number }[])
        : this.prisma.$queryRaw<{ canonicalHash: string; cnt: number }[]>`
            SELECT "canonicalHash", COUNT(*)::int AS cnt
            FROM "Question"
            WHERE "canonicalHash" IS NOT NULL
              AND "status" != 'RETIRED'
              AND "canonicalQuestionId" IS NULL
            GROUP BY "canonicalHash"
            HAVING COUNT(*) > 1
            ORDER BY COUNT(*) DESC, MAX("updatedAt") DESC
            LIMIT ${opts.pageSize} OFFSET ${offset}
          `;

    const multiSourcePromise =
      mode === 'hash'
        ? Promise.resolve([] as { questionId: string; cnt: number }[])
        : this.prisma.$queryRaw<{ questionId: string; cnt: number }[]>`
            SELECT "questionId", COUNT(*)::int AS cnt
            FROM "QuestionSource"
            GROUP BY "questionId"
            HAVING COUNT(*) > 1
            ORDER BY COUNT(*) DESC
            LIMIT ${opts.pageSize} OFFSET ${offset}
          `;

    const [hashGroupsRaw, multiSourceRaw] = await Promise.all([hashGroupPromise, multiSourcePromise]);

    const hashes = hashGroupsRaw.map((g) => g.canonicalHash);
    const hashMembers = hashes.length
      ? await this.prisma.question.findMany({
          where: { canonicalHash: { in: hashes }, status: { not: 'RETIRED' }, canonicalQuestionId: null },
          orderBy: [{ publishEligible: 'desc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            refId: true,
            textEn: true,
            textHi: true,
            type: true,
            difficulty: true,
            status: true,
            licenceStatus: true,
            contentVerified: true,
            publishEligible: true,
            canonicalHash: true,
            canonicalQuestionId: true,
            examId: true,
            subjectId: true,
            createdAt: true,
            updatedAt: true,
            exam: { select: { nameEn: true } },
            subject: { select: { nameEn: true } },
            _count: { select: { sources: true, tests: true } },
          },
        })
      : [];
    const byHash = new Map<string, typeof hashMembers>();
    for (const m of hashMembers) {
      if (!m.canonicalHash) continue;
      const list = byHash.get(m.canonicalHash) ?? [];
      list.push(m);
      byHash.set(m.canonicalHash, list);
    }

    const msIds = multiSourceRaw.map((r) => r.questionId);
    const msQuestions = msIds.length
      ? await this.prisma.question.findMany({
          where: { id: { in: msIds } },
          select: {
            id: true,
            refId: true,
            textEn: true,
            status: true,
            difficulty: true,
            licenceStatus: true,
            publishEligible: true,
            exam: { select: { nameEn: true } },
            subject: { select: { nameEn: true } },
            sources: {
              select: {
                id: true,
                examSlug: true,
                paperName: true,
                examYear: true,
                shiftLabel: true,
                sourceQuestionId: true,
                datasetName: true,
              },
            },
            _count: { select: { duplicateQuestions: true } },
          },
        })
      : [];
    const msById = new Map(msQuestions.map((q) => [q.id, q]));

    return {
      page: opts.page,
      pageSize: opts.pageSize,
      hashGroups: hashGroupsRaw.map((g) => ({
        canonicalHash: g.canonicalHash,
        count: g.cnt,
        questions: byHash.get(g.canonicalHash) ?? [],
      })),
      multiSourceGroups: multiSourceRaw
        .map((r) => ({ question: msById.get(r.questionId) ?? null, sourceCount: r.cnt }))
        .filter((x) => x.question !== null),
    };
  }

  /** Merge duplicate question rows into a canonical question (re-linking sources & classifications). */
  async mergeDuplicates(
    input: { canonicalId: string; duplicateIds: string[]; retireDuplicates?: boolean },
    actor: AuditActor,
  ) {
    const dupIds = [...new Set(input.duplicateIds)].filter((id) => id !== input.canonicalId).slice(0, 50);
    if (!dupIds.length) throw new BadRequestException('Select at least one duplicate question distinct from canonicalId');

    const retire = input.retireDuplicates !== false;
    return this.prisma.$transaction(async (tx) => {
      const canonical = await tx.question.findUnique({
        where: { id: input.canonicalId },
        include: { sources: { select: { sourceQuestionId: true } }, classifications: true },
      });
      if (!canonical) throw new NotFoundException('Canonical question not found');

      const dups = await tx.question.findMany({
        where: { id: { in: dupIds } },
        include: { sources: true, classifications: true },
      });
      if (dups.length !== dupIds.length) throw new NotFoundException('Some duplicate questions were not found');

      const existingSourceKeys = new Set(canonical.sources.map((s) => s.sourceQuestionId));
      const existingClassKeys = new Set(
        canonical.classifications.map((c) => `${c.examId ?? ''}:${c.subjectId}:${c.chapterId ?? ''}:${c.topicId ?? ''}:${c.subtopicId ?? ''}`),
      );

      let movedSources = 0;
      let movedClassifications = 0;
      for (const dup of dups) {
        for (const s of dup.sources) {
          if (existingSourceKeys.has(s.sourceQuestionId)) continue;
          existingSourceKeys.add(s.sourceQuestionId);
          await tx.questionSource.update({ where: { id: s.id }, data: { questionId: canonical.id } });
          movedSources++;
        }
        for (const c of dup.classifications) {
          const key = `${c.examId ?? ''}:${c.subjectId}:${c.chapterId ?? ''}:${c.topicId ?? ''}:${c.subtopicId ?? ''}`;
          if (existingClassKeys.has(key)) continue;
          existingClassKeys.add(key);
          await tx.questionClassification.update({ where: { id: c.id }, data: { questionId: canonical.id, isPrimary: false } });
          movedClassifications++;
        }
      }

      await tx.question.updateMany({
        where: { id: { in: dupIds } },
        data: {
          canonicalQuestionId: canonical.id,
          ...(retire && {
            status: 'RETIRED',
            publishEligible: false,
            reviewNote: `Merged into canonical question ${canonical.refId ?? canonical.id}`,
          }),
        },
      });

      await this.audit.log(
        actor,
        {
          action: 'question.duplicates_merge',
          entityType: 'Question',
          entityId: canonical.id,
          meta: { duplicateIds: dupIds, movedSources, movedClassifications, retireDuplicates: retire },
        },
        tx,
      );

      return { canonicalId: canonical.id, mergedCount: dups.length, movedSources, movedClassifications };
    });
  }

  /** Resolve duplicate groups via MERGE, MARK_DISTINCT, or UNLINK. */
  async resolveDuplicates(
    input: {
      action: 'MERGE' | 'MARK_DISTINCT' | 'UNLINK';
      canonicalId?: string;
      duplicateIds?: string[];
      questionIds?: string[];
      retireDuplicates?: boolean;
    },
    actor: AuditActor,
  ) {
    if (input.action === 'MERGE') {
      if (!input.canonicalId || !input.duplicateIds?.length) {
        throw new BadRequestException('canonicalId and duplicateIds are required for MERGE');
      }
      return this.mergeDuplicates(
        { canonicalId: input.canonicalId, duplicateIds: input.duplicateIds, retireDuplicates: input.retireDuplicates },
        actor,
      );
    }
    const ids = [...new Set(input.questionIds ?? input.duplicateIds ?? [])].slice(0, 50);
    if (!ids.length) throw new BadRequestException('Provide questionIds');
    await this.prisma.$transaction(async (tx) => {
      await tx.question.updateMany({
        where: { id: { in: ids } },
        data: {
          canonicalQuestionId: null,
          ...(input.action === 'MARK_DISTINCT' && { canonicalHash: null }),
        },
      });
      await this.audit.log(
        actor,
        { action: `question.duplicates_${input.action.toLowerCase()}`, entityType: 'Question', meta: { questionIds: ids } },
        tx,
      );
    });
    return { ok: true, count: ids.length };
  }

  /** Empirical accuracy, hardest, and top attempted questions + subject/chapter summaries. */
  async analytics(opts: { examId?: string; subjectId?: string; minAttempts?: number; limit?: number }) {
    const minAttempts = Math.max(1, opts.minAttempts ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const scopeWhere: Prisma.QuestionWhereInput = {
      ...(opts.examId && {
        OR: [{ examId: opts.examId }, { classifications: { some: { examId: opts.examId, status: { not: 'REJECTED' } } } }],
      }),
      ...(opts.subjectId && { subjectId: opts.subjectId }),
    };

    const select = {
      id: true,
      refId: true,
      textEn: true,
      type: true,
      difficulty: true,
      empiricalDifficulty: true,
      attemptCount: true,
      empiricalAccuracy: true,
      avgTimeSec: true,
      expectedTimeSec: true,
      difficultySampleSize: true,
      subject: { select: { id: true, nameEn: true } },
      chapter: { select: { id: true, nameEn: true } },
      topic: { select: { id: true, nameEn: true } },
    } satisfies Prisma.QuestionSelect;

    const [topAttempted, hardest, lowestAccuracy, bySubject, byChapter] = await Promise.all([
      this.prisma.question.findMany({
        where: { ...scopeWhere, attemptCount: { gt: 0 } },
        orderBy: [{ attemptCount: 'desc' }, { updatedAt: 'desc' }],
        take: limit,
        select,
      }),
      this.prisma.question.findMany({
        where: { ...scopeWhere, attemptCount: { gte: minAttempts }, empiricalAccuracy: { not: null } },
        orderBy: [{ empiricalAccuracy: 'asc' }, { avgTimeSec: 'desc' }],
        take: limit,
        select,
      }),
      this.prisma.question.findMany({
        where: { ...scopeWhere, attemptCount: { gte: minAttempts }, empiricalAccuracy: { not: null } },
        orderBy: [{ empiricalAccuracy: 'asc' }, { attemptCount: 'desc' }],
        take: limit,
        select,
      }),
      this.prisma
        .$queryRaw<
          {
            subjectId: string;
            subjectNameEn: string;
            questionCount: number;
            totalAttempts: number;
            avgAccuracy: number | null;
            avgTimeSec: number | null;
          }[]
        >`
          SELECT
            q."subjectId" AS "subjectId",
            s."nameEn" AS "subjectNameEn",
            COUNT(*)::int AS "questionCount",
            COALESCE(SUM(q."attemptCount"), 0)::int AS "totalAttempts",
            ROUND(AVG(q."empiricalAccuracy")::numeric, 2)::float8 AS "avgAccuracy",
            ROUND(AVG(q."avgTimeSec")::numeric, 1)::float8 AS "avgTimeSec"
          FROM "Question" q
          JOIN "Subject" s ON s.id = q."subjectId"
          WHERE q."attemptCount" > 0
          GROUP BY q."subjectId", s."nameEn"
          ORDER BY "avgAccuracy" ASC NULLS LAST
          LIMIT 50
        `
        .catch(() => []),
      this.prisma
        .$queryRaw<
          {
            chapterId: string;
            chapterNameEn: string;
            subjectId: string;
            questionCount: number;
            totalAttempts: number;
            avgAccuracy: number | null;
            avgTimeSec: number | null;
          }[]
        >`
          SELECT
            q."chapterId" AS "chapterId",
            c."nameEn" AS "chapterNameEn",
            q."subjectId" AS "subjectId",
            COUNT(*)::int AS "questionCount",
            COALESCE(SUM(q."attemptCount"), 0)::int AS "totalAttempts",
            ROUND(AVG(q."empiricalAccuracy")::numeric, 2)::float8 AS "avgAccuracy",
            ROUND(AVG(q."avgTimeSec")::numeric, 1)::float8 AS "avgTimeSec"
          FROM "Question" q
          JOIN "Chapter" c ON c.id = q."chapterId"
          WHERE q."attemptCount" > 0 AND q."chapterId" IS NOT NULL
          GROUP BY q."chapterId", c."nameEn", q."subjectId"
          ORDER BY "avgAccuracy" ASC NULLS LAST
          LIMIT 50
        `
        .catch(() => []),
    ]);

    return { topAttempted, hardest, lowestAccuracy, bySubject, byChapter };
  }

  /** Batch update licenceStatus / contentVerified and auto-recompute publishEligible (max 500 IDs). */
  async bulkLicence(input: BulkLicenceInput, actor: AuditActor) {
    const ids = [...new Set(input.ids)].slice(0, 500);
    if (!ids.length) throw new BadRequestException('Provide at least one question id');

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.question.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true, licenceStatus: true, contentVerified: true, publishEligible: true },
      });
      const foundSet = new Set(existing.map((q) => q.id));

      const buckets = new Map<
        string,
        { licenceStatus: LicenceStatus; contentVerified: boolean; publishEligible: boolean; ids: string[] }
      >();
      let publishEligibleCount = 0;

      for (const q of existing) {
        const nextLicenceStatus = input.licenceStatus ?? q.licenceStatus;
        const nextContentVerified = input.contentVerified !== undefined ? input.contentVerified : q.contentVerified;
        const nextPublishEligible = computePublishEligible(q.status, nextContentVerified, nextLicenceStatus);
        if (nextPublishEligible) publishEligibleCount++;
        const key = `${nextLicenceStatus}:${nextContentVerified}:${nextPublishEligible}`;
        const bucket = buckets.get(key) ?? {
          licenceStatus: nextLicenceStatus,
          contentVerified: nextContentVerified,
          publishEligible: nextPublishEligible,
          ids: [],
        };
        bucket.ids.push(q.id);
        buckets.set(key, bucket);
      }

      for (const b of buckets.values()) {
        await tx.question.updateMany({
          where: { id: { in: b.ids } },
          data: {
            licenceStatus: b.licenceStatus,
            contentVerified: b.contentVerified,
            publishEligible: b.publishEligible,
            ...(input.licence !== undefined && { licence: input.licence || null }),
          },
        });
      }

      await this.audit.log(
        actor,
        {
          action: 'question.bulk_licence',
          entityType: 'Question',
          meta: {
            ids: existing.map((q) => q.id),
            updated: existing.length,
            licenceStatus: input.licenceStatus,
            contentVerified: input.contentVerified,
            licence: input.licence,
            note: input.note,
            publishEligibleCount,
          },
        },
        tx,
      );

      return {
        updated: existing.length,
        notFound: ids.filter((id) => !foundSet.has(id)),
        publishEligibleCount,
      };
    });
  }

  /** Batch verify or reassign QuestionClassification rows (max 500 IDs). */
  async bulkClassify(input: BulkClassifyInput, actor: AuditActor) {
    const classIds = [...new Set(input.classificationIds ?? [])].slice(0, 500);
    const qIds = [...new Set(input.questionIds ?? [])].slice(0, 500);
    if (!classIds.length && !qIds.length) {
      throw new BadRequestException('Provide classificationIds or questionIds');
    }

    if (input.subjectId) {
      await this.assertRefs({
        examId: input.examId ?? null,
        subjectId: input.subjectId,
        chapterId: input.chapterId ?? null,
        topicId: input.topicId ?? null,
        subtopicId: input.subtopicId ?? null,
      });
    } else if (input.examId) {
      const exam = await this.prisma.exam.findUnique({ where: { id: input.examId } });
      if (!exam) throw new BadRequestException('Unknown exam');
    }
    if (input.syllabusNodeId) {
      const node = await this.prisma.examSyllabusNode.findUnique({ where: { id: input.syllabusNodeId } });
      if (!node) throw new BadRequestException('Unknown syllabus node');
    }

    const status: ClassificationStatus = input.status ?? 'VERIFIED';
    const verifiedAt = status === 'VERIFIED' ? new Date() : null;

    return this.prisma.$transaction(async (tx) => {
      let updatedClassifications = 0;
      let createdClassifications = 0;

      if (classIds.length) {
        const res = await tx.questionClassification.updateMany({
          where: { id: { in: classIds } },
          data: {
            status,
            method: 'HUMAN',
            verifiedById: status === 'VERIFIED' ? actor.id ?? null : null,
            verifiedAt,
            ...(input.examId !== undefined && { examId: input.examId || null }),
            ...(input.subjectId !== undefined && { subjectId: input.subjectId }),
            ...(input.chapterId !== undefined && { chapterId: input.chapterId || null }),
            ...(input.topicId !== undefined && { topicId: input.topicId || null }),
            ...(input.subtopicId !== undefined && { subtopicId: input.subtopicId || null }),
            ...(input.syllabusNodeId !== undefined && { syllabusNodeId: input.syllabusNodeId || null }),
          },
        });
        updatedClassifications += res.count;

        if (input.syncPrimaryQuestionColumns !== false && status === 'VERIFIED') {
          const primaries = await tx.questionClassification.findMany({
            where: { id: { in: classIds }, isPrimary: true },
            select: { questionId: true, examId: true, subjectId: true, chapterId: true, topicId: true, subtopicId: true },
          });
          for (const p of primaries) {
            await tx.question.update({
              where: { id: p.questionId },
              data: {
                examId: p.examId,
                subjectId: p.subjectId,
                chapterId: p.chapterId,
                topicId: p.topicId,
                subtopicId: p.subtopicId,
              },
            });
          }
        }
      }

      if (qIds.length) {
        if (!input.subjectId) {
          const res = await tx.questionClassification.updateMany({
            where: { questionId: { in: qIds } },
            data: {
              status,
              verifiedById: status === 'VERIFIED' ? actor.id ?? null : null,
              verifiedAt,
            },
          });
          updatedClassifications += res.count;
        } else {
          const isPrimary = input.isPrimary !== false;
          if (isPrimary) {
            await tx.questionClassification.updateMany({
              where: { questionId: { in: qIds }, isPrimary: true },
              data: { isPrimary: false },
            });
          }
          const existingQuestions = await tx.question.findMany({ where: { id: { in: qIds } }, select: { id: true } });
          if (existingQuestions.length) {
            const createRes = await tx.questionClassification.createMany({
              data: existingQuestions.map((q) => ({
                questionId: q.id,
                examId: input.examId ?? null,
                subjectId: input.subjectId!,
                chapterId: input.chapterId ?? null,
                topicId: input.topicId ?? null,
                subtopicId: input.subtopicId ?? null,
                syllabusNodeId: input.syllabusNodeId ?? null,
                isPrimary,
                confidence: 1.0,
                method: 'HUMAN',
                status,
                verifiedById: status === 'VERIFIED' ? actor.id ?? null : null,
                verifiedAt,
              })),
            });
            createdClassifications += createRes.count;

            if (isPrimary && input.syncPrimaryQuestionColumns !== false) {
              await tx.question.updateMany({
                where: { id: { in: existingQuestions.map((q) => q.id) } },
                data: {
                  examId: input.examId ?? null,
                  subjectId: input.subjectId,
                  chapterId: input.chapterId ?? null,
                  topicId: input.topicId ?? null,
                  subtopicId: input.subtopicId ?? null,
                },
              });
            }
          }
        }
      }

      await this.audit.log(
        actor,
        {
          action: 'question.bulk_classify',
          entityType: 'QuestionClassification',
          meta: {
            classificationIds: classIds,
            questionIds: qIds,
            examId: input.examId,
            subjectId: input.subjectId,
            chapterId: input.chapterId,
            topicId: input.topicId,
            subtopicId: input.subtopicId,
            status,
            updatedClassifications,
            createdClassifications,
          },
        },
        tx,
      );

      return { updatedClassifications, createdClassifications };
    });
  }

  // ---------------------------------------------------------------- Passages CRUD

  async listPassages(f: { q?: string; subjectId?: string; page: number; pageSize: number }) {
    const where: Prisma.QuestionPassageWhereInput = {
      ...(f.subjectId && { subjectId: f.subjectId }),
      ...(f.q?.trim() && {
        OR: [
          { refId: { contains: f.q.trim(), mode: 'insensitive' } },
          { titleEn: { contains: f.q.trim(), mode: 'insensitive' } },
          { bodyEn: { contains: f.q.trim(), mode: 'insensitive' } },
        ],
      }),
    };
    const [items, total] = await Promise.all([
      this.prisma.questionPassage.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (f.page - 1) * f.pageSize,
        take: f.pageSize,
        include: { subject: { select: { id: true, nameEn: true } }, _count: { select: { questions: true } } },
      }),
      this.prisma.questionPassage.count({ where }),
    ]);
    return { items, total, page: f.page, pageSize: f.pageSize };
  }

  async getPassage(id: string) {
    const p = await this.prisma.questionPassage.findUnique({
      where: { id },
      include: {
        subject: { select: { id: true, slug: true, nameEn: true } },
        questions: { select: { id: true, refId: true, textEn: true, type: true, difficulty: true, status: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!p) throw new NotFoundException('Passage not found');
    return p;
  }

  async createPassage(input: QuestionPassageInput, actor: AuditActor) {
    if (input.subjectId) {
      const s = await this.prisma.subject.findUnique({ where: { id: input.subjectId } });
      if (!s) throw new BadRequestException('Unknown subject');
    }
    if (input.refId && (await this.prisma.questionPassage.findUnique({ where: { refId: input.refId } }))) {
      throw new ConflictException(`Passage refId ${input.refId} already exists`);
    }
    const p = await this.prisma.questionPassage.create({
      data: {
        refId: input.refId || null,
        titleEn: input.titleEn || null,
        titleHi: input.titleHi || null,
        bodyEn: input.bodyEn,
        bodyHi: input.bodyHi || null,
        ...(input.contentBlocks !== undefined && { contentBlocks: toJsonOrDbNull(input.contentBlocks) }),
        ...(input.contentBlocksHi !== undefined && { contentBlocksHi: toJsonOrDbNull(input.contentBlocksHi) }),
        subjectId: input.subjectId || null,
      },
    });
    await this.audit.log(actor, { action: 'passage.create', entityType: 'QuestionPassage', entityId: p.id, after: p });
    return p;
  }

  async updatePassage(id: string, input: Partial<QuestionPassageInput>, actor: AuditActor) {
    const before = await this.prisma.questionPassage.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Passage not found');
    if (input.subjectId) {
      const s = await this.prisma.subject.findUnique({ where: { id: input.subjectId } });
      if (!s) throw new BadRequestException('Unknown subject');
    }
    if (input.refId && input.refId !== before.refId) {
      const clash = await this.prisma.questionPassage.findUnique({ where: { refId: input.refId } });
      if (clash) throw new ConflictException(`Passage refId ${input.refId} already exists`);
    }
    const after = await this.prisma.questionPassage.update({
      where: { id },
      data: {
        ...(input.refId !== undefined && { refId: input.refId || null }),
        ...(input.titleEn !== undefined && { titleEn: input.titleEn || null }),
        ...(input.titleHi !== undefined && { titleHi: input.titleHi || null }),
        ...(input.bodyEn !== undefined && { bodyEn: input.bodyEn }),
        ...(input.bodyHi !== undefined && { bodyHi: input.bodyHi || null }),
        ...(input.contentBlocks !== undefined && { contentBlocks: toJsonOrDbNull(input.contentBlocks) }),
        ...(input.contentBlocksHi !== undefined && { contentBlocksHi: toJsonOrDbNull(input.contentBlocksHi) }),
        ...(input.subjectId !== undefined && { subjectId: input.subjectId || null }),
      },
    });
    await this.audit.log(actor, { action: 'passage.update', entityType: 'QuestionPassage', entityId: id, before, after });
    return after;
  }

  async deletePassage(id: string, actor: AuditActor) {
    const before = await this.prisma.questionPassage.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Passage not found');
    await this.prisma.questionPassage.delete({ where: { id } });
    await this.audit.log(actor, { action: 'passage.delete', entityType: 'QuestionPassage', entityId: id, before });
    return { ok: true };
  }

  // ---------------------------------------------------------------- Question Relations

  async addRelation(
    questionId: string,
    input: { relatedQuestionId: string; relationType: QuestionRelationType; score?: number; reason?: string | null },
    actor: AuditActor,
  ) {
    if (questionId === input.relatedQuestionId) {
      throw new BadRequestException('A question cannot relate to itself');
    }
    const [q, relQ] = await Promise.all([
      this.prisma.question.findUnique({ where: { id: questionId }, select: { id: true } }),
      this.prisma.question.findUnique({ where: { id: input.relatedQuestionId }, select: { id: true } }),
    ]);
    if (!q) throw new NotFoundException('Question not found');
    if (!relQ) throw new NotFoundException('Related question not found');

    const relation = await this.prisma.questionRelation.upsert({
      where: {
        questionId_relatedQuestionId_relationType: {
          questionId,
          relatedQuestionId: input.relatedQuestionId,
          relationType: input.relationType,
        },
      },
      create: {
        questionId,
        relatedQuestionId: input.relatedQuestionId,
        relationType: input.relationType,
        score: input.score ?? 1.0,
        reason: input.reason || null,
      },
      update: {
        score: input.score ?? 1.0,
        reason: input.reason || null,
      },
      include: {
        relatedQuestion: { select: { id: true, refId: true, textEn: true, type: true, difficulty: true, status: true } },
      },
    });
    await this.audit.log(actor, { action: 'question.relation_add', entityType: 'QuestionRelation', entityId: relation.id, after: relation });
    return relation;
  }

  async removeRelation(questionId: string, relationId: string, actor: AuditActor) {
    const rel = await this.prisma.questionRelation.findUnique({ where: { id: relationId } });
    if (!rel || (rel.questionId !== questionId && rel.relatedQuestionId !== questionId)) {
      throw new NotFoundException('Question relation not found');
    }
    await this.prisma.questionRelation.delete({ where: { id: relationId } });
    await this.audit.log(actor, { action: 'question.relation_remove', entityType: 'QuestionRelation', entityId: relationId, before: rel });
    return { ok: true };
  }

  // ---------------------------------------------------------------- Student Error Reports Queue

  async listErrorReports(f: { status?: ErrorReportStatus; questionId?: string; reasonCode?: string; q?: string; page: number; pageSize: number }) {
    const where: Prisma.QuestionErrorReportWhereInput = {
      ...(f.status && { status: f.status }),
      ...(f.questionId && { questionId: f.questionId }),
      ...(f.reasonCode && { reasonCode: f.reasonCode }),
      ...(f.q?.trim() && {
        OR: [
          { description: { contains: f.q.trim(), mode: 'insensitive' } },
          { reasonCode: { contains: f.q.trim(), mode: 'insensitive' } },
          { question: { refId: { contains: f.q.trim(), mode: 'insensitive' } } },
          { question: { textEn: { contains: f.q.trim(), mode: 'insensitive' } } },
        ],
      }),
    };
    const [items, total] = await Promise.all([
      this.prisma.questionErrorReport.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (f.page - 1) * f.pageSize,
        take: f.pageSize,
        include: {
          question: {
            select: {
              id: true,
              refId: true,
              textEn: true,
              status: true,
              difficulty: true,
              subject: { select: { id: true, nameEn: true } },
            },
          },
          user: { select: { id: true, displayName: true, email: true } },
        },
      }),
      this.prisma.questionErrorReport.count({ where }),
    ]);
    return { items, total, page: f.page, pageSize: f.pageSize };
  }

  async resolveErrorReport(id: string, input: QuestionErrorReportResolveInput, actor: AuditActor) {
    const before = await this.prisma.questionErrorReport.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Error report not found');
    const resolved = input.status === 'FIXED' || input.status === 'DISMISSED';
    const after = await this.prisma.questionErrorReport.update({
      where: { id },
      data: {
        status: input.status,
        resolutionNote: input.resolutionNote ?? null,
        resolvedById: resolved ? actor.id ?? null : null,
        resolvedAt: resolved ? new Date() : null,
      },
      include: {
        question: { select: { id: true, refId: true, textEn: true, status: true } },
        user: { select: { id: true, displayName: true } },
      },
    });
    await this.audit.log(actor, {
      action: 'question_error_report.resolve',
      entityType: 'QuestionErrorReport',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  // ---------------------------------------------------------------- Single Question CRUD

  async get(id: string) {
    const q = await this.prisma.question.findUnique({
      where: { id },
      include: questionDetailInclude,
    });
    if (!q) throw new NotFoundException('Question not found');
    return q;
  }

  async assertRefs(
    input: Pick<QuestionInput, 'examId' | 'subjectId' | 'chapterId' | 'topicId' | 'subtopicId' | 'passageId'>,
    tx: Tx | PrismaService = this.prisma,
  ) {
    const [subject, exam, chapter, topic, subtopic, passage] = await Promise.all([
      tx.subject.findUnique({ where: { id: input.subjectId } }),
      input.examId ? tx.exam.findUnique({ where: { id: input.examId } }) : Promise.resolve(true),
      input.chapterId ? tx.chapter.findUnique({ where: { id: input.chapterId } }) : Promise.resolve(null),
      input.topicId ? tx.topic.findUnique({ where: { id: input.topicId } }) : Promise.resolve(null),
      input.subtopicId ? tx.subtopic.findUnique({ where: { id: input.subtopicId } }) : Promise.resolve(null),
      input.passageId ? tx.questionPassage.findUnique({ where: { id: input.passageId } }) : Promise.resolve(null),
    ]);
    if (!subject) throw new BadRequestException('Unknown subject');
    if (!exam) throw new BadRequestException('Unknown exam');
    if (input.chapterId && (!chapter || chapter.subjectId !== input.subjectId)) {
      throw new BadRequestException('Chapter does not belong to the selected subject');
    }
    if (input.topicId && (!topic || topic.subjectId !== input.subjectId)) {
      throw new BadRequestException('Topic does not belong to the selected subject');
    }
    if (input.chapterId && topic?.chapterId && topic.chapterId !== input.chapterId) {
      throw new BadRequestException('Topic does not belong to the selected chapter');
    }
    if (input.subtopicId && (!subtopic || (input.topicId && subtopic.topicId !== input.topicId))) {
      throw new BadRequestException('Subtopic does not belong to the selected topic');
    }
    if (input.passageId && !passage) {
      throw new BadRequestException('Unknown passage');
    }
  }

  private async syncExtendedRelations(tx: Tx, questionId: string, input: ExtendedQuestionInput, actor: AuditActor) {
    if (input.classifications !== undefined) {
      await tx.questionClassification.deleteMany({ where: { questionId } });
      if (input.classifications.length) {
        for (const c of input.classifications) {
          await this.assertRefs(
            {
              examId: c.examId ?? null,
              subjectId: c.subjectId,
              chapterId: c.chapterId ?? null,
              topicId: c.topicId ?? null,
              subtopicId: c.subtopicId ?? null,
            },
            tx,
          );
        }
        await tx.questionClassification.createMany({
          data: input.classifications.map((c) => {
            const st = c.status ?? 'VERIFIED';
            return {
              questionId,
              examId: c.examId ?? null,
              subjectId: c.subjectId,
              chapterId: c.chapterId ?? null,
              topicId: c.topicId ?? null,
              subtopicId: c.subtopicId ?? null,
              syllabusNodeId: c.syllabusNodeId ?? null,
              isPrimary: c.isPrimary ?? false,
              confidence: c.confidence ?? 1.0,
              method: c.method ?? 'HUMAN',
              evidence: c.evidence ?? null,
              status: st,
              verifiedById: st === 'VERIFIED' ? actor.id ?? null : null,
              verifiedAt: st === 'VERIFIED' ? new Date() : null,
            };
          }),
        });
      }
    }

    if (input.sources !== undefined) {
      for (const s of input.sources) {
        await tx.questionSource.upsert({
          where: { questionId_sourceQuestionId: { questionId, sourceQuestionId: s.sourceQuestionId } },
          create: {
            questionId,
            examSlug: s.examSlug,
            rawSubject: s.rawSubject ?? null,
            rawChapter: s.rawChapter ?? null,
            rawTopic: s.rawTopic ?? null,
            rawSubtopic: s.rawSubtopic ?? null,
            paperName: s.paperName ?? null,
            examYear: s.examYear ?? null,
            shiftLabel: s.shiftLabel ?? null,
            sourceUrl: s.sourceUrl ?? null,
            sourceQuestionId: s.sourceQuestionId,
            datasetName: s.datasetName ?? null,
            datasetSha256: s.datasetSha256 ?? null,
            licenceName: s.licenceName ?? null,
            licenceUrl: s.licenceUrl ?? null,
            originalAnswerRaw: s.originalAnswerRaw ?? null,
          },
          update: {
            examSlug: s.examSlug,
            rawSubject: s.rawSubject ?? null,
            rawChapter: s.rawChapter ?? null,
            rawTopic: s.rawTopic ?? null,
            rawSubtopic: s.rawSubtopic ?? null,
            paperName: s.paperName ?? null,
            examYear: s.examYear ?? null,
            shiftLabel: s.shiftLabel ?? null,
            sourceUrl: s.sourceUrl ?? null,
            datasetName: s.datasetName ?? null,
            datasetSha256: s.datasetSha256 ?? null,
            licenceName: s.licenceName ?? null,
            licenceUrl: s.licenceUrl ?? null,
            originalAnswerRaw: s.originalAnswerRaw ?? null,
          },
        });
      }
    }

    if (input.assets !== undefined) {
      await tx.questionAsset.deleteMany({ where: { questionId } });
      if (input.assets.length) {
        await tx.questionAsset.createMany({
          data: input.assets.map((a, idx) => ({
            questionId,
            optionId: a.optionId ?? null,
            passageId: a.passageId ?? null,
            kind: a.kind,
            position: a.position ?? idx,
            sha256: a.sha256,
            mimeType: a.mimeType,
            width: a.width ?? null,
            height: a.height ?? null,
            byteSize: a.byteSize ?? 0,
            storageKey: a.storageKey,
            url: a.url,
            sourceUrl: a.sourceUrl ?? null,
            altText: a.altText ?? null,
            status: a.status ?? 'VERIFIED',
          })),
        });
      }
    }

    if (input.translations !== undefined) {
      for (const t of input.translations) {
        const sourceHash = t.sourceHash ?? computeCanonicalHash(input.textEn);
        const st = t.status ?? 'APPROVED';
        await tx.questionTranslation.upsert({
          where: { questionId_language: { questionId, language: t.language } },
          create: {
            questionId,
            language: t.language,
            text: t.text,
            ...(t.contentBlocks !== undefined && { contentBlocks: toJsonOrDbNull(t.contentBlocks) }),
            ...(t.optionsJson !== undefined && { optionsJson: toJsonOrDbNull(t.optionsJson) }),
            solutionText: t.solutionText ?? null,
            ...(t.solutionBlocks !== undefined && { solutionBlocks: toJsonOrDbNull(t.solutionBlocks) }),
            ...(t.solutionDetails !== undefined && { solutionDetails: toJsonOrDbNull(t.solutionDetails) }),
            status: st,
            provider: t.provider ?? null,
            model: t.model ?? null,
            sourceHash,
            reviewerId: st === 'APPROVED' || st === 'REVIEWED' ? actor.id ?? null : null,
            reviewedAt: st === 'APPROVED' || st === 'REVIEWED' ? new Date() : null,
            reviewNote: t.reviewNote ?? null,
          },
          update: {
            text: t.text,
            ...(t.contentBlocks !== undefined && { contentBlocks: toJsonOrDbNull(t.contentBlocks) }),
            ...(t.optionsJson !== undefined && { optionsJson: toJsonOrDbNull(t.optionsJson) }),
            solutionText: t.solutionText ?? null,
            ...(t.solutionBlocks !== undefined && { solutionBlocks: toJsonOrDbNull(t.solutionBlocks) }),
            ...(t.solutionDetails !== undefined && { solutionDetails: toJsonOrDbNull(t.solutionDetails) }),
            status: st,
            provider: t.provider ?? null,
            model: t.model ?? null,
            sourceHash,
            reviewerId: st === 'APPROVED' || st === 'REVIEWED' ? actor.id ?? null : null,
            reviewedAt: st === 'APPROVED' || st === 'REVIEWED' ? new Date() : null,
            reviewNote: t.reviewNote ?? null,
          },
        });
      }
    }

    if (input.relations !== undefined) {
      await tx.questionRelation.deleteMany({ where: { questionId } });
      const validRelations = input.relations.filter((r) => r.relatedQuestionId !== questionId);
      if (validRelations.length) {
        await tx.questionRelation.createMany({
          data: validRelations.map((r) => ({
            questionId,
            relatedQuestionId: r.relatedQuestionId,
            relationType: r.relationType,
            score: r.score ?? 1.0,
            reason: r.reason ?? null,
          })),
          skipDuplicates: true,
        });
      }
    }
  }

  async create(input: ExtendedQuestionInput, actor: AuditActor) {
    await this.assertRefs(input);
    if (input.refId && (await this.prisma.question.findUnique({ where: { refId: input.refId } }))) {
      throw new ConflictException(`ref_id ${input.refId} already exists`);
    }
    if (input.canonicalQuestionId) {
      const cq = await this.prisma.question.findUnique({ where: { id: input.canonicalQuestionId }, select: { id: true } });
      if (!cq) throw new BadRequestException('Unknown canonicalQuestionId');
    }
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.question.create({
        data: {
          ...questionData(input),
          publishEligible: false,
          createdById: actor.id,
          options: { create: optionRows(input) },
        },
        include: questionInclude,
      });
      await this.syncExtendedRelations(tx, created.id, input, actor);
      const detail = (await tx.question.findUnique({ where: { id: created.id }, include: questionDetailInclude })) ?? created;
      await this.audit.log(actor, { action: 'question.create', entityType: 'Question', entityId: created.id, after: snapshot(created) }, tx);
      return detail;
    });
  }

  /** Edits snapshot the previous version. Editing an approved question sends it back to review. */
  async update(id: string, input: ExtendedQuestionInput, actor: AuditActor) {
    await this.assertRefs(input);
    if (input.canonicalQuestionId === id) {
      throw new BadRequestException('A question cannot point to itself as canonical');
    }
    if (input.canonicalQuestionId) {
      const cq = await this.prisma.question.findUnique({ where: { id: input.canonicalQuestionId }, select: { id: true } });
      if (!cq) throw new BadRequestException('Unknown canonicalQuestionId');
    }
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.question.findUnique({ where: { id }, include: questionInclude });
      if (!before) throw new NotFoundException('Question not found');
      if (before.status === 'RETIRED') throw new ConflictException('Retired questions cannot be edited; reopen first');
      if (input.refId && input.refId !== before.refId) {
        const clash = await tx.question.findUnique({ where: { refId: input.refId } });
        if (clash) throw new ConflictException(`ref_id ${input.refId} already exists`);
      }
      await tx.questionVersion.create({
        data: { questionId: id, version: before.version, snapshot: snapshot(before), changedById: actor.id },
      });
      await tx.questionOption.deleteMany({ where: { questionId: id } });
      const nextStatus: QuestionStatus = before.status === 'APPROVED' ? 'IN_REVIEW' : before.status;
      const nextContentVerified = input.contentVerified !== undefined ? input.contentVerified : before.contentVerified;
      const nextLicenceStatus = input.licenceStatus !== undefined ? input.licenceStatus : before.licenceStatus;
      const nextPublishEligible = computePublishEligible(nextStatus, nextContentVerified, nextLicenceStatus);

      const after = await tx.question.update({
        where: { id },
        data: {
          ...questionData(input),
          version: before.version + 1,
          status: nextStatus,
          publishEligible: nextPublishEligible,
          options: { create: optionRows(input) },
        },
        include: questionInclude,
      });
      await this.syncExtendedRelations(tx, id, input, actor);
      const detail = (await tx.question.findUnique({ where: { id }, include: questionDetailInclude })) ?? after;
      await this.audit.log(actor, { action: 'question.update', entityType: 'Question', entityId: id, before: snapshot(before), after: snapshot(after) }, tx);
      return detail;
    });
  }

  async review(id: string, action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'RETIRE' | 'REOPEN', note: string | undefined, admin: AdminUser, actor: AuditActor) {
    const q = await this.prisma.question.findUnique({ where: { id } });
    if (!q) throw new NotFoundException('Question not found');
    const rules: Record<typeof action, { from: QuestionStatus[]; to: QuestionStatus; review?: boolean }> = {
      SUBMIT: { from: ['DRAFT', 'REJECTED'], to: 'IN_REVIEW' },
      APPROVE: { from: ['IN_REVIEW', 'DRAFT'], to: 'APPROVED', review: true },
      REJECT: { from: ['IN_REVIEW'], to: 'REJECTED', review: true },
      RETIRE: { from: ['APPROVED'], to: 'RETIRED', review: true },
      REOPEN: { from: ['RETIRED', 'REJECTED'], to: 'DRAFT' },
    };
    const rule = rules[action];
    if (!rule.from.includes(q.status)) throw new ConflictException(`Cannot ${action.toLowerCase()} a ${q.status} question`);
    if (rule.review && !hasPermission(admin.role, 'content.review')) throw new ForbiddenException('Reviewer permission required');
    // Segregation of duties: authors cannot approve their own questions (super admins exempt).
    if (action === 'APPROVE' && q.createdById === admin.id && admin.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('A different reviewer must approve questions you created');
    }
    if (action === 'REJECT' && !note) throw new BadRequestException('A note is required when rejecting');
    const publishEligible = computePublishEligible(rule.to, q.contentVerified, q.licenceStatus);
    const updated = await this.prisma.question.update({
      where: { id },
      data: {
        status: rule.to,
        publishEligible,
        reviewNote: note ?? null,
        ...(rule.review && { reviewedById: admin.id, reviewedAt: new Date() }),
      },
      include: questionInclude,
    });
    await this.audit.log(actor, {
      action: `question.${action.toLowerCase()}`,
      entityType: 'Question',
      entityId: id,
      before: { status: q.status, publishEligible: q.publishEligible },
      after: { status: rule.to, publishEligible },
      meta: note ? { note } : undefined,
    });
    return updated;
  }

  async bulkReview(ids: string[], action: 'SUBMIT' | 'APPROVE' | 'REJECT' | 'RETIRE' | 'REOPEN', note: string | undefined, admin: AdminUser, actor: AuditActor) {
    const results: { id: string; ok: boolean; error?: string }[] = [];
    for (const id of ids.slice(0, 500)) {
      try {
        await this.review(id, action, note, admin, actor);
        results.push({ id, ok: true });
      } catch (e) {
        results.push({ id, ok: false, error: e instanceof Error ? e.message : 'failed' });
      }
    }
    return { ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok) };
  }

  async remove(id: string, actor: AuditActor) {
    const q = await this.prisma.question.findUnique({ where: { id }, include: questionInclude });
    if (!q) throw new NotFoundException('Question not found');
    if (!['DRAFT', 'REJECTED'].includes(q.status)) throw new ConflictException('Only draft or rejected questions can be deleted; retire it instead');
    await this.prisma.$transaction(async (tx) => {
      await tx.question.delete({ where: { id } });
      await this.audit.log(actor, { action: 'question.delete', entityType: 'Question', entityId: id, before: snapshot(q) }, tx);
    });
    return { ok: true };
  }

  async version(id: string, version: number) {
    const v = await this.prisma.questionVersion.findUnique({ where: { questionId_version: { questionId: id, version } } });
    if (!v) throw new NotFoundException('Version not found');
    return v;
  }

  // ---------------------------------------------------------------- PYQ Sources CRUD

  async addSource(questionId: string, input: QuestionSourceUpsertInput, actor: AuditActor) {
    const q = await this.prisma.question.findUnique({ where: { id: questionId }, select: { id: true } });
    if (!q) throw new NotFoundException('Question not found');

    const examSlug = input.examSlug.trim().toLowerCase();
    const sourceQuestionId =
      input.sourceQuestionId?.trim() ||
      `manual:${examSlug}:${input.examYear ?? 'na'}:${randomUUID().slice(0, 8)}`;

    try {
      const created = await this.prisma.questionSource.create({
        data: {
          questionId,
          examSlug,
          examYear: input.examYear ?? null,
          paperName: input.paperName?.trim() || null,
          shiftLabel: input.shiftLabel?.trim() || null,
          sourceQuestionId,
        },
      });
      await this.audit.log(actor, {
        action: 'question.source_add',
        entityType: 'QuestionSource',
        entityId: created.id,
        after: created,
      });
      return created;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('This sourceQuestionId is already linked to the question');
      }
      throw e;
    }
  }

  async updateSource(questionId: string, sourceId: string, input: QuestionSourceUpsertInput, actor: AuditActor) {
    const before = await this.prisma.questionSource.findUnique({ where: { id: sourceId } });
    if (!before || before.questionId !== questionId) {
      throw new NotFoundException('Question source not found');
    }

    const examSlug = input.examSlug.trim().toLowerCase();
    try {
      const after = await this.prisma.questionSource.update({
        where: { id: sourceId },
        data: {
          examSlug,
          examYear: input.examYear ?? null,
          paperName: input.paperName?.trim() || null,
          shiftLabel: input.shiftLabel?.trim() || null,
          ...(input.sourceQuestionId?.trim() ? { sourceQuestionId: input.sourceQuestionId.trim() } : {}),
        },
      });
      await this.audit.log(actor, {
        action: 'question.source_update',
        entityType: 'QuestionSource',
        entityId: sourceId,
        before,
        after,
      });
      return after;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('This sourceQuestionId is already linked to the question');
      }
      throw e;
    }
  }

  async removeSource(questionId: string, sourceId: string, actor: AuditActor) {
    const before = await this.prisma.questionSource.findUnique({ where: { id: sourceId } });
    if (!before || before.questionId !== questionId) {
      throw new NotFoundException('Question source not found');
    }
    await this.prisma.questionSource.delete({ where: { id: sourceId } });
    await this.audit.log(actor, {
      action: 'question.source_delete',
      entityType: 'QuestionSource',
      entityId: sourceId,
      before,
    });
    return { ok: true };
  }
}
