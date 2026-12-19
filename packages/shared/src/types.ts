import type {
  Audience,
  BannerLinkType,
  EntryMode,
  ExamCategory,
  FundingSource,
  HomeSectionKey,
  Language,
  RewardType,
  TournamentEventCategory,
  TournamentFormat,
  TournamentStatus,
} from './enums';
import type { PrizeTier, Eligibility } from './schemas';

/** API response shapes consumed by the mobile app. */

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface MeDto {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  language: Language;
  audience: Audience | null;
  classLevel: number | null;
  board: string | null;
  targetYear?: number | null;
  dailyGoalQuestions?: number;
  dateOfBirth: string | null;
  isMinor: boolean;
  guardianConsent: boolean;
  onboarded: boolean;
  examIds: string[];
  streakDays: number;
  xp: number;
  createdAt: string;
}

export interface AuthResponse extends AuthTokens {
  user: MeDto;
}

export interface ExamDto {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  category: ExamCategory;
  icon: string;
  color: string;
}

export interface BannerDto {
  id: string;
  tagEn: string | null;
  tagHi: string | null;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  ctaEn: string | null;
  ctaHi: string | null;
  color: string;
  imageUrl: string | null;
  videoUrl: string | null;
  linkType: BannerLinkType;
  linkTarget: string | null;
  placement?: 'HOME_CAROUSEL' | 'EVENT_AD' | 'HERO_CAROUSEL' | 'STORE_CAROUSEL';
  sortOrder: number;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  interactiveOverlay?: {
    type: 'COUNTDOWN' | 'CTA' | 'PROGRESS';
    config: Record<string, unknown>;
  };
}

export interface EventAdDto extends Omit<BannerDto, 'placement'> {
  activeForMs: number;
  placement: 'EVENT_AD';
}

export interface TournamentCardDto {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  status: TournamentStatus;
  format: TournamentFormat;
  entryMode: EntryMode;
  entryFeePaise: number;
  rewardType: RewardType;
  prizePoolPaise: number;
  topRewardEn: string | null;
  topRewardHi: string | null;
  maxParticipants: number;
  participantCount: number;
  registrationOpensAt: string;
  registrationClosesAt: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  questionCount: number;
  bannerColor: string;
  bannerImageUrl: string | null;
  featured: boolean;
  proctorMode: 'OFF' | 'BASIC' | 'AI' | 'LIVE';
  proctorOptions?: Record<string, boolean>;
  exam: Pick<ExamDto, 'id' | 'slug' | 'nameEn' | 'nameHi'> | null;
  subject?: { id: string; slug: string; nameEn: string; nameHi: string | null } | null;
  chapter?: { id: string; slug: string; nameEn: string; nameHi: string | null } | null;
  topic?: { id: string; slug: string; nameEn: string; nameHi: string | null } | null;
  eventCategory?: TournamentEventCategory;
  fundingSource?: FundingSource;
  sponsorName?: string | null;
  sponsor?: { id: string; slug: string; nameEn: string; nameHi: string | null; logoUrl: string | null; taglineEn?: string | null; taglineHi?: string | null } | null;
  institutionName?: string | null;
  isTeamEvent?: boolean;
  teamSize?: '1vs1' | '2vs2' | '3vs3' | '4vs4' | null;
  maxTeamSize?: number | null;
  roomCount?: number;
  refundOnTie?: boolean;
  seasonId?: string | null;
  isRegistered?: boolean;
  myAttemptStatus?: string | null;
  myAttemptId?: string | null;
  myRoomId?: string | null;
  mySlotNumber?: number | null;
  mySide?: 'A' | 'B' | null;
}

export interface TournamentDetailDto extends TournamentCardDto {
  descriptionEn: string | null;
  descriptionHi: string | null;
  rulesEn: string | null;
  rulesHi: string | null;
  scoringEn: string | null;
  scoringHi: string | null;
  refundPolicyEn: string | null;
  refundPolicyHi: string | null;
  fundingSource: FundingSource;
  sponsorName: string | null;
  platformFeePercent: number;
  prizeTiers: PrizeTier[];
  minParticipants: number;
  eligibility: Eligibility;
  winnerCount: number;
  ruleChanges: { id: string; summaryEn: string; summaryHi: string | null; createdAt: string }[];
  publishedAt: string | null;
}

export interface HomeSectionDto {
  key: HomeSectionKey;
  titleEn: string;
  titleHi: string | null;
}

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  points: number;
  isMe: boolean;
}

export interface HomeDto {
  learning?: { answeredToday: number; dailyGoalQuestions: number; testsCompleted: number };
  banners: BannerDto[];
  heroCarousel?: BannerDto[];
  eventAds?: EventAdDto[];
  sections: HomeSectionDto[];
  stakeDuels?: import('./paid-duels').PaidDuelOfferDto[];
  myStakeBookings?: import('./paid-duels').MyStakeBookingDto[];
  serverNow?: string;
  tournaments: TournamentCardDto[];
  exams: ExamDto[];
  leaderboard: LeaderboardEntryDto[];
  continueLearning: import('./types-m3').ContinueItemDto[];
  missions: import('./types-m3').MissionDto[];
  unreadNotifications: number;
  xp: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
