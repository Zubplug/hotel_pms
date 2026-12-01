-- Backfill property-scoped PMS entitlements for legacy organizations that
-- already have a currently valid organization-wide MODULE_PMS entitlement.
--
-- This is intentionally additive and idempotent:
--   * no organization without an active organization-wide grant is included;
--   * existing property-scoped entitlements are never overwritten;
--   * the organization-wide grant remains unchanged;
--   * re-running the migration cannot create duplicates because scopeKey is unique.

INSERT INTO "Entitlement" (
    "id",
    "organizationId",
    "propertyId",
    "productCode",
    "scopeKey",
    "status",
    "quantity",
    "startsAt",
    "activatedAt",
    "suspendedAt",
    "expiresAt",
    "suspensionReason",
    "metadata",
    "createdAt",
    "updatedAt"
)
SELECT DISTINCT ON (legacy."organizationId", property."id")
    gen_random_uuid(),
    legacy."organizationId",
    property."id",
    legacy."productCode",
    legacy."organizationId"::text || ':' || property."id"::text || ':' || legacy."productCode",
    legacy."status",
    legacy."quantity",
    legacy."startsAt",
    legacy."activatedAt",
    legacy."suspendedAt",
    legacy."expiresAt",
    legacy."suspensionReason",
    COALESCE(legacy."metadata", '{}'::jsonb) || jsonb_build_object(
        'source', 'legacy-organization-entitlement-backfill',
        'migratedFromOrganizationEntitlementId', legacy."id"::text
    ),
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "Entitlement" AS legacy
JOIN "Property" AS property
  ON property."organizationId" = legacy."organizationId"
WHERE legacy."propertyId" IS NULL
  AND legacy."productCode" = 'MODULE_PMS'
  AND legacy."status" = 'ACTIVE'
  AND legacy."startsAt" <= CURRENT_TIMESTAMP
  AND (legacy."expiresAt" IS NULL OR legacy."expiresAt" > CURRENT_TIMESTAMP)
ORDER BY legacy."organizationId", property."id", legacy."expiresAt" DESC NULLS FIRST, legacy."updatedAt" DESC
ON CONFLICT ("scopeKey") DO NOTHING;
