const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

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
