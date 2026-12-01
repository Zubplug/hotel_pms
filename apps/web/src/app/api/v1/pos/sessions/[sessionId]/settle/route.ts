import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { requireOrganizationContext } from "@/lib/organization-access";
import { auth } from '@/lib/auth';
import { verifyOperatorToken } from '@/lib/pos/operatorAuth';
import { ShiftControlService } from '@/lib/services/shift-control-service';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';

const amount = (value: unknown) => Number(value ?? 0);
const normalizeRole = (value: unknown) => String(value || '')
  .trim()
  .toUpperCase()
  .replace(/[^A-Z0-9]+/g, '_');

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const actor = await auth();
    const operatorToken = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || null;
    const operatorPayload = operatorToken ? await verifyOperatorToken(operatorToken) : null;
    if (!actor?.user && !operatorPayload) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { sessionId } = await params;
    const body = await request.json();
    if (body.actualCash === undefined || body.actualCash === null || body.actualCash === '') {
      return NextResponse.json({ error: 'Declared cash is required before submitting the POS shift' }, { status: 400 });
    }
    const actualCash = amount(body.actualCash);
    if (!Number.isFinite(actualCash) || actualCash < 0) return NextResponse.json({ error: 'Actual cash must be a valid non-negative amount' }, { status: 400 });

    const current = await prisma.posSession.findUnique({ where: { id: sessionId }, include: { cashMovements: true, payments: true } });
    if (!current || !current.propertyId) return NextResponse.json({ error: 'POS session not found' }, { status: 404 });
    if (actor?.user) {
      const allowed = (await requireOrganizationContext(actor.user.id)).propertyIds;
      if (!allowed.includes(current.propertyId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    } else if (operatorPayload?.propertyId !== current.propertyId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (current.status !== 'OPEN' && current.controlStatus !== 'RETURNED') return NextResponse.json({ error: `Session cannot be settled from ${current.status}` }, { status: 409 });

    // ── Block shift close if cashier has open (unsettled) orders ──────────
    const openOrders = await prisma.posOrder.findMany({
      where: {
        sessionId,
        paymentStatus: { not: 'PAID' },
        status: { notIn: ['VOIDED', 'CANCELLED', 'CLOSED'] },
      },
      select: { id: true, orderNumber: true, tableNumber: true, total: true, status: true },
    });
    if (openOrders.length > 0) {
      return NextResponse.json(
        {
          error: `Cannot close shift: ${openOrders.length} open order(s) must be settled or voided first.`,
          code: 'OPEN_ORDERS_EXIST',
          openOrders: openOrders.map(o => ({
            id: o.id,
            orderNumber: o.orderNumber,
            tableNumber: o.tableNumber,
            total: Number(o.total),
            status: o.status,
          })),
        },
        { status: 409 }
      );
    }


    let ctx: any;
    if (actor?.user) {
      ctx = await requireOrganizationContext(actor.user.id);
    } else if (operatorPayload) {
      const orgStaff = await prisma.staff.findUnique({ where: { id: operatorPayload.staffId } });
      ctx = {
        organizationId: orgStaff?.organizationId || '',
        userId: orgStaff?.userId || operatorPayload.staffId,
        role: orgStaff?.position || 'STAFF',
        permissions: [],
        propertyIds: [current.propertyId],
        outletIds: [current.outletId || '']
      };
    }

    const actorStaff = operatorPayload?.staffId
      ? await prisma.staff.findUnique({ where: { id: operatorPayload.staffId }, select: { id: true, position: true } })
      : actor?.user
        ? await prisma.staff.findFirst({ where: { userId: actor.user.id }, select: { id: true, position: true } })
        : null;
    if (!actorStaff) return NextResponse.json({ error: 'Staff record not found' }, { status: 401 });
    const privilegedPositions = new Set(['GENERAL_CASHIER', 'MANAGER', 'HOTEL_MANAGER', 'FINANCE_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'CEO', 'DIRECTOR']);
    // Staff.position is a free-text HR field and may not match the system role
    // identifier exactly (e.g. "Night Auditor" vs "NIGHT_AUDITOR"). The JWT
    // session role (actor.user.role) is the authoritative RBAC signal for web
    // users, so we check both to avoid locking out privileged operators.
    const sessionRole = normalizeRole((actor?.user as any)?.role);
    const isPrivileged =
      privilegedPositions.has(normalizeRole(actorStaff.position)) ||
      privilegedPositions.has(sessionRole) ||
      !!(actor?.user as any)?.isSuperAdmin;
    const isNightAuditor = ['NIGHT_AUDITOR', 'NIGHT_AUDIT'].includes(normalizeRole(actorStaff.position))
      || ['NIGHT_AUDITOR', 'NIGHT_AUDIT'].includes(sessionRole);
    if (isNightAuditor) {
      return NextResponse.json(
        { error: 'Night Auditors cannot close POS shifts. The cashier must submit the shift; Night Audit can review and approve it.' },
        { status: 403 }
      );
    }
    const sessionOwnerId = current.primaryOperatorId || current.openedBy;
    if (actorStaff.id !== sessionOwnerId && !isPrivileged) {
      return NextResponse.json({ error: 'Only the POS cashier who opened this shift can close and submit it.' }, { status: 403 });
    }

    const cashSales = current.payments.filter(payment => payment.status === 'CONFIRMED' || payment.status === 'PAID').filter(payment => payment.method === 'CASH').reduce((sum, payment) => sum + amount(payment.amount), 0);
    const movementTotal = (types: string[]) => current.cashMovements.filter(movement => types.includes(movement.type)).reduce((sum, movement) => sum + amount(movement.amount), 0);
    const expectedCash = amount(current.openingCash) + cashSales + movementTotal(['CASH_IN', 'CASH_TRANSFER_IN']) - movementTotal(['CASH_DROP', 'PAID_OUT', 'CASH_TRANSFER_OUT']) - movementTotal(['REFUND', 'REFUND_CASH']);
    const variance = actualCash - expectedCash;
    // The operator is taken from the session, never from a client-supplied
    // value. This prevents an offline/client payload from changing the
    // segregation-of-duty identity.
    const operatorId = current.primaryOperatorId || current.openedBy;
    const authorizerId = body.authorizerId || null;
    if (variance !== 0 && !authorizerId) return NextResponse.json({ error: 'A manager authorization is required for a cash variance' }, { status: 422 });
    if (authorizerId && authorizerId === operatorId) return NextResponse.json({ error: 'The operator cannot authorize their own variance' }, { status: 403 });
    if (authorizerId) {
      const authorizer = await prisma.staff.findUnique({ where: { id: authorizerId }, select: { propertyAccess: true, position: true, isActive: true } });
      if (!authorizer?.isActive || !authorizer.propertyAccess.includes(current.propertyId) || !['GENERAL_CASHIER', 'FINANCE_MANAGER', 'MANAGER', 'HOTEL_MANAGER', 'CEO', 'SUPER_ADMIN', 'DIRECTOR', 'NIGHT_AUDITOR'].includes(authorizer.position)) {
        return NextResponse.json({ error: 'Invalid variance authorizer or insufficient authority' }, { status: 403 });
      }
    }

    const operationId = request.headers.get('Idempotency-Key') || `online_settlement_${sessionId}_${Date.now()}`;
    if (await isNightAuditTransactionLocked(current.propertyId, current.businessDate)) {
      return NextResponse.json({ error: 'POS session cannot be settled while Night Audit is posting.', code: 'NIGHT_AUDIT_IN_PROGRESS' }, { status: 409 });
    }
    const result = await prisma.$transaction(async tx => {
      const existing = await tx.posSettlement.findUnique({ where: { operationId } });
      if (existing) return existing;
      const settlement = await tx.posSettlement.create({
        data: {
          sessionId,
          propertyId: current.propertyId as string,
          outletId: current.outletId,
          deviceId: current.deviceId || 'web-terminal',
          sessionOwnerId: current.primaryOperatorId || current.openedBy,
          operatorId,
          businessDate: current.businessDate,
          expectedCash,
          actualCash,
          variance,
          authorizerId,
          settledAt: new Date(),
          status: current.bankType !== 'CENTRAL' ? 'PENDING_HANDOVER' : 'SETTLED',
          operationId,
        },
      });
      // ShiftControlService.submitShift() is the single authoritative path for
      // OPEN → SUBMITTED and RETURNED → SUBMITTED transitions. It writes the
      // shiftControlAudit record atomically inside this transaction.
      await ShiftControlService.submitShift(ctx, tx, 'POS', sessionId, {
        declaredCash: actualCash,
        expectedCash,
        variance,
        varianceStatus: variance !== 0 ? 'OPEN' : null,
        propertyId: current.propertyId as string,
      });
      return settlement;
    });
    return NextResponse.json({ data: result });
  } catch (error) {
    console.error('[POS settle]', error);
    return NextResponse.json({ error: 'Unable to settle POS session' }, { status: 500 });
  }
}
