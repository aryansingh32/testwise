// String enums shared by api, admin and mobile. Values must match the Prisma enums.

export const Language = { EN: 'EN', HI: 'HI' } as const;
export type Language = (typeof Language)[keyof typeof Language];

export const Audience = { SCHOOL: 'SCHOOL', EXAM: 'EXAM' } as const;
export type Audience = (typeof Audience)[keyof typeof Audience];

export const ExamCategory = { SCHOOL: 'SCHOOL', COMPETITIVE: 'COMPETITIVE' } as const;
export type ExamCategory = (typeof ExamCategory)[keyof typeof ExamCategory];

export const AdminRole = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  OPERATIONS: 'OPERATIONS',
  CONTENT: 'CONTENT',
  FINANCE: 'FINANCE',
  FRAUD: 'FRAUD',
  SUPPORT: 'SUPPORT',
  SECURITY: 'SECURITY',
  INCIDENT_COMMANDER: 'INCIDENT_COMMANDER',
  DATA_OFFICER: 'DATA_OFFICER',
} as const;
export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];

export const QuestionType = {
  MCQ_SINGLE: 'MCQ_SINGLE',
  MCQ_MULTI: 'MCQ_MULTI',
  NUMERIC: 'NUMERIC',
} as const;
export type QuestionType = (typeof QuestionType)[keyof typeof QuestionType];

export const Difficulty = { EASY: 'EASY', MEDIUM: 'MEDIUM', HARD: 'HARD' } as const;
export type Difficulty = (typeof Difficulty)[keyof typeof Difficulty];

export const QuestionStatus = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  RETIRED: 'RETIRED',
} as const;
export type QuestionStatus = (typeof QuestionStatus)[keyof typeof QuestionStatus];

export const TournamentStatus = {
  DRAFT: 'DRAFT',
  SCHEDULED: 'SCHEDULED',
  REG_OPEN: 'REG_OPEN',
  REG_CLOSED: 'REG_CLOSED',
  LIVE: 'LIVE',
  IN_REVIEW: 'IN_REVIEW',
  FINAL: 'FINAL',
  REWARDS_APPROVED: 'REWARDS_APPROVED',
  CLOSED: 'CLOSED',
  CANCELLED: 'CANCELLED',
} as const;
export type TournamentStatus = (typeof TournamentStatus)[keyof typeof TournamentStatus];

/** Allowed lifecycle transitions. Anything not listed is rejected by the API. */
export const TOURNAMENT_TRANSITIONS: Record<TournamentStatus, TournamentStatus[]> = {
  DRAFT: ['SCHEDULED', 'CANCELLED'],
  SCHEDULED: ['REG_OPEN', 'DRAFT', 'CANCELLED'],
  REG_OPEN: ['REG_CLOSED', 'CANCELLED'],
  REG_CLOSED: ['LIVE', 'REG_OPEN', 'CANCELLED'],
  LIVE: ['IN_REVIEW'],
  IN_REVIEW: ['FINAL'],
  FINAL: ['REWARDS_APPROVED', 'CLOSED'],
  REWARDS_APPROVED: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
};

/** Statuses visible to students. DRAFT is admin-only. */
export const PUBLIC_TOURNAMENT_STATUSES: TournamentStatus[] = [
  'SCHEDULED',
  'REG_OPEN',
  'REG_CLOSED',
  'LIVE',
  'IN_REVIEW',
  'FINAL',
  'REWARDS_APPROVED',
  'CLOSED',
  'CANCELLED',
];

export const TournamentFormat = {
  MASS: 'MASS',
  KNOCKOUT: 'KNOCKOUT',
  LEAGUE: 'LEAGUE',
  DUEL: 'DUEL',
} as const;
export type TournamentFormat = (typeof TournamentFormat)[keyof typeof TournamentFormat];

export const EntryMode = { FREE: 'FREE', PAID: 'PAID' } as const;
export type EntryMode = (typeof EntryMode)[keyof typeof EntryMode];

export const RewardType = {
  NONE: 'NONE',
  CASH: 'CASH',
  VOUCHER: 'VOUCHER',
  SCHOLARSHIP: 'SCHOLARSHIP',
  MERCHANDISE: 'MERCHANDISE',
  MIXED: 'MIXED',
} as const;
export type RewardType = (typeof RewardType)[keyof typeof RewardType];

export const FundingSource = {
  PLATFORM: 'PLATFORM',
  SPONSOR: 'SPONSOR',
  ENTRY_FEES: 'ENTRY_FEES',
} as const;
export type FundingSource = (typeof FundingSource)[keyof typeof FundingSource];

export const BannerLinkType = {
  NONE: 'NONE',
  TOURNAMENT: 'TOURNAMENT',
  EXAM: 'EXAM',
  SERIES: 'SERIES',
  URL: 'URL',
} as const;
export type BannerLinkType = (typeof BannerLinkType)[keyof typeof BannerLinkType];

export const BannerPlacement = {
  HOME_CAROUSEL: 'HOME_CAROUSEL',
  EVENT_AD: 'EVENT_AD',
  HERO_CAROUSEL: 'HERO_CAROUSEL',
  STORE_CAROUSEL: 'STORE_CAROUSEL',
  EXAM_HUB: 'EXAM_HUB',
} as const;
export type BannerPlacement = (typeof BannerPlacement)[keyof typeof BannerPlacement];

export const HomeSectionKey = {
  QUICK_ACTIONS: 'QUICK_ACTIONS',
  CONTINUE_LEARNING: 'CONTINUE_LEARNING',
  MY_BOOKINGS: 'MY_BOOKINGS',
  WALLET_HIGHLIGHT: 'WALLET_HIGHLIGHT',
  POPULAR_EXAMS: 'POPULAR_EXAMS',
  LIVE_TOURNAMENTS: 'LIVE_TOURNAMENTS',
  STAKE_DUELS: 'STAKE_DUELS',
  TEST_SERIES_SPOTLIGHT: 'TEST_SERIES_SPOTLIGHT',
  DAILY_MISSIONS: 'DAILY_MISSIONS',
  MISTAKES_REMINDER: 'MISTAKES_REMINDER',
  LEADERBOARD: 'LEADERBOARD',
} as const;
export type HomeSectionKey = (typeof HomeSectionKey)[keyof typeof HomeSectionKey];

export const StoreSectionKey = {
  STORE_PROMOS: 'STORE_PROMOS',
  SHOP_BY_EXAM: 'SHOP_BY_EXAM',
  RECENTLY_VIEWED: 'RECENTLY_VIEWED',
  RECOMMENDED: 'RECOMMENDED',
  TRENDING: 'TRENDING',
  BEST_OFFERS: 'BEST_OFFERS',
  WITHIN_BALANCE: 'WITHIN_BALANCE',
  FREE_PRACTICE: 'FREE_PRACTICE',
  NEW_RELEASES: 'NEW_RELEASES',
  SUBJECT_PATHWAYS: 'SUBJECT_PATHWAYS',
  CUSTOM_COLLECTIONS: 'CUSTOM_COLLECTIONS',
  BROWSE_ALL: 'BROWSE_ALL',
} as const;
export type StoreSectionKey = (typeof StoreSectionKey)[keyof typeof StoreSectionKey];

export const StoreLayoutVariant = {
  CAROUSEL: 'CAROUSEL',
  GRID_2COL: 'GRID_2COL',
  HORIZONTAL_LIST: 'HORIZONTAL_LIST',
  DEAL_GRID: 'DEAL_GRID',
  EXAM_GRID: 'EXAM_GRID',
  CATALOG: 'CATALOG',
} as const;
export type StoreLayoutVariant = (typeof StoreLayoutVariant)[keyof typeof StoreLayoutVariant];

export const StoreCollectionRuleType = {
  CURATED: 'CURATED',
  EXAM: 'EXAM',
  SUBJECT: 'SUBJECT',
  TEST_KIND: 'TEST_KIND',
  FREE: 'FREE',
  OFFERS: 'OFFERS',
} as const;
export type StoreCollectionRuleType = (typeof StoreCollectionRuleType)[keyof typeof StoreCollectionRuleType];

export const StoreDiscountScopeType = {
  ALL: 'ALL',
  EXAM: 'EXAM',
  SELECTED: 'SELECTED',
} as const;
export type StoreDiscountScopeType = (typeof StoreDiscountScopeType)[keyof typeof StoreDiscountScopeType];

export const StoreDiscountValueType = {
  PERCENT: 'PERCENT',
  FLAT_PAISE: 'FLAT_PAISE',
} as const;
export type StoreDiscountValueType = (typeof StoreDiscountValueType)[keyof typeof StoreDiscountValueType];

export type TestKind = 'TOURNAMENT' | 'PRACTICE' | 'MOCK' | 'SECTIONAL' | 'PREVIOUS_YEAR';

export const SyllabusNodeType = {
  SUBJECT: 'SUBJECT',
  CHAPTER: 'CHAPTER',
  TOPIC: 'TOPIC',
  SUBTOPIC: 'SUBTOPIC',
} as const;
export type SyllabusNodeType = (typeof SyllabusNodeType)[keyof typeof SyllabusNodeType];

export const ClassificationMethod = {
  SOURCE_METADATA: 'SOURCE_METADATA',
  RULE: 'RULE',
  AI: 'AI',
  HUMAN: 'HUMAN',
} as const;
export type ClassificationMethod = (typeof ClassificationMethod)[keyof typeof ClassificationMethod];

export const ClassificationStatus = {
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
} as const;
export type ClassificationStatus = (typeof ClassificationStatus)[keyof typeof ClassificationStatus];

export const AssetKind = {
  QUESTION: 'QUESTION',
  SOLUTION: 'SOLUTION',
  OPTION: 'OPTION',
  PASSAGE: 'PASSAGE',
} as const;
export type AssetKind = (typeof AssetKind)[keyof typeof AssetKind];

export const AssetStatus = {
  VERIFIED: 'VERIFIED',
  PENDING: 'PENDING',
  FAILED: 'FAILED',
} as const;
export type AssetStatus = (typeof AssetStatus)[keyof typeof AssetStatus];

export const TranslationStatus = {
  MISSING: 'MISSING',
  AI_DRAFT: 'AI_DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  REVIEWED: 'REVIEWED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;
export type TranslationStatus = (typeof TranslationStatus)[keyof typeof TranslationStatus];

export const LicenceStatus = {
  UNVERIFIED: 'UNVERIFIED',
  PENDING_REVIEW: 'PENDING_REVIEW',
  CLEARED: 'CLEARED',
  RESTRICTED: 'RESTRICTED',
  OWNED: 'OWNED',
} as const;
export type LicenceStatus = (typeof LicenceStatus)[keyof typeof LicenceStatus];

export const ImportJobStatus = {
  PENDING: 'PENDING',
  STAGING: 'STAGING',
  VALIDATING: 'VALIDATING',
  CLASSIFYING: 'CLASSIFYING',
  IMPORTING: 'IMPORTING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  PAUSED: 'PAUSED',
  ROLLED_BACK: 'ROLLED_BACK',
} as const;
export type ImportJobStatus = (typeof ImportJobStatus)[keyof typeof ImportJobStatus];

export const PracticeMode = {
  LEARN: 'LEARN',
  PRACTICE: 'PRACTICE',
  EXAM: 'EXAM',
  SPEED: 'SPEED',
  PYQ: 'PYQ',
  ADAPTIVE: 'ADAPTIVE',
  MISTAKE: 'MISTAKE',
  REVISION: 'REVISION',
  CUSTOM: 'CUSTOM',
} as const;
export type PracticeMode = (typeof PracticeMode)[keyof typeof PracticeMode];

export const PracticeSessionStatus = {
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  ABANDONED: 'ABANDONED',
} as const;
export type PracticeSessionStatus = (typeof PracticeSessionStatus)[keyof typeof PracticeSessionStatus];

export const MasteryLevel = {
  NOT_STARTED: 'NOT_STARTED',
  LEARNING: 'LEARNING',
  NEEDS_REVISION: 'NEEDS_REVISION',
  PROFICIENT: 'PROFICIENT',
  MASTERED: 'MASTERED',
} as const;
export type MasteryLevel = (typeof MasteryLevel)[keyof typeof MasteryLevel];

export const MistakeCategory = {
  CONCEPTUAL: 'CONCEPTUAL',
  CALCULATION: 'CALCULATION',
  MISREADING: 'MISREADING',
  GUESS: 'GUESS',
  TIME_PRESSURE: 'TIME_PRESSURE',
} as const;
export type MistakeCategory = (typeof MistakeCategory)[keyof typeof MistakeCategory];

export const QuestionRelationType = {
  SIMILAR: 'SIMILAR',
  PREREQUISITE: 'PREREQUISITE',
  SAME_CONCEPT_DIFFERENT_PATTERN: 'SAME_CONCEPT_DIFFERENT_PATTERN',
  PROGRESSIVE: 'PROGRESSIVE',
} as const;
export type QuestionRelationType = (typeof QuestionRelationType)[keyof typeof QuestionRelationType];

export const ErrorReportStatus = {
  OPEN: 'OPEN',
  TRIAGED: 'TRIAGED',
  FIXED: 'FIXED',
  DISMISSED: 'DISMISSED',
} as const;
export type ErrorReportStatus = (typeof ErrorReportStatus)[keyof typeof ErrorReportStatus];

export const DuelFormat = {
  QUICK_BATTLE: 'QUICK_BATTLE',
  EXAM_BATTLE: 'EXAM_BATTLE',
  SUBJECT_BATTLE: 'SUBJECT_BATTLE',
  CHAPTER_BATTLE: 'CHAPTER_BATTLE',
  TOPIC_BATTLE: 'TOPIC_BATTLE',
  SPEED_BATTLE: 'SPEED_BATTLE',
  ACCURACY_BATTLE: 'ACCURACY_BATTLE',
  PYQ_BATTLE: 'PYQ_BATTLE',
  FRIEND_CHALLENGE: 'FRIEND_CHALLENGE',
  DAILY_BATTLE: 'DAILY_BATTLE',
  GHOST_BATTLE: 'GHOST_BATTLE',
} as const;
export type DuelFormat = (typeof DuelFormat)[keyof typeof DuelFormat];

export const TournamentEventCategory = {
  STANDARD: 'STANDARD',
  DAILY_SUBJECT: 'DAILY_SUBJECT',
  WEEKLY_CHAMPIONSHIP: 'WEEKLY_CHAMPIONSHIP',
  MONTHLY_OLYMPIAD: 'MONTHLY_OLYMPIAD',
  NATIONAL_MOCK: 'NATIONAL_MOCK',
  COLLEGE_CHAMPIONSHIP: 'COLLEGE_CHAMPIONSHIP',
  INSTITUTION: 'INSTITUTION',
  TEAM: 'TEAM',
  SEASON_FINAL: 'SEASON_FINAL',
} as const;
export type TournamentEventCategory = (typeof TournamentEventCategory)[keyof typeof TournamentEventCategory];

export const PolicyApprovalStatus = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  ACTIVE: 'ACTIVE',
  ARCHIVED: 'ARCHIVED',
  EMERGENCY_DISABLED: 'EMERGENCY_DISABLED',
} as const;
export type PolicyApprovalStatus = (typeof PolicyApprovalStatus)[keyof typeof PolicyApprovalStatus];

export const CosmeticCategory = {
  FRAME: 'FRAME',
  AVATAR_THEME: 'AVATAR_THEME',
  ENTRANCE: 'ENTRANCE',
  TITLE: 'TITLE',
  TWI_COSTUME: 'TWI_COSTUME',
} as const;
export type CosmeticCategory = (typeof CosmeticCategory)[keyof typeof CosmeticCategory];
