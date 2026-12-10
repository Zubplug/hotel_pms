import prisma from '@hotel-pms/db';
import { requireOrganizationContext } from '@/lib/organization-access';
import { assertPropertyAccess } from '@/lib/property-access';
import { hasEntitlement, requireEntitlement } from '@/lib/auth/entitlement';
import { hasPermission } from '@/lib/rbac';

const TIERED_FEATURES = new Set(['MODULE_ADVANCED_INVENTORY', 'MODULE_CORPORATE', 'MODULE_ADVANCED_FNB']);
const PROFESSIONAL_OR_ABOVE_PLANS = new Set([
  'PROFESSIONAL',
  'BUSINESS',
  'ENTERPRISE',
  'ENTERPRISE_PLUS',
  'PROFESSIONAL_LAUNCH_2026',
  'BUSINESS_LAUNCH_2026',
  'ENTERPRISE_LAUNCH_2026',
]);

/**
 * Feature entitlements are authoritative for the new launch catalogue. The
 * legacy Professional/Business/Enterprise plans retain their existing
 * operational access while their feature rows are being reconciled.
 */
export async function hasCommercialModuleAccess(
  organizationId: string,
  productCode: string,
  propertyId?: string | null,
  db: typeof prisma = prisma,
) {
  if (await hasEntitlement(organizationId, productCode, propertyId, db)) return true;
  if (!TIERED_FEATURES.has(productCode)) return false;

  const now = new Date();
  const subscriptions = await db.subscription.findMany({
    where: {
      organizationId,
      status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] },
      OR: [
        { status: 'TRIALING', trialEndsAt: { gt: now } },
        { status: { in: ['ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { gt: now } },
      ],
    },
    select: { plan: { select: { code: true } } },
  });
  return subscriptions.some(({ plan }) => plan?.code && PROFESSIONAL_OR_ABOVE_PLANS.has(plan.code));
}

export async function requireModuleAccess(userId: string, productCode: string, propertyId?: string | null) {
  const ctx = await requireOrganizationContext(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isLodgeCoreAdmin: true } });
  if (user?.isLodgeCoreAdmin) return ctx;
  const selectedPropertyId = propertyId ?? ctx.propertyIds[0];
  if (!selectedPropertyId) throw new Error('No property is available for this module');
  await assertPropertyAccess(userId, selectedPropertyId);
  if (TIERED_FEATURES.has(productCode)) {
    if (!(await hasCommercialModuleAccess(ctx.organizationId, productCode, selectedPropertyId))) {
      throw new Error(`Payment Required: active entitlement ${productCode} was not found`);
    }
  } else {
    await requireEntitlement(ctx.organizationId, productCode, selectedPropertyId);
  }
  return ctx;
}

/** Shared server-side boundary for APIs and server actions. */
export async function requireAuthorizedModuleAccess(
  userId: string,
  productCode: string,
  propertyId: string,
  permission?: { resource: string; action: string },
) {
  const ctx = await requireModuleAccess(userId, productCode, propertyId);
  if (permission && !(await hasPermission(userId, permission.resource, permission.action, propertyId))) {
    throw new Error(`Forbidden: ${permission.resource}:${permission.action}`);
  }
  return ctx;
}
