-- Mobile Spa Phases A–D: Specialist Zones, Client Completion Escrow, Applications & Flutterwave Payouts
-- Purely additive and idempotent (safe on existing databases). Zero destructive changes.

-- Phase A & C: Zone assignment, payout schedule & verified bank account on SpaTherapist
ALTER TABLE "SpaTherapist"
  ADD COLUMN IF NOT EXISTS "assignedZoneIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "serviceCountry" TEXT,
  ADD COLUMN IF NOT EXISTS "serviceState" TEXT,
  ADD COLUMN IF NOT EXISTS "payoutSchedule" TEXT NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN IF NOT EXISTS "bankCode" TEXT,
  ADD COLUMN IF NOT EXISTS "bankName" TEXT,
  ADD COLUMN IF NOT EXISTS "bankAccountNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "bankAccountName" TEXT,
  ADD COLUMN IF NOT EXISTS "bankVerifiedAt" TIMESTAMPTZ;

-- Phase D: Commission payout batches (Flutterwave Transfers API)
CREATE TABLE IF NOT EXISTS "SpaCommissionPayout" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "therapistId" UUID NOT NULL,
  "schedule" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "grossAmount" DECIMAL(18, 4) NOT NULL,
  "transferFee" DECIMAL(18, 4) NOT NULL DEFAULT 0,
  "netAmount" DECIMAL(18, 4) NOT NULL,
  "bankCode" TEXT NOT NULL,
  "bankName" TEXT,
  "bankAccountNumber" TEXT NOT NULL,
  "bankAccountName" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "flwTransferId" TEXT,
  "flwReference" TEXT NOT NULL,
  "failureReason" TEXT,
  "processedAt" TIMESTAMPTZ,
  "paidAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "SpaCommissionPayout_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaCommissionPayout_flwReference_key" UNIQUE ("flwReference"),
  CONSTRAINT "SpaCommissionPayout_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommissionPayout_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommissionPayout_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommissionPayout_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SpaCommissionPayout_org_prop_status_idx"
  ON "SpaCommissionPayout" ("organizationId", "propertyId", "status");
CREATE INDEX IF NOT EXISTS "SpaCommissionPayout_therapist_created_idx"
  ON "SpaCommissionPayout" ("therapistId", "createdAt");

-- Phase B & D: Client completion escrow & payout link on SpaCommission
ALTER TABLE "SpaCommission"
  ADD COLUMN IF NOT EXISTS "clientConfirmedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "clientConfirmationToken" TEXT,
  ADD COLUMN IF NOT EXISTS "autoReleaseAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "disputedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "disputeReason" TEXT,
  ADD COLUMN IF NOT EXISTS "payoutId" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "SpaCommission_clientConfirmationToken_key"
  ON "SpaCommission" ("clientConfirmationToken")
  WHERE "clientConfirmationToken" IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SpaCommission_payoutId_fkey'
  ) THEN
    ALTER TABLE "SpaCommission"
      ADD CONSTRAINT "SpaCommission_payoutId_fkey"
      FOREIGN KEY ("payoutId") REFERENCES "SpaCommissionPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Phase C: Public specialist applications grouped by zone
CREATE TABLE IF NOT EXISTS "SpaTherapistApplication" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "fullName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "specialties" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "country" TEXT NOT NULL DEFAULT 'Nigeria',
  "state" TEXT,
  "requestedZoneIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "bio" TEXT,
  "certificationUrl" TEXT,
  "payoutSchedule" TEXT NOT NULL DEFAULT 'WEEKLY',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedBy" UUID,
  "reviewedAt" TIMESTAMPTZ,
  "rejectionReason" TEXT,
  "createdTherapistId" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "SpaTherapistApplication_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaTherapistApplication_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistApplication_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistApplication_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SpaTherapistApplication_org_prop_status_idx"
  ON "SpaTherapistApplication" ("organizationId", "propertyId", "status");
CREATE INDEX IF NOT EXISTS "SpaTherapistApplication_loc_status_idx"
  ON "SpaTherapistApplication" ("spaLocationId", "status");
