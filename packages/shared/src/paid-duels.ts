import { z } from 'zod';
import { eligibilitySchema } from './schemas';

export const DUEL_TEAM_SIZES = ['1vs1', '2vs2', '3vs3', '4vs4'] as const;
export type DuelTeamSize = (typeof DUEL_TEAM_SIZES)[number];

export const TEAM_SIZE_PLAYERS: Record<DuelTeamSize, number> = {
  '1vs1': 1,
  '2vs2': 2,
  '3vs3': 3,
  '4vs4': 4,
};

export function normalizeDuelTeamSize(value: unknown): DuelTeamSize {
  if (value === 2 || value === '2' || value === '2v2' || value === '2vs2' || value === 'DUO') return '2vs2';
  if (value === 3 || value === '3' || value === '3v3' || value === '3vs3' || value === 'TRIO') return '3vs3';
  if (value === 4 || value === '4' || value === '4v4' || value === '4vs4' || value === 'SQUAD') return '4vs4';
  return '1vs1';
}

export function teamSizeToPlayers(size?: DuelTeamSize | number | string | null): number {
  if (typeof size === 'number' && Number.isFinite(size)) {
    return Math.max(1, Math.min(4, Math.round(size)));
  }
  return TEAM_SIZE_PLAYERS[normalizeDuelTeamSize(size)];
}

export function playersToTeamSize(players?: number | null): DuelTeamSize {
  if (players === 2) return '2vs2';
  if (players === 3) return '3vs3';
  if (players === 4) return '4vs4';
  return '1vs1';
}

const teamName = z.string().trim().min(2).max(28);
const teamColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const paidDuelTeamRulesSchema = z.object({
  allowedVacancies: z.union([z.literal(0), z.literal(1)]).default(1),
  fillWithBots: z.boolean().default(false),
  teamAName: teamName.nullable().optional(),
  teamBName: teamName.nullable().optional(),
  teamAColor: teamColor.nullable().optional(),
  teamBColor: teamColor.nullable().optional(),
}).refine((rules) => !rules.teamAName || !rules.teamBName ||
  rules.teamAName.toLowerCase() !== rules.teamBName.toLowerCase(), { message: 'Choose different team names' });

export type PaidDuelTeamRules = z.infer<typeof paidDuelTeamRulesSchema>;
export type PaidDuelTeamIdentity = { name: string; color: string };

const optionalIsoDate = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid ISO date')
  .optional()
  .nullable();

/** In-app currency name; coins are never legal tender and are only redeemable through the rewards catalogue. */
export const paidDuelOfferSchema = z
  .object({
    categoryId: z.string().trim().min(1).optional().nullable(),
    titleEn: z.string().trim().min(3).max(80),
    titleHi: z.string().trim().max(80).optional().nullable(),
    examId: z.string().optional().nullable(),
    subjectId: z.string().optional().nullable(),
    chapterId: z.string().optional().nullable(),
    topicId: z.string().optional().nullable(),
    subtopicId: z.string().optional().nullable(),
    difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
    language: z.enum(['EN', 'HI', 'BILINGUAL']).optional().nullable(),
    format: z.string().max(40).optional().nullable(),
    teamSize: z.enum(DUEL_TEAM_SIZES).default('1vs1'),
    entryCoins: z.number().int().min(1).max(100_000),
    /** Total winner pool across the winning team (for 1vs1, what the single winner receives). Must be divisible by playersPerSide. */
    prizeCoins: z.number().int().min(0).max(800_000),
    questionCount: z.number().int().min(3).max(15),
    secondsPerQuestion: z.number().int().min(5).max(90),
    /** How many rooms to create in this batch. */
    rooms: z.number().int().min(1).max(200),
    /** Optional registration opening time (ISO string). Null/omitted = open immediately. */
    regOpensAt: optionalIsoDate,
    /** Scheduled opening time (ISO string). Null/omitted = instant on-demand rooms. */
    startsAt: optionalIsoDate,
    /** Optional stagger (minutes) between sequential rooms when startsAt is set. 0 = all rooms open at the exact same startsAt. */
    roomIntervalMinutes: z.number().int().min(0).max(1440).default(0),
    /** Optional minutes before startsAt to close joining. */
    registrationCutoffMinutes: z.number().int().min(0).max(120).default(0),
    teamRules: paidDuelTeamRulesSchema.optional(),
    /** Disabled by default so scheduled rooms auto-refund when only 1 contestant or incomplete teams remain. */
    autoReplenish: z.boolean().default(false),
    autoCadenceMinutes: z.number().int().min(5).max(1440).default(30),
    autoRoomCount: z.number().int().min(1).max(50).default(4),
    rulesEn: z.string().trim().max(2000).optional().nullable(),
    rulesHi: z.string().trim().max(2000).optional().nullable(),
    bannerColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
    eligibility: eligibilitySchema.prefault({}),
    status: z.enum(['DRAFT', 'LIVE']).default('DRAFT'),
  })
  .superRefine((o, ctx) => {
    const playersPerSide = TEAM_SIZE_PLAYERS[o.teamSize];
    const totalPool = o.entryCoins * playersPerSide * 2;
    if (o.prizeCoins > totalPool) {
      ctx.addIssue({
        code: 'custom',
        path: ['prizeCoins'],
        message: 'The prize cannot be more than all entries together',
      });
    }
    if (playersPerSide > 1 && o.prizeCoins % playersPerSide !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['prizeCoins'],
        message: `Prize pool must divide evenly among ${playersPerSide} winning players`,
      });
    }
  });
export type PaidDuelOfferInput = z.infer<typeof paidDuelOfferSchema>;

export const paidDuelOfferUpdateSchema = z.object({
  categoryId: z.string().trim().min(1).optional().nullable(),
  titleEn: z.string().trim().min(3).max(80).optional(),
  titleHi: z.string().trim().max(80).optional().nullable(),
  subjectId: z.string().optional().nullable(),
  chapterId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  subtopicId: z.string().optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
  language: z.enum(['EN', 'HI', 'BILINGUAL']).optional().nullable(),
  format: z.string().max(40).optional().nullable(),
  entryCoins: z.number().int().min(1).max(100_000).optional(),
  prizeCoins: z.number().int().min(0).max(800_000).optional(),
  questionCount: z.number().int().min(3).max(15).optional(),
  secondsPerQuestion: z.number().int().min(5).max(90).optional(),
  regOpensAt: optionalIsoDate,
  startsAt: optionalIsoDate,
  roomIntervalMinutes: z.number().int().min(0).max(1440).optional(),
  registrationCutoffMinutes: z.number().int().min(0).max(120).optional(),
  autoReplenish: z.boolean().optional(),
  autoCadenceMinutes: z.number().int().min(5).max(1440).optional(),
  autoRoomCount: z.number().int().min(1).max(50).optional(),
  rulesEn: z.string().trim().max(2000).optional().nullable(),
  rulesHi: z.string().trim().max(2000).optional().nullable(),
  bannerColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
  status: z.enum(['DRAFT', 'LIVE', 'PAUSED', 'CLOSED']).optional(),
  eligibility: eligibilitySchema.optional(),
  teamRules: paidDuelTeamRulesSchema.optional(),
  addRooms: z.number().int().min(1).max(200).optional(),
});
export type PaidDuelOfferUpdate = z.infer<typeof paidDuelOfferUpdateSchema>;

export const paidDuelBulkCreateSchema = z
  .object({
    categoryId: z.string().trim().min(1).optional().nullable(),
    titleEn: z.string().trim().min(3).max(80),
    titleHi: z.string().trim().max(80).optional().nullable(),
    examId: z.string().optional().nullable(),
    subjectId: z.string().optional().nullable(),
    chapterId: z.string().optional().nullable(),
    topicId: z.string().optional().nullable(),
    subtopicId: z.string().optional().nullable(),
    difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().nullable(),
    language: z.enum(['EN', 'HI', 'BILINGUAL']).optional().nullable(),
    format: z.string().max(40).optional().nullable(),
    /** One batch offer per selected mode (1vs1, 2vs2, 3vs3, 4vs4). */
    teamSizes: z.array(z.enum(DUEL_TEAM_SIZES)).min(1).max(4),
    entryCoins: z.number().int().min(1).max(100_000),
    /** Coins won by each winning teammate so multi-mode batches scale cleanly across 1vs1–4vs4. */
    prizePerWinnerCoins: z.number().int().min(0).max(200_000),
    questionCount: z.number().int().min(3).max(15),
    secondsPerQuestion: z.number().int().min(5).max(90),
    roomsPerOffer: z.number().int().min(1).max(50).default(3),
    startTimes: z.array(z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid ISO date')).max(24).optional(),
    regOpensAt: optionalIsoDate,
    firstStartAt: optionalIsoDate,
    windowCount: z.number().int().min(1).max(24).default(1),
    windowIntervalMinutes: z.number().int().min(5).max(1440).default(30),
    roomIntervalMinutes: z.number().int().min(0).max(1440).default(0),
    registrationCutoffMinutes: z.number().int().min(0).max(120).default(0),
    teamRules: paidDuelTeamRulesSchema.optional(),
    autoReplenish: z.boolean().default(false),
    autoCadenceMinutes: z.number().int().min(5).max(1440).default(30),
    autoRoomCount: z.number().int().min(1).max(50).default(4),
    rulesEn: z.string().trim().max(2000).optional().nullable(),
    rulesHi: z.string().trim().max(2000).optional().nullable(),
    bannerColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
    eligibility: eligibilitySchema.prefault({}),
    status: z.enum(['DRAFT', 'LIVE']).default('LIVE'),
  })
  .superRefine((o, ctx) => {
    if (o.prizePerWinnerCoins > o.entryCoins * 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['prizePerWinnerCoins'],
        message: 'Prize per winner cannot exceed 2x the entry coins',
      });
    }
  });
export type PaidDuelBulkCreateInput = z.infer<typeof paidDuelBulkCreateSchema>;

export const paidDuelJoinSeatSchema = z.object({
  expectedEntryCoins: z.number().int().min(1).max(100_000).optional(),
  expectedPrizeCoins: z.number().int().min(0).max(800_000).optional(),
  expectedStartsAt: optionalIsoDate,
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  confirmTerms: z.boolean().optional(),
  roomId: z.string().optional(),
  side: z.enum(['A', 'B']).optional(),
  slotNumber: z.number().int().min(1).max(8).optional(),
});
export type PaidDuelJoinSeatInput = z.infer<typeof paidDuelJoinSeatSchema>;

export const duelCategoryCreateSchema = z.object({
  slug: z.string().trim().min(2).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens').optional(),
  titleEn: z.string().trim().min(2).max(80),
  titleHi: z.string().trim().max(80).optional().nullable(),
  descriptionEn: z.string().trim().max(600).optional().nullable(),
  descriptionHi: z.string().trim().max(600).optional().nullable(),
  icon: z.string().trim().min(1).max(32).default('swords'),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#F59E0B'),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  visible: z.boolean().default(true),
  featured: z.boolean().default(false),
  examId: z.string().trim().min(1).optional().nullable(),
  subjectId: z.string().trim().min(1).optional().nullable(),
  chapterId: z.string().trim().min(1).optional().nullable(),
  topicId: z.string().trim().min(1).optional().nullable(),
  questionCount: z.number().int().min(3).max(60).default(10),
  secondsPerQuestion: z.number().int().min(5).max(180).default(20),
  matchDurationSec: z.number().int().min(30).max(10800).optional(),
  rulesEn: z.string().trim().max(2000).optional().nullable(),
  rulesHi: z.string().trim().max(2000).optional().nullable(),
  scoringRulesEn: z.string().trim().max(2000).optional().nullable(),
  scoringRulesHi: z.string().trim().max(2000).optional().nullable(),
  tiePolicyEn: z.string().trim().max(2000).optional().nullable(),
  tiePolicyHi: z.string().trim().max(2000).optional().nullable(),
  cancellationPolicyEn: z.string().trim().max(2000).optional().nullable(),
  cancellationPolicyHi: z.string().trim().max(2000).optional().nullable(),
  joiningRestrictionsEn: z.string().trim().max(2000).optional().nullable(),
  joiningRestrictionsHi: z.string().trim().max(2000).optional().nullable(),
  minParticipationNoteEn: z.string().trim().max(2000).optional().nullable(),
  minParticipationNoteHi: z.string().trim().max(2000).optional().nullable(),
  platformFeePercent: z.number().min(0).max(50).default(0),
  eligibility: eligibilitySchema.prefault({}),
});
export type DuelCategoryCreateInput = z.infer<typeof duelCategoryCreateSchema>;

export const duelCategoryUpdateSchema = duelCategoryCreateSchema.partial().extend({
  applyFeeToOpenOffers: z.boolean().optional(),
});
export type DuelCategoryUpdateInput = z.infer<typeof duelCategoryUpdateSchema>;

export const adminPaidDuelRoomUpdateSchema = z.object({
  title: z.string().trim().max(60).optional().nullable(),
  startsAt: optionalIsoDate,
  cancelReason: z.string().trim().max(200).optional(),
});
export type AdminPaidDuelRoomUpdateInput = z.infer<typeof adminPaidDuelRoomUpdateSchema>;

export interface DuelRoomSeatDto {
  slotNumber: number;
  side: 'A' | 'B';
  userId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  rating: number | null;
  isBot?: boolean;
  isMe?: boolean;
  joinedAt: string | null;
}

export interface PaidDuelRoomSummaryDto {
  id: string;
  seq: number;
  title?: string | null;
  status: string;
  lifecycleState?: DuelRoomLifecycleState;
  canJoin?: boolean;
  unavailableReason?: string | null;
  teamSize: DuelTeamSize;
  playersPerSide: number;
  maxPlayers: number;
  filledPlayers: number;
  sideACount: number;
  sideBCount: number;
  entryCoins: number;
  prizeCoins: number;
  prizePerWinnerCoins: number;
  startsAt: string | null;
  regOpensAt?: string | null;
  regClosesAt?: string | null;
  waitingUntil: string | null;
  readyBy: string | null;
  cancelledAt?: string | null;
  duelId: string | null;
  winnerSide?: 'A' | 'B' | 'DRAW' | null;
  cancelReason?: string | null;
  teams?: Record<'A' | 'B', PaidDuelTeamIdentity>;
  minimumHumans?: number;
  fillWithBots?: boolean;
  humanCounts?: Record<'A' | 'B', number>;
  projectedWinCoins?: Record<'A' | 'B', number>;
  departureCancels?: Record<'A' | 'B', boolean>;
  seats: DuelRoomSeatDto[];
  mySeat?: { side: 'A' | 'B'; slotNumber: number } | null;
}

export interface PaidDuelOfferDto {
  id: string;
  categoryId?: string | null;
  titleEn: string;
  titleHi: string | null;
  teamSize: DuelTeamSize;
  playersPerSide: number;
  entryCoins: number;
  prizeCoins: number;
  prizePerWinnerCoins: number;
  feeCoins: number;
  questionCount: number;
  secondsPerQuestion: number;
  startsAt: string | null;
  nextStartsAt: string | null;
  roomIntervalMinutes: number;
  registrationCutoffMinutes: number;
  teamRules?: PaidDuelTeamRules;
  autoReplenish?: boolean;
  autoCadenceMinutes?: number;
  autoRoomCount?: number;
  rulesEn?: string | null;
  rulesHi?: string | null;
  bannerColor?: string | null;
  examName: { en: string; hi: string } | null;
  subjectId?: string | null;
  subjectName?: { en: string; hi: string | null } | null;
  chapterId?: string | null;
  topicId?: string | null;
  topicName?: { en: string; hi: string | null } | null;
  subtopicId?: string | null;
  difficulty?: string | null;
  language?: string | null;
  format?: string | null;
  openRooms: number;
  waitingRooms: number;
  playingRooms: number;
  finishedRooms: number;
  cancelledRooms: number;
  eligible: boolean;
  ineligibleReasonEn: string | null;
  ineligibleReasonHi: string | null;
  /** The room this student is currently in for this offer, if any. */
  myRoom: {
    id: string;
    seq: number;
    status: 'WAITING' | 'MATCHED' | 'ACTIVE';
    duelId: string | null;
    waitingUntil: string | null;
    startsAt: string | null;
    side: 'A' | 'B';
    slotNumber: number;
  } | null;
  /** Individual rooms inside this arena batch so players can inspect timing, slots and pick a seat. */
  roomsList: PaidDuelRoomSummaryDto[];
}

export interface PaidDuelJoinResultDto {
  roomId: string;
  seq: number;
  status: 'WAITING' | 'MATCHED';
  teamSize: DuelTeamSize;
  side: 'A' | 'B';
  slotNumber: number;
  seatsFilled: number;
  seatsTotal: number;
  duelId: string | null;
  startsAt: string | null;
  waitingUntil: string | null;
  balanceAfter: number;
}

export interface AdminPaidDuelRoomDto {
  id: string;
  seq: number;
  title?: string | null;
  status: string;
  teamSize: DuelTeamSize;
  playersPerSide: number;
  playerA: string | null;
  playerB: string | null;
  winner: string | null;
  winnerSide: 'A' | 'B' | 'DRAW' | null;
  cancelReason: string | null;
  startsAt: string | null;
  waitingUntil: string | null;
  readyBy: string | null;
  duelId: string | null;
  scoreA?: number | null;
  scoreB?: number | null;
  teams?: Record<'A' | 'B', PaidDuelTeamIdentity>;
  seats: DuelRoomSeatDto[];
  isBot?: boolean;
}

export interface AdminPaidDuelOfferDto
  extends Omit<PaidDuelOfferDto, 'eligible' | 'ineligibleReasonEn' | 'ineligibleReasonHi' | 'myRoom' | 'roomsList'> {
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED';
  examId: string | null;
  eligibility: z.infer<typeof eligibilitySchema>;
  cancelledRooms: number;
  /** Coins currently held in escrow for waiting/playing rooms. */
  escrowCoins: number;
  /** Fees kept by the platform from finished rooms. */
  feesCoins: number;
  createdAt: string;
  rooms: AdminPaidDuelRoomDto[];
}

export interface CoinRewardsDto {
  enabled: boolean;
  daily: { cycleDay: number; rewards: number[]; claimable: boolean; claimedToday: boolean; streak: number; todayCoins: number };
  level: { level: number; xp: number; xpIntoLevel: number; xpForNext: number; progressPct: number };
  milestones: { days: number; coins: number; reached: boolean }[];
  earnedTodayCoins: number;
  dailyEarnCap: number;
}

/** Level n needs xpPerLevel × n(n−1)/2 total XP, so levels slow down gently. */
export function levelForXp(xp: number, xpPerLevel: number) {
  let level = 1;
  while (xp >= (xpPerLevel * (level + 1) * level) / 2) level++;
  const floor = (xpPerLevel * level * (level - 1)) / 2;
  const next = (xpPerLevel * (level + 1) * level) / 2;
  return { level, xpIntoLevel: xp - floor, xpForNext: next - floor, progressPct: Math.min(100, Math.round(((xp - floor) / (next - floor)) * 100)) };
}


export type DuelRoomLifecycleState =
  | 'UPCOMING'
  | 'REGISTRATION_OPEN'
  | 'REGISTRATION_CLOSED'
  | 'FULL'
  | 'PREPARING'
  | 'LIVE'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REFUNDED';

export interface StakeCategoryHeadlinePrizeDto {
  format: DuelTeamSize;
  teamSize: number;
  minTeamCoins: number;
  maxTeamCoins: number;
  perPlayerMinCoins: number;
  perPlayerMaxCoins: number;
  isTeamFormat: boolean;
}

export interface StakeFormatSummaryDto {
  teamSize: number;
  formatKey: DuelTeamSize;
  offerId: string;
  entryCoinsMin: number;
  entryCoinsMax: number;
  teamPrizeMin: number;
  teamPrizeMax: number;
  perPlayerPrizeMin: number;
  perPlayerPrizeMax: number;
  openRoomCount: number;
  fullRoomCount: number;
  upcomingRoomCount: number;
  liveRoomCount: number;
  totalRoomCount: number;
  seatsAvailable: number;
  nextStartsAt: string | null;
}

export interface StakeRoomInstanceDto extends PaidDuelRoomSummaryDto {
  offerId: string;
  categoryId: string;
  formatLabel: string;
  teamPrizeCoins: number;
  platformFeePercent: number;
  lifecycleState: DuelRoomLifecycleState;
  canJoin: boolean;
  unavailableReason: string | null;
  seatsRemaining: number;
  teamAFilled: number;
  teamBFilled: number;
  teamCapacity: number;
  allowBots: boolean;
}

export interface DuelCategorySummaryDto {
  id: string;
  slug: string;
  isVirtualOffer: boolean;
  titleEn: string;
  titleHi: string | null;
  descriptionEn: string | null;
  descriptionHi: string | null;
  icon: string;
  imageUrl: string | null;
  accentColor: string;
  sortOrder: number;
  visible: boolean;
  featured: boolean;
  examId: string | null;
  examName: { en: string; hi: string } | null;
  subjectId: string | null;
  subjectName: { en: string; hi: string | null } | null;
  chapterId: string | null;
  topicId: string | null;
  questionCount: number;
  secondsPerQuestion: number;
  matchDurationSec: number;
  platformFeePercent: number;
  formats: StakeFormatSummaryDto[];
  headlinePrize: StakeCategoryHeadlinePrizeDto | null;
  entryCoinsMin: number;
  entryCoinsMax: number;
  openRoomCount: number;
  fullRoomCount: number;
  upcomingRoomCount: number;
  liveRoomCount: number;
  completedRoomCount: number;
  totalRoomCount: number;
  totalSeatsAvailable: number;
  occupiedSeatsCount: number;
  totalSeatsCount: number;
  nextStartsAt: string | null;
  availabilityStatus: 'AVAILABLE' | 'FULL' | 'UPCOMING' | 'COMPLETED';
  eligible: boolean;
  ineligibleReasonEn: string | null;
  ineligibleReasonHi: string | null;
  myBookingCount: number;
}

export interface DuelCategoryRulesDto {
  generalEn: string | null;
  generalHi: string | null;
  scoringEn: string | null;
  scoringHi: string | null;
  tiePolicyEn: string | null;
  tiePolicyHi: string | null;
  cancellationPolicyEn: string | null;
  cancellationPolicyHi: string | null;
  joiningRestrictionsEn: string | null;
  joiningRestrictionsHi: string | null;
  minParticipationNoteEn: string | null;
  minParticipationNoteHi: string | null;
  platformFeePercent: number;
}

export interface DuelCategoryDetailDto {
  category: DuelCategorySummaryDto;
  rules: DuelCategoryRulesDto;
  rooms: StakeRoomInstanceDto[];
  wallet: {
    eligibleCoins: number;
    earnedCoins: number;
    purchasedCoins: number;
    entrySource: string;
    canAffordMinEntry: boolean;
  };
  serverNow: string;
}

export interface MyStakeBookingDto {
  bookingId: string;
  roomId: string;
  offerId: string;
  categoryId: string;
  categoryTitleEn: string;
  categoryTitleHi: string | null;
  roomTitle: string;
  roomSeq: number;
  duelId: string | null;
  teamSize: number;
  formatKey: DuelTeamSize;
  side: 'A' | 'B';
  slotNumber: number;
  entryCoins: number;
  teamPrizeCoins: number;
  perPlayerPrizeCoins: number;
  lifecycleState: DuelRoomLifecycleState;
  rawStatus: string;
  refundStatus: 'NONE' | 'REFUND_PENDING' | 'REFUNDED';
  cancelReason: string | null;
  startsAt: string | null;
  regClosesAt: string | null;
  readyBy: string | null;
  settledAt: string | null;
  bookedAt: string;
  canCancel: boolean;
  canJoinMatch: boolean;
  canViewResult: boolean;
  filledSeats: number;
  totalSeats: number;
  winnerSide: string | null;
  won: boolean | null;
}

export interface BookingReconcileDto {
  status: 'CONFIRMED' | 'PENDING' | 'FAILED' | 'NOT_FOUND';
  idempotencyKey: string;
  roomId?: string;
  categoryId?: string;
  seatId?: string;
  duelId?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  booking?: MyStakeBookingDto | null;
}

export interface AdminDuelCategoryDto {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  descriptionEn: string | null;
  descriptionHi: string | null;
  icon: string;
  imageUrl: string | null;
  accentColor: string;
  sortOrder: number;
  visible: boolean;
  featured: boolean;
  examId: string | null;
  examName: string | null;
  subjectId: string | null;
  subjectName: string | null;
  chapterId: string | null;
  topicId: string | null;
  questionCount: number;
  secondsPerQuestion: number;
  matchDurationSec: number;
  rulesEn: string | null;
  rulesHi: string | null;
  scoringRulesEn: string | null;
  scoringRulesHi: string | null;
  tiePolicyEn: string | null;
  tiePolicyHi: string | null;
  cancellationPolicyEn: string | null;
  cancellationPolicyHi: string | null;
  joiningRestrictionsEn: string | null;
  joiningRestrictionsHi: string | null;
  minParticipationNoteEn: string | null;
  minParticipationNoteHi: string | null;
  platformFeePercent: number;
  eligibility: z.infer<typeof eligibilitySchema>;
  createdAt: string;
  offerCount: number;
  activeOfferCount: number;
  totalRoomCount: number;
  openRoomCount: number;
  formats: DuelTeamSize[];
}
