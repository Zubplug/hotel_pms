# LodgeCore Phase 2 commercial launch

## Scope

Phase 2 adds a versioned launch catalogue without changing legacy plans,
prices, invoices, subscriptions, entitlements or Enterprise Plus. The existing
subscription, Flutterwave checkout, webhook, invoice and entitlement services
remain authoritative.

## Verified implementation map

| Area | Existing implementation | Phase 2 handling |
|---|---|---|
| Plans and prices | `BillingPlan`, `BillingProduct`, `BillingPrice` | New `*_LAUNCH_2026` codes; legacy rows remain intact |
| Checkout | `apps/website/src/app/api/billing/checkout/route.ts` | Server validates price IDs and supports launch plan ranks |
| Payments | Flutterwave checkout/webhook | Reused; no client-side price authority |
| Entitlements | Subscription and property-scoped entitlements | Reused; terminal authorization remains property/outlet scoped |
| HQ governance | `/hq/products` and billing catalog audit | Reused for controlled catalogue administration |
| Customer portal | `/portal/subscription` | Shows launch plans and only sellable products |
| Public pricing | `/pricing` | Requests `/api/catalog?catalog=launch` |

## Approved launch packages

Starter is 20 rooms, 1 property, 10 users, 1 outlet and 2 terminals.
Professional is 50 rooms, 1 property, 30 users, 5 outlets and 8 terminals.
Business is 100 rooms, 3 properties, 75 users, 10 outlets and 20 terminals.
Enterprise is contract-priced with contract limits. Annual prices are ten
monthly payments for twelve months of access.

An outlet is an operational location; a terminal is a device assigned to one
outlet. A terminal cannot operate without an outlet assignment. The allowance
does not permit unassigned or cross-property terminals.

## Add-on readiness

Food Commerce remains sellable through its existing records. The Phase 2
catalog does not publish Channel Manager, SmartCall, Advanced HR/Payroll,
Laundry, Banquet/Event, Advanced Inventory or Guest Experience Automation as
new standalone products. Existing legacy products remain available according
to their existing records and entitlements.

Professional services are represented as approval-required catalogue products:
setup, onboarding, migration, training, custom reports, custom integrations,
premium support and dedicated account management. They are not charged unless
the customer explicitly starts checkout.

## Safe synchronization

`packages/db/prisma/sync-phase2-catalog.ts` is deliberately blocked unless both
environment confirmations are supplied:

```text
APPLY_PHASE2_CATALOG=1
PHASE2_CATALOG_CONFIRM=LAUNCH_CATALOG_2026
```

This script is not a production deployment command. It must be run only after
catalog review, backup verification and explicit production authorization.
It uses new unique codes and does not update legacy plan or product rows.

## Rollback and launch controls

Before publication, take a database backup and record counts of plans,
products, prices, subscriptions, invoices and entitlements. Rollback is by
retiring the new launch catalogue rows and reverting the application catalog
filter; legacy rows are not deleted or rewritten. Do not delete a launch row
that has been referenced by a subscription or invoice.

Production remains unauthorized by this change. Required pre-launch evidence
includes checkout/webhook tests, annual billing tests, entitlement tests,
offline desktop regression tests and accounting reconciliation.
