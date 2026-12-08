-- Bally's legacy contract includes standard POS access in addition to its
-- Starter PMS agreement. Add one customer-specific terminal capacity unit so
-- it can operate one Front Desk workstation and one POS workstation without
-- changing the legacy plan price or the global Starter catalogue.

INSERT INTO "Entitlement" (
  "id", "organizationId", "propertyId", "productCode", "scopeKey", "status",
  "quantity", "startsAt", "activatedAt", "expiresAt", "metadata", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  s."organizationId",
  '6695b1a4-1186-4f36-a42e-5203ea863c13'::uuid,
  'ADDON_EXTRA_TERMINAL',
  s."organizationId"::text || ':6695b1a4-1186-4f36-a42e-5203ea863c13:ADDON_EXTRA_TERMINAL',
  'ACTIVE',
  1,
  s."currentPeriodStart",
  CURRENT_TIMESTAMP,
  s."currentPeriodEnd",
  jsonb_build_object(
    'source', 'customer_specific_legacy_override',
    'reason', 'Restore contracted second standard POS/Front Desk terminal without changing legacy pricing',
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
  AND EXISTS (
    SELECT 1 FROM "BillingProduct" p WHERE p."code" = 'ADDON_EXTRA_TERMINAL' AND p."active" = TRUE
  )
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
