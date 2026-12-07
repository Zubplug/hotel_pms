-- Property-scoped public hotel booking promotions.
-- Additive only: Food Commerce promotions and existing reservations are untouched.
ALTER TABLE "BookingHold" ADD COLUMN IF NOT EXISTS "promotionCode" TEXT;

CREATE TABLE IF NOT EXISTS "HotelBookingPromotion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "discountBps" INTEGER NOT NULL,
  "validFrom" TIMESTAMPTZ NOT NULL,
  "validTo" TIMESTAMPTZ NOT NULL,
  "stayFrom" DATE,
  "stayTo" DATE,
  "minimumNights" INTEGER NOT NULL DEFAULT 1,
  "maximumNights" INTEGER,
  "maxUsesTotal" INTEGER,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "roomTypeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "websiteOnly" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdByUserId" UUID,
  "updatedByUserId" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HotelBookingPromotion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HotelBookingPromotion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HotelBookingPromotion_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HotelBookingPromotion_discountBps_check" CHECK ("discountBps" > 0 AND "discountBps" <= 10000),
  CONSTRAINT "HotelBookingPromotion_dates_check" CHECK ("validTo" > "validFrom"),
  CONSTRAINT "HotelBookingPromotion_nights_check" CHECK ("minimumNights" > 0 AND ("maximumNights" IS NULL OR "maximumNights" >= "minimumNights")),
  CONSTRAINT "HotelBookingPromotion_uses_check" CHECK ("maxUsesTotal" IS NULL OR "maxUsesTotal" > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "HotelBookingPromotion_propertyId_code_key" ON "HotelBookingPromotion"("propertyId", "code");
CREATE INDEX IF NOT EXISTS "HotelBookingPromotion_propertyId_status_validFrom_validTo_idx" ON "HotelBookingPromotion"("propertyId", "status", "validFrom", "validTo");

CREATE TABLE IF NOT EXISTS "HotelBookingPromotionRedemption" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "promotionId" UUID NOT NULL,
  "reservationId" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "discountAmount" DECIMAL(18,4) NOT NULL,
  "currency" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HotelBookingPromotionRedemption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HotelBookingPromotionRedemption_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "HotelBookingPromotion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "HotelBookingPromotionRedemption_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "HotelBookingPromotionRedemption_reservationId_key" ON "HotelBookingPromotionRedemption"("reservationId");
CREATE UNIQUE INDEX IF NOT EXISTS "HotelBookingPromotionRedemption_promotionId_reservationId_key" ON "HotelBookingPromotionRedemption"("promotionId", "reservationId");
CREATE INDEX IF NOT EXISTS "HotelBookingPromotionRedemption_promotionId_createdAt_idx" ON "HotelBookingPromotionRedemption"("promotionId", "createdAt");
