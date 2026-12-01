CREATE TABLE "property_license_enrollments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "keyId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMPTZ,
    "createdBy" UUID,
    "activatedAt" TIMESTAMPTZ,
    "lastUsedAt" TIMESTAMPTZ,
    "activationCount" INTEGER NOT NULL DEFAULT 0,
    "rotatedAt" TIMESTAMPTZ,
    "revokedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "property_license_enrollments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "property_license_enrollments_propertyId_key" ON "property_license_enrollments"("propertyId");
CREATE UNIQUE INDEX "property_license_enrollments_keyId_key" ON "property_license_enrollments"("keyId");
CREATE UNIQUE INDEX "property_license_enrollments_keyHash_key" ON "property_license_enrollments"("keyHash");
CREATE INDEX "property_license_enrollments_organizationId_status_idx" ON "property_license_enrollments"("organizationId", "status");

ALTER TABLE "property_license_enrollments" ADD CONSTRAINT "property_license_enrollments_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "property_license_enrollments" ADD CONSTRAINT "property_license_enrollments_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
