import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Difficulty, Prisma, QuestionRelationType, TranslationStatus } from '@prisma/client';
import {
  answerSpecSchema,
  computeCanonicalHash,
  evaluateAnswerSpec,
  parseMathSegments,
  solutionDetailsSchema,
  type SolutionDetails,
} from '@testwise/shared';
import type { AuditActor } from '../common/audit.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { AiService } from './ai.service';

export interface ClassificationProposal {
  ok: boolean;
  questionId: string;
  skipped?: boolean;
  dryRun?: boolean;
  status?: string;
  reason?: string;
  classification?: {
    id?: string;
    subjectId: string;
    chapterId: string | null;
    topicId: string | null;
    subtopicId: string | null;
    confidence: number;
    evidence: string;
    status: 'VERIFIED' | 'PENDING';
    isPrimary: boolean;
  };
}

export interface KeyChallengeResult {
  disagrees: boolean;
  aiAnswer: string[] | number | null;
  sourceAnswer: string[] | number | null;
  reason?: string;
}

export interface RichSolutionResult {
  ok: boolean;
  questionId: string;
  dryRun?: boolean;
  disputed?: boolean;
  status?: string;
  reason?: string;
  contentVerified?: boolean;
  keyChallenge?: KeyChallengeResult;
  solutionDetails?: SolutionDetails;
  estimatedDifficulty?: Difficulty;
  expectedTimeSec?: number;
  misconceptionTags?: string[];
}

export interface MathCheckIssue {
  field: string;
  expectedCount: number;
  actualCount: number;
  reason: string;
}

export interface TranslationDraftResult {
  ok: boolean;
  questionId: string;
  dryRun?: boolean;
  translationId?: string;
  status: string;
  sourceHash?: string;
  mathVerified?: boolean;
  mathIssues?: MathCheckIssue[];
  reason?: string;
  translation?: {
    textHi: string;
    options: { label: string; textHi: string }[];
    solutionHi: string | null;
  };
}

export interface QuestionRelationProposal {
  relatedQuestionId: string;
  relationType: QuestionRelationType;
  score: number;
  reason: string;
}

export interface LinkRelationsResult {
  ok: boolean;
  questionId: string;
  dryRun?: boolean;
  status?: string;
  reason?: string;
  createdCount: number;
  relations: QuestionRelationProposal[];
}

export interface TranslationPriorityInfo {
  tier: 2 | 3 | 4 | 5;
  subRank: number;
  label: string;
}

const VALID_OPTION_LABELS = new Set(['A', 'B', 'C', 'D', 'E', 'F']);
const VALID_RELATION_TYPES = new Set<QuestionRelationType>([
  'SIMILAR',
  'PREREQUISITE',
  'SAME_CONCEPT_DIFFERENT_PATTERN',
  'PROGRESSIVE',
]);

const TIER_2_TOP_SSC_SLUGS = new Set(['ssc-cgl', 'ssc-chsl']);
const TIER_4_STEM_EXAM_SLUGS = new Set(['jee-main', 'jee-advanced', 'neet', 'iat', 'iiser-iat']);

/**
 * Computes the Wave 2D Hindi translation priority tier for an exam question.
 * Priority hierarchy:
 *   1. Taxonomy (already 100% translated in v5)
 *   2. SSC CGL / CHSL questions (and remaining SSC questions)
 *   3. SSC solutions
 *   4. JEE / NEET / IAT
 *   5. Remaining exams
 */
export function getTranslationPriorityRank(
  examSlug?: string | null,
  opts?: { hasTextHi?: boolean; hasSolutionEn?: boolean; hasSolutionHi?: boolean },
): TranslationPriorityInfo {
  const slug = (examSlug ?? '').trim().toLowerCase();
  const isSsc = slug.startsWith('ssc');
  if (isSsc) {
    const needsQuestionText = !opts?.hasTextHi;
    if (needsQuestionText) {
      return {
        tier: 2,
        subRank: TIER_2_TOP_SSC_SLUGS.has(slug) ? (slug === 'ssc-cgl' ? 0 : 1) : 2,
        label: TIER_2_TOP_SSC_SLUGS.has(slug) ? 'SSC_CGL_CHSL_QUESTION' : 'SSC_QUESTION',
      };
    }
    return {
      tier: 3,
      subRank: TIER_2_TOP_SSC_SLUGS.has(slug) ? 0 : 1,
      label: 'SSC_SOLUTION',
    };
  }
  if (TIER_4_STEM_EXAM_SLUGS.has(slug)) {
    const order = ['jee-main', 'jee-advanced', 'neet', 'iat', 'iiser-iat'];
    return {
      tier: 4,
      subRank: Math.max(0, order.indexOf(slug)),
      label: 'JEE_NEET_IAT',
    };
  }
  return {
    tier: 5,
    subRank: 0,
    label: 'REMAINING_EXAMS',
  };
}

/**
 * Verifies that LaTeX math segments detected by `parseMathSegments` in English text
 * are preserved with identical count and LaTeX payloads in Hindi text.
 */
export function verifyMathSegmentsPreserved(
  enText: string,
  hiText: string,
  field: string,
): { ok: true } | { ok: false; issue: MathCheckIssue } {
  const enMath = parseMathSegments(enText || '').filter((s) => s.kind === 'math');
  const hiMath = parseMathSegments(hiText || '').filter((s) => s.kind === 'math');

  if (enMath.length !== hiMath.length) {
    return {
      ok: false,
      issue: {
        field,
        expectedCount: enMath.length,
        actualCount: hiMath.length,
        reason: `Math segment count mismatch in ${field}: expected ${enMath.length}, got ${hiMath.length}`,
      },
    };
  }

  if (enMath.length > 0) {
    const countMap = new Map<string, number>();
    for (const seg of enMath) {
      const key = seg.value.replace(/\s+/g, ' ').trim();
      countMap.set(key, (countMap.get(key) ?? 0) + 1);
    }
    for (const seg of hiMath) {
      const key = seg.value.replace(/\s+/g, ' ').trim();
      const remaining = countMap.get(key) ?? 0;
      if (remaining <= 0) {
        return {
          ok: false,
          issue: {
            field,
            expectedCount: enMath.length,
            actualCount: hiMath.length,
            reason: `Math segment content altered in ${field}: unexpected "${key}"`,
          },
        };
      }
      countMap.set(key, remaining - 1);
    }
  }

  return { ok: true };
}

function parseJsonFromAi<T>(raw: string): T {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
    const lastBracket = cleaned.lastIndexOf(']');
    if (lastBracket !== -1) cleaned = cleaned.slice(firstBracket, lastBracket + 1);
  } else if (firstBrace !== -1) {
    const lastBrace = cleaned.lastIndexOf('}');
    if (lastBrace !== -1) cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned) as T;
}

function normalizeLabels(labels: unknown): string[] {
  if (!Array.isArray(labels)) return [];
  const unique = new Set<string>();
  for (const item of labels) {
    const v = String(item ?? '').trim().toUpperCase();
    if (v) unique.add(v);
  }
  return [...unique].sort();
}

function toJsonValue(v: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
}

function toActor(actorOrAdminId?: AuditActor | string): AuditActor {
  if (!actorOrAdminId) return { type: 'SYSTEM', id: null };
  if (typeof actorOrAdminId === 'string') return { type: 'ADMIN', id: actorOrAdminId };
  return actorOrAdminId;
}

@Injectable()
export class AiEnrichmentService {
  private readonly logger = new Logger(AiEnrichmentService.name);

  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async invokeAiJson<T>(params: {
    system: string;
    user: string;
    temperature?: number;
    maxTokens?: number;
  }): Promise<{ ok: true; data: T } | { ok: false; status: string; reason: string }> {
    try {
      const raw = await this.ai.chatCompletion({
        messages: [
          { role: 'system', content: params.system },
          { role: 'user', content: params.user },
        ],
        json: true,
        temperature: params.temperature ?? 0.1,
        maxTokens: params.maxTokens ?? 4096,
      });
      const data = parseJsonFromAi<T>(raw);
      return { ok: true, data };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI enrichment call failed';
      const isUnavailable = message.toLowerCase().includes('not configured') || message.toLowerCase().includes('unavailable');
      this.logger.warn(`AI enrichment skipped/failed: ${message}`);
      return {
        ok: false,
        status: isUnavailable ? 'AI_UNAVAILABLE' : 'AI_ERROR',
        reason: message,
      };
    }
  }

  /**
   * Auto-classifies a question against canonical syllabus subjects, chapters, topics, and subtopics.
   * Never overwrites verified HUMAN classifications.
   */
  async classifyQuestion(
    questionId: string,
    options?: { dryRun?: boolean },
  ): Promise<ClassificationProposal> {
    const question = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
        classifications: true,
        exam: { select: { id: true, slug: true, nameEn: true } },
        subject: { select: { id: true, slug: true, nameEn: true } },
      },
    });
    if (!question) throw new NotFoundException(`Question ${questionId} not found`);

    const verifiedHuman = (question.classifications ?? []).find(
      (c) => c.method === 'HUMAN' && c.status === 'VERIFIED',
    );
    if (verifiedHuman) {
      return {
        ok: true,
        questionId,
        skipped: true,
        dryRun: options?.dryRun ?? false,
        status: 'PRESERVED_HUMAN',
        reason: 'Verified human classification already exists and will not be overwritten',
      };
    }

    const subjects = await this.prisma.subject.findMany({
      select: { id: true, slug: true, nameEn: true },
    });
    const chapters = await this.prisma.chapter.findMany({
      where: question.subjectId ? { subjectId: question.subjectId } : undefined,
      select: { id: true, subjectId: true, slug: true, nameEn: true },
    });
    const topics = await this.prisma.topic.findMany({
      where: question.subjectId ? { subjectId: question.subjectId } : undefined,
      select: { id: true, subjectId: true, chapterId: true, slug: true, nameEn: true },
    });
    const topicIds = topics.map((t) => t.id);
    const subtopics =
      topicIds.length > 0 && this.prisma.subtopic?.findMany
        ? await this.prisma.subtopic.findMany({
            where: { topicId: { in: topicIds } },
            select: { id: true, topicId: true, slug: true, nameEn: true },
          })
        : [];

    const system = `You are a canonical exam taxonomy classifier for Testwise.
Pick the single best matching subjectId, chapterId, topicId, and subtopicId ONLY from the supplied syllabus lists.
Never invent IDs. If uncertain at a deeper level, set that deeper ID to null and lower confidence accordingly.
Output strictly JSON:
{
  "subjectId": "...",
  "chapterId": "... or null",
  "topicId": "... or null",
  "subtopicId": "... or null",
  "confidence": 0.92,
  "evidence": "Concise reasoning citing key concepts in the question"
}`;

    const user = `Question (${question.type}, Exam: ${question.exam?.nameEn ?? 'General'}):
${question.textEn}
Options: ${(question.options ?? []).map((o) => `${o.label}: ${o.textEn}`).join(' | ')}

Current subjectId: ${question.subjectId}
Subjects: ${JSON.stringify(subjects.slice(0, 60))}
Chapters: ${JSON.stringify(chapters.slice(0, 120))}
Topics: ${JSON.stringify(topics.slice(0, 200))}
Subtopics: ${JSON.stringify(subtopics.slice(0, 200))}`;

    const aiRes = await this.invokeAiJson<{
      subjectId?: string;
      chapterId?: string | null;
      topicId?: string | null;
      subtopicId?: string | null;
      confidence?: number;
      evidence?: string;
    }>({ system, user, temperature: 0.1, maxTokens: 800 });

    if (!aiRes.ok) {
      return {
        ok: false,
        questionId,
        dryRun: options?.dryRun ?? false,
        status: aiRes.status,
        reason: aiRes.reason,
      };
    }

    const validSubjects = new Map(subjects.map((s) => [s.id, s]));
    const validChapters = new Map(chapters.map((c) => [c.id, c]));
    const validTopics = new Map(topics.map((t) => [t.id, t]));
    const validSubtopics = new Map(subtopics.map((st) => [st.id, st]));

    let resolvedSubjectId =
      aiRes.data.subjectId && validSubjects.has(aiRes.data.subjectId)
        ? aiRes.data.subjectId
        : question.subjectId;
    let penalty = aiRes.data.subjectId && !validSubjects.has(aiRes.data.subjectId) ? 0.25 : 0;

    let resolvedChapterId: string | null = null;
    if (aiRes.data.chapterId && validChapters.has(aiRes.data.chapterId)) {
      const ch = validChapters.get(aiRes.data.chapterId)!;
      if (ch.subjectId === resolvedSubjectId) resolvedChapterId = ch.id;
    }

    let resolvedTopicId: string | null = null;
    if (aiRes.data.topicId && validTopics.has(aiRes.data.topicId)) {
      const top = validTopics.get(aiRes.data.topicId)!;
      if (top.subjectId === resolvedSubjectId) {
        resolvedTopicId = top.id;
        if (!resolvedChapterId && top.chapterId) resolvedChapterId = top.chapterId;
      }
    }

    let resolvedSubtopicId: string | null = null;
    if (aiRes.data.subtopicId && validSubtopics.has(aiRes.data.subtopicId) && resolvedTopicId) {
      const sub = validSubtopics.get(aiRes.data.subtopicId)!;
      if (sub.topicId === resolvedTopicId) resolvedSubtopicId = sub.id;
    }

    const rawConf = typeof aiRes.data.confidence === 'number' && Number.isFinite(aiRes.data.confidence)
      ? aiRes.data.confidence
      : 0.5;
    const confidence = Math.max(0, Math.min(1, Math.round((rawConf - penalty) * 1000) / 1000));
    const status: 'VERIFIED' | 'PENDING' = confidence >= 0.85 ? 'VERIFIED' : 'PENDING';
    const evidence = String(aiRes.data.evidence ?? 'AI canonical syllabus match').slice(0, 1000);
    const hasVerifiedNonAi = (question.classifications ?? []).some(
      (c) => c.status === 'VERIFIED' && c.method !== 'AI',
    );
    const isPrimary = !hasVerifiedNonAi && status === 'VERIFIED';

    if (options?.dryRun) {
      return {
        ok: true,
        questionId,
        dryRun: true,
        status,
        classification: {
          subjectId: resolvedSubjectId,
          chapterId: resolvedChapterId,
          topicId: resolvedTopicId,
          subtopicId: resolvedSubtopicId,
          confidence,
          evidence,
          status,
          isPrimary,
        },
      };
    }

    const existingAi = (question.classifications ?? []).find((c) => c.method === 'AI');
    const saved = existingAi
      ? await this.prisma.questionClassification.update({
          where: { id: existingAi.id },
          data: {
            subjectId: resolvedSubjectId,
            chapterId: resolvedChapterId,
            topicId: resolvedTopicId,
            subtopicId: resolvedSubtopicId,
            confidence,
            evidence,
            status,
            isPrimary,
          },
        })
      : await this.prisma.questionClassification.create({
          data: {
            questionId,
            examId: question.examId ?? null,
            subjectId: resolvedSubjectId,
            chapterId: resolvedChapterId,
            topicId: resolvedTopicId,
            subtopicId: resolvedSubtopicId,
            method: 'AI',
            confidence,
            evidence,
            status,
            isPrimary,
          },
        });

    if (status === 'VERIFIED' && !hasVerifiedNonAi) {
      await this.prisma.question.update({
        where: { id: questionId },
        data: {
          subjectId: resolvedSubjectId,
          chapterId: resolvedChapterId ?? question.chapterId,
          topicId: resolvedTopicId ?? question.topicId,
          subtopicId: resolvedSubtopicId ?? question.subtopicId,
        },
      });
    }

    return {
      ok: true,
      questionId,
      dryRun: false,
      status,
      classification: {
        id: saved.id,
        subjectId: resolvedSubjectId,
        chapterId: resolvedChapterId,
        topicId: resolvedTopicId,
        subtopicId: resolvedSubtopicId,
        confidence,
        evidence,
        status,
        isPrimary,
      },
    };
  }

  /**
   * Independently solves the question FIRST (withholding the supplied key), checks agreement
   * against the source key, and either flags `'ai-key-disputed'` (without defending a wrong key)
   * or persists rich `SolutionDetails` + calibrated difficulty & misconception tags.
   */
  async generateRichSolution(
    questionId: string,
    options?: { dryRun?: boolean },
  ): Promise<RichSolutionResult> {
    const question = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
        exam: { select: { nameEn: true } },
        subject: { select: { nameEn: true } },
      },
    });
    if (!question) throw new NotFoundException(`Question ${questionId} not found`);

    const system = `You are an expert exam problem solver and pedagogue for Testwise.
IMPORTANT: Solve the question completely from first principles BEFORE finalizing your answer.
Do NOT guess. Verify every calculation carefully.
Output strictly JSON:
{
  "computedLabels": ["A"],
  "computedNumeric": null,
  "reasoningSummary": "Brief verification of why this is the exact answer",
  "estimatedDifficulty": "EASY | MEDIUM | HARD",
  "expectedTimeSec": 60,
  "misconceptionTags": ["short-tag"],
  "solutionDetails": {
    "stepByStep": [
      { "stepNumber": 1, "title": "Identify given values", "content": "..." }
    ],
    "shortcutMethod": { "title": "Quick check", "content": "...", "timeSavedSec": 20 },
    "conceptAndFormula": { "summary": "...", "keyFormulas": ["..."], "chapterTopicNote": "..." },
    "whyOthersIncorrect": { "B": "..." },
    "commonMistakes": ["..."],
    "hints": [
      { "level": 1, "text": "..." },
      { "level": 2, "text": "..." }
    ]
  }
}`;

    // Deliberately withhold correctLabels, correctNumeric, answerSpec, and solutionEn
    // so the AI computes an independent answer first!
    const user = `Question Type: ${question.type}
Exam: ${question.exam?.nameEn ?? 'Competitive'}
Subject: ${question.subject?.nameEn ?? 'General'}

Question:
${question.textEn}

${
  question.type !== 'NUMERIC'
    ? `Options:\n${(question.options ?? []).map((o) => `${o.label}: ${o.textEn}`).join('\n')}`
    : 'Provide the exact numeric answer in computedNumeric and set computedLabels to [].'
}`;

    const aiRes = await this.invokeAiJson<{
      computedLabels?: string[];
      computedNumeric?: number | string | null;
      reasoningSummary?: string;
      estimatedDifficulty?: string;
      expectedTimeSec?: number;
      misconceptionTags?: string[];
      solutionDetails?: Record<string, unknown>;
    }>({ system, user, temperature: 0.1, maxTokens: 4096 });

    if (!aiRes.ok) {
      return {
        ok: false,
        questionId,
        dryRun: options?.dryRun ?? false,
        status: aiRes.status,
        reason: aiRes.reason,
      };
    }

    const keyEvaluation = this.compareIndependentAnswer(question, aiRes.data);

    if (keyEvaluation.disagrees) {
      const challengeReason =
        aiRes.data.reasoningSummary?.trim() ||
        keyEvaluation.reason ||
        'AI independent calculation disagreed with supplied answer key';
      const keyChallenge: KeyChallengeResult = {
        disagrees: true,
        aiAnswer: keyEvaluation.aiAnswer,
        sourceAnswer: keyEvaluation.sourceAnswer,
        reason: challengeReason,
      };

      if (!options?.dryRun) {
        const nextTags = [...new Set([...(question.tags ?? []), 'ai-key-disputed'])];
        const disputeBanner = `[AI Key Dispute] AI computed ${JSON.stringify(keyEvaluation.aiAnswer)}, source key is ${JSON.stringify(keyEvaluation.sourceAnswer)}: ${challengeReason}`;
        const nextReviewNote = question.reviewNote?.includes(disputeBanner)
          ? question.reviewNote
          : [question.reviewNote, disputeBanner].filter(Boolean).join('\n');

        await this.prisma.question.update({
          where: { id: questionId },
          data: {
            tags: nextTags,
            reviewNote: nextReviewNote.slice(0, 4000),
            contentVerified: false,
          },
        });
      }

      return {
        ok: true,
        questionId,
        dryRun: options?.dryRun ?? false,
        disputed: true,
        status: 'KEY_DISPUTED',
        contentVerified: false,
        keyChallenge,
      };
    }

    const sanitizedDetails = this.sanitizeSolutionDetails(aiRes.data.solutionDetails);
    const estimatedDifficulty = this.normalizeDifficulty(
      aiRes.data.estimatedDifficulty,
      question.difficulty,
    );
    const expectedTimeSec = this.normalizeExpectedTime(
      aiRes.data.expectedTimeSec,
      question.expectedTimeSec,
    );
    const misconceptionTags = this.normalizeTags(aiRes.data.misconceptionTags);

    if (!options?.dryRun) {
      const derivedSolutionEn =
        !question.solutionEn?.trim() && sanitizedDetails.stepByStep.length > 0
          ? sanitizedDetails.stepByStep
              .map((s) => `${s.title ? `${s.title}: ` : ''}${s.content}`)
              .join('\n')
          : undefined;

      await this.prisma.question.update({
        where: { id: questionId },
        data: {
          solutionDetails: toJsonValue(sanitizedDetails),
          estimatedDifficulty,
          expectedTimeSec,
          misconceptionTags,
          ...(derivedSolutionEn ? { solutionEn: derivedSolutionEn } : {}),
        },
      });
    }

    return {
      ok: true,
      questionId,
      dryRun: options?.dryRun ?? false,
      disputed: false,
      status: 'GENERATED',
      keyChallenge: {
        disagrees: false,
        aiAnswer: keyEvaluation.aiAnswer,
        sourceAnswer: keyEvaluation.sourceAnswer,
      },
      solutionDetails: sanitizedDetails,
      estimatedDifficulty,
      expectedTimeSec,
      misconceptionTags,
    };
  }

  private compareIndependentAnswer(
    question: {
      type: string;
      correctLabels: string[];
      correctNumeric: number | null;
      numericTolerance: number | null;
      answerSpec: unknown;
    },
    aiPayload: {
      computedLabels?: string[];
      computedNumeric?: number | string | null;
    },
  ): KeyChallengeResult {
    const parsedSpec = question.answerSpec ? answerSpecSchema.safeParse(question.answerSpec) : null;

    if (question.type === 'NUMERIC') {
      const rawNum = aiPayload.computedNumeric;
      const aiNum =
        typeof rawNum === 'number' && Number.isFinite(rawNum)
          ? rawNum
          : typeof rawNum === 'string' && rawNum.trim() !== '' && Number.isFinite(Number(rawNum))
            ? Number(rawNum)
            : null;

      if (parsedSpec?.success) {
        const spec = parsedSpec.data;
        const sourceAnswer = this.describeAnswerSpec(spec);
        if (aiNum === null) {
          return {
            disagrees: true,
            aiAnswer: null,
            sourceAnswer,
            reason: 'AI could not compute a valid numeric answer',
          };
        }
        const evalRes = evaluateAnswerSpec(spec, { numericValue: aiNum });
        return {
          disagrees: evalRes.isCorrect !== true,
          aiAnswer: aiNum,
          sourceAnswer,
          reason:
            evalRes.isCorrect === true
              ? undefined
              : `Computed numeric ${aiNum} did not match source answerSpec`,
        };
      }

      const sourceNum = question.correctNumeric;
      if (sourceNum === null || sourceNum === undefined || !Number.isFinite(sourceNum)) {
        return {
          disagrees: true,
          aiAnswer: aiNum,
          sourceAnswer: null,
          reason: 'Source numeric answer key is missing',
        };
      }
      if (aiNum === null) {
        return {
          disagrees: true,
          aiAnswer: null,
          sourceAnswer: sourceNum,
          reason: 'AI could not compute a valid numeric answer',
        };
      }
      const tol = question.numericTolerance ?? Math.max(1e-4, Math.abs(sourceNum) * 1e-4);
      const matches = Math.abs(aiNum - sourceNum) <= tol;
      return {
        disagrees: !matches,
        aiAnswer: aiNum,
        sourceAnswer: sourceNum,
        reason: matches ? undefined : `Computed ${aiNum} differs from source key ${sourceNum}`,
      };
    }

    // MCQ_SINGLE / MCQ_MULTI
    const aiLabels = normalizeLabels(aiPayload.computedLabels);
    if (parsedSpec?.success && (parsedSpec.data.kind === 'SINGLE' || parsedSpec.data.kind === 'MULTI')) {
      const spec = parsedSpec.data;
      const sourceLabels =
        spec.kind === 'SINGLE' ? normalizeLabels([spec.correctLabel]) : normalizeLabels(spec.correctLabels);
      if (aiLabels.length === 0) {
        return {
          disagrees: true,
          aiAnswer: aiLabels,
          sourceAnswer: sourceLabels,
          reason: 'AI did not produce any computed option label',
        };
      }
      const evalRes = evaluateAnswerSpec(spec, { selectedLabels: aiLabels });
      return {
        disagrees: evalRes.isCorrect !== true,
        aiAnswer: aiLabels,
        sourceAnswer: sourceLabels,
        reason:
          evalRes.isCorrect === true
            ? undefined
            : `Computed option(s) [${aiLabels.join(', ')}] disagree with source key [${sourceLabels.join(', ')}]`,
      };
    }

    const sourceLabels = normalizeLabels(question.correctLabels);
    if (sourceLabels.length === 0) {
      return {
        disagrees: true,
        aiAnswer: aiLabels,
        sourceAnswer: sourceLabels,
        reason: 'Source MCQ answer key is missing',
      };
    }
    const matches =
      aiLabels.length === sourceLabels.length && aiLabels.every((l, idx) => l === sourceLabels[idx]);
    return {
      disagrees: !matches,
      aiAnswer: aiLabels,
      sourceAnswer: sourceLabels,
      reason: matches
        ? undefined
        : `Computed option(s) [${aiLabels.join(', ')}] disagree with source key [${sourceLabels.join(', ')}]`,
    };
  }

  private describeAnswerSpec(spec: { kind: string; value?: number; min?: number; max?: number; values?: number[] }): number | null {
    if (typeof spec.value === 'number') return spec.value;
    if (typeof spec.min === 'number') return spec.min;
    if (Array.isArray(spec.values) && spec.values.length > 0) return spec.values[0];
    return null;
  }

  private sanitizeSolutionDetails(raw?: Record<string, unknown>): SolutionDetails {
    const src = raw ?? {};
    const rawSteps = Array.isArray(src.stepByStep) ? src.stepByStep : [];
    const stepByStep = rawSteps
      .map((item, idx) => {
        const obj = (item ?? {}) as Record<string, unknown>;
        const content = String(obj.content ?? '').trim();
        if (!content) return null;
        return {
          stepNumber: typeof obj.stepNumber === 'number' && obj.stepNumber > 0 ? Math.trunc(obj.stepNumber) : idx + 1,
          ...(obj.title ? { title: String(obj.title).trim().slice(0, 200) } : {}),
          content: content.slice(0, 10000),
        };
      })
      .filter((s): s is NonNullable<typeof s> => s !== null);

    let whyOthersIncorrect: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E' | 'F', string>> | null = null;
    if (src.whyOthersIncorrect && typeof src.whyOthersIncorrect === 'object') {
      const cleaned: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E' | 'F', string>> = {};
      for (const [k, v] of Object.entries(src.whyOthersIncorrect as Record<string, unknown>)) {
        const label = k.trim().toUpperCase();
        if (VALID_OPTION_LABELS.has(label) && typeof v === 'string' && v.trim()) {
          cleaned[label as 'A' | 'B' | 'C' | 'D' | 'E' | 'F'] = v.trim().slice(0, 3000);
        }
      }
      if (Object.keys(cleaned).length > 0) whyOthersIncorrect = cleaned;
    }

    const rawHints = Array.isArray(src.hints) ? src.hints : [];
    const hints = rawHints
      .map((h, idx) => {
        const obj = (h ?? {}) as Record<string, unknown>;
        const text = String(obj.text ?? '').trim();
        if (!text) return null;
        const lvl = obj.level === 1 || obj.level === 2 || obj.level === 3 ? obj.level : ((idx % 3) + 1) as 1 | 2 | 3;
        return { level: lvl, text: text.slice(0, 3000) };
      })
      .filter((h): h is NonNullable<typeof h> => h !== null);

    const candidate = {
      stepByStep,
      shortcutMethod: src.shortcutMethod ?? null,
      conceptAndFormula: src.conceptAndFormula ?? null,
      whyOthersIncorrect,
      commonMistakes: Array.isArray(src.commonMistakes)
        ? src.commonMistakes.map((m) => String(m).trim().slice(0, 1000)).filter(Boolean)
        : [],
      hints,
    };

    const parsed = solutionDetailsSchema.safeParse(candidate);
    if (parsed.success) return parsed.data;

    return {
      stepByStep,
      shortcutMethod: null,
      conceptAndFormula: null,
      whyOthersIncorrect,
      commonMistakes: candidate.commonMistakes,
      hints,
    };
  }

  private normalizeDifficulty(raw: unknown, fallback: Difficulty): Difficulty {
    const val = String(raw ?? '').trim().toUpperCase();
    if (val === 'EASY' || val === 'MEDIUM' || val === 'HARD') return val;
    return fallback;
  }

  private normalizeExpectedTime(raw: unknown, fallback?: number | null): number {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(10, Math.min(900, Math.round(raw)));
    }
    if (typeof fallback === 'number' && Number.isFinite(fallback)) {
      return Math.max(10, Math.min(900, Math.round(fallback)));
    }
    return 60;
  }

  private normalizeTags(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    for (const t of raw) {
      const cleaned = String(t ?? '').trim().toLowerCase().slice(0, 64);
      if (cleaned) seen.add(cleaned);
      if (seen.size >= 10) break;
    }
    return [...seen];
  }

  /**
   * Translates a question (stem, options, and solution) into Hindi as `AI_DRAFT`
   * in `QuestionTranslation`, verifying all math `$...$` segments are preserved intact.
   * Never modifies `Question.textHi`, `Question.status`, or `Question.contentVerified`.
   */
  async translateQuestionToHindi(
    questionId: string,
    options?: { dryRun?: boolean },
  ): Promise<TranslationDraftResult> {
    const question = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: {
        options: { orderBy: { sortOrder: 'asc' } },
        exam: { select: { slug: true, nameEn: true } },
        subject: { select: { slug: true, nameEn: true } },
      },
    });
    if (!question) throw new NotFoundException(`Question ${questionId} not found`);

    const sourceHash = computeCanonicalHash(question.textEn);
    const hasOptions = (question.options ?? []).length > 0;
    const hasSolution = Boolean(question.solutionEn?.trim());

    const system = `You are an expert bilingual English-to-Hindi exam translator for Testwise.
Translate the question stem, every option, and the solution (if provided) into natural, accurate standard Hindi.
CRITICAL RULES:
1. Preserve ALL LaTeX math segments ($...$, $$...$$, \\(...\\), \\[...\\], \\begin{...}...\\end{...}) verbatim — never alter, translate, split, or drop any math delimiter or LaTeX expression.
2. Preserve option labels (A, B, C, D, etc.) exactly.
3. For English grammar/vocabulary items, keep tested English words/phrases intact while translating instructions into Hindi.
Output strictly JSON:
{
  "textHi": "...",
  "options": [{ "label": "A", "textHi": "..." }],
  "solutionHi": "... or null"
}`;

    const user = `Subject: ${question.subject?.nameEn ?? 'General'}
Exam: ${question.exam?.nameEn ?? 'Competitive'}

Question (EN):
${question.textEn}

${
  hasOptions
    ? `Options (EN):\n${question.options.map((o) => `${o.label}: ${o.textEn}`).join('\n')}`
    : 'Options: None (NUMERIC)'
}

${hasSolution ? `Solution (EN):\n${question.solutionEn}` : 'Solution (EN): None'}`;

    const aiRes = await this.invokeAiJson<{
      textHi?: string;
      options?: { label: string; textHi: string }[];
      solutionHi?: string | null;
    }>({ system, user, temperature: 0.1, maxTokens: 4096 });

    if (!aiRes.ok) {
      return {
        ok: false,
        questionId,
        dryRun: options?.dryRun ?? false,
        status: aiRes.status,
        reason: aiRes.reason,
      };
    }

    const textHi = String(aiRes.data.textHi ?? '').trim();
    if (!textHi) {
      return {
        ok: false,
        questionId,
        dryRun: options?.dryRun ?? false,
        status: 'INVALID_TRANSLATION',
        reason: 'AI returned empty Hindi stem',
      };
    }

    const translatedOptionsMap = new Map<string, string>();
    for (const opt of aiRes.data.options ?? []) {
      const lbl = String(opt?.label ?? '').trim().toUpperCase();
      const val = String(opt?.textHi ?? '').trim();
      if (lbl && val) translatedOptionsMap.set(lbl, val);
    }

    const translatedOptions = (question.options ?? []).map((o) => ({
      label: o.label,
      textHi: translatedOptionsMap.get(o.label.toUpperCase()) ?? '',
    }));

    const solutionHi = hasSolution
      ? (aiRes.data.solutionHi ? String(aiRes.data.solutionHi).trim() : null)
      : null;

    // Verify math segments across stem, options, and solution
    const mathIssues: MathCheckIssue[] = [];
    const stemCheck = verifyMathSegmentsPreserved(question.textEn, textHi, 'text');
    if (!stemCheck.ok) mathIssues.push(stemCheck.issue);

    for (const opt of question.options ?? []) {
      const hiOpt = translatedOptionsMap.get(opt.label.toUpperCase()) ?? '';
      if (!hiOpt) {
        mathIssues.push({
          field: `option_${opt.label}`,
          expectedCount: parseMathSegments(opt.textEn).filter((s) => s.kind === 'math').length,
          actualCount: 0,
          reason: `Missing Hindi translation for option ${opt.label}`,
        });
        continue;
      }
      const optCheck = verifyMathSegmentsPreserved(opt.textEn, hiOpt, `option_${opt.label}`);
      if (!optCheck.ok) mathIssues.push(optCheck.issue);
    }

    if (hasSolution && solutionHi) {
      const solCheck = verifyMathSegmentsPreserved(question.solutionEn!, solutionHi, 'solution');
      if (!solCheck.ok) mathIssues.push(solCheck.issue);
    }

    if (mathIssues.length > 0) {
      return {
        ok: false,
        questionId,
        dryRun: options?.dryRun ?? false,
        status: 'MATH_MISMATCH',
        sourceHash,
        mathVerified: false,
        mathIssues,
        reason: mathIssues.map((i) => i.reason).join('; '),
      };
    }

    if (options?.dryRun) {
      return {
        ok: true,
        questionId,
        dryRun: true,
        status: 'AI_DRAFT',
        sourceHash,
        mathVerified: true,
        translation: {
          textHi,
          options: translatedOptions,
          solutionHi,
        },
      };
    }

    const model = process.env.COARENA_MODEL || 'gemini-3-8-flash';
    const saved = await this.prisma.questionTranslation.upsert({
      where: { questionId_language: { questionId, language: 'HI' } },
      create: {
        questionId,
        language: 'HI',
        text: textHi,
        optionsJson: toJsonValue(translatedOptions),
        solutionText: solutionHi,
        status: 'AI_DRAFT',
        provider: 'coarena',
        model,
        sourceHash,
      },
      update: {
        text: textHi,
        optionsJson: toJsonValue(translatedOptions),
        solutionText: solutionHi,
        status: 'AI_DRAFT',
        provider: 'coarena',
        model,
        sourceHash,
        reviewerId: null,
        reviewedAt: null,
        reviewNote: null,
      },
    });

    return {
      ok: true,
      questionId,
      dryRun: false,
      translationId: saved.id,
      status: saved.status,
      sourceHash,
      mathVerified: true,
      translation: {
        textHi,
        options: translatedOptions,
        solutionHi,
      },
    };
  }

  /**
   * Returns paginated translation review queue ordered by Wave 2D priority:
   * SSC CGL/CHSL questions -> SSC solutions -> JEE/NEET/IAT -> remaining exams.
   */
  async getTranslationQueue(params: {
    priorityExam?: string | null;
    status?: TranslationStatus;
    page?: number;
    pageSize?: number;
  }) {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
    const examFilter = params.priorityExam?.trim().toLowerCase() || null;

    if (params.status === 'MISSING') {
      const candidates = await this.prisma.question.findMany({
        where: {
          textHi: null,
          ...(examFilter ? { exam: { slug: examFilter } } : {}),
          translations: { none: { language: 'HI' } },
        },
        include: {
          exam: { select: { id: true, slug: true, nameEn: true } },
          subject: { select: { id: true, slug: true, nameEn: true } },
        },
        take: 1000,
      });

      const prioritized = candidates
        .map((q) => ({
          questionId: q.id,
          refId: q.refId,
          status: 'MISSING' as const,
          examSlug: q.exam?.slug ?? null,
          examName: q.exam?.nameEn ?? null,
          subjectSlug: q.subject?.slug ?? null,
          textEn: q.textEn,
          hasSolutionEn: Boolean(q.solutionEn?.trim()),
          priority: getTranslationPriorityRank(q.exam?.slug, {
            hasTextHi: Boolean(q.textHi),
            hasSolutionEn: Boolean(q.solutionEn),
            hasSolutionHi: Boolean(q.solutionHi),
          }),
          createdAt: q.createdAt,
        }))
        .sort((a, b) => {
          if (a.priority.tier !== b.priority.tier) return a.priority.tier - b.priority.tier;
          if (a.priority.subRank !== b.priority.subRank) return a.priority.subRank - b.priority.subRank;
          return a.createdAt.getTime() - b.createdAt.getTime();
        });

      const total = prioritized.length;
      const items = prioritized.slice((page - 1) * pageSize, page * pageSize);
      return {
        items,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      };
    }

    const rows = await this.prisma.questionTranslation.findMany({
      where: {
        language: 'HI',
        ...(params.status ? { status: params.status } : {}),
        ...(examFilter ? { question: { exam: { slug: examFilter } } } : {}),
      },
      include: {
        question: {
          select: {
            id: true,
            refId: true,
            textEn: true,
            textHi: true,
            solutionEn: true,
            solutionHi: true,
            status: true,
            contentVerified: true,
            exam: { select: { id: true, slug: true, nameEn: true } },
            subject: { select: { id: true, slug: true, nameEn: true } },
          },
        },
      },
      take: 1000,
    });

    const prioritized = rows
      .map((row) => ({
        ...row,
        priority: getTranslationPriorityRank(row.question?.exam?.slug, {
          hasTextHi: Boolean(row.question?.textHi),
          hasSolutionEn: Boolean(row.question?.solutionEn),
          hasSolutionHi: Boolean(row.question?.solutionHi),
        }),
      }))
      .sort((a, b) => {
        if (a.priority.tier !== b.priority.tier) return a.priority.tier - b.priority.tier;
        if (a.priority.subRank !== b.priority.subRank) return a.priority.subRank - b.priority.subRank;
        return a.createdAt.getTime() - b.createdAt.getTime();
      });

    const total = prioritized.length;
    const items = prioritized.slice((page - 1) * pageSize, page * pageSize);

    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /**
   * Reviews a `QuestionTranslation` independently of `Question.status` / `contentVerified`.
   * Only `APPROVE` copies reviewed Hindi text onto `Question.textHi`, `QuestionOption.textHi`,
   * and `Question.solutionHi`.
   */
  async reviewTranslation(
    translationId: string,
    input: { action: 'APPROVE' | 'REJECT'; note?: string | null },
    actorOrAdminId: AuditActor | string,
  ) {
    const actor = toActor(actorOrAdminId);
    const translation = await this.prisma.questionTranslation.findUnique({
      where: { id: translationId },
      include: {
        question: {
          include: {
            options: { orderBy: { sortOrder: 'asc' } },
          },
        },
      },
    });
    if (!translation) throw new NotFoundException(`Translation ${translationId} not found`);

    const now = new Date();
    const note = input.note?.trim() || null;

    if (input.action === 'REJECT') {
      const updated = await this.prisma.questionTranslation.update({
        where: { id: translationId },
        data: {
          status: 'REJECTED',
          reviewerId: actor.id ?? null,
          reviewedAt: now,
          reviewNote: note,
        },
      });
      await this.audit.log(actor, {
        action: 'ai.translation.reject',
        entityType: 'QuestionTranslation',
        entityId: translationId,
        before: { status: translation.status },
        after: { status: 'REJECTED', reviewNote: note },
        meta: { questionId: translation.questionId },
      });
      return {
        ok: true,
        action: 'REJECT',
        translation: updated,
        questionId: translation.questionId,
      };
    }

    // Stale source protection when real SHA-256 sourceHash was recorded
    if (translation.question && /^[a-f0-9]{64}$/i.test(translation.sourceHash)) {
      const currentHash = computeCanonicalHash(translation.question.textEn);
      if (translation.sourceHash !== currentHash) {
        throw new BadRequestException(
          'English source text changed after this translation was generated; regenerate translation before approving',
        );
      }
    }

    const optionEntries = Array.isArray(translation.optionsJson)
      ? (translation.optionsJson as Array<{ label?: string; textHi?: string; text?: string }>)
          .map((o) => ({
            label: String(o?.label ?? '').trim().toUpperCase(),
            textHi: String(o?.textHi ?? o?.text ?? '').trim(),
          }))
          .filter((o) => o.label && o.textHi)
      : [];

    const result = await this.prisma.$transaction(async (tx) => {
      const updatedTranslation = await tx.questionTranslation.update({
        where: { id: translationId },
        data: {
          status: 'APPROVED',
          reviewerId: actor.id ?? null,
          reviewedAt: now,
          reviewNote: note,
        },
      });

      // CRITICAL GUARD: Copy ONLY Hindi text fields onto Question & QuestionOption;
      // NEVER modify Question.status or Question.contentVerified!
      await tx.question.update({
        where: { id: translation.questionId },
        data: {
          textHi: translation.text,
          ...(translation.solutionText !== null && translation.solutionText !== undefined
            ? { solutionHi: translation.solutionText }
            : {}),
        },
      });

      for (const opt of optionEntries) {
        await tx.questionOption.updateMany({
          where: { questionId: translation.questionId, label: opt.label },
          data: { textHi: opt.textHi },
        });
      }

      await this.audit.log(
        actor,
        {
          action: 'ai.translation.approve',
          entityType: 'QuestionTranslation',
          entityId: translationId,
          before: { status: translation.status },
          after: { status: 'APPROVED', reviewNote: note, copiedOptions: optionEntries.length },
          meta: { questionId: translation.questionId },
        },
        tx,
      );

      return updatedTranslation;
    });

    return {
      ok: true,
      action: 'APPROVE',
      translation: result,
      questionId: translation.questionId,
      copiedOptionsCount: optionEntries.length,
    };
  }

  /**
   * Finds canonical same-chapter/same-topic candidate questions and creates `QuestionRelation`
   * edges (`SIMILAR`, `PROGRESSIVE`, `PREREQUISITE`, `SAME_CONCEPT_DIFFERENT_PATTERN`).
   */
  async linkSimilarQuestions(
    questionId: string,
    options?: { maxLinks?: number; dryRun?: boolean },
  ): Promise<LinkRelationsResult> {
    const question = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: {
        subject: { select: { nameEn: true } },
        chapter: { select: { nameEn: true } },
        topic: { select: { nameEn: true } },
      },
    });
    if (!question) throw new NotFoundException(`Question ${questionId} not found`);

    const maxLinks = Math.min(10, Math.max(1, options?.maxLinks ?? 5));

    const scopeWhere = question.topicId
      ? { topicId: question.topicId }
      : question.chapterId
        ? { chapterId: question.chapterId }
        : { subjectId: question.subjectId };

    const candidates = await this.prisma.question.findMany({
      where: {
        id: { not: questionId },
        canonicalQuestionId: null,
        status: { not: 'REJECTED' },
        ...scopeWhere,
      },
      select: {
        id: true,
        difficulty: true,
        type: true,
        textEn: true,
        chapterId: true,
        topicId: true,
      },
      take: 25,
    });

    if (candidates.length === 0) {
      return {
        ok: true,
        questionId,
        dryRun: options?.dryRun ?? false,
        status: 'NO_CANDIDATES',
        createdCount: 0,
        relations: [],
      };
    }

    const system = `You are a curriculum graph architect for Testwise.
Given a target question and candidate canonical questions from the same chapter/topic, select up to ${maxLinks} meaningful pedagogical relations.
Allowed relationType values:
- SIMILAR: tests the same concept at similar difficulty
- PROGRESSIVE: tests the same concept at higher complexity/next step
- PREREQUISITE: tests foundational knowledge needed before the target question
- SAME_CONCEPT_DIFFERENT_PATTERN: same underlying principle framed differently
Only use candidate IDs provided in the list.
Output strictly JSON:
{
  "relations": [
    { "relatedQuestionId": "...", "relationType": "SIMILAR", "score": 0.91, "reason": "..." }
  ]
}`;

    const user = `Target Question (${question.difficulty}, ${question.type}, Topic: ${question.topic?.nameEn ?? question.chapter?.nameEn ?? question.subject?.nameEn ?? 'General'}):
${question.textEn.slice(0, 1200)}

Candidates:
${JSON.stringify(
  candidates.map((c) => ({
    id: c.id,
    difficulty: c.difficulty,
    type: c.type,
    textPreview: c.textEn.slice(0, 300),
  })),
)}`;

    const aiRes = await this.invokeAiJson<{
      relations?: Array<{
        relatedQuestionId?: string;
        relationType?: string;
        score?: number;
        reason?: string;
      }>;
    }>({ system, user, temperature: 0.1, maxTokens: 1500 });

    if (!aiRes.ok) {
      return {
        ok: false,
        questionId,
        dryRun: options?.dryRun ?? false,
        status: aiRes.status,
        reason: aiRes.reason,
        createdCount: 0,
        relations: [],
      };
    }

    const candidateIds = new Set(candidates.map((c) => c.id));
    const seen = new Set<string>();
    const validated: QuestionRelationProposal[] = [];

    for (const rel of aiRes.data.relations ?? []) {
      const relatedId = String(rel?.relatedQuestionId ?? '').trim();
      const relType = String(rel?.relationType ?? '').trim().toUpperCase() as QuestionRelationType;
      if (!relatedId || !candidateIds.has(relatedId) || relatedId === questionId) continue;
      if (!VALID_RELATION_TYPES.has(relType)) continue;
      const dedupeKey = `${relatedId}:${relType}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const rawScore = typeof rel.score === 'number' && Number.isFinite(rel.score) ? rel.score : 0.75;
      const score = Math.max(0, Math.min(1, Math.round(rawScore * 1000) / 1000));
      const reason = String(rel.reason ?? 'AI curriculum similarity link').trim().slice(0, 500);

      validated.push({ relatedQuestionId: relatedId, relationType: relType, score, reason });
      if (validated.length >= maxLinks) break;
    }

    if (!options?.dryRun) {
      for (const rel of validated) {
        await this.prisma.questionRelation.upsert({
          where: {
            questionId_relatedQuestionId_relationType: {
              questionId,
              relatedQuestionId: rel.relatedQuestionId,
              relationType: rel.relationType,
            },
          },
          create: {
            questionId,
            relatedQuestionId: rel.relatedQuestionId,
            relationType: rel.relationType,
            score: rel.score,
            reason: rel.reason,
          },
          update: {
            score: rel.score,
            reason: rel.reason,
          },
        });
      }
    }

    return {
      ok: true,
      questionId,
      dryRun: options?.dryRun ?? false,
      status: 'LINKED',
      createdCount: options?.dryRun ? 0 : validated.length,
      relations: validated,
    };
  }

  /** Batch classification runner. */
  async classifyBatch(questionIds: string[], dryRun = false) {
    const results: ClassificationProposal[] = [];
    for (const id of questionIds) {
      try {
        results.push(await this.classifyQuestion(id, { dryRun }));
      } catch (err) {
        results.push({
          ok: false,
          questionId: id,
          dryRun,
          status: 'ERROR',
          reason: err instanceof Error ? err.message : 'Classification failed',
        });
      }
    }
    return {
      total: results.length,
      succeeded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      dryRun,
      results,
    };
  }

  /** Batch rich solution generation runner (with answer-key challenge guard). */
  async generateSolutionsBatch(questionIds: string[], dryRun = false) {
    const results: RichSolutionResult[] = [];
    for (const id of questionIds) {
      try {
        results.push(await this.generateRichSolution(id, { dryRun }));
      } catch (err) {
        results.push({
          ok: false,
          questionId: id,
          dryRun,
          status: 'ERROR',
          reason: err instanceof Error ? err.message : 'Solution generation failed',
        });
      }
    }
    return {
      total: results.length,
      succeeded: results.filter((r) => r.ok && !r.disputed).length,
      disputed: results.filter((r) => r.disputed).length,
      failed: results.filter((r) => !r.ok).length,
      dryRun,
      results,
    };
  }

  /**
   * Batch Hindi translation runner obeying Wave 2D priority order
   * (SSC CGL/CHSL questions -> SSC solutions -> JEE/NEET/IAT -> remaining exams).
   */
  async translateBatch(params: {
    questionIds?: string[];
    priorityExam?: string | null;
    limit?: number;
    dryRun?: boolean;
  }) {
    const limit = Math.min(100, Math.max(1, params.limit ?? 20));
    const examFilter = params.priorityExam?.trim().toLowerCase() || null;

    let targetIds: string[];
    if (params.questionIds && params.questionIds.length > 0) {
      const qs = await this.prisma.question.findMany({
        where: {
          id: { in: params.questionIds },
          ...(examFilter ? { exam: { slug: examFilter } } : {}),
        },
        select: {
          id: true,
          textHi: true,
          solutionEn: true,
          solutionHi: true,
          exam: { select: { slug: true } },
        },
      });
      targetIds = qs
        .sort((a, b) => {
          const pa = getTranslationPriorityRank(a.exam?.slug, {
            hasTextHi: Boolean(a.textHi),
            hasSolutionEn: Boolean(a.solutionEn),
            hasSolutionHi: Boolean(a.solutionHi),
          });
          const pb = getTranslationPriorityRank(b.exam?.slug, {
            hasTextHi: Boolean(b.textHi),
            hasSolutionEn: Boolean(b.solutionEn),
            hasSolutionHi: Boolean(b.solutionHi),
          });
          if (pa.tier !== pb.tier) return pa.tier - pb.tier;
          return pa.subRank - pb.subRank;
        })
        .slice(0, limit)
        .map((q) => q.id);
    } else {
      const candidates = await this.prisma.question.findMany({
        where: {
          status: { not: 'REJECTED' },
          ...(examFilter ? { exam: { slug: examFilter } } : {}),
          OR: [{ textHi: null }, { solutionEn: { not: null }, solutionHi: null }],
        },
        select: {
          id: true,
          textHi: true,
          solutionEn: true,
          solutionHi: true,
          exam: { select: { slug: true } },
        },
        take: Math.max(limit * 5, 100),
      });
      targetIds = candidates
        .sort((a, b) => {
          const pa = getTranslationPriorityRank(a.exam?.slug, {
            hasTextHi: Boolean(a.textHi),
            hasSolutionEn: Boolean(a.solutionEn),
            hasSolutionHi: Boolean(a.solutionHi),
          });
          const pb = getTranslationPriorityRank(b.exam?.slug, {
            hasTextHi: Boolean(b.textHi),
            hasSolutionEn: Boolean(b.solutionEn),
            hasSolutionHi: Boolean(b.solutionHi),
          });
          if (pa.tier !== pb.tier) return pa.tier - pb.tier;
          return pa.subRank - pb.subRank;
        })
        .slice(0, limit)
        .map((q) => q.id);
    }

    const results: TranslationDraftResult[] = [];
    for (const id of targetIds) {
      try {
        results.push(await this.translateQuestionToHindi(id, { dryRun: params.dryRun }));
      } catch (err) {
        results.push({
          ok: false,
          questionId: id,
          dryRun: params.dryRun ?? false,
          status: 'ERROR',
          reason: err instanceof Error ? err.message : 'Translation failed',
        });
      }
    }

    return {
      total: results.length,
      succeeded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      dryRun: params.dryRun ?? false,
      results,
    };
  }
}
