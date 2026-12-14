export type SpaLoyaltyTierName = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';

export const SPA_LOYALTY_TIERS: ReadonlyArray<{
  name: SpaLoyaltyTierName;
  minLifetimePoints: number;
  multiplier: number;
  badgeColor: string;
}> = [
  { name: 'BRONZE', minLifetimePoints: 0, multiplier: 1.0, badgeColor: '#cd7f32' },
  { name: 'SILVER', minLifetimePoints: 1000, multiplier: 1.25, badgeColor: '#cbd5e1' },
  { name: 'GOLD', minLifetimePoints: 5000, multiplier: 1.5, badgeColor: '#fbbf24' },
  { name: 'PLATINUM', minLifetimePoints: 15000, multiplier: 2.0, badgeColor: '#2dd4bf' },
];

export type SpaLoyaltyProgramRuleInput = {
  isEnabled: boolean;
  earnCurrencyUnit: number;
  earnPointsPerUnit: number;
  earnOnServices?: boolean;
  earnOnRetail?: boolean;
  earnOnPackages?: boolean;
  earnOnMemberships?: boolean;
  nairaPerPoint: number;
  minRedeemPoints: number;
  maxRedeemPercentOfBill: number;
};

export function resolveLoyaltyTier(lifetimePointsEarned: number): {
  name: SpaLoyaltyTierName;
  multiplier: number;
  nextTier: SpaLoyaltyTierName | null;
  pointsToNextTier: number;
} {
  const pts = Math.max(0, Math.floor(Number(lifetimePointsEarned) || 0));
  let current = SPA_LOYALTY_TIERS[0];
  let next: (typeof SPA_LOYALTY_TIERS)[number] | null = SPA_LOYALTY_TIERS[1];

  for (let i = 0; i < SPA_LOYALTY_TIERS.length; i++) {
    if (pts >= SPA_LOYALTY_TIERS[i].minLifetimePoints) {
      current = SPA_LOYALTY_TIERS[i];
      next = SPA_LOYALTY_TIERS[i + 1] ?? null;
    }
  }

  return {
    name: current.name,
    multiplier: current.multiplier,
    nextTier: next ? next.name : null,
    pointsToNextTier: next ? Math.max(0, next.minLifetimePoints - pts) : 0,
  };
}

/**
 * Computes exact points to redeem and Naira discount:
 * - Supports both partial redemption (bill > points value -> reduces bill, guest pays rest)
 *   and full bill coverage (points value >= bill -> bill becomes ₦0, unused points stay in wallet).
 * - Never deducts more points than needed to cover the capped discount.
 */
export function calculateSpaPointsRedemption(params: {
  billTotal: number;
  pointsBalance: number;
  requestedPoints?: number | null;
  program: Pick<
    SpaLoyaltyProgramRuleInput,
    'isEnabled' | 'nairaPerPoint' | 'minRedeemPoints' | 'maxRedeemPercentOfBill'
  >;
}): {
  eligible: boolean;
  pointsUsed: number;
  discountAmount: number;
  remainingPayable: number;
  maxRedeemablePoints: number;
  reason?: string;
} {
  const bill = Math.max(0, Math.round((Number(params.billTotal) + Number.EPSILON) * 100) / 100);
  const balance = Math.max(0, Math.floor(Number(params.pointsBalance) || 0));
  const nairaPerPoint = Math.max(0, Number(params.program.nairaPerPoint) || 0);
  const minRedeem = Math.max(0, Math.floor(Number(params.program.minRedeemPoints) || 0));
  const maxPct = Math.min(100, Math.max(1, Number(params.program.maxRedeemPercentOfBill) || 100));

  if (!params.program.isEnabled || nairaPerPoint <= 0 || bill <= 0) {
    return {
      eligible: false,
      pointsUsed: 0,
      discountAmount: 0,
      remainingPayable: bill,
      maxRedeemablePoints: 0,
      reason: !params.program.isEnabled ? 'Loyalty program is disabled' : 'Nothing payable',
    };
  }

  const maxAllowedDiscount = Math.round(((bill * maxPct) / 100 + Number.EPSILON) * 100) / 100;
  // Exact points needed to cover maxAllowedDiscount cleanly without wasting excess points.
  const pointsNeededForMaxDiscount = Math.ceil(maxAllowedDiscount / nairaPerPoint);
  const maxRedeemablePoints = Math.min(balance, pointsNeededForMaxDiscount);

  if (balance < minRedeem || maxRedeemablePoints < minRedeem) {
    return {
      eligible: false,
      pointsUsed: 0,
      discountAmount: 0,
      remainingPayable: bill,
      maxRedeemablePoints: 0,
      reason: `Minimum ${minRedeem} points required to redeem`,
    };
  }

  let targetPoints = maxRedeemablePoints;
  if (params.requestedPoints != null) {
    const req = Math.floor(Number(params.requestedPoints) || 0);
    if (req <= 0) {
      return {
        eligible: true,
        pointsUsed: 0,
        discountAmount: 0,
        remainingPayable: bill,
        maxRedeemablePoints,
      };
    }
    if (req < minRedeem) {
      throw new Error(`Minimum ${minRedeem} points required to redeem`);
    }
    if (req > balance) {
      throw new Error(`Insufficient loyalty points (${balance} available)`);
    }
    targetPoints = Math.min(req, maxRedeemablePoints);
  }

  const rawDiscount = Math.round((targetPoints * nairaPerPoint + Number.EPSILON) * 100) / 100;
  const discountAmount = Math.min(maxAllowedDiscount, rawDiscount);
  const effectivePointsUsed = Math.min(
    targetPoints,
    Math.ceil(discountAmount / nairaPerPoint),
  );
  const remainingPayable = Math.max(0, Math.round((bill - discountAmount + Number.EPSILON) * 100) / 100);

  return {
    eligible: true,
    pointsUsed: effectivePointsUsed,
    discountAmount,
    remainingPayable,
    maxRedeemablePoints,
  };
}

/**
 * Computes loyalty points earned ONLY on the net cash/card/folio amount actually paid
 * (excluding any discount or points already redeemed on the same transaction).
 */
export function calculateSpaPointsEarned(params: {
  eligibleNetPaid: number;
  lifetimePointsEarned: number;
  program: Pick<SpaLoyaltyProgramRuleInput, 'isEnabled' | 'earnCurrencyUnit' | 'earnPointsPerUnit'>;
}): { pointsEarned: number; tierName: SpaLoyaltyTierName; multiplier: number } {
  const tier = resolveLoyaltyTier(params.lifetimePointsEarned);
  const unit = Math.max(0, Number(params.program.earnCurrencyUnit) || 0);
  const perUnit = Math.max(0, Number(params.program.earnPointsPerUnit) || 0);
  const paid = Math.max(0, Number(params.eligibleNetPaid) || 0);

  if (!params.program.isEnabled || unit <= 0 || perUnit <= 0 || paid <= 0) {
    return { pointsEarned: 0, tierName: tier.name, multiplier: tier.multiplier };
  }

  const basePoints = (paid / unit) * perUnit;
  const pointsEarned = Math.floor(basePoints * tier.multiplier);
  return {
    pointsEarned: Math.max(0, pointsEarned),
    tierName: tier.name,
    multiplier: tier.multiplier,
  };
}
