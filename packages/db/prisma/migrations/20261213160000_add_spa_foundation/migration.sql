-- LodgeCore Spa & Wellness — Phase 1 Foundation
-- Additive migration for Property classification, Spa terminal/stock enums, and Spa domain tables.

ALTER TABLE "Property"
  ADD COLUMN IF NOT EXISTS "propertyType" TEXT NOT NULL DEFAULT 'HOTEL';

ALTER TYPE "PosTerminalType" ADD VALUE IF NOT EXISTS 'SPA_POS';
ALTER TYPE "PosTerminalType" ADD VALUE IF NOT EXISTS 'SPA_RECEPTION';

ALTER TYPE "StockTransactionSource" ADD VALUE IF NOT EXISTS 'SPA_CONSUMPTION';

CREATE TABLE IF NOT EXISTS "SpaLocation" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "posOutletId" UUID,
  "warehouseId" UUID,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'Africa/Lagos',
  "operatingHours" JSONB,
  "defaultTurnaroundMinutes" INTEGER NOT NULL DEFAULT 15,
  "allowOnlineBooking" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaLocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaLocation_posOutletId_key" UNIQUE ("posOutletId"),
  CONSTRAINT "SpaLocation_warehouseId_key" UNIQUE ("warehouseId"),
  CONSTRAINT "SpaLocation_propertyId_code_key" UNIQUE ("propertyId", "code"),
  CONSTRAINT "SpaLocation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLocation_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaLocation_posOutletId_fkey" FOREIGN KEY ("posOutletId") REFERENCES "PosOutlet"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaLocation_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaLocation_organizationId_propertyId_idx" ON "SpaLocation"("organizationId", "propertyId");

CREATE TABLE IF NOT EXISTS "SpaServiceCategory" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaServiceCategory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaServiceCategory_spaLocationId_name_key" UNIQUE ("spaLocationId", "name"),
  CONSTRAINT "SpaServiceCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaServiceCategory_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaServiceCategory_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaServiceCategory_organizationId_propertyId_idx" ON "SpaServiceCategory"("organizationId", "propertyId");

CREATE TABLE IF NOT EXISTS "SpaService" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "categoryId" UUID,
  "posProductId" UUID,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "treatmentType" TEXT NOT NULL DEFAULT 'MASSAGE',
  "durationMinutes" INTEGER NOT NULL DEFAULT 60,
  "bufferMinutes" INTEGER NOT NULL DEFAULT 15,
  "price" DECIMAL(18,4) NOT NULL,
  "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "taxTreatment" TEXT NOT NULL DEFAULT 'STANDARD',
  "requiresRoomType" TEXT,
  "allowPause" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaService_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaService_posProductId_key" UNIQUE ("posProductId"),
  CONSTRAINT "SpaService_spaLocationId_code_key" UNIQUE ("spaLocationId", "code"),
  CONSTRAINT "SpaService_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaService_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaService_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaService_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "SpaServiceCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaService_posProductId_fkey" FOREIGN KEY ("posProductId") REFERENCES "PosProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaService_organizationId_propertyId_idx" ON "SpaService"("organizationId", "propertyId");

CREATE TABLE IF NOT EXISTS "SpaTherapist" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "staffId" UUID,
  "displayName" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "bio" TEXT,
  "specialties" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "acceptingWalkIns" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaTherapist_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaTherapist_staffId_key" UNIQUE ("staffId"),
  CONSTRAINT "SpaTherapist_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapist_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapist_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapist_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaTherapist_organizationId_propertyId_spaLocationId_idx" ON "SpaTherapist"("organizationId", "propertyId", "spaLocationId");

CREATE TABLE IF NOT EXISTS "SpaTherapistService" (
  "id" UUID NOT NULL,
  "therapistId" UUID NOT NULL,
  "serviceId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SpaTherapistService_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaTherapistService_therapistId_serviceId_key" UNIQUE ("therapistId", "serviceId"),
  CONSTRAINT "SpaTherapistService_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTherapistService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SpaRoom" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "roomType" TEXT NOT NULL DEFAULT 'SINGLE',
  "capacity" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
  "turnaroundMinutes" INTEGER NOT NULL DEFAULT 15,
  "notes" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaRoom_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaRoom_spaLocationId_code_key" UNIQUE ("spaLocationId", "code"),
  CONSTRAINT "SpaRoom_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaRoom_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaRoom_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaRoom_organizationId_propertyId_idx" ON "SpaRoom"("organizationId", "propertyId");

CREATE TABLE IF NOT EXISTS "SpaEquipment" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "serialCode" TEXT,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
  "notes" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaEquipment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaEquipment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaEquipment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaEquipment_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaEquipment_organizationId_propertyId_spaLocationId_idx" ON "SpaEquipment"("organizationId", "propertyId", "spaLocationId");
