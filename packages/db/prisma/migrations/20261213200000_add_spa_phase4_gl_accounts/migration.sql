-- LodgeCore Spa & Wellness — Phase 4 Dedicated Spa GL Accounts (Idempotent Across Properties)

INSERT INTO "ChartOfAccount" ("id", "propertyId", "code", "name", "type", "category", "normalBalance", "isActive", "createdAt", "updatedAt")
SELECT
  gen_random_uuid(),
  p."id",
  v.code,
  v.name,
  v.type::"AccountType",
  v.category,
  v.normal_balance::"BalanceSide",
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Property" p
CROSS JOIN (
  VALUES
    ('4150', 'Spa Service Revenue', 'REVENUE', 'Operating Revenue', 'CREDIT'),
    ('4160', 'Spa Retail Revenue', 'REVENUE', 'Operating Revenue', 'CREDIT'),
    ('2350', 'Spa Prepaid & Package Liability', 'LIABILITY', 'Current Liabilities', 'CREDIT'),
    ('5050', 'Cost of Spa Retail Goods', 'EXPENSE', 'Cost of Goods Sold', 'DEBIT'),
    ('5060', 'Cost of Spa Treatment Consumables', 'EXPENSE', 'Cost of Goods Sold', 'DEBIT')
) AS v(code, name, type, category, normal_balance)
ON CONFLICT ("propertyId", "code") DO NOTHING;
