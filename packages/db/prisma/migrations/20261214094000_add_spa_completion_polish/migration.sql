-- LodgeCore Spa & Wellness — Final Operational Polish (Shifts, Leave, Equipment Booking, Vouchers, Reminders)

ALTER TABLE "SpaAppointment" ADD COLUMN IF NOT EXISTS "reminderSentAt" TIMESTAMPTZ;
ALTER TABLE "SpaAppointmentItem" ADD COLUMN IF NOT EXISTS "equipmentId" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SpaAppointmentItem_equipmentId_fkey'
  ) THEN
    ALTER TABLE "SpaAppointmentItem"
      ADD CONSTRAINT "SpaAppointmentItem_equipmentId_fkey"
      FOREIGN KEY ("equipmentId") REFERENCES "SpaEquipment"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "SpaTherapistSchedule" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "therapistId" UUID NOT NULL,
  "dayOfWeek" INTEGER NOT NULL,
  "startTime" TEXT NOT NULL DEFAULT '09:00',
  "endTime" TEXT NOT NULL DEFAULT '18:00',
  "isWorking" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaTherapistSchedule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaTherapistSchedule_therapistId_dayOfWeek_key" UNIQUE ("therapistId", "dayOfWeek"),
  CONSTRAINT "SpaTherapistSchedule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistSchedule_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistSchedule_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistSchedule_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaTherapistSchedule_org_prop_loc_idx" ON "SpaTherapistSchedule"("organizationId", "propertyId", "spaLocationId");

CREATE TABLE IF NOT EXISTS "SpaTherapistLeave" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "therapistId" UUID NOT NULL,
  "leaveType" TEXT NOT NULL DEFAULT 'OFF',
  "startsAt" TIMESTAMPTZ NOT NULL,
  "endsAt" TIMESTAMPTZ NOT NULL,
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'APPROVED',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaTherapistLeave_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaTherapistLeave_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistLeave_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistLeave_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaTherapistLeave_therapist_status_window_idx" ON "SpaTherapistLeave"("therapistId", "status", "startsAt", "endsAt");

CREATE TABLE IF NOT EXISTS "SpaVoucher" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "discountType" TEXT NOT NULL DEFAULT 'PERCENTAGE',
  "value" DECIMAL(18,4) NOT NULL,
  "minSpend" DECIMAL(18,4),
  "maxUses" INTEGER,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMPTZ,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaVoucher_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaVoucher_organizationId_code_key" UNIQUE ("organizationId", "code"),
  CONSTRAINT "SpaVoucher_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaVoucher_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaVoucher_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaVoucher_org_prop_active_idx" ON "SpaVoucher"("organizationId", "propertyId", "isActive");
