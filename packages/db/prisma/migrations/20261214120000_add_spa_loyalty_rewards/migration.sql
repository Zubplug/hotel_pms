-- LodgeCore Spa & Wellness — Manager-Configurable Loyalty & Points Rewards System

CREATE TABLE IF NOT EXISTS "SpaLoyaltyProgram" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "isEnabled" BOOLEAN NOT NULL DEFAULT false,
  "programName" TEXT NOT NULL DEFAULT 'Wellness Rewards',
  "earnCurrencyUnit" DECIMAL(18,4) NOT NULL DEFAULT 1000,
  "earnPointsPerUnit" DECIMAL(18,4) NOT NULL DEFAULT 10,
  "earnOnServices" BOOLEAN NOT NULL DEFAULT true,
  "earnOnRetail" BOOLEAN NOT NULL DEFAULT true,
  "earnOnPackages" BOOLEAN NOT NULL DEFAULT true,
  "earnOnMemberships" BOOLEAN NOT NULL DEFAULT true,
  "welcomeBonusPoints" INTEGER NOT NULL DEFAULT 0,
  "nairaPerPoint" DECIMAL(18,4) NOT NULL DEFAULT 10,
  "minRedeemPoints" INTEGER NOT NULL DEFAULT 50,
  "maxRedeemPercentOfBill" INTEGER NOT NULL DEFAULT 100,
  "allowPartialRedemption" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaLoyaltyProgram_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaLoyaltyProgram_propertyId_key" UNIQUE ("propertyId"),
  CONSTRAINT "SpaLoyaltyProgram_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLoyaltyProgram_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaLoyaltyProgram_organizationId_idx" ON "SpaLoyaltyProgram"("organizationId");

CREATE TABLE IF NOT EXISTS "SpaLoyaltyAccount" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "guestId" UUID NOT NULL,
  "pointsBalance" INTEGER NOT NULL DEFAULT 0,
  "lifetimePointsEarned" INTEGER NOT NULL DEFAULT 0,
  "lifetimePointsRedeemed" INTEGER NOT NULL DEFAULT 0,
  "tierName" TEXT NOT NULL DEFAULT 'BRONZE',
  "lastActivityAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaLoyaltyAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaLoyaltyAccount_propertyId_guestId_key" UNIQUE ("propertyId", "guestId"),
  CONSTRAINT "SpaLoyaltyAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLoyaltyAccount_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLoyaltyAccount_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaLoyaltyAccount_org_prop_bal_idx" ON "SpaLoyaltyAccount"("organizationId", "propertyId", "pointsBalance");

CREATE TABLE IF NOT EXISTS "SpaLoyaltyTransaction" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "accountId" UUID NOT NULL,
  "guestId" UUID NOT NULL,
  "type" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "nairaValue" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "balanceAfter" INTEGER NOT NULL,
  "referenceType" TEXT,
  "referenceId" TEXT,
  "description" TEXT NOT NULL,
  "actorId" TEXT,
  "operationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SpaLoyaltyTransaction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaLoyaltyTransaction_operationId_key" UNIQUE ("operationId"),
  CONSTRAINT "SpaLoyaltyTransaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLoyaltyTransaction_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLoyaltyTransaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "SpaLoyaltyAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLoyaltyTransaction_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaLoyaltyTransaction_account_created_idx" ON "SpaLoyaltyTransaction"("accountId", "createdAt");
CREATE INDEX IF NOT EXISTS "SpaLoyaltyTransaction_prop_ref_idx" ON "SpaLoyaltyTransaction"("propertyId", "referenceType", "referenceId");
