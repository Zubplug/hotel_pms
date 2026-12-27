-- Additive, idempotent migration for LostAndFoundItem (offline-first item, photo & return tracking).
CREATE TABLE IF NOT EXISTS "LostAndFoundItem" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "referenceCode" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'OTHER',
  "description" TEXT,
  "photoUrl" TEXT,
  "foundLocation" TEXT NOT NULL,
  "roomNumber" TEXT,
  "foundByStaffId" UUID NOT NULL,
  "foundByName" TEXT NOT NULL,
  "foundAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "storageLocation" TEXT,
  "status" TEXT NOT NULL DEFAULT 'FOUND',
  "guestName" TEXT,
  "guestPhone" TEXT,
  "reservationId" UUID,
  "returnedToName" TEXT,
  "returnedToPhone" TEXT,
  "returnedIdType" TEXT,
  "returnedNotes" TEXT,
  "returnedByStaffId" UUID,
  "returnedByName" TEXT,
  "returnedAt" TIMESTAMPTZ,
  "disposedReason" TEXT,
  "disposedAt" TIMESTAMPTZ,
  "operationId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "LostAndFoundItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LostAndFoundItem_operationId_key"
  ON "LostAndFoundItem"("operationId");

CREATE INDEX IF NOT EXISTS "LostAndFoundItem_propertyId_status_foundAt_idx"
  ON "LostAndFoundItem"("propertyId", "status", "foundAt");

CREATE INDEX IF NOT EXISTS "LostAndFoundItem_propertyId_referenceCode_idx"
  ON "LostAndFoundItem"("propertyId", "referenceCode");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LostAndFoundItem_organizationId_fkey') THEN
    ALTER TABLE "LostAndFoundItem"
      ADD CONSTRAINT "LostAndFoundItem_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LostAndFoundItem_propertyId_fkey') THEN
    ALTER TABLE "LostAndFoundItem"
      ADD CONSTRAINT "LostAndFoundItem_propertyId_fkey"
      FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
