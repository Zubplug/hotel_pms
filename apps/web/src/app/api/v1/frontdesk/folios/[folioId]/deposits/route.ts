import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { findActiveFrontdeskSession, isFrontdeskCashierRole } from '@/lib/frontdesk/active-session';
import { assertNightAuditAllowsTransaction } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { applyAvailableFolioCredit } from '@/lib/finance/apply-folio-credit';
import { FolioPaymentAccountingService } from '@/lib/services/folio-payment-accounting-service';

const METHODS = ['CASH', 'POS', 'BANK_TRANSFER', 'CARD'] as const;

export async function POST(req: NextRequest, { params }: { params: Promise<{ folioId: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);

    const { folioId } = await params;
    const body = await req.json();
    const amount = Number(body.amount);
    const method = String(body.method || '').toUpperCase();
    const currency = String(body.currency || '').toUpperCase();
    const idempotencyKey = String(body.idempotencyKey || '');
    const notes = body.notes ? String(body.notes).trim() : null;
    const reference = body.reference ? String(body.reference).trim() : notes;

    if (!Number.isFinite(amount) || amount <= 0) return errorResponse('BAD_REQUEST', 'Deposit amount must be positive.', 400);
    if (!METHODS.includes(method as (typeof METHODS)[number])) return errorResponse('BAD_REQUEST', `Invalid payment method. Allowed: ${METHODS.join(', ')}`, 400);
    if (!currency || !idempotencyKey) return errorResponse('BAD_REQUEST', 'Currency and idempotencyKey are required.', 400);

    const folio = await prisma.folio.findUnique({ where: { id: folioId }, include: { property: true } });
    if (!folio) return errorResponse('NOT_FOUND', 'Folio not found.', 404);
    if (folio.status !== 'OPEN') return errorResponse('BAD_REQUEST', 'Cannot receive a deposit on a closed folio.', 400);
    if (currency !== folio.currency.toUpperCase()) return errorResponse('BAD_REQUEST', `Currency mismatch. Expected ${folio.currency}.`, 400);

    const ctx = await requireOrganizationContext(session.user.id);
    if (!ctx.propertyIds.includes(folio.propertyId)) return errorResponse('FORBIDDEN', 'No access to this property.', 403);
    await assertNightAuditAllowsTransaction(folio.propertyId);

    const role = String((session.user as any).role || '').toUpperCase();
    const { staff, session: frontdeskSession } = await findActiveFrontdeskSession(session.user.id, folio.propertyId);
    if ((staff || isFrontdeskCashierRole(role)) && !frontdeskSession) {
      return errorResponse('CONFLICT', 'Open a front desk cashier session before receiving a deposit.', 409);
    }

    const existing = await prisma.folioCredit.findUnique({ where: { idempotencyKey } });
    if (existing) return successResponse({ status: 'SYNCED', creditId: existing.id, paymentId: `dep_pay_${idempotencyKey}` }, 200);

    const settings = (folio.property.settings as Record<string, any>) || {};
    const financialControls = settings.financialControls || {};
    const approvalThreshold = Number(financialControls.depositApprovalThreshold ?? 250000);
    if (Number.isFinite(approvalThreshold) && approvalThreshold > 0 && amount >= approvalThreshold) {
      const approvalKey = `approval:online_deposit:${idempotencyKey}`;
      const approval = await prisma.approvalRequest.upsert({
        where: { idempotencyKey: approvalKey },
        create: {
          propertyId: folio.propertyId,
          type: 'ADVANCE_DEPOSIT',
          status: 'PENDING',
          requestedBy: session.user.id,
          amount,
          currency: folio.currency,
          reason: notes || `Advance deposit received by ${method}`,
          idempotencyKey: approvalKey,
          details: { folioId, reservationId: folio.reservationId, amount, method, reference, notes, source: 'ONLINE_FRONTDESK', sourceEventKey: idempotencyKey, deviceId: frontdeskSession?.id || null },
        },
        update: {},
      });
      return successResponse({ status: 'PENDING_APPROVAL', approvalId: approval.id }, 202);
    }

    const businessDate = folio.property.businessDate || getPropertyBusinessDate(folio.property.timezone);
    const result = await prisma.$transaction(async (tx: any) => {
      const credit = await tx.folioCredit.create({
        data: {
          folioId, reservationId: folio.reservationId, propertyId: folio.propertyId,
          amount, remainingAmount: amount, currency: folio.currency, method: method as any,
          status: 'AVAILABLE', reference, notes, receivedBy: session.user.id,
          deviceId: frontdeskSession?.id || null, operationId: idempotencyKey,
          idempotencyKey, businessDate,
        },
      });
      const payment = await tx.payment.create({
        data: {
          folioId, propertyId: folio.propertyId, reservationId: folio.reservationId,
          method: method as any, amount, currency: folio.currency, baseAmount: amount,
          status: 'COMPLETED', businessDate, idempotencyKey: `dep_pay_${idempotencyKey}`,
          receivedBy: session.user.id, frontdeskSessionId: frontdeskSession?.id || null,
          reference, notes,
        },
      });
      await tx.folio.update({ where: { id: folioId }, data: { totalPayments: { increment: amount } } });
      if (frontdeskSession && method === 'CASH') {
        await tx.cashAccount.update({ where: { id: frontdeskSession.cashAccountId }, data: { balance: { increment: amount } } });
        await tx.posCashMovement.create({ data: { propertyId: folio.propertyId, deviceId: 'FRONT_DESK_WEB', frontdeskSessionId: frontdeskSession.id, userId: staff?.id || session.user.id, amount, currency: folio.currency, type: 'PAYMENT', sourceAccountId: frontdeskSession.cashAccountId, destinationAccountId: frontdeskSession.cashAccountId, reasonCode: 'ADVANCE_DEPOSIT', receiptReference: reference, operationId: `FD-DEPOSIT-${idempotencyKey}`, businessDate: frontdeskSession.businessDate } });
      }
      await FolioPaymentAccountingService.processPaymentAccounting(tx, payment, folio.propertyId, folio.property.organizationId, session.user.id);
      if (Number(folio.balance) > 0) {
        await applyAvailableFolioCredit(tx, { folioId, propertyId: folio.propertyId, reservationId: folio.reservationId, amount: Math.min(Number(folio.balance), amount), currency: folio.currency, source: 'SYSTEM_AUTO_APPLY_ONLINE_DEPOSIT', description: 'Auto-applied advance deposit to outstanding folio debit', appliedBy: session.user.id, deviceId: frontdeskSession?.id || null, operationKey: idempotencyKey, businessDate });
      }
      return { creditId: credit.id, paymentId: payment.id };
    });
    return successResponse({ status: 'SYNCED', ...result }, 201);
  } catch (error: any) {
    const code = String(error?.code || 'INTERNAL_SERVER_ERROR');
    const status = Number(error?.status) || (code === 'P2002' ? 409 : 500);
    return errorResponse(code, error?.message || 'Failed to record advance deposit.', status);
  }
}
