-- Stake Duels flagship redesign: admin-configured Room Categories, optional scheduled regOpensAt,
-- individual room titles, cancellation timestamps, and idempotent booking attempt reconciliation.

-- AlterTable
ALTER TABLE "DuelOffer"
ADD COLUMN "categoryId" TEXT,
ADD COLUMN "regOpensAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "DuelRoom"
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "title" TEXT;

-- CreateTable
CREATE TABLE "DuelCategory" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "descriptionEn" TEXT,
    "descriptionHi" TEXT,
    "icon" TEXT NOT NULL DEFAULT 'swords',
    "imageUrl" TEXT,
    "accentColor" TEXT NOT NULL DEFAULT '#F59E0B',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "examId" TEXT,
    "subjectId" TEXT,
    "chapterId" TEXT,
    "topicId" TEXT,
    "questionCount" INTEGER NOT NULL DEFAULT 10,
    "secondsPerQuestion" INTEGER NOT NULL DEFAULT 20,
    "matchDurationSec" INTEGER NOT NULL DEFAULT 200,
    "rulesEn" TEXT,
    "rulesHi" TEXT,
    "scoringRulesEn" TEXT,
    "scoringRulesHi" TEXT,
    "tiePolicyEn" TEXT,
    "tiePolicyHi" TEXT,
    "cancellationPolicyEn" TEXT,
    "cancellationPolicyHi" TEXT,
    "joiningRestrictionsEn" TEXT,
    "joiningRestrictionsHi" TEXT,
    "minParticipationNoteEn" TEXT,
    "minParticipationNoteHi" TEXT,
    "platformFeePercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "eligibility" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DuelCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DuelBookingAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "expectedEntryCoins" INTEGER NOT NULL,
    "expectedPrizeCoins" INTEGER,
    "expectedStartsAt" TIMESTAMP(3),
    "side" TEXT,
    "slotNumber" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "seatId" TEXT,
    "duelId" TEXT,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DuelBookingAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DuelCategory_slug_key" ON "DuelCategory"("slug");
CREATE INDEX "DuelCategory_visible_sortOrder_idx" ON "DuelCategory"("visible", "sortOrder");
CREATE INDEX "DuelCategory_examId_subjectId_idx" ON "DuelCategory"("examId", "subjectId");

-- CreateIndex
CREATE INDEX "DuelBookingAttempt_userId_createdAt_idx" ON "DuelBookingAttempt"("userId", "createdAt");
CREATE INDEX "DuelBookingAttempt_roomId_status_idx" ON "DuelBookingAttempt"("roomId", "status");
CREATE UNIQUE INDEX "DuelBookingAttempt_userId_idempotencyKey_key" ON "DuelBookingAttempt"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "DuelOffer_categoryId_teamSize_status_idx" ON "DuelOffer"("categoryId", "teamSize", "status");

-- AddForeignKey
ALTER TABLE "DuelCategory" ADD CONSTRAINT "DuelCategory_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuelCategory" ADD CONSTRAINT "DuelCategory_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuelCategory" ADD CONSTRAINT "DuelCategory_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuelCategory" ADD CONSTRAINT "DuelCategory_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuelOffer" ADD CONSTRAINT "DuelOffer_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "DuelCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuelBookingAttempt" ADD CONSTRAINT "DuelBookingAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
