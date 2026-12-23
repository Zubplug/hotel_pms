-- LodgeCore Spa, Salon, Barber, Nails and Beauty — Phase 5 Intake and Consent
-- Additive only: nullable columns, no data removed.
-- Intake and consent tables are already created in 20261223120000_add_spa_salon_beauty_platform.

-- AlterTable
ALTER TABLE "SpaService" ADD COLUMN "patchTestRequiredHours" INTEGER;

-- AlterTable
ALTER TABLE "SpaServiceVariant" ADD COLUMN "patchTestRequiredHours" INTEGER;
