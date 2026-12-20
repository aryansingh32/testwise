import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import type {
  AdminUser,
  ClassificationStatus,
  ErrorReportStatus,
  LicenceStatus,
  QuestionStatus,
  TranslationStatus,
} from '@prisma/client';
import {
  contentBlockSchema,
  Permission,
  questionErrorReportResolveSchema,
  questionPassageSchema,
  questionRelationSchema,
  questionReviewSchema,
  questionSchema,
  questionSourceUpsertSchema,
  solutionDetailsSchema,
  type QuestionErrorReportResolveInput,
  type QuestionPassageInput,
  type QuestionSourceUpsertInput,
} from '@testwise/shared';
import type { Response } from 'express';
import { parsePaging } from '../common/pagination';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, CurrentAdmin, RequirePermission } from '../common/auth.guards';
import type { AuditActor } from '../common/audit.service';
import { StorageService } from '../common/storage.service';
import { ZodPipe } from '../common/zod.pipe';
import { ImportService } from './import.service';
import { QuestionsService, type ExtendedQuestionInput } from './questions.service';

type UploadedBlob = { originalname: string; buffer: Buffer; size: number };

const bulkReviewSchema = questionReviewSchema.extend({ ids: z.array(z.string()).min(1).max(500) });

const bulkLicenceSchema = z
  .object({
    ids: z.array(z.string().min(1)).min(1).max(500),
    licenceStatus: z.enum(['UNVERIFIED', 'PENDING_REVIEW', 'CLEARED', 'RESTRICTED', 'OWNED']).optional(),
    contentVerified: z.boolean().optional(),
    licence: z.string().trim().max(200).optional().nullable(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.licenceStatus !== undefined || v.contentVerified !== undefined || v.licence !== undefined, {
    message: 'Specify licenceStatus, contentVerified, or licence',
  });

const bulkClassifySchema = z
  .object({
    classificationIds: z.array(z.string().min(1)).max(500).optional(),
    questionIds: z.array(z.string().min(1)).max(500).optional(),
    examId: z.string().optional().nullable(),
    subjectId: z.string().min(1).optional(),
    chapterId: z.string().optional().nullable(),
    topicId: z.string().optional().nullable(),
    subtopicId: z.string().optional().nullable(),
    syllabusNodeId: z.string().optional().nullable(),
    status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).default('VERIFIED'),
    isPrimary: z.boolean().optional(),
    syncPrimaryQuestionColumns: z.boolean().default(true),
  })
  .refine((v) => (v.classificationIds?.length ?? 0) > 0 || (v.questionIds?.length ?? 0) > 0, {
    message: 'Provide classificationIds or questionIds',
  });

const mergeDuplicatesSchema = z.object({
  canonicalId: z.string().min(1),
  duplicateIds: z.array(z.string().min(1)).min(1).max(50),
  retireDuplicates: z.boolean().default(true),
});

const resolveDuplicatesSchema = z.object({
  action: z.enum(['MERGE', 'MARK_DISTINCT', 'UNLINK']),
  canonicalId: z.string().min(1).optional(),
  duplicateIds: z.array(z.string().min(1)).max(50).optional(),
  questionIds: z.array(z.string().min(1)).max(50).optional(),
  retireDuplicates: z.boolean().default(true),
});

const questionPassageUpdateSchema = questionPassageSchema.partial();

const questionRelationBodySchema = questionRelationSchema.extend({
  questionId: z.string().min(1).optional(),
});

const adminQuestionExtrasSchema = z.object({
  classifications: z
    .array(
      z.object({
        examId: z.string().optional().nullable(),
        subjectId: z.string().min(1),
        chapterId: z.string().optional().nullable(),
        topicId: z.string().optional().nullable(),
        subtopicId: z.string().optional().nullable(),
        syllabusNodeId: z.string().optional().nullable(),
        isPrimary: z.boolean().optional(),
        confidence: z.number().min(0).max(1).optional(),
        method: z.enum(['SOURCE_METADATA', 'RULE', 'AI', 'HUMAN']).optional(),
        evidence: z.string().max(1000).optional().nullable(),
        status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
      }),
    )
    .max(50)
    .optional(),
  sources: z
    .array(
      z.object({
        examSlug: z.string().min(1).max(60),
        rawSubject: z.string().max(200).optional().nullable(),
        rawChapter: z.string().max(200).optional().nullable(),
        rawTopic: z.string().max(200).optional().nullable(),
        rawSubtopic: z.string().max(200).optional().nullable(),
        paperName: z.string().max(200).optional().nullable(),
        examYear: z.number().int().min(1950).max(2035).optional().nullable(),
        shiftLabel: z.string().max(100).optional().nullable(),
        sourceUrl: z.string().max(1000).optional().nullable(),
        sourceQuestionId: z.string().min(1).max(200),
        datasetName: z.string().max(200).optional().nullable(),
        datasetSha256: z.string().max(128).optional().nullable(),
        licenceName: z.string().max(200).optional().nullable(),
        licenceUrl: z.string().max(1000).optional().nullable(),
        originalAnswerRaw: z.string().max(500).optional().nullable(),
      }),
    )
    .max(20)
    .optional(),
  assets: z
    .array(
      z.object({
        optionId: z.string().optional().nullable(),
        passageId: z.string().optional().nullable(),
        kind: z.enum(['QUESTION', 'SOLUTION', 'OPTION', 'PASSAGE']),
        position: z.number().int().min(0).optional(),
        sha256: z.string().min(1).max(128),
        mimeType: z.string().min(1).max(100),
        width: z.number().int().positive().optional().nullable(),
        height: z.number().int().positive().optional().nullable(),
        byteSize: z.number().int().min(0).optional(),
        storageKey: z.string().min(1).max(500),
        url: z.string().min(1).max(1000),
        sourceUrl: z.string().max(1000).optional().nullable(),
        altText: z.string().max(300).optional().nullable(),
        status: z.enum(['VERIFIED', 'PENDING', 'FAILED']).optional(),
      }),
    )
    .max(50)
    .optional(),
  translations: z
    .array(
      z.object({
        language: z.enum(['EN', 'HI']),
        text: z.string().trim().min(1).max(20000),
        contentBlocks: z.array(contentBlockSchema).optional().nullable(),
        optionsJson: z.unknown().optional(),
        solutionText: z.string().max(20000).optional().nullable(),
        solutionBlocks: z.array(contentBlockSchema).optional().nullable(),
        solutionDetails: solutionDetailsSchema.optional().nullable(),
        status: z.enum(['MISSING', 'AI_DRAFT', 'IN_REVIEW', 'REVIEWED', 'APPROVED', 'REJECTED']).optional(),
        provider: z.string().max(100).optional().nullable(),
        model: z.string().max(100).optional().nullable(),
        sourceHash: z.string().max(128).optional(),
        reviewNote: z.string().max(1000).optional().nullable(),
      }),
    )
    .max(10)
    .optional(),
  relations: z
    .array(
      z.object({
        relatedQuestionId: z.string().min(1),
        relationType: z.enum(['SIMILAR', 'PREREQUISITE', 'SAME_CONCEPT_DIFFERENT_PATTERN', 'PROGRESSIVE']),
        score: z.number().min(0).max(1).optional(),
        reason: z.string().trim().max(300).optional().nullable(),
      }),
    )
    .max(50)
    .optional(),
});

const adminQuestionInputSchema = questionSchema.and(adminQuestionExtrasSchema);

function parseOptionalBool(value?: string): boolean | undefined {
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

@Controller('v1/admin/questions')
@UseGuards(AdminAuthGuard)
export class AdminQuestionsController {
  constructor(
    private readonly questions: QuestionsService,
    private readonly imports: ImportService,
    private readonly storage: StorageService,
  ) {}

  // ----- Bulk import (declared before :id routes)

  @Get('import/template')
  @RequirePermission(Permission.CONTENT_WRITE)
  async template(@Query('format') format: string, @Res() res: Response) {
    const fmt = format === 'csv' ? 'csv' : 'xlsx';
    const buf = await this.imports.template(fmt);
    res.setHeader(
      'Content-Type',
      fmt === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="testwise-questions-template.${fmt}"`);
    res.send(buf);
  }

  @Get('import')
  @RequirePermission(Permission.CONTENT_READ)
  importList() {
    return this.imports.list();
  }

  @Get('import/:id')
  @RequirePermission(Permission.CONTENT_READ)
  importGet(@Param('id') id: string) {
    return this.imports.get(id);
  }

  @Post('import/validate')
  @RequirePermission(Permission.CONTENT_WRITE)
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'file', maxCount: 1 }, { name: 'images', maxCount: 1 }], {
      limits: { fileSize: 50 * 1024 * 1024 },
    }),
  )
  importValidate(@UploadedFiles() files: { file?: UploadedBlob[]; images?: UploadedBlob[] }, @AdminActor() actor: AuditActor) {
    const file = files?.file?.[0];
    if (!file) throw new BadRequestException('Attach the question sheet as "file"');
    return this.imports.validate(file, files.images?.[0], actor);
  }

  @Post('import/:id/commit')
  @RequirePermission(Permission.CONTENT_WRITE)
  importCommit(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.imports.commit(id, actor);
  }

  @Post('import/:id/rollback')
  @RequirePermission(Permission.CONTENT_WRITE)
  importRollback(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.imports.rollback(id, actor);
  }

  // ----- Images for the manual editor

  @Post('images')
  @RequirePermission(Permission.CONTENT_WRITE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadImage(@UploadedFile() file: UploadedBlob | undefined) {
    if (!file) throw new BadRequestException('Attach an image as "file"');
    return { url: await this.storage.saveImage(file.originalname, file.buffer, 'questions') };
  }

  // ----- Question Bank Manager KPIs, Duplicates, Analytics, Passages, Error Reports (declared before :id routes)

  @Get('summary')
  @RequirePermission(Permission.CONTENT_READ)
  summary() {
    return this.questions.summary();
  }

  @Get('duplicates')
  @RequirePermission(Permission.CONTENT_READ)
  duplicates(@Query('mode') mode?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    const pg = parsePaging(page, pageSize, { defaultSize: 20, maxSize: 50 });
    return this.questions.duplicates({ mode, page: pg.page, pageSize: pg.pageSize });
  }

  @Post('duplicates/merge')
  @RequirePermission(Permission.CONTENT_WRITE)
  mergeDuplicates(@Body(new ZodPipe(mergeDuplicatesSchema)) body: z.infer<typeof mergeDuplicatesSchema>, @AdminActor() actor: AuditActor) {
    return this.questions.mergeDuplicates(body, actor);
  }

  @Post('duplicates/resolve')
  @RequirePermission(Permission.CONTENT_WRITE)
  resolveDuplicates(@Body(new ZodPipe(resolveDuplicatesSchema)) body: z.infer<typeof resolveDuplicatesSchema>, @AdminActor() actor: AuditActor) {
    return this.questions.resolveDuplicates(body, actor);
  }

  @Get('analytics')
  @RequirePermission(Permission.CONTENT_READ)
  analytics(
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('minAttempts') minAttempts?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedMin = minAttempts ? Number(minAttempts) : undefined;
    const parsedLimit = limit ? Number(limit) : undefined;
    return this.questions.analytics({
      examId,
      subjectId,
      minAttempts: parsedMin && Number.isFinite(parsedMin) ? Math.trunc(parsedMin) : undefined,
      limit: parsedLimit && Number.isFinite(parsedLimit) ? Math.trunc(parsedLimit) : undefined,
    });
  }

  @Get('passages')
  @RequirePermission(Permission.CONTENT_READ)
  listPassages(
    @Query('q') q?: string,
    @Query('subjectId') subjectId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const pg = parsePaging(page, pageSize);
    return this.questions.listPassages({ q, subjectId, page: pg.page, pageSize: pg.pageSize });
  }

  @Get('passages/:passageId')
  @RequirePermission(Permission.CONTENT_READ)
  getPassage(@Param('passageId') passageId: string) {
    return this.questions.getPassage(passageId);
  }

  @Post('passages')
  @RequirePermission(Permission.CONTENT_WRITE)
  createPassage(@Body(new ZodPipe(questionPassageSchema)) body: QuestionPassageInput, @AdminActor() actor: AuditActor) {
    return this.questions.createPassage(body, actor);
  }

  @Put('passages/:passageId')
  @RequirePermission(Permission.CONTENT_WRITE)
  updatePassage(
    @Param('passageId') passageId: string,
    @Body(new ZodPipe(questionPassageUpdateSchema)) body: Partial<QuestionPassageInput>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.questions.updatePassage(passageId, body, actor);
  }

  @Delete('passages/:passageId')
  @RequirePermission(Permission.CONTENT_WRITE)
  deletePassage(@Param('passageId') passageId: string, @AdminActor() actor: AuditActor) {
    return this.questions.deletePassage(passageId, actor);
  }

  @Get('error-reports')
  @RequirePermission(Permission.CONTENT_READ)
  listErrorReports(
    @Query('status') status?: ErrorReportStatus,
    @Query('questionId') questionId?: string,
    @Query('reasonCode') reasonCode?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const pg = parsePaging(page, pageSize);
    return this.questions.listErrorReports({ status, questionId, reasonCode, q, page: pg.page, pageSize: pg.pageSize });
  }

  @Post('error-reports/:reportId/resolve')
  @RequirePermission(Permission.CONTENT_WRITE)
  resolveErrorReport(
    @Param('reportId') reportId: string,
    @Body(new ZodPipe(questionErrorReportResolveSchema)) body: QuestionErrorReportResolveInput,
    @AdminActor() actor: AuditActor,
  ) {
    return this.questions.resolveErrorReport(reportId, body, actor);
  }

  // ----- Bulk operations & List

  @Post('bulk-licence')
  @RequirePermission(Permission.CONTENT_REVIEW)
  bulkLicence(@Body(new ZodPipe(bulkLicenceSchema)) body: z.infer<typeof bulkLicenceSchema>, @AdminActor() actor: AuditActor) {
    return this.questions.bulkLicence(body, actor);
  }

  @Post('bulk-classify')
  @RequirePermission(Permission.CONTENT_WRITE)
  bulkClassify(@Body(new ZodPipe(bulkClassifySchema)) body: z.infer<typeof bulkClassifySchema>, @AdminActor() actor: AuditActor) {
    return this.questions.bulkClassify(body, actor);
  }

  @Post('review')
  @RequirePermission(Permission.CONTENT_REVIEW)
  bulkReview(@Body(new ZodPipe(bulkReviewSchema)) body: z.infer<typeof bulkReviewSchema>, @CurrentAdmin() admin: AdminUser, @AdminActor() actor: AuditActor) {
    return this.questions.bulkReview(body.ids, body.action, body.note, admin, actor);
  }

  @Get()
  @RequirePermission(Permission.CONTENT_READ)
  list(
    @Query('q') q?: string,
    @Query('status') status?: QuestionStatus,
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('chapterId') chapterId?: string,
    @Query('topicId') topicId?: string,
    @Query('subtopicId') subtopicId?: string,
    @Query('difficulty') difficulty?: string,
    @Query('type') type?: string,
    @Query('licenceStatus') licenceStatus?: LicenceStatus,
    @Query('contentVerified') contentVerified?: string,
    @Query('publishEligible') publishEligible?: string,
    @Query('hasSolution') hasSolution?: string,
    @Query('missingHindi') missingHindi?: string,
    @Query('translationStatus') translationStatus?: TranslationStatus,
    @Query('classificationStatus') classificationStatus?: ClassificationStatus,
    @Query('hasImages') hasImages?: string,
    @Query('examYear') examYear?: string,
    @Query('paperName') paperName?: string,
    @Query('importBatchId') importBatchId?: string,
    @Query('importJobId') importJobId?: string,
    @Query('cursor') cursor?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const pg = parsePaging(page, pageSize);
    let parsedExamYear: number | undefined;
    if (examYear !== undefined && examYear !== '') {
      const n = Number(examYear);
      if (!Number.isInteger(n) || n < 1950 || n > 2035) {
        throw new BadRequestException('examYear must be an integer between 1950 and 2035');
      }
      parsedExamYear = n;
    }
    return this.questions.list({
      q,
      status,
      examId,
      subjectId,
      chapterId,
      topicId,
      subtopicId,
      difficulty,
      type,
      licenceStatus,
      contentVerified: parseOptionalBool(contentVerified),
      publishEligible: parseOptionalBool(publishEligible),
      hasSolution: parseOptionalBool(hasSolution),
      missingHindi: parseOptionalBool(missingHindi),
      translationStatus,
      classificationStatus,
      hasImages: parseOptionalBool(hasImages),
      examYear: parsedExamYear,
      paperName,
      importBatchId,
      importJobId,
      cursor,
      page: pg.page,
      pageSize: pg.pageSize,
    });
  }

  // ----- Single Question CRUD, Versions, Relations, Review

  @Get(':id')
  @RequirePermission(Permission.CONTENT_READ)
  get(@Param('id') id: string) {
    return this.questions.get(id);
  }

  @Get(':id/versions/:version')
  @RequirePermission(Permission.CONTENT_READ)
  version(@Param('id') id: string, @Param('version', ParseIntPipe) version: number) {
    return this.questions.version(id, version);
  }

  @Post()
  @RequirePermission(Permission.CONTENT_WRITE)
  create(@Body(new ZodPipe(adminQuestionInputSchema)) body: ExtendedQuestionInput, @AdminActor() actor: AuditActor) {
    return this.questions.create(body, actor);
  }

  @Put(':id')
  @RequirePermission(Permission.CONTENT_WRITE)
  update(@Param('id') id: string, @Body(new ZodPipe(adminQuestionInputSchema)) body: ExtendedQuestionInput, @AdminActor() actor: AuditActor) {
    return this.questions.update(id, body, actor);
  }

  @Post(':id/review')
  @RequirePermission(Permission.CONTENT_REVIEW)
  review(
    @Param('id') id: string,
    @Body(new ZodPipe(questionReviewSchema)) body: z.infer<typeof questionReviewSchema>,
    @CurrentAdmin() admin: AdminUser,
    @AdminActor() actor: AuditActor,
  ) {
    return this.questions.review(id, body.action, body.note, admin, actor);
  }

  @Post(':id/relations')
  @RequirePermission(Permission.CONTENT_WRITE)
  addRelation(
    @Param('id') id: string,
    @Body(new ZodPipe(questionRelationBodySchema)) body: z.infer<typeof questionRelationBodySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    if (body.questionId && body.questionId !== id) {
      throw new BadRequestException('Body questionId does not match route id');
    }
    return this.questions.addRelation(
      id,
      {
        relatedQuestionId: body.relatedQuestionId,
        relationType: body.relationType,
        score: body.score,
        reason: body.reason,
      },
      actor,
    );
  }

  @Delete(':id/relations/:relationId')
  @RequirePermission(Permission.CONTENT_WRITE)
  removeRelation(@Param('id') id: string, @Param('relationId') relationId: string, @AdminActor() actor: AuditActor) {
    return this.questions.removeRelation(id, relationId, actor);
  }

  @Post(':id/sources')
  @RequirePermission(Permission.CONTENT_WRITE)
  addSource(
    @Param('id') id: string,
    @Body(new ZodPipe(questionSourceUpsertSchema)) body: QuestionSourceUpsertInput,
    @AdminActor() actor: AuditActor,
  ) {
    return this.questions.addSource(id, body, actor);
  }

  @Put(':id/sources/:sourceId')
  @RequirePermission(Permission.CONTENT_WRITE)
  updateSource(
    @Param('id') id: string,
    @Param('sourceId') sourceId: string,
    @Body(new ZodPipe(questionSourceUpsertSchema)) body: QuestionSourceUpsertInput,
    @AdminActor() actor: AuditActor,
  ) {
    return this.questions.updateSource(id, sourceId, body, actor);
  }

  @Delete(':id/sources/:sourceId')
  @RequirePermission(Permission.CONTENT_WRITE)
  removeSource(
    @Param('id') id: string,
    @Param('sourceId') sourceId: string,
    @AdminActor() actor: AuditActor,
  ) {
    return this.questions.removeSource(id, sourceId, actor);
  }

  @Delete(':id')
  @RequirePermission(Permission.CONTENT_WRITE)
  remove(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.questions.remove(id, actor);
  }
}
