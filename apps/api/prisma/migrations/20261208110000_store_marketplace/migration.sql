-- AlterEnum
ALTER TYPE "BannerPlacement" ADD VALUE IF NOT EXISTS 'STORE_CAROUSEL';

-- AlterTable
ALTER TABLE "TestSeries"
    ADD COLUMN IF NOT EXISTS "publishedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "subtitleEn" TEXT,
    ADD COLUMN IF NOT EXISTS "subtitleHi" TEXT;

-- Preserve actual historical creation timestamps for already-published series
UPDATE "TestSeries"
SET "publishedAt" = "createdAt"
WHERE "status" = 'PUBLISHED' AND "publishedAt" IS NULL;

-- CreateTable
CREATE TABLE IF NOT EXISTS "SeriesReview" (
    "id" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "title" TEXT,
    "comment" TEXT,
    "verifiedPurchase" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeriesReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SeriesBookmark" (
    "userId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeriesBookmark_pkey" PRIMARY KEY ("userId","seriesId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SeriesView" (
    "userId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeriesView_pkey" PRIMARY KEY ("userId","seriesId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StoreSection" (
    "key" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "subtitleEn" TEXT,
    "subtitleHi" TEXT,
    "layoutVariant" TEXT NOT NULL DEFAULT 'CAROUSEL',
    "maxItems" INTEGER NOT NULL DEFAULT 8,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StoreSection_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StoreCollection" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "subtitleEn" TEXT,
    "subtitleHi" TEXT,
    "badgeEn" TEXT,
    "badgeHi" TEXT,
    "accentColor" TEXT NOT NULL DEFAULT '#F59E0B',
    "ruleType" TEXT NOT NULL DEFAULT 'CURATED',
    "examId" TEXT,
    "subjectId" TEXT,
    "testKind" TEXT,
    "layoutVariant" TEXT NOT NULL DEFAULT 'CAROUSEL',
    "maxItems" INTEGER NOT NULL DEFAULT 8,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StoreCollectionItem" (
    "collectionId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StoreCollectionItem_pkey" PRIMARY KEY ("collectionId","seriesId")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SeriesReview_seriesId_createdAt_idx" ON "SeriesReview"("seriesId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "SeriesReview_seriesId_userId_key" ON "SeriesReview"("seriesId", "userId");
CREATE INDEX IF NOT EXISTS "SeriesBookmark_userId_createdAt_idx" ON "SeriesBookmark"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "SeriesView_userId_viewedAt_idx" ON "SeriesView"("userId", "viewedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "StoreCollection_slug_key" ON "StoreCollection"("slug");
CREATE INDEX IF NOT EXISTS "StoreCollection_active_sortOrder_idx" ON "StoreCollection"("active", "sortOrder");

-- AddForeignKey
ALTER TABLE "SeriesReview" ADD CONSTRAINT "SeriesReview_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "TestSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SeriesReview" ADD CONSTRAINT "SeriesReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SeriesBookmark" ADD CONSTRAINT "SeriesBookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SeriesBookmark" ADD CONSTRAINT "SeriesBookmark_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "TestSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SeriesView" ADD CONSTRAINT "SeriesView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SeriesView" ADD CONSTRAINT "SeriesView_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "TestSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoreCollectionItem" ADD CONSTRAINT "StoreCollectionItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "StoreCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoreCollectionItem" ADD CONSTRAINT "StoreCollectionItem_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "TestSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
