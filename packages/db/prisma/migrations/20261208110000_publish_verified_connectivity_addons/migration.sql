-- Booking Engine and Custom Booking Domain have completed commercial readiness
-- verification. Publish them without changing product identity, historical
-- prices, subscriptions, invoices, entitlements, or existing activations.
UPDATE "BillingProduct"
SET "metadata" =
      (COALESCE("metadata", '{}'::jsonb) - 'commercialStatus')
      || jsonb_build_object('sellable', TRUE)
WHERE "code" IN ('ADDON_BOOKING_ENGINE', 'ADDON_CUSTOM_DOMAIN')
  AND "active" = TRUE;
