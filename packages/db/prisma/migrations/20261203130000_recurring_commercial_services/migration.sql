-- True recurring service billing. One-time service requests remain unchanged.
CREATE TABLE IF NOT EXISTS "CommercialServiceSubscription" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID,
  "productId" UUID NOT NULL,
  "priceId" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "providerPaymentPlanId" TEXT NOT NULL,
  "providerSubscriptionId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "currency" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "interval" TEXT NOT NULL,
  "currentPeriodStart" TIMESTAMPTZ,
  "currentPeriodEnd" TIMESTAMPTZ,
  "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT FALSE,
  "canceledAt" TIMESTAMPTZ,
  "lastTransactionId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommercialServiceSubscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommercialServiceSubscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceSubscription_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceSubscription_productId_fkey" FOREIGN KEY ("productId") REFERENCES "BillingProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceSubscription_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "BillingPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceSubscription_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CommercialServiceRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceSubscription_amount_check" CHECK ("amount" >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialServiceSubscription_providerPaymentPlanId_key" ON "CommercialServiceSubscription"("providerPaymentPlanId");
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialServiceSubscription_requestId_key" ON "CommercialServiceSubscription"("requestId");
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialServiceSubscription_lastTransactionId_key" ON "CommercialServiceSubscription"("lastTransactionId");
CREATE INDEX IF NOT EXISTS "CommercialServiceSubscription_organizationId_status_idx" ON "CommercialServiceSubscription"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "CommercialServiceSubscription_providerSubscriptionId_idx" ON "CommercialServiceSubscription"("providerSubscriptionId");
