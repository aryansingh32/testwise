import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  answerSpecSchema,
  contentBlockSchema,
  OPTION_LABELS,
  parseLegacyRichText,
  QUESTION_IMPORT_COLUMNS,
  questionSchema,
  type AnswerSpec,
  type ContentBlock,
  type QuestionInput,
} from '@testwise/shared';
import AdmZip from 'adm-zip';
import { createHash } from 'crypto';
import ExcelJS from 'exceljs';
import { basename, extname } from 'path';
import { Readable } from 'stream';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { StorageService } from '../common/storage.service';
import { optionRows, questionData, questionInclude, snapshot } from './questions.service';

const MAX_ROWS = 5000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const STAGED_PREFIX = 'staged://';
const MAX_STAGED_CACHE = 2000;

export interface RowError {
  row: number;
  refId?: string;
  messages: string[];
}

export interface StagedImageMeta {
  key: string;
  originalName: string;
  sha256: string;
  ext: string;
  mimeType: string;
  byteSize: number;
  dataBase64?: string;
}

interface ParsedRow {
  row: number;
  input: QuestionInput;
  /** Existing question id when ref_id matches, so the import updates it. */
  updateId?: string;
  newChapter?: { subjectId: string; slug: string; nameEn: string };
  newTopic?: { subjectId: string; slug: string; nameEn: string };
  newSubtopic?: { slug: string; nameEn: string };
  pyqSource?: {
    examSlug: string;
    examYear: number | null;
    paperName: string | null;
    shiftLabel: string | null;
    sourceQuestionId: string;
  };
  stagedImages?: StagedImageMeta[];
}

export function imageMimeForExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'application/octet-stream';
  }
}

export function hasValidImageMagic(ext: string, data: Buffer): boolean {
  if (data.length < 12) return false;
  if (ext === '.png') {
    return data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  if (ext === '.gif') {
    const hdr = data.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (ext === '.webp') {
    return data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

/** Validates image extension, magic bytes, and size in memory without writing to storage. */
export function validateImageBuffer(
  originalName: string,
  data: Buffer,
  maxBytes = MAX_IMAGE_BYTES,
): { ext: string; mimeType: string; sha256: string; byteSize: number } {
  const ext = extname(originalName).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) throw new BadRequestException(`Unsupported image type: ${ext || 'none'}`);
  if (!hasValidImageMagic(ext, data)) throw new BadRequestException('Invalid image file contents');
  if (data.length > maxBytes) throw new BadRequestException(`${originalName} is larger than 5 MB`);
  const sha256 = createHash('sha256').update(data).digest('hex');
  return { ext, mimeType: imageMimeForExt(ext), sha256, byteSize: data.length };
}

/** Normalizes v4/v5 raw answerSpec payloads into `@testwise/shared` `AnswerSpec`. */
export function normalizeAnswerSpec(
  rawSpec: unknown,
  fallback?: {
    type?: string;
    correctLabels?: string[];
    correctNumeric?: number | null;
    numericTolerance?: number | null;
  },
): { spec: AnswerSpec | null; error?: string } {
  let candidate: unknown = rawSpec;

  if (candidate && typeof candidate === 'object') {
    const raw = candidate as Record<string, unknown>;
    const kind = typeof raw.kind === 'string' ? raw.kind.toUpperCase() : '';
    if (kind === 'MCQ_SINGLE' || kind === 'SINGLE') {
      const labels = Array.isArray(raw.correctLabels)
        ? raw.correctLabels.map((l) => String(l).trim().toUpperCase()).filter(Boolean)
        : [];
      const correctLabel =
        typeof raw.correctLabel === 'string' && raw.correctLabel.trim()
          ? raw.correctLabel.trim().toUpperCase()
          : labels[0] ?? fallback?.correctLabels?.[0] ?? '';
      if (labels.length > 1) {
        return { spec: null, error: 'Single-answer spec cannot contain multiple correctLabels' };
      }
      candidate = { kind: 'SINGLE', correctLabel };
    } else if (kind === 'MCQ_MULTI' || kind === 'MULTI') {
      const labels = Array.isArray(raw.correctLabels)
        ? raw.correctLabels.map((l) => String(l).trim().toUpperCase()).filter(Boolean)
        : fallback?.correctLabels ?? [];
      candidate = { kind: 'MULTI', correctLabels: labels };
    } else if (kind === 'NUMERIC_EXACT') {
      const val = Number(raw.value);
      const tol = raw.tolerance != null ? Number(raw.tolerance) : 0;
      const unit = typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim() : undefined;
      candidate =
        tol > 0
          ? { kind: 'NUMERIC_TOLERANCE', value: val, tolerance: tol, ...(unit ? { unit } : {}) }
          : { kind: 'NUMERIC_EXACT', value: val, ...(unit ? { unit } : {}) };
    } else if (kind === 'NUMERIC_TOLERANCE') {
      const unit = typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim() : undefined;
      candidate = {
        kind: 'NUMERIC_TOLERANCE',
        value: Number(raw.value),
        tolerance: Number(raw.tolerance ?? 0),
        ...(unit ? { unit } : {}),
      };
    } else if (kind === 'NUMERIC_RANGE') {
      const unit = typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim() : undefined;
      candidate = {
        kind: 'NUMERIC_RANGE',
        min: Number(raw.min),
        max: Number(raw.max),
        inclusive: typeof raw.inclusive === 'boolean' ? raw.inclusive : true,
        ...(unit ? { unit } : {}),
      };
    } else if (kind === 'NUMERIC_MULTI') {
      const unit = typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim() : undefined;
      const values = Array.isArray(raw.values) ? raw.values.map(Number) : [];
      candidate = {
        kind: 'NUMERIC_MULTI',
        values,
        ...(raw.tolerance != null ? { tolerance: Number(raw.tolerance) } : {}),
        ...(unit ? { unit } : {}),
      };
    } else if (kind === 'NUMERIC_DISJOINT') {
      const unit = typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim() : undefined;
      const rawRanges = Array.isArray(raw.ranges) ? raw.ranges : Array.isArray(raw.intervals) ? raw.intervals : [];
      const ranges = rawRanges.map((item) => {
        const r = (item ?? {}) as Record<string, unknown>;
        return {
          min: Number(r.min),
          max: Number(r.max),
          inclusive: typeof r.inclusive === 'boolean' ? r.inclusive : true,
        };
      });
      candidate = { kind: 'NUMERIC_DISJOINT', ranges, ...(unit ? { unit } : {}) };
    } else if (kind === 'UNSUPPORTED') {
      return { spec: null, error: 'Unsupported answerSpec kind' };
    }
  } else if (fallback?.type) {
    const t = fallback.type.toUpperCase();
    if (t === 'MCQ_SINGLE' && fallback.correctLabels?.length === 1) {
      candidate = { kind: 'SINGLE', correctLabel: fallback.correctLabels[0] };
    } else if (t === 'MCQ_MULTI' && fallback.correctLabels?.length) {
      candidate = { kind: 'MULTI', correctLabels: fallback.correctLabels };
    } else if (t === 'NUMERIC' && fallback.correctNumeric != null && !Number.isNaN(fallback.correctNumeric)) {
      const tol = fallback.numericTolerance ?? 0;
      candidate =
        tol > 0
          ? { kind: 'NUMERIC_TOLERANCE', value: fallback.correctNumeric, tolerance: tol }
          : { kind: 'NUMERIC_EXACT', value: fallback.correctNumeric };
    }
  }

  if (!candidate) return { spec: null, error: 'Missing answerSpec' };
  const parsed = answerSpecSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      spec: null,
      error: parsed.error.issues.map((i) => `${i.path.join('.') || 'answerSpec'}: ${i.message}`).join('; '),
    };
  }
  return { spec: parsed.data };
}

type Cell = ExcelJS.CellValue;

function cellText(v: Cell): string {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    if ('text' in v) return String(v.text).trim();
    if ('result' in v) return cellText(v.result as Cell);
  }
  return String(v).trim();
}

const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

@Injectable()
export class ImportService {
  private readonly stagedImageCache = new Map<string, Buffer>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private cacheStagedImage(sha256: string, data: Buffer) {
    if (this.stagedImageCache.size >= MAX_STAGED_CACHE) {
      const oldest = this.stagedImageCache.keys().next().value;
      if (oldest) this.stagedImageCache.delete(oldest);
    }
    this.stagedImageCache.set(sha256, data);
  }

  // ------------------------------------------------------------- Template

  async template(format: 'xlsx' | 'csv'): Promise<Buffer> {
    const [exams, subjects] = await Promise.all([
      this.prisma.exam.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.subject.findMany({ orderBy: { nameEn: 'asc' }, include: { topics: true } }),
    ]);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Testwise';
    const sheet = wb.addWorksheet('Questions', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = QUESTION_IMPORT_COLUMNS.map((c) => ({ header: c, key: c, width: c.startsWith('question') || c.startsWith('solution') ? 40 : 16 }));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF59E0B' } };

    const exam = exams[0]?.slug ?? 'ssc-cgl';
    const subject = subjects[0]?.slug ?? 'quantitative-aptitude';
    const topic = subjects[0]?.topics[0]?.slug ?? 'percentages';
    sheet.addRow({
      ref_id: 'SAMPLE-001', exam, class: '', subject, chapter: 'arithmetic', topic, subtopic: 'percentage-change',
      exam_year: 2024, paper_name: 'Tier 1 Official Paper', shift_label: 'Shift 1',
      difficulty: 'MEDIUM', type: 'MCQ_SINGLE',
      question_en: 'What is 20% of 150?', question_hi: '150 का 20% कितना है?',
      option_a_en: '20', option_a_hi: '20', option_b_en: '30', option_b_hi: '30',
      option_c_en: '35', option_c_hi: '35', option_d_en: '40', option_d_hi: '40',
      correct: 'B', marks: 2, negative_marks: 0.5,
      solution_en: '20/100 × 150 = 30', solution_hi: '20/100 × 150 = 30', tags: 'percentages,basics', source: 'In-house',
    });
    sheet.addRow({
      ref_id: 'SAMPLE-002', exam, class: '', subject, chapter: '', topic, subtopic: '',
      exam_year: '', paper_name: '', shift_label: '',
      difficulty: 'HARD', type: 'NUMERIC',
      question_en: 'Solve for $x$: $2x + 6 = 20$', question_hi: '$x$ का मान ज्ञात करें: $2x + 6 = 20$',
      correct: '7', numeric_tolerance: '0', marks: 2, negative_marks: 0, source: 'In-house',
    });

    if (format === 'csv') {
      const buf = await wb.csv.writeBuffer({ sheetName: 'Questions' } as never);
      // UTF-8 BOM so Excel opens Hindi text correctly.
      return Buffer.concat([Buffer.from('﻿', 'utf8'), Buffer.from(buf as ArrayBuffer)]);
    }

    const lists = wb.addWorksheet('Lists');
    lists.columns = [
      { header: 'exam', key: 'exam', width: 20 },
      { header: 'subject', key: 'subject', width: 26 },
      { header: 'difficulty', key: 'difficulty', width: 12 },
      { header: 'type', key: 'type', width: 14 },
      { header: 'subject → topic', key: 'topic', width: 40 },
    ];
    const topics = subjects.flatMap((s) => s.topics.map((t) => `${s.slug} → ${t.slug}`));
    const len = Math.max(exams.length, subjects.length, 3, topics.length);
    for (let i = 0; i < len; i++) {
      lists.addRow({
        exam: exams[i]?.slug, subject: subjects[i]?.slug,
        difficulty: ['EASY', 'MEDIUM', 'HARD'][i], type: ['MCQ_SINGLE', 'MCQ_MULTI', 'NUMERIC'][i], topic: topics[i],
      });
    }
    lists.getRow(1).font = { bold: true };
    const colOf = (name: string) => sheet.getColumn(name).letter;
    const listRule = (col: string, ref: string, allowBlank: boolean) =>
      (sheet as unknown as { dataValidations: { add(range: string, v: object): void } }).dataValidations.add(`${colOf(col)}2:${colOf(col)}${MAX_ROWS + 1}`, {
        type: 'list', allowBlank, formulae: [ref], showErrorMessage: true, errorTitle: 'Invalid value', error: `Pick a value from the list (sheet "Lists")`,
      });
    if (exams.length) listRule('exam', `Lists!$A$2:$A$${exams.length + 1}`, true);
    if (subjects.length) listRule('subject', `Lists!$B$2:$B$${subjects.length + 1}`, false);
    listRule('difficulty', 'Lists!$C$2:$C$4', false);
    listRule('type', 'Lists!$D$2:$D$4', false);

    const help = wb.addWorksheet('Instructions');
    help.getColumn(1).width = 22;
    help.getColumn(2).width = 100;
    const rows: [string, string][] = [
      ['How to use', 'Fill one question per row in the "Questions" sheet. Delete the two SAMPLE rows before uploading. Do not rename or reorder header columns.'],
      ['ref_id', 'Your own unique ID (e.g. SSC-QA-0001). Uploading the same ref_id again updates that question instead of creating a duplicate. Optional but strongly recommended.'],
      ['exam', 'Exam slug from the Lists sheet. Optional for school (class-wise) questions.'],
      ['class', 'Class 1–12 for school questions. Leave blank for competitive exams.'],
      ['subject', 'Required. Subject slug from the Lists sheet. Subjects must be created in the admin panel first.'],
      ['chapter', 'Optional chapter slug or name under the subject. Created automatically if missing.'],
      ['topic', 'Optional topic slug or name. A topic that does not exist yet is created automatically under the subject/chapter.'],
      ['subtopic', 'Optional subtopic slug or name under the topic. Created automatically if missing.'],
      ['exam_year / paper_name / shift_label', 'Optional PYQ metadata (e.g. 2024, Tier 1 Official Paper, Shift 1). Creates/updates a QuestionSource entry linked to the exam.'],
      ['difficulty', 'EASY, MEDIUM or HARD.'],
      ['type', 'MCQ_SINGLE (one correct option), MCQ_MULTI (one or more correct options) or NUMERIC (number answer, no options).'],
      ['question_en / _hi', 'Question text in English (required) and Hindi (optional). Use $...$ for maths, e.g. $x^2 + 1$.'],
      ['option_a_en … option_f_hi', '2 to 6 options for MCQ types, filled in order from A. Leave blank for NUMERIC.'],
      ['correct', 'MCQ_SINGLE: one letter, e.g. B. MCQ_MULTI: letters separated by commas, e.g. A,C. NUMERIC: the number, e.g. 7.5.'],
      ['numeric_tolerance', 'NUMERIC only. Accepted ± difference, e.g. 0.01. Blank means exact.'],
      ['marks / negative_marks', 'Marks for a correct answer and marks deducted for a wrong one. Defaults: 1 and 0.'],
      ['solution_en / _hi', 'Optional explanation shown after the test.'],
      ['question_image / solution_image', 'Optional image file name (e.g. q12.png). Upload a .zip containing these images together with this sheet.'],
      ['tags', 'Optional, comma separated.'],
      ['source / licence', 'Where the question came from and its licence or copyright owner.'],
      ['After upload', 'You will see a preview with errors per row. Fix and re-upload, or import only the valid rows. Imported questions start as Draft and need review before use.'],
    ];
    help.addRow(['Field', 'Description']).font = { bold: true };
    rows.forEach((r) => (help.addRow(r).alignment = { wrapText: true, vertical: 'top' }));

    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  // ------------------------------------------------------------- Parse & validate

  private async readRows(fileName: string, data: Buffer): Promise<Record<string, string>[]> {
    const wb = new ExcelJS.Workbook();
    const ext = extname(fileName).toLowerCase();
    let sheet: ExcelJS.Worksheet | undefined;
    if (ext === '.xlsx') {
      await wb.xlsx.load(data as unknown as ArrayBuffer);
      sheet = wb.getWorksheet('Questions') ?? wb.worksheets[0];
    } else if (ext === '.csv') {
      const text = data.toString('utf8').replace(/^﻿/, '');
      // Question/option cells are content, not spreadsheet numbers or dates.
      // ExcelJS defaults otherwise turn "001" into 1 and date-like options into Dates.
      sheet = await wb.csv.read(Readable.from([text]), { map: (value: string) => value });
    } else {
      throw new BadRequestException('Upload a .xlsx or .csv file');
    }
    if (!sheet) throw new BadRequestException('No worksheet found');

    const header: string[] = [];
    sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
      header[col] = cellText(cell.value).toLowerCase().replace(/^﻿/, '');
    });
    const missing = ['subject', 'difficulty', 'type', 'question_en', 'correct'].filter((c) => !header.includes(c));
    if (missing.length) throw new BadRequestException(`Missing required columns: ${missing.join(', ')}. Download the latest template.`);

    const out: Record<string, string>[] = [];
    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const rec: Record<string, string> = { __row: String(r) };
      let any = false;
      header.forEach((h, col) => {
        if (!h) return;
        const v = cellText(row.getCell(col).value);
        if (v) any = true;
        rec[h] = v;
      });
      if (any) out.push(rec);
    }
    if (out.length > MAX_ROWS) throw new BadRequestException(`Maximum ${MAX_ROWS} rows per upload`);
    return out;
  }

  private parseJsonField<T>(raw: string | undefined, schema: { safeParse: (v: unknown) => { success: boolean; data?: T; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, field: string, msgs: string[]): T | undefined {
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw);
      const res = schema.safeParse(parsed);
      if (!res.success) {
        const detail = res.error?.issues.map((i) => `${i.path.join('.') || field}: ${i.message}`).join('; ') ?? 'invalid format';
        msgs.push(`${field}: ${detail}`);
        return undefined;
      }
      return res.data;
    } catch {
      msgs.push(`${field} must be valid JSON`);
      return undefined;
    }
  }

  private replaceStagedUrlsInBlocks(blocks: ContentBlock[] | null | undefined, urlByStaged: Map<string, string>): ContentBlock[] | null | undefined {
    if (!blocks) return blocks;
    return blocks.map((b) => {
      if (b.type === 'image' && urlByStaged.has(b.url)) {
        return { ...b, url: urlByStaged.get(b.url)! };
      }
      if (b.type === 'passage' && b.blocks) {
        return {
          ...b,
          blocks: b.blocks.map((child) => (child.type === 'image' && urlByStaged.has(child.url) ? { ...child, url: urlByStaged.get(child.url)! } : child)),
        };
      }
      return b;
    });
  }

  private writeQuestionData(input: QuestionInput) {
    return {
      ...questionData(input),
      chapterId: input.chapterId ?? null,
      subtopicId: input.subtopicId ?? null,
      contentBlocks: input.contentBlocks ? (input.contentBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
      solutionBlocks: input.solutionBlocks ? (input.solutionBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
      answerSpec: input.answerSpec ? (input.answerSpec as Prisma.InputJsonValue) : Prisma.DbNull,
      status: 'DRAFT' as const,
      contentVerified: false,
      publishEligible: false,
      licenceStatus: 'UNVERIFIED' as const,
    };
  }

  private writeOptionRows(input: QuestionInput) {
    return optionRows(input).map((o, idx) => {
      const src = input.options[idx];
      return {
        ...o,
        imageUrl: src?.imageUrl ?? null,
        contentBlocks: src?.contentBlocks ? (src.contentBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
      };
    });
  }

  async validate(file: { originalname: string; buffer: Buffer }, images: { originalname: string; buffer: Buffer } | undefined, actor: AuditActor) {
    const records = await this.readRows(file.originalname, file.buffer);
    if (!records.length) throw new BadRequestException('The sheet has no question rows');

    const imageFiles = new Map<string, { originalName: string; data: Buffer }>();
    if (images) {
      if (extname(images.originalname).toLowerCase() !== '.zip') throw new BadRequestException('Images must be a .zip file');
      const MAX_ZIP_ENTRIES = 500;
      const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
      const MAX_SINGLE_ENTRY_BYTES = 5 * 1024 * 1024;
      const zip = new AdmZip(images.buffer);
      const entries = zip.getEntries().filter((e) => !e.isDirectory);
      if (entries.length > MAX_ZIP_ENTRIES) {
        throw new BadRequestException(`Image archive contains too many files (max ${MAX_ZIP_ENTRIES})`);
      }
      let totalUncompressed = 0;
      for (const entry of entries) {
        const declared = Number(entry.header?.size ?? 0);
        if (declared > MAX_SINGLE_ENTRY_BYTES) {
          throw new BadRequestException(`Image "${basename(entry.entryName)}" exceeds 5 MB limit`);
        }
        totalUncompressed += Math.max(0, declared);
        if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
          throw new BadRequestException('Image archive exceeds maximum allowed uncompressed size');
        }
        const data = entry.getData();
        if (data.length > MAX_SINGLE_ENTRY_BYTES) {
          throw new BadRequestException(`Image "${basename(entry.entryName)}" exceeds 5 MB limit`);
        }
        const entryBase = basename(entry.entryName);
        imageFiles.set(entryBase.toLowerCase(), { originalName: entryBase, data });
      }
    }

    const [exams, subjects, chapters, topics, subtopics] = await Promise.all([
      this.prisma.exam.findMany(),
      this.prisma.subject.findMany(),
      this.prisma.chapter?.findMany ? this.prisma.chapter.findMany() : Promise.resolve([]),
      this.prisma.topic.findMany(),
      this.prisma.subtopic?.findMany ? this.prisma.subtopic.findMany() : Promise.resolve([]),
    ]);
    const findBy = <T extends { slug: string; nameEn: string }>(list: T[], v: string) => {
      const k = v.toLowerCase();
      // Stable slugs take precedence over another entry's coincidentally matching name.
      return list.find((x) => x.slug.toLowerCase() === k) ?? list.find((x) => x.nameEn.toLowerCase() === k);
    };

    const refIds = records.map((r) => r.ref_id).filter(Boolean);
    const existing = await this.prisma.question.findMany({ where: { refId: { in: refIds } }, select: { id: true, refId: true, status: true } });
    const existingByRef = new Map(existing.map((e) => [e.refId!, e]));

    const seenRefs = new Set<string>();
    const parsed: ParsedRow[] = [];
    const errors: RowError[] = [];
    const stagedByKey = new Map<string, { refUrl: string; meta: StagedImageMeta }>();
    const emittedShaBase64 = new Set<string>();

    const stageImage = (name: string | undefined, msgs: string[], rowStaged: StagedImageMeta[]): string | null => {
      if (!name) return null;
      const key = basename(name).toLowerCase();
      const cached = stagedByKey.get(key);
      if (cached) {
        const includeData = !emittedShaBase64.has(cached.meta.sha256);
        if (includeData) emittedShaBase64.add(cached.meta.sha256);
        rowStaged.push(includeData ? cached.meta : { ...cached.meta, dataBase64: undefined });
        return cached.refUrl;
      }
      const entry = imageFiles.get(key);
      if (!entry) {
        msgs.push(`Image "${name}" not found in the uploaded zip`);
        return null;
      }
      try {
        const checked = validateImageBuffer(entry.originalName, entry.data);
        this.cacheStagedImage(checked.sha256, entry.data);
        const refUrl = `${STAGED_PREFIX}${key}`;
        const meta: StagedImageMeta = {
          key,
          originalName: entry.originalName,
          sha256: checked.sha256,
          ext: checked.ext,
          mimeType: checked.mimeType,
          byteSize: checked.byteSize,
          dataBase64: entry.data.toString('base64'),
        };
        stagedByKey.set(key, { refUrl, meta });
        emittedShaBase64.add(checked.sha256);
        rowStaged.push(meta);
        return refUrl;
      } catch (e) {
        msgs.push(e instanceof Error ? e.message : `Invalid image ${name}`);
        return null;
      }
    };

    for (const rec of records) {
      const rowNo = Number(rec.__row);
      const msgs: string[] = [];
      const rowStagedImages: StagedImageMeta[] = [];
      const refId = rec.ref_id || undefined;

      if (refId) {
        if (seenRefs.has(refId)) msgs.push(`Duplicate ref_id ${refId} in this file`);
        seenRefs.add(refId);
      }

      const subject = rec.subject ? findBy(subjects, rec.subject) : undefined;
      if (!subject) msgs.push(rec.subject ? `Unknown subject "${rec.subject}"` : 'subject is required');
      const exam = rec.exam ? findBy(exams, rec.exam) : undefined;
      if (rec.exam && !exam) msgs.push(`Unknown exam "${rec.exam}"`);

      let chapterId: string | null = null;
      let newChapter: ParsedRow['newChapter'];
      if (rec.chapter && subject) {
        const c = findBy(chapters.filter((x) => x.subjectId === subject.id), rec.chapter);
        if (c) chapterId = c.id;
        else newChapter = { subjectId: subject.id, slug: slugify(rec.chapter), nameEn: rec.chapter };
      }

      let topicId: string | null = null;
      let newTopic: ParsedRow['newTopic'];
      if (rec.topic && subject) {
        const subjectTopics = topics.filter((x) => x.subjectId === subject.id);
        const chapterTopics = chapterId ? subjectTopics.filter((x) => x.chapterId === chapterId) : subjectTopics;
        const t = findBy(chapterTopics, rec.topic) ?? findBy(subjectTopics, rec.topic);
        if (t) topicId = t.id;
        else newTopic = { subjectId: subject.id, slug: slugify(rec.topic), nameEn: rec.topic };
      }

      let subtopicId: string | null = null;
      let newSubtopic: ParsedRow['newSubtopic'];
      if (rec.subtopic) {
        if (!rec.topic || !subject) {
          msgs.push('subtopic requires topic and valid subject');
        } else if (topicId) {
          const st = findBy(subtopics.filter((x) => x.topicId === topicId), rec.subtopic);
          if (st) subtopicId = st.id;
          else newSubtopic = { slug: slugify(rec.subtopic), nameEn: rec.subtopic };
        } else {
          newSubtopic = { slug: slugify(rec.subtopic), nameEn: rec.subtopic };
        }
      }

      const type = rec.type?.toUpperCase();
      const correctRaw = (rec.correct ?? '').toUpperCase().replace(/\s/g, '');
      const options = OPTION_LABELS.map((l) => {
        const low = l.toLowerCase();
        const textEn = rec[`option_${low}_en`] ?? '';
        const textHi = rec[`option_${low}_hi`] || null;
        const optImg = stageImage(rec[`option_${low}_image`], msgs, rowStagedImages);
        const optBlocks =
          textEn || optImg ? parseLegacyRichText(textEn, optImg ? [{ url: optImg }] : undefined) : null;
        return {
          label: l,
          textEn,
          textHi,
          imageUrl: optImg,
          contentBlocks: optBlocks && optBlocks.length ? optBlocks : null,
        };
      }).filter((o) => o.textEn || o.textHi || o.imageUrl);
      for (const o of options) {
        if (!o.textEn && !o.imageUrl) msgs.push(`Option ${o.label} has Hindi text but no English text`);
      }

      const num = (v: string | undefined, field: string) => {
        if (!v) return undefined;
        const n = Number(v);
        if (Number.isNaN(n)) msgs.push(`${field} must be a number`);
        return n;
      };
      const classLevel = num(rec.class, 'class');
      const rawExamYear = rec.exam_year?.trim();
      let examYear: number | null = null;
      if (rawExamYear) {
        const parsedYear = Number(rawExamYear);
        if (!Number.isInteger(parsedYear) || parsedYear < 1980 || parsedYear > 2035) {
          msgs.push('exam_year must be an integer between 1980 and 2035');
        } else {
          examYear = parsedYear;
        }
      }
      const paperName = rec.paper_name?.trim() ? rec.paper_name.trim().slice(0, 140) : null;
      const shiftLabel = rec.shift_label?.trim() ? rec.shift_label.trim().slice(0, 80) : null;
      let pyqSource: ParsedRow['pyqSource'];
      if (examYear != null || paperName || shiftLabel) {
        const examSlug = exam?.slug ?? (classLevel != null ? `class-${classLevel}` : 'general');
        const sourceQuestionId = [
          'import',
          examSlug,
          examYear ?? 'na',
          paperName ? slugify(paperName) || 'paper' : 'paper',
          shiftLabel ? slugify(shiftLabel) || 'shift' : 'shift',
          refId ?? `row-${rowNo}`,
        ]
          .join(':')
          .slice(0, 120);
        pyqSource = { examSlug, examYear, paperName, shiftLabel, sourceQuestionId };
      }
      const qImgUrl = stageImage(rec.question_image, msgs, rowStagedImages);
      const sImgUrl = stageImage(rec.solution_image, msgs, rowStagedImages);
      const rawContentBlocks = rec.content_blocks || rec.contentblocks;
      const rawSolutionBlocks = rec.solution_blocks || rec.solutionblocks;
      const rawAnswerSpec = rec.answer_spec || rec.answerspec;

      const parsedContentBlocks = rawContentBlocks
        ? this.parseJsonField<ContentBlock[]>(rawContentBlocks, contentBlockSchema.array(), 'content_blocks', msgs)
        : rec.question_en || qImgUrl
          ? parseLegacyRichText(rec.question_en ?? '', qImgUrl ? [{ url: qImgUrl }] : undefined)
          : null;
      const parsedSolutionBlocks = rawSolutionBlocks
        ? this.parseJsonField<ContentBlock[]>(rawSolutionBlocks, contentBlockSchema.array(), 'solution_blocks', msgs)
        : rec.solution_en || sImgUrl
          ? parseLegacyRichText(rec.solution_en ?? '', sImgUrl ? [{ url: sImgUrl }] : undefined)
          : null;

      const correctLabels = type === 'NUMERIC' ? [] : correctRaw.split(',').filter(Boolean);
      const correctNumeric = type === 'NUMERIC' ? num(rec.correct, 'correct') ?? null : null;
      const numericTolerance = num(rec.numeric_tolerance, 'numeric_tolerance') ?? null;

      let parsedAnswerSpec: AnswerSpec | null = null;
      if (rawAnswerSpec) {
        try {
          const norm = normalizeAnswerSpec(JSON.parse(rawAnswerSpec), { type, correctLabels, correctNumeric, numericTolerance });
          if (norm.error) msgs.push(`answer_spec: ${norm.error}`);
          parsedAnswerSpec = norm.spec;
        } catch {
          msgs.push('answer_spec must be valid JSON');
        }
      } else {
        const norm = normalizeAnswerSpec(null, { type, correctLabels, correctNumeric, numericTolerance });
        parsedAnswerSpec = norm.spec;
      }

      const candidate = {
        refId: refId ?? null,
        type,
        difficulty: rec.difficulty?.toUpperCase(),
        examId: exam?.id ?? null,
        subjectId: subject?.id ?? '',
        chapterId,
        topicId,
        subtopicId,
        classLevel: classLevel ?? null,
        textEn: rec.question_en,
        textHi: rec.question_hi || null,
        solutionEn: rec.solution_en || null,
        solutionHi: rec.solution_hi || null,
        imageUrl: qImgUrl,
        solutionImageUrl: sImgUrl,
        contentBlocks: parsedContentBlocks && parsedContentBlocks.length ? parsedContentBlocks : null,
        solutionBlocks: parsedSolutionBlocks && parsedSolutionBlocks.length ? parsedSolutionBlocks : null,
        answerSpec: parsedAnswerSpec,
        options: type === 'NUMERIC' ? [] : options,
        correctLabels,
        correctNumeric,
        numericTolerance,
        marks: num(rec.marks, 'marks') ?? 1,
        negativeMarks: num(rec.negative_marks, 'negative_marks') ?? 0,
        tags: (rec.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
        source: rec.source || null,
        licence: rec.licence || null,
      };

      const result = questionSchema.safeParse(candidate);
      if (!result.success) {
        for (const issue of result.error.issues) {
          const field = issue.path.join('.') || 'row';
          if (field === 'subjectId' && !subject) continue;
          msgs.push(`${field}: ${issue.message}`);
        }
      }
      const prior = refId ? existingByRef.get(refId) : undefined;
      if (prior?.status === 'RETIRED') msgs.push(`ref_id ${refId} belongs to a retired question; reopen it first`);

      if (msgs.length || !result.success) {
        errors.push({ row: rowNo, refId, messages: [...new Set(msgs)] });
      } else {
        parsed.push({
          row: rowNo,
          input: result.data,
          updateId: prior?.id,
          ...(newChapter ? { newChapter } : {}),
          ...(newTopic ? { newTopic } : {}),
          ...(newSubtopic ? { newSubtopic } : {}),
          ...(pyqSource ? { pyqSource } : {}),
          ...(rowStagedImages.length ? { stagedImages: rowStagedImages } : {}),
        });
      }
    }

    const batch = await this.prisma.importBatch.create({
      data: {
        fileName: file.originalname,
        totalRows: records.length,
        validRows: parsed.length,
        errorRows: errors.length,
        rows: parsed as unknown as Prisma.InputJsonValue,
        errors: errors as unknown as Prisma.InputJsonValue,
        createdById: actor.id!,
      },
    });
    await this.audit.log(actor, {
      action: 'import.validate',
      entityType: 'ImportBatch',
      entityId: batch.id,
      meta: { fileName: file.originalname, total: records.length, valid: parsed.length, errors: errors.length },
    });

    return {
      id: batch.id,
      fileName: batch.fileName,
      status: batch.status,
      totalRows: batch.totalRows,
      validRows: batch.validRows,
      errorRows: batch.errorRows,
      creates: parsed.filter((p) => !p.updateId).length,
      updates: parsed.filter((p) => p.updateId).length,
      newTopics: [...new Set(parsed.filter((p) => p.newTopic).map((p) => p.newTopic!.nameEn))],
      errors,
      preview: parsed.slice(0, 20).map((p) => ({
        row: p.row,
        refId: p.input.refId,
        type: p.input.type,
        difficulty: p.input.difficulty,
        textEn: p.input.textEn,
        hasHindi: !!p.input.textHi,
        action: p.updateId ? 'update' : 'create',
      })),
    };
  }

  // ------------------------------------------------------------- Commit & rollback

  async commit(batchId: string, actor: AuditActor) {
    const batch = await this.prisma.importBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new NotFoundException('Import not found');
    if (batch.status !== 'VALIDATED') throw new ConflictException(`Import is already ${batch.status.toLowerCase()}`);
    const rows = batch.rows as unknown as ParsedRow[];
    if (!rows.length) throw new BadRequestException('No valid rows to import');

    // Persist staged images ONLY during commit, deduplicated by SHA-256.
    const stagedDataBySha = new Map<string, { meta: StagedImageMeta; buffer: Buffer }>();
    for (const r of rows) {
      for (const meta of r.stagedImages ?? []) {
        if (stagedDataBySha.has(meta.sha256)) continue;
        const buf = meta.dataBase64 ? Buffer.from(meta.dataBase64, 'base64') : this.stagedImageCache.get(meta.sha256);
        if (buf) stagedDataBySha.set(meta.sha256, { meta, buffer: buf });
      }
    }

    const savedUrlBySha = new Map<string, string>();
    const savedUrlByStagedRef = new Map<string, string>();
    for (const r of rows) {
      for (const meta of r.stagedImages ?? []) {
        const ref = `${STAGED_PREFIX}${meta.key}`;
        if (savedUrlByStagedRef.has(ref)) continue;
        let url = savedUrlBySha.get(meta.sha256);
        if (!url) {
          const payload = stagedDataBySha.get(meta.sha256);
          if (!payload) {
            throw new ConflictException(`Staged image "${meta.originalName}" is no longer available; re-upload the file`);
          }
          url = await this.storage.saveImage(payload.meta.originalName, payload.buffer, 'questions');
          savedUrlBySha.set(meta.sha256, url);
        }
        savedUrlByStagedRef.set(ref, url);
      }
    }

    const committedRows: ParsedRow[] = rows.map((r) => {
      const input: QuestionInput = {
        ...r.input,
        imageUrl: r.input.imageUrl && savedUrlByStagedRef.has(r.input.imageUrl) ? savedUrlByStagedRef.get(r.input.imageUrl)! : r.input.imageUrl,
        solutionImageUrl:
          r.input.solutionImageUrl && savedUrlByStagedRef.has(r.input.solutionImageUrl)
            ? savedUrlByStagedRef.get(r.input.solutionImageUrl)!
            : r.input.solutionImageUrl,
        contentBlocks: this.replaceStagedUrlsInBlocks(r.input.contentBlocks, savedUrlByStagedRef),
        solutionBlocks: this.replaceStagedUrlsInBlocks(r.input.solutionBlocks, savedUrlByStagedRef),
        options: r.input.options.map((o) => ({
          ...o,
          imageUrl: o.imageUrl && savedUrlByStagedRef.has(o.imageUrl) ? savedUrlByStagedRef.get(o.imageUrl)! : o.imageUrl,
          contentBlocks: this.replaceStagedUrlsInBlocks(o.contentBlocks, savedUrlByStagedRef),
        })),
      };
      return {
        ...r,
        input,
        stagedImages: r.stagedImages?.map(({ dataBase64: _stripped, ...meta }) => meta),
      };
    });

    const summary = await this.prisma.$transaction(
      async (tx) => {
        const chapterIds = new Map<string, string>();
        const topicIds = new Map<string, string>();
        const subtopicIds = new Map<string, string>();
        let created = 0;
        let updated = 0;
        const changes: { id: string; action: 'create' | 'update'; prevVersion?: number }[] = [];
        for (const r of committedRows) {
          const input = { ...r.input };
          if (r.newChapter) {
            const cKey = `${r.newChapter.subjectId}:${r.newChapter.slug}`;
            if (!chapterIds.has(cKey)) {
              const c = await tx.chapter.upsert({
                where: { subjectId_slug: { subjectId: r.newChapter.subjectId, slug: r.newChapter.slug } },
                create: r.newChapter,
                update: {},
              });
              chapterIds.set(cKey, c.id);
            }
            input.chapterId = chapterIds.get(cKey)!;
          }
          if (r.newTopic) {
            const key = `${r.newTopic.subjectId}:${r.newTopic.slug}`;
            if (!topicIds.has(key)) {
              const t = await tx.topic.upsert({
                where: { subjectId_slug: { subjectId: r.newTopic.subjectId, slug: r.newTopic.slug } },
                create: { ...r.newTopic, ...(input.chapterId ? { chapterId: input.chapterId } : {}) },
                update: {},
              });
              topicIds.set(key, t.id);
            }
            input.topicId = topicIds.get(key)!;
          }
          if (r.newSubtopic && input.topicId) {
            const sKey = `${input.topicId}:${r.newSubtopic.slug}`;
            if (!subtopicIds.has(sKey)) {
              const st = await tx.subtopic.upsert({
                where: { topicId_slug: { topicId: input.topicId, slug: r.newSubtopic.slug } },
                create: { topicId: input.topicId, ...r.newSubtopic },
                update: {},
              });
              subtopicIds.set(sKey, st.id);
            }
            input.subtopicId = subtopicIds.get(sKey)!;
          }
          let targetQuestionId: string;
          if (r.updateId) {
            const before = await tx.question.findUnique({ where: { id: r.updateId }, include: questionInclude });
            if (!before) throw new ConflictException(`Question for row ${r.row} was deleted after validation; re-upload the file`);
            if (before.status === 'RETIRED') throw new ConflictException(`Row ${r.row}: question was retired after validation`);
            await tx.questionVersion.create({
              data: { questionId: before.id, version: before.version, snapshot: snapshot(before), changedById: actor.id },
            });
            await tx.questionOption.deleteMany({ where: { questionId: before.id } });
            await tx.question.update({
              where: { id: before.id },
              data: {
                ...this.writeQuestionData(input),
                version: before.version + 1,
                importBatchId: batch.id,
                options: { create: this.writeOptionRows(input) },
              },
            });
            targetQuestionId = before.id;
            changes.push({ id: before.id, action: 'update', prevVersion: before.version });
            updated++;
          } else {
            if (input.refId && (await tx.question.findUnique({ where: { refId: input.refId } }))) {
              throw new ConflictException(`Row ${r.row}: ref_id ${input.refId} was created after validation; re-upload the file`);
            }
            const q = await tx.question.create({
              data: { ...this.writeQuestionData(input), createdById: actor.id, importBatchId: batch.id, options: { create: this.writeOptionRows(input) } },
            });
            targetQuestionId = q.id;
            changes.push({ id: q.id, action: 'create' });
            created++;
          }
          if (r.pyqSource && typeof tx.questionSource?.upsert === 'function') {
            await tx.questionSource.upsert({
              where: {
                questionId_sourceQuestionId: {
                  questionId: targetQuestionId,
                  sourceQuestionId: r.pyqSource.sourceQuestionId,
                },
              },
              create: {
                questionId: targetQuestionId,
                examSlug: r.pyqSource.examSlug,
                examYear: r.pyqSource.examYear,
                paperName: r.pyqSource.paperName,
                shiftLabel: r.pyqSource.shiftLabel,
                sourceQuestionId: r.pyqSource.sourceQuestionId,
                licenceName: input.licence ?? null,
              },
              update: {
                examSlug: r.pyqSource.examSlug,
                examYear: r.pyqSource.examYear,
                paperName: r.pyqSource.paperName,
                shiftLabel: r.pyqSource.shiftLabel,
              },
            });
          }
        }
        await tx.importBatch.update({
          where: { id: batch.id },
          data: { status: 'IMPORTED', importedAt: new Date(), rows: { rows: committedRows, changes } as unknown as Prisma.InputJsonValue },
        });
        await this.audit.log(actor, { action: 'import.commit', entityType: 'ImportBatch', entityId: batch.id, meta: { created, updated } }, tx);
        return { created, updated };
      },
      { timeout: 120_000 },
    );
    return { id: batch.id, status: 'IMPORTED', ...summary };
  }

  /** Undo an import: delete created questions and restore updated ones, if nobody changed them since. */
  async rollback(batchId: string, actor: AuditActor) {
    const batch = await this.prisma.importBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new NotFoundException('Import not found');
    if (batch.status !== 'IMPORTED') throw new ConflictException('Only completed imports can be rolled back');
    const { changes } = batch.rows as unknown as { changes: { id: string; action: 'create' | 'update'; prevVersion?: number }[] };

    await this.prisma.$transaction(
      async (tx) => {
        for (const c of changes) {
          const q = await tx.question.findUnique({ where: { id: c.id } });
          if (!q) continue;
          if (q.importBatchId !== batch.id || q.status !== 'DRAFT') {
            throw new ConflictException(`Question ${q.refId ?? q.id} was edited or reviewed after import; rollback blocked`);
          }
          if (c.action === 'create') {
            await tx.question.delete({ where: { id: c.id } });
          } else {
            const prev = await tx.questionVersion.findUnique({ where: { questionId_version: { questionId: c.id, version: c.prevVersion! } } });
            if (!prev) throw new ConflictException(`Missing version history for ${q.refId ?? q.id}`);
            const s = prev.snapshot as unknown as Record<string, unknown> & {
              options: { label: string; textEn: string; textHi: string | null; imageUrl?: string | null; contentBlocks?: unknown; sortOrder: number }[];
            };
            await tx.questionOption.deleteMany({ where: { questionId: c.id } });
            await tx.question.update({
              where: { id: c.id },
              data: {
                refId: s.refId as string | null, type: s.type as never, difficulty: s.difficulty as never, status: s.status as never,
                examId: s.examId as string | null, subjectId: s.subjectId as string,
                chapterId: (s.chapterId as string | null | undefined) ?? null,
                topicId: s.topicId as string | null,
                subtopicId: (s.subtopicId as string | null | undefined) ?? null,
                classLevel: s.classLevel as number | null, textEn: s.textEn as string, textHi: s.textHi as string | null,
                solutionEn: s.solutionEn as string | null, solutionHi: s.solutionHi as string | null,
                imageUrl: s.imageUrl as string | null, solutionImageUrl: s.solutionImageUrl as string | null,
                contentBlocks: s.contentBlocks != null ? (s.contentBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
                solutionBlocks: s.solutionBlocks != null ? (s.solutionBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
                answerSpec: s.answerSpec != null ? (s.answerSpec as Prisma.InputJsonValue) : Prisma.DbNull,
                correctLabels: s.correctLabels as string[], correctNumeric: s.correctNumeric as number | null,
                numericTolerance: s.numericTolerance as number | null, marks: s.marks as number, negativeMarks: s.negativeMarks as number,
                tags: s.tags as string[], source: s.source as string | null, licence: s.licence as string | null,
                importBatchId: s.importBatchId as string | null,
                version: q.version + 1,
                options: {
                  create: s.options.map((o) => ({
                    label: o.label,
                    textEn: o.textEn,
                    textHi: o.textHi,
                    imageUrl: o.imageUrl ?? null,
                    contentBlocks: o.contentBlocks != null ? (o.contentBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
                    sortOrder: o.sortOrder,
                  })),
                },
              },
            });
          }
        }
        await tx.importBatch.update({ where: { id: batch.id }, data: { status: 'ROLLED_BACK' } });
        await this.audit.log(actor, { action: 'import.rollback', entityType: 'ImportBatch', entityId: batch.id, meta: { questions: changes.length } }, tx);
      },
      { timeout: 120_000 },
    );
    return { id: batch.id, status: 'ROLLED_BACK' };
  }

  list() {
    return this.prisma.importBatch.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, fileName: true, status: true, totalRows: true, validRows: true, errorRows: true, createdById: true, importedAt: true, createdAt: true },
    });
  }

  async get(id: string) {
    const b = await this.prisma.importBatch.findUnique({ where: { id } });
    if (!b) throw new NotFoundException('Import not found');
    const { rows: _rows, ...rest } = b;
    return rest;
  }
}
