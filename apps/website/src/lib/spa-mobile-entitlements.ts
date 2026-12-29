import prisma from '@hotel-pms/db';

const MOBILE_DISPATCH_CODES = [
  'MODULE_SPA_MOBILE_ONLY',
  'MODULE_SPA_MOBILE_DISPATCH',
  'ADDON_SPA_MOBILE_DISPATCH',
] as const;

/**
 * Centralized public-portal check for Mobile Dispatch capability.
 * True when a property holds either the standalone Mobile Spa plan
 * (`MODULE_SPA_MOBILE_ONLY`) or the Mobile Dispatch Add-on
 * (`ADDON_SPA_MOBILE_DISPATCH` / `MODULE_SPA_MOBILE_DISPATCH`).
 */
export async function hasPublicMobileDispatch(
  organizationId: string,
  propertyId: string,
): Promise<boolean> {
  const now = new Date();
  const ent = await prisma.entitlement.findFirst({
    where: {
      organizationId,
      productCode: { in: [...MOBILE_DISPATCH_CODES] },
      status: 'ACTIVE',
      AND: [
        { OR: [{ propertyId }, { propertyId: null }] },
        { startsAt: { lte: now } },
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      ],
    },
    select: { id: true },
  });
  return Boolean(ent);
}
