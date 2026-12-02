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

/** Shared POS tax calculation.
 *
 * POS menu prices are the customer-facing gross item prices: VAT and the
 * outlet F&B service charge are already embedded in each item amount. The
 * service charge is extracted for reporting and is not added a second time.
 * `additionalFee` is intentionally separate for room-service delivery fees.
 */
export function calculatePosTotals(
  lines: PosTaxableLine[],
  mode: PosTaxMode,
  serviceChargeRate = 0,
  additionalFee = 0,
): PosTotals {
  const normalizedServiceChargeRate = Math.max(0, Number(serviceChargeRate) || 0);
  const calculated = lines.map((line) => {
    const quantity = Math.max(0, Number(line.quantity) || 0);
    const unitPrice = Math.max(0, Number(line.unitPrice) || 0);
    const treatment = String(line.taxTreatment || 'STANDARD').toUpperCase();
    const taxRate = treatment === 'ZERO_RATED' || treatment === 'EXEMPT'
      ? 0
      : Math.min(100, Math.max(0, Number(line.taxRate) || 0));
    const subtotal = round2(quantity * unitPrice);
    const rate = taxRate / 100;
    const serviceRate = normalizedServiceChargeRate / 100;
    // The inclusive item price contains the pre-tax amount, VAT, and F&B
    // service charge. Service charge is not part of the VAT base here; this
    // matches the approved room/package allocation policy.
    const embeddedBase = mode === 'INCLUSIVE'
      ? subtotal / (1 + rate + serviceRate)
      : subtotal / (1 + serviceRate);
    const taxAmount = round2(embeddedBase * rate);
    const total = round2(mode === 'INCLUSIVE' ? subtotal : subtotal + taxAmount);
    return { quantity, unitPrice, taxRate, subtotal, taxAmount, total };
  });

  const subtotal = round2(calculated.reduce((sum, line) => sum + line.subtotal, 0));
  const taxAmount = round2(calculated.reduce((sum, line) => sum + line.taxAmount, 0));
  const serviceCharge = round2(calculated.reduce((sum, line) => {
    const rate = line.taxRate / 100;
    const embeddedBase = mode === 'INCLUSIVE'
      ? line.subtotal / (1 + rate + normalizedServiceChargeRate / 100)
      : line.subtotal / (1 + normalizedServiceChargeRate / 100);
    return sum + embeddedBase * normalizedServiceChargeRate / 100;
  }, 0));
  const normalizedAdditionalFee = round2(Math.max(0, Number(additionalFee) || 0));
  return {
    subtotal,
    taxAmount,
    total: round2(calculated.reduce((sum, line) => sum + line.total, 0) + normalizedAdditionalFee),
    serviceCharge,
    serviceChargeRate: normalizedServiceChargeRate,
    lines: calculated,
  };
}
