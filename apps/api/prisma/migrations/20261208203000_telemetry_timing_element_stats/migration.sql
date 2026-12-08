-- Additive migration for total/per-page timing, element clicks, and clean session attribution

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "totalActiveMs" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "VisitorSession" ADD COLUMN IF NOT EXISTS "activeDurationMs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "VisitorSession" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'app';

UPDATE "VisitorSession" SET "source" = 'http' WHERE "sessionId" LIKE 'http_%';

CREATE INDEX IF NOT EXISTS "VisitorSession_source_lastSeenAt_idx" ON "VisitorSession"("source", "lastSeenAt");

CREATE TABLE IF NOT EXISTS "UserRouteStat" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "visitCount" INTEGER NOT NULL DEFAULT 0,
    "totalActiveMs" BIGINT NOT NULL DEFAULT 0,
    "maxScrollDepth" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "lastVisitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserRouteStat_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserRouteStat_userId_route_key" ON "UserRouteStat"("userId", "route");
CREATE INDEX IF NOT EXISTS "UserRouteStat_route_totalActiveMs_idx" ON "UserRouteStat"("route", "totalActiveMs");
CREATE INDEX IF NOT EXISTS "UserRouteStat_userId_totalActiveMs_idx" ON "UserRouteStat"("userId", "totalActiveMs");

DO $$ BEGIN
    ALTER TABLE "UserRouteStat" ADD CONSTRAINT "UserRouteStat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "UserElementStat" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "elementId" TEXT NOT NULL,
    "elementTag" TEXT,
    "label" TEXT,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "lastClickedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserElementStat_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserElementStat_userId_route_elementId_key" ON "UserElementStat"("userId", "route", "elementId");
CREATE INDEX IF NOT EXISTS "UserElementStat_elementId_clickCount_idx" ON "UserElementStat"("elementId", "clickCount");
CREATE INDEX IF NOT EXISTS "UserElementStat_route_clickCount_idx" ON "UserElementStat"("route", "clickCount");
CREATE INDEX IF NOT EXISTS "UserElementStat_userId_clickCount_idx" ON "UserElementStat"("userId", "clickCount");

DO $$ BEGIN
    ALTER TABLE "UserElementStat" ADD CONSTRAINT "UserElementStat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
