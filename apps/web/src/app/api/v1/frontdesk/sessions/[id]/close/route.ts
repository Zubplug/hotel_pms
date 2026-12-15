import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { varianceStatusFor } from '@/lib/shift-control';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { ShiftControlService } from '@/lib/services/shift-control-service';
import { requireOrganizationContext } from "@/lib/organization-access";

const normalizeRole = (value: unknown) => String(value || '')
  .trim()
  .toUpperCase()
  .replace(/[^A-Z0-9]+/g, '_');

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const ctx = await requireOrganizationContext(session.user.id);
    const { id } = await params;
    const { declaredCash } = await req.json();
    if (declaredCash === undefined || declaredCash === null || declaredCash === '') {
      return errorResponse(
        'DECLARED_CASH_REQUIRED',
        'Enter the physical cash counted before submitting the shift. Enter 0 if no cash was held.',
        400
      );
    }
    const declared = Number(declaredCash);
    if (!Number.isFinite(declared) || declared < 0) {
      return errorResponse('INVALID_DECLARED_CASH', 'Declared cash must be a valid non-negative amount.', 400);
    }
    const staff = await prisma.staff.findFirst({ where: { userId: session.user.id } });
    if (!staff) return errorResponse('UNAUTHORIZED', 'Staff not found', 401);
    const current = await prisma.frontdeskSession.findUnique({ where: { id }, include: { cashMovements: true } });
    if (!current) return errorResponse('NOT_FOUND', 'Session not found', 404);
    if (await isNightAuditTransactionLocked(current.propertyId, current.businessDate)) return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Cashier shift changes are temporarily paused while Night Audit is posting.', 409);
    // A manager-returned shift is reopened operationally. The operator can
    // perform normal front-desk work and then submit a fresh close.
    if (current.status !== 'OPEN' && current.controlStatus !== 'RETURNED') {
      return errorResponse('BAD_REQUEST', `Cannot close session in status ${current.status}`, 400);
    }

    // Do not submit the shift while today's operational arrivals or
    // departures remain unresolved. An authorised late arrival is an explicit
    // Front Desk resolution and is therefore excluded from this blocker.
    const [pendingArrivals, pendingDepartures] = await Promise.all([
      prisma.reservation.count({
        where: {
          propertyId: current.propertyId,
          checkIn: current.businessDate,
          status: 'CONFIRMED',
          lateArrivalExpected: false,
        },
      }),
      prisma.reservation.count({
        where: {
          propertyId: current.propertyId,
          checkOut: current.businessDate,
          status: 'CHECKED_IN',
        },
      }),
    ]);
    if (pendingArrivals || pendingDepartures) {
      const details = [
        pendingArrivals ? `${pendingArrivals} pending arrival${pendingArrivals === 1 ? '' : 's'}` : '',
        pendingDepartures ? `${pendingDepartures} pending departure${pendingDepartures === 1 ? '' : 's'}` : '',
      ].filter(Boolean).join(' and ');
      return errorResponse(
        'FRONTDESK_OPERATIONS_PENDING',
        `Resolve ${details} before closing the Front Desk shift. Record a late arrival or complete the required Front Desk departure action.`,
        409
      );
    }

    const privilegedPositions = new Set([
      'MANAGER', 'HOTEL_MANAGER', 'FINANCE_MANAGER', 'ADMIN', 'SUPER_ADMIN',
      'CEO', 'DIRECTOR', 'GENERAL_MANAGER',
      'AUDITOR', 'GENERAL_CASHIER',
    ]);
    // Staff.position is a free-text HR field and may not match the system
    // role identifier (for example, "Night Auditor" vs "NIGHT_AUDITOR").
    // The session role is the authoritative RBAC signal for web users.
    const sessionRole = normalizeRole(session.user.role);
    const isNightAuditor = ['NIGHT_AUDITOR', 'NIGHT_AUDIT'].includes(normalizeRole(staff.position))
      || ['NIGHT_AUDITOR', 'NIGHT_AUDIT'].includes(sessionRole);
    if (isNightAuditor) {
      return errorResponse(
        'FORBIDDEN',
        'Night Auditors cannot close Front Desk shifts. The cashier must submit the shift; Night Audit can review and approve it.',
        403
      );
    }
    const isPrivileged = privilegedPositions.has(normalizeRole(staff.position))
      || privilegedPositions.has(sessionRole)
      || session.user.isSuperAdmin;
    if (current.staffId !== staff.id && !isPrivileged) return errorResponse('FORBIDDEN', 'You can only close your own session unless you are a manager/auditor', 403);
    if (['APPROVED', 'APPROVED_WITH_VARIANCE', 'HANDOVER_PENDING', 'HANDED_OVER', 'DEPOSITED', 'RECONCILED'].includes(String(current.controlStatus))) {
      return errorResponse('CONFLICT', 'A financially controlled shift cannot be closed again', 409);
    }
    const expected = Number(current.openingFloat || 0) + current.cashMovements.reduce((total, movement) => {
      const amount = Number(movement.amount);
      return ['PAYMENT', 'CASH_IN', 'CASH_TRANSFER_IN', 'ADJUSTMENT'].includes(movement.type) ? total + amount : ['REFUND', 'PAID_OUT', 'CASH_DROP', 'CASH_TRANSFER_OUT'].includes(movement.type) ? total - amount : total;
    }, 0);
    const variance = declared - expected;
    const closed = await prisma.$transaction(async tx => {
      // ShiftControlService.submitShift() is the single authoritative path for
      // OPEN → SUBMITTED and RETURNED → SUBMITTED transitions. It writes the
      // shiftControlAudit record atomically inside this transaction.
      const updated = await ShiftControlService.submitShift(ctx, tx, 'FRONT_DESK', id, {
        declaredCash: declared,
        expectedCash: expected,
        variance,
        varianceStatus: varianceStatusFor(variance),
        propertyId: current.propertyId,
      });
      await tx.frontdeskSessionAudit.create({ data: { frontdeskSessionId: id, action: 'CLOSED', performedBy: staff.id, notes: `Declared ${declared}; expected ${expected}; variance ${variance}` } });
      if (variance !== 0) {
        const property = await tx.property.findUnique({ where: { id: current.propertyId }, select: { cashVarianceNightAuditTolerance: true } });
        const toleranceLimit = Number(property?.cashVarianceNightAuditTolerance ?? 5000);
        await tx.reconciliationException.create({ data: { propertyId: current.propertyId, frontdeskSessionId: id, type: variance > 0 ? 'CASH_OVER' : 'CASH_SHORT', severity: Math.abs(variance) > toleranceLimit ? 'HIGH' : 'MEDIUM', amount: Math.abs(variance), source: 'CASH_RECONCILIATION', reason: variance > 0 ? 'Cash overage' : 'Cash shortage' } });
      }
      return updated;
    });
    return successResponse({ session: closed });
  } catch (error) {
    console.error('[Frontdesk Sessions Close POST]', error);
    return errorResponse('INTERNAL_ERROR', 'Unexpected error', 500);
  }
}
