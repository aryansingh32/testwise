-- Pet Ecosystem Redesign: Server State, Frequency Deliveries, Conversion Attribution, Experiment Assignments, Tutorial Versioning, and Consent Flags

ALTER TABLE "PetPreference"
  ADD COLUMN IF NOT EXISTS "personalizationConsent" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telemetryConsent" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "PetTutorialHistory"
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "PetEvent"
  ADD COLUMN IF NOT EXISTS "campaignId" TEXT,
  ADD COLUMN IF NOT EXISTS "variantId" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryId" TEXT;

CREATE INDEX IF NOT EXISTS "PetEvent_campaignId_createdAt_idx" ON "PetEvent"("campaignId", "createdAt");
CREATE INDEX IF NOT EXISTS "PetEvent_deliveryId_idx" ON "PetEvent"("deliveryId");

CREATE TABLE IF NOT EXISTS "PetState" (
  "userId" TEXT NOT NULL,
  "sessionsCount" INTEGER NOT NULL DEFAULT 0,
  "lastRoute" TEXT,
  "lastGreetedAt" TIMESTAMP(3),
  "lastProactiveAt" TIMESTAMP(3),
  "suppressedUntil" TIMESTAMP(3),
  "dismissalCounts" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "topicInterests" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "abandonedFlows" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PetState_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "PetState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "PetDelivery" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "sessionId" TEXT,
  "sourceKind" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "variantId" TEXT,
  "actionId" TEXT,
  "route" TEXT NOT NULL,
  "shownAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clickedAt" TIMESTAMP(3),
  "dismissedAt" TIMESTAMP(3),
  "ignoredAt" TIMESTAMP(3),
  "outcomeKind" TEXT,
  "outcomeRefId" TEXT,
  CONSTRAINT "PetDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PetDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PetDelivery_userId_shownAt_idx" ON "PetDelivery"("userId", "shownAt");
CREATE INDEX IF NOT EXISTS "PetDelivery_userId_sourceId_shownAt_idx" ON "PetDelivery"("userId", "sourceId", "shownAt");
CREATE INDEX IF NOT EXISTS "PetDelivery_userId_sessionId_idx" ON "PetDelivery"("userId", "sessionId");

CREATE TABLE IF NOT EXISTS "PetAttribution" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deliveryId" TEXT,
  "sourceKind" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "variantId" TEXT,
  "conversionKind" TEXT NOT NULL,
  "refId" TEXT NOT NULL,
  "grossPaise" INTEGER NOT NULL DEFAULT 0,
  "cashPaise" INTEGER NOT NULL DEFAULT 0,
  "coinAmount" INTEGER NOT NULL DEFAULT 0,
  "refundedPaise" INTEGER NOT NULL DEFAULT 0,
  "gatewayFeePaise" INTEGER NOT NULL DEFAULT 0,
  "attributionType" TEXT NOT NULL,
  "attributedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PetAttribution_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PetAttribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PetAttribution_conversionKind_refId_key" ON "PetAttribution"("conversionKind", "refId");
CREATE INDEX IF NOT EXISTS "PetAttribution_sourceId_attributedAt_idx" ON "PetAttribution"("sourceId", "attributedAt");
CREATE INDEX IF NOT EXISTS "PetAttribution_userId_attributedAt_idx" ON "PetAttribution"("userId", "attributedAt");

CREATE TABLE IF NOT EXISTS "PetExperimentAssignment" (
  "experimentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PetExperimentAssignment_pkey" PRIMARY KEY ("experimentId", "userId"),
  CONSTRAINT "PetExperimentAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PetExperimentAssignment_userId_idx" ON "PetExperimentAssignment"("userId");
