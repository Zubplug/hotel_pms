-- LodgeCore Spa & Wellness — Phase 6 Therapist Commission Rules, Accruals, Payroll & GL Accounts

INSERT INTO "ChartOfAccount" ("id", "propertyId", "code", "name", "type", "category", "normalBalance", "isActive", "createdAt", "updatedAt")
SELECT
  gen_random_uuid(),
  p."id",
  v.code,
  v.name,
  v.type::"AccountType",
  v.category,
  v.normal_balance::"BalanceSide",
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Property" p
CROSS JOIN (
  VALUES
    ('2155', 'Accrued Spa Commissions Payable', 'LIABILITY', 'Current Liabilities', 'CREDIT'),
    ('6150', 'Spa Commission Expense', 'EXPENSE', 'Operating Expenses', 'DEBIT')
) AS v(code, name, type, category, normal_balance)
ON CONFLICT ("propertyId", "code") DO NOTHING;

ALTER TABLE "Payslip" ADD COLUMN IF NOT EXISTS "spaCommission" DECIMAL(18,4) NOT NULL DEFAULT 0;
ALTER TABLE "SpaTreatmentSession" ADD COLUMN IF NOT EXISTS "commissionCalculatedAt" TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS "SpaCommissionRule" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "therapistId" UUID,
  "spaServiceId" UUID,
  "name" TEXT NOT NULL,
  "ruleType" TEXT NOT NULL DEFAULT 'PERCENTAGE',
  "rate" DECIMAL(10,4) NOT NULL,
  "eligibleBasis" TEXT NOT NULL DEFAULT 'NET_SERVICE_ONLY',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaCommissionRule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaCommissionRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommissionRule_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommissionRule_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommissionRule_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommissionRule_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaCommissionRule_org_prop_loc_active_idx" ON "SpaCommissionRule"("organizationId", "propertyId", "spaLocationId", "isActive");

CREATE TABLE IF NOT EXISTS "SpaCommission" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "therapistId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "spaServiceId" UUID,
  "ruleId" UUID,
  "payslipId" UUID,
  "eligibleRevenue" DECIMAL(18,4) NOT NULL,
  "commissionAmount" DECIMAL(18,4) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACCRUED',
  "earnedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approvedBy" UUID,
  "approvedAt" TIMESTAMPTZ,
  "paidAt" TIMESTAMPTZ,
  "journalEntryId" UUID,
  "notes" TEXT,
  "operationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaCommission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaCommission_sessionId_key" UNIQUE ("sessionId"),
  CONSTRAINT "SpaCommission_operationId_key" UNIQUE ("operationId"),
  CONSTRAINT "SpaCommission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommission_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommission_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommission_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommission_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "SpaTreatmentSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaCommission_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaCommission_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "SpaCommissionRule"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaCommission_payslipId_fkey" FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaCommission_org_prop_status_idx" ON "SpaCommission"("organizationId", "propertyId", "status");
CREATE INDEX IF NOT EXISTS "SpaCommission_therapistId_earnedAt_idx" ON "SpaCommission"("therapistId", "earnedAt");
