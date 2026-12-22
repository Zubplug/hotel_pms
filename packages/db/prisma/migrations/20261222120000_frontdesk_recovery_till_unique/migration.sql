-- One system recovery till per property for Front Desk late postings.
-- Recovery shifts carry no cash and must share one dedicated account.
-- Fold any duplicate recovery tills into the oldest one first so an existing
-- database cannot block the unique index.

WITH ranked AS (
  SELECT
    "id",
    FIRST_VALUE("id") OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS keeper_id,
    ROW_NUMBER() OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS rn
  FROM "CashAccount"
  WHERE "type" = 'FRONTDESK_TILL' AND "name" = 'Front Desk Recovery'
)
UPDATE "FrontdeskSession" s
SET "cashAccountId" = r.keeper_id
FROM ranked r
WHERE s."cashAccountId" = r."id" AND r.rn > 1;

WITH ranked AS (
  SELECT
    "id",
    FIRST_VALUE("id") OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS keeper_id,
    ROW_NUMBER() OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS rn
  FROM "CashAccount"
  WHERE "type" = 'FRONTDESK_TILL' AND "name" = 'Front Desk Recovery'
)
UPDATE "PosCashMovement" m
SET "sourceAccountId" = r.keeper_id
FROM ranked r
WHERE m."sourceAccountId" = r."id" AND r.rn > 1;

WITH ranked AS (
  SELECT
    "id",
    FIRST_VALUE("id") OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS keeper_id,
    ROW_NUMBER() OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS rn
  FROM "CashAccount"
  WHERE "type" = 'FRONTDESK_TILL' AND "name" = 'Front Desk Recovery'
)
UPDATE "PosCashMovement" m
SET "destinationAccountId" = r.keeper_id
FROM ranked r
WHERE m."destinationAccountId" = r."id" AND r.rn > 1;

WITH ranked AS (
  SELECT
    "id",
    FIRST_VALUE("id") OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS keeper_id,
    ROW_NUMBER() OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS rn
  FROM "CashAccount"
  WHERE "type" = 'FRONTDESK_TILL' AND "name" = 'Front Desk Recovery'
)
UPDATE "CashExpense" e
SET "cashAccountId" = r.keeper_id
FROM ranked r
WHERE e."cashAccountId" = r."id" AND r.rn > 1;

WITH ranked AS (
  SELECT
    "id",
    FIRST_VALUE("id") OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS keeper_id,
    ROW_NUMBER() OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS rn
  FROM "CashAccount"
  WHERE "type" = 'FRONTDESK_TILL' AND "name" = 'Front Desk Recovery'
)
UPDATE "BankDeposit" d
SET "bankAccountId" = r.keeper_id
FROM ranked r
WHERE d."bankAccountId" = r."id" AND r.rn > 1;

WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (PARTITION BY "propertyId" ORDER BY "createdAt", "id") AS rn
  FROM "CashAccount"
  WHERE "type" = 'FRONTDESK_TILL' AND "name" = 'Front Desk Recovery'
)
DELETE FROM "CashAccount" c
USING ranked r
WHERE c."id" = r."id" AND r.rn > 1;

-- Partial unique index: only the system recovery till is limited to one per
-- property. Normal Front Desk tills keep their existing naming freedom.
CREATE UNIQUE INDEX IF NOT EXISTS "CashAccount_property_recovery_till_key"
  ON "CashAccount" ("propertyId")
  WHERE "type" = 'FRONTDESK_TILL' AND "name" = 'Front Desk Recovery';
