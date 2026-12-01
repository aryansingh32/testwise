CREATE TABLE "PetPreference" (
 "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
 "hidden" BOOLEAN NOT NULL DEFAULT false, "paused" BOOLEAN NOT NULL DEFAULT false,
 "reducedMotion" BOOLEAN NOT NULL DEFAULT false, "muted" BOOLEAN NOT NULL DEFAULT true,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "PetTutorialHistory" (
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "tutorialId" TEXT NOT NULL, "status" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL,
 PRIMARY KEY ("userId", "tutorialId")
);
CREATE TABLE "PetEvent" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "event" TEXT NOT NULL, "tutorialId" TEXT, "route" TEXT NOT NULL, "experiment" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PetEvent_createdAt_event_idx" ON "PetEvent"("createdAt", "event");
CREATE INDEX "PetEvent_userId_createdAt_idx" ON "PetEvent"("userId", "createdAt");
