import { answerSpecSchema, contentBlockSchema, solutionDetailsSchema, type AnswerSpec } from './content-blocks';
import { examHubConfigSchema } from './ecosystem';
import { proctorOptionsSchema } from './proctoring';
import { z } from 'zod';

const isoDate = z.string().datetime({ offset: true });
const optionalText = z.string().trim().max(20000).optional().nullable();

// ---------- Student auth & onboarding ----------

/** UTF-8 byte length without Buffer/TextEncoder, so it also works in React Native. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4; // surrogate pair = one 4-byte code point
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/** bcrypt only uses the first 72 bytes of a password; longer ones would silently collapse to the same hash, so refuse them. */
export const MAX_PASSWORD_BYTES = 72;
const newPassword = (min: number) =>
  z
    .string()
    .min(min)
    .max(128)
    .refine((v) => utf8ByteLength(v) <= MAX_PASSWORD_BYTES, { message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes (about ${MAX_PASSWORD_BYTES} plain characters)` });

const emailField = z.string().trim().toLowerCase().max(254).email();

export const registerSchema = z.object({
  email: emailField,
  password: newPassword(8),
  displayName: z.string().trim().min(2).max(60),
  referralCode: z.string().trim().optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(10) });

export const onboardingSchema = z
  .object({
    audience: z.enum(['SCHOOL', 'EXAM']),
    classLevel: z.number().int().min(6).max(12).optional().nullable(),
    board: z.string().trim().max(40).optional().nullable(),
    dateOfBirth: z.string().date().optional().nullable(),
    guardianConsent: z.boolean().optional(),
    examIds: z.array(z.string()).max(10).default([]),
    language: z.enum(['EN', 'HI']),
    referralCode: z.string().trim().max(20).optional().nullable(),
    targetYear: z.number().int().min(2025).max(2035).optional().nullable(),
    dailyGoalQuestions: z.number().int().min(5).max(100).optional().nullable(),
  })
  .refine((v) => v.audience !== 'SCHOOL' || v.classLevel != null, {
    message: 'classLevel is required for school students',
    path: ['classLevel'],
  });
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const preferencesSchema = z.object({
  language: z.enum(['EN', 'HI']).optional(),
  displayName: z.string().trim().min(2).max(60).optional(),
  dailyGoalQuestions: z.number().int().min(5).max(100).optional(),
  targetYear: z.number().int().min(2025).max(2035).optional().nullable(),
  dateOfBirth: z.string().date().optional().nullable(),
  guardianConsent: z.boolean().optional(),
});

// ---------- Admin auth ----------

export const adminLoginSchema = loginSchema;

export const adminCreateSchema = z.object({
  email: emailField,
  name: z.string().trim().min(2).max(80),
  password: newPassword(10),
  role: z.enum([
    'SUPER_ADMIN',
    'OPERATIONS',
    'CONTENT',
    'FINANCE',
    'FRAUD',
    'SUPPORT',
    'SECURITY',
    'INCIDENT_COMMANDER',
    'DATA_OFFICER',
  ]),
});

// ---------- Taxonomy ----------

export const examSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(40),
  nameEn: z.string().trim().min(1).max(80),
  nameHi: z.string().trim().max(80).optional().nullable(),
  category: z.enum(['SCHOOL', 'COMPETITIVE']),
  icon: z.string().trim().max(40).default('book'),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#F59E0B'),
  taglineEn: z.string().trim().max(160).optional().nullable(),
  taglineHi: z.string().trim().max(160).optional().nullable(),
  descriptionEn: z.string().trim().max(2500).optional().nullable(),
  descriptionHi: z.string().trim().max(2500).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  heroColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
  featured: z.boolean().default(false),
  hubConfig: examHubConfigSchema.optional().nullable(),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});

export const subjectSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(40),
  nameEn: z.string().trim().min(1).max(80),
  nameHi: z.string().trim().max(80).optional().nullable(),
});

export const chapterSchema = z.object({
  subjectId: z.string().min(1),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(80),
  nameEn: z.string().trim().min(1).max(120),
  nameHi: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  sortOrder: z.number().int().default(0),
});
export type ChapterInput = z.infer<typeof chapterSchema>;

export const topicSchema = subjectSchema.extend({
  subjectId: z.string(),
  chapterId: z.string().optional().nullable(),
  sortOrder: z.number().int().default(0),
});

export const subtopicSchema = z.object({
  topicId: z.string().min(1),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(80),
  nameEn: z.string().trim().min(1).max(120),
  nameHi: z.string().trim().max(120).optional().nullable(),
  sortOrder: z.number().int().default(0),
});
export type SubtopicInput = z.infer<typeof subtopicSchema>;

export const examSubjectSchema = z.object({
  examId: z.string().min(1),
  subjectId: z.string().min(1),
  displayNameEn: z.string().trim().max(120).optional().nullable(),
  displayNameHi: z.string().trim().max(120).optional().nullable(),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});
export type ExamSubjectInput = z.infer<typeof examSubjectSchema>;

export const examSyllabusNodeSchema = z.object({
  examId: z.string().min(1),
  parentId: z.string().optional().nullable(),
  nodeType: z.enum(['SUBJECT', 'CHAPTER', 'TOPIC', 'SUBTOPIC']),
  subjectId: z.string().optional().nullable(),
  chapterId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  subtopicId: z.string().optional().nullable(),
  titleEn: z.string().trim().min(1).max(160),
  titleHi: z.string().trim().max(160).optional().nullable(),
  officialCode: z.string().trim().max(60).optional().nullable(),
  weightagePercent: z.number().min(0).max(100).optional().nullable(),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});
export type ExamSyllabusNodeInput = z.infer<typeof examSyllabusNodeSchema>;

export const questionPassageSchema = z.object({
  refId: z.string().trim().max(80).optional().nullable(),
  titleEn: z.string().trim().max(240).optional().nullable(),
  titleHi: z.string().trim().max(240).optional().nullable(),
  bodyEn: z.string().trim().min(1).max(30000),
  bodyHi: z.string().trim().max(30000).optional().nullable(),
  contentBlocks: z.array(contentBlockSchema).optional().nullable(),
  contentBlocksHi: z.array(contentBlockSchema).optional().nullable(),
  subjectId: z.string().optional().nullable(),
});
export type QuestionPassageInput = z.infer<typeof questionPassageSchema>;

// ---------- Questions ----------

export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export const questionOptionSchema = z
  .object({
    label: z.enum(OPTION_LABELS),
    textEn: z.string().trim().max(5000),
    textHi: optionalText,
    imageUrl: z.string().max(500).optional().nullable(),
    contentBlocks: z.array(contentBlockSchema).optional().nullable(),
  })
  .superRefine((o, ctx) => {
    if (!o.textEn && !o.imageUrl && !o.contentBlocks?.length) {
      ctx.addIssue({ code: 'custom', path: ['textEn'], message: 'Option text, image, or contentBlocks is required' });
    }
  });

export const questionSchema = z
  .object({
    refId: z.string().trim().max(80).optional().nullable(),
    type: z.enum(['MCQ_SINGLE', 'MCQ_MULTI', 'NUMERIC']),
    difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
    examId: z.string().optional().nullable(),
    subjectId: z.string(),
    chapterId: z.string().optional().nullable(),
    topicId: z.string().optional().nullable(),
    subtopicId: z.string().optional().nullable(),
    passageId: z.string().optional().nullable(),
    classLevel: z.number().int().min(1).max(12).optional().nullable(),
    textEn: z.string().trim().min(1).max(20000),
    textHi: optionalText,
    solutionEn: optionalText,
    solutionHi: optionalText,
    imageUrl: z.string().max(500).optional().nullable(),
    solutionImageUrl: z.string().max(500).optional().nullable(),
    contentBlocks: z.array(contentBlockSchema).optional().nullable(),
    solutionBlocks: z.array(contentBlockSchema).optional().nullable(),
    solutionDetails: solutionDetailsSchema.optional().nullable(),
    answerSpec: answerSpecSchema.optional().nullable(),
    expectedTimeSec: z.number().int().min(1).max(3600).optional().nullable(),
    misconceptionTags: z.array(z.string().trim().max(60)).max(30).default([]),
    canonicalQuestionId: z.string().optional().nullable(),
    sourceDifficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
    estimatedDifficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
    licenceStatus: z.enum(['UNVERIFIED', 'PENDING_REVIEW', 'CLEARED', 'RESTRICTED', 'OWNED']).optional(),
    contentVerified: z.boolean().optional(),
    publishEligible: z.boolean().optional(),
    options: z.array(questionOptionSchema).max(6).default([]),
    correctLabels: z.array(z.enum(OPTION_LABELS)).default([]),
    correctNumeric: z.number().optional().nullable(),
    numericTolerance: z.number().min(0).optional().nullable(),
    marks: z.number().min(0).max(100).default(1),
    negativeMarks: z.number().min(0).max(100).default(0),
    tags: z.array(z.string().trim().max(40)).max(20).default([]),
    source: z.string().trim().max(200).optional().nullable(),
    licence: z.string().trim().max(200).optional().nullable(),
  })
  .superRefine((q, ctx) => validateQuestionAnswer(q, ctx));
export type QuestionInput = z.infer<typeof questionSchema>;

export const questionRelationSchema = z.object({
  questionId: z.string().min(1),
  relatedQuestionId: z.string().min(1),
  relationType: z.enum(['SIMILAR', 'PREREQUISITE', 'SAME_CONCEPT_DIFFERENT_PATTERN', 'PROGRESSIVE']),
  score: z.number().min(0).max(1).default(1.0),
  reason: z.string().trim().max(300).optional().nullable(),
});
export type QuestionRelationInput = z.infer<typeof questionRelationSchema>;

export const questionErrorReportCreateSchema = z.object({
  reasonCode: z.string().trim().min(2).max(60),
  description: z.string().trim().min(5).max(2000),
});
export type QuestionErrorReportCreateInput = z.infer<typeof questionErrorReportCreateSchema>;

export const questionErrorReportResolveSchema = z.object({
  status: z.enum(['OPEN', 'TRIAGED', 'FIXED', 'DISMISSED']),
  resolutionNote: z.string().trim().max(1000).optional().nullable(),
});
export type QuestionErrorReportResolveInput = z.infer<typeof questionErrorReportResolveSchema>;

type AnswerFields = {
  type: 'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC';
  options: { label: string }[];
  correctLabels: string[];
  correctNumeric?: number | null;
  answerSpec?: AnswerSpec | null;
};

export function validateQuestionAnswer(q: AnswerFields, ctx: z.RefinementCtx) {
  if (q.type === 'NUMERIC') {
    const hasNumericSpec = q.answerSpec != null && q.answerSpec.kind.startsWith('NUMERIC_');
    if (!hasNumericSpec && (q.correctNumeric == null || Number.isNaN(q.correctNumeric))) {
      ctx.addIssue({ code: 'custom', path: ['correctNumeric'], message: 'Numeric answer is required' });
    }
    return;
  }
  if (q.options.length < 2) {
    ctx.addIssue({ code: 'custom', path: ['options'], message: 'At least 2 options are required' });
  }
  const labels = q.options.map((o) => o.label);
  if (new Set(labels).size !== labels.length) {
    ctx.addIssue({ code: 'custom', path: ['options'], message: 'Option labels must be unique' });
  }
  if (q.correctLabels.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['correctLabels'], message: 'Select the correct option' });
  }
  if (q.type === 'MCQ_SINGLE' && q.correctLabels.length > 1) {
    ctx.addIssue({ code: 'custom', path: ['correctLabels'], message: 'Single-answer question has one correct option' });
  }
  for (const l of q.correctLabels) {
    if (!labels.includes(l)) {
      ctx.addIssue({ code: 'custom', path: ['correctLabels'], message: `Correct option ${l} does not exist` });
    }
  }
}

export const questionReviewSchema = z.object({
  action: z.enum(['SUBMIT', 'APPROVE', 'REJECT', 'RETIRE', 'REOPEN']),
  note: z.string().trim().max(1000).optional(),
});

/** Columns of the bulk-upload template, in order. */
export const QUESTION_IMPORT_COLUMNS = [
  'ref_id',
  'exam',
  'class',
  'subject',
  'chapter',
  'topic',
  'subtopic',
  'exam_year',
  'paper_name',
  'shift_label',
  'difficulty',
  'type',
  'question_en',
  'question_hi',
  ...OPTION_LABELS.flatMap((l) => [`option_${l.toLowerCase()}_en`, `option_${l.toLowerCase()}_hi`]),
  'correct',
  'numeric_tolerance',
  'marks',
  'negative_marks',
  'solution_en',
  'solution_hi',
  'question_image',
  'solution_image',
  'tags',
  'source',
  'licence',
] as const;

// ---------- Tournaments ----------

export const prizeTierSchema = z.object({
  fromRank: z.number().int().min(1),
  toRank: z.number().int().min(1),
  amountPaise: z.number().int().min(0).default(0),
  rewardEn: z.string().trim().max(200).optional().nullable(),
  rewardHi: z.string().trim().max(200).optional().nullable(),
});
export type PrizeTier = z.infer<typeof prizeTierSchema>;

export const eligibilitySchema = z.object({
  audience: z.array(z.enum(['SCHOOL', 'EXAM'])).default([]),
  classLevels: z.array(z.number().int().min(1).max(12)).default([]),
  minAge: z.number().int().min(0).max(100).optional().nullable(),
  maxAge: z.number().int().min(0).max(100).optional().nullable(),
  /** Only students who picked one of these exams (e.g. SSC CGL aspirants). Empty = any exam. */
  examIds: z.array(z.string()).default([]),
  requiresVerifiedEmail: z.boolean().default(false),
});
export type Eligibility = z.infer<typeof eligibilitySchema>;

export const tournamentSchema = z
  .object({
    slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(80),
    titleEn: z.string().trim().min(3).max(120),
    titleHi: z.string().trim().max(120).optional().nullable(),
    descriptionEn: optionalText,
    descriptionHi: optionalText,
    rulesEn: optionalText,
    rulesHi: optionalText,
    scoringEn: optionalText,
    scoringHi: optionalText,
    refundPolicyEn: optionalText,
    refundPolicyHi: optionalText,
    examId: z.string().optional().nullable(),
    subjectId: z.string().optional().nullable(),
    chapterId: z.string().optional().nullable(),
    topicId: z.string().optional().nullable(),
    testId: z.string().optional().nullable(),
    eventCategory: z.enum(['STANDARD', 'DAILY_SUBJECT', 'WEEKLY_CHAMPIONSHIP', 'MONTHLY_OLYMPIAD', 'NATIONAL_MOCK', 'COLLEGE_CHAMPIONSHIP', 'INSTITUTION', 'TEAM', 'SEASON_FINAL']).default('STANDARD'),
    institutionName: z.string().trim().max(120).optional().nullable(),
    sponsorId: z.string().optional().nullable(),
    seasonId: z.string().optional().nullable(),
    isTeamEvent: z.boolean().default(false),
    teamSize: z.enum(['1vs1', '2vs2', '3vs3', '4vs4']).optional().nullable(),
    maxTeamSize: z.number().int().min(1).max(20).optional().nullable(),
    roomCount: z.number().int().min(1).max(200).default(1),
    refundOnTie: z.boolean().default(false),
    creatorUserId: z.string().optional().nullable(),
    format: z.enum(['MASS', 'KNOCKOUT', 'LEAGUE', 'DUEL']),
    entryMode: z.enum(['FREE', 'PAID']),
    entryFeePaise: z.number().int().min(0).default(0),
    platformFeePercent: z.number().min(0).max(100).default(0),
    rewardType: z.enum(['NONE', 'CASH', 'VOUCHER', 'SCHOLARSHIP', 'MERCHANDISE', 'MIXED']),
    fundingSource: z.enum(['PLATFORM', 'SPONSOR', 'ENTRY_FEES']),
    sponsorName: z.string().trim().max(120).optional().nullable(),
    prizeTiers: z.array(prizeTierSchema).max(50).default([]),
    maxParticipants: z.number().int().min(2).max(1_000_000),
    minParticipants: z.number().int().min(1).default(1),
    registrationOpensAt: isoDate,
    registrationClosesAt: isoDate,
    startsAt: isoDate,
    endsAt: isoDate,
    durationMinutes: z.number().int().min(1).max(600),
    questionCount: z.number().int().min(1).max(500),
    eligibility: eligibilitySchema.prefault({}),
    bannerColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#1E3A8A'),
    bannerImageUrl: z.string().max(500).optional().nullable(),
    featured: z.boolean().default(false),
    proctorMode: z.enum(['OFF', 'BASIC', 'AI', 'LIVE']).default('OFF'),
    proctorOptions: proctorOptionsSchema,
  })
  .superRefine((t, ctx) => {
    const order: [keyof typeof t, keyof typeof t][] = [
      ['registrationOpensAt', 'registrationClosesAt'],
      ['registrationClosesAt', 'startsAt'],
      ['startsAt', 'endsAt'],
    ];
    for (const [a, b] of order) {
      if (new Date(t[a] as string) > new Date(t[b] as string)) {
        ctx.addIssue({ code: 'custom', path: [b], message: `${String(b)} must be after ${String(a)}` });
      }
    }
    if (t.entryMode === 'FREE' && t.entryFeePaise !== 0) {
      ctx.addIssue({ code: 'custom', path: ['entryFeePaise'], message: 'Free tournaments have no entry fee' });
    }
    if (t.entryMode === 'PAID' && t.entryFeePaise <= 0) {
      ctx.addIssue({ code: 'custom', path: ['entryFeePaise'], message: 'Paid tournaments need an entry fee' });
    }
    if (t.minParticipants > t.maxParticipants) {
      ctx.addIssue({ code: 'custom', path: ['minParticipants'], message: 'Minimum exceeds capacity' });
    }
    const sorted = [...t.prizeTiers].sort((a, b) => a.fromRank - b.fromRank);
    let prev = 0;
    for (const tier of sorted) {
      if (tier.toRank < tier.fromRank) {
        ctx.addIssue({ code: 'custom', path: ['prizeTiers'], message: `Rank range ${tier.fromRank}-${tier.toRank} is invalid` });
      }
      if (tier.fromRank <= prev) {
        ctx.addIssue({ code: 'custom', path: ['prizeTiers'], message: 'Prize rank ranges overlap' });
      }
      prev = tier.toRank;
    }
  });
export type TournamentInput = z.infer<typeof tournamentSchema>;

export const tournamentTransitionSchema = z.object({
  to: z.enum([
    'DRAFT',
    'SCHEDULED',
    'REG_OPEN',
    'REG_CLOSED',
    'LIVE',
    'IN_REVIEW',
    'FINAL',
    'REWARDS_APPROVED',
    'CLOSED',
    'CANCELLED',
  ]),
  reason: z.string().trim().max(1000).optional(),
});

export const ruleChangeSchema = z.object({
  summaryEn: z.string().trim().min(3).max(1000),
  summaryHi: z.string().trim().max(1000).optional().nullable(),
});

// ---------- CMS ----------

export const bannerSchema = z.object({
  tagEn: z.string().trim().max(40).optional().nullable(),
  tagHi: z.string().trim().max(40).optional().nullable(),
  titleEn: z.string().trim().min(1).max(80),
  titleHi: z.string().trim().max(80).optional().nullable(),
  subtitleEn: z.string().trim().max(160).optional().nullable(),
  subtitleHi: z.string().trim().max(160).optional().nullable(),
  ctaEn: z.string().trim().max(30).optional().nullable(),
  ctaHi: z.string().trim().max(30).optional().nullable(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#F59E0B'),
  imageUrl: z.string().max(500).optional().nullable(),
  videoUrl: z.string().max(500).optional().nullable(),
  placement: z.enum(['HOME_CAROUSEL', 'EVENT_AD', 'HERO_CAROUSEL', 'STORE_CAROUSEL', 'EXAM_HUB']).optional(),
  interactiveOverlay: z
    .object({
      type: z.enum(['COUNTDOWN', 'CTA', 'PROGRESS']),
      config: z.record(z.string(), z.unknown()),
    })
    .optional()
    .nullable(),
  linkType: z.enum(['NONE', 'TOURNAMENT', 'EXAM', 'SERIES', 'URL']).default('NONE'),
  linkTarget: z.string().trim().max(500).optional().nullable(),
  examId: z.string().optional().nullable(),
  sortOrder: z.number().int().default(0),
  active: z.boolean().optional(),
  startsAt: isoDate.optional().nullable(),
  endsAt: isoDate.optional().nullable(),
});
export type BannerInput = z.infer<typeof bannerSchema>;

export const homeSectionUpdateSchema = z.object({
  sections: z
    .array(
      z.object({
        key: z.enum([
          'QUICK_ACTIONS',
          'CONTINUE_LEARNING',
          'MY_BOOKINGS',
          'WALLET_HIGHLIGHT',
          'POPULAR_EXAMS',
          'LIVE_TOURNAMENTS',
          'STAKE_DUELS',
          'TEST_SERIES_SPOTLIGHT',
          'DAILY_MISSIONS',
          'MISTAKES_REMINDER',
          'LEADERBOARD',
        ]),
        titleEn: z.string().trim().min(1).max(80),
        titleHi: z.string().trim().max(80).optional().nullable(),
        subtitleEn: z.string().trim().max(180).optional().nullable(),
        subtitleHi: z.string().trim().max(180).optional().nullable(),
        ctaLabelEn: z.string().trim().max(40).optional().nullable(),
        ctaLabelHi: z.string().trim().max(40).optional().nullable(),
        layoutVariant: z.enum(['AUTO', 'GRID', 'LIST', 'COMPACT', 'CAROUSEL']).default('AUTO'),
        maxItems: z.number().int().min(1).max(24).optional().nullable(),
        config: z.record(z.string(), z.unknown()).optional().nullable(),
        enabled: z.boolean(),
        sortOrder: z.number().int(),
      }),
    )
    .min(1),
});

export const userStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().min(3).max(1000),
});

// ---------- AI schemas (Coarena Model API) ----------

export const aiGenerateQuestionsSchema = z.object({
  examId: z.string().optional().nullable(),
  subjectId: z.string(),
  topicId: z.string().optional().nullable(),
  classLevel: z.number().int().min(1).max(12).optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).default('MEDIUM'),
  type: z.enum(['MCQ_SINGLE', 'MCQ_MULTI', 'NUMERIC']).default('MCQ_SINGLE'),
  count: z.number().int().min(1).max(10).default(3),
  instructions: z.string().trim().max(1000).optional().nullable(),
  language: z.enum(['EN', 'HI', 'BOTH']).default('BOTH'),
});
export type AiGenerateQuestionsInput = z.infer<typeof aiGenerateQuestionsSchema>;

export const aiEnhanceQuestionSchema = z.object({
  textEn: z.string().trim().min(1).max(20000),
  subjectName: z.string().optional().nullable(),
  topicName: z.string().optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
});
export type AiEnhanceQuestionInput = z.infer<typeof aiEnhanceQuestionSchema>;

export const aiExplainQuestionSchema = z.object({
  selectedLabel: z.string().optional().nullable(),
  language: z.enum(['EN', 'HI']).default('EN'),
});
export type AiExplainQuestionInput = z.infer<typeof aiExplainQuestionSchema>;

// ---------- Student Practice ----------

export const practiceSessionCreateSchema = z.object({
  mode: z.enum([
    'LEARN',
    'PRACTICE',
    'EXAM',
    'SPEED',
    'PYQ',
    'ADAPTIVE',
    'MISTAKE',
    'REVISION',
    'CUSTOM',
  ]),
  titleEn: z.string().trim().min(1).max(160).optional(),
  titleHi: z.string().trim().max(160).optional().nullable(),
  examId: z.string().optional().nullable(),
  subjectId: z.string().optional().nullable(),
  chapterId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  subtopicId: z.string().optional().nullable(),
  passageId: z.string().optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
  examYear: z.number().int().min(1980).max(2035).optional().nullable(),
  count: z.number().int().min(1).max(100).default(15),
  timeLimitSec: z.number().int().min(30).max(14400).optional().nullable(),
  includeSolved: z.boolean().default(false),
  onlyBookmarked: z.boolean().default(false),
  bilingualOnly: z.boolean().default(false),
  hasShortcut: z.boolean().default(false),
  language: z.enum(['EN', 'HI']).optional(),
});
export type PracticeSessionCreateInput = z.infer<typeof practiceSessionCreateSchema>;

export const practiceAnswerSubmitSchema = z.object({
  questionId: z.string().min(1),
  selectedLabels: z.array(z.string().trim().min(1).max(8)).max(6).default([]),
  numericValue: z.number().finite().optional().nullable(),
  skipped: z.boolean().default(false),
  hintsUsed: z.number().int().min(0).max(10).default(0),
  mistakeCategory: z.enum(['CONCEPTUAL', 'CALCULATION', 'MISREADING', 'GUESS', 'TIME_PRESSURE']).optional().nullable(),
  timeSpentSec: z.number().int().min(0).max(36000).default(0),
  bookmark: z.boolean().optional(),
});
export type PracticeAnswerSubmitInput = z.infer<typeof practiceAnswerSubmitSchema>;

// ---------- Compete Preferences & Configuration ----------

export const competePreferencesSchema = z.object({
  examId: z.string().optional().nullable(),
  subjectId: z.string().optional().nullable(),
  chapterId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  subtopicId: z.string().optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
  language: z.enum(['EN', 'HI', 'BILINGUAL']).default('EN'),
  format: z.enum([
    'QUICK_BATTLE',
    'EXAM_BATTLE',
    'SUBJECT_BATTLE',
    'CHAPTER_BATTLE',
    'TOPIC_BATTLE',
    'SPEED_BATTLE',
    'ACCURACY_BATTLE',
    'PYQ_BATTLE',
    'FRIEND_CHALLENGE',
    'DAILY_BATTLE',
    'GHOST_BATTLE',
  ]).default('QUICK_BATTLE'),
  questionCount: z.number().int().min(3).max(25).default(5),
});
export type CompetePreferencesInput = z.infer<typeof competePreferencesSchema>;

export const friendChallengeCreateSchema = z.object({
  examId: z.string().optional().nullable(),
  subjectId: z.string().optional().nullable(),
  chapterId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  subtopicId: z.string().optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
  language: z.enum(['EN', 'HI', 'BILINGUAL']).default('EN'),
  questionCount: z.number().int().min(3).max(20).optional(),
  ranked: z.boolean().optional(),
});
export type FriendChallengeCreateInput = z.infer<typeof friendChallengeCreateSchema>;

export const legalPolicyVersionSchema = z.object({
  policyKey: z.string().trim().min(2).max(80),
  jurisdiction: z.string().trim().toUpperCase().min(2).max(16).default('IN'),
  version: z.number().int().min(1).optional(),
  titleEn: z.string().trim().min(3).max(160),
  titleHi: z.string().trim().max(160).optional().nullable(),
  summaryEn: z.string().trim().min(3).max(2000),
  summaryHi: z.string().trim().max(2000).optional().nullable(),
  documentUrl: z.string().trim().max(500).optional().nullable(),
  documentHash: z.string().trim().max(128).optional().nullable(),
  rules: z.record(z.string(), z.unknown()).default({}),
  effectiveFrom: isoDate.optional().nullable(),
  effectiveTo: isoDate.optional().nullable(),
});
export type LegalPolicyVersionInput = z.infer<typeof legalPolicyVersionSchema>;

export const sponsorSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(60),
  name: z.string().trim().min(2).max(120),
  logoUrl: z.string().trim().max(500).optional().nullable(),
  websiteUrl: z.string().trim().max(500).optional().nullable(),
  contactEmail: z.string().trim().max(160).optional().nullable(),
  budgetPaise: z.number().int().min(0).default(0),
  active: z.boolean().default(true),
});
export type SponsorInput = z.infer<typeof sponsorSchema>;

export const dailyChallengeSchema = z.object({
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  titleEn: z.string().trim().min(3).max(140),
  titleHi: z.string().trim().max(140).optional().nullable(),
  descriptionEn: z.string().trim().max(500).optional().nullable(),
  descriptionHi: z.string().trim().max(500).optional().nullable(),
  examId: z.string().optional().nullable(),
  subjectId: z.string().optional().nullable(),
  chapterId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
  targetCount: z.number().int().min(1).max(20).default(1),
  metric: z.enum(['COMPLETE_BATTLES', 'WIN_BATTLES', 'CORRECT_ANSWERS']).default('COMPLETE_BATTLES'),
  minAccuracy: z.number().int().min(0).max(100).optional().nullable(),
  xpReward: z.number().int().min(0).max(1000).default(30),
  badgeLabelEn: z.string().trim().max(80).optional().nullable(),
  badgeLabelHi: z.string().trim().max(80).optional().nullable(),
  active: z.boolean().default(true),
});
export type DailyChallengeInput = z.infer<typeof dailyChallengeSchema>;

export const competeSeasonSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(60),
  nameEn: z.string().trim().min(3).max(120),
  nameHi: z.string().trim().max(120).optional().nullable(),
  startsAt: isoDate,
  endsAt: isoDate,
  active: z.boolean().default(true),
  rewardsConfig: z.record(z.string(), z.unknown()).default({}),
});
export type CompeteSeasonInput = z.infer<typeof competeSeasonSchema>;

export const cosmeticItemSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(60),
  category: z.enum(['FRAME', 'AVATAR_THEME', 'ENTRANCE', 'TITLE', 'TWI_COSTUME']),
  titleEn: z.string().trim().min(2).max(100),
  titleHi: z.string().trim().max(100).optional().nullable(),
  descriptionEn: z.string().trim().max(400).optional().nullable(),
  descriptionHi: z.string().trim().max(400).optional().nullable(),
  previewColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#F59E0B'),
  assetKey: z.string().trim().max(200).optional().nullable(),
  coinPrice: z.number().int().min(0).max(100_000).default(0),
  seasonId: z.string().optional().nullable(),
  isSeasonPass: z.boolean().default(false),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export type CosmeticItemInput = z.infer<typeof cosmeticItemSchema>;
