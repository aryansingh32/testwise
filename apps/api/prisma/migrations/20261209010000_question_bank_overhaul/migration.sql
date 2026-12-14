-- Non-destructive Question Bank Overhaul migration (Wave 1)
-- Preserves all existing taxonomy, question, test, series, duel, and attempt records.

-- ---------------------------------------------------------------- Enums

DO $$ BEGIN
    CREATE TYPE "SyllabusNodeType" AS ENUM ('SUBJECT', 'CHAPTER', 'TOPIC', 'SUBTOPIC');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ClassificationMethod" AS ENUM ('SOURCE_METADATA', 'RULE', 'AI', 'HUMAN');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ClassificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "AssetKind" AS ENUM ('QUESTION', 'SOLUTION', 'OPTION', 'PASSAGE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "AssetStatus" AS ENUM ('VERIFIED', 'PENDING', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "TranslationStatus" AS ENUM ('MISSING', 'AI_DRAFT', 'IN_REVIEW', 'REVIEWED', 'APPROVED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "LicenceStatus" AS ENUM ('UNVERIFIED', 'PENDING_REVIEW', 'CLEARED', 'RESTRICTED', 'OWNED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ImportJobStatus" AS ENUM ('PENDING', 'STAGING', 'VALIDATING', 'CLASSIFYING', 'IMPORTING', 'COMPLETED', 'FAILED', 'PAUSED', 'ROLLED_BACK');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "PracticeMode" AS ENUM ('LEARN', 'PRACTICE', 'EXAM', 'SPEED', 'PYQ', 'ADAPTIVE', 'MISTAKE', 'REVISION', 'CUSTOM');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "PracticeSessionStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'ABANDONED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "MasteryLevel" AS ENUM ('NOT_STARTED', 'LEARNING', 'NEEDS_REVISION', 'PROFICIENT', 'MASTERED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "MistakeCategory" AS ENUM ('CONCEPTUAL', 'CALCULATION', 'MISREADING', 'GUESS', 'TIME_PRESSURE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "QuestionRelationType" AS ENUM ('SIMILAR', 'PREREQUISITE', 'SAME_CONCEPT_DIFFERENT_PATTERN', 'PROGRESSIVE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ErrorReportStatus" AS ENUM ('OPEN', 'TRIAGED', 'FIXED', 'DISMISSED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ---------------------------------------------------------------- Existing Table Upgrades

ALTER TABLE "Topic" ADD COLUMN IF NOT EXISTS "chapterId" TEXT;
ALTER TABLE "Topic" ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "chapterId" TEXT;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "subtopicId" TEXT;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "passageId" TEXT;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "contentVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "contentBlocks" JSONB;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "solutionBlocks" JSONB;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "solutionDetails" JSONB;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "answerSpec" JSONB;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "canonicalHash" TEXT;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "canonicalQuestionId" TEXT;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "sourceDifficulty" "Difficulty";
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "estimatedDifficulty" "Difficulty";
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "empiricalDifficulty" "Difficulty";
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "difficultyConfidence" DOUBLE PRECISION;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "difficultySampleSize" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "expectedTimeSec" INTEGER;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "avgTimeSec" DOUBLE PRECISION;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "empiricalAccuracy" DOUBLE PRECISION;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "attemptCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "misconceptionTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "contentVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "licenceStatus" "LicenceStatus" NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "publishEligible" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "importJobId" TEXT;

-- Backfill existing approved seed questions so they remain publish-eligible.
UPDATE "Question"
SET
  "contentVerified" = true,
  "licenceStatus" = CASE
    WHEN "source" ILIKE '%Testwise original%' THEN 'OWNED'::"LicenceStatus"
    ELSE 'CLEARED'::"LicenceStatus"
  END,
  "publishEligible" = true,
  "sourceDifficulty" = "difficulty"
WHERE "status" = 'APPROVED';

ALTER TABLE "QuestionOption" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;
ALTER TABLE "QuestionOption" ADD COLUMN IF NOT EXISTS "contentBlocks" JSONB;

ALTER TABLE "QuestionVersion" ADD COLUMN IF NOT EXISTS "reason" TEXT;
ALTER TABLE "QuestionVersion" ADD COLUMN IF NOT EXISTS "changeKind" TEXT;

-- ---------------------------------------------------------------- Syllabus Hierarchy

CREATE TABLE IF NOT EXISTS "ExamSubject" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "displayNameEn" TEXT,
    "displayNameHi" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ExamSubject_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Chapter" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameHi" TEXT,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Chapter_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Subtopic" (
    "id" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameHi" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subtopic_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ExamSyllabusNode" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "parentId" TEXT,
    "nodeType" "SyllabusNodeType" NOT NULL,
    "subjectId" TEXT,
    "chapterId" TEXT,
    "topicId" TEXT,
    "subtopicId" TEXT,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "officialCode" TEXT,
    "weightagePercent" DOUBLE PRECISION,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ExamSyllabusNode_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------- Passages, Provenance, Assets, Classifications, Translations & Relations

CREATE TABLE IF NOT EXISTS "QuestionPassage" (
    "id" TEXT NOT NULL,
    "refId" TEXT,
    "titleEn" TEXT,
    "titleHi" TEXT,
    "bodyEn" TEXT NOT NULL,
    "bodyHi" TEXT,
    "contentBlocks" JSONB,
    "contentBlocksHi" JSONB,
    "subjectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionPassage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuestionClassification" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "examId" TEXT,
    "subjectId" TEXT NOT NULL,
    "chapterId" TEXT,
    "topicId" TEXT,
    "subtopicId" TEXT,
    "syllabusNodeId" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "method" "ClassificationMethod" NOT NULL DEFAULT 'SOURCE_METADATA',
    "evidence" TEXT,
    "status" "ClassificationStatus" NOT NULL DEFAULT 'VERIFIED',
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionClassification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuestionSource" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "examSlug" TEXT NOT NULL,
    "rawSubject" TEXT,
    "rawChapter" TEXT,
    "rawTopic" TEXT,
    "rawSubtopic" TEXT,
    "paperName" TEXT,
    "examYear" INTEGER,
    "shiftLabel" TEXT,
    "sourceUrl" TEXT,
    "sourceQuestionId" TEXT NOT NULL,
    "datasetName" TEXT,
    "datasetSha256" TEXT,
    "licenceName" TEXT,
    "licenceUrl" TEXT,
    "originalAnswerRaw" TEXT,
    "rawPayload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuestionAsset" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "optionId" TEXT,
    "passageId" TEXT,
    "kind" "AssetKind" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "sha256" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "byteSize" INTEGER NOT NULL DEFAULT 0,
    "storageKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "altText" TEXT,
    "status" "AssetStatus" NOT NULL DEFAULT 'VERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuestionTranslation" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "language" "Language" NOT NULL,
    "text" TEXT NOT NULL,
    "contentBlocks" JSONB,
    "optionsJson" JSONB,
    "solutionText" TEXT,
    "solutionBlocks" JSONB,
    "solutionDetails" JSONB,
    "status" "TranslationStatus" NOT NULL DEFAULT 'MISSING',
    "provider" TEXT,
    "model" TEXT,
    "sourceHash" TEXT NOT NULL,
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionTranslation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuestionRelation" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "relatedQuestionId" TEXT NOT NULL,
    "relationType" "QuestionRelationType" NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionRelation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuestionErrorReport" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "ErrorReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolutionNote" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionErrorReport_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------- Bulk Import Jobs & Staging

CREATE TABLE IF NOT EXISTS "ImportJob" (
    "id" TEXT NOT NULL,
    "sourceDir" TEXT NOT NULL,
    "jobType" TEXT NOT NULL DEFAULT 'BULK_V5',
    "status" "ImportJobStatus" NOT NULL DEFAULT 'PENDING',
    "totalItems" INTEGER NOT NULL DEFAULT 0,
    "processedItems" INTEGER NOT NULL DEFAULT 0,
    "createdItems" INTEGER NOT NULL DEFAULT 0,
    "updatedItems" INTEGER NOT NULL DEFAULT 0,
    "heldItems" INTEGER NOT NULL DEFAULT 0,
    "failedItems" INTEGER NOT NULL DEFAULT 0,
    "skippedItems" INTEGER NOT NULL DEFAULT 0,
    "checkpoint" JSONB,
    "summary" JSONB,
    "errorLog" JSONB,
    "createdById" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuestionStaging" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "disposition" TEXT NOT NULL,
    "reasons" TEXT[],
    "rawPayload" JSONB NOT NULL,
    "normalizedPayload" JSONB,
    "classificationPayload" JSONB,
    "questionId" TEXT,
    "errorMessage" TEXT,
    "status" TEXT NOT NULL DEFAULT 'STAGED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionStaging_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------- Student Practice & Mastery

CREATE TABLE IF NOT EXISTS "UserTopicMastery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "examId" TEXT,
    "subjectId" TEXT NOT NULL,
    "chapterId" TEXT,
    "topicId" TEXT,
    "subtopicId" TEXT,
    "masteryLevel" "MasteryLevel" NOT NULL DEFAULT 'NOT_STARTED',
    "masteryScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "attemptedCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "accuracy" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "avgTimeSec" DOUBLE PRECISION,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "easeFactor" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    "intervalDays" INTEGER NOT NULL DEFAULT 1,
    "lastPracticedAt" TIMESTAMP(3),
    "nextReviewDueAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserTopicMastery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PracticeSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" "PracticeMode" NOT NULL,
    "status" "PracticeSessionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "examId" TEXT,
    "subjectId" TEXT,
    "chapterId" TEXT,
    "topicId" TEXT,
    "subtopicId" TEXT,
    "difficulty" "Difficulty",
    "questionIds" TEXT[],
    "timeLimitSec" INTEGER,
    "config" JSONB NOT NULL DEFAULT '{}',
    "totalQuestions" INTEGER NOT NULL DEFAULT 0,
    "answeredCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "wrongCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticeSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PracticeAnswer" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "selectedLabels" TEXT[],
    "numericValue" DOUBLE PRECISION,
    "isCorrect" BOOLEAN,
    "mistakeCategory" "MistakeCategory",
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "hintsUsed" INTEGER NOT NULL DEFAULT 0,
    "timeSpentSec" INTEGER NOT NULL DEFAULT 0,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeAnswer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "UserQuestionBookmark" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserQuestionBookmark_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------- Indexes

CREATE INDEX IF NOT EXISTS "ExamSubject_examId_sortOrder_idx" ON "ExamSubject"("examId", "sortOrder");
CREATE INDEX IF NOT EXISTS "ExamSubject_subjectId_idx" ON "ExamSubject"("subjectId");
CREATE UNIQUE INDEX IF NOT EXISTS "ExamSubject_examId_subjectId_key" ON "ExamSubject"("examId", "subjectId");

CREATE INDEX IF NOT EXISTS "Chapter_subjectId_sortOrder_idx" ON "Chapter"("subjectId", "sortOrder");
CREATE UNIQUE INDEX IF NOT EXISTS "Chapter_subjectId_slug_key" ON "Chapter"("subjectId", "slug");

CREATE INDEX IF NOT EXISTS "Topic_chapterId_sortOrder_idx" ON "Topic"("chapterId", "sortOrder");

CREATE INDEX IF NOT EXISTS "Subtopic_topicId_sortOrder_idx" ON "Subtopic"("topicId", "sortOrder");
CREATE UNIQUE INDEX IF NOT EXISTS "Subtopic_topicId_slug_key" ON "Subtopic"("topicId", "slug");

CREATE INDEX IF NOT EXISTS "ExamSyllabusNode_examId_parentId_sortOrder_idx" ON "ExamSyllabusNode"("examId", "parentId", "sortOrder");
CREATE INDEX IF NOT EXISTS "ExamSyllabusNode_examId_nodeType_active_idx" ON "ExamSyllabusNode"("examId", "nodeType", "active");
CREATE INDEX IF NOT EXISTS "ExamSyllabusNode_subjectId_chapterId_topicId_subtopicId_idx" ON "ExamSyllabusNode"("subjectId", "chapterId", "topicId", "subtopicId");

CREATE UNIQUE INDEX IF NOT EXISTS "QuestionPassage_refId_key" ON "QuestionPassage"("refId");
CREATE INDEX IF NOT EXISTS "QuestionPassage_subjectId_idx" ON "QuestionPassage"("subjectId");

CREATE INDEX IF NOT EXISTS "Question_examId_subjectId_chapterId_topicId_idx" ON "Question"("examId", "subjectId", "chapterId", "topicId");
CREATE INDEX IF NOT EXISTS "Question_canonicalHash_idx" ON "Question"("canonicalHash");
CREATE INDEX IF NOT EXISTS "Question_canonicalQuestionId_idx" ON "Question"("canonicalQuestionId");
CREATE INDEX IF NOT EXISTS "Question_subjectId_chapterId_topicId_idx" ON "Question"("subjectId", "chapterId", "topicId");
CREATE INDEX IF NOT EXISTS "Question_subjectId_chapterId_topicId_difficulty_idx" ON "Question"("subjectId", "chapterId", "topicId", "difficulty");
CREATE INDEX IF NOT EXISTS "Question_publishEligible_status_idx" ON "Question"("publishEligible", "status");
CREATE INDEX IF NOT EXISTS "Question_importJobId_idx" ON "Question"("importJobId");
CREATE INDEX IF NOT EXISTS "Question_passageId_idx" ON "Question"("passageId");
CREATE INDEX IF NOT EXISTS "Question_textEn_fts_idx" ON "Question" USING GIN (to_tsvector('english', "textEn"));

CREATE INDEX IF NOT EXISTS "QuestionClassification_examId_subjectId_chapterId_topicId_idx" ON "QuestionClassification"("examId", "subjectId", "chapterId", "topicId");
CREATE INDEX IF NOT EXISTS "QuestionClassification_questionId_isPrimary_idx" ON "QuestionClassification"("questionId", "isPrimary");
CREATE INDEX IF NOT EXISTS "QuestionClassification_status_idx" ON "QuestionClassification"("status");

CREATE INDEX IF NOT EXISTS "QuestionSource_examSlug_examYear_idx" ON "QuestionSource"("examSlug", "examYear");
CREATE INDEX IF NOT EXISTS "QuestionSource_datasetName_idx" ON "QuestionSource"("datasetName");
CREATE UNIQUE INDEX IF NOT EXISTS "QuestionSource_questionId_sourceQuestionId_key" ON "QuestionSource"("questionId", "sourceQuestionId");

CREATE INDEX IF NOT EXISTS "QuestionAsset_questionId_kind_idx" ON "QuestionAsset"("questionId", "kind");
CREATE INDEX IF NOT EXISTS "QuestionAsset_sha256_idx" ON "QuestionAsset"("sha256");
CREATE INDEX IF NOT EXISTS "QuestionAsset_optionId_idx" ON "QuestionAsset"("optionId");
CREATE INDEX IF NOT EXISTS "QuestionAsset_passageId_idx" ON "QuestionAsset"("passageId");

CREATE INDEX IF NOT EXISTS "QuestionTranslation_language_status_idx" ON "QuestionTranslation"("language", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "QuestionTranslation_questionId_language_key" ON "QuestionTranslation"("questionId", "language");

CREATE INDEX IF NOT EXISTS "QuestionRelation_questionId_relationType_idx" ON "QuestionRelation"("questionId", "relationType");
CREATE INDEX IF NOT EXISTS "QuestionRelation_relatedQuestionId_idx" ON "QuestionRelation"("relatedQuestionId");
CREATE UNIQUE INDEX IF NOT EXISTS "QuestionRelation_questionId_relatedQuestionId_relationType_key" ON "QuestionRelation"("questionId", "relatedQuestionId", "relationType");

CREATE INDEX IF NOT EXISTS "QuestionErrorReport_questionId_status_idx" ON "QuestionErrorReport"("questionId", "status");
CREATE INDEX IF NOT EXISTS "QuestionErrorReport_status_createdAt_idx" ON "QuestionErrorReport"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "QuestionErrorReport_userId_createdAt_idx" ON "QuestionErrorReport"("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "ImportJob_status_createdAt_idx" ON "ImportJob"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "QuestionStaging_jobId_status_idx" ON "QuestionStaging"("jobId", "status");
CREATE INDEX IF NOT EXISTS "QuestionStaging_jobId_disposition_idx" ON "QuestionStaging"("jobId", "disposition");
CREATE UNIQUE INDEX IF NOT EXISTS "QuestionStaging_jobId_refId_key" ON "QuestionStaging"("jobId", "refId");

CREATE INDEX IF NOT EXISTS "UserTopicMastery_userId_subjectId_masteryScore_idx" ON "UserTopicMastery"("userId", "subjectId", "masteryScore");
CREATE INDEX IF NOT EXISTS "UserTopicMastery_userId_nextReviewDueAt_idx" ON "UserTopicMastery"("userId", "nextReviewDueAt");
CREATE INDEX IF NOT EXISTS "UserTopicMastery_userId_masteryLevel_idx" ON "UserTopicMastery"("userId", "masteryLevel");
CREATE UNIQUE INDEX IF NOT EXISTS "UserTopicMastery_userId_scopeKey_key" ON "UserTopicMastery"("userId", "scopeKey");

CREATE INDEX IF NOT EXISTS "PracticeSession_userId_status_startedAt_idx" ON "PracticeSession"("userId", "status", "startedAt");
CREATE INDEX IF NOT EXISTS "PracticeSession_userId_mode_startedAt_idx" ON "PracticeSession"("userId", "mode", "startedAt");

CREATE INDEX IF NOT EXISTS "PracticeAnswer_userId_questionId_idx" ON "PracticeAnswer"("userId", "questionId");
CREATE INDEX IF NOT EXISTS "PracticeAnswer_userId_isCorrect_idx" ON "PracticeAnswer"("userId", "isCorrect");
CREATE UNIQUE INDEX IF NOT EXISTS "PracticeAnswer_sessionId_questionId_key" ON "PracticeAnswer"("sessionId", "questionId");

CREATE INDEX IF NOT EXISTS "UserQuestionBookmark_userId_createdAt_idx" ON "UserQuestionBookmark"("userId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "UserQuestionBookmark_userId_questionId_key" ON "UserQuestionBookmark"("userId", "questionId");

-- ---------------------------------------------------------------- Foreign Keys

DO $$ BEGIN
    ALTER TABLE "ExamSubject" ADD CONSTRAINT "ExamSubject_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ExamSubject" ADD CONSTRAINT "ExamSubject_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Topic" ADD CONSTRAINT "Topic_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Subtopic" ADD CONSTRAINT "Subtopic_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ExamSyllabusNode" ADD CONSTRAINT "ExamSyllabusNode_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ExamSyllabusNode" ADD CONSTRAINT "ExamSyllabusNode_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ExamSyllabusNode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ExamSyllabusNode" ADD CONSTRAINT "ExamSyllabusNode_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ExamSyllabusNode" ADD CONSTRAINT "ExamSyllabusNode_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ExamSyllabusNode" ADD CONSTRAINT "ExamSyllabusNode_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ExamSyllabusNode" ADD CONSTRAINT "ExamSyllabusNode_subtopicId_fkey" FOREIGN KEY ("subtopicId") REFERENCES "Subtopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionPassage" ADD CONSTRAINT "QuestionPassage_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Question" ADD CONSTRAINT "Question_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Question" ADD CONSTRAINT "Question_subtopicId_fkey" FOREIGN KEY ("subtopicId") REFERENCES "Subtopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Question" ADD CONSTRAINT "Question_passageId_fkey" FOREIGN KEY ("passageId") REFERENCES "QuestionPassage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Question" ADD CONSTRAINT "Question_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Question" ADD CONSTRAINT "Question_canonicalQuestionId_fkey" FOREIGN KEY ("canonicalQuestionId") REFERENCES "Question"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionClassification" ADD CONSTRAINT "QuestionClassification_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionClassification" ADD CONSTRAINT "QuestionClassification_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionClassification" ADD CONSTRAINT "QuestionClassification_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionClassification" ADD CONSTRAINT "QuestionClassification_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionClassification" ADD CONSTRAINT "QuestionClassification_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionClassification" ADD CONSTRAINT "QuestionClassification_subtopicId_fkey" FOREIGN KEY ("subtopicId") REFERENCES "Subtopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionClassification" ADD CONSTRAINT "QuestionClassification_syllabusNodeId_fkey" FOREIGN KEY ("syllabusNodeId") REFERENCES "ExamSyllabusNode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionSource" ADD CONSTRAINT "QuestionSource_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionAsset" ADD CONSTRAINT "QuestionAsset_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionAsset" ADD CONSTRAINT "QuestionAsset_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "QuestionOption"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionAsset" ADD CONSTRAINT "QuestionAsset_passageId_fkey" FOREIGN KEY ("passageId") REFERENCES "QuestionPassage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionTranslation" ADD CONSTRAINT "QuestionTranslation_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionRelation" ADD CONSTRAINT "QuestionRelation_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionRelation" ADD CONSTRAINT "QuestionRelation_relatedQuestionId_fkey" FOREIGN KEY ("relatedQuestionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionErrorReport" ADD CONSTRAINT "QuestionErrorReport_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionErrorReport" ADD CONSTRAINT "QuestionErrorReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionStaging" ADD CONSTRAINT "QuestionStaging_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuestionStaging" ADD CONSTRAINT "QuestionStaging_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserTopicMastery" ADD CONSTRAINT "UserTopicMastery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserTopicMastery" ADD CONSTRAINT "UserTopicMastery_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserTopicMastery" ADD CONSTRAINT "UserTopicMastery_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserTopicMastery" ADD CONSTRAINT "UserTopicMastery_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserTopicMastery" ADD CONSTRAINT "UserTopicMastery_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserTopicMastery" ADD CONSTRAINT "UserTopicMastery_subtopicId_fkey" FOREIGN KEY ("subtopicId") REFERENCES "Subtopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeSession" ADD CONSTRAINT "PracticeSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeSession" ADD CONSTRAINT "PracticeSession_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeSession" ADD CONSTRAINT "PracticeSession_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeSession" ADD CONSTRAINT "PracticeSession_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeSession" ADD CONSTRAINT "PracticeSession_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeSession" ADD CONSTRAINT "PracticeSession_subtopicId_fkey" FOREIGN KEY ("subtopicId") REFERENCES "Subtopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeAnswer" ADD CONSTRAINT "PracticeAnswer_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PracticeSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeAnswer" ADD CONSTRAINT "PracticeAnswer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "PracticeAnswer" ADD CONSTRAINT "PracticeAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserQuestionBookmark" ADD CONSTRAINT "UserQuestionBookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "UserQuestionBookmark" ADD CONSTRAINT "UserQuestionBookmark_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
