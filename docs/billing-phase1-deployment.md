# Phase 1 billing governance deployment runbook

## Scope

This release adds lifecycle request records, a SaaS-only accounting ledger,
HQ catalogue audit history, and an authenticated billing lifecycle scheduler.
It does not change existing plan prices, subscriptions, entitlements, hotel
accounting journals, or desktop offline data.

## Pre-deployment checks

1. Supply a real production `DATABASE_URL` beginning with `postgresql://` or
   `postgres://` through the deployment secret manager. The local
   `.env.production.local` currently contains an invalid 11-character value;
   it was not used to connect to production.
2. Take the normal PostgreSQL backup and verify restore availability.
3. Run Prisma generate, web type-check, and the billing regression suite.
4. Confirm `CRON_SECRET` is configured and schedule
   `POST /api/v1/cron/billing-lifecycle` with `Authorization: Bearer ...`.

## Phase 1.1 migration preflight

The financial-integrity migration adds deferred balance checks for posted SaaS
billing journals and immutability triggers. It does not alter hotel operational
journals. Existing posted billing entries must already have matching totals and
lines. Run these read-only checks before applying it:

```sql
SELECT "id", "reference", "totalDebit", "totalCredit"
FROM "BillingAccountingEntry"
WHERE "status" = 'POSTED' AND "totalDebit" <> "totalCredit";
```

Also compare each posted entry's totals with the sum of its
`BillingAccountingLine` rows. Both results must be empty. The migration is
`20261203110000_phase1_1_financial_integrity`.

## Migration

Run `20261203100000_phase1_billing_governance`, followed by
`20261203110000_phase1_1_financial_integrity`, with the normal controlled
Prisma migration process. The SQL is additive and uses `IF NOT EXISTS` for
repeat-safe deployment. Review locks and row counts before continuing.

## Rollback

Stop the scheduler and revert application code first. Do not drop the new
tables or columns while application versions may still write them. If a
database rollback is required after all newer application instances are
stopped, restore from the verified backup or use a separately approved
down-migration; no destructive down-migration is included in this release.
Posted billing journals are intentionally immutable, so rollback must never
delete or rewrite them.

## Post-deployment verification

- Confirm existing subscriptions and entitlements are unchanged.
- Send one signed test billing webhook and replay it; verify one
  `BillingAccountingEntry` by its unique reference.
- Submit one cancellation request with an idempotency key and repeat it;
  verify one request and one audit event.
- Verify the scheduler is authenticated and creates at most one renewal
  reminder per organization/period.
- Verify desktop Front Desk and POS queues continue to operate offline.
- Run `docs/desktop-offline-regression.md` as the repeatable desktop release
  acceptance suite.
- Confirm due downgrades apply once, reject over-capacity destinations, and
  reconcile property entitlements.
- Confirm annual recognition is idempotent and direct unbalanced posted-journal
  inserts are rejected at transaction commit.
