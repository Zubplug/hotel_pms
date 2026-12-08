-- Keep technically implemented but commercially unverified products out of
-- customer purchase surfaces until HQ completes their activation review.
-- Existing entitlements and historical invoices are intentionally untouched.
UPDATE "BillingProduct"
SET "metadata" = COALESCE("metadata", '{}'::jsonb) || jsonb_build_object(
  'sellable', FALSE,
  'commercialStatus', 'VERIFICATION_REQUIRED'
)
WHERE "code" IN ('ADDON_BOOKING_ENGINE', 'ADDON_CUSTOM_DOMAIN')
  AND "active" = TRUE;
