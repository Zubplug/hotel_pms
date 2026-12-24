import prisma, { SPA_ENTITLEMENT_CODES, SPA_MODULE_CODES, type SpaModuleCode } from '@hotel-pms/db';
import { hasEntitlement, requireEntitlement } from '@/lib/auth/entitlement';
import { requireOrganizationContext } from '@/lib/organization-access';
import { assertPropertyAccess } from '@/lib/property-access';
import { hasPermission } from '@/lib/rbac';

export type SpaOperatingMode = 'STANDALONE' | 'HOTEL_INTEGRATED';

/**
 * Checks whether an organization/property is entitled to Spa & Wellness,
 * accepting either a Standalone Spa plan (MODULE_SPA_CORE) or a Hotel Spa
 * Add-on (ADDON_HOTEL_SPA_*).
 */
export async function hasSpaAccess(
  organizationId: string,
  propertyId?: string | null,
  db: typeof prisma = prisma,
): Promise<boolean> {
  for (const code of SPA_ENTITLEMENT_CODES) {
    if (await hasEntitlement(organizationId, code, propertyId, db)) {
      return true;
    }
  }
  return false;
}

export async function requireSpaEntitlement(
  organizationId: string,
  propertyId?: string | null,
): Promise<void> {
  let lastError: unknown;
  for (const code of SPA_ENTITLEMENT_CODES) {
    try {
      await requireEntitlement(organizationId, code, propertyId);
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Payment Required: active Spa & Wellness entitlement was not found');
}

export async function hasSpaCapability(
  organizationId: string,
  capability: SpaModuleCode,
  propertyId?: string | null,
): Promise<boolean> {
  if (await hasEntitlement(organizationId, capability, propertyId)) return true;

  // Fallback for Hotel Spa add-ons whose bundled capabilities have not yet been
  // expanded into individual MODULE_SPA_* entitlement rows.
  if (capability === 'MODULE_SPA_CORE') {
    return hasSpaAccess(organizationId, propertyId);
  }
  if (['MODULE_SPA_PACKAGES', 'MODULE_SPA_COMMISSIONS', 'MODULE_SPA_CONSUMABLES', 'MODULE_SPA_ONLINE_BOOKING'].includes(capability)) {
    for (const addOn of ['ADDON_HOTEL_SPA_PRO', 'ADDON_HOTEL_SPA_BUSINESS', 'ADDON_HOTEL_SPA_ENTERPRISE']) {
      if (await hasEntitlement(organizationId, addOn, propertyId)) return true;
    }
  }
  if (capability === 'MODULE_SPA_MULTI_BRANCH') {
    for (const addOn of ['ADDON_HOTEL_SPA_BUSINESS', 'ADDON_HOTEL_SPA_ENTERPRISE']) {
      if (await hasEntitlement(organizationId, addOn, propertyId)) return true;
    }
  }
  return false;
}

export async function getEnabledSpaModules(
  organizationId: string,
  propertyId?: string | null,
): Promise<SpaModuleCode[]> {
  const checks = await Promise.all(
    SPA_MODULE_CODES.map(async (code) => ({
      code,
      enabled: await hasSpaCapability(organizationId, code, propertyId),
    })),
  );
  return checks.filter((c) => c.enabled).map((c) => c.code);
}

export async function requireSpaAccess(
  userId: string,
  options?: {
    propertyId?: string | null;
    capability?: SpaModuleCode;
    permission?: { resource: string; action: string };
  },
) {
  const ctx = await requireOrganizationContext(userId);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isLodgeCoreAdmin: true },
  });
  const selectedPropertyId = options?.propertyId ?? ctx.propertyIds[0] ?? null;

  if (user?.isLodgeCoreAdmin) {
    return { ...ctx, propertyId: selectedPropertyId, isLodgeCoreAdmin: true };
  }

  if (!selectedPropertyId) {
    throw new Error('No property is available for Spa & Wellness');
  }

  await assertPropertyAccess(userId, selectedPropertyId);

  const capability = options?.capability ?? 'MODULE_SPA_CORE';
  const entitled = await hasSpaCapability(ctx.organizationId, capability, selectedPropertyId);
  if (!entitled) {
    throw new Error(`Payment Required: active entitlement ${capability} was not found`);
  }

  if (options?.permission) {
    const allowed = await hasPermission(
      userId,
      options.permission.resource,
      options.permission.action,
      selectedPropertyId,
    );
    if (!allowed) {
      throw new Error(`Forbidden: ${options.permission.resource}:${options.permission.action}`);
    }
  }

  return { ...ctx, propertyId: selectedPropertyId, isLodgeCoreAdmin: false };
}

export async function getSpaOperatingMode(propertyId: string): Promise<SpaOperatingMode> {
  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { propertyType: true },
  });
  return property?.propertyType === 'STANDALONE_SPA' ? 'STANDALONE' : 'HOTEL_INTEGRATED';
}

/**
 * Checks whether a user holds an EXPLICIT Spa POS operational permission
 * (`spa.pos:operate` or `spa.pos:refund`, or explicit cashier/front-desk role
 * for `operate`). Deliberately does NOT auto-grant access to SUPER_ADMIN,
 * ADMIN, MANAGER, or isLodgeCoreAdmin accounts.
 */
export async function hasExplicitSpaPosPermission(
  userId: string,
  propertyId?: string | null,
  action: 'operate' | 'refund' = 'operate',
): Promise<boolean> {
  const userRoles = await prisma.userRole.findMany({
    where: {
      userId,
      OR: [{ propertyId: null }, ...(propertyId ? [{ propertyId }] : [])],
    },
    include: {
      role: {
        include: {
          permissions: {
            include: { permission: true },
          },
        },
      },
    },
  });

  for (const ur of userRoles) {
    const roleName = String(ur.role.name || '').toUpperCase();
    if (action === 'operate' && (roleName === 'SPA_CASHIER' || roleName === 'SPA_FRONT_DESK')) {
      return true;
    }
    for (const rp of ur.role.permissions) {
      const res = rp.permission.resource;
      const act = rp.permission.action;
      if (res === 'spa.pos' && act === action) return true;
      if (action === 'operate' && res === 'spa.pos' && act === 'refund') return true;
    }
  }
  return false;
}
