import { NextResponse } from 'next/server';
import { requireOrganizationContext } from '@/lib/organization-access';
import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/api-response';
import prisma from '@hotel-pms/db';
import { resolveUser } from '@/lib/resolve-user';
import { PosPaymentAccountingService } from '@/lib/services/pos-payment-accounting-service';
import { InventoryService } from '@/lib/inventory/InventoryService';

export async function GET(req: NextRequest) {
  try {
    const user = await resolveUser(req);
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);

    const { searchParams } = req.nextUrl;
    const propertyId = searchParams.get('propertyId');
    const businessDate = searchParams.get('businessDate');
    const status = searchParams.get('status');

    if (!propertyId) return errorResponse('BAD_REQUEST', 'Missing propertyId', 400);
    
    const ctx = await requireOrganizationContext(user.id);
    if (!ctx.propertyIds.includes(propertyId)) return errorResponse('FORBIDDEN', 'Forbidden', 403);

    const whereClause: any = { propertyId };
    if (businessDate) whereClause.businessDate = new Date(businessDate);
    if (status) whereClause.status = status;

    const records = await prisma.complimentaryRecord.findMany({
      where: whereClause,
      include: {
        operator: { select: { firstName: true, lastName: true } },
        staff: { select: { firstName: true, lastName: true } },
        acknowledgedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' }
    });

    return successResponse({ records });
  } catch (err: any) {
    console.error('[Complimentary GET]', err);
    return errorResponse('INTERNAL_ERROR', err.message, 500);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await resolveUser(req);
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);

    const body = await req.json();
    const { id, propertyId, status, rejectionReason, nightAuditorId } = body;

    if (!id || !propertyId || !status) return errorResponse('BAD_REQUEST', 'Missing required fields', 400);

    const ctx = await requireOrganizationContext(user.id);
    if (!ctx.propertyIds.includes(propertyId)) return errorResponse('FORBIDDEN', 'Forbidden', 403);
    if (!['NIGHT_AUDITOR', 'GENERAL_CASHIER', 'ACCOUNTANT', 'FINANCE_MANAGER', 'GENERAL_MANAGER', 'MANAGER', 'DIRECTOR', 'ADMIN', 'CEO', 'SUPER_ADMIN'].includes(user.role) && !user.isSuperAdmin) return errorResponse('FORBIDDEN', 'Management or financial-control approval is required', 403);
    if (!['VERIFIED', 'UNRESOLVED', 'REVERSED'].includes(status)) return errorResponse('BAD_REQUEST', 'Invalid complimentary status', 400);
    const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { organizationId: true } });
    const auditor = await prisma.staff.findFirst({ where: { userId: user.id, organizationId: property?.organizationId, isActive: true }, select: { id: true } });
    if (!auditor) return errorResponse('FORBIDDEN', 'Authenticated user has no active staff profile', 403);

    const record = await prisma.$transaction(async (tx) => {
      const updated = await tx.complimentaryRecord.update({
        where: { id, propertyId },
        data: {
          status,
          rejectionReason: rejectionReason || null,
          approverId: status === 'VERIFIED' ? auditor.id : null,
          nightAuditorId: status === 'VERIFIED' ? auditor.id : null,
          verifiedAt: status === 'VERIFIED' ? new Date() : null,
        },
        include: {
          operator: { select: { firstName: true, lastName: true } },
          staff: { select: { firstName: true, lastName: true } },
        }
      });

      // An offline checkout can post the day-use charge before the
      // complimentary record reaches Night Audit. Approval must reconcile
      // that already-posted charge instead of waiting for a second room
      // charge or leaving the guest with a payable balance.
      if (status === 'VERIFIED' && updated.sourceModule === 'FRONT_DESK' && updated.roomId && updated.guestId) {
        const reservationRoom = await tx.reservationRoom.findFirst({
          where: {
            roomId: updated.roomId,
            status: { not: 'CANCELLED' },
            checkIn: { lte: updated.businessDate },
            checkOut: { gt: updated.businessDate },
            reservation: { propertyId, primaryGuestId: updated.guestId },
          },
          select: { reservationId: true },
        });

        if (reservationRoom) {
          const folio = await tx.folio.findFirst({
            where: { propertyId, reservationId: reservationRoom.reservationId, status: { in: ['OPEN', 'CLOSED'] } },
            orderBy: { createdAt: 'asc' },
            select: { id: true, currency: true, balance: true, reservationId: true },
          });
          if (folio) {
            const chargeKey = `COMPLIMENTARY_RECONCILIATION:${updated.id}`;
            const existingConcession = await tx.folioItem.findFirst({
              where: { operationId: chargeKey, voidedAt: null },
              select: { id: true },
            });
            if (!existingConcession) {
              const postedCharges = await tx.folioItem.aggregate({
                where: {
                  folioId: folio.id,
                  reservationId: reservationRoom.reservationId,
                  businessDate: updated.businessDate,
                  source: 'DAY_USE_ROOM_CHARGE',
                  type: { in: ['CHARGE', 'TAX'] },
                  voidedAt: null,
                },
                _sum: { amount: true },
              });
              const postedAmount = Math.max(0, Number(postedCharges._sum.amount || 0));
              if (postedAmount > 0.01) {
                const concession = await tx.folioItem.create({
                  data: {
                    folioId: folio.id,
                    businessDate: updated.businessDate,
                    type: 'COMPLIMENTARY',
                    source: 'DAY_USE_ROOM_CHARGE',
                    revenueCategory: 'ROOM',
                    description: `Approved complimentary reconciliation for ${updated.businessDate.toISOString().slice(0, 10)}`,
                    quantity: 1,
                    unitAmount: -postedAmount,
                    amount: -postedAmount,
                    baseAmount: -postedAmount,
                    currency: folio.currency || 'NGN',
                    postedBy: auditor.id,
                    operationId: chargeKey,
                    reservationId: reservationRoom.reservationId,
                    guestId: updated.guestId,
                    discountApprovalId: updated.id,
                  },
                });
                await tx.folio.update({
                  where: { id: folio.id },
                  data: {
                    totalCharges: { decrement: postedAmount },
                    balance: { decrement: postedAmount },
                  },
                });
                await tx.complimentaryRecord.update({
                  where: { id: updated.id },
                  data: { folioItemId: concession.id },
                });
                await tx.financialAuditLog.create({
                  data: {
                    operationId: chargeKey,
                    approvalId: updated.id,
                    propertyId,
                    reservationId: reservationRoom.reservationId,
                    folioId: folio.id,
                    guestId: updated.guestId,
                    amount: postedAmount,
                    currency: folio.currency || 'NGN',
                    operatorId: updated.operatorId,
                    approverId: auditor.id,
                    approvedAt: new Date(),
                    businessDate: updated.businessDate,
                    operationType: 'COMPLIMENTARY_RECONCILIATION',
                    reason: 'Approved complimentary reservation reconciled against an offline day-use charge',
                    balanceBefore: folio.balance,
                    balanceAfter: Number(folio.balance) - postedAmount,
                    approvalStatus: 'APPROVED',
                    idempotencyKey: `audit:${chargeKey}`,
                    metadata: { source: 'COMPLIMENTARY_APPROVAL', complimentaryRecordId: updated.id },
                  },
                });
              }
            }
          }
        }
      }

      return updated;
    });

    if (status === 'VERIFIED' && record.settlementType === 'STAFF_PAY_LATER' && record.staffId && Number(record.staffLiability) > 0) {
      await prisma.staffReceivable.upsert({
        where: { operationId: `STAFF_COMP_${record.id}` },
        create: {
          propertyId,
          staffId: record.staffId,
          reference: `STAFF-COMP-${record.id}`,
          originalAmount: record.staffLiability,
          outstanding: record.staffLiability,
          sourceId: record.id,
          operationId: `STAFF_COMP_${record.id}`,
        },
        update: {},
      });
    }

    // Pay-later POS concessions are not payments until this control decision.
    // Approval atomically confirms the payment, posts accounting/inventory,
    // and closes the order.
    if (status === 'VERIFIED' && record.posOrderId) {
      await prisma.$transaction(async (tx) => {
        const pendingPayment = await tx.posPayment.findFirst({
          where: { orderId: record.posOrderId!, method: 'COMPLIMENTARY', status: 'PENDING' },
          orderBy: { createdAt: 'desc' },
        });
        if (!pendingPayment) return;
        const order = await tx.posOrder.findUnique({
          where: { id: record.posOrderId! },
          include: {
            property: { select: { organizationId: true } },
            outlet: { select: { type: true } },
            items: { include: { product: { include: { category: true } } } },
          },
        });
        if (!order) throw new Error('POS order linked to complimentary record was not found.');
        const confirmedPayment = await tx.posPayment.update({
          where: { id: pendingPayment.id },
          data: { status: 'CONFIRMED', paidAt: new Date() },
        });
        await PosPaymentAccountingService.processPaymentAccounting(tx, confirmedPayment, order as any, record.approverId || record.nightAuditorId || null);
        await InventoryService.commitSaleInTransaction(tx, order.id, record.approverId || record.nightAuditorId || 'system', `op_sale_${order.id}_${confirmedPayment.id}`);
        await tx.posOrder.update({
          where: { id: order.id },
          data: { status: 'CLOSED', paymentStatus: 'PAID', closedAt: new Date() },
        });
        if (order.tableId) {
          await tx.posTable.update({ where: { id: order.tableId }, data: { currentOrderId: null } });
        }
      });
    }

    // A rejection must never become a completed payment. Void the pending
    // pay-later payment and the associated POS order. UNRESOLVED intentionally
    // remains pending until a reviewer makes a decision.
    if (status === 'REVERSED' && record.posOrderId) {
      await prisma.$transaction(async (tx) => {
        await tx.posPayment.updateMany({
          where: { orderId: record.posOrderId!, method: 'COMPLIMENTARY', status: 'PENDING' },
          data: { status: 'VOIDED' },
        });
        const confirmed = await tx.posPayment.aggregate({
          where: { orderId: record.posOrderId!, status: { in: ['CONFIRMED', 'PAID'] } },
          _sum: { amount: true },
        });
        const order = await tx.posOrder.findUnique({
          where: { id: record.posOrderId! },
          select: { notes: true, tableId: true },
        });
        const rejectionNote = `Complimentary request rejected${rejectionReason ? `: ${rejectionReason}` : ''}`;
        await tx.posOrder.update({
          where: { id: record.posOrderId! },
          data: {
            paymentStatus: Number(confirmed._sum.amount || 0) > 0 ? 'PARTIALLY_PAID' : 'UNPAID',
            status: 'VOIDED',
            closedAt: null,
            notes: order?.notes ? `${order.notes}\n${rejectionNote}` : rejectionNote,
          },
        });
        // A rejected pay-later concession cannot keep the table reserved.
        // Guard the update so a later order cannot be displaced if the table
        // was reassigned while the approval was pending.
        if (order?.tableId) {
          await tx.posTable.updateMany({
            where: { id: order.tableId, currentOrderId: record.posOrderId! },
            data: { currentOrderId: null },
          });
        }
      });
    }

    return successResponse({ record });
  } catch (err: any) {
    console.error('[Complimentary PATCH]', err);
    return errorResponse('INTERNAL_ERROR', err.message, 500);
  }
}
