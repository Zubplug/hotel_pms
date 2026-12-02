-- Make desktop terminal eligibility explicit. The operational `type` and the
-- terminal-family `posType` are not sufficient because legacy operational
-- outlets were historically backfilled as RESTAURANT_POS.
ALTER TABLE "PosOutlet"
  ADD COLUMN "desktopTerminalEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Existing registered terminals are authoritative. Never hide or invalidate
-- an outlet that already has a non-revoked terminal.
UPDATE "PosOutlet" o
SET "desktopTerminalEnabled" = true
WHERE EXISTS (
  SELECT 1
  FROM "pos_terminals" t
  WHERE t."outletId" = o."id"
    AND t."registrationState" <> 'REVOKED'
);

-- Front Desk is provisionable under the PMS entitlement.
UPDATE "PosOutlet"
SET "desktopTerminalEnabled" = true,
    "posType" = 'FRONT_DESK'::"PosTerminalType"
WHERE UPPER("type") = 'FRONT_DESK';

-- Repair the terminal family for clearly identifiable legacy outlet types.
UPDATE "PosOutlet"
SET "posType" = CASE
  WHEN UPPER("type") = 'BAR' AND UPPER("name") LIKE '%POOL%' THEN 'POOL_POS'::"PosTerminalType"
  WHEN UPPER("type") = 'BAR' THEN 'BAR_POS'::"PosTerminalType"
  WHEN UPPER("name") LIKE '%POOL%' THEN 'POOL_POS'::"PosTerminalType"
  WHEN UPPER("name") LIKE '%CLUB%' THEN 'CLUB_POS'::"PosTerminalType"
  WHEN UPPER("type") = 'RESTAURANT' THEN 'RESTAURANT_POS'::"PosTerminalType"
  ELSE 'BACK_OFFICE'::"PosTerminalType"
END
WHERE UPPER("type") <> 'FRONT_DESK';

-- Operational-only outlets must not be selectable for desktop provisioning,
-- even when their historical posType was RESTAURANT_POS.
UPDATE "PosOutlet"
SET "desktopTerminalEnabled" = false,
    "posType" = 'BACK_OFFICE'::"PosTerminalType"
WHERE UPPER("type") IN ('HOUSEKEEPING', 'RECREATION', 'OPERATIONS', 'LAUNDRY', 'MAINTENANCE')
   OR UPPER("name") LIKE '%LAUNDRY%'
   OR UPPER("name") LIKE '%HOUSEKEEP%'
   OR UPPER("name") LIKE '%KITCHEN%STORE%'
   OR UPPER("name") LIKE '%BACK OFFICE%';

-- Known hospitality terminal outlets that were historically stored with a
-- generic RESTAURANT_POS value remain provisionable under their correct family.
UPDATE "PosOutlet"
SET "desktopTerminalEnabled" = true,
    "posType" = CASE
      WHEN UPPER("name") LIKE '%POOL%' OR UPPER("type") = 'RECREATION' THEN 'POOL_POS'::"PosTerminalType"
      WHEN UPPER("name") LIKE '%CLUB%' THEN 'CLUB_POS'::"PosTerminalType"
      WHEN UPPER("type") = 'BAR' THEN 'BAR_POS'::"PosTerminalType"
      ELSE 'RESTAURANT_POS'::"PosTerminalType"
    END
WHERE (
    UPPER("type") IN ('RESTAURANT', 'BAR', 'RECREATION')
    OR UPPER("name") LIKE '%POOL%'
    OR UPPER("name") LIKE '%CLUB%'
  )
  AND UPPER("name") NOT LIKE '%LAUNDRY%'
  AND UPPER("name") NOT LIKE '%HOUSEKEEP%'
  AND UPPER("name") NOT LIKE '%KITCHEN%STORE%'
  AND UPPER("name") NOT LIKE '%BACK OFFICE%';

-- Existing non-revoked terminals win over the operational-name safeguards.
-- This keeps legacy terminal identity and routing intact.
UPDATE "PosOutlet" o
SET "desktopTerminalEnabled" = true
WHERE EXISTS (
  SELECT 1
  FROM "pos_terminals" t
  WHERE t."outletId" = o."id"
    AND t."registrationState" <> 'REVOKED'
);
