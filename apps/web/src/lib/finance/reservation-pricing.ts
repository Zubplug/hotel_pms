/** Resolve the amount that must be covered before check-in. */
export function getReservationStayTotal(snapshot: unknown): number {
  const value = snapshot && typeof snapshot === 'object' ? snapshot as Record<string, unknown> : {};
  const promotion = value.promotion && typeof value.promotion === 'object'
    ? promotionRecord(value.promotion)
    : null;
  const amount = (input: unknown) => {
    const result = Number(input);
    return Number.isFinite(result) && result >= 0 ? result : 0;
  };

  if (promotion) {
    const subtotal = amount(promotion.subtotal);
    if (subtotal > 0 || (promotion.originalSubtotal !== undefined && amount(promotion.originalSubtotal) === 0)) {
      return subtotal;
    }
    const original = amount(promotion.originalSubtotal);
    const discount = amount(promotion.discountAmount);
    if (original > 0 && discount > 0) return Math.max(0, original - discount);
  }

  return amount(value.total ?? value.subtotal);
}

function promotionRecord(value: object): Record<string, unknown> {
  return value as Record<string, unknown>;
}
