import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess } from '@/lib/property-access';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { requireOrganizationContext } from "@/lib/organization-access";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const reservation = await prisma.reservation.findUnique({ where: { id }, include: { property: true, primaryGuest: true, noShowPolicy: true, reservationRooms: { where: { status: 'NO_SHOW' }, include: { room: true } } } });
    if (!reservation) return errorResponse('NOT_FOUND', 'Reservation not found', 404);
    await assertPropertyAccess(session.user.id, reservation.propertyId);
    if (await isNightAuditTransactionLocked(reservation.propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Reservation changes are temporarily paused while Night Audit is posting.', 409);
    }
    if (reservation.status !== 'NO_SHOW') return errorResponse('BAD_REQUEST', `Only NO_SHOW reservations can be reinstated; current status is ${reservation.status}`, 400);
    if (reservation.noShowPolicy?.allowReinstatement === false) return errorResponse('FORBIDDEN', 'This property policy does not allow reinstatement.', 403);
    const activeRefund = await prisma.refundRequest.findFirst({ where: { reservationId: id, status: { in: ['PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'COMPLETED'] } } });
    if (activeRefund) return errorResponse('CONFLICT', 'This reservation has a refund workflow in progress or completed. Cancel or reconcile it before reinstatement.', 409);

    const requestedCheckIn = String(body.newCheckInDate || '').split('T')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedCheckIn)) return errorResponse('VALIDATION_ERROR', 'A new arrival date is required for reinstatement.', 422);
    const newCheckIn = new Date(`${requestedCheckIn}T00:00:00.000Z`);
    if (Number.isNaN(newCheckIn.getTime())) return errorResponse('VALIDATION_ERROR', 'The new arrival date is invalid.', 422);
    const propertyBusinessDate = new Date((reservation.property.businessDate ?? new Date()).toISOString().split('T')[0] + 'T00:00:00.000Z');
    if (newCheckIn < propertyBusinessDate) return errorResponse('VALIDATION_ERROR', 'The reinstatement arrival date cannot be before the current business date.', 422);
    const stayNights = Math.max(1, Math.ceil((reservation.checkOut.getTime() - reservation.checkIn.getTime()) / 86_400_000));
    const newCheckOut = new Date(newCheckIn.getTime() + stayNights * 86_400_000);

    const reason = String(body.reason || '').trim();
    if (reason.length < 10) return errorResponse('VALIDATION_ERROR', 'A reinstatement reason of at least 10 characters is required.', 422);
    const idempotencyKey = `RESERVATION_REINSTATEMENT:${id}:${requestedCheckIn}`;
    const approval = await prisma.approvalRequest.upsert({
      where: { idempotencyKey },
      create: {
        propertyId: reservation.propertyId,
        type: 'RESERVATION_REINSTATEMENT',
        status: 'PENDING',
        executionStatus: 'NOT_APPLIED',
        requestedBy: session.user.id,
        reason,
        idempotencyKey,
        details: { stage: 'ANY_APPROVED', reservationId: id, confirmationNumber: reservation.confirmationNumber, guestName: `${reservation.primaryGuest?.firstName || ''} ${reservation.primaryGuest?.lastName || ''}`.trim(), oldCheckIn: reservation.checkIn.toISOString(), oldCheckOut: reservation.checkOut.toISOString(), newCheckIn: requestedCheckIn, newCheckOut: newCheckOut.toISOString(), source: 'FRONT_DESK' },
        snapshot: { reservationId: id, status: reservation.status, checkIn: reservation.checkIn.toISOString(), checkOut: reservation.checkOut.toISOString() },
      },
      update: {},
    });
    return successResponse({ approvalId: approval.id, status: approval.status, requiresApproval: true, message: 'Reinstatement request submitted for Manager, General Cashier, or Accountant approval.' }, approval.status === 'PENDING' ? 202 : 200);
  } catch (error) {
    console.error('[Reservation Reinstate POST]', error);
    return errorResponse('INTERNAL_ERROR', 'Unable to reinstate reservation', 500);
  }
}
