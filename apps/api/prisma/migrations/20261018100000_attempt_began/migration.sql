-- The exam timer starts when the student taps Start, not when the attempt row is created.
ALTER TABLE "Attempt" ADD COLUMN "beganAt" TIMESTAMP(3);
-- Attempts that already exist are running: treat them as begun so their clock is never reset.
UPDATE "Attempt" SET "beganAt" = "startedAt";
