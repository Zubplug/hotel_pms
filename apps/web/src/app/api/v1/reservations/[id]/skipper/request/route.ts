import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requireOrganizationContext } from '@/lib/organization-access';
import { errorResponse, successResponse } from '@/lib/api-response';
import { NotificationEngine } from '@/lib/notification-engine';
import { upsertCheckoutHousekeepingTask } from '@/lib/housekeeping-task';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { lockOrchestrator } from '@/lib/locks/orchestrator';
import { recordReservationCheckoutAudit } from '@/lib/audit/reservation-checkout-audit';

const MIN_REASON_LENGTH = 10;

/** Releases the room operationally, then queues the financial City Ledger decision. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const { id: reservationId } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const emergency = body.emergency === true;
    if (reason.length < MIN_REASON_LENGTH) {
      return errorResponse('BAD_REQUEST', `A clear reason of at least ${MIN_REASON_LENGTH} characters is required.`, 400);
    }

    const context = await requireOrganizationContext(session.user.id);
    const actorRole = String((session.user as any).role || '').toUpperCase();
    if (!emergency && ['RECEPTIONIST', 'FRONT_DESK', 'FRONT_DESK_CASHIER'].includes(actorRole)) {
      return errorResponse('DESKTOP_REQUIRED', 'Normal Front Desk checkout and City Ledger requests must be started from the LodgeCore Desktop terminal. Use Online Emergency Checkout only when the terminal is unavailable.', 409);
    }
    const result = await prisma.$transaction(async (tx: any) => {
      const reservation = await tx.reservation.findUnique({
        where: { id: reservationId },
        select: {
          id: true, propertyId: true, status: true, corporateAccountId: true, confirmationNumber: true,
          primaryGuestId: true, checkIn: true, checkOut: true,
          primaryGuest: { select: { firstName: true, lastName: true, phone: true } },
          reservationRooms: { where: { status: 'ACTIVE' }, include: { room: true } },
        },
      });
      if (!reservation) throw new Error('NOT_FOUND');
      if (!context.propertyIds.includes(reservation.propertyId)) throw new Error('FORBIDDEN');
      if (reservation.status !== 'CHECKED_IN') throw new Error('INVALID_STATE');
      if (reservation.corporateAccountId) throw new Error('CORPORATE_CHECKOUT');

      const folios = await tx.folio.findMany({
        where: { reservationId, propertyId: reservation.propertyId, status: 'OPEN' },
        select: { id: true, balance: true, currency: true, totalCharges: true, totalPayments: true },
      });
      // `balance` is a cached projection and can lag the ledger counters after
      // an offline payment, sync, or Night Audit posting. Use the canonical
      // signed position so the UI and approval request validate the same debt.
      const amount = folios.reduce((sum: number, folio: any) => {
        const charges = Number(folio.totalCharges);
        const payments = Number(folio.totalPayments);
        const hasCounters = Number.isFinite(charges) && Number.isFinite(payments);
        return sum + (hasCounters ? charges - payments : Number(folio.balance || 0));
      }, 0);
      if (amount <= 0.01) throw new Error('NO_OUTSTANDING_BALANCE');
      const currency = folios[0]?.currency || 'NGN';
      const checkoutDate = reservation.checkOut?.toISOString().slice(0, 10) || new Date().toISOString().slice(0, 10);
      const idempotencyKey = `SKIPPER_CHECKOUT_REQUEST:${reservationId}:${checkoutDate}`;
      const existing = await tx.approvalRequest.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;

      const property = await tx.property.findUnique({ where: { id: reservation.propertyId }, select: { organizationId: true, businessDate: true, timezone: true } });
      const approval = await tx.approvalRequest.create({
        data: {
          propertyId: reservation.propertyId,
          type: 'SKIPPER_CHECKOUT',
          status: 'PENDING',
          requestedBy: session.user.id,
          amount,
          currency,
          reason,
          idempotencyKey,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          details: {
            stage: 'ANY_APPROVED',
            source: emergency ? 'ONLINE_FRONTDESK_EMERGENCY' : 'DESKTOP_FRONTDESK',
            reservationId,
            confirmationNumber: reservation.confirmationNumber,
            guestName: reservation.primaryGuest ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim() : 'Unknown guest',
            guestPhone: reservation.primaryGuest?.phone || null,
            roomNumbers: reservation.reservationRooms.map((item: any) => item.room?.number).filter(Boolean),
            folioIds: folios.map((folio: any) => folio.id),
            requestedBalance: amount,
            requestedCurrency: currency,
            requestedAtBusinessDate: new Date().toISOString().slice(0, 10),
          },
          snapshot: { reservationId, status: reservation.status, folios, amount, currency, reason },
        },
      });
      const businessDate = property?.businessDate || getPropertyBusinessDate(property?.timezone);
      if (emergency) {
        await tx.frontdeskEmergencyOperation.upsert({
          where: { idempotencyKey: `EMERGENCY_CHECKOUT:${reservationId}` },
          create: {
            propertyId: reservation.propertyId,
            reservationId,
            operationType: 'CHECK_OUT',
            status: 'PENDING_NIGHT_AUDIT_REVIEW',
            idempotencyKey: `EMERGENCY_CHECKOUT:${reservationId}`,
            reason,
            requestedByUserId: session.user.id,
            businessDate,
            cardEncodingRequired: false,
            cardEncodingStatus: 'AWAITING_NIGHT_AUDIT_APPROVAL',
            cloudCompletedAt: new Date(),
            metadata: {
              source: 'ONLINE_FRONTDESK_EMERGENCY',
              financialWorkflow: 'CITY_LEDGER_APPROVAL',
              approvalId: approval.id,
              reservationId,
              outstandingBalance: amount,
              currency,
              originalCheckOut: reservation.checkOut?.toISOString() || null,
              originalReservationStatus: reservation.status,
            },
          },
          update: {
            status: 'PENDING_NIGHT_AUDIT_REVIEW',
            cardEncodingStatus: 'AWAITING_NIGHT_AUDIT_APPROVAL',
            cloudCompletedAt: new Date(),
            metadata: {
              source: 'ONLINE_FRONTDESK_EMERGENCY',
              financialWorkflow: 'CITY_LEDGER_APPROVAL',
              approvalId: approval.id,
              reservationId,
              outstandingBalance: amount,
              currency,
              originalCheckOut: reservation.checkOut?.toISOString() || null,
              originalReservationStatus: reservation.status,
            },
          },
        });
      }
      // Operational checkout is deliberately separate from financial settlement:
      // the guest leaves and the room becomes available, while the unpaid folio
      // remains OPEN until an authorized reviewer approves City Ledger transfer.
      await tx.reservation.update({ where: { id: reservationId }, data: { status: 'CHECKED_OUT', checkOut: businessDate } });
      await tx.reservationRoom.updateMany({ where: { reservationId }, data: { checkOut: businessDate } });
      if (property?.organizationId) {
        await recordReservationCheckoutAudit(tx, {
          organizationId: property.organizationId,
          propertyId: reservation.propertyId,
          reservationId,
          operationId: idempotencyKey,
          operatorId: session.user.id,
          operatorEmail: session.user.email,
          operatorRole: actorRole,
          businessDate,
          occurredAt: new Date(),
          source: emergency ? 'ONLINE_FRONTDESK_EMERGENCY' : 'ONLINE_FRONTDESK_SKIPPER_REQUEST',
          previousStatus: reservation.status,
          previousCheckOut: reservation.checkOut,
          checkOut: businessDate,
          metadata: { amount, currency, approvalId: approval.id, reason, operationalCheckout: true },
          ipAddress: req.headers.get('x-forwarded-for') || null,
          userAgent: req.headers.get('user-agent') || null,
        });
      }
      for (const roomAssignment of reservation.reservationRooms) {
        if (!roomAssignment.room) continue;
        await tx.room.update({ where: { id: roomAssignment.room.id }, data: { status: 'DIRTY', housekeepingStatus: 'CLEANING' } });
        await upsertCheckoutHousekeepingTask(tx, {
          reservationId, propertyId: reservation.propertyId, roomId: roomAssignment.room.id,
          priority: 'NORMAL', businessDate, notes: 'Operational walkout checkout; City Ledger approval pending.',
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: property?.organizationId || '', propertyId: reservation.propertyId,
          userId: session.user.id, userRole: (session.user as any).role || 'STAFF',
          action: 'SKIPPER_CHECKOUT_REQUESTED', resource: 'ApprovalRequest', resourceId: approval.id,
          newValue: { reservationId, amount, currency, stage: 'ANY_APPROVED', reason, operationalCheckout: true, emergency },
          ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '',
          requestId: req.headers.get('x-request-id') || idempotencyKey,
        },
      });
      return { approval, organizationId: property?.organizationId };
    });

    if ('approval' in result && result.organizationId) {
      try { await lockOrchestrator.revokeReservationCredentials(reservationId, result.approval.propertyId); } catch (error) { console.error('[Skipper approval] credential revocation dispatch failed', error); }
      await NotificationEngine.emit({
        type: 'APPROVAL_REQUESTED', organizationId: result.organizationId,
        propertyId: result.approval.propertyId, entityType: 'approval', entityId: result.approval.id,
        idempotencyKey: `approval_${result.approval.id}`, metadata: { type: 'SKIPPER_CHECKOUT', amount: Number(result.approval.amount || 0) },
      });
      return successResponse(result.approval, 201);
    }
    return successResponse(result, 200);
  } catch (error: any) {
    if (error.message === 'NOT_FOUND') return errorResponse('NOT_FOUND', 'Reservation not found', 404);
    if (error.message === 'FORBIDDEN') return errorResponse('FORBIDDEN', 'No access to this property', 403);
    if (error.message === 'INVALID_STATE') return errorResponse('INVALID_STATE', 'Only checked-in guests can request a skipper checkout.', 409);
    if (error.message === 'NO_OUTSTANDING_BALANCE') return errorResponse('NO_BALANCE', 'The folio has no outstanding balance.', 409);
    if (error.message === 'CORPORATE_CHECKOUT') return errorResponse('CORPORATE_CHECKOUT', 'Corporate reservations must use the corporate City Ledger checkout flow.', 409);
    console.error('[Skipper approval request]', error);
    return errorResponse('INTERNAL_ERROR', 'Unable to create skipper approval request', 500);
  }
}
