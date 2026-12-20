import { z } from 'zod';
import type { AnswerSpec, ContentBlock, SolutionDetails } from './content-blocks';
import type { Difficulty, MasteryLevel, MistakeCategory, QuestionType } from './enums';
import type { PaperOption, QuestionPassageDto, SeriesCardDto } from './types-m3';
import type { BannerDto, ExamDto, TournamentCardDto } from './types';
import type { DuelCategorySummaryDto } from './paid-duels';

// ---------- Exam Hubs ----------

export const EXAM_HUB_MODULES = [
  'OVERVIEW',
  'SYLLABUS',
  'PRACTICE',
  'SERIES',
  'PYQ',
  'COMPETE',
  'INSIGHTS',
] as const;
export type ExamHubModuleKey = (typeof EXAM_HUB_MODULES)[number];

export const examHubDateSchema = z.object({
  id: z.string().min(1).max(60).optional(),
  labelEn: z.string().trim().min(1).max(100),
  labelHi: z.string().trim().max(100).optional().nullable(),
  dateIso: z.string().min(4).max(40),
  kind: z.enum(['EXAM', 'REGISTRATION', 'RESULT', 'UPDATE']).default('EXAM'),
});
export type ExamHubDateItem = z.infer<typeof examHubDateSchema>;

export const examHubAnnouncementSchema = z.object({
  id: z.string().min(1).max(60).optional(),
  titleEn: z.string().trim().min(1).max(180),
  titleHi: z.string().trim().max(180).optional().nullable(),
  dateIso: z.string().max(40).optional().nullable(),
});
export type ExamHubAnnouncementItem = z.infer<typeof examHubAnnouncementSchema>;

export const examHubConfigSchema = z.object({
  published: z.boolean().optional(),
  patternSummaryEn: z.string().trim().max(1200).optional().nullable(),
  patternSummaryHi: z.string().trim().max(1200).optional().nullable(),
  totalMarks: z.number().int().min(1).max(2000).optional().nullable(),
  totalQuestions: z.number().int().min(1).max(1000).optional().nullable(),
  durationMinutes: z.number().int().min(5).max(600).optional().nullable(),
  negativeMarkingNoteEn: z.string().trim().max(300).optional().nullable(),
  negativeMarkingNoteHi: z.string().trim().max(300).optional().nullable(),
  eligibilityEn: z.string().trim().max(1000).optional().nullable(),
  eligibilityHi: z.string().trim().max(1000).optional().nullable(),
  officialWebsiteUrl: z.string().trim().max(400).optional().nullable(),
  dates: z.array(examHubDateSchema).max(20).default([]),
  announcements: z.array(examHubAnnouncementSchema).max(20).default([]),
  enabledModules: z.array(z.enum(EXAM_HUB_MODULES)).min(1).default([...EXAM_HUB_MODULES]),
  featuredSeriesIds: z.array(z.string()).max(12).default([]),
  featuredCategoryIds: z.array(z.string()).max(12).default([]),
  promoNoteEn: z.string().trim().max(300).optional().nullable(),
  promoNoteHi: z.string().trim().max(300).optional().nullable(),
});
export type ExamHubConfig = z.infer<typeof examHubConfigSchema>;

export interface ExamHubTopicProgressDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  questionCount: number;
  attemptedCount: number;
  correctCount: number;
  accuracy: number | null;
  masteryLevel: MasteryLevel;
  mistakeCount: number;
  subtopics: Array<{
    id: string;
    slug: string;
    nameEn: string;
    nameHi: string | null;
    questionCount: number;
  }>;
}

export interface ExamHubChapterProgressDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  description: string | null;
  questionCount: number;
  attemptedCount: number;
  correctCount: number;
  accuracy: number | null;
  masteryLevel: MasteryLevel;
  mistakeCount: number;
  topics: ExamHubTopicProgressDto[];
}

export interface ExamHubSubjectProgressDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  questionCount: number;
  attemptedCount: number;
  correctCount: number;
  accuracy: number | null;
  mistakeCount: number;
  completedChapters: number;
  totalChapters: number;
  chapters: ExamHubChapterProgressDto[];
}

export interface ExamHubPyqFacetYear {
  year: number;
  questionCount: number;
  attemptedCount: number;
}

export interface ExamHubPyqFacetPaper {
  paperName: string;
  questionCount: number;
}

export interface ExamHubDto {
  exam: ExamDto & {
    taglineEn: string | null;
    taglineHi: string | null;
    descriptionEn: string | null;
    descriptionHi: string | null;
    imageUrl: string | null;
    heroColor: string | null;
    featured: boolean;
    hubConfig: ExamHubConfig;
  };
  userFollowing: boolean;
  stats: {
    totalQuestions: number;
    pyqCount: number;
    seriesCount: number;
    freeSeriesCount: number;
    attemptedQuestions: number;
    accuracy: number | null;
    unresolvedMistakes: number;
  };
  syllabus: ExamHubSubjectProgressDto[];
  series: SeriesCardDto[];
  pyqFacets: {
    years: ExamHubPyqFacetYear[];
    papers: ExamHubPyqFacetPaper[];
    shifts: string[];
  };
  competitions: {
    tournaments: TournamentCardDto[];
    stakeCategories: DuelCategorySummaryDto[];
    quizBattleEnabled: boolean;
    quizBattleMinQuestions: number;
  };
  insights: {
    hasData: boolean;
    weakChapters: Array<{
      chapterId: string;
      nameEn: string;
      nameHi: string | null;
      subjectNameEn: string;
      accuracy: number | null;
      attemptedCount: number;
      mistakeCount: number;
    }>;
    strongChapters: Array<{
      chapterId: string;
      nameEn: string;
      nameHi: string | null;
      subjectNameEn: string;
      accuracy: number | null;
      attemptedCount: number;
    }>;
    recentMistakesCount: number;
    pendingRevisionCount: number;
    resumePractice: {
      subjectId?: string | null;
      chapterId?: string | null;
      labelEn: string;
      labelHi?: string | null;
    } | null;
  };
  banners: BannerDto[];
  serverNow: string;
}

export interface ExamHubPyqItemDto {
  id: string;
  type: QuestionType;
  difficulty: Difficulty;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks: ContentBlock[] | null;
  passage: QuestionPassageDto | null;
  options: PaperOption[];
  marks: number;
  negativeMarks: number;
  examYear: number | null;
  paperName: string | null;
  shiftLabel: string | null;
  subjectNameEn: string;
  subjectNameHi: string | null;
  chapterNameEn: string | null;
  topicNameEn: string | null;
  attemptStatus: 'UNATTEMPTED' | 'CORRECT' | 'INCORRECT';
  solutionEn: string | null;
  solutionHi: string | null;
  solutionImageUrl: string | null;
  solutionBlocks: ContentBlock[] | null;
  solutionDetails: SolutionDetails | null;
  inNotebook: boolean;
}

export interface ExamHubPyqsPageDto {
  items: ExamHubPyqItemDto[];
  total: number;
  page: number;
  pageSize: number;
  facets: {
    years: number[];
    papers: string[];
    shifts: string[];
    subjects: Array<{ id: string; nameEn: string; nameHi: string | null }>;
  };
}

// ---------- Mistakes Notebook & Branded PDF Export ----------

export const MISTAKE_SOURCE_MODES = [
  'PRACTICE',
  'QUIZ_BATTLE',
  'STAKE_DUEL',
  'TEST_WAR',
  'TEST_SERIES',
  'MOCK',
  'PYQ',
  'MANUAL',
] as const;
export type MistakeSourceMode = (typeof MISTAKE_SOURCE_MODES)[number];

export const NOTEBOOK_ENTRY_STATUSES = ['UNRESOLVED', 'NEEDS_REVIEW', 'MASTERED'] as const;
export type NotebookEntryStatus = (typeof NOTEBOOK_ENTRY_STATUSES)[number];

export const NOTEBOOK_PDF_TEMPLATES = ['ACADEMIC', 'MINIMAL', 'CLASSIC'] as const;
export type NotebookPdfTemplate = (typeof NOTEBOOK_PDF_TEMPLATES)[number];

export const NOTEBOOK_WATERMARK_PLACEMENTS = ['DIAGONAL_CENTER', 'TILED', 'FOOTER', 'NONE'] as const;
export type NotebookWatermarkPlacement = (typeof NOTEBOOK_WATERMARK_PLACEMENTS)[number];

export interface NotebookOccurrenceDto {
  id: string;
  sourceMode: MistakeSourceMode;
  sourceLabelEn: string;
  sourceLabelHi: string | null;
  selectedLabels: string[];
  numericValue: number | null;
  isCorrect: boolean;
  mistakeCategory: MistakeCategory | null;
  occurredAt: string;
}

export interface NotebookEntryDto {
  id: string;
  questionId: string;
  chapterKey: string;
  customSection: string | null;
  sourceMode: MistakeSourceMode;
  examId: string | null;
  examSlug: string | null;
  examNameEn: string | null;
  examNameHi: string | null;
  subjectId: string | null;
  subjectNameEn: string | null;
  subjectNameHi: string | null;
  chapterId: string | null;
  chapterNameEn: string | null;
  chapterNameHi: string | null;
  topicId: string | null;
  topicNameEn: string | null;
  topicNameHi: string | null;
  difficulty: Difficulty;
  type: QuestionType;
  mistakeCategory: MistakeCategory | null;
  status: NotebookEntryStatus;
  bookmarked: boolean;
  highlighted: boolean;
  personalNote: string | null;
  tags: string[];
  wrongCount: number;
  reattemptCount: number;
  reattemptCorrectCount: number;
  lastWrongAt: string;
  lastReviewedAt: string | null;
  masteredAt: string | null;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks: ContentBlock[] | null;
  passage: QuestionPassageDto | null;
  options: PaperOption[];
  correctLabels: string[] | null;
  correctNumeric: number | null;
  answerSpec?: AnswerSpec | null;
  solutionEn: string | null;
  solutionHi: string | null;
  solutionImageUrl: string | null;
  solutionBlocks: ContentBlock[] | null;
  solutionDetails: SolutionDetails | null;
  lastSelectedLabels: string[];
  lastNumericValue: number | null;
  canReattempt: boolean;
  occurrences: NotebookOccurrenceDto[];
}

export interface NotebookChapterDto {
  chapterKey: string;
  kind: 'ALL' | 'EXAM' | 'SOURCE' | 'BOOKMARKS' | 'CUSTOM';
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  entryCount: number;
  unresolvedCount: number;
  masteredCount: number;
  examId: string | null;
  sourceMode: MistakeSourceMode | null;
  subjects: Array<{
    id: string;
    nameEn: string;
    nameHi: string | null;
    count: number;
  }>;
}

export interface NotebookListResponseDto {
  stats: {
    totalEntries: number;
    unresolvedCount: number;
    needsReviewCount: number;
    masteredCount: number;
    bookmarkedCount: number;
    withNotesCount: number;
    totalOccurrences: number;
    reattemptAccuracy: number | null;
  };
  resumeState: {
    lastChapterKey: string | null;
    lastEntryId: string | null;
    lastFilters: Record<string, unknown> | null;
  };
  chapters: NotebookChapterDto[];
  facets: {
    exams: Array<{ id: string; slug: string; nameEn: string; nameHi: string | null; count: number }>;
    subjects: Array<{ id: string; nameEn: string; nameHi: string | null; count: number }>;
    topics: Array<{ id: string; subjectId: string; nameEn: string; nameHi: string | null; count: number }>;
    tags: string[];
    customSections: string[];
    sources: Array<{ mode: MistakeSourceMode; count: number }>;
  };
  entries: NotebookEntryDto[];
  total: number;
  page: number;
  pageSize: number;
}

export const notebookEntryCreateSchema = z.object({
  questionId: z.string().min(1),
  sourceMode: z.enum(MISTAKE_SOURCE_MODES).default('MANUAL'),
  examId: z.string().optional().nullable(),
  personalNote: z.string().trim().max(4000).optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(32)).max(15).optional(),
  customSection: z.string().trim().max(60).optional().nullable(),
  bookmarked: z.boolean().optional(),
  highlighted: z.boolean().optional(),
});
export type NotebookEntryCreateInput = z.infer<typeof notebookEntryCreateSchema>;

export const notebookEntryPatchSchema = z.object({
  personalNote: z.string().trim().max(4000).optional().nullable(),
  bookmarked: z.boolean().optional(),
  highlighted: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(15).optional(),
  status: z.enum(NOTEBOOK_ENTRY_STATUSES).optional(),
  customSection: z.string().trim().max(60).optional().nullable(),
  mistakeCategory: z.enum(['CONCEPTUAL', 'CALCULATION', 'MISREADING', 'GUESS', 'TIME_PRESSURE']).optional().nullable(),
});
export type NotebookEntryPatchInput = z.infer<typeof notebookEntryPatchSchema>;

export const notebookReattemptSchema = z.object({
  selectedLabels: z.array(z.string().trim().min(1).max(8)).max(6).default([]),
  numericValue: z.number().finite().optional().nullable(),
  markMasteredOnCorrect: z.boolean().default(true),
});
export type NotebookReattemptInput = z.infer<typeof notebookReattemptSchema>;

export const notebookStateUpdateSchema = z.object({
  lastChapterKey: z.string().max(120).optional().nullable(),
  lastEntryId: z.string().max(80).optional().nullable(),
  lastFilters: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const notebookPracticeCreateSchema = z.object({
  chapterKey: z.string().max(120).optional().nullable(),
  examId: z.string().optional().nullable(),
  subjectId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  sourceMode: z.enum(MISTAKE_SOURCE_MODES).optional().nullable(),
  status: z.enum(NOTEBOOK_ENTRY_STATUSES).optional().nullable(),
  bookmarked: z.boolean().optional(),
  needsRevision: z.boolean().optional(),
  q: z.string().trim().max(120).optional().nullable(),
  entryIds: z.array(z.string()).max(100).optional(),
  count: z.number().int().min(1).max(50).default(15),
  language: z.enum(['EN', 'HI']).optional(),
});
export type NotebookPracticeCreateInput = z.infer<typeof notebookPracticeCreateSchema>;

export const notebookPdfExportSchema = z.object({
  scope: z.enum(['ALL', 'EXAM', 'CHAPTER', 'SUBJECT', 'TOPIC', 'SELECTED', 'FILTERED']).default('ALL'),
  chapterKey: z.string().max(120).optional().nullable(),
  examId: z.string().optional().nullable(),
  subjectId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  sourceMode: z.enum(MISTAKE_SOURCE_MODES).optional().nullable(),
  status: z.enum(NOTEBOOK_ENTRY_STATUSES).optional().nullable(),
  bookmarked: z.boolean().optional(),
  needsRevision: z.boolean().optional(),
  q: z.string().trim().max(120).optional().nullable(),
  entryIds: z.array(z.string()).max(150).optional(),
  title: z.string().trim().max(120).optional().nullable(),
  language: z.enum(['EN', 'HI', 'BILINGUAL']).default('BILINGUAL'),
  template: z.enum(NOTEBOOK_PDF_TEMPLATES).optional(),
  includeCoverPage: z.boolean().default(true),
  includeToc: z.boolean().default(true),
  includeExplanations: z.boolean().default(true),
  includePersonalNotes: z.boolean().default(true),
  includeWrongAttemptHistory: z.boolean().default(true),
});
export type NotebookPdfExportInput = z.infer<typeof notebookPdfExportSchema>;

export interface NotebookExportPreviewDto {
  totalMatchingEntries: number;
  exportCount: number;
  cappedByAdminLimit: number;
  scopeLabel: string;
  chapters: Array<{ titleEn: string; count: number; estimatedPages: number }>;
  estimatedTotalPages: number;
  branding: {
    brandName: string;
    websiteUrl: string;
    logoUrl: string | null;
    primaryColor: string;
    accentColor: string;
    headerText: string;
    footerText: string;
    watermarkText: string;
    watermarkOpacity: number;
    watermarkAngle: number;
    watermarkPlacement: NotebookWatermarkPlacement;
    template: NotebookPdfTemplate;
  };
}

export const questionSourceUpsertSchema = z.object({
  id: z.string().optional(),
  examSlug: z.string().trim().min(1).max(60),
  examYear: z.number().int().min(1980).max(2035).optional().nullable(),
  paperName: z.string().trim().max(140).optional().nullable(),
  shiftLabel: z.string().trim().max(80).optional().nullable(),
  sourceQuestionId: z.string().trim().min(1).max(120).optional(),
});
export type QuestionSourceUpsertInput = z.infer<typeof questionSourceUpsertSchema>;
