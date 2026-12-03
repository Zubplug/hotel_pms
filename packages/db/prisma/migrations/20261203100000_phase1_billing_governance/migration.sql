-- Phase 1 commercial billing governance.
-- Additive only: existing subscriptions, prices, invoices and entitlements are preserved.

CREATE TABLE IF NOT EXISTS "BillingCatalogAudit" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "actorUserId" UUID,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "requestId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BillingCatalogAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillingCatalogAudit_requestId_key" UNIQUE ("requestId")
);
CREATE INDEX IF NOT EXISTS "BillingCatalogAudit_entityType_entityId_createdAt_idx"
  ON "BillingCatalogAudit"("entityType", "entityId", "createdAt");
CREATE INDEX IF NOT EXISTS "BillingCatalogAudit_actorUserId_createdAt_idx"
  ON "BillingCatalogAudit"("actorUserId", "createdAt");

ALTER TABLE "Subscription"
  ADD COLUMN IF NOT EXISTS "cancellationRequestedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "cancellationReason" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduledPlanId" UUID,
  ADD COLUMN IF NOT EXISTS "scheduledPlanEffectiveAt" TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Subscription_scheduledPlanId_fkey') THEN
    ALTER TABLE "Subscription"
      ADD CONSTRAINT "Subscription_scheduledPlanId_fkey"
      FOREIGN KEY ("scheduledPlanId") REFERENCES "BillingPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Subscription_scheduledPlanId_effective_idx"
  ON "Subscription"("scheduledPlanId", "scheduledPlanEffectiveAt");

CREATE TABLE IF NOT EXISTS "SubscriptionChangeRequest" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "subscriptionId" UUID NOT NULL,
  "targetPlanId" UUID,
  "type" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "effectiveAt" TIMESTAMPTZ,
  "reason" TEXT,
  "requestedByUserId" UUID,
  "idempotencyKey" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubscriptionChangeRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SubscriptionChangeRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SubscriptionChangeRequest_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SubscriptionChangeRequest_targetPlanId_fkey" FOREIGN KEY ("targetPlanId") REFERENCES "BillingPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "SubscriptionChangeRequest_idempotencyKey_key" ON "SubscriptionChangeRequest"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "SubscriptionChangeRequest_organizationId_status_idx" ON "SubscriptionChangeRequest"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "SubscriptionChangeRequest_subscriptionId_effectiveAt_idx" ON "SubscriptionChangeRequest"("subscriptionId", "effectiveAt");

CREATE TABLE IF NOT EXISTS "BillingPaymentMethodRequest" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "subscriptionId" UUID,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "provider" TEXT NOT NULL DEFAULT 'FLUTTERWAVE',
  "requestedByUserId" UUID,
  "notes" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BillingPaymentMethodRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillingPaymentMethodRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BillingPaymentMethodRequest_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "BillingPaymentMethodRequest_idempotencyKey_key" ON "BillingPaymentMethodRequest"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "BillingPaymentMethodRequest_organizationId_status_idx" ON "BillingPaymentMethodRequest"("organizationId", "status");

CREATE TABLE IF NOT EXISTS "BillingAccountingEntry" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "invoiceId" UUID,
  "entryType" TEXT NOT NULL,
  "entryDate" DATE NOT NULL,
  "currency" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "totalDebit" INTEGER NOT NULL,
  "totalCredit" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'POSTED',
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BillingAccountingEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillingAccountingEntry_reference_key" UNIQUE ("reference"),
  CONSTRAINT "BillingAccountingEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BillingAccountingEntry_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "BillingInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "BillingAccountingEntry_organizationId_entryDate_idx" ON "BillingAccountingEntry"("organizationId", "entryDate");
CREATE INDEX IF NOT EXISTS "BillingAccountingEntry_invoiceId_entryType_idx" ON "BillingAccountingEntry"("invoiceId", "entryType");

CREATE TABLE IF NOT EXISTS "BillingAccountingLine" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "entryId" UUID NOT NULL,
  "accountCode" TEXT NOT NULL,
  "debit" INTEGER NOT NULL DEFAULT 0,
  "credit" INTEGER NOT NULL DEFAULT 0,
  "description" TEXT,
  CONSTRAINT "BillingAccountingLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillingAccountingLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "BillingAccountingEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "BillingAccountingLine_entryId_idx" ON "BillingAccountingLine"("entryId");
CREATE INDEX IF NOT EXISTS "BillingAccountingLine_accountCode_idx" ON "BillingAccountingLine"("accountCode");
