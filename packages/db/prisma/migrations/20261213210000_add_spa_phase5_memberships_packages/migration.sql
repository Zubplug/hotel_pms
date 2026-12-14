-- LodgeCore Spa & Wellness — Phase 5 Memberships, Packages & Prepaid Credit Liability Ledger

CREATE TABLE IF NOT EXISTS "SpaMembershipPlan" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',
  "price" DECIMAL(18,4) NOT NULL,
  "includedCreditsPerCycle" INTEGER NOT NULL DEFAULT 1,
  "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
  "eligibleServiceTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaMembershipPlan_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaMembershipPlan_spaLocationId_code_key" UNIQUE ("spaLocationId", "code"),
  CONSTRAINT "SpaMembershipPlan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaMembershipPlan_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaMembershipPlan_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaMembershipPlan_org_prop_idx" ON "SpaMembershipPlan"("organizationId", "propertyId");

CREATE TABLE IF NOT EXISTS "SpaMembership" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "membershipPlanId" UUID NOT NULL,
  "guestId" UUID,
  "posOrderId" UUID,
  "membershipNumber" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "customerPhone" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "startDate" TIMESTAMPTZ NOT NULL,
  "endDate" TIMESTAMPTZ NOT NULL,
  "nextRenewalDate" TIMESTAMPTZ,
  "totalCycleCredits" INTEGER NOT NULL DEFAULT 1,
  "remainingCycleCredits" INTEGER NOT NULL DEFAULT 1,
  "purchasePrice" DECIMAL(18,4) NOT NULL,
  "unitAllocatedValue" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "operationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaMembership_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaMembership_operationId_key" UNIQUE ("operationId"),
  CONSTRAINT "SpaMembership_propertyId_membershipNumber_key" UNIQUE ("propertyId", "membershipNumber"),
  CONSTRAINT "SpaMembership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaMembership_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaMembership_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaMembership_membershipPlanId_fkey" FOREIGN KEY ("membershipPlanId") REFERENCES "SpaMembershipPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SpaMembership_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaMembership_posOrderId_fkey" FOREIGN KEY ("posOrderId") REFERENCES "PosOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaMembership_org_prop_status_idx" ON "SpaMembership"("organizationId", "propertyId", "status");

CREATE TABLE IF NOT EXISTS "SpaPackage" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "eligibleServiceId" UUID,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "packageType" TEXT NOT NULL DEFAULT 'SESSION_BUNDLE',
  "totalCredits" INTEGER NOT NULL DEFAULT 5,
  "validityDays" INTEGER NOT NULL DEFAULT 180,
  "price" DECIMAL(18,4) NOT NULL,
  "isShareable" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaPackage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaPackage_spaLocationId_code_key" UNIQUE ("spaLocationId", "code"),
  CONSTRAINT "SpaPackage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaPackage_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaPackage_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaPackage_eligibleServiceId_fkey" FOREIGN KEY ("eligibleServiceId") REFERENCES "SpaService"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaPackage_org_prop_idx" ON "SpaPackage"("organizationId", "propertyId");

CREATE TABLE IF NOT EXISTS "SpaPackagePurchase" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "spaPackageId" UUID NOT NULL,
  "guestId" UUID,
  "posOrderId" UUID,
  "packageCode" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "customerPhone" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "totalCredits" INTEGER NOT NULL,
  "remainingCredits" INTEGER NOT NULL,
  "purchasePrice" DECIMAL(18,4) NOT NULL,
  "unitAllocatedValue" DECIMAL(18,4) NOT NULL,
  "purchasedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ,
  "operationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaPackagePurchase_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaPackagePurchase_operationId_key" UNIQUE ("operationId"),
  CONSTRAINT "SpaPackagePurchase_propertyId_packageCode_key" UNIQUE ("propertyId", "packageCode"),
  CONSTRAINT "SpaPackagePurchase_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaPackagePurchase_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaPackagePurchase_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaPackagePurchase_spaPackageId_fkey" FOREIGN KEY ("spaPackageId") REFERENCES "SpaPackage"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SpaPackagePurchase_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaPackagePurchase_posOrderId_fkey" FOREIGN KEY ("posOrderId") REFERENCES "PosOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaPackagePurchase_org_prop_status_idx" ON "SpaPackagePurchase"("organizationId", "propertyId", "status");

ALTER TABLE "SpaAppointmentItem" ADD COLUMN IF NOT EXISTS "packagePurchaseId" UUID;
ALTER TABLE "SpaAppointmentItem" ADD COLUMN IF NOT EXISTS "membershipId" UUID;
ALTER TABLE "SpaAppointmentItem" ADD COLUMN IF NOT EXISTS "creditRedeemedAt" TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpaAppointmentItem_packagePurchaseId_fkey') THEN
    ALTER TABLE "SpaAppointmentItem" ADD CONSTRAINT "SpaAppointmentItem_packagePurchaseId_fkey"
      FOREIGN KEY ("packagePurchaseId") REFERENCES "SpaPackagePurchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SpaAppointmentItem_membershipId_fkey') THEN
    ALTER TABLE "SpaAppointmentItem" ADD CONSTRAINT "SpaAppointmentItem_membershipId_fkey"
      FOREIGN KEY ("membershipId") REFERENCES "SpaMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "SpaCreditLedger" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "membershipId" UUID,
  "packagePurchaseId" UUID,
  "appointmentItemId" UUID,
  "sessionId" UUID,
  "posOrderId" UUID,
  "entryType" TEXT NOT NULL,
  "creditsDelta" INTEGER NOT NULL,
  "amountDelta" DECIMAL(18,4) NOT NULL,
  "journalEntryId" UUID,
  "notes" TEXT,
  "actorId" UUID,
  "operationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SpaCreditLedger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaCreditLedger_operationId_key" UNIQUE ("operationId"),
  CONSTRAINT "SpaCreditLedger_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCreditLedger_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCreditLedger_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "SpaMembership"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCreditLedger_packagePurchaseId_fkey" FOREIGN KEY ("packagePurchaseId") REFERENCES "SpaPackagePurchase"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCreditLedger_appointmentItemId_fkey" FOREIGN KEY ("appointmentItemId") REFERENCES "SpaAppointmentItem"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaCreditLedger_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "SpaTreatmentSession"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaCreditLedger_posOrderId_fkey" FOREIGN KEY ("posOrderId") REFERENCES "PosOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaCreditLedger_org_prop_created_idx" ON "SpaCreditLedger"("organizationId", "propertyId", "createdAt");
CREATE INDEX IF NOT EXISTS "SpaCreditLedger_membershipId_idx" ON "SpaCreditLedger"("membershipId");
CREATE INDEX IF NOT EXISTS "SpaCreditLedger_packagePurchaseId_idx" ON "SpaCreditLedger"("packagePurchaseId");
