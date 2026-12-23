const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type CommissionRuleLike = {
  id: string;
  name?: string;
  therapistId?: string | null;
  spaServiceId?: string | null;
  variantId?: string | null;
  department?: string | null;
  serviceType?: string | null;
  ruleType: 'PERCENTAGE' | 'FIXED_AMOUNT' | string;
  rate: number;
  eligibleBasis: 'NET_SERVICE_ONLY' | 'GROSS_SERVICE' | string;
  isActive?: boolean;
};

export type CommissionRuleTarget = {
  therapistId: string;
  spaServiceId?: string | null;
  variantId?: string | null;
  department?: string | null;
  serviceType?: string | null;
};

const normalizeScopeValue = (value?: string | null) => (value ? value.trim().toUpperCase() : '');

/**
 * Selects the most specific active commission rule.
 *
 * Old rules that only use therapist and service keep the old score
 * (therapist = 2, service = 1) so existing results do not change.
 * When any active rule uses a new scope field, specificity order is:
 * variant > service > service type > department > therapist > location.
 */
export function selectBestCommissionRule(
  rules: CommissionRuleLike[],
  target: CommissionRuleTarget,
): CommissionRuleLike | null {
  const active = rules.filter((r) => r.isActive !== false);
  const hasScopedRules = active.some((r) => Boolean(r.variantId || r.department || r.serviceType));
  let best: { rule: CommissionRuleLike; score: number } | null = null;

  for (const r of active) {
    if (r.therapistId && r.therapistId !== target.therapistId) continue;
    if (r.spaServiceId && r.spaServiceId !== target.spaServiceId) continue;
    if (r.variantId && r.variantId !== target.variantId) continue;
    if (r.department && normalizeScopeValue(r.department) !== normalizeScopeValue(target.department)) continue;
    if (r.serviceType && normalizeScopeValue(r.serviceType) !== normalizeScopeValue(target.serviceType)) continue;

    const score = hasScopedRules
      ? (r.variantId ? 32 : 0) +
        (r.spaServiceId ? 16 : 0) +
        (r.serviceType ? 8 : 0) +
        (r.department ? 4 : 0) +
        (r.therapistId ? 2 : 0)
      : (r.therapistId ? 2 : 0) + (r.spaServiceId ? 1 : 0);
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
