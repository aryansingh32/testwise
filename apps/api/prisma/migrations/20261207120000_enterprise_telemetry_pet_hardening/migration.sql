-- AlterEnum
ALTER TYPE "BannerPlacement" ADD VALUE IF NOT EXISTS 'HERO_CAROUSEL';

-- AlterTable
ALTER TABLE "Banner" ADD COLUMN IF NOT EXISTS "interactiveOverlay" JSONB;

-- AlterTable
ALTER TABLE "PetEvent" ADD COLUMN IF NOT EXISTS "sessionId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "VisitorSession" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT,
    "ip" TEXT NOT NULL,
    "userAgent" TEXT,
    "deviceFingerprint" TEXT,
    "firstRoute" TEXT NOT NULL DEFAULT '/',
    "lastRoute" TEXT NOT NULL DEFAULT '/',
    "referrer" TEXT,
    "pageViews" INTEGER NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "cookieConsent" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "meta" JSONB,

    CONSTRAINT "VisitorSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "UserTelemetryEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "visitorId" TEXT,
    "sessionId" TEXT,
    "eventType" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "elementId" TEXT,
    "elementTag" TEXT,
    "elementText" TEXT,
    "x" DOUBLE PRECISION,
    "y" DOUBLE PRECISION,
    "viewportW" INTEGER,
    "viewportH" INTEGER,
    "scrollDepth" DOUBLE PRECISION,
    "durationMs" INTEGER,
    "statusCode" INTEGER,
    "ip" TEXT,
    "userAgent" TEXT,
    "deviceFingerprint" TEXT,
    "referrer" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserTelemetryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "UserPsychologyProfile" (
    "userId" TEXT NOT NULL,
    "openness" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "conscientiousness" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "extraversion" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "agreeableness" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "neuroticism" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
    "competitiveness" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "lossAversion" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "instantGratification" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "segment" TEXT NOT NULL DEFAULT 'general',
    "persona" TEXT NOT NULL DEFAULT 'explorer',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    "sampleCount" INTEGER NOT NULL DEFAULT 0,
    "features" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPsychologyProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CollectiveLearningModel" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "sampleCount" INTEGER NOT NULL DEFAULT 0,
    "explorationRate" DOUBLE PRECISION NOT NULL DEFAULT 0.1,
    "arms" JSONB NOT NULL,
    "segmentStats" JSONB NOT NULL,
    "trainedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectiveLearningModel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "VisitorSession_sessionId_key" ON "VisitorSession"("sessionId");
CREATE INDEX IF NOT EXISTS "VisitorSession_visitorId_startedAt_idx" ON "VisitorSession"("visitorId", "startedAt");
CREATE INDEX IF NOT EXISTS "VisitorSession_userId_lastSeenAt_idx" ON "VisitorSession"("userId", "lastSeenAt");
CREATE INDEX IF NOT EXISTS "VisitorSession_ip_lastSeenAt_idx" ON "VisitorSession"("ip", "lastSeenAt");
CREATE INDEX IF NOT EXISTS "VisitorSession_deviceFingerprint_idx" ON "VisitorSession"("deviceFingerprint");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserTelemetryEvent_createdAt_idx" ON "UserTelemetryEvent"("createdAt");
CREATE INDEX IF NOT EXISTS "UserTelemetryEvent_userId_createdAt_idx" ON "UserTelemetryEvent"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "UserTelemetryEvent_visitorId_createdAt_idx" ON "UserTelemetryEvent"("visitorId", "createdAt");
CREATE INDEX IF NOT EXISTS "UserTelemetryEvent_sessionId_createdAt_idx" ON "UserTelemetryEvent"("sessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "UserTelemetryEvent_route_eventType_createdAt_idx" ON "UserTelemetryEvent"("route", "eventType", "createdAt");
CREATE INDEX IF NOT EXISTS "UserTelemetryEvent_ip_createdAt_idx" ON "UserTelemetryEvent"("ip", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserPsychologyProfile_segment_idx" ON "UserPsychologyProfile"("segment");
CREATE INDEX IF NOT EXISTS "UserPsychologyProfile_persona_idx" ON "UserPsychologyProfile"("persona");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CollectiveLearningModel_version_key" ON "CollectiveLearningModel"("version");
CREATE INDEX IF NOT EXISTS "CollectiveLearningModel_status_version_idx" ON "CollectiveLearningModel"("status", "version");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LedgerEntry_createdAt_idx" ON "LedgerEntry"("createdAt");
CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt");
CREATE INDEX IF NOT EXISTS "PetEvent_sessionId_idx" ON "PetEvent"("sessionId");
CREATE INDEX IF NOT EXISTS "Refund_orderId_idx" ON "Refund"("orderId");
CREATE INDEX IF NOT EXISTS "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "RequestLog_userId_createdAt_idx" ON "RequestLog"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "RequestLog_ip_createdAt_idx" ON "RequestLog"("ip", "createdAt");
CREATE INDEX IF NOT EXISTS "SupportTicket_userId_createdAt_idx" ON "SupportTicket"("userId", "createdAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "VisitorSession" ADD CONSTRAINT "VisitorSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "UserTelemetryEvent" ADD CONSTRAINT "UserTelemetryEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "UserPsychologyProfile" ADD CONSTRAINT "UserPsychologyProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
