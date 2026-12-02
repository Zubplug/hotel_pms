ALTER TABLE "PosOutlet"
  ADD COLUMN "taxMode" TEXT NOT NULL DEFAULT 'INCLUSIVE',
  ADD COLUMN "serviceChargeRate" DECIMAL(5,2) NOT NULL DEFAULT 0;

ALTER TABLE "PosProduct"
  ADD COLUMN "taxTreatment" TEXT NOT NULL DEFAULT 'STANDARD';

ALTER TABLE "PosOutlet"
  ADD CONSTRAINT "PosOutlet_taxMode_check"
  CHECK (UPPER("taxMode") IN ('INCLUSIVE', 'EXCLUSIVE'));

ALTER TABLE "PosProduct"
  ADD CONSTRAINT "PosProduct_taxTreatment_check"
  CHECK (UPPER("taxTreatment") IN ('STANDARD', 'ZERO_RATED', 'EXEMPT'));

-- Preserve the legacy tax behavior for existing non-main-POS flows. Main POS
-- remains inclusive; room service and pool/recreation previously added tax.
UPDATE "PosOutlet"
SET "taxMode" = 'EXCLUSIVE'
WHERE UPPER("type") IN ('ROOM_SERVICE', 'POOL', 'RECREATION')
   OR UPPER("name") LIKE '%POOL%'
   OR UPPER("posType"::text) IN ('POOL_POS', 'CLUB_POS');
