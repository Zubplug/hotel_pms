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

export type SpaLoyaltyItemRule = {
  mode: 'FIXED' | 'MULTIPLIER' | 'EXCLUDED';
  value?: number;
};

export type SpaLoyaltyExtendedRules = {
  /** Orders below this net paid total earn 0 points (prevents low-value farming e.g. ₦200). */
  minEarnSpend: number;
  /** Optional cap on total points earned per single order. */
  maxPointsPerOrder: number | null;
  /** Per-service / per-product overrides keyed by SpaService.id or SpaRetailProduct.id. */
  itemRules: Record<string, SpaLoyaltyItemRule>;
};

export const DEFAULT_SPA_LOYALTY_RULES: SpaLoyaltyExtendedRules = {
  minEarnSpend: 5000,
  maxPointsPerOrder: null,
  itemRules: {},
};

/** Extracts extended loyalty anti-abuse & per-item rules from SpaLocation.deliveryFeeConfig. */
export function extractSpaLoyaltyRules(config: unknown): SpaLoyaltyExtendedRules {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { ...DEFAULT_SPA_LOYALTY_RULES, itemRules: {} };
  }
  const raw = (config as Record<string, unknown>).loyaltyRules;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_SPA_LOYALTY_RULES, itemRules: {} };
  }
  const obj = raw as Record<string, unknown>;
  const minEarnSpend =
    obj.minEarnSpend !== undefined && Number.isFinite(Number(obj.minEarnSpend))
      ? Math.max(0, Number(obj.minEarnSpend))
      : DEFAULT_SPA_LOYALTY_RULES.minEarnSpend;
  const maxPointsPerOrder =
    obj.maxPointsPerOrder !== undefined &&
    obj.maxPointsPerOrder !== null &&
    Number.isFinite(Number(obj.maxPointsPerOrder)) &&
    Number(obj.maxPointsPerOrder) > 0
      ? Math.floor(Number(obj.maxPointsPerOrder))
      : null;

  const itemRules: Record<string, SpaLoyaltyItemRule> = {};
  if (obj.itemRules && typeof obj.itemRules === 'object' && !Array.isArray(obj.itemRules)) {
    for (const [key, val] of Object.entries(obj.itemRules as Record<string, unknown>)) {
      if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
      const r = val as Record<string, unknown>;
      const mode = r.mode === 'FIXED' || r.mode === 'MULTIPLIER' || r.mode === 'EXCLUDED' ? r.mode : null;
      if (!mode) continue;
      const numVal = Number(r.value);
      itemRules[key] =
        mode === 'EXCLUDED'
          ? { mode: 'EXCLUDED' }
          : { mode, value: Number.isFinite(numVal) && numVal >= 0 ? numVal : 0 };
    }
  }
  return { minEarnSpend, maxPointsPerOrder, itemRules };
}

/**
 * Computes loyalty points earned ONLY on the net cash/card/folio amount actually paid
 * (excluding any discount or points already redeemed on the same transaction).
 * Supports minimum spend threshold, per-service/product overrides, exclusions, and order cap.
 */
export function calculateSpaPointsEarned(params: {
  eligibleNetPaid: number;
  lifetimePointsEarned: number;
  program: Pick<SpaLoyaltyProgramRuleInput, 'isEnabled' | 'earnCurrencyUnit' | 'earnPointsPerUnit'>;
  minEarnSpend?: number;
  maxPointsPerOrder?: number | null;
  items?: Array<{
    id?: string | null;
    kind?: 'SERVICE' | 'RETAIL' | 'PACKAGE' | 'MEMBERSHIP' | 'FEE';
    netPaid: number;
    quantity?: number;
  }>;
  itemRules?: Record<string, SpaLoyaltyItemRule>;
}): { pointsEarned: number; tierName: SpaLoyaltyTierName; multiplier: number } {
  const tier = resolveLoyaltyTier(params.lifetimePointsEarned);
  const unit = Math.max(0, Number(params.program.earnCurrencyUnit) || 0);
  const perUnit = Math.max(0, Number(params.program.earnPointsPerUnit) || 0);
  const paid = Math.max(0, Number(params.eligibleNetPaid) || 0);
  const minSpend = Math.max(0, Number(params.minEarnSpend ?? 0) || 0);

  if (!params.program.isEnabled || paid <= 0) {
    return { pointsEarned: 0, tierName: tier.name, multiplier: tier.multiplier };
  }
  if (minSpend > 0 && paid < minSpend) {
    return { pointsEarned: 0, tierName: tier.name, multiplier: tier.multiplier };
  }

  let basePoints = 0;
  const rules = params.itemRules ?? {};
  if (params.items && params.items.length > 0) {
    for (const item of params.items) {
      if (item.kind === 'FEE') continue;
      const qty = Math.max(1, Math.floor(Number(item.quantity ?? 1) || 1));
      const itemPaid = Math.max(0, Number(item.netPaid) || 0);
      const rule = item.id ? rules[item.id] : undefined;
      if (rule?.mode === 'EXCLUDED') {
        continue;
      }
      if (rule?.mode === 'FIXED') {
        basePoints += Math.max(0, Number(rule.value ?? 0)) * qty;
        continue;
      }
      if (unit <= 0 || perUnit <= 0 || itemPaid <= 0) continue;
      const spendPts = (itemPaid / unit) * perUnit;
      if (rule?.mode === 'MULTIPLIER') {
        basePoints += spendPts * Math.max(0, Number(rule.value ?? 1));
      } else {
        basePoints += spendPts;
      }
    }
  } else {
    if (unit <= 0 || perUnit <= 0) {
      return { pointsEarned: 0, tierName: tier.name, multiplier: tier.multiplier };
    }
    basePoints = (paid / unit) * perUnit;
  }

  let pointsEarned = Math.floor(basePoints * tier.multiplier);
  if (
    params.maxPointsPerOrder != null &&
    Number.isFinite(params.maxPointsPerOrder) &&
    params.maxPointsPerOrder > 0
  ) {
    pointsEarned = Math.min(pointsEarned, Math.floor(params.maxPointsPerOrder));
  }

  return {
    pointsEarned: Math.max(0, pointsEarned),
    tierName: tier.name,
    multiplier: tier.multiplier,
  };
}
