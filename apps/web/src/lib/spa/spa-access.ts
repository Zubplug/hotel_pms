import prisma, { SPA_ENTITLEMENT_CODES, SPA_MODULE_CODES, type SpaModuleCode } from '@hotel-pms/db';
import { requireEntitlement } from '@/lib/auth/entitlement';
import { requireOrganizationContext } from '@/lib/organization-access';
import { assertPropertyAccess } from '@/lib/property-access';
import { hasPermission } from '@/lib/rbac';

export type SpaOperatingMode = 'STANDALONE' | 'HOTEL_INTEGRATED';

const ACTIVE_BILLING_STATUSES = ['TRIALING', 'ACTIVE', 'PAST_DUE'] as const;
const HOTEL_SPA_PRO_ADDONS = ['ADDON_HOTEL_SPA_PRO', 'ADDON_HOTEL_SPA_BUSINESS', 'ADDON_HOTEL_SPA_ENTERPRISE'] as const;
const HOTEL_SPA_MULTI_BRANCH_ADDONS = ['ADDON_HOTEL_SPA_BUSINESS', 'ADDON_HOTEL_SPA_ENTERPRISE'] as const;
const CAPABILITIES_FROM_PRO_ADDON = new Set<string>([
  'MODULE_SPA_PACKAGES',
  'MODULE_SPA_COMMISSIONS',
  'MODULE_SPA_CONSUMABLES',
  'MODULE_SPA_ONLINE_BOOKING',
]);

function effectiveSubscriptionDeadline(sub: {
  status: string;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
}): Date | null {
  if (sub.status === 'TRIALING') return sub.trialEndsAt;
  return sub.currentPeriodEnd;
}

/**
 * Fetches all active Spa entitlement codes for an org/property in a single
 * parallel round-trip (2 queries total instead of 20-40 sequential queries).
 * Matches `hasEntitlement` semantics from `@hotel-pms/db`.
 */
async function getActiveSpaEntitlementCodes(
  organizationId: string,
  propertyId?: string | null,
  productCodes: readonly string[] = Array.from(new Set([...SPA_ENTITLEMENT_CODES, ...SPA_MODULE_CODES])),
  db: typeof prisma = prisma,
): Promise<Set<string>> {
  const now = new Date();
  const propertyScope = propertyId
    ? { OR: [{ propertyId }, { propertyId: null }] }
    : { propertyId: null };

  const [entitlements, subscriptions] = await Promise.all([
    db.entitlement.findMany({
      where: {
        organizationId,
        productCode: { in: [...productCodes] },
        status: 'ACTIVE',
        AND: [
          propertyScope,
          { startsAt: { lte: now } },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
      },
      select: { productCode: true, expiresAt: true },
    }),
    db.subscription.findMany({
      where: {
        organizationId,
        status: { in: [...ACTIVE_BILLING_STATUSES] },
        OR: [
          { status: 'TRIALING', trialEndsAt: { gt: now } },
          { status: { in: ['ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { gt: now } },
        ],
      },
      select: { status: true, trialEndsAt: true, currentPeriodEnd: true },
    }),
  ]);

  let maxSubDeadline: number | null = null;
  for (const sub of subscriptions) {
    const deadline = effectiveSubscriptionDeadline(sub);
    if (deadline && deadline > now) {
      const ms = deadline.getTime();
      if (maxSubDeadline === null || ms > maxSubDeadline) {
        maxSubDeadline = ms;
      }
    }
  }

  const active = new Set<string>();
  for (const ent of entitlements) {
    if (ent.expiresAt === null) {
      active.add(ent.productCode);
    } else if (maxSubDeadline !== null && ent.expiresAt.getTime() <= maxSubDeadline) {
      active.add(ent.productCode);
    }
  }
  return active;
}

const MOBILE_DISPATCH_ENTITLEMENT_CODES = [
  'MODULE_SPA_MOBILE_DISPATCH',
  'ADDON_SPA_MOBILE_DISPATCH',
  'MODULE_SPA_MOBILE_ONLY',
] as const;

function capabilitySatisfiedByCodes(capability: SpaModuleCode, activeCodes: Set<string>): boolean {
  if (activeCodes.has(capability)) return true;
  if (capability === 'MODULE_SPA_CORE') {
    return SPA_ENTITLEMENT_CODES.some((code) => activeCodes.has(code));
  }
  if (CAPABILITIES_FROM_PRO_ADDON.has(capability)) {
    return HOTEL_SPA_PRO_ADDONS.some((code) => activeCodes.has(code));
  }
  if (capability === 'MODULE_SPA_MULTI_BRANCH') {
    return HOTEL_SPA_MULTI_BRANCH_ADDONS.some((code) => activeCodes.has(code));
  }
  if (capability === 'MODULE_SPA_MOBILE_DISPATCH') {
    return MOBILE_DISPATCH_ENTITLEMENT_CODES.some((code) => activeCodes.has(code));
  }
  return false;
}

/**
 * Centralized mobile dispatch entitlement resolver.
 * - `isMobileOnlyPlan`: true ONLY for the standalone Mobile Spa plan (locks property to MOBILE_ONLY).
 * - `hasMobileDispatchAddon`: true when ADDON_SPA_MOBILE_DISPATCH / MODULE_SPA_MOBILE_DISPATCH is active.
 * - `hasMobileDispatch`: true for either the standalone Mobile Spa plan or the Mobile Dispatch add-on.
 * Purchasing or cancelling the add-on NEVER changes a property's operating mode.
 */
export async function getMobileDispatchEntitlement(
  organizationId: string,
  propertyId?: string | null,
  db: typeof prisma = prisma,
): Promise<{
  isMobileOnlyPlan: boolean;
  hasMobileDispatchAddon: boolean;
  hasMobileDispatch: boolean;
}> {
  const active = await getActiveSpaEntitlementCodes(
    organizationId,
    propertyId,
    MOBILE_DISPATCH_ENTITLEMENT_CODES,
    db,
  );
  const isMobileOnlyPlan = active.has('MODULE_SPA_MOBILE_ONLY');
  const hasMobileDispatchAddon =
    active.has('ADDON_SPA_MOBILE_DISPATCH') || active.has('MODULE_SPA_MOBILE_DISPATCH');
  return {
    isMobileOnlyPlan,
    hasMobileDispatchAddon,
    hasMobileDispatch: isMobileOnlyPlan || hasMobileDispatchAddon,
  };
}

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
  const active = await getActiveSpaEntitlementCodes(organizationId, propertyId, SPA_ENTITLEMENT_CODES, db);
  return active.size > 0;
}

export async function requireSpaEntitlement(
  organizationId: string,
  propertyId?: string | null,
): Promise<void> {
  const entitled = await hasSpaAccess(organizationId, propertyId);
  if (entitled) return;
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
  const candidateCodes = new Set<string>([capability]);
  if (capability === 'MODULE_SPA_CORE') {
    for (const c of SPA_ENTITLEMENT_CODES) candidateCodes.add(c);
  }
  if (CAPABILITIES_FROM_PRO_ADDON.has(capability)) {
    for (const c of HOTEL_SPA_PRO_ADDONS) candidateCodes.add(c);
  }
  if (capability === 'MODULE_SPA_MULTI_BRANCH') {
    for (const c of HOTEL_SPA_MULTI_BRANCH_ADDONS) candidateCodes.add(c);
  }
  if (capability === 'MODULE_SPA_MOBILE_DISPATCH') {
    for (const c of MOBILE_DISPATCH_ENTITLEMENT_CODES) candidateCodes.add(c);
  }
  const active = await getActiveSpaEntitlementCodes(
    organizationId,
    propertyId,
    Array.from(candidateCodes),
  );
  return capabilitySatisfiedByCodes(capability, active);
}

export async function getEnabledSpaModules(
  organizationId: string,
  propertyId?: string | null,
): Promise<SpaModuleCode[]> {
  const active = await getActiveSpaEntitlementCodes(organizationId, propertyId);
  return SPA_MODULE_CODES.filter((code) => capabilitySatisfiedByCodes(code, active));
}

export async function requireSpaAccess(
  userId: string,
  options?: {
    propertyId?: string | null;
    capability?: SpaModuleCode;
    permission?: { resource: string; action: string };
  },
) {
  const [ctx, user] = await Promise.all([
    requireOrganizationContext(userId),
    prisma.user.findUnique({
      where: { id: userId },
      select: { isLodgeCoreAdmin: true },
    }),
  ]);
  const selectedPropertyId = options?.propertyId ?? ctx.propertyIds[0] ?? null;

  if (user?.isLodgeCoreAdmin) {
    return { ...ctx, propertyId: selectedPropertyId, isLodgeCoreAdmin: true };
  }

  if (!selectedPropertyId) {
    throw new Error('No property is available for Spa & Wellness');
  }

  const capability = options?.capability ?? 'MODULE_SPA_CORE';
  const [, entitled, permissionAllowed] = await Promise.all([
    assertPropertyAccess(userId, selectedPropertyId),
    hasSpaCapability(ctx.organizationId, capability, selectedPropertyId),
    options?.permission
      ? hasPermission(
          userId,
          options.permission.resource,
          options.permission.action,
          selectedPropertyId,
        )
      : Promise.resolve(true),
  ]);

  if (!entitled) {
    throw new Error(`Payment Required: active entitlement ${capability} was not found`);
  }
  if (options?.permission && !permissionAllowed) {
    throw new Error(`Forbidden: ${options.permission.resource}:${options.permission.action}`);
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
