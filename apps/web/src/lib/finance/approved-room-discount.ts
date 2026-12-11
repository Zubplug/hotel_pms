type DiscountRoom = {
  discountType?: string | null;
  discountAmount?: unknown;
  discountPercent?: unknown;
  discountApprovalId?: string | null;
};

/** Resolve an applied room discount, optionally including a pending request
 * during check-in. Pending concessions remain subject to Night Audit review. */
export async function getApprovedRoomDiscount(
  tx: any,
  room: DiscountRoom,
  grossAmount: number,
  options: { includePending?: boolean; nights?: number } = {},
) {
  if (grossAmount <= 0 || !room.discountType || !room.discountApprovalId) return 0;
  const approval = await tx.approvalRequest.findUnique({
    where: { id: room.discountApprovalId.replace(/^PENDING:/, '') },
    select: { status: true },
  });
  const allowedStatuses = options.includePending ? ['APPROVED', 'PENDING'] : ['APPROVED'];
  if (!approval || !allowedStatuses.includes(approval.status)) return 0;
  const nights = Math.max(1, Math.floor(Number(options.nights || 1)));
  if (room.discountType === 'FIXED_AMOUNT') return Math.min(grossAmount, Number(room.discountAmount || 0) * nights);
  if (room.discountType === 'PERCENTAGE') return Math.min(grossAmount, grossAmount * Number(room.discountPercent || 0) / 100);
  if (room.discountType === 'COMPLIMENTARY') {
    const requested = Number(room.discountAmount || 0);
    return requested > 0 ? Math.min(grossAmount, requested * nights) : grossAmount;
  }
  return 0;
}
