import crypto from 'crypto';
import prisma, { PosSessionStatus, Prisma, VarianceReasonCode } from '@hotel-pms/db';
import { assertShiftTransition } from '@/lib/shift-control';

export const SPA_VARIANCE_REASON_CODES = [
  'CASH_COUNTING_ERROR',
  'MISSING_RECEIPT',
  'UNAUTHORIZED_PAYOUT',
  'REFUND_ERROR',
  'WRONG_CHANGE',
  'CASH_DROP_ERROR',
  'TRANSFER_ERROR',
  'SYSTEM_ERROR',
  'CUSTOMER_DISPUTE',
  'UNKNOWN',
  'OTHER',
] as const satisfies readonly VarianceReasonCode[];

export type SpaVarianceReasonCode = (typeof SPA_VARIANCE_REASON_CODES)[number];

export type SpaShiftReviewAction =
  | 'START_REVIEW'
  | 'APPROVE'
  | 'APPROVE_WITH_VARIANCE'
  | 'RETURN'
  | 'RECONCILE';

export const SPA_SHIFT_REVIEW_ROLES = new Set([
  'SPA_MANAGER',
  'SPA_SUPERVISOR',
  'FINANCE_MANAGER',
  'ACCOUNTANT',
  'MANAGER',
  'GENERAL_MANAGER',
  'HOTEL_MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
  'CEO',
  'OWNER',
  'DIRECTOR',
]);

export function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Authoritative Spa POS drawer formula matching `getSpaShiftOverview` and
 * `manageSpaShift` (Spa writes cashIn/cashOut/cashSales/cashRefunds directly
 * on PosSession rather than PosCashMovement rows).
 */
export function computeSpaExpectedCash(amounts: {
  openingCash: number | Prisma.Decimal | null | undefined;
  cashSales: number | Prisma.Decimal | null | undefined;
  cashIn: number | Prisma.Decimal | null | undefined;
  cashOut: number | Prisma.Decimal | null | undefined;
  cashRefunds: number | Prisma.Decimal | null | undefined;
}): number {
  return roundMoney(
    Number(amounts.openingCash ?? 0) +
      Number(amounts.cashSales ?? 0) +
      Number(amounts.cashIn ?? 0) -
      Number(amounts.cashOut ?? 0) -
      Number(amounts.cashRefunds ?? 0),
  );
}

export function canReviewSpaShift(params: {
  role?: string | null;
  capabilities?: readonly string[] | null;
  isLodgeCoreAdmin?: boolean;
  isSuperAdmin?: boolean;
}): boolean {
  if (params.isLodgeCoreAdmin || params.isSuperAdmin) return true;
  const role = String(params.role || '').trim().toUpperCase();
  if (SPA_SHIFT_REVIEW_ROLES.has(role)) return true;
  const caps = new Set(params.capabilities ?? []);
  return (
    caps.has('spa.settings.manage') ||
    caps.has('spa.commissions.approve') ||
    caps.has('spa.pos.refund') ||
    caps.has('ACCESS_ACCOUNTING') ||
    caps.has('ACCESS_MANAGEMENT')
  );
}

export function getVarianceClassification(variance: number): 'BALANCED' | 'OVERAGE' | 'SHORTAGE' {
  if (Math.abs(variance) <= 0.01) return 'BALANCED';
  return variance > 0 ? 'OVERAGE' : 'SHORTAGE';
}

export function formatVarianceReasonLabel(code?: string | null): string {
  if (!code) return '—';
  return code
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export class SpaShiftReviewError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code = 'BAD_REQUEST',
  ) {
    super(message);
    this.name = 'SpaShiftReviewError';
  }
}

export async function listSpaShiftsForReview(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  status?: string | null;
  limit?: number;
}) {
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 150);

  const locations = await prisma.spaLocation.findMany({
    where: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      posOutletId: true,
    },
    orderBy: { name: 'asc' },
  });

  const scopedLocations = params.spaLocationId
    ? locations.filter((l) => l.id === params.spaLocationId)
    : locations;

  const outletIds = scopedLocations
    .map((l) => l.posOutletId)
    .filter((id): id is string => Boolean(id));

  if (outletIds.length === 0) {
    return {
      locations: locations.map((l) => ({ id: l.id, name: l.name })),
      summary: {
        openCount: 0,
        pendingReviewCount: 0,
        varianceCount: 0,
        approvedCount: 0,
        reconciledCount: 0,
        totalCashExpected: 0,
        totalNetVariance: 0,
      },
      shifts: [],
    };
  }

  const locationNameByOutlet = new Map<string, string>();
  const locationIdByOutlet = new Map<string, string>();
  for (const loc of locations) {
    if (loc.posOutletId) {
      locationNameByOutlet.set(loc.posOutletId, loc.name);
      locationIdByOutlet.set(loc.posOutletId, loc.id);
    }
  }

  const normalizedFilter = String(params.status || 'ALL').trim().toUpperCase();
  const where: Prisma.PosSessionWhereInput = {
    propertyId: params.propertyId,
    outletId: { in: outletIds },
  };

  if (normalizedFilter === 'PENDING_REVIEW') {
    where.controlStatus = { in: ['SUBMITTED', 'UNDER_REVIEW'] };
  } else if (normalizedFilter === 'OPEN') {
    where.controlStatus = 'OPEN';
  } else if (normalizedFilter === 'APPROVED') {
    where.controlStatus = { in: ['APPROVED', 'APPROVED_WITH_VARIANCE'] };
  } else if (normalizedFilter === 'RECONCILED') {
    where.controlStatus = 'RECONCILED';
  } else if (normalizedFilter === 'WITH_VARIANCE') {
    where.controlStatus = { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED_WITH_VARIANCE'] };
    where.variance = { not: 0 };
  }

  const [allOutletSessions, sessions] = await Promise.all([
    prisma.posSession.findMany({
      where: {
        propertyId: params.propertyId,
        outletId: { in: outletIds },
      },
      select: {
        controlStatus: true,
        openingCash: true,
        cashSales: true,
        cashIn: true,
        cashOut: true,
        cashRefunds: true,
        actualCash: true,
        variance: true,
      },
      orderBy: { openedAt: 'desc' },
      take: 250,
    }),
    prisma.posSession.findMany({
      where,
      include: {
        outlet: { select: { id: true, name: true } },
        primaryOperator: { select: { id: true, firstName: true, lastName: true } },
        orders: {
          select: {
            id: true,
            status: true,
            total: true,
            paymentStatus: true,
            payments: {
              select: {
                method: true,
                amount: true,
                status: true,
              },
            },
          },
        },
        controlAudits: {
          orderBy: { createdAt: 'desc' },
          take: 30,
        },
      },
      orderBy: [{ submittedAt: 'desc' }, { openedAt: 'desc' }],
      take: limit,
    }),
  ]);

  // Batch-resolve user display names for actors across shifts and audit logs.
  const userIds = new Set<string>();
  for (const s of sessions) {
    if (s.openedBy) userIds.add(s.openedBy);
    if (s.closedBy) userIds.add(s.closedBy);
    if (s.submittedBy) userIds.add(s.submittedBy);
    if (s.approvedBy) userIds.add(s.approvedBy);
    if (s.reviewStartedBy) userIds.add(s.reviewStartedBy);
    for (const a of s.controlAudits) {
      if (a.performedBy) userIds.add(a.performedBy);
    }
  }

  const users = userIds.size
    ? await prisma.user.findMany({
        where: { id: { in: Array.from(userIds) } },
        select: { id: true, firstName: true, lastName: true, email: true },
      })
    : [];
  const userNameMap = new Map<string, string>();
  for (const u of users) {
    const full = `${u.firstName || ''} ${u.lastName || ''}`.trim();
    userNameMap.set(u.id, full || u.email || 'Staff');
  }

  // Compute summary metrics across recent shifts
  let openCount = 0;
  let pendingReviewCount = 0;
  let varianceCount = 0;
  let approvedCount = 0;
  let reconciledCount = 0;
  let totalCashExpected = 0;
  let totalNetVariance = 0;

  for (const s of allOutletSessions) {
    const cs = String(s.controlStatus || 'OPEN').toUpperCase();
    const expected = computeSpaExpectedCash(s);
    const variance =
      s.actualCash != null ? roundMoney(Number(s.actualCash) - expected) : null;

    if (cs === 'OPEN') openCount += 1;
    else if (cs === 'SUBMITTED' || cs === 'UNDER_REVIEW') {
      pendingReviewCount += 1;
      totalCashExpected = roundMoney(totalCashExpected + expected);
    } else if (cs === 'APPROVED' || cs === 'APPROVED_WITH_VARIANCE') approvedCount += 1;
    else if (cs === 'RECONCILED') reconciledCount += 1;

    if (variance != null && Math.abs(variance) > 0.01) {
      varianceCount += 1;
      totalNetVariance = roundMoney(totalNetVariance + variance);
    }
  }

  const items = sessions.map((s) => {
    const expectedCash = computeSpaExpectedCash(s);
    const actualCash = s.actualCash != null ? roundMoney(Number(s.actualCash)) : null;
    const variance = actualCash != null ? roundMoney(actualCash - expectedCash) : null;

    const paymentBreakdown: Record<string, number> = {};
    let totalSales = 0;
    let totalRefunds = 0;
    let orderCount = 0;
    let voidCount = 0;

    for (const o of s.orders) {
      if (o.status === 'VOIDED') {
        voidCount += 1;
        totalRefunds = roundMoney(totalRefunds + Number(o.total || 0));
        continue;
      }
      orderCount += 1;
      totalSales = roundMoney(totalSales + Number(o.total || 0));
      for (const p of o.payments) {
        if (p.status === 'CONFIRMED' || p.status === 'PAID') {
          paymentBreakdown[p.method] = roundMoney(
            (paymentBreakdown[p.method] || 0) + Number(p.amount || 0),
          );
        }
      }
    }

    const operatorName = s.primaryOperator
      ? `${s.primaryOperator.firstName} ${s.primaryOperator.lastName}`.trim()
      : s.openedBy
        ? userNameMap.get(s.openedBy) || 'Cashier'
        : 'Cashier';

    return {
      id: s.id,
      spaLocationId: locationIdByOutlet.get(s.outletId) ?? null,
      locationName: locationNameByOutlet.get(s.outletId) || s.outlet?.name || 'Spa Terminal',
      outletName: s.outlet?.name || 'Spa POS',
      businessDate: s.businessDate.toISOString(),
      status: s.status,
      controlStatus: s.controlStatus,
      varianceStatus: s.varianceStatus,
      approvalDecision: s.approvalDecision,
      approvalNotes: s.approvalNotes,
      reasonCode: s.reasonCode,
      reasonNotes: s.reasonNotes,
      cashierName: operatorName,
      openedById: s.openedBy,
      openedByName: s.openedBy ? userNameMap.get(s.openedBy) || operatorName : operatorName,
      closedById: s.closedBy,
      closedByName: s.closedBy ? userNameMap.get(s.closedBy) || 'Staff' : null,
      approvedById: s.approvedBy,
      approvedByName: s.approvedBy ? userNameMap.get(s.approvedBy) || 'Manager' : null,
      openedAt: s.openedAt.toISOString(),
      closedAt: s.closedAt?.toISOString() ?? null,
      submittedAt: s.submittedAt?.toISOString() ?? null,
      approvedAt: s.approvedAt?.toISOString() ?? null,
      depositedAt: s.depositedAt?.toISOString() ?? null,
      openingCash: roundMoney(Number(s.openingCash)),
      cashSales: roundMoney(Number(s.cashSales)),
      cashRefunds: roundMoney(Number(s.cashRefunds)),
      cashIn: roundMoney(Number(s.cashIn)),
      cashOut: roundMoney(Number(s.cashOut)),
      expectedCash,
      actualCash,
      variance,
      totalSales,
      totalRefunds,
      orderCount,
      voidCount,
      paymentBreakdown,
      isCashless: expectedCash === 0 && (actualCash ?? 0) === 0,
      audits: s.controlAudits.map((a) => ({
        id: a.id,
        action: a.action,
        fromStatus: a.fromStatus,
        toStatus: a.toStatus,
        performedBy: a.performedBy,
        performedByName: userNameMap.get(a.performedBy) || 'Staff',
        reason: a.reason,
        metadata: a.metadata,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  });

  return {
    locations: locations.map((l) => ({ id: l.id, name: l.name })),
    summary: {
      openCount,
      pendingReviewCount,
      varianceCount,
      approvedCount,
      reconciledCount,
      totalCashExpected,
      totalNetVariance,
    },
    shifts: items,
  };
}

export async function reviewSpaShift(
  input:
    | {
        action: 'START_REVIEW';
        organizationId: string;
        propertyId: string;
        shiftId: string;
        actorId: string;
      }
    | {
        action: 'APPROVE';
        organizationId: string;
        propertyId: string;
        shiftId: string;
        actorId: string;
        notes?: string | null;
      }
    | {
        action: 'APPROVE_WITH_VARIANCE';
        organizationId: string;
        propertyId: string;
        shiftId: string;
        actorId: string;
        reasonCode: SpaVarianceReasonCode;
        notes: string;
      }
    | {
        action: 'RETURN';
        organizationId: string;
        propertyId: string;
        shiftId: string;
        actorId: string;
        notes: string;
      }
    | {
        action: 'RECONCILE';
        organizationId: string;
        propertyId: string;
        shiftId: string;
        actorId: string;
        depositReference?: string | null;
        notes?: string | null;
      },
) {
  const spaLocations = await prisma.spaLocation.findMany({
    where: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
    },
    select: { posOutletId: true },
  });
  const allowedOutletIds = spaLocations
    .map((l) => l.posOutletId)
    .filter((id): id is string => Boolean(id));

  if (allowedOutletIds.length === 0) {
    throw new SpaShiftReviewError('No Spa POS outlets configured for this property.', 404, 'NOT_FOUND');
  }

  return prisma.$transaction(async (tx) => {
    const shift = await tx.posSession.findFirst({
      where: {
        id: input.shiftId,
        propertyId: input.propertyId,
        outletId: { in: allowedOutletIds },
      },
    });
    if (!shift) {
      throw new SpaShiftReviewError('Spa shift not found.', 404, 'NOT_FOUND');
    }

    const fromStatus = String(shift.controlStatus || 'OPEN').toUpperCase();
    const expectedCash = computeSpaExpectedCash(shift);
    const actualCash = shift.actualCash != null ? roundMoney(Number(shift.actualCash)) : null;
    const variance = actualCash != null ? roundMoney(actualCash - expectedCash) : null;
    const selfApproved = Boolean(shift.closedBy && shift.closedBy === input.actorId);
    const now = new Date();

    if (input.action === 'START_REVIEW') {
      assertShiftTransition(fromStatus, 'UNDER_REVIEW');
      const updated = await tx.posSession.update({
        where: { id: shift.id },
        data: {
          controlStatus: 'UNDER_REVIEW',
          reviewStartedAt: now,
          reviewStartedBy: input.actorId,
        },
      });
      await tx.shiftControlAudit.create({
        data: {
          id: crypto.randomUUID(),
          propertyId: input.propertyId,
          posSessionId: shift.id,
          action: 'SPA_SHIFT_REVIEW_STARTED',
          fromStatus,
          toStatus: 'UNDER_REVIEW',
          performedBy: input.actorId,
          reason: 'Manager started reviewing closed Spa shift.',
          metadata: { expectedCash, actualCash, variance } as Prisma.InputJsonValue,
          idempotencyKey: `spa_audit_${crypto.randomUUID()}`,
        },
      });
      return { shift: updated, controlStatus: updated.controlStatus };
    }

    if (input.action === 'APPROVE') {
      assertShiftTransition(fromStatus, 'APPROVED');
      if (actualCash == null) {
        throw new SpaShiftReviewError('Shift has no declared closing cash yet.', 409, 'CONFLICT');
      }
      if (variance != null && Math.abs(variance) > 0.01) {
        throw new SpaShiftReviewError(
          `This shift has a variance of ₦${variance.toLocaleString()}. Use "Approve with Variance" with a reason code and note.`,
          409,
          'VARIANCE_REQUIRES_REASON',
        );
      }

      const cashTouched =
        Number(shift.openingCash) > 0 ||
        Number(shift.cashSales) > 0 ||
        Number(shift.cashRefunds) > 0 ||
        Number(shift.cashIn) > 0 ||
        Number(shift.cashOut) > 0;
      const isCashless = !cashTouched && expectedCash === 0 && actualCash === 0;
      const nextControlStatus = isCashless ? 'RECONCILED' : 'APPROVED';
      const updated = await tx.posSession.update({
        where: { id: shift.id },
        data: {
          status: PosSessionStatus.CLOSED,
          controlStatus: nextControlStatus,
          varianceStatus: 'BALANCED',
          approvalDecision: 'APPROVED',
          approvalNotes: input.notes?.trim() || null,
          approvedBy: input.actorId,
          approvedAt: now,
          expectedCash,
          actualCash,
          variance: 0,
          ...(isCashless ? { depositedAt: now } : {}),
        },
      });
      await tx.shiftControlAudit.create({
        data: {
          id: crypto.randomUUID(),
          propertyId: input.propertyId,
          posSessionId: shift.id,
          action: isCashless ? 'SPA_SHIFT_CASHLESS_RECONCILED' : 'SPA_SHIFT_APPROVED',
          fromStatus,
          toStatus: nextControlStatus,
          performedBy: input.actorId,
          reason: input.notes?.trim() || (isCashless ? 'Cashless shift auto-reconciled.' : 'Shift balanced and approved.'),
          metadata: {
            expectedCash,
            actualCash,
            variance: 0,
            selfApproved,
            isCashless,
          } as Prisma.InputJsonValue,
          idempotencyKey: `spa_audit_${crypto.randomUUID()}`,
        },
      });
      return { shift: updated, controlStatus: updated.controlStatus };
    }

    if (input.action === 'APPROVE_WITH_VARIANCE') {
      assertShiftTransition(fromStatus, 'APPROVED_WITH_VARIANCE');
      const notes = input.notes.trim();
      if (notes.length < 3) {
        throw new SpaShiftReviewError('Enter a reviewer note explaining the variance.', 400, 'NOTES_REQUIRED');
      }
      if (actualCash == null || variance == null || Math.abs(variance) <= 0.01) {
        throw new SpaShiftReviewError(
          'Approve with Variance applies only when expected and counted cash differ.',
          400,
          'NO_VARIANCE',
        );
      }

      const updated = await tx.posSession.update({
        where: { id: shift.id },
        data: {
          status: PosSessionStatus.CLOSED,
          controlStatus: 'APPROVED_WITH_VARIANCE',
          varianceStatus: 'ACCEPTED',
          approvalDecision: 'APPROVED_WITH_VARIANCE',
          approvalNotes: notes,
          reasonCode: input.reasonCode,
          approvedBy: input.actorId,
          approvedAt: now,
          expectedCash,
          actualCash,
          variance,
        },
      });
      await tx.shiftControlAudit.create({
        data: {
          id: crypto.randomUUID(),
          propertyId: input.propertyId,
          posSessionId: shift.id,
          action: 'SPA_SHIFT_VARIANCE_APPROVED',
          fromStatus,
          toStatus: 'APPROVED_WITH_VARIANCE',
          performedBy: input.actorId,
          reason: `${formatVarianceReasonLabel(input.reasonCode)}: ${notes}`,
          metadata: {
            expectedCash,
            actualCash,
            variance,
            reasonCode: input.reasonCode,
            selfApproved,
          } as Prisma.InputJsonValue,
          idempotencyKey: `spa_audit_${crypto.randomUUID()}`,
        },
      });
      return { shift: updated, controlStatus: updated.controlStatus };
    }

    if (input.action === 'RETURN') {
      const notes = input.notes.trim();
      if (notes.length < 3) {
        throw new SpaShiftReviewError('Enter a reason before returning a shift for correction.', 400, 'NOTES_REQUIRED');
      }
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(fromStatus)) {
        throw new SpaShiftReviewError(
          `Cannot return a shift in status '${fromStatus}'. Only submitted or under-review shifts can be returned.`,
          409,
          'CONFLICT',
        );
      }

      const updated = await tx.posSession.update({
        where: { id: shift.id },
        data: {
          status: PosSessionStatus.OPEN,
          controlStatus: 'OPEN',
          varianceStatus: null,
          actualCash: null,
          variance: null,
          approvalDecision: 'REJECTED',
          approvalNotes: notes,
          reviewStartedAt: null,
          reviewStartedBy: null,
          closedAt: null,
          submittedAt: null,
          submittedBy: null,
          approvedBy: null,
          approvedAt: null,
        },
      });
      await tx.shiftControlAudit.create({
        data: {
          id: crypto.randomUUID(),
          propertyId: input.propertyId,
          posSessionId: shift.id,
          action: 'SPA_SHIFT_RETURNED_FOR_CORRECTION',
          fromStatus,
          toStatus: 'OPEN',
          performedBy: input.actorId,
          reason: notes,
          metadata: {
            previousExpectedCash: expectedCash,
            previousActualCash: actualCash,
            previousVariance: variance,
            previousVarianceStatus: shift.varianceStatus ?? null,
          } as Prisma.InputJsonValue,
          idempotencyKey: `spa_audit_${crypto.randomUUID()}`,
        },
      });
      return { shift: updated, controlStatus: updated.controlStatus };
    }

    // RECONCILE (Standalone Spa final bank/safe confirmation)
    assertShiftTransition(fromStatus, 'RECONCILED');
    const noteText = [
      input.depositReference?.trim() ? `Ref: ${input.depositReference.trim()}` : null,
      input.notes?.trim() || null,
    ]
      .filter(Boolean)
      .join(' · ');

    const updated = await tx.posSession.update({
      where: { id: shift.id },
      data: {
        controlStatus: 'RECONCILED',
        handoverAt: shift.handoverAt ?? now,
        depositedAt: now,
        approvalNotes: noteText || shift.approvalNotes || null,
      },
    });
    await tx.shiftControlAudit.create({
      data: {
        id: crypto.randomUUID(),
        propertyId: input.propertyId,
        posSessionId: shift.id,
        action: 'SPA_SHIFT_RECONCILED',
        fromStatus,
        toStatus: 'RECONCILED',
        performedBy: input.actorId,
        reason: noteText || 'Cash confirmed safe-dropped / banked.',
        metadata: {
          expectedCash,
          actualCash,
          variance,
          depositReference: input.depositReference?.trim() || null,
        } as Prisma.InputJsonValue,
        idempotencyKey: `spa_audit_${crypto.randomUUID()}`,
      },
    });
    return { shift: updated, controlStatus: updated.controlStatus };
  });
}
