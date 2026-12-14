import type { PrismaClient } from '@hotel-pms/db';

export type OrganizationAppTarget = {
  brand: 'SPA' | 'PMS';
  origin: string;
  productLabel: string;
};

export function getPmsAppOrigin(): string {
  return (process.env.PMS_APP_URL || process.env.NEXT_PUBLIC_PMS_URL || 'https://pms.zubplug.com.ng').replace(/\/$/, '');
}

export function getSpaAppOrigin(): string {
  return (process.env.SPA_APP_URL || process.env.NEXT_PUBLIC_SPA_URL || 'https://spa.zubplug.com.ng').replace(/\/$/, '');
}

/**
 * Determines whether an organization or property subset operates purely as a
 * Standalone Spa (`STANDALONE_SPA`) vs Hotel / Hybrid PMS so portal invitations
 * and workspace launch links target `spa.zubplug.com.ng` or `pms.zubplug.com.ng`.
 */
export async function resolveOrganizationAppTarget(
  db: Pick<PrismaClient, 'property'>,
  params: { organizationId: string; propertyIds?: readonly string[] },
): Promise<OrganizationAppTarget> {
  const scopedIds = params.propertyIds?.filter(Boolean) ?? [];
  const properties = await db.property.findMany({
    where: {
      organizationId: params.organizationId,
      isActive: true,
      ...(scopedIds.length > 0 ? { id: { in: scopedIds } } : {}),
    },
    select: { propertyType: true },
  });

  const isStandaloneSpa =
    properties.length > 0 && properties.every((property) => property.propertyType === 'STANDALONE_SPA');

  if (isStandaloneSpa) {
    return {
      brand: 'SPA',
      origin: getSpaAppOrigin(),
      productLabel: 'LodgeCore Spa & Wellness',
    };
  }

  return {
    brand: 'PMS',
    origin: getPmsAppOrigin(),
    productLabel: 'LodgeCore',
  };
}
