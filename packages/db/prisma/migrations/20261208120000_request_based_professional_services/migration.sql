-- Approval-based professional services are purchased per approved request.
-- The one_time price interval remains intentional: each approved request is
-- settled once, while a later request creates a new approval and payment.
UPDATE "BillingProduct"
SET "metadata" = jsonb_set(
      COALESCE("metadata", '{}'::jsonb),
      '{requestBased}',
      'true'::jsonb,
      TRUE
    )
WHERE "code" IN (
  'SERVICE_STANDARD_SETUP',
  'SERVICE_PROFESSIONAL_ONBOARDING',
  'SERVICE_ENTERPRISE_ONBOARDING',
  'SERVICE_DATA_MIGRATION',
  'SERVICE_ONSITE_TRAINING',
  'SERVICE_CUSTOM_REPORTS',
  'SERVICE_CUSTOM_INTEGRATION'
)
AND "active" = TRUE;
