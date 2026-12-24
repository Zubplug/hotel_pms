import { calculatePosTotals, type PosTaxMode } from '../finance/pos-tax';

export type SpaCartLineInput = {
  kind: 'SERVICE' | 'RETAIL';
  spaServiceId?: string | null;
  variantId?: string | null;
  addonIds?: string[] | null;
  posProductId?: string | null;
  specialistId?: string | null;
  specialistName?: string | null;
  notes?: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  taxRate?: number;
  taxTreatment?: string;
};

export type SpaSplitPaymentInput = {
  method: 'CASH' | 'POS' | 'CARD' | 'BANK_TRANSFER' | 'MOBILE_PAYMENT' | 'ROOM_CHARGE';
  amount: number;
  reference?: string | null;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function calculateSpaDiscountAmount(params: {
  grossTotal: number;
  mode: 'FIXED' | 'PERCENTAGE';
  value: number;
}): number {
  const gross = Math.max(0, round2(Number(params.grossTotal) || 0));
  const raw = Math.max(0, Number(params.value) || 0);
  if (params.mode === 'PERCENTAGE') {
    const pct = Math.min(100, raw);
    return round2(Math.min(gross, (gross * pct) / 100));
  }
  return round2(Math.min(gross, raw));
}

export function calculateSpaCheckoutSummary(params: {
  items: SpaCartLineInput[];
  discountAmount?: number;
  tipAmount?: number;
  taxMode?: PosTaxMode;
  serviceChargeRate?: number;
}) {
  const taxMode: PosTaxMode = params.taxMode === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE';
  const totals = calculatePosTotals(
    params.items.map((it) => ({
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      taxRate: Number(it.taxRate ?? 0),
      taxTreatment: it.taxTreatment || 'STANDARD',
    })),
    taxMode,
    Number(params.serviceChargeRate ?? 0),
  );

  const serviceSubtotal = round2(
    params.items
      .filter((i) => i.kind === 'SERVICE')
      .reduce((sum, i) => sum + Number(i.quantity) * Number(i.unitPrice), 0),
  );
  const retailSubtotal = round2(
    params.items
      .filter((i) => i.kind === 'RETAIL')
      .reduce((sum, i) => sum + Number(i.quantity) * Number(i.unitPrice), 0),
  );

  const maxDiscount = totals.total;
  const discount = Math.min(maxDiscount, Math.max(0, round2(Number(params.discountAmount ?? 0))));
  const tipAmount = Math.max(0, round2(Number(params.tipAmount ?? 0)));
  const netBeforeTip = round2(Math.max(0, totals.total - discount));
  const netTotal = round2(netBeforeTip + tipAmount);

  return {
    subtotal: totals.subtotal,
    serviceSubtotal,
    retailSubtotal,
    taxAmount: totals.taxAmount,
    serviceCharge: totals.serviceCharge,
    discount,
    tipAmount,
    grossTotal: totals.total,
    netBeforeTip,
    netTotal,
    lines: totals.lines,
  };
}

export function evaluateSpaVoucher(params: {
  voucher: {
    code: string;
    name: string;
    discountType: 'PERCENTAGE' | 'FIXED_AMOUNT' | string;
    value: number;
    minSpend?: number | null;
    maxUses?: number | null;
    usedCount?: number;
    expiresAt?: Date | string | null;
    isActive?: boolean;
  };
  grossAmount: number;
  now?: Date;
}): { discountAmount: number; code: string; name: string } {
  const { voucher, grossAmount, now = new Date() } = params;
  if (voucher.isActive === false) {
    throw new Error(`Voucher ${voucher.code} is inactive`);
  }
  if (voucher.expiresAt) {
    const exp = voucher.expiresAt instanceof Date ? voucher.expiresAt : new Date(voucher.expiresAt);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() < now.getTime()) {
      throw new Error(`Voucher ${voucher.code} has expired`);
    }
  }
  if (voucher.maxUses != null && Number(voucher.usedCount ?? 0) >= Number(voucher.maxUses)) {
    throw new Error(`Voucher ${voucher.code} has reached its redemption limit`);
  }
  if (voucher.minSpend != null && grossAmount < Number(voucher.minSpend)) {
    throw new Error(`Minimum spend of ₦${Number(voucher.minSpend).toLocaleString()} required for ${voucher.code}`);
  }

  const rawDiscount =
    voucher.discountType === 'PERCENTAGE'
      ? (grossAmount * Math.max(0, Number(voucher.value))) / 100
      : Math.max(0, Number(voucher.value));

  return {
    discountAmount: round2(Math.min(grossAmount, rawDiscount)),
    code: voucher.code,
    name: voucher.name,
  };
}

export function validateSpaSplitPayments(params: {
  payments: SpaSplitPaymentInput[];
  netTotal: number;
  operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
  hasFolioId: boolean;
  allowPartial?: boolean;
}) {
  if (params.netTotal <= 0 && params.payments.length === 0) {
    return { paidSum: 0, balanceDue: 0, paymentStatus: 'PAID' as const };
  }
  if (!params.payments.length && !params.allowPartial) {
    throw new Error('At least one payment leg is required');
  }

  let paidSum = 0;
  for (const p of params.payments) {
    if (!Number.isFinite(p.amount) || p.amount <= 0) {
      throw new Error(`Payment amount for ${p.method} must be greater than zero`);
    }
    if (p.method === 'ROOM_CHARGE') {
      if (params.operatingMode === 'STANDALONE') {
        throw new Error('Room charging is only available for Hotel-integrated Spa locations');
      }
      if (!params.hasFolioId) {
        throw new Error('Select a checked-in hotel guest with an open room folio for Room Charge');
      }
    }
    paidSum = round2(paidSum + Number(p.amount));
  }

  if (paidSum > params.netTotal + 0.5) {
    throw new Error(`Total payments (${paidSum.toFixed(2)}) cannot exceed the checkout total (${params.netTotal.toFixed(2)})`);
  }

  if (!params.allowPartial && Math.abs(paidSum - params.netTotal) > 0.5) {
    throw new Error(`Split payments (${paidSum.toFixed(2)}) must equal the checkout total (${params.netTotal.toFixed(2)})`);
  }

  const balanceDue = round2(Math.max(0, params.netTotal - paidSum));
  const paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID' =
    balanceDue <= 0.5 ? 'PAID' : paidSum > 0 ? 'PARTIAL' : 'UNPAID';

  return { paidSum, balanceDue, paymentStatus };
}

export const SPA_LOYALTY_TIERS = [
  { name: 'BRONZE', minLifetimePoints: 0, multiplier: 1.0, badgeColor: '#cd7f32' },
  { name: 'SILVER', minLifetimePoints: 1000, multiplier: 1.25, badgeColor: '#cbd5e1' },
  { name: 'GOLD', minLifetimePoints: 5000, multiplier: 1.5, badgeColor: '#fbbf24' },
  { name: 'PLATINUM', minLifetimePoints: 15000, multiplier: 2.0, badgeColor: '#2dd4bf' },
] as const;

export type SpaLoyaltyProgramSummary = {
  isEnabled: boolean;
  programName: string;
  earnCurrencyUnit: number;
  earnPointsPerUnit: number;
  earnOnServices: boolean;
  earnOnRetail: boolean;
  earnOnPackages: boolean;
  earnOnMemberships: boolean;
  welcomeBonusPoints: number;
  nairaPerPoint: number;
  minRedeemPoints: number;
  maxRedeemPercentOfBill: number;
  allowPartialRedemption: boolean;
};

/**
 * Client-safe live preview of points redemption without throwing while the cashier types.
 */
export function previewSpaPointsRedemption(params: {
  billTotal: number;
  pointsBalance: number;
  requestedPoints?: number | null;
  program: Pick<
    SpaLoyaltyProgramSummary,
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
  const bill = Math.max(0, round2(Number(params.billTotal) || 0));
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
      reason: !params.program.isEnabled ? 'Loyalty rewards are currently paused' : 'Add items to redeem points',
    };
  }

  const maxAllowedDiscount = round2((bill * maxPct) / 100);
  const pointsNeededForMax = Math.ceil(maxAllowedDiscount / nairaPerPoint);
  const maxRedeemablePoints = Math.min(balance, pointsNeededForMax);

  if (balance < minRedeem || maxRedeemablePoints < minRedeem) {
    return {
      eligible: false,
      pointsUsed: 0,
      discountAmount: 0,
      remainingPayable: bill,
      maxRedeemablePoints: 0,
      reason: `Minimum ${minRedeem.toLocaleString()} pts required to redeem`,
    };
  }

  const rawRequested = params.requestedPoints == null ? maxRedeemablePoints : Math.floor(Number(params.requestedPoints) || 0);
  if (rawRequested <= 0) {
    return { eligible: true, pointsUsed: 0, discountAmount: 0, remainingPayable: bill, maxRedeemablePoints };
  }
  if (rawRequested < minRedeem) {
    return {
      eligible: true,
      pointsUsed: 0,
      discountAmount: 0,
      remainingPayable: bill,
      maxRedeemablePoints,
      reason: `Enter at least ${minRedeem.toLocaleString()} pts`,
    };
  }

  const clamped = Math.min(rawRequested, maxRedeemablePoints);
  const discountAmount = Math.min(maxAllowedDiscount, round2(clamped * nairaPerPoint));
  const pointsUsed = Math.min(clamped, Math.ceil(discountAmount / nairaPerPoint));
  const remainingPayable = Math.max(0, round2(bill - discountAmount));

  return {
    eligible: true,
    pointsUsed,
    discountAmount,
    remainingPayable,
    maxRedeemablePoints,
  };
}
