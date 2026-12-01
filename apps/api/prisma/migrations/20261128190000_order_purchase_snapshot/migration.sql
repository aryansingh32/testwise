-- Additive: preserve the server-validated offer for asynchronous payment capture.
ALTER TABLE "Order" ADD COLUMN "purchaseSnapshot" JSONB;
