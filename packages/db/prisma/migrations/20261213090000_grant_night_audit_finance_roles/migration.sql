-- Grant the standard Night Audit operating permission to finance-control roles.
-- This is intentionally idempotent and does not grant manager-only reopen rights.

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r.id, p.id
FROM "Role" r
CROSS JOIN "Permission" p
WHERE p.name = 'night_audit:execute'
  AND r."isSystem" = true
  AND r.name IN (
    'ACCOUNTANT',
    'GENERAL_CASHIER',
    'FINANCE_MANAGER',
    'GENERAL_MANAGER',
    'DIRECTOR',
    'CEO',
    'ADMIN'
  )
ON CONFLICT DO NOTHING;
