import prisma, { Prisma, PosSessionStatus, FrontdeskSessionStatus } from '@hotel-pms/db';
import { ShiftControlStatus, VarianceStatus, assertShiftTransition } from '@/lib/shift-control';
import crypto from 'crypto';
import { TenantContext } from '../organization-access';

export class ShiftControlError extends Error {
  constructor(message: string, public code: string = 'BAD_REQUEST', public status: number = 400) {
    super(message);
    this.name = 'ShiftControlError';
  }
}

export class ShiftControlService {
  // ─── Internal Audit Writer ────────────────────────────────────────────────
  // Always called inside an existing transaction (tx). Never creates its own.
  private static async audit(
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    params: {
      propertyId: string;
      posSessionId?: string;
      frontdeskSessionId?: string;
      action: string;
      fromStatus: string;
      toStatus: string;
      performedBy: string;
      reason?: string | null;
      metadata?: Record<string, unknown>;
    }
  ) {
    await tx.shiftControlAudit.create({
      data: {
        id: crypto.randomUUID(),
        propertyId: params.propertyId,
        posSessionId: params.posSessionId,
        frontdeskSessionId: params.frontdeskSessionId,
        action: params.action,
        fromStatus: params.fromStatus,
        toStatus: params.toStatus,
        performedBy: params.performedBy,
        reason: params.reason ?? null,
        metadata: (params.metadata ?? {}) as Prisma.InputJsonValue,
        idempotencyKey: `audit_${crypto.randomUUID()}`
      }
    });
  }

  /**
   * Emergency operational close used by Night Audit only. This submits the
   * shift into the normal review queue, but never approves or reconciles cash.
   */
  static async forceCloseOpenShifts(
    ctx: TenantContext,
    propertyId: string,
    reason: string,
    shiftIds?: string[],
    declaredCashByShift: Record<string, number> = {},
  ) {
    if (!ctx.propertyIds.includes(propertyId)) {
      throw new ShiftControlError('Access denied to property.', 'FORBIDDEN', 403);
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10) {
      throw new ShiftControlError('A meaningful force-close reason is required.', 'REASON_REQUIRED', 400);
    }

    return prisma.$transaction(async (tx) => {
      const [posSessions, frontdeskSessions] = await Promise.all([
        tx.posSession.findMany({
          where: {
            propertyId,
            status: 'OPEN',
            controlStatus: 'OPEN',
            ...(shiftIds?.length ? { id: { in: shiftIds } } : {}),
          },
          include: { payments: true, cashMovements: true, orders: true },
        }),
        tx.frontdeskSession.findMany({
          where: {
            propertyId,
            status: 'OPEN',
            controlStatus: 'OPEN',
            ...(shiftIds?.length ? { id: { in: shiftIds } } : {}),
          },
          include: { payments: true, cashMovements: true },
        }),
      ]);

      const openOrders = posSessions.flatMap((session) => session.orders.filter((order) =>
        order.paymentStatus !== 'PAID' && !['VOIDED', 'CANCELLED', 'CLOSED'].includes(order.status)
      ));
      if (openOrders.length) {
        throw new ShiftControlError(
          `Force close is blocked: ${openOrders.length} POS order(s) must be settled or voided first.`,
          'OPEN_ORDERS_EXIST',
          409,
        );
      }

      const closedAt = new Date();
      const closed = [] as Array<{ id: string; type: 'POS' | 'FRONT_DESK'; expectedCash: number }>;
      for (const session of posSessions) {
        const activity = await this.getCashActivity(tx, 'POS', session.id);
        const expectedCash = activity.expectedCash;
        const declaredCash = declaredCashByShift[session.id];
        if (!activity.isTrulyCashless && declaredCash === undefined) {
          throw new ShiftControlError(`Declared cash is required for POS shift ${session.id} because cash was handled during the shift.`, 'DECLARED_CASH_REQUIRED', 400);
        }
        if (declaredCash !== undefined && (!Number.isFinite(declaredCash) || declaredCash < 0)) {
          throw new ShiftControlError('Declared cash must be a valid non-negative amount.', 'INVALID_DECLARED_CASH', 400);
        }
        const declared = declaredCash ?? 0;
        await this.submitShift(ctx, tx, 'POS', session.id, {
          declaredCash: declared,
          expectedCash,
          variance: declared - expectedCash,
          varianceStatus: declared === expectedCash ? null : 'OPEN',
          propertyId,
        });
        await tx.posSession.update({ where: { id: session.id }, data: { closedBy: ctx.userId, reasonNotes: trimmedReason, closedAt } });
        await this.audit(tx, {
          propertyId,
          posSessionId: session.id,
          action: 'FORCE_CLOSED_BY_NIGHT_AUDIT',
          fromStatus: 'OPEN',
          toStatus: 'SUBMITTED',
          performedBy: ctx.userId,
          reason: trimmedReason,
          metadata: { expectedCash, declaredCash: declared, variance: declared - expectedCash, cashTouched: activity.cashTouched, warning: 'Emergency submission only; review and approval remain required.' },
        });
        closed.push({ id: session.id, type: 'POS', expectedCash });
      }
      for (const session of frontdeskSessions) {
        const activity = await this.getCashActivity(tx, 'FRONT_DESK', session.id);
        const expectedCash = activity.expectedCash;
        const declaredCash = declaredCashByShift[session.id];
        if (!activity.isTrulyCashless && declaredCash === undefined) {
          throw new ShiftControlError(`Declared cash is required for Front Desk shift ${session.id} because cash was handled during the shift.`, 'DECLARED_CASH_REQUIRED', 400);
        }
        if (declaredCash !== undefined && (!Number.isFinite(declaredCash) || declaredCash < 0)) {
          throw new ShiftControlError('Declared cash must be a valid non-negative amount.', 'INVALID_DECLARED_CASH', 400);
        }
        const declared = declaredCash ?? 0;
        await this.submitShift(ctx, tx, 'FRONT_DESK', session.id, {
          declaredCash: declared,
          expectedCash,
          variance: declared - expectedCash,
          varianceStatus: declared === expectedCash ? null : 'OPEN',
          propertyId,
        });
        await tx.frontdeskSession.update({ where: { id: session.id }, data: { reasonNotes: trimmedReason, closingAt: closedAt, closedAt } });
        await this.audit(tx, {
          propertyId,
          frontdeskSessionId: session.id,
          action: 'FORCE_CLOSED_BY_NIGHT_AUDIT',
          fromStatus: 'OPEN',
          toStatus: 'SUBMITTED',
          performedBy: ctx.userId,
          reason: trimmedReason,
          metadata: { expectedCash, declaredCash: declared, variance: declared - expectedCash, cashTouched: activity.cashTouched, warning: 'Emergency submission only; review and approval remain required.' },
        });
        closed.push({ id: session.id, type: 'FRONT_DESK', expectedCash });
      }
      return closed;
    });
  }

  // ─── Property Settings ────────────────────────────────────────────────────
  private static async getPropertySettings(
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    propertyId: string
  ) {
    const prop = await tx.property.findUnique({
      where: { id: propertyId },
      select: {
        cashVarianceGeneralCashierLimit: true,
        cashVarianceFinanceManagerLimit: true,
      }
    });
    if (!prop) throw new ShiftControlError('Property not found', 'NOT_FOUND', 404);
    return {
      generalCashierLimit: Number(prop.cashVarianceGeneralCashierLimit ?? 5000),
      financeManagerLimit: Number(prop.cashVarianceFinanceManagerLimit ?? 50000),
    };
  }

  // ─── Recalculate Expected Cash ────────────────────────────────────────────
  static async getCashActivity(
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    type: 'POS' | 'FRONT_DESK',
    shiftId: string
  ): Promise<{
    expectedCash: number;
    openingFloat: number;
    cashPaymentsCount: number;
    cashPaymentsTotal: number;
    cashMovementsCount: number;
    cashTouched: boolean;
    isTrulyCashless: boolean;
  }> {
    if (type === 'FRONT_DESK') {
      const shift = await tx.frontdeskSession.findUnique({
        where: { id: shiftId },
        include: { payments: true, cashMovements: true }
      });
      if (!shift) throw new ShiftControlError('Shift not found', 'NOT_FOUND', 404);

      const cashPaymentRows = shift.payments.filter(
        (p: any) => p.method === 'CASH' && ['COMPLETED', 'PARTIALLY_REFUNDED'].includes(p.status)
      );
      const cashPaymentsTotal = cashPaymentRows.reduce((sum: number, p: any) => sum + Number(p.amount), 0);
      const movementTotal = (types: string[]) => shift.cashMovements
        .filter((m: any) => types.includes(m.type))
        .reduce((sum: number, m: any) => sum + Number(m.amount), 0);
      const openingFloat = Number(shift.openingFloat ?? 0);
      const cashMovementsCount = shift.cashMovements.length;
      const expectedCash =
        openingFloat +
        cashPaymentsTotal +
        movementTotal(['CASH_IN', 'CASH_TRANSFER_IN']) -
        movementTotal(['REFUND', 'REFUND_CASH', 'PAID_OUT', 'CASH_DROP', 'CASH_TRANSFER_OUT']);
      const cashTouched =
        openingFloat > 0 ||
        cashPaymentRows.length > 0 ||
        cashMovementsCount > 0;
      return {
        expectedCash,
        openingFloat,
        cashPaymentsCount: cashPaymentRows.length,
        cashPaymentsTotal,
        cashMovementsCount,
        cashTouched,
        isTrulyCashless: !cashTouched && Math.abs(expectedCash) < 0.005,
      };
    } else {
      const shift = await tx.posSession.findUnique({
        where: { id: shiftId },
        include: { payments: true, cashMovements: true }
      });
      if (!shift) throw new ShiftControlError('Shift not found', 'NOT_FOUND', 404);

      const cashPaymentRows = shift.payments.filter(
        (p: any) => p.method === 'CASH' && ['CONFIRMED', 'PAID'].includes(p.status)
      );
      const cashPaymentsTotal = cashPaymentRows.reduce((sum: number, p: any) => sum + Number(p.amount), 0);
      const movementTotal = (types: string[]) => shift.cashMovements
        .filter((m: any) => types.includes(m.type))
        .reduce((sum: number, m: any) => sum + Number(m.amount), 0);
      const openingFloat = Number(shift.openingCash ?? 0);
      const cashMovementsCount = shift.cashMovements.length;
      const expectedCash =
        openingFloat +
        cashPaymentsTotal +
        movementTotal(['CASH_IN', 'CASH_TRANSFER_IN']) -
        movementTotal(['REFUND', 'REFUND_CASH', 'PAID_OUT', 'CASH_DROP', 'CASH_TRANSFER_OUT']);
      const cashTouched =
        openingFloat > 0 ||
        cashPaymentRows.length > 0 ||
        cashMovementsCount > 0;
      return {
        expectedCash,
        openingFloat,
        cashPaymentsCount: cashPaymentRows.length,
        cashPaymentsTotal,
        cashMovementsCount,
        cashTouched,
        isTrulyCashless: !cashTouched && Math.abs(expectedCash) < 0.005,
      };
    }
  }

  static async recalculateExpectedCash(
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    type: 'POS' | 'FRONT_DESK',
    shiftId: string
  ): Promise<number> {
    const activity = await this.getCashActivity(tx, type, shiftId);
    return activity.expectedCash;
  }

  // ─── submitShift ──────────────────────────────────────────────────────────
  /**
   * Transitions a shift from OPEN → SUBMITTED after normal work (including
   * work on a manager-reopened shift). Called INTERNALLY by the close/settle endpoints inside
   * their own transaction — it is NOT a standalone public API.
   *
   * Status model:
   *   session.status        = CLOSED    (operational session is locked)
   *   session.controlStatus = SUBMITTED (awaiting Finance review)
   */
  static async submitShift(
    ctx: TenantContext,
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    type: 'POS' | 'FRONT_DESK',
    shiftId: string,
    params: {
      declaredCash: number;
      expectedCash: number;
      variance: number;
      varianceStatus: string | null;
      propertyId: string;
    }
  ) {
    if (!ctx.propertyIds.includes(params.propertyId)) {
      throw new ShiftControlError('Access denied to property.', 'FORBIDDEN', 403);
    }
    const submissionState = await (async () => {
      if (type === 'POS') {
        const s = await tx.posSession.findUnique({ where: { id: shiftId }, select: { controlStatus: true, approvalDecision: true } });
        return { controlStatus: s?.controlStatus ?? 'OPEN', approvalDecision: s?.approvalDecision };
      } else {
        const s = await tx.frontdeskSession.findUnique({ where: { id: shiftId }, select: { controlStatus: true, approvalDecision: true } });
        return { controlStatus: s?.controlStatus ?? 'OPEN', approvalDecision: s?.approvalDecision };
      }
    })();
    const fromControlStatus = submissionState.controlStatus;

    // OPEN is the operational state after a manager returns a shift. Keep
    // RETURNED accepted for compatibility with older returned sessions.
    const allowedFrom = ['OPEN', 'RETURNED'];
    if (!allowedFrom.includes(fromControlStatus)) {
      throw new ShiftControlError(
        `Cannot submit shift from controlStatus '${fromControlStatus}'.`,
        'CONFLICT',
        409
      );
    }

    const updated =
      type === 'POS'
        ? await tx.posSession.update({
            where: { id: shiftId },
            data: {
              status: PosSessionStatus.CLOSED,
              controlStatus: 'SUBMITTED',
              varianceStatus: params.varianceStatus,
              submittedAt: new Date(),
              submittedBy: ctx.userId,
              closedAt: new Date(),
              actualCash: params.declaredCash,
              expectedCash: params.expectedCash,
              variance: params.variance,
              // Clear any prior approval fields from a previous submission cycle
              approvedBy: null,
              approvedAt: null,
            }
          })
        : await tx.frontdeskSession.update({
            where: { id: shiftId },
            data: {
              status: FrontdeskSessionStatus.CLOSED,
              controlStatus: 'SUBMITTED',
              varianceStatus: params.varianceStatus,
              submittedAt: new Date(),
              submittedBy: ctx.userId,
              closedAt: new Date(),
              declaredCash: params.declaredCash,
              systemExpectedCash: params.expectedCash,
              variance: params.variance,
              approvedBy: null,
              approvedAt: null,
            }
          });

    if (type === 'FRONT_DESK') {
      const isBalanced = Math.abs(params.variance) <= 0.01;
      await tx.reconciliationException.updateMany({
        where: { frontdeskSessionId: shiftId, status: 'OPEN' },
        data: {
          status: isBalanced ? 'RESOLVED' : 'SUPERSEDED',
          resolvedBy: ctx.userId,
          resolvedAt: new Date(),
          resolutionNotes: isBalanced
            ? 'Shift resubmitted with zero variance.'
            : 'Superseded by resubmitted shift count.',
        },
      });
    }

    await this.audit(tx, {
      propertyId: params.propertyId,
      posSessionId: type === 'POS' ? shiftId : undefined,
      frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
      action: fromControlStatus === 'RETURNED' || submissionState.approvalDecision === 'REJECTED'
        ? 'SHIFT_RESUBMITTED'
        : 'SHIFT_SUBMITTED',
      fromStatus: fromControlStatus,
      toStatus: 'SUBMITTED',
      performedBy: ctx.userId,
      metadata: {
        expectedCash: params.expectedCash,
        declaredCash: params.declaredCash,
        variance: params.variance,
      }
    });

    return updated;
  }

  // ─── startShiftReview ─────────────────────────────────────────────────────
  /**
   * Reviewer explicitly starts reviewing a SUBMITTED shift.
   * Transition: controlStatus SUBMITTED → UNDER_REVIEW.
   * This IS a standalone public operation exposed via API endpoint.
   */
  static async startShiftReview(
    ctx: TenantContext,
    type: 'POS' | 'FRONT_DESK',
    shiftId: string
  ) {
    return prisma.$transaction(async tx => {
      const shift = await this.validateAndGetShift(ctx, tx, type, shiftId);
      assertShiftTransition(shift.controlStatus, 'UNDER_REVIEW');

      const updated =
        type === 'POS'
          ? await tx.posSession.update({ where: { id: shiftId }, data: { controlStatus: 'UNDER_REVIEW' } })
          : await tx.frontdeskSession.update({ where: { id: shiftId }, data: { controlStatus: 'UNDER_REVIEW' } });

      await this.audit(tx, {
        propertyId: shift.propertyId,
        posSessionId: type === 'POS' ? shiftId : undefined,
        frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
        action: 'SHIFT_REVIEW_STARTED',
        fromStatus: shift.controlStatus,
        toStatus: 'UNDER_REVIEW',
        performedBy: ctx.userId,
      });

      return updated;
    });
  }

  // ─── approveShift ─────────────────────────────────────────────────────────
  static async approveShift(ctx: TenantContext, type: 'POS' | 'FRONT_DESK', shiftId: string) {
    return prisma.$transaction(async tx => {
      const shift = await this.validateAndGetShift(ctx, tx, type, shiftId);
      assertShiftTransition(shift.controlStatus, 'APPROVED');

      const expected = await this.recalculateExpectedCash(tx, type, shiftId);
      const declared = type === 'POS' ? Number(shift.actualCash ?? 0) : Number(shift.declaredCash ?? 0);
      const variance = declared - expected;

      if (Math.abs(variance) > 0.01) {
        throw new ShiftControlError(
          'A shift with a variance cannot be approved without acknowledgement. Use approve-with-variance.',
          'CONFLICT',
          409
        );
      }

      const updateData = {
        controlStatus: 'APPROVED' as const,
        varianceStatus: 'BALANCED',
        approvalDecision: 'APPROVED',
        approvedBy: ctx.userId,
        approvedAt: new Date(),
        variance: 0,
        status: type === 'POS'
          ? PosSessionStatus.CLOSED
          : FrontdeskSessionStatus.CLOSED,
        ...(type === 'POS'
          ? { actualCash: expected, expectedCash: expected }
          : { systemExpectedCash: expected }
        )
      } as any;

      let updated;
      if (type === 'POS') {
        updated = await tx.posSession.update({ where: { id: shiftId }, data: updateData });
        const settlement = await tx.posSettlement.findFirst({ where: { sessionId: shiftId }, orderBy: { settledAt: 'desc' } });
        if (settlement) await tx.posSettlement.update({ where: { id: settlement.id }, data: { authorizerId: ctx.userId } });
      } else {
        updated = await tx.frontdeskSession.update({ where: { id: shiftId }, data: updateData });
        await tx.reconciliationException.updateMany({
          where: { frontdeskSessionId: shiftId, status: 'OPEN' },
          data: {
            status: 'RESOLVED',
            resolvedBy: ctx.userId,
            resolvedAt: new Date(),
            resolutionNotes: 'Shift approved with zero variance.',
          },
        });
      }

      await this.audit(tx, {
        propertyId: shift.propertyId,
        posSessionId: type === 'POS' ? shiftId : undefined,
        frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
        action: 'SHIFT_APPROVED',
        fromStatus: shift.controlStatus,
        toStatus: 'APPROVED',
        performedBy: ctx.userId,
        metadata: { expected, declared, variance },
      });

      // Atomic Cash Handover / Cashless bypass
      if (expected === 0 && declared === 0) {
        // Auto-reconcile cashless shift
        updateData.controlStatus = 'RECONCILED';
        if (type === 'POS') {
          updated = await tx.posSession.update({ where: { id: shiftId }, data: { controlStatus: 'RECONCILED' } });
        } else {
          updated = await tx.frontdeskSession.update({ where: { id: shiftId }, data: { controlStatus: 'RECONCILED' } });
        }
        await this.audit(tx, {
          propertyId: shift.propertyId,
          posSessionId: type === 'POS' ? shiftId : undefined,
          frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
          action: 'SHIFT_RECONCILED',
          fromStatus: 'APPROVED',
          toStatus: 'RECONCILED',
          performedBy: ctx.userId,
          metadata: { note: 'Auto-reconciled cashless shift' },
        });
      } else {
        const { CashHandoverService } = await import('./cash-handover-service');
        await CashHandoverService.createHandover(ctx, {
          propertyId: shift.propertyId,
          posSessionIds: type === 'POS' ? [shiftId] : [],
          frontdeskSessionIds: type === 'FRONT_DESK' ? [shiftId] : [],
          notes: 'Automatically created upon shift approval.',
          idempotencyKey: `handover_approval_${type}_${shiftId}`,
          tx
        });
        if (type === 'POS') {
          updated = await tx.posSession.findUnique({ where: { id: shiftId } });
        } else {
          updated = await tx.frontdeskSession.findUnique({ where: { id: shiftId } });
        }
      }

      return updated;
    });
  }

  // ─── approveShiftWithVariance ─────────────────────────────────────────────
  static async approveShiftWithVariance(
    ctx: TenantContext,
    type: 'POS' | 'FRONT_DESK',
    shiftId: string,
    reasonCode: string,
    notes: string
  ) {
    return prisma.$transaction(async tx => {
      const shift = await this.validateAndGetShift(ctx, tx, type, shiftId);
      assertShiftTransition(shift.controlStatus, 'APPROVED_WITH_VARIANCE');
      if (!reasonCode) throw new ShiftControlError('Reason code is required', 'BAD_REQUEST');
      if (!notes) throw new ShiftControlError('Reviewer notes are required', 'BAD_REQUEST');

      const expected = await this.recalculateExpectedCash(tx, type, shiftId);
      const declared = type === 'POS' ? Number(shift.actualCash ?? 0) : Number(shift.declaredCash ?? 0);
      const variance = declared - expected;
      const absVariance = Math.abs(variance);

      if (absVariance <= 0.01) {
        throw new ShiftControlError('Approve with variance requires a non-zero variance', 'BAD_REQUEST');
      }

      const limits = await this.getPropertySettings(tx, shift.propertyId);
      const userRole = ctx.role.toUpperCase();

      if (absVariance > limits.financeManagerLimit && !['CEO', 'SUPER_ADMIN', 'MANAGER'].includes(userRole)) {
        throw new ShiftControlError('Variance exceeds your authority limit. Escalation required.', 'FORBIDDEN', 403);
      }
      if (absVariance > limits.generalCashierLimit && !['CEO', 'SUPER_ADMIN', 'MANAGER', 'FINANCE_MANAGER'].includes(userRole)) {
        throw new ShiftControlError('Variance exceeds General Cashier limit. Finance Manager approval required.', 'FORBIDDEN', 403);
      }

      const updateData = {
        controlStatus: 'APPROVED_WITH_VARIANCE' as const,
        varianceStatus: 'ACCEPTED',
        approvalDecision: 'APPROVED_WITH_VARIANCE',
        approvalNotes: notes,
        reasonCode,
        reasonNotes: notes,
        approvedBy: ctx.userId,
        approvedAt: new Date(),
        variance,
        status: type === 'POS'
          ? PosSessionStatus.CLOSED
          : FrontdeskSessionStatus.CLOSED,
        ...(type === 'POS' ? { expectedCash: expected } : { systemExpectedCash: expected }),
      } as any;

      let updated;
      if (type === 'POS') {
        updated = await tx.posSession.update({ where: { id: shiftId }, data: updateData });
        const settlement = await tx.posSettlement.findFirst({ where: { sessionId: shiftId }, orderBy: { settledAt: 'desc' } });
        if (settlement) await tx.posSettlement.update({ where: { id: settlement.id }, data: { authorizerId: ctx.userId, variance } });
      } else {
        updated = await tx.frontdeskSession.update({ where: { id: shiftId }, data: updateData });
        await tx.reconciliationException.updateMany({
          where: { frontdeskSessionId: shiftId, status: 'OPEN' },
          data: { status: 'ACCEPTED', acceptedBy: ctx.userId, acceptedAt: new Date(), resolutionNotes: notes }
        });
      }

      await this.audit(tx, {
        propertyId: shift.propertyId,
        posSessionId: type === 'POS' ? shiftId : undefined,
        frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
        action: 'VARIANCE_ACCEPTED',
        fromStatus: shift.controlStatus,
        toStatus: 'APPROVED_WITH_VARIANCE',
        performedBy: ctx.userId,
        reason: reasonCode,
        metadata: { expected, declared, variance, notes },
      });

      // Atomic Cash Handover / Cashless bypass
      if (expected === 0 && declared === 0) {
        // Auto-reconcile cashless shift
        updateData.controlStatus = 'RECONCILED';
        if (type === 'POS') {
          updated = await tx.posSession.update({ where: { id: shiftId }, data: { controlStatus: 'RECONCILED' } });
        } else {
          updated = await tx.frontdeskSession.update({ where: { id: shiftId }, data: { controlStatus: 'RECONCILED' } });
        }
        await this.audit(tx, {
          propertyId: shift.propertyId,
          posSessionId: type === 'POS' ? shiftId : undefined,
          frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
          action: 'SHIFT_RECONCILED',
          fromStatus: 'APPROVED_WITH_VARIANCE',
          toStatus: 'RECONCILED',
          performedBy: ctx.userId,
          metadata: { note: 'Auto-reconciled cashless shift with variance' },
        });
      } else {
        const { CashHandoverService } = await import('./cash-handover-service');
        await CashHandoverService.createHandover(ctx, {
          propertyId: shift.propertyId,
          posSessionIds: type === 'POS' ? [shiftId] : [],
          frontdeskSessionIds: type === 'FRONT_DESK' ? [shiftId] : [],
          notes: 'Automatically created upon shift approval with variance.',
          idempotencyKey: `handover_approval_variance_${type}_${shiftId}`,
          tx
        });
        if (type === 'POS') {
          updated = await tx.posSession.findUnique({ where: { id: shiftId } });
        } else {
          updated = await tx.frontdeskSession.findUnique({ where: { id: shiftId } });
        }
      }

      return updated;
    });
  }

  // ─── acknowledgeCashlessShift ─────────────────────────────────────────────
  /**
   * General Cashier acknowledges receipt of POS slips/receipts for a cashless shift.
   * Shift transitions directly to RECONCILED, bypassing cash handover.
   */
  static async acknowledgeCashlessShift(
    ctx: TenantContext,
    type: 'POS' | 'FRONT_DESK',
    shiftId: string
  ) {
    return prisma.$transaction(async tx => {
      const shift = await this.validateAndGetShift(ctx, tx, type, shiftId);
      assertShiftTransition(shift.controlStatus, 'RECONCILED');

      const activity = await this.getCashActivity(tx, type, shiftId);
      const expected = activity.expectedCash;
      const declared = type === 'POS' ? Number(shift.actualCash ?? 0) : Number(shift.declaredCash ?? 0);
      const variance = declared - expected;

      // Strict Option A enforcement: no cash float, payments, or movements allowed on a cashless shift.
      if (!activity.isTrulyCashless || expected !== 0 || declared !== 0 || variance !== 0) {
        throw new ShiftControlError(
          activity.cashTouched
            ? 'Cash was handled during this shift (float, payment, drop, or movement). It cannot be closed as a cashless shift.'
            : 'Shift is not genuinely cashless. Expected, declared, and variance must all be exactly 0.',
          'FORBIDDEN',
          403
        );
      }

      const updateData = {
        controlStatus: 'RECONCILED' as const,
        varianceStatus: 'BALANCED',
        approvalDecision: 'APPROVED', // Still an approval conceptually
        approvedBy: ctx.userId,
        approvedAt: new Date(),
        variance: 0,
        status: type === 'POS'
          ? PosSessionStatus.CLOSED
          : FrontdeskSessionStatus.CLOSED,
        ...(type === 'POS'
          ? { actualCash: 0, expectedCash: 0 }
          : { systemExpectedCash: 0 }
        )
      } as any;

      let updated;
      if (type === 'POS') {
        updated = await tx.posSession.update({ where: { id: shiftId }, data: updateData });
        const settlement = await tx.posSettlement.findFirst({ where: { sessionId: shiftId }, orderBy: { settledAt: 'desc' } });
        if (settlement) await tx.posSettlement.update({ where: { id: settlement.id }, data: { status: 'CLOSED', authorizerId: ctx.userId } });
      } else {
        updated = await tx.frontdeskSession.update({ where: { id: shiftId }, data: updateData });
      }

      await this.audit(tx, {
        propertyId: shift.propertyId,
        posSessionId: type === 'POS' ? shiftId : undefined,
        frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
        action: 'SHIFT_CASHLESS_ACKNOWLEDGED',
        fromStatus: shift.controlStatus,
        toStatus: 'RECONCILED',
        performedBy: ctx.userId,
        metadata: { expectedCash: 0, declaredCash: 0, variance: 0 },
      });

      return updated;
    });
  }

  // ─── returnShift ──────────────────────────────────────────────────────────
  /**
   * Finance returns a shift for correction.
   *
   * A returned shift is fully reopened for correction. This is intentional:
   * pending offline work may include ordinary front-desk operations, not only
   * cash declarations. Reopening the operational session makes all normal
   * guards see status/controlStatus OPEN again. The return and its reason stay
   * in the append-only shift-control audit, and the next submission clears the
   * old approval fields and creates a fresh submission audit.
   */
  static async returnShift(
    ctx: TenantContext,
    type: 'POS' | 'FRONT_DESK',
    shiftId: string,
    notes: string
  ) {
    return prisma.$transaction(async tx => {
      const shift = await this.validateAndGetShift(ctx, tx, type, shiftId);
      if (!notes) throw new ShiftControlError('Notes are required to return a shift', 'BAD_REQUEST');

      const property = await tx.property.findUnique({
        where: { id: shift.propertyId },
        select: { businessDate: true, auditStatus: true },
      });
      if (!property) throw new ShiftControlError('Property not found', 'NOT_FOUND', 404);

      const dayStamp = (value: Date | null | undefined) => value ? value.toISOString().slice(0, 10) : null;
      const shiftBusinessDate = dayStamp(shift.businessDate);
      const propertyBusinessDate = dayStamp(property.businessDate);
      const completedAudit = shiftBusinessDate
        ? await tx.nightAudit.findFirst({
            where: {
              propertyId: shift.propertyId,
              businessDate: shift.businessDate,
              status: { in: ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'] },
            },
            select: { id: true, status: true },
          })
        : null;

      if (
        (propertyBusinessDate && shiftBusinessDate && propertyBusinessDate > shiftBusinessDate) ||
        Boolean(completedAudit)
      ) {
        throw new ShiftControlError(
          'This shift belongs to a closed business date. It cannot be reopened after Night Audit rollover; use the controlled late-posting or recovery-shift workflow.',
          'CLOSED_BUSINESS_DATE',
          409,
        );
      }
      if (['IN_PROGRESS', 'POSTING'].includes(String(property.auditStatus || '').toUpperCase())) {
        throw new ShiftControlError(
          'Night Audit is in progress. Shift reopening is temporarily locked until the audit completes.',
          'NIGHT_AUDIT_IN_PROGRESS',
          409,
        );
      }

      const canReturnNormally = ['SUBMITTED', 'UNDER_REVIEW'].includes(String(shift.controlStatus));
      const canReopenApproved = ['APPROVED', 'APPROVED_WITH_VARIANCE', 'HANDOVER_PENDING'].includes(String(shift.controlStatus));
      if (!canReturnNormally && !canReopenApproved) {
        throw new ShiftControlError(
          `Cannot reopen a shift from controlStatus '${shift.controlStatus}'. Only an unreceived handover can be cancelled.`,
          'CONFLICT',
          409,
        );
      }

      // Approval creates a pending handover immediately. A supervisor may
      // correct an accidental approval only while that handover is still
      // pending; once cash is received or allocated to a deposit, the
      // financial custody chain is immutable and a separate recovery shift is
      // required instead.
      if (canReopenApproved && shift.cashHandoverId) {
        const handover = await tx.cashHandover.findUnique({
          where: { id: shift.cashHandoverId },
          include: {
            posSessions: { select: { id: true } },
            frontdeskSessions: { select: { id: true } },
          },
        });
        if (!handover) {
          throw new ShiftControlError('The linked cash handover could not be found.', 'CONFLICT', 409);
        }
        if (handover.status !== 'PENDING') {
          throw new ShiftControlError(
            `Cash handover is already ${handover.status}; the finalized shift cannot be reopened.`,
            'CONFLICT',
            409,
          );
        }
        const linkedCount = handover.posSessions.length + handover.frontdeskSessions.length;
        if (linkedCount !== 1) {
          throw new ShiftControlError(
            'This handover contains multiple shifts and cannot be partially reopened. Cancel the complete handover through Cash Management.',
            'CONFLICT',
            409,
          );
        }
        const allocation = type === 'POS'
          ? await tx.bankDepositAllocation.findFirst({ where: { posSessionId: shiftId }, select: { id: true } })
          : await tx.bankDepositAllocation.findFirst({ where: { frontdeskSessionId: shiftId }, select: { id: true } });
        if (allocation) {
          throw new ShiftControlError(
            'This shift has already been allocated to a bank deposit and cannot be reopened. Create a controlled recovery shift instead.',
            'CONFLICT',
            409,
          );
        }
        await tx.cashHandover.update({
          where: { id: handover.id },
          data: { status: 'CANCELLED', notes: `${handover.notes || ''}\n[Cancelled for shift correction]: ${notes}`.trim() },
        });
      }

      const previousExpectedCash = type === 'POS'
        ? Number(shift.expectedCash ?? 0)
        : Number(shift.systemExpectedCash ?? 0);
      const previousDeclaredCash = type === 'POS'
        ? (shift.actualCash != null ? Number(shift.actualCash) : null)
        : (shift.declaredCash != null ? Number(shift.declaredCash) : null);
      const previousVariance = shift.variance != null ? Number(shift.variance) : null;
      const previousVarianceStatus = shift.varianceStatus ?? null;

      let updated;
      if (type === 'POS') {
        updated = await tx.posSession.update({
          where: { id: shiftId },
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
            cashHandoverId: null,
            handoverAt: null,
            depositedAt: null,
          },
        });
        const settlement = await tx.posSettlement.findFirst({ where: { sessionId: shiftId }, orderBy: { settledAt: 'desc' } });
        if (settlement) await tx.posSettlement.update({ where: { id: settlement.id }, data: { status: 'REJECTED', authorizerId: ctx.userId } });
      } else {
        updated = await tx.frontdeskSession.update({
          where: { id: shiftId },
          data: {
            status: FrontdeskSessionStatus.OPEN,
            controlStatus: 'OPEN',
            varianceStatus: null,
            declaredCash: null,
            variance: null,
            approvalDecision: 'REJECTED',
            approvalNotes: notes,
            closingAt: null,
            reviewStartedAt: null,
            reviewStartedBy: null,
            closedAt: null,
            submittedAt: null,
            submittedBy: null,
            approvedBy: null,
            approvedAt: null,
            cashHandoverId: null,
            handoverAt: null,
            depositedAt: null,
          },
        });
        await tx.reconciliationException.updateMany({
          where: { frontdeskSessionId: shiftId, status: 'OPEN' },
          data: {
            status: 'SUPERSEDED',
            resolvedBy: ctx.userId,
            resolvedAt: new Date(),
            resolutionNotes: `Shift returned for correction: ${notes}`,
          },
        });
      }

      await this.audit(tx, {
        propertyId: shift.propertyId,
        posSessionId: type === 'POS' ? shiftId : undefined,
        frontdeskSessionId: type === 'FRONT_DESK' ? shiftId : undefined,
        action: canReopenApproved ? 'SHIFT_REOPENED_FOR_CORRECTION' : 'SHIFT_RETURNED',
        fromStatus: shift.controlStatus,
        toStatus: 'OPEN',
        performedBy: ctx.userId,
        reason: notes,
        metadata: {
          notes,
          reopenedForOperationalCorrection: true,
          cancelledPendingHandover: Boolean(canReopenApproved && shift.cashHandoverId),
          previousExpectedCash,
          previousDeclaredCash,
          previousVariance,
          previousVarianceStatus,
        },
      });

      return updated;
    });
  }

  // ─── validateAndGetShift ──────────────────────────────────────────────────
  private static async validateAndGetShift(
    ctx: TenantContext,
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    type: 'POS' | 'FRONT_DESK',
    shiftId: string
  ) {
    let shift: any;
    if (type === 'POS') {
      shift = await tx.posSession.findUnique({ where: { id: shiftId } });
      if (!shift || !ctx.propertyIds.includes(shift.propertyId)) throw new ShiftControlError('Shift not found or access denied', 'NOT_FOUND', 404);
      if (shift.openedBy === ctx.userId || shift.primaryOperatorId === ctx.userId) {
        throw new ShiftControlError('A shift cannot be reviewed by its own operator', 'FORBIDDEN', 403);
      }
    } else {
      shift = await tx.frontdeskSession.findUnique({ where: { id: shiftId } });
      if (!shift || !ctx.propertyIds.includes(shift.propertyId)) throw new ShiftControlError('Shift not found or access denied', 'NOT_FOUND', 404);
      if (shift.staffId === ctx.userId) {
        throw new ShiftControlError('A shift cannot be reviewed by its own operator', 'FORBIDDEN', 403);
      }
    }
    return shift;
  }
}
