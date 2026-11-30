-- Outlet-level POS banking policy. NULL deliberately preserves the existing
-- property-level setting for all current outlets.
ALTER TABLE "PosOutlet"
  ADD COLUMN IF NOT EXISTS "bankingModel" TEXT;

ALTER TABLE "PosOutlet"
  ADD CONSTRAINT "PosOutlet_bankingModel_check"
  CHECK ("bankingModel" IS NULL OR "bankingModel" IN ('SERVER_BANKING', 'CENTRAL_CASHIER', 'STATION_BANKING'));
