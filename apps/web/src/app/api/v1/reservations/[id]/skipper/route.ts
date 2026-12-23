import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { hasPermission } from '@/lib/rbac';
import { assertPropertyAccess } from '@/lib/property-access';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { lockOrchestrator } from '@/lib/locks/orchestrator';
import crypto from 'crypto';
import { NotificationEngine } from '@/lib/notification-engine';
import { requireOrganizationContext } from "@/lib/organization-access";
import { upsertCheckoutHousekeepingTask } from '@/lib/housekeeping-task';
import { CityLedgerAccountingService } from '@/lib/services/city-ledger-accounting-service';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { recordReservationCheckoutAudit } from '@/lib/audit/reservation-checkout-audit';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const { reason, approvalId } = body;

    if (!reason || typeof reason !== 'string' || reason.trim() === '') {
      return errorResponse('INVALID_REQUEST', 'A reason is required to transfer a balance to the City Ledger', 400);
    }

    const reservation = await prisma.reservation.findUnique({
      where: { id },
      select: { 
        id: true, 
        status: true, 
        propertyId: true, 
        checkOut: true,
        primaryGuestId: true,
        confirmationNumber: true,
        primaryGuest: { select: { firstName: true, lastName: true, phone: true } },
        reservationRooms: { include: { room: true } } 
      },
    });

    if (!reservation) return errorResponse('NOT_FOUND', 'Reservation not found', 404);
    if (!['CHECKED_IN', 'CHECKED_OUT'].includes(reservation.status)) {
      return errorResponse('INVALID_STATE', `Cannot process skipper settlement for status ${reservation.status}`, 409);
    }

    await assertPropertyAccess(session.user.id, reservation.propertyId);
    if (await isNightAuditTransactionLocked(reservation.propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Check-out is temporarily paused while Night Audit is posting.', 409);
    }
    if (!approvalId || typeof approvalId !== 'string') {
      return errorResponse('APPROVAL_REQUIRED', 'A City Ledger approval is required before skipper checkout.', 409);
    }
    const userRole = String((session.user as any).role || 'STAFF').toUpperCase();
    const isNightAuditor = userRole === 'NIGHT_AUDITOR' || userRole === 'GENERAL_CASHIER' || userRole === 'MANAGER' || userRole === 'ADMIN' || userRole === 'SUPER_ADMIN';
    const canPostCityLedger = await hasPermission(session.user.id, 'LEDGER', 'CREATE', reservation.propertyId);
    const canExecuteApprovedSkipper = canPostCityLedger || isNightAuditor || ['ACCOUNTANT', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'CASHIER', 'FRONT_DESK_CASHIER', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'DIRECTOR', 'CEO'].includes(userRole);
    if (!canExecuteApprovedSkipper) return errorResponse('FORBIDDEN', 'Only an authorized finance or management user can execute an approved City Ledger transfer.', 403);

    const txResult = await prisma.$transaction(async (tx: any) => {
      const approval = await tx.approvalRequest.findUnique({ where: { id: approvalId } });
      if (!approval || approval.type !== 'SKIPPER_CHECKOUT' || approval.propertyId !== reservation.propertyId || approval.status !== 'APPROVED') throw new Error('APPROVAL_NOT_VALID');
      const approvalDetails = (approval.details || {}) as Record<string, any>;
      if (approvalDetails.reservationId !== id) throw new Error('APPROVAL_RESERVATION_MISMATCH');
      if (approval.expiresAt && approval.expiresAt < new Date()) throw new Error('APPROVAL_EXPIRED');
      if (approval.executionStatus === 'APPLIED') throw new Error('ALREADY_EXECUTED');
      const lockedReservation = await tx.$queryRaw<any[]>`SELECT id, status FROM "Reservation" WHERE id = ${id}::uuid FOR UPDATE`;
      if (!lockedReservation[0] || !['CHECKED_IN', 'CHECKED_OUT'].includes(lockedReservation[0].status)) throw new Error('RESERVATION_STATE_CHANGED');
      const operationalCheckoutAlreadyCompleted = lockedReservation[0].status === 'CHECKED_OUT';
      await tx.approvalRequest.update({ where: { id: approval.id }, data: { executionStatus: 'APPLYING' } });
      const property = await tx.property.findUnique({ where: { id: reservation.propertyId }, select: { organizationId: true, businessDate: true, timezone: true, supportedCurrencies: true } });
      if (!property) throw new Error('PROPERTY_NOT_FOUND');
      const businessDate = property.businessDate || getPropertyBusinessDate(property.timezone);
      // 1. Lock Folios
      const folios = await tx.$queryRaw<any[]>`
        SELECT id, balance, version, "totalCharges", "totalPayments", currency 
        FROM "Folio" 
        WHERE "reservationId" = ${id}::uuid AND status = 'OPEN'
        FOR UPDATE
      `;

      let totalBalance = 0;
      for (const folio of folios) {
        const charges = Number(folio.totalCharges);
        const payments = Number(folio.totalPayments);
        const hasCounters = Number.isFinite(charges) && Number.isFinite(payments);
        totalBalance += hasCounters ? charges - payments : Number(folio.balance || 0);
      }

      if (totalBalance <= 0) {
        throw new Error('INVALID_BALANCE');
      }
      const approvedAmount = Number(approval.amount || 0);
      if (approvedAmount > 0 && Math.abs(totalBalance - approvedAmount) > 0.01) {
        // The folio changed after approval. Adjust the approved amount to the
        // current balance automatically and record the adjustment.
        await tx.approvalRequest.update({
          where: { id: approval.id },
          data: {
            amount: totalBalance,
            details: {
              ...approvalDetails,
              requestedBalance: totalBalance,
              amountAdjustedAt: new Date().toISOString(),
              previousApprovedAmount: approvedAmount,
            },
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId: property?.organizationId || '',
            propertyId: reservation.propertyId,
            userId: session.user.id,
            userRole: (session.user as any).role || 'STAFF',
            action: 'SKIPPER_CHECKOUT_AMOUNT_ADJUSTED',
            resource: 'ApprovalRequest',
            resourceId: approval.id,
            previousValue: { amount: approvedAmount },
            newValue: { amount: totalBalance },
            ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
            userAgent: req.headers.get('user-agent') || 'Unknown',
            requestId: req.headers.get('x-request-id') || crypto.randomUUID(),
          },
        });
      }

      // 2. Find or Create City Ledger Account for Skippers
      let skipperAccount = await tx.cityLedgerAccount.findFirst({
        where: { propertyId: reservation.propertyId, type: 'SKIPPER', status: 'ACTIVE' }
      });

      if (!skipperAccount) throw new Error('NO_SKIPPER_ACCOUNT');
      const folioCurrencies = new Set(folios.map((folio: any) => String(folio.currency || 'NGN').toUpperCase()));
      if (folioCurrencies.size !== 1 || !folioCurrencies.has(String(skipperAccount.currency).toUpperCase())) throw new Error('SKIPPER_CURRENCY_MISMATCH');

      // 3. Create City Ledger Invoice and Entry
      const issueDate = businessDate;
      const dueDate = new Date(issueDate);
      dueDate.setUTCDate(dueDate.getUTCDate() + 30);
      
      const invoiceNumber = `AR-${reservation.confirmationNumber || 'SKIP'}-${String(id).slice(0, 8).toUpperCase()}`;
      const guestName = reservation.primaryGuest ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim() : 'Unknown';
      const guestPhone = reservation.primaryGuest?.phone || '';
      
      const invoice = await tx.cityLedgerInvoice.create({
        data: {
          propertyId: reservation.propertyId,
          accountId: skipperAccount.id,
          invoiceNumber,
          issueDate,
          dueDate,
          description: `Walk-out/Skipper checkout for reservation ${reservation.confirmationNumber || 'Unknown'} (Guest: ${guestName}${guestPhone ? ` - ${guestPhone}` : ''})`,
          amount: totalBalance,
          outstandingAmount: totalBalance,
          currency: skipperAccount.currency,
          createdBy: session.user.id,
        }
      });

      const clEntry = await tx.cityLedgerEntry.create({
        data: {
          accountId: skipperAccount.id,
          propertyId: reservation.propertyId,
          guestId: reservation.primaryGuestId,
          reservationId: id,
          amount: totalBalance,
          currency: skipperAccount.currency,
          type: 'TRANSFER_IN',
          status: 'OPEN',
          reason: reason,
          reference: invoiceNumber,
          invoiceId: invoice.id,
          createdBy: session.user.id,
        }
      });

      // Update City Ledger Account Balance
      await tx.cityLedgerAccount.update({
        where: { id: skipperAccount.id },
        data: { balance: { increment: totalBalance } }
      });

      // 4. Zero Out the Folios and Close Them
      for (const folio of folios) {
        const folioBalance = Number(folio.balance);
        if (folioBalance > 0) {
          // Post the offsetting payment
          await tx.folioItem.create({
            data: {
              folioId: folio.id,
              businessDate,
              type: 'PAYMENT',
              source: 'CITY_LEDGER',
              description: `City Ledger Transfer - Skipper (Ref: ${clEntry.id})`,
              quantity: 1,
              unitAmount: -folioBalance,
              amount: -folioBalance,
              currency: folio.currency || skipperAccount.currency,
              baseAmount: -folioBalance,
              postedBy: session.user.id,
            }
          });

          await tx.folio.update({
            where: { id: folio.id, version: folio.version },
            data: {
              balance: 0,
              totalPayments: { increment: folioBalance },
              status: 'CLOSED',
              closedAt: new Date(),
              closedBy: session.user.id,
              version: { increment: 1 }
            }
          });
        } else {
          await tx.folio.update({
            where: { id: folio.id, version: folio.version },
            data: {
              status: 'CLOSED',
              closedAt: new Date(),
              closedBy: session.user.id,
              version: { increment: 1 }
            }
          });
        }
      }

      await CityLedgerAccountingService.processCityLedgerRouting(
        tx,
        reservation.propertyId,
        property.organizationId,
        session.user.id,
        totalBalance,
        folios[0]?.id || id,
        invoiceNumber,
        `skipper_route_${id}`,
        businessDate,
      );

      // 5. Checkout Reservation
      if (!operationalCheckoutAlreadyCompleted) {
        await tx.reservation.update({ where: { id }, data: { status: 'CHECKED_OUT' } });
        await recordReservationCheckoutAudit(tx, {
          organizationId: property.organizationId,
          propertyId: reservation.propertyId,
          reservationId: id,
          operationId: `SKIPPER_CHECKOUT_EXECUTED:${approval.id}`,
          operatorId: session.user.id,
          operatorEmail: session.user.email,
          operatorRole: userRole,
          businessDate,
          occurredAt: new Date(),
          source: 'SKIPPER_CHECKOUT_APPROVED',
          previousStatus: reservation.status,
          previousCheckOut: reservation.checkOut,
          checkOut: businessDate,
          metadata: { approvalId: approval.id, transferredAmount: totalBalance, reason },
        });
      }

      // 6. Housekeeping Tasks
      const housekeepingDate = businessDate;
      
      let tasksCreated = 0;
      for (const rr of operationalCheckoutAlreadyCompleted ? [] : reservation.reservationRooms) {
        if (rr.room) {
          const nextReservation = await tx.reservationRoom.findFirst({
            where: {
              roomId: rr.room.id,
              checkIn: {
                gte: housekeepingDate,
                lt: new Date(housekeepingDate.getTime() + 86400000)
              },
              reservation: { status: 'CONFIRMED' }
            },
            include: { reservation: { include: { priorities: true } } }
          });
          
          let priority = 'NORMAL';
          if (nextReservation) {
            priority = 'HIGH';
            if (nextReservation.reservation.priorities?.some((p: any) => p.type === 'VIP' || p.type === 'MANAGEMENT')) {
              priority = 'CRITICAL';
            }
          }

          await tx.room.update({
            where: { id: rr.room.id },
            data: { status: 'DIRTY', housekeepingStatus: 'CLEANING' },
          });

          const { task: hskTask } = await upsertCheckoutHousekeepingTask(tx, {
            reservationId: id,
            propertyId: reservation.propertyId,
            roomId: rr.room.id,
            priority,
            businessDate: housekeepingDate,
            notes: priority === 'HIGH' ? 'Back-to-back arrival expected today.' : null,
          });
          if (hskTask.createdAt >= housekeepingDate) { tasksCreated++; }
        }
      }

      // 7. Audit Logging
      const auditProperty = await tx.property.findUnique({ where: { id: reservation.propertyId } });
      if (auditProperty) {
        await tx.auditLog.create({
          data: {
            organizationId: auditProperty.organizationId,
            propertyId: auditProperty.id,
            userId: session.user.id,
            userEmail: session.user.email,
            userRole: (session.user as any).role || 'STAFF',
            action: 'SKIPPER_CHECKOUT',
            resource: 'Reservation',
            resourceId: id,
            newValue: { 
              status: 'CHECKED_OUT', 
              foliosClosed: folios.length, 
              housekeepingTasksQueued: tasksCreated,
              cityLedgerEntryId: clEntry.id,
              transferredAmount: totalBalance,
              reason
            },
            ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
            userAgent: req.headers.get('user-agent') || 'Unknown',
            requestId: req.headers.get('x-request-id') || crypto.randomUUID(),
          }
        });
      }
      await tx.approvalRequest.update({ where: { id: approval.id }, data: { executionStatus: 'APPLIED', details: { ...approvalDetails, stage: 'EXECUTED', executedBy: session.user.id, executedAt: new Date().toISOString(), transferredAmount: totalBalance } } });
      return property;
    });

    if (txResult) {
      await NotificationEngine.emit({
        type: 'CHECK_OUT',
        organizationId: txResult.organizationId,
        propertyId: reservation.propertyId,
        entityType: 'reservation',
        entityId: id,
        idempotencyKey: `checkout_${id}_${Date.now()}`
      });
    }

    let revokedCount = 0;
    try {
      revokedCount = await lockOrchestrator.revokeReservationCredentials(id, reservation.propertyId);
    } catch (hwErr) {
      console.error('[Skipper-Check-Out] Revocation dispatch failed (non-blocking):', hwErr);
    }

    return successResponse({
      message: 'Skipper transferred to City Ledger and check-out complete.',
      revokedCredentials: revokedCount,
    });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Skipper POST]', err);

    if (message === 'INVALID_BALANCE') {
      return errorResponse('INVALID_BALANCE', 'A skipper check-out requires a positive outstanding balance.', 400);
    }
    if (message === 'APPROVAL_NOT_VALID' || message === 'APPROVAL_RESERVATION_MISMATCH') return errorResponse('APPROVAL_REQUIRED', 'The approved City Ledger request is not valid for this reservation.', 409);
    if (message === 'APPROVAL_EXPIRED') return errorResponse('APPROVAL_EXPIRED', 'The City Ledger approval has expired and must be requested again.', 409);
    if (message === 'APPROVAL_AMOUNT_CHANGED') return errorResponse('APPROVAL_AMOUNT_CHANGED', 'The outstanding folio balance changed after approval. Review and approve the current balance before posting to City Ledger.', 409);
    if (message === 'ALREADY_EXECUTED') return successResponse({ message: 'Skipper checkout was already executed.' });
    if (message === 'RESERVATION_STATE_CHANGED') return errorResponse('INVALID_STATE', 'The reservation changed before City Ledger execution. Refresh and review the approval.', 409);
    if (message === 'NO_SKIPPER_ACCOUNT') return errorResponse('ACCOUNTING_NOT_READY', 'Configure an active Skipper City Ledger account before executing this approval.', 409);
    if (message === 'SKIPPER_CURRENCY_MISMATCH') return errorResponse('ACCOUNTING_NOT_READY', 'The Skipper City Ledger account currency does not match the folio.', 409);

    return errorResponse('INTERNAL_ERROR', message, 500);
  }
}
