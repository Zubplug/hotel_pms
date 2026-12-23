import { normalizeSpaServiceType, resolveSpaDepartment } from '@hotel-pms/types';

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export type MembershipEligibilityScope = {
  eligibleServiceTypes?: string[] | null;
};

export type PackageEligibleItemLike = {
  serviceId?: string | null;
  variantId?: string | null;
  department?: string | null;
  serviceType?: string | null;
};

/**
 * Membership plan allows service types in eligibleServiceTypes.
 * Empty list means all services. Department match uses the service type default department.
 */
export function isSpaServiceEligibleForMembership(
  service: { serviceType?: string | null; department?: string | null },
  scope: MembershipEligibilityScope,
): boolean {
  const rawTypes = (scope.eligibleServiceTypes ?? []).map((value) => String(value).trim().toUpperCase());
  if (rawTypes.length === 0 || rawTypes.includes('ALL') || rawTypes.includes('*')) return true;

  const serviceType = normalizeSpaServiceType({ serviceType: service.serviceType });
  const department = resolveSpaDepartment({
    department: service.department,
    serviceType,
  });

  for (const entry of rawTypes) {
    if (!entry) continue;
    if (normalizeSpaServiceType({ serviceType: entry }) === serviceType) return true;
    if (entry === department) return true;
    if (resolveSpaDepartment({ serviceType: entry }) === department) return true;
  }
  return false;
}

/**
 * Package eligible items restrict redemption. Empty items falls back to legacy eligibleServiceId.
 */
export function isSpaServiceEligibleForPackage(
  service: { serviceId?: string | null; variantId?: string | null; serviceType?: string | null; department?: string | null },
  items?: PackageEligibleItemLike[] | null,
  legacyEligibleServiceId?: string | null,
): boolean {
  const list = items ?? [];
  if (list.length === 0) {
    return !legacyEligibleServiceId || legacyEligibleServiceId === service.serviceId;
  }

  const serviceType = normalizeSpaServiceType({ serviceType: service.serviceType });
  const department = resolveSpaDepartment({ department: service.department, serviceType });

  return list.some((item) => {
    if (item.serviceId && item.serviceId !== service.serviceId) return false;
    if (item.variantId && item.variantId !== service.variantId) return false;
    if (item.serviceType && normalizeSpaServiceType({ serviceType: item.serviceType }) !== serviceType) return false;
    if (item.department && normalizeScopeDepartment(item.department) !== department) return false;
    return true;
  });
}

function normalizeScopeDepartment(value: string) {
  return value.trim().toUpperCase();
}

export type CreditSourceState = {
  id: string;
  status: string;
  remainingCredits: number;
  unitAllocatedValue: number;
  expiresAt?: Date | string | null;
};

export function computeUnitCreditValue(purchasePrice: number, totalCredits: number): number {
  if (!Number.isFinite(purchasePrice) || purchasePrice <= 0) return 0;
  if (!Number.isFinite(totalCredits) || totalCredits <= 0) return 0;
  return Number((purchasePrice / totalCredits).toFixed(4));
}

export function computeMembershipEndDate(startDate: Date, billingCycle: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | string): Date {
  const end = new Date(startDate.getTime());
  if (billingCycle === 'ANNUAL') {
    end.setUTCFullYear(end.getUTCFullYear() + 1);
  } else if (billingCycle === 'QUARTERLY') {
    end.setUTCMonth(end.getUTCMonth() + 3);
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1);
  }
  return end;
}

export function validatePrepaidCreditRedemption(params: {
  source: CreditSourceState;
  creditsRequested: number;
  now?: Date;
}) {
  const { source, creditsRequested } = params;
  const now = params.now ?? new Date();
  if (creditsRequested <= 0) throw new Error('Credits to redeem must be at least 1');
  if (source.status !== 'ACTIVE') {
    throw new Error(`Cannot redeem from ${source.status} prepaid entitlement`);
  }
  if (source.expiresAt) {
    const exp = source.expiresAt instanceof Date ? source.expiresAt : new Date(source.expiresAt);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() < now.getTime()) {
      throw new Error('Prepaid package or membership has expired');
    }
  }
  if (source.remainingCredits < creditsRequested) {
    throw new Error(`Insufficient prepaid credits (${source.remainingCredits} remaining, ${creditsRequested} needed)`);
  }

  const nextRemaining = source.remainingCredits - creditsRequested;
  const nextStatus = nextRemaining === 0 ? 'EXHAUSTED' : 'ACTIVE';
  const recognizedRevenueAmount = round2(source.unitAllocatedValue * creditsRequested);
  return { nextRemaining, nextStatus, recognizedRevenueAmount };
}
