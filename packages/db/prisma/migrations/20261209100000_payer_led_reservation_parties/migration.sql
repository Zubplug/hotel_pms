-- Payer-led linked reservations: each guest keeps an independent reservation,
-- room, folio and checkout lifecycle while the party shares one payer.
CREATE TABLE "ReservationParty" (
  "id" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "reference" TEXT NOT NULL,
  "payerGuestId" UUID NOT NULL,
  "payerReservationId" UUID,
  "billingMode" TEXT NOT NULL DEFAULT 'LEAD_PAYER',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "createdBy" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReservationParty_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReservationParty_reference_key" UNIQUE ("reference"),
  CONSTRAINT "ReservationParty_payerReservationId_key" UNIQUE ("payerReservationId"),
  CONSTRAINT "ReservationParty_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ReservationParty_payerGuestId_fkey" FOREIGN KEY ("payerGuestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ReservationParty_payerReservationId_fkey" FOREIGN KEY ("payerReservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

ALTER TABLE "Reservation" ADD COLUMN "partyId" UUID;
ALTER TABLE "Reservation" ADD COLUMN "partyRole" TEXT;
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_partyId_fkey"
  FOREIGN KEY ("partyId") REFERENCES "ReservationParty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "ReservationParty_propertyId_status_idx" ON "ReservationParty"("propertyId", "status");
CREATE INDEX "ReservationParty_payerGuestId_idx" ON "ReservationParty"("payerGuestId");
CREATE INDEX "Reservation_partyId_status_idx" ON "Reservation"("partyId", "status");

ALTER TABLE "Folio" ADD COLUMN "billingFolioId" UUID;
CREATE INDEX "Folio_billingFolioId_idx" ON "Folio"("billingFolioId");
