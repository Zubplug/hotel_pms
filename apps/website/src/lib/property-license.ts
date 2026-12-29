import { createHash, randomBytes } from "crypto";
import prisma, { effectiveSubscriptionDeadline, getPosEligibleSubscription, hasEntitlement } from "@hotel-pms/db";

export const REQUIRED_PRODUCT = "MODULE_PMS";
const DESKTOP_ELIGIBLE_PRODUCTS = ["MODULE_PMS", "MODULE_SPA_CORE", "MODULE_SPA_MOBILE_ONLY"] as const;

export function createPropertyEnrollmentSecret() {
  const keyId = randomBytes(8).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  const rawKey = `LC-PROP-${keyId}.${secret}`;
  return { keyId, rawKey, keyHash: createHash("sha256").update(rawKey).digest("hex") };
}

export async function resolvePropertyLicense(propertyId: string, organizationId: string) {
  const property = await prisma.property.findFirst({
    where: { id: propertyId, organizationId },
    select: { id: true, organizationId: true, isActive: true, propertyType: true },
  });
  if (!property || !property.isActive) return { eligible: false as const, reason: "PROPERTY_INACTIVE" };

  const subscription = await getPosEligibleSubscription(prisma, organizationId);
  if (!subscription) return { eligible: false as const, reason: "SUBSCRIPTION_EXPIRED" };

  const isStandaloneSpa = property.propertyType === "STANDALONE_SPA";
  const entitlement = await prisma.entitlement.findFirst({
    where: {
      organizationId,
      OR: [{ propertyId }, { propertyId: null }],
      productCode: { in: [...DESKTOP_ELIGIBLE_PRODUCTS] },
      status: "ACTIVE",
      startsAt: { lte: new Date() },
      AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }],
    },
    select: { productCode: true, expiresAt: true },
    orderBy: [{ propertyId: "desc" }, { expiresAt: "desc" }],
  });
  if (!entitlement) {
    return {
      eligible: false as const,
      reason: isStandaloneSpa ? "PROPERTY_SPA_ENTITLEMENT_MISSING" : "PROPERTY_PMS_ENTITLEMENT_MISSING",
    };
  }

  const subscriptionExpiresAt = effectiveSubscriptionDeadline(subscription);
  if (entitlement.expiresAt && entitlement.expiresAt > subscriptionExpiresAt) {
    return {
      eligible: false as const,
      reason: isStandaloneSpa ? "PROPERTY_SPA_ENTITLEMENT_MISSING" : "PROPERTY_PMS_ENTITLEMENT_MISSING",
    };
  }

  const posEligible = await hasEntitlement(prisma, {
    organizationId,
    productCode: "MODULE_OPERATIONS",
    propertyId,
  });
  const spaEligible =
    entitlement.productCode === "MODULE_SPA_CORE" ||
    entitlement.productCode === "MODULE_SPA_MOBILE_ONLY" ||
    (await hasEntitlement(prisma, { organizationId, productCode: "MODULE_SPA_CORE", propertyId })) ||
    (await hasEntitlement(prisma, { organizationId, productCode: "MODULE_SPA_MOBILE_ONLY", propertyId }));

  return {
    eligible: true as const,
    frontDeskEligible: entitlement.productCode === "MODULE_PMS",
    posEligible,
    spaEligible,
    subscriptionExpiresAt: (entitlement.expiresAt && entitlement.expiresAt < subscriptionExpiresAt
      ? entitlement.expiresAt
      : subscriptionExpiresAt).toISOString(),
  };
}
