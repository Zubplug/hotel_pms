import { effectiveSubscriptionDeadline, getPosEligibleSubscription, prisma, requirePlanLimit } from '@hotel-pms/db';
import { createPropertyEnrollmentSecret, enrollmentKeyMatches, hashEnrollmentKey, parseEnrollmentKey } from './property-licensing-keys';
const REQUIRED_PRODUCT = 'MODULE_PMS';

export { createPropertyEnrollmentSecret, hashEnrollmentKey, parseEnrollmentKey } from './property-licensing-keys';

export async function requirePropertyLicense(
  db: any,
  propertyId: string,
  now = new Date(),
) {
  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { id: true, organizationId: true, isActive: true },
  });
  if (!property || !property.isActive) throw new Error('Property is inactive or unavailable');

  const subscription = await getPosEligibleSubscription(db, property.organizationId, now);
  if (!subscription) throw new Error('An active subscription or trial is required for this property.');

  // POS requires an entitlement explicitly scoped to this property. The
  // general billing helper intentionally supports organization-wide fallback
  // for other modules, but that fallback must not authorize a new terminal.
  const entitlement = await db.entitlement.findFirst({
    where: {
      organizationId: property.organizationId,
      propertyId,
      productCode: REQUIRED_PRODUCT,
      status: 'ACTIVE',
      startsAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: [{ expiresAt: 'desc' }],
  });
  if (!entitlement || (entitlement.expiresAt !== null && entitlement.expiresAt > effectiveSubscriptionDeadline(subscription))) {
    throw new Error(`Property is not entitled to ${REQUIRED_PRODUCT}`);
  }

  return {
    property,
    subscription,
    expiresAt: effectiveSubscriptionDeadline(subscription),
  };
}

export async function verifyPropertyEnrollmentKey(db: any, rawKey: unknown, now = new Date()) {
  const parsed = parseEnrollmentKey(rawKey);
  if (!parsed) throw new Error('Invalid property enrollment key');

  const enrollment = await db.propertyLicenseEnrollment.findUnique({
    where: { keyId: parsed.keyId },
    include: { property: true },
  });
  if (!enrollment || !enrollmentKeyMatches(enrollment.keyHash, parsed.rawKey)) {
    throw new Error('Invalid property enrollment key');
  }
  if (enrollment.organizationId !== enrollment.property.organizationId) {
    throw new Error('Property enrollment is inconsistent and must be regenerated');
  }
  if (enrollment.status !== 'ACTIVE' || (enrollment.expiresAt && enrollment.expiresAt <= now)) {
    throw new Error('Property enrollment key is expired or revoked');
  }

  const license = await requirePropertyLicense(db, enrollment.propertyId, now);
  return { enrollment, ...license };
}

export async function assertTerminalCapacity(db: any, organizationId: string) {
  const terminalCount = await db.posTerminal.count({
    where: { organisationId: organizationId, registrationState: { not: 'REVOKED' } },
  });
  await requirePlanLimit(db, { organizationId, limit: 'maxTerminals', currentQuantity: terminalCount });
}

export { prisma };
