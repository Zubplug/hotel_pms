-- Property-scoped guest access workflow. Existing properties retain the
-- current encoder behaviour through the HARDWARE_ENCODER default.
ALTER TABLE "Property"
  ADD COLUMN IF NOT EXISTS "keyAccessMode" TEXT NOT NULL DEFAULT 'HARDWARE_ENCODER';

UPDATE "Property"
   SET "keyAccessMode" = 'HARDWARE_ENCODER'
 WHERE "keyAccessMode" IS NULL
    OR "keyAccessMode" NOT IN ('HARDWARE_ENCODER', 'MANUAL_KEY');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'Property_keyAccessMode_check'
  ) THEN
    ALTER TABLE "Property"
      ADD CONSTRAINT "Property_keyAccessMode_check"
      CHECK ("keyAccessMode" IN ('HARDWARE_ENCODER', 'MANUAL_KEY'));
  END IF;
END $$;
