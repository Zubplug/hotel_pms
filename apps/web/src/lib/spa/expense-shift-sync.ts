import prisma from '@hotel-pms/db';

/**
 * Automatically records a CASH_OUT movement on the active OPEN Spa POS shift
 * when a CASH operating expense is logged, preventing false drawer shortages.
 * Idempotent by claimNumber via ShiftControlAudit.idempotencyKey.
 */
export async function recordCashExpenseOnOpenShift(params: {
  propertyId: string;
  actorId: string;
  claimNumber: string;
  amount: number;
  description: string;
  category: string;
}): Promise<{ linked: boolean; posSessionId?: string }> {
  const numericAmount = Math.round(Number(params.amount) * 100) / 100;
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { linked: false };
  }

  const idemKey = `spa-exp-${params.claimNumber}`;
  const alreadyRecorded = await prisma.shiftControlAudit.findFirst({
    where: { propertyId: params.propertyId, idempotencyKey: idemKey },
    select: { id: true, posSessionId: true },
  });
  if (alreadyRecorded) {
    return { linked: true, posSessionId: alreadyRecorded.posSessionId ?? undefined };
  }

  // Prefer the Spa location's POS outlet when finding the active open shift
  const spaLoc = await prisma.spaLocation.findFirst({
    where: { propertyId: params.propertyId, isActive: true, posOutletId: { not: null } },
    select: { posOutletId: true },
    orderBy: { createdAt: 'asc' },
  });

  const activeShift = await prisma.posSession.findFirst({
    where: {
      propertyId: params.propertyId,
      status: 'OPEN',
      ...(spaLoc?.posOutletId ? { outletId: spaLoc.posOutletId } : {}),
    },
    orderBy: { openedAt: 'desc' },
  });

  if (!activeShift) {
    return { linked: false };
  }

  await prisma.$transaction(async (tx) => {
    const fresh = await tx.posSession.findFirst({
      where: { id: activeShift.id, status: 'OPEN' },
    });
    if (!fresh) return;

    const nextCashOut = Math.round((Number(fresh.cashOut || 0) + numericAmount) * 100) / 100;
    const expectedCash =
      Math.round(
        (Number(fresh.openingCash || 0) +
          Number(fresh.cashSales || 0) +
          Number(fresh.cashIn || 0) -
          nextCashOut -
          Number(fresh.cashRefunds || 0)) *
          100,
      ) / 100;

    await tx.posSession.update({
      where: { id: fresh.id },
      data: {
        cashOut: nextCashOut,
        expectedCash,
      },
    });

    await tx.shiftControlAudit.create({
      data: {
        propertyId: params.propertyId,
        posSessionId: fresh.id,
        action: 'CASH_OUT',
        performedBy: params.actorId,
        reason: `Spa Expense ${params.claimNumber} (${params.category}): ${params.description}`.slice(0, 300),
        idempotencyKey: idemKey,
      },
    });
  });

  return { linked: true, posSessionId: activeShift.id };
}
