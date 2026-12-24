-- Migration: 20261224150000_seed_spa_roles_and_permissions
-- Purpose: Idempotently seeds ACCESS_POS, all 15 Spa & Wellness permissions,
--          all 6 Spa system roles, and their RolePermission mappings across
--          every organization in the database.
-- Strategy: Fully idempotent and safe to re-run. Does NOT grant
--           spa.pos.operate or spa.pos.refund to SUPER_ADMIN/ADMIN/DIRECTOR/EXECUTIVE.

-- 1. Ensure ACCESS_POS exists (do not overwrite existing hotel metadata)
INSERT INTO "Permission" (
  "id",
  "name",
  "resource",
  "action",
  "riskLevel",
  "description",
  "isSystem",
  "requiresApproval"
)
VALUES (
  gen_random_uuid(),
  'ACCESS_POS',
  'SYSTEM',
  'ACCESS',
  'LOW',
  'Access POS module',
  true,
  false
)
ON CONFLICT ("name") DO NOTHING;

-- 2. Ensure all 15 Spa & Wellness permissions exist globally
INSERT INTO "Permission" (
  "id",
  "name",
  "resource",
  "action",
  "riskLevel",
  "description",
  "isSystem",
  "requiresApproval"
)
VALUES
  (gen_random_uuid(), 'ACCESS_SPA',              'spa',              'access',  'LOW',    'Access LodgeCore Spa & Wellness workspace',                             true, false),
  (gen_random_uuid(), 'spa.dashboard.view',      'spa.dashboard',    'view',    'LOW',    'View Spa Command Center KPIs and live operations',                      true, false),
  (gen_random_uuid(), 'spa.appointments.view',   'spa.appointments', 'view',    'LOW',    'View Spa appointment calendar and customer bookings',                   true, false),
  (gen_random_uuid(), 'spa.appointments.manage', 'spa.appointments', 'manage',  'MEDIUM', 'Create, reschedule, check-in, and cancel Spa appointments',             true, false),
  (gen_random_uuid(), 'spa.sessions.execute',    'spa.sessions',     'execute', 'LOW',    'Start, pause, resume, and complete assigned treatments',                true, false),
  (gen_random_uuid(), 'spa.pos.operate',         'spa.pos',          'operate', 'MEDIUM', 'Operate Spa POS checkout, retail sales, and shifts',                    true, false),
  (gen_random_uuid(), 'spa.pos.refund',          'spa.pos',          'refund',  'HIGH',   'Issue Spa POS refunds and voids',                                       true, false),
  (gen_random_uuid(), 'spa.inventory.manage',    'spa.inventory',    'manage',  'MEDIUM', 'Manage Spa retail products, consumables, GRNs, and stocktakes',         true, false),
  (gen_random_uuid(), 'spa.services.manage',     'spa.services',     'manage',  'MEDIUM', 'Configure Spa treatments, pricing, and consumables',                    true, false),
  (gen_random_uuid(), 'spa.therapists.manage',   'spa.therapists',   'manage',  'MEDIUM', 'Manage therapist profiles, specialties, and schedules',                 true, false),
  (gen_random_uuid(), 'spa.rooms.manage',        'spa.rooms',        'manage',  'MEDIUM', 'Manage treatment rooms, equipment, and turnaround states',              true, false),
  (gen_random_uuid(), 'spa.commissions.view',    'spa.commissions',  'view',    'LOW',    'View therapist commission earnings',                                    true, false),
  (gen_random_uuid(), 'spa.commissions.approve', 'spa.commissions',  'approve', 'HIGH',   'Approve and adjust therapist commission payouts',                       true, false),
  (gen_random_uuid(), 'spa.reports.view',        'spa.reports',      'view',    'LOW',    'View Spa financial, utilization, and retail analytics',                 true, false),
  (gen_random_uuid(), 'spa.settings.manage',     'spa.settings',     'manage',  'HIGH',   'Manage Spa locations, outlets, and operational settings',               true, false)
ON CONFLICT ("name") DO UPDATE
SET
  "description" = EXCLUDED."description",
  "riskLevel"   = EXCLUDED."riskLevel";

-- 3. Create the 6 default Spa system roles for EVERY organization
WITH role_defs(name, description) AS (
  VALUES
    ('SPA_MANAGER',      'Full operational and financial management for Spa & Wellness'),
    ('SPA_RECEPTIONIST', 'Spa reception, customer registration, calendar, and room/therapist assignment'),
    ('SPA_CASHIER',      'Dedicated Spa POS cashier for treatments, retail sales, and shift reconciliation'),
    ('SPA_FRONT_DESK',   'Combined Spa Receptionist & Cashier handling bookings and POS checkout in one shell'),
    ('SPA_THERAPIST',    'Therapist personal queue, treatment execution timer, and commission view'),
    ('SPA_STOCK_KEEPER', 'Spa retail inventory, consumables, batch expiry, and stocktake manager')
)
INSERT INTO "Role" (
  "id",
  "organizationId",
  "name",
  "description",
  "isSystem",
  "createdAt",
  "updatedAt"
)
SELECT
  gen_random_uuid(),
  o."id",
  rd.name,
  rd.description,
  true,
  now(),
  now()
FROM "Organization" o
CROSS JOIN role_defs rd
WHERE NOT EXISTS (
  SELECT 1
  FROM "Role" r
  WHERE r."organizationId" = o."id"
    AND r."name" = rd.name
);

-- 4. Attach default permissions to each Spa role across every organization
WITH role_perms(role_name, perm_name) AS (
  VALUES
    -- SPA_MANAGER
    ('SPA_MANAGER', 'ACCESS_SPA'),
    ('SPA_MANAGER', 'spa.dashboard.view'),
    ('SPA_MANAGER', 'spa.appointments.view'),
    ('SPA_MANAGER', 'spa.appointments.manage'),
    ('SPA_MANAGER', 'spa.sessions.execute'),
    ('SPA_MANAGER', 'spa.pos.operate'),
    ('SPA_MANAGER', 'spa.pos.refund'),
    ('SPA_MANAGER', 'spa.inventory.manage'),
    ('SPA_MANAGER', 'spa.services.manage'),
    ('SPA_MANAGER', 'spa.therapists.manage'),
    ('SPA_MANAGER', 'spa.rooms.manage'),
    ('SPA_MANAGER', 'spa.commissions.view'),
    ('SPA_MANAGER', 'spa.commissions.approve'),
    ('SPA_MANAGER', 'spa.reports.view'),
    ('SPA_MANAGER', 'spa.settings.manage'),

    -- SPA_RECEPTIONIST
    ('SPA_RECEPTIONIST', 'ACCESS_SPA'),
    ('SPA_RECEPTIONIST', 'spa.appointments.view'),
    ('SPA_RECEPTIONIST', 'spa.appointments.manage'),

    -- SPA_CASHIER
    ('SPA_CASHIER', 'ACCESS_SPA'),
    ('SPA_CASHIER', 'ACCESS_POS'),
    ('SPA_CASHIER', 'spa.pos.operate'),

    -- SPA_FRONT_DESK (Combined Reception + Cashier)
    ('SPA_FRONT_DESK', 'ACCESS_SPA'),
    ('SPA_FRONT_DESK', 'ACCESS_POS'),
    ('SPA_FRONT_DESK', 'spa.appointments.view'),
    ('SPA_FRONT_DESK', 'spa.appointments.manage'),
    ('SPA_FRONT_DESK', 'spa.pos.operate'),

    -- SPA_THERAPIST
    ('SPA_THERAPIST', 'ACCESS_SPA'),
    ('SPA_THERAPIST', 'spa.sessions.execute'),
    ('SPA_THERAPIST', 'spa.commissions.view'),

    -- SPA_STOCK_KEEPER
    ('SPA_STOCK_KEEPER', 'ACCESS_SPA'),
    ('SPA_STOCK_KEEPER', 'spa.inventory.manage')
)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
JOIN role_perms rp ON rp.role_name = r."name"
JOIN "Permission" p ON p."name" = rp.perm_name
WHERE r."isSystem" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
