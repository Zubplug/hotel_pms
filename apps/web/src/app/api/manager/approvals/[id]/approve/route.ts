import { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { assertCorporateCreditAvailable, attachReservationToCorporateFolio, materializeCorporateAccountForApplication } from '@hotel-pms/db';
import crypto from 'crypto';
import { successResponse, errorResponse } from '@/lib/api-response';
import { resolveUser } from '@/lib/resolve-user';
import { PaystackProvider } from '@/lib/payment-providers/paystack';
import { FlutterwaveProvider } from '@/lib/payment-providers/flutterwave';
import { decryptPaymentCredential } from '@/lib/payment-providers/credentials';
import { applyRefundToFolio } from '@/lib/refunds/settle-refund';
import { CityLedgerAccountingService } from '@/lib/services/city-ledger-accounting-service';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
import { InventoryService } from '@/lib/inventory/InventoryService';
import { applyAvailableFolioCredit } from '@/lib/finance/apply-folio-credit';
import { requireStockUnitConversion } from '@/lib/inventory/UnitConversionService';
import { sendBookingRefundCompletedEmail } from '@/lib/email/booking-refund-email';
import { assertModifierStockIsNotBaseRecipeIngredient } from '@/lib/pos/modifier-validation';
import { lockOrchestrator } from '@/lib/locks/orchestrator';
import type { Prisma } from '@hotel-pms/db';

type LockedFolioRow = {
  id: string;
  propertyId: string;
  reservationId: string | null;
  guestId: string | null;
  status: string;
  currency: string;
  balance: unknown;
  totalCharges: unknown;
  totalPayments: unknown;
  version: number;
};

const REFUND_STAGE_ROLES = {
  GENERAL_CASHIER_REVIEW: ['GENERAL_CASHIER', 'CASHIER', 'FRONT_DESK_CASHIER'],
  ACCOUNTANT_REVIEW: ['ACCOUNTANT', 'FINANCE_MANAGER'],
  MANAGEMENT_REVIEW: ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ADMIN', 'SUPER_ADMIN'],
  MANAGER_REVIEW: ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ADMIN', 'SUPER_ADMIN'],
} as const;

function refundStage(details: { stage?: string } | null | undefined, currentApprovalStep: number) {
  return details?.stage || (currentApprovalStep <= 1 ? 'GENERAL_CASHIER_REVIEW' : currentApprovalStep === 2 ? 'ACCOUNTANT_REVIEW' : 'MANAGEMENT_REVIEW');
}

async function resolveRefundStageOwner(tx: any, propertyId: string, organizationId: string, requestedById: string, roles: readonly string[]) {
  const role = await tx.role.findFirst({ where: { organizationId, name: { in: [...roles] } } });
  const candidate = role
    ? await tx.userRole.findFirst({
        where: { roleId: role.id, userId: { not: requestedById }, OR: [{ propertyId }, { propertyId: null }] },
        select: { userId: true },
      })
    : null;
  return { role, candidate };
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await resolveUser(req);
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    if (!['NIGHT_AUDITOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'DIRECTOR', 'CEO', 'GENERAL_CASHIER', 'CASHIER', 'FRONT_DESK_CASHIER', 'FRONT_DESK_MANAGER', 'MANAGER', 'FINANCE_MANAGER', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN'].includes(user.role) && !user.isSuperAdmin) {
      return errorResponse('FORBIDDEN', 'Manager access required', 403);
    }
    const body = await req.json().catch(() => ({}));
    const selectedMethod = String(body.refundMethod || '').toUpperCase();

    const allowedPropertyIds = user.allowedProperties;
    
    // Begin an atomic transaction to ensure idempotency and safety
    const result = await prisma.$transaction(async (tx: any) => {
      // 1. Fetch the request
      const approval = await tx.approvalRequest.findUnique({
        where: { id: (await params).id },
      });

      if (!approval) {
        throw new Error('NOT_FOUND');
      }

      // 2. Validate Authorization / Property Scope
      if (!allowedPropertyIds.includes(approval.propertyId)) {
        throw new Error('FORBIDDEN');
      }

      if (approval.type === 'FRONTDESK_SESSION_OPEN_RECOVERY') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        const recoveryRoles = ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN'];
        if (!user.isSuperAdmin && !recoveryRoles.includes(String(user.role).toUpperCase())) throw new Error('FRONTDESK_RECOVERY_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        const decision = String(body.decision || 'CLOUD_DATE').toUpperCase();
        if (!['CLOUD_DATE', 'ORIGINAL_DATE'].includes(decision)) throw new Error('FRONTDESK_RECOVERY_DECISION_INVALID');
        const property = await tx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true, businessDate: true } });
        const sessionDate = String(details.requestedBusinessDate || '').slice(0, 10);
        const cloudDate = property?.businessDate ? property.businessDate.toISOString().slice(0, 10) : null;
        // Keeping the original date is only safe while that date is still the
        // property's open business date. Posting into a closed date is never
        // allowed through this recovery path.
        if (decision === 'ORIGINAL_DATE' && (!sessionDate || sessionDate !== cloudDate)) {
          throw new Error('FRONTDESK_RECOVERY_ORIGINAL_DATE_CLOSED');
        }
        const now = new Date();
        const updated = await tx.approvalRequest.update({
          where: { id: approval.id, status: 'PENDING' },
          data: {
            status: 'APPROVED',
            executionStatus: 'NOT_APPLIED',
            reviewedBy: user.id,
            reviewedAt: now,
            details: {
              ...details,
              stage: 'APPROVED',
              decision,
              approvedBy: user.id,
              approvedAt: now.toISOString(),
              approvalNote: String(body.comment || body.notes || '').trim() || null,
              cloudBusinessDateAtApproval: cloudDate,
            },
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId: property?.organizationId || '',
            propertyId: approval.propertyId,
            userId: user.id,
            userRole: user.role,
            action: 'FRONTDESK_SESSION_RECOVERY_APPROVED',
            resource: 'ApprovalRequest',
            resourceId: approval.id,
            previousValue: { status: 'PENDING' },
            newValue: { status: 'APPROVED', decision, sessionId: details.sessionId, requestedBusinessDate: sessionDate, cloudBusinessDateAtApproval: cloudDate },
            ipAddress: req.headers.get('x-forwarded-for') || '',
            userAgent: req.headers.get('user-agent') || '',
            requestId: crypto.randomUUID(),
          },
        });
        return updated;
      }

      if (approval.type === 'RESERVATION_REINSTATEMENT') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        const roles = ['NIGHT_AUDITOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ACCOUNTANT', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'ADMIN', 'SUPER_ADMIN'];
        if (!user.isSuperAdmin && !roles.includes(String(user.role).toUpperCase())) throw new Error('REINSTATEMENT_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;

        if (details.recoveryMode === 'CHECKED_OUT_EXTENSION') {
          const reservation = await tx.reservation.findFirst({
            where: { id: details.reservationId, propertyId: approval.propertyId },
            include: { property: true, reservationRooms: { where: { status: { in: ['ACTIVE', 'NO_SHOW'] } } } },
          });
          if (!reservation || reservation.status !== 'CHECKED_OUT') throw new Error('REINSTATEMENT_NOT_ELIGIBLE');

          const requestedCheckOut = String(details.newCheckOut || '').slice(0, 10);
          const newCheckOut = new Date(`${requestedCheckOut}T00:00:00.000Z`);
          const originalCheckIn = new Date(`${reservation.checkIn.toISOString().slice(0, 10)}T00:00:00.000Z`);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedCheckOut) || Number.isNaN(newCheckOut.getTime()) || newCheckOut <= originalCheckIn) {
            throw new Error('REINSTATEMENT_DATE_INVALID');
          }

          for (const room of reservation.reservationRooms) {
            if (!room.roomId) continue;
            const occupied = await tx.reservationRoom.findFirst({
              where: {
                roomId: room.roomId,
                reservationId: { not: reservation.id },
                status: 'ACTIVE',
                checkIn: { lt: newCheckOut },
                checkOut: { gt: originalCheckIn },
              },
            });
            if (occupied) throw new Error('REINSTATEMENT_ROOM_UNAVAILABLE');
          }

          const now = new Date();
          const closedRoomFolios = await tx.folio.findMany({
            where: { reservationId: reservation.id, propertyId: approval.propertyId, type: 'ROOM', status: 'CLOSED' },
            select: { id: true },
          });
          if (closedRoomFolios.length > 0) {
            await tx.folio.updateMany({
              where: { id: { in: closedRoomFolios.map((folio: { id: string }) => folio.id) }, status: 'CLOSED' },
              data: { status: 'OPEN', closedAt: null, closedBy: null, version: { increment: 1 } },
            });
          }
          const reopenedCorporateFolioIds: string[] = [];
          if (reservation.corporateAccountId) {
            const requestedCorporateFolioId = typeof details.corporateFolioId === 'string'
              ? details.corporateFolioId
              : null;
            const corporateFolio = requestedCorporateFolioId
              ? await tx.folio.findFirst({
                  where: {
                    id: requestedCorporateFolioId,
                    propertyId: approval.propertyId,
                    corporateAccountId: reservation.corporateAccountId,
                    type: 'CITY_LEDGER',
                    status: { not: 'VOID' },
                  },
                  select: { id: true, status: true },
                })
              : await tx.folio.findFirst({
                  where: {
                    propertyId: approval.propertyId,
                    corporateAccountId: reservation.corporateAccountId,
                    type: 'CITY_LEDGER',
                    status: 'CLOSED',
                  },
                  orderBy: { updatedAt: 'desc' },
                  select: { id: true, status: true },
                });

            if (corporateFolio?.status === 'CLOSED') {
              await tx.folio.update({
                where: { id: corporateFolio.id, status: 'CLOSED' },
                data: { status: 'OPEN', closedAt: null, closedBy: null, version: { increment: 1 } },
              });
              reopenedCorporateFolioIds.push(corporateFolio.id);
            }
          }
          const updatedReservation = await tx.reservation.update({
            where: { id: reservation.id, status: 'CHECKED_OUT' },
            data: {
              status: 'CHECKED_IN',
              checkIn: originalCheckIn,
              checkOut: newCheckOut,
              reinstatedAt: now,
              reinstatedBy: user.id,
              reinstatementReason: approval.reason,
            },
          });
          await tx.reservationRoom.updateMany({
            where: { reservationId: reservation.id, status: { in: ['ACTIVE', 'NO_SHOW'] } },
            data: { status: 'ACTIVE', checkIn: originalCheckIn, checkOut: newCheckOut },
          });
          for (const room of reservation.reservationRooms) {
            if (room.roomId) await tx.room.update({ where: { id: room.roomId }, data: { status: 'OCCUPIED' } });
          }

          const updated = await tx.approvalRequest.update({
            where: { id: approval.id, status: 'PENDING' },
            data: {
              status: 'APPROVED',
              executionStatus: 'APPLIED',
              reviewedBy: user.id,
              reviewedAt: now,
              details: { ...details, stage: 'APPLIED', approvedBy: user.id, approvedAt: now.toISOString(), appliedAt: now.toISOString() },
            },
          });
          await tx.auditLog.create({
            data: {
              organizationId: reservation.property.organizationId,
              propertyId: approval.propertyId,
              userId: user.id,
              userRole: user.role,
              action: 'CHECKED_OUT_EXTENSION_APPROVED',
              resource: 'Reservation',
              resourceId: reservation.id,
              previousValue: { status: 'CHECKED_OUT', checkIn: reservation.checkIn, checkOut: reservation.checkOut },
              newValue: {
                status: 'CHECKED_IN',
                checkIn: originalCheckIn,
                checkOut: newCheckOut,
                approvalId: approval.id,
                sourceEventId: details.sourceEventId || null,
                reopenedRoomFolioIds: closedRoomFolios.map((folio: { id: string }) => folio.id),
                reopenedCorporateFolioIds,
                corporateAccountId: reservation.corporateAccountId || null,
              },
              ipAddress: req.headers.get('x-forwarded-for') || '',
              userAgent: req.headers.get('user-agent') || '',
              requestId: crypto.randomUUID(),
            },
          });
          return { status: 'APPROVED_AND_APPLIED', approval: updated, reservation: updatedReservation };
        }

        const reservation = await tx.reservation.findFirst({ where: { id: details.reservationId, propertyId: approval.propertyId }, include: { property: true, reservationRooms: { where: { status: 'NO_SHOW' } } } });
        if (!reservation || reservation.status !== 'NO_SHOW') throw new Error('REINSTATEMENT_NOT_ELIGIBLE');
        const requestedCheckIn = String(details.newCheckIn || '').slice(0, 10);
        const newCheckIn = new Date(`${requestedCheckIn}T00:00:00.000Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedCheckIn) || Number.isNaN(newCheckIn.getTime())) throw new Error('REINSTATEMENT_DATE_INVALID');
        const businessDate = new Date(`${(reservation.property.businessDate || new Date()).toISOString().slice(0, 10)}T00:00:00.000Z`);
        if (newCheckIn < businessDate) throw new Error('REINSTATEMENT_DATE_INVALID');
        const nights = Math.max(1, Math.ceil((reservation.checkOut.getTime() - reservation.checkIn.getTime()) / 86400000));
        const newCheckOut = new Date(newCheckIn.getTime() + nights * 86400000);
        for (const room of reservation.reservationRooms) {
          if (!room.roomId) continue;
          const occupied = await tx.reservationRoom.findFirst({ where: { roomId: room.roomId, reservationId: { not: reservation.id }, status: 'ACTIVE', checkIn: { lt: newCheckOut }, checkOut: { gt: newCheckIn } } });
          if (occupied) throw new Error('REINSTATEMENT_ROOM_UNAVAILABLE');
        }
        const now = new Date();
        const updatedReservation = await tx.reservation.update({ where: { id: reservation.id, status: 'NO_SHOW' }, data: { status: 'CONFIRMED', checkIn: newCheckIn, checkOut: newCheckOut, reinstatedAt: now, reinstatedBy: user.id, reinstatementReason: approval.reason } });
        await tx.reservationRoom.updateMany({ where: { reservationId: reservation.id, status: 'NO_SHOW' }, data: { status: 'ACTIVE', checkIn: newCheckIn, checkOut: newCheckOut } });
        if (requestedCheckIn === businessDate.toISOString().slice(0, 10)) for (const room of reservation.reservationRooms) if (room.roomId) await tx.room.update({ where: { id: room.roomId }, data: { status: 'RESERVED' } });
        const updated = await tx.approvalRequest.update({ where: { id: approval.id, status: 'PENDING' }, data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: now, details: { ...details, stage: 'APPLIED', approvedBy: user.id, approvedAt: now.toISOString(), appliedAt: now.toISOString() } } });
        await tx.auditLog.create({ data: { organizationId: reservation.property.organizationId, propertyId: approval.propertyId, userId: user.id, userRole: user.role, action: 'RESERVATION_REINSTATEMENT_APPROVED', resource: 'Reservation', resourceId: reservation.id, previousValue: { status: 'NO_SHOW', checkIn: reservation.checkIn, checkOut: reservation.checkOut }, newValue: { status: 'CONFIRMED', checkIn: newCheckIn, checkOut: newCheckOut, approvalId: approval.id }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'APPROVED_AND_APPLIED', approval: updated, reservation: updatedReservation };
      }

      if (approval.type === 'SKIPPER_CHECKOUT') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        const approvalRoles = ['NIGHT_AUDITOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ACCOUNTANT', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'CASHIER', 'FRONT_DESK_CASHIER', 'ADMIN', 'SUPER_ADMIN'];
        if (!user.isSuperAdmin && !approvalRoles.includes(String(user.role).toUpperCase())) throw new Error('SKIPPER_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        const now = new Date();
        const reservationId = String(details.reservationId || '');
        // Recompute the folio balance at approval time so the approved amount
        // matches the current folio position, not a stale request value.
        const approvalFolios = reservationId ? await tx.folio.findMany({
          where: { reservationId, propertyId: approval.propertyId, status: 'OPEN' },
          select: { id: true, balance: true, totalCharges: true, totalPayments: true, currency: true },
        }) : [];
        const currentApprovalAmount = approvalFolios.length
          ? approvalFolios.reduce((sum: number, folio: any) => {
              const charges = Number(folio.totalCharges);
              const payments = Number(folio.totalPayments);
              const hasCounters = Number.isFinite(charges) && Number.isFinite(payments);
              return sum + (hasCounters ? charges - payments : Number(folio.balance || 0));
            }, 0)
          : Number(approval.amount || 0);
        if (!Number.isFinite(currentApprovalAmount) || currentApprovalAmount <= 0.01) throw new Error('NO_OUTSTANDING_BALANCE');
        const approvalCurrency = approvalFolios[0]?.currency || approval.currency;
        // Offline requests can arrive after their original request window has
        // elapsed. The reviewer is the control point: once they approve the
        // current request, issue a fresh, bounded execution window. This
        // prevents an approved request from being unusable immediately while
        // retaining an expiry deadline for the actual financial posting.
        const executionExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const updated = await tx.approvalRequest.update({
          where: { id: approval.id, status: 'PENDING' },
          data: { status: 'APPROVED', executionStatus: 'NOT_APPLIED', amount: currentApprovalAmount, currency: approvalCurrency, reviewedBy: user.id, reviewedAt: now, expiresAt: executionExpiresAt, details: { ...details, stage: 'APPROVED', approvedBy: user.id, approvedAt: now.toISOString(), executionExpiresAt: executionExpiresAt.toISOString(), approvalNote: String(body.comment || body.notes || '').trim() || null, requestedBalance: currentApprovalAmount, requestedCurrency: approvalCurrency, folioIds: approvalFolios.map((folio: any) => folio.id) }, },
        });
        const property = await tx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true } });
        await tx.auditLog.create({ data: { organizationId: property?.organizationId || '', propertyId: approval.propertyId, userId: user.id, userRole: user.role, action: 'SKIPPER_CHECKOUT_APPROVED', resource: 'ApprovalRequest', resourceId: approval.id, previousValue: { status: 'PENDING' }, newValue: { status: 'APPROVED', approvalId: approval.id, approvedBy: user.id }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'APPROVED_AUTHORIZATION_REQUIRED', approval: updated, executionRequired: true };
      }

      if (approval.type === 'GUEST_CREDIT_APPLICATION') {
        const applicationRoles = ['NIGHT_AUDITOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ACCOUNTANT', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'CASHIER', 'ADMIN', 'SUPER_ADMIN'];
        if (!user.isSuperAdmin && !applicationRoles.includes(String(user.role).toUpperCase())) throw new Error('GUEST_CREDIT_APPLICATION_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        const creditEntryId = String(details.creditEntryId || '');
        const targetFolioId = String(details.targetFolioId || '');
        const amount = Number(approval.amount || details.requestedAmount || 0);
        if (!creditEntryId || !targetFolioId || !Number.isFinite(amount) || amount <= 0) throw new Error('INVALID_CREDIT_APPLICATION');
        const now = new Date();
        const applied = await (async (applicationTx: any) => {
          const entry = await applicationTx.cityLedgerEntry.findUnique({ where: { id: creditEntryId }, include: { allocations: { select: { amount: true } } } });
          const folio = await applicationTx.folio.findUnique({ where: { id: targetFolioId }, include: { reservation: { select: { propertyId: true } } } });
          if (!entry || entry.propertyId !== approval.propertyId || entry.type !== 'REFUND_OWED' || entry.status === 'SETTLED') throw new Error('GUEST_CREDIT_NOT_AVAILABLE');
          if (!folio || folio.propertyId !== approval.propertyId || folio.status !== 'OPEN' || !folio.reservationId) throw new Error('FOLIO_NOT_AVAILABLE');
          if (String(entry.currency || 'NGN').toUpperCase() !== String(folio.currency || 'NGN').toUpperCase()) throw new Error('CURRENCY_MISMATCH');
          const available = Number(entry.amount) - entry.allocations.reduce((sum: number, allocation: any) => sum + Number(allocation.amount), 0);
          if (amount > available + 0.01) throw new Error('INSUFFICIENT_CREDIT');
          const operationId = `GUEST_CREDIT_APPLICATION:${approval.id}`;
          const existing = await applicationTx.folioItem.findFirst({ where: { folioId: folio.id, operationId }, select: { amount: true } });
          if (existing) return { appliedAmount: Math.abs(Number(existing.amount)), folioBalance: Number(folio.balance) };
          const property = await applicationTx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true, businessDate: true, timezone: true } });
          const businessDate = property?.businessDate || new Date();
          const allocation = await applicationTx.cityLedgerAllocation.create({ data: { paymentId: entry.id, folioId: folio.id, amount, currency: folio.currency || 'NGN', createdBy: user.id } });
          const remaining = available - amount;
          await applicationTx.cityLedgerAccount.update({ where: { id: entry.accountId }, data: { balance: { decrement: amount } } });
          if (remaining <= 0.01) await applicationTx.cityLedgerEntry.update({ where: { id: entry.id }, data: { status: 'SETTLED' } });
          await applicationTx.folioItem.create({ data: { folioId: folio.id, businessDate, type: 'PAYMENT', source: 'CITY_LEDGER', description: 'Applied approved guest credit', quantity: 1, unitAmount: -amount, amount: -amount, currency: folio.currency || 'NGN', baseAmount: -amount, postedBy: user.id, operationId, reservationId: folio.reservationId, guestId: folio.guestId } });
          await applicationTx.folio.update({ where: { id: folio.id }, data: { balance: { decrement: amount }, totalPayments: { increment: amount }, version: { increment: 1 } } });
          const guestLedgerAccount = await GLMappingService.getGuestLedgerAccount(approval.propertyId);
          const refundsPayableAccount = await GLMappingService.getGuestRefundsPayableAccount(approval.propertyId);
          await GeneralLedgerService.postJournal({ userId: user.id, propertyIds: [approval.propertyId], organizationId: property?.organizationId || '', role: 'SYSTEM', permissions: [], outletIds: [] }, { propertyId: approval.propertyId, entryDate: businessDate, reference: operationId, description: 'Apply approved guest credit to folio', sourceModule: 'AR', lines: [{ accountId: refundsPayableAccount, debit: amount, credit: 0, description: 'Release guest refund payable', sourceType: 'GUEST_CREDIT_APPLICATION', sourceId: entry.id }, { accountId: guestLedgerAccount, debit: 0, credit: amount, description: 'Apply guest credit to folio', sourceType: 'GUEST_CREDIT_APPLICATION', sourceId: folio.id }] }, applicationTx);
          await applicationTx.financialAuditLog.create({ data: { operationId, approvalId: approval.id, propertyId: approval.propertyId, reservationId: folio.reservationId, folioId: folio.id, guestId: folio.guestId, amount, currency: folio.currency || 'NGN', operatorId: approval.requestedBy, approverId: user.id, approvedAt: now, businessDate, operationType: 'GUEST_CREDIT_APPLICATION_APPLIED', reason: approval.reason, approvalStatus: 'APPROVED', idempotencyKey: `audit:${operationId}`, metadata: { creditEntryId: entry.id, allocationId: allocation.id, source: 'APPROVAL_CENTER' } } });
          return { appliedAmount: amount, folioBalance: Number(folio.balance) - amount };
        })(tx);
        const updated = await tx.approvalRequest.update({ where: { id: approval.id, status: 'PENDING' }, data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: now, details: { ...details, stage: 'APPLIED', approvedBy: user.id, appliedAt: now.toISOString(), appliedAmount: applied.appliedAmount } } });
        return { status: 'APPROVED_AND_APPLIED', approval: updated, amount: applied.appliedAmount };
      }

      if (approval.type === 'GUEST_FOLIO_TRANSFER') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        const transferRoles = ['NIGHT_AUDITOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ACCOUNTANT', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'CASHIER', 'ADMIN', 'SUPER_ADMIN'];
        if (!user.isSuperAdmin && !transferRoles.includes(String(user.role).toUpperCase())) throw new Error('GUEST_FOLIO_TRANSFER_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        const sourceFolioId = String(details.sourceFolioId || '');
        const targetFolioId = String(details.targetFolioId || '');
        const amount = Number(approval.amount || details.requestedAmount || 0);
        if (!sourceFolioId || !targetFolioId || !Number.isFinite(amount) || amount <= 0) throw new Error('INVALID_TRANSFER');
        const now = new Date();
        const applied = await (async (transferTx: Prisma.TransactionClient) => {
          const locked: LockedFolioRow[] = await transferTx.$queryRaw<LockedFolioRow[]>`
            SELECT id, "propertyId", "reservationId", "guestId", status, currency, balance, "totalCharges", "totalPayments", version
            FROM "Folio"
            WHERE id IN (${sourceFolioId}::uuid, ${targetFolioId}::uuid)
            FOR UPDATE
          `;
          const sourceFolio = locked.find((item) => item.id === sourceFolioId);
          const targetFolio = locked.find((item) => item.id === targetFolioId);
          if (!sourceFolio || !targetFolio) throw new Error('FOLIO_NOT_FOUND');
          if (sourceFolio.propertyId !== approval.propertyId || targetFolio.propertyId !== approval.propertyId) throw new Error('PROPERTY_MISMATCH');
          if (sourceFolio.status !== 'OPEN' || targetFolio.status !== 'OPEN') throw new Error('FOLIO_NOT_OPEN');
          if (!sourceFolio.reservationId || !targetFolio.reservationId || sourceFolio.reservationId === targetFolio.reservationId) throw new Error('INVALID_TARGET');
          if (String(sourceFolio.currency).toUpperCase() !== String(targetFolio.currency).toUpperCase()) throw new Error('CURRENCY_MISMATCH');
          const availableCredit = Math.max(0, -Number(sourceFolio.balance));
          if (availableCredit <= 0.01 || amount > availableCredit + 0.01) throw new Error('INSUFFICIENT_CREDIT');

          const businessDate = details.businessDate ? new Date(`${String(details.businessDate).slice(0, 10)}T00:00:00.000Z`) : new Date();
          const sourceOperation = `GUEST_FOLIO_TRANSFER:${approval.id}:SOURCE`;
          const targetOperation = `GUEST_FOLIO_TRANSFER:${approval.id}:TARGET`;
          const alreadyApplied = await transferTx.folioItem.findFirst({ where: { operationId: sourceOperation }, select: { id: true } });
          if (alreadyApplied) return { sourceBalance: Number(sourceFolio.balance), targetBalance: Number(targetFolio.balance), amount };

          await transferTx.folioItem.create({ data: {
            folioId: sourceFolioId, businessDate, type: 'CHARGE', source: 'CITY_LEDGER',
            description: `Credit transferred to folio ${targetFolioId.slice(0, 8).toUpperCase()}`,
            quantity: 1, unitAmount: amount, amount, currency: sourceFolio.currency,
            baseAmount: amount, postedBy: user.id, operationId: sourceOperation,
            reservationId: sourceFolio.reservationId, guestId: sourceFolio.guestId,
          } });
          await transferTx.folioItem.create({ data: {
            folioId: targetFolioId, businessDate, type: 'PAYMENT', source: 'CITY_LEDGER',
            description: `Credit received from folio ${sourceFolioId.slice(0, 8).toUpperCase()}`,
            quantity: 1, unitAmount: -amount, amount: -amount, currency: targetFolio.currency,
            baseAmount: -amount, postedBy: user.id, operationId: targetOperation,
            reservationId: targetFolio.reservationId, guestId: targetFolio.guestId,
          } });
          await transferTx.folio.update({ where: { id: sourceFolioId, version: sourceFolio.version }, data: { balance: { increment: amount }, totalCharges: { increment: amount }, version: { increment: 1 } } });
          await transferTx.folio.update({ where: { id: targetFolioId, version: targetFolio.version }, data: { balance: { decrement: amount }, totalPayments: { increment: amount }, version: { increment: 1 } } });

          const property = await transferTx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true } });
          const guestLedgerAccount = await GLMappingService.getGuestLedgerAccount(approval.propertyId);
          await GeneralLedgerService.postJournal({ userId: user.id, propertyIds: [approval.propertyId], organizationId: property?.organizationId || '', role: 'SYSTEM', permissions: [], outletIds: [] }, {
            propertyId: approval.propertyId,
            entryDate: businessDate,
            reference: `GUEST-FOLIO-TRANSFER-${approval.id}`,
            description: 'Internal guest folio credit transfer',
            sourceModule: 'AR',
            lines: [
              { accountId: guestLedgerAccount, debit: amount, credit: 0, description: 'Reduce source folio credit', sourceType: 'GUEST_FOLIO_TRANSFER', sourceId: sourceFolioId },
              { accountId: guestLedgerAccount, debit: 0, credit: amount, description: 'Apply credit to target folio', sourceType: 'GUEST_FOLIO_TRANSFER', sourceId: targetFolioId },
            ],
          }, transferTx);
          await transferTx.financialAuditLog.create({ data: {
            operationId: `GUEST_FOLIO_TRANSFER:${approval.id}`,
            approvalId: approval.id, propertyId: approval.propertyId,
            reservationId: sourceFolio.reservationId, folioId: sourceFolioId,
            guestId: sourceFolio.guestId, amount, currency: sourceFolio.currency,
            operatorId: user.id, operatorRole: user.role, businessDate,
            operationType: 'GUEST_FOLIO_TRANSFER_APPLIED', reason: approval.reason,
            balanceBefore: Number(sourceFolio.balance), balanceAfter: Number(sourceFolio.balance) + amount,
            approvalStatus: 'APPROVED', approverId: user.id, approvedAt: now,
            idempotencyKey: `audit:GUEST_FOLIO_TRANSFER:${approval.id}`,
            metadata: { sourceFolioId, targetFolioId, targetReservationId: targetFolio.reservationId, accountingReference: `GUEST-FOLIO-TRANSFER-${approval.id}` },
          } });
          return { sourceBalance: Number(sourceFolio.balance) + amount, targetBalance: Number(targetFolio.balance) - amount, amount };
        })(tx);
        const updated = await tx.approvalRequest.update({ where: { id: approval.id, status: 'PENDING' }, data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: now, details: { ...details, stage: 'APPLIED', approvedBy: user.id, approvedAt: now.toISOString(), appliedAt: now.toISOString(), appliedAmount: applied.amount, sourceBalanceAfter: applied.sourceBalance, targetBalanceAfter: applied.targetBalance } } });
        const property = await tx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true } });
        await tx.auditLog.create({ data: { organizationId: property?.organizationId || '', propertyId: approval.propertyId, userId: user.id, userRole: user.role, action: 'GUEST_FOLIO_TRANSFER_APPROVED', resource: 'ApprovalRequest', resourceId: approval.id, newValue: { status: 'APPROVED', executionStatus: 'APPLIED', sourceFolioId, targetFolioId, amount, approvalId: approval.id }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'APPROVED_AND_APPLIED', approval: updated, amount: applied.amount };
      }

      if (approval.type === 'ACCOUNT_DELETION') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        const managementRoles = ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ADMIN', 'SUPER_ADMIN'];
        if (!user.isSuperAdmin && !managementRoles.includes(String(user.role).toUpperCase())) throw new Error('MANAGER_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        const now = new Date();
        const updated = await tx.approvalRequest.update({
          where: { id: approval.id },
          data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: now, details: { ...details, stage: 'MANAGER_APPROVED', deletionStatus: 'AWAITING_DATA_REVIEW', managerApprovedBy: user.id, managerApprovedAt: now.toISOString(), managerNote: String(body.comment || body.notes || '').trim() || null } },
        });
        await tx.auditLog.create({ data: { organizationId: (await tx.property.findUnique({ where: { id: approval.propertyId } }))?.organizationId || '', propertyId: approval.propertyId, userId: user.id, action: 'ACCOUNT_DELETION_APPROVED_FOR_REVIEW', resource: 'ApprovalRequest', resourceId: approval.id, newValue: { deletionStatus: 'AWAITING_DATA_REVIEW', dataDeleted: false }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'APPROVED_FOR_REVIEW', dataDeleted: false, approval: updated };
      }

      if (approval.type === 'FRONTDESK_EMERGENCY_CHECKOUT') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        const details = (approval.details || {}) as Record<string, any>;
        const role = String(user.role).toUpperCase();
        const isManagement = ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ADMIN', 'SUPER_ADMIN'].includes(role) || user.isSuperAdmin;
        const isFinance = ['ACCOUNTANT', 'FINANCE_MANAGER'].includes(role) || user.isSuperAdmin;
        const isReopenAuthorization = details.stage === 'REOPEN_AUTHORIZATION';
        if (isReopenAuthorization ? !isFinance : !isManagement) throw new Error(isReopenAuthorization ? 'ACCOUNTANT_APPROVAL_REQUIRED' : 'MANAGER_APPROVAL_REQUIRED');
        const comment = String(body.comment || body.notes || '').trim();
        if (isReopenAuthorization && comment.length < 10) throw new Error('REOPEN_REASON_REQUIRED');
        const operation = await tx.frontdeskEmergencyOperation.findFirst({ where: { id: details.operationId, propertyId: approval.propertyId, operationType: 'CHECK_OUT', status: isReopenAuthorization ? 'REOPEN_REQUESTED' : 'REJECTED_MANUAL_REVIEW' } });
        if (!operation) throw new Error('NOT_FOUND');
        const now = new Date();
        if (isReopenAuthorization) {
          const metadata = (operation.metadata || {}) as Record<string, any>;
          const originalCheckOut = metadata.originalCheckOut ? new Date(`${metadata.originalCheckOut}T00:00:00.000Z`) : new Date(operation.businessDate.getTime() + 86400000);
          const reservation = await tx.reservation.findFirst({ where: { id: operation.reservationId, propertyId: approval.propertyId, status: 'CHECKED_OUT' }, include: { reservationRooms: { where: { status: 'ACTIVE' }, select: { roomId: true } } } });
          if (!reservation) throw new Error('RESERVATION_NOT_REOPENABLE');
          await tx.reservation.update({ where: { id: reservation.id }, data: { status: 'CHECKED_IN', checkOut: originalCheckOut } });
          await tx.reservationRoom.updateMany({ where: { reservationId: reservation.id, status: 'ACTIVE' }, data: { checkOut: originalCheckOut } });
          for (const assignment of reservation.reservationRooms) {
            if (!assignment.roomId) continue;
            await tx.room.update({ where: { id: assignment.roomId }, data: { status: 'OCCUPIED' } });
            await tx.housekeepingTask.updateMany({ where: { roomId: assignment.roomId, type: 'CHECKOUT', status: { not: 'CANCELLED' }, createdAt: { gte: operation.createdAt } }, data: { status: 'CANCELLED', notes: 'Cancelled because the emergency checkout was authorised for reopen.' } });
          }
          await tx.folio.updateMany({ where: { reservationId: reservation.id, status: 'CLOSED' }, data: { status: 'OPEN', closedAt: null, closedBy: null, version: { increment: 1 } } });
          const updatedOperation = await tx.frontdeskEmergencyOperation.update({ where: { id: operation.id }, data: { status: 'REOPENED_FOR_CORRECTION', failureReason: null, processedAt: now, metadata: { ...metadata, finalDecision: 'AUTHORIZE_REOPEN', reopenedBy: user.id, reopenedAt: now.toISOString(), reopenReason: comment, financialState: 'POSTED_IMMUTABLE' } } });
          const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: now, details: { ...details, stage: 'REOPENED_FOR_CORRECTION', accountantDecision: 'AUTHORIZE_REOPEN', accountantApprovedBy: user.id, accountantApprovedAt: now.toISOString(), accountantNote: comment, financialState: 'POSTED_IMMUTABLE' } } });
          const property = await tx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true } });
          await tx.auditLog.create({ data: { organizationId: property?.organizationId || '', propertyId: approval.propertyId, userId: user.id, action: 'FRONTDESK_EMERGENCY_CHECKOUT_REOPENED_BY_FINANCE', resource: 'FrontdeskEmergencyOperation', resourceId: operation.id, previousValue: { status: operation.status }, newValue: { status: updatedOperation.status, approvalId: approval.id, reservationStatus: 'CHECKED_IN', financialState: 'POSTED_IMMUTABLE', reason: comment }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
          return { status: 'REOPENED_FOR_CORRECTION', approval: updated, emergencyOperationId: updatedOperation.id, financialCorrectionRequired: true };
        }
        const updatedOperation = await tx.frontdeskEmergencyOperation.update({ where: { id: operation.id }, data: { status: 'APPROVED_HARDWARE_PENDING', cardEncodingStatus: 'PENDING_REVOCATION', processedAt: now, metadata: { ...(operation.metadata as any), managerDecision: 'CONFIRM_CHECKOUT', managerApprovedBy: user.id, managerApprovedAt: now.toISOString() } } });
        const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: now, details: { ...details, stage: 'MANAGEMENT_APPROVED', managerDecision: 'CONFIRM_CHECKOUT', managerApprovedBy: user.id, managerApprovedAt: now.toISOString(), financialState: 'POSTED_IMMUTABLE' } } });
        const property = await tx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true } });
        await tx.auditLog.create({ data: { organizationId: property?.organizationId || '', propertyId: approval.propertyId, userId: user.id, action: 'FRONTDESK_EMERGENCY_CHECKOUT_CONFIRMED', resource: 'FrontdeskEmergencyOperation', resourceId: operation.id, previousValue: { status: operation.status }, newValue: { status: updatedOperation.status, approvalId: approval.id, financialState: 'POSTED_IMMUTABLE' }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'EXECUTED', approval: updated, emergencyOperationId: updatedOperation.id, releasePhysicalRevocation: true };
      }

      if (approval.type === 'CORPORATE_CONTRACT') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        const details = (approval.details || {}) as Record<string, any>;
        const isManagement = ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ADMIN', 'SUPER_ADMIN'].includes(String(user.role)) || user.isSuperAdmin;
        if (details.stage !== 'MANAGEMENT_REVIEW' || (!isManagement && !user.isSuperAdmin)) throw new Error('CORPORATE_MANAGEMENT_REQUIRED');
        const contract = await tx.corporateContract.findFirst({ where: { id: details.contractId, defaultPropertyId: approval.propertyId, isPropertyDefault: true, status: { in: ['SUBMITTED', 'ACTIVE'] } }, include: { versions: { where: { id: details.versionId, status: 'SUBMITTED' }, include: { rules: true } } } });
        if (!contract || contract.versions.length !== 1) throw new Error('NOT_FOUND');
        const now = new Date();
        const version = contract.versions[0];
        const proposedTerms = (details as any).proposedTerms || {};
        await tx.corporateContract.update({ where: { id: contract.id }, data: { status: 'ACTIVE', ...(details as any).editExisting ? { name: proposedTerms.name, defaultCurrency: proposedTerms.defaultCurrency, depositMinimumPercent: proposedTerms.depositMinimumPercent, negotiationEnabled: proposedTerms.negotiationEnabled, negotiationMinRooms: proposedTerms.negotiationMinRooms, negotiationMinNights: proposedTerms.negotiationMinNights, effectiveFrom: proposedTerms.effectiveFrom ? new Date(`${proposedTerms.effectiveFrom}T00:00:00.000Z`) : undefined, effectiveTo: proposedTerms.effectiveTo ? new Date(`${proposedTerms.effectiveTo}T00:00:00.000Z`) : null } : {} } });
        if ((details as any).editExisting) await tx.corporateContractVersion.updateMany({ where: { contractId: contract.id, status: 'ACTIVE' }, data: { status: 'EXPIRED' } });
        await tx.corporateContractVersion.update({ where: { id: version.id }, data: { status: 'ACTIVE', approvedBy: user.id, approvedAt: now } });
        const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: now, details: { ...details, stage: 'FINAL_APPROVED', managerApprovedBy: user.id, managerApprovedAt: now.toISOString(), managerNote: String(body.comment || body.notes || '').trim() || null } } });
        await tx.auditLog.create({ data: { organizationId: contract.organizationId, propertyId: approval.propertyId, userId: user.id, action: 'CORPORATE_CONTRACT_APPROVED', resource: 'CorporateContract', resourceId: contract.id, newValue: { approvalId: approval.id, contractStatus: 'ACTIVE', versionId: version.id }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'APPROVED', approval: updated, contractId: contract.id, versionId: version.id };
      }

      if (approval.type === 'POS_PRICE_CHANGE') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        if (!['GENERAL_MANAGER', 'HOTEL_MANAGER', 'ADMIN', 'CEO', 'SUPER_ADMIN'].includes(user.role) && !user.isSuperAdmin) throw new Error('MANAGER_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        if (!details.accountantApprovedBy) throw new Error('ACCOUNTANT_APPROVAL_REQUIRED');
        if (details.stage !== 'MANAGER_REVIEW') throw new Error('MANAGER_REVIEW_REQUIRED');
        const newPrice = Number(details.newPrice);
        const productIds = Array.isArray(details.productIds) && details.productIds.length ? details.productIds : [details.productId];
        if (!productIds.length || !Number.isFinite(newPrice) || newPrice < 0) throw new Error('INVALID_PRICE_REQUEST');
        const products = await tx.posProduct.findMany({ where: { id: { in: productIds }, propertyId: approval.propertyId } });
        if (products.length !== productIds.length) throw new Error('NOT_FOUND');
        await tx.posProduct.updateMany({ where: { id: { in: productIds }, propertyId: approval.propertyId }, data: { price: newPrice, updatedBy: user.id } });
        const product = products[0];
        const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date(), details: { ...details, stage: 'LIVE', managerApprovedBy: user.id, managerApprovedAt: new Date().toISOString() } } });
        await tx.auditLog.create({ data: { organizationId: (await tx.property.findUnique({ where: { id: approval.propertyId } }))?.organizationId || '', propertyId: approval.propertyId, userId: user.id, action: 'POS_PRICE_PUBLISHED', resource: 'PosProduct', resourceId: product.id, newValue: { oldPrice: details.oldPrice, newPrice }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'EXECUTED', approval: updated, productIds, price: newPrice };
      }

      if (approval.type === 'POS_MENU_CREATE') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        if (!['GENERAL_MANAGER', 'MANAGER', 'HOTEL_MANAGER', 'ADMIN', 'CEO', 'SUPER_ADMIN'].includes(user.role) && !user.isSuperAdmin) throw new Error('MANAGER_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        if (!details.accountantApprovedBy) throw new Error('ACCOUNTANT_APPROVAL_REQUIRED');
        if (details.stage !== 'MANAGER_REVIEW') throw new Error('MANAGER_REVIEW_REQUIRED');
        const categoryIds = Array.isArray(details.categoryIds) && details.categoryIds.length ? details.categoryIds : [details.categoryId];
        const categories = await tx.productCategory.findMany({ where: { id: { in: categoryIds }, isActive: true, outlet: { propertyId: approval.propertyId, isActive: true } } });
        if (!categories.length || categories.length !== categoryIds.length || !details.name || !Number.isFinite(Number(details.price))) throw new Error('INVALID_MENU_REQUEST');
        const products = [];
        for (const category of categories) {
          const taxTreatment = ['STANDARD', 'ZERO_RATED', 'EXEMPT'].includes(String(details.taxTreatment || '').toUpperCase()) ? String(details.taxTreatment).toUpperCase() : 'STANDARD';
          products.push(await tx.posProduct.create({ data: { propertyId: approval.propertyId, categoryId: category.id, name: details.name, price: Number(details.price), staffPricePercent: Math.min(100, Math.max(0, Number(details.staffPricePercent ?? 100))), taxRate: Number(details.taxRate || 0), taxTreatment, image: details.image || null, inventoryMode: details.inventoryMode === 'STOCK' ? 'STOCK' : 'NON_STOCK', productionStation: details.productionStation || null, createdBy: user.id } }));
        }
        if (details.stockItemId) {
          const stock = await tx.stockItem.findUnique({ where: { id: details.stockItemId } });
          if (!stock) throw new Error('STOCK_ITEM_NOT_FOUND');
          
          const recipe = await tx.recipe.create({
            data: { propertyId: approval.propertyId, posProductId: products[0].id, targetMargin: 70, isActive: true }
          });
          const version = await tx.recipeVersion.create({
            data: { recipeId: recipe.id, versionName: 'v1.0 (Auto-linked)', isActive: true }
          });
          await tx.recipeIngredient.create({
            data: { recipeVersionId: version.id, stockItemId: stock.id, quantity: 1, unitOfMeasure: stock.baseUnit }
          });
        }
        const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date(), details: { ...details, stage: 'LIVE', managerApprovedBy: user.id, managerApprovedAt: new Date().toISOString(), productIds: products.map((product) => product.id), productId: products[0].id } } });
        return { status: 'EXECUTED', approval: updated, productIds: products.map((product) => product.id) };
      }

      if (approval.type === 'POS_MODIFIER_CREATE' || approval.type === 'POS_MODIFIER_UPDATE') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        if (!['GENERAL_MANAGER', 'MANAGER', 'HOTEL_MANAGER', 'ADMIN', 'CEO', 'SUPER_ADMIN'].includes(user.role) && !user.isSuperAdmin) throw new Error('MANAGER_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as Record<string, any>;
        if (!details.accountantApprovedBy) throw new Error('ACCOUNTANT_APPROVAL_REQUIRED');
        const product = await tx.posProduct.findFirst({ where: { id: details.productId, propertyId: approval.propertyId, isActive: true } });
        if (!product || !details.name || !Number.isFinite(Number(details.price))) throw new Error('INVALID_MODIFIER_REQUEST');
        const groupName = details.groupName ? String(details.groupName).trim() : null;
        const groupMaxSelect = details.groupMaxSelect == null ? null : Number(details.groupMaxSelect);
        if (details.groupRequired === true && !groupName) throw new Error('REQUIRED_MODIFIER_GROUP_MISSING');
        if (groupMaxSelect !== null && (!Number.isInteger(groupMaxSelect) || groupMaxSelect < 1)) throw new Error('INVALID_MODIFIER_GROUP_LIMIT');
        if (details.stockItemId) {
          const stock = await tx.stockItem.findFirst({ where: { id: details.stockItemId, propertyId: approval.propertyId, isActive: true }, select: { id: true, baseUnit: true } });
          if (!stock) throw new Error('STOCK_ITEM_NOT_FOUND');
          await requireStockUnitConversion(tx, stock.id, details.unitOfMeasure || stock.baseUnit);
          await assertModifierStockIsNotBaseRecipeIngredient(tx, product.id, stock.id);
        }
        const modifier = details.modifierId
          ? await tx.posProductModifier.update({ where: { id: details.modifierId }, data: { name: details.name, price: Number(details.price), stockItemId: details.stockItemId || null, quantity: Number(details.quantity || 1), unitOfMeasure: details.unitOfMeasure || null, groupName, groupRequired: details.groupRequired === true, groupMaxSelect } })
          : await tx.posProductModifier.create({ data: { productId: product.id, name: details.name, price: Number(details.price), isActive: true, stockItemId: details.stockItemId || null, quantity: Number(details.quantity || 1), unitOfMeasure: details.unitOfMeasure || null, groupName, groupRequired: details.groupRequired === true, groupMaxSelect } });
        // Modifier changes are delivered through the parent product projection
        // during desktop incremental sync. Touch the product so offline tills
        // receive newly approved/edited modifiers without a full resync.
        await tx.posProduct.update({ where: { id: product.id }, data: { updatedAt: new Date() } });
        const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date(), details: { ...details, stage: 'LIVE', managerApprovedBy: user.id, managerApprovedAt: new Date().toISOString(), modifierId: modifier.id } } });
        return { status: 'EXECUTED', approval: updated, modifierId: modifier.id };
      }

      if (approval.type === 'REFUND') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
          const details = (approval.details || {}) as { refundRequestId?: string; approverId?: string; approverRoleId?: string; posRefund?: boolean; orderId?: string; amount?: number; method?: string; stage?: string; stepOrder?: number; accountantApprovedBy?: string };
        const refundRequestForStage = details.refundRequestId
          ? await tx.refundRequest.findUnique({ where: { id: details.refundRequestId }, select: { currentApprovalStep: true } })
          : null;
        const currentStage = refundStage(details, refundRequestForStage?.currentApprovalStep || Number(details.stepOrder || 1));
        if (!details.posRefund && !user.isSuperAdmin && !REFUND_STAGE_ROLES[currentStage as keyof typeof REFUND_STAGE_ROLES]?.includes(String(user.role).toUpperCase() as never)) {
          throw new Error('REFUND_STAGE_ROLE_REQUIRED');
        }
        if (details.stage && details.approverId && details.approverId !== user.id && currentStage !== 'MANAGEMENT_REVIEW' && currentStage !== 'MANAGER_REVIEW') {
          throw new Error('ASSIGNED_APPROVER_REQUIRED');
        }
        if (!details.posRefund && details.stage && details.approverRoleId && !await tx.userRole.findFirst({ where: { userId: user.id, roleId: details.approverRoleId, OR: [{ propertyId: approval.propertyId }, { propertyId: null }] } }) && !REFUND_STAGE_ROLES[currentStage as keyof typeof REFUND_STAGE_ROLES]?.includes(String(user.role).toUpperCase() as never)) {
          throw new Error('ASSIGNED_ROLE_REQUIRED');
        }
        if (details.posRefund) {
          const order = await tx.posOrder.findUnique({ where: { id: details.orderId || '' }, include: { payments: true } });
          if (!order) throw new Error('NOT_FOUND');
          const amount = Number(details.amount || 0);
          const paid = order.payments.filter((payment: any) => Number(payment.amount) > 0).reduce((total: number, payment: any) => total + Number(payment.amount), 0);
          const refunded = order.payments.filter((payment: any) => Number(payment.amount) < 0).reduce((total: number, payment: any) => total + Math.abs(Number(payment.amount)), 0);
          if (!Number.isFinite(amount) || amount <= 0 || refunded + amount > paid) throw new Error('REFUND_LIMIT_EXCEEDED');
          await tx.posPayment.create({
            data: {
              orderId: order.id,
              method: (details.method || 'CASH') as any,
              status: 'CONFIRMED',
              amount: -amount,
              currency: 'NGN',
              operationId: `refund-approval:${approval.id}`,
              businessDate: new Date(),
              paidAt: new Date()
            }
          });
          await InventoryService.restoreSaleForRefund(tx, order.id, amount, user.id, `pos-refund:${approval.id}`);
          const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date() } });
          return { status: 'COMPLETED', approval: updated };
        }
        const refundRequest = await tx.refundRequest.findUnique({
          where: { id: details.refundRequestId || '' },
          include: { payment: true, folio: true, reservation: true }
        });
        if (!refundRequest || refundRequest.status !== 'PENDING_APPROVAL') throw new Error('CONFLICT');
        if (refundRequest.requestedById === user.id) throw new Error('SELF_APPROVAL');

        // Reservation refunds always pass through the three controlled roles.
        // A cashier and accountant approval only advances the request; gateway
        // processing is reserved for the final management approval.
        if (currentStage === 'GENERAL_CASHIER_REVIEW' || currentStage === 'ACCOUNTANT_REVIEW') {
          const nextStage = currentStage === 'GENERAL_CASHIER_REVIEW' ? 'ACCOUNTANT_REVIEW' : 'MANAGEMENT_REVIEW';
          const nextStep = currentStage === 'GENERAL_CASHIER_REVIEW' ? 2 : 3;
          const property = await tx.property.findUnique({ where: { id: refundRequest.propertyId }, select: { organizationId: true } });
          const nextOwner = await resolveRefundStageOwner(tx, refundRequest.propertyId, property?.organizationId || '', refundRequest.requestedById, REFUND_STAGE_ROLES[nextStage]);
          const nextDetails = {
            ...details,
            stage: nextStage,
            stepOrder: nextStep,
            approverRoleId: nextOwner.role?.id || null,
            approverId: nextOwner.candidate?.userId || null,
          };
          await tx.refundRequest.update({ where: { id: refundRequest.id }, data: { currentApprovalStep: nextStep, currentApproverId: nextOwner.candidate?.userId || null, approvalRoleId: nextOwner.role?.id || null } });
          await tx.refundApproval.create({ data: { refundRequestId: refundRequest.id, approverId: user.id, decision: 'APPROVED', stepOrder: currentStage === 'GENERAL_CASHIER_REVIEW' ? 1 : 2 } });
          await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date(), details: nextDetails } });
          await tx.approvalRequest.create({ data: { propertyId: refundRequest.propertyId, type: 'REFUND', status: 'PENDING', requestedBy: approval.requestedBy, amount: refundRequest.requestedAmount, currency: refundRequest.currency, reason: refundRequest.reason, expiresAt: refundRequest.expiresAt, details: { refundRequestId: refundRequest.id, category: refundRequest.category, requestedAmount: Number(refundRequest.requestedAmount), requestedMethod: refundRequest.requestedMethod, ...nextDetails }, idempotencyKey: `approval:refund:${refundRequest.id}:step:${nextStep}`, } });
          return { status: 'PENDING_APPROVAL', refundRequestId: refundRequest.id, nextApprovalStep: nextStep, nextStage };
        }

        // Standalone guest-credit refunds require a mandatory accountant
        // review before the manager receives the second approval task.
        if (details.stage === 'ACCOUNTANT_REVIEW') {
          if (!['ACCOUNTANT', 'FINANCE_MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(String(user.role).toUpperCase()) && !user.isSuperAdmin) throw new Error('ACCOUNTANT_APPROVAL_REQUIRED');
          const property = await tx.property.findUnique({ where: { id: refundRequest.propertyId }, select: { organizationId: true } });
          const managerRole = await tx.role.findFirst({ where: { organizationId: property?.organizationId || '', name: { in: ['MANAGER', 'GENERAL_MANAGER', 'HOTEL_MANAGER'] } } });
          const manager = managerRole ? await tx.userRole.findFirst({ where: { roleId: managerRole.id, userId: { not: refundRequest.requestedById }, OR: [{ propertyId: refundRequest.propertyId }, { propertyId: null }] }, select: { userId: true } }) : null;
          await tx.refundRequest.update({ where: { id: refundRequest.id }, data: { currentApprovalStep: 2, currentApproverId: manager?.userId || null, approvalRoleId: managerRole?.id || null } });
          await tx.refundApproval.create({ data: { refundRequestId: refundRequest.id, approverId: user.id, decision: 'APPROVED', stepOrder: 1 } });
          await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date(), details: { ...details, stage: 'MANAGER_REVIEW', accountantApprovedBy: user.id, accountantApprovedAt: new Date().toISOString() } } });
          await tx.approvalRequest.create({ data: { propertyId: refundRequest.propertyId, type: 'REFUND', status: 'PENDING', requestedBy: refundRequest.requestedById, amount: refundRequest.requestedAmount, currency: refundRequest.currency, reason: refundRequest.reason, expiresAt: refundRequest.expiresAt, details: { refundRequestId: refundRequest.id, cityLedgerEntryId: refundRequest.cityLedgerEntryId, category: refundRequest.category, requestedAmount: Number(refundRequest.requestedAmount), requestedMethod: refundRequest.requestedMethod, approverId: manager?.userId, approverRoleId: managerRole?.id, stepOrder: 2, stage: 'MANAGER_REVIEW', accountantApprovedBy: user.id } } });
          return { status: 'PENDING_APPROVAL', refundRequestId: refundRequest.id, nextApprovalStep: 2 };
        }
        if (details.stage === 'MANAGER_REVIEW' && ['ACCOUNTANT', 'FINANCE_MANAGER'].includes(String(user.role).toUpperCase())) throw new Error('MANAGER_APPROVAL_REQUIRED');
        const standaloneGuestCredit = Boolean(refundRequest.cityLedgerEntryId && !refundRequest.paymentId);
        if (standaloneGuestCredit && refundRequest.requestedMethod === 'ORIGINAL_PAYMENT') throw new Error('ORIGINAL_PAYMENT_UNAVAILABLE');

        const committed = refundRequest.paymentId ? await tx.refund.aggregate({ where: { paymentId: refundRequest.paymentId, status: { not: 'FAILED' } }, _sum: { amount: true } }) : { _sum: { amount: 0 } };
        const pending = await tx.refundRequest.aggregate({
          where: { ...(refundRequest.paymentId ? { paymentId: refundRequest.paymentId } : { cityLedgerEntryId: refundRequest.cityLedgerEntryId || undefined }), id: { not: refundRequest.id }, status: { in: ['PENDING_APPROVAL', 'APPROVED', 'PROCESSING'] } },
          _sum: { requestedAmount: true }
        });
        if (!standaloneGuestCredit && Number(committed._sum.amount || 0) + Number(pending._sum.requestedAmount || 0) + Number(refundRequest.requestedAmount) > Number(refundRequest.payment?.amount || 0)) {
          throw new Error('REFUND_LIMIT_EXCEEDED');
        }
        if (refundRequest.category === 'RESERVATION_CANCELLED' && refundRequest.reservation?.status !== 'CANCELLED') {
          throw new Error('REFUND_REQUIRES_CANCELLED_RESERVATION');
        }

        const workflowRules = await tx.refundApprovalRule.findMany({ where: { propertyId: refundRequest.propertyId, isActive: true }, orderBy: { stepOrder: 'asc' } }) as Array<{ minAmount: number | string | null; maxAmount: number | string | null; stepOrder: number; roleId: string | null; approverId: string | null }>;
        const matchingRules = workflowRules.filter(rule => (rule.minAmount == null || Number(refundRequest.requestedAmount) >= Number(rule.minAmount)) && (rule.maxAmount == null || Number(refundRequest.requestedAmount) <= Number(rule.maxAmount)));
        const nextRule = currentStage === 'MANAGEMENT_REVIEW' ? null : matchingRules.find(rule => rule.stepOrder > refundRequest.currentApprovalStep);
        if (nextRule) {
          const nextRole = nextRule.roleId ? await tx.role.findUnique({ where: { id: nextRule.roleId } }) : null;
          const nextApprover = nextRule.approverId ? { userId: nextRule.approverId } : nextRole ? await tx.userRole.findFirst({ where: { roleId: nextRole.id, userId: { not: refundRequest.requestedById }, OR: [{ propertyId: refundRequest.propertyId }, { propertyId: null }] }, select: { userId: true } }) : null;
          await tx.refundRequest.update({ where: { id: refundRequest.id }, data: { currentApprovalStep: nextRule.stepOrder, currentApproverId: nextApprover?.userId || null, approvalRoleId: nextRole?.id || null } });
          await tx.refundApproval.create({ data: { refundRequestId: refundRequest.id, approverId: user.id, decision: 'APPROVED', stepOrder: refundRequest.currentApprovalStep } });
          await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date() } });
          await tx.approvalRequest.create({ data: { propertyId: refundRequest.propertyId, type: 'REFUND', status: 'PENDING', requestedBy: refundRequest.requestedById, amount: refundRequest.requestedAmount, currency: refundRequest.currency, reason: refundRequest.reason, expiresAt: refundRequest.expiresAt, details: { refundRequestId: refundRequest.id, category: refundRequest.category, requestedAmount: Number(refundRequest.requestedAmount), stepOrder: nextRule.stepOrder, approverRoleId: nextRole?.id, approverId: nextApprover?.userId } } });
          return { status: 'PENDING_APPROVAL', refundRequestId: refundRequest.id, nextApprovalStep: nextRule.stepOrder };
        }

        const claimed = await tx.refundRequest.updateMany({
          where: { id: refundRequest.id, status: 'PENDING_APPROVAL' },
          data: { status: 'PROCESSING', approvedAmount: refundRequest.requestedAmount }
        });
        if (claimed.count !== 1) throw new Error('CONFLICT');
        await tx.refundApproval.create({ data: { refundRequestId: refundRequest.id, approverId: user.id, decision: 'APPROVED' } });

        const amount = Number(refundRequest.requestedAmount);
        const settlementMethod = selectedMethod || refundRequest.approvedMethod || refundRequest.requestedMethod || 'ORIGINAL_PAYMENT';
        if (!['CASH', 'BANK_TRANSFER', 'ORIGINAL_PAYMENT'].includes(settlementMethod)) throw new Error('INVALID_REFUND_METHOD');
        if (settlementMethod === 'BANK_TRANSFER' && !refundRequest.bankAccountNumberEncrypted) throw new Error('BANK_DETAILS_REQUIRED');
        if (settlementMethod === 'CASH' || settlementMethod === 'BANK_TRANSFER') {
          await tx.refundRequest.update({ where: { id: refundRequest.id }, data: { status: 'APPROVED', approvedMethod: settlementMethod } });
          await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date() } });
          return { status: 'APPROVED', refundRequestId: refundRequest.id, method: settlementMethod, message: settlementMethod === 'CASH' ? 'Cash refund is awaiting cash-office settlement.' : 'Bank transfer refund is awaiting finance settlement.' };
        }
        await tx.refundRequest.update({ where: { id: refundRequest.id }, data: { approvedMethod: settlementMethod } });
        await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', reviewedBy: user.id, reviewedAt: new Date() } });
        return {
          status: 'PROCESSING',
          refundRequestId: refundRequest.id,
          paymentId: refundRequest.paymentId,
          folioId: refundRequest.folioId,
          propertyId: refundRequest.propertyId,
          currency: refundRequest.currency,
          reason: refundRequest.reason,
          amount,
          method: settlementMethod,
          providerTransactionId: refundRequest.payment.providerTransactionId,
          provider: refundRequest.payment.provider,
          requestedBy: user.id,
          committedRefunded: Number(committed._sum.amount || 0),
          requestApprovalId: approval.id
        };
      }

      // 3. Idempotency Check (Only allow PENDING to APPROVED)
      if (approval.status !== 'PENDING') {
        throw new Error('CONFLICT');
      }

      if (approval.type === 'CORPORATE_CREDIT') {
        if (!['GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO', 'ADMIN', 'SUPER_ADMIN'].includes(String(user.role).toUpperCase()) && !user.isSuperAdmin) throw new Error('MANAGER_APPROVAL_REQUIRED');
        const details = (approval.details || {}) as { reservationId?: string; eventId?: string; corporateAccountId?: string };
        if (details.eventId) {
          if (approval.expiresAt && approval.expiresAt <= new Date()) { await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'EXPIRED', executionStatus: 'FAILED', reviewedBy: user.id, reviewedAt: new Date() } }); throw new Error('CORPORATE_APPROVAL_EXPIRED'); }
          const event = await tx.event.findFirst({ where: { id: details.eventId, propertyId: approval.propertyId, corporateAccountId: details.corporateAccountId }, select: { id: true, status: true, financialStatus: true, property: { select: { organizationId: true } } } });
          if (!event) throw new Error('CORPORATE_EVENT_NOT_FOUND');
          await assertCorporateCreditAvailable(tx, { corporateAccountId: details.corporateAccountId || '', propertyId: approval.propertyId, additionalAmount: Number(approval.amount || 0) });
          await tx.event.update({ where: { id: event.id }, data: { status: 'CONFIRMED', financialStatus: 'AR_OUTSTANDING' } });
          const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: new Date() } });
          await tx.auditLog.create({ data: { organizationId: event.property.organizationId, propertyId: approval.propertyId, userId: user.id, action: 'CORPORATE_EVENT_CREDIT_APPROVED', resource: 'Event', resourceId: event.id, newValue: { status: 'CONFIRMED', approvalId: approval.id }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
          return { status: 'EXECUTED', approval: updated, eventId: event.id };
        }
        if (!details.reservationId) throw new Error('CORPORATE_RESERVATION_NOT_FOUND');
        if (approval.expiresAt && approval.expiresAt <= new Date()) {
          await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'EXPIRED', executionStatus: 'FAILED', reviewedBy: user.id, reviewedAt: new Date() } });
          throw new Error('CORPORATE_APPROVAL_EXPIRED');
        }
          const reservationForCredit = await tx.reservation.findUnique({ where: { id: details.reservationId }, select: { corporateAccountId: true, corporateBookingApplicationId: true, ratePlanId: true, ratePlanSnapshot: true, propertyId: true } });
        if (!reservationForCredit) throw new Error('CORPORATE_RESERVATION_NOT_FOUND');
        if (!reservationForCredit.corporateAccountId && reservationForCredit.corporateBookingApplicationId) {
          const property = await tx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true } });
          const account = await materializeCorporateAccountForApplication(tx as any, { applicationId: reservationForCredit.corporateBookingApplicationId, organizationId: property?.organizationId || '', propertyId: approval.propertyId, ratePlanId: reservationForCredit.ratePlanId, actorId: user.id });
          if (account) {
            await tx.reservation.update({ where: { id: details.reservationId }, data: { corporateAccountId: account.id } });
            await attachReservationToCorporateFolio(tx, { reservationId: details.reservationId, propertyId: approval.propertyId, corporateAccountId: account.id });
          }
          reservationForCredit.corporateAccountId = account?.id || null;
        }
        if (!reservationForCredit.corporateAccountId) throw new Error('CORPORATE_RESERVATION_NOT_FOUND');
        await assertCorporateCreditAvailable(tx, {
          corporateAccountId: reservationForCredit.corporateAccountId,
          propertyId: approval.propertyId,
          additionalAmount: Number(approval.amount || 0),
          excludeReservationId: details.reservationId,
        });
        const reservation = await tx.reservation.updateMany({ where: { id: details.reservationId, propertyId: approval.propertyId, status: 'PENDING' }, data: { status: 'CONFIRMED', paymentExpiresAt: null } });
        if (reservation.count !== 1) throw new Error('CORPORATE_RESERVATION_NOT_PENDING');
        const updated = await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: new Date() } });
        await tx.auditLog.create({ data: { organizationId: (await tx.property.findUnique({ where: { id: approval.propertyId }, select: { organizationId: true } }))?.organizationId || '', propertyId: approval.propertyId, userId: user.id, action: 'CORPORATE_CREDIT_APPROVED', resource: 'Reservation', resourceId: details.reservationId, newValue: { status: 'CONFIRMED', approvalId: approval.id }, ipAddress: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', requestId: crypto.randomUUID() } });
        return { status: 'EXECUTED', approval: updated, reservationId: details.reservationId };
      }

      if (approval.type === 'ADVANCE_DEPOSIT' || approval.type === 'CREDIT_ADJUSTMENT') {
        if (approval.requestedBy === user.id) throw new Error('SELF_APPROVAL');
        const details = (approval.details || {}) as {
          folioId?: string;
          reservationId?: string | null;
          amount?: number;
          method?: string;
          reference?: string | null;
          notes?: string | null;
          sourceEventKey?: string;
          deviceId?: string;
        };
        const folio = await tx.folio.findUnique({ where: { id: details.folioId || '' } });
        if (!folio || folio.propertyId !== approval.propertyId || folio.status !== 'OPEN') throw new Error('FOLIO_NOT_AVAILABLE');
        const amount = Number(details.amount || approval.amount || 0);
        if (!Number.isFinite(amount) || amount <= 0) throw new Error('INVALID_DEPOSIT_AMOUNT');
        const idempotencyKey = details.sourceEventKey || approval.id;
        const existingCredit = await tx.folioCredit.findUnique({ where: { idempotencyKey } });
        const credit = existingCredit || await tx.folioCredit.create({
          data: {
            folioId: folio.id,
            reservationId: details.reservationId || folio.reservationId,
            propertyId: approval.propertyId,
            amount,
            remainingAmount: amount,
            currency: approval.currency || folio.currency,
            method: (details.method || 'CASH') as any,
            status: 'AVAILABLE',
            reference: details.reference || null,
            notes: details.notes || null,
            receivedBy: approval.requestedBy,
            deviceId: details.deviceId || null,
            operationId: approval.id,
            idempotencyKey,
            businessDate: new Date()
          }
        });
        if (!existingCredit) {
          await tx.financialAuditLog.create({
            data: {
              operationId: approval.id,
              approvalId: approval.id,
              propertyId: approval.propertyId,
              reservationId: credit.reservationId,
              folioId: folio.id,
              creditId: credit.id,
            operationType: approval.type,
              amount,
              currency: credit.currency,
              operatorId: approval.requestedBy,
              deviceId: credit.deviceId,
              businessDate: credit.businessDate,
              reason: approval.reason,
              balanceBefore: folio.balance,
              balanceAfter: folio.balance,
              approvalStatus: 'APPROVED',
              approverId: user.id,
              approvedAt: new Date(),
              idempotencyKey: `audit:approval:${approval.id}`,
              metadata: { source: 'DESKTOP_APPROVAL' }
            }
          });

          if (approval.type === 'ADVANCE_DEPOSIT') {
            await tx.payment.create({
              data: {
                folioId: folio.id,
                propertyId: approval.propertyId,
                reservationId: credit.reservationId,
                method: (details.method || 'CASH') as any,
                amount,
                currency: approval.currency || folio.currency,
                baseAmount: amount,
                status: 'COMPLETED',
                businessDate: credit.businessDate,
                idempotencyKey: `dep_pay_${idempotencyKey}`,
                receivedBy: approval.requestedBy,
                terminalId: details.deviceId || null,
                reference: details.reference || null,
                notes: details.notes || null,
              },
            });

            await tx.folio.update({
              where: { id: folio.id },
              data: { totalPayments: { increment: amount } },
            });

            if (Number(folio.balance) > 0) {
              await applyAvailableFolioCredit(tx, {
                folioId: folio.id,
                propertyId: approval.propertyId,
                reservationId: credit.reservationId,
                amount: Math.min(Number(folio.balance), amount),
                currency: approval.currency || folio.currency || 'NGN',
                source: 'SYSTEM_AUTO_APPLY_APPROVED_DEPOSIT',
                description: 'Auto-applied approved advance deposit',
                appliedBy: user.id,
                deviceId: details.deviceId || null,
                operationKey: `APPROVED_DEPOSIT_${idempotencyKey}`,
                businessDate: credit.businessDate,
              });
            }
          }
        }
        const updated = await tx.approvalRequest.update({
          where: { id: approval.id },
          data: { status: 'APPROVED', executionStatus: 'APPLIED', reviewedBy: user.id, reviewedAt: new Date() }
        });
        return { status: 'EXECUTED', approval: updated, creditId: credit.id };
      }

      if (approval.type === 'DISCOUNT') {
        if (approval.status !== 'PENDING') throw new Error('CONFLICT');
        
        // Ensure not self-approving (unless user is SuperAdmin or Owner maybe)
        if (approval.requestedBy === user.id && !user.isSuperAdmin) {
           throw new Error('SELF_APPROVAL');
        }

        // Apply discount execution logic based on target type
        const snapshot = (approval.snapshot || {}) as any;
        const targetType = snapshot.targetType || 'POS_ORDER'; // fallback to existing
        
        if (targetType === 'RESERVATION_ROOM') {
            const reservationRoomId = snapshot.reservationRoomId;
            const originalRate = Number(snapshot.originalRate || 0);
            
            const resRoom = await tx.reservationRoom.findUnique({ 
                where: { id: reservationRoomId },
                include: { reservation: true }
            });
            if (!resRoom) throw new Error('RESERVATION_ROOM_NOT_FOUND');
            if (resRoom.reservation.propertyId !== approval.propertyId) throw new Error('PROPERTY_MISMATCH');

            const replacementOfApprovalId = typeof snapshot.replacementOfApprovalId === 'string'
              ? snapshot.replacementOfApprovalId
              : null;
            if (replacementOfApprovalId) {
                // A replacement is staged while the previous approved
                // concession remains active. Do not apply it if another
                // request has changed the room since this request was made.
                if (resRoom.discountApprovalId !== replacementOfApprovalId) {
                    throw new Error('DISCOUNT_REPLACEMENT_STALE');
                }
            } else if (resRoom.discountApprovalId !== `PENDING:${approval.id}`) {
                // Initial requests and replacements of an already-pending
                // request must still own the room pointer before activation.
                throw new Error('DISCOUNT_REQUEST_STALE');
            }
            
            // Validate original rate hasn't changed
            if (Number(resRoom.rateAmount) !== originalRate) {
                throw new Error('RATE_CHANGED_REJECT_APPROVAL');
            }
            
            // Validate valid discount type (PERCENTAGE or FIXED_AMOUNT)
            const dType = snapshot.discountType;
            if (dType !== 'PERCENTAGE' && dType !== 'FIXED_AMOUNT') {
                throw new Error('INVALID_DISCOUNT_TYPE');
            }
            
            await tx.reservationRoom.update({
                where: { id: reservationRoomId },
                data: {
                    discountType: dType,
                    discountAmount: dType === 'FIXED_AMOUNT' ? Number(snapshot.discountAmount || 0) : 0,
                    discountPercent: dType === 'PERCENTAGE' ? Number(snapshot.discountPercent || 0) : 0,
                    discountReason: snapshot.reason || approval.reason,
                    discountApprovalId: approval.id
                }
            });
            
        } else if (targetType === 'FOLIO_ITEM') {
            const targetFolioItemId = snapshot.targetFolioItemId;
            const folioId = snapshot.folioId;
            
            const originalItem = await tx.folioItem.findUnique({ where: { id: targetFolioItemId } });
            if (!originalItem) throw new Error('FOLIO_ITEM_NOT_FOUND');
            
            const folio = await tx.folio.findUnique({ where: { id: folioId } });
            if (!folio) throw new Error('FOLIO_NOT_AVAILABLE');
            
            const amount = Number(snapshot.discountAmount || approval.amount || 0);
            
            await tx.folioItem.create({
                data: {
                    folioId: folio.id,
                    businessDate: new Date(), // This adheres to the current system's businessDate logic
                    type: 'DISCOUNT',
                    source: 'MANUAL',
                    description: snapshot.reason || approval.reason || 'Discount Approved',
                    quantity: 1,
                    unitAmount: -amount,
                    amount: -amount,
                    baseAmount: -amount,
                    currency: folio.currency,
                    postedBy: user.id,
                    posTransactionId: approval.id, // Legacy reference
                    discountApprovalId: approval.id, // Structured reference
                    targetFolioItemId: targetFolioItemId // Structured reference
                }
            });

            await tx.folio.update({
                where: { id: folio.id },
                data: { 
                    totalCharges: { decrement: amount }, 
                    balance: { decrement: amount } 
                }
            });
            
        } else if (targetType === 'POS_ORDER') {
            throw new Error('POS_DISCOUNTS_DISABLED');
        }
        
        const updated = await tx.approvalRequest.update({
          where: { id: approval.id },
          data: { 
             status: 'APPROVED', 
             reviewedBy: user.id, 
             reviewedAt: new Date(),
             executionStatus: 'APPLIED'
          }
        });

        return { status: 'EXECUTED', approval: updated };
      }

      // 4. State Transition
      const updatedApproval = await tx.approvalRequest.update({
        where: { id: (await params).id },
        data: {
          status: 'APPROVED',
          reviewedBy: user.id,
          reviewedAt: new Date(),
        },
      });

      // 5. Audit Log (Immutable record)
      await tx.auditLog.create({
        data: {
          organizationId: (await tx.property.findUnique({ where: { id: approval.propertyId } }))?.organizationId || '',
          propertyId: approval.propertyId,
          userId: user.id,
          action: 'APPROVE_REQUEST',
          resource: 'ApprovalRequest',
          resourceId: approval.id,
          newValue: { type: approval.type, amount: approval.amount },
          ipAddress: req.headers.get('x-forwarded-for') || '',
          userAgent: req.headers.get('user-agent') || '',
          requestId: crypto.randomUUID()
        }
      });

      // 6. Execute the actual business logic based on type (e.g. Refund, Void)
      // In a real system, you'd integrate with the payment gateway or POS service here.
      if (approval.type === 'REFUND') {
         // Perform refund operation securely
      } else if (approval.type === 'VOID') {
         // Perform void operation
      }

      return updatedApproval;
    });

    if ((result as any)?.releasePhysicalRevocation && (result as any)?.emergencyOperationId) {
      const operation = await prisma.frontdeskEmergencyOperation.findUnique({ where: { id: (result as any).emergencyOperationId }, select: { reservationId: true, propertyId: true } });
      if (operation) await lockOrchestrator.revokeReservationCredentials(operation.reservationId, operation.propertyId);
    }

    if (result && typeof result === 'object' && 'providerTransactionId' in result) {
      const gatewayResult = await executeGatewayRefund(result);
      const finalized = await prisma.$transaction(async tx => {
        const current = await tx.refundRequest.findUnique({ where: { id: result.refundRequestId }, include: { payment: true } });
        if (!current || current.status !== 'PROCESSING') throw new Error('CONFLICT');
        const completed = gatewayResult.status === 'COMPLETED';
        const property = await tx.property.findUnique({ where: { id: result.propertyId }, select: { organizationId: true, businessDate: true } });
        const businessDate = property?.businessDate || new Date();
        const refund = await tx.refund.create({ data: {
          refundRequestId: current.id,
          paymentId: result.paymentId,
          folioId: result.folioId,
          propertyId: result.propertyId,
          businessDate,
            amount: result.amount,
            currency: result.currency,
            method: result.method,
          reason: result.reason,
          authorizedBy: user.id,
          providerRefundId: gatewayResult.providerRefundId,
          status: gatewayResult.status,
          idempotencyKey: `refund-request:${current.id}`
        } });
        if (completed) {
          if (current.folioId) {
            await applyRefundToFolio(tx, current, result.amount, user.id);
            await tx.folioItem.create({ data: { folioId: current.folioId, businessDate, type: 'REFUND', source: 'MANUAL', description: `Refund request ${current.id}`, quantity: 1, unitAmount: result.amount, amount: result.amount, currency: result.currency, baseAmount: result.amount, postedBy: user.id } });
          }
          if (current.cityLedgerEntryId) await CityLedgerAccountingService.settleGuestRefund(tx, { propertyId: result.propertyId, organizationId: property?.organizationId || '', staffId: user.id, cityLedgerEntryId: current.cityLedgerEntryId, refundRequestId: current.id, amount: result.amount, method: result.method === 'ORIGINAL_PAYMENT' && current.payment ? current.payment.method : result.method, businessDate });
          if (result.paymentId && current.payment) {
            const totalRefunded = result.committedRefunded + result.amount;
            await tx.payment.update({ where: { id: result.paymentId }, data: { status: totalRefunded >= Number(current.payment.amount) ? 'REFUNDED' : 'PARTIALLY_REFUNDED' } });
          }
        }
        await tx.refundRequest.update({ where: { id: current.id }, data: { status: completed ? 'COMPLETED' : gatewayResult.status === 'FAILED' ? 'FAILED' : 'PROCESSING' } });
        await tx.auditLog.create({ data: {
          organizationId: property?.organizationId || '',
          propertyId: result.propertyId,
          userId: user.id,
          action: 'APPROVE_REFUND_REQUEST',
          resource: 'RefundRequest',
          resourceId: current.id,
          newValue: { status: completed ? 'COMPLETED' : gatewayResult.status, amount: result.amount, providerRefundId: gatewayResult.providerRefundId },
          ipAddress: req.headers.get('x-forwarded-for') || '',
          userAgent: req.headers.get('user-agent') || '',
          requestId: crypto.randomUUID()
        } });
        return { status: completed ? 'COMPLETED' : gatewayResult.status, refundRequestId: current.id, refundId: refund.id, providerRefundId: gatewayResult.providerRefundId };
      });
      if (finalized.status === 'COMPLETED') {
        const guestBooking = await prisma.refundRequest.findUnique({
          where: { id: result.refundRequestId },
          include: { reservation: { include: { primaryGuest: true, property: { select: { name: true } } } } },
        });
        const guestEmail = guestBooking?.reservation?.primaryGuest?.email;
        if (guestEmail && guestBooking?.reservation) {
          sendBookingRefundCompletedEmail({
            to: guestEmail,
            propertyName: guestBooking.reservation.property.name,
            confirmationNumber: guestBooking.reservation.confirmationNumber,
            amount: result.amount,
            currency: result.currency,
            method: result.method,
          }).catch((error) => console.error('[Refund] completion email failed', error));
        }
      }
      return successResponse(finalized, 200);
    }

    return successResponse(result, 200);

  } catch (err: any) {
    console.error(`[Manager Approve API POST] Error: ${err.message}`);
    
    if (err.message === 'NOT_FOUND') return errorResponse('NOT_FOUND', 'Approval request not found', 404);
    if (err.message === 'FORBIDDEN') return errorResponse('FORBIDDEN', 'Access denied to this property', 403);
    if (err.message === 'SKIPPER_APPROVAL_REQUIRED') return errorResponse('FORBIDDEN', 'Management, Accounting, or General Cashier approval is required.', 403);
    if (err.message === 'GUEST_FOLIO_TRANSFER_APPROVAL_REQUIRED') return errorResponse('FORBIDDEN', 'Night Audit, Management, Accounting, or General Cashier approval is required.', 403);
    if (err.message === 'GUEST_CREDIT_APPLICATION_APPROVAL_REQUIRED') return errorResponse('FORBIDDEN', 'Night Audit, Management, Accounting, or General Cashier approval is required.', 403);
    if (['FOLIO_NOT_FOUND', 'PROPERTY_MISMATCH', 'FOLIO_NOT_OPEN', 'INVALID_TARGET', 'CURRENCY_MISMATCH', 'INSUFFICIENT_CREDIT', 'INVALID_TRANSFER'].includes(err.message)) return errorResponse('CONFLICT', 'The folio transfer could not be applied because the source or target folio changed.', 409);
    if (err.message === 'REINSTATEMENT_APPROVAL_REQUIRED') return errorResponse('FORBIDDEN', 'Night Auditor, Manager, General Cashier, or Accountant approval is required.', 403);
    if (err.message === 'FRONTDESK_RECOVERY_APPROVAL_REQUIRED') return errorResponse('FORBIDDEN', 'Property manager approval is required for this offline shift recovery.', 403);
    if (err.message === 'FRONTDESK_RECOVERY_DECISION_INVALID') return errorResponse('BAD_REQUEST', 'Recovery decision must be CLOUD_DATE or ORIGINAL_DATE.', 400);
    if (err.message === 'FRONTDESK_RECOVERY_ORIGINAL_DATE_CLOSED') return errorResponse('CONFLICT', 'The original business date is no longer the open business date. Move the session to the cloud business date instead.', 409);
    if (err.message === 'REINSTATEMENT_NOT_ELIGIBLE') return errorResponse('CONFLICT', 'This reservation is no longer eligible for reinstatement.', 409);
    if (err.message === 'REINSTATEMENT_ROOM_UNAVAILABLE') return errorResponse('CONFLICT', 'The assigned room is no longer available for the requested arrival date.', 409);
    if (err.message === 'REINSTATEMENT_DATE_INVALID') return errorResponse('CONFLICT', 'The reinstatement arrival date is invalid or is before the current business date.', 409);
    if (err.message === 'MANAGER_APPROVAL_REQUIRED') return errorResponse('FORBIDDEN', 'Property manager approval is required.', 403);
    if (err.message === 'ASSIGNED_APPROVER_REQUIRED') return errorResponse('FORBIDDEN', 'This refund is assigned to another approver.', 403);
    if (err.message === 'ASSIGNED_ROLE_REQUIRED') return errorResponse('FORBIDDEN', 'You do not hold the approval role assigned to this refund.', 403);
    if (err.message === 'REFUND_STAGE_ROLE_REQUIRED') return errorResponse('FORBIDDEN', 'This refund is not at your approval stage.', 403);
    if (err.message === 'SELF_APPROVAL') return errorResponse('FORBIDDEN', 'The requester cannot approve their own refund.', 403);
    if (err.message === 'REFUND_LIMIT_EXCEEDED') return errorResponse('CONFLICT', 'The refundable amount changed; this request cannot be approved.', 409);
    if (err.message === 'REFUND_REQUIRES_CANCELLED_RESERVATION') return errorResponse('BAD_REQUEST', 'The reservation is no longer cancelled.', 400);
    if (err.message === 'INVALID_REFUND_METHOD') return errorResponse('BAD_REQUEST', 'Invalid refund settlement method.', 400);
    if (err.message === 'BANK_DETAILS_REQUIRED') return errorResponse('BAD_REQUEST', 'Bank details are required for a bank transfer refund.', 400);
    if (err.message === 'REDUCED_STAY_METADATA_MISSING' || err.message === 'REDUCED_STAY_CHARGES_UNAVAILABLE' || err.message === 'REDUCED_STAY_CHARGES_CHANGED') return errorResponse('CONFLICT', 'The unused room nights changed; review this reduced-stay refund before approving it.', 409);
    if (err.message === 'CONFLICT') return errorResponse('CONFLICT', 'Approval request is no longer pending', 409);
    if (err.message === 'DISCOUNT_REPLACEMENT_STALE') return errorResponse('CONFLICT', 'This discount replacement is no longer current; review the room discount before approving it.', 409);
    if (err.message === 'DISCOUNT_REQUEST_STALE') return errorResponse('CONFLICT', 'This discount request is no longer current; review the room discount before approving it.', 409);

    return errorResponse('INTERNAL_ERROR', 'Unexpected error processing approval', 500);
  }
}

async function executeGatewayRefund(refund: {
  providerTransactionId: string | null;
  amount: number;
  currency: string;
  reason: string;
  provider?: string | null;
  propertyId: string;
}): Promise<{ status: 'PROCESSING' | 'COMPLETED' | 'FAILED'; providerRefundId?: string; message?: string }> {
  if (!refund.providerTransactionId) return { status: 'FAILED', message: 'Payment provider transaction is missing.' };
  try {
    if (String(refund.provider).toUpperCase() === 'FLUTTERWAVE') {
      const account = await prisma.bookingPaymentAccount.findFirst({
        where: { propertyId: refund.propertyId, provider: 'FLUTTERWAVE', isActive: true },
        select: { secretRef: true, secretCiphertext: true },
      });
      const secret = account?.secretCiphertext
        ? decryptPaymentCredential(account.secretCiphertext)
        : process.env[(account?.secretRef || 'FLW_SECRET_KEY')];
      if (!secret) return { status: 'FAILED', message: 'Flutterwave secret key is not configured.' };
      return await new FlutterwaveProvider(secret).refundTransaction(refund.providerTransactionId, refund.amount, refund.currency, refund.reason);
    }
    return await new PaystackProvider().refundTransaction(refund.providerTransactionId, refund.amount, refund.currency, refund.reason);
  } catch (error: any) {
    return { status: 'PROCESSING' as const, message: error.message };
  }
}
