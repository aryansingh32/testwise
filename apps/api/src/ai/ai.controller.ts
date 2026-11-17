import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  Permission,
  aiEnhanceQuestionSchema,
  aiExplainQuestionSchema,
  aiGenerateQuestionsSchema,
  type AiEnhanceQuestionInput,
  type AiExplainQuestionInput,
  type AiGenerateQuestionsInput,
} from '@testwise/shared';
import { AdminActor, AdminAuthGuard, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import type { AuditActor } from '../common/audit.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import { AiService } from './ai.service';

@Controller('v1/admin/ai')
@UseGuards(AdminAuthGuard)
export class AdminAiController {
  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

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
    @Body()
    body: {
      candidateName: string;
      flags: { type: string; severity: string; message?: string | null; count?: number }[];
      trustScore: number;
    },
  ) {
    if (!body || !Array.isArray(body.flags)) {
      throw new BadRequestException('flags array is required');
    }
    return this.ai.summarizeProctoringReview({
      candidateName: body.candidateName || 'Candidate',
      flags: body.flags,
      trustScore: body.trustScore ?? 100,
    });
  }
}

@Controller('v1/student/ai')
@UseGuards(UserAuthGuard)
export class StudentAiController {
  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('explain/:questionId')
  async explain(
    @Param('questionId') questionId: string,
    @Body(new ZodPipe(aiExplainQuestionSchema)) body: AiExplainQuestionInput,
  ) {
    const q = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: {
        options: { orderBy: { label: 'asc' } },
      },
    });
    if (!q) throw new NotFoundException('Question not found');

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
  async hint(
    @Param('questionId') questionId: string,
    @Body() body: { language?: 'EN' | 'HI' },
  ) {
    const q = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: {
        options: { orderBy: { label: 'asc' } },
      },
    });
    if (!q) throw new NotFoundException('Question not found');

    const lang = body.language || 'EN';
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
  async pageGuide(@Body() body: { page: string; language?: 'EN' | 'HI' }) {
    const lang = body.language || 'EN';
    return this.ai.generatePageGuide(body.page || 'home', lang);
  }
}
