-- Align PortalEmailVerification and WebsiteProject columns with packages/db/prisma/schema.prisma
ALTER TABLE "PortalEmailVerification"
  ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'PASSWORD',
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "WebsiteProject"
  ADD COLUMN IF NOT EXISTS "customDomainVerifiedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "customDomainVerificationToken" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "WebsiteProject_customDomainVerificationToken_key"
  ON "WebsiteProject"("customDomainVerificationToken");
