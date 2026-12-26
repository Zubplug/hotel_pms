-- Additive, idempotent migration for SpaAppointmentRating (post-visit therapist/service rating).
CREATE TABLE IF NOT EXISTS "SpaAppointmentRating" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "therapistId" UUID,
  "rating" INTEGER NOT NULL,
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "review" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "SpaAppointmentRating_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SpaAppointmentRating_appointmentId_key"
  ON "SpaAppointmentRating"("appointmentId");

CREATE INDEX IF NOT EXISTS "SpaAppointmentRating_organizationId_propertyId_idx"
  ON "SpaAppointmentRating"("organizationId", "propertyId");

CREATE INDEX IF NOT EXISTS "SpaAppointmentRating_therapistId_createdAt_idx"
  ON "SpaAppointmentRating"("therapistId", "createdAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpaAppointmentRating_organizationId_fkey') THEN
    ALTER TABLE "SpaAppointmentRating"
      ADD CONSTRAINT "SpaAppointmentRating_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpaAppointmentRating_propertyId_fkey') THEN
    ALTER TABLE "SpaAppointmentRating"
      ADD CONSTRAINT "SpaAppointmentRating_propertyId_fkey"
      FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpaAppointmentRating_appointmentId_fkey') THEN
    ALTER TABLE "SpaAppointmentRating"
      ADD CONSTRAINT "SpaAppointmentRating_appointmentId_fkey"
      FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpaAppointmentRating_therapistId_fkey') THEN
    ALTER TABLE "SpaAppointmentRating"
      ADD CONSTRAINT "SpaAppointmentRating_therapistId_fkey"
      FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
