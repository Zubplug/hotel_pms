-- LodgeCore Spa & Wellness — Phase 2 Appointments, Resource Allocation & Treatment Sessions

CREATE TABLE IF NOT EXISTS "SpaAppointment" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "appointmentNumber" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'WALK_IN',
  "customerType" TEXT NOT NULL DEFAULT 'EXTERNAL',
  "guestId" UUID,
  "reservationId" UUID,
  "roomId" UUID,
  "folioId" UUID,
  "posOrderId" UUID,
  "customerName" TEXT NOT NULL,
  "customerPhone" TEXT,
  "customerEmail" TEXT,
  "roomNumberSnapshot" TEXT,
  "scheduledStart" TIMESTAMPTZ NOT NULL,
  "scheduledEnd" TIMESTAMPTZ NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
  "notes" TEXT,
  "operationId" TEXT,
  "deviceId" TEXT,
  "createdBy" UUID,
  "checkedInAt" TIMESTAMPTZ,
  "completedAt" TIMESTAMPTZ,
  "cancelledAt" TIMESTAMPTZ,
  "cancelReason" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaAppointment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaAppointment_operationId_key" UNIQUE ("operationId"),
  CONSTRAINT "SpaAppointment_propertyId_appointmentNumber_key" UNIQUE ("propertyId", "appointmentNumber"),
  CONSTRAINT "SpaAppointment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointment_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointment_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointment_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointment_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointment_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointment_posOrderId_fkey" FOREIGN KEY ("posOrderId") REFERENCES "PosOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaAppointment_org_prop_loc_start_idx" ON "SpaAppointment"("organizationId", "propertyId", "spaLocationId", "scheduledStart");
CREATE INDEX IF NOT EXISTS "SpaAppointment_spaLocationId_status_scheduledStart_idx" ON "SpaAppointment"("spaLocationId", "status", "scheduledStart");

CREATE TABLE IF NOT EXISTS "SpaAppointmentItem" (
  "id" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "spaServiceId" UUID NOT NULL,
  "therapistId" UUID,
  "roomId" UUID,
  "scheduledStart" TIMESTAMPTZ NOT NULL,
  "scheduledEnd" TIMESTAMPTZ NOT NULL,
  "durationMinutes" INTEGER NOT NULL,
  "bufferMinutes" INTEGER NOT NULL DEFAULT 15,
  "unitPrice" DECIMAL(18,4) NOT NULL,
  "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaAppointmentItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaAppointmentItem_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointmentItem_spaServiceId_fkey" FOREIGN KEY ("spaServiceId") REFERENCES "SpaService"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointmentItem_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaAppointmentItem_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "SpaRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaAppointmentItem_appointmentId_idx" ON "SpaAppointmentItem"("appointmentId");
CREATE INDEX IF NOT EXISTS "SpaAppointmentItem_therapistId_scheduledStart_idx" ON "SpaAppointmentItem"("therapistId", "scheduledStart");
CREATE INDEX IF NOT EXISTS "SpaAppointmentItem_roomId_scheduledStart_idx" ON "SpaAppointmentItem"("roomId", "scheduledStart");

CREATE TABLE IF NOT EXISTS "SpaResourceBooking" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "appointmentItemId" UUID,
  "roomId" UUID,
  "therapistId" UUID,
  "equipmentId" UUID,
  "startsAt" TIMESTAMPTZ NOT NULL,
  "endsAt" TIMESTAMPTZ NOT NULL,
  "bufferEndsAt" TIMESTAMPTZ NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaResourceBooking_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaResourceBooking_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaResourceBooking_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaResourceBooking_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaResourceBooking_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "SpaAppointment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaResourceBooking_appointmentItemId_fkey" FOREIGN KEY ("appointmentItemId") REFERENCES "SpaAppointmentItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaResourceBooking_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "SpaRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaResourceBooking_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaResourceBooking_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "SpaEquipment"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaResourceBooking_therapist_window_idx" ON "SpaResourceBooking"("spaLocationId", "therapistId", "startsAt", "bufferEndsAt");
CREATE INDEX IF NOT EXISTS "SpaResourceBooking_room_window_idx" ON "SpaResourceBooking"("spaLocationId", "roomId", "startsAt", "bufferEndsAt");
CREATE INDEX IF NOT EXISTS "SpaResourceBooking_appointmentId_idx" ON "SpaResourceBooking"("appointmentId");

CREATE TABLE IF NOT EXISTS "SpaTreatmentSession" (
  "id" UUID NOT NULL,
  "appointmentItemId" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "spaLocationId" UUID NOT NULL,
  "therapistId" UUID,
  "roomId" UUID,
  "status" TEXT NOT NULL DEFAULT 'READY',
  "startedAt" TIMESTAMPTZ,
  "pausedAt" TIMESTAMPTZ,
  "totalPausedSeconds" INTEGER NOT NULL DEFAULT 0,
  "completedAt" TIMESTAMPTZ,
  "therapistNotes" TEXT,
  "recommendedProductNote" TEXT,
  "operationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "SpaTreatmentSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpaTreatmentSession_appointmentItemId_key" UNIQUE ("appointmentItemId"),
  CONSTRAINT "SpaTreatmentSession_operationId_key" UNIQUE ("operationId"),
  CONSTRAINT "SpaTreatmentSession_appointmentItemId_fkey" FOREIGN KEY ("appointmentItemId") REFERENCES "SpaAppointmentItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTreatmentSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTreatmentSession_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTreatmentSession_spaLocationId_fkey" FOREIGN KEY ("spaLocationId") REFERENCES "SpaLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SpaTreatmentSession_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "SpaTherapist"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SpaTreatmentSession_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "SpaRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SpaTreatmentSession_org_prop_loc_status_idx" ON "SpaTreatmentSession"("organizationId", "propertyId", "spaLocationId", "status");
CREATE INDEX IF NOT EXISTS "SpaTreatmentSession_therapistId_status_idx" ON "SpaTreatmentSession"("therapistId", "status");
