import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  Prisma,
  type ClassificationMethod,
  type ClassificationStatus,
  type Difficulty,
  type ExamCategory,
  type ImportJobStatus,
  type QuestionType,
  type SyllabusNodeType,
} from '@prisma/client';
import {
  answerSpecSchema,
  contentBlockSchema,
  evaluateAnswerSpec,
  questionOptionSchema,
  type AnswerSpec,
  type ContentBlock,
} from '@testwise/shared';
import { createHash, randomUUID } from 'crypto';
import { createReadStream, existsSync } from 'fs';
import { mkdir, readFile, stat, writeFile } from 'fs/promises';
import { dirname, extname, isAbsolute, join, normalize, resolve } from 'path';
import { createInterface } from 'readline';
import { AuditService, type AuditActor } from '../common/audit.service';
import { parsePaging } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import { StorageService, UPLOAD_DIR } from '../common/storage.service';
import {
  imageMimeForExt,
  normalizeAnswerSpec,
  validateImageBuffer,
} from './import.service';

export interface ValidateStageOptions {
  dryRun?: boolean;
  includeHeld?: boolean;
  limit?: number;
  actorId?: string;
  batchSize?: number;
}

export interface CommitJobOptions {
  batchSize?: number;
  includeHeld?: boolean;
  limit?: number;
  actorId?: string;
  uploadDir?: string;
}

export interface JobCheckpoint {
  lastRefId?: string;
  batchNo?: number;
  includeHeld?: boolean;
}

interface RawV5Asset {
  kind: 'QUESTION' | 'SOLUTION' | 'OPTION' | 'PASSAGE';
  optionLabel?: string | null;
  position?: number;
  sha256: string;
  filename?: string;
  storageKey?: string | null;
  mimeType?: string;
  width?: number | null;
  height?: number | null;
  byteSize?: number;
  sourceUrl?: string | null;
  status?: string;
  error?: string | null;
}

interface RawV5Option {
  label: string;
  textEn?: string;
  textHi?: string | null;
  imageUrl?: string | null;
  contentBlocks?: unknown[];
  sortOrder?: number;
}

interface RawV5Classification {
  examSlug?: string | null;
  subjectSlug: string;
  chapterSlug?: string | null;
  topicSlug?: string | null;
  subtopicSlug?: string | null;
  isPrimary?: boolean;
  confidence?: number;
  method?: string;
  evidence?: string | null;
  status?: string;
}

interface RawV5Source {
  sourceQuestionId: string;
  examSlug: string;
  rawSubject?: string | null;
  rawChapter?: string | null;
  rawTopic?: string | null;
  rawSubtopic?: string | null;
  paperName?: string | null;
  examYear?: number | null;
  shiftLabel?: string | null;
  sourceUrl?: string | null;
  datasetName?: string | null;
  datasetSha256?: string | null;
  licenceName?: string | null;
  licenceUrl?: string | null;
  originalAnswerRaw?: string | null;
  rawPayload?: unknown;
}

interface RawV5Question {
  refId: string;
  canonicalHash?: string;
  type: QuestionType;
  examSlug?: string | null;
  subjectSlug: string;
  chapterSlug?: string | null;
  topicSlug?: string | null;
  subtopicSlug?: string | null;
  sourceDifficulty?: Difficulty | null;
  estimatedDifficulty?: Difficulty | null;
  expectedTimeSec?: number | null;
  marks?: number;
  negativeMarks?: number;
  textEn?: string;
  textHi?: string | null;
  contentBlocks?: unknown[];
  solutionEn?: string | null;
  solutionHi?: string | null;
  solutionBlocks?: unknown[];
  imageUrl?: string | null;
  solutionImageUrl?: string | null;
  options?: RawV5Option[];
  correctLabels?: string[];
  correctNumeric?: number | null;
  numericTolerance?: number | null;
  answerSpec?: unknown;
  assets?: RawV5Asset[];
  classifications?: RawV5Classification[];
  sources?: RawV5Source[];
  tags?: string[];
  holdReasons?: string[];
  disposition?: string;
  licenceStatus?: string;
}

interface NormalizedOption {
  label: string;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks: ContentBlock[] | null;
  sortOrder: number;
}

interface NormalizedAsset {
  kind: 'QUESTION' | 'SOLUTION' | 'OPTION' | 'PASSAGE';
  optionLabel: string | null;
  position: number;
  sha256: string;
  filename: string;
  sourceStorageKey: string | null;
  ext: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  byteSize: number;
  sourceUrl: string | null;
  status: 'VERIFIED' | 'FAILED';
  error: string | null;
}

interface NormalizedPayload {
  refId: string;
  canonicalHash: string | null;
  type: QuestionType;
  difficulty: Difficulty;
  sourceDifficulty: Difficulty | null;
  estimatedDifficulty: Difficulty | null;
  expectedTimeSec: number | null;
  examSlug: string | null;
  subjectSlug: string;
  chapterSlug: string | null;
  topicSlug: string | null;
  subtopicSlug: string | null;
  rawTopicName: string | null;
  rawSubtopicName: string | null;
  marks: number;
  negativeMarks: number;
  textEn: string;
  textHi: string | null;
  solutionEn: string | null;
  solutionHi: string | null;
  contentBlocks: ContentBlock[] | null;
  solutionBlocks: ContentBlock[] | null;
  imageUrl: string | null;
  solutionImageUrl: string | null;
  options: NormalizedOption[];
  correctLabels: string[];
  correctNumeric: number | null;
  numericTolerance: number | null;
  answerSpec: AnswerSpec | null;
  assets: NormalizedAsset[];
  sources: RawV5Source[];
  tags: string[];
}

interface CanonicalTaxonomyJson {
  version?: string;
  exams: {
    slug: string;
    nameEn: string;
    nameHi?: string | null;
    category: ExamCategory;
    sortOrder?: number;
    active?: boolean;
  }[];
  subjects: {
    slug: string;
    nameEn: string;
    nameHi?: string | null;
    sortOrder?: number;
  }[];
  chapters: {
    subjectSlug: string;
    slug: string;
    nameEn: string;
    nameHi?: string | null;
    description?: string | null;
    sortOrder?: number;
  }[];
  topics?: {
    subjectSlug: string;
    chapterSlug?: string | null;
    slug: string;
    nameEn: string;
    nameHi?: string | null;
    sortOrder?: number;
  }[];
  subtopics?: {
    subjectSlug: string;
    topicSlug: string;
    slug: string;
    nameEn: string;
    nameHi?: string | null;
    sortOrder?: number;
  }[];
  examSubjects: {
    examSlug: string;
    subjectSlug: string;
    displayNameEn?: string | null;
    displayNameHi?: string | null;
    sortOrder?: number;
    active?: boolean;
  }[];
  examSyllabusNodes: {
    nodeId: string;
    examSlug: string;
    parentNodeId: string | null;
    nodeType: SyllabusNodeType;
    subjectSlug?: string | null;
    chapterSlug?: string | null;
    topicSlug?: string | null;
    subtopicSlug?: string | null;
    titleEn: string;
    titleHi?: string | null;
    officialCode?: string | null;
    weightagePct?: number | null;
    weightagePercent?: number | null;
    sortOrder?: number;
    active?: boolean;
  }[];
}

interface VerifiedFileResult {
  ok: boolean;
  error?: string;
  ext: string;
  mimeType: string;
  sha256: string;
  byteSize: number;
  absPath?: string;
}

const DIFFICULTIES = new Set<Difficulty>(['EASY', 'MEDIUM', 'HARD']);
const QUESTION_TYPES = new Set<QuestionType>(['MCQ_SINGLE', 'MCQ_MULTI', 'NUMERIC']);
const NODE_DEPTH: Record<SyllabusNodeType, number> = {
  SUBJECT: 0,
  CHAPTER: 1,
  TOPIC: 2,
  SUBTOPIC: 3,
};

function findRepoRoot(): string {
  let cur = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(cur, 'pnpm-workspace.yaml')) || existsSync(join(cur, '.git'))) {
      return cur;
    }
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return process.cwd();
}

function resolveSourceDir(sourceDir: string, repoRoot: string): string {
  if (!sourceDir || !sourceDir.trim()) {
    throw new BadRequestException('sourceDir is required');
  }
  if (isAbsolute(sourceDir)) return sourceDir;
  const fromCwd = resolve(process.cwd(), sourceDir);
  if (existsSync(fromCwd)) return fromCwd;
  return resolve(repoRoot, sourceDir);
}

function resolveUploadBaseDir(overrideDir?: string): string {
  if (overrideDir) return overrideDir;
  if (existsSync(join(process.cwd(), 'apps', 'api', 'package.json'))) {
    return join(process.cwd(), 'apps', 'api', 'uploads');
  }
  return UPLOAD_DIR;
}

function publicBaseUrl(): string {
  return (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
}

function slugToTitle(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 120) || slug;
}

function cleanSubtopicTitle(raw: string | null | undefined, fallbackSlug: string): string {
  if (!raw?.trim()) return slugToTitle(fallbackSlug);
  const cleaned = raw.replace(/\s*\(L[123]\)\s*$/i, '').trim();
  return (cleaned || slugToTitle(fallbackSlug)).slice(0, 120);
}

function cleanTopicTitle(raw: string | null | undefined, fallbackSlug: string): string {
  if (!raw?.trim()) return slugToTitle(fallbackSlug);
  const val = raw.trim();
  if (/^[a-z0-9-]+$/.test(val) && val.includes('-')) return slugToTitle(val);
  return val.slice(0, 120);
}

function resolveSafeAssetPath(storageKey: string, sourceDir: string, repoRoot: string): string | null {
  const clean = normalize(storageKey).replace(/^[/\\]+/, '');
  if (!clean || clean.includes('..') || isAbsolute(storageKey)) return null;
  const candidates = [resolve(repoRoot, clean), resolve(process.cwd(), clean), resolve(sourceDir, clean)];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

function extractShaFromProjectedUrl(url: string): string | null {
  const m = /\/uploads\/questions\/([a-f0-9]{64})\.[a-z0-9]+$/i.exec(url);
  return m?.[1]?.toLowerCase() ?? null;
}

@Injectable()
export class ImportJobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  private async verifyAssetOnDisk(
    storageKey: string | null | undefined,
    expectedSha256: string | undefined,
    expectedBytes: number | undefined,
    sourceDir: string,
    repoRoot: string,
    cache: Map<string, VerifiedFileResult>,
  ): Promise<VerifiedFileResult> {
    if (!storageKey) {
      return { ok: false, error: 'missing_storage_key', ext: '', mimeType: 'application/octet-stream', sha256: expectedSha256 ?? '', byteSize: 0 };
    }
    const cacheKey = `${storageKey}::${expectedSha256 ?? ''}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const absPath = resolveSafeAssetPath(storageKey, sourceDir, repoRoot);
    if (!absPath) {
      const res: VerifiedFileResult = {
        ok: false,
        error: `missing_file:${storageKey}`,
        ext: extname(storageKey).toLowerCase(),
        mimeType: imageMimeForExt(extname(storageKey)),
        sha256: expectedSha256 ?? '',
        byteSize: 0,
      };
      cache.set(cacheKey, res);
      return res;
    }

    try {
      const buf = await readFile(absPath);
      const checked = validateImageBuffer(absPath, buf);
      if (expectedSha256 && checked.sha256 !== expectedSha256) {
        const res: VerifiedFileResult = {
          ok: false,
          error: `sha256_mismatch:${storageKey}`,
          ext: checked.ext,
          mimeType: checked.mimeType,
          sha256: checked.sha256,
          byteSize: checked.byteSize,
          absPath,
        };
        cache.set(cacheKey, res);
        return res;
      }
      if (expectedBytes && expectedBytes > 0 && checked.byteSize !== expectedBytes) {
        const res: VerifiedFileResult = {
          ok: false,
          error: `size_mismatch:${storageKey}`,
          ext: checked.ext,
          mimeType: checked.mimeType,
          sha256: checked.sha256,
          byteSize: checked.byteSize,
          absPath,
        };
        cache.set(cacheKey, res);
        return res;
      }
      const res: VerifiedFileResult = {
        ok: true,
        ext: checked.ext,
        mimeType: checked.mimeType,
        sha256: checked.sha256,
        byteSize: checked.byteSize,
        absPath,
      };
      cache.set(cacheKey, res);
      return res;
    } catch (err) {
      const res: VerifiedFileResult = {
        ok: false,
        error: err instanceof Error ? err.message : `invalid_image:${storageKey}`,
        ext: extname(storageKey).toLowerCase(),
        mimeType: imageMimeForExt(extname(storageKey)),
        sha256: expectedSha256 ?? '',
        byteSize: 0,
        absPath,
      };
      cache.set(cacheKey, res);
      return res;
    }
  }

  private async loadTaxonomyFile(dir: string): Promise<CanonicalTaxonomyJson> {
    const taxPath = join(dir, 'canonical-taxonomy.json');
    if (!existsSync(taxPath)) throw new BadRequestException(`Missing canonical-taxonomy.json in ${dir}`);
    return JSON.parse(await readFile(taxPath, 'utf8')) as CanonicalTaxonomyJson;
  }

  // ---------------------------------------------------------------- Inventory

  /** Inspects source artifacts, verifies SHA-256 integrity of images & streams questions.jsonl without DB/disk writes. */
  async inventory(sourceDir: string) {
    const repoRoot = findRepoRoot();
    const dir = resolveSourceDir(sourceDir, repoRoot);

    const fileNames = ['canonical-taxonomy.json', 'questions.jsonl', 'reconciliation-report.json', 'images-manifest.json'] as const;
    const files: Record<string, { exists: boolean; bytes: number; sha256?: string }> = {};
    for (const name of fileNames) {
      const fp = join(dir, name);
      if (!existsSync(fp)) {
        files[name] = { exists: false, bytes: 0 };
        continue;
      }
      const st = await stat(fp);
      let sha256: string | undefined;
      if (name !== 'questions.jsonl') {
        sha256 = createHash('sha256').update(await readFile(fp)).digest('hex');
      }
      files[name] = { exists: true, bytes: st.size, ...(sha256 ? { sha256 } : {}) };
    }

    if (!files['canonical-taxonomy.json'].exists || !files['questions.jsonl'].exists) {
      throw new BadRequestException(`Source directory ${dir} must contain canonical-taxonomy.json and questions.jsonl`);
    }

    const taxonomy = await this.loadTaxonomyFile(dir);
    const reconciliation = files['reconciliation-report.json'].exists
      ? (JSON.parse(await readFile(join(dir, 'reconciliation-report.json'), 'utf8')) as Record<string, unknown>)
      : null;
    const manifest = files['images-manifest.json'].exists
      ? (JSON.parse(await readFile(join(dir, 'images-manifest.json'), 'utf8')) as {
          images?: { sha256: string; relativePath?: string; storageKey?: string; bytes?: number }[];
        })
      : null;

    const assetCache = new Map<string, VerifiedFileResult>();
    const imageErrors: { storageKey: string; error: string }[] = [];
    let verifiedImages = 0;
    let missingImageFiles = 0;
    let sha256Mismatches = 0;
    let magicByteErrors = 0;

    for (const img of manifest?.images ?? []) {
      const rel = img.relativePath ?? img.storageKey ?? '';
      const check = await this.verifyAssetOnDisk(rel, img.sha256, img.bytes, dir, repoRoot, assetCache);
      if (check.ok) {
        verifiedImages++;
      } else {
        if (check.error?.startsWith('missing_file')) missingImageFiles++;
        else if (check.error?.startsWith('sha256_mismatch')) sha256Mismatches++;
        else magicByteErrors++;
        if (imageErrors.length < 25) imageErrors.push({ storageKey: rel, error: check.error ?? 'failed' });
      }
    }

    const dispositions: Record<string, number> = {};
    const byType: Record<string, number> = {};
    const byAnswerSpecKind: Record<string, number> = {};
    const byExam: Record<string, number> = {};
    const bySubject: Record<string, number> = {};
    const holdReasons: Record<string, number> = {};
    const clsByMethod: Record<string, number> = {};
    const clsByStatus: Record<string, number> = {};
    let totalQuestions = 0;
    let malformedLines = 0;
    let withAssets = 0;
    let verifiedAssetRefs = 0;
    let failedAssetRefs = 0;
    let missingTopicCount = 0;
    let missingSubtopicCount = 0;
    let unclassifiedReviewCount = 0;
    let totalClassifications = 0;

    const rl = createInterface({ input: createReadStream(join(dir, 'questions.jsonl'), 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      let q: RawV5Question;
      try {
        q = JSON.parse(line) as RawV5Question;
      } catch {
        malformedLines++;
        continue;
      }
      totalQuestions++;
      const disp = q.disposition ?? 'UNKNOWN';
      dispositions[disp] = (dispositions[disp] ?? 0) + 1;
      byType[q.type] = (byType[q.type] ?? 0) + 1;
      const specKind = (q.answerSpec as { kind?: string } | undefined)?.kind ?? 'MISSING';
      byAnswerSpecKind[specKind] = (byAnswerSpecKind[specKind] ?? 0) + 1;
      if (q.examSlug) byExam[q.examSlug] = (byExam[q.examSlug] ?? 0) + 1;
      if (q.subjectSlug) bySubject[q.subjectSlug] = (bySubject[q.subjectSlug] ?? 0) + 1;
      if (!q.topicSlug) missingTopicCount++;
      if (!q.subtopicSlug) missingSubtopicCount++;
      if (q.chapterSlug === 'unclassified-review') unclassifiedReviewCount++;

      for (const r of q.holdReasons ?? []) {
        holdReasons[r] = (holdReasons[r] ?? 0) + 1;
      }
      if ((q.assets ?? []).length > 0) withAssets++;
      for (const a of q.assets ?? []) {
        if (a.status === 'VERIFIED') verifiedAssetRefs++;
        else failedAssetRefs++;
      }
      for (const c of q.classifications ?? []) {
        totalClassifications++;
        const m = c.method ?? 'UNKNOWN';
        const s = c.status ?? 'UNKNOWN';
        clsByMethod[m] = (clsByMethod[m] ?? 0) + 1;
        clsByStatus[s] = (clsByStatus[s] ?? 0) + 1;
      }
    }

    let database: {
      reachable: boolean;
      exams: number;
      subjects: number;
      chapters: number;
      topics: number;
      subtopics: number;
      examSubjects: number;
      syllabusNodes: number;
      questions: number;
      pyqboxQuestions: number;
      importJobs: number;
    };
    try {
      database = {
        reachable: true,
        exams: this.prisma.exam?.count ? await this.prisma.exam.count() : 0,
        subjects: this.prisma.subject?.count ? await this.prisma.subject.count() : 0,
        chapters: this.prisma.chapter?.count ? await this.prisma.chapter.count() : 0,
        topics: this.prisma.topic?.count ? await this.prisma.topic.count() : 0,
        subtopics: this.prisma.subtopic?.count ? await this.prisma.subtopic.count() : 0,
        examSubjects: this.prisma.examSubject?.count ? await this.prisma.examSubject.count() : 0,
        syllabusNodes: this.prisma.examSyllabusNode?.count ? await this.prisma.examSyllabusNode.count() : 0,
        questions: this.prisma.question?.count ? await this.prisma.question.count() : 0,
        pyqboxQuestions: this.prisma.question?.count ? await this.prisma.question.count({ where: { refId: { startsWith: 'PYQBOX-' } } }) : 0,
        importJobs: this.prisma.importJob?.count ? await this.prisma.importJob.count() : 0,
      };
    } catch {
      database = {
        reachable: false,
        exams: 0,
        subjects: 0,
        chapters: 0,
        topics: 0,
        subtopics: 0,
        examSubjects: 0,
        syllabusNodes: 0,
        questions: 0,
        pyqboxQuestions: 0,
        importJobs: 0,
      };
    }

    return {
      sourceDir: dir,
      files,
      taxonomy: {
        version: taxonomy.version ?? 'v5',
        exams: taxonomy.exams?.length ?? 0,
        subjects: taxonomy.subjects?.length ?? 0,
        chapters: taxonomy.chapters?.length ?? 0,
        examSubjects: taxonomy.examSubjects?.length ?? 0,
        examSyllabusNodes: taxonomy.examSyllabusNodes?.length ?? 0,
      },
      reconciliation,
      images: {
        manifestCount: manifest?.images?.length ?? 0,
        verifiedFiles: verifiedImages,
        missingFiles: missingImageFiles,
        sha256Mismatches,
        magicByteErrors,
        sampleErrors: imageErrors,
      },
      questions: {
        total: totalQuestions,
        malformedLines,
        dispositions,
        byType,
        byAnswerSpecKind,
        byExam,
        bySubject,
        holdReasons,
        withAssets,
        verifiedAssetRefs,
        failedAssetRefs,
        missingTopicCount,
        missingSubtopicCount,
        unclassifiedReviewCount,
      },
      classifications: {
        total: totalClassifications,
        byMethod: clsByMethod,
        byStatus: clsByStatus,
      },
      database,
    };
  }

  // ---------------------------------------------------------------- Canonical Taxonomy Sync

  /**
   * Idempotently upserts Exam, Subject, ExamSubject, Chapter, Topic, Subtopic, and ExamSyllabusNode
   * in strict parent -> child order, preserving existing records and enriching missing `nameHi`.
   */
  async syncCanonicalTaxonomy(
    sourceDir: string,
    actor?: AuditActor,
    options: { dryRun?: boolean; includeJsonlTopics?: boolean } = {},
  ) {
    const repoRoot = findRepoRoot();
    const dir = resolveSourceDir(sourceDir, repoRoot);
    const taxonomy = await this.loadTaxonomyFile(dir);

    const topicCandidates = new Map<string, { subjectSlug: string; chapterSlug: string | null; slug: string; nameEn: string; nameHi?: string | null }>();
    const subtopicCandidates = new Map<string, { subjectSlug: string; topicSlug: string; slug: string; nameEn: string; nameHi?: string | null }>();

    for (const t of taxonomy.topics ?? []) {
      topicCandidates.set(`${t.subjectSlug}::${t.slug}`, {
        subjectSlug: t.subjectSlug,
        chapterSlug: t.chapterSlug ?? null,
        slug: t.slug,
        nameEn: t.nameEn,
        nameHi: t.nameHi ?? null,
      });
    }
    for (const st of taxonomy.subtopics ?? []) {
      subtopicCandidates.set(`${st.subjectSlug}::${st.topicSlug}::${st.slug}`, {
        subjectSlug: st.subjectSlug,
        topicSlug: st.topicSlug,
        slug: st.slug,
        nameEn: st.nameEn,
        nameHi: st.nameHi ?? null,
      });
    }

    const jsonlPath = join(dir, 'questions.jsonl');
    if (options.includeJsonlTopics !== false && existsSync(jsonlPath)) {
      const rl = createInterface({ input: createReadStream(jsonlPath, 'utf8'), crlfDelay: Infinity });
      for await (const line of rl) {
        if (!line.trim()) continue;
        let q: RawV5Question;
        try {
          q = JSON.parse(line) as RawV5Question;
        } catch {
          continue;
        }
        const firstSrc = q.sources?.[0];
        if (q.topicSlug && q.subjectSlug) {
          const k = `${q.subjectSlug}::${q.topicSlug}`;
          if (!topicCandidates.has(k)) {
            topicCandidates.set(k, {
              subjectSlug: q.subjectSlug,
              chapterSlug: q.chapterSlug ?? null,
              slug: q.topicSlug,
              nameEn: cleanTopicTitle(firstSrc?.rawTopic, q.topicSlug),
              nameHi: null,
            });
          }
        }
        if (q.subtopicSlug && q.topicSlug && q.subjectSlug) {
          const sk = `${q.subjectSlug}::${q.topicSlug}::${q.subtopicSlug}`;
          if (!subtopicCandidates.has(sk)) {
            subtopicCandidates.set(sk, {
              subjectSlug: q.subjectSlug,
              topicSlug: q.topicSlug,
              slug: q.subtopicSlug,
              nameEn: cleanSubtopicTitle(firstSrc?.rawSubtopic, q.subtopicSlug),
              nameHi: null,
            });
          }
        }
        for (const cls of q.classifications ?? []) {
          if (cls.topicSlug && cls.subjectSlug) {
            const k = `${cls.subjectSlug}::${cls.topicSlug}`;
            if (!topicCandidates.has(k)) {
              topicCandidates.set(k, {
                subjectSlug: cls.subjectSlug,
                chapterSlug: cls.chapterSlug ?? null,
                slug: cls.topicSlug,
                nameEn: slugToTitle(cls.topicSlug),
                nameHi: null,
              });
            }
          }
          if (cls.subtopicSlug && cls.topicSlug && cls.subjectSlug) {
            const sk = `${cls.subjectSlug}::${cls.topicSlug}::${cls.subtopicSlug}`;
            if (!subtopicCandidates.has(sk)) {
              subtopicCandidates.set(sk, {
                subjectSlug: cls.subjectSlug,
                topicSlug: cls.topicSlug,
                slug: cls.subtopicSlug,
                nameEn: slugToTitle(cls.subtopicSlug),
                nameHi: null,
              });
            }
          }
        }
      }
    }

    if (options.dryRun) {
      return {
        dryRun: true,
        exams: taxonomy.exams.length,
        subjects: taxonomy.subjects.length,
        examSubjects: taxonomy.examSubjects.length,
        chapters: taxonomy.chapters.length,
        topics: topicCandidates.size,
        subtopics: subtopicCandidates.size,
        syllabusNodes: taxonomy.examSyllabusNodes.length,
      };
    }

    // 1. Exams
    const existingExams = await this.prisma.exam.findMany();
    const examBySlug = new Map(existingExams.map((e) => [e.slug, e]));
    let examsCreated = 0;
    let examsEnriched = 0;
    for (const e of taxonomy.exams) {
      const existing = examBySlug.get(e.slug);
      if (existing) {
        if (!existing.nameHi && e.nameHi) {
          const updated = await this.prisma.exam.update({ where: { id: existing.id }, data: { nameHi: e.nameHi } });
          examBySlug.set(e.slug, updated);
          examsEnriched++;
        }
      } else {
        const created = await this.prisma.exam.create({
          data: {
            slug: e.slug,
            nameEn: e.nameEn,
            nameHi: e.nameHi ?? null,
            category: e.category,
            sortOrder: e.sortOrder ?? 0,
            active: e.active ?? true,
          },
        });
        examBySlug.set(e.slug, created);
        examsCreated++;
      }
    }

    // 2. Subjects
    const existingSubjects = await this.prisma.subject.findMany();
    const subjectBySlug = new Map(existingSubjects.map((s) => [s.slug, s]));
    let subjectsCreated = 0;
    let subjectsEnriched = 0;
    for (const s of taxonomy.subjects) {
      const existing = subjectBySlug.get(s.slug);
      if (existing) {
        if (!existing.nameHi && s.nameHi) {
          const updated = await this.prisma.subject.update({ where: { id: existing.id }, data: { nameHi: s.nameHi } });
          subjectBySlug.set(s.slug, updated);
          subjectsEnriched++;
        }
      } else {
        const created = await this.prisma.subject.create({
          data: { slug: s.slug, nameEn: s.nameEn, nameHi: s.nameHi ?? null },
        });
        subjectBySlug.set(s.slug, created);
        subjectsCreated++;
      }
    }

    // 3. ExamSubjects
    const existingExamSubjects = await this.prisma.examSubject.findMany();
    const esByKey = new Map(existingExamSubjects.map((es) => [`${es.examId}::${es.subjectId}`, es]));
    const newExamSubjects: Prisma.ExamSubjectCreateManyInput[] = [];
    let examSubjectsEnriched = 0;
    for (const es of taxonomy.examSubjects) {
      const exam = examBySlug.get(es.examSlug);
      const subject = subjectBySlug.get(es.subjectSlug);
      if (!exam || !subject) continue;
      const key = `${exam.id}::${subject.id}`;
      const existing = esByKey.get(key);
      if (existing) {
        if (!existing.displayNameHi && es.displayNameHi) {
          await this.prisma.examSubject.update({
            where: { id: existing.id },
            data: { displayNameHi: es.displayNameHi },
          });
          examSubjectsEnriched++;
        }
      } else {
        newExamSubjects.push({
          examId: exam.id,
          subjectId: subject.id,
          displayNameEn: es.displayNameEn ?? null,
          displayNameHi: es.displayNameHi ?? null,
          sortOrder: es.sortOrder ?? 0,
          active: es.active ?? true,
        });
      }
    }
    if (newExamSubjects.length) {
      await this.prisma.examSubject.createMany({ data: newExamSubjects, skipDuplicates: true });
    }

    // 4. Chapters
    const existingChapters = await this.prisma.chapter.findMany();
    const chapterByKey = new Map(existingChapters.map((c) => [`${c.subjectId}::${c.slug}`, c]));
    const newChapters: Prisma.ChapterCreateManyInput[] = [];
    let chaptersEnriched = 0;
    for (const c of taxonomy.chapters) {
      const subject = subjectBySlug.get(c.subjectSlug);
      if (!subject) continue;
      const key = `${subject.id}::${c.slug}`;
      const existing = chapterByKey.get(key);
      if (existing) {
        if (!existing.nameHi && c.nameHi) {
          await this.prisma.chapter.update({ where: { id: existing.id }, data: { nameHi: c.nameHi } });
          chaptersEnriched++;
        }
      } else {
        newChapters.push({
          subjectId: subject.id,
          slug: c.slug,
          nameEn: c.nameEn,
          nameHi: c.nameHi ?? null,
          description: c.description ?? null,
          sortOrder: c.sortOrder ?? 0,
        });
      }
    }
    if (newChapters.length) {
      await this.prisma.chapter.createMany({ data: newChapters, skipDuplicates: true });
    }
    const allChapters = await this.prisma.chapter.findMany();
    const chapterIdByKey = new Map(allChapters.map((c) => [`${c.subjectId}::${c.slug}`, c.id]));

    // 5. Topics
    const existingTopics = await this.prisma.topic.findMany();
    const topicByKey = new Map(existingTopics.map((t) => [`${t.subjectId}::${t.slug}`, t]));
    const newTopics: Prisma.TopicCreateManyInput[] = [];
    let topicsEnriched = 0;
    let topicIdx = 0;
    for (const t of topicCandidates.values()) {
      const subject = subjectBySlug.get(t.subjectSlug);
      if (!subject) continue;
      const key = `${subject.id}::${t.slug}`;
      const existing = topicByKey.get(key);
      if (existing) {
        if (!existing.nameHi && t.nameHi) {
          await this.prisma.topic.update({ where: { id: existing.id }, data: { nameHi: t.nameHi } });
          topicsEnriched++;
        }
      } else {
        const chapterId = t.chapterSlug ? chapterIdByKey.get(`${subject.id}::${t.chapterSlug}`) ?? null : null;
        newTopics.push({
          subjectId: subject.id,
          chapterId,
          slug: t.slug,
          nameEn: t.nameEn,
          nameHi: t.nameHi ?? null,
          sortOrder: ++topicIdx,
        });
      }
    }
    if (newTopics.length) {
      for (let i = 0; i < newTopics.length; i += 500) {
        await this.prisma.topic.createMany({ data: newTopics.slice(i, i + 500), skipDuplicates: true });
      }
    }
    const allTopics = await this.prisma.topic.findMany();
    const topicIdByKey = new Map(allTopics.map((t) => [`${t.subjectId}::${t.slug}`, t.id]));

    // 6. Subtopics
    const existingSubtopics = await this.prisma.subtopic.findMany();
    const subtopicByKey = new Map(existingSubtopics.map((st) => [`${st.topicId}::${st.slug}`, st]));
    const newSubtopics: Prisma.SubtopicCreateManyInput[] = [];
    let subtopicsEnriched = 0;
    let subtopicIdx = 0;
    for (const st of subtopicCandidates.values()) {
      const subject = subjectBySlug.get(st.subjectSlug);
      if (!subject) continue;
      const topicId = topicIdByKey.get(`${subject.id}::${st.topicSlug}`);
      if (!topicId) continue;
      const key = `${topicId}::${st.slug}`;
      const existing = subtopicByKey.get(key);
      if (existing) {
        if (!existing.nameHi && st.nameHi) {
          await this.prisma.subtopic.update({ where: { id: existing.id }, data: { nameHi: st.nameHi } });
          subtopicsEnriched++;
        }
      } else {
        newSubtopics.push({
          topicId,
          slug: st.slug,
          nameEn: st.nameEn,
          nameHi: st.nameHi ?? null,
          sortOrder: ++subtopicIdx,
        });
      }
    }
    if (newSubtopics.length) {
      for (let i = 0; i < newSubtopics.length; i += 500) {
        await this.prisma.subtopic.createMany({ data: newSubtopics.slice(i, i + 500), skipDuplicates: true });
      }
    }
    const allSubtopics = await this.prisma.subtopic.findMany();
    const subtopicIdByKey = new Map(allSubtopics.map((st) => [`${st.topicId}::${st.slug}`, st.id]));

    // 7. ExamSyllabusNodes (strict parent -> child order)
    const existingNodes = await this.prisma.examSyllabusNode.findMany();
    const nodeCompositeKey = (n: {
      examId: string;
      nodeType: SyllabusNodeType;
      subjectId?: string | null;
      chapterId?: string | null;
      topicId?: string | null;
      subtopicId?: string | null;
    }) => `${n.examId}::${n.nodeType}::${n.subjectId ?? ''}::${n.chapterId ?? ''}::${n.topicId ?? ''}::${n.subtopicId ?? ''}`;

    const existingNodeByKey = new Map(existingNodes.map((n) => [nodeCompositeKey(n), n]));
    const nodeIdToDbId = new Map<string, string>();
    const sortedNodes = [...(taxonomy.examSyllabusNodes ?? [])].sort(
      (a, b) => NODE_DEPTH[a.nodeType] - NODE_DEPTH[b.nodeType] || (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    );

    let nodesCreated = 0;
    let nodesEnriched = 0;
    const levels: SyllabusNodeType[] = ['SUBJECT', 'CHAPTER', 'TOPIC', 'SUBTOPIC'];

    for (const level of levels) {
      const levelNodes = sortedNodes.filter((n) => n.nodeType === level);
      const toCreate: { nodeId: string; data: Prisma.ExamSyllabusNodeCreateManyInput }[] = [];

      for (const n of levelNodes) {
        const exam = examBySlug.get(n.examSlug);
        if (!exam) continue;
        const subjectId = n.subjectSlug ? subjectBySlug.get(n.subjectSlug)?.id ?? null : null;
        const chapterId = subjectId && n.chapterSlug ? chapterIdByKey.get(`${subjectId}::${n.chapterSlug}`) ?? null : null;
        const topicId = subjectId && n.topicSlug ? topicIdByKey.get(`${subjectId}::${n.topicSlug}`) ?? null : null;
        const subtopicId = topicId && n.subtopicSlug ? subtopicIdByKey.get(`${topicId}::${n.subtopicSlug}`) ?? null : null;
        const parentId = n.parentNodeId ? nodeIdToDbId.get(n.parentNodeId) ?? null : null;
        const compKey = nodeCompositeKey({ examId: exam.id, nodeType: n.nodeType, subjectId, chapterId, topicId, subtopicId });
        const existing = existingNodeByKey.get(compKey);

        if (existing) {
          nodeIdToDbId.set(n.nodeId, existing.id);
          if (!existing.titleHi && n.titleHi) {
            await this.prisma.examSyllabusNode.update({
              where: { id: existing.id },
              data: { titleHi: n.titleHi },
            });
            nodesEnriched++;
          }
        } else {
          toCreate.push({
            nodeId: n.nodeId,
            data: {
              examId: exam.id,
              parentId,
              nodeType: n.nodeType,
              subjectId,
              chapterId,
              topicId,
              subtopicId,
              titleEn: n.titleEn,
              titleHi: n.titleHi ?? null,
              officialCode: n.officialCode ?? null,
              weightagePercent: n.weightagePercent ?? n.weightagePct ?? null,
              sortOrder: n.sortOrder ?? 0,
              active: n.active ?? true,
            },
          });
        }
      }

      if (toCreate.length) {
        await this.prisma.examSyllabusNode.createMany({ data: toCreate.map((x) => x.data) });
        const reloaded = await this.prisma.examSyllabusNode.findMany({ where: { nodeType: level } });
        for (const r of reloaded) {
          existingNodeByKey.set(nodeCompositeKey(r), r);
        }
        for (const item of toCreate) {
          const compKey = nodeCompositeKey({
            examId: item.data.examId,
            nodeType: item.data.nodeType,
            subjectId: item.data.subjectId,
            chapterId: item.data.chapterId,
            topicId: item.data.topicId,
            subtopicId: item.data.subtopicId,
          });
          const created = existingNodeByKey.get(compKey);
          if (created) nodeIdToDbId.set(item.nodeId, created.id);
        }
        nodesCreated += toCreate.length;
      }
    }

    if (actor) {
      await this.audit.log(actor, {
        action: 'taxonomy.sync_canonical',
        entityType: 'CanonicalTaxonomy',
        meta: {
          examsCreated,
          examsEnriched,
          subjectsCreated,
          subjectsEnriched,
          examSubjectsCreated: newExamSubjects.length,
          chaptersCreated: newChapters.length,
          topicsCreated: newTopics.length,
          subtopicsCreated: newSubtopics.length,
          nodesCreated,
        },
      });
    }

    return {
      dryRun: false,
      exams: { total: taxonomy.exams.length, created: examsCreated, enriched: examsEnriched },
      subjects: { total: taxonomy.subjects.length, created: subjectsCreated, enriched: subjectsEnriched },
      examSubjects: { total: taxonomy.examSubjects.length, created: newExamSubjects.length, enriched: examSubjectsEnriched },
      chapters: { total: taxonomy.chapters.length, created: newChapters.length, enriched: chaptersEnriched },
      topics: { total: topicCandidates.size, created: newTopics.length, enriched: topicsEnriched },
      subtopics: { total: subtopicCandidates.size, created: newSubtopics.length, enriched: subtopicsEnriched },
      syllabusNodes: { total: taxonomy.examSyllabusNodes.length, created: nodesCreated, enriched: nodesEnriched },
    };
  }

  // ---------------------------------------------------------------- Validate & Stage

  private normalizeBlocks(
    rawBlocks: unknown[] | undefined,
    assetsBySha: Map<string, NormalizedAsset>,
    isHeld: boolean,
    errors: string[],
    fieldName: string,
  ): ContentBlock[] | null {
    if (!rawBlocks || !rawBlocks.length) return null;
    const base = publicBaseUrl();
    const mapped: unknown[] = [];

    for (const item of rawBlocks) {
      if (!item || typeof item !== 'object') {
        errors.push(`${fieldName}: invalid content block`);
        continue;
      }
      const b = item as Record<string, unknown>;
      if (b.type === 'image') {
        const sha = typeof b.assetSha256 === 'string' ? b.assetSha256 : undefined;
        const matchedAsset = sha ? assetsBySha.get(sha) : undefined;
        let url = typeof b.url === 'string' ? b.url : '';
        if (!url) {
          if (matchedAsset && matchedAsset.status === 'VERIFIED' && matchedAsset.sourceStorageKey) {
            url = `${base}/uploads/questions/${matchedAsset.sha256}${matchedAsset.ext}`;
          } else if (isHeld) {
            url = matchedAsset?.sourceUrl || (typeof b.storageKey === 'string' ? b.storageKey : 'asset://failed');
          } else {
            errors.push(`${fieldName}: image block missing verified storageKey`);
            continue;
          }
        }
        const width = typeof b.width === 'number' && Number.isInteger(b.width) && b.width > 0 ? b.width : undefined;
        const height = typeof b.height === 'number' && Number.isInteger(b.height) && b.height > 0 ? b.height : undefined;
        mapped.push({
          type: 'image',
          url,
          ...(typeof b.assetId === 'string' ? { assetId: b.assetId } : {}),
          ...(typeof b.alt === 'string' && b.alt ? { alt: b.alt } : {}),
          ...(typeof b.caption === 'string' && b.caption ? { caption: b.caption } : {}),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        });
      } else {
        mapped.push(b);
      }
    }

    const parsed = contentBlockSchema.array().safeParse(mapped);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push(`${fieldName}.${issue.path.join('.') || 'block'}: ${issue.message}`);
      }
      return null;
    }
    return parsed.data;
  }

  private async validateAndNormalizeRecord(
    q: RawV5Question,
    lineNo: number,
    seenRefs: Set<string>,
    taxLookups: {
      exams: Set<string>;
      subjects: Set<string>;
      chapters: Set<string>;
    },
    sourceDir: string,
    repoRoot: string,
    assetCache: Map<string, VerifiedFileResult>,
  ): Promise<{
    valid: boolean;
    stagingStatus: 'VALIDATED' | 'FAILED';
    errors: string[];
    normalized: NormalizedPayload | null;
  }> {
    const errors: string[] = [];
    const disposition = q.disposition ?? 'READY_DRAFT';
    const isHeld = disposition === 'HELD';

    if (!q.refId || typeof q.refId !== 'string' || q.refId.length > 80) {
      errors.push('Invalid or missing refId');
    } else if (seenRefs.has(q.refId)) {
      errors.push(`Duplicate refId ${q.refId}`);
    } else {
      seenRefs.add(q.refId);
    }

    if (!QUESTION_TYPES.has(q.type)) {
      errors.push(`Invalid question type: ${String(q.type)}`);
    }

    if (!q.subjectSlug || !taxLookups.subjects.has(q.subjectSlug)) {
      errors.push(`Unknown subjectSlug "${q.subjectSlug}"`);
    }
    if (q.examSlug && !taxLookups.exams.has(q.examSlug)) {
      errors.push(`Unknown examSlug "${q.examSlug}"`);
    }
    if (q.chapterSlug && q.subjectSlug && !taxLookups.chapters.has(`${q.subjectSlug}::${q.chapterSlug}`)) {
      errors.push(`Unknown chapterSlug "${q.subjectSlug}::${q.chapterSlug}"`);
    }
    for (const cls of q.classifications ?? []) {
      if (!cls.subjectSlug || !taxLookups.subjects.has(cls.subjectSlug)) {
        errors.push(`Classification unknown subjectSlug "${cls.subjectSlug}"`);
      }
      if (cls.examSlug && !taxLookups.exams.has(cls.examSlug)) {
        errors.push(`Classification unknown examSlug "${cls.examSlug}"`);
      }
      if (cls.chapterSlug && cls.subjectSlug && !taxLookups.chapters.has(`${cls.subjectSlug}::${cls.chapterSlug}`)) {
        errors.push(`Classification unknown chapterSlug "${cls.subjectSlug}::${cls.chapterSlug}"`);
      }
    }

    // Verify assets on disk (NO writes to uploads/!)
    const normalizedAssets: NormalizedAsset[] = [];
    const assetsBySha = new Map<string, NormalizedAsset>();
    for (const rawAsset of q.assets ?? []) {
      if (rawAsset.status !== 'VERIFIED' || !rawAsset.storageKey) {
        const err = rawAsset.error ?? 'asset_unverified';
        if (!isHeld) errors.push(`Asset failed (${rawAsset.kind}): ${err}`);
        const na: NormalizedAsset = {
          kind: rawAsset.kind,
          optionLabel: rawAsset.optionLabel ?? null,
          position: rawAsset.position ?? 0,
          sha256: rawAsset.sha256,
          filename: rawAsset.filename ?? 'unknown',
          sourceStorageKey: null,
          ext: extname(rawAsset.filename ?? '') || '.png',
          mimeType: rawAsset.mimeType ?? 'application/octet-stream',
          width: rawAsset.width ?? null,
          height: rawAsset.height ?? null,
          byteSize: rawAsset.byteSize ?? 0,
          sourceUrl: rawAsset.sourceUrl ?? null,
          status: 'FAILED',
          error: err,
        };
        normalizedAssets.push(na);
        assetsBySha.set(na.sha256, na);
        continue;
      }

      const verified = await this.verifyAssetOnDisk(
        rawAsset.storageKey,
        rawAsset.sha256,
        rawAsset.byteSize,
        sourceDir,
        repoRoot,
        assetCache,
      );
      if (!verified.ok) {
        if (!isHeld) errors.push(`Asset verification failed (${rawAsset.storageKey}): ${verified.error}`);
      }
      const na: NormalizedAsset = {
        kind: rawAsset.kind,
        optionLabel: rawAsset.optionLabel ?? null,
        position: rawAsset.position ?? 0,
        sha256: rawAsset.sha256,
        filename: rawAsset.filename ?? `${rawAsset.sha256}${verified.ext}`,
        sourceStorageKey: verified.ok ? rawAsset.storageKey : null,
        ext: verified.ext || extname(rawAsset.storageKey) || '.png',
        mimeType: verified.mimeType || rawAsset.mimeType || 'image/png',
        width: rawAsset.width ?? null,
        height: rawAsset.height ?? null,
        byteSize: verified.byteSize || rawAsset.byteSize || 0,
        sourceUrl: rawAsset.sourceUrl ?? null,
        status: verified.ok ? 'VERIFIED' : 'FAILED',
        error: verified.error ?? null,
      };
      normalizedAssets.push(na);
      assetsBySha.set(na.sha256, na);
    }

    const contentBlocks = this.normalizeBlocks(q.contentBlocks, assetsBySha, isHeld, errors, 'contentBlocks');
    const solutionBlocks = this.normalizeBlocks(q.solutionBlocks, assetsBySha, isHeld, errors, 'solutionBlocks');

    const textEn = (q.textEn ?? '').trim();
    const hasVerifiedImagePrompt = (contentBlocks ?? []).some((b) => b.type === 'image') &&
      normalizedAssets.some((a) => a.kind === 'QUESTION' && a.status === 'VERIFIED');
    if (!textEn && !hasVerifiedImagePrompt && !isHeld) {
      errors.push('Prompt requires non-empty textEn or verified image block');
    }
    if (!isHeld) {
      if (textEn.length > 20000) errors.push('textEn exceeds 20000 characters');
      if ((q.solutionEn ?? '').length > 20000) errors.push('solutionEn exceeds 20000 characters');
    }

    const base = publicBaseUrl();
    const firstQAsset = normalizedAssets.find((a) => a.kind === 'QUESTION' && a.status === 'VERIFIED');
    const firstSAsset = normalizedAssets.find((a) => a.kind === 'SOLUTION' && a.status === 'VERIFIED');
    const projectedQImg = firstQAsset ? `${base}/uploads/questions/${firstQAsset.sha256}${firstQAsset.ext}` : null;
    const projectedSImg = firstSAsset ? `${base}/uploads/questions/${firstSAsset.sha256}${firstSAsset.ext}` : null;

    const normalizedOptions: NormalizedOption[] = [];
    if (q.type !== 'NUMERIC') {
      for (const [idx, opt] of (q.options ?? []).entries()) {
        const optBlocks = this.normalizeBlocks(opt.contentBlocks, assetsBySha, isHeld, errors, `options[${opt.label}].contentBlocks`);
        const optAsset = normalizedAssets.find((a) => a.kind === 'OPTION' && a.optionLabel === opt.label && a.status === 'VERIFIED');
        const optImgUrl = optAsset ? `${base}/uploads/questions/${optAsset.sha256}${optAsset.ext}` : null;
        const optCheck = questionOptionSchema.safeParse({
          label: opt.label,
          textEn: opt.textEn ?? '',
          textHi: opt.textHi ?? null,
          imageUrl: optImgUrl,
          contentBlocks: optBlocks,
        });
        if (!optCheck.success && !isHeld) {
          for (const issue of optCheck.error.issues) {
            errors.push(`options[${opt.label}].${issue.path.join('.')}: ${issue.message}`);
          }
        }
        normalizedOptions.push({
          label: opt.label,
          textEn: opt.textEn ?? '',
          textHi: opt.textHi ?? null,
          imageUrl: optImgUrl,
          contentBlocks: optBlocks,
          sortOrder: opt.sortOrder ?? idx + 1,
        });
      }
      if (!isHeld && normalizedOptions.length < 2) {
        errors.push('MCQ question requires at least 2 options');
      }
    }

    const correctLabels = q.type === 'NUMERIC' ? [] : (q.correctLabels ?? []).map((l) => l.trim().toUpperCase()).filter(Boolean);
    const specResult = normalizeAnswerSpec(q.answerSpec, {
      type: q.type,
      correctLabels,
      correctNumeric: q.correctNumeric ?? null,
      numericTolerance: q.numericTolerance ?? null,
    });
    if (!specResult.spec && !isHeld) {
      errors.push(`answerSpec: ${specResult.error ?? 'invalid answerSpec'}`);
    }
    if (!isHeld && q.type !== 'NUMERIC') {
      const optLabels = new Set(normalizedOptions.map((o) => o.label));
      if (correctLabels.length === 0) errors.push('Missing correctLabels');
      if (q.type === 'MCQ_SINGLE' && correctLabels.length !== 1) errors.push('MCQ_SINGLE requires exactly 1 correctLabel');
      for (const lbl of correctLabels) {
        if (!optLabels.has(lbl)) errors.push(`Correct label ${lbl} missing from options`);
      }
    }

    const rawDiff = q.estimatedDifficulty ?? q.sourceDifficulty ?? 'MEDIUM';
    const difficulty: Difficulty = DIFFICULTIES.has(rawDiff) ? rawDiff : 'MEDIUM';
    const firstSrc = q.sources?.[0];

    const normalized: NormalizedPayload = {
      refId: q.refId ?? `LINE-${lineNo}`,
      canonicalHash: q.canonicalHash ?? null,
      type: QUESTION_TYPES.has(q.type) ? q.type : 'MCQ_SINGLE',
      difficulty,
      sourceDifficulty: q.sourceDifficulty && DIFFICULTIES.has(q.sourceDifficulty) ? q.sourceDifficulty : null,
      estimatedDifficulty: q.estimatedDifficulty && DIFFICULTIES.has(q.estimatedDifficulty) ? q.estimatedDifficulty : null,
      expectedTimeSec: q.expectedTimeSec ?? null,
      examSlug: q.examSlug ?? null,
      subjectSlug: q.subjectSlug,
      chapterSlug: q.chapterSlug ?? null,
      topicSlug: q.topicSlug ?? null,
      subtopicSlug: q.subtopicSlug ?? null,
      rawTopicName: firstSrc?.rawTopic ?? null,
      rawSubtopicName: firstSrc?.rawSubtopic ?? null,
      marks: typeof q.marks === 'number' && q.marks >= 0 ? q.marks : 1,
      negativeMarks: typeof q.negativeMarks === 'number' && q.negativeMarks >= 0 ? q.negativeMarks : 0,
      textEn: q.textEn ?? '',
      textHi: q.textHi ?? null,
      solutionEn: q.solutionEn ?? null,
      solutionHi: q.solutionHi ?? null,
      contentBlocks,
      solutionBlocks,
      imageUrl: projectedQImg,
      solutionImageUrl: projectedSImg,
      options: normalizedOptions,
      correctLabels,
      correctNumeric: q.correctNumeric ?? null,
      numericTolerance: q.numericTolerance ?? null,
      answerSpec: specResult.spec,
      assets: normalizedAssets,
      sources: (q.sources ?? []).map((s) => ({
        examSlug: s.examSlug,
        rawSubject: s.rawSubject ?? null,
        rawChapter: s.rawChapter ?? null,
        rawTopic: s.rawTopic ?? null,
        rawSubtopic: s.rawSubtopic ?? null,
        paperName: s.paperName ?? null,
        examYear: s.examYear ?? null,
        shiftLabel: s.shiftLabel ?? null,
        sourceUrl: s.sourceUrl ?? null,
        sourceQuestionId: s.sourceQuestionId,
        datasetName: s.datasetName ?? null,
        datasetSha256: s.datasetSha256 ?? null,
        licenceName: s.licenceName ?? null,
        licenceUrl: s.licenceUrl ?? null,
        originalAnswerRaw: s.originalAnswerRaw ?? null,
      })),
      tags: (q.tags ?? []).slice(0, 20),
    };

    const valid = errors.length === 0;
    return {
      valid,
      stagingStatus: valid ? 'VALIDATED' : 'FAILED',
      errors,
      normalized,
    };
  }

  /**
   * Streams questions.jsonl line-by-line (constant memory), validates schema, answerSpec, contentBlocks,
   * taxonomy refs, and asset SHA-256/magic-bytes, and writes QuestionStaging in batched createMany chunks.
   * In dryRun mode, writes zero DB rows and zero files to uploads/questions/.
   */
  async validateAndStage(sourceDir: string, options: ValidateStageOptions = {}) {
    const repoRoot = findRepoRoot();
    const dir = resolveSourceDir(sourceDir, repoRoot);
    const jsonlPath = join(dir, 'questions.jsonl');
    if (!existsSync(jsonlPath)) throw new BadRequestException(`Missing questions.jsonl in ${dir}`);

    const taxonomy = await this.loadTaxonomyFile(dir);
    const taxLookups = {
      exams: new Set(taxonomy.exams.map((e) => e.slug)),
      subjects: new Set(taxonomy.subjects.map((s) => s.slug)),
      chapters: new Set(taxonomy.chapters.map((c) => `${c.subjectSlug}::${c.slug}`)),
    };

    let jobId: string | null = null;
    if (!options.dryRun) {
      const job = await this.prisma.importJob.create({
        data: {
          sourceDir: dir,
          jobType: 'BULK_V5',
          status: 'STAGING',
          createdById: options.actorId ?? null,
          startedAt: new Date(),
        },
      });
      jobId = job.id;
      await this.prisma.importJob.update({
        where: { id: job.id },
        data: { status: 'VALIDATING' },
      });
    }

    const chunkSize = Math.min(1000, Math.max(50, options.batchSize ?? 500));
    const seenRefs = new Set<string>();
    const assetCache = new Map<string, VerifiedFileResult>();
    let stagingBuffer: Prisma.QuestionStagingCreateManyInput[] = [];

    let totalItems = 0;
    let validReadyCount = 0;
    let heldCount = 0;
    let failedCount = 0;
    let lineNo = 0;
    const errorsSample: { line: number; refId?: string; errors: string[] }[] = [];

    const rl = createInterface({ input: createReadStream(jsonlPath, 'utf8'), crlfDelay: Infinity });
    try {
      for await (const line of rl) {
        if (!line.trim()) continue;
        if (options.limit && totalItems >= options.limit) {
          rl.close();
          break;
        }
        lineNo++;
        totalItems++;

        let q: RawV5Question;
        try {
          q = JSON.parse(line) as RawV5Question;
        } catch {
          failedCount++;
          if (errorsSample.length < 200) {
            errorsSample.push({ line: lineNo, errors: ['Malformed JSON line'] });
          }
          continue;
        }

        const disposition = q.disposition ?? 'READY_DRAFT';
        if (disposition === 'HELD') heldCount++;

        const validated = await this.validateAndNormalizeRecord(
          q,
          lineNo,
          seenRefs,
          taxLookups,
          dir,
          repoRoot,
          assetCache,
        );

        if (validated.valid) {
          if (disposition !== 'HELD') validReadyCount++;
        } else {
          failedCount++;
          if (errorsSample.length < 200) {
            errorsSample.push({ line: lineNo, refId: q.refId, errors: validated.errors });
          }
        }

        if (!options.dryRun && jobId) {
          const sourceHash = createHash('sha256').update(line).digest('hex');
          stagingBuffer.push({
            jobId,
            refId: q.refId || `LINE-${lineNo}`,
            sourceHash,
            disposition,
            reasons: q.holdReasons ?? [],
            rawPayload: { refId: q.refId ?? null, disposition } as unknown as Prisma.InputJsonValue,
            normalizedPayload: validated.normalized
              ? (validated.normalized as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
            classificationPayload: q.classifications
              ? (q.classifications as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
            errorMessage: validated.errors.length ? validated.errors.join('; ') : null,
            status: validated.stagingStatus,
          });

          if (stagingBuffer.length >= chunkSize) {
            await this.prisma.questionStaging.createMany({ data: stagingBuffer, skipDuplicates: true });
            stagingBuffer = [];
          }
        }
      }

      if (!options.dryRun && jobId && stagingBuffer.length > 0) {
        await this.prisma.questionStaging.createMany({ data: stagingBuffer, skipDuplicates: true });
        stagingBuffer = [];
      }
    } catch (err) {
      if (!options.dryRun && jobId) {
        await this.prisma.importJob.update({
          where: { id: jobId },
          data: {
            status: 'FAILED',
            errorLog: { message: err instanceof Error ? err.message : String(err) } as Prisma.InputJsonValue,
          },
        });
      }
      throw err;
    }

    const assetChecks = [...assetCache.values()];
    const assetStats = {
      uniqueFilesChecked: assetChecks.length,
      verifiedFiles: assetChecks.filter((a) => a.ok).length,
      failedFiles: assetChecks.filter((a) => !a.ok).length,
    };

    const summary = {
      totalItems,
      validReadyCount,
      heldCount,
      failedCount,
      includeHeld: Boolean(options.includeHeld),
      limit: options.limit ?? null,
      assetStats,
    };

    if (!options.dryRun && jobId) {
      const finalStatus: ImportJobStatus =
        totalItems > 0 && validReadyCount === 0 && (!options.includeHeld || heldCount === 0) && failedCount > 0
          ? 'FAILED'
          : 'PENDING';

      await this.prisma.importJob.update({
        where: { id: jobId },
        data: {
          status: finalStatus,
          totalItems,
          heldItems: heldCount,
          failedItems: failedCount,
          summary: summary as unknown as Prisma.InputJsonValue,
          errorLog: errorsSample.length ? (errorsSample as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        },
      });

      if (options.actorId) {
        await this.audit.log(
          { type: 'ADMIN', id: options.actorId },
          { action: 'import_job.stage', entityType: 'ImportJob', entityId: jobId, meta: summary },
        );
      }

      return {
        dryRun: false,
        jobId,
        status: finalStatus,
        ...summary,
        errorsSample,
      };
    }

    return {
      dryRun: true,
      jobId: null,
      status: 'DRY_RUN',
      ...summary,
      errorsSample,
    };
  }

  // ---------------------------------------------------------------- Commit & Resume

  private async ensureAssetCommitted(
    asset: NormalizedAsset,
    sourceDir: string,
    repoRoot: string,
    uploadBaseDir: string,
    writtenShaCache: Map<string, { url: string; storageKey: string }>,
    useExternalStorage = false,
  ): Promise<{ url: string; storageKey: string }> {
    if (asset.status !== 'VERIFIED' || !asset.sourceStorageKey) {
      return {
        url: asset.sourceUrl ?? 'asset://failed',
        storageKey: asset.sourceStorageKey ?? 'failed',
      };
    }
    const cached = writtenShaCache.get(asset.sha256);
    if (cached) return cached;

    const absSrc = resolveSafeAssetPath(asset.sourceStorageKey, sourceDir, repoRoot);
    if (!absSrc) {
      throw new ConflictException(`Asset source file missing at commit: ${asset.sourceStorageKey}`);
    }
    const buf = await readFile(absSrc);
    const checked = validateImageBuffer(absSrc, buf);
    if (checked.sha256 !== asset.sha256) {
      throw new ConflictException(`Asset SHA-256 mismatch at commit for ${asset.sourceStorageKey}`);
    }

    const fileName = `${asset.sha256}${checked.ext}`;
    const relStorageKey = `uploads/questions/${fileName}`;
    let url = `${publicBaseUrl()}/uploads/questions/${fileName}`;
    if (useExternalStorage && this.storage) {
      const publicKey = `questions/${fileName}`;
      url = await this.storage.savePublicAsset(publicKey, checked.mimeType, buf);
    } else {
      const targetPath = join(uploadBaseDir, 'questions', fileName);
      if (!existsSync(targetPath)) {
        await mkdir(dirname(targetPath), { recursive: true });
        try {
          await writeFile(targetPath, buf, { flag: 'wx' });
        } catch (e: unknown) {
          if ((e as NodeJS.ErrnoException)?.code !== 'EEXIST') throw e;
        }
      }
    }
    const result = { url, storageKey: relStorageKey };
    writtenShaCache.set(asset.sha256, result);
    return result;
  }

  private rewriteBlocksWithAssets(
    blocks: ContentBlock[] | null | undefined,
    assetMapBySha: Map<string, { id: string; url: string }>,
  ): ContentBlock[] | null {
    if (!blocks?.length) return null;
    return blocks.map((b) => {
      if (b.type === 'image') {
        const sha = extractShaFromProjectedUrl(b.url);
        const match = sha ? assetMapBySha.get(sha) : undefined;
        if (match) {
          return { ...b, url: match.url, assetId: match.id };
        }
      }
      return b;
    });
  }

  /**
   * Commits staged rows in resumable transactional batches, deduplicating assets by SHA-256
   * into `uploads/questions/<sha256><ext>` and persisting checkpoint `{ lastRefId, batchNo }` after every batch.
   */
  async commitJob(jobId: string, options: CommitJobOptions = {}, fromResume = false) {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Import job not found');

    const allowedStatuses: ImportJobStatus[] = fromResume
      ? ['PENDING', 'STAGING', 'VALIDATING', 'CLASSIFYING', 'PAUSED', 'FAILED', 'IMPORTING']
      : ['PENDING', 'STAGING', 'VALIDATING', 'CLASSIFYING', 'PAUSED'];
    if (!allowedStatuses.includes(job.status)) {
      throw new ConflictException(`Import job cannot be committed from status ${job.status}`);
    }

    const batchSize = Math.min(1000, Math.max(1, options.batchSize ?? 500));
    const includeHeld = Boolean(options.includeHeld);
    const repoRoot = findRepoRoot();
    const dir = resolveSourceDir(job.sourceDir, repoRoot);
    const uploadBaseDir = resolveUploadBaseDir(options.uploadDir);

    // Ensure canonical taxonomy exists before writing questions.
    await this.syncCanonicalTaxonomy(dir, undefined, { includeJsonlTopics: true });

    const [exams, subjects, chapters, topics, subtopics, syllabusNodes] = await Promise.all([
      this.prisma.exam.findMany(),
      this.prisma.subject.findMany(),
      this.prisma.chapter.findMany(),
      this.prisma.topic.findMany(),
      this.prisma.subtopic.findMany(),
      this.prisma.examSyllabusNode.findMany(),
    ]);

    const examBySlug = new Map(exams.map((e) => [e.slug, e]));
    const subjectBySlug = new Map(subjects.map((s) => [s.slug, s]));
    const chapterIdByKey = new Map(chapters.map((c) => [`${c.subjectId}::${c.slug}`, c.id]));
    const topicIdByKey = new Map(topics.map((t) => [`${t.subjectId}::${t.slug}`, t.id]));
    const subtopicIdByKey = new Map(subtopics.map((st) => [`${st.topicId}::${st.slug}`, st.id]));

    const syllabusNodeIdByKey = new Map<string, string>();
    for (const n of syllabusNodes) {
      syllabusNodeIdByKey.set(
        `${n.examId}::${n.nodeType}::${n.subjectId ?? ''}::${n.chapterId ?? ''}::${n.topicId ?? ''}::${n.subtopicId ?? ''}`,
        n.id,
      );
    }

    const resolveSyllabusNodeId = (
      examId: string | null,
      subjectId: string,
      chapterId: string | null,
      topicId: string | null,
      subtopicId: string | null,
    ): string | null => {
      if (!examId) return null;
      if (subtopicId) {
        const hit = syllabusNodeIdByKey.get(`${examId}::SUBTOPIC::${subjectId}::${chapterId ?? ''}::${topicId ?? ''}::${subtopicId}`);
        if (hit) return hit;
      }
      if (topicId) {
        const hit = syllabusNodeIdByKey.get(`${examId}::TOPIC::${subjectId}::${chapterId ?? ''}::${topicId}::`);
        if (hit) return hit;
      }
      if (chapterId) {
        const hit = syllabusNodeIdByKey.get(`${examId}::CHAPTER::${subjectId}::${chapterId}::::`);
        if (hit) return hit;
      }
      return syllabusNodeIdByKey.get(`${examId}::SUBJECT::${subjectId}::::::`) ?? null;
    };

    await this.prisma.importJob.update({
      where: { id: jobId },
      data: { status: 'IMPORTING', startedAt: job.startedAt ?? new Date() },
    });

    const prevCheckpoint = (job.checkpoint as JobCheckpoint | null) ?? {};
    let lastRefId = prevCheckpoint.includeHeld === includeHeld ? prevCheckpoint.lastRefId : undefined;
    let batchNo = prevCheckpoint.batchNo ?? 0;

    let totalProcessed = job.processedItems;
    let totalCreated = job.createdItems;
    let totalUpdated = job.updatedItems;
    let totalFailed = job.failedItems;
    let totalSkipped = job.skippedItems;
    let runProcessed = 0;
    let pausedExternally = false;
    const writtenShaCache = new Map<string, { url: string; storageKey: string }>();

    try {
      while (true) {
        const current = await this.prisma.importJob.findUnique({ where: { id: jobId }, select: { status: true } });
        if (current?.status === 'PAUSED') {
          pausedExternally = true;
          break;
        }

        const remaining = options.limit != null ? options.limit - runProcessed : undefined;
        if (remaining != null && remaining <= 0) break;
        const take = remaining != null ? Math.min(batchSize, remaining) : batchSize;

        const stagedRows = await this.prisma.questionStaging.findMany({
          where: {
            jobId,
            status: { in: ['STAGED', 'VALIDATED'] },
            ...(includeHeld ? {} : { disposition: { not: 'HELD' } }),
            ...(lastRefId ? { refId: { gt: lastRefId } } : {}),
          },
          orderBy: { refId: 'asc' },
          take,
        });

        if (stagedRows.length === 0) break;
        batchNo++;

        // Pre-write deduplicated verified assets to uploads/questions/<sha256><ext> before batch transaction.
        const rowPayloads = new Map<string, NormalizedPayload>();
        const committedAssetBySha = new Map<string, { url: string; storageKey: string }>();
        for (const row of stagedRows) {
          const payload = row.normalizedPayload as unknown as NormalizedPayload | null;
          if (!payload) continue;
          rowPayloads.set(row.id, payload);
          for (const asset of payload.assets ?? []) {
            if (asset.status === 'VERIFIED' && asset.sourceStorageKey) {
              const useExternal = Boolean(!options.uploadDir && this.storage?.isExternalEnabled?.());
              const info = await this.ensureAssetCommitted(asset, dir, repoRoot, uploadBaseDir, writtenShaCache, useExternal);
              committedAssetBySha.set(asset.sha256, info);
            }
          }
        }

        const batchResult = await this.prisma.$transaction(
          async (tx) => {
            let batchCreated = 0;
            let batchUpdated = 0;
            let batchSkipped = 0;
            let batchFailed = 0;

            const useBulkFastPath =
              typeof tx.question.createMany === 'function' &&
              typeof (tx as unknown as { $executeRaw?: unknown }).$executeRaw === 'function';

            // Pre-resolve missing Topics & Subtopics once per batch to avoid thousands of upsert roundtrips.
            if (typeof tx.topic.createMany === 'function') {
              const missingTopicsMap = new Map<string, { subjectId: string; chapterId: string | null; slug: string; nameEn: string }>();
              for (const row of stagedRows) {
                const payload = rowPayloads.get(row.id);
                if (!payload || !payload.topicSlug) continue;
                const subj = subjectBySlug.get(payload.subjectSlug);
                if (!subj) continue;
                const tKey = `${subj.id}::${payload.topicSlug}`;
                if (!topicIdByKey.has(tKey) && !missingTopicsMap.has(tKey)) {
                  const chapId = payload.chapterSlug ? chapterIdByKey.get(`${subj.id}::${payload.chapterSlug}`) ?? null : null;
                  missingTopicsMap.set(tKey, {
                    subjectId: subj.id,
                    chapterId: chapId,
                    slug: payload.topicSlug,
                    nameEn: cleanTopicTitle(payload.rawTopicName, payload.topicSlug),
                  });
                }
              }
              if (missingTopicsMap.size > 0) {
                await tx.topic.createMany({ data: Array.from(missingTopicsMap.values()), skipDuplicates: true });
                const reloadedTopics = await tx.topic.findMany({
                  where: { slug: { in: Array.from(new Set(Array.from(missingTopicsMap.values()).map((t) => t.slug))) } },
                  select: { id: true, subjectId: true, slug: true },
                });
                for (const t of reloadedTopics) {
                  topicIdByKey.set(`${t.subjectId}::${t.slug}`, t.id);
                }
              }
            }

            if (typeof tx.subtopic.createMany === 'function') {
              const missingSubtopicsMap = new Map<string, { topicId: string; slug: string; nameEn: string }>();
              for (const row of stagedRows) {
                const payload = rowPayloads.get(row.id);
                if (!payload || !payload.topicSlug || !payload.subtopicSlug) continue;
                const subj = subjectBySlug.get(payload.subjectSlug);
                if (!subj) continue;
                const topId = topicIdByKey.get(`${subj.id}::${payload.topicSlug}`);
                if (!topId) continue;
                const stKey = `${topId}::${payload.subtopicSlug}`;
                if (!subtopicIdByKey.has(stKey) && !missingSubtopicsMap.has(stKey)) {
                  missingSubtopicsMap.set(stKey, {
                    topicId: topId,
                    slug: payload.subtopicSlug,
                    nameEn: cleanSubtopicTitle(payload.rawSubtopicName, payload.subtopicSlug),
                  });
                }
              }
              if (missingSubtopicsMap.size > 0) {
                await tx.subtopic.createMany({ data: Array.from(missingSubtopicsMap.values()), skipDuplicates: true });
                const reloadedSubs = await tx.subtopic.findMany({
                  where: { slug: { in: Array.from(new Set(Array.from(missingSubtopicsMap.values()).map((st) => st.slug))) } },
                  select: { id: true, topicId: true, slug: true },
                });
                for (const st of reloadedSubs) {
                  subtopicIdByKey.set(`${st.topicId}::${st.slug}`, st.id);
                }
              }
            }

            // Pre-fetch existing questions by refId & canonicalHash once per batch (2 queries instead of 1000).
            const batchRefIds = Array.from(new Set(Array.from(rowPayloads.values()).map((p) => p.refId)));
            const batchHashes = Array.from(
              new Set(Array.from(rowPayloads.values()).map((p) => p.canonicalHash).filter((h): h is string => Boolean(h))),
            );
            const [existingByRefList, existingByHashList] = await Promise.all([
              batchRefIds.length ? tx.question.findMany({ where: { refId: { in: batchRefIds } } }) : Promise.resolve([]),
              batchHashes.length ? tx.question.findMany({ where: { canonicalHash: { in: batchHashes } } }) : Promise.resolve([]),
            ]);
            const existingByRefMap = new Map<string, (typeof existingByRefList)[number]>();
            for (const q of existingByRefList) {
              if (q.refId) existingByRefMap.set(q.refId, q);
            }
            const existingByHashMap = new Map<string, (typeof existingByHashList)[number]>();
            for (const q of existingByHashList) {
              if (q.canonicalHash && !existingByHashMap.has(q.canonicalHash)) existingByHashMap.set(q.canonicalHash, q);
            }

            const bulkQuestions: Prisma.QuestionCreateManyInput[] = [];
            const bulkOptions: Prisma.QuestionOptionCreateManyInput[] = [];
            const bulkClassifications: Prisma.QuestionClassificationCreateManyInput[] = [];
            const bulkSources: Prisma.QuestionSourceCreateManyInput[] = [];
            const bulkAssets: Prisma.QuestionAssetCreateManyInput[] = [];
            const bulkImportedPairs: { stagingId: string; questionId: string }[] = [];

            for (const row of stagedRows) {
              const payload = rowPayloads.get(row.id);
              if (!payload) {
                await tx.questionStaging.update({
                  where: { id: row.id },
                  data: { status: 'FAILED', errorMessage: 'Missing normalizedPayload' },
                });
                batchFailed++;
                continue;
              }

              const subject = subjectBySlug.get(payload.subjectSlug);
              if (!subject) {
                await tx.questionStaging.update({
                  where: { id: row.id },
                  data: { status: 'FAILED', errorMessage: `Unknown subject ${payload.subjectSlug}` },
                });
                batchFailed++;
                continue;
              }

              const examId = payload.examSlug ? examBySlug.get(payload.examSlug)?.id ?? null : null;
              const chapterId = payload.chapterSlug ? chapterIdByKey.get(`${subject.id}::${payload.chapterSlug}`) ?? null : null;

              let topicId: string | null = null;
              if (payload.topicSlug) {
                const tKey = `${subject.id}::${payload.topicSlug}`;
                topicId = topicIdByKey.get(tKey) ?? null;
                if (!topicId) {
                  const t = await tx.topic.upsert({
                    where: { subjectId_slug: { subjectId: subject.id, slug: payload.topicSlug } },
                    create: {
                      subjectId: subject.id,
                      chapterId,
                      slug: payload.topicSlug,
                      nameEn: cleanTopicTitle(payload.rawTopicName, payload.topicSlug),
                    },
                    update: {},
                  });
                  topicId = t.id;
                  topicIdByKey.set(tKey, t.id);
                }
              }

              let subtopicId: string | null = null;
              if (payload.subtopicSlug && topicId) {
                const stKey = `${topicId}::${payload.subtopicSlug}`;
                subtopicId = subtopicIdByKey.get(stKey) ?? null;
                if (!subtopicId) {
                  const st = await tx.subtopic.upsert({
                    where: { topicId_slug: { topicId, slug: payload.subtopicSlug } },
                    create: {
                      topicId,
                      slug: payload.subtopicSlug,
                      nameEn: cleanSubtopicTitle(payload.rawSubtopicName, payload.subtopicSlug),
                    },
                    update: {},
                  });
                  subtopicId = st.id;
                  subtopicIdByKey.set(stKey, st.id);
                }
              }

              const clsList = (row.classificationPayload as unknown as RawV5Classification[] | null) ?? [];
              const sourceRows = (payload.sources ?? []).map((s) => ({
                examSlug: s.examSlug,
                rawSubject: s.rawSubject ?? null,
                rawChapter: s.rawChapter ?? null,
                rawTopic: s.rawTopic ?? null,
                rawSubtopic: s.rawSubtopic ?? null,
                paperName: s.paperName ?? null,
                examYear: s.examYear ?? null,
                shiftLabel: s.shiftLabel ?? null,
                sourceUrl: s.sourceUrl ?? null,
                sourceQuestionId: s.sourceQuestionId,
                datasetName: s.datasetName ?? null,
                datasetSha256: s.datasetSha256 ?? null,
                licenceName: s.licenceName ?? null,
                licenceUrl: s.licenceUrl ?? null,
                originalAnswerRaw: s.originalAnswerRaw ?? null,
                rawPayload: s.rawPayload != null ? (s.rawPayload as Prisma.InputJsonValue) : Prisma.DbNull,
              }));

              const byRef = existingByRefMap.get(payload.refId) ?? null;
              const byHash = !byRef && payload.canonicalHash ? existingByHashMap.get(payload.canonicalHash) ?? null : null;
              const existing = byRef ?? (byHash && row.disposition !== 'HELD' ? byHash : null);

              if (existing && existing.status !== 'DRAFT') {
                if (sourceRows.length) {
                  await tx.questionSource.createMany({
                    data: sourceRows.map((s) => ({ ...s, questionId: existing.id })),
                    skipDuplicates: true,
                  });
                }
                await tx.questionStaging.update({
                  where: { id: row.id },
                  data: { status: 'SKIPPED', questionId: existing.id },
                });
                batchSkipped++;
                continue;
              }

              const firstQAsset = payload.assets.find((a) => a.kind === 'QUESTION' && a.status === 'VERIFIED');
              const firstSAsset = payload.assets.find((a) => a.kind === 'SOLUTION' && a.status === 'VERIFIED');
              const qImgUrl = firstQAsset ? committedAssetBySha.get(firstQAsset.sha256)?.url ?? null : null;
              const sImgUrl = firstSAsset ? committedAssetBySha.get(firstSAsset.sha256)?.url ?? null : null;

              const baseQuestionFields = {
                refId: payload.refId,
                canonicalHash: payload.canonicalHash,
                canonicalQuestionId: !existing && byHash && row.disposition === 'HELD' ? byHash.id : null,
                type: payload.type,
                difficulty: payload.difficulty,
                sourceDifficulty: payload.sourceDifficulty,
                estimatedDifficulty: payload.estimatedDifficulty,
                expectedTimeSec: payload.expectedTimeSec,
                status: 'DRAFT' as const,
                contentVerified: false,
                publishEligible: false,
                licenceStatus: 'UNVERIFIED' as const,
                examId,
                subjectId: subject.id,
                chapterId,
                topicId,
                subtopicId,
                textEn: payload.textEn,
                textHi: payload.textHi,
                solutionEn: payload.solutionEn,
                solutionHi: payload.solutionHi,
                imageUrl: qImgUrl,
                solutionImageUrl: sImgUrl,
                contentBlocks: payload.contentBlocks ? (payload.contentBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
                solutionBlocks: payload.solutionBlocks ? (payload.solutionBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
                answerSpec: payload.answerSpec ? (payload.answerSpec as Prisma.InputJsonValue) : Prisma.DbNull,
                correctLabels: payload.correctLabels,
                correctNumeric: payload.correctNumeric,
                numericTolerance: payload.numericTolerance,
                marks: payload.marks,
                negativeMarks: payload.negativeMarks,
                tags: payload.tags,
                importJobId: jobId,
              };

              if (!existing && useBulkFastPath) {
                const questionId = randomUUID();
                const optionIdByLabel = new Map<string, string>();
                const rawOptions = payload.type === 'NUMERIC' ? [] : payload.options;
                for (const opt of rawOptions) {
                  optionIdByLabel.set(opt.label, randomUUID());
                }

                const qAssetMap = new Map<string, { id: string; url: string }>();
                const sAssetMap = new Map<string, { id: string; url: string }>();
                const optAssetMapByLabel = new Map<string, Map<string, { id: string; url: string }>>();

                for (const asset of payload.assets) {
                  const committedInfo =
                    asset.status === 'VERIFIED' ? committedAssetBySha.get(asset.sha256) : undefined;
                  const assetUrl = committedInfo?.url ?? asset.sourceUrl ?? 'asset://failed';
                  const assetStorageKey = committedInfo?.storageKey ?? asset.sourceStorageKey ?? 'failed';
                  const optId = asset.kind === 'OPTION' && asset.optionLabel ? optionIdByLabel.get(asset.optionLabel) ?? null : null;
                  const assetId = randomUUID();

                  bulkAssets.push({
                    id: assetId,
                    questionId,
                    optionId: optId,
                    kind: asset.kind,
                    position: asset.position,
                    sha256: asset.sha256,
                    mimeType: asset.mimeType,
                    width: asset.width,
                    height: asset.height,
                    byteSize: asset.byteSize,
                    storageKey: assetStorageKey,
                    url: assetUrl,
                    sourceUrl: asset.sourceUrl,
                    status: asset.status === 'VERIFIED' ? 'VERIFIED' : 'FAILED',
                  });

                  const ref = { id: assetId, url: assetUrl };
                  if (asset.kind === 'QUESTION') qAssetMap.set(asset.sha256, ref);
                  else if (asset.kind === 'SOLUTION') sAssetMap.set(asset.sha256, ref);
                  else if (asset.kind === 'OPTION' && asset.optionLabel) {
                    if (!optAssetMapByLabel.has(asset.optionLabel)) {
                      optAssetMapByLabel.set(asset.optionLabel, new Map());
                    }
                    optAssetMapByLabel.get(asset.optionLabel)!.set(asset.sha256, ref);
                  }
                }

                const patchedQBlocks = qAssetMap.size > 0 ? this.rewriteBlocksWithAssets(payload.contentBlocks, qAssetMap) : null;
                const patchedSBlocks = sAssetMap.size > 0 ? this.rewriteBlocksWithAssets(payload.solutionBlocks, sAssetMap) : null;

                bulkQuestions.push({
                  id: questionId,
                  ...baseQuestionFields,
                  ...(patchedQBlocks ? { contentBlocks: patchedQBlocks as Prisma.InputJsonValue } : {}),
                  ...(patchedSBlocks ? { solutionBlocks: patchedSBlocks as Prisma.InputJsonValue } : {}),
                  createdById: options.actorId ?? null,
                });

                for (const opt of rawOptions) {
                  const optAsset = payload.assets.find(
                    (a) => a.kind === 'OPTION' && a.optionLabel === opt.label && a.status === 'VERIFIED',
                  );
                  const optUrl = optAsset ? committedAssetBySha.get(optAsset.sha256)?.url ?? null : opt.imageUrl;
                  const mapForOpt = optAssetMapByLabel.get(opt.label);
                  const patchedOptBlocks =
                    mapForOpt && opt.contentBlocks?.length
                      ? this.rewriteBlocksWithAssets(opt.contentBlocks, mapForOpt)
                      : opt.contentBlocks;
                  bulkOptions.push({
                    id: optionIdByLabel.get(opt.label)!,
                    questionId,
                    label: opt.label,
                    textEn: opt.textEn,
                    textHi: opt.textHi,
                    imageUrl: optUrl,
                    contentBlocks: patchedOptBlocks ? (patchedOptBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
                    sortOrder: opt.sortOrder,
                  });
                }

                for (const cls of clsList) {
                  const cSubj = subjectBySlug.get(cls.subjectSlug);
                  if (!cSubj) continue;
                  const cExamId = cls.examSlug ? examBySlug.get(cls.examSlug)?.id ?? null : null;
                  const cChapId = cls.chapterSlug ? chapterIdByKey.get(`${cSubj.id}::${cls.chapterSlug}`) ?? null : null;
                  const cTopId = cls.topicSlug ? topicIdByKey.get(`${cSubj.id}::${cls.topicSlug}`) ?? null : null;
                  const cSubId = cls.subtopicSlug && cTopId ? subtopicIdByKey.get(`${cTopId}::${cls.subtopicSlug}`) ?? null : null;
                  const cNodeId = resolveSyllabusNodeId(cExamId, cSubj.id, cChapId, cTopId, cSubId);
                  bulkClassifications.push({
                    questionId,
                    examId: cExamId,
                    subjectId: cSubj.id,
                    chapterId: cChapId,
                    topicId: cTopId,
                    subtopicId: cSubId,
                    syllabusNodeId: cNodeId,
                    isPrimary: Boolean(cls.isPrimary),
                    confidence: cls.confidence ?? 1.0,
                    method: (cls.method as ClassificationMethod | undefined) ?? 'SOURCE_METADATA',
                    evidence: cls.evidence ?? null,
                    status: (cls.status as ClassificationStatus | undefined) ?? 'VERIFIED',
                  });
                }

                for (const s of sourceRows) {
                  bulkSources.push({ ...s, questionId });
                }

                bulkImportedPairs.push({ stagingId: row.id, questionId });
                existingByRefMap.set(payload.refId, { id: questionId, refId: payload.refId, canonicalHash: payload.canonicalHash, status: 'DRAFT', version: 1 } as (typeof existingByRefList)[number]);
                if (payload.canonicalHash && !existingByHashMap.has(payload.canonicalHash)) {
                  existingByHashMap.set(payload.canonicalHash, { id: questionId, refId: payload.refId, canonicalHash: payload.canonicalHash, status: 'DRAFT', version: 1 } as (typeof existingByRefList)[number]);
                }
                batchCreated++;
                continue;
              }

              const optionCreateData = payload.type === 'NUMERIC'
                ? []
                : payload.options.map((opt) => {
                    const optAsset = payload.assets.find(
                      (a) => a.kind === 'OPTION' && a.optionLabel === opt.label && a.status === 'VERIFIED',
                    );
                    const optUrl = optAsset ? committedAssetBySha.get(optAsset.sha256)?.url ?? null : opt.imageUrl;
                    return {
                      label: opt.label,
                      textEn: opt.textEn,
                      textHi: opt.textHi,
                      imageUrl: optUrl,
                      contentBlocks: opt.contentBlocks ? (opt.contentBlocks as Prisma.InputJsonValue) : Prisma.DbNull,
                      sortOrder: opt.sortOrder,
                    };
                  });

              const clsCreateData: Prisma.QuestionClassificationCreateWithoutQuestionInput[] = [];
              for (const cls of clsList) {
                const cSubj = subjectBySlug.get(cls.subjectSlug);
                if (!cSubj) continue;
                const cExamId = cls.examSlug ? examBySlug.get(cls.examSlug)?.id ?? null : null;
                const cChapId = cls.chapterSlug ? chapterIdByKey.get(`${cSubj.id}::${cls.chapterSlug}`) ?? null : null;
                const cTopId = cls.topicSlug ? topicIdByKey.get(`${cSubj.id}::${cls.topicSlug}`) ?? null : null;
                const cSubId = cls.subtopicSlug && cTopId ? subtopicIdByKey.get(`${cTopId}::${cls.subtopicSlug}`) ?? null : null;
                const cNodeId = resolveSyllabusNodeId(cExamId, cSubj.id, cChapId, cTopId, cSubId);
                clsCreateData.push({
                  ...(cExamId ? { exam: { connect: { id: cExamId } } } : {}),
                  subject: { connect: { id: cSubj.id } },
                  ...(cChapId ? { chapter: { connect: { id: cChapId } } } : {}),
                  ...(cTopId ? { topic: { connect: { id: cTopId } } } : {}),
                  ...(cSubId ? { subtopic: { connect: { id: cSubId } } } : {}),
                  ...(cNodeId ? { syllabusNode: { connect: { id: cNodeId } } } : {}),
                  isPrimary: Boolean(cls.isPrimary),
                  confidence: cls.confidence ?? 1.0,
                  method: ((cls.method as ClassificationMethod | undefined) ?? 'SOURCE_METADATA'),
                  evidence: cls.evidence ?? null,
                  status: ((cls.status as ClassificationStatus | undefined) ?? 'VERIFIED'),
                });
              }

              let questionId: string;
              let createdOptions: { id: string; label: string }[] = [];

              if (existing) {
                await tx.questionOption.deleteMany({ where: { questionId: existing.id } });
                await tx.questionClassification.deleteMany({ where: { questionId: existing.id } });
                await tx.questionAsset.deleteMany({ where: { questionId: existing.id } });
                const updatedQ = await tx.question.update({
                  where: { id: existing.id },
                  data: {
                    ...baseQuestionFields,
                    version: existing.version + 1,
                    ...(optionCreateData.length ? { options: { create: optionCreateData } } : {}),
                    ...(clsCreateData.length ? { classifications: { create: clsCreateData } } : {}),
                    ...(sourceRows.length ? { sources: { createMany: { data: sourceRows, skipDuplicates: true } } } : {}),
                  },
                  include: { options: { select: { id: true, label: true } } },
                });
                questionId = updatedQ.id;
                createdOptions = updatedQ.options;
                batchUpdated++;
              } else {
                const createdQ = await tx.question.create({
                  data: {
                    ...baseQuestionFields,
                    createdById: options.actorId ?? null,
                    ...(optionCreateData.length ? { options: { create: optionCreateData } } : {}),
                    ...(clsCreateData.length ? { classifications: { create: clsCreateData } } : {}),
                    ...(sourceRows.length ? { sources: { createMany: { data: sourceRows, skipDuplicates: true } } } : {}),
                  },
                  include: { options: { select: { id: true, label: true } } },
                });
                questionId = createdQ.id;
                createdOptions = createdQ.options;
                batchCreated++;
              }

              // Create QuestionAsset records and rewrite image blocks with assetId + final URL.
              if (payload.assets.length > 0) {
                const optionIdByLabel = new Map(createdOptions.map((o) => [o.label, o.id]));
                const qAssetMap = new Map<string, { id: string; url: string }>();
                const sAssetMap = new Map<string, { id: string; url: string }>();
                const optAssetMapByLabel = new Map<string, Map<string, { id: string; url: string }>>();

                for (const asset of payload.assets) {
                  const committedInfo =
                    asset.status === 'VERIFIED' ? committedAssetBySha.get(asset.sha256) : undefined;
                  const assetUrl = committedInfo?.url ?? asset.sourceUrl ?? 'asset://failed';
                  const assetStorageKey = committedInfo?.storageKey ?? asset.sourceStorageKey ?? 'failed';
                  const optId = asset.kind === 'OPTION' && asset.optionLabel ? optionIdByLabel.get(asset.optionLabel) ?? null : null;

                  const createdAsset = await tx.questionAsset.create({
                    data: {
                      questionId,
                      optionId: optId,
                      kind: asset.kind,
                      position: asset.position,
                      sha256: asset.sha256,
                      mimeType: asset.mimeType,
                      width: asset.width,
                      height: asset.height,
                      byteSize: asset.byteSize,
                      storageKey: assetStorageKey,
                      url: assetUrl,
                      sourceUrl: asset.sourceUrl,
                      status: asset.status === 'VERIFIED' ? 'VERIFIED' : 'FAILED',
                    },
                  });

                  const ref = { id: createdAsset.id, url: assetUrl };
                  if (asset.kind === 'QUESTION') qAssetMap.set(asset.sha256, ref);
                  else if (asset.kind === 'SOLUTION') sAssetMap.set(asset.sha256, ref);
                  else if (asset.kind === 'OPTION' && asset.optionLabel) {
                    if (!optAssetMapByLabel.has(asset.optionLabel)) {
                      optAssetMapByLabel.set(asset.optionLabel, new Map());
                    }
                    optAssetMapByLabel.get(asset.optionLabel)!.set(asset.sha256, ref);
                  }
                }

                const patchedQBlocks = this.rewriteBlocksWithAssets(payload.contentBlocks, qAssetMap);
                const patchedSBlocks = this.rewriteBlocksWithAssets(payload.solutionBlocks, sAssetMap);
                if (patchedQBlocks || patchedSBlocks) {
                  await tx.question.update({
                    where: { id: questionId },
                    data: {
                      ...(patchedQBlocks ? { contentBlocks: patchedQBlocks as Prisma.InputJsonValue } : {}),
                      ...(patchedSBlocks ? { solutionBlocks: patchedSBlocks as Prisma.InputJsonValue } : {}),
                    },
                  });
                }

                for (const opt of payload.options) {
                  const mapForOpt = optAssetMapByLabel.get(opt.label);
                  const optDbId = optionIdByLabel.get(opt.label);
                  if (mapForOpt && optDbId && opt.contentBlocks?.length) {
                    const patchedOptBlocks = this.rewriteBlocksWithAssets(opt.contentBlocks, mapForOpt);
                    if (patchedOptBlocks) {
                      await tx.questionOption.update({
                        where: { id: optDbId },
                        data: { contentBlocks: patchedOptBlocks as Prisma.InputJsonValue },
                      });
                    }
                  }
                }
              }

              await tx.questionStaging.update({
                where: { id: row.id },
                data: { status: 'IMPORTED', questionId },
              });
            }

            if (bulkQuestions.length > 0) {
              await tx.question.createMany({ data: bulkQuestions });
              if (bulkOptions.length > 0) await tx.questionOption.createMany({ data: bulkOptions });
              if (bulkClassifications.length > 0) {
                await tx.questionClassification.createMany({ data: bulkClassifications });
              }
              if (bulkSources.length > 0) {
                await tx.questionSource.createMany({ data: bulkSources, skipDuplicates: true });
              }
              if (bulkAssets.length > 0) await tx.questionAsset.createMany({ data: bulkAssets });
              const stagingIds = bulkImportedPairs.map((p) => p.stagingId);
              const questionIds = bulkImportedPairs.map((p) => p.questionId);
              await tx.$executeRaw`
                UPDATE "QuestionStaging" AS qs
                SET "status" = 'IMPORTED',
                    "questionId" = v.qid,
                    "normalizedPayload" = NULL,
                    "classificationPayload" = NULL,
                    "updatedAt" = NOW()
                FROM (SELECT * FROM unnest(${stagingIds}::text[], ${questionIds}::text[]) AS t(id, qid)) AS v
                WHERE qs.id = v.id
              `;
            }

            const batchProcessed = batchCreated + batchUpdated + batchSkipped + batchFailed;
            const nextLastRefId = stagedRows[stagedRows.length - 1].refId;
            await tx.importJob.update({
              where: { id: jobId },
              data: {
                processedItems: totalProcessed + batchProcessed,
                createdItems: totalCreated + batchCreated,
                updatedItems: totalUpdated + batchUpdated,
                skippedItems: totalSkipped + batchSkipped,
                failedItems: totalFailed + batchFailed,
                checkpoint: { lastRefId: nextLastRefId, batchNo, includeHeld } as Prisma.InputJsonValue,
              },
            });

            return { batchProcessed, batchCreated, batchUpdated, batchSkipped, batchFailed, nextLastRefId };
          },
          { timeout: 120_000 },
        );

        totalProcessed += batchResult.batchProcessed;
        totalCreated += batchResult.batchCreated;
        totalUpdated += batchResult.batchUpdated;
        totalSkipped += batchResult.batchSkipped;
        totalFailed += batchResult.batchFailed;
        runProcessed += stagedRows.length;
        lastRefId = batchResult.nextLastRefId;
      }

      const remainingCount = await this.prisma.questionStaging.count({
        where: {
          jobId,
          status: { in: ['STAGED', 'VALIDATED'] },
          ...(includeHeld ? {} : { disposition: { not: 'HELD' } }),
        },
      });

      const finalStatus: ImportJobStatus = pausedExternally || remainingCount > 0 ? 'PAUSED' : 'COMPLETED';
      const updatedJob = await this.prisma.importJob.update({
        where: { id: jobId },
        data: {
          status: finalStatus,
          ...(finalStatus === 'COMPLETED' ? { finishedAt: new Date() } : {}),
        },
      });

      if (options.actorId) {
        await this.audit.log(
          { type: 'ADMIN', id: options.actorId },
          {
            action: 'import_job.commit',
            entityType: 'ImportJob',
            entityId: jobId,
            meta: {
              status: finalStatus,
              processedItems: totalProcessed,
              createdItems: totalCreated,
              updatedItems: totalUpdated,
              skippedItems: totalSkipped,
              failedItems: totalFailed,
              batchNo,
            },
          },
        );
      }

      return updatedJob;
    } catch (err) {
      await this.prisma.importJob.update({
        where: { id: jobId },
        data: {
          status: 'FAILED',
          errorLog: { message: err instanceof Error ? err.message : String(err), lastRefId, batchNo } as Prisma.InputJsonValue,
        },
      });
      throw err;
    }
  }

  async resumeJob(jobId: string, options: CommitJobOptions = {}) {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Import job not found');
    if (job.status === 'COMPLETED') return { ...job, alreadyCompleted: true };
    if (job.status === 'ROLLED_BACK') throw new ConflictException('Cannot resume a rolled-back import job');
    return this.commitJob(jobId, options, true);
  }

  async pauseJob(jobId: string, actorId?: string) {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Import job not found');
    if (job.status === 'COMPLETED' || job.status === 'ROLLED_BACK') {
      throw new ConflictException(`Cannot pause job in status ${job.status}`);
    }
    const updated = await this.prisma.importJob.update({
      where: { id: jobId },
      data: { status: 'PAUSED' },
    });
    if (actorId) {
      await this.audit.log(
        { type: 'ADMIN', id: actorId },
        { action: 'import_job.pause', entityType: 'ImportJob', entityId: jobId },
      );
    }
    return updated;
  }

  async rollbackJob(jobId: string, actorId?: string) {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Import job not found');
    if (job.status === 'ROLLED_BACK') throw new ConflictException('Import job is already rolled back');

    const nonDraft = await this.prisma.question.count({
      where: { importJobId: jobId, status: { not: 'DRAFT' } },
    });
    if (nonDraft > 0) {
      throw new ConflictException(`Rollback blocked: ${nonDraft} question(s) from this job were reviewed or published`);
    }

    const inTests = await this.prisma.question.count({
      where: { importJobId: jobId, tests: { some: {} } },
    });
    if (inTests > 0) {
      throw new ConflictException(`Rollback blocked: ${inTests} question(s) from this job are attached to tests`);
    }

    const deletedCount = await this.prisma.$transaction(
      async (tx) => {
        const res = await tx.question.deleteMany({
          where: { importJobId: jobId, status: 'DRAFT' },
        });
        await tx.questionStaging.updateMany({
          where: { jobId, status: 'IMPORTED' },
          data: { status: 'ROLLED_BACK', questionId: null },
        });
        await tx.importJob.update({
          where: { id: jobId },
          data: { status: 'ROLLED_BACK', finishedAt: new Date() },
        });
        if (actorId) {
          await this.audit.log(
            { type: 'ADMIN', id: actorId },
            { action: 'import_job.rollback', entityType: 'ImportJob', entityId: jobId, meta: { deletedQuestions: res.count } },
            tx,
          );
        }
        return res.count;
      },
      { timeout: 120_000 },
    );

    return { id: jobId, status: 'ROLLED_BACK', deletedQuestions: deletedCount };
  }

  // ---------------------------------------------------------------- Queries, Classify & Verify

  listJobs() {
    return this.prisma.importJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async getJob(id: string) {
    const job = await this.prisma.importJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException('Import job not found');
    const [byStatus, byDisposition] = await Promise.all([
      this.prisma.questionStaging.groupBy({
        by: ['status'],
        where: { jobId: id },
        _count: { _all: true },
      }),
      this.prisma.questionStaging.groupBy({
        by: ['disposition'],
        where: { jobId: id },
        _count: { _all: true },
      }),
    ]);
    return {
      ...job,
      stagingBreakdown: {
        byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
        byDisposition: Object.fromEntries(byDisposition.map((r) => [r.disposition, r._count._all])),
      },
    };
  }

  async listJobRows(
    jobId: string,
    filters: { status?: string; disposition?: string; page?: number; pageSize?: number },
  ) {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId }, select: { id: true } });
    if (!job) throw new NotFoundException('Import job not found');

    const paging = parsePaging(filters.page, filters.pageSize, { defaultSize: 20, maxSize: 100 });
    const where: Prisma.QuestionStagingWhereInput = {
      jobId,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.disposition ? { disposition: filters.disposition } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.questionStaging.findMany({
        where,
        orderBy: { refId: 'asc' },
        skip: paging.skip,
        take: paging.take,
        select: {
          id: true,
          jobId: true,
          refId: true,
          sourceHash: true,
          disposition: true,
          reasons: true,
          questionId: true,
          errorMessage: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.questionStaging.count({ where }),
    ]);

    return { items, total, page: paging.page, pageSize: paging.pageSize };
  }

  async classifyReport(sourceDir: string, options: { apply?: boolean } = {}) {
    const repoRoot = findRepoRoot();
    const dir = resolveSourceDir(sourceDir, repoRoot);
    const jsonlPath = join(dir, 'questions.jsonl');
    if (!existsSync(jsonlPath)) throw new BadRequestException(`Missing questions.jsonl in ${dir}`);

    const syncResult = options.apply ? await this.syncCanonicalTaxonomy(dir) : null;

    const byMethod: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    const pendingBySubject: Record<string, number> = {};
    const pendingByExam: Record<string, number> = {};
    let totalQuestions = 0;
    let totalClassifications = 0;
    let primaryPending = 0;
    let unclassifiedReview = 0;

    const rl = createInterface({ input: createReadStream(jsonlPath, 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      let q: RawV5Question;
      try {
        q = JSON.parse(line) as RawV5Question;
      } catch {
        continue;
      }
      totalQuestions++;
      if (q.chapterSlug === 'unclassified-review') unclassifiedReview++;
      for (const c of q.classifications ?? []) {
        totalClassifications++;
        const method = c.method ?? 'UNKNOWN';
        const status = c.status ?? 'UNKNOWN';
        byMethod[method] = (byMethod[method] ?? 0) + 1;
        byStatus[status] = (byStatus[status] ?? 0) + 1;
        if (status === 'PENDING') {
          if (c.isPrimary) primaryPending++;
          if (c.subjectSlug) pendingBySubject[c.subjectSlug] = (pendingBySubject[c.subjectSlug] ?? 0) + 1;
          if (c.examSlug) pendingByExam[c.examSlug] = (pendingByExam[c.examSlug] ?? 0) + 1;
        }
      }
    }

    const dbClassifications = this.prisma.questionClassification?.groupBy
      ? await this.prisma.questionClassification.groupBy({
          by: ['method', 'status'],
          _count: { _all: true },
        })
      : [];

    return {
      sourceDir: dir,
      taxonomySynced: syncResult,
      sourceSummary: {
        totalQuestions,
        totalClassifications,
        byMethod,
        byStatus,
        primaryPending,
        unclassifiedReview,
        pendingBySubject,
        pendingByExam,
      },
      database: {
        classifications: dbClassifications.map((r) => ({
          method: r.method,
          status: r.status,
          count: r._count._all,
        })),
      },
    };
  }

  async verify(sourceDir: string, jobId?: string, uploadDir?: string) {
    const repoRoot = findRepoRoot();
    const dir = resolveSourceDir(sourceDir, repoRoot);
    const uploadBaseDir = resolveUploadBaseDir(uploadDir);

    const job = jobId
      ? await this.prisma.importJob.findUnique({ where: { id: jobId } })
      : await this.prisma.importJob.findFirst({ orderBy: { createdAt: 'desc' } });

    const [examsCount, subjectsCount, chaptersCount, nodesCount, totalQuestions, pyqQuestions, baselineQuestions, testsCount, seriesCount] =
      await Promise.all([
        this.prisma.exam.count(),
        this.prisma.subject.count(),
        this.prisma.chapter.count(),
        this.prisma.examSyllabusNode.count(),
        this.prisma.question.count(),
        this.prisma.question.count({ where: { refId: { startsWith: 'PYQBOX-' } } }),
        this.prisma.question.count({ where: { OR: [{ refId: null }, { refId: { not: { startsWith: 'PYQBOX-' } } }] } }),
        this.prisma.test?.count ? this.prisma.test.count() : Promise.resolve(0),
        this.prisma.testSeries?.count ? this.prisma.testSeries.count() : Promise.resolve(0),
      ]);

    const assets = await this.prisma.questionAsset.findMany({
      where: { status: 'VERIFIED', ...(job ? { question: { importJobId: job.id } } : {}) },
      select: { id: true, storageKey: true, sha256: true },
      take: 15_000,
    });

    let missingAssetsOnDisk = 0;
    const checkedKeys = new Set<string>();
    for (const a of assets) {
      if (checkedKeys.has(a.storageKey)) continue;
      checkedKeys.add(a.storageKey);
      const rel = a.storageKey.replace(/^uploads\//, '');
      const full = join(uploadBaseDir, rel);
      if (!existsSync(full)) missingAssetsOnDisk++;
    }

    const answerSpecSamples = await this.prisma.question.findMany({
      where: { answerSpec: { not: Prisma.DbNull }, ...(job ? { importJobId: job.id } : {}) },
      select: { id: true, refId: true, answerSpec: true, correctLabels: true, correctNumeric: true },
      take: 200,
    });

    let invalidAnswerSpecs = 0;
    for (const q of answerSpecSamples) {
      const parsed = answerSpecSchema.safeParse(q.answerSpec);
      if (!parsed.success) {
        invalidAnswerSpecs++;
        continue;
      }
      const spec = parsed.data;
      if (spec.kind === 'SINGLE') {
        const res = evaluateAnswerSpec(spec, { selectedLabels: [spec.correctLabel] });
        if (!res.isCorrect) invalidAnswerSpecs++;
      } else if (spec.kind === 'NUMERIC_EXACT') {
        const res = evaluateAnswerSpec(spec, { numericValue: spec.value });
        if (!res.isCorrect) invalidAnswerSpecs++;
      }
    }

    return {
      ok: missingAssetsOnDisk === 0 && invalidAnswerSpecs === 0,
      sourceDir: dir,
      job: job ? { id: job.id, status: job.status, processedItems: job.processedItems, createdItems: job.createdItems, updatedItems: job.updatedItems, failedItems: job.failedItems, skippedItems: job.skippedItems } : null,
      counts: {
        exams: examsCount,
        subjects: subjectsCount,
        chapters: chaptersCount,
        syllabusNodes: nodesCount,
        totalQuestions,
        pyqboxQuestions: pyqQuestions,
        baselineQuestions,
        tests: testsCount,
        testSeries: seriesCount,
      },
      assetsChecked: checkedKeys.size,
      missingAssetsOnDisk,
      answerSpecSamplesChecked: answerSpecSamples.length,
      invalidAnswerSpecs,
    };
  }
}
