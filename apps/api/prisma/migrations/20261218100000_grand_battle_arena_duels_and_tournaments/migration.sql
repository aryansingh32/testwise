-- Grand Battle Arena inspired upgrade for Stake Duels (1vs1, 2vs2, 3vs3, 4vs4 scheduled multi-room arenas)
-- and Tournaments (multi-room slots, team sizes, tie-refunds).

-- AlterTable Tournament
ALTER TABLE "Tournament"
ADD COLUMN "teamSize" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "maxTeamSize" INTEGER,
ADD COLUMN "roomCount" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "refundOnTie" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable Registration
ALTER TABLE "Registration"
ADD COLUMN "roomId" TEXT,
ADD COLUMN "slotNumber" INTEGER,
ADD COLUMN "side" TEXT,
ADD COLUMN "teamName" TEXT;

-- CreateTable TournamentRoom
CREATE TABLE "TournamentRoom" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "roomNumber" INTEGER NOT NULL,
    "title" TEXT,
    "teamSize" INTEGER NOT NULL DEFAULT 1,
    "maxPlayers" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "duelId" TEXT,
    "winnerSide" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TournamentRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable TournamentSlot
CREATE TABLE "TournamentSlot" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "roomId" TEXT,
    "registrationId" TEXT,
    "slotNumber" INTEGER NOT NULL,
    "side" TEXT,
    "userId" TEXT,
    "teamName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "bookedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TournamentSlot_pkey" PRIMARY KEY ("id")
);

-- AlterTable Duel
ALTER TABLE "Duel"
ADD COLUMN "teamSize" INTEGER NOT NULL DEFAULT 1;

-- CreateTable DuelParticipant
CREATE TABLE "DuelParticipant" (
    "id" TEXT NOT NULL,
    "duelId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "slotNumber" INTEGER NOT NULL,
    "userId" TEXT,
    "botPersonaId" TEXT,
    "score" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "totalTimeMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DuelParticipant_pkey" PRIMARY KEY ("id")
);

-- AlterTable DuelAnswer
ALTER TABLE "DuelAnswer"
ADD COLUMN "userId" TEXT,
ADD COLUMN "playerKey" TEXT NOT NULL DEFAULT '';

-- Backfill playerKey on existing DuelAnswer rows so unique index creation succeeds cleanly
UPDATE "DuelAnswer" SET "playerKey" = "side" WHERE "playerKey" = '';

DROP INDEX IF EXISTS "DuelAnswer_duelId_side_questionIndex_key";
CREATE UNIQUE INDEX "DuelAnswer_duelId_side_questionIndex_playerKey_key" ON "DuelAnswer"("duelId", "side", "questionIndex", "playerKey");

-- AlterTable DuelOffer
ALTER TABLE "DuelOffer"
ADD COLUMN "teamSize" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "startsAt" TIMESTAMP(3),
ADD COLUMN "roomIntervalMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "registrationCutoffMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "autoReplenish" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "autoCadenceMinutes" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN "autoRoomCount" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN "rulesEn" TEXT,
ADD COLUMN "rulesHi" TEXT,
ADD COLUMN "bannerColor" TEXT;

-- AlterTable DuelRoom
ALTER TABLE "DuelRoom"
ADD COLUMN "teamSize" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "winnerSide" TEXT,
ADD COLUMN "cancelReason" TEXT,
ADD COLUMN "startsAt" TIMESTAMP(3);

-- CreateTable DuelRoomSeat
CREATE TABLE "DuelRoomSeat" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL,
    "side" TEXT NOT NULL,
    "slotNumber" INTEGER NOT NULL,
    "userId" TEXT,
    "botPersonaId" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DuelRoomSeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Tournament_teamSize_status_idx" ON "Tournament"("teamSize", "status");
CREATE INDEX "Registration_roomId_status_idx" ON "Registration"("roomId", "status");

CREATE UNIQUE INDEX "TournamentRoom_duelId_key" ON "TournamentRoom"("duelId");
CREATE UNIQUE INDEX "TournamentRoom_tournamentId_roomNumber_key" ON "TournamentRoom"("tournamentId", "roomNumber");
CREATE INDEX "TournamentRoom_tournamentId_status_idx" ON "TournamentRoom"("tournamentId", "status");
CREATE INDEX "TournamentRoom_status_startsAt_idx" ON "TournamentRoom"("status", "startsAt");

CREATE UNIQUE INDEX "TournamentSlot_registrationId_key" ON "TournamentSlot"("registrationId");
CREATE UNIQUE INDEX "TournamentSlot_tournamentId_slotNumber_key" ON "TournamentSlot"("tournamentId", "slotNumber");
CREATE INDEX "TournamentSlot_roomId_status_idx" ON "TournamentSlot"("roomId", "status");
CREATE INDEX "TournamentSlot_userId_idx" ON "TournamentSlot"("userId");

CREATE UNIQUE INDEX "DuelParticipant_duelId_slotNumber_key" ON "DuelParticipant"("duelId", "slotNumber");
CREATE INDEX "DuelParticipant_duelId_side_idx" ON "DuelParticipant"("duelId", "side");
CREATE INDEX "DuelParticipant_userId_idx" ON "DuelParticipant"("userId");

CREATE INDEX "DuelOffer_teamSize_status_idx" ON "DuelOffer"("teamSize", "status");
CREATE INDEX "DuelRoom_status_startsAt_idx" ON "DuelRoom"("status", "startsAt");

CREATE UNIQUE INDEX "DuelRoomSeat_roomId_cycle_slotNumber_key" ON "DuelRoomSeat"("roomId", "cycle", "slotNumber");
CREATE UNIQUE INDEX "DuelRoomSeat_roomId_cycle_userId_key" ON "DuelRoomSeat"("roomId", "cycle", "userId");
CREATE INDEX "DuelRoomSeat_userId_roomId_idx" ON "DuelRoomSeat"("userId", "roomId");
CREATE INDEX "DuelRoomSeat_roomId_cycle_side_idx" ON "DuelRoomSeat"("roomId", "cycle", "side");

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "TournamentRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "TournamentRoom" ADD CONSTRAINT "TournamentRoom_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TournamentSlot" ADD CONSTRAINT "TournamentSlot_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TournamentSlot" ADD CONSTRAINT "TournamentSlot_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "TournamentRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TournamentSlot" ADD CONSTRAINT "TournamentSlot_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TournamentSlot" ADD CONSTRAINT "TournamentSlot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DuelParticipant" ADD CONSTRAINT "DuelParticipant_duelId_fkey" FOREIGN KEY ("duelId") REFERENCES "Duel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DuelParticipant" ADD CONSTRAINT "DuelParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuelParticipant" ADD CONSTRAINT "DuelParticipant_botPersonaId_fkey" FOREIGN KEY ("botPersonaId") REFERENCES "BotPersona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DuelRoomSeat" ADD CONSTRAINT "DuelRoomSeat_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "DuelRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DuelRoomSeat" ADD CONSTRAINT "DuelRoomSeat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DuelRoomSeat" ADD CONSTRAINT "DuelRoomSeat_botPersonaId_fkey" FOREIGN KEY ("botPersonaId") REFERENCES "BotPersona"("id") ON DELETE SET NULL ON UPDATE CASCADE;
