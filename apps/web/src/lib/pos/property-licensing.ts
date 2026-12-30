import { effectiveSubscriptionDeadline, getPosEligibleSubscription, hasEntitlement, prisma, requirePlanLimit, SPA_ENTITLEMENT_CODES } from '@hotel-pms/db';
import { createPropertyEnrollmentSecret, enrollmentKeyMatches, hashEnrollmentKey, parseEnrollmentKey } from './property-licensing-keys';
const REQUIRED_PRODUCT = 'MODULE_PMS';
const SPA_REQUIRED_PRODUCT = 'MODULE_SPA_CORE';

export class PropertyLicenseError extends Error {
  constructor(
    public readonly code: 'PROPERTY_INACTIVE' | 'SUBSCRIPTION_EXPIRED' | 'PROPERTY_PMS_ENTITLEMENT_MISSING' | 'PROPERTY_OPERATIONS_ENTITLEMENT_MISSING' | 'PROPERTY_SPA_ENTITLEMENT_MISSING',
    message: string,
  ) {
    super(message);
    this.name = 'PropertyLicenseError';
  }
}

export { createPropertyEnrollmentSecret, hashEnrollmentKey, parseEnrollmentKey } from './property-licensing-keys';

const DESKTOP_SPA_PRODUCTS = [...SPA_ENTITLEMENT_CODES, 'MODULE_SPA_MOBILE_ONLY'] as const;

export async function requirePropertyLicense(
  db: any,
  propertyId: string,
  now = new Date(),
) {
  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { id: true, organizationId: true, name: true, code: true, isActive: true, propertyType: true },
  });
  if (!property || !property.isActive) throw new PropertyLicenseError('PROPERTY_INACTIVE', 'Property is inactive or unavailable');

  const subscription = await getPosEligibleSubscription(db, property.organizationId, now);
  if (!subscription) throw new PropertyLicenseError('SUBSCRIPTION_EXPIRED', 'An active subscription or trial is required for this property.');

  const allowedProducts = property.propertyType === 'STANDALONE_SPA'
    ? [...DESKTOP_SPA_PRODUCTS]
    : [REQUIRED_PRODUCT, ...DESKTOP_SPA_PRODUCTS];

  // Prefer an entitlement explicitly scoped to this property, and fall back to
  // an active organization-wide entitlement (propertyId: null) so standalone
  // spa and trial properties match apps/website/src/lib/property-license.ts.
  const propertyEntitlement = await db.entitlement.findFirst({
    where: {
      organizationId: property.organizationId,
      propertyId,
      productCode: { in: allowedProducts },
      status: 'ACTIVE',
      startsAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: [{ expiresAt: 'desc' }],
  });

  const entitlement = propertyEntitlement ?? await db.entitlement.findFirst({
    where: {
      organizationId: property.organizationId,
      propertyId: null,
      productCode: { in: allowedProducts },
      status: 'ACTIVE',
      startsAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: [{ expiresAt: 'desc' }],
  });

  if (!entitlement) {
    throw new PropertyLicenseError(
      property.propertyType === 'STANDALONE_SPA' ? 'PROPERTY_SPA_ENTITLEMENT_MISSING' : 'PROPERTY_PMS_ENTITLEMENT_MISSING',
      `Property is not entitled to ${allowedProducts.join(' or ')}`,
    );
  }

  const subscriptionExpiry = effectiveSubscriptionDeadline(subscription);
  return {
    property,
    subscription,
    expiresAt: entitlement.expiresAt
      ? new Date(Math.min(subscriptionExpiry.getTime(), entitlement.expiresAt.getTime()))
      : subscriptionExpiry,
  };
}

export async function requireSpaOutletLicense(
  db: any,
  propertyId: string,
  organizationId: string,
  now = new Date(),
) {
  const license = await requirePropertyLicense(db, propertyId, now);
  if (license.property.organizationId !== organizationId) {
    throw new PropertyLicenseError('PROPERTY_INACTIVE', 'Property is inactive or unavailable');
  }
  const hasAnySpaEntitlement = (
    await Promise.all(
      DESKTOP_SPA_PRODUCTS.map((productCode) =>
        hasEntitlement(db, { organizationId, productCode, propertyId, now }),
      ),
    )
  ).some(Boolean);
  if (!hasAnySpaEntitlement) {
    throw new PropertyLicenseError(
      'PROPERTY_SPA_ENTITLEMENT_MISSING',
      `Property is not entitled to ${SPA_REQUIRED_PRODUCT} or a Hotel Spa add-on for Spa terminal access`,
    );
  }
  return license;
}

export async function requirePropertyOperationsLicense(
  db: any,
  propertyId: string,
  organizationId: string,
  now = new Date(),
) {
  const license = await requirePropertyLicense(db, propertyId, now);
  if (license.property.organizationId !== organizationId) {
    throw new PropertyLicenseError('PROPERTY_INACTIVE', 'Property is inactive or unavailable');
  }
  if (!(await hasEntitlement(db, { organizationId, productCode: 'MODULE_OPERATIONS', propertyId, now }))) {
    throw new PropertyLicenseError('PROPERTY_OPERATIONS_ENTITLEMENT_MISSING', 'Property is not entitled to MODULE_OPERATIONS for POS access');
  }
  return license;
}

/**
 * Resolve licensing for an already-registered terminal.
 *
 * New enrollment/activation remains property-scoped via requirePropertyLicense.
 * Existing terminals may have been provisioned before property-scoped
 * entitlements were introduced, when MODULE_PMS was stored at organization
 * scope. That legacy entitlement is accepted only for validation/refresh of
 * the existing terminal and is still bounded by the subscription expiry.
 */
export async function requireExistingTerminalLicense(
  db: any,
  propertyId: string,
  organizationId: string,
  now = new Date(),
) {
  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { id: true, organizationId: true, isActive: true, propertyType: true },
  });
  if (!property || !property.isActive || property.organizationId !== organizationId) {
    throw new PropertyLicenseError('PROPERTY_INACTIVE', 'Property is inactive or unavailable');
  }

  const subscription = await getPosEligibleSubscription(db, organizationId, now);
  if (!subscription) {
    throw new PropertyLicenseError('SUBSCRIPTION_EXPIRED', 'An active subscription or trial is required for this property.');
  }

  const allowedProducts = property.propertyType === 'STANDALONE_SPA'
    ? [...DESKTOP_SPA_PRODUCTS]
    : [REQUIRED_PRODUCT, ...DESKTOP_SPA_PRODUCTS];

  const propertyEntitlement = await db.entitlement.findFirst({
    where: {
      organizationId,
      propertyId,
      productCode: { in: allowedProducts },
      status: 'ACTIVE',
      startsAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { expiresAt: true },
    orderBy: [{ expiresAt: 'desc' }],
  });

  const entitlement = propertyEntitlement ?? await db.entitlement.findFirst({
    where: {
      organizationId,
      propertyId: null,
      productCode: { in: allowedProducts },
      status: 'ACTIVE',
      startsAt: { lte: now },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { expiresAt: true },
    orderBy: [{ expiresAt: 'desc' }],
  });

  if (!entitlement) {
    throw new PropertyLicenseError(
      property.propertyType === 'STANDALONE_SPA' ? 'PROPERTY_SPA_ENTITLEMENT_MISSING' : 'PROPERTY_PMS_ENTITLEMENT_MISSING',
      `Property is not entitled to ${allowedProducts.join(' or ')}`,
    );
  }

  const subscriptionExpiry = effectiveSubscriptionDeadline(subscription);
  if (entitlement.expiresAt && entitlement.expiresAt > subscriptionExpiry) {
    throw new PropertyLicenseError('PROPERTY_PMS_ENTITLEMENT_MISSING', `Property is not entitled to ${REQUIRED_PRODUCT}`);
  }

  return {
    property,
    subscription,
    expiresAt: entitlement.expiresAt
      ? new Date(Math.min(subscriptionExpiry.getTime(), entitlement.expiresAt.getTime()))
      : subscriptionExpiry,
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
