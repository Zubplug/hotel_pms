-- Additive, idempotent migration for FrontdeskShiftLog (offline-first operational shift logbook & handover notes).
CREATE TABLE IF NOT EXISTS "FrontdeskShiftLog" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "authorStaffId" UUID NOT NULL,
  "authorName" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'GENERAL',
  "priority" TEXT NOT NULL DEFAULT 'NORMAL',
  "isPinned" BOOLEAN NOT NULL DEFAULT false,
  "message" TEXT NOT NULL,
  "roomNumber" TEXT,
  "reservationId" UUID,
  "businessDate" DATE NOT NULL,
  "acknowledgedByStaffId" UUID,
  "acknowledgedByName" TEXT,
  "acknowledgedAt" TIMESTAMPTZ,
  "resolvedByStaffId" UUID,
  "resolvedByName" TEXT,
  "resolvedAt" TIMESTAMPTZ,
  "operationId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "FrontdeskShiftLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FrontdeskShiftLog_operationId_key"
  ON "FrontdeskShiftLog"("operationId");

CREATE INDEX IF NOT EXISTS "FrontdeskShiftLog_propertyId_businessDate_idx"
  ON "FrontdeskShiftLog"("propertyId", "businessDate");

CREATE INDEX IF NOT EXISTS "FrontdeskShiftLog_propertyId_isPinned_resolvedAt_idx"
  ON "FrontdeskShiftLog"("propertyId", "isPinned", "resolvedAt");

CREATE INDEX IF NOT EXISTS "FrontdeskShiftLog_propertyId_acknowledgedAt_idx"
  ON "FrontdeskShiftLog"("propertyId", "acknowledgedAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FrontdeskShiftLog_organizationId_fkey') THEN
    ALTER TABLE "FrontdeskShiftLog"
      ADD CONSTRAINT "FrontdeskShiftLog_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FrontdeskShiftLog_propertyId_fkey') THEN
    ALTER TABLE "FrontdeskShiftLog"
      ADD CONSTRAINT "FrontdeskShiftLog_propertyId_fkey"
      FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
