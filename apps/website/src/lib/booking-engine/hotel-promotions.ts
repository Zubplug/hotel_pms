export function normalizePromotionCode(value: unknown): string {
  return String(value ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40);
}

export class PromotionValidationError extends Error {
  code = "PROMOTION_INVALID" as const;
  constructor(message: string) {
    super(message);
    this.name = "PromotionValidationError";
  }
}

export type PromotionQuote = {
  id: string;
  code: string;
  name: string;
  discountBps: number;
  minimumNights: number;
  maximumNights: number | null;
  discountedNights: number;
  discountAmount: number;
  originalSubtotal: number;
  subtotal: number;
};

export async function quoteHotelPromotion(tx: any, input: {
  propertyId: string;
  code?: unknown;
  roomTypeId: string;
  checkIn: Date;
  checkOut: Date;
  subtotal: number;
  nightlyRates?: Array<{ amount: number }>;
  now?: Date;
}): Promise<PromotionQuote | null> {
  const code = normalizePromotionCode(input.code);
  if (!code) return null;
  const now = input.now ?? new Date();
  const nights = Math.ceil((input.checkOut.getTime() - input.checkIn.getTime()) / 86_400_000);
  const promotion = await tx.hotelBookingPromotion.findFirst({
    where: { code, propertyId: input.propertyId, status: "ACTIVE", websiteOnly: true },
  });
  if (!promotion) throw new PromotionValidationError("This promotion code is not available for this booking.");
  if (now < promotion.validFrom || now >= promotion.validTo) throw new PromotionValidationError("This promotion code has expired or is not active yet.");
  if (promotion.stayFrom && input.checkIn < new Date(promotion.stayFrom)) throw new PromotionValidationError("This promotion does not apply to the selected dates.");
  if (promotion.stayTo && input.checkOut > new Date(promotion.stayTo.getTime() + 86_400_000)) throw new PromotionValidationError("This promotion does not apply to the selected dates.");
  if (nights < promotion.minimumNights) throw new PromotionValidationError("This promotion does not apply to the selected length of stay.");
  if (promotion.roomTypeIds.length && !promotion.roomTypeIds.includes(input.roomTypeId)) throw new PromotionValidationError("This promotion does not apply to the selected room.");
  if (promotion.maxUsesTotal !== null && promotion.usedCount >= promotion.maxUsesTotal) throw new PromotionValidationError("This promotion has reached its usage limit.");
  const originalSubtotal = Math.max(0, Number(input.subtotal));
  const discountedNights = promotion.maximumNights === null ? nights : Math.min(nights, promotion.maximumNights);
  const eligibleSubtotal = input.nightlyRates?.length === nights
    ? input.nightlyRates.slice(0, discountedNights).reduce((sum, rate) => sum + Math.max(0, Number(rate.amount)), 0)
    : originalSubtotal * discountedNights / Math.max(1, nights);
  const discountAmount = Math.min(originalSubtotal, Math.round(eligibleSubtotal * promotion.discountBps / 10000 * 100) / 100);
  return {
    id: promotion.id, code: promotion.code, name: promotion.name,
    discountBps: promotion.discountBps,
    minimumNights: promotion.minimumNights,
    maximumNights: promotion.maximumNights,
    discountedNights,
    discountAmount,
    originalSubtotal, subtotal: Math.max(0, originalSubtotal - discountAmount),
  };
}

export function promotionSnapshot(promotion: PromotionQuote | null) {
  return promotion ? {
    id: promotion.id, code: promotion.code, name: promotion.name,
    discountBps: promotion.discountBps, discountAmount: promotion.discountAmount,
    minimumNights: promotion.minimumNights,
    maximumNights: promotion.maximumNights,
    discountedNights: promotion.discountedNights,
    originalSubtotal: promotion.originalSubtotal, subtotal: promotion.subtotal,
  } : null;
}
