import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { User } from '@prisma/client';
import {
  MISTAKE_SOURCE_MODES,
  NOTEBOOK_ENTRY_STATUSES,
  notebookEntryCreateSchema,
  notebookEntryPatchSchema,
  notebookPdfExportSchema,
  notebookPracticeCreateSchema,
  notebookReattemptSchema,
  notebookStateUpdateSchema,
  type NotebookEntryCreateInput,
  type NotebookEntryPatchInput,
  type NotebookPdfExportInput,
  type NotebookPracticeCreateInput,
  type NotebookReattemptInput,
} from '@testwise/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, UserAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { NotebookPdfService } from './notebook-pdf.service';
import { NotebookService } from './notebook.service';

const optionalBoolQuery = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === 'true' || v === '1'));

export const notebookListQuerySchema = z.object({
  chapterKey: z.string().trim().min(1).max(120).optional(),
  sourceMode: z.enum(MISTAKE_SOURCE_MODES).optional(),
  examId: z.string().trim().min(1).optional(),
  subjectId: z.string().trim().min(1).optional(),
  chapterId: z.string().trim().min(1).optional(),
  topicId: z.string().trim().min(1).optional(),
  status: z.enum(NOTEBOOK_ENTRY_STATUSES).optional(),
  needsRevision: optionalBoolQuery,
  bookmarked: optionalBoolQuery,
  highlighted: optionalBoolQuery,
  withNotes: optionalBoolQuery,
  customSection: z.string().trim().min(1).max(60).optional(),
  tag: z.string().trim().min(1).max(32).optional(),
  search: z.string().trim().max(120).optional(),
  q: z.string().trim().max(120).optional(),
  sort: z.enum(['recent', 'wrong_count', 'oldest', 'difficulty']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().trim().min(1).optional(),
  sync: optionalBoolQuery,
});

export type NotebookListQueryInput = z.infer<typeof notebookListQuerySchema>;

const notebookPdfExportInputSchema = notebookPdfExportSchema.default(() =>
  notebookPdfExportSchema.parse({}),
);

@Controller('v1/notebook')
@UseGuards(UserAuthGuard)
export class NotebookController {
  constructor(
    private readonly notebook: NotebookService,
    private readonly pdf: NotebookPdfService,
  ) {}

  @Get()
  listNotebook(
    @CurrentUser() u: User,
    @Query(new ZodPipe(notebookListQuerySchema)) q: NotebookListQueryInput,
  ) {
    return this.notebook.listNotebook(u.id, q);
  }

  @Get('summary')
  getSummary(@CurrentUser() u: User) {
    return this.notebook.getSummary(u.id);
  }

  @Post('sync')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  syncNotebook(@CurrentUser() u: User) {
    return this.notebook.syncUserNotebook(u.id);
  }

  @Post('entries')
  createEntry(
    @CurrentUser() u: User,
    @Body(new ZodPipe(notebookEntryCreateSchema)) body: NotebookEntryCreateInput,
  ) {
    return this.notebook.createManualEntry(u.id, body);
  }

  @Get('entries/:id')
  getEntry(@CurrentUser() u: User, @Param('id') id: string) {
    return this.notebook.getEntry(u.id, id);
  }

  @Patch('entries/:id')
  patchEntry(
    @CurrentUser() u: User,
    @Param('id') id: string,
    @Body(new ZodPipe(notebookEntryPatchSchema)) body: NotebookEntryPatchInput,
  ) {
    return this.notebook.patchEntry(u.id, id, body);
  }

  @Post('entries/:id/reattempt')
  @HttpCode(200)
  reattemptEntry(
    @CurrentUser() u: User,
    @Param('id') id: string,
    @Body(new ZodPipe(notebookReattemptSchema)) body: NotebookReattemptInput,
  ) {
    return this.notebook.reattemptEntry(u.id, id, body);
  }

  @Delete('entries/:id')
  deleteEntry(@CurrentUser() u: User, @Param('id') id: string) {
    return this.notebook.deleteEntry(u.id, id);
  }

  @Put('state')
  updateState(
    @CurrentUser() u: User,
    @Body(new ZodPipe(notebookStateUpdateSchema))
    body: z.infer<typeof notebookStateUpdateSchema>,
  ) {
    return this.notebook.updateState(u.id, body);
  }

  @Post('practice')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  createRevisionPractice(
    @CurrentUser() u: User,
    @Body(new ZodPipe(notebookPracticeCreateSchema)) body: NotebookPracticeCreateInput,
  ) {
    return this.notebook.createRevisionPractice(u.id, body);
  }

  @Post('export/preview')
  @HttpCode(200)
  previewExport(
    @CurrentUser() u: User,
    @Body(new ZodPipe(notebookPdfExportInputSchema)) body: NotebookPdfExportInput,
  ) {
    return this.pdf.previewExport(u.id, body);
  }

  @Post('export/pdf')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async exportPdf(
    @CurrentUser() u: User,
    @Body(new ZodPipe(notebookPdfExportInputSchema)) body: NotebookPdfExportInput,
    @Res() res: Response,
  ) {
    const result = await this.pdf.generatePdf(u.id, body);
    const safeName = result.filename.replace(/[^a-zA-Z0-9._-]/g, '-');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Content-Length', String(result.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Notebook-Question-Count', String(result.questionCount));
    res.send(result.buffer);
  }
}
