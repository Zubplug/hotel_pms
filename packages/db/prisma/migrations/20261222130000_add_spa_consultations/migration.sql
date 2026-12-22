-- AlterTable: SpaService consultation fields
ALTER TABLE "SpaService"
  ADD COLUMN IF NOT EXISTS "isConsultation" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "consultationTier" TEXT NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN IF NOT EXISTS "consultationChannels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "consultationDurationOptions" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

-- AlterTable: SpaTherapist consultant fields
ALTER TABLE "SpaTherapist"
  ADD COLUMN IF NOT EXISTS "isConsultant" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "consultationChannels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "consultantBio" TEXT,
  ADD COLUMN IF NOT EXISTS "consultantPhotoUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "consultantRatingAvg" DECIMAL(3,2),
  ADD COLUMN IF NOT EXISTS "consultantRatingCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable: SpaAppointment consultation fields
ALTER TABLE "SpaAppointment"
  ADD COLUMN IF NOT EXISTS "consultationChannel" TEXT,
  ADD COLUMN IF NOT EXISTS "consultationStartedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "consultationEndedAt" TIMESTAMPTZ;

-- AlterTable: SpaAppointmentItem consultation notes
ALTER TABLE "SpaAppointmentItem"
  ADD COLUMN IF NOT EXISTS "consultationNotes" TEXT;

-- CreateTable: SpaConsultationRoom
CREATE TABLE IF NOT EXISTS "SpaConsultationRoom" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "appointmentItemId" UUID,
  "consultantId" UUID NOT NULL,
  "customerId" UUID,
  "channel" TEXT NOT NULL,
  "consultationTier" TEXT NOT NULL DEFAULT 'STANDARD',
  "professionalSummary" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "scheduledStart" TIMESTAMPTZ NOT NULL,
  "scheduledEnd" TIMESTAMPTZ NOT NULL,
  "startedAt" TIMESTAMPTZ,
  "endedAt" TIMESTAMPTZ,
  "customerJoinedAt" TIMESTAMPTZ,
  "consultantJoinedAt" TIMESTAMPTZ,
  "durationSeconds" INTEGER,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "SpaConsultationRoom_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaConsultationRoom_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationRoom_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationRoom_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationRoom_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationRoom_appointmentItemId_fkey" FOREIGN KEY ("appointmentItemId") REFERENCES "SpaAppointmentItem"("id") ON DELETE SET NULL,
  CONSTRAINT "SpaConsultationRoom_consultantId_fkey" FOREIGN KEY ("consultantId") REFERENCES "SpaTherapist"("id") ON DELETE RESTRICT,
  CONSTRAINT "SpaConsultationRoom_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Guest"("id") ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "SpaConsultationRoom_appointmentId_key" ON "SpaConsultationRoom"("appointmentId");

CREATE INDEX IF NOT EXISTS "SpaConsultationRoom_organizationId_propertyId_spaLocationId_idx" ON "SpaConsultationRoom"("organizationId", "propertyId", "spaLocationId");
CREATE INDEX IF NOT EXISTS "SpaConsultationRoom_appointmentId_idx" ON "SpaConsultationRoom"("appointmentId");
CREATE INDEX IF NOT EXISTS "SpaConsultationRoom_consultantId_scheduledStart_idx" ON "SpaConsultationRoom"("consultantId", "scheduledStart");
CREATE INDEX IF NOT EXISTS "SpaConsultationRoom_status_scheduledStart_idx" ON "SpaConsultationRoom"("status", "scheduledStart");

-- CreateTable: SpaConsultationMessage
CREATE TABLE IF NOT EXISTS "SpaConsultationMessage" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "roomId" UUID NOT NULL,
  "senderType" TEXT NOT NULL,
  "senderId" UUID,
  "body" TEXT NOT NULL,
  "attachmentId" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "SpaConsultationMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaConsultationMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationMessage_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationMessage_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "SpaConsultationRoom"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "SpaConsultationMessage_roomId_createdAt_idx" ON "SpaConsultationMessage"("roomId", "createdAt");
CREATE INDEX IF NOT EXISTS "SpaConsultationMessage_organizationId_propertyId_idx" ON "SpaConsultationMessage"("organizationId", "propertyId");

-- CreateTable: SpaConsultationEvent
CREATE TABLE IF NOT EXISTS "SpaConsultationEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "roomId" UUID NOT NULL,
  "eventType" TEXT NOT NULL,
  "actorType" TEXT,
  "actorId" UUID,
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "SpaConsultationEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaConsultationEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationEvent_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationEvent_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "SpaConsultationRoom"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "SpaConsultationEvent_roomId_createdAt_idx" ON "SpaConsultationEvent"("roomId", "createdAt");
CREATE INDEX IF NOT EXISTS "SpaConsultationEvent_organizationId_propertyId_idx" ON "SpaConsultationEvent"("organizationId", "propertyId");

-- CreateTable: SpaConsultationRating
CREATE TABLE IF NOT EXISTS "SpaConsultationRating" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "roomId" UUID NOT NULL,
  "rating" INTEGER NOT NULL,
  "review" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "SpaConsultationRating_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaConsultationRating_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationRating_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationRating_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationRating_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "SpaConsultationRoom"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SpaConsultationRating_appointmentId_key" ON "SpaConsultationRating"("appointmentId");
CREATE UNIQUE INDEX IF NOT EXISTS "SpaConsultationRating_roomId_key" ON "SpaConsultationRating"("roomId");
CREATE INDEX IF NOT EXISTS "SpaConsultationRating_organizationId_propertyId_idx" ON "SpaConsultationRating"("organizationId", "propertyId");

-- CreateTable: SpaConsultationFollowUp
CREATE TABLE IF NOT EXISTS "SpaConsultationFollowUp" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "roomId" UUID,
  "type" TEXT NOT NULL,
  "referenceId" UUID,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "SpaConsultationFollowUp_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaConsultationFollowUp_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationFollowUp_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationFollowUp_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationFollowUp_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "SpaConsultationRoom"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "SpaConsultationFollowUp_organizationId_propertyId_appointmentId_idx" ON "SpaConsultationFollowUp"("organizationId", "propertyId", "appointmentId");

-- CreateTable: SpaConsultationPurgeAudit
CREATE TABLE IF NOT EXISTS "SpaConsultationPurgeAudit" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "roomId" UUID NOT NULL,
  "purgedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "messageCount" INTEGER NOT NULL,
  "retentionMonths" INTEGER NOT NULL,
  CONSTRAINT "SpaConsultationPurgeAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaConsultationPurgeAudit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE,
  CONSTRAINT "SpaConsultationPurgeAudit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "SpaConsultationPurgeAudit_organizationId_propertyId_purgedAt_idx" ON "SpaConsultationPurgeAudit"("organizationId", "propertyId", "purgedAt");