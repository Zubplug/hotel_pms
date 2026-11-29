import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess } from '@/lib/property-access';
import { hasPermission } from '@/lib/rbac';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { calculateNoShowAssessment } from '@/lib/refunds/no-show';
import { requireOrganizationContext } from "@/lib/organization-access";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const reservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        property: { select: { organizationId: true } },
        noShowPolicy: true,
        reservationRooms: { where: { status: 'ACTIVE' } },
        folios: { include: { items: true, payments: { where: { status: 'COMPLETED' } }, credits: { select: { remainingAmount: true, approvalStatus: true } } } },
      },
    });
    if (!reservation) return errorResponse('NOT_FOUND', 'Reservation not found', 404);
    await assertPropertyAccess(session.user.id, reservation.propertyId);
    const userRole = String((session.user as any).role || 'STAFF').toUpperCase();
    const isNightAuditor = userRole === 'NIGHT_AUDITOR' || userRole === 'GENERAL_CASHIER' || userRole === 'MANAGER' || userRole === 'ADMIN' || userRole === 'SUPER_ADMIN';
    const canUpdate = await hasPermission(session.user.id, 'reservation', 'update', reservation.propertyId);
    if (!canUpdate && !isNightAuditor) return errorResponse('FORBIDDEN', 'Insufficient permissions to mark no-show', 403);
    if (await isNightAuditTransactionLocked(reservation.propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Reservation changes are temporarily paused while Night Audit is posting.', 409);
    }
    if (reservation.status !== 'CONFIRMED') return errorResponse('BAD_REQUEST', `Cannot assess a reservation that is ${reservation.status}`, 400);
    const hasAdvanceCredit = reservation.folios.some((folio) =>
      folio.credits.some((credit) =>
        Number(credit.remainingAmount) > 0.01 && ['NOT_REQUIRED', 'APPROVED'].includes(credit.approvalStatus),
      ),
    );
    if (!hasAdvanceCredit) return errorResponse('PAYMENT_REQUIRED', 'No-show assessment is available only for reservations with available approved advance credit.', 409);
    const overrideLateArrival = body.overrideLateArrival === true;
    const overrideReason = String(body.reason || '').trim();
    if (reservation.lateArrivalExpected && !overrideLateArrival) return errorResponse('CONFLICT', 'Late arrival is authorized for this reservation.', 409);
    if (reservation.lateArrivalExpected && overrideReason.length < 10) return errorResponse('VALIDATION_ERROR', 'A reason of at least 10 characters is required to convert an authorised late arrival to no-show.', 422);

    const policy = reservation.noShowPolicy;
    const cutoff = new Date(reservation.checkIn);
    const [cutoffHour, cutoffMinute] = String(policy?.cutoffTime || '02:00').split(':').map(Number);
    cutoff.setUTCHours(24 + (Number.isFinite(cutoffHour) ? cutoffHour : 2), Number.isFinite(cutoffMinute) ? cutoffMinute : 0, 0, 0);
    cutoff.setTime(cutoff.getTime() + (policy?.gracePeriodMinutes || 0) * 60_000);
    if (new Date() < cutoff && !body.overrideCutoff) return errorResponse('CONFLICT', `No-show assessment is available after ${cutoff.toISOString()}.`, 409);
    const bookedValue = Number((reservation.ratePlanSnapshot as any)?.total || 0) || reservation.folios.flatMap(folio => folio.items).filter(item => item.type === 'CHARGE' && item.source === 'ROOM_CHARGE' && !item.voidedAt).reduce((sum, item) => sum + Number(item.amount), 0);
    const totalPaid = reservation.folios.flatMap(folio => folio.payments).reduce((sum, payment) => sum + Number(payment.amount), 0);
    const assessment = calculateNoShowAssessment({ checkIn: reservation.checkIn, checkOut: reservation.checkOut, bookedValue, totalPaid, chargeType: policy?.chargeType || 'FIRST_NIGHT', chargeValue: Number(policy?.chargeValue || 0), refundableUnusedNights: policy?.refundableUnusedNights ?? true });

    const result = await prisma.$transaction(async tx => {
      const updated = await tx.reservation.update({ where: { id }, data: { status: 'NO_SHOW', lateArrivalExpected: false, noShowAt: new Date(), noShowBy: session.user.id, noShowAssessedAt: new Date(), noShowChargeAmount: assessment.noShowCharge, noShowRefundableAmount: assessment.refundableAmount } });
      if (reservation.reservationRooms.length) {
        await tx.reservationRoom.updateMany({ where: { reservationId: id, status: 'ACTIVE' }, data: { status: 'NO_SHOW' } });
        for (const reservationRoom of reservation.reservationRooms) {
          if (!reservationRoom.roomId) continue;
          const otherActive = await tx.reservationRoom.findFirst({
            where: {
              roomId: reservationRoom.roomId,
              status: 'ACTIVE',
              reservationId: { not: id },
              checkIn: { lt: reservation.checkOut },
              checkOut: { gt: reservation.checkIn },
            },
          });
          if (!otherActive) await tx.room.update({ where: { id: reservationRoom.roomId }, data: { status: 'AVAILABLE' } });
        }
      }
      await tx.auditLog.create({ data: { organizationId: reservation.property.organizationId, propertyId: reservation.propertyId, userId: session.user.id, userEmail: session.user.email, userRole: (session.user as any).role || 'STAFF', action: 'RESERVATION_NO_SHOW_ASSESSED', resource: 'Reservation', resourceId: id, previousValue: { status: reservation.status, lateArrivalExpected: reservation.lateArrivalExpected }, newValue: { status: 'NO_SHOW', chargeAmount: assessment.noShowCharge, refundableAmount: assessment.refundableAmount, reason: overrideReason || null }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: req.headers.get('x-request-id') || crypto.randomUUID() } });
      return updated;
    });
    return successResponse({ reservation: result, assessment, refundRequired: assessment.refundableAmount > 0 });
  } catch (error: any) {
    console.error('[Reservation No-Show POST]', error);
    return errorResponse('INTERNAL_ERROR', error.message || 'Unable to assess no-show', 500);
  }
}
