import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  Difficulty,
  ExamDto,
  MasteryLevel,
  MistakeCategory,
  MultiSelectPolicy,
  PracticeAnswerResultDto,
  PracticeAnswerSubmitInput,
  PracticeBrowseChapterDto,
  PracticeBrowseDto,
  PracticeBrowseSubjectDto,
  PracticeBrowseTopicDto,
  PracticeMode,
  PracticeSessionAnswerDto,
  PracticeSessionCreateInput,
  PracticeSessionDto,
  PracticeSessionQuestionDto,
  PracticeWeakTopicDto,
  QuestionErrorReportCreateInput,
  QuestionErrorReportDto,
  UserTopicMasteryDto,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { AuditService } from '../common/audit.service';
import { parsePaging } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import { countAnsweredToday, istDayStart, MissionsService, touchStudyStreak, XpService } from '../engagement/engagement.services';
import {
  isAttemptAnswerKeyReleased,
  isMyDuelAnswer,
} from '../notebook/notebook-sync.helper';
import {
  buildMasteryScopeKey,
  classifyMistake,
  computeEmpiricalQuestionStats,
  computeMasteryUpdate,
  getActiveExamAndAttemptQuestionIds,
  examScopeWhere,
  gradeQuestionAnswer,
  IntelligenceService,
  mapQuestionToPracticeDto,
  parseSolutionDetails,
  PRACTICE_QUESTION_INCLUDE,
  PUBLISHED_QUESTION_WHERE,
  round1,
  round2,
  serializeMasteryDto,
  type PracticeQuestionRecord,
} from './intelligence.service';

export type ExplorerStatusFilter =
  | 'ALL'
  | 'UNATTEMPTED'
  | 'ATTEMPTED'
  | 'CORRECT'
  | 'INCORRECT'
  | 'BOOKMARKED';

export type LibraryTab =
  | 'bookmarked'
  | 'incorrect'
  | 'skipped'
  | 'difficult'
  | 'notes'
  | 'history';

const DAILY_PRACTICE_XP_CAP = 300;

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function masteryLevelFromStats(attemptedCount: number, masteryScore: number, accuracy: number): MasteryLevel {
  if (attemptedCount <= 0) return 'NOT_STARTED';
  if (masteryScore >= 85 && accuracy >= 85 && attemptedCount >= 5) return 'MASTERED';
  if (masteryScore >= 68 && accuracy >= 70 && attemptedCount >= 3) return 'PROFICIENT';
  if (accuracy < 55 || masteryScore < 45) return 'NEEDS_REVISION';
  return 'LEARNING';
}

function mapSessionRow(
  s: {
    id: string;
    mode: PracticeMode;
    status: 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';
    titleEn: string;
    titleHi: string | null;
    examId: string | null;
    subjectId: string | null;
    chapterId: string | null;
    topicId: string | null;
    subtopicId: string | null;
    difficulty: Difficulty | null;
    timeLimitSec: number | null;
    totalQuestions: number;
    answeredCount: number;
    correctCount: number;
    wrongCount: number;
    skippedCount: number;
    score: number;
    maxScore: number;
    startedAt: Date;
    completedAt: Date | null;
  },
  extras?: {
    questions?: PracticeSessionQuestionDto[];
    answers?: PracticeSessionAnswerDto[];
    xpEarned?: number;
    answeredToday?: number;
  },
): PracticeSessionDto {
  const accuracy = s.answeredCount > 0 ? round1((s.correctCount / s.answeredCount) * 100) : 0;
  return {
    id: s.id,
    mode: s.mode,
    status: s.status,
    titleEn: s.titleEn,
    titleHi: s.titleHi,
    examId: s.examId,
    subjectId: s.subjectId,
    chapterId: s.chapterId,
    topicId: s.topicId,
    subtopicId: s.subtopicId,
    difficulty: s.difficulty,
    timeLimitSec: s.timeLimitSec,
    totalQuestions: s.totalQuestions,
    answeredCount: s.answeredCount,
    correctCount: s.correctCount,
    wrongCount: s.wrongCount,
    skippedCount: s.skippedCount,
    score: round2(s.score),
    maxScore: round2(s.maxScore),
    accuracy,
    startedAt: new Date(s.startedAt).toISOString(),
    completedAt: s.completedAt ? new Date(s.completedAt).toISOString() : null,
    ...(extras?.xpEarned !== undefined ? { xpEarned: extras.xpEarned } : {}),
    ...(extras?.answeredToday !== undefined ? { answeredToday: extras.answeredToday } : {}),
    ...(extras?.questions ? { questions: extras.questions } : {}),
    ...(extras?.answers ? { answers: extras.answers } : {}),
  };
}

@Injectable()
export class PracticeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly xp: XpService,
    private readonly audit: AuditService,
    private readonly intelligence: IntelligenceService,
    @Optional() private readonly missions?: MissionsService,
  ) {}

  private async getMultiSelectPolicy(): Promise<MultiSelectPolicy> {
    try {
      const cfg = await this.config.get('results.policy');
      return cfg?.multiSelectScoring ?? 'ALL_OR_NOTHING';
    } catch {
      return 'ALL_OR_NOTHING';
    }
  }

  /**
   * Explore hierarchy: exams, ExamSubject-ordered subjects, chapters, topics,
   * user mastery & accuracy, weak topics, due revisions, bookmarks, recent sessions, and PYQ years.
   */
  async browse(userId: string, examIdParam?: string): Promise<PracticeBrowseDto> {
    const now = new Date();
    const [examsRaw, userExams] = await Promise.all([
      this.prisma.exam.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
        select: { id: true, slug: true, nameEn: true, nameHi: true, category: true, icon: true, color: true },
      }),
      this.prisma.userExam?.findMany?.({
        where: { userId },
        select: { examId: true },
      }) ?? Promise.resolve([]),
    ]);

    const exams: ExamDto[] = examsRaw;
    const examIdSet = new Set(exams.map((e) => e.id));
    let selectedExamId: string | null = null;
    if (examIdParam && examIdParam !== 'ALL') {
      selectedExamId = examIdParam;
    } else if (examIdParam !== 'ALL') {
      selectedExamId = userExams.find((ue) => examIdSet.has(ue.examId))?.examId ?? exams[0]?.id ?? null;
    }

    const questionScope: Prisma.QuestionWhereInput = {
      ...PUBLISHED_QUESTION_WHERE,
      ...examScopeWhere(selectedExamId),
    };

    const [
      questionGroups,
      examSubjects,
      masteries,
      dueRevisions,
      bookmarkCount,
      recentSessionsRows,
      pyqYearsRows,
    ] = await Promise.all([
      this.prisma.question.groupBy({
        by: ['subjectId', 'chapterId', 'topicId'],
        where: questionScope,
        _count: { _all: true },
      }),
      selectedExamId
        ? (this.prisma.examSubject?.findMany?.({
            where: { examId: selectedExamId, active: true },
            orderBy: { sortOrder: 'asc' },
            include: { subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } } },
          }) ?? Promise.resolve([]))
        : Promise.resolve([]),
      this.prisma.userTopicMastery?.findMany?.({
        where: { userId },
      }) ?? Promise.resolve([]),
      this.prisma.userTopicMastery?.count?.({
        where: { userId, nextReviewDueAt: { lte: now } },
      }) ?? Promise.resolve(0),
      this.prisma.userQuestionBookmark?.count?.({
        where: { userId, question: PUBLISHED_QUESTION_WHERE },
      }) ?? Promise.resolve(0),
      this.prisma.practiceSession?.findMany?.({
        where: { userId },
        orderBy: { startedAt: 'desc' },
        take: 5,
      }) ?? Promise.resolve([]),
      this.prisma.questionSource?.findMany?.({
        distinct: ['examYear'],
        where: { examYear: { not: null }, question: questionScope },
        select: { examYear: true },
        orderBy: { examYear: 'desc' },
        take: 50,
      }) ?? Promise.resolve([]),
    ]);

    const subjectIdSet = new Set<string>();
    for (const es of examSubjects) subjectIdSet.add(es.subjectId);
    for (const g of questionGroups) subjectIdSet.add(g.subjectId);
    const subjectIds = [...subjectIdSet];

    const [subjectsMeta, chaptersMeta, topicsMeta] = subjectIds.length
      ? await Promise.all([
          this.prisma.subject.findMany({
            where: { id: { in: subjectIds } },
            select: { id: true, slug: true, nameEn: true, nameHi: true },
            orderBy: { nameEn: 'asc' },
          }),
          this.prisma.chapter?.findMany?.({
            where: { subjectId: { in: subjectIds } },
            select: { id: true, subjectId: true, slug: true, nameEn: true, nameHi: true, sortOrder: true },
            orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
          }) ?? Promise.resolve([]),
          this.prisma.topic.findMany({
            where: { subjectId: { in: subjectIds } },
            select: { id: true, subjectId: true, chapterId: true, slug: true, nameEn: true, nameHi: true, sortOrder: true },
            orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
          }),
        ])
      : [[], [], []];

    const subjectById = new Map(subjectsMeta.map((s) => [s.id, s]));
    const examSubjectMetaById = new Map(examSubjects.map((es, idx) => [es.subjectId, { ...es, order: idx }]));
    const topicById = new Map(topicsMeta.map((t) => [t.id, t]));
    const chapterById = new Map(chaptersMeta.map((c) => [c.id, c]));

    // Index question counts at subject, chapter, and topic levels
    const subjectQCount = new Map<string, number>();
    const chapterQCount = new Map<string, number>();
    const topicQCount = new Map<string, number>();
    const unchapteredTopicCounts = new Map<string, Map<string, number>>(); // subjectId -> topicId -> count
    const directSubjectOnlyCounts = new Map<string, number>();

    for (const g of questionGroups) {
      const cnt = g._count._all;
      subjectQCount.set(g.subjectId, (subjectQCount.get(g.subjectId) ?? 0) + cnt);
      const resolvedChapterId = g.chapterId ?? (g.topicId ? topicById.get(g.topicId)?.chapterId ?? null : null);
      if (resolvedChapterId) {
        chapterQCount.set(resolvedChapterId, (chapterQCount.get(resolvedChapterId) ?? 0) + cnt);
      } else if (g.topicId) {
        const subMap = unchapteredTopicCounts.get(g.subjectId) ?? new Map<string, number>();
        subMap.set(g.topicId, (subMap.get(g.topicId) ?? 0) + cnt);
        unchapteredTopicCounts.set(g.subjectId, subMap);
      } else {
        directSubjectOnlyCounts.set(g.subjectId, (directSubjectOnlyCounts.get(g.subjectId) ?? 0) + cnt);
      }
      if (g.topicId) {
        topicQCount.set(g.topicId, (topicQCount.get(g.topicId) ?? 0) + cnt);
      }
    }

    // Aggregate user mastery, preferring exam-matched rows
    const masteryFiltered = selectedExamId
      ? [...masteries].sort((a, b) => {
          const aMatch = a.examId === selectedExamId ? 0 : a.examId == null ? 1 : 2;
          const bMatch = b.examId === selectedExamId ? 0 : b.examId == null ? 1 : 2;
          return aMatch - bMatch;
        })
      : masteries;

    const topicMasteryAgg = new Map<string, { attempted: number; correct: number; scoreSum: number; count: number; level: MasteryLevel }>();
    const chapterMasteryAgg = new Map<string, { attempted: number; correct: number; scoreSum: number; count: number }>();
    const subjectMasteryAgg = new Map<string, { attempted: number; correct: number; scoreSum: number; count: number }>();

    for (const m of masteryFiltered) {
      const sAgg = subjectMasteryAgg.get(m.subjectId) ?? { attempted: 0, correct: 0, scoreSum: 0, count: 0 };
      sAgg.attempted += m.attemptedCount;
      sAgg.correct += m.correctCount;
      sAgg.scoreSum += m.masteryScore;
      sAgg.count += 1;
      subjectMasteryAgg.set(m.subjectId, sAgg);

      const resolvedChapterId = m.chapterId ?? (m.topicId ? topicById.get(m.topicId)?.chapterId ?? null : null);
      if (resolvedChapterId) {
        const cAgg = chapterMasteryAgg.get(resolvedChapterId) ?? { attempted: 0, correct: 0, scoreSum: 0, count: 0 };
        cAgg.attempted += m.attemptedCount;
        cAgg.correct += m.correctCount;
        cAgg.scoreSum += m.masteryScore;
        cAgg.count += 1;
        chapterMasteryAgg.set(resolvedChapterId, cAgg);
      }

      if (m.topicId) {
        const tAgg = topicMasteryAgg.get(m.topicId) ?? {
          attempted: 0,
          correct: 0,
          scoreSum: 0,
          count: 0,
          level: m.masteryLevel,
        };
        tAgg.attempted += m.attemptedCount;
        tAgg.correct += m.correctCount;
        tAgg.scoreSum += m.masteryScore;
        tAgg.count += 1;
        topicMasteryAgg.set(m.topicId, tAgg);
      }
    }

    const buildTopicDto = (t: (typeof topicsMeta)[number]): PracticeBrowseTopicDto => {
      const qCount = topicQCount.get(t.id) ?? 0;
      const agg = topicMasteryAgg.get(t.id);
      const attemptedCount = agg?.attempted ?? 0;
      const accuracy = attemptedCount > 0 ? round1((agg!.correct / attemptedCount) * 100) : 0;
      const masteryScore = agg && agg.count > 0 ? round1(agg.scoreSum / agg.count) : 0;
      const masteryLevel = agg?.count === 1 ? agg.level : masteryLevelFromStats(attemptedCount, masteryScore, accuracy);
      return {
        id: t.id,
        slug: t.slug,
        nameEn: t.nameEn,
        nameHi: t.nameHi,
        questionCount: qCount,
        attemptedCount,
        accuracy,
        masteryScore,
        masteryLevel,
      };
    };

    // Order subjects: ExamSubject sortOrder first, then remaining subjects alphabetically
    const orderedSubjectIds = [...subjectIds].sort((a, b) => {
      const oa = examSubjectMetaById.get(a)?.order;
      const ob = examSubjectMetaById.get(b)?.order;
      if (oa !== undefined && ob !== undefined) return oa - ob;
      if (oa !== undefined) return -1;
      if (ob !== undefined) return 1;
      return (subjectById.get(a)?.nameEn ?? '').localeCompare(subjectById.get(b)?.nameEn ?? '');
    });

    const subjects: PracticeBrowseSubjectDto[] = [];
    for (const sId of orderedSubjectIds) {
      const subj = subjectById.get(sId) ?? examSubjectMetaById.get(sId)?.subject;
      if (!subj) continue;
      const esMeta = examSubjectMetaById.get(sId);

      const subjChapters = chaptersMeta.filter((c) => c.subjectId === sId);
      const chapterDtos: PracticeBrowseChapterDto[] = subjChapters.map((c) => {
        const chTopics = topicsMeta
          .filter((t) => t.chapterId === c.id)
          .map(buildTopicDto)
          .filter((t) => t.questionCount > 0 || t.attemptedCount > 0);
        const qCount = chapterQCount.get(c.id) ?? chTopics.reduce((sum, t) => sum + t.questionCount, 0);
        const cAgg = chapterMasteryAgg.get(c.id);
        const attemptedCount = cAgg?.attempted ?? chTopics.reduce((sum, t) => sum + t.attemptedCount, 0);
        const accuracy =
          cAgg && cAgg.attempted > 0
            ? round1((cAgg.correct / cAgg.attempted) * 100)
            : 0;
        const masteryScore =
          cAgg && cAgg.count > 0
            ? round1(cAgg.scoreSum / cAgg.count)
            : 0;
        return {
          id: c.id,
          slug: c.slug,
          nameEn: c.nameEn,
          nameHi: c.nameHi,
          questionCount: qCount,
          attemptedCount,
          accuracy,
          masteryScore,
          masteryLevel: masteryLevelFromStats(attemptedCount, masteryScore, accuracy),
          topics: chTopics,
        };
      });

      // Include legacy topics without chapterId if they have questions or mastery
      const orphanTopics = topicsMeta
        .filter((t) => t.subjectId === sId && !t.chapterId)
        .map(buildTopicDto)
        .filter((t) => t.questionCount > 0 || t.attemptedCount > 0);
      if (orphanTopics.length > 0) {
        const orphanQCount = orphanTopics.reduce((sum, t) => sum + t.questionCount, 0);
        const orphanAttempted = orphanTopics.reduce((sum, t) => sum + t.attemptedCount, 0);
        chapterDtos.push({
          id: `general:${sId}`,
          slug: 'general',
          nameEn: 'General Topics',
          nameHi: 'सामान्य विषय',
          questionCount: orphanQCount,
          attemptedCount: orphanAttempted,
          accuracy: 0,
          masteryScore: 0,
          masteryLevel: orphanAttempted > 0 ? 'LEARNING' : 'NOT_STARTED',
          topics: orphanTopics,
        });
      }

      const visibleChapters = chapterDtos.filter(
        (c) => c.questionCount > 0 || c.attemptedCount > 0 || c.topics.length > 0,
      );
      const qCount = subjectQCount.get(sId) ?? 0;
      const sAgg = subjectMasteryAgg.get(sId);
      const attemptedCount = sAgg?.attempted ?? 0;
      const accuracy = sAgg && sAgg.attempted > 0 ? round1((sAgg.correct / sAgg.attempted) * 100) : 0;
      const masteryScore = sAgg && sAgg.count > 0 ? round1(sAgg.scoreSum / sAgg.count) : 0;

      subjects.push({
        id: subj.id,
        slug: subj.slug,
        nameEn: subj.nameEn,
        nameHi: subj.nameHi,
        ...(esMeta?.displayNameEn ? { displayNameEn: esMeta.displayNameEn } : {}),
        ...(esMeta?.displayNameHi ? { displayNameHi: esMeta.displayNameHi } : {}),
        questionCount: qCount,
        attemptedCount,
        accuracy,
        masteryScore,
        masteryLevel: masteryLevelFromStats(attemptedCount, masteryScore, accuracy),
        chapters: visibleChapters,
      });
    }

    // Weak topics from UserTopicMastery
    const weakTopics: PracticeWeakTopicDto[] = [];
    const seenWeakKey = new Set<string>();
    const sortedWeak = [...masteryFiltered]
      .filter((m) => m.attemptedCount >= 1 && (m.accuracy < 75 || m.masteryLevel === 'NEEDS_REVISION' || m.masteryScore < 65))
      .sort((a, b) => a.masteryScore - b.masteryScore || a.accuracy - b.accuracy || b.attemptedCount - a.attemptedCount);

    for (const m of sortedWeak) {
      const key = `${m.subjectId}:${m.chapterId ?? ''}:${m.topicId ?? ''}`;
      if (seenWeakKey.has(key)) continue;
      seenWeakKey.add(key);

      const subj = subjectById.get(m.subjectId);
      const tp = m.topicId ? topicById.get(m.topicId) : undefined;
      const ch = m.chapterId ? chapterById.get(m.chapterId) : undefined;
      const titleEn = tp?.nameEn ?? ch?.nameEn ?? subj?.nameEn ?? 'Topic';
      const titleHi = tp?.nameHi ?? ch?.nameHi ?? subj?.nameHi ?? null;
      const qCount = m.topicId
        ? topicQCount.get(m.topicId) ?? 0
        : m.chapterId
          ? chapterQCount.get(m.chapterId) ?? 0
          : subjectQCount.get(m.subjectId) ?? 0;

      weakTopics.push({
        subjectId: m.subjectId,
        subjectNameEn: subj?.nameEn ?? '',
        chapterId: m.chapterId,
        topicId: m.topicId,
        titleEn,
        titleHi,
        accuracy: round1(m.accuracy),
        masteryScore: round1(m.masteryScore),
        masteryLevel: m.masteryLevel,
        attemptedCount: m.attemptedCount,
        questionCount: qCount,
      });
      if (weakTopics.length >= 6) break;
    }

    const pyqYears = pyqYearsRows
      .map((r) => r.examYear)
      .filter((y): y is number => typeof y === 'number' && Number.isFinite(y));

    return {
      exams,
      selectedExamId,
      subjects,
      weakTopics,
      dueRevisions,
      bookmarkCount,
      recentSessions: recentSessionsRows.map((s) => mapSessionRow(s)),
      pyqYears,
    };
  }

  /**
   * Personalized daily feed: today's recommended questions, in-progress session,
   * weak topic drill suggestion, due spaced-repetition count, and daily goal progress.
   */
  async forYou(userId: string, examIdParam?: string) {
    const now = new Date();
    const progCfg = await Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null);

    const [
      user,
      userExams,
      answeredToday,
      resumeRow,
      dueMasteries,
      weakMasteries,
      recentMistakesCount,
    ] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, dailyGoalQuestions: true, streakDays: true, language: true },
      }),
      this.prisma.userExam?.findMany?.({
        where: { userId },
        select: { examId: true },
      }) ?? Promise.resolve([]),
      countAnsweredToday(this.prisma, userId, progCfg?.dailyGoalSources, now),
      this.prisma.practiceSession?.findFirst?.({
        where: { userId, status: 'IN_PROGRESS' },
        orderBy: { startedAt: 'desc' },
      }) ?? Promise.resolve(null),
      this.prisma.userTopicMastery?.findMany?.({
        where: { userId, nextReviewDueAt: { lte: now } },
        orderBy: { nextReviewDueAt: 'asc' },
        take: 10,
        include: {
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          chapter: { select: { id: true, nameEn: true, nameHi: true } },
          topic: { select: { id: true, nameEn: true, nameHi: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.userTopicMastery?.findMany?.({
        where: {
          userId,
          attemptedCount: { gte: 1 },
          OR: [{ accuracy: { lt: 75 } }, { masteryLevel: 'NEEDS_REVISION' }, { masteryScore: { lt: 65 } }],
        },
        orderBy: [{ masteryScore: 'asc' }, { attemptedCount: 'desc' }],
        take: 5,
        include: {
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          chapter: { select: { id: true, nameEn: true, nameHi: true } },
          topic: { select: { id: true, nameEn: true, nameHi: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.practiceAnswer?.count?.({
        where: { userId, isCorrect: false },
      }) ?? Promise.resolve(0),
    ]);

    const targetExamId = examIdParam || userExams[0]?.examId || null;
    const dailyGoalQuestions = user.dailyGoalQuestions ?? 25;

    const topWeak = weakMasteries[0] ?? null;
    const weakTopicDrill = topWeak
      ? {
          examId: topWeak.examId ?? targetExamId,
          subjectId: topWeak.subjectId,
          subjectNameEn: topWeak.subject.nameEn,
          chapterId: topWeak.chapterId,
          topicId: topWeak.topicId,
          titleEn: topWeak.topic?.nameEn ?? topWeak.chapter?.nameEn ?? topWeak.subject.nameEn,
          titleHi: topWeak.topic?.nameHi ?? topWeak.chapter?.nameHi ?? topWeak.subject.nameHi,
          accuracy: round1(topWeak.accuracy),
          masteryScore: round1(topWeak.masteryScore),
          masteryLevel: topWeak.masteryLevel,
          recommendedMode: (recentMistakesCount >= 5 ? 'MISTAKE' : 'ADAPTIVE') as PracticeMode,
          recommendedCount: 10,
        }
      : null;

    const focusTopicIds = [
      ...new Set(
        [...dueMasteries, ...weakMasteries]
          .map((m) => m.topicId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const recWhereClauses: Prisma.QuestionWhereInput[] = [
      PUBLISHED_QUESTION_WHERE,
      examScopeWhere(targetExamId),
    ];
    if (focusTopicIds.length > 0) {
      recWhereClauses.push({ topicId: { in: focusTopicIds } });
    }
    if (user.language === 'HI') {
      // Soft preference handled via ordering/priority, never drop English-only if bank is small
    }

    let candidateQuestions = await this.prisma.question.findMany({
      where: {
        AND: [
          ...recWhereClauses,
          { NOT: { practiceAnswers: { some: { userId, isCorrect: true } } } },
        ],
      },
      include: PRACTICE_QUESTION_INCLUDE,
      orderBy: [{ attemptCount: 'asc' }, { createdAt: 'desc' }],
      take: 10,
    });

    if (candidateQuestions.length < 5) {
      const existingIds = candidateQuestions.map((q) => q.id);
      const extra = await this.prisma.question.findMany({
        where: {
          AND: [
            PUBLISHED_QUESTION_WHERE,
            examScopeWhere(targetExamId),
            ...(existingIds.length ? [{ id: { notIn: existingIds } }] : []),
          ],
        },
        include: PRACTICE_QUESTION_INCLUDE,
        orderBy: [{ attemptCount: 'desc' }, { createdAt: 'desc' }],
        take: 10 - candidateQuestions.length,
      });
      candidateQuestions = [...candidateQuestions, ...extra];
    }

    const qIds = candidateQuestions.map((q) => q.id);
    const bookmarks = qIds.length
      ? await (this.prisma.userQuestionBookmark?.findMany?.({
          where: { userId, questionId: { in: qIds } },
          select: { questionId: true },
        }) ?? Promise.resolve([]))
      : [];
    const bookmarkSet = new Set(bookmarks.map((b) => b.questionId));

    const dueRevisionCount = await (this.prisma.userTopicMastery?.count?.({
      where: { userId, nextReviewDueAt: { lte: now } },
    }) ?? Promise.resolve(dueMasteries.length));

    return {
      dailyGoal: {
        dailyGoalQuestions,
        answeredToday,
        remainingToday: Math.max(0, dailyGoalQuestions - answeredToday),
        goalCompletedToday: answeredToday >= dailyGoalQuestions,
        progressPercent: Math.min(100, round1((answeredToday / Math.max(1, dailyGoalQuestions)) * 100)),
        streakDays: user.streakDays,
      },
      resumeSession: resumeRow ? mapSessionRow(resumeRow) : null,
      dueRevisions: {
        count: dueRevisionCount,
        topics: dueMasteries.slice(0, 5).map((m) => ({
          subjectId: m.subjectId,
          chapterId: m.chapterId,
          topicId: m.topicId,
          titleEn: m.topic?.nameEn ?? m.chapter?.nameEn ?? m.subject.nameEn,
          titleHi: m.topic?.nameHi ?? m.chapter?.nameHi ?? m.subject.nameHi,
          masteryScore: round1(m.masteryScore),
          nextReviewDueAt: m.nextReviewDueAt ? new Date(m.nextReviewDueAt).toISOString() : null,
          daysOverdue: m.nextReviewDueAt
            ? Math.max(0, Math.floor((now.getTime() - new Date(m.nextReviewDueAt).getTime()) / 86_400_000))
            : 0,
        })),
      },
      weakTopicDrill,
      recentMistakesCount,
      recommendedQuestions: candidateQuestions.map((q) =>
        mapQuestionToPracticeDto(q, { hideKeys: true, bookmarked: bookmarkSet.has(q.id) }),
      ),
    };
  }

  /**
   * Paginated Question Explorer with Postgres GIN FTS + faceted taxonomy/PYQ/status filters.
   */
  async exploreQuestions(
    userId: string,
    query: {
      examId?: string;
      subjectId?: string;
      chapterId?: string;
      topicId?: string;
      subtopicId?: string;
      difficulty?: Difficulty;
      examYear?: number;
      paperName?: string;
      statusFilter?: ExplorerStatusFilter;
      solutionAvailable?: boolean;
      bilingualOnly?: boolean;
      hasShortcut?: boolean;
      q?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const paging = parsePaging(query.page, query.pageSize, { defaultSize: 20, maxSize: 50 });
    const clauses: Prisma.QuestionWhereInput[] = [PUBLISHED_QUESTION_WHERE];

    if (query.examId) clauses.push(examScopeWhere(query.examId));
    if (query.subjectId) clauses.push({ subjectId: query.subjectId });
    if (query.chapterId) clauses.push({ chapterId: query.chapterId });
    if (query.topicId) clauses.push({ topicId: query.topicId });
    if (query.subtopicId) clauses.push({ subtopicId: query.subtopicId });
    if (query.difficulty && ['EASY', 'MEDIUM', 'HARD'].includes(query.difficulty)) {
      clauses.push({ difficulty: query.difficulty });
    }
    if (query.examYear || query.paperName) {
      clauses.push({
        sources: {
          some: {
            ...(query.examYear ? { examYear: query.examYear } : {}),
            ...(query.paperName ? { paperName: { contains: query.paperName.trim(), mode: 'insensitive' } } : {}),
          },
        },
      });
    }
    if (query.bilingualOnly) {
      clauses.push({ textHi: { not: null } });
    }
    if (query.solutionAvailable) {
      clauses.push({
        OR: [
          { solutionEn: { not: null } },
          { solutionDetails: { not: Prisma.AnyNull } },
        ],
      });
    }
    if (query.hasShortcut) {
      clauses.push({
        solutionDetails: { path: ['shortcutMethod'], not: Prisma.AnyNull },
      });
    }

    const status = query.statusFilter ?? 'ALL';
    if (status === 'BOOKMARKED') {
      clauses.push({ bookmarks: { some: { userId } } });
    } else if (status === 'CORRECT') {
      clauses.push({ practiceAnswers: { some: { userId, isCorrect: true } } });
    } else if (status === 'INCORRECT') {
      clauses.push({ practiceAnswers: { some: { userId, isCorrect: false } } });
    } else if (status === 'ATTEMPTED') {
      clauses.push({ practiceAnswers: { some: { userId, skipped: false } } });
    } else if (status === 'UNATTEMPTED') {
      clauses.push({ practiceAnswers: { none: { userId, skipped: false } } });
    }

    const searchQ = query.q?.trim();
    if (searchQ) {
      let usedFts = false;
      if (typeof this.prisma.$queryRaw === 'function') {
        try {
          const likePattern = `%${searchQ}%`;
          const ftsRows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
            SELECT q.id
            FROM "Question" q
            WHERE q.status = 'APPROVED'
              AND q."publishEligible" = true
              ${query.subjectId ? Prisma.sql`AND q."subjectId" = ${query.subjectId}` : Prisma.empty}
              ${query.chapterId ? Prisma.sql`AND q."chapterId" = ${query.chapterId}` : Prisma.empty}
              ${query.topicId ? Prisma.sql`AND q."topicId" = ${query.topicId}` : Prisma.empty}
              AND (
                to_tsvector('english', q."textEn") @@ websearch_to_tsquery('english', ${searchQ})
                OR q."refId" ILIKE ${likePattern}
              )
            LIMIT 500
          `);
          if (Array.isArray(ftsRows)) {
            clauses.push({ id: { in: ftsRows.map((r) => r.id) } });
            usedFts = true;
          }
        } catch {
          usedFts = false;
        }
      }
      if (!usedFts) {
        clauses.push({
          OR: [
            { textEn: { contains: searchQ, mode: 'insensitive' } },
            { textHi: { contains: searchQ, mode: 'insensitive' } },
            { refId: { contains: searchQ, mode: 'insensitive' } },
          ],
        });
      }
    }

    const where: Prisma.QuestionWhereInput = { AND: clauses };
    const [rows, total] = await Promise.all([
      this.prisma.question.findMany({
        where,
        include: PRACTICE_QUESTION_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
      this.prisma.question.count({ where }),
    ]);

    const ids = rows.map((r) => r.id);
    const [bookmarks, answers, lockedQuestionIds] = ids.length
      ? await Promise.all([
          this.prisma.userQuestionBookmark?.findMany?.({
            where: { userId, questionId: { in: ids } },
            select: { questionId: true },
          }) ?? Promise.resolve([]),
          this.prisma.practiceAnswer?.findMany?.({
            where: {
              userId,
              questionId: { in: ids },
              skipped: false,
              session: { OR: [{ mode: { not: 'EXAM' } }, { status: 'COMPLETED' }] },
            },
            select: { questionId: true, selectedLabels: true, numericValue: true, isCorrect: true, skipped: true, hintsUsed: true, mistakeCategory: true },
            orderBy: { answeredAt: 'desc' },
          }) ?? Promise.resolve([]),
          getActiveExamAndAttemptQuestionIds(this.prisma, userId),
        ])
      : [[], [], new Set<string>()];

    const bookmarkSet = new Set(bookmarks.map((b) => b.questionId));
    const answerByQ = new Map<string, (typeof answers)[number]>();
    for (const a of answers) {
      if (!answerByQ.has(a.questionId)) answerByQ.set(a.questionId, a);
    }

    const items = rows.map((q) => {
      const ans = answerByQ.get(q.id) ?? null;
      const isLocked = lockedQuestionIds.has(q.id);
      const details = parseSolutionDetails(q.solutionDetails);
      const dto = mapQuestionToPracticeDto(q, {
        hideKeys: !ans || isLocked,
        bookmarked: bookmarkSet.has(q.id),
        answer: ans,
      });
      return {
        ...dto,
        hasSolution: Boolean(q.solutionEn || details),
        hasShortcut: Boolean(details?.shortcutMethod),
        isBilingual: Boolean(q.textHi),
      };
    });

    return {
      items,
      total,
      page: paging.page,
      pageSize: paging.pageSize,
      hasMore: paging.skip + items.length < total,
    };
  }

  /**
   * My Question Library (`bookmarked | incorrect | skipped | difficult | notes | history`).
   */
  async library(
    userId: string,
    query: {
      tab?: string;
      examId?: string;
      subjectId?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const tab = (['bookmarked', 'incorrect', 'skipped', 'difficult', 'notes', 'history'].includes(query.tab ?? '')
      ? query.tab
      : 'bookmarked') as LibraryTab;
    const paging = parsePaging(query.page, query.pageSize, { defaultSize: 20, maxSize: 50 });

    if (tab === 'history') {
      const where: Prisma.PracticeSessionWhereInput = {
        userId,
        ...(query.examId ? { examId: query.examId } : {}),
        ...(query.subjectId ? { subjectId: query.subjectId } : {}),
      };
      const [sessions, total] = await Promise.all([
        this.prisma.practiceSession.findMany({
          where,
          orderBy: { startedAt: 'desc' },
          skip: paging.skip,
          take: paging.take,
        }),
        this.prisma.practiceSession.count({ where }),
      ]);
      return {
        tab,
        items: sessions.map((s) => mapSessionRow(s)),
        total,
        page: paging.page,
        pageSize: paging.pageSize,
        hasMore: paging.skip + sessions.length < total,
      };
    }

    const questionFilter: Prisma.QuestionWhereInput = {
      AND: [
        PUBLISHED_QUESTION_WHERE,
        ...(query.examId ? [examScopeWhere(query.examId)] : []),
        ...(query.subjectId ? [{ subjectId: query.subjectId }] : []),
      ],
    };

    if (tab === 'bookmarked' || tab === 'notes') {
      const where: Prisma.UserQuestionBookmarkWhereInput = {
        userId,
        question: questionFilter,
        ...(tab === 'notes' ? { AND: [{ note: { not: null } }, { note: { not: '' } }] } : {}),
      };
      const [rows, total] = await Promise.all([
        this.prisma.userQuestionBookmark.findMany({
          where,
          orderBy: { updatedAt: 'desc' },
          skip: paging.skip,
          take: paging.take,
          include: { question: { include: PRACTICE_QUESTION_INCLUDE } },
        }),
        this.prisma.userQuestionBookmark.count({ where }),
      ]);

      const qIds = rows.map((r) => r.questionId);
      const ansRows = qIds.length
        ? await (this.prisma.practiceAnswer?.findMany?.({
            where: { userId, questionId: { in: qIds }, skipped: false },
            orderBy: { answeredAt: 'desc' },
          }) ?? Promise.resolve([]))
        : [];
      const ansMap = new Map<string, (typeof ansRows)[number]>();
      for (const a of ansRows) if (!ansMap.has(a.questionId)) ansMap.set(a.questionId, a);

      const items = rows.map((r) => {
        const ans = ansMap.get(r.questionId) ?? null;
        return {
          ...mapQuestionToPracticeDto(r.question, {
            hideKeys: !ans,
            bookmarked: true,
            answer: ans,
          }),
          note: r.note,
          savedAt: new Date(r.updatedAt).toISOString(),
        };
      });

      return {
        tab,
        items,
        total,
        page: paging.page,
        pageSize: paging.pageSize,
        hasMore: paging.skip + items.length < total,
      };
    }

    const answerWhere: Prisma.PracticeAnswerWhereInput = {
      userId,
      question: questionFilter,
      session: { OR: [{ mode: { not: 'EXAM' } }, { status: 'COMPLETED' }] },
      ...(tab === 'incorrect'
        ? { isCorrect: false }
        : tab === 'skipped'
          ? { skipped: true }
          : {
              OR: [
                { isCorrect: false },
                { question: { difficulty: 'HARD' } },
                { question: { empiricalDifficulty: 'HARD' } },
              ],
            }),
    };

    const [answerRows, distinctIds, lockedQuestionIds] = await Promise.all([
      this.prisma.practiceAnswer.findMany({
        where: answerWhere,
        distinct: ['questionId'],
        orderBy: { answeredAt: 'desc' },
        skip: paging.skip,
        take: paging.take,
        include: { question: { include: PRACTICE_QUESTION_INCLUDE } },
      }),
      this.prisma.practiceAnswer.findMany({
        where: answerWhere,
        distinct: ['questionId'],
        select: { questionId: true },
        take: 5000,
      }),
      getActiveExamAndAttemptQuestionIds(this.prisma, userId),
    ]);

    const qIds = answerRows.map((r) => r.questionId);
    const bookmarks = qIds.length
      ? await (this.prisma.userQuestionBookmark?.findMany?.({
          where: { userId, questionId: { in: qIds } },
          select: { questionId: true, note: true },
        }) ?? Promise.resolve([]))
      : [];
    const bmMap = new Map(bookmarks.map((b) => [b.questionId, b.note]));

    const items = answerRows.map((a) => ({
      ...mapQuestionToPracticeDto(a.question, {
        hideKeys: lockedQuestionIds.has(a.questionId),
        bookmarked: bmMap.has(a.questionId),
        answer: a,
      }),
      note: bmMap.get(a.questionId) ?? null,
      answeredAt: new Date(a.answeredAt).toISOString(),
    }));

    return {
      tab,
      items,
      total: distinctIds.length,
      page: paging.page,
      pageSize: paging.pageSize,
      hasMore: paging.skip + items.length < distinctIds.length,
    };
  }

  async addBookmark(userId: string, questionId: string, note?: string | null) {
    const q = await this.prisma.question.findFirst({
      where: { id: questionId, ...PUBLISHED_QUESTION_WHERE },
      select: { id: true },
    });
    if (!q) throw new NotFoundException('Question not found');

    const cleanNote = note?.trim() || null;
    const bm = await this.prisma.userQuestionBookmark.upsert({
      where: { userId_questionId: { userId, questionId } },
      create: { userId, questionId, note: cleanNote },
      update: { ...(note !== undefined ? { note: cleanNote } : {}) },
    });
    return { ok: true, questionId, bookmarked: true, note: bm.note };
  }

  async removeBookmark(userId: string, questionId: string) {
    await this.prisma.userQuestionBookmark.deleteMany({
      where: { userId, questionId },
    });
    return { ok: true, questionId, bookmarked: false };
  }

  async reportQuestionError(
    userId: string,
    questionId: string,
    input: QuestionErrorReportCreateInput,
  ): Promise<QuestionErrorReportDto> {
    const q = await this.prisma.question.findFirst({
      where: { id: questionId, ...PUBLISHED_QUESTION_WHERE },
      select: { id: true },
    });
    if (!q) throw new NotFoundException('Question not found');

    const report = await this.prisma.questionErrorReport.create({
      data: {
        questionId,
        userId,
        reasonCode: input.reasonCode,
        description: input.description,
        status: 'OPEN',
      },
    });

    await this.audit.log(
      { type: 'USER', id: userId },
      {
        action: 'question.error_report',
        entityType: 'QuestionErrorReport',
        entityId: report.id,
        after: { questionId, reasonCode: input.reasonCode },
      },
    ).catch(() => undefined);

    return {
      id: report.id,
      questionId: report.questionId,
      userId: report.userId,
      reasonCode: report.reasonCode,
      description: report.description,
      status: report.status,
      resolutionNote: report.resolutionNote,
      resolvedById: report.resolvedById,
      resolvedAt: report.resolvedAt ? new Date(report.resolvedAt).toISOString() : null,
      createdAt: new Date(report.createdAt).toISOString(),
      updatedAt: new Date(report.updatedAt).toISOString(),
    };
  }

  /**
   * Starts a Practice Session across all 9 modes (`LEARN..CUSTOM`) using bounded 80k-safe queries.
   */
  async createSession(
    userId: string,
    input: PracticeSessionCreateInput & { questionIds?: string[] },
  ): Promise<PracticeSessionDto> {
    const count = Math.min(100, Math.max(1, input.count ?? 15));
    const selectedQuestions = await this.selectQuestionsForMode(userId, input, count);
    if (selectedQuestions.length === 0) {
      throw new NotFoundException('No eligible practice questions found matching your filters');
    }

    const totalQuestions = selectedQuestions.length;
    const maxScore = round2(selectedQuestions.reduce((sum, q) => sum + (q.marks ?? 1), 0));

    let timeLimitSec = input.timeLimitSec ?? null;
    if (timeLimitSec == null) {
      if (input.mode === 'EXAM') {
        timeLimitSec = Math.max(60, selectedQuestions.reduce((sum, q) => sum + (q.expectedTimeSec ?? 60), 0));
      } else if (input.mode === 'SPEED') {
        const expectedTotal = selectedQuestions.reduce((sum, q) => sum + (q.expectedTimeSec ?? 45), 0);
        timeLimitSec = Math.max(60, Math.round(expectedTotal * 0.85));
      }
    }

    const titleEn = input.titleEn ?? this.buildSessionTitle(input, selectedQuestions[0]);
    const configPayload = {
      hintsAllowed: input.mode !== 'EXAM',
      immediateFeedback: input.mode !== 'EXAM',
      examYear: input.examYear ?? null,
      bilingualOnly: input.bilingualOnly ?? false,
      hasShortcut: input.hasShortcut ?? false,
      onlyBookmarked: input.onlyBookmarked ?? false,
      language: input.language ?? null,
    };

    const session = await this.prisma.practiceSession.create({
      data: {
        userId,
        mode: input.mode,
        status: 'IN_PROGRESS',
        titleEn,
        titleHi: input.titleHi ?? null,
        examId: input.examId ?? null,
        subjectId: input.subjectId ?? null,
        chapterId: input.chapterId ?? null,
        topicId: input.topicId ?? null,
        subtopicId: input.subtopicId ?? null,
        difficulty: input.difficulty ?? null,
        questionIds: selectedQuestions.map((q) => q.id),
        timeLimitSec,
        config: configPayload as Prisma.InputJsonValue,
        totalQuestions,
        maxScore,
      },
    });

    const qIds = selectedQuestions.map((q) => q.id);
    const bookmarks = await (this.prisma.userQuestionBookmark?.findMany?.({
      where: { userId, questionId: { in: qIds } },
      select: { questionId: true },
    }) ?? Promise.resolve([]));
    const bookmarkSet = new Set(bookmarks.map((b) => b.questionId));

    return mapSessionRow(session, {
      questions: selectedQuestions.map((q) =>
        mapQuestionToPracticeDto(q, { hideKeys: true, bookmarked: bookmarkSet.has(q.id) }),
      ),
      answers: [],
    });
  }

  private buildSessionTitle(input: PracticeSessionCreateInput, firstQ: PracticeQuestionRecord): string {
    const scopeLabel =
      firstQ.topic?.nameEn ??
      firstQ.chapter?.nameEn ??
      firstQ.subject?.nameEn ??
      'Mixed Practice';
    switch (input.mode) {
      case 'LEARN':
        return `Learn · ${scopeLabel}`;
      case 'EXAM':
        return `Exam Simulation · ${scopeLabel}`;
      case 'SPEED':
        return `Speed Sprint · ${scopeLabel}`;
      case 'PYQ':
        return input.examYear ? `PYQ ${input.examYear} · ${scopeLabel}` : `PYQ Drill · ${scopeLabel}`;
      case 'ADAPTIVE':
        return `Adaptive Drill · ${scopeLabel}`;
      case 'MISTAKE':
        return 'Mistake Recovery Drill';
      case 'REVISION':
        return 'Spaced Revision Queue';
      case 'CUSTOM':
        return `Custom Set · ${scopeLabel}`;
      default:
        return `Practice · ${scopeLabel}`;
    }
  }

  private async selectQuestionsForMode(
    userId: string,
    input: PracticeSessionCreateInput & { questionIds?: string[] },
    count: number,
  ): Promise<PracticeQuestionRecord[]> {
    const baseClauses: Prisma.QuestionWhereInput[] = [PUBLISHED_QUESTION_WHERE];
    // Exam Hub explicit PYQs are already scoped by their source record, including source-only questions.
    if (input.examId && !(input.mode === 'PYQ' && input.questionIds?.length)) baseClauses.push(examScopeWhere(input.examId));
    if (input.subjectId) baseClauses.push({ subjectId: input.subjectId });
    if (input.chapterId) baseClauses.push({ chapterId: input.chapterId });
    if (input.topicId) baseClauses.push({ topicId: input.topicId });
    if (input.subtopicId) baseClauses.push({ subtopicId: input.subtopicId });
    if (input.passageId) baseClauses.push({ passageId: input.passageId });
    if (input.difficulty && input.mode !== 'ADAPTIVE') {
      baseClauses.push({ difficulty: input.difficulty });
    }
    if (input.bilingualOnly) {
      baseClauses.push({ textHi: { not: null } });
    }
    if (input.hasShortcut) {
      baseClauses.push({ solutionDetails: { path: ['shortcutMethod'], not: Prisma.AnyNull } });
    }
    if (input.onlyBookmarked) {
      baseClauses.push({ bookmarks: { some: { userId } } });
    }
    if (input.mode === 'PYQ' || input.examYear) {
      baseClauses.push({
        sources: {
          some: input.examYear ? { examYear: input.examYear } : { examYear: { not: null } },
        },
      });
    }

    if (input.questionIds?.length) {
      const explicitIds = [...new Set(input.questionIds.filter(Boolean))].slice(0, count);
      if (explicitIds.length === 0) return [];
      const rows = await this.prisma.question.findMany({
        where: { AND: [...baseClauses, { id: { in: explicitIds } }] },
        include: PRACTICE_QUESTION_INCLUDE,
        take: count,
      });
      const orderMap = new Map(explicitIds.map((id, idx) => [id, idx]));
      return [...rows]
        .sort((a, b) => (orderMap.get(a.id) ?? 9999) - (orderMap.get(b.id) ?? 9999))
        .slice(0, count);
    }

    // MISTAKE mode: draw previously wrong questions from NotebookEntry, PracticeAnswer,
    // released AttemptAnswer (strictly gated by answerKeyPolicy), and teammate-aware DuelAnswer.
    if (input.mode === 'MISTAKE') {
      const [notebookWrong, wrongPractice, wrongAttempt, wrongDuel] = await Promise.all([
        this.prisma.notebookEntry?.findMany?.({
          where: { userId, status: { in: ['UNRESOLVED', 'NEEDS_REVIEW'] } },
          orderBy: { lastWrongAt: 'desc' },
          take: count * 3,
          select: { questionId: true },
        }) ?? Promise.resolve([]),
        this.prisma.practiceAnswer?.findMany?.({
          where: { userId, isCorrect: false },
          orderBy: { answeredAt: 'desc' },
          take: count * 3,
          select: { questionId: true },
        }) ?? Promise.resolve([]),
        this.prisma.attemptAnswer?.findMany?.({
          where: {
            isCorrect: false,
            attempt: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
          },
          orderBy: { updatedAt: 'desc' },
          take: count * 3,
          select: {
            questionId: true,
            attempt: {
              select: {
                tournamentId: true,
                test: { select: { answerKeyPolicy: true } },
                tournament: { select: { status: true, endsAt: true } },
              },
            },
          },
        }) ?? Promise.resolve([]),
        this.prisma.duelAnswer?.findMany?.({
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
          take: count * 3,
          select: {
            side: true,
            userId: true,
            playerKey: true,
            questionIndex: true,
            questionId: true,
            duel: {
              select: {
                teamSize: true,
                playerAId: true,
                playerBId: true,
                questionSnapshots: true,
                paper: true,
              },
            },
          },
        }) ?? Promise.resolve([]),
      ]);

      const wrongIdSet = new Set<string>();
      for (const ne of notebookWrong) {
        if (ne.questionId) wrongIdSet.add(ne.questionId);
      }
      for (const pa of wrongPractice) {
        if (pa.questionId) wrongIdSet.add(pa.questionId);
      }
      for (const aa of wrongAttempt) {
        if (!aa.questionId || !aa.attempt?.test) continue;
        if (!isAttemptAnswerKeyReleased(aa.attempt, aa.attempt.test.answerKeyPolicy)) continue;
        wrongIdSet.add(aa.questionId);
      }
      for (const da of wrongDuel) {
        if (!da.duel || !isMyDuelAnswer(da, userId)) continue;
        const snaps = (Array.isArray(da.duel.questionSnapshots) && da.duel.questionSnapshots.length > 0
          ? da.duel.questionSnapshots
          : Array.isArray(da.duel.paper)
            ? da.duel.paper
            : []) as Array<{ id?: string }>;
        const qId = da.questionId ?? snaps[da.questionIndex]?.id ?? null;
        if (qId) wrongIdSet.add(qId);
      }

      const wrongIds = [...wrongIdSet];
      if (wrongIds.length === 0) return [];
      const rows = await this.prisma.question.findMany({
        where: { AND: [...baseClauses, { id: { in: wrongIds } }] },
        include: PRACTICE_QUESTION_INCLUDE,
        take: count,
      });
      return fisherYatesShuffle(rows).slice(0, count);
    }

    // REVISION mode: due spaced-repetition topics + bookmarked items
    if (input.mode === 'REVISION') {
      const now = new Date();
      const [dueTopics, bookmarks] = await Promise.all([
        this.prisma.userTopicMastery?.findMany?.({
          where: { userId, nextReviewDueAt: { lte: now } },
          orderBy: { nextReviewDueAt: 'asc' },
          take: 10,
          select: { subjectId: true, chapterId: true, topicId: true },
        }) ?? Promise.resolve([]),
        this.prisma.userQuestionBookmark?.findMany?.({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: count,
          select: { questionId: true },
        }) ?? Promise.resolve([]),
      ]);

      const revOr: Prisma.QuestionWhereInput[] = [];
      const bmIds = bookmarks.map((b) => b.questionId);
      if (bmIds.length > 0) revOr.push({ id: { in: bmIds } });
      for (const dt of dueTopics) {
        if (dt.topicId) revOr.push({ topicId: dt.topicId });
        else if (dt.chapterId) revOr.push({ chapterId: dt.chapterId });
        else revOr.push({ subjectId: dt.subjectId });
      }

      if (revOr.length > 0) {
        const rows = await this.prisma.question.findMany({
          where: { AND: [...baseClauses, { OR: revOr }] },
          include: PRACTICE_QUESTION_INCLUDE,
          take: Math.min(count * 2, 200),
        });
        if (rows.length > 0) {
          return fisherYatesShuffle(rows).slice(0, count);
        }
      }
      // Fallback to lowest-mastery practiced topics if nothing due/bookmarked
      const lowMasteries = await (this.prisma.userTopicMastery?.findMany?.({
        where: { userId },
        orderBy: { masteryScore: 'asc' },
        take: 5,
        select: { subjectId: true, topicId: true },
      }) ?? Promise.resolve([]));
      if (lowMasteries.length > 0) {
        const lowOr = lowMasteries.map((m) => (m.topicId ? { topicId: m.topicId } : { subjectId: m.subjectId }));
        const rows = await this.prisma.question.findMany({
          where: { AND: [...baseClauses, { OR: lowOr }] },
          include: PRACTICE_QUESTION_INCLUDE,
          take: Math.min(count * 2, 200),
        });
        if (rows.length > 0) return fisherYatesShuffle(rows).slice(0, count);
      }
    }

    // ADAPTIVE mode: select target difficulty progression matching user's mastery
    if (input.mode === 'ADAPTIVE') {
      const masteryRows = await (this.prisma.userTopicMastery?.findMany?.({
        where: {
          userId,
          ...(input.topicId
            ? { topicId: input.topicId }
            : input.chapterId
              ? { chapterId: input.chapterId }
              : input.subjectId
                ? { subjectId: input.subjectId }
                : {}),
        },
        take: 10,
      }) ?? Promise.resolve([]));

      const avgMastery =
        masteryRows.length > 0
          ? masteryRows.reduce((s, m) => s + m.masteryScore, 0) / masteryRows.length
          : 30;

      const targets: { diff: Difficulty; quota: number }[] =
        avgMastery >= 75
          ? [
              { diff: 'HARD', quota: Math.ceil(count * 0.65) },
              { diff: 'MEDIUM', quota: Math.max(1, count - Math.ceil(count * 0.65)) },
            ]
          : avgMastery >= 40
            ? [
                { diff: 'MEDIUM', quota: Math.ceil(count * 0.55) },
                { diff: 'HARD', quota: Math.ceil(count * 0.25) },
                { diff: 'EASY', quota: Math.max(1, count - Math.ceil(count * 0.55) - Math.ceil(count * 0.25)) },
              ]
            : [
                { diff: 'EASY', quota: Math.ceil(count * 0.65) },
                { diff: 'MEDIUM', quota: Math.max(1, count - Math.ceil(count * 0.65)) },
              ];

      const picked: PracticeQuestionRecord[] = [];
      const pickedIds = new Set<string>();
      for (const tier of targets) {
        if (picked.length >= count) break;
        const rows = await this.fetchBoundedCandidates(
          {
            AND: [
              ...baseClauses,
              { difficulty: tier.diff },
              ...(pickedIds.size ? [{ id: { notIn: [...pickedIds] } }] : []),
              ...(!input.includeSolved ? [{ NOT: { practiceAnswers: { some: { userId, isCorrect: true } } } }] : []),
            ],
          },
          tier.quota,
        );
        for (const r of rows) {
          if (!pickedIds.has(r.id)) {
            pickedIds.add(r.id);
            picked.push(r);
          }
        }
      }
      if (picked.length < count) {
        const extra = await this.fetchBoundedCandidates(
          {
            AND: [
              ...baseClauses,
              ...(pickedIds.size ? [{ id: { notIn: [...pickedIds] } }] : []),
            ],
          },
          count - picked.length,
        );
        for (const r of extra) {
          if (!pickedIds.has(r.id)) {
            pickedIds.add(r.id);
            picked.push(r);
          }
        }
      }
      return picked.slice(0, count);
    }

    // Standard bounded fetch (LEARN, PRACTICE, EXAM, SPEED, PYQ, CUSTOM)
    const unsolvedClause: Prisma.QuestionWhereInput[] = input.includeSolved
      ? []
      : [{ NOT: { practiceAnswers: { some: { userId, isCorrect: true } } } }];

    const primaryWhere: Prisma.QuestionWhereInput = { AND: [...baseClauses, ...unsolvedClause] };
    let selected = await this.fetchBoundedCandidates(primaryWhere, count);

    if (selected.length < count && !input.includeSolved) {
      const existingIds = selected.map((q) => q.id);
      const fallback = await this.fetchBoundedCandidates(
        {
          AND: [
            ...baseClauses,
            ...(existingIds.length ? [{ id: { notIn: existingIds } }] : []),
          ],
        },
        count - selected.length,
      );
      selected = [...selected, ...fallback];
    }

    return selected.slice(0, count);
  }

  /**
   * 80,000+ scale-safe bounded candidate sampling: uses count + capped offset (never loads full table).
   */
  private async fetchBoundedCandidates(
    where: Prisma.QuestionWhereInput,
    count: number,
  ): Promise<PracticeQuestionRecord[]> {
    const total = await this.prisma.question.count({ where });
    if (total === 0) return [];
    const take = Math.min(200, Math.max(count * 3, count));
    const maxSkip = Math.max(0, Math.min(total - take, 4000));
    const skip = maxSkip > 0 ? Math.floor(Math.random() * (maxSkip + 1)) : 0;

    const rows = await this.prisma.question.findMany({
      where,
      include: PRACTICE_QUESTION_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip,
      take,
    });
    return fisherYatesShuffle(rows).slice(0, count);
  }

  /**
   * Retrieves a PracticeSession + ordered questions.
   * Strips answer keys & solutions for unanswered items (and all items in EXAM mode until COMPLETED).
   */
  async getSession(sessionId: string, userId: string): Promise<PracticeSessionDto> {
    const session = await this.prisma.practiceSession.findUnique({
      where: { id: sessionId },
      include: { answers: true },
    });
    if (!session || session.userId !== userId) {
      throw new NotFoundException('Practice session not found');
    }

    const qIds = session.questionIds ?? [];
    const [questionsRaw, bookmarks] = qIds.length
      ? await Promise.all([
          this.prisma.question.findMany({
            where: { id: { in: qIds }, ...PUBLISHED_QUESTION_WHERE },
            include: PRACTICE_QUESTION_INCLUDE,
          }),
          this.prisma.userQuestionBookmark?.findMany?.({
            where: { userId, questionId: { in: qIds } },
            select: { questionId: true },
          }) ?? Promise.resolve([]),
        ])
      : [[], []];

    const qById = new Map(questionsRaw.map((q) => [q.id, q]));
    const ansByQ = new Map(session.answers.map((a) => [a.questionId, a]));
    const bookmarkSet = new Set(bookmarks.map((b) => b.questionId));
    const isCompleted = session.status === 'COMPLETED';
    const isExamInProgress = session.mode === 'EXAM' && !isCompleted;

    const questions: PracticeSessionQuestionDto[] = [];
    for (const qId of qIds) {
      const q = qById.get(qId);
      if (!q) continue;
      const ans = ansByQ.get(qId);
      const isAnswered = Boolean(ans && (ans.isCorrect !== null || ans.skipped || ans.selectedLabels.length > 0 || ans.numericValue != null));
      const hideKeys = isExamInProgress || (!isCompleted && !isAnswered);
      questions.push(
        mapQuestionToPracticeDto(q, {
          hideKeys,
          bookmarked: bookmarkSet.has(qId),
          answer: ans
            ? {
                selectedLabels: ans.selectedLabels,
                numericValue: ans.numericValue,
                isCorrect: ans.isCorrect,
                skipped: ans.skipped,
                hintsUsed: ans.hintsUsed,
                mistakeCategory: ans.mistakeCategory,
              }
            : null,
        }),
      );
    }

    const answers: PracticeSessionAnswerDto[] = session.answers
      .filter((a) => a.isCorrect !== null || a.skipped || a.selectedLabels.length > 0 || a.numericValue != null)
      .map((a) => ({
        questionId: a.questionId,
        selectedLabels: a.selectedLabels,
        numericValue: a.numericValue,
        isCorrect: isExamInProgress ? null : a.isCorrect,
        skipped: a.skipped,
        hintsUsed: a.hintsUsed,
        mistakeCategory: isExamInProgress ? null : a.mistakeCategory,
        timeSpentSec: a.timeSpentSec,
        answeredAt: new Date(a.answeredAt).toISOString(),
      }));

    let xpEarned: number | undefined;
    let answeredToday: number | undefined;
    if (isCompleted) {
      const progCfg = await Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null);
      const [xpAgg, unifiedAnsweredToday] = await Promise.all([
        this.prisma.xpEvent?.aggregate?.({
          where: { userId, refId: session.id, reason: { in: ['practice_session', 'practice_correct'] } },
          _sum: { amount: true },
        }) ?? Promise.resolve({ _sum: { amount: 0 } }),
        countAnsweredToday(this.prisma, userId, progCfg?.dailyGoalSources),
      ]);
      xpEarned = xpAgg._sum.amount ?? 0;
      answeredToday = unifiedAnsweredToday;
    }

    return mapSessionRow(session, { questions, answers, xpEarned, answeredToday });
  }

  /**
   * Returns progressive hints (levels 1..3) and tracks `hintsUsed`. Blocked in EXAM mode.
   */
  async getHint(sessionId: string, userId: string, body: { questionId: string; level?: number }) {
    const session = await this.prisma.practiceSession.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, mode: true, status: true, questionIds: true },
    });
    if (!session || session.userId !== userId) throw new NotFoundException('Practice session not found');
    if (session.status !== 'IN_PROGRESS') throw new ConflictException('Session is already completed');
    if (session.mode === 'EXAM') throw new ForbiddenException('Hints are disabled in Exam mode');
    if (!session.questionIds.includes(body.questionId)) {
      throw new BadRequestException('Question does not belong to this session');
    }

    const [question, existingAnswer] = await Promise.all([
      this.prisma.question.findFirst({
        where: { id: body.questionId, ...PUBLISHED_QUESTION_WHERE },
        select: {
          id: true,
          solutionDetails: true,
          solutionEn: true,
          topic: { select: { nameEn: true } },
          chapter: { select: { nameEn: true } },
        },
      }),
      this.prisma.practiceAnswer.findUnique({
        where: { sessionId_questionId: { sessionId, questionId: body.questionId } },
      }),
    ]);
    if (!question) throw new NotFoundException('Question not found');

    const prevHints = existingAnswer?.hintsUsed ?? 0;
    const requestedLevel = body.level ?? Math.min(3, prevHints + 1);
    const details = parseSolutionDetails(question.solutionDetails);
    const hints = details?.hints ?? [];

    const matchedHint =
      hints.find((h) => h.level === requestedLevel) ?? hints[requestedLevel - 1] ?? null;

    let hintText = matchedHint?.text ?? '';
    if (!hintText) {
      if (requestedLevel === 1) {
        hintText =
          details?.conceptAndFormula?.chapterTopicNote ??
          `Focus on the core concept in ${question.topic?.nameEn ?? question.chapter?.nameEn ?? 'this topic'}.`;
      } else if (requestedLevel === 2) {
        hintText =
          details?.conceptAndFormula?.keyFormulas?.length
            ? `Key formula(s): ${details.conceptAndFormula.keyFormulas.join('; ')}`
            : details?.conceptAndFormula?.summary ?? 'Break the problem into known variables and target quantity.';
      } else {
        hintText =
          details?.stepByStep?.[0]?.content ??
          'Set up the equation step by step and eliminate clearly inconsistent choices.';
      }
    }

    const hintsUsed = Math.max(prevHints, requestedLevel);
    await this.prisma.practiceAnswer.upsert({
      where: { sessionId_questionId: { sessionId, questionId: body.questionId } },
      create: {
        sessionId,
        userId,
        questionId: body.questionId,
        selectedLabels: [],
        numericValue: null,
        isCorrect: null,
        skipped: false,
        hintsUsed,
        timeSpentSec: 0,
      },
      update: { hintsUsed },
    });

    return {
      sessionId,
      questionId: body.questionId,
      level: requestedLevel,
      hintText,
      blocks: matchedHint?.blocks ?? null,
      hintsUsed,
      totalHintsAvailable: Math.max(hints.length, 3),
    };
  }

  /**
   * Grades an answer server-authoritatively, classifies mistakes, updates SM-2 mastery and
   * question empirical statistics, and returns rich feedback + next question recommendation.
   */
  async submitAnswer(
    sessionId: string,
    userId: string,
    input: PracticeAnswerSubmitInput,
  ): Promise<
    PracticeAnswerResultDto & {
      whySelectedIncorrect?: string | null;
      shortcutMethod?: unknown;
      solvingTimeComparison?: {
        timeSpentSec: number;
        expectedTimeSec: number | null;
        avgTimeSec: number | null;
        pace: 'FAST' | 'ON_PACE' | 'SLOW';
      };
      nextRecommendedQuestion?: {
        relationType: string;
        reason: string;
        question: PracticeSessionQuestionDto;
      } | null;
    }
  > {
    const session = await this.prisma.practiceSession.findUnique({
      where: { id: sessionId },
      include: { answers: true },
    });
    if (!session || session.userId !== userId) throw new NotFoundException('Practice session not found');
    if (session.status !== 'IN_PROGRESS') throw new ConflictException('Session is already completed');
    if (!session.questionIds.includes(input.questionId)) {
      throw new BadRequestException('Question does not belong to this session');
    }

    const question = await this.prisma.question.findFirst({
      where: { id: input.questionId, ...PUBLISHED_QUESTION_WHERE },
      include: PRACTICE_QUESTION_INCLUDE,
    });
    if (!question) throw new NotFoundException('Question not found');

    const existing = session.answers.find((a) => a.questionId === input.questionId) ?? null;
    const alreadyGraded = Boolean(
      existing && (existing.isCorrect !== null || existing.skipped),
    );

    const isExamMode = session.mode === 'EXAM';
    const policy = await this.getMultiSelectPolicy();
    const details = parseSolutionDetails(question.solutionDetails);

    // Idempotent guard in non-EXAM modes if question was already graded in this session
    if (alreadyGraded && !isExamMode && existing) {
      if (input.bookmark !== undefined) {
        if (input.bookmark) await this.addBookmark(userId, input.questionId);
        else await this.removeBookmark(userId, input.questionId);
      }
      const gradedExisting = gradeQuestionAnswer(question, existing, policy);
      return {
        sessionId,
        questionId: input.questionId,
        selectedLabels: existing.selectedLabels,
        numericValue: existing.numericValue,
        isCorrect: existing.isCorrect,
        skipped: existing.skipped,
        hintsUsed: existing.hintsUsed,
        mistakeCategory: existing.mistakeCategory,
        correctLabels: gradedExisting.correctLabels,
        correctNumeric: gradedExisting.correctNumeric,
        answerSpec: gradedExisting.answerSpec,
        solutionEn: question.solutionEn,
        solutionHi: question.solutionHi,
        solutionImageUrl: question.solutionImageUrl,
        solutionBlocks: Array.isArray(question.solutionBlocks) ? (question.solutionBlocks as PracticeAnswerResultDto['solutionBlocks']) : null,
        solutionDetails: details,
        misconceptionTags: question.misconceptionTags ?? [],
        mastery: null,
      };
    }

    const graded = input.skipped
      ? {
          attempted: false,
          isCorrect: null as boolean | null,
          creditRatio: 0,
          correctLabels: question.type === 'NUMERIC' ? null : question.correctLabels,
          correctNumeric: question.correctNumeric,
          answerSpec: null,
        }
      : gradeQuestionAnswer(
          question,
          { selectedLabels: input.selectedLabels, numericValue: input.numericValue },
          policy,
        );

    const effectiveSkipped = input.skipped || !graded.attempted;
    const isCorrect = effectiveSkipped ? null : graded.isCorrect;
    const mistakeCategory =
      isCorrect === false
        ? classifyMistake({
            clientCategory: input.mistakeCategory,
            questionType: question.type,
            expectedTimeSec: question.expectedTimeSec,
            correctNumeric: question.correctNumeric,
            answerSpec: graded.answerSpec,
            givenNumeric: input.numericValue,
            timeSpentSec: input.timeSpentSec,
          })
        : null;

    const hintsUsed = Math.max(existing?.hintsUsed ?? 0, input.hintsUsed ?? 0);
    const effectiveExamId = session.examId ?? question.examId ?? null;
    const scopeKey = buildMasteryScopeKey(
      effectiveExamId,
      question.subjectId,
      question.chapterId,
      question.topicId,
      question.subtopicId,
    );

    const now = new Date();
    const { masteryDto, updatedAvgTimeSec } = await this.prisma.$transaction(async (tx) => {
      const savedAns = await tx.practiceAnswer.upsert({
        where: { sessionId_questionId: { sessionId, questionId: input.questionId } },
        create: {
          sessionId,
          userId,
          questionId: input.questionId,
          selectedLabels: effectiveSkipped ? [] : input.selectedLabels,
          numericValue: effectiveSkipped ? null : (input.numericValue ?? null),
          isCorrect,
          mistakeCategory,
          skipped: effectiveSkipped,
          hintsUsed,
          timeSpentSec: input.timeSpentSec,
          answeredAt: now,
        },
        update: {
          selectedLabels: effectiveSkipped ? [] : input.selectedLabels,
          numericValue: effectiveSkipped ? null : (input.numericValue ?? null),
          isCorrect,
          mistakeCategory,
          skipped: effectiveSkipped,
          hintsUsed,
          timeSpentSec: input.timeSpentSec,
          answeredAt: now,
        },
      });

      if (input.bookmark === true) {
        await tx.userQuestionBookmark.upsert({
          where: { userId_questionId: { userId, questionId: input.questionId } },
          create: { userId, questionId: input.questionId },
          update: {},
        });
      } else if (input.bookmark === false) {
        await tx.userQuestionBookmark.deleteMany({
          where: { userId, questionId: input.questionId },
        });
      }

      // Recompute session aggregate counts accurately from current answers
      const mergedAnswers = [
        ...session.answers.filter((a) => a.questionId !== input.questionId),
        savedAns,
      ].filter((a) => a.isCorrect !== null || a.skipped || a.selectedLabels.length > 0 || a.numericValue != null);

      let answeredCount = 0;
      let correctCount = 0;
      let wrongCount = 0;
      let skippedCount = 0;
      for (const a of mergedAnswers) {
        if (a.skipped) {
          skippedCount += 1;
          answeredCount += 1;
        } else if (a.isCorrect === true) {
          correctCount += 1;
          answeredCount += 1;
        } else if (a.isCorrect === false) {
          wrongCount += 1;
          answeredCount += 1;
        }
      }

      // Load question marks for score tallying when session has multiple questions
      const sessionQs = await tx.question.findMany({
        where: { id: { in: mergedAnswers.map((a) => a.questionId) } },
        select: { id: true, marks: true, negativeMarks: true },
      });
      const marksMap = new Map(sessionQs.map((sq) => [sq.id, sq]));
      let score = 0;
      for (const a of mergedAnswers) {
        const qm = marksMap.get(a.questionId);
        const m = qm?.marks ?? 1;
        const neg = qm?.negativeMarks ?? 0;
        if (a.isCorrect === true) score += m;
        else if (a.isCorrect === false) score -= neg;
      }

      await tx.practiceSession.update({
        where: { id: sessionId },
        data: {
          answeredCount,
          correctCount,
          wrongCount,
          skippedCount,
          score: round2(score),
        },
      });

      let mDto: UserTopicMasteryDto | null = null;
      let qAvgTime = question.avgTimeSec;

      // Immediate feedback modes commit mastery & empirical stats right away;
      // EXAM mode commits on completeSession so answer edits remain clean.
      if (!isExamMode && !effectiveSkipped && isCorrect !== null && !alreadyGraded) {
        const prevMastery = await tx.userTopicMastery.findUnique({
          where: { userId_scopeKey: { userId, scopeKey } },
        });
        const nextMastery = computeMasteryUpdate(prevMastery, {
          isCorrect,
          hintsUsed,
          timeSpentSec: input.timeSpentSec,
          expectedTimeSec: question.expectedTimeSec,
          now,
        });

        const savedMastery = await tx.userTopicMastery.upsert({
          where: { userId_scopeKey: { userId, scopeKey } },
          create: {
            userId,
            scopeKey,
            examId: effectiveExamId,
            subjectId: question.subjectId,
            chapterId: question.chapterId,
            topicId: question.topicId,
            subtopicId: question.subtopicId,
            ...nextMastery,
          },
          update: nextMastery,
        });
        mDto = serializeMasteryDto(savedMastery);

        const nextQStats = computeEmpiricalQuestionStats(question, {
          isCorrect,
          timeSpentSec: input.timeSpentSec,
        });
        qAvgTime = nextQStats.avgTimeSec;
        await tx.question.update({
          where: { id: question.id },
          data: nextQStats,
        });
      }

      return { masteryDto: mDto, updatedAvgTimeSec: qAvgTime };
    });

    if (isExamMode) {
      return {
        sessionId,
        questionId: input.questionId,
        selectedLabels: effectiveSkipped ? [] : input.selectedLabels,
        numericValue: effectiveSkipped ? null : (input.numericValue ?? null),
        isCorrect: null,
        skipped: effectiveSkipped,
        hintsUsed,
        mistakeCategory: null,
        correctLabels: null,
        correctNumeric: null,
        answerSpec: null,
        solutionEn: null,
        solutionHi: null,
        solutionImageUrl: null,
        solutionBlocks: null,
        solutionDetails: null,
        misconceptionTags: [],
        mastery: null,
      };
    }

    const expectedSec = question.expectedTimeSec ?? null;
    const pace: 'FAST' | 'ON_PACE' | 'SLOW' =
      expectedSec && input.timeSpentSec > 0
        ? input.timeSpentSec <= expectedSec * 0.85
          ? 'FAST'
          : input.timeSpentSec <= expectedSec * 1.35
            ? 'ON_PACE'
            : 'SLOW'
        : 'ON_PACE';

    const selectedPrimary = input.selectedLabels?.[0];
    const whySelectedIncorrect =
      isCorrect === false && selectedPrimary && details?.whyOthersIncorrect
        ? details.whyOthersIncorrect[selectedPrimary as keyof typeof details.whyOthersIncorrect] ?? null
        : null;

    const answeredInSession = new Set(session.answers.map((a) => a.questionId));
    answeredInSession.add(input.questionId);
    const excludeIds = [...new Set([...session.questionIds, ...answeredInSession])];

    const nextRecommendedQuestion =
      isCorrect !== null &&
      ['LEARN', 'PRACTICE', 'ADAPTIVE', 'MISTAKE', 'REVISION'].includes(session.mode)
        ? await this.intelligence
            .recommendNextQuestion({
              question: {
                id: question.id,
                subjectId: question.subjectId,
                chapterId: question.chapterId,
                topicId: question.topicId,
                difficulty: question.difficulty,
              },
              userId,
              isCorrect,
              excludeIds,
            })
            .catch(() => null)
        : null;

    return {
      sessionId,
      questionId: input.questionId,
      selectedLabels: effectiveSkipped ? [] : input.selectedLabels,
      numericValue: effectiveSkipped ? null : (input.numericValue ?? null),
      isCorrect,
      skipped: effectiveSkipped,
      hintsUsed,
      mistakeCategory,
      correctLabels: graded.correctLabels,
      correctNumeric: graded.correctNumeric,
      answerSpec: graded.answerSpec,
      solutionEn: question.solutionEn,
      solutionHi: question.solutionHi,
      solutionImageUrl: question.solutionImageUrl,
      solutionBlocks: Array.isArray(question.solutionBlocks)
        ? (question.solutionBlocks as PracticeAnswerResultDto['solutionBlocks'])
        : null,
      solutionDetails: details,
      misconceptionTags: question.misconceptionTags ?? [],
      mastery: masteryDto,
      whySelectedIncorrect,
      shortcutMethod: details?.shortcutMethod ?? null,
      solvingTimeComparison: {
        timeSpentSec: input.timeSpentSec,
        expectedTimeSec: expectedSec,
        avgTimeSec: updatedAvgTimeSec ?? null,
        pace,
      },
      nextRecommendedQuestion,
    };
  }

  /**
   * Finalizes a PracticeSession: computes final score, commits deferred EXAM mastery/stats,
   * awards capped/idempotent XP via XpService, and updates daily streak & goal progress.
   */
  async completeSession(sessionId: string, userId: string) {
    const session = await this.prisma.practiceSession.findUnique({
      where: { id: sessionId },
      include: { answers: true },
    });
    if (!session || session.userId !== userId) throw new NotFoundException('Practice session not found');

    const now = new Date();
    const dayStart = istDayStart(now);
    const progCfg = await Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null);

    if (session.status === 'COMPLETED') {
      const [user, fullSession] = await Promise.all([
        this.prisma.user.findUniqueOrThrow({
          where: { id: userId },
          select: { dailyGoalQuestions: true, streakDays: true },
        }),
        this.getSession(sessionId, userId),
      ]);
      const answeredToday =
        fullSession.answeredToday ?? (await countAnsweredToday(this.prisma, userId, progCfg?.dailyGoalSources, now));
      return {
        session: fullSession,
        xpEarned: fullSession.xpEarned ?? 0,
        mistakeBreakdown: this.computeMistakeBreakdown(session.answers),
        streakDays: user.streakDays,
        dailyGoalQuestions: user.dailyGoalQuestions ?? 25,
        answeredToday,
      };
    }

    const qIds = session.questionIds ?? [];
    const questions = qIds.length
      ? await this.prisma.question.findMany({
          where: { id: { in: qIds } },
          select: {
            id: true,
            examId: true,
            subjectId: true,
            chapterId: true,
            topicId: true,
            subtopicId: true,
            marks: true,
            negativeMarks: true,
            expectedTimeSec: true,
            attemptCount: true,
            avgTimeSec: true,
            empiricalAccuracy: true,
            empiricalDifficulty: true,
            difficultyConfidence: true,
            difficultySampleSize: true,
          },
        })
      : [];
    const qMap = new Map(questions.map((q) => [q.id, q]));

    const validAnswers = session.answers.filter(
      (a) => a.isCorrect !== null || a.skipped || a.selectedLabels.length > 0 || a.numericValue != null,
    );
    const ansByQ = new Map(validAnswers.map((a) => [a.questionId, a]));

    let answeredCount = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let skippedCount = 0;
    let score = 0;
    let maxScore = 0;

    for (const qId of qIds) {
      const q = qMap.get(qId);
      const marks = q?.marks ?? 1;
      const neg = q?.negativeMarks ?? 0;
      maxScore += marks;
      const ans = ansByQ.get(qId);
      if (!ans || ans.skipped || ans.isCorrect === null) {
        skippedCount += 1;
        if (ans?.skipped) answeredCount += 1;
      } else if (ans.isCorrect === true) {
        correctCount += 1;
        answeredCount += 1;
        score += marks;
      } else {
        wrongCount += 1;
        answeredCount += 1;
        score -= neg;
      }
    }

    let xpCfg = { perTestCompleted: 10, perCorrectAnswer: 2 };
    try {
      const cfg = await this.config.get('gamification.xp');
      if (cfg) xpCfg = cfg;
    } catch {
      // keep safe defaults
    }

    const xpEarned = await this.prisma.$transaction(async (tx) => {
      // Commit deferred EXAM-mode mastery & empirical stats cleanly once at completion
      if (session.mode === 'EXAM') {
        for (const ans of validAnswers) {
          if (ans.skipped || ans.isCorrect === null) continue;
          const q = qMap.get(ans.questionId);
          if (!q) continue;
          const effectiveExamId = session.examId ?? q.examId ?? null;
          const scopeKey = buildMasteryScopeKey(
            effectiveExamId,
            q.subjectId,
            q.chapterId,
            q.topicId,
            q.subtopicId,
          );
          const prevMastery = await tx.userTopicMastery.findUnique({
            where: { userId_scopeKey: { userId, scopeKey } },
          });
          const nextMastery = computeMasteryUpdate(prevMastery, {
            isCorrect: ans.isCorrect,
            hintsUsed: ans.hintsUsed,
            timeSpentSec: ans.timeSpentSec,
            expectedTimeSec: q.expectedTimeSec,
            now,
          });
          await tx.userTopicMastery.upsert({
            where: { userId_scopeKey: { userId, scopeKey } },
            create: {
              userId,
              scopeKey,
              examId: effectiveExamId,
              subjectId: q.subjectId,
              chapterId: q.chapterId,
              topicId: q.topicId,
              subtopicId: q.subtopicId,
              ...nextMastery,
            },
            update: nextMastery,
          });

          const nextQStats = computeEmpiricalQuestionStats(q, {
            isCorrect: ans.isCorrect,
            timeSpentSec: ans.timeSpentSec,
          });
          await tx.question.update({ where: { id: q.id }, data: nextQStats });
        }
      }

      await tx.practiceSession.update({
        where: { id: sessionId },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          answeredCount,
          correctCount,
          wrongCount,
          skippedCount,
          score: round2(score),
          maxScore: round2(maxScore),
        },
      });

      if (session.mode === 'MISTAKE') {
        const correctAnswers = validAnswers.filter((answer) => !answer.skipped && answer.isCorrect === true);
        const entries = await tx.notebookEntry.findMany({
          where: { userId, dismissedAt: null, questionId: { in: correctAnswers.map((answer) => answer.questionId) } },
          select: { id: true, questionId: true, sourceMode: true, examId: true },
        });
        const answerByQuestion = new Map(correctAnswers.map((answer) => [answer.questionId, answer]));
        for (const entry of entries) {
          const answer = answerByQuestion.get(entry.questionId)!;
          const recorded = await tx.notebookOccurrence.createMany({
            data: [{ entryId: entry.id, sourceType: 'PRACTICE_ANSWER', sourceRefId: answer.id,
              sourceMode: entry.sourceMode, sourceLabelEn: 'Notebook revision', sourceLabelHi: 'नोटबुक पुनरावृत्ति',
              examId: entry.examId, selectedLabels: answer.selectedLabels, numericValue: answer.numericValue,
              isCorrect: true, occurredAt: answer.answeredAt }],
            skipDuplicates: true,
          });
          if (!recorded.count) continue;
          await tx.notebookEntry.updateMany({
            where: { id: entry.id, dismissedAt: null, lastWrongAt: { lte: answer.answeredAt } },
            data: { status: 'MASTERED', masteredAt: now, lastReviewedAt: now,
              reattemptCount: { increment: 1 }, reattemptCorrectCount: { increment: 1 } },
          });
        }
      }

      let awardedTotal = 0;
      const gradedCount = correctCount + wrongCount;
      if (gradedCount > 0) {
        const earnedTodayAgg = await (tx.xpEvent?.aggregate?.({
          where: {
            userId,
            reason: { in: ['practice_session', 'practice_correct'] },
            createdAt: { gte: dayStart },
          },
          _sum: { amount: true },
        }) ?? Promise.resolve({ _sum: { amount: 0 } }));
        const alreadyToday = earnedTodayAgg._sum.amount ?? 0;
        let remainingCap = Math.max(0, DAILY_PRACTICE_XP_CAP - alreadyToday);

        const completionXp = Math.min(
          remainingCap,
          gradedCount >= 3 ? Math.min(10, xpCfg.perTestCompleted) : Math.min(5, xpCfg.perTestCompleted),
        );
        if (completionXp > 0) {
          awardedTotal += await this.xp.award(userId, completionXp, 'practice_session', session.id, tx);
          remainingCap = Math.max(0, remainingCap - completionXp);
        }

        const correctXp = Math.min(remainingCap, 100, correctCount * xpCfg.perCorrectAnswer);
        if (correctXp > 0) {
          awardedTotal += await this.xp.award(userId, correctXp, 'practice_correct', session.id, tx);
        }

        // Update daily streak (IST day)
        await touchStudyStreak(tx, userId, now);
      }

      return awardedTotal;
    });

    await this.missions?.forUser(userId).catch(() => undefined);

    const [fullSession, userAfter] = await Promise.all([
      this.getSession(sessionId, userId),
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { dailyGoalQuestions: true, streakDays: true },
      }),
    ]);
    const answeredToday =
      fullSession.answeredToday ?? (await countAnsweredToday(this.prisma, userId, progCfg?.dailyGoalSources, now));

    return {
      session: fullSession,
      xpEarned,
      mistakeBreakdown: this.computeMistakeBreakdown(validAnswers),
      streakDays: userAfter.streakDays,
      dailyGoalQuestions: userAfter.dailyGoalQuestions ?? 25,
      answeredToday,
    };
  }

  private computeMistakeBreakdown(
    answers: { isCorrect: boolean | null; mistakeCategory: MistakeCategory | null }[],
  ): Record<MistakeCategory, number> {
    const counts: Record<MistakeCategory, number> = {
      CONCEPTUAL: 0,
      CALCULATION: 0,
      MISREADING: 0,
      GUESS: 0,
      TIME_PRESSURE: 0,
    };
    for (const a of answers) {
      if (a.isCorrect === false && a.mistakeCategory && a.mistakeCategory in counts) {
        counts[a.mistakeCategory] += 1;
      }
    }
    return counts;
  }
}
