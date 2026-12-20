-- CreateEnum
CREATE TYPE "NotebookSourceMode" AS ENUM ('PRACTICE', 'QUIZ_BATTLE', 'STAKE_DUEL', 'TEST_WAR', 'TEST_SERIES', 'MOCK', 'PYQ', 'MANUAL');

-- CreateEnum
CREATE TYPE "NotebookEntryStatus" AS ENUM ('UNRESOLVED', 'NEEDS_REVIEW', 'MASTERED');

-- AlterEnum
ALTER TYPE "BannerPlacement" ADD VALUE 'EXAM_HUB';

-- DropForeignKey
ALTER TABLE "PetEvent" DROP CONSTRAINT "PetEvent_userId_fkey";

-- DropForeignKey
ALTER TABLE "PetPreference" DROP CONSTRAINT "PetPreference_userId_fkey";

-- DropForeignKey
ALTER TABLE "PetTutorialHistory" DROP CONSTRAINT "PetTutorialHistory_userId_fkey";

-- AlterTable
ALTER TABLE "Banner" ADD COLUMN     "examId" TEXT;

-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "descriptionEn" TEXT,
ADD COLUMN     "descriptionHi" TEXT,
ADD COLUMN     "featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "heroColor" TEXT,
ADD COLUMN     "hubConfig" JSONB,
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "taglineEn" TEXT,
ADD COLUMN     "taglineHi" TEXT;

-- AlterTable
ALTER TABLE "HomeSection" ADD COLUMN     "config" JSONB,
ADD COLUMN     "ctaLabelEn" TEXT,
ADD COLUMN     "ctaLabelHi" TEXT,
ADD COLUMN     "layoutVariant" TEXT NOT NULL DEFAULT 'AUTO',
ADD COLUMN     "maxItems" INTEGER,
ADD COLUMN     "subtitleEn" TEXT,
ADD COLUMN     "subtitleHi" TEXT;

-- AlterTable
ALTER TABLE "PetState" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "NotebookEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "chapterKey" TEXT NOT NULL,
    "customSection" TEXT,
    "sourceMode" "NotebookSourceMode" NOT NULL,
    "examId" TEXT,
    "subjectId" TEXT,
    "chapterId" TEXT,
    "topicId" TEXT,
    "subtopicId" TEXT,
    "mistakeCategory" "MistakeCategory",
    "status" "NotebookEntryStatus" NOT NULL DEFAULT 'UNRESOLVED',
    "bookmarked" BOOLEAN NOT NULL DEFAULT false,
    "highlighted" BOOLEAN NOT NULL DEFAULT false,
    "personalNote" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "wrongCount" INTEGER NOT NULL DEFAULT 1,
    "reattemptCount" INTEGER NOT NULL DEFAULT 0,
    "reattemptCorrectCount" INTEGER NOT NULL DEFAULT 0,
    "lastWrongAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReviewedAt" TIMESTAMP(3),
    "masteredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotebookEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotebookOccurrence" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceRefId" TEXT NOT NULL,
    "sourceMode" "NotebookSourceMode" NOT NULL,
    "sourceLabelEn" TEXT NOT NULL,
    "sourceLabelHi" TEXT,
    "examId" TEXT,
    "selectedLabels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "numericValue" DOUBLE PRECISION,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "mistakeCategory" "MistakeCategory",
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotebookOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotebookUserState" (
    "userId" TEXT NOT NULL,
    "lastChapterKey" TEXT,
    "lastEntryId" TEXT,
    "lastFilters" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotebookUserState_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "NotebookEntry_userId_status_lastWrongAt_idx" ON "NotebookEntry"("userId", "status", "lastWrongAt");

-- CreateIndex
CREATE INDEX "NotebookEntry_userId_examId_status_idx" ON "NotebookEntry"("userId", "examId", "status");

-- CreateIndex
CREATE INDEX "NotebookEntry_userId_subjectId_chapterId_idx" ON "NotebookEntry"("userId", "subjectId", "chapterId");

-- CreateIndex
CREATE INDEX "NotebookEntry_userId_sourceMode_idx" ON "NotebookEntry"("userId", "sourceMode");

-- CreateIndex
CREATE UNIQUE INDEX "NotebookEntry_userId_questionId_key" ON "NotebookEntry"("userId", "questionId");

-- CreateIndex
CREATE INDEX "NotebookOccurrence_entryId_occurredAt_idx" ON "NotebookOccurrence"("entryId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotebookOccurrence_entryId_sourceType_sourceRefId_key" ON "NotebookOccurrence"("entryId", "sourceType", "sourceRefId");

-- CreateIndex
CREATE INDEX "Banner_placement_active_examId_idx" ON "Banner"("placement", "active", "examId");

-- AddForeignKey
ALTER TABLE "Banner" ADD CONSTRAINT "Banner_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetPreference" ADD CONSTRAINT "PetPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetTutorialHistory" ADD CONSTRAINT "PetTutorialHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PetEvent" ADD CONSTRAINT "PetEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotebookEntry" ADD CONSTRAINT "NotebookEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotebookEntry" ADD CONSTRAINT "NotebookEntry_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotebookEntry" ADD CONSTRAINT "NotebookEntry_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotebookOccurrence" ADD CONSTRAINT "NotebookOccurrence_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "NotebookEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotebookOccurrence" ADD CONSTRAINT "NotebookOccurrence_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotebookUserState" ADD CONSTRAINT "NotebookUserState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
