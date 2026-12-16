-- Spa Delivery Modes, Therapist Compensation, Equipment Fees, Multi-Therapist Assignments & Catalog Images
ALTER TABLE "SpaLocation"
  ADD COLUMN IF NOT EXISTS "deliveryFeeConfig" JSONB;

ALTER TABLE "SpaService"
  ADD COLUMN IF NOT EXISTS "imageUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "supportedDeliveryModes" TEXT[] NOT NULL DEFAULT ARRAY['IN_SPA']::TEXT[],
  ADD COLUMN IF NOT EXISTS "deliverySurcharges" JSONB,
  ADD COLUMN IF NOT EXISTS "requiredTherapists" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "SpaTherapist"
  ADD COLUMN IF NOT EXISTS "compensationType" TEXT NOT NULL DEFAULT 'COMMISSION_ONLY',
  ADD COLUMN IF NOT EXISTS "monthlySalary" DECIMAL(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "defaultCommissionPercent" DECIMAL(5, 2);

ALTER TABLE "SpaEquipment"
  ADD COLUMN IF NOT EXISTS "extraFee" DECIMAL(18, 4) NOT NULL DEFAULT 0;

ALTER TABLE "SpaAppointment"
  ADD COLUMN IF NOT EXISTS "deliveryMode" TEXT NOT NULL DEFAULT 'IN_SPA',
  ADD COLUMN IF NOT EXISTS "deliveryAddress" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryFee" DECIMAL(18, 4) NOT NULL DEFAULT 0;

ALTER TABLE "SpaAppointmentItem"
  ADD COLUMN IF NOT EXISTS "equipmentFee" DECIMAL(18, 4) NOT NULL DEFAULT 0;

ALTER TABLE "SpaRetailProduct"
  ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;

CREATE TABLE IF NOT EXISTS "SpaAppointmentItemTherapist" (
  "id" UUID NOT NULL,
  "appointmentItemId" UUID NOT NULL,
  "therapistId" UUID NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'PRIMARY',
  "commissionShare" DECIMAL(6, 4) NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SpaAppointmentItemTherapist_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SpaAppointmentItemTherapist_appointmentItemId_therapistId_key"
  ON "SpaAppointmentItemTherapist"("appointmentItemId", "therapistId");

CREATE INDEX IF NOT EXISTS "SpaAppointmentItemTherapist_therapistId_idx"
  ON "SpaAppointmentItemTherapist"("therapistId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'SpaAppointmentItemTherapist_appointmentItemId_fkey'
      AND conrelid = '"SpaAppointmentItemTherapist"'::regclass
  ) THEN
    ALTER TABLE "SpaAppointmentItemTherapist"
      ADD CONSTRAINT "SpaAppointmentItemTherapist_appointmentItemId_fkey"
      FOREIGN KEY ("appointmentItemId") REFERENCES "SpaAppointmentItem"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'SpaAppointmentItemTherapist_therapistId_fkey'
      AND conrelid = '"SpaAppointmentItemTherapist"'::regclass
  ) THEN
    ALTER TABLE "SpaAppointmentItemTherapist"
      ADD CONSTRAINT "SpaAppointmentItemTherapist_therapistId_fkey"
      FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Allow multiple therapists on a single treatment session to each earn their split commission
ALTER TABLE "SpaCommission" DROP CONSTRAINT IF EXISTS "SpaCommission_sessionId_key";
DROP INDEX IF EXISTS "SpaCommission_sessionId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "SpaCommission_sessionId_therapistId_key"
  ON "SpaCommission"("sessionId", "therapistId");
