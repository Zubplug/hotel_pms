-- Allow unauthenticated public support requests to enter the same HQ queue.
-- Existing organization-linked tickets remain unchanged.
ALTER TABLE "SupportTicket"
  ALTER COLUMN "organizationId" DROP NOT NULL;

CREATE INDEX IF NOT EXISTS "SupportTicket_source_createdAt_idx"
  ON "SupportTicket" ((COALESCE("metadata"->>'source', 'PORTAL')), "createdAt");
