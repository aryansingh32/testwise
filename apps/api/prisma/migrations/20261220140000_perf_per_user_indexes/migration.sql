-- Performance indexes for hot per-user queries (non-destructive, idempotent).
CREATE INDEX IF NOT EXISTS "Attempt_userId_status_submittedAt_idx" ON "Attempt"("userId", "status", "submittedAt" DESC);
CREATE INDEX IF NOT EXISTS "AttemptAnswer_attemptId_isCorrect_idx" ON "AttemptAnswer"("attemptId", "isCorrect");
CREATE INDEX IF NOT EXISTS "Duel_status_finishedAt_idx" ON "Duel"("status", "finishedAt" DESC);
CREATE INDEX IF NOT EXISTS "DuelAnswer_userId_isCorrect_createdAt_idx" ON "DuelAnswer"("userId", "isCorrect", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Notification_inbox_userId_createdAt_idx" ON "Notification"("inbox", "userId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Notification_inbox_tournamentId_createdAt_idx" ON "Notification"("inbox", "tournamentId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "PracticeAnswer_userId_isCorrect_answeredAt_idx" ON "PracticeAnswer"("userId", "isCorrect", "answeredAt" DESC);
CREATE INDEX IF NOT EXISTS "Enrollment_userId_revokedAt_expiresAt_idx" ON "Enrollment"("userId", "revokedAt", "expiresAt");
CREATE INDEX IF NOT EXISTS "Registration_userId_status_idx" ON "Registration"("userId", "status");
CREATE INDEX IF NOT EXISTS "WalletTxn_userId_type_createdAt_idx" ON "WalletTxn"("userId", "type", "createdAt" DESC);
