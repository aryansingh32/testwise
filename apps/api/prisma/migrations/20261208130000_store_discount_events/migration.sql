-- CreateTable
CREATE TABLE IF NOT EXISTS "StoreDiscountEvent" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleHi" TEXT,
    "subtitleEn" TEXT,
    "subtitleHi" TEXT,
    "badgeEn" TEXT,
    "badgeHi" TEXT,
    "accentColor" TEXT NOT NULL DEFAULT '#F59E0B',
    "bannerImageUrl" TEXT,
    "scopeType" TEXT NOT NULL DEFAULT 'ALL',
    "examId" TEXT,
    "discountType" TEXT NOT NULL DEFAULT 'PERCENT',
    "percentOff" INTEGER,
    "amountOffPaise" INTEGER,
    "stackWithCoupon" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreDiscountEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StoreDiscountEventItem" (
    "eventId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,

    CONSTRAINT "StoreDiscountEventItem_pkey" PRIMARY KEY ("eventId","seriesId")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StoreDiscountEvent_slug_key" ON "StoreDiscountEvent"("slug");
CREATE INDEX IF NOT EXISTS "StoreDiscountEvent_active_startsAt_endsAt_idx" ON "StoreDiscountEvent"("active", "startsAt", "endsAt");
CREATE INDEX IF NOT EXISTS "StoreDiscountEvent_priority_idx" ON "StoreDiscountEvent"("priority");
CREATE INDEX IF NOT EXISTS "StoreDiscountEventItem_seriesId_idx" ON "StoreDiscountEventItem"("seriesId");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StoreDiscountEvent_examId_fkey') THEN
    ALTER TABLE "StoreDiscountEvent" ADD CONSTRAINT "StoreDiscountEvent_examId_fkey"
      FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StoreDiscountEventItem_eventId_fkey') THEN
    ALTER TABLE "StoreDiscountEventItem" ADD CONSTRAINT "StoreDiscountEventItem_eventId_fkey"
      FOREIGN KEY ("eventId") REFERENCES "StoreDiscountEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StoreDiscountEventItem_seriesId_fkey') THEN
    ALTER TABLE "StoreDiscountEventItem" ADD CONSTRAINT "StoreDiscountEventItem_seriesId_fkey"
      FOREIGN KEY ("seriesId") REFERENCES "TestSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
