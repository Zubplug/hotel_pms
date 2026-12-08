-- Phase 2 Starter supports one Front Desk outlet and one POS outlet, with two
-- licensed terminals. Existing legacy plans are not changed globally.

UPDATE "BillingPlan"
SET "metadata" = jsonb_set(
  COALESCE("metadata", '{}'::jsonb),
  '{maxOutlets}',
  '2'::jsonb,
  TRUE
), "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'STARTER_LAUNCH_2026';

-- Bally's contracted legacy agreement receives the second outlet as a
-- customer-specific override, matching its already-granted second terminal.
INSERT INTO "BillingProduct" (
  "id", "code", "name", "type", "active", "catalogVersion", "metadata", "createdAt", "updatedAt"
)
VALUES (
  gen_random_uuid(),
  'ADDON_EXTRA_OUTLET',
  'Additional POS outlet',
  'ADDON',
  TRUE,
  2,
  '{"family":"SCALE","unit":"OUTLET","capacityKey":"maxOutlets","capacityAmount":1,"sellable":false,"offlineCapable":true,"requiresProducts":["MODULE_OPERATIONS"],"version":2}'::jsonb,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO UPDATE SET
  "active" = TRUE,
  "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "Entitlement" (
  "id", "organizationId", "propertyId", "productCode", "scopeKey", "status",
  "quantity", "startsAt", "activatedAt", "expiresAt", "metadata", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  s."organizationId",
  '6695b1a4-1186-4f36-a42e-5203ea863c13'::uuid,
  'ADDON_EXTRA_OUTLET',
  s."organizationId"::text || ':6695b1a4-1186-4f36-a42e-5203ea863c13:ADDON_EXTRA_OUTLET',
  'ACTIVE',
  1,
  s."currentPeriodStart",
  CURRENT_TIMESTAMP,
  s."currentPeriodEnd",
  jsonb_build_object(
    'source', 'customer_specific_legacy_override',
    'reason', 'Restore contracted second Front Desk/POS outlet without changing legacy pricing',
    'approvedBy', 'LodgeCore HQ',
    'subscriptionId', s."id"::text
  ),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Subscription" s
JOIN "BillingPlan" plan ON plan."id" = s."planId"
WHERE s."organizationId" = '79228592-e289-4d6e-b925-662e44513707'::uuid
  AND s."status" = 'ACTIVE'
  AND plan."code" = 'ESSENTIAL'
  AND s."currentPeriodEnd" > CURRENT_TIMESTAMP
ON CONFLICT ("scopeKey") DO UPDATE SET
  "status" = 'ACTIVE',
  "quantity" = 1,
  "startsAt" = EXCLUDED."startsAt",
  "activatedAt" = CURRENT_TIMESTAMP,
  "expiresAt" = EXCLUDED."expiresAt",
  "suspendedAt" = NULL,
  "suspensionReason" = NULL,
  "metadata" = EXCLUDED."metadata",
  "updatedAt" = CURRENT_TIMESTAMP;
