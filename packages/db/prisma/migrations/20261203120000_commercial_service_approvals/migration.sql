-- Approval-controlled professional services. Additive only.
CREATE TABLE IF NOT EXISTS "CommercialServiceRequest" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID,
  "productId" UUID NOT NULL,
  "priceId" UUID NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "requestedByUserId" UUID,
  "requestedByEmail" TEXT,
  "reviewedByUserId" UUID,
  "reviewedAt" TIMESTAMPTZ,
  "approvedAmount" INTEGER,
  "currency" TEXT NOT NULL,
  "customerNotes" TEXT,
  "reviewNotes" TEXT,
  "checkoutRef" TEXT,
  "paidAt" TIMESTAMPTZ,
  "completedAt" TIMESTAMPTZ,
  "metadata" JSONB,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommercialServiceRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommercialServiceRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceRequest_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceRequest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "BillingProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceRequest_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "BillingPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CommercialServiceRequest_quantity_check" CHECK ("quantity" > 0 AND "quantity" <= 25)
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialServiceRequest_idempotencyKey_key" ON "CommercialServiceRequest"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "CommercialServiceRequest_organizationId_status_createdAt_idx" ON "CommercialServiceRequest"("organizationId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "CommercialServiceRequest_productId_status_idx" ON "CommercialServiceRequest"("productId", "status");
CREATE INDEX IF NOT EXISTS "CommercialServiceRequest_propertyId_status_idx" ON "CommercialServiceRequest"("propertyId", "status");
