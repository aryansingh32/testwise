import type {
  AnswerSpec,
  AssetKind,
  AssetStatus,
  ClassificationMethod,
  ClassificationStatus,
  ContentBlock,
  Difficulty,
  ErrorReportStatus,
  ExamCategory,
  ImportJobStatus,
  Language,
  LicenceStatus,
  QuestionErrorReportResolveInput,
  QuestionInput,
  QuestionPassageInput,
  QuestionRelationInput,
  QuestionRelationType,
  QuestionSourceUpsertInput,
  QuestionStatus,
  QuestionType,
  SolutionDetails,
  SyllabusNodeDto,
  TranslationStatus,
} from '@testwise/shared';
import { api } from './api';

export type BulkReviewAction = 'SUBMIT' | 'APPROVE' | 'REJECT' | 'RETIRE' | 'REOPEN';

export interface TaxonomyRefDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi?: string | null;
}

export interface TaxonomySubtopicDto {
  id: string;
  topicId: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  sortOrder: number;
  questionCount: number;
  publishEligibleCount: number;
}

export interface TaxonomyTopicDto {
  id: string;
  subjectId: string;
  chapterId: string | null;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  sortOrder: number;
  questionCount: number;
  publishEligibleCount: number;
  subtopics: TaxonomySubtopicDto[];
}

export interface TaxonomyChapterDto {
  id: string;
  subjectId: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  description: string | null;
  sortOrder: number;
  questionCount: number;
  publishEligibleCount: number;
  topics: TaxonomyTopicDto[];
}

export interface TaxonomyExamSubjectDto {
  id: string;
  examId: string;
  subjectId: string;
  displayNameEn: string | null;
  displayNameHi: string | null;
  sortOrder: number;
  active: boolean;
  exam?: { id: string; slug: string; nameEn: string };
  subject?: { id: string; slug: string; nameEn: string; nameHi?: string | null };
}

export interface TaxonomyTreeExamDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  category: ExamCategory;
  icon: string;
  color: string;
  sortOrder: number;
  active: boolean;
  questionCount: number;
  publishEligibleCount: number;
  examSubjects: TaxonomyExamSubjectDto[];
}

export interface TaxonomyTreeSubjectDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  questionCount: number;
  publishEligibleCount: number;
  chapters: TaxonomyChapterDto[];
  topics: TaxonomyTopicDto[];
  ungroupedTopics: TaxonomyTopicDto[];
}

export interface TaxonomyTreeDto {
  exams: TaxonomyTreeExamDto[];
  subjects: TaxonomyTreeSubjectDto[];
  examSubjects: TaxonomyExamSubjectDto[];
}

export interface QuestionSummaryDto {
  total: number;
  byStatus: Record<QuestionStatus, number>;
  byLicenceStatus: Record<LicenceStatus, number>;
  publishEligible: number;
  contentVerified: number;
  missingSolutions: number;
  missingHindi: number;
  pendingClassifications: number;
  openErrorReports: number;
  activeImportJobs: number;
}

export interface AdminQuestionOptionDto {
  id: string;
  label: string;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks?: ContentBlock[] | null;
  sortOrder: number;
}

export interface PassageDto {
  id: string;
  refId: string | null;
  titleEn: string | null;
  titleHi: string | null;
  bodyEn: string;
  bodyHi: string | null;
  contentBlocks?: ContentBlock[] | null;
  contentBlocksHi?: ContentBlock[] | null;
  subjectId: string | null;
  createdAt?: string;
  updatedAt?: string;
  subject?: { id: string; nameEn: string; slug?: string } | null;
  _count?: { questions: number };
}

export interface PassageDetailDto extends PassageDto {
  questions: Array<{
    id: string;
    refId: string | null;
    textEn: string;
    type: QuestionType;
    difficulty: Difficulty;
    status: QuestionStatus;
  }>;
}

export interface PassageListResponseDto {
  items: PassageDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface QuestionClassificationDto {
  id: string;
  questionId: string;
  examId: string | null;
  subjectId: string;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  syllabusNodeId: string | null;
  isPrimary: boolean;
  confidence: number;
  method: ClassificationMethod;
  evidence: string | null;
  status: ClassificationStatus;
  verifiedById: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  exam?: TaxonomyRefDto | null;
  subject?: TaxonomyRefDto | null;
  chapter?: TaxonomyRefDto | null;
  topic?: TaxonomyRefDto | null;
  subtopic?: TaxonomyRefDto | null;
}

export interface QuestionSourceDto {
  id: string;
  questionId: string;
  examSlug: string;
  rawSubject: string | null;
  rawChapter: string | null;
  rawTopic: string | null;
  rawSubtopic: string | null;
  paperName: string | null;
  examYear: number | null;
  shiftLabel: string | null;
  sourceUrl: string | null;
  sourceQuestionId: string;
  datasetName: string | null;
  datasetSha256: string | null;
  licenceName: string | null;
  licenceUrl: string | null;
  originalAnswerRaw: string | null;
  createdAt: string;
}

export interface QuestionAssetDto {
  id: string;
  questionId: string;
  optionId: string | null;
  passageId: string | null;
  kind: AssetKind;
  position: number;
  sha256: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  byteSize: number;
  storageKey: string;
  url: string;
  sourceUrl: string | null;
  altText: string | null;
  status: AssetStatus;
  createdAt: string;
}

export interface QuestionTranslationDto {
  id: string;
  questionId: string;
  language: Language;
  text: string;
  contentBlocks?: ContentBlock[] | null;
  optionsJson?: Array<{ label?: string; textHi?: string; text?: string }> | unknown;
  solutionText: string | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  status: TranslationStatus;
  provider: string | null;
  model: string | null;
  sourceHash: string;
  reviewerId: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionRelationLinkDto {
  id: string;
  questionId: string;
  relatedQuestionId: string;
  relationType: QuestionRelationType;
  score: number;
  reason: string | null;
  createdAt: string;
  relatedQuestion?: {
    id: string;
    refId: string | null;
    textEn: string;
    type: QuestionType;
    difficulty: Difficulty;
    status: QuestionStatus;
  };
  question?: {
    id: string;
    refId: string | null;
    textEn: string;
    type: QuestionType;
    difficulty: Difficulty;
    status: QuestionStatus;
  };
}

export interface ErrorReportDto {
  id: string;
  questionId: string;
  userId: string;
  reasonCode: string;
  description: string;
  status: ErrorReportStatus;
  resolutionNote: string | null;
  resolvedById: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  question?: {
    id: string;
    refId: string | null;
    textEn: string;
    status: QuestionStatus;
    difficulty?: Difficulty;
    subject?: { id: string; nameEn: string } | null;
  };
  user?: {
    id: string;
    displayName: string;
    email?: string | null;
  };
}

export interface ErrorReportsResponseDto {
  items: ErrorReportDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface QuestionVersionSummaryDto {
  id: string;
  version: number;
  reason: string | null;
  changeKind: string | null;
  changedById: string | null;
  createdAt: string;
}

export interface AdminQuestionListItem {
  id: string;
  refId: string | null;
  type: QuestionType;
  difficulty: Difficulty;
  status: QuestionStatus;
  examId: string | null;
  subjectId: string;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  passageId: string | null;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  solutionImageUrl: string | null;
  marks: number;
  negativeMarks: number;
  tags: string[];
  source: string | null;
  licence: string | null;
  licenceStatus: LicenceStatus;
  contentVerified: boolean;
  publishEligible: boolean;
  canonicalHash: string | null;
  canonicalQuestionId: string | null;
  expectedTimeSec: number | null;
  attemptCount: number;
  empiricalAccuracy: number | null;
  empiricalDifficulty: Difficulty | null;
  version: number;
  importBatchId: string | null;
  importJobId: string | null;
  createdAt: string;
  updatedAt: string;
  exam: TaxonomyRefDto | null;
  subject: TaxonomyRefDto;
  chapter: TaxonomyRefDto | null;
  topic: TaxonomyRefDto | null;
  subtopic: TaxonomyRefDto | null;
  options: AdminQuestionOptionDto[];
  sources?: Array<{
    id: string;
    examSlug: string;
    paperName: string | null;
    examYear: number | null;
    shiftLabel?: string | null;
    sourceQuestionId?: string;
  }>;
  _count: {
    classifications: number;
    sources: number;
    assets: number;
    translations: number;
    errorReports: number;
  };
}

export interface AdminQuestionDetail extends AdminQuestionListItem {
  classLevel: number | null;
  solutionEn: string | null;
  solutionHi: string | null;
  contentVersion: number;
  contentBlocks?: ContentBlock[] | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  answerSpec?: AnswerSpec | null;
  sourceDifficulty: Difficulty | null;
  estimatedDifficulty: Difficulty | null;
  difficultyConfidence: number | null;
  difficultySampleSize: number;
  avgTimeSec: number | null;
  misconceptionTags: string[];
  correctLabels: string[];
  correctNumeric: number | null;
  numericTolerance: number | null;
  reviewNote: string | null;
  createdById: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
  passage: PassageDto | null;
  classifications: QuestionClassificationDto[];
  sources: QuestionSourceDto[];
  assets: QuestionAssetDto[];
  translations: QuestionTranslationDto[];
  relationsFrom: QuestionRelationLinkDto[];
  relationsTo: QuestionRelationLinkDto[];
  errorReports: ErrorReportDto[];
  versions: QuestionVersionSummaryDto[];
}

export interface QuestionListParams {
  q?: string;
  status?: QuestionStatus | string;
  examId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  subtopicId?: string;
  difficulty?: Difficulty | string;
  type?: QuestionType | string;
  examYear?: number | string;
  paperName?: string;
  licenceStatus?: LicenceStatus | string;
  contentVerified?: boolean | string;
  publishEligible?: boolean | string;
  hasSolution?: boolean | string;
  missingHindi?: boolean | string;
  translationStatus?: TranslationStatus | string;
  classificationStatus?: ClassificationStatus | string;
  hasImages?: boolean | string;
  importBatchId?: string;
  importJobId?: string;
  cursor?: string;
  page?: number;
  pageSize?: number;
}

export interface QuestionListResponse {
  items: AdminQuestionListItem[];
  total: number | null;
  page: number;
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface BulkReviewInput {
  ids: string[];
  action: BulkReviewAction;
  note?: string;
}

export interface BulkReviewResult {
  ok: number;
  failed: Array<{ id: string; error: string }>;
}

export interface BulkLicenceInput {
  ids: string[];
  licenceStatus?: LicenceStatus;
  contentVerified?: boolean;
  licence?: string | null;
  note?: string;
}

export interface BulkLicenceResult {
  updated: number;
  notFound: string[];
  publishEligibleCount: number;
}

export interface BulkClassifyInput {
  classificationIds?: string[];
  questionIds?: string[];
  examId?: string | null;
  subjectId?: string;
  chapterId?: string | null;
  topicId?: string | null;
  subtopicId?: string | null;
  syllabusNodeId?: string | null;
  status?: ClassificationStatus;
  isPrimary?: boolean;
  syncPrimaryQuestionColumns?: boolean;
}

export interface BulkClassifyResult {
  updatedClassifications: number;
  createdClassifications: number;
}

export interface BulkImportJobDto {
  id: string;
  sourceDir: string;
  jobType: string;
  status: ImportJobStatus;
  totalItems: number;
  processedItems: number;
  createdItems: number;
  updatedItems: number;
  heldItems: number;
  failedItems: number;
  skippedItems: number;
  checkpoint?: { lastRefId?: string; batchNo?: number; includeHeld?: boolean } | null;
  summary?: Record<string, unknown> | null;
  errorLog?: Record<string, unknown> | null;
  createdById: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  stagingBreakdown?: {
    byStatus: Record<string, number>;
    byDisposition: Record<string, number>;
  };
}

export interface ImportJobRowDto {
  id: string;
  jobId: string;
  refId: string;
  sourceHash: string;
  disposition: string;
  reasons: string[];
  questionId: string | null;
  errorMessage: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImportJobRowsResponse {
  items: ImportJobRowDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ImportInventoryDto {
  sourceDir: string;
  files: Record<string, { exists: boolean; bytes: number; sha256?: string }>;
  taxonomy: {
    version: string;
    exams: number;
    subjects: number;
    chapters: number;
    examSubjects: number;
    examSyllabusNodes: number;
  };
  reconciliation: Record<string, unknown> | null;
  images: {
    manifestCount: number;
    verifiedFiles: number;
    missingFiles: number;
    sha256Mismatches: number;
    magicByteErrors: number;
    sampleErrors: Array<{ storageKey: string; error: string }>;
  };
  questions?: Record<string, unknown>;
  database?: Record<string, unknown>;
}

export interface ImportClassifyReportDto {
  sourceDir: string;
  taxonomySynced: unknown;
  sourceSummary: {
    totalQuestions: number;
    totalClassifications: number;
    byMethod: Record<string, number>;
    byStatus: Record<string, number>;
    primaryPending: number;
    unclassifiedReview: number;
    pendingBySubject: Record<string, number>;
    pendingByExam: Record<string, number>;
  };
  database: {
    classifications: Array<{ method: string; status: string; count: number }>;
  };
}

export interface ImportVerifyDto {
  ok: boolean;
  sourceDir: string;
  job: {
    id: string;
    status: ImportJobStatus;
    processedItems: number;
    createdItems: number;
    updatedItems: number;
    failedItems: number;
    skippedItems: number;
  } | null;
  counts: {
    exams: number;
    subjects: number;
    chapters: number;
    syllabusNodes: number;
    totalQuestions: number;
    pyqboxQuestions: number;
    baselineQuestions: number;
    tests: number;
    testSeries: number;
  };
  assetsChecked: number;
  missingAssetsOnDisk: number;
  answerSpecSamplesChecked: number;
  invalidAnswerSpecs: number;
}

export interface DuplicateGroupMemberDto {
  id: string;
  refId: string | null;
  textEn: string;
  textHi: string | null;
  type: QuestionType;
  difficulty: Difficulty;
  status: QuestionStatus;
  licenceStatus: LicenceStatus;
  contentVerified: boolean;
  publishEligible: boolean;
  canonicalHash: string | null;
  canonicalQuestionId: string | null;
  examId: string | null;
  subjectId: string;
  createdAt: string;
  updatedAt: string;
  exam: { nameEn: string } | null;
  subject: { nameEn: string };
  _count: { sources: number; tests: number };
}

export interface DuplicateGroupDto {
  canonicalHash: string;
  count: number;
  questions: DuplicateGroupMemberDto[];
}

export interface MultiSourceGroupDto {
  question: {
    id: string;
    refId: string | null;
    textEn: string;
    status: QuestionStatus;
    difficulty: Difficulty;
    licenceStatus: LicenceStatus;
    publishEligible: boolean;
    exam: { nameEn: string } | null;
    subject: { nameEn: string };
    sources: Array<{
      id: string;
      examSlug: string;
      paperName: string | null;
      examYear: number | null;
      shiftLabel: string | null;
      sourceQuestionId: string;
      datasetName: string | null;
    }>;
    _count: { duplicateQuestions: number };
  };
  sourceCount: number;
}

export interface DuplicatesResponseDto {
  page: number;
  pageSize: number;
  hashGroups: DuplicateGroupDto[];
  multiSourceGroups: MultiSourceGroupDto[];
}

export interface TranslationPriorityInfo {
  tier: 2 | 3 | 4 | 5;
  subRank: number;
  label: string;
}

export interface TranslationQueueItemDto {
  id?: string;
  questionId: string;
  refId?: string | null;
  language?: Language;
  text?: string;
  contentBlocks?: ContentBlock[] | null;
  optionsJson?: unknown;
  solutionText?: string | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  status: TranslationStatus;
  provider?: string | null;
  model?: string | null;
  sourceHash?: string;
  reviewNote?: string | null;
  examSlug?: string | null;
  examName?: string | null;
  subjectSlug?: string | null;
  textEn?: string;
  hasSolutionEn?: boolean;
  priority: TranslationPriorityInfo;
  createdAt: string;
  updatedAt?: string;
  question?: {
    id: string;
    refId: string | null;
    textEn: string;
    textHi: string | null;
    solutionEn: string | null;
    solutionHi: string | null;
    status: QuestionStatus;
    contentVerified: boolean;
    exam: TaxonomyRefDto | null;
    subject: TaxonomyRefDto | null;
  };
}

export interface TranslationQueueResponseDto {
  items: TranslationQueueItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ClassifyBatchResult {
  total: number;
  succeeded: number;
  failed: number;
  dryRun: boolean;
  results: Array<{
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
  }>;
}

export interface SolutionsBatchResult {
  total: number;
  succeeded: number;
  disputed: number;
  failed: number;
  dryRun: boolean;
  results: Array<{
    ok: boolean;
    questionId: string;
    dryRun?: boolean;
    disputed?: boolean;
    status?: string;
    reason?: string;
    contentVerified?: boolean;
    keyChallenge?: {
      disagrees: boolean;
      aiAnswer: string[] | number | null;
      sourceAnswer: string[] | number | null;
      reason?: string;
    };
    solutionDetails?: SolutionDetails;
    estimatedDifficulty?: Difficulty;
    expectedTimeSec?: number;
    misconceptionTags?: string[];
  }>;
}

export interface TranslationBatchResult {
  total: number;
  succeeded: number;
  failed: number;
  dryRun: boolean;
  results: Array<{
    ok: boolean;
    questionId: string;
    dryRun?: boolean;
    translationId?: string;
    status: string;
    sourceHash?: string;
    mathVerified?: boolean;
    mathIssues?: Array<{ field: string; expectedCount: number; actualCount: number; reason: string }>;
    reason?: string;
    translation?: {
      textHi: string;
      options: Array<{ label: string; textHi: string }>;
      solutionHi: string | null;
    };
  }>;
}

export interface LinkRelationsResult {
  ok: boolean;
  questionId: string;
  dryRun?: boolean;
  status?: string;
  reason?: string;
  createdCount: number;
  relations: Array<{
    relatedQuestionId: string;
    relationType: QuestionRelationType;
    score: number;
    reason: string;
  }>;
}

export interface QuestionAnalyticsItemDto {
  id: string;
  refId: string | null;
  textEn: string;
  type: QuestionType;
  difficulty: Difficulty;
  empiricalDifficulty: Difficulty | null;
  attemptCount: number;
  empiricalAccuracy: number | null;
  avgTimeSec: number | null;
  expectedTimeSec: number | null;
  difficultySampleSize: number;
  subject: { id: string; nameEn: string };
  chapter: { id: string; nameEn: string } | null;
  topic: { id: string; nameEn: string } | null;
}

export interface SubjectAnalyticsRowDto {
  subjectId: string;
  subjectNameEn: string;
  questionCount: number;
  totalAttempts: number;
  avgAccuracy: number | null;
  avgTimeSec: number | null;
}

export interface ChapterAnalyticsRowDto {
  chapterId: string;
  chapterNameEn: string;
  subjectId: string;
  questionCount: number;
  totalAttempts: number;
  avgAccuracy: number | null;
  avgTimeSec: number | null;
}

export interface QuestionAnalyticsDto {
  topAttempted: QuestionAnalyticsItemDto[];
  hardest: QuestionAnalyticsItemDto[];
  lowestAccuracy: QuestionAnalyticsItemDto[];
  bySubject: SubjectAnalyticsRowDto[];
  byChapter: ChapterAnalyticsRowDto[];
}

export function isPublishEligible(status: QuestionStatus, contentVerified: boolean, licenceStatus: LicenceStatus): boolean {
  return status === 'APPROVED' && contentVerified && (licenceStatus === 'CLEARED' || licenceStatus === 'OWNED');
}

export function buildQueryString(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val === undefined || val === null || val === '') continue;
    sp.set(key, String(val));
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const questionBankApi = {
  // Questions core
  summary: () => api<QuestionSummaryDto>('/v1/admin/questions/summary'),
  list: (params: QuestionListParams = {}) =>
    api<QuestionListResponse>(`/v1/admin/questions${buildQueryString(params as Record<string, unknown>)}`),
  getById: (id: string) => api<AdminQuestionDetail>(`/v1/admin/questions/${encodeURIComponent(id)}`),
  getVersion: (id: string, version: number) =>
    api<{ id: string; questionId: string; version: number; snapshot: unknown; createdAt: string }>(
      `/v1/admin/questions/${encodeURIComponent(id)}/versions/${version}`,
    ),
  create: (body: QuestionInput & Record<string, unknown>) =>
    api<AdminQuestionDetail>('/v1/admin/questions', { method: 'POST', json: body }),
  update: (id: string, body: QuestionInput & Record<string, unknown>) =>
    api<AdminQuestionDetail>(`/v1/admin/questions/${encodeURIComponent(id)}`, { method: 'PUT', json: body }),
  remove: (id: string) => api<{ ok: boolean }>(`/v1/admin/questions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  review: (id: string, body: { action: BulkReviewAction; note?: string }) =>
    api<AdminQuestionListItem>(`/v1/admin/questions/${encodeURIComponent(id)}/review`, { method: 'POST', json: body }),
  bulkReview: (body: BulkReviewInput) =>
    api<BulkReviewResult>('/v1/admin/questions/review', { method: 'POST', json: body }),
  bulkLicence: (body: BulkLicenceInput) =>
    api<BulkLicenceResult>('/v1/admin/questions/bulk-licence', { method: 'POST', json: body }),
  bulkClassify: (body: BulkClassifyInput) =>
    api<BulkClassifyResult>('/v1/admin/questions/bulk-classify', { method: 'POST', json: body }),
  uploadImage: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api<{ url: string }>('/v1/admin/questions/images', { method: 'POST', body: fd });
  },

  // Relations
  addRelation: (id: string, body: Omit<QuestionRelationInput, 'questionId'> & { questionId?: string }) =>
    api<QuestionRelationLinkDto>(`/v1/admin/questions/${encodeURIComponent(id)}/relations`, { method: 'POST', json: body }),
  removeRelation: (id: string, relationId: string) =>
    api<{ ok: boolean }>(`/v1/admin/questions/${encodeURIComponent(id)}/relations/${encodeURIComponent(relationId)}`, {
      method: 'DELETE',
    }),

  // PYQ / Provenance Sources
  addSource: (id: string, body: QuestionSourceUpsertInput) =>
    api<QuestionSourceDto>(`/v1/admin/questions/${encodeURIComponent(id)}/sources`, {
      method: 'POST',
      json: body,
    }),
  updateSource: (id: string, sourceId: string, body: QuestionSourceUpsertInput) =>
    api<QuestionSourceDto>(
      `/v1/admin/questions/${encodeURIComponent(id)}/sources/${encodeURIComponent(sourceId)}`,
      { method: 'PUT', json: body },
    ),
  removeSource: (id: string, sourceId: string) =>
    api<{ ok: boolean }>(
      `/v1/admin/questions/${encodeURIComponent(id)}/sources/${encodeURIComponent(sourceId)}`,
      { method: 'DELETE' },
    ),

  // Duplicates, Analytics, Passages, Error Reports
  duplicates: (params: { mode?: 'all' | 'hash' | 'multisource'; page?: number; pageSize?: number } = {}) =>
    api<DuplicatesResponseDto>(`/v1/admin/questions/duplicates${buildQueryString(params)}`),
  mergeDuplicates: (body: { canonicalId: string; duplicateIds: string[]; retireDuplicates?: boolean }) =>
    api<{ canonicalId: string; mergedCount: number; movedSources: number; movedClassifications: number }>(
      '/v1/admin/questions/duplicates/merge',
      { method: 'POST', json: body },
    ),
  resolveDuplicates: (body: {
    action: 'MERGE' | 'MARK_DISTINCT' | 'UNLINK';
    canonicalId?: string;
    duplicateIds?: string[];
    questionIds?: string[];
    retireDuplicates?: boolean;
  }) => api<Record<string, unknown>>('/v1/admin/questions/duplicates/resolve', { method: 'POST', json: body }),
  analytics: (params: { examId?: string; subjectId?: string; minAttempts?: number; limit?: number } = {}) =>
    api<QuestionAnalyticsDto>(`/v1/admin/questions/analytics${buildQueryString(params)}`),
  listPassages: (params: { q?: string; subjectId?: string; page?: number; pageSize?: number } = {}) =>
    api<PassageListResponseDto>(`/v1/admin/questions/passages${buildQueryString(params)}`),
  getPassage: (passageId: string) => api<PassageDetailDto>(`/v1/admin/questions/passages/${encodeURIComponent(passageId)}`),
  createPassage: (body: QuestionPassageInput) =>
    api<PassageDto>('/v1/admin/questions/passages', { method: 'POST', json: body }),
  updatePassage: (passageId: string, body: Partial<QuestionPassageInput>) =>
    api<PassageDto>(`/v1/admin/questions/passages/${encodeURIComponent(passageId)}`, { method: 'PUT', json: body }),
  deletePassage: (passageId: string) =>
    api<{ ok: boolean }>(`/v1/admin/questions/passages/${encodeURIComponent(passageId)}`, { method: 'DELETE' }),
  listErrorReports: (params: {
    status?: ErrorReportStatus | string;
    questionId?: string;
    reasonCode?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  } = {}) => api<ErrorReportsResponseDto>(`/v1/admin/questions/error-reports${buildQueryString(params)}`),
  resolveErrorReport: (reportId: string, body: QuestionErrorReportResolveInput) =>
    api<ErrorReportDto>(`/v1/admin/questions/error-reports/${encodeURIComponent(reportId)}/resolve`, {
      method: 'POST',
      json: body,
    }),

  // Taxonomy tree & 5-level syllabus
  taxonomyTree: () => api<TaxonomyTreeDto>('/v1/admin/taxonomy/tree'),
  listChapters: (subjectId?: string) =>
    api<TaxonomyChapterDto[]>(`/v1/admin/taxonomy/chapters${buildQueryString({ subjectId })}`),
  listSubtopics: (topicId?: string) =>
    api<TaxonomySubtopicDto[]>(`/v1/admin/taxonomy/subtopics${buildQueryString({ topicId })}`),
  listExamSubjects: (examId?: string) =>
    api<TaxonomyExamSubjectDto[]>(`/v1/admin/taxonomy/exam-subjects${buildQueryString({ examId })}`),
  listSyllabusNodes: (examId?: string, includeInactive?: boolean) =>
    api<SyllabusNodeDto[]>(`/v1/admin/taxonomy/syllabus-nodes${buildQueryString({ examId, includeInactive })}`),

  // Bulk v5 Import Jobs
  listImportJobs: () => api<BulkImportJobDto[]>('/v1/admin/import-jobs'),
  getImportJob: (id: string) => api<BulkImportJobDto>(`/v1/admin/import-jobs/${encodeURIComponent(id)}`),
  listImportJobRows: (
    id: string,
    params: { status?: string; disposition?: string; page?: number; pageSize?: number } = {},
  ) => api<ImportJobRowsResponse>(`/v1/admin/import-jobs/${encodeURIComponent(id)}/rows${buildQueryString(params)}`),
  inventoryImportSource: (sourceDir = 'data/question-bank-v5') =>
    api<ImportInventoryDto>('/v1/admin/import-jobs/inventory', { method: 'POST', json: { sourceDir } }),
  classifyImportSource: (sourceDir = 'data/question-bank-v5') =>
    api<ImportClassifyReportDto>('/v1/admin/import-jobs/classify', { method: 'POST', json: { sourceDir, apply: false } }),
  verifyImport: (body: { sourceDir?: string; jobId?: string } = {}) =>
    api<ImportVerifyDto>('/v1/admin/import-jobs/verify', {
      method: 'POST',
      json: { sourceDir: body.sourceDir ?? 'data/question-bank-v5', ...(body.jobId ? { jobId: body.jobId } : {}) },
    }),
  syncImportTaxonomy: (body: { sourceDir?: string; dryRun?: boolean; includeJsonlTopics?: boolean } = {}) =>
    api<Record<string, unknown>>('/v1/admin/import-jobs/sync-taxonomy', {
      method: 'POST',
      json: { sourceDir: body.sourceDir ?? 'data/question-bank-v5', ...body },
    }),
  stageImportJob: (body: {
    sourceDir?: string;
    dryRun?: boolean;
    includeHeld?: boolean;
    limit?: number;
    batchSize?: number;
  } = {}) =>
    api<BulkImportJobDto & Record<string, unknown>>('/v1/admin/import-jobs/stage', {
      method: 'POST',
      json: { sourceDir: body.sourceDir ?? 'data/question-bank-v5', ...body },
    }),
  commitImportJob: (id: string, body: { batchSize?: number; includeHeld?: boolean; limit?: number } = {}) =>
    api<BulkImportJobDto>(`/v1/admin/import-jobs/${encodeURIComponent(id)}/commit`, { method: 'POST', json: body }),
  resumeImportJob: (id: string, body: { batchSize?: number; includeHeld?: boolean; limit?: number } = {}) =>
    api<BulkImportJobDto>(`/v1/admin/import-jobs/${encodeURIComponent(id)}/resume`, { method: 'POST', json: body }),
  pauseImportJob: (id: string) =>
    api<BulkImportJobDto>(`/v1/admin/import-jobs/${encodeURIComponent(id)}/pause`, { method: 'POST' }),
  rollbackImportJob: (id: string) =>
    api<{ id: string; status: string; deletedQuestions: number }>(
      `/v1/admin/import-jobs/${encodeURIComponent(id)}/rollback`,
      { method: 'POST' },
    ),

  // AI & Hindi Enrichment
  classifyBatch: (body: { questionIds: string[]; dryRun?: boolean }) =>
    api<ClassifyBatchResult>('/v1/admin/ai/classify-batch', { method: 'POST', json: body }),
  solutionsBatch: (body: { questionIds: string[]; dryRun?: boolean }) =>
    api<SolutionsBatchResult>('/v1/admin/ai/solutions-batch', { method: 'POST', json: body }),
  translateBatch: (body: { questionIds?: string[]; priorityExam?: string | null; limit?: number; dryRun?: boolean }) =>
    api<TranslationBatchResult>('/v1/admin/ai/translate-batch', { method: 'POST', json: body }),
  getTranslationQueue: (params: {
    priorityExam?: string;
    status?: TranslationStatus | string;
    page?: number;
    pageSize?: number;
  } = {}) => api<TranslationQueueResponseDto>(`/v1/admin/ai/translations${buildQueryString(params)}`),
  reviewTranslation: (id: string, body: { action: 'APPROVE' | 'REJECT'; note?: string | null }) =>
    api<{ ok: boolean; action: 'APPROVE' | 'REJECT'; translation: QuestionTranslationDto; questionId: string; copiedOptionsCount?: number }>(
      `/v1/admin/ai/translations/${encodeURIComponent(id)}/review`,
      { method: 'POST', json: body },
    ),
  linkRelations: (id: string, body: { maxLinks?: number; dryRun?: boolean } = {}) =>
    api<LinkRelationsResult>(`/v1/admin/ai/link-relations/${encodeURIComponent(id)}`, { method: 'POST', json: body }),
};
