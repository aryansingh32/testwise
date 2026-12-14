-- CreateEnum
CREATE TYPE "TournamentEventCategory" AS ENUM ('STANDARD', 'DAILY_SUBJECT', 'WEEKLY_CHAMPIONSHIP', 'MONTHLY_OLYMPIAD', 'NATIONAL_MOCK', 'COLLEGE_CHAMPIONSHIP', 'INSTITUTION', 'TEAM', 'SEASON_FINAL');

-- CreateEnum
CREATE TYPE "DuelFormat" AS ENUM ('QUICK_BATTLE', 'EXAM_BATTLE', 'SUBJECT_BATTLE', 'CHAPTER_BATTLE', 'TOPIC_BATTLE', 'SPEED_BATTLE', 'ACCURACY_BATTLE', 'PYQ_BATTLE', 'FRIEND_CHALLENGE', 'DAILY_BATTLE', 'GHOST_BATTLE');

-- CreateEnum
CREATE TYPE "PolicyApprovalStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'ARCHIVED', 'EMERGENCY_DISABLED');

-- CreateEnum
CREATE TYPE "CosmeticCategory" AS ENUM ('FRAME', 'AVATAR_THEME', 'ENTRANCE', 'TITLE', 'TWI_COSTUME');

-- AlterTable
ALTER TABLE "Duel" ADD COLUMN     "cancelledReason" TEXT,
ADD COLUMN     "chapterId" TEXT,
ADD COLUMN     "difficulty" "Difficulty",
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "format" "DuelFormat" NOT NULL DEFAULT 'QUICK_BATTLE',
ADD COLUMN     "ghostSourceDuelId" TEXT,
ADD COLUMN     "isGhost" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "language" "Language" NOT NULL DEFAULT 'EN',
ADD COLUMN     "practiceSyncedAt" TIMESTAMP(3),
ADD COLUMN     "questionSnapshots" JSONB,
ADD COLUMN     "ranked" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "seasonId" TEXT,
ADD COLUMN     "subjectId" TEXT,
ADD COLUMN     "subtopicId" TEXT,
ADD COLUMN     "topicId" TEXT,
ADD COLUMN     "topicMasterySyncedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "DuelAnswer" ADD COLUMN     "mistakeCategory" "MistakeCategory",
ADD COLUMN     "numericValue" DOUBLE PRECISION,
ADD COLUMN     "questionId" TEXT;

-- AlterTable
ALTER TABLE "DuelOffer" ADD COLUMN     "chapterId" TEXT,
ADD COLUMN     "difficulty" "Difficulty",
ADD COLUMN     "format" "DuelFormat" NOT NULL DEFAULT 'QUICK_BATTLE',
ADD COLUMN     "language" "Language",
ADD COLUMN     "subjectId" TEXT,
ADD COLUMN     "subtopicId" TEXT,
ADD COLUMN     "topicId" TEXT;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "chapterId" TEXT,
ADD COLUMN     "eventCategory" "TournamentEventCategory" NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "institutionName" TEXT,
ADD COLUMN     "isTeamEvent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "seasonId" TEXT,
ADD COLUMN     "sponsorId" TEXT,
ADD COLUMN     "topicId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "competePreferences" JSONB,
ADD COLUMN     "countryCode" TEXT NOT NULL DEFAULT 'IN',
ADD COLUMN     "equippedAvatarThemeId" TEXT,
ADD COLUMN     "equippedFrameId" TEXT,
ADD COLUMN     "equippedTitleId" TEXT,
ADD COLUMN     "equippedTwiCostumeId" TEXT,
ADD COLUMN     "highestDuelRating" INTEGER NOT NULL DEFAULT 1200,
ADD COLUMN     "institutionName" TEXT,
ADD COLUMN     "stateCode" TEXT;

-- CreateTable
CREATE TABLE "SubjectRating" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL DEFAULT 1200,
    "highestRating" INTEGER NOT NULL DEFAULT 1200,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
    "provisional" BOOLEAN NOT NULL DEFAULT true,
    "lastMatchAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubjectRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RatingHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "duelId" TEXT,
    "subjectId" TEXT,
    "seasonId" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'OVERALL',
    "ratingBefore" INTEGER NOT NULL,
    "ratingAfter" INTEGER NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'DUEL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RatingHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompeteSeason" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameHi" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "rewardsConfig" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompeteSeason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonStanding" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL DEFAULT 1200,
    "peakRating" INTEGER NOT NULL DEFAULT 1200,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "losses" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "xpEarned" INTEGER NOT NULL DEFAULT 0,
    "finalRank" INTEGER,
    "rewardsClaimed" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonStanding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FriendRivalry" (
    "id" TEXT NOT NULL,
    "userLowId" TEXT NOT NULL,
    "userHighId" TEXT NOT NULL,
    "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
    "lowWins" INTEGER NOT NULL DEFAULT 0,
    "highWins" INTEGER NOT NULL DEFAULT 0,
    "draws" INTEGER NOT NULL DEFAULT 0,
    "subjectBreakdown" JSONB NOT NULL DEFAULT '{}',
    "lastDuelId" TEXT,
    "lastPlayedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FriendRivalry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionExposure" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'DUEL',
    "wasCorrect" BOOLEAN,
    "exposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionExposure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyChallenge" (
    "id" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "descriptionEn" TEXT,
    "descriptionHi" TEXT,
    "examId" TEXT,
    "subjectId" TEXT,
    "chapterId" TEXT,
    "topicId" TEXT,
    "difficulty" "Difficulty",
    "targetCount" INTEGER NOT NULL DEFAULT 1,
    "metric" TEXT NOT NULL DEFAULT 'COMPLETE_BATTLES',
    "minAccuracy" INTEGER,
    "xpReward" INTEGER NOT NULL DEFAULT 25,
    "badgeLabelEn" TEXT,
    "badgeLabelHi" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyChallengeProgress" (
    "id" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),
    "xpAwarded" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyChallengeProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyTopicCrown" (
    "id" TEXT NOT NULL,
    "weekKey" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "matchesCount" INTEGER NOT NULL,
    "winsCount" INTEGER NOT NULL,
    "accuracy" DOUBLE PRECISION NOT NULL,
    "rating" INTEGER NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyTopicCrown_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CosmeticItem" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" "CosmeticCategory" NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "descriptionEn" TEXT,
    "descriptionHi" TEXT,
    "previewColor" TEXT,
    "assetKey" TEXT,
    "coinPrice" INTEGER NOT NULL DEFAULT 0,
    "seasonId" TEXT,
    "isSeasonPass" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CosmeticItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserCosmetic" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cosmeticId" TEXT NOT NULL,
    "acquiredVia" TEXT NOT NULL DEFAULT 'PURCHASE',
    "equipped" BOOLEAN NOT NULL DEFAULT false,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserCosmetic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sponsor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "logoUrl" TEXT,
    "websiteUrl" TEXT,
    "contactEmail" TEXT,
    "budgetPaise" INTEGER NOT NULL DEFAULT 0,
    "spentPaise" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sponsor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalPolicyVersion" (
    "id" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL DEFAULT 'IN',
    "policyKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PolicyApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "summaryEn" TEXT NOT NULL,
    "summaryHi" TEXT,
    "documentUrl" TEXT,
    "documentHash" TEXT,
    "rules" JSONB NOT NULL DEFAULT '{}',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "emergencyDisabled" BOOLEAN NOT NULL DEFAULT false,
    "emergencyReason" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalPolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchmakingQueueEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "examId" TEXT,
    "subjectId" TEXT,
    "chapterId" TEXT,
    "topicId" TEXT,
    "subtopicId" TEXT,
    "difficulty" "Difficulty",
    "language" "Language" NOT NULL DEFAULT 'EN',
    "format" "DuelFormat" NOT NULL DEFAULT 'QUICK_BATTLE',
    "rating" INTEGER NOT NULL,
    "subjectRating" INTEGER NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'SEARCHING',
    "replicaId" TEXT,

    CONSTRAINT "MatchmakingQueueEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SubjectRating_subjectId_rating_idx" ON "SubjectRating"("subjectId", "rating" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "SubjectRating_userId_subjectId_key" ON "SubjectRating"("userId", "subjectId");

-- CreateIndex
CREATE INDEX "RatingHistory_userId_createdAt_idx" ON "RatingHistory"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "RatingHistory_userId_subjectId_createdAt_idx" ON "RatingHistory"("userId", "subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CompeteSeason_slug_key" ON "CompeteSeason"("slug");

-- CreateIndex
CREATE INDEX "CompeteSeason_active_startsAt_endsAt_idx" ON "CompeteSeason"("active", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "SeasonStanding_seasonId_rating_idx" ON "SeasonStanding"("seasonId", "rating" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "SeasonStanding_seasonId_userId_key" ON "SeasonStanding"("seasonId", "userId");

-- CreateIndex
CREATE INDEX "FriendRivalry_userLowId_lastPlayedAt_idx" ON "FriendRivalry"("userLowId", "lastPlayedAt");

-- CreateIndex
CREATE INDEX "FriendRivalry_userHighId_lastPlayedAt_idx" ON "FriendRivalry"("userHighId", "lastPlayedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FriendRivalry_userLowId_userHighId_key" ON "FriendRivalry"("userLowId", "userHighId");

-- CreateIndex
CREATE INDEX "QuestionExposure_userId_exposedAt_idx" ON "QuestionExposure"("userId", "exposedAt");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionExposure_userId_questionId_key" ON "QuestionExposure"("userId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyChallenge_dateKey_key" ON "DailyChallenge"("dateKey");

-- CreateIndex
CREATE INDEX "DailyChallengeProgress_userId_completed_idx" ON "DailyChallengeProgress"("userId", "completed");

-- CreateIndex
CREATE UNIQUE INDEX "DailyChallengeProgress_challengeId_userId_key" ON "DailyChallengeProgress"("challengeId", "userId");

-- CreateIndex
CREATE INDEX "WeeklyTopicCrown_userId_awardedAt_idx" ON "WeeklyTopicCrown"("userId", "awardedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyTopicCrown_weekKey_subjectId_key" ON "WeeklyTopicCrown"("weekKey", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "CosmeticItem_slug_key" ON "CosmeticItem"("slug");

-- CreateIndex
CREATE INDEX "CosmeticItem_active_category_sortOrder_idx" ON "CosmeticItem"("active", "category", "sortOrder");

-- CreateIndex
CREATE INDEX "UserCosmetic_userId_equipped_idx" ON "UserCosmetic"("userId", "equipped");

-- CreateIndex
CREATE UNIQUE INDEX "UserCosmetic_userId_cosmeticId_key" ON "UserCosmetic"("userId", "cosmeticId");

-- CreateIndex
CREATE UNIQUE INDEX "Sponsor_slug_key" ON "Sponsor"("slug");

-- CreateIndex
CREATE INDEX "LegalPolicyVersion_jurisdiction_policyKey_status_idx" ON "LegalPolicyVersion"("jurisdiction", "policyKey", "status");

-- CreateIndex
CREATE INDEX "LegalPolicyVersion_status_effectiveFrom_idx" ON "LegalPolicyVersion"("status", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "LegalPolicyVersion_jurisdiction_policyKey_version_key" ON "LegalPolicyVersion"("jurisdiction", "policyKey", "version");

-- CreateIndex
CREATE UNIQUE INDEX "MatchmakingQueueEntry_userId_key" ON "MatchmakingQueueEntry"("userId");

-- CreateIndex
CREATE INDEX "MatchmakingQueueEntry_status_examId_subjectId_joinedAt_idx" ON "MatchmakingQueueEntry"("status", "examId", "subjectId", "joinedAt");

-- CreateIndex
CREATE INDEX "Duel_subjectId_createdAt_idx" ON "Duel"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "Duel_playerAId_playerBId_status_idx" ON "Duel"("playerAId", "playerBId", "status");

-- CreateIndex
CREATE INDEX "Duel_status_inviteCode_idx" ON "Duel"("status", "inviteCode");

-- CreateIndex
CREATE INDEX "Duel_mode_status_isGhost_createdAt_idx" ON "Duel"("mode", "status", "isGhost", "createdAt");

-- CreateIndex
CREATE INDEX "DuelAnswer_questionId_idx" ON "DuelAnswer"("questionId");

-- CreateIndex
CREATE INDEX "DuelOffer_examId_subjectId_status_idx" ON "DuelOffer"("examId", "subjectId", "status");

-- CreateIndex
CREATE INDEX "Tournament_eventCategory_status_startsAt_idx" ON "Tournament"("eventCategory", "status", "startsAt");

-- CreateIndex
CREATE INDEX "Tournament_examId_subjectId_status_idx" ON "Tournament"("examId", "subjectId", "status");

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Sponsor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "CompeteSeason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Duel" ADD CONSTRAINT "Duel_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Duel" ADD CONSTRAINT "Duel_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Duel" ADD CONSTRAINT "Duel_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Duel" ADD CONSTRAINT "Duel_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Duel" ADD CONSTRAINT "Duel_subtopicId_fkey" FOREIGN KEY ("subtopicId") REFERENCES "Subtopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Duel" ADD CONSTRAINT "Duel_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "CompeteSeason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelOffer" ADD CONSTRAINT "DuelOffer_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelOffer" ADD CONSTRAINT "DuelOffer_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelOffer" ADD CONSTRAINT "DuelOffer_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelOffer" ADD CONSTRAINT "DuelOffer_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DuelOffer" ADD CONSTRAINT "DuelOffer_subtopicId_fkey" FOREIGN KEY ("subtopicId") REFERENCES "Subtopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectRating" ADD CONSTRAINT "SubjectRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectRating" ADD CONSTRAINT "SubjectRating_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatingHistory" ADD CONSTRAINT "RatingHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatingHistory" ADD CONSTRAINT "RatingHistory_duelId_fkey" FOREIGN KEY ("duelId") REFERENCES "Duel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatingHistory" ADD CONSTRAINT "RatingHistory_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatingHistory" ADD CONSTRAINT "RatingHistory_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "CompeteSeason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonStanding" ADD CONSTRAINT "SeasonStanding_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "CompeteSeason"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonStanding" ADD CONSTRAINT "SeasonStanding_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FriendRivalry" ADD CONSTRAINT "FriendRivalry_userLowId_fkey" FOREIGN KEY ("userLowId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FriendRivalry" ADD CONSTRAINT "FriendRivalry_userHighId_fkey" FOREIGN KEY ("userHighId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionExposure" ADD CONSTRAINT "QuestionExposure_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionExposure" ADD CONSTRAINT "QuestionExposure_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyChallenge" ADD CONSTRAINT "DailyChallenge_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyChallenge" ADD CONSTRAINT "DailyChallenge_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyChallenge" ADD CONSTRAINT "DailyChallenge_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyChallenge" ADD CONSTRAINT "DailyChallenge_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyChallengeProgress" ADD CONSTRAINT "DailyChallengeProgress_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "DailyChallenge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyChallengeProgress" ADD CONSTRAINT "DailyChallengeProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyTopicCrown" ADD CONSTRAINT "WeeklyTopicCrown_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyTopicCrown" ADD CONSTRAINT "WeeklyTopicCrown_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CosmeticItem" ADD CONSTRAINT "CosmeticItem_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "CompeteSeason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserCosmetic" ADD CONSTRAINT "UserCosmetic_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserCosmetic" ADD CONSTRAINT "UserCosmetic_cosmeticId_fkey" FOREIGN KEY ("cosmeticId") REFERENCES "CosmeticItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchmakingQueueEntry" ADD CONSTRAINT "MatchmakingQueueEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

