-- Additive telemetry deduplication and context metadata for companion events.
ALTER TABLE "PetEvent" ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT;
ALTER TABLE "PetEvent" ADD COLUMN IF NOT EXISTS "meta" JSONB;
CREATE INDEX IF NOT EXISTS "PetEvent_userId_event_dedupeKey_createdAt_idx" ON "PetEvent"("userId", "event", "dedupeKey", "createdAt");

