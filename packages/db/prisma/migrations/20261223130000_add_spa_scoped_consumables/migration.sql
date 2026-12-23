-- CreateTable
CREATE TABLE "SpaServiceScopedConsumable" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaServiceId" UUID NOT NULL,
    "variantId" UUID,
    "addonId" UUID,
    "stockItemId" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unitOfMeasure" "UnitOfMeasure" NOT NULL,
    "consumptionType" TEXT NOT NULL DEFAULT 'CONSUMABLE',
    "autoDeductOnComplete" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaServiceScopedConsumable_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SpaServiceScopedConsumable_spaServiceId_idx" ON "SpaServiceScopedConsumable"("spaServiceId");

-- CreateIndex
CREATE INDEX "SpaServiceScopedConsumable_variantId_idx" ON "SpaServiceScopedConsumable"("variantId");

-- CreateIndex
CREATE INDEX "SpaServiceScopedConsumable_addonId_idx" ON "SpaServiceScopedConsumable"("addonId");

-- CreateIndex
CREATE INDEX "SpaServiceScopedConsumable_organizationId_propertyId_idx" ON "SpaServiceScopedConsumable"("organizationId", "propertyId");

-- AddForeignKey
ALTER TABLE "SpaServiceScopedConsumable" ADD CONSTRAINT "SpaServiceScopedConsumable_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceScopedConsumable" ADD CONSTRAINT "SpaServiceScopedConsumable_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceScopedConsumable" ADD CONSTRAINT "SpaServiceScopedConsumable_addonId_fkey" FOREIGN KEY ("addonId") REFERENCES "SpaServiceAddon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceScopedConsumable" ADD CONSTRAINT "SpaServiceScopedConsumable_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "StockItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

