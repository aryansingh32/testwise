import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { User } from '@prisma/client';
import {
  practiceAnswerSubmitSchema,
  practiceSessionCreateSchema,
  questionBookmarkSchema,
  questionErrorReportCreateSchema,
  type PracticeAnswerSubmitInput,
  type PracticeSessionCreateInput,
  type QuestionBookmarkInput,
  type QuestionErrorReportCreateInput,
} from '@testwise/shared';
import { z } from 'zod';
import { CurrentUser, UserAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { IntelligenceService } from './intelligence.service';
import { type ExplorerStatusFilter, PracticeService } from './practice.service';

export const practiceHintSchema = z.object({
  questionId: z.string().min(1),
  level: z.number().int().min(1).max(3).optional(),
});
export type PracticeHintInput = z.infer<typeof practiceHintSchema>;

const boolQuery = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1');

export const practiceExplorerQuerySchema = z.object({
  examId: z.string().trim().min(1).optional(),
  subjectId: z.string().trim().min(1).optional(),
  chapterId: z.string().trim().min(1).optional(),
  topicId: z.string().trim().min(1).optional(),
  subtopicId: z.string().trim().min(1).optional(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional(),
  examYear: z.coerce.number().int().min(1980).max(2035).optional(),
  paperName: z.string().trim().max(120).optional(),
  statusFilter: z.enum(['ALL', 'UNATTEMPTED', 'ATTEMPTED', 'CORRECT', 'INCORRECT', 'BOOKMARKED']).optional(),
  solutionAvailable: boolQuery,
  bilingualOnly: boolQuery,
  hasShortcut: boolQuery,
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const practiceLibraryQuerySchema = z.object({
  tab: z.enum(['bookmarked', 'incorrect', 'skipped', 'difficult', 'notes', 'history']).default('bookmarked'),
  examId: z.string().trim().min(1).optional(),
  subjectId: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

@Controller('v1/practice')
@UseGuards(UserAuthGuard)
export class PracticeController {
  constructor(
    private readonly practice: PracticeService,
    private readonly intelligence: IntelligenceService,
  ) {}

  @Get('browse')
  browse(@CurrentUser() u: User, @Query('examId') examId?: string) {
    return this.practice.browse(u.id, examId);
  }

  @Get('for-you')
  forYou(@CurrentUser() u: User, @Query('examId') examId?: string) {
    return this.practice.forYou(u.id, examId);
  }

  @Get('questions')
  exploreQuestions(
    @CurrentUser() u: User,
    @Query(new ZodPipe(practiceExplorerQuerySchema)) q: z.infer<typeof practiceExplorerQuerySchema>,
  ) {
    return this.practice.exploreQuestions(u.id, {
      examId: q.examId,
      subjectId: q.subjectId,
      chapterId: q.chapterId,
      topicId: q.topicId,
      subtopicId: q.subtopicId,
      difficulty: q.difficulty,
      examYear: q.examYear,
      paperName: q.paperName,
      statusFilter: q.statusFilter as ExplorerStatusFilter | undefined,
      solutionAvailable: q.solutionAvailable,
      bilingualOnly: q.bilingualOnly,
      hasShortcut: q.hasShortcut,
      q: q.q,
      page: q.page,
      pageSize: q.pageSize ?? q.limit,
    });
  }

  @Get('library')
  library(
    @CurrentUser() u: User,
    @Query(new ZodPipe(practiceLibraryQuerySchema)) q: z.infer<typeof practiceLibraryQuerySchema>,
  ) {
    return this.practice.library(u.id, {
      tab: q.tab,
      examId: q.examId,
      subjectId: q.subjectId,
      page: q.page,
      pageSize: q.pageSize ?? q.limit,
    });
  }

  @Post('bookmarks/:questionId')
  @HttpCode(200)
  addBookmark(
    @CurrentUser() u: User,
    @Param('questionId') questionId: string,
    @Body(new ZodPipe(questionBookmarkSchema.default({}))) body: QuestionBookmarkInput,
  ) {
    return this.practice.addBookmark(u.id, questionId, body?.note);
  }

  @Delete('bookmarks/:questionId')
  removeBookmark(@CurrentUser() u: User, @Param('questionId') questionId: string) {
    return this.practice.removeBookmark(u.id, questionId);
  }

  @Post('questions/:questionId/report')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  reportQuestionError(
    @CurrentUser() u: User,
    @Param('questionId') questionId: string,
    @Body(new ZodPipe(questionErrorReportCreateSchema)) body: QuestionErrorReportCreateInput,
  ) {
    return this.practice.reportQuestionError(u.id, questionId, body);
  }

  @Get('questions/:id/related')
  relatedQuestions(
    @CurrentUser() u: User,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : undefined;
    return this.intelligence.relatedQuestions(id, u.id, Number.isFinite(parsedLimit) ? parsedLimit : undefined);
  }

  @Get('exams/:examId/intelligence')
  examIntelligence(@CurrentUser() u: User, @Param('examId') examId: string) {
    return this.intelligence.examIntelligence(examId, u.id);
  }

  @Post('sessions')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  createSession(
    @CurrentUser() u: User,
    @Body(new ZodPipe(practiceSessionCreateSchema)) body: PracticeSessionCreateInput,
  ) {
    return this.practice.createSession(u.id, body);
  }

  @Get('sessions/:id')
  getSession(@CurrentUser() u: User, @Param('id') id: string) {
    return this.practice.getSession(id, u.id);
  }

  @Post('sessions/:id/hint')
  @HttpCode(200)
  getHint(
    @CurrentUser() u: User,
    @Param('id') id: string,
    @Body(new ZodPipe(practiceHintSchema)) body: PracticeHintInput,
  ) {
    return this.practice.getHint(id, u.id, body);
  }

  @Post('sessions/:id/answer')
  @HttpCode(200)
  submitAnswer(
    @CurrentUser() u: User,
    @Param('id') id: string,
    @Body(new ZodPipe(practiceAnswerSubmitSchema)) body: PracticeAnswerSubmitInput,
  ) {
    return this.practice.submitAnswer(id, u.id, body);
  }

  @Post('sessions/:id/complete')
  @HttpCode(200)
  completeSession(@CurrentUser() u: User, @Param('id') id: string) {
    return this.practice.completeSession(id, u.id);
  }
}
