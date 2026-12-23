-- LodgeCore Spa, Salon, Barber, Nails and Beauty — Phase 1 & 2 Data Foundation
-- Additive only: new tables, nullable snapshot columns, new indexes and foreign keys.
-- No existing columns are removed, renamed or retyped. Old rows keep working.
-- Apply this migration before deploying the web and website update.

-- AlterTable
ALTER TABLE "PosOrderItem" ADD COLUMN     "addonsSnapshot" JSONB,
ADD COLUMN     "serviceCodeSnapshot" TEXT,
ADD COLUMN     "serviceDepartmentSnapshot" TEXT,
ADD COLUMN     "serviceTypeSnapshot" TEXT,
ADD COLUMN     "variantNameSnapshot" TEXT;

-- AlterTable
ALTER TABLE "SpaService" ADD COLUMN     "department" TEXT NOT NULL DEFAULT 'SPA',
ADD COLUMN     "serviceType" TEXT NOT NULL DEFAULT 'MASSAGE';

-- AlterTable
ALTER TABLE "SpaAppointment" ADD COLUMN     "catalogueSnapshotVersion" INTEGER,
ADD COLUMN     "serviceSummarySnapshot" JSONB;

-- AlterTable
ALTER TABLE "SpaAppointmentItem" ADD COLUMN     "addonsSnapshot" JSONB,
ADD COLUMN     "addonsTotal" DECIMAL(18,4),
ADD COLUMN     "departmentSnapshot" TEXT,
ADD COLUMN     "resourceId" UUID,
ADD COLUMN     "serviceBasePrice" DECIMAL(18,4),
ADD COLUMN     "serviceCodeSnapshot" TEXT,
ADD COLUMN     "serviceNameSnapshot" TEXT,
ADD COLUMN     "serviceTypeSnapshot" TEXT,
ADD COLUMN     "taxTreatmentSnapshot" TEXT,
ADD COLUMN     "variantCodeSnapshot" TEXT,
ADD COLUMN     "variantId" UUID,
ADD COLUMN     "variantNameSnapshot" TEXT;

-- AlterTable
ALTER TABLE "SpaResourceBooking" ADD COLUMN     "resourceId" UUID;

-- AlterTable
ALTER TABLE "SpaMembership" ADD COLUMN     "eligibleServiceTypesSnapshot" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "planCodeSnapshot" TEXT,
ADD COLUMN     "planNameSnapshot" TEXT;

-- AlterTable
ALTER TABLE "SpaPackagePurchase" ADD COLUMN     "eligibleServiceSnapshot" JSONB,
ADD COLUMN     "packageNameSnapshot" TEXT,
ADD COLUMN     "packageTypeSnapshot" TEXT,
ADD COLUMN     "validityDaysSnapshot" INTEGER;

-- AlterTable
ALTER TABLE "SpaCreditLedger" ADD COLUMN     "creditDescriptionSnapshot" TEXT,
ADD COLUMN     "departmentSnapshot" TEXT,
ADD COLUMN     "serviceNameSnapshot" TEXT,
ADD COLUMN     "variantNameSnapshot" TEXT;

-- AlterTable
ALTER TABLE "SpaCommissionRule" ADD COLUMN     "department" TEXT,
ADD COLUMN     "serviceType" TEXT,
ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "SpaCommission" ADD COLUMN     "appointmentItemId" UUID,
ADD COLUMN     "departmentSnapshot" TEXT,
ADD COLUMN     "ruleNameSnapshot" TEXT,
ADD COLUMN     "ruleRateSnapshot" DECIMAL(10,4),
ADD COLUMN     "ruleTypeSnapshot" TEXT,
ADD COLUMN     "serviceNameSnapshot" TEXT,
ADD COLUMN     "variantNameSnapshot" TEXT;

-- CreateTable
CREATE TABLE "SpaServiceVariant" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaLocationId" UUID NOT NULL,
    "spaServiceId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "bufferMinutes" INTEGER NOT NULL DEFAULT 15,
    "price" DECIMAL(18,4) NOT NULL,
    "taxRate" DECIMAL(5,2),
    "attributes" JSONB,
    "posProductId" UUID,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaServiceVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaServiceAddon" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaLocationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(18,4) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 0,
    "bufferMinutes" INTEGER NOT NULL DEFAULT 0,
    "attributes" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaServiceAddon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaServiceAddonLink" (
    "id" UUID NOT NULL,
    "spaServiceId" UUID NOT NULL,
    "addonId" UUID NOT NULL,
    "variantId" UUID,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaServiceAddonLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaResource" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaLocationId" UUID NOT NULL,
    "legacyRoomId" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'TREATMENT_ROOM',
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "turnaroundMinutes" INTEGER NOT NULL DEFAULT 15,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaServiceResourceRequirement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaLocationId" UUID NOT NULL,
    "spaServiceId" UUID NOT NULL,
    "variantId" UUID,
    "addonId" UUID,
    "resourceKind" TEXT NOT NULL,
    "resourceId" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "allowFallback" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaServiceResourceRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaServiceStep" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaLocationId" UUID NOT NULL,
    "spaServiceId" UUID NOT NULL,
    "variantId" UUID,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "requiresTherapist" BOOLEAN NOT NULL DEFAULT true,
    "holdsTherapist" BOOLEAN NOT NULL DEFAULT true,
    "holdsResource" BOOLEAN NOT NULL DEFAULT true,
    "resourceKind" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaServiceStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaAppointmentItemStep" (
    "id" UUID NOT NULL,
    "appointmentItemId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "nameSnapshot" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "scheduledStart" TIMESTAMPTZ NOT NULL,
    "scheduledEnd" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "therapistId" UUID,
    "resourceId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaAppointmentItemStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaServiceFormField" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaLocationId" UUID NOT NULL,
    "spaServiceId" UUID NOT NULL,
    "variantId" UUID,
    "fieldKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "fieldType" TEXT NOT NULL DEFAULT 'TEXT',
    "options" JSONB,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "isSafety" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaServiceFormField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaServiceConsentTemplate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaLocationId" UUID NOT NULL,
    "spaServiceId" UUID NOT NULL,
    "variantId" UUID,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0',
    "requiresSignature" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "SpaServiceConsentTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaAppointmentIntake" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "appointmentItemId" UUID,
    "fieldKey" TEXT NOT NULL,
    "labelSnapshot" TEXT NOT NULL,
    "value" TEXT,
    "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "capturedBy" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaAppointmentIntake_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaAppointmentConsent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "appointmentItemId" UUID,
    "templateId" UUID,
    "titleSnapshot" TEXT NOT NULL,
    "bodySnapshot" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "signedName" TEXT,
    "signedAt" TIMESTAMPTZ,
    "capturedBy" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaAppointmentConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaPackageEligibleItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "spaPackageId" UUID NOT NULL,
    "spaServiceId" UUID,
    "variantId" UUID,
    "department" TEXT,
    "serviceType" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaPackageEligibleItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SpaServiceVariant_posProductId_key" ON "SpaServiceVariant"("posProductId");

-- CreateIndex
CREATE INDEX "SpaServiceVariant_organizationId_propertyId_spaLocationId_idx" ON "SpaServiceVariant"("organizationId", "propertyId", "spaLocationId");

-- CreateIndex
CREATE UNIQUE INDEX "SpaServiceVariant_spaServiceId_code_key" ON "SpaServiceVariant"("spaServiceId", "code");

-- CreateIndex
CREATE INDEX "SpaServiceAddon_organizationId_propertyId_spaLocationId_idx" ON "SpaServiceAddon"("organizationId", "propertyId", "spaLocationId");

-- CreateIndex
CREATE UNIQUE INDEX "SpaServiceAddon_spaLocationId_code_key" ON "SpaServiceAddon"("spaLocationId", "code");

-- CreateIndex
CREATE INDEX "SpaServiceAddonLink_spaServiceId_addonId_idx" ON "SpaServiceAddonLink"("spaServiceId", "addonId");

-- CreateIndex
CREATE INDEX "SpaServiceAddonLink_addonId_idx" ON "SpaServiceAddonLink"("addonId");

-- CreateIndex
CREATE UNIQUE INDEX "SpaResource_legacyRoomId_key" ON "SpaResource"("legacyRoomId");

-- CreateIndex
CREATE INDEX "SpaResource_organizationId_propertyId_spaLocationId_kind_idx" ON "SpaResource"("organizationId", "propertyId", "spaLocationId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "SpaResource_spaLocationId_code_key" ON "SpaResource"("spaLocationId", "code");

-- CreateIndex
CREATE INDEX "SpaServiceResourceRequirement_spaServiceId_idx" ON "SpaServiceResourceRequirement"("spaServiceId");

-- CreateIndex
CREATE INDEX "SpaServiceResourceRequirement_spaLocationId_resourceKind_idx" ON "SpaServiceResourceRequirement"("spaLocationId", "resourceKind");

-- CreateIndex
CREATE INDEX "SpaServiceStep_spaServiceId_sequence_idx" ON "SpaServiceStep"("spaServiceId", "sequence");

-- CreateIndex
CREATE INDEX "SpaAppointmentItemStep_appointmentItemId_sequence_idx" ON "SpaAppointmentItemStep"("appointmentItemId", "sequence");

-- CreateIndex
CREATE INDEX "SpaServiceFormField_spaServiceId_idx" ON "SpaServiceFormField"("spaServiceId");

-- CreateIndex
CREATE INDEX "SpaServiceConsentTemplate_spaServiceId_idx" ON "SpaServiceConsentTemplate"("spaServiceId");

-- CreateIndex
CREATE INDEX "SpaAppointmentIntake_appointmentId_idx" ON "SpaAppointmentIntake"("appointmentId");

-- CreateIndex
CREATE INDEX "SpaAppointmentConsent_appointmentId_idx" ON "SpaAppointmentConsent"("appointmentId");

-- CreateIndex
CREATE INDEX "SpaPackageEligibleItem_spaPackageId_idx" ON "SpaPackageEligibleItem"("spaPackageId");

-- CreateIndex
CREATE INDEX "SpaResourceBooking_spaLocationId_resourceId_startsAt_buffer_idx" ON "SpaResourceBooking"("spaLocationId", "resourceId", "startsAt", "bufferEndsAt");

-- AddForeignKey
ALTER TABLE "SpaAppointmentItem" ADD CONSTRAINT "SpaAppointmentItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaAppointmentItem" ADD CONSTRAINT "SpaAppointmentItem_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "SpaResource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaResourceBooking" ADD CONSTRAINT "SpaResourceBooking_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "SpaResource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaCommissionRule" ADD CONSTRAINT "SpaCommissionRule_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaCommission" ADD CONSTRAINT "SpaCommission_appointmentItemId_fkey" FOREIGN KEY ("appointmentItemId") REFERENCES "SpaAppointmentItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceVariant" ADD CONSTRAINT "SpaServiceVariant_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceAddonLink" ADD CONSTRAINT "SpaServiceAddonLink_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceAddonLink" ADD CONSTRAINT "SpaServiceAddonLink_addonId_fkey" FOREIGN KEY ("addonId") REFERENCES "SpaServiceAddon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceAddonLink" ADD CONSTRAINT "SpaServiceAddonLink_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaResource" ADD CONSTRAINT "SpaResource_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaResource" ADD CONSTRAINT "SpaResource_legacyRoomId_fkey" FOREIGN KEY ("legacyRoomId") REFERENCES "SpaRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceResourceRequirement" ADD CONSTRAINT "SpaServiceResourceRequirement_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceResourceRequirement" ADD CONSTRAINT "SpaServiceResourceRequirement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceResourceRequirement" ADD CONSTRAINT "SpaServiceResourceRequirement_addonId_fkey" FOREIGN KEY ("addonId") REFERENCES "SpaServiceAddon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceResourceRequirement" ADD CONSTRAINT "SpaServiceResourceRequirement_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "SpaResource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceStep" ADD CONSTRAINT "SpaServiceStep_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceStep" ADD CONSTRAINT "SpaServiceStep_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaAppointmentItemStep" ADD CONSTRAINT "SpaAppointmentItemStep_appointmentItemId_fkey" FOREIGN KEY ("appointmentItemId") REFERENCES "SpaAppointmentItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceFormField" ADD CONSTRAINT "SpaServiceFormField_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceFormField" ADD CONSTRAINT "SpaServiceFormField_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceConsentTemplate" ADD CONSTRAINT "SpaServiceConsentTemplate_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaServiceConsentTemplate" ADD CONSTRAINT "SpaServiceConsentTemplate_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaAppointmentIntake" ADD CONSTRAINT "SpaAppointmentIntake_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaAppointmentConsent" ADD CONSTRAINT "SpaAppointmentConsent_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaPackageEligibleItem" ADD CONSTRAINT "SpaPackageEligibleItem_spaPackageId_fkey" FOREIGN KEY ("spaPackageId") REFERENCES "SpaPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaPackageEligibleItem" ADD CONSTRAINT "SpaPackageEligibleItem_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaPackageEligibleItem" ADD CONSTRAINT "SpaPackageEligibleItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "SpaServiceVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

