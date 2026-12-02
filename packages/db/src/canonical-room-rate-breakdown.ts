/**
 * Shared room-rate accounting contract.
 *
 * Corporate API pricing and PMS Night Audit must use the same decomposition:
 * gross rate = accommodation + VAT + service charge + food allocation.
 * The gross rate remains the commercial rate supplied by the rate plan or
 * corporate contract; the components are accounting classifications, not
 * extra amounts added to the guest price.
 */

export type CanonicalRoomRateBreakdownConfig = {
  enabled: boolean;
  complimentaryAllocationName: string;
  complimentaryFoodAmount: number;
  vatRate: number;
  serviceChargeRate: number;
  /** Breakfast/F&B policy. These are deliberately independent of room policy. */
  breakfastTaxable: boolean;
  breakfastVatRate: number;
  breakfastServiceChargeRate: number;
  /** When true, VAT is calculated on accommodation plus mandatory service charge. */
  vatIncludesServiceCharge: boolean;
  allowComplimentaryFoodOnDiscountedRooms: boolean;
  roomTypeOverrides?: Record<string, {
    complimentaryFoodAmount?: number;
    vatRate?: number;
    serviceChargeRate?: number;
    breakfastTaxable?: boolean;
    breakfastVatRate?: number;
    breakfastServiceChargeRate?: number;
  }>;
};

export type CanonicalRoomRateBreakdown = {
  grossRate: number;
  netAccommodation: number;
  vatAmount: number;
  serviceChargeAmount: number;
  complimentaryFoodNetRevenue: number;
  complimentaryFoodVatAmount: number;
  complimentaryFoodServiceChargeAmount: number;
  complimentaryFoodAmount: number;
  complimentaryAllocationName: string;
  foodAllocationSuppressed: boolean;
  suppressionReason: string | null;
  componentTotal: number;
};

export const DEFAULT_CANONICAL_ROOM_RATE_BREAKDOWN_CONFIG: CanonicalRoomRateBreakdownConfig = {
  enabled: true,
  complimentaryAllocationName: 'Complimentary Breakfast Allocation',
  complimentaryFoodAmount: 3000,
  vatRate: 0.075,
  serviceChargeRate: 0.10,
  breakfastTaxable: true,
  breakfastVatRate: 0.075,
  breakfastServiceChargeRate: 0.10,
  vatIncludesServiceCharge: true,
  allowComplimentaryFoodOnDiscountedRooms: false,
  roomTypeOverrides: {},
};

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function computeCanonicalRoomRateBreakdown(input: {
  grossRate: number;
  config: CanonicalRoomRateBreakdownConfig;
  roomTypeName?: string;
  hasApprovedDiscount?: boolean;
  corporateFoodAllocationOverride?: boolean | null;
}): CanonicalRoomRateBreakdown {
  const grossRate = Math.max(0, Number(input.grossRate || 0));
  const config = input.config;
  if (!config.enabled || grossRate <= 0) {
    return {
      grossRate,
      netAccommodation: grossRate,
      vatAmount: 0,
      serviceChargeAmount: 0,
      complimentaryFoodNetRevenue: 0,
      complimentaryFoodVatAmount: 0,
      complimentaryFoodServiceChargeAmount: 0,
      complimentaryFoodAmount: 0,
      complimentaryAllocationName: config.complimentaryAllocationName,
      foodAllocationSuppressed: false,
      suppressionReason: null,
      componentTotal: grossRate,
    };
  }

  const override = input.roomTypeName
    ? config.roomTypeOverrides?.[input.roomTypeName.toUpperCase()]
    : undefined;
  const vatRate = override?.vatRate ?? config.vatRate;
  const serviceChargeRate = override?.serviceChargeRate ?? config.serviceChargeRate;
  const foodAmount = override?.complimentaryFoodAmount ?? config.complimentaryFoodAmount;

  let foodAllocationSuppressed = false;
  let suppressionReason: string | null = null;
  if (typeof input.corporateFoodAllocationOverride === 'boolean') {
    foodAllocationSuppressed = !input.corporateFoodAllocationOverride;
    suppressionReason = foodAllocationSuppressed
      ? 'Corporate rate agreement excludes complimentary food allocation'
      : null;
  } else if (input.hasApprovedDiscount && !config.allowComplimentaryFoodOnDiscountedRooms) {
    foodAllocationSuppressed = true;
    suppressionReason = 'Approved room discount active';
  }

  const food = foodAllocationSuppressed ? 0 : Math.max(0, foodAmount);
  // The approved provisional policy treats a mandatory service charge as part
  // of the taxable consideration. Keep the switch for accountant-approved
  // legacy or contract-specific policies.
  const denominator = config.vatIncludesServiceCharge
    ? 1 + serviceChargeRate + vatRate * (1 + serviceChargeRate)
    : 1 + vatRate + serviceChargeRate;
  const net = Math.max(0, grossRate - food) / denominator;
  const vat = net * vatRate * (config.vatIncludesServiceCharge ? (1 + serviceChargeRate) : 1);
  const serviceCharge = net * serviceChargeRate;
  const roundedVat = round2(vat);
  const roundedServiceCharge = round2(serviceCharge);
  const roundedFood = round2(food);
  const roundedNet = round2(net);
  const breakfastVatRate = override?.breakfastVatRate ?? config.breakfastVatRate ?? vatRate;
  const breakfastServiceChargeRate = override?.breakfastServiceChargeRate ?? config.breakfastServiceChargeRate ?? serviceChargeRate;
  const breakfastTaxable = override?.breakfastTaxable ?? config.breakfastTaxable;
  const breakfastDenominator = 1 + breakfastServiceChargeRate + breakfastVatRate * (1 + breakfastServiceChargeRate);
  const breakfastNet = breakfastTaxable && roundedFood > 0
    ? round2(roundedFood / breakfastDenominator)
    : roundedFood;
  const breakfastServiceCharge = breakfastTaxable
    ? round2(breakfastNet * breakfastServiceChargeRate)
    : 0;
  const breakfastVat = breakfastTaxable
    ? round2(breakfastNet * breakfastVatRate * (1 + breakfastServiceChargeRate))
    : 0;
  // The food allocation is a gross F&B component. Its tax and service charge
  // are carved out of that amount, not added to the guest's package total.
  const delta = round2(grossRate - (roundedNet + roundedVat + roundedServiceCharge + roundedFood));
  const finalNet = round2(roundedNet + delta);

  return {
    grossRate,
    netAccommodation: finalNet,
    vatAmount: roundedVat,
    serviceChargeAmount: roundedServiceCharge,
    complimentaryFoodNetRevenue: breakfastNet,
    complimentaryFoodVatAmount: breakfastVat,
    complimentaryFoodServiceChargeAmount: breakfastServiceCharge,
    complimentaryFoodAmount: roundedFood,
    complimentaryAllocationName: config.complimentaryAllocationName,
    foodAllocationSuppressed,
    suppressionReason,
    componentTotal: round2(finalNet + roundedVat + roundedServiceCharge + roundedFood),
  };
}
