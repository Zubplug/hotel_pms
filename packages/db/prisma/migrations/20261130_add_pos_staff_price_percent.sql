-- Staff benefit pricing policy. Existing products remain at 100% until
-- explicitly configured by an authorized F&B manager.
ALTER TABLE "PosProduct"
  ADD COLUMN IF NOT EXISTS "staffPricePercent" DECIMAL(5,2) NOT NULL DEFAULT 100;

ALTER TABLE "PosProduct"
  ADD CONSTRAINT "PosProduct_staffPricePercent_check"
  CHECK ("staffPricePercent" >= 0 AND "staffPricePercent" <= 100);
