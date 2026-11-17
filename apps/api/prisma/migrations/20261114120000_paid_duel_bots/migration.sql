-- AlterTable
ALTER TABLE "BotPersona" ADD COLUMN "coinBalance" INTEGER NOT NULL DEFAULT 1000,
ADD COLUMN "paidDormant" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "paidWins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "paidLosses" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "DuelRoom" ADD COLUMN "botPersonaId" TEXT;

-- CreateIndex
CREATE INDEX "DuelRoom_botPersonaId_idx" ON "DuelRoom"("botPersonaId");

-- AddForeignKey
ALTER TABLE "DuelRoom" ADD CONSTRAINT "DuelRoom_botPersonaId_fkey" FOREIGN KEY ("botPersonaId") REFERENCES "BotPersona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

