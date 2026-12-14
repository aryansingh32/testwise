import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  answerSpecSchema,
  OPTION_LABELS,
  parseLegacyRichText,
  questionPassageSchema,
  questionSchema,
  solutionDetailsSchema,
  type AnswerSpec,
  type ClassificationMethod,
  type ClassificationStatus,
  type ContentBlock,
  type Difficulty,
  type LicenceStatus,
  type QuestionRelationType,
  type QuestionType,
  type SolutionDetails,
} from '@testwise/shared';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Eye,
  FileText,
  History,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sigma,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { MathText } from '../components/MathText';
import {
  QuestionContentRenderer,
  QuestionFullPreview,
  type QuestionPreviewInput,
} from '../components/QuestionContentRenderer';
import {
  Badge,
  Button,
  CsvInput,
  cx,
  ErrorBox,
  Field,
  fmtDate,
  Input,
  PageHeader,
  Select,
  statusTone,
  Textarea,
  Toggle,
} from '../components/ui';
import { api, ApiError, can, resolveMediaUrl } from '../lib/api';
import { useTaxonomyTree } from '../lib/hooks';
import {
  isPublishEligible,
  questionBankApi,
  type AdminQuestionDetail,
  type AdminQuestionOptionDto,
  type BulkReviewAction,
  type PassageDto,
  type QuestionTranslationDto,
  type TaxonomyTreeDto,
} from '../lib/question-bank';

type Label = (typeof OPTION_LABELS)[number];
type NumericSpecMode = 'EXACT' | 'RANGE' | 'MULTI' | 'DISJOINT';
type SolutionDetailTab = 'steps' | 'shortcut' | 'concept' | 'whyWrong' | 'mistakes' | 'hints';

interface FormOption {
  label: Label;
  textEn: string;
  textHi: string;
  imageUrl: string;
  contentBlocks: ContentBlock[];
}

interface FormClassification {
  localKey: string;
  examId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  subtopicId: string;
  syllabusNodeId: string | null;
  isPrimary: boolean;
  confidence: number;
  method: ClassificationMethod;
  evidence: string;
  status: ClassificationStatus;
}

interface DisjointRangeRow {
  localKey: string;
  min: string;
  max: string;
  inclusive: boolean;
}

interface FormSolutionStep {
  localKey: string;
  title: string;
  content: string;
  blocks?: ContentBlock[];
}

interface FormSolutionHint {
  localKey: string;
  level: 1 | 2 | 3;
  text: string;
  blocks?: ContentBlock[];
}

interface FormSolutionDetails {
  stepByStep: FormSolutionStep[];
  shortcutTitle: string;
  shortcutContent: string;
  shortcutTimeSavedSec: string;
  shortcutBlocks?: ContentBlock[];
  conceptSummary: string;
  conceptKeyFormulas: string[];
  conceptChapterTopicNote: string;
  whyOthersIncorrect: Partial<Record<Label, string>>;
  commonMistakes: string[];
  hints: FormSolutionHint[];
}

interface FormState {
  refId: string;
  type: QuestionType;
  difficulty: Difficulty;
  sourceDifficulty: '' | Difficulty;
  estimatedDifficulty: '' | Difficulty;
  examId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  subtopicId: string;
  passageId: string;
  classLevel: string;
  textEn: string;
  textHi: string;
  contentBlocks: ContentBlock[];
  hiContentBlocks: ContentBlock[];
  imageUrl: string;
  solutionEn: string;
  solutionHi: string;
  solutionBlocks: ContentBlock[];
  hiSolutionBlocks: ContentBlock[];
  solutionImageUrl: string;
  solutionDetails: FormSolutionDetails;
  options: FormOption[];
  correctLabels: Label[];
  numericMode: NumericSpecMode;
  numericValue: string;
  numericTolerance: string;
  numericRangeMin: string;
  numericRangeMax: string;
  numericRangeInclusive: boolean;
  numericMultiValues: string;
  numericDisjointRanges: DisjointRangeRow[];
  numericUnit: string;
  marks: string;
  negativeMarks: string;
  expectedTimeSec: string;
  tags: string[];
  misconceptionTags: string[];
  source: string;
  licence: string;
  licenceStatus: LicenceStatus;
  contentVerified: boolean;
  classifications: FormClassification[];
}

interface UploadedAssetMeta {
  url: string;
  sha256: string;
  width?: number;
  height?: number;
  mimeType: string;
  byteSize: number;
  storageKey: string;
}

interface AiEnhanceResponse {
  textHi?: string;
  options?: Array<{ label: Label; textEn: string; textHi: string }>;
  correctLabels?: Label[];
  solutionEn?: string;
  solutionHi?: string;
  tags?: string[];
  difficulty?: Difficulty;
}

const DIFFICULTIES: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const LICENCE_STATUSES: LicenceStatus[] = ['UNVERIFIED', 'PENDING_REVIEW', 'CLEARED', 'RESTRICTED', 'OWNED'];
const CLASSIFICATION_STATUSES: ClassificationStatus[] = ['VERIFIED', 'PENDING', 'REJECTED'];
const RELATION_TYPES: Array<{ value: QuestionRelationType; label: string }> = [
  { value: 'SIMILAR', label: 'Similar Pattern' },
  { value: 'PREREQUISITE', label: 'Prerequisite Concept' },
  { value: 'SAME_CONCEPT_DIFFERENT_PATTERN', label: 'Same Concept, Different Pattern' },
  { value: 'PROGRESSIVE', label: 'Progressive Difficulty' },
];

const LICENCE_TONES: Record<LicenceStatus, 'gray' | 'amber' | 'green' | 'red' | 'blue'> = {
  UNVERIFIED: 'gray',
  PENDING_REVIEW: 'amber',
  CLEARED: 'green',
  RESTRICTED: 'red',
  OWNED: 'blue',
};

const TRANSLATION_TONES: Record<string, 'gray' | 'amber' | 'blue' | 'green' | 'red'> = {
  MISSING: 'gray',
  AI_DRAFT: 'amber',
  IN_REVIEW: 'amber',
  REVIEWED: 'blue',
  APPROVED: 'green',
  REJECTED: 'red',
};

let localSeq = 0;
const nextKey = (prefix: string) => `${prefix}-${++localSeq}`;

function emptySolutionDetails(): FormSolutionDetails {
  return {
    stepByStep: [],
    shortcutTitle: '',
    shortcutContent: '',
    shortcutTimeSavedSec: '',
    conceptSummary: '',
    conceptKeyFormulas: [],
    conceptChapterTopicNote: '',
    whyOthersIncorrect: {},
    commonMistakes: [],
    hints: [],
  };
}

function createBlankOptions(): FormOption[] {
  return OPTION_LABELS.slice(0, 4).map((label) => ({
    label,
    textEn: '',
    textHi: '',
    imageUrl: '',
    contentBlocks: [],
  }));
}

function createBlankForm(): FormState {
  return {
    refId: '',
    type: 'MCQ_SINGLE',
    difficulty: 'MEDIUM',
    sourceDifficulty: '',
    estimatedDifficulty: '',
    examId: '',
    subjectId: '',
    chapterId: '',
    topicId: '',
    subtopicId: '',
    passageId: '',
    classLevel: '',
    textEn: '',
    textHi: '',
    contentBlocks: [],
    hiContentBlocks: [],
    imageUrl: '',
    solutionEn: '',
    solutionHi: '',
    solutionBlocks: [],
    hiSolutionBlocks: [],
    solutionImageUrl: '',
    solutionDetails: emptySolutionDetails(),
    options: createBlankOptions(),
    correctLabels: [],
    numericMode: 'EXACT',
    numericValue: '',
    numericTolerance: '',
    numericRangeMin: '',
    numericRangeMax: '',
    numericRangeInclusive: true,
    numericMultiValues: '',
    numericDisjointRanges: [{ localKey: nextKey('rng'), min: '', max: '', inclusive: true }],
    numericUnit: '',
    marks: '1',
    negativeMarks: '0',
    expectedTimeSec: '',
    tags: [],
    misconceptionTags: [],
    source: '',
    licence: '',
    licenceStatus: 'UNVERIFIED',
    contentVerified: false,
    classifications: [],
  };
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isSafeExternalUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function extractStorageKey(url: string, fallbackName: string): string {
  const clean = url.split('?')[0] ?? url;
  const match = clean.match(/\/uploads\/(.+)$/i);
  if (match?.[1]) return match[1];
  return `questions/${fallbackName}`;
}

async function computeFileSha256(file: File): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    /* fallback below */
  }
  return `client-${file.size}-${file.lastModified}`;
}

async function readImageDimensions(file: File): Promise<{ width?: number; height?: number }> {
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(file);
      const dims = { width: bmp.width, height: bmp.height };
      bmp.close();
      return dims;
    }
  } catch {
    /* fallback to HTMLImageElement */
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = {
        width: img.naturalWidth > 0 ? img.naturalWidth : undefined,
        height: img.naturalHeight > 0 ? img.naturalHeight : undefined,
      };
      URL.revokeObjectURL(objectUrl);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({});
    };
    img.src = objectUrl;
  });
}

async function uploadQuestionImageWithMeta(file: File): Promise<UploadedAssetMeta> {
  const [sha256, dims, uploaded] = await Promise.all([
    computeFileSha256(file),
    readImageDimensions(file),
    questionBankApi.uploadImage(file),
  ]);
  return {
    url: uploaded.url,
    sha256,
    width: dims.width,
    height: dims.height,
    mimeType: file.type || 'image/png',
    byteSize: file.size,
    storageKey: extractStorageKey(uploaded.url, file.name),
  };
}

function normalizeLoadedBlocks(raw: unknown): ContentBlock[] {
  if (!Array.isArray(raw)) return [];
  const out: ContentBlock[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (rec.type === 'callout') {
      const title = typeof rec.title === 'string' ? rec.title : undefined;
      const body =
        typeof rec.body === 'string' ? rec.body : typeof rec.text === 'string' ? rec.text : '';
      out.push({ type: 'passage', ...(title ? { title } : {}), body });
      continue;
    }
    if (
      rec.type === 'text' ||
      rec.type === 'math' ||
      rec.type === 'image' ||
      rec.type === 'table' ||
      rec.type === 'code' ||
      rec.type === 'passage'
    ) {
      out.push(item as ContentBlock);
    }
  }
  return out;
}

function getTaxonomyChoices(
  tree: TaxonomyTreeDto | undefined,
  examId: string,
  subjectId: string,
  chapterId: string,
  topicId: string,
) {
  const allSubjects = tree?.subjects ?? [];
  const subjects = (() => {
    if (!examId || !tree) return allSubjects;
    const exam = tree.exams.find((e) => e.id === examId);
    const mappedIds = new Set(exam?.examSubjects?.map((es) => es.subjectId) ?? []);
    if (mappedIds.size === 0) return allSubjects;
    return allSubjects.filter((s) => mappedIds.has(s.id) || s.id === subjectId);
  })();

  const selectedSubject = allSubjects.find((s) => s.id === subjectId);
  const chapters = selectedSubject?.chapters ?? [];
  const topics = selectedSubject
    ? chapterId
      ? selectedSubject.chapters.find((c) => c.id === chapterId)?.topics ?? []
      : selectedSubject.topics ?? []
    : [];
  const subtopics = topicId ? topics.find((t) => t.id === topicId)?.subtopics ?? [] : [];

  return { subjects, chapters, topics, subtopics };
}

function extractHindiOptionsMap(hiTranslation?: QuestionTranslationDto | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!hiTranslation || !Array.isArray(hiTranslation.optionsJson)) return map;
  for (const item of hiTranslation.optionsJson as Array<{ label?: string; textHi?: string; text?: string }>) {
    const label = String(item?.label ?? '').trim().toUpperCase();
    const val = String(item?.textHi ?? item?.text ?? '').trim();
    if (label && val) map.set(label, val);
  }
  return map;
}

function hydrateSolutionDetails(raw?: SolutionDetails | null): FormSolutionDetails {
  if (!raw) return emptySolutionDetails();
  const why: Partial<Record<Label, string>> = {};
  if (raw.whyOthersIncorrect) {
    for (const label of OPTION_LABELS) {
      const val = raw.whyOthersIncorrect[label];
      if (typeof val === 'string' && val.trim()) why[label] = val;
    }
  }
  return {
    stepByStep: (raw.stepByStep ?? []).map((s) => ({
      localKey: nextKey('step'),
      title: s.title ?? '',
      content: s.content ?? '',
      ...(s.blocks?.length ? { blocks: normalizeLoadedBlocks(s.blocks) } : {}),
    })),
    shortcutTitle: raw.shortcutMethod?.title ?? '',
    shortcutContent: raw.shortcutMethod?.content ?? '',
    shortcutTimeSavedSec:
      raw.shortcutMethod?.timeSavedSec != null ? String(raw.shortcutMethod.timeSavedSec) : '',
    shortcutBlocks: raw.shortcutMethod?.blocks?.length
      ? normalizeLoadedBlocks(raw.shortcutMethod.blocks)
      : undefined,
    conceptSummary: raw.conceptAndFormula?.summary ?? '',
    conceptKeyFormulas: [...(raw.conceptAndFormula?.keyFormulas ?? [])],
    conceptChapterTopicNote: raw.conceptAndFormula?.chapterTopicNote ?? '',
    whyOthersIncorrect: why,
    commonMistakes: [...(raw.commonMistakes ?? [])],
    hints: (raw.hints ?? []).map((h) => ({
      localKey: nextKey('hint'),
      level: h.level ?? 1,
      text: h.text ?? '',
      ...(h.blocks?.length ? { blocks: normalizeLoadedBlocks(h.blocks) } : {}),
    })),
  };
}

function fromApi(q: AdminQuestionDetail): FormState {
  const s = (v: unknown) => (v == null ? '' : String(v));
  const hiTranslation = q.translations?.find((t) => t.language === 'HI') ?? null;
  const hiOptMap = extractHindiOptionsMap(hiTranslation);

  const hydratedOptions: FormOption[] =
    q.options && q.options.length > 0
      ? q.options.map((o) => {
          const label = o.label as Label;
          return {
            label,
            textEn: o.textEn ?? '',
            textHi: o.textHi ?? hiOptMap.get(label) ?? '',
            imageUrl: o.imageUrl ?? '',
            contentBlocks: normalizeLoadedBlocks(o.contentBlocks),
          };
        })
      : createBlankOptions();

  const spec = q.answerSpec ?? null;
  let correctLabels: Label[] = (q.correctLabels as Label[]) ?? [];
  let numericMode: NumericSpecMode = 'EXACT';
  let numericValue = s(q.correctNumeric);
  let numericTolerance = s(q.numericTolerance);
  let numericRangeMin = '';
  let numericRangeMax = '';
  let numericRangeInclusive = true;
  let numericMultiValues = '';
  let numericDisjointRanges: DisjointRangeRow[] = [
    { localKey: nextKey('rng'), min: '', max: '', inclusive: true },
  ];
  let numericUnit = '';

  if (spec) {
    if (spec.kind === 'SINGLE') {
      correctLabels = [spec.correctLabel as Label];
    } else if (spec.kind === 'MULTI') {
      correctLabels = spec.correctLabels as Label[];
    } else if (spec.kind === 'NUMERIC_EXACT') {
      numericMode = 'EXACT';
      numericValue = String(spec.value);
      numericTolerance = q.numericTolerance != null ? String(q.numericTolerance) : '';
      numericUnit = spec.unit ?? '';
    } else if (spec.kind === 'NUMERIC_TOLERANCE') {
      numericMode = 'EXACT';
      numericValue = String(spec.value);
      numericTolerance = String(spec.tolerance);
      numericUnit = spec.unit ?? '';
    } else if (spec.kind === 'NUMERIC_RANGE') {
      numericMode = 'RANGE';
      numericRangeMin = String(spec.min);
      numericRangeMax = String(spec.max);
      numericRangeInclusive = spec.inclusive !== false;
      numericUnit = spec.unit ?? '';
    } else if (spec.kind === 'NUMERIC_MULTI') {
      numericMode = 'MULTI';
      numericMultiValues = spec.values.join(', ');
      numericTolerance = spec.tolerance != null ? String(spec.tolerance) : '';
      numericUnit = spec.unit ?? '';
    } else if (spec.kind === 'NUMERIC_DISJOINT') {
      numericMode = 'DISJOINT';
      numericDisjointRanges = spec.ranges.map((r) => ({
        localKey: nextKey('rng'),
        min: String(r.min),
        max: String(r.max),
        inclusive: r.inclusive !== false,
      }));
      numericUnit = spec.unit ?? '';
    }
  }

  return {
    refId: s(q.refId),
    type: q.type,
    difficulty: q.difficulty,
    sourceDifficulty: q.sourceDifficulty ?? '',
    estimatedDifficulty: q.estimatedDifficulty ?? '',
    examId: s(q.examId),
    subjectId: s(q.subjectId),
    chapterId: s(q.chapterId),
    topicId: s(q.topicId),
    subtopicId: s(q.subtopicId),
    passageId: s(q.passageId),
    classLevel: s(q.classLevel),
    textEn: s(q.textEn),
    textHi: s(q.textHi) || hiTranslation?.text || '',
    contentBlocks: normalizeLoadedBlocks(q.contentBlocks),
    hiContentBlocks: normalizeLoadedBlocks(hiTranslation?.contentBlocks),
    imageUrl: s(q.imageUrl),
    solutionEn: s(q.solutionEn),
    solutionHi: s(q.solutionHi) || hiTranslation?.solutionText || '',
    solutionBlocks: normalizeLoadedBlocks(q.solutionBlocks),
    hiSolutionBlocks: normalizeLoadedBlocks(hiTranslation?.solutionBlocks),
    solutionImageUrl: s(q.solutionImageUrl),
    solutionDetails: hydrateSolutionDetails(q.solutionDetails),
    options: hydratedOptions,
    correctLabels,
    numericMode,
    numericValue,
    numericTolerance,
    numericRangeMin,
    numericRangeMax,
    numericRangeInclusive,
    numericMultiValues,
    numericDisjointRanges,
    numericUnit,
    marks: s(q.marks),
    negativeMarks: s(q.negativeMarks),
    expectedTimeSec: s(q.expectedTimeSec),
    tags: [...(q.tags ?? [])],
    misconceptionTags: [...(q.misconceptionTags ?? [])],
    source: s(q.source),
    licence: s(q.licence),
    licenceStatus: q.licenceStatus ?? 'UNVERIFIED',
    contentVerified: Boolean(q.contentVerified),
    classifications: (q.classifications ?? []).map((c) => ({
      localKey: c.id || nextKey('cls'),
      examId: c.examId ?? '',
      subjectId: c.subjectId,
      chapterId: c.chapterId ?? '',
      topicId: c.topicId ?? '',
      subtopicId: c.subtopicId ?? '',
      syllabusNodeId: c.syllabusNodeId ?? null,
      isPrimary: Boolean(c.isPrimary),
      confidence: typeof c.confidence === 'number' ? c.confidence : 1.0,
      method: c.method ?? 'HUMAN',
      evidence: c.evidence ?? '',
      status: c.status ?? 'VERIFIED',
    })),
  };
}

function buildAnswerSpec(f: FormState): {
  answerSpec: AnswerSpec | null;
  correctNumeric: number | null;
  numericTolerance: number | null;
  specError?: string;
} {
  if (f.type === 'MCQ_SINGLE') {
    const correctLabel = f.correctLabels[0];
    return {
      answerSpec: correctLabel ? { kind: 'SINGLE', correctLabel } : null,
      correctNumeric: null,
      numericTolerance: null,
    };
  }
  if (f.type === 'MCQ_MULTI') {
    return {
      answerSpec: f.correctLabels.length ? { kind: 'MULTI', correctLabels: f.correctLabels } : null,
      correctNumeric: null,
      numericTolerance: null,
    };
  }

  const unit = f.numericUnit.trim() || undefined;
  const parseNum = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };

  if (f.numericMode === 'EXACT') {
    const value = parseNum(f.numericValue);
    if (value === null) {
      return {
        answerSpec: null,
        correctNumeric: null,
        numericTolerance: null,
        specError: 'Enter a valid numeric answer value.',
      };
    }
    const tol = parseNum(f.numericTolerance);
    if (f.numericTolerance.trim() && (tol === null || tol < 0)) {
      return {
        answerSpec: null,
        correctNumeric: value,
        numericTolerance: null,
        specError: 'Tolerance must be a non-negative number.',
      };
    }
    const answerSpec: AnswerSpec =
      tol !== null && tol > 0
        ? { kind: 'NUMERIC_TOLERANCE', value, tolerance: tol, ...(unit ? { unit } : {}) }
        : { kind: 'NUMERIC_EXACT', value, ...(unit ? { unit } : {}) };
    return { answerSpec, correctNumeric: value, numericTolerance: tol ?? null };
  }

  if (f.numericMode === 'RANGE') {
    const min = parseNum(f.numericRangeMin);
    const max = parseNum(f.numericRangeMax);
    if (min === null || max === null) {
      return {
        answerSpec: null,
        correctNumeric: null,
        numericTolerance: null,
        specError: 'Enter both Min and Max bounds for the numeric range.',
      };
    }
    if (max < min) {
      return {
        answerSpec: null,
        correctNumeric: null,
        numericTolerance: null,
        specError: 'Range Max must be greater than or equal to Min.',
      };
    }
    return {
      answerSpec: {
        kind: 'NUMERIC_RANGE',
        min,
        max,
        inclusive: f.numericRangeInclusive,
        ...(unit ? { unit } : {}),
      },
      correctNumeric: null,
      numericTolerance: null,
    };
  }

  if (f.numericMode === 'MULTI') {
    const parts = f.numericMultiValues
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const values = parts.map((p) => Number(p));
    if (parts.length === 0 || values.some((v) => !Number.isFinite(v))) {
      return {
        answerSpec: null,
        correctNumeric: null,
        numericTolerance: null,
        specError: 'Enter one or more comma-separated valid numbers for accepted values.',
      };
    }
    const tol = parseNum(f.numericTolerance);
    if (f.numericTolerance.trim() && (tol === null || tol < 0)) {
      return {
        answerSpec: null,
        correctNumeric: null,
        numericTolerance: null,
        specError: 'Tolerance must be a non-negative number.',
      };
    }
    return {
      answerSpec: {
        kind: 'NUMERIC_MULTI',
        values,
        ...(tol !== null && tol > 0 ? { tolerance: tol } : {}),
        ...(unit ? { unit } : {}),
      },
      correctNumeric: null,
      numericTolerance: tol ?? null,
    };
  }

  // DISJOINT
  if (f.numericDisjointRanges.length === 0) {
    return {
      answerSpec: null,
      correctNumeric: null,
      numericTolerance: null,
      specError: 'Add at least one disjoint numeric interval.',
    };
  }
  const ranges: Array<{ min: number; max: number; inclusive: boolean }> = [];
  for (let i = 0; i < f.numericDisjointRanges.length; i++) {
    const r = f.numericDisjointRanges[i];
    const min = parseNum(r.min);
    const max = parseNum(r.max);
    if (min === null || max === null) {
      return {
        answerSpec: null,
        correctNumeric: null,
        numericTolerance: null,
        specError: `Disjoint interval #${i + 1} needs valid Min and Max numbers.`,
      };
    }
    if (max < min) {
      return {
        answerSpec: null,
        correctNumeric: null,
        numericTolerance: null,
        specError: `Disjoint interval #${i + 1}: Max must be >= Min.`,
      };
    }
    ranges.push({ min, max, inclusive: r.inclusive });
  }
  return {
    answerSpec: {
      kind: 'NUMERIC_DISJOINT',
      ranges,
      ...(unit ? { unit } : {}),
    },
    correctNumeric: null,
    numericTolerance: null,
  };
}

function buildSolutionDetails(
  d: FormSolutionDetails,
  questionType: QuestionType,
): SolutionDetails | null {
  const stepByStep = d.stepByStep
    .filter((s) => s.title.trim() || s.content.trim() || (s.blocks && s.blocks.length > 0))
    .map((s, idx) => ({
      stepNumber: idx + 1,
      ...(s.title.trim() ? { title: s.title.trim() } : {}),
      content: s.content.trim(),
      ...(s.blocks && s.blocks.length > 0 ? { blocks: s.blocks } : {}),
    }));

  const parsedTimeSaved = d.shortcutTimeSavedSec.trim() ? Number(d.shortcutTimeSavedSec) : undefined;
  const hasShortcut = Boolean(
    d.shortcutTitle.trim() ||
      d.shortcutContent.trim() ||
      (d.shortcutBlocks && d.shortcutBlocks.length > 0) ||
      (parsedTimeSaved !== undefined && Number.isFinite(parsedTimeSaved)),
  );
  const shortcutMethod = hasShortcut
    ? {
        ...(d.shortcutTitle.trim() ? { title: d.shortcutTitle.trim() } : {}),
        content: d.shortcutContent.trim(),
        ...(d.shortcutBlocks && d.shortcutBlocks.length > 0 ? { blocks: d.shortcutBlocks } : {}),
        ...(parsedTimeSaved !== undefined && Number.isFinite(parsedTimeSaved) && parsedTimeSaved >= 0
          ? { timeSavedSec: Math.round(parsedTimeSaved) }
          : {}),
      }
    : null;

  const keyFormulas = d.conceptKeyFormulas.map((x) => x.trim()).filter(Boolean);
  const hasConcept = Boolean(d.conceptSummary.trim() || keyFormulas.length > 0 || d.conceptChapterTopicNote.trim());
  const conceptAndFormula = hasConcept
    ? {
        summary: d.conceptSummary.trim(),
        keyFormulas,
        ...(d.conceptChapterTopicNote.trim() ? { chapterTopicNote: d.conceptChapterTopicNote.trim() } : {}),
      }
    : null;

  const whyOthersIncorrect: Partial<Record<Label, string>> = {};
  if (questionType !== 'NUMERIC') {
    for (const label of OPTION_LABELS) {
      const val = d.whyOthersIncorrect[label]?.trim();
      if (val) whyOthersIncorrect[label] = val;
    }
  }
  const hasWhy = Object.keys(whyOthersIncorrect).length > 0;

  const commonMistakes = d.commonMistakes.map((m) => m.trim()).filter(Boolean);
  const hints = d.hints
    .filter((h) => h.text.trim() || (h.blocks && h.blocks.length > 0))
    .map((h) => ({
      level: h.level,
      text: h.text.trim(),
      ...(h.blocks && h.blocks.length > 0 ? { blocks: h.blocks } : {}),
    }));

  if (!stepByStep.length && !shortcutMethod && !conceptAndFormula && !hasWhy && !commonMistakes.length && !hints.length) {
    return null;
  }

  return {
    stepByStep,
    shortcutMethod,
    conceptAndFormula,
    whyOthersIncorrect: hasWhy ? whyOthersIncorrect : null,
    commonMistakes,
    hints,
  };
}

function toPayload(
  f: FormState,
  opts: {
    isNew: boolean;
    existingQuestion?: AdminQuestionDetail;
    assetMetaMap: Record<string, UploadedAssetMeta>;
    classificationsTouched: boolean;
  },
) {
  const optInt = (v: string) => {
    const t = v.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  };
  const optFloat = (v: string) => {
    const t = v.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };

  const { answerSpec, correctNumeric, numericTolerance } = buildAnswerSpec(f);
  const solutionDetails = buildSolutionDetails(f.solutionDetails, f.type);

  const existingHiTranslation = opts.existingQuestion?.translations?.find((t) => t.language === 'HI') ?? null;
  const hiTextTrimmed = f.textHi.trim();
  const hasAnyHindiData = Boolean(
    hiTextTrimmed ||
      f.solutionHi.trim() ||
      f.hiContentBlocks.length > 0 ||
      f.hiSolutionBlocks.length > 0 ||
      f.options.some((o) => o.textHi.trim()),
  );

  const translations =
    hasAnyHindiData && hiTextTrimmed
      ? [
          {
            language: 'HI' as const,
            text: hiTextTrimmed,
            contentBlocks: f.hiContentBlocks.length > 0 ? f.hiContentBlocks : null,
            optionsJson:
              f.type === 'NUMERIC'
                ? []
                : f.options.map((o) => ({ label: o.label, textHi: o.textHi.trim() })),
            solutionText: f.solutionHi.trim() || null,
            solutionBlocks: f.hiSolutionBlocks.length > 0 ? f.hiSolutionBlocks : null,
            ...(existingHiTranslation?.solutionDetails !== undefined && {
              solutionDetails: existingHiTranslation.solutionDetails,
            }),
            status: existingHiTranslation?.status ?? ('APPROVED' as const),
            provider: existingHiTranslation?.provider ?? 'HUMAN',
            ...(existingHiTranslation?.model && { model: existingHiTranslation.model }),
            ...(existingHiTranslation?.reviewNote && { reviewNote: existingHiTranslation.reviewNote }),
          },
        ]
      : undefined;

  const classificationsPayload =
    f.classifications.length > 0 || opts.classificationsTouched
      ? f.classifications
          .filter((c) => c.subjectId)
          .map((c) => ({
            examId: c.examId || null,
            subjectId: c.subjectId,
            chapterId: c.chapterId || null,
            topicId: c.topicId || null,
            subtopicId: c.subtopicId || null,
            syllabusNodeId: c.syllabusNodeId || null,
            isPrimary: c.isPrimary,
            confidence: c.confidence,
            method: c.method,
            evidence: c.evidence.trim() || null,
            status: c.status,
          }))
      : undefined;

  // On create only: persist uploaded stem/solution image metadata rows; on update, leave existing QuestionAsset rows intact so regenerated QuestionOption IDs never break option FK references.
  const newAssetsPayload = (() => {
    if (!opts.isNew) return undefined;
    const list: Array<{
      kind: 'QUESTION' | 'SOLUTION';
      position: number;
      sha256: string;
      mimeType: string;
      width?: number | null;
      height?: number | null;
      byteSize: number;
      storageKey: string;
      url: string;
      altText?: string | null;
      status: 'VERIFIED';
    }> = [];
    const pushIfMeta = (kind: 'QUESTION' | 'SOLUTION', url: string, alt?: string) => {
      const meta = opts.assetMetaMap[url];
      if (!meta || list.some((a) => a.url === url && a.kind === kind)) return;
      list.push({
        kind,
        position: list.length,
        sha256: meta.sha256,
        mimeType: meta.mimeType,
        width: meta.width ?? null,
        height: meta.height ?? null,
        byteSize: meta.byteSize,
        storageKey: meta.storageKey,
        url: meta.url,
        altText: alt || null,
        status: 'VERIFIED',
      });
    };
    if (f.imageUrl) pushIfMeta('QUESTION', f.imageUrl, 'Question diagram');
    for (const blk of f.contentBlocks) {
      if (blk.type === 'image') pushIfMeta('QUESTION', blk.url, blk.alt);
    }
    if (f.solutionImageUrl) pushIfMeta('SOLUTION', f.solutionImageUrl, 'Solution diagram');
    for (const blk of f.solutionBlocks) {
      if (blk.type === 'image') pushIfMeta('SOLUTION', blk.url, blk.alt);
    }
    return list.length > 0 ? list : undefined;
  })();

  return {
    refId: f.refId.trim() || null,
    type: f.type,
    difficulty: f.difficulty,
    sourceDifficulty: f.sourceDifficulty || null,
    estimatedDifficulty: f.estimatedDifficulty || null,
    examId: f.examId || null,
    subjectId: f.subjectId,
    chapterId: f.chapterId || null,
    topicId: f.topicId || null,
    subtopicId: f.subtopicId || null,
    passageId: f.passageId || null,
    classLevel: optInt(f.classLevel),
    textEn: f.textEn,
    textHi: hiTextTrimmed || null,
    contentBlocks: f.contentBlocks.length > 0 ? f.contentBlocks : null,
    imageUrl: f.imageUrl.trim() || null,
    solutionEn: f.solutionEn.trim() || null,
    solutionHi: f.solutionHi.trim() || null,
    solutionBlocks: f.solutionBlocks.length > 0 ? f.solutionBlocks : null,
    solutionImageUrl: f.solutionImageUrl.trim() || null,
    solutionDetails,
    answerSpec,
    options:
      f.type === 'NUMERIC'
        ? []
        : f.options.map((o) => ({
            label: o.label,
            textEn: o.textEn.trim(),
            textHi: o.textHi.trim() || null,
            imageUrl: o.imageUrl.trim() || null,
            contentBlocks: o.contentBlocks.length > 0 ? o.contentBlocks : null,
          })),
    correctLabels: f.type === 'NUMERIC' ? [] : f.correctLabels,
    correctNumeric: f.type === 'NUMERIC' ? correctNumeric : null,
    numericTolerance: f.type === 'NUMERIC' ? numericTolerance : null,
    marks: optFloat(f.marks) ?? 1,
    negativeMarks: optFloat(f.negativeMarks) ?? 0,
    expectedTimeSec: optInt(f.expectedTimeSec),
    tags: f.tags,
    misconceptionTags: f.misconceptionTags,
    source: f.source.trim() || null,
    licence: f.licence.trim() || null,
    licenceStatus: f.licenceStatus,
    contentVerified: f.contentVerified,
    ...(classificationsPayload !== undefined && { classifications: classificationsPayload }),
    ...(translations !== undefined && { translations }),
    ...(newAssetsPayload !== undefined && { assets: newAssetsPayload }),
  };
}

function SegmentedTabBar<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className,
}: {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  label: string;
  className?: string;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cx('inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800', className)}
    >
      {tabs.map((tab, idx) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
              e.preventDefault();
              let nextIdx = idx;
              if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
              else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = tabs.length - 1;
              const nextTab = tabs[nextIdx];
              if (nextTab) {
                onChange(nextTab.id);
                tabRefs.current[nextIdx]?.focus();
              }
            }}
            className={cx(
              'min-h-12 rounded-lg px-3.5 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500',
              active
                ? 'bg-white text-slate-900 dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

function LedgerSection({
  title,
  subtitle,
  actions,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cx(
        'min-w-0 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#142039]',
        className,
      )}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-700/80">
        <div className="min-w-[190px] flex-1">
          <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{subtitle}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

function NativeModalDialog({
  open,
  onClose,
  title,
  subtitle,
  wide,
  closedBy = 'closerequest',
  headerExtra,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  wide?: boolean;
  closedBy?: 'any' | 'closerequest' | 'none';
  headerExtra?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
        const target = dialog.querySelector<HTMLElement>('[data-dialog-autofocus], [autofocus]');
        target?.focus();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isOutside = (e: ReactPointerEvent<HTMLDialogElement>, el: HTMLDialogElement) => {
    const r = el.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: closedBy } as Record<string, unknown>)}
      onCancel={(e) => {
        if (closedBy === 'none') {
          e.preventDefault();
        }
      }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      onPointerDown={(e) => {
        if (closedBy !== 'any') {
          pressedOutsideRef.current = false;
          return;
        }
        const el = dialogRef.current;
        pressedOutsideRef.current = !!el && e.target === el && isOutside(e, el);
      }}
      onPointerUp={(e) => {
        if (closedBy !== 'any') return;
        const el = dialogRef.current;
        if (el && e.target === el && pressedOutsideRef.current && isOutside(e, el)) {
          el.close();
        }
        pressedOutsideRef.current = false;
      }}
      className={cx(
        'm-auto max-h-[90dvh] w-[min(95vw,660px)] overflow-hidden overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:overflow-hidden backdrop:bg-slate-950/75 backdrop:overscroll-contain dark:border-slate-700 dark:bg-[#142039] dark:text-slate-100',
        wide && 'w-[min(96vw,960px)]',
      )}
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
            <div className="min-w-0 flex-1">
              <h1 id={titleId} className="break-words text-lg font-bold tracking-tight">
                {title}
              </h1>
              {subtitle && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{subtitle}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {headerExtra}
              <form method="dialog">
                <button
                  type="submit"
                  aria-label="Close dialog"
                  className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer && (
            <div className="border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 dark:border-slate-700 dark:bg-slate-900/50">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

function ContentBlocksBuilder({
  label,
  blocks,
  onChange,
  disabled,
  compact,
  hindiFont,
  onSyncFromText,
  syncButtonLabel = 'Sync starter blocks from text',
  assetMetaMap,
  onAssetMeta,
  existingAssets,
}: {
  label: string;
  blocks: ContentBlock[];
  onChange: (next: ContentBlock[]) => void;
  disabled?: boolean;
  compact?: boolean;
  hindiFont?: boolean;
  onSyncFromText?: () => void;
  syncButtonLabel?: string;
  assetMetaMap: Record<string, UploadedAssetMeta>;
  onAssetMeta: (meta: UploadedAssetMeta) => void;
  existingAssets?: AdminQuestionDetail['assets'];
}) {
  const [uploadingIdx, setUploadingIdx] = useState<number | 'new' | null>(null);
  const [uploadError, setUploadError] = useState<unknown>(null);

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= blocks.length) return;
    const copy = [...blocks];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange(copy);
  };

  const remove = (idx: number) => {
    onChange(blocks.filter((_, i) => i !== idx));
  };

  const updateBlock = (idx: number, nextBlock: ContentBlock) => {
    onChange(blocks.map((b, i) => (i === idx ? nextBlock : b)));
  };

  const addBlock = (kind: ContentBlock['type']) => {
    let created: ContentBlock;
    switch (kind) {
      case 'text':
        created = { type: 'text', text: '', format: 'plain' };
        break;
      case 'math':
        created = { type: 'math', latex: '', display: true };
        break;
      case 'table':
        created = { type: 'table', headers: ['Column 1', 'Column 2'], rows: [['', '']], caption: '' };
        break;
      case 'code':
        created = { type: 'code', language: 'python', code: '' };
        break;
      case 'passage':
        created = { type: 'passage', title: 'Note', body: '' };
        break;
      case 'image':
        return;
    }
    onChange([...blocks, created]);
  };

  const handleImageFile = async (file: File, replaceIdx: number | 'new') => {
    setUploadError(null);
    setUploadingIdx(replaceIdx);
    try {
      const meta = await uploadQuestionImageWithMeta(file);
      onAssetMeta(meta);
      const defaultAlt = file.name.replace(/\.[^.]+$/, '');
      if (replaceIdx === 'new') {
        onChange([
          ...blocks,
          {
            type: 'image',
            url: meta.url,
            alt: defaultAlt,
            ...(meta.width ? { width: meta.width } : {}),
            ...(meta.height ? { height: meta.height } : {}),
          },
        ]);
      } else {
        const existing = blocks[replaceIdx];
        if (existing?.type === 'image') {
          updateBlock(replaceIdx, {
            ...existing,
            url: meta.url,
            alt: existing.alt || defaultAlt,
            ...(meta.width ? { width: meta.width } : {}),
            ...(meta.height ? { height: meta.height } : {}),
          });
        }
      }
    } catch (e) {
      setUploadError(e instanceof ApiError ? e : new Error('Image upload failed'));
    } finally {
      setUploadingIdx(null);
    }
  };

  const blockTypeLabel = (b: ContentBlock): string => {
    if (b.type === 'passage') return 'Callout / Note';
    if (b.type === 'math') return b.display ? 'Math (Display)' : 'Math (Inline)';
    return b.type.toUpperCase();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            {label}
          </span>
          <Badge tone={blocks.length > 0 ? 'blue' : 'gray'}>
            <span className="tabular-nums">{blocks.length}</span> {blocks.length === 1 ? 'block' : 'blocks'}
          </Badge>
        </div>
        {onSyncFromText && !disabled && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="min-h-12"
            onClick={onSyncFromText}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {syncButtonLabel}
          </Button>
        )}
      </div>

      {blocks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
          No structured blocks yet. Plain text above renders automatically via LaTeX/HTML parser, or add rich blocks below.
        </div>
      ) : (
        <>
          {onSyncFromText && (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Active structured blocks take precedence in rich renderers. Keep prose synced or re-parse from text above.
            </p>
          )}
          <ol className="space-y-2.5">
          {blocks.map((block, idx) => {
            const meta = block.type === 'image' ? assetMetaMap[block.url] : undefined;
            const serverAsset =
              block.type === 'image'
                ? existingAssets?.find((a) => resolveMediaUrl(a.url) === resolveMediaUrl(block.url))
                : undefined;

            return (
              <li
                key={`blk-${idx}`}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-700 dark:bg-slate-900/35"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-slate-200 px-1.5 font-mono text-xs font-bold tabular-nums text-slate-800 dark:bg-slate-700 dark:text-slate-100">
                      {idx + 1}
                    </span>
                    <Badge tone="gray">{blockTypeLabel(block)}</Badge>
                  </div>
                  {!disabled && (
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => move(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move block ${idx + 1} up`}
                        className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ArrowUp size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(idx, 1)}
                        disabled={idx === blocks.length - 1}
                        aria-label={`Move block ${idx + 1} down`}
                        className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ArrowDown size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(idx)}
                        aria-label={`Remove block ${idx + 1}`}
                        className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-800 dark:text-rose-300"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {block.type === 'text' && (
                  <div className="space-y-2">
                    <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                      <Field label="Format">
                        <Select
                          value={block.format ?? 'plain'}
                          onChange={(e) => {
                            const fmt = e.target.value as 'plain' | 'markdown' | 'html';
                            updateBlock(idx, {
                              type: 'text',
                              text: block.text,
                              format: fmt,
                              ...(fmt === 'html' ? { html: block.html ?? block.text } : {}),
                            });
                          }}
                        >
                          <option value="plain">Plain / LaTeX</option>
                          <option value="markdown">Markdown</option>
                          <option value="html">Safe HTML</option>
                        </Select>
                      </Field>
                      <Field label={block.format === 'html' ? 'HTML Markup' : 'Text'}>
                        <Textarea
                          rows={compact ? 2 : 3}
                          className={hindiFont ? 'hindi' : undefined}
                          value={block.format === 'html' ? (block.html ?? block.text) : block.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (block.format === 'html') {
                              updateBlock(idx, {
                                type: 'text',
                                text: val.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || val,
                                html: val,
                                format: 'html',
                              });
                            } else {
                              updateBlock(idx, { type: 'text', text: val, format: block.format ?? 'plain' });
                            }
                          }}
                        />
                      </Field>
                    </div>
                  </div>
                )}

                {block.type === 'math' && (
                  <div className="space-y-2">
                    <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
                      <Field label="LaTeX expression (without $ delimiters)">
                        <Input
                          className="font-mono text-xs"
                          value={block.latex}
                          placeholder="\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}"
                          onChange={(e) => updateBlock(idx, { ...block, latex: e.target.value })}
                        />
                      </Field>
                      <Field label="Layout mode">
                        <Select
                          value={block.display ? 'display' : 'inline'}
                          onChange={(e) =>
                            updateBlock(idx, { ...block, display: e.target.value === 'display' })
                          }
                        >
                          <option value="display">Display block</option>
                          <option value="inline">Inline flow</option>
                        </Select>
                      </Field>
                    </div>
                    {block.latex.trim() && (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
                        <MathText
                          text={block.display ? `$$${block.latex}$$` : `$${block.latex}$`}
                        />
                      </div>
                    )}
                  </div>
                )}

                {block.type === 'image' && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-start gap-3">
                      <img
                        src={resolveMediaUrl(block.url)}
                        alt={block.alt || 'Block image'}
                        className="h-20 max-w-36 rounded-lg border border-slate-200 bg-white object-contain p-1 dark:border-slate-700"
                      />
                      <div className="min-w-0 flex-1 space-y-1 text-xs">
                        <p className="truncate font-mono text-xs text-slate-700 dark:text-slate-200">
                          {block.url}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums dark:text-slate-300">
                          {(block.width || meta?.width || serverAsset?.width) &&
                          (block.height || meta?.height || serverAsset?.height) ? (
                            <Badge tone="blue">
                              {block.width ?? meta?.width ?? serverAsset?.width}×
                              {block.height ?? meta?.height ?? serverAsset?.height}px
                            </Badge>
                          ) : null}
                          {(meta?.sha256 || serverAsset?.sha256) && (
                            <span className="font-mono">
                              SHA-256: {(meta?.sha256 ?? serverAsset?.sha256 ?? '').slice(0, 14)}…
                            </span>
                          )}
                          {(meta?.byteSize || serverAsset?.byteSize) && (
                            <span>{formatBytes(meta?.byteSize ?? serverAsset?.byteSize ?? 0)}</span>
                          )}
                        </div>
                        {!disabled && (
                          <label className="mt-1 inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
                            <ImagePlus size={14} aria-hidden="true" />
                            {uploadingIdx === idx ? 'Uploading…' : 'Replace image'}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              disabled={uploadingIdx !== null}
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handleImageFile(file, idx);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Alt text">
                        <Input
                          value={block.alt ?? ''}
                          placeholder="Diagram description for screen readers"
                          onChange={(e) =>
                            updateBlock(idx, { ...block, alt: e.target.value || undefined })
                          }
                        />
                      </Field>
                      <Field label="Caption">
                        <Input
                          value={block.caption ?? ''}
                          placeholder="Optional figure caption"
                          onChange={(e) =>
                            updateBlock(idx, { ...block, caption: e.target.value || undefined })
                          }
                        />
                      </Field>
                    </div>
                  </div>
                )}

                {block.type === 'table' && (
                  <TableBlockEditor
                    block={block}
                    disabled={disabled}
                    hindiFont={hindiFont}
                    onChange={(next) => updateBlock(idx, next)}
                  />
                )}

                {block.type === 'code' && (
                  <div className="space-y-2">
                    <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
                      <Field label="Language">
                        <Input
                          value={block.language ?? ''}
                          placeholder="python, sql, c"
                          onChange={(e) =>
                            updateBlock(idx, { ...block, language: e.target.value || undefined })
                          }
                        />
                      </Field>
                      <Field label="Code">
                        <Textarea
                          rows={3}
                          className="font-mono text-xs"
                          value={block.code}
                          onChange={(e) => updateBlock(idx, { ...block, code: e.target.value })}
                        />
                      </Field>
                    </div>
                  </div>
                )}

                {block.type === 'passage' && (
                  <div className="space-y-2">
                    <Field label="Callout / Excerpt title">
                      <Input
                        value={block.title ?? ''}
                        placeholder="Key note, theorem, or excerpt title"
                        onChange={(e) =>
                          updateBlock(idx, { ...block, title: e.target.value || undefined })
                        }
                      />
                    </Field>
                    <Field label="Body (supports LaTeX $...$)">
                      <Textarea
                        rows={2}
                        className={hindiFont ? 'hindi' : undefined}
                        value={block.body}
                        onChange={(e) => updateBlock(idx, { ...block, body: e.target.value })}
                      />
                    </Field>
                  </div>
                )}
              </li>
            );
          })}
          </ol>
        </>
      )}

      {uploadError ? <ErrorBox error={uploadError} /> : null}

      {!disabled && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={() => addBlock('text')}>
            <FileText size={14} aria-hidden="true" /> + Text
          </Button>
          <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={() => addBlock('math')}>
            <Sigma size={14} aria-hidden="true" /> + Math
          </Button>
          {!compact && (
            <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={() => addBlock('table')}>
              <Table2 size={14} aria-hidden="true" /> + Table
            </Button>
          )}
          <label className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
            <ImagePlus size={14} aria-hidden="true" />
            {uploadingIdx === 'new' ? 'Uploading…' : '+ Image'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={uploadingIdx !== null}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageFile(file, 'new');
                e.target.value = '';
              }}
            />
          </label>
          {!compact && (
            <>
              <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={() => addBlock('code')}>
                <Code2 size={14} aria-hidden="true" /> + Code
              </Button>
              <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={() => addBlock('passage')}>
                <BookOpen size={14} aria-hidden="true" /> + Callout Note
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TableBlockEditor({
  block,
  disabled,
  hindiFont,
  onChange,
}: {
  block: Extract<ContentBlock, { type: 'table' }>;
  disabled?: boolean;
  hindiFont?: boolean;
  onChange: (next: Extract<ContentBlock, { type: 'table' }>) => void;
}) {
  const headers = block.headers ?? [];
  const colCount = Math.max(
    headers.length,
    ...block.rows.map((r) => r.length),
    1,
  );

  const normalizeRow = (r: string[]) =>
    Array.from({ length: colCount }, (_, i) => r[i] ?? '');

  const addColumn = () => {
    const nextHeaders = headers.length > 0 ? [...normalizeRow(headers), `Col ${colCount + 1}`] : undefined;
    const nextRows = block.rows.map((r) => [...normalizeRow(r), '']);
    onChange({ ...block, ...(nextHeaders ? { headers: nextHeaders } : {}), rows: nextRows });
  };

  const removeLastColumn = () => {
    if (colCount <= 1) return;
    const nextHeaders = headers.length > 0 ? headers.slice(0, colCount - 1) : undefined;
    const nextRows = block.rows.map((r) => r.slice(0, colCount - 1));
    onChange({ ...block, ...(nextHeaders ? { headers: nextHeaders } : {}), rows: nextRows });
  };

  const toggleHeaders = () => {
    if (headers.length > 0) {
      onChange({ type: 'table', rows: block.rows, ...(block.caption ? { caption: block.caption } : {}) });
    } else {
      onChange({
        ...block,
        headers: Array.from({ length: colCount }, (_, i) => `Header ${i + 1}`),
      });
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Field label="Table caption (optional)" className="min-w-[200px] flex-1">
          <Input
            value={block.caption ?? ''}
            placeholder="Table title"
            onChange={(e) => onChange({ ...block, caption: e.target.value || undefined })}
          />
        </Field>
        {!disabled && (
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={toggleHeaders}>
              {headers.length > 0 ? 'Remove headers' : 'Add headers'}
            </Button>
            <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={addColumn}>
              + Col
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-12"
              disabled={colCount <= 1}
              onClick={removeLastColumn}
            >
              - Col
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-12"
              onClick={() =>
                onChange({ ...block, rows: [...block.rows, Array.from({ length: colCount }, () => '')] })
              }
            >
              + Row
            </Button>
          </div>
        )}
      </div>

      <div
        role="region"
        tabIndex={0}
        aria-label="Editable data table"
        className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950"
      >
        <table className="w-full border-collapse text-xs tabular-nums">
          {headers.length > 0 && (
            <thead className="bg-slate-50 dark:bg-slate-800/70">
              <tr>
                {Array.from({ length: colCount }, (_, ci) => (
                  <th key={`h-${ci}`} className="border-b border-r border-slate-200 p-1.5 last:border-r-0 dark:border-slate-700">
                    <Input
                      aria-label={`Table header column ${ci + 1}`}
                      className={cx('min-h-12 text-xs font-semibold', hindiFont && 'hindi')}
                      value={headers[ci] ?? ''}
                      onChange={(e) => {
                        const nextH = Array.from({ length: colCount }, (_, k) =>
                          k === ci ? e.target.value : headers[k] ?? '',
                        );
                        onChange({ ...block, headers: nextH });
                      }}
                    />
                  </th>
                ))}
                {!disabled && <th className="w-12 border-b border-slate-200 p-1.5 dark:border-slate-700" aria-label="Row actions" />}
              </tr>
            </thead>
          )}
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {block.rows.map((row, ri) => (
              <tr key={`r-${ri}`}>
                {Array.from({ length: colCount }, (_, ci) => (
                  <td key={`c-${ri}-${ci}`} className="border-r border-slate-200 p-1.5 last:border-r-0 dark:border-slate-700">
                    <Input
                      aria-label={`Row ${ri + 1} column ${ci + 1}`}
                      className={cx('min-h-12 text-xs', hindiFont && 'hindi')}
                      value={row[ci] ?? ''}
                      onChange={(e) => {
                        const nextRows = block.rows.map((r, rIdx) =>
                          rIdx === ri
                            ? Array.from({ length: colCount }, (_, k) =>
                                k === ci ? e.target.value : r[k] ?? '',
                              )
                            : r,
                        );
                        onChange({ ...block, rows: nextRows });
                      }}
                    />
                  </td>
                ))}
                {!disabled && (
                  <td className="p-1.5 text-center">
                    <button
                      type="button"
                      disabled={block.rows.length <= 1}
                      aria-label={`Delete table row ${ri + 1}`}
                      onClick={() =>
                        onChange({ ...block, rows: block.rows.filter((_, idx) => idx !== ri) })
                      }
                      className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50 disabled:opacity-35 dark:text-rose-300"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PassageCreateDialog({
  open,
  defaultSubjectId,
  tree,
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultSubjectId: string;
  tree?: TaxonomyTreeDto;
  onClose: () => void;
  onCreated: (passage: PassageDto) => void;
}) {
  const [refId, setRefId] = useState('');
  const [subjectId, setSubjectId] = useState(defaultSubjectId);
  const [titleEn, setTitleEn] = useState('');
  const [titleHi, setTitleHi] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const [bodyHi, setBodyHi] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSubjectId(defaultSubjectId);
      setValidationError(null);
    }
  }, [open, defaultSubjectId]);

  const mut = useMutation({
    mutationFn: () =>
      questionBankApi.createPassage({
        refId: refId.trim() || null,
        subjectId: subjectId || null,
        titleEn: titleEn.trim() || null,
        titleHi: titleHi.trim() || null,
        bodyEn: bodyEn.trim(),
        bodyHi: bodyHi.trim() || null,
      }),
    onSuccess: (created) => {
      setRefId('');
      setTitleEn('');
      setTitleHi('');
      setBodyEn('');
      setBodyHi('');
      onCreated(created);
    },
  });

  function handleSubmit() {
    const candidate = {
      refId: refId.trim() || null,
      subjectId: subjectId || null,
      titleEn: titleEn.trim() || null,
      titleHi: titleHi.trim() || null,
      bodyEn: bodyEn.trim(),
      bodyHi: bodyHi.trim() || null,
    };
    const parsed = questionPassageSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      return;
    }
    setValidationError(null);
    mut.mutate();
  }

  return (
    <NativeModalDialog
      open={open}
      onClose={onClose}
      wide
      closedBy="closerequest"
      title="Create Comprehension Passage"
      subtitle="Shared passage container linked across multiple comprehension questions."
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={mut.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={mut.isPending || !bodyEn.trim()} onClick={handleSubmit}>
            {mut.isPending ? 'Creating…' : 'Create & Link Passage'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Passage Ref ID (optional)">
            <Input
              autoFocus
              data-dialog-autofocus
              value={refId}
              onChange={(e) => setRefId(e.target.value)}
              placeholder="PASSAGE-RC-001"
            />
          </Field>
          <Field label="Subject (optional)">
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">All subjects</option>
              {(tree?.subjects ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Title (English)">
            <Input value={titleEn} onChange={(e) => setTitleEn(e.target.value)} placeholder="Reading Comprehension" />
          </Field>
          <Field label="Title (Hindi)">
            <Input className="hindi" value={titleHi} onChange={(e) => setTitleHi(e.target.value)} placeholder="गद्यांश शीर्षक" />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Passage Body (English) *">
            <Textarea
              rows={6}
              value={bodyEn}
              onChange={(e) => setBodyEn(e.target.value)}
              placeholder="Supports LaTeX ($...$), HTML tables, and paragraphs…"
            />
          </Field>
          <Field label="Passage Body (Hindi)">
            <Textarea
              rows={6}
              className="hindi"
              value={bodyHi}
              onChange={(e) => setBodyHi(e.target.value)}
              placeholder="हिन्दी गद्यांश…"
            />
          </Field>
        </div>
        {bodyEn.trim() && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-700 dark:bg-slate-900/35">
            <p className="mb-1.5 font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Live English Preview
            </p>
            <QuestionContentRenderer fallbackText={bodyEn} compact />
          </div>
        )}
        {validationError && <ErrorBox error={validationError} />}
        <ErrorBox error={mut.error} />
      </div>
    </NativeModalDialog>
  );
}

function AiEnhanceConfirmDialog({
  open,
  proposal,
  current,
  onClose,
  onApply,
}: {
  open: boolean;
  proposal: AiEnhanceResponse | null;
  current: FormState;
  onClose: () => void;
  onApply: (selected: {
    textHi: boolean;
    options: boolean;
    correctLabels: boolean;
    solutionEn: boolean;
    solutionHi: boolean;
    tags: boolean;
    difficulty: boolean;
  }) => void;
}) {
  const [pick, setPick] = useState({
    textHi: false,
    options: false,
    correctLabels: false,
    solutionEn: false,
    solutionHi: false,
    tags: false,
    difficulty: false,
  });

  useEffect(() => {
    if (!open || !proposal) return;
    setPick({
      textHi: Boolean(proposal.textHi?.trim() && !current.textHi.trim()),
      options: Boolean(
        proposal.options?.length &&
          current.type !== 'NUMERIC' &&
          !current.options.some((o) => o.textEn.trim()),
      ),
      correctLabels: Boolean(
        proposal.correctLabels?.length &&
          current.type !== 'NUMERIC' &&
          current.correctLabels.length === 0,
      ),
      solutionEn: Boolean(proposal.solutionEn?.trim() && !current.solutionEn.trim()),
      solutionHi: Boolean(proposal.solutionHi?.trim() && !current.solutionHi.trim()),
      tags: Boolean(proposal.tags?.length && current.tags.length === 0),
      difficulty: Boolean(proposal.difficulty && proposal.difficulty !== current.difficulty),
    });
  }, [open, proposal, current]);

  if (!proposal) return null;

  const anySelected = Object.values(pick).some(Boolean);

  return (
    <NativeModalDialog
      open={open}
      onClose={onClose}
      wide
      closedBy="closerequest"
      title="Review AI Enhancement Proposal"
      subtitle="Nothing is saved or overwritten until you confirm which fields to apply."
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" data-dialog-autofocus onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!anySelected} onClick={() => onApply(pick)}>
            Apply Selected Fields
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        {proposal.textHi && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={pick.textHi}
              onChange={(e) => setPick((p) => ({ ...p, textHi: e.target.checked }))}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                <span>Hindi Question Text</span>
                {current.textHi.trim() && <Badge tone="amber">Will replace existing Hindi stem</Badge>}
              </div>
              <p className="hindi mt-1 text-xs text-slate-700 dark:text-slate-200">
                <MathText text={proposal.textHi} />
              </p>
            </div>
          </label>
        )}

        {proposal.options && proposal.options.length > 0 && current.type !== 'NUMERIC' && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={pick.options}
              onChange={(e) => setPick((p) => ({ ...p, options: e.target.checked }))}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                <span>Options ({proposal.options.length})</span>
                {current.options.some((o) => o.textEn.trim()) && (
                  <Badge tone="amber">Will replace existing options</Badge>
                )}
              </div>
              <ul className="mt-1.5 space-y-1 text-xs text-slate-700 dark:text-slate-200">
                {proposal.options.map((o) => (
                  <li key={o.label}>
                    <span className="font-mono font-bold">{o.label}:</span> <MathText text={o.textEn} />
                    {o.textHi ? (
                      <span className="hindi ml-2 text-slate-500">({o.textHi})</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          </label>
        )}

        {proposal.correctLabels && proposal.correctLabels.length > 0 && current.type !== 'NUMERIC' && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={pick.correctLabels}
              onChange={(e) => setPick((p) => ({ ...p, correctLabels: e.target.checked }))}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                <span>Suggested Answer Key: {proposal.correctLabels.join(', ')}</span>
                {current.correctLabels.length > 0 && (
                  <Badge tone="amber">Current: {current.correctLabels.join(', ')}</Badge>
                )}
              </div>
            </div>
          </label>
        )}

        {proposal.solutionEn && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={pick.solutionEn}
              onChange={(e) => setPick((p) => ({ ...p, solutionEn: e.target.checked }))}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                <span>English Solution</span>
                {current.solutionEn.trim() && <Badge tone="amber">Will replace existing solution</Badge>}
              </div>
              <p className="mt-1 text-xs text-slate-700 dark:text-slate-200">
                <MathText text={proposal.solutionEn} />
              </p>
            </div>
          </label>
        )}

        {proposal.solutionHi && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={pick.solutionHi}
              onChange={(e) => setPick((p) => ({ ...p, solutionHi: e.target.checked }))}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                <span>Hindi Solution</span>
                {current.solutionHi.trim() && <Badge tone="amber">Will replace existing Hindi solution</Badge>}
              </div>
              <p className="hindi mt-1 text-xs text-slate-700 dark:text-slate-200">
                <MathText text={proposal.solutionHi} />
              </p>
            </div>
          </label>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {proposal.tags && proposal.tags.length > 0 && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5"
                checked={pick.tags}
                onChange={(e) => setPick((p) => ({ ...p, tags: e.target.checked }))}
              />
              <div className="min-w-0 flex-1">
                <span className="font-semibold">Tags</span>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {proposal.tags.join(', ')}
                </p>
              </div>
            </label>
          )}
          {proposal.difficulty && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5"
                checked={pick.difficulty}
                onChange={(e) => setPick((p) => ({ ...p, difficulty: e.target.checked }))}
              />
              <div className="min-w-0 flex-1">
                <span className="font-semibold">Difficulty: {proposal.difficulty}</span>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Current: {current.difficulty}
                </p>
              </div>
            </label>
          )}
        </div>
      </div>
    </NativeModalDialog>
  );
}

function VersionInspectorDialog({
  questionId,
  version,
  onClose,
}: {
  questionId: string;
  version: number | null;
  onClose: () => void;
}) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['question', 'version', questionId, version],
    queryFn: () => questionBankApi.getVersion(questionId, version!),
    enabled: version !== null,
  });

  const snap = (data?.snapshot ?? null) as Record<string, unknown> | null;
  const snapPreview = useMemo<QuestionPreviewInput | null>(() => {
    if (!snap) return null;
    return {
      id: typeof snap.id === 'string' ? snap.id : questionId,
      refId: typeof snap.refId === 'string' ? snap.refId : null,
      type: typeof snap.type === 'string' ? snap.type : 'MCQ_SINGLE',
      difficulty: typeof snap.difficulty === 'string' ? snap.difficulty : undefined,
      textEn: typeof snap.textEn === 'string' ? snap.textEn : '',
      textHi: typeof snap.textHi === 'string' ? snap.textHi : null,
      imageUrl: typeof snap.imageUrl === 'string' ? snap.imageUrl : null,
      solutionEn: typeof snap.solutionEn === 'string' ? snap.solutionEn : null,
      solutionHi: typeof snap.solutionHi === 'string' ? snap.solutionHi : null,
      solutionImageUrl: typeof snap.solutionImageUrl === 'string' ? snap.solutionImageUrl : null,
      contentBlocks: Array.isArray(snap.contentBlocks) ? (snap.contentBlocks as ContentBlock[]) : null,
      solutionBlocks: Array.isArray(snap.solutionBlocks) ? (snap.solutionBlocks as ContentBlock[]) : null,
      solutionDetails: (snap.solutionDetails as SolutionDetails | null | undefined) ?? null,
      answerSpec: (snap.answerSpec as AnswerSpec | null | undefined) ?? null,
      correctLabels: Array.isArray(snap.correctLabels) ? (snap.correctLabels as string[]) : [],
      correctNumeric: typeof snap.correctNumeric === 'number' ? snap.correctNumeric : null,
      numericTolerance: typeof snap.numericTolerance === 'number' ? snap.numericTolerance : null,
      marks: typeof snap.marks === 'number' ? snap.marks : undefined,
      negativeMarks: typeof snap.negativeMarks === 'number' ? snap.negativeMarks : undefined,
      options: Array.isArray(snap.options) ? (snap.options as AdminQuestionOptionDto[]) : [],
    };
  }, [snap, questionId]);

  return (
    <NativeModalDialog
      open={version !== null}
      onClose={onClose}
      wide
      closedBy="any"
      title={version !== null ? `Revision v${version}` : 'Revision Snapshot'}
      subtitle={data ? `Archived ${fmtDate(data.createdAt)}` : undefined}
      footer={
        <div className="flex justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {isLoading ? (
        <p role="status" className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">
          Loading revision snapshot…
        </p>
      ) : error ? (
        <div className="space-y-3">
          <ErrorBox error={error} />
          <Button type="button" variant="secondary" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : snapPreview ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <Badge tone="gray">{snapPreview.type}</Badge>
            {snapPreview.difficulty && <Badge tone="gray">{snapPreview.difficulty}</Badge>}
            {typeof snap?.status === 'string' && <Badge tone={statusTone(snap.status)}>{snap.status}</Badge>}
            {typeof snap?.licenceStatus === 'string' && (
              <Badge tone="blue">Licence: {snap.licenceStatus}</Badge>
            )}
          </div>
          <QuestionFullPreview question={snapPreview} lang="both" showSolution />
          <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-700 dark:bg-slate-900/40">
            <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
              Raw snapshot JSON
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto font-mono text-xs text-slate-700 dark:text-slate-300">
              {JSON.stringify(snap, null, 2)}
            </pre>
          </details>
        </div>
      ) : null}
    </NativeModalDialog>
  );
}

function RelatedQuestionsPanel({
  question,
  canWrite,
  onMutated,
}: {
  question: AdminQuestionDetail;
  canWrite: boolean;
  onMutated: () => void;
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [relatedIdInput, setRelatedIdInput] = useState('');
  const [relationType, setRelationType] = useState<QuestionRelationType>('SIMILAR');
  const [scoreText, setScoreText] = useState('1');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<unknown>(null);

  const searchQuery = useQuery({
    queryKey: ['questions', 'relation-search', searchTerm],
    queryFn: () => questionBankApi.list({ q: searchTerm.trim(), pageSize: 8 }),
    enabled: searchTerm.trim().length >= 2,
  });

  const addMut = useMutation({
    mutationFn: () => {
      const score = Number(scoreText);
      const boundedScore = Number.isFinite(score) ? Math.min(1, Math.max(0, score)) : 1;
      return questionBankApi.addRelation(question.id, {
        relatedQuestionId: relatedIdInput.trim(),
        relationType,
        score: boundedScore,
        reason: reason.trim() || null,
      });
    },
    onSuccess: () => {
      setLocalError(null);
      setRelatedIdInput('');
      setReason('');
      setSearchTerm('');
      onMutated();
    },
    onError: setLocalError,
  });

  const removeMut = useMutation({
    mutationFn: (relationId: string) => questionBankApi.removeRelation(question.id, relationId),
    onSuccess: () => {
      setLocalError(null);
      onMutated();
    },
    onError: setLocalError,
  });

  const mergedRelations = useMemo(() => {
    const out: Array<{
      id: string;
      direction: 'Outgoing' | 'Incoming';
      relationType: QuestionRelationType;
      score: number;
      reason: string | null;
      peer?: {
        id: string;
        refId: string | null;
        textEn: string;
        type: QuestionType;
        difficulty: Difficulty;
        status: string;
      };
    }> = [];
    for (const rel of question.relationsFrom ?? []) {
      out.push({
        id: rel.id,
        direction: 'Outgoing',
        relationType: rel.relationType,
        score: rel.score,
        reason: rel.reason,
        peer: rel.relatedQuestion,
      });
    }
    for (const rel of question.relationsTo ?? []) {
      out.push({
        id: rel.id,
        direction: 'Incoming',
        relationType: rel.relationType,
        score: rel.score,
        reason: rel.reason,
        peer: rel.question,
      });
    }
    return out;
  }, [question.relationsFrom, question.relationsTo]);

  const candidates = (searchQuery.data?.items ?? []).filter((item) => item.id !== question.id);

  return (
    <LedgerSection
      title={
        <span className="inline-flex items-center gap-2">
          <Link2 size={16} aria-hidden="true" />
          Related Questions
          <Badge tone="gray">
            <span className="tabular-nums">{mergedRelations.length}</span>
          </Badge>
        </span>
      }
      subtitle="Link similar, prerequisite, or progressive practice questions."
    >
      <div className="space-y-4">
        {localError ? <ErrorBox error={localError} /> : null}

        {mergedRelations.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-300">No related questions linked yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-700/80 dark:border-slate-700">
            {mergedRelations.map((rel) => (
              <li key={rel.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="blue">{rel.relationType.replace(/_/g, ' ')}</Badge>
                    <Badge tone="gray">{rel.direction}</Badge>
                    <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      Score: {rel.score.toFixed(2)}
                    </span>
                    {rel.peer && (
                      <Link
                        to={`/questions/${rel.peer.id}`}
                        className="font-mono text-xs font-semibold text-amber-700 hover:underline dark:text-amber-300"
                      >
                        {rel.peer.refId || rel.peer.id.slice(0, 12)}
                      </Link>
                    )}
                    {rel.peer && <Badge tone={statusTone(rel.peer.status)}>{rel.peer.status}</Badge>}
                  </div>
                  {rel.peer && (
                    <p className="line-clamp-2 text-slate-700 dark:text-slate-200">
                      <MathText text={rel.peer.textEn} inline />
                    </p>
                  )}
                  {rel.reason && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">Reason: {rel.reason}</p>
                  )}
                </div>
                {canWrite && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-12 text-rose-700 dark:text-rose-300"
                    disabled={removeMut.isPending}
                    aria-label={`Remove relation to ${rel.peer?.refId ?? rel.id}`}
                    onClick={() => removeMut.mutate(rel.id)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canWrite && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-700 dark:bg-slate-900/35">
            <Field label="Search question bank to pick a peer">
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by ref_id or stem keywords (min 2 chars)…"
              />
            </Field>
            {searchTerm.trim().length >= 2 && (
              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
                {searchQuery.isLoading ? (
                  <p className="p-2.5 text-xs text-slate-500">Searching…</p>
                ) : candidates.length === 0 ? (
                  <p className="p-2.5 text-xs text-slate-500">No matching questions found.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {candidates.map((cand) => (
                      <li key={cand.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setRelatedIdInput(cand.id);
                            setSearchTerm('');
                          }}
                          className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-900"
                        >
                          <span className="min-w-0 flex-1 truncate text-slate-800 dark:text-slate-100">
                            <span className="mr-2 font-mono font-semibold text-amber-700 dark:text-amber-300">
                              {cand.refId || cand.id.slice(0, 10)}
                            </span>
                            {cand.textEn}
                          </span>
                          <span className="shrink-0 text-xs text-slate-500">{cand.subject.nameEn}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Related Question ID">
                <Input
                  value={relatedIdInput}
                  onChange={(e) => setRelatedIdInput(e.target.value)}
                  placeholder="cm..."
                />
              </Field>
              <Field label="Relation Type">
                <Select
                  value={relationType}
                  onChange={(e) => setRelationType(e.target.value as QuestionRelationType)}
                >
                  {RELATION_TYPES.map((rt) => (
                    <option key={rt.value} value={rt.value}>
                      {rt.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Score (0–1)">
                <Input
                  type="number"
                  min={0}
                  max={1}
                  step="0.05"
                  className="tabular-nums"
                  value={scoreText}
                  onChange={(e) => setScoreText(e.target.value)}
                />
              </Field>
              <Field label="Reason (optional)">
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Same identity, harder numbers"
                />
              </Field>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="min-h-12"
                disabled={!relatedIdInput.trim() || addMut.isPending}
                onClick={() => addMut.mutate()}
              >
                <Plus size={14} aria-hidden="true" />
                {addMut.isPending ? 'Linking…' : 'Link Question'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </LedgerSection>
  );
}

export function QuestionEditorPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: taxTree, error: treeError, refetch: refetchTree } = useTaxonomyTree();
  const [f, setF] = useState<FormState>(() => createBlankForm());
  const [classificationsTouched, setClassificationsTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formIssues, setFormIssues] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [assetMetaMap, setAssetMetaMap] = useState<Record<string, UploadedAssetMeta>>({});

  const [stemLangTab, setStemLangTab] = useState<'EN' | 'HI'>('EN');
  const [solutionLangTab, setSolutionLangTab] = useState<'EN' | 'HI'>('EN');
  const [solutionDetailsOpen, setSolutionDetailsOpen] = useState(false);
  const [solutionDetailsTab, setSolutionDetailsTab] = useState<SolutionDetailTab>('steps');
  const [expandedOptionBlocks, setExpandedOptionBlocks] = useState<Record<string, boolean>>({});

  const [passageSearch, setPassageSearch] = useState('');
  const [passageDialogOpen, setPassageDialogOpen] = useState(false);
  const [createdPassage, setCreatedPassage] = useState<PassageDto | null>(null);

  const [previewLang, setPreviewLang] = useState<'en' | 'hi' | 'both'>('en');
  const [previewShowSolution, setPreviewShowSolution] = useState(true);

  const [reviewNote, setReviewNote] = useState('');
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [aiProposal, setAiProposal] = useState<AiEnhanceResponse | null>(null);
  const [inspectVersion, setInspectVersion] = useState<number | null>(null);

  const canWrite = can('content.write');
  const canReview = can('content.review');

  const questionQuery = useQuery<AdminQuestionDetail>({
    queryKey: ['question', 'detail', id],
    queryFn: () => questionBankApi.getById(id!),
    enabled: !isNew,
  });
  const q = questionQuery.data;

  const passagesQuery = useQuery({
    queryKey: ['passages', 'picker', passageSearch, f.subjectId],
    queryFn: () =>
      questionBankApi.listPassages({
        q: passageSearch.trim() || undefined,
        subjectId: f.subjectId || undefined,
        page: 1,
        pageSize: 50,
      }),
  });

  useEffect(() => {
    if (isNew) {
      setF(createBlankForm());
      setClassificationsTouched(false);
      setErrors({});
      setFormIssues([]);
      setCreatedPassage(null);
      return;
    }
    if (q) {
      setF(fromApi(q));
      setClassificationsTouched(false);
      setErrors({});
      setFormIssues([]);
      if (q.solutionDetails) {
        const d = q.solutionDetails;
        if (
          d.stepByStep?.length ||
          d.shortcutMethod ||
          d.conceptAndFormula ||
          d.commonMistakes?.length ||
          d.hints?.length ||
          (d.whyOthersIncorrect && Object.keys(d.whyOthersIncorrect).length > 0)
        ) {
          setSolutionDetailsOpen(true);
        }
      }
    }
  }, [q, isNew]);

  const invalidateQuestionQueries = (savedId?: string) => {
    void qc.invalidateQueries({ queryKey: ['questions'] });
    void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
    if (savedId ?? id) {
      void qc.invalidateQueries({ queryKey: ['question', 'detail', savedId ?? id] });
    }
  };

  const saveMut = useMutation({
    mutationFn: (payload: ReturnType<typeof toPayload>) =>
      isNew
        ? questionBankApi.create(payload as unknown as Parameters<typeof questionBankApi.create>[0])
        : questionBankApi.update(id!, payload as unknown as Parameters<typeof questionBankApi.update>[1]),
    onSuccess: (saved) => {
      qc.setQueryData(['question', 'detail', saved.id], saved);
      invalidateQuestionQueries(saved.id);
      if (isNew) navigate(`/questions/${saved.id}`, { replace: true });
    },
  });

  const reviewMut = useMutation({
    mutationFn: ({ action, note }: { action: BulkReviewAction; note?: string }) =>
      questionBankApi.review(id!, { action, note }),
    onSuccess: () => {
      setRejectDialogOpen(false);
      setRejectReason('');
      setReviewNote('');
      invalidateQuestionQueries();
    },
  });

  const verifyContentMut = useMutation({
    mutationFn: ({ nextVerified, note }: { nextVerified: boolean; note?: string }) =>
      questionBankApi.bulkLicence({ ids: [id!], contentVerified: nextVerified, note }),
    onSuccess: () => {
      setReviewNote('');
      invalidateQuestionQueries();
    },
  });

  const removeMut = useMutation({
    mutationFn: () => questionBankApi.remove(id!),
    onSuccess: () => {
      setDeleteDialogOpen(false);
      void qc.invalidateQueries({ queryKey: ['questions'] });
      void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
      navigate('/questions');
    },
  });

  const primaryChoices = useMemo(
    () => getTaxonomyChoices(taxTree, f.examId, f.subjectId, f.chapterId, f.topicId),
    [taxTree, f.examId, f.subjectId, f.chapterId, f.topicId],
  );

  const enhanceMut = useMutation({
    mutationFn: () =>
      api<AiEnhanceResponse>('/v1/admin/ai/enhance-question', {
        method: 'POST',
        json: {
          textEn: f.textEn,
          subjectName: primaryChoices.subjects.find((s) => s.id === f.subjectId)?.nameEn,
          topicName: primaryChoices.topics.find((t) => t.id === f.topicId)?.nameEn,
          difficulty: f.difficulty,
        },
      }),
    onSuccess: (proposal) => {
      setAiProposal(proposal);
    },
  });

  const set = <K extends keyof FormState>(key: K, val: FormState[K]) =>
    setF((prev) => ({ ...prev, [key]: val }));

  const recordAssetMeta = (meta: UploadedAssetMeta) =>
    setAssetMetaMap((prev) => ({ ...prev, [meta.url]: meta }));

  const availablePassages = useMemo(() => {
    const map = new Map<string, PassageDto>();
    if (q?.passage) map.set(q.passage.id, q.passage);
    if (createdPassage) map.set(createdPassage.id, createdPassage);
    for (const p of passagesQuery.data?.items ?? []) {
      map.set(p.id, p);
    }
    return Array.from(map.values());
  }, [q?.passage, createdPassage, passagesQuery.data?.items]);

  const selectedPassage = useMemo(
    () => availablePassages.find((p) => p.id === f.passageId) ?? null,
    [availablePassages, f.passageId],
  );

  function submit() {
    const issues: string[] = [];
    const fieldErrs: Record<string, string> = {};

    if (!f.subjectId) {
      fieldErrs.subjectId = 'Please choose a subject';
      issues.push('subjectId: Please choose a subject');
    }

    const specCheck = buildAnswerSpec(f);
    if (specCheck.specError) {
      fieldErrs.answerSpec = specCheck.specError;
      issues.push(`answerSpec: ${specCheck.specError}`);
    } else if (specCheck.answerSpec) {
      const parsedSpec = answerSpecSchema.safeParse(specCheck.answerSpec);
      if (!parsedSpec.success) {
        for (const iss of parsedSpec.error.issues) {
          const msg = `${iss.path.join('.') || 'answerSpec'}: ${iss.message}`;
          fieldErrs.answerSpec ??= iss.message;
          issues.push(msg);
        }
      }
    }

    const solDetails = buildSolutionDetails(f.solutionDetails, f.type);
    if (solDetails) {
      const parsedSol = solutionDetailsSchema.safeParse(solDetails);
      if (!parsedSol.success) {
        for (const iss of parsedSol.error.issues) {
          issues.push(`solutionDetails.${iss.path.join('.')}: ${iss.message}`);
        }
      }
    }

    if (f.expectedTimeSec.trim()) {
      const n = Number(f.expectedTimeSec);
      if (!Number.isInteger(n) || n < 1 || n > 3600) {
        fieldErrs.expectedTimeSec = 'Expected time must be an integer between 1 and 3600 seconds';
        issues.push('expectedTimeSec: Expected time must be an integer between 1 and 3600 seconds');
      }
    }

    const payload = toPayload(f, {
      isNew,
      existingQuestion: q,
      assetMetaMap,
      classificationsTouched,
    });

    const parsed = questionSchema.safeParse(payload);
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const path = i.path.join('.') || 'form';
        fieldErrs[String(i.path[0] ?? 'form')] ??= i.message;
        issues.push(`${path}: ${i.message}`);
      }
    }

    if (issues.length > 0) {
      setErrors(fieldErrs);
      setFormIssues(Array.from(new Set(issues)));
      return;
    }

    setErrors({});
    setFormIssues([]);
    saveMut.mutate(payload);
  }

  async function uploadLegacyImage(field: 'imageUrl' | 'solutionImageUrl', file: File) {
    setUploadError(null);
    setUploadingField(field);
    try {
      const meta = await uploadQuestionImageWithMeta(file);
      recordAssetMeta(meta);
      set(field, meta.url);
    } catch (e) {
      setUploadError(e instanceof ApiError ? e : new Error('Upload failed'));
    } finally {
      setUploadingField(null);
    }
  }

  async function uploadOptionImage(idx: number, file: File) {
    setUploadError(null);
    setUploadingField(`option-${idx}`);
    try {
      const meta = await uploadQuestionImageWithMeta(file);
      recordAssetMeta(meta);
      setF((prev) => ({
        ...prev,
        options: prev.options.map((o, i) => {
          if (i !== idx) return o;
          const imgBlock: ContentBlock = {
            type: 'image',
            url: meta.url,
            alt: `Option ${o.label}`,
            ...(meta.width ? { width: meta.width } : {}),
            ...(meta.height ? { height: meta.height } : {}),
          };
          const withoutPrevOptImg = o.contentBlocks.filter(
            (b) => !(b.type === 'image' && b.url === o.imageUrl),
          );
          return {
            ...o,
            imageUrl: meta.url,
            contentBlocks: [...withoutPrevOptImg, imgBlock],
          };
        }),
      }));
    } catch (e) {
      setUploadError(e instanceof ApiError ? e : new Error('Option image upload failed'));
    } finally {
      setUploadingField(null);
    }
  }

  function clearOptionImage(idx: number) {
    setF((prev) => ({
      ...prev,
      options: prev.options.map((o, i) => {
        if (i !== idx) return o;
        return {
          ...o,
          imageUrl: '',
          contentBlocks: o.contentBlocks.filter((b) => !(b.type === 'image' && b.url === o.imageUrl)),
        };
      }),
    }));
  }

  function toggleCorrect(label: Label) {
    if (f.type === 'MCQ_SINGLE') set('correctLabels', [label]);
    else
      set(
        'correctLabels',
        f.correctLabels.includes(label)
          ? f.correctLabels.filter((l) => l !== label)
          : [...f.correctLabels, label],
      );
  }

  function addOption() {
    const next = OPTION_LABELS[f.options.length];
    if (next) {
      set('options', [
        ...f.options,
        { label: next, textEn: '', textHi: '', imageUrl: '', contentBlocks: [] },
      ]);
    }
  }

  function removeOption(idx: number) {
    const remaining = f.options
      .filter((_, i) => i !== idx)
      .map((o, i) => ({ ...o, label: OPTION_LABELS[i] }));
    const oldToNew = new Map<Label, Label>();
    f.options.forEach((o, i) => {
      if (i < idx) oldToNew.set(o.label, OPTION_LABELS[i]);
      else if (i > idx) oldToNew.set(o.label, OPTION_LABELS[i - 1]);
    });
    const nextCorrect = f.correctLabels
      .map((l) => oldToNew.get(l))
      .filter((l): l is Label => Boolean(l));
    setF((prev) => ({ ...prev, options: remaining, correctLabels: nextCorrect }));
  }

  function addSecondaryClassification() {
    setClassificationsTouched(true);
    set('classifications', [
      ...f.classifications,
      {
        localKey: nextKey('cls'),
        examId: f.examId,
        subjectId: f.subjectId,
        chapterId: f.chapterId,
        topicId: f.topicId,
        subtopicId: f.subtopicId,
        syllabusNodeId: null,
        isPrimary: f.classifications.length === 0,
        confidence: 1.0,
        method: 'HUMAN',
        evidence: '',
        status: 'VERIFIED',
      },
    ]);
  }

  const livePreviewQuestion = useMemo<QuestionPreviewInput>(() => {
    const { answerSpec, correctNumeric, numericTolerance } = buildAnswerSpec(f);
    const solutionDetails = buildSolutionDetails(f.solutionDetails, f.type);
    const hasHi = Boolean(
      f.textHi.trim() ||
        f.hiContentBlocks.length ||
        f.solutionHi.trim() ||
        f.hiSolutionBlocks.length ||
        f.options.some((o) => o.textHi.trim()),
    );
    const existingHi = q?.translations?.find((t) => t.language === 'HI');
    const liveHiTranslation: QuestionTranslationDto | null = hasHi
      ? {
          id: existingHi?.id ?? 'live-hi',
          questionId: q?.id ?? 'live',
          language: 'HI',
          text: f.textHi,
          contentBlocks: f.hiContentBlocks.length > 0 ? f.hiContentBlocks : null,
          optionsJson: f.options.map((o) => ({ label: o.label, textHi: o.textHi })),
          solutionText: f.solutionHi || null,
          solutionBlocks: f.hiSolutionBlocks.length > 0 ? f.hiSolutionBlocks : null,
          solutionDetails: existingHi?.solutionDetails ?? null,
          status: existingHi?.status ?? 'APPROVED',
          provider: existingHi?.provider ?? 'HUMAN',
          model: existingHi?.model ?? null,
          sourceHash: existingHi?.sourceHash ?? '',
          reviewerId: existingHi?.reviewerId ?? null,
          reviewedAt: existingHi?.reviewedAt ?? null,
          reviewNote: existingHi?.reviewNote ?? null,
          createdAt: existingHi?.createdAt ?? '',
          updatedAt: existingHi?.updatedAt ?? '',
        }
      : null;

    return {
      id: q?.id,
      refId: f.refId || null,
      type: f.type,
      difficulty: f.difficulty,
      textEn: f.textEn,
      textHi: f.textHi || null,
      imageUrl: f.imageUrl || null,
      solutionEn: f.solutionEn || null,
      solutionHi: f.solutionHi || null,
      solutionImageUrl: f.solutionImageUrl || null,
      contentBlocks: f.contentBlocks.length > 0 ? f.contentBlocks : null,
      solutionBlocks: f.solutionBlocks.length > 0 ? f.solutionBlocks : null,
      solutionDetails,
      answerSpec,
      correctLabels: f.type === 'NUMERIC' ? [] : f.correctLabels,
      correctNumeric: f.type === 'NUMERIC' ? correctNumeric : null,
      numericTolerance: f.type === 'NUMERIC' ? numericTolerance : null,
      marks: Number(f.marks) || 0,
      negativeMarks: Number(f.negativeMarks) || 0,
      expectedTimeSec: f.expectedTimeSec ? Number(f.expectedTimeSec) : null,
      misconceptionTags: f.misconceptionTags,
      passage: selectedPassage,
      options:
        f.type === 'NUMERIC'
          ? []
          : f.options.map((o, idx) => ({
              id: q?.options?.[idx]?.id ?? o.label,
              label: o.label,
              textEn: o.textEn,
              textHi: o.textHi || null,
              imageUrl: o.imageUrl || null,
              contentBlocks: o.contentBlocks.length > 0 ? o.contentBlocks : null,
              sortOrder: idx,
            })),
      assets: q?.assets ?? [],
      translations: liveHiTranslation ? [liveHiTranslation] : [],
    };
  }, [f, q, selectedPassage]);

  const readOnly = !canWrite || q?.status === 'RETIRED';
  const reviewBusy = reviewMut.isPending || verifyContentMut.isPending;

  if (!isNew && (questionQuery.error || questionQuery.isLoading)) {
    return (
      <>
        <Link
          to="/questions"
          className="mb-3 inline-flex min-h-12 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Questions
        </Link>
        <PageHeader title="Edit question" />
        {questionQuery.error ? (
          <div className="space-y-3">
            <ErrorBox error={questionQuery.error} />
            <Button type="button" variant="secondary" onClick={() => void questionQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
            Loading question…
          </p>
        )}
      </>
    );
  }

  return (
    <>
      <Link
        to="/questions"
        className="mb-3 inline-flex min-h-12 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
      >
        <ArrowLeft size={15} aria-hidden="true" />
        Questions
      </Link>

      <PageHeader
        title={isNew ? 'New question' : `Edit question${q?.refId ? ` · ${q.refId}` : ''}`}
        subtitle={
          q
            ? `Version ${q.version} · Updated ${fmtDate(q.updatedAt)}${
                q.status === 'APPROVED' ? ' · Saving edits returns status to review' : ''
              }`
            : 'Author English and Hindi content blocks, structured answer keys, and pedagogical solutions.'
        }
        actions={
          q ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusTone(q.status)}>{q.status.replace('_', ' ')}</Badge>
              <Badge tone={q.contentVerified ? 'green' : 'amber'}>
                {q.contentVerified ? 'Content Verified' : 'Unverified'}
              </Badge>
              <Badge tone={LICENCE_TONES[q.licenceStatus]}>Licence: {q.licenceStatus}</Badge>
              <Badge tone={isPublishEligible(q.status, q.contentVerified, q.licenceStatus) ? 'emerald' : 'gray'}>
                {isPublishEligible(q.status, q.contentVerified, q.licenceStatus)
                  ? 'Publish-Eligible'
                  : 'Gated'}
              </Badge>
            </div>
          ) : undefined
        }
      />

      {treeError && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
          <span>Taxonomy tree failed to load. Some hierarchy selectors may be incomplete.</span>
          <Button type="button" size="sm" variant="secondary" className="min-h-12" onClick={() => void refetchTree()}>
            Retry taxonomy
          </Button>
        </div>
      )}

      {q?.reviewNote && (
        <div
          role="note"
          className="mb-4 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100"
        >
          <span className="font-bold">Reviewer note:</span> {q.reviewNote}
        </div>
      )}

      {q?.status === 'RETIRED' && (
        <div className="mb-4 rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200">
          This question is retired and locked for editing. Reopen it as a draft in the Review Gate section below to make changes.
        </div>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="min-w-0 space-y-6">
          <fieldset disabled={readOnly} className="min-w-0 space-y-6">
            {/* 1. Classification, 5-level Hierarchy, Secondary Mappings & Passage */}
            <LedgerSection
              title="Classification & Hierarchy"
              subtitle="Primary 5-level syllabus path, multi-exam classifications, and comprehension passage."
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Question Type">
                  <Select
                    value={f.type}
                    onChange={(e) => {
                      const nextType = e.target.value as QuestionType;
                      setF((p) => ({
                        ...p,
                        type: nextType,
                        correctLabels:
                          nextType === 'MCQ_SINGLE'
                            ? p.correctLabels.slice(0, 1)
                            : nextType === 'MCQ_MULTI'
                              ? p.correctLabels
                              : [],
                      }));
                    }}
                  >
                    <option value="MCQ_SINGLE">MCQ — Single Choice</option>
                    <option value="MCQ_MULTI">MCQ — Multiple Choice</option>
                    <option value="NUMERIC">Numeric / Range</option>
                  </Select>
                </Field>
                <Field label="Difficulty">
                  <Select
                    value={f.difficulty}
                    onChange={(e) => set('difficulty', e.target.value as Difficulty)}
                  >
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Ref ID" hint="Unique external or author code">
                  <Input
                    value={f.refId}
                    onChange={(e) => set('refId', e.target.value)}
                    placeholder="SSC-QA-0001"
                  />
                </Field>
                <Field label="Class Level" hint="Optional grade (1–12)">
                  <Select
                    value={f.classLevel}
                    onChange={(e) => set('classLevel', e.target.value)}
                  >
                    <option value="">—</option>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((c) => (
                      <option key={c} value={c}>
                        Class {c}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-700/80">
                <Field label="Exam">
                  <Select
                    value={f.examId}
                    onChange={(e) => set('examId', e.target.value)}
                  >
                    <option value="">All / None</option>
                    {(taxTree?.exams ?? []).map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nameEn}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Subject *" error={errors.subjectId}>
                  <Select
                    value={f.subjectId}
                    onChange={(e) =>
                      setF((p) => ({
                        ...p,
                        subjectId: e.target.value,
                        chapterId: '',
                        topicId: '',
                        subtopicId: '',
                      }))
                    }
                  >
                    <option value="">Select subject…</option>
                    {primaryChoices.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nameEn}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Chapter">
                  <Select
                    value={f.chapterId}
                    disabled={!primaryChoices.chapters.length}
                    onChange={(e) => {
                      const nextChap = e.target.value;
                      setF((p) => {
                        const topicValid =
                          !p.topicId ||
                          !nextChap ||
                          primaryChoices.chapters
                            .find((c) => c.id === nextChap)
                            ?.topics.some((t) => t.id === p.topicId);
                        return {
                          ...p,
                          chapterId: nextChap,
                          topicId: topicValid ? p.topicId : '',
                          subtopicId: topicValid ? p.subtopicId : '',
                        };
                      });
                    }}
                  >
                    <option value="">—</option>
                    {primaryChoices.chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameEn}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Topic">
                  <Select
                    value={f.topicId}
                    disabled={!primaryChoices.topics.length}
                    onChange={(e) => {
                      const nextTopicId = e.target.value;
                      const pickedTopic = primaryChoices.topics.find((t) => t.id === nextTopicId);
                      setF((p) => ({
                        ...p,
                        topicId: nextTopicId,
                        chapterId: p.chapterId || pickedTopic?.chapterId || '',
                        subtopicId: '',
                      }));
                    }}
                  >
                    <option value="">—</option>
                    {primaryChoices.topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nameEn}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Subtopic">
                  <Select
                    value={f.subtopicId}
                    disabled={!primaryChoices.subtopics.length}
                    onChange={(e) => set('subtopicId', e.target.value)}
                  >
                    <option value="">—</option>
                    {primaryChoices.subtopics.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.nameEn}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              {/* Secondary Syllabus Mappings (classifications[]) */}
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                      Additional Syllabus Mappings ({f.classifications.length})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Map this question across multiple exams or overlapping syllabus paths.
                    </p>
                  </div>
                  {!readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-12"
                      onClick={addSecondaryClassification}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add Mapping
                    </Button>
                  )}
                </div>

                {f.classifications.length > 0 && (
                  <ul className="space-y-2.5">
                    {f.classifications.map((cls, idx) => {
                      const choices = getTaxonomyChoices(
                        taxTree,
                        cls.examId,
                        cls.subjectId,
                        cls.chapterId,
                        cls.topicId,
                      );
                      const updateCls = (patch: Partial<FormClassification>) => {
                        setClassificationsTouched(true);
                        set(
                          'classifications',
                          f.classifications.map((item, k) =>
                            k === idx ? { ...item, ...patch } : item,
                          ),
                        );
                      };

                      return (
                        <li
                          key={cls.localKey}
                          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-700 dark:bg-slate-900/30"
                        >
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <Field label={`Mapping #${idx + 1} Exam`}>
                              <Select
                                value={cls.examId}
                                onChange={(e) => updateCls({ examId: e.target.value })}
                              >
                                <option value="">Any / None</option>
                                {(taxTree?.exams ?? []).map((e) => (
                                  <option key={e.id} value={e.id}>
                                    {e.nameEn}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label="Subject *">
                              <Select
                                value={cls.subjectId}
                                onChange={(e) =>
                                  updateCls({
                                    subjectId: e.target.value,
                                    chapterId: '',
                                    topicId: '',
                                    subtopicId: '',
                                  })
                                }
                              >
                                <option value="">Select…</option>
                                {choices.subjects.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.nameEn}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label="Chapter">
                              <Select
                                value={cls.chapterId}
                                disabled={!choices.chapters.length}
                                onChange={(e) =>
                                  updateCls({
                                    chapterId: e.target.value,
                                    topicId: '',
                                    subtopicId: '',
                                  })
                                }
                              >
                                <option value="">—</option>
                                {choices.chapters.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.nameEn}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label="Topic">
                              <Select
                                value={cls.topicId}
                                disabled={!choices.topics.length}
                                onChange={(e) => {
                                  const nextTopicId = e.target.value;
                                  const pickedTopic = choices.topics.find((t) => t.id === nextTopicId);
                                  updateCls({
                                    topicId: nextTopicId,
                                    chapterId: cls.chapterId || pickedTopic?.chapterId || '',
                                    subtopicId: '',
                                  });
                                }}
                              >
                                <option value="">—</option>
                                {choices.topics.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.nameEn}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label="Subtopic">
                              <Select
                                value={cls.subtopicId}
                                disabled={!choices.subtopics.length}
                                onChange={(e) => updateCls({ subtopicId: e.target.value })}
                              >
                                <option value="">—</option>
                                {choices.subtopics.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.nameEn}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                          </div>

                          <div className="flex flex-wrap items-end justify-between gap-3">
                            <div className="flex flex-wrap items-end gap-3">
                              <Field label="Status" className="w-36">
                                <Select
                                  value={cls.status}
                                  onChange={(e) =>
                                    updateCls({ status: e.target.value as ClassificationStatus })
                                  }
                                >
                                  {CLASSIFICATION_STATUSES.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </Select>
                              </Field>
                              <Field label="Evidence / Note" className="min-w-[200px] flex-1">
                                <Input
                                  value={cls.evidence}
                                  placeholder="Optional rationale or syllabus code"
                                  onChange={(e) => updateCls({ evidence: e.target.value })}
                                />
                              </Field>
                              <Toggle
                                checked={cls.isPrimary}
                                label="Primary"
                                disabled={readOnly}
                                onChange={(checked) => {
                                  setClassificationsTouched(true);
                                  set(
                                    'classifications',
                                    f.classifications.map((item, k) =>
                                      k === idx
                                        ? { ...item, isPrimary: checked }
                                        : checked
                                          ? { ...item, isPrimary: false }
                                          : item,
                                    ),
                                  );
                                }}
                              />
                            </div>
                            {!readOnly && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="min-h-12 text-rose-700 dark:text-rose-300"
                                aria-label={`Remove syllabus mapping ${idx + 1}`}
                                onClick={() => {
                                  setClassificationsTouched(true);
                                  set(
                                    'classifications',
                                    f.classifications.filter((_, k) => k !== idx),
                                  );
                                }}
                              >
                                <Trash2 size={15} aria-hidden="true" />
                                Remove
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Comprehension Passage Linker */}
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                      Comprehension Passage (Optional)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Link an existing reading passage or create a new one inline.
                    </p>
                  </div>
                  {!readOnly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-12"
                      onClick={() => setPassageDialogOpen(true)}
                    >
                      <Plus size={14} aria-hidden="true" />
                      New Passage
                    </Button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Filter passages">
                    <Input
                      value={passageSearch}
                      onChange={(e) => setPassageSearch(e.target.value)}
                      placeholder="Search passage title, refId, or text…"
                    />
                  </Field>
                  <Field label="Linked passage">
                    <Select
                      value={f.passageId}
                      onChange={(e) => set('passageId', e.target.value)}
                    >
                      <option value="">None (standalone question)</option>
                      {availablePassages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.refId ? `[${p.refId}] ` : ''}
                          {p.titleEn || p.bodyEn.slice(0, 60)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>

                {selectedPassage && (
                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs dark:border-slate-700 dark:bg-slate-900/35">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {selectedPassage.titleEn || 'Linked Passage'}
                        {selectedPassage.refId ? ` (${selectedPassage.refId})` : ''}
                      </span>
                      {!readOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-12"
                          onClick={() => set('passageId', '')}
                        >
                          Unlink
                        </Button>
                      )}
                    </div>
                    <QuestionContentRenderer
                      blocks={selectedPassage.contentBlocks}
                      fallbackText={selectedPassage.bodyEn}
                      compact
                    />
                  </div>
                )}
              </div>
            </LedgerSection>

            {/* 2. Prompt & Rich Content Blocks */}
            <LedgerSection
              title="Prompt & Rich Content Blocks"
              subtitle="Use $...$ / $$...$$ for LaTeX math, or build structured text, math, table, image, code, and callout blocks."
              actions={
                canWrite && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="min-h-12"
                    disabled={!f.textEn.trim() || enhanceMut.isPending || readOnly}
                    onClick={() => enhanceMut.mutate()}
                  >
                    {enhanceMut.isPending ? (
                      <>
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                        Generating…
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} className="text-amber-500" aria-hidden="true" />
                        Enhance with AI
                      </>
                    )}
                  </Button>
                )
              }
            >
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Question Stem (English) *" error={errors.textEn}>
                  <Textarea
                    rows={5}
                    value={f.textEn}
                    onChange={(e) => set('textEn', e.target.value)}
                    placeholder="Enter question text in English (supports LaTeX $x^2$ and HTML tables)…"
                  />
                </Field>
                <Field label="Question Stem (हिन्दी / Hindi)">
                  <Textarea
                    rows={5}
                    className="hindi"
                    value={f.textHi}
                    onChange={(e) => set('textHi', e.target.value)}
                    placeholder="हिन्दी में प्रश्न लिखें…"
                  />
                </Field>
              </div>

              {enhanceMut.error ? (
                <div className="mt-3">
                  <ErrorBox error={enhanceMut.error} />
                </div>
              ) : null}

              {/* Legacy single image field preserved cleanly for backwards compatibility */}
              {(f.imageUrl || !readOnly) && (
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Primary stem image (optional):
                  </span>
                  {f.imageUrl ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <img
                        src={resolveMediaUrl(f.imageUrl)}
                        alt="Question stem figure"
                        className="h-16 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
                      />
                      <div className="text-xs text-slate-600 tabular-nums dark:text-slate-300">
                        <p className="max-w-xs truncate font-mono">{f.imageUrl}</p>
                        {assetMetaMap[f.imageUrl] && (
                          <p>
                            {assetMetaMap[f.imageUrl].width && assetMetaMap[f.imageUrl].height
                              ? `${assetMetaMap[f.imageUrl].width}×${assetMetaMap[f.imageUrl].height}px · `
                              : ''}
                            SHA-256 {assetMetaMap[f.imageUrl].sha256.slice(0, 12)}…
                          </p>
                        )}
                      </div>
                      {!readOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-12"
                          onClick={() => set('imageUrl', '')}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  ) : !readOnly ? (
                    <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">
                      <ImagePlus size={14} aria-hidden="true" />
                      {uploadingField === 'imageUrl' ? 'Uploading…' : 'Upload stem image'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={uploadingField !== null}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void uploadLegacyImage('imageUrl', file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  ) : null}
                </div>
              )}

              <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                <SegmentedTabBar
                  label="Stem content blocks language"
                  value={stemLangTab}
                  onChange={setStemLangTab}
                  className="mb-3"
                  tabs={[
                    { id: 'EN', label: `English Blocks (${f.contentBlocks.length})` },
                    { id: 'HI', label: `Hindi Blocks (${f.hiContentBlocks.length})` },
                  ]}
                />

                {stemLangTab === 'EN' ? (
                  <ContentBlocksBuilder
                    label="English Structured Content Blocks"
                    blocks={f.contentBlocks}
                    onChange={(next) => set('contentBlocks', next)}
                    disabled={readOnly}
                    assetMetaMap={assetMetaMap}
                    onAssetMeta={recordAssetMeta}
                    existingAssets={q?.assets}
                    onSyncFromText={() =>
                      set(
                        'contentBlocks',
                        parseLegacyRichText(
                          f.textEn,
                          f.imageUrl ? [{ url: f.imageUrl, alt: 'Question diagram' }] : undefined,
                        ),
                      )
                    }
                  />
                ) : (
                  <ContentBlocksBuilder
                    label="Hindi Structured Content Blocks"
                    blocks={f.hiContentBlocks}
                    onChange={(next) => set('hiContentBlocks', next)}
                    disabled={readOnly}
                    hindiFont
                    assetMetaMap={assetMetaMap}
                    onAssetMeta={recordAssetMeta}
                    existingAssets={q?.assets}
                    syncButtonLabel="Sync starter blocks from Hindi text"
                    onSyncFromText={() =>
                      set('hiContentBlocks', parseLegacyRichText(f.textHi))
                    }
                  />
                )}
              </div>

              {uploadError ? (
                <div className="mt-3">
                  <ErrorBox error={uploadError} />
                </div>
              ) : null}
            </LedgerSection>

            {/* 3. Options, Image-Options & Structured AnswerSpec */}
            <LedgerSection
              title={f.type === 'NUMERIC' ? 'Numeric AnswerSpec & Scoring' : 'Options & Answer Key'}
              subtitle={
                f.type === 'NUMERIC'
                  ? 'Configure exact values, tolerance, continuous ranges, multi-value sets, or disjoint intervals.'
                  : 'Select correct label(s), edit bilingual text, or attach option images and option blocks.'
              }
            >
              {f.type === 'NUMERIC' ? (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Numeric AnswerSpec Mode" error={errors.answerSpec}>
                      <Select
                        value={f.numericMode}
                        onChange={(e) => set('numericMode', e.target.value as NumericSpecMode)}
                      >
                        <option value="EXACT">Exact value (+ optional tolerance)</option>
                        <option value="RANGE">Continuous range [min, max]</option>
                        <option value="MULTI">Multiple exact values</option>
                        <option value="DISJOINT">Disjoint intervals</option>
                      </Select>
                    </Field>
                    <Field label="Unit (optional)" hint="e.g. m/s, kg, cm²">
                      <Input
                        value={f.numericUnit}
                        onChange={(e) => set('numericUnit', e.target.value)}
                        placeholder="m/s"
                      />
                    </Field>
                  </div>

                  {f.numericMode === 'EXACT' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Correct Value *" error={errors.correctNumeric}>
                        <Input
                          type="number"
                          step="any"
                          className="tabular-nums"
                          value={f.numericValue}
                          onChange={(e) => set('numericValue', e.target.value)}
                          placeholder="42"
                        />
                      </Field>
                      <Field label="Tolerance (±)" hint="Leave blank or 0 for exact match">
                        <Input
                          type="number"
                          step="any"
                          min={0}
                          className="tabular-nums"
                          value={f.numericTolerance}
                          onChange={(e) => set('numericTolerance', e.target.value)}
                          placeholder="0.01"
                        />
                      </Field>
                    </div>
                  )}

                  {f.numericMode === 'RANGE' && (
                    <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
                      <Field label="Range Min *">
                        <Input
                          type="number"
                          step="any"
                          className="tabular-nums"
                          value={f.numericRangeMin}
                          onChange={(e) => set('numericRangeMin', e.target.value)}
                          placeholder="1.95"
                        />
                      </Field>
                      <Field label="Range Max *">
                        <Input
                          type="number"
                          step="any"
                          className="tabular-nums"
                          value={f.numericRangeMax}
                          onChange={(e) => set('numericRangeMax', e.target.value)}
                          placeholder="2.05"
                        />
                      </Field>
                      <div className="flex items-end">
                        <Toggle
                          checked={f.numericRangeInclusive}
                          label="Inclusive [ ]"
                          disabled={readOnly}
                          onChange={(v) => set('numericRangeInclusive', v)}
                        />
                      </div>
                    </div>
                  )}

                  {f.numericMode === 'MULTI' && (
                    <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                      <Field
                        label="Accepted Numeric Values *"
                        hint="Comma-separated numbers, e.g. -3, 3"
                      >
                        <Input
                          className="tabular-nums"
                          value={f.numericMultiValues}
                          onChange={(e) => set('numericMultiValues', e.target.value)}
                          placeholder="-2, 2"
                        />
                      </Field>
                      <Field label="Tolerance (±)" hint="Optional">
                        <Input
                          type="number"
                          step="any"
                          min={0}
                          className="tabular-nums"
                          value={f.numericTolerance}
                          onChange={(e) => set('numericTolerance', e.target.value)}
                        />
                      </Field>
                    </div>
                  )}

                  {f.numericMode === 'DISJOINT' && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Disjoint Accepted Intervals
                        </span>
                        {!readOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="min-h-12"
                            onClick={() =>
                              set('numericDisjointRanges', [
                                ...f.numericDisjointRanges,
                                { localKey: nextKey('rng'), min: '', max: '', inclusive: true },
                              ])
                            }
                          >
                            <Plus size={14} aria-hidden="true" />
                            Add Interval
                          </Button>
                        )}
                      </div>
                      {f.numericDisjointRanges.map((rng, idx) => (
                        <div
                          key={rng.localKey}
                          className="grid items-end gap-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3 sm:grid-cols-[1fr_1fr_auto_auto] dark:border-slate-700 dark:bg-slate-900/30"
                        >
                          <Field label={`Interval #${idx + 1} Min`}>
                            <Input
                              type="number"
                              step="any"
                              className="tabular-nums"
                              value={rng.min}
                              onChange={(e) =>
                                set(
                                  'numericDisjointRanges',
                                  f.numericDisjointRanges.map((item, k) =>
                                    k === idx ? { ...item, min: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                          </Field>
                          <Field label="Max">
                            <Input
                              type="number"
                              step="any"
                              className="tabular-nums"
                              value={rng.max}
                              onChange={(e) =>
                                set(
                                  'numericDisjointRanges',
                                  f.numericDisjointRanges.map((item, k) =>
                                    k === idx ? { ...item, max: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                          </Field>
                          <Toggle
                            checked={rng.inclusive}
                            label="Inclusive"
                            disabled={readOnly}
                            onChange={(v) =>
                              set(
                                'numericDisjointRanges',
                                f.numericDisjointRanges.map((item, k) =>
                                  k === idx ? { ...item, inclusive: v } : item,
                                ),
                              )
                            }
                          />
                          {!readOnly && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="min-h-12 text-rose-700 dark:text-rose-300"
                              disabled={f.numericDisjointRanges.length <= 1}
                              aria-label={`Remove disjoint interval ${idx + 1}`}
                              onClick={() =>
                                set(
                                  'numericDisjointRanges',
                                  f.numericDisjointRanges.filter((_, k) => k !== idx),
                                )
                              }
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {f.type === 'MCQ_SINGLE'
                      ? 'Click an option letter to mark the single correct answer.'
                      : 'Click option letters to mark every correct answer.'}
                  </p>
                  {f.options.map((opt, idx) => {
                    const isCorrect = f.correctLabels.includes(opt.label);
                    const blocksExpanded = Boolean(expandedOptionBlocks[opt.label]);

                    return (
                      <div
                        key={opt.label}
                        className={cx(
                          'space-y-3 rounded-xl border p-3',
                          isCorrect
                            ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-700/70 dark:bg-emerald-950/20'
                            : 'border-slate-200 bg-slate-50/40 dark:border-slate-700 dark:bg-slate-900/25',
                        )}
                      >
                        <div className="grid items-start gap-3 md:grid-cols-[auto_1fr_1fr_auto]">
                          <button
                            type="button"
                            aria-pressed={isCorrect}
                            onClick={() => toggleCorrect(opt.label)}
                            aria-label={`Mark option ${opt.label} as correct`}
                            className={cx(
                              'flex min-h-12 min-w-12 items-center justify-center rounded-xl font-mono text-sm font-extrabold',
                              isCorrect
                                ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200',
                            )}
                          >
                            {opt.label}
                          </button>
                          <Field label={`Option ${opt.label} (English)`}>
                            <Input
                              value={opt.textEn}
                              placeholder={`Option ${opt.label} English (or attach image)`}
                              onChange={(e) =>
                                set(
                                  'options',
                                  f.options.map((x, k) =>
                                    k === idx ? { ...x, textEn: e.target.value } : x,
                                  ),
                                )
                              }
                            />
                          </Field>
                          <Field label={`Option ${opt.label} (Hindi)`}>
                            <Input
                              className="hindi"
                              value={opt.textHi}
                              placeholder="हिन्दी विकल्प"
                              onChange={(e) =>
                                set(
                                  'options',
                                  f.options.map((x, k) =>
                                    k === idx ? { ...x, textHi: e.target.value } : x,
                                  ),
                                )
                              }
                            />
                          </Field>
                          {!readOnly && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={f.options.length <= 2}
                              aria-label={`Remove option ${opt.label}`}
                              className="mt-5 min-h-12 text-rose-700 dark:text-rose-300"
                              onClick={() => removeOption(idx)}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </Button>
                          )}
                        </div>

                        {/* Option image & option contentBlocks controls */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70">
                          <div className="flex flex-wrap items-center gap-3">
                            {opt.imageUrl ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <img
                                  src={resolveMediaUrl(opt.imageUrl)}
                                  alt={`Option ${opt.label} figure`}
                                  className="h-14 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
                                />
                                {assetMetaMap[opt.imageUrl] && (
                                  <span className="font-mono text-xs tabular-nums text-slate-500">
                                    {assetMetaMap[opt.imageUrl].width ?? '?'}×
                                    {assetMetaMap[opt.imageUrl].height ?? '?'}px
                                  </span>
                                )}
                                {!readOnly && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="min-h-12"
                                    onClick={() => clearOptionImage(idx)}
                                  >
                                    Remove image
                                  </Button>
                                )}
                              </div>
                            ) : !readOnly ? (
                              <label className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
                                <ImagePlus size={14} aria-hidden="true" />
                                {uploadingField === `option-${idx}` ? 'Uploading…' : `Option ${opt.label} Image`}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  disabled={uploadingField !== null}
                                  className="sr-only"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) void uploadOptionImage(idx, file);
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                            ) : null}
                          </div>

                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="min-h-12"
                            aria-expanded={blocksExpanded}
                            onClick={() =>
                              setExpandedOptionBlocks((prev) => ({
                                ...prev,
                                [opt.label]: !prev[opt.label],
                              }))
                            }
                          >
                            {blocksExpanded ? (
                              <ChevronUp size={14} aria-hidden="true" />
                            ) : (
                              <ChevronDown size={14} aria-hidden="true" />
                            )}
                            Option Blocks ({opt.contentBlocks.length})
                          </Button>
                        </div>

                        {blocksExpanded && (
                          <div className="border-t border-slate-200/70 pt-3 dark:border-slate-700/70">
                            <ContentBlocksBuilder
                              label={`Option ${opt.label} Content Blocks`}
                              blocks={opt.contentBlocks}
                              compact
                              disabled={readOnly}
                              assetMetaMap={assetMetaMap}
                              onAssetMeta={recordAssetMeta}
                              existingAssets={q?.assets}
                              onChange={(nextBlocks) =>
                                set(
                                  'options',
                                  f.options.map((x, k) =>
                                    k === idx ? { ...x, contentBlocks: nextBlocks } : x,
                                  ),
                                )
                              }
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {(errors.options || errors.correctLabels) && (
                    <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
                      {errors.options ?? errors.correctLabels}
                    </p>
                  )}

                  {!readOnly && f.options.length < 6 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-12"
                      onClick={addOption}
                    >
                      <Plus size={14} aria-hidden="true" /> Add option ({OPTION_LABELS[f.options.length]})
                    </Button>
                  )}
                </div>
              )}

              {/* Scoring, difficulty calibration & tags */}
              <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-700/80">
                <Field label="Marks">
                  <Input
                    type="number"
                    step="0.25"
                    min={0}
                    max={100}
                    className="tabular-nums"
                    value={f.marks}
                    onChange={(e) => set('marks', e.target.value)}
                  />
                </Field>
                <Field label="Negative Marks">
                  <Input
                    type="number"
                    step="0.25"
                    min={0}
                    max={100}
                    className="tabular-nums"
                    value={f.negativeMarks}
                    onChange={(e) => set('negativeMarks', e.target.value)}
                  />
                </Field>
                <Field label="Expected Time (sec)" error={errors.expectedTimeSec}>
                  <Input
                    type="number"
                    min={1}
                    max={3600}
                    className="tabular-nums"
                    value={f.expectedTimeSec}
                    onChange={(e) => set('expectedTimeSec', e.target.value)}
                    placeholder="60"
                  />
                </Field>
                <Field label="Source Difficulty">
                  <Select
                    value={f.sourceDifficulty}
                    onChange={(e) => set('sourceDifficulty', e.target.value as '' | Difficulty)}
                  >
                    <option value="">—</option>
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Estimated Difficulty">
                  <Select
                    value={f.estimatedDifficulty}
                    onChange={(e) => set('estimatedDifficulty', e.target.value as '' | Difficulty)}
                  >
                    <option value="">—</option>
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <Field label="Tags" hint="Comma separated (max 20)">
                  <CsvInput
                    values={f.tags}
                    disabled={readOnly}
                    ariaLabel="Tags"
                    placeholder="algebra, quadratic, ssc-cgl"
                    onChange={(next) => set('tags', next)}
                  />
                </Field>
                <Field label="Misconception Tags" hint="Comma separated diagnostic tags (max 30)">
                  <CsvInput
                    values={f.misconceptionTags}
                    disabled={readOnly}
                    ariaLabel="Misconception Tags"
                    placeholder="sign-flip-error, forgot-denominator"
                    onChange={(next) => set('misconceptionTags', next)}
                  />
                </Field>
              </div>
            </LedgerSection>

            {/* 4. Rich Solution & Pedagogical Intelligence */}
            <LedgerSection
              title="Solution & Pedagogical Intelligence"
              subtitle="Bilingual explanations, multi-image solutionBlocks, and structured step-by-step / shortcut / hint layers."
            >
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Solution (English)">
                  <Textarea
                    rows={4}
                    value={f.solutionEn}
                    onChange={(e) => set('solutionEn', e.target.value)}
                    placeholder="Detailed explanation in English (supports LaTeX $...$)…"
                  />
                </Field>
                <Field label="Solution (हिन्दी / Hindi)">
                  <Textarea
                    rows={4}
                    className="hindi"
                    value={f.solutionHi}
                    onChange={(e) => set('solutionHi', e.target.value)}
                    placeholder="हिन्दी में हल…"
                  />
                </Field>
              </div>

              {(f.solutionImageUrl || !readOnly) && (
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Primary solution image (optional):
                  </span>
                  {f.solutionImageUrl ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <img
                        src={resolveMediaUrl(f.solutionImageUrl)}
                        alt="Solution diagram"
                        className="h-16 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
                      />
                      <span className="max-w-xs truncate font-mono text-xs text-slate-600 dark:text-slate-300">
                        {f.solutionImageUrl}
                      </span>
                      {!readOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-12"
                          onClick={() => set('solutionImageUrl', '')}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  ) : !readOnly ? (
                    <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">
                      <ImagePlus size={14} aria-hidden="true" />
                      {uploadingField === 'solutionImageUrl' ? 'Uploading…' : 'Upload primary solution image'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={uploadingField !== null}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void uploadLegacyImage('solutionImageUrl', file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  ) : null}
                </div>
              )}

              <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                <SegmentedTabBar
                  label="Solution blocks language"
                  value={solutionLangTab}
                  onChange={setSolutionLangTab}
                  className="mb-3"
                  tabs={[
                    { id: 'EN', label: `English Solution Blocks (${f.solutionBlocks.length})` },
                    { id: 'HI', label: `Hindi Solution Blocks (${f.hiSolutionBlocks.length})` },
                  ]}
                />

                {solutionLangTab === 'EN' ? (
                  <ContentBlocksBuilder
                    label="English Solution Blocks (supports multiple solution images)"
                    blocks={f.solutionBlocks}
                    onChange={(next) => set('solutionBlocks', next)}
                    disabled={readOnly}
                    assetMetaMap={assetMetaMap}
                    onAssetMeta={recordAssetMeta}
                    existingAssets={q?.assets}
                    syncButtonLabel="Sync starter blocks from solution"
                    onSyncFromText={() =>
                      set(
                        'solutionBlocks',
                        parseLegacyRichText(
                          f.solutionEn,
                          f.solutionImageUrl
                            ? [{ url: f.solutionImageUrl, alt: 'Solution diagram' }]
                            : undefined,
                        ),
                      )
                    }
                  />
                ) : (
                  <ContentBlocksBuilder
                    label="Hindi Solution Blocks"
                    blocks={f.hiSolutionBlocks}
                    onChange={(next) => set('hiSolutionBlocks', next)}
                    disabled={readOnly}
                    hindiFont
                    assetMetaMap={assetMetaMap}
                    onAssetMeta={recordAssetMeta}
                    existingAssets={q?.assets}
                    syncButtonLabel="Sync starter blocks from Hindi solution"
                    onSyncFromText={() =>
                      set('hiSolutionBlocks', parseLegacyRichText(f.solutionHi))
                    }
                  />
                )}
              </div>

              {/* Collapsible / Tabbed Structured solutionDetails */}
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                      Structured Pedagogical Breakdown (`solutionDetails`)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Step-by-step derivation, shortcut method, formulas, option distractors, common mistakes, and progressive hints.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="min-h-12"
                    aria-expanded={solutionDetailsOpen}
                    onClick={() => setSolutionDetailsOpen((v) => !v)}
                  >
                    {solutionDetailsOpen ? (
                      <>
                        <ChevronUp size={14} aria-hidden="true" />
                        Hide Breakdown
                      </>
                    ) : (
                      <>
                        <ChevronDown size={14} aria-hidden="true" />
                        Edit Breakdown
                      </>
                    )}
                  </Button>
                </div>

                {solutionDetailsOpen && (
                  <div className="mt-4 space-y-4">
                    <SegmentedTabBar
                      label="Solution details sections"
                      value={solutionDetailsTab}
                      onChange={setSolutionDetailsTab}
                      tabs={[
                        { id: 'steps', label: `Steps (${f.solutionDetails.stepByStep.length})` },
                        { id: 'shortcut', label: 'Shortcut' },
                        { id: 'concept', label: 'Concept & Formula' },
                        { id: 'whyWrong', label: 'Why Others Incorrect' },
                        { id: 'mistakes', label: `Mistakes (${f.solutionDetails.commonMistakes.length})` },
                        { id: 'hints', label: `Hints (${f.solutionDetails.hints.length})` },
                      ]}
                    />

                    {solutionDetailsTab === 'steps' && (
                      <div className="space-y-3">
                        {f.solutionDetails.stepByStep.map((step, idx) => (
                          <div
                            key={step.localKey}
                            className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-700 dark:bg-slate-900/30"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                                Step {idx + 1}
                              </span>
                              {!readOnly && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="min-h-12 text-rose-700 dark:text-rose-300"
                                  aria-label={`Remove step ${idx + 1}`}
                                  onClick={() =>
                                    set('solutionDetails', {
                                      ...f.solutionDetails,
                                      stepByStep: f.solutionDetails.stepByStep.filter(
                                        (_, k) => k !== idx,
                                      ),
                                    })
                                  }
                                >
                                  <Trash2 size={15} aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                            <Field label={`Step ${idx + 1} title (optional)`}>
                              <Input
                                value={step.title}
                                placeholder="Apply conservation of momentum"
                                onChange={(e) =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    stepByStep: f.solutionDetails.stepByStep.map((s, k) =>
                                      k === idx ? { ...s, title: e.target.value } : s,
                                    ),
                                  })
                                }
                              />
                            </Field>
                            <Field label={`Step ${idx + 1} content`}>
                              <Textarea
                                rows={2}
                                value={step.content}
                                placeholder="Step derivation with LaTeX $...$"
                                onChange={(e) =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    stepByStep: f.solutionDetails.stepByStep.map((s, k) =>
                                      k === idx ? { ...s, content: e.target.value } : s,
                                    ),
                                  })
                                }
                              />
                            </Field>
                          </div>
                        ))}
                        {!readOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="min-h-12"
                            onClick={() =>
                              set('solutionDetails', {
                                ...f.solutionDetails,
                                stepByStep: [
                                  ...f.solutionDetails.stepByStep,
                                  { localKey: nextKey('step'), title: '', content: '' },
                                ],
                              })
                            }
                          >
                            <Plus size={14} aria-hidden="true" />
                            Add Step
                          </Button>
                        )}
                      </div>
                    )}

                    {solutionDetailsTab === 'shortcut' && (
                      <div className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
                          <Field label="Shortcut Title (optional)">
                            <Input
                              value={f.solutionDetails.shortcutTitle}
                              placeholder="Dimensional analysis / Ratio trick"
                              onChange={(e) =>
                                set('solutionDetails', {
                                  ...f.solutionDetails,
                                  shortcutTitle: e.target.value,
                                })
                              }
                            />
                          </Field>
                          <Field label="Time Saved (sec)">
                            <Input
                              type="number"
                              min={0}
                              max={3600}
                              className="tabular-nums"
                              value={f.solutionDetails.shortcutTimeSavedSec}
                              placeholder="35"
                              onChange={(e) =>
                                set('solutionDetails', {
                                  ...f.solutionDetails,
                                  shortcutTimeSavedSec: e.target.value,
                                })
                              }
                            />
                          </Field>
                        </div>
                        <Field label="Shortcut Method Explanation">
                          <Textarea
                            rows={3}
                            value={f.solutionDetails.shortcutContent}
                            placeholder="Fast exam trick or elimination rule…"
                            onChange={(e) =>
                              set('solutionDetails', {
                                ...f.solutionDetails,
                                shortcutContent: e.target.value,
                              })
                            }
                          />
                        </Field>
                      </div>
                    )}

                    {solutionDetailsTab === 'concept' && (
                      <div className="space-y-3">
                        <Field label="Core Concept Summary">
                          <Textarea
                            rows={3}
                            value={f.solutionDetails.conceptSummary}
                            placeholder="Underlying principle tested by this problem…"
                            onChange={(e) =>
                              set('solutionDetails', {
                                ...f.solutionDetails,
                                conceptSummary: e.target.value,
                              })
                            }
                          />
                        </Field>
                        <Field label="Chapter / Topic Note (optional)">
                          <Input
                            value={f.solutionDetails.conceptChapterTopicNote}
                            placeholder="NCERT Class 11 Ch. 4 — Laws of Motion"
                            onChange={(e) =>
                              set('solutionDetails', {
                                ...f.solutionDetails,
                                conceptChapterTopicNote: e.target.value,
                              })
                            }
                          />
                        </Field>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                              Key Formulas ({f.solutionDetails.conceptKeyFormulas.length})
                            </span>
                            {!readOnly && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="min-h-12"
                                onClick={() =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    conceptKeyFormulas: [
                                      ...f.solutionDetails.conceptKeyFormulas,
                                      '',
                                    ],
                                  })
                                }
                              >
                                <Plus size={14} aria-hidden="true" />
                                Add Formula
                              </Button>
                            )}
                          </div>
                          {f.solutionDetails.conceptKeyFormulas.map((formula, idx) => (
                            <div key={`fm-${idx}`} className="flex items-center gap-2">
                              <Input
                                aria-label={`Key formula ${idx + 1}`}
                                value={formula}
                                placeholder="$F = ma$"
                                onChange={(e) =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    conceptKeyFormulas: f.solutionDetails.conceptKeyFormulas.map(
                                      (item, k) => (k === idx ? e.target.value : item),
                                    ),
                                  })
                                }
                              />
                              {!readOnly && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="min-h-12 text-rose-700 dark:text-rose-300"
                                  aria-label={`Remove formula ${idx + 1}`}
                                  onClick={() =>
                                    set('solutionDetails', {
                                      ...f.solutionDetails,
                                      conceptKeyFormulas:
                                        f.solutionDetails.conceptKeyFormulas.filter(
                                          (_, k) => k !== idx,
                                        ),
                                    })
                                  }
                                >
                                  <Trash2 size={15} aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {solutionDetailsTab === 'whyWrong' && (
                      <div className="space-y-3">
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Explain why distractor options (A–F) are incorrect.
                        </p>
                        <div className="grid gap-3 md:grid-cols-2">
                          {OPTION_LABELS.slice(
                            0,
                            Math.max(4, f.options.length),
                          ).map((label) => (
                            <Field key={label} label={`Why Option ${label} is incorrect`}>
                              <Textarea
                                rows={2}
                                value={f.solutionDetails.whyOthersIncorrect[label] ?? ''}
                                placeholder={
                                  f.correctLabels.includes(label)
                                    ? 'Marked as correct option'
                                    : `Distractor trap for option ${label}`
                                }
                                onChange={(e) =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    whyOthersIncorrect: {
                                      ...f.solutionDetails.whyOthersIncorrect,
                                      [label]: e.target.value,
                                    },
                                  })
                                }
                              />
                            </Field>
                          ))}
                        </div>
                      </div>
                    )}

                    {solutionDetailsTab === 'mistakes' && (
                      <div className="space-y-2.5">
                        {f.solutionDetails.commonMistakes.map((mistake, idx) => (
                          <div key={`cm-${idx}`} className="flex items-center gap-2">
                            <Input
                              aria-label={`Common mistake ${idx + 1}`}
                              value={mistake}
                              placeholder="Forgetting to convert cm to meters before squaring"
                              onChange={(e) =>
                                set('solutionDetails', {
                                  ...f.solutionDetails,
                                  commonMistakes: f.solutionDetails.commonMistakes.map((m, k) =>
                                    k === idx ? e.target.value : m,
                                  ),
                                })
                              }
                            />
                            {!readOnly && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="min-h-12 text-rose-700 dark:text-rose-300"
                                aria-label={`Remove common mistake ${idx + 1}`}
                                onClick={() =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    commonMistakes: f.solutionDetails.commonMistakes.filter(
                                      (_, k) => k !== idx,
                                    ),
                                  })
                                }
                              >
                                <Trash2 size={15} aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                        ))}
                        {!readOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="min-h-12"
                            onClick={() =>
                              set('solutionDetails', {
                                ...f.solutionDetails,
                                commonMistakes: [...f.solutionDetails.commonMistakes, ''],
                              })
                            }
                          >
                            <Plus size={14} aria-hidden="true" />
                            Add Common Mistake
                          </Button>
                        )}
                      </div>
                    )}

                    {solutionDetailsTab === 'hints' && (
                      <div className="space-y-2.5">
                        {f.solutionDetails.hints.map((hint, idx) => (
                          <div
                            key={hint.localKey}
                            className="grid items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3 sm:grid-cols-[120px_1fr_auto] dark:border-slate-700 dark:bg-slate-900/30"
                          >
                            <Field label="Level">
                              <Select
                                value={hint.level}
                                onChange={(e) =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    hints: f.solutionDetails.hints.map((h, k) =>
                                      k === idx
                                        ? { ...h, level: Number(e.target.value) as 1 | 2 | 3 }
                                        : h,
                                    ),
                                  })
                                }
                              >
                                <option value={1}>L1 Nudge</option>
                                <option value={2}>L2 Method</option>
                                <option value={3}>L3 Near-Answer</option>
                              </Select>
                            </Field>
                            <Field label={`Hint #${idx + 1}`}>
                              <Textarea
                                rows={2}
                                value={hint.text}
                                placeholder="Progressive student hint…"
                                onChange={(e) =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    hints: f.solutionDetails.hints.map((h, k) =>
                                      k === idx ? { ...h, text: e.target.value } : h,
                                    ),
                                  })
                                }
                              />
                            </Field>
                            {!readOnly && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="mt-5 min-h-12 text-rose-700 dark:text-rose-300"
                                aria-label={`Remove hint ${idx + 1}`}
                                onClick={() =>
                                  set('solutionDetails', {
                                    ...f.solutionDetails,
                                    hints: f.solutionDetails.hints.filter((_, k) => k !== idx),
                                  })
                                }
                              >
                                <Trash2 size={15} aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                        ))}
                        {!readOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="min-h-12"
                            onClick={() =>
                              set('solutionDetails', {
                                ...f.solutionDetails,
                                hints: [
                                  ...f.solutionDetails.hints,
                                  {
                                    localKey: nextKey('hint'),
                                    level: Math.min(3, f.solutionDetails.hints.length + 1) as 1 | 2 | 3,
                                    text: '',
                                  },
                                ],
                              })
                            }
                          >
                            <Plus size={14} aria-hidden="true" />
                            Add Progressive Hint
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </LedgerSection>

            {/* 5. Provenance, Licence & Telemetry */}
            <LedgerSection
              title="Provenance, Licence & Empirical Telemetry"
              subtitle="Copyright clearance, source metadata, and read-only audit records."
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Source">
                  <Input
                    value={f.source}
                    onChange={(e) => set('source', e.target.value)}
                    placeholder="In-house, PYQ 2024…"
                  />
                </Field>
                <Field label="Licence / Copyright">
                  <Input
                    value={f.licence}
                    onChange={(e) => set('licence', e.target.value)}
                    placeholder="CC-BY-4.0 / Proprietary"
                  />
                </Field>
                <Field label="Licence Status">
                  <Select
                    value={f.licenceStatus}
                    onChange={(e) => set('licenceStatus', e.target.value as LicenceStatus)}
                  >
                    {LICENCE_STATUSES.map((ls) => (
                      <option key={ls} value={ls}>
                        {ls}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="flex items-end">
                  <Toggle
                    checked={f.contentVerified}
                    label="Content Verified"
                    disabled={readOnly}
                    onChange={(v) => set('contentVerified', v)}
                  />
                </div>
              </div>

              {q && (
                <div className="mt-5 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-700/80">
                  {/* Publication Gate & Empirical Telemetry */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900/35">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Publication Gate:
                      </span>
                      <span className={q.status === 'APPROVED' ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}>
                        {q.status === 'APPROVED' ? '✓' : '○'} Status APPROVED
                      </span>
                      <span className={q.contentVerified ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'}>
                        {q.contentVerified ? '✓' : '○'} Content Verified
                      </span>
                      <span
                        className={
                          q.licenceStatus === 'CLEARED' || q.licenceStatus === 'OWNED'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {q.licenceStatus === 'CLEARED' || q.licenceStatus === 'OWNED' ? '✓' : '○'} Licence CLEARED/OWNED
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-slate-700 dark:text-slate-200">
                      <span>Empirical: {q.empiricalDifficulty ?? '—'}</span>
                      <span>Attempts: {q.attemptCount}</span>
                      <span>
                        Accuracy:{' '}
                        {q.empiricalAccuracy != null
                          ? `${Math.round(q.empiricalAccuracy * 10) / 10}%`
                          : '—'}
                      </span>
                      <span>
                        Avg Time: {q.avgTimeSec != null ? `${Math.round(q.avgTimeSec * 10) / 10}s` : '—'}
                      </span>
                    </div>
                  </div>

                  {/* Read-only Provenance Sources, Assets & Translations */}
                  <div className="grid gap-4 lg:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                      <h3 className="mb-2 font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        Provenance Sources ({q.sources.length})
                      </h3>
                      {q.sources.length === 0 ? (
                        <p className="text-slate-500 dark:text-slate-400">No source provenance records.</p>
                      ) : (
                        <ul className="divide-y divide-slate-100 dark:divide-slate-700/70">
                          {q.sources.map((src) => {
                            const safeUrl = isSafeExternalUrl(src.sourceUrl);
                            return (
                              <li key={src.id} className="space-y-0.5 py-2 first:pt-0 last:pb-0">
                                <p className="font-semibold text-slate-800 dark:text-slate-100">
                                  {src.examSlug}
                                  {src.examYear ? ` · ${src.examYear}` : ''}
                                  {src.shiftLabel ? ` · ${src.shiftLabel}` : ''}
                                </p>
                                {src.paperName && <p className="text-slate-600 dark:text-slate-300">{src.paperName}</p>}
                                <p className="font-mono text-xs text-slate-500">{src.sourceQuestionId}</p>
                                <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                                  {src.datasetName && <span>Dataset: {src.datasetName}</span>}
                                  {src.licenceName && <span>Licence: {src.licenceName}</span>}
                                  {src.originalAnswerRaw && <span>Raw key: {src.originalAnswerRaw}</span>}
                                  {safeUrl && (
                                    <a
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="font-semibold text-amber-700 hover:underline dark:text-amber-300"
                                    >
                                      Source URL
                                    </a>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                      <h3 className="mb-2 font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        Verified Assets ({q.assets.length})
                      </h3>
                      {q.assets.length === 0 ? (
                        <p className="text-slate-500 dark:text-slate-400">No persisted asset rows.</p>
                      ) : (
                        <ul className="divide-y divide-slate-100 dark:divide-slate-700/70">
                          {q.assets.map((asset) => (
                            <li key={asset.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                              <div className="flex min-w-0 items-center gap-2">
                                <img
                                  src={resolveMediaUrl(asset.url)}
                                  alt={asset.altText ?? `${asset.kind} asset`}
                                  className="h-9 w-9 shrink-0 rounded border border-slate-200 bg-white object-contain dark:border-slate-700"
                                />
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                                    {asset.kind} · {asset.mimeType}
                                  </p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {asset.width && asset.height ? `${asset.width}×${asset.height} · ` : ''}
                                    {formatBytes(asset.byteSize)}
                                  </p>
                                </div>
                              </div>
                              <Badge
                                tone={
                                  asset.status === 'VERIFIED'
                                    ? 'green'
                                    : asset.status === 'FAILED'
                                      ? 'red'
                                      : 'amber'
                                }
                              >
                                {asset.status}
                              </Badge>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
                      <h3 className="mb-2 font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        Translations ({q.translations.length})
                      </h3>
                      {q.translations.length === 0 ? (
                        <p className="text-slate-500 dark:text-slate-400">No tracked translation rows.</p>
                      ) : (
                        <ul className="space-y-2">
                          {q.translations.map((tr) => (
                            <li
                              key={tr.id}
                              className="space-y-1 rounded-lg border border-slate-100 bg-slate-50/70 p-2 dark:border-slate-700 dark:bg-slate-800/40"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge tone="blue">{tr.language}</Badge>
                                <Badge tone={TRANSLATION_TONES[tr.status] ?? statusTone(tr.status)}>
                                  {tr.status.replace('_', ' ')}
                                </Badge>
                                {(tr.provider || tr.model) && (
                                  <span className="text-xs text-slate-500">
                                    {[tr.provider, tr.model].filter(Boolean).join(' / ')}
                                  </span>
                                )}
                              </div>
                              {tr.reviewNote && (
                                <p className="text-xs text-slate-600 dark:text-slate-300">{tr.reviewNote}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </LedgerSection>
          </fieldset>

          {/* Validation & Save / Delete Bar */}
          {formIssues.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200"
            >
              <p className="font-semibold">Fix these fields before saving:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {formIssues.map((iss, idx) => (
                  <li key={`${idx}-${iss}`}>{iss}</li>
                ))}
              </ul>
            </div>
          )}

          <ErrorBox error={saveMut.error ?? removeMut.error} />

          {!readOnly && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={submit}
                  disabled={saveMut.isPending || removeMut.isPending}
                >
                  {saveMut.isPending ? 'Saving…' : isNew ? 'Create Draft' : 'Save Changes'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saveMut.isPending}
                  onClick={() => navigate('/questions')}
                >
                  Cancel
                </Button>
              </div>
              {!isNew && q && ['DRAFT', 'REJECTED'].includes(q.status) && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={removeMut.isPending}
                  className="min-h-12 text-rose-700 dark:text-rose-300"
                  onClick={() => setDeleteDialogOpen(true)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Delete Question
                </Button>
              )}
            </div>
          )}

          {/* Review Gate (kept outside readOnly fieldset so Reopen works on RETIRED questions) */}
          {!isNew && q && (canWrite || canReview) && (
            <LedgerSection
              title="Review Gate & Workflow"
              subtitle="Authors cannot approve their own questions (super admins excepted)."
            >
              <div className="space-y-4">
                <ErrorBox error={reviewMut.error ?? verifyContentMut.error} />
                <Field label="Review / Verification Note (optional for Approve/Verify; min 3 chars for Reject)">
                  <Input
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Add audit note for review transition…"
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  {canWrite && ['DRAFT', 'REJECTED'].includes(q.status) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-12"
                      disabled={reviewBusy}
                      onClick={() =>
                        reviewMut.mutate({
                          action: 'SUBMIT',
                          note: reviewNote.trim() || undefined,
                        })
                      }
                    >
                      Submit for Review
                    </Button>
                  )}

                  {canWrite && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-12"
                      disabled={reviewBusy}
                      onClick={() =>
                        verifyContentMut.mutate({
                          nextVerified: !q.contentVerified,
                          note: reviewNote.trim() || undefined,
                        })
                      }
                    >
                      <ShieldCheck size={15} aria-hidden="true" />
                      {q.contentVerified ? 'Mark Unverified' : 'Verify Content'}
                    </Button>
                  )}

                  {canReview && ['IN_REVIEW', 'DRAFT'].includes(q.status) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      className="min-h-12"
                      disabled={reviewBusy}
                      onClick={() =>
                        reviewMut.mutate({
                          action: 'APPROVE',
                          note: reviewNote.trim() || undefined,
                        })
                      }
                    >
                      <CheckCircle2 size={15} aria-hidden="true" />
                      Approve
                    </Button>
                  )}

                  {canReview && q.status === 'IN_REVIEW' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      className="min-h-12"
                      disabled={reviewBusy}
                      onClick={() => {
                        setRejectReason(reviewNote.trim());
                        setRejectDialogOpen(true);
                      }}
                    >
                      Reject
                    </Button>
                  )}

                  {canReview && q.status === 'APPROVED' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-12"
                      disabled={reviewBusy}
                      onClick={() =>
                        reviewMut.mutate({
                          action: 'RETIRE',
                          note: reviewNote.trim() || undefined,
                        })
                      }
                    >
                      Retire
                    </Button>
                  )}

                  {canWrite && ['RETIRED', 'REJECTED'].includes(q.status) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-12"
                      disabled={reviewBusy}
                      onClick={() =>
                        reviewMut.mutate({
                          action: 'REOPEN',
                          note: reviewNote.trim() || undefined,
                        })
                      }
                    >
                      Reopen as Draft
                    </Button>
                  )}
                </div>
              </div>
            </LedgerSection>
          )}

          {/* Related Questions Manager */}
          {!isNew && q && (
            <RelatedQuestionsPanel
              question={q}
              canWrite={canWrite}
              onMutated={() => invalidateQuestionQueries(q.id)}
            />
          )}

          {/* Version History */}
          {!isNew && q && (
            <LedgerSection
              title={
                <span className="inline-flex items-center gap-2">
                  <History size={16} aria-hidden="true" />
                  Version History
                </span>
              }
              subtitle="Click any archived revision to inspect its immutable snapshot."
            >
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs tabular-nums dark:divide-slate-700/80 dark:border-slate-700">
                <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    v{q.version} (Current)
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">{fmtDate(q.updatedAt)}</span>
                </li>
                {q.versions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                        v{v.version}
                      </span>
                      {v.changeKind && <Badge tone="gray">{v.changeKind}</Badge>}
                      {v.reason && <span className="text-slate-600 dark:text-slate-300">{v.reason}</span>}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-500 dark:text-slate-400">{fmtDate(v.createdAt)}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="min-h-12"
                        onClick={() => setInspectVersion(v.version)}
                      >
                        <Eye size={14} aria-hidden="true" />
                        Inspect
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </LedgerSection>
          )}
        </div>

        {/* Sticky Live Preview Pane */}
        <aside
          aria-label="Live student question preview"
          className="min-w-0 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto"
        >
          <LedgerSection
            title="Live Student Preview"
            subtitle="Updates immediately as you type or upload media."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedTabBar
                  label="Preview language"
                  value={previewLang}
                  onChange={setPreviewLang}
                  tabs={[
                    { id: 'en', label: 'EN' },
                    { id: 'hi', label: 'HI' },
                    { id: 'both', label: 'Both' },
                  ]}
                />
                <Toggle
                  checked={previewShowSolution}
                  label="Show Solution"
                  onChange={setPreviewShowSolution}
                />
              </div>
            }
          >
            {f.textEn.trim() || f.contentBlocks.length > 0 ? (
              <QuestionFullPreview
                question={livePreviewQuestion}
                lang={previewLang}
                compact
                showSolution={previewShowSolution}
              />
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Start typing an English question stem or add structured content blocks to preview live KaTeX math, tables, options, and solutions.
              </p>
            )}
          </LedgerSection>
        </aside>
      </div>

      {/* Native <dialog> Modals */}
      <PassageCreateDialog
        open={passageDialogOpen}
        defaultSubjectId={f.subjectId}
        tree={taxTree}
        onClose={() => setPassageDialogOpen(false)}
        onCreated={(passage) => {
          setCreatedPassage(passage);
          set('passageId', passage.id);
          setPassageDialogOpen(false);
          void qc.invalidateQueries({ queryKey: ['passages'] });
        }}
      />

      <AiEnhanceConfirmDialog
        open={Boolean(aiProposal)}
        proposal={aiProposal}
        current={f}
        onClose={() => setAiProposal(null)}
        onApply={(pick) => {
          if (!aiProposal) return;
          setF((prev) => ({
            ...prev,
            textHi: pick.textHi && aiProposal.textHi ? aiProposal.textHi : prev.textHi,
            options:
              pick.options && aiProposal.options?.length && prev.type !== 'NUMERIC'
                ? aiProposal.options.map((o) => ({
                    label: o.label,
                    textEn: o.textEn ?? '',
                    textHi: o.textHi ?? '',
                    imageUrl: prev.options.find((po) => po.label === o.label)?.imageUrl ?? '',
                    contentBlocks: prev.options.find((po) => po.label === o.label)?.contentBlocks ?? [],
                  }))
                : prev.options,
            correctLabels:
              pick.correctLabels && aiProposal.correctLabels?.length && prev.type !== 'NUMERIC'
                ? prev.type === 'MCQ_SINGLE'
                  ? aiProposal.correctLabels.slice(0, 1)
                  : aiProposal.correctLabels
                : prev.correctLabels,
            solutionEn:
              pick.solutionEn && aiProposal.solutionEn ? aiProposal.solutionEn : prev.solutionEn,
            solutionHi:
              pick.solutionHi && aiProposal.solutionHi ? aiProposal.solutionHi : prev.solutionHi,
            tags: pick.tags && aiProposal.tags?.length ? aiProposal.tags : prev.tags,
            difficulty:
              pick.difficulty && aiProposal.difficulty ? aiProposal.difficulty : prev.difficulty,
          }));
          setAiProposal(null);
        }}
      />

      {!isNew && id && (
        <VersionInspectorDialog
          questionId={id}
          version={inspectVersion}
          onClose={() => setInspectVersion(null)}
        />
      )}

      <NativeModalDialog
        open={rejectDialogOpen}
        onClose={() => setRejectDialogOpen(false)}
        closedBy="closerequest"
        title="Reject Question"
        subtitle="Explain clearly what needs fixing so the author can revise and resubmit."
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={reviewMut.isPending}
              onClick={() => setRejectDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={rejectReason.trim().length < 3 || reviewMut.isPending}
              onClick={() =>
                reviewMut.mutate({ action: 'REJECT', note: rejectReason.trim() })
              }
            >
              {reviewMut.isPending ? 'Rejecting…' : 'Confirm Rejection'}
            </Button>
          </div>
        }
      >
        <Field label="Reason for rejection (min 3 characters)">
          <Input
            autoFocus
            data-dialog-autofocus
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Incorrect unit conversion in step 2"
          />
        </Field>
      </NativeModalDialog>

      <NativeModalDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        closedBy="closerequest"
        title="Delete Question Permanently?"
        subtitle="Only draft or rejected questions can be deleted. This action cannot be undone."
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="danger"
              disabled={removeMut.isPending}
              onClick={() => removeMut.mutate()}
            >
              {removeMut.isPending ? 'Deleting…' : 'Delete Permanently'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              autoFocus
              data-dialog-autofocus
              disabled={removeMut.isPending}
              onClick={() => setDeleteDialogOpen(false)}
            >
              Cancel
            </Button>
          </div>
        }
      >
        <p className="text-sm text-slate-700 dark:text-slate-200">
          Are you sure you want to permanently delete{' '}
          <span className="font-mono font-semibold">{q?.refId || q?.id}</span>?
        </p>
      </NativeModalDialog>
    </>
  );
}
