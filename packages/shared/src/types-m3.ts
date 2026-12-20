import type { AnswerSpec, ContentBlock, SolutionDetails } from './content-blocks';
import type {
  CosmeticCategory,
  Difficulty,
  DuelFormat,
  ErrorReportStatus,
  Language,
  MasteryLevel,
  MistakeCategory,
  PolicyApprovalStatus,
  PracticeMode,
  PracticeSessionStatus,
  QuestionRelationType,
  QuestionType,
  StoreLayoutVariant,
  StoreSectionKey,
  SyllabusNodeType,
  TestKind,
  TournamentEventCategory,
  TournamentStatus,
} from './enums';
import type { BannerDto, ExamDto, TournamentCardDto } from './types';

// ---------- Tests & attempts ----------

export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED';
export type AnswerKeyPolicy = 'ON_SUBMIT' | 'AFTER_WINDOW' | 'AFTER_FINAL' | 'NEVER';

export interface PaperOption {
  label: string;
  textEn: string;
  textHi: string | null;
  imageUrl?: string | null;
  contentBlocks?: ContentBlock[] | null;
}

export interface QuestionPassageDto {
  id: string;
  refId?: string | null;
  titleEn: string | null;
  titleHi: string | null;
  bodyEn: string;
  bodyHi: string | null;
  contentBlocks?: ContentBlock[] | null;
  contentBlocksHi?: ContentBlock[] | null;
  subjectId?: string | null;
}

export interface PaperQuestion {
  id: string;
  sectionId: string;
  type: QuestionType;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks?: ContentBlock[] | null;
  passageId?: string | null;
  passage?: QuestionPassageDto | null;
  expectedTimeSec?: number | null;
  options: PaperOption[];
  marks: number;
  negativeMarks: number;
}

export interface PaperSection {
  id: string;
  titleEn: string;
  titleHi: string | null;
}

export interface SavedAnswer {
  questionId: string;
  selectedLabels: string[];
  numericValue: number | null;
  markedForReview: boolean;
  timeSpentSec: number;
}

/** What the exam player receives. Never contains answers. */
export interface AttemptPaperDto {
  attemptId: string;
  testId: string;
  tournamentId: string | null;
  titleEn: string;
  titleHi: string | null;
  instructionsEn: string | null;
  instructionsHi: string | null;
  status: AttemptStatus;
  language: Language;
  allowLanguageSwitch: boolean;
  startedAt: string;
  deadlineAt: string;
  serverNow: string;
  /** False while the student is on the instructions screen: the timer has not started and `questions` is empty. */
  begun: boolean;
  questionCount: number;
  totalMarks: number;
  /** Length of the timed window, in minutes. */
  durationMinutes: number;
  sections: PaperSection[];
  questions: PaperQuestion[];
  answers: SavedAnswer[];
  /** Present when this attempt is proctored. */
  proctor: { mode: 'BASIC' | 'AI' | 'LIVE'; status: 'ACTIVE' | 'ENDED' | 'TERMINATED'; liveRequested: boolean; features: import('./proctoring').ProctorFeatures | null } | null;
}

export interface QuestionReview extends PaperQuestion {
  selectedLabels: string[];
  numericValue: number | null;
  isCorrect: boolean | null;
  marksAwarded: number;
  correctLabels: string[] | null;
  correctNumeric: number | null;
  solutionEn: string | null;
  solutionHi: string | null;
  solutionImageUrl?: string | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  misconceptionTags?: string[];
  answerSpec?: AnswerSpec | null;
}

export interface SectionScore {
  sectionId: string;
  titleEn: string;
  titleHi: string | null;
  score: number;
  maxScore: number;
  correct: number;
  wrong: number;
  skipped: number;
}

export interface AttemptResultDto {
  attemptId: string;
  testId: string;
  tournamentId: string | null;
  tournamentSlug: string | null;
  titleEn: string;
  titleHi: string | null;
  status: AttemptStatus;
  submittedAt: string | null;
  score: number;
  maxScore: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
  timeTakenSec: number;
  sections: SectionScore[];
  /** Null when the answer key is not released yet under the test's policy. */
  review: QuestionReview[] | null;
  answerKeyMessageEn: string | null;
  answerKeyMessageHi: string | null;
  xpEarned: number;
}

export interface TestCardDto {
  id: string;
  titleEn: string;
  titleHi: string | null;
  kind: string;
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  maxAttempts: number;
  attemptsUsed: number;
  locked: boolean;
  freePreview: boolean;
  inProgressAttemptId: string | null;
  lastAttempt: { id: string; score: number | null; maxScore: number | null; submittedAt: string | null } | null;
}

// ---------- Store ----------

export interface StoreSubjectRefDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
}

export interface StoreExamRefDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  icon: string;
  color: string;
}

export interface StoreActiveCouponDto {
  code: string;
  descriptionEn: string | null;
  percentOff: number | null;
  amountOffPaise: number | null;
  endsAt: string | null;
}

export interface SeriesReviewDto {
  id: string;
  userId: string;
  userName: string;
  rating: number;
  title: string | null;
  comment: string | null;
  verifiedPurchase: boolean;
  createdAt: string;
}

export interface SeriesDiscountEventSummaryDto {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  badgeEn: string | null;
  badgeHi: string | null;
  accentColor: string;
  bannerImageUrl: string | null;
  scopeType: 'ALL' | 'EXAM' | 'SELECTED';
  examId: string | null;
  discountType: 'PERCENT' | 'FLAT_PAISE';
  percentOff: number | null;
  amountOffPaise: number | null;
  stackWithCoupon: boolean;
  priority: number;
  startsAt: string;
  endsAt: string;
}

export interface SeriesCardDto {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  subtitleEn?: string | null;
  subtitleHi?: string | null;
  examName: { en: string; hi: string | null } | null;
  exam?: StoreExamRefDto | null;
  subjects?: StoreSubjectRefDto[];
  testKinds?: TestKind[];
  difficulty?: Difficulty | null;
  bilingual?: boolean;
  hasFreePreview?: boolean;
  freePreviewCount?: number;
  validityDays?: number;
  publishedAt?: string | null;
  isNew?: boolean;
  totalEnrollments?: number;
  recentEnrollments?: number;
  rating?: number | null;
  reviewCount?: number;
  bookmarked?: boolean;
  discountPercent?: number;
  savingsPaise?: number;
  basePricePaise?: number;
  activeDiscountEvent?: SeriesDiscountEventSummaryDto | null;
  activeCoupon?: StoreActiveCouponDto | null;
  matchReasonEn?: string | null;
  matchReasonHi?: string | null;
  pricePaise: number;
  mrpPaise: number | null;
  color: string;
  imageUrl: string | null;
  badgeEn: string | null;
  badgeHi: string | null;
  testCount: number;
  enrolled: boolean;
  featured: boolean;
}

export interface SeriesDetailDto extends SeriesCardDto {
  descriptionEn: string | null;
  descriptionHi: string | null;
  validityDays: number;
  features: { en: string; hi?: string | null }[];
  enrolledUntil: string | null;
  enrolledCount: number;
  tests: TestCardDto[];
  reviews?: SeriesReviewDto[];
  myReview?: SeriesReviewDto | null;
  availableCoupons?: StoreActiveCouponDto[];
}

export interface StoreCategoryTileDto extends ExamDto {
  seriesCount: number;
  preferred: boolean;
}

export interface StoreCollectionViewAllParams {
  examId?: string;
  subjectId?: string;
  pricing?: 'all' | 'free' | 'paid' | 'enrolled' | 'within_balance' | 'discounted' | 'sample_available';
  testKind?: TestKind;
  difficulty?: Difficulty;
  collectionSlug?: string;
  bookmarkedOnly?: boolean;
  sort?: 'featured' | 'relevance' | 'newest' | 'popular' | 'price_asc' | 'price_desc' | 'tests_desc' | 'discount_desc';
}

export interface StoreSectionFeedDto {
  key: StoreSectionKey | string;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  layoutVariant: StoreLayoutVariant | string;
  maxItems: number;
  items: SeriesCardDto[];
  collectionSlug?: string | null;
  badgeEn?: string | null;
  badgeHi?: string | null;
  accentColor?: string | null;
  viewAllParams?: StoreCollectionViewAllParams;
}

export interface StoreMarketplaceDto {
  walletBalanceCoins: number;
  walletEnabled: boolean;
  coinValuePaise: number;
  banners: BannerDto[];
  categories: StoreCategoryTileDto[];
  subjects: (StoreSubjectRefDto & { seriesCount: number })[];
  recentlyViewed: SeriesCardDto[];
  sections: StoreSectionFeedDto[];
  popularQueries: string[];
  activeCoupons: StoreActiveCouponDto[];
  totalSeriesCount: number;
  freeSeriesCount: number;
  bookmarkedCount: number;
  activeDiscountEvents?: (SeriesDiscountEventSummaryDto & { seriesCount: number })[];
}

export interface StoreCatalogPageDto {
  items: SeriesCardDto[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  facets: {
    exams: StoreCategoryTileDto[];
    subjects: (StoreSubjectRefDto & { seriesCount: number })[];
    testKinds: { kind: TestKind; count: number }[];
    difficulties: { difficulty: Difficulty; count: number }[];
    freeCount: number;
    paidCount: number;
    discountedCount: number;
    withinBalanceCount: number;
    sampleAvailableCount: number;
  };
}

// ---------- Orders ----------

export type OrderStatus = 'CREATED' | 'PENDING_REVIEW' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUND_PENDING' | 'REFUNDED';

export interface ManualUpiDto {
  utr: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewHours: number;
  reason?: string | null;
  instructions?: { upiId: string; payeeName: string; upiUrl: string; qrImage: string };
}

export interface OrderDto {
  id: string;
  receiptNo: string;
  kind: 'TOURNAMENT_ENTRY' | 'SERIES_PURCHASE' | 'COIN_TOPUP';
  descriptionEn: string;
  amountPaise: number;
  discountPaise: number;
  couponCode: string | null;
  status: OrderStatus;
  provider: string;
  providerPaymentId: string | null;
  paidAt: string | null;
  createdAt: string;
  manualUpi?: ManualUpiDto;
  refunds: { id: string; amountPaise: number; status: string; reason: string; createdAt: string }[];
}

/** Returned when an order needs payment. `provider` tells the app which checkout to open. */
export interface CheckoutDto {
  order: OrderDto;
  provider: 'MOCK' | 'RAZORPAY' | 'PAYTM' | 'MANUAL_UPI';
  providerOrderId: string | null;
  /** Hosted payment page to open (Razorpay Payment Link). */
  checkoutUrl: string | null;
  keyId?: string | null;
  currency?: string;
  amountPaise: number;
  /** Set when nothing is payable (free or 100% coupon): the purchase is already complete. */
  completed: boolean;
}

// ---------- Tournament participation & results ----------

export type RegistrationState = 'NONE' | 'PENDING_PAYMENT' | 'CONFIRMED' | 'WAITLISTED' | 'CANCELLED';

export interface TournamentSlotDto {
  id: string;
  slotNumber: number;
  side: 'A' | 'B' | null;
  userId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  teamName: string | null;
  status: 'AVAILABLE' | 'BOOKED' | 'CANCELLED';
  bookedAt: string | null;
  isMe?: boolean;
}

export interface TournamentRoomDto {
  id: string;
  roomNumber: number;
  title: string | null;
  teamSize: '1vs1' | '2vs2' | '3vs3' | '4vs4';
  playersPerSide: number;
  maxPlayers: number;
  bookedCount: number;
  sideACount: number;
  sideBCount: number;
  startsAt: string;
  status: 'OPEN' | 'READY' | 'LIVE' | 'COMPLETED' | 'CANCELLED';
  winnerSide: 'A' | 'B' | 'DRAW' | null;
  cancelReason: string | null;
  slots: TournamentSlotDto[];
  mySlot: { slotNumber: number; side: 'A' | 'B' | null; teamName: string | null } | null;
}

export interface MyTournamentStateDto {
  registration: {
    id: string;
    status: RegistrationState;
    orderId: string | null;
    createdAt: string;
    roomId?: string | null;
    slotNumber?: number | null;
    side?: 'A' | 'B' | null;
    teamName?: string | null;
  } | null;
  eligible: boolean;
  ineligibleReasonEn: string | null;
  ineligibleReasonHi: string | null;
  canRegister: boolean;
  canCancel: boolean;
  canStart: boolean;
  attempt: { id: string; status: AttemptStatus; score: number | null } | null;
  resultAvailable: boolean;
}

export interface LeaderboardRowDto {
  rank: number | null;
  userId: string;
  displayName: string;
  score: number;
  accuracy: number;
  timeTakenSec: number;
  disqualified: boolean;
  isMe: boolean;
}

export interface TournamentResultDto {
  tournamentId: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  status: TournamentStatus;
  resultStatus: 'LIVE' | 'PROVISIONAL' | 'FINAL' | 'NONE';
  refundOnTie?: boolean;
  tieDetected?: boolean;
  tieRefunded?: boolean;
  refundNote?: string | null;
  version: number | null;
  publishedAt: string | null;
  verifyUrl: string | null;
  appealDeadline: string | null;
  participants: number;
  leaderboard: LeaderboardRowDto[];
  me: (LeaderboardRowDto & {
    percentile: number | null;
    rewardEn: string | null;
    rewardHi: string | null;
    rewardPaise: number;
    rewardStatus: 'NONE' | 'ELIGIBLE' | 'APPROVED' | 'PAID' | 'WITHHELD';
    dqReason: string | null;
    attemptId: string;
  }) | null;
}

export interface MyTournamentRowDto {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  status: TournamentStatus;
  startsAt: string;
  endsAt: string;
  bannerColor: string;
  registrationStatus: RegistrationState;
  attemptStatus: AttemptStatus | null;
  rank: number | null;
  score: number | null;
}

// ---------- Engagement ----------

export interface MissionDto {
  id: string;
  titleEn: string;
  titleHi: string;
  target: number;
  progress: number;
  xp: number;
  done: boolean;
}

export interface NotificationDto {
  id: string;
  category?: string;
  titleEn: string;
  titleHi: string | null;
  bodyEn: string;
  bodyHi: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
}

export interface FaqDto {
  id: string;
  category: string;
  questionEn: string;
  questionHi: string | null;
  answerEn: string;
  answerHi: string | null;
}

export interface TicketDto {
  id: string;
  category: string;
  subject: string;
  status: 'OPEN' | 'ANSWERED' | 'CLOSED';
  createdAt: string;
  updatedAt: string;
  messages: { id: string; fromAdmin: boolean; body: string; createdAt: string }[];
}

export interface ContinueItemDto {
  kind: 'ATTEMPT' | 'SERIES';
  id: string;
  titleEn: string;
  titleHi: string | null;
  color: string;
  progress: number;
  total: number;
  attemptId: string | null;
  seriesSlug: string | null;
}

// ---------- Duels ----------

export interface DuelPlayerDto {
  /** Opaque id; synthetic ids keep bot identity indistinguishable from a player. */
  id: string;
  name: string;
  rating: number;
  color: string;
  tier: string;
  avatarUrl?: string | null;
  frameColor?: string | null;
  titleEn?: string | null;
  titleHi?: string | null;
  isProvisional?: boolean;
  side?: 'A' | 'B';
  slotNumber?: number;
  score?: number;
}

export interface DuelQuestionDto {
  index: number;
  total: number;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks?: ContentBlock[] | null;
  contentBlocksHi?: ContentBlock[] | null;
  passage?: QuestionPassageDto | null;
  type?: QuestionType;
  options: PaperOption[];
  endsAt: string;
  serverNow: string;
}

export interface DuelScoreDto {
  you: number;
  opponent: number;
}

export interface DuelPlayerRoundPointDto {
  pid: string;
  name: string;
  side: 'A' | 'B';
  points: number;
  totalScore: number;
  answered: boolean;
  correct: boolean;
}

export interface DuelQuestionResultDto {
  index: number;
  correctLabels: string[];
  yourLabels: string[];
  yourPoints: number;
  opponentLabels: string[];
  opponentPoints: number;
  scores: DuelScoreDto;
  teamScores?: { A: number; B: number };
  playerPoints?: DuelPlayerRoundPointDto[];
}

export interface PaidDuelSettlementDto {
  entryCoins: number;
  prizeCoins: number;
  feeCoins: number;
  netCoins: number;
  settledAt: string | null;
  outcomeType?: 'WIN' | 'LOSS' | 'DRAW_REFUND' | 'CANCEL_REFUND';
  reason?: string | null;
}

export interface DuelFinishedDto {
  duelId: string;
  outcome: 'WIN' | 'LOSS' | 'DRAW';
  scores: DuelScoreDto;
  ratingBefore: number;
  ratingAfter: number;
  subjectRatingBefore?: number | null;
  subjectRatingAfter?: number | null;
  subjectId?: string | null;
  subjectNameEn?: string | null;
  subjectNameHi?: string | null;
  xpEarned: number;
  isGhost?: boolean;
  ranked?: boolean;
  format?: DuelFormat | string;
  teamSize?: '1vs1' | '2vs2' | '3vs3' | '4vs4';
  yourSide?: 'A' | 'B';
  teammates?: DuelPlayerDto[];
  opponents?: DuelPlayerDto[];
  playerScores?: Array<{ pid: string; name: string; side: 'A' | 'B'; score: number; accuracyPct?: number }>;
  opponent: DuelPlayerDto;
  rematchAvailableUntil: string;
  paidSettlement?: PaidDuelSettlementDto | null;
}

export interface DuelProfileDto {
  rating: number;
  highestRating?: number;
  isProvisional?: boolean;
  tier: {
    name: string;
    nameHi: string;
    color: string;
    minRating?: number;
    nextName: string | null;
    nextNameHi?: string | null;
    nextAt: number | null;
    displayLabel?: string;
    displayLabelHi?: string;
    division?: string | null;
    progressPct?: number;
    divisionMinRating?: number;
    isTopCrown?: boolean;
  };
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak?: number;
  rank: number | null;
  subjectRatings?: CompeteSubjectRatingDto[];
}

export interface DuelHistoryDto {
  id: string;
  opponentName: string;
  opponentAvatarUrl?: string | null;
  outcome: 'WIN' | 'LOSS' | 'DRAW' | 'ABANDONED';
  yourScore: number;
  opponentScore: number;
  ratingChange: number;
  finishedAt: string | null;
  examId?: string | null;
  examNameEn?: string | null;
  subjectId?: string | null;
  subjectNameEn?: string | null;
  chapterId?: string | null;
  topicId?: string | null;
  topicNameEn?: string | null;
  format?: DuelFormat | string | null;
  isPaid?: boolean;
  isGhost?: boolean;
  ranked?: boolean;
  entryCoins?: number | null;
  prizeCoins?: number | null;
}

export interface DuelLeaderRowDto {
  rank: number;
  userId: string;
  name: string;
  avatarUrl?: string | null;
  frameColor?: string | null;
  titleEn?: string | null;
  titleHi?: string | null;
  rating: number;
  tier: string;
  displayTier?: string;
  tierColor: string;
  level?: number;
  wins: number;
  losses?: number;
  matchesPlayed?: number;
  isProvisional?: boolean;
  isMe: boolean;
}

// ---------- Practice & Syllabus ----------

export interface UserTopicMasteryDto {
  examId?: string | null;
  subjectId: string;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  masteryLevel?: MasteryLevel;
  attemptedCount: number;
  correctCount: number;
  accuracy: number;
  masteryScore: number;
  avgTimeSec?: number | null;
  streak: number;
  easeFactor?: number;
  intervalDays?: number;
  lastPracticedAt: string | null;
  nextReviewDueAt: string | null;
}

export interface SyllabusNodeDto {
  id: string;
  examId: string;
  parentId: string | null;
  nodeType: SyllabusNodeType;
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  titleEn: string;
  titleHi: string | null;
  officialCode: string | null;
  weightagePercent?: number | null;
  sortOrder: number;
  questionCount?: number;
  attemptedCount?: number;
  accuracy?: number | null;
  masteryScore?: number | null;
  masteryLevel?: MasteryLevel | null;
  children?: SyllabusNodeDto[];
}

export interface QuestionRelationDto {
  id: string;
  questionId: string;
  relatedQuestionId: string;
  relationType: QuestionRelationType;
  score: number;
  reason: string | null;
}

export interface QuestionErrorReportDto {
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
}

export interface PracticeSessionQuestionDto extends PaperQuestion {
  difficulty?: Difficulty;
  subjectNameEn?: string | null;
  chapterNameEn?: string | null;
  topicNameEn?: string | null;
  subtopicNameEn?: string | null;
  examYear?: number | null;
  paperName?: string | null;
  bookmarked?: boolean;
  selectedLabels?: string[];
  numericValue?: number | null;
  isCorrect?: boolean | null;
  skipped?: boolean;
  hintsUsed?: number;
  mistakeCategory?: MistakeCategory | null;
  correctLabels?: string[] | null;
  correctNumeric?: number | null;
  solutionEn?: string | null;
  solutionHi?: string | null;
  solutionImageUrl?: string | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  misconceptionTags?: string[];
  answerSpec?: AnswerSpec | null;
}

export interface PracticeSessionAnswerDto {
  questionId: string;
  selectedLabels: string[];
  numericValue: number | null;
  isCorrect: boolean | null;
  skipped?: boolean;
  hintsUsed?: number;
  mistakeCategory?: MistakeCategory | null;
  timeSpentSec: number;
  answeredAt: string;
}

export interface PracticeSessionDto {
  id: string;
  mode: PracticeMode;
  status: PracticeSessionStatus;
  titleEn: string;
  titleHi: string | null;
  examId: string | null;
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  difficulty: Difficulty | null;
  timeLimitSec: number | null;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  score: number;
  maxScore: number;
  accuracy: number;
  startedAt: string;
  completedAt: string | null;
  xpEarned?: number;
  answeredToday?: number;
  questions?: PracticeSessionQuestionDto[];
  answers?: PracticeSessionAnswerDto[];
}

export interface PracticeAnswerResultDto {
  sessionId: string;
  questionId: string;
  selectedLabels: string[];
  numericValue: number | null;
  isCorrect: boolean | null;
  skipped?: boolean;
  hintsUsed?: number;
  mistakeCategory?: MistakeCategory | null;
  correctLabels: string[] | null;
  correctNumeric: number | null;
  answerSpec?: AnswerSpec | null;
  solutionEn: string | null;
  solutionHi: string | null;
  solutionImageUrl?: string | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  misconceptionTags?: string[];
  mastery?: UserTopicMasteryDto | null;
}

export interface PracticeBrowseTopicDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  questionCount: number;
  attemptedCount: number;
  accuracy: number;
  masteryScore: number;
  masteryLevel?: MasteryLevel;
}

export interface PracticeBrowseChapterDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  questionCount: number;
  attemptedCount: number;
  accuracy: number;
  masteryScore: number;
  masteryLevel?: MasteryLevel;
  topics: PracticeBrowseTopicDto[];
}

export interface PracticeBrowseSubjectDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  displayNameEn?: string | null;
  displayNameHi?: string | null;
  questionCount: number;
  attemptedCount: number;
  accuracy: number;
  masteryScore: number;
  masteryLevel?: MasteryLevel;
  chapters: PracticeBrowseChapterDto[];
}

export interface PracticeWeakTopicDto {
  subjectId: string;
  subjectNameEn: string;
  chapterId: string | null;
  topicId: string | null;
  titleEn: string;
  titleHi: string | null;
  accuracy: number;
  masteryScore: number;
  masteryLevel?: MasteryLevel;
  attemptedCount: number;
  questionCount: number;
}

export interface PracticeBrowseDto {
  exams: ExamDto[];
  selectedExamId: string | null;
  subjects: PracticeBrowseSubjectDto[];
  weakTopics: PracticeWeakTopicDto[];
  dueRevisions: number;
  bookmarkCount: number;
  recentSessions: PracticeSessionDto[];
  pyqYears?: number[];
}

// ---------- Compete Hub DTOs ----------

export interface CompeteTaxonomyPreferenceDto {
  examId: string | null;
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  difficulty: Difficulty | null;
  language: 'EN' | 'HI' | 'BILINGUAL';
  format: DuelFormat;
  questionCount: number;
}

export interface CompeteTaxonomyNodeDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  availableCount: number;
}

export interface CompeteTaxonomyAvailabilityDto {
  eligibleCount: number;
  minRequired: number;
  ready: boolean;
  byDifficulty: { EASY: number; MEDIUM: number; HARD: number };
  byLanguage: { EN: number; HI: number; BILINGUAL: number };
  shortfallReasonEn: string | null;
  shortfallReasonHi: string | null;
  suggestedBroaderScope: {
    level: 'topic' | 'chapter' | 'subject' | 'exam';
    id: string | null;
    nameEn: string;
    nameHi: string | null;
    availableCount: number;
  } | null;
  exams: CompeteTaxonomyNodeDto[];
  subjects: CompeteTaxonomyNodeDto[];
  chapters: CompeteTaxonomyNodeDto[];
  topics: CompeteTaxonomyNodeDto[];
  subtopics: CompeteTaxonomyNodeDto[];
}

export interface CompeteSubjectRatingDto {
  subjectId: string;
  subjectSlug: string;
  subjectNameEn: string;
  subjectNameHi: string | null;
  rating: number;
  highestRating: number;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  matchesPlayed: number;
  isProvisional: boolean;
  tierName: string;
  tierNameHi: string;
  tierColor: string;
}

export interface CompeteRatingHistoryPointDto {
  id: string;
  duelId: string | null;
  subjectId: string | null;
  subjectNameEn: string | null;
  ratingBefore: number;
  ratingAfter: number;
  delta: number;
  reason: string;
  createdAt: string;
}

export interface CompeteDailyChallengeDto {
  id: string;
  dateKey: string;
  titleEn: string;
  titleHi: string | null;
  descriptionEn: string | null;
  descriptionHi: string | null;
  examId: string | null;
  subjectId: string | null;
  subjectNameEn: string | null;
  subjectNameHi: string | null;
  chapterId: string | null;
  topicId: string | null;
  difficulty: Difficulty | null;
  targetCount: number;
  metric: string;
  rewardXp: number;
  rewardTitleEn: string | null;
  rewardTitleHi: string | null;
  completedCount: number;
  completed: boolean;
  completedAt: string | null;
}

export interface CompeteWeeklyCrownDto {
  id: string;
  weekKey: string;
  subjectId: string;
  subjectNameEn: string;
  subjectNameHi: string | null;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  titleEn: string;
  titleHi: string | null;
  wins: number;
  matchesPlayed: number;
  accuracyPct: number;
  isMe: boolean;
}

export interface CompeteSeasonDto {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  startsAt: string;
  endsAt: string;
  active: boolean;
  passPriceCoins: number;
  certificateEnabled: boolean;
  myStanding: {
    rating: number;
    highestRating: number;
    wins: number;
    losses: number;
    draws: number;
    xp: number;
    hasSeasonPass: boolean;
    rank: number | null;
  } | null;
}

export interface CompeteCosmeticDto {
  id: string;
  slug: string;
  category: CosmeticCategory;
  titleEn: string;
  titleHi: string | null;
  descriptionEn: string | null;
  descriptionHi: string | null;
  previewColor: string | null;
  assetKey: string | null;
  priceCoins: number;
  seasonPassOnly: boolean;
  owned: boolean;
  equipped: boolean;
}

export interface CompeteRivalryDto {
  opponentUserId: string;
  opponentName: string;
  opponentAvatarUrl: string | null;
  opponentRating: number;
  matchesPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  lastDuelAt: string | null;
  subjectBreakdown: Record<string, { wins: number; losses: number; draws: number }>;
}

export interface CompeteActivityDto {
  activeDuel: {
    id: string;
    status: string;
    format: DuelFormat | string;
    isPaid: boolean;
    examNameEn: string | null;
    subjectNameEn: string | null;
    opponentName: string;
    startedAt: string | null;
  } | null;
  pendingChallenges: {
    id: string;
    inviteCode: string;
    format: DuelFormat | string;
    questionCount: number;
    difficulty: Difficulty | null;
    language: string;
    ranked: boolean;
    examNameEn: string | null;
    subjectNameEn: string | null;
    topicNameEn: string | null;
    expiresAt: string | null;
    createdAt: string;
  }[];
  activePaidRoom: {
    roomId: string;
    offerId: string;
    titleEn: string;
    status: string;
    teamSize?: '1vs1' | '2vs2' | '3vs3' | '4vs4';
    startsAt?: string | null;
    side?: 'A' | 'B';
    duelId: string | null;
    waitingUntil: string | null;
  } | null;
  upcomingRegisteredTournaments: {
    id: string;
    slug: string;
    titleEn: string;
    titleHi: string | null;
    status: TournamentStatus;
    startsAt: string;
    endsAt: string;
  }[];
  recentResults: DuelHistoryDto[];
}

export interface CompeteRecommendationDto {
  kind: 'FREE_PRACTICE' | 'SAMPLE_TEST' | 'TEST_SERIES' | 'ANALYTICS';
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  route: string;
  slug: string | null;
  priceCoins: number;
  seriesId?: string | null;
  subjectId?: string | null;
  topicId?: string | null;
  dismissKey: string;
}

export interface DuelResultQuestionReviewDto {
  index: number;
  questionId: string;
  type: QuestionType;
  textEn: string;
  textHi: string | null;
  imageUrl: string | null;
  contentBlocks?: ContentBlock[] | null;
  contentBlocksHi?: ContentBlock[] | null;
  passage?: QuestionPassageDto | null;
  options: PaperOption[];
  correctLabels: string[];
  correctNumeric?: number | null;
  yourLabels: string[];
  yourNumeric?: number | null;
  opponentLabels: string[];
  yourCorrect: boolean;
  opponentCorrect: boolean;
  yourPoints: number;
  opponentPoints: number;
  yourMs: number;
  opponentMs: number;
  solutionEn: string | null;
  solutionHi: string | null;
  solutionDetails?: SolutionDetails | null;
  subjectId: string | null;
  subjectNameEn: string | null;
  chapterId: string | null;
  chapterNameEn: string | null;
  topicId: string | null;
  topicNameEn: string | null;
  isRepeatedMistake: boolean;
}

export interface DuelResultDetailDto {
  duelId: string;
  status: string;
  format: DuelFormat | string;
  isPaid: boolean;
  isBot: boolean;
  isGhost: boolean;
  ranked: boolean;
  teamSize?: '1vs1' | '2vs2' | '3vs3' | '4vs4';
  yourSide?: 'A' | 'B';
  teammates?: DuelPlayerDto[];
  opponents?: DuelPlayerDto[];
  playerScores?: Array<{ pid: string; name: string; side: 'A' | 'B'; score: number; accuracyPct?: number }>;
  outcome: 'WIN' | 'LOSS' | 'DRAW' | 'ABANDONED';
  scores: DuelScoreDto;
  ratingBefore: number;
  ratingAfter: number;
  tierBefore?: string | null;
  tierAfter?: string | null;
  tierAfterColor?: string | null;
  divisionProgressPct?: number | null;
  demotionProtected?: boolean;
  subjectRatingBefore: number | null;
  subjectRatingAfter: number | null;
  xpEarned: number;
  accuracyPct: number;
  opponentAccuracyPct: number;
  avgResponseMs: number;
  opponentAvgResponseMs: number;
  correctCount: number;
  incorrectCount: number;
  skippedCount: number;
  exam: { id: string; nameEn: string; nameHi: string | null } | null;
  subject: { id: string; nameEn: string; nameHi: string | null } | null;
  chapter: { id: string; nameEn: string; nameHi: string | null } | null;
  topic: { id: string; nameEn: string; nameHi: string | null } | null;
  opponent: DuelPlayerDto & { userId?: string | null };
  weakTopics: {
    subjectId: string;
    subjectNameEn: string;
    chapterId: string | null;
    topicId: string | null;
    titleEn: string;
    titleHi: string | null;
    wrongCount: number;
    repeatedMistakeCount: number;
  }[];
  questions: DuelResultQuestionReviewDto[];
  paidSettlement: PaidDuelSettlementDto | null;
  recommendation: CompeteRecommendationDto | null;
  practiceSynced: boolean;
  rematchAvailableUntil: string | null;
  finishedAt: string | null;
}

export interface CompeteLeaderboardResponseDto {
  category: 'overall' | 'exam' | 'subject' | 'weekly' | 'seasonal' | 'friends' | 'institution';
  examId: string | null;
  subjectId: string | null;
  seasonId: string | null;
  qualificationMinMatches: number;
  resetAt: string | null;
  totalQualified: number;
  page: number;
  pageSize: number;
  items: DuelLeaderRowDto[];
  me: (DuelLeaderRowDto & { qualified: boolean; matchesNeeded: number }) | null;
}

export interface CompeteBootstrapDto {
  preferences: CompeteTaxonomyPreferenceDto;
  availability: CompeteTaxonomyAvailabilityDto;
  profile: DuelProfileDto;
  dailyChallenge: CompeteDailyChallengeDto | null;
  weeklyCrowns: CompeteWeeklyCrownDto[];
  activeSeason: CompeteSeasonDto | null;
  activity: CompeteActivityDto;
  rivalries: CompeteRivalryDto[];
  cosmetics: CompeteCosmeticDto[];
  eligibility: {
    quizBattleAllowed: boolean;
    quizBattleReasonEn: string | null;
    quizBattleReasonHi: string | null;
    stakeDuelAllowed: boolean;
    stakeDuelReasonEn: string | null;
    stakeDuelReasonHi: string | null;
    jurisdictionCode: string;
    ageVerified: boolean;
    isMinor: boolean;
  };
  wallet: {
    available: boolean;
    totalCoins: number | null;
    earnedCoins: number | null;
    purchasedCoins: number | null;
    promoCoins: number | null;
  };
  featuredTournament: TournamentCardDto | null;
}

export interface LegalPolicyVersionDto {
  id: string;
  policyKey: string;
  jurisdiction: string;
  version: number;
  status: PolicyApprovalStatus;
  titleEn: string;
  titleHi: string | null;
  summaryEn: string;
  summaryHi: string | null;
  documentUrl: string | null;
  documentHash: string | null;
  rules: Record<string, unknown>;
  effectiveFrom: string;
  effectiveTo: string | null;
  emergencyDisabled: boolean;
  emergencyReason: string | null;
  createdById: string | null;
  approvedById: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SponsorDto {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  websiteUrl: string | null;
  contactEmail: string | null;
  budgetPaise: number;
  spentPaise: number;
  active: boolean;
  createdAt: string;
}

export interface CompeteBiAnalyticsDto {
  windowDays: number;
  engagement: {
    competeVisitors: number;
    matchmakingAttempts: number;
    humanMatches: number;
    humanMatchRatePct: number;
    medianWaitMs: number;
    p95WaitMs: number;
    completedBattles: number;
    abandonedBattles: number;
    abandonmentRatePct: number;
    rematchRatePct: number;
    friendChallengesCreated: number;
    friendChallengesAccepted: number;
    dailyChallengeCompletions: number;
  };
  learning: {
    mistakeReviewsViewed: number;
    practiceSessionsFromCompete: number;
    poolShortageEvents: number;
  };
  commercialLedger: {
    cashCollectedPaise: number;
    recognizedPlatformRevenuePaise: number;
    outstandingCoinLiabilityPaise: number;
    promotionalExpensePaise: number;
    sponsorshipRevenuePaise: number;
    fulfillmentExpensePaise: number;
    paymentFeesPaise: number;
    refundsPaise: number;
    contributionMarginPaise: number;
    recommendationClicks: number;
    attributableSeriesRevenuePaise: number;
    sponsoredTournamentCount: number;
  };
}
