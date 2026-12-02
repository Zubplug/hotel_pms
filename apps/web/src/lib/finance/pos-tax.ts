export type PosTaxMode = 'INCLUSIVE' | 'EXCLUSIVE';
export type PosTaxTreatment = 'STANDARD' | 'ZERO_RATED' | 'EXEMPT';

export type PosTaxableLine = {
  quantity: number;
  unitPrice: number;
  taxRate: number;
  taxTreatment?: PosTaxTreatment | string;
};

export type PosTaxLineResult = PosTaxableLine & {
  subtotal: number;
  taxAmount: number;
  total: number;
};

export type PosTotals = {
  subtotal: number;
  taxAmount: number;
  total: number;
  lines: PosTaxLineResult[];
  serviceCharge: number;
  serviceChargeRate: number;
};

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Shared POS tax calculation. Prices are inclusive for main POS and
 * exclusive for room service/pool until outlet policy is formally configured. */
export function calculatePosTotals(
  lines: PosTaxableLine[],
  mode: PosTaxMode,
  serviceChargeRate = 0,
  additionalFee = 0,
): PosTotals {
  const calculated = lines.map((line) => {
    const quantity = Math.max(0, Number(line.quantity) || 0);
    const unitPrice = Math.max(0, Number(line.unitPrice) || 0);
    const treatment = String(line.taxTreatment || 'STANDARD').toUpperCase();
    const taxRate = treatment === 'ZERO_RATED' || treatment === 'EXEMPT'
      ? 0
      : Math.min(100, Math.max(0, Number(line.taxRate) || 0));
    const subtotal = round2(quantity * unitPrice);
    const rate = taxRate / 100;
    const taxAmount = mode === 'INCLUSIVE'
      ? round2(rate > 0 ? subtotal - subtotal / (1 + rate) : 0)
      : round2(subtotal * rate);
    const total = round2(mode === 'INCLUSIVE' ? subtotal : subtotal + taxAmount);
    return { quantity, unitPrice, taxRate, subtotal, taxAmount, total };
  });

  const subtotal = round2(calculated.reduce((sum, line) => sum + line.subtotal, 0));
  const taxAmount = round2(calculated.reduce((sum, line) => sum + line.taxAmount, 0));
  const normalizedServiceChargeRate = Math.max(0, Number(serviceChargeRate) || 0);
  const serviceCharge = round2(subtotal * normalizedServiceChargeRate / 100);
  const normalizedAdditionalFee = round2(Math.max(0, Number(additionalFee) || 0));
  return {
    subtotal,
    taxAmount,
    total: round2(calculated.reduce((sum, line) => sum + line.total, 0) + serviceCharge + normalizedAdditionalFee),
    serviceCharge,
    serviceChargeRate: normalizedServiceChargeRate,
    lines: calculated,
  };
}
