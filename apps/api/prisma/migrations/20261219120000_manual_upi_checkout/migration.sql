ALTER TYPE "OrderStatus" ADD VALUE 'PENDING_REVIEW';

ALTER TABLE "Order"
    ADD COLUMN "manualUpiSnapshot" JSONB,
    ADD COLUMN "manualUtr" TEXT,
    ADD COLUMN "manualSubmittedAt" TIMESTAMP(3),
    ADD COLUMN "manualReviewedAt" TIMESTAMP(3),
    ADD COLUMN "manualReviewedBy" TEXT;

CREATE UNIQUE INDEX "Order_manualUtr_key" ON "Order"("manualUtr");
