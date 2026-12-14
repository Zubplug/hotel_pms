const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type CommissionRuleLike = {
  id: string;
  name?: string;
  therapistId?: string | null;
  spaServiceId?: string | null;
  ruleType: 'PERCENTAGE' | 'FIXED_AMOUNT' | string;
  rate: number;
  eligibleBasis: 'NET_SERVICE_ONLY' | 'GROSS_SERVICE' | string;
  isActive?: boolean;
};

/**
 * Selects the most specific active commission rule:
 * 1. Therapist + Service exact match
 * 2. Therapist-specific default
 * 3. Service-specific default
 * 4. Location-wide fallback
 */
export function selectBestCommissionRule(
  rules: CommissionRuleLike[],
  target: { therapistId: string; spaServiceId?: string | null },
): CommissionRuleLike | null {
  const active = rules.filter((r) => r.isActive !== false);
  let best: { rule: CommissionRuleLike; score: number } | null = null;

  for (const r of active) {
    if (r.therapistId && r.therapistId !== target.therapistId) continue;
    if (r.spaServiceId && r.spaServiceId !== target.spaServiceId) continue;

    const score = (r.therapistId ? 2 : 0) + (r.spaServiceId ? 1 : 0);
    if (!best || score > best.score) {
      best = { rule: r, score };
    }
  }
  return best?.rule ?? null;
}

/**
 * Computes therapist commission exclusively on eligible service revenue (never on retail products or VAT/tax when NET_SERVICE_ONLY).
 */
export function computeCommissionAmount(params: {
  grossServicePrice: number;
  taxRate?: number;
  taxTreatment?: string;
  rule: CommissionRuleLike | null;
}): { eligibleRevenue: number; commissionAmount: number } {
  const gross = Math.max(0, Number(params.grossServicePrice) || 0);
  if (!params.rule) {
    return { eligibleRevenue: round2(gross), commissionAmount: 0 };
  }

  const ratePct =
    params.rule.eligibleBasis === 'NET_SERVICE_ONLY' &&
    params.taxTreatment !== 'ZERO_RATED' &&
    params.taxTreatment !== 'EXEMPT'
      ? Math.max(0, Number(params.taxRate || 0))
      : 0;

  const eligibleRevenue = round2(ratePct > 0 ? gross / (1 + ratePct / 100) : gross);
  const commissionAmount =
    params.rule.ruleType === 'FIXED_AMOUNT'
      ? round2(Math.min(eligibleRevenue, Math.max(0, Number(params.rule.rate))))
      : round2((eligibleRevenue * Math.max(0, Number(params.rule.rate))) / 100);

  return { eligibleRevenue, commissionAmount };
}

export function computeTreatmentContribution(params: {
  serviceRevenue: number;
  consumableCost: number;
  commissionCost: number;
}) {
  const rev = round2(params.serviceRevenue);
  const costs = round2(params.consumableCost + params.commissionCost);
  const netMargin = round2(rev - costs);
  const marginPercent = rev > 0 ? round2((netMargin / rev) * 100) : 0;
  return { serviceRevenue: rev, directCost: costs, netMargin, marginPercent };
}
