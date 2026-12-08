-- Grandfather Stanzel Grand Resort into the advanced operating capabilities
-- already agreed for its legacy Enterprise deployment.
--
-- This is intentionally property-scoped and additive. It does not change the
-- legacy catalogue definition for every Enterprise customer, does not alter
-- the subscription price, and does not grant these modules to Starter users.
-- The grants are copied from Stanzel's active PLAN_ENTERPRISE entitlement so
-- they end when the existing agreement ends.

INSERT INTO "BillingProduct" (
  "id", "code", "name", "type", "active", "catalogVersion", "metadata", "createdAt", "updatedAt"
)
VALUES
  (
    gen_random_uuid(), 'MODULE_ADVANCED_INVENTORY', 'Advanced inventory operations', 'BASE', TRUE, 2,
    '{"family":"MODULE","offlineCapable":true,"requiresPlanTier":"PROFESSIONAL","sellable":false}'::jsonb,
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), 'MODULE_CORPORATE', 'Corporate accounts and city ledger', 'BASE', TRUE, 2,
    '{"family":"MODULE","offlineCapable":true,"requiresPlanTier":"PROFESSIONAL","sellable":false}'::jsonb,
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), 'MODULE_ADVANCED_FNB', 'Advanced food and beverage operations', 'BASE', TRUE, 2,
    '{"family":"MODULE","offlineCapable":true,"requiresPlanTier":"PROFESSIONAL","sellable":false}'::jsonb,
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  )
ON CONFLICT ("code") DO UPDATE SET
  "active" = TRUE,
  "updatedAt" = CURRENT_TIMESTAMP;

WITH stanzel AS (
  SELECT p."id" AS "propertyId", p."organizationId"
  FROM "Property" p
  WHERE p."id" = '9b8a4229-4059-42f4-9565-51cfdbe79046'::uuid
    AND p."organizationId" = 'd08a652f-344b-4749-8dd6-09e63cb9740e'::uuid
), enterprise_term AS (
  SELECT e."organizationId", e."startsAt", e."activatedAt", e."expiresAt"
  FROM "Entitlement" e
  JOIN stanzel s ON s."organizationId" = e."organizationId"
  WHERE e."productCode" = 'PLAN_ENTERPRISE'
    AND e."propertyId" IS NULL
    AND e."status" = 'ACTIVE'
    AND e."startsAt" <= CURRENT_TIMESTAMP
    AND (e."expiresAt" IS NULL OR e."expiresAt" > CURRENT_TIMESTAMP)
  ORDER BY e."expiresAt" DESC NULLS FIRST, e."updatedAt" DESC
  LIMIT 1
), advanced_modules("productCode") AS (
  VALUES
    ('MODULE_ADVANCED_INVENTORY'),
    ('MODULE_CORPORATE'),
    ('MODULE_ADVANCED_FNB')
)
INSERT INTO "Entitlement" (
  "id", "organizationId", "propertyId", "productCode", "scopeKey", "status",
  "quantity", "startsAt", "activatedAt", "expiresAt", "metadata", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  s."organizationId",
  s."propertyId",
  m."productCode",
  s."organizationId"::text || ':' || s."propertyId"::text || ':' || m."productCode",
  'ACTIVE',
  NULL,
  t."startsAt",
  t."activatedAt",
  t."expiresAt",
  jsonb_build_object(
    'source', 'legacy-customer-grandfathering',
    'reason', 'Stanzel legacy Enterprise agreement',
    'agreementPlan', 'PLAN_ENTERPRISE'
  ),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM stanzel s
JOIN enterprise_term t ON t."organizationId" = s."organizationId"
CROSS JOIN advanced_modules m
ON CONFLICT ("scopeKey") DO NOTHING;
