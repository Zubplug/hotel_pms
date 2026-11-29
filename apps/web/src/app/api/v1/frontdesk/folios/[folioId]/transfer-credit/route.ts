import { NextRequest } from 'next/server';
import crypto from 'crypto';
import prisma from '@hotel-pms/db';
import { errorResponse, successResponse } from '@/lib/api-response';
import { resolveUser } from '@/lib/resolve-user';
import { assertPropertyAccess } from '@/lib/property-access';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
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
};

const signedFolioBalance = (folio: { balance: unknown; totalCharges: unknown; totalPayments: unknown }) => {
  const charges = Number(folio.totalCharges);
  const payments = Number(folio.totalPayments);
  return Number.isFinite(charges) && Number.isFinite(payments)
    ? charges - payments
    : Number(folio.balance || 0);
};

const APPROVER_ROLES = new Set([
  'NIGHT_AUDITOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'DIRECTOR', 'CEO',
  'ACCOUNTANT', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'CASHIER', 'ADMIN', 'SUPER_ADMIN',
]);

const isUuid = (value: unknown): value is string => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export async function POST(req: NextRequest, { params }: { params: Promise<{ folioId: string }> }) {
  try {
    const user = await resolveUser(req);
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const { folioId } = await params;
    const body = await req.json().catch(() => ({}));
    const targetFolioId = String(body.targetFolioId || '');
    const amount = Number(body.amount);
    const reason = String(body.reason || '').trim();
    const idempotencyKey = req.headers.get('x-idempotency-key') || `guest-folio-transfer:${crypto.randomUUID()}`;

    if (!isUuid(folioId) || !isUuid(targetFolioId) || folioId === targetFolioId) {
      return errorResponse('INVALID_REQUEST', 'Choose a different valid target folio.', 400);
    }
    if (!Number.isFinite(amount) || amount <= 0) return errorResponse('INVALID_AMOUNT', 'Transfer amount must be positive.', 400);
    if (reason.length < 10) return errorResponse('INVALID_REQUEST', 'Provide a transfer reason of at least 10 characters.', 400);

    const source = await prisma.folio.findUnique({
      where: { id: folioId },
      select: { propertyId: true, reservationId: true, guestId: true, status: true, currency: true, balance: true, totalCharges: true, totalPayments: true },
    });
    if (!source) return errorResponse('NOT_FOUND', 'Source folio not found.', 404);
    await assertPropertyAccess(user.id, source.propertyId);
    if (await isNightAuditTransactionLocked(source.propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Folio transfers are paused while Night Audit is posting.', 409);
    }
    if (!APPROVER_ROLES.has(String(user.role).toUpperCase()) && !user.isSuperAdmin) {
      // Front Desk may request the transfer; only the approval action requires
      // one of the controlled financial roles above.
      if (!user.allowedProperties.includes(source.propertyId)) return errorResponse('FORBIDDEN', 'Property access required.', 403);
    }

    const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const existing = await tx.approvalRequest.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;

      const locked: LockedFolioRow[] = await tx.$queryRaw<LockedFolioRow[]>`
        SELECT id, "propertyId", "reservationId", "guestId", status, currency, balance, "totalCharges", "totalPayments"
        FROM "Folio"
        WHERE id IN (${folioId}::uuid, ${targetFolioId}::uuid)
        FOR UPDATE
      `;
      const sourceFolio = locked.find((item) => item.id === folioId);
      const targetFolio = locked.find((item) => item.id === targetFolioId);
      if (!sourceFolio || !targetFolio) throw new Error('FOLIO_NOT_FOUND');
      if (sourceFolio.propertyId !== targetFolio.propertyId || sourceFolio.propertyId !== source.propertyId) throw new Error('PROPERTY_MISMATCH');
      if (!sourceFolio.reservationId || !targetFolio.reservationId || sourceFolio.reservationId === targetFolio.reservationId) throw new Error('INVALID_TARGET');
      if (sourceFolio.status !== 'OPEN' || targetFolio.status !== 'OPEN') throw new Error('FOLIO_NOT_OPEN');
      if (String(sourceFolio.currency).toUpperCase() !== String(targetFolio.currency).toUpperCase()) throw new Error('CURRENCY_MISMATCH');
      const sourceBalanceBefore = signedFolioBalance(sourceFolio);
      const targetBalanceBefore = signedFolioBalance(targetFolio);
      const availableCredit = Math.max(0, -sourceBalanceBefore);
      if (availableCredit <= 0.01 || amount > availableCredit + 0.01) throw new Error('INSUFFICIENT_CREDIT');

      const [sourceReservation, targetReservation, property] = await Promise.all([
        tx.reservation.findUnique({ where: { id: sourceFolio.reservationId }, select: { confirmationNumber: true, primaryGuest: { select: { firstName: true, lastName: true } } } }),
        tx.reservation.findUnique({ where: { id: targetFolio.reservationId }, select: { confirmationNumber: true, primaryGuest: { select: { firstName: true, lastName: true } } } }),
        tx.property.findUnique({ where: { id: source.propertyId }, select: { organizationId: true, businessDate: true, timezone: true } }),
      ]);
      if (!property) throw new Error('PROPERTY_NOT_FOUND');
      const businessDate = property.businessDate || getPropertyBusinessDate(property.timezone);
      const details = {
        stage: 'ANY_APPROVED',
        sourceFolioId: folioId,
        targetFolioId,
        sourceReservationId: sourceFolio.reservationId,
        targetReservationId: targetFolio.reservationId,
        sourceGuestId: sourceFolio.guestId,
        targetGuestId: targetFolio.guestId,
        sourceConfirmationNumber: sourceReservation?.confirmationNumber || null,
        targetConfirmationNumber: targetReservation?.confirmationNumber || null,
        sourceGuestName: sourceReservation?.primaryGuest ? `${sourceReservation.primaryGuest.firstName} ${sourceReservation.primaryGuest.lastName}`.trim() : null,
        targetGuestName: targetReservation?.primaryGuest ? `${targetReservation.primaryGuest.firstName} ${targetReservation.primaryGuest.lastName}`.trim() : null,
        sourceBalanceBefore,
        targetBalanceBefore,
        availableCredit,
        requestedAmount: amount,
        businessDate: businessDate.toISOString().slice(0, 10),
      };
      const approval = await tx.approvalRequest.create({
        data: {
          propertyId: source.propertyId,
          type: 'GUEST_FOLIO_TRANSFER',
          status: 'PENDING',
          executionStatus: 'NOT_APPLIED',
          requestedBy: user.id,
          requestedAt: new Date(),
          amount,
          currency: sourceFolio.currency,
          reason,
          details,
          snapshot: details,
          idempotencyKey,
        },
      });
      await tx.financialAuditLog.create({
        data: {
          operationId: idempotencyKey,
          approvalId: approval.id,
          propertyId: source.propertyId,
          reservationId: sourceFolio.reservationId,
          folioId,
          guestId: sourceFolio.guestId,
          amount,
          currency: sourceFolio.currency,
          operatorId: user.id,
          operatorRole: user.role,
          businessDate,
          operationType: 'GUEST_FOLIO_TRANSFER_REQUESTED',
          reason,
          balanceBefore: sourceBalanceBefore,
          approvalStatus: 'PENDING',
          idempotencyKey: `audit:${idempotencyKey}`,
          metadata: { sourceFolioId: folioId, targetFolioId, targetReservationId: targetFolio.reservationId },
        },
      });
      return approval;
    });

    return successResponse({ approvalId: result.id, status: result.status, executionStatus: result.executionStatus, message: 'Folio transfer submitted for approval.' }, 202);
  } catch (error: any) {
    const message = error?.message || String(error);
    const statuses: Record<string, [string, string, number]> = {
      FOLIO_NOT_FOUND: ['NOT_FOUND', 'One of the selected folios was not found.', 404],
      PROPERTY_MISMATCH: ['INVALID_TARGET', 'Both folios must belong to the same property.', 409],
      INVALID_TARGET: ['INVALID_TARGET', 'Choose a different open guest folio.', 409],
      FOLIO_NOT_OPEN: ['FOLIO_NOT_OPEN', 'Both folios must be open.', 409],
      CURRENCY_MISMATCH: ['CURRENCY_MISMATCH', 'Source and target folios must use the same currency.', 409],
      INSUFFICIENT_CREDIT: ['INSUFFICIENT_CREDIT', 'The source folio does not have enough available credit.', 409],
      PROPERTY_NOT_FOUND: ['NOT_FOUND', 'Property not found.', 404],
    };
    if (statuses[message]) { const [code, text, status] = statuses[message]; return errorResponse(code, text, status); }
    console.error('[Guest folio transfer request]', error);
    return errorResponse('INTERNAL_ERROR', 'Unable to submit folio transfer.', 500);
  }
}
