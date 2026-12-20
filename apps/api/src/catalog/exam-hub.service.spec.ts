import { BadRequestException, NotFoundException } from '@nestjs/common';
import { examSchema } from '@testwise/shared';
import { AdminCmsController, HomeController } from '../cms/cms.controller';
import { ImportService } from '../questions/import.service';
import { QuestionsService } from '../questions/questions.service';
import { AdminTaxonomyController, CatalogController, OptionalJwtAuthGuard } from './catalog.controller';
import { ExamHubService, parseExamHubConfig } from './exam-hub.service';

const NOW = new Date('2026-12-19T12:00:00Z');

function makeExam(overrides: Record<string, unknown> = {}) {
  return {
    id: 'exam-ssc-cgl',
    slug: 'ssc-cgl',
    nameEn: 'SSC CGL',
    nameHi: 'एसएससी सीजीएल',
    category: 'COMPETITIVE' as const,
    icon: 'award',
    color: '#F59E0B',
    taglineEn: 'Combined Graduate Level',
    taglineHi: 'संयुक्त स्नातक स्तरीय',
    descriptionEn: 'Tier 1 and Tier 2 preparation hub.',
    descriptionHi: null,
    imageUrl: 'https://cdn.example.com/ssc.png',
    heroColor: '#1E3A8A',
    featured: true,
    hubConfig: null,
    sortOrder: 1,
    active: true,
    ...overrides,
  };
}

describe('ExamHubService & Catalog/Admin Ecosystem', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('parseExamHubConfig', () => {
    it('returns full schema defaults when hubConfig is null or malformed', () => {
      const parsedNull = parseExamHubConfig(null);
      expect(parsedNull.enabledModules).toEqual([
        'OVERVIEW',
        'SYLLABUS',
        'PRACTICE',
        'SERIES',
        'PYQ',
        'COMPETE',
        'INSIGHTS',
      ]);
      expect(parsedNull.dates).toEqual([]);
      expect(parsedNull.announcements).toEqual([]);
      expect(parsedNull.featuredSeriesIds).toEqual([]);
      expect(parsedNull.featuredCategoryIds).toEqual([]);

      const parsedPartial = parseExamHubConfig({
        totalMarks: 200,
        dates: [
          { labelEn: 'Tier 1', dateIso: '2026-09-15', kind: 'EXAM' },
          { labelEn: '' }, // invalid item dropped while valid items survive
        ],
        featuredSeriesIds: ['s2', 's1'],
        badField: 123,
      });
      expect(parsedPartial.totalMarks).toBe(200);
      expect(parsedPartial.dates).toHaveLength(1);
      expect(parsedPartial.dates[0].labelEn).toBe('Tier 1');
      expect(parsedPartial.featuredSeriesIds).toEqual(['s2', 's1']);
    });
  });

  describe('getExamHub', () => {
    function makeHubPrisma(opts: {
      exam?: any;
      userExam?: any;
      masteries?: any[];
      notebooks?: any[];
      practiceAnswers?: any[];
      attemptAnswers?: any[];
      duelAnswers?: any[];
      inProgressAttempts?: any[];
      questionCount?: number;
    } = {}) {
      const exam = opts.exam === undefined ? makeExam() : opts.exam;
      return {
        exam: {
          findUnique: jest.fn(async ({ where }: any) => {
            if (!exam) return null;
            if (where.slug === exam.slug || where.id === exam.id) return exam;
            return null;
          }),
          findMany: jest.fn(async () => (exam ? [exam] : [])),
        },
        userExam: {
          findUnique: jest.fn(async () => opts.userExam ?? null),
          findMany: jest.fn(async () => (opts.userExam ? [opts.userExam] : [])),
        },
        examSubject: {
          findMany: jest.fn(async () => [
            {
              id: 'es-1',
              examId: 'exam-ssc-cgl',
              subjectId: 'subj-quant',
              displayNameEn: 'Quantitative Aptitude',
              displayNameHi: 'गणित',
              sortOrder: 1,
              active: true,
              subject: { id: 'subj-quant', slug: 'quant', nameEn: 'Quant', nameHi: 'गणित' },
            },
          ]),
        },
        examSyllabusNode: { findMany: jest.fn(async () => []) },
        chapter: {
          findMany: jest.fn(async () => [
            {
              id: 'chap-arith',
              subjectId: 'subj-quant',
              slug: 'arithmetic',
              nameEn: 'Arithmetic',
              nameHi: 'अंकगणित',
              description: 'Core arithmetic',
              sortOrder: 1,
              topics: [
                {
                  id: 'top-pct',
                  subjectId: 'subj-quant',
                  chapterId: 'chap-arith',
                  slug: 'percentages',
                  nameEn: 'Percentages',
                  nameHi: 'प्रतिशत',
                  sortOrder: 1,
                  subtopics: [
                    { id: 'sub-ratio', topicId: 'top-pct', slug: 'pct-ratio', nameEn: 'Percentage Ratio', nameHi: null, sortOrder: 1 },
                  ],
                },
              ],
            },
            {
              id: 'chap-alg',
              subjectId: 'subj-quant',
              slug: 'algebra',
              nameEn: 'Algebra',
              nameHi: 'बीजगणित',
              description: null,
              sortOrder: 2,
              topics: [
                {
                  id: 'top-quad',
                  subjectId: 'subj-quant',
                  chapterId: 'chap-alg',
                  slug: 'quadratics',
                  nameEn: 'Quadratics',
                  nameHi: null,
                  sortOrder: 1,
                  subtopics: [],
                },
              ],
            },
          ]),
        },
        topic: { findMany: jest.fn(async () => []) },
        subject: { findMany: jest.fn(async () => []) },
        $queryRaw: jest.fn(async () => [
          { subjectId: null, chapterId: null, topicId: null, subtopicId: null, gs: 1, gc: 1, gt: 1, gst: 1, cnt: 12 },
          { subjectId: 'subj-quant', chapterId: null, topicId: null, subtopicId: null, gs: 0, gc: 1, gt: 1, gst: 1, cnt: 12 },
          { subjectId: null, chapterId: 'chap-arith', topicId: null, subtopicId: null, gs: 1, gc: 0, gt: 1, gst: 1, cnt: 8 },
          { subjectId: null, chapterId: 'chap-alg', topicId: null, subtopicId: null, gs: 1, gc: 0, gt: 1, gst: 1, cnt: 4 },
          { subjectId: null, chapterId: null, topicId: 'top-pct', subtopicId: null, gs: 1, gc: 1, gt: 0, gst: 1, cnt: 8 },
          { subjectId: null, chapterId: null, topicId: 'top-quad', subtopicId: null, gs: 1, gc: 1, gt: 0, gst: 1, cnt: 4 },
          { subjectId: null, chapterId: null, topicId: null, subtopicId: 'sub-ratio', gs: 1, gc: 1, gt: 1, gst: 0, cnt: 5 },
        ]),
        questionSource: {
          findMany: jest.fn(async () => [
            { questionId: 'q-1', examYear: 2024, paperName: 'Tier 1 Set A', shiftLabel: 'Shift 1' },
            { questionId: 'q-2', examYear: 2024, paperName: 'Tier 1 Set A', shiftLabel: 'Shift 2' },
            { questionId: 'q-3', examYear: 2023, paperName: 'Tier 2', shiftLabel: 'Shift 1' },
          ]),
        },
        banner: {
          findMany: jest.fn(async () => [
            {
              id: 'b-hub',
              tagEn: 'NEW',
              tagHi: null,
              titleEn: 'SSC CGL Bootcamp',
              titleHi: null,
              subtitleEn: null,
              subtitleHi: null,
              ctaEn: 'Explore',
              ctaHi: null,
              color: '#F59E0B',
              imageUrl: null,
              videoUrl: null,
              placement: 'EXAM_HUB',
              interactiveOverlay: null,
              linkType: 'SERIES',
              linkTarget: 's2',
              examId: 'exam-ssc-cgl',
              sortOrder: 0,
              active: true,
              startsAt: null,
              endsAt: null,
            },
          ]),
        },
        testSeries: {
          findMany: jest.fn(async () => [
            {
              id: 's1',
              slug: 'cgl-full',
              titleEn: 'CGL Full Series',
              titleHi: null,
              subtitleEn: null,
              subtitleHi: null,
              pricePaise: 49900,
              mrpPaise: 99900,
              validityDays: 365,
              color: '#3B82F6',
              imageUrl: null,
              badgeEn: null,
              badgeHi: null,
              featured: false,
              publishedAt: NOW,
              createdAt: NOW,
              exam: makeExam(),
              tests: [{ freePreview: false }, { freePreview: true }],
              _count: { enrollments: 10 },
            },
            {
              id: 's2',
              slug: 'cgl-free',
              titleEn: 'CGL Free Mini',
              titleHi: null,
              subtitleEn: null,
              subtitleHi: null,
              pricePaise: 0,
              mrpPaise: null,
              validityDays: 365,
              color: '#10B981',
              imageUrl: null,
              badgeEn: 'FREE',
              badgeHi: null,
              featured: true,
              publishedAt: NOW,
              createdAt: NOW,
              exam: makeExam(),
              tests: [{ freePreview: true }],
              _count: { enrollments: 25 },
            },
          ]),
        },
        seriesReview: { groupBy: jest.fn(async () => []) },
        enrollment: { findMany: jest.fn(async () => [{ seriesId: 's1' }]) },
        seriesBookmark: { findMany: jest.fn(async () => []) },
        tournament: { findMany: jest.fn(async () => []) },
        duelCategory: {
          findMany: jest.fn(async () => [
            {
              id: 'cat-1',
              slug: 'cgl-blitz',
              titleEn: 'CGL Blitz',
              titleHi: null,
              descriptionEn: null,
              descriptionHi: null,
              icon: 'swords',
              imageUrl: null,
              accentColor: '#F59E0B',
              sortOrder: 1,
              visible: true,
              featured: false,
              examId: 'exam-ssc-cgl',
              exam: { id: 'exam-ssc-cgl', nameEn: 'SSC CGL', nameHi: 'एसएससी सीजीएल' },
              subjectId: null,
              subject: null,
              chapterId: null,
              topicId: null,
              questionCount: 5,
              secondsPerQuestion: 20,
              matchDurationSec: 100,
              platformFeePercent: 10,
              offers: [],
            },
            {
              id: 'cat-2',
              slug: 'cgl-featured',
              titleEn: 'CGL Featured Arena',
              titleHi: null,
              descriptionEn: null,
              descriptionHi: null,
              icon: 'trophy',
              imageUrl: null,
              accentColor: '#8B5CF6',
              sortOrder: 2,
              visible: true,
              featured: true,
              examId: 'exam-ssc-cgl',
              exam: { id: 'exam-ssc-cgl', nameEn: 'SSC CGL', nameHi: 'एसएससी सीजीएल' },
              subjectId: null,
              subject: null,
              chapterId: null,
              topicId: null,
              questionCount: 5,
              secondsPerQuestion: 20,
              matchDurationSec: 100,
              platformFeePercent: 10,
              offers: [],
            },
          ]),
        },
        question: {
          count: jest.fn(async () => opts.questionCount ?? 12),
          findMany: jest.fn(async ({ where }: any) => {
            const ids: string[] | undefined = where?.AND?.[2]?.id?.in ?? where?.id?.in;
            const catalog: Record<string, any> = {
              'q-1': { id: 'q-1', subjectId: 'subj-quant', chapterId: 'chap-arith', topicId: 'top-pct' },
              'q-2': { id: 'q-2', subjectId: 'subj-quant', chapterId: 'chap-arith', topicId: 'top-pct' },
              'q-3': { id: 'q-3', subjectId: 'subj-quant', chapterId: 'chap-alg', topicId: 'top-quad' },
              'q-unreleased': { id: 'q-unreleased', subjectId: 'subj-quant', chapterId: 'chap-alg', topicId: 'top-quad' },
            };
            if (!ids) return Object.values(catalog);
            return ids.map((id) => catalog[id]).filter(Boolean);
          }),
        },
        userTopicMastery: { findMany: jest.fn(async () => opts.masteries ?? []) },
        notebookEntry: { findMany: jest.fn(async () => opts.notebooks ?? []) },
        practiceAnswer: { findMany: jest.fn(async () => opts.practiceAnswers ?? []) },
        attemptAnswer: { findMany: jest.fn(async () => opts.attemptAnswers ?? []) },
        duelAnswer: { findMany: jest.fn(async () => opts.duelAnswers ?? []) },
        attempt: { findMany: jest.fn(async () => opts.inProgressAttempts ?? []) },
        practiceSession: { findFirst: jest.fn(async () => null) },
      };
    }

    it('throws NotFoundException when exam is missing or inactive', async () => {
      const svcMissing = new ExamHubService(makeHubPrisma({ exam: null }) as any);
      await expect(svcMissing.getExamHub('unknown')).rejects.toThrow(NotFoundException);

      const svcInactive = new ExamHubService(makeHubPrisma({ exam: makeExam({ active: false }) }) as any);
      await expect(svcInactive.getExamHub('ssc-cgl')).rejects.toThrow(NotFoundException);
    });

    it('returns honest empty/zero user stats and respects hubConfig ordering when unauthenticated', async () => {
      const prisma = makeHubPrisma({
        exam: makeExam({
          hubConfig: {
            totalMarks: 200,
            featuredSeriesIds: ['s1', 's2'],
            featuredCategoryIds: ['cat-2', 'cat-1'],
            dates: [{ labelEn: 'Tier 1', dateIso: '2026-10-01', kind: 'EXAM' }],
          },
        }),
      });
      const svc = new ExamHubService(prisma as any);
      const hub = await svc.getExamHub('ssc-cgl');

      expect(hub.userFollowing).toBe(false);
      expect(hub.stats).toEqual({
        totalQuestions: 12,
        pyqCount: 3,
        seriesCount: 2,
        freeSeriesCount: 1,
        attemptedQuestions: 0,
        accuracy: null,
        unresolvedMistakes: 0,
      });
      expect(hub.exam.hubConfig.totalMarks).toBe(200);
      expect(hub.series.map((s) => s.id)).toEqual(['s1', 's2']);
      expect(hub.series[0].enrolled).toBe(false);
      expect(hub.competitions.stakeCategories.map((c) => c.id)).toEqual(['cat-2', 'cat-1']);
      expect(hub.competitions.quizBattleEnabled).toBe(true);
      expect(hub.banners).toHaveLength(1);
      expect(hub.insights).toEqual({
        hasData: false,
        weakChapters: [],
        strongChapters: [],
        recentMistakesCount: 0,
        pendingRevisionCount: 0,
        resumePractice: null,
      });
      expect(hub.syllabus[0].chapters[0].topics[0].subtopics[0].questionCount).toBe(5);
      expect(hub.syllabus[0].chapters[0].accuracy).toBeNull();
      expect(hub.pyqFacets.years).toEqual([
        { year: 2024, questionCount: 2, attemptedCount: 0 },
        { year: 2023, questionCount: 1, attemptedCount: 0 },
      ]);
      // Zero user queries executed when userId is undefined
      expect(prisma.userTopicMastery.findMany).not.toHaveBeenCalled();
      expect(prisma.attemptAnswer.findMany).not.toHaveBeenCalled();
    });

    it('aggregates real user progress & mistakes while blocking unreleased tournament attempt keys', async () => {
      const prisma = makeHubPrisma({
        userExam: { userId: 'u1', examId: 'exam-ssc-cgl' },
        masteries: [
          {
            examId: 'exam-ssc-cgl',
            subjectId: 'subj-quant',
            chapterId: 'chap-arith',
            topicId: 'top-pct',
            subtopicId: null,
            masteryLevel: 'NEEDS_REVISION',
            attemptedCount: 4,
            correctCount: 1,
            nextReviewDueAt: new Date(Date.now() - 3600_000),
          },
          {
            examId: 'exam-ssc-cgl',
            subjectId: 'subj-quant',
            chapterId: 'chap-alg',
            topicId: 'top-quad',
            subtopicId: null,
            masteryLevel: 'MASTERED',
            attemptedCount: 5,
            correctCount: 5,
            nextReviewDueAt: new Date(Date.now() + 86_400_000),
          },
        ],
        notebooks: [
          {
            id: 'nb-1',
            examId: 'exam-ssc-cgl',
            subjectId: 'subj-quant',
            chapterId: 'chap-arith',
            topicId: 'top-pct',
            lastWrongAt: NOW,
          },
        ],
        practiceAnswers: [{ questionId: 'q-1', isCorrect: false }],
        attemptAnswers: [
          {
            questionId: 'q-2',
            isCorrect: true,
            attempt: {
              tournamentId: null,
              test: { answerKeyPolicy: 'ON_SUBMIT' },
              tournament: null,
            },
          },
          {
            // Unreleased LIVE tournament with AFTER_FINAL policy: MUST BE EXCLUDED!
            questionId: 'q-unreleased',
            isCorrect: true,
            attempt: {
              tournamentId: 'tour-live',
              test: { answerKeyPolicy: 'AFTER_FINAL' },
              tournament: { status: 'LIVE', endsAt: new Date(Date.now() + 3600_000) },
            },
          },
        ],
        duelAnswers: [
          {
            questionId: 'q-3',
            side: 'A',
            userId: 'u1',
            playerKey: 'u1',
            isCorrect: true,
            duel: { teamSize: 1, playerAId: 'u1', playerBId: 'u2' },
          },
        ],
      });

      const svc = new ExamHubService(prisma as any);
      const hub = await svc.getExamHub('ssc-cgl', 'u1');

      expect(hub.userFollowing).toBe(true);
      // Only q-1 (wrong), q-2 (released attempt right), q-3 (duel right) count -> 2/3 = 66.7%. q-unreleased is ignored!
      expect(hub.stats.attemptedQuestions).toBe(3);
      expect(hub.stats.accuracy).toBe(66.7);
      expect(hub.stats.unresolvedMistakes).toBe(1);
      expect(hub.series.find((s) => s.id === 's1')?.enrolled).toBe(true);
      expect(hub.pyqFacets.years).toEqual([
        { year: 2024, questionCount: 2, attemptedCount: 2 },
        { year: 2023, questionCount: 1, attemptedCount: 1 },
      ]);
      expect(hub.insights.hasData).toBe(true);
      expect(hub.insights.pendingRevisionCount).toBe(1);
      expect(hub.insights.weakChapters[0]).toMatchObject({
        chapterId: 'chap-arith',
        nameEn: 'Arithmetic',
        mistakeCount: 1,
      });
      expect(hub.insights.strongChapters[0]).toMatchObject({
        chapterId: 'chap-alg',
        nameEn: 'Algebra',
      });
      expect(hub.insights.resumePractice).toMatchObject({
        subjectId: 'subj-quant',
        chapterId: 'chap-arith',
      });
    });
  });

  describe('getExamPyqs', () => {
    function makePyqPrisma() {
      const q1 = {
        id: 'q-1',
        type: 'MCQ_SINGLE',
        difficulty: 'MEDIUM',
        textEn: 'What is 10% of 50?',
        textHi: '50 का 10% क्या है?',
        imageUrl: null,
        contentBlocks: null,
        passage: null,
        options: [
          { label: 'A', textEn: '5', textHi: '5', imageUrl: null, contentBlocks: null, sortOrder: 0 },
          { label: 'B', textEn: '10', textHi: '10', imageUrl: null, contentBlocks: null, sortOrder: 1 },
        ],
        marks: 2,
        negativeMarks: 0.5,
        solutionEn: '10% of 50 is 5.',
        solutionHi: null,
        solutionImageUrl: null,
        solutionBlocks: null,
        solutionDetails: null,
        subject: { id: 's1', nameEn: 'Quant', nameHi: 'गणित' },
        chapter: { id: 'c1', nameEn: 'Percentages' },
        topic: { id: 't1', nameEn: 'Basics' },
        sources: [{ examYear: 2024, paperName: 'Tier 1', shiftLabel: 'Shift 1' }],
      };
      return {
        exam: { findUnique: jest.fn(async () => makeExam()) },
        question: {
          findMany: jest.fn(async () => [q1]),
          count: jest.fn(async () => 1),
        },
        questionSource: {
          findMany: jest.fn(async () => [
            { examYear: 2024, paperName: 'Tier 1', shiftLabel: 'Shift 1', question: { subject: { id: 's1', nameEn: 'Quant', nameHi: 'गणित' } } },
            { examYear: 2023, paperName: 'Tier 2', shiftLabel: 'Shift 2', question: { subject: { id: 's1', nameEn: 'Quant', nameHi: 'गणित' } } },
          ]),
        },
        practiceAnswer: { findMany: jest.fn(async () => []) },
        attemptAnswer: {
          findMany: jest.fn(async () => [
            {
              questionId: 'q-1',
              isCorrect: false,
              attempt: {
                tournamentId: 't-live',
                test: { answerKeyPolicy: 'AFTER_FINAL' },
                tournament: { status: 'LIVE', endsAt: new Date(Date.now() + 3600_000) },
              },
            },
          ]),
        },
        duelAnswer: { findMany: jest.fn(async () => []) },
        attempt: { findMany: jest.fn(async () => []) },
        notebookEntry: { findMany: jest.fn(async () => [{ questionId: 'q-1' }]) },
      };
    }

    it('filters PYQs, hides unreleased solutions/statuses, and returns facets', async () => {
      const prisma = makePyqPrisma();
      const svc = new ExamHubService(prisma as any);

      // Anonymous call: no user statuses or notebook leak
      const anonPage = await svc.getExamPyqs('ssc-cgl', { page: 1, pageSize: 20, attemptStatus: 'ALL' });
      expect(anonPage.total).toBe(1);
      expect(anonPage.items[0].attemptStatus).toBe('UNATTEMPTED');
      expect(anonPage.items[0].inNotebook).toBe(false);
      expect(anonPage.items[0].solutionEn).toBe('10% of 50 is 5.');
      expect(anonPage.facets).toEqual({
        years: [2024, 2023],
        papers: ['Tier 1', 'Tier 2'],
        shifts: ['Shift 1', 'Shift 2'],
        subjects: [{ id: 's1', nameEn: 'Quant', nameHi: 'गणित' }],
      });

      // Authenticated user whose attempt key on q-1 is NOT released yet:
      // attemptStatus remains UNATTEMPTED and solution is withheld!
      const userPage = await svc.getExamPyqs(
        'ssc-cgl',
        { page: 1, pageSize: 20, year: 2024, paperName: 'Tier 1', attemptStatus: 'ALL' },
        'u1',
      );
      expect(userPage.items[0].attemptStatus).toBe('UNATTEMPTED');
      expect(userPage.items[0].solutionEn).toBeNull();
      expect(userPage.items[0].inNotebook).toBe(true);
    });

    it('returns empty results for ATTEMPTED/INCORRECT when userId is absent', async () => {
      const prisma = makePyqPrisma();
      prisma.question.findMany.mockResolvedValueOnce([]);
      prisma.question.count.mockResolvedValueOnce(0);
      const svc = new ExamHubService(prisma as any);

      const page = await svc.getExamPyqs('ssc-cgl', { page: 1, pageSize: 20, attemptStatus: 'INCORRECT' });
      expect(page.items).toEqual([]);
      expect(page.total).toBe(0);
      expect(prisma.question.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.arrayContaining([{ id: { in: [] } }]),
          }),
        }),
      );
    });
  });

  describe('toggleFollowExam', () => {
    it('toggles and explicitly sets exam following in UserExam', async () => {
      let followedRows: Array<{ userId: string; examId: string }> = [];
      const prisma: any = {
        exam: { findUnique: jest.fn(async () => ({ id: 'exam-ssc-cgl', active: true })) },
        userExam: {
          findUnique: jest.fn(async () => followedRows.find((r) => r.examId === 'exam-ssc-cgl') ?? null),
          upsert: jest.fn(async ({ create }: any) => {
            if (!followedRows.some((r) => r.examId === create.examId)) followedRows.push(create);
            return create;
          }),
          deleteMany: jest.fn(async ({ where }: any) => {
            followedRows = followedRows.filter((r) => r.examId !== where.examId);
            return { count: 1 };
          }),
          findMany: jest.fn(async () => followedRows.map((r) => ({ examId: r.examId }))),
        },
      };

      const svc = new ExamHubService(prisma);
      const r1 = await svc.toggleFollowExam('ssc-cgl', 'u1');
      expect(r1).toEqual({ followed: true, userExamIds: ['exam-ssc-cgl'] });

      const r2 = await svc.toggleFollowExam('ssc-cgl', 'u1');
      expect(r2).toEqual({ followed: false, userExamIds: [] });

      const r3 = await svc.toggleFollowExam('ssc-cgl', 'u1', true);
      expect(r3).toEqual({ followed: true, userExamIds: ['exam-ssc-cgl'] });
    });
  });

  describe('AdminTaxonomyController hubConfig & safe delete', () => {
    const actor = { id: 'admin-1', type: 'ADMIN' } as const;

    it('accepts full hubConfig on create/update and safely blocks delete with linked records', async () => {
      const createdExams: any[] = [];
      const prisma: any = {
        exam: {
          create: jest.fn(async ({ data }: any) => {
            const row = { id: 'ex-1', ...data };
            createdExams.push(row);
            return row;
          }),
          findUnique: jest.fn(async () => makeExam({ id: 'ex-1' })),
          update: jest.fn(async ({ data }: any) => ({ id: 'ex-1', ...data })),
          delete: jest.fn(async () => ({ id: 'ex-1' })),
        },
        question: { count: jest.fn(async () => 4) },
        test: { count: jest.fn(async () => 1) },
        tournament: { count: jest.fn(async () => 0) },
        testSeries: { count: jest.fn(async () => 2) },
        attempt: { count: jest.fn(async () => 0) },
      };
      const storage = { saveImage: jest.fn(async () => '/uploads/exams/banner.png') };
      const ctrl = new AdminTaxonomyController(prisma, { log: jest.fn() } as any, storage as any);

      const parsed = examSchema.parse({
        slug: 'upsc-cse',
        nameEn: 'UPSC CSE',
        category: 'COMPETITIVE',
        taglineEn: 'Civil Services Exam',
        heroColor: '#0F172A',
        featured: true,
        hubConfig: {
          totalMarks: 250,
          dates: [{ labelEn: 'Prelims', dateIso: '2026-05-24', kind: 'EXAM' }],
          announcements: [{ titleEn: 'Notification released' }],
          featuredSeriesIds: ['ser-1'],
        },
      });
      await ctrl.createExam(parsed, actor);
      expect(createdExams[0].hubConfig).toMatchObject({ totalMarks: 250, featuredSeriesIds: ['ser-1'] });

      await expect(ctrl.deleteExam('ex-1', actor)).rejects.toThrow(BadRequestException);
      expect(prisma.exam.delete).not.toHaveBeenCalled();

      prisma.question.count.mockResolvedValueOnce(0);
      prisma.test.count.mockResolvedValueOnce(0);
      prisma.testSeries.count.mockResolvedValueOnce(0);
      await expect(ctrl.deleteExam('ex-1', actor)).resolves.toEqual({ ok: true });
      expect(prisma.exam.delete).toHaveBeenCalledWith({ where: { id: 'ex-1' } });

      await expect(
        ctrl.uploadExamImage({ originalname: 'hero.png', buffer: Buffer.from('png') }),
      ).resolves.toEqual({ url: '/uploads/exams/banner.png' });
    });

    it('invalidates HomeController shared cache when Admin modifies banners or exams', async () => {
      const findBanners = jest.fn(async () => []);
      const prisma: any = {
        banner: {
          findMany: findBanners,
          create: jest.fn(async ({ data }: any) => ({ id: 'b1', ...data })),
        },
        homeSection: { findMany: jest.fn(async () => []) },
        exam: {
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
        },
        userExam: { findMany: jest.fn(async () => []) },
        attempt: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
        enrollment: { findMany: jest.fn(async () => []) },
        attemptAnswer: { count: jest.fn(async () => 0) },
        user: { findUniqueOrThrow: jest.fn(async () => ({ xp: 0 })) },
      };

      const home = new HomeController(
        prisma,
        null as any,
        { get: jest.fn(async () => ({})) } as any,
        { forUser: jest.fn(async () => []) } as any,
        { unreadCount: jest.fn(async () => 0) } as any,
        null as any,
      );
      const adminCms = new AdminCmsController(prisma, { log: jest.fn() } as any, {} as any);

      const user = { id: 'u1', dailyGoalQuestions: 25 } as any;
      await home.home(user);
      await home.home(user);
      expect(findBanners).toHaveBeenCalledTimes(1);

      await adminCms.createBanner(
        {
          titleEn: 'Exam Hub Spotlight',
          color: '#F59E0B',
          placement: 'EXAM_HUB',
          linkType: 'NONE',
          sortOrder: 0,
        },
        actor,
      );
      await home.home(user);
      expect(findBanners).toHaveBeenCalledTimes(2);
    });
  });

  describe('QuestionsService PYQ Source CRUD', () => {
    it('adds, updates, and deletes QuestionSource entries with audit logging', async () => {
      const prisma: any = {
        question: { findUnique: jest.fn(async () => ({ id: 'q-1' })) },
        questionSource: {
          create: jest.fn(async ({ data }: any) => ({ id: 'src-1', ...data })),
          findUnique: jest.fn(async () => ({ id: 'src-1', questionId: 'q-1', examSlug: 'ssc-cgl' })),
          update: jest.fn(async ({ data }: any) => ({ id: 'src-1', questionId: 'q-1', ...data })),
          delete: jest.fn(async () => ({ id: 'src-1' })),
        },
      };
      const audit = { log: jest.fn(async () => undefined) };
      const svc = new QuestionsService(prisma, audit as any);

      const created = await svc.addSource(
        'q-1',
        { examSlug: 'SSC-CGL', examYear: 2024, paperName: 'Tier 1', shiftLabel: 'Shift 1' },
        { id: 'admin-1', type: 'ADMIN' },
      );
      expect(created.examSlug).toBe('ssc-cgl');
      expect(created.sourceQuestionId).toMatch(/^manual:ssc-cgl:2024:/);

      const updated = await svc.updateSource(
        'q-1',
        'src-1',
        { examSlug: 'ssc-cgl', examYear: 2023, paperName: 'Tier 2', shiftLabel: 'Shift 2' },
        { id: 'admin-1', type: 'ADMIN' },
      );
      expect(updated.examYear).toBe(2023);

      await expect(svc.removeSource('q-1', 'src-1', { id: 'admin-1', type: 'ADMIN' })).resolves.toEqual({
        ok: true,
      });
      expect(audit.log).toHaveBeenCalledTimes(3);
    });
  });

  describe('OptionalJwtAuthGuard & CatalogController routes', () => {
    it('allows anonymous access while resolving valid active user tokens safely', async () => {
      const tokens = {
        verifyAccess: jest.fn(async (_typ: string, tok: string) => {
          if (tok === 'good') return { sub: 'u1', typ: 'user' };
          throw new Error('bad');
        }),
      };
      const prisma = {
        user: {
          findUnique: jest.fn(async ({ where }: any) =>
            where.id === 'u1' ? { id: 'u1', status: 'ACTIVE', deletedAt: null } : null,
          ),
        },
      };
      const guard = new OptionalJwtAuthGuard(tokens as any, prisma as any);
      const makeCtx = (authHeader?: string) => {
        const req: any = { headers: authHeader ? { authorization: authHeader } : {} };
        return { req, ctx: { switchToHttp: () => ({ getRequest: () => req }) } as any };
      };

      const anon = makeCtx();
      await expect(guard.canActivate(anon.ctx)).resolves.toBe(true);
      expect(anon.req.user).toBeUndefined();

      const bad = makeCtx('Bearer bad');
      await expect(guard.canActivate(bad.ctx)).resolves.toBe(true);
      expect(bad.req.user).toBeUndefined();

      const good = makeCtx('Bearer good');
      await expect(guard.canActivate(good.ctx)).resolves.toBe(true);
      expect(good.req.user).toEqual({ id: 'u1' });

      const ctrl = new CatalogController({} as any, { listPublicExams: jest.fn(async () => []) } as any);
      await expect(ctrl.exams()).resolves.toEqual([]);
    });
  });

  describe('HomeController user-specific overlays', () => {
    it('overlays userExamIds, registered tournaments, series entitlements, and mistakesSummary over shared cache', async () => {
      const tournamentsSvc = {
        listPublic: jest.fn(async ({ group }: any) =>
          group === 'live'
            ? [{ id: 't-1', slug: 'war-1', titleEn: 'War 1', exam: { id: 'exam-1', slug: 'ssc', nameEn: 'SSC', nameHi: null } }]
            : [],
        ),
      };
      const stakeSvc = {
        myBookings: jest.fn(async () => ({ active: [], serverNow: NOW.toISOString() })),
        listCategories: jest.fn(async () => ({ categories: [{ id: 'cat-1', examId: 'exam-1', titleEn: 'SSC Arena' }] })),
      };
      const prisma: any = {
        banner: { findMany: jest.fn(async () => []) },
        homeSection: {
          findMany: jest.fn(async () => [
            {
              key: 'MISTAKES_REMINDER',
              titleEn: 'Mistakes Notebook',
              titleHi: null,
              subtitleEn: 'Review mistakes',
              subtitleHi: null,
              ctaLabelEn: 'Open',
              ctaLabelHi: null,
              layoutVariant: 'COMPACT',
              maxItems: 4,
              config: { tone: 'amber' },
              enabled: true,
              sortOrder: 1,
            },
          ]),
        },
        exam: { findMany: jest.fn(async () => [makeExam({ id: 'exam-1' })]) },
        userExam: {
          findMany: jest.fn(async ({ where }: any) =>
            where.userId === 'u1' ? [{ examId: 'exam-1' }] : [],
          ),
        },
        testSeries: {
          findMany: jest.fn(async () => [
            {
              id: 'ser-1',
              slug: 'ser-1',
              titleEn: 'SSC Pro',
              titleHi: null,
              subtitleEn: null,
              subtitleHi: null,
              pricePaise: 29900,
              mrpPaise: 49900,
              validityDays: 365,
              color: '#F59E0B',
              imageUrl: null,
              badgeEn: null,
              badgeHi: null,
              featured: true,
              publishedAt: NOW,
              createdAt: NOW,
              exam: makeExam({ id: 'exam-1' }),
              tests: [{ freePreview: true }],
              _count: { enrollments: 5 },
            },
          ]),
        },
        seriesReview: { groupBy: jest.fn(async () => []) },
        seriesBookmark: { findMany: jest.fn(async () => []) },
        registration: {
          findMany: jest.fn(async ({ where }: any) =>
            where.userId === 'u1' ? [{ tournamentId: 't-1', roomId: 'r1', slotNumber: 1, side: 'A' }] : [],
          ),
        },
        attempt: {
          findMany: jest.fn(async () => []),
          count: jest.fn(async () => 0),
        },
        enrollment: {
          findMany: jest.fn(async ({ where }: any) =>
            where.userId === 'u1'
              ? [
                  {
                    seriesId: 'ser-1',
                    series: {
                      id: 'ser-1',
                      slug: 'ser-1',
                      titleEn: 'SSC Pro',
                      titleHi: null,
                      color: '#F59E0B',
                      tests: [],
                    },
                  },
                ]
              : [],
          ),
        },
        attemptAnswer: { count: jest.fn(async () => 0) },
        notebookEntry: {
          count: jest.fn(async ({ where }: any) => (where.userId === 'u1' ? (where.status ? 3 : 7) : 0)),
        },
        notebookUserState: {
          findUnique: jest.fn(async ({ where }: any) =>
            where.userId === 'u1' ? { lastChapterKey: 'exam:exam-1' } : null,
          ),
        },
        user: { findUniqueOrThrow: jest.fn(async () => ({ xp: 150 })) },
      };

      const home = new HomeController(
        prisma,
        tournamentsSvc as any,
        {
          get: jest.fn(async (k: string) =>
            k === 'features.flags'
              ? { tournaments: true, duels: true, store: true, leaderboards: false, dailyMissions: true }
              : { enabled: true },
          ),
        } as any,
        { forUser: jest.fn(async () => []) } as any,
        { unreadCount: jest.fn(async () => 0) } as any,
        null as any,
        undefined,
        stakeSvc as any,
      );

      const u1Home = await home.home({ id: 'u1', dailyGoalQuestions: 25 } as any);
      expect(u1Home.userExamIds).toEqual(['exam-1']);
      expect(u1Home.tournaments[0].isRegistered).toBe(true);
      expect(u1Home.featuredSeries?.[0].enrolled).toBe(true);
      expect(u1Home.stakeCategories).toHaveLength(1);
      expect(u1Home.mistakesSummary).toEqual({
        totalEntries: 7,
        unresolvedCount: 3,
        lastChapterKey: 'exam:exam-1',
      });
      expect(u1Home.sections[0]).toMatchObject({
        key: 'MISTAKES_REMINDER',
        layoutVariant: 'COMPACT',
        maxItems: 4,
        config: { tone: 'amber' },
      });

      // Second call by u2 shares public cache but gets u2's own zero overlays
      const u2Home = await home.home({ id: 'u2', dailyGoalQuestions: 25 } as any);
      expect(u2Home.userExamIds).toEqual([]);
      expect(u2Home.tournaments[0].isRegistered).toBe(false);
      expect(u2Home.featuredSeries?.[0].enrolled).toBe(false);
      expect(u2Home.mistakesSummary).toEqual({
        totalEntries: 0,
        unresolvedCount: 0,
        lastChapterKey: null,
      });
      expect(tournamentsSvc.listPublic).toHaveBeenCalledTimes(2);
    });
  });

  describe('ImportService PYQ metadata columns', () => {
    it('validates and upserts QuestionSource from exam_year, paper_name, shift_label columns', async () => {
      const upsertedSources: any[] = [];
      let seq = 1;
      const prisma: any = {
        exam: { findMany: jest.fn(async () => [{ id: 'ex-1', slug: 'ssc-cgl', nameEn: 'SSC CGL' }]) },
        subject: { findMany: jest.fn(async () => [{ id: 'sub-1', slug: 'quant', nameEn: 'Quant' }]) },
        chapter: {
          findMany: jest.fn(async () => []),
          upsert: jest.fn(async ({ create }: any) => ({ id: `ch-${seq++}`, ...create })),
        },
        topic: {
          findMany: jest.fn(async () => []),
          upsert: jest.fn(async ({ create }: any) => ({ id: `tp-${seq++}`, ...create })),
        },
        subtopic: {
          findMany: jest.fn(async () => []),
          upsert: jest.fn(async ({ create }: any) => ({ id: `st-${seq++}`, ...create })),
        },
        question: {
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
          create: jest.fn(async ({ data }: any) => ({ id: `q-${seq++}`, ...data })),
        },
        questionSource: {
          upsert: jest.fn(async (args: any) => {
            upsertedSources.push(args.create);
            return args.create;
          }),
        },
        importBatch: {
          create: jest.fn(async ({ data }: any) => ({ id: 'batch-1', status: 'VALIDATED', ...data })),
          findUnique: jest.fn(async function (this: any) { return this.__lastBatch; }),
          update: jest.fn(async ({ data }: any) => data),
        },
        $transaction: jest.fn(async (fn: any) => fn(prisma)),
      };
      prisma.importBatch.create = jest.fn(async ({ data }: any) => {
        const b = { id: 'batch-1', status: 'VALIDATED', ...data };
        prisma.importBatch.__lastBatch = b;
        return b;
      });

      const svc = new ImportService(prisma, { log: jest.fn() } as any, {} as any);
      const csv = [
        'ref_id,exam,subject,chapter,topic,subtopic,exam_year,paper_name,shift_label,difficulty,type,question_en,option_a_en,option_b_en,correct',
        'PYQ-1,ssc-cgl,quant,Arithmetic,Percentages,Successive Change,2024,Tier 1 Paper,Shift 2,MEDIUM,MCQ_SINGLE,Find 10% of 200,20,30,A',
      ].join('\n');

      const validated = await svc.validate(
        { originalname: 'pyq.csv', buffer: Buffer.from(csv) },
        undefined,
        { id: 'admin-1', type: 'ADMIN' },
      );
      expect(validated.errors).toEqual([]);
      expect(validated.validRows).toBe(1);

      await svc.commit(validated.id, { id: 'admin-1', type: 'ADMIN' });
      expect(upsertedSources).toHaveLength(1);
      expect(upsertedSources[0]).toMatchObject({
        examSlug: 'ssc-cgl',
        examYear: 2024,
        paperName: 'Tier 1 Paper',
        shiftLabel: 'Shift 2',
      });
    });
  });
});
