import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  CompeteTaxonomyAvailabilityDto,
  CompeteTaxonomyNodeDto,
  ContentBlock,
  PaperOption,
  QuestionPassageDto,
  QuestionType,
  SolutionDetails,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { PrismaService } from '../common/prisma.service';
import { TtlCache } from '../common/ttl-cache';
import { parseSolutionDetails } from '../practice/intelligence.service';

export interface SelectBattleQuestionsInput {
  examId?: string | null;
  subjectId?: string | null;
  chapterId?: string | null;
  topicId?: string | null;
  subtopicId?: string | null;
  difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | null;
  language?: 'EN' | 'HI' | 'BILINGUAL' | null;
  format?: string | null;
  count: number;
  userIds?: string[];
  allowNumeric?: boolean;
}

export interface SelectedBattleQuestion {
  id: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  type: QuestionType;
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
  subjectId: string;
  subjectNameEn: string | null;
  chapterId: string | null;
  chapterNameEn: string | null;
  topicId: string | null;
  topicNameEn: string | null;
  subtopicId: string | null;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

/**
 * Shared Question Bank V5 competition selector & availability analyzer.
 * Strictly enforces APPROVED + publishEligible + contentVerified + cleared/owned licensing.
 * Never silently falls back to unapproved content or drops user-chosen taxonomy filters.
 */
@Injectable()
export class QuestionSelectionService {
  /** Public approved-question pool counts shared across all students (60s single-flight TTL; ~13 queries -> 0 warm). */
  private readonly availabilityCache = new TtlCache(60_000, 256);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  invalidateAvailabilityCache() {
    this.availabilityCache.clear();
  }

  /** Mandatory eligibility clause shared by availability queries and battle selection. */
  baseEligibleWhere(types: QuestionType[] = ['MCQ_SINGLE', 'NUMERIC']): Prisma.QuestionWhereInput {
    return {
      status: 'APPROVED',
      publishEligible: true,
      contentVerified: true,
      licenceStatus: { in: ['CLEARED', 'OWNED'] },
      type: { in: types },
    };
  }

  buildWhere(
    filters: {
      examId?: string | null;
      subjectId?: string | null;
      chapterId?: string | null;
      topicId?: string | null;
      subtopicId?: string | null;
      difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | null;
      language?: 'EN' | 'HI' | 'BILINGUAL' | null;
      format?: string | null;
    },
    types: QuestionType[] = ['MCQ_SINGLE', 'NUMERIC'],
  ): Prisma.QuestionWhereInput {
    const andClauses: Prisma.QuestionWhereInput[] = [this.baseEligibleWhere(types)];

    if (filters.examId) {
      andClauses.push({
        OR: [
          { examId: filters.examId },
          { classifications: { some: { examId: filters.examId, status: { not: 'REJECTED' } } } },
        ],
      });
    }
    if (filters.subjectId) andClauses.push({ subjectId: filters.subjectId });
    if (filters.chapterId) andClauses.push({ chapterId: filters.chapterId });
    if (filters.topicId) andClauses.push({ topicId: filters.topicId });
    if (filters.subtopicId) andClauses.push({ subtopicId: filters.subtopicId });
    if (filters.difficulty) andClauses.push({ difficulty: filters.difficulty });

    if (filters.language === 'HI' || filters.language === 'BILINGUAL') {
      andClauses.push({
        OR: [
          { textHi: { not: null } },
          { translations: { some: { language: 'HI' } } },
        ],
      });
    }

    if (filters.format === 'PYQ_BATTLE') {
      andClauses.push({ sources: { some: {} } });
    } else if (filters.format === 'SPEED_BATTLE') {
      andClauses.push({
        OR: [{ expectedTimeSec: null }, { expectedTimeSec: { lte: 60 } }],
      });
    }

    return { AND: andClauses };
  }

  /** Analyze real-time eligible pool counts & hierarchy drill-down options without hardcoding. */
  async getAvailability(filters: {
    examId?: string | null;
    subjectId?: string | null;
    chapterId?: string | null;
    topicId?: string | null;
    subtopicId?: string | null;
    difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | null;
    language?: 'EN' | 'HI' | 'BILINGUAL' | null;
    format?: string | null;
  }): Promise<CompeteTaxonomyAvailabilityDto> {
    const cacheKey = [
      filters.examId ?? '',
      filters.subjectId ?? '',
      filters.chapterId ?? '',
      filters.topicId ?? '',
      filters.subtopicId ?? '',
      filters.difficulty ?? '',
      filters.language ?? '',
      filters.format ?? '',
    ].join('|');
    return this.availabilityCache.get(cacheKey, () => this.computeAvailability(filters));
  }

  private async computeAvailability(filters: {
    examId?: string | null;
    subjectId?: string | null;
    chapterId?: string | null;
    topicId?: string | null;
    subtopicId?: string | null;
    difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | null;
    language?: 'EN' | 'HI' | 'BILINGUAL' | null;
    format?: string | null;
  }): Promise<CompeteTaxonomyAvailabilityDto> {
    const [formatsCfg, flags] = await Promise.all([
      this.config.get('compete.formats').catch(() => null),
      this.config.get('features.flags').catch(() => null),
    ]);
    const minRequired = Math.max(3, formatsCfg?.minApprovedQuestionsRequired ?? 5);
    const effectiveLanguage =
      !flags?.hindiContent && (filters.language === 'HI' || filters.language === 'BILINGUAL')
        ? 'EN'
        : (filters.language ?? 'EN');

    const exactWhere = this.buildWhere({ ...filters, language: effectiveLanguage });
    const broadDifficultyWhere = this.buildWhere({
      ...filters,
      difficulty: null,
      language: effectiveLanguage,
    });
    const broadLangWhere = this.buildWhere({ ...filters, language: 'EN' });

    const [
      eligibleCount,
      easyCount,
      mediumCount,
      hardCount,
      enCount,
      hiCount,
      examRows,
      subjectRows,
    ] = await Promise.all([
      this.prisma.question.count({ where: exactWhere }),
      this.prisma.question.count({ where: { AND: [broadDifficultyWhere, { difficulty: 'EASY' }] } }),
      this.prisma.question.count({ where: { AND: [broadDifficultyWhere, { difficulty: 'MEDIUM' }] } }),
      this.prisma.question.count({ where: { AND: [broadDifficultyWhere, { difficulty: 'HARD' }] } }),
      this.prisma.question.count({ where: broadLangWhere }),
      this.prisma.question.count({
        where: this.buildWhere({ ...filters, language: 'HI' }),
      }),
      this.prisma.exam.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
        select: { id: true, slug: true, nameEn: true, nameHi: true },
      }),
      this.prisma.subject.findMany({
        orderBy: [{ nameEn: 'asc' }],
        select: {
          id: true,
          slug: true,
          nameEn: true,
          nameHi: true,
          ...(filters.examId ? { examSubjects: { where: { examId: filters.examId, active: true }, select: { examId: true } } } : {}),
        },
      }),
    ]);

    const [examGroupCounts, directSubjectGroupCounts] = await Promise.all([
      this.prisma.question.groupBy({
        by: ['examId'],
        where: this.baseEligibleWhere(),
        _count: { _all: true },
      }),
      this.prisma.question.groupBy({
        by: ['subjectId'],
        where: this.buildWhere({
          examId: filters.examId,
          language: effectiveLanguage,
          format: filters.format,
        }),
        _count: { _all: true },
      }),
    ]);

    const examCountMap = new Map<string, number>();
    for (const row of examGroupCounts) {
      if (row.examId) examCountMap.set(row.examId, row._count._all);
    }

    const subjectCountMap = new Map<string, number>();
    for (const row of directSubjectGroupCounts) {
      if (row.subjectId) subjectCountMap.set(row.subjectId, row._count._all);
    }

    const exams: CompeteTaxonomyNodeDto[] = examRows.map((e) => ({
      id: e.id,
      slug: e.slug,
      nameEn: e.nameEn,
      nameHi: e.nameHi,
      availableCount: examCountMap.get(e.id) ?? 0,
    }));

    const subjects: CompeteTaxonomyNodeDto[] = subjectRows
      .filter((s) => !filters.examId || (subjectCountMap.get(s.id) ?? 0) > 0 || (Array.isArray((s as { examSubjects?: unknown[] }).examSubjects) && (s as { examSubjects: unknown[] }).examSubjects.length > 0))
      .map((s) => ({
        id: s.id,
        slug: s.slug,
        nameEn: s.nameEn,
        nameHi: s.nameHi,
        availableCount: subjectCountMap.get(s.id) ?? 0,
      }))
      .filter((s) => s.availableCount > 0 || s.id === filters.subjectId);

    let chapters: CompeteTaxonomyNodeDto[] = [];
    if (filters.subjectId) {
      const [chapRows, chapCounts] = await Promise.all([
        this.prisma.chapter.findMany({
          where: { subjectId: filters.subjectId },
          orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
          select: { id: true, slug: true, nameEn: true, nameHi: true },
        }),
        this.prisma.question.groupBy({
          by: ['chapterId'],
          where: this.buildWhere({
            examId: filters.examId,
            subjectId: filters.subjectId,
            language: effectiveLanguage,
            format: filters.format,
          }),
          _count: { _all: true },
        }),
      ]);
      const cc = new Map(chapCounts.filter((c) => c.chapterId).map((c) => [c.chapterId!, c._count._all]));
      chapters = chapRows
        .map((c) => ({ id: c.id, slug: c.slug, nameEn: c.nameEn, nameHi: c.nameHi, availableCount: cc.get(c.id) ?? 0 }))
        .filter((c) => c.availableCount > 0 || c.id === filters.chapterId);
    }

    let topics: CompeteTaxonomyNodeDto[] = [];
    if (filters.chapterId || filters.subjectId) {
      const [topicRows, topicCounts] = await Promise.all([
        this.prisma.topic.findMany({
          where: filters.chapterId ? { chapterId: filters.chapterId } : { subjectId: filters.subjectId! },
          orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
          select: { id: true, slug: true, nameEn: true, nameHi: true },
        }),
        this.prisma.question.groupBy({
          by: ['topicId'],
          where: this.buildWhere({
            examId: filters.examId,
            subjectId: filters.subjectId,
            chapterId: filters.chapterId,
            language: effectiveLanguage,
            format: filters.format,
          }),
          _count: { _all: true },
        }),
      ]);
      const tc = new Map(topicCounts.filter((t) => t.topicId).map((t) => [t.topicId!, t._count._all]));
      topics = topicRows
        .map((t) => ({ id: t.id, slug: t.slug, nameEn: t.nameEn, nameHi: t.nameHi, availableCount: tc.get(t.id) ?? 0 }))
        .filter((t) => t.availableCount > 0 || t.id === filters.topicId);
    }

    let subtopics: CompeteTaxonomyNodeDto[] = [];
    if (filters.topicId) {
      const [subRows, subCounts] = await Promise.all([
        this.prisma.subtopic.findMany({
          where: { topicId: filters.topicId },
          orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
          select: { id: true, slug: true, nameEn: true, nameHi: true },
        }),
        this.prisma.question.groupBy({
          by: ['subtopicId'],
          where: this.buildWhere({
            examId: filters.examId,
            subjectId: filters.subjectId,
            chapterId: filters.chapterId,
            topicId: filters.topicId,
            language: effectiveLanguage,
            format: filters.format,
          }),
          _count: { _all: true },
        }),
      ]);
      const sc = new Map(subCounts.filter((s) => s.subtopicId).map((s) => [s.subtopicId!, s._count._all]));
      subtopics = subRows
        .map((s) => ({ id: s.id, slug: s.slug, nameEn: s.nameEn, nameHi: s.nameHi, availableCount: sc.get(s.id) ?? 0 }))
        .filter((s) => s.availableCount > 0 || s.id === filters.subtopicId);
    }

    const ready = eligibleCount >= minRequired;
    let shortfallReasonEn: string | null = null;
    let shortfallReasonHi: string | null = null;
    let suggestedBroaderScope: CompeteTaxonomyAvailabilityDto['suggestedBroaderScope'] = null;

    if (!ready) {
      shortfallReasonEn =
        eligibleCount === 0
          ? 'No approved verified questions match this exact filter yet.'
          : `Only ${eligibleCount} verified questions are available here (${minRequired} required for a balanced battle).`;
      shortfallReasonHi =
        eligibleCount === 0
          ? 'इस फ़िल्टर के लिए अभी कोई सत्यापित प्रश्न उपलब्ध नहीं है।'
          : `यहाँ केवल ${eligibleCount} सत्यापित प्रश्न उपलब्ध हैं (बैटल के लिए ${minRequired} आवश्यक हैं)।`;

      // Find nearest broader taxonomy parent that meets minimum pool requirement.
      const candidates: Array<{
        level: 'topic' | 'chapter' | 'subject' | 'exam';
        id: string | null;
        nameEn: string;
        nameHi: string | null;
        count: number;
      }> = [];

      if (filters.subtopicId && filters.topicId) {
        const topic = topics.find((t) => t.id === filters.topicId);
        const cnt = await this.prisma.question.count({
          where: this.buildWhere({
            examId: filters.examId,
            subjectId: filters.subjectId,
            chapterId: filters.chapterId,
            topicId: filters.topicId,
            language: effectiveLanguage,
          }),
        });
        if (cnt >= minRequired) {
          candidates.push({
            level: 'topic',
            id: filters.topicId,
            nameEn: topic?.nameEn ?? 'Selected topic',
            nameHi: topic?.nameHi ?? null,
            count: cnt,
          });
        }
      }
      if (!candidates.length && (filters.topicId || filters.subtopicId) && filters.chapterId) {
        const chap = chapters.find((c) => c.id === filters.chapterId);
        const cnt = await this.prisma.question.count({
          where: this.buildWhere({
            examId: filters.examId,
            subjectId: filters.subjectId,
            chapterId: filters.chapterId,
            language: effectiveLanguage,
          }),
        });
        if (cnt >= minRequired) {
          candidates.push({
            level: 'chapter',
            id: filters.chapterId,
            nameEn: chap?.nameEn ?? 'Selected chapter',
            nameHi: chap?.nameHi ?? null,
            count: cnt,
          });
        }
      }
      if (!candidates.length && filters.subjectId) {
        const subj = subjects.find((s) => s.id === filters.subjectId);
        const cnt = await this.prisma.question.count({
          where: this.buildWhere({
            examId: filters.examId,
            subjectId: filters.subjectId,
            language: effectiveLanguage,
          }),
        });
        if (cnt >= minRequired) {
          candidates.push({
            level: 'subject',
            id: filters.subjectId,
            nameEn: subj?.nameEn ?? 'Selected subject',
            nameHi: subj?.nameHi ?? null,
            count: cnt,
          });
        }
      }
      if (!candidates.length && filters.examId) {
        const ex = exams.find((e) => e.id === filters.examId);
        const cnt = await this.prisma.question.count({
          where: this.buildWhere({ examId: filters.examId, language: effectiveLanguage }),
        });
        if (cnt >= minRequired) {
          candidates.push({
            level: 'exam',
            id: filters.examId,
            nameEn: ex?.nameEn ?? 'Mixed subjects in exam',
            nameHi: ex?.nameHi ?? null,
            count: cnt,
          });
        }
      }
      if (candidates.length) {
        const best = candidates[0];
        suggestedBroaderScope = {
          level: best.level,
          id: best.id,
          nameEn: best.nameEn,
          nameHi: best.nameHi,
          availableCount: best.count,
        };
      }
    }

    return {
      eligibleCount,
      minRequired,
      ready,
      byDifficulty: { EASY: easyCount, MEDIUM: mediumCount, HARD: hardCount },
      byLanguage: { EN: enCount, HI: hiCount, BILINGUAL: hiCount },
      shortfallReasonEn,
      shortfallReasonHi,
      suggestedBroaderScope,
      exams,
      subjects,
      chapters,
      topics,
      subtopics,
    };
  }

  /**
   * Select balanced, equivalent verified questions for a competition.
   * Rejects instead of silently altering user-selected taxonomy or leaking unapproved items.
   */
  async selectQuestions(input: SelectBattleQuestionsInput): Promise<SelectedBattleQuestion[]> {
    const types: QuestionType[] = input.allowNumeric ? ['MCQ_SINGLE', 'NUMERIC'] : ['MCQ_SINGLE'];
    const where = this.buildWhere(
      {
        examId: input.examId,
        subjectId: input.subjectId,
        chapterId: input.chapterId,
        topicId: input.topicId,
        subtopicId: input.subtopicId,
        difficulty: input.difficulty,
        language: input.language,
        format: input.format,
      },
      types,
    );

    const candidates = await this.prisma.question.findMany({
      where,
      select: {
        id: true,
        difficulty: true,
        subjectId: true,
        type: true,
      },
      take: 2500,
    });

    if (candidates.length < input.count) {
      const avail = await this.getAvailability({
        examId: input.examId,
        subjectId: input.subjectId,
        chapterId: input.chapterId,
        topicId: input.topicId,
        subtopicId: input.subtopicId,
        difficulty: input.difficulty,
        language: input.language,
        format: input.format,
      });
      const suggestionText = avail.suggestedBroaderScope
        ? ` Try broadening to ${avail.suggestedBroaderScope.nameEn} (${avail.suggestedBroaderScope.availableCount} verified questions).`
        : '';
      throw new ConflictException(
        `${avail.shortfallReasonEn ?? `Only ${candidates.length} verified questions found for ${input.count} required.`}${suggestionText}`,
      );
    }

    // Prioritize questions neither player has recently seen.
    const recentIds = new Set<string>();
    const validUserIds = (input.userIds ?? []).filter(Boolean);
    if (validUserIds.length > 0 && this.prisma.questionExposure) {
      const recentCutoff = new Date(Date.now() - 14 * 86_400_000);
      const exposures = await this.prisma.questionExposure.findMany({
        where: {
          userId: { in: validUserIds },
          exposedAt: { gte: recentCutoff },
        },
        select: { questionId: true },
        take: 1000,
      }).catch(() => []);
      for (const e of exposures) recentIds.add(e.questionId);
    }

    const unseen = candidates.filter((c) => !recentIds.has(c.id));
    const seen = candidates.filter((c) => recentIds.has(c.id));

    const pickFrom = (pool: typeof candidates, n: number, chosenSet: Set<string>): string[] => {
      if (n <= 0 || !pool.length) return [];
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      // Encourage subject/difficulty diversity on mixed battles
      const picked: string[] = [];
      const usedSubjects = new Map<string, number>();
      const passOne = shuffled.filter((c) => {
        if (picked.length >= n || chosenSet.has(c.id)) return false;
        const cnt = usedSubjects.get(c.subjectId) ?? 0;
        if (cnt < 2) {
          usedSubjects.set(c.subjectId, cnt + 1);
          chosenSet.add(c.id);
          picked.push(c.id);
          return true;
        }
        return false;
      });
      void passOne;
      for (const c of shuffled) {
        if (picked.length >= n) break;
        if (!chosenSet.has(c.id)) {
          chosenSet.add(c.id);
          picked.push(c.id);
        }
      }
      return picked;
    };

    const chosenSet = new Set<string>();
    const chosenIds = [
      ...pickFrom(unseen, input.count, chosenSet),
    ];
    if (chosenIds.length < input.count) {
      chosenIds.push(...pickFrom(seen, input.count - chosenIds.length, chosenSet));
    }

    const rows = await this.prisma.question.findMany({
      where: { id: { in: chosenIds } },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
        subject: { select: { id: true, nameEn: true } },
        chapter: { select: { id: true, nameEn: true } },
        topic: { select: { id: true, nameEn: true } },
        passage: true,
        translations: { where: { language: 'HI' }, take: 1 },
      },
    });

    // Validate answer integrity before serving
    const ordered = chosenIds
      .map((id) => rows.find((r) => r.id === id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .filter((q) => {
        if (q.type === 'NUMERIC') {
          const spec = q.answerSpec as { kind?: string; value?: number } | null;
          return q.correctNumeric != null || typeof spec?.value === 'number';
        }
        return q.options.length >= 2 && (q.correctLabels.length > 0 || Boolean((q.answerSpec as { correctLabel?: string } | null)?.correctLabel));
      });

    if (ordered.length < input.count) {
      throw new ConflictException('Insufficient valid verified questions with complete answer specifications for this battle.');
    }

    return ordered.slice(0, input.count).map((q) => {
      const hiTx = q.translations[0] ?? null;
      const effectiveTextHi = q.textHi || hiTx?.text || null;
      const shuffledOpts = [...q.options].sort(() => Math.random() - 0.5);
      const oldToNew = new Map<string, string>();
      const options: PaperOption[] = shuffledOpts.map((o, idx) => {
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

      const spec = q.answerSpec as { kind?: string; correctLabel?: string; value?: number } | null;
      const origCorrect = q.correctLabels[0] ?? (spec?.kind === 'SINGLE' ? spec.correctLabel : undefined) ?? 'A';
      const mappedCorrect = q.type === 'NUMERIC' ? String(q.correctNumeric ?? spec?.value ?? '') : (oldToNew.get(origCorrect) ?? origCorrect);

      return {
        id: q.id,
        difficulty: q.difficulty,
        type: q.type,
        textEn: q.textEn,
        textHi: effectiveTextHi,
        imageUrl: q.imageUrl,
        ...(q.contentBlocks != null && { contentBlocks: q.contentBlocks as ContentBlock[] }),
        ...(hiTx?.contentBlocks != null && { contentBlocksHi: hiTx.contentBlocks as ContentBlock[] }),
        ...(q.passage
          ? {
              passage: {
                id: q.passage.id,
                refId: q.passage.refId,
                titleEn: q.passage.titleEn,
                titleHi: q.passage.titleHi,
                bodyEn: q.passage.bodyEn,
                bodyHi: q.passage.bodyHi,
                contentBlocks: Array.isArray(q.passage.contentBlocks) ? (q.passage.contentBlocks as ContentBlock[]) : null,
                contentBlocksHi: Array.isArray(q.passage.contentBlocksHi) ? (q.passage.contentBlocksHi as ContentBlock[]) : null,
                subjectId: q.passage.subjectId,
              },
            }
          : {}),
        options,
        correct: mappedCorrect,
        correctNumeric: q.correctNumeric,
        numericTolerance: q.numericTolerance,
        answerSpec: q.answerSpec,
        solutionEn: q.solutionEn ?? hiTx?.solutionText ?? null,
        solutionHi: q.solutionHi ?? hiTx?.solutionText ?? null,
        solutionDetails: parseSolutionDetails(q.solutionDetails ?? hiTx?.solutionDetails),
        subjectId: q.subjectId,
        subjectNameEn: q.subject?.nameEn ?? null,
        chapterId: q.chapterId,
        chapterNameEn: q.chapter?.nameEn ?? null,
        topicId: q.topicId,
        topicNameEn: q.topic?.nameEn ?? null,
        subtopicId: q.subtopicId,
      };
    });
  }

  /** Record exposed questions for participants after match creation. */
  async recordExposure(userIds: string[], questionIds: string[], duelId: string): Promise<void> {
    const cleanUsers = userIds.filter(Boolean);
    if (!cleanUsers.length || !questionIds.length || !this.prisma.questionExposure) return;
    const rows = cleanUsers.flatMap((userId) =>
      questionIds.map((questionId) => ({ userId, questionId, duelId })),
    );
    await this.prisma.questionExposure.createMany({ data: rows, skipDuplicates: true }).catch(() => undefined);
  }
}
