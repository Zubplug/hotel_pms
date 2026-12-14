-- LodgeCore Spa & Wellness — Phase 3 Retail Inventory, Stock Batches, Consumables & Recommendations

ALTER TABLE "StockItem" ADD COLUMN IF NOT EXISTS "trackBatches" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "SpaTreatmentSession" ADD COLUMN IF NOT EXISTS "consumablesDeductedAt" TIMESTAMPTZ;
ALTER TABLE "SpaTreatmentSession" ADD COLUMN IF NOT EXISTS "consumableCostTotal" DECIMAL(18,4) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "StockBatch" (
  "id" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "warehouseId" UUID NOT NULL,
  "stockItemId" UUID NOT NULL,
  "batchNumber" TEXT NOT NULL,
  "expiryDate" DATE,
  "quantityReceived" DECIMAL(18,4) NOT NULL,
  "quantityRemaining" DECIMAL(18,4) NOT NULL,
  "unitCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "supplierName" TEXT,
  "notes" TEXT,
  "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "isExpired" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "StockBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockBatch_stockItemId_batchNumber_key" UNIQUE ("stockItemId", "batchNumber"),
  CONSTRAINT "StockBatch_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StockBatch_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StockBatch_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StockBatch_propertyId_warehouseId_expiryDate_idx" ON "StockBatch"("propertyId", "warehouseId", "expiryDate");
CREATE INDEX IF NOT EXISTS "StockBatch_stockItemId_expiryDate_receivedAt_idx" ON "StockBatch"("stockItemId", "expiryDate", "receivedAt");

ALTER TABLE "StockTransaction" ADD COLUMN IF NOT EXISTS "stockBatchId" UUID;
ALTER TABLE "StockTransaction" ADD COLUMN IF NOT EXISTS "spaTreatmentSessionId" UUID;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockTransaction_stockBatchId_fkey') THEN
    ALTER TABLE "StockTransaction" ADD CONSTRAINT "StockTransaction_stockBatchId_fkey"
      FOREIGN KEY ("stockBatchId") REFERENCES "StockBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockTransaction_spaTreatmentSessionId_fkey') THEN
    ALTER TABLE "StockTransaction" ADD CONSTRAINT "StockTransaction_spaTreatmentSessionId_fkey"
      FOREIGN KEY ("spaTreatmentSessionId") REFERENCES "SpaTreatmentSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "StockTransaction_spaTreatmentSessionId_idx" ON "StockTransaction"("spaTreatmentSessionId");

CREATE TABLE IF NOT EXISTS "SpaRetailProduct" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "posProductId" UUID NOT NULL,
  "stockItemId" UUID,
  "brand" TEXT,
  "variantLabel" TEXT,
  "barcode" TEXT,
  "retailPrice" DECIMAL(18,4) NOT NULL,
  "isSellableOnline" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaRetailProduct_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaRetailProduct_posProductId_key" UNIQUE ("posProductId"),
  CONSTRAINT "SpaRetailProduct_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaRetailProduct_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaRetailProduct_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaRetailProduct_posProductId_fkey" FOREIGN KEY ("posProductId") REFERENCES "PosProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaRetailProduct_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaRetailProduct_org_prop_loc_idx" ON "SpaRetailProduct"("organizationId", "propertyId", "spaLocationId");
CREATE INDEX IF NOT EXISTS "SpaRetailProduct_barcode_idx" ON "SpaRetailProduct"("barcode");

CREATE TABLE IF NOT EXISTS "SpaServiceConsumable" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaServiceId" UUID NOT NULL,
  "stockItemId" UUID NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL,
  "unitOfMeasure" "UnitOfMeasure" NOT NULL,
  "consumptionType" TEXT NOT NULL DEFAULT 'CONSUMABLE',
  "autoDeductOnComplete" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaServiceConsumable_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaServiceConsumable_spaServiceId_stockItemId_key" UNIQUE ("spaServiceId", "stockItemId"),
  CONSTRAINT "SpaServiceConsumable_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaServiceConsumable_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaServiceConsumable_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaServiceConsumable_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaServiceConsumable_org_prop_idx" ON "SpaServiceConsumable"("organizationId", "propertyId");

CREATE TABLE IF NOT EXISTS "SpaProductRecommendation" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaServiceId" UUID NOT NULL,
  "posProductId" UUID NOT NULL,
  "reasonNote" TEXT,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaProductRecommendation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaProductRecommendation_spaServiceId_posProductId_key" UNIQUE ("spaServiceId", "posProductId"),
  CONSTRAINT "SpaProductRecommendation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaProductRecommendation_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaProductRecommendation_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaProductRecommendation_posProductId_fkey" FOREIGN KEY ("posProductId") REFERENCES "PosProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaProductRecommendation_org_prop_idx" ON "SpaProductRecommendation"("organizationId", "propertyId");
