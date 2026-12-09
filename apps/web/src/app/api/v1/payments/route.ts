import { NextResponse } from 'next/server';
import { requireOrganizationContext } from '@/lib/organization-access';
import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { NotificationEngine } from '@/lib/notification-engine';
import { findActiveFrontdeskSession, isFrontdeskCashierRole } from '@/lib/frontdesk/active-session';
import { canOverrideNightAudit, getNightAuditOverrideReason, isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
import { FolioPaymentAccountingService } from '@/lib/services/folio-payment-accounting-service';

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const body = await req.json();
    const { folioId, amount, currency, method, idempotencyKey, notes, providerTransactionId, terminalId, reference, authorizationCode, frontdeskSessionId, collectionSource = 'FRONT_DESK', nightAuditOverrideReason, eventInvoiceId } = body;
    const isReceivablesCollection = collectionSource === 'RECEIVABLES';
    if (!['FRONT_DESK', 'RECEIVABLES', 'OTHER'].includes(collectionSource)) return errorResponse('BAD_REQUEST', 'Invalid collection source', 400);
    if (!folioId || !amount || !currency || !method || !idempotencyKey) {
      return errorResponse('BAD_REQUEST', 'Missing required fields (folioId, amount, currency, method, idempotencyKey)', 400);
    }
    const numericAmount = Number(amount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      return errorResponse('BAD_REQUEST', 'Amount must be greater than zero', 400);
    }
    // Validate enum
    const validMethods = ['CASH', 'POS', 'BANK_TRANSFER', 'CARD'];
    if (!validMethods.includes(method)) {
      return errorResponse('BAD_REQUEST', `Invalid payment method. Allowed: ${validMethods.join(', ')}`, 400);
    }
    // 1. Database-Level Idempotency Check
    const existingPayment = await prisma.payment.findUnique({
      where: { idempotencyKey }
    });
    if (existingPayment) {
      // If we've already processed this exact request, return success immediately.
      return successResponse(existingPayment, 200);
    }
    // 2. Load Folio and Validate
    const requestedFolio = await prisma.folio.findUnique({
      where: { id: folioId },
      include: {
        property: true,
        reservation: {
          include: {
            party: {
              include: {
                payerReservation: {
                  include: {
                    folios: {
                      where: { type: { in: ['MAIN', 'ROOM'] }, status: 'OPEN' },
                      orderBy: { createdAt: 'asc' },
                      take: 1,
                      include: { property: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!requestedFolio) {
      return errorResponse('NOT_FOUND', 'Folio not found', 404);
    }
    // A payer-led party has one financial owner. If a member folio is used by
    // POS/front desk payment UI, route the payment to the lead payer folio
    // rather than creating a second, orphaned financial balance.
    const payerFolio = requestedFolio.reservation?.party?.billingMode === 'LEAD_PAYER'
      ? requestedFolio.reservation.party.payerReservation?.folios?.[0]
      : null;
    const folio = payerFolio || requestedFolio;
    if (folio.type === 'CITY_LEDGER') {
      return errorResponse('BAD_REQUEST', 'Direct payments to corporate folios are not permitted via this endpoint.', 400);
    }
    const overrideReason = getNightAuditOverrideReason(nightAuditOverrideReason);
    const auditLocked = await isNightAuditTransactionLocked(folio.propertyId);
    if (auditLocked && (!canOverrideNightAudit((session.user as any).role) || !overrideReason)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Night audit is in progress. New financial transactions are temporarily paused.', 409);
    }
    // --- 7D.6 FINANCIAL GUARD ---
    if (folio.status === 'CLOSED') {
      return errorResponse('BAD_REQUEST', 'Cannot post payments to a CLOSED folio. Please use post-stay adjustment workflows.', 400);
    }
    // ----------------------------
    // Ensure staff has property access
    const ctx = await requireOrganizationContext(session.user.id);
    const allowedPropertyIds = ctx.propertyIds;
    if (!allowedPropertyIds.includes(folio.propertyId)) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }
    const { staff, session: activeFrontdeskSession } = isReceivablesCollection
      ? { staff: null, session: null }
      : await findActiveFrontdeskSession(session.user.id, folio.propertyId, frontdeskSessionId);
    const role = String((session.user as any).role || '');
    if ((staff || isFrontdeskCashierRole(role)) && !activeFrontdeskSession) {
      return errorResponse('CONFLICT', 'Open a front desk cashier session before posting a payment.', 409);
    }
    if (currency !== folio.currency) {
      return errorResponse('BAD_REQUEST', `Currency mismatch. Expected ${folio.currency}`, 400);
    }
    const eventInvoice = eventInvoiceId
      ? await prisma.eventInvoice.findFirst({ where: { id: eventInvoiceId, folioId, event: { propertyId: folio.propertyId } } })
      : null;
    if (eventInvoiceId && !eventInvoice) return errorResponse('BAD_REQUEST', 'Event invoice is not linked to this folio or property.', 400);
    if (eventInvoice && ['DRAFT', 'VOID'].includes(eventInvoice.status)) return errorResponse('BAD_REQUEST', 'Only an issued event invoice can receive payment.', 400);
    const currentBalance = Number(folio.balance);
    if (numericAmount > currentBalance) {
      return errorResponse('BAD_REQUEST', 'Payment amount exceeds outstanding balance. Overpayments are not currently permitted.', 400);
    }
    if (eventInvoice && numericAmount > Number(eventInvoice.totalAmount) - Number(eventInvoice.paidAmount) + 0.01) {
      return errorResponse('BAD_REQUEST', 'Payment amount exceeds the selected event invoice balance.', 400);
    }

    // Pre-resolve GL accounts outside the transaction to avoid slow async in tx if possible
    let debitGlAccountId: string | null = null;
    let creditGlAccountId: string | null = null;
    
    if (method !== 'CASH') {
      try {
        debitGlAccountId = await GLMappingService.getAssetAccountForMethod(folio.propertyId, method);
        creditGlAccountId = await GLMappingService.getGuestLedgerAccount(folio.propertyId);
      } catch (e: any) {
        return errorResponse('BAD_REQUEST', `GL Mapping Error: ${e.message}`, 400);
      }
    }

    // 3. Atomic Transaction for Financial Integrity
    const result = await prisma.$transaction(async (tx: any) => {
      // A. Optimistic Concurrency Control update on Folio
      const updatedFolio = await tx.folio.update({
        where: { 
          id: folio.id, 
          version: folio.version // Ensure no one else modified it
        },
        data: {
          version: { increment: 1 },
          totalPayments: { increment: numericAmount },
          balance: { decrement: numericAmount }
        }
      });
      // B. Create the FolioItem (Financial Event)
      const businessDate = folio.property.businessDate || getPropertyBusinessDate(folio.property.timezone);
      const folioItem = await tx.folioItem.create({
        data: {
          folioId: folio.id,
          businessDate,
          type: 'PAYMENT',
          source: method === 'POS' ? 'POS' : 'MANUAL',
          description: `Payment - ${method}`,
          quantity: 1,
          unitAmount: -numericAmount, // Payments reduce the balance
          amount: -numericAmount,
          currency: currency,
          baseAmount: -numericAmount,
          postedBy: session.user.id
        }
      });
      // Generate Receipt Number: RCPT-YYYY-XXXXXX
      const year = new Date().getFullYear();
      const randomPart = globalThis.crypto.randomUUID().split('-')[0].toUpperCase().slice(0, 6);
      const receiptNumber = `RCPT-${year}-${randomPart}`;
      // C. Create the actual Payment record
      const payment = await tx.payment.create({
        data: {
          folioId: folio.id,
          reservationId: folio.reservationId,
          eventInvoiceId: eventInvoice?.id,
          propertyId: folio.propertyId,
          method: method as any,
          collectionSource,
          amount: numericAmount,
          currency: currency,
          baseAmount: numericAmount,
          status: 'COMPLETED',
          businessDate,
          idempotencyKey,
          receiptNumber: receiptNumber as any,
          providerTransactionId,
          terminalId,
          reference,
          authorizationCode,
          frontdeskSessionId: activeFrontdeskSession?.id,
          receivedBy: session.user.id,
          notes
        } as any
      });
      
      if (activeFrontdeskSession && method === 'CASH' && staff) {
        await tx.cashAccount.update({
          where: { id: activeFrontdeskSession.cashAccountId },
          data: { balance: { increment: numericAmount } },
        });
        await tx.posCashMovement.create({
          data: {
            propertyId: folio.propertyId,
            deviceId: terminalId || 'FRONT_DESK',
            frontdeskSessionId: activeFrontdeskSession.id,
            userId: staff.id,
            amount: numericAmount,
            currency,
            type: 'PAYMENT',
            sourceAccountId: activeFrontdeskSession.cashAccountId,
            destinationAccountId: activeFrontdeskSession.cashAccountId,
            reasonCode: 'FOLIO_PAYMENT',
            receiptReference: reference || payment.receiptNumber,
            operationId: `FD-PAYMENT-${payment.id}`,
            businessDate: activeFrontdeskSession.businessDate
          }
        });
      }

      // 🚨 DOUBLE-ENTRY GL POSTING FOR NON-CASH FOLIO PAYMENTS
      // This is now securely extracted to ensure 100% offline sync parity.
      await FolioPaymentAccountingService.processPaymentAccounting(
        tx,
        payment,
        folio.propertyId,
        folio.property.organizationId,
        session.user.id
      );

      if (eventInvoice) {
        const paidAmount = Number(eventInvoice.paidAmount) + numericAmount;
        await tx.eventInvoice.update({
          where: { id: eventInvoice.id },
          data: { paidAmount, status: paidAmount + 0.01 >= Number(eventInvoice.totalAmount) ? 'PAID' : 'PARTIAL' },
        });
      }

      // D. Write Atomic Audit Log
      await tx.auditLog.create({
        data: {
          organizationId: folio.property.organizationId,
          propertyId: folio.propertyId,
          userId: session.user.id,
          userEmail: session.user.email,
          userRole: (session.user as any).role || 'STAFF',
          action: 'PAYMENT_COMPLETED',
          resource: 'Folio',
          resourceId: folio.id,
          previousValue: {
            balance: currentBalance,
            totalPayments: Number(folio.totalPayments)
          },
          newValue: {
            balance: Number(updatedFolio.balance),
            totalPayments: Number(updatedFolio.totalPayments),
            paymentId: payment.id,
            amount: numericAmount,
            method,
            nightAuditOverrideReason: overrideReason
          },
          ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
          userAgent: req.headers.get('user-agent') || 'Unknown',
          requestId: req.headers.get('x-request-id') || crypto.randomUUID(),
        }
      });
      return { payment, updatedFolio };
    });
    // Fire notification for the payment (fire and forget)
    NotificationEngine.emit({
      type: 'PAYMENT_RECEIVED',
      organizationId: folio.property.organizationId,
      propertyId: folio.propertyId,
      entityType: 'folio',
      entityId: folio.id,
      metadata: {
        amount: numericAmount,
        currency,
        method,
      },
      idempotencyKey: `payment_received_${result.payment.id}`,
    }).catch(err => console.error('[NotificationEngine] Failed to emit payment notification:', err));
    return successResponse(result, 201);
  } catch (err: any) {
    console.error('[Payments POST]', err);
    // Handle Prisma concurrency failure
    if (err.code === 'P2025') {
      return errorResponse('CONFLICT', 'The folio was modified by another transaction. Please refresh and try again.', 409);
    }
    // Handle Unique Constraint (Idempotency) if hit concurrently during transaction
    if (err.code === 'P2002') {
      return errorResponse('CONFLICT', 'A payment with this idempotency key is already processing.', 409);
    }
    return errorResponse('INTERNAL_ERROR', 'Unexpected error processing payment', 500);
  }
}
