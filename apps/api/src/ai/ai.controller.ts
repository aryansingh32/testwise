import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { User } from '@prisma/client';
import { z } from 'zod';
import {
  PET_PAGE_REGISTRY,
  Permission,
  aiEnhanceQuestionSchema,
  aiExplainQuestionSchema,
  aiGenerateQuestionsSchema,
  resolvePetPageEntry,
  type AiEnhanceQuestionInput,
  type AiExplainQuestionInput,
  type AiGenerateQuestionsInput,
} from '@testwise/shared';
import { AdminActor, AdminAuthGuard, CurrentUser, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import type { AuditActor } from '../common/audit.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import { AiEnrichmentService } from './ai-enrichment.service';
import { AiService } from './ai.service';

const proctoringSummarySchema = z.object({
  candidateName: z.string().trim().min(1).max(80).default('Candidate'),
  flags: z
    .array(
      z.object({
        type: z.string().trim().min(1).max(80),
        severity: z.string().trim().min(1).max(32),
        message: z.string().trim().max(400).optional().nullable(),
        count: z.number().int().min(0).max(10_000).optional(),
      }),
    )
    .max(200),
  trustScore: z.number().min(0).max(100).default(100),
});

const studentHintSchema = z.object({
  language: z.enum(['EN', 'HI']).default('EN'),
});

const PET_PAGE_KEYS = new Set(PET_PAGE_REGISTRY.map((p) => p.pageKey));

export const studentPageGuideSchema = z.object({
  page: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .default('home')
    .transform((v) => (v.startsWith('/') ? (resolvePetPageEntry(v)?.pageKey ?? v) : v))
    .refine((v) => PET_PAGE_KEYS.has(v), {
      message: 'Unsupported page key',
    }),
  language: z.enum(['EN', 'HI']).default('EN'),
});

export const classifyBatchSchema = z.object({
  questionIds: z.array(z.string().trim().min(1)).min(1).max(100),
  dryRun: z.boolean().default(false),
});

export const solutionsBatchSchema = z.object({
  questionIds: z.array(z.string().trim().min(1)).min(1).max(50),
  dryRun: z.boolean().default(false),
});

export const translateBatchSchema = z.object({
  questionIds: z.array(z.string().trim().min(1)).max(100).optional(),
  priorityExam: z.string().trim().min(1).max(80).optional().nullable(),
  limit: z.number().int().min(1).max(100).default(20),
  dryRun: z.boolean().default(false),
});

export const translationQueueQuerySchema = z.object({
  priorityExam: z.string().trim().min(1).max(80).optional(),
  status: z.enum(['MISSING', 'AI_DRAFT', 'IN_REVIEW', 'REVIEWED', 'APPROVED', 'REJECTED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const reviewTranslationSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(1000).optional().nullable(),
});

export const linkRelationsSchema = z
  .object({
    maxLinks: z.number().int().min(1).max(10).default(5),
    dryRun: z.boolean().default(false),
  })
  .default({ maxLinks: 5, dryRun: false });

@Controller('v1/admin/ai')
@UseGuards(AdminAuthGuard)
export class AdminAiController {
  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly enrichment?: AiEnrichmentService,
  ) {}

  private getEnrichment(): AiEnrichmentService {
    if (!this.enrichment) {
      throw new ServiceUnavailableException('AI enrichment service is unavailable');
    }
    return this.enrichment;
  }

  @Get('models')
  @RequirePermission(Permission.CONTENT_READ)
  async models() {
    return this.ai.listModels();
  }

  @Post('generate-questions')
  @RequirePermission(Permission.CONTENT_WRITE)
  async generateQuestions(
    @Body(new ZodPipe(aiGenerateQuestionsSchema)) body: AiGenerateQuestionsInput,
    @AdminActor() actor: AuditActor,
  ) {
    const subject = await this.prisma.subject.findUnique({ where: { id: body.subjectId } });
    if (!subject) throw new BadRequestException(`Subject ${body.subjectId} not found`);

    let topicName: string | null = null;
    if (body.topicId) {
      const topic = await this.prisma.topic.findUnique({ where: { id: body.topicId } });
      topicName = topic?.nameEn ?? null;
    }

    let examName: string | null = null;
    if (body.examId) {
      const exam = await this.prisma.exam.findUnique({ where: { id: body.examId } });
      examName = exam?.nameEn ?? null;
    }

    const questions = await this.ai.generateQuestions({
      examName,
      subjectName: subject.nameEn,
      topicName,
      classLevel: body.classLevel,
      difficulty: body.difficulty,
      type: body.type,
      count: body.count,
      instructions: body.instructions,
      language: body.language,
    });

    await this.audit.log(actor, {
      action: 'ai.generate_questions',
      entityType: 'Question',
      meta: {
        subjectId: body.subjectId,
        topicId: body.topicId,
        count: questions.length,
      },
    });

    return {
      count: questions.length,
      questions,
    };
  }

  @Post('enhance-question')
  @RequirePermission(Permission.CONTENT_WRITE)
  async enhanceQuestion(
    @Body(new ZodPipe(aiEnhanceQuestionSchema)) body: AiEnhanceQuestionInput,
  ) {
    return this.ai.enhanceQuestion({
      textEn: body.textEn,
      subjectName: body.subjectName,
      topicName: body.topicName,
      difficulty: body.difficulty,
    });
  }

  @Post('proctoring-summary')
  @RequirePermission(Permission.PROCTOR_VIEW)
  async proctoringSummary(
    @Body(new ZodPipe(proctoringSummarySchema)) body: z.infer<typeof proctoringSummarySchema>,
  ) {
    return this.ai.summarizeProctoringReview({
      candidateName: body.candidateName,
      flags: body.flags,
      trustScore: body.trustScore,
    });
  }

  @Post('classify-batch')
  @RequirePermission(Permission.CONTENT_WRITE)
  async classifyBatch(
    @Body(new ZodPipe(classifyBatchSchema)) body: z.infer<typeof classifyBatchSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const result = await this.getEnrichment().classifyBatch(body.questionIds, body.dryRun);
    await this.audit.log(actor, {
      action: 'ai.classify_batch',
      entityType: 'QuestionClassification',
      meta: {
        total: result.total,
        succeeded: result.succeeded,
        failed: result.failed,
        dryRun: body.dryRun,
      },
    });
    return result;
  }

  @Post('solutions-batch')
  @RequirePermission(Permission.CONTENT_WRITE)
  async solutionsBatch(
    @Body(new ZodPipe(solutionsBatchSchema)) body: z.infer<typeof solutionsBatchSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const result = await this.getEnrichment().generateSolutionsBatch(body.questionIds, body.dryRun);
    await this.audit.log(actor, {
      action: 'ai.solutions_batch',
      entityType: 'Question',
      meta: {
        total: result.total,
        succeeded: result.succeeded,
        disputed: result.disputed,
        failed: result.failed,
        dryRun: body.dryRun,
      },
    });
    return result;
  }

  @Post('translate-batch')
  @RequirePermission(Permission.CONTENT_WRITE)
  async translateBatch(
    @Body(new ZodPipe(translateBatchSchema)) body: z.infer<typeof translateBatchSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const result = await this.getEnrichment().translateBatch({
      questionIds: body.questionIds,
      priorityExam: body.priorityExam,
      limit: body.limit,
      dryRun: body.dryRun,
    });
    await this.audit.log(actor, {
      action: 'ai.translate_batch',
      entityType: 'QuestionTranslation',
      meta: {
        priorityExam: body.priorityExam ?? null,
        total: result.total,
        succeeded: result.succeeded,
        failed: result.failed,
        dryRun: body.dryRun,
      },
    });
    return result;
  }

  @Get('translations')
  @RequirePermission(Permission.CONTENT_READ)
  async getTranslationQueue(
    @Query(new ZodPipe(translationQueueQuerySchema)) query: z.infer<typeof translationQueueQuerySchema>,
  ) {
    return this.getEnrichment().getTranslationQueue({
      priorityExam: query.priorityExam,
      status: query.status,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  @Post('translations/:id/review')
  @RequirePermission(Permission.CONTENT_REVIEW)
  async reviewTranslation(
    @Param('id') id: string,
    @Body(new ZodPipe(reviewTranslationSchema)) body: z.infer<typeof reviewTranslationSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.getEnrichment().reviewTranslation(id, body, actor);
  }

  @Post('link-relations/:id')
  @RequirePermission(Permission.CONTENT_WRITE)
  async linkRelations(
    @Param('id') id: string,
    @Body(new ZodPipe(linkRelationsSchema)) body: z.infer<typeof linkRelationsSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const result = await this.getEnrichment().linkSimilarQuestions(id, {
      maxLinks: body.maxLinks,
      dryRun: body.dryRun,
    });
    await this.audit.log(actor, {
      action: 'ai.link_relations',
      entityType: 'QuestionRelation',
      entityId: id,
      meta: {
        createdCount: result.createdCount,
        dryRun: body.dryRun,
      },
    });
    return result;
  }
}

function paperContainsQuestion(paper: unknown, questionId: string): boolean {
  if (!paper || typeof paper !== 'object') return false;
  const qs = (paper as { questions?: { id?: string; questionId?: string }[] }).questions;
  return Array.isArray(qs) && qs.some((q) => q.id === questionId || q.questionId === questionId);
}

@Controller('v1/student/ai')
@UseGuards(UserAuthGuard)
export class StudentAiController {
  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
  ) {}

  private async assertQuestionAccess(userId: string, questionId: string, mode: 'explain' | 'hint') {
    const q = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: { options: { orderBy: { label: 'asc' } } },
    });
    if (!q || q.status !== 'APPROVED') throw new NotFoundException('Question not found');

    const now = new Date();
    const openAttempts = await this.prisma.attempt.findMany({
      where: { userId, status: 'IN_PROGRESS', deadlineAt: { gt: now } },
      select: { tournamentId: true, paper: true },
      take: 10,
    });
    for (const a of openAttempts) {
      if (paperContainsQuestion(a.paper, questionId)) {
        if (mode === 'explain' || a.tournamentId !== null) {
          throw new ForbiddenException(
            mode === 'explain'
              ? 'AI explanations unlock once you submit this test'
              : 'Hints are disabled during live tournament exams',
          );
        }
        return q; // Practice IN_PROGRESS hint allowed
      }
    }

    const recentSubmitted = await this.prisma.attempt.findMany({
      where: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
      select: { paper: true },
      orderBy: { submittedAt: 'desc' },
      take: 50,
    });
    if (recentSubmitted.some((a) => paperContainsQuestion(a.paper, questionId))) return q;

    const testAccess = await this.prisma.testQuestion.findFirst({
      where: {
        questionId,
        test: {
          status: 'PUBLISHED',
          series: {
            some: {
              series: { status: 'PUBLISHED' },
              OR: [
                { freePreview: true },
                { series: { enrollments: { some: { userId, revokedAt: null, expiresAt: { gt: now } } } } },
              ],
            },
          },
        },
      },
      select: { id: true },
    });
    if (!testAccess) {
      throw new ForbiddenException('Unlock or complete a test containing this question first');
    }
    return q;
  }

  @Post('explain/:questionId')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async explain(
    @CurrentUser() user: User,
    @Param('questionId') questionId: string,
    @Body(new ZodPipe(aiExplainQuestionSchema)) body: AiExplainQuestionInput,
  ) {
    const q = await this.assertQuestionAccess(user.id, questionId, 'explain');

    const options = q.options.map((o) => ({
      label: o.label,
      text: body.language === 'HI' && o.textHi ? o.textHi : o.textEn,
    }));

    const questionText = body.language === 'HI' && q.textHi ? q.textHi : q.textEn;
    const officialSolution = body.language === 'HI' && q.solutionHi ? q.solutionHi : q.solutionEn;

    return this.ai.explainQuestion({
      questionText,
      options,
      correctLabels: q.correctLabels,
      officialSolution,
      selectedLabel: body.selectedLabel,
      language: body.language,
    });
  }

  @Post('hint/:questionId')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async hint(
    @CurrentUser() user: User,
    @Param('questionId') questionId: string,
    @Body(new ZodPipe(studentHintSchema)) body: z.infer<typeof studentHintSchema>,
  ) {
    const q = await this.assertQuestionAccess(user.id, questionId, 'hint');

    const lang = body.language;
    const options = q.options.map((o) => ({
      label: o.label,
      text: lang === 'HI' && o.textHi ? o.textHi : o.textEn,
    }));

    const questionText = lang === 'HI' && q.textHi ? q.textHi : q.textEn;

    return this.ai.generateHint({
      questionText,
      options,
      language: lang,
    });
  }

  @Post('page-guide')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async pageGuide(@Body(new ZodPipe(studentPageGuideSchema)) body: z.infer<typeof studentPageGuideSchema>) {
    return this.ai.generatePageGuide(body.page, body.language);
  }
}
