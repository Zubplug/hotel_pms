import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { resolveUser } from '@/lib/resolve-user';

export const dynamic = 'force-dynamic';

const ACCESS_ROLES = new Set(['ACCOUNTANT', 'GENERAL_MANAGER', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'CASHIER', 'FRONT_DESK_CASHIER', 'NIGHT_AUDITOR', 'MANAGER', 'DIRECTOR', 'HOTEL_MANAGER', 'CEO', 'SUPER_ADMIN', 'ADMIN']);

export async function GET(req: NextRequest) {
  const user = await resolveUser(req);
  if (!user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  if (!user.isSuperAdmin && !ACCESS_ROLES.has(user.role)) return NextResponse.json({ error: 'Approval center access required' }, { status: 403 });

  const propertyFilter = { propertyId: { in: user.allowedProperties } };
  const [priceApprovalsRaw, refunds, refundApprovals, eventInvoicesRaw, stockTransfers, purchaseOrders, corporateApprovals, accountDeletionRequests, paymentCorrectionsRaw, emergencyCheckoutApprovals, skipperCheckoutApprovals, reinstatementApprovals, guestFolioTransferApprovals, guestCreditApplicationApprovals, staffComplimentaryRecords, frontdeskSessionRecoveries, stayTimingConcessionApprovals, guestServiceConcessionApprovals, guestAlertChangeApprovals] = await Promise.all([
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: { in: ['POS_PRICE_CHANGE', 'POS_MENU_CREATE', 'POS_MODIFIER_CREATE', 'POS_MODIFIER_UPDATE'] }, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.refundRequest.findMany({
      // The approval center is only for refunds that still require a decision.
      // Completed/failed/rejected refunds remain in refund history and must not
      // reappear as actionable approval work.
      where: { ...propertyFilter, status: 'PENDING_APPROVAL' },
      select: {
        id: true, propertyId: true, requestedById: true, requestedAmount: true, approvedAmount: true,
        currency: true, category: true, reason: true, status: true, createdAt: true, updatedAt: true,
        requestedMethod: true, approvedMethod: true, currentApprovalStep: true, currentApproverId: true,
        approvalRoleId: true,
        reservation: {
          select: {
            confirmationNumber: true, status: true, checkIn: true, checkOut: true, adults: true, children: true,
            currency: true, ratePlanSnapshot: true,
            primaryGuest: { select: { firstName: true, lastName: true, email: true, phone: true } },
            property: { select: { name: true, code: true } },
            reservationRooms: { where: { status: { not: 'CANCELLED' } }, select: { room: { select: { number: true, roomType: { select: { name: true } } } } } },
          },
        },
        payment: { select: { amount: true, status: true, provider: true, providerTransactionId: true, method: true, currency: true } },
      },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({ where: { ...propertyFilter, type: 'REFUND' }, select: { id: true, status: true, details: true, createdAt: true } }),
    prisma.eventInvoice.findMany({
      where: { OR: [{ event: { propertyId: { in: user.allowedProperties } } }, { propertyId: { in: user.allowedProperties } }], workflowStatus: { in: ['SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED'] } },
      include: { event: { include: { guest: true, corporateAccount: true } }, cityLedgerAccount: true, leaseBillingSchedule: { include: { leaseContract: { include: { hall: true, corporateAccount: true } } } }, items: true },
      orderBy: { updatedAt: 'desc' }, take: 200,
    }),
    prisma.stockTransfer.findMany({
      where: { 
        propertyId: { in: user.allowedProperties },
        OR: [{ status: 'PENDING_APPROVAL' }, { status: 'ISSUED' }]
      },
      include: { fromWarehouse: { select: { name: true } }, toWarehouse: { select: { name: true, posOutletId: true } }, items: { include: { stockItem: true } } },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.purchaseOrder.findMany({
      where: {
        ...propertyFilter,
        status: 'SUBMITTED',
      },
      include: {
        property: { select: { name: true } },
        supplier: { select: { name: true, contactName: true, phone: true, email: true } },
        items: true,
      },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'CORPORATE_CONTRACT', status: 'PENDING' },
      orderBy: { createdAt: 'desc' }, take: 100,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'ACCOUNT_DELETION', status: { in: ['PENDING', 'APPROVED'] } },
      orderBy: { createdAt: 'desc' }, take: 100,
    }),
    prisma.paymentCorrection.findMany({
      where: { ...propertyFilter, status: 'REQUESTED' },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'FRONTDESK_EMERGENCY_CHECKOUT', status: 'PENDING' },
      orderBy: { createdAt: 'desc' }, take: 100,
    }),
    prisma.approvalRequest.findMany({
      // Keep approved-but-not-applied requests visible. Approval and financial
      // execution are separate so a transient failure cannot hide work that
      // still needs a safe retry.
      where: {
        ...propertyFilter,
        type: 'SKIPPER_CHECKOUT',
        OR: [
          { status: 'PENDING' },
          { status: 'APPROVED', executionStatus: { in: ['NOT_APPLIED', 'FAILED'] } },
        ],
      },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'RESERVATION_REINSTATEMENT', status: 'PENDING' },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      where: {
        ...propertyFilter,
        type: 'GUEST_FOLIO_TRANSFER',
        OR: [
          { status: 'PENDING' },
          { status: 'APPROVED', executionStatus: { in: ['NOT_APPLIED', 'APPLYING', 'FAILED'] } },
        ],
      },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'GUEST_CREDIT_APPLICATION', OR: [{ status: 'PENDING' }, { status: 'APPROVED', executionStatus: { in: ['NOT_APPLIED', 'APPLYING', 'FAILED'] } }] },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.complimentaryRecord.findMany({
      where: { ...propertyFilter, sourceModule: 'POS', beneficiaryType: 'STAFF', status: 'PENDING_NIGHT_AUDIT' },
      include: {
        operator: { select: { firstName: true, lastName: true } },
        staff: { select: { firstName: true, lastName: true } },
        acknowledgedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      // Keep approved requests visible until the terminal applies them, so
      // managers can see that the shift is waiting for the next sync.
      where: {
        ...propertyFilter,
        type: 'FRONTDESK_SESSION_OPEN_RECOVERY',
        OR: [
          { status: 'PENDING' },
          { status: 'APPROVED', executionStatus: { in: ['NOT_APPLIED', 'APPLYING'] } },
        ],
      },
      orderBy: { createdAt: 'desc' }, take: 100,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'STAY_TIMING_CONCESSION', status: 'PENDING' },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'GUEST_SERVICE_CONCESSION', status: 'PENDING' },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
    prisma.approvalRequest.findMany({
      where: { ...propertyFilter, type: 'GUEST_ALERT_CHANGE', status: 'PENDING' },
      orderBy: { createdAt: 'desc' }, take: 200,
    }),
  ]);

  const correctionPaymentIds = paymentCorrectionsRaw.map((correction) => correction.originalPaymentId);
  const correctionPayments = correctionPaymentIds.length
    ? await prisma.payment.findMany({
        where: { id: { in: correctionPaymentIds } },
        select: {
          id: true, amount: true, currency: true, method: true, status: true, reference: true,
          createdAt: true, reservationId: true, folioId: true,
          reservation: {
            select: {
              confirmationNumber: true,
              primaryGuest: { select: { firstName: true, lastName: true } },
              reservationRooms: { where: { status: { not: 'CANCELLED' } }, select: { room: { select: { number: true } } } },
            },
          },
          folio: { select: { id: true, status: true } },
        },
      })
    : [];
  const correctionPaymentById = new Map(correctionPayments.map((payment) => [payment.id, payment]));
  const paymentCorrections = paymentCorrectionsRaw.map((correction) => ({
    ...correction,
    amount: Number(correction.amount),
    correctedAmount: Number(correction.correctedAmount),
    originalPayment: correctionPaymentById.get(correction.originalPaymentId) || null,
  }));

  // Return the full property-scoped workflow to every authorised approval
  // centre.  The current stage is visibility metadata; approval authority is
  // still enforced by the action routes and the UI only enables the assigned
  // audience's controls.
  const corporateContracts = corporateApprovals.map((approval) => ({
    ...approval,
    approval,
    contractId: (approval.details as { contractId?: string } | null)?.contractId || null,
    approvalStage: (approval.details as { stage?: string } | null)?.stage || 'GENERAL_CASHIER_REVIEW',
  }));
  const accountDeletions = accountDeletionRequests.filter((approval) => approval.status === 'PENDING' || (approval.details as { deletionStatus?: string } | null)?.deletionStatus === 'AWAITING_DATA_REVIEW').map((approval) => ({
    ...approval,
    approval,
    approvalStage: (approval.details as { stage?: string } | null)?.stage || 'PROPERTY_MANAGER_REVIEW',
  }));
  const emergencyCheckouts = emergencyCheckoutApprovals.map((approval) => ({ ...approval, approval, approvalStage: (approval.details as { stage?: string } | null)?.stage || 'MANAGEMENT_REVIEW' }));
  const priceApprovals = priceApprovalsRaw.map((approval) => ({
    ...approval,
    approvalStage: (approval.details as { stage?: string } | null)?.stage || 'WORKFLOW',
  }));
  const eventInvoices = eventInvoicesRaw;
  const stockItemIds = [...new Set(purchaseOrders.flatMap((purchaseOrder) => purchaseOrder.items.map((item) => item.stockItemId).filter((id): id is string => Boolean(id))))];
  const stockItems = stockItemIds.length ? await prisma.stockItem.findMany({ where: { id: { in: stockItemIds } }, select: { id: true, name: true, baseUnit: true } }) : [];
  const stockItemById = new Map(stockItems.map((item) => [item.id, item]));
  const purchaseOrdersWithStockItems = purchaseOrders.map((purchaseOrder) => ({
    ...purchaseOrder,
    items: purchaseOrder.items.map((item) => ({ ...item, stockItem: item.stockItemId ? stockItemById.get(item.stockItemId) || null : null })),
  }));
  const complimentaryOrderIds = staffComplimentaryRecords.map((record) => record.posOrderId).filter((id): id is string => Boolean(id));
  const complimentaryOrders = complimentaryOrderIds.length ? await prisma.posOrder.findMany({
    where: { id: { in: complimentaryOrderIds } },
    select: { id: true, orderNumber: true, total: true, businessDate: true, outlet: { select: { name: true, type: true } } },
  }) : [];
  const complimentaryOrderById = new Map(complimentaryOrders.map((order) => [order.id, order]));
  const staffComplimentaryApprovals = staffComplimentaryRecords.map((record) => ({
    ...record,
    grossAmount: Number(record.grossAmount),
    complAmount: Number(record.complAmount),
    netAmount: Number(record.netAmount),
    staffLiability: Number(record.staffLiability),
    posOrder: record.posOrderId ? complimentaryOrderById.get(record.posOrderId) || null : null,
  }));
  const refundApprovalByRequest = new Map<string, (typeof refundApprovals)[number]>();
  for (const approval of refundApprovals.sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || b.createdAt.getTime() - a.createdAt.getTime())) {
    const refundRequestId = String((approval.details as { refundRequestId?: string } | null)?.refundRequestId || '');
    if (refundRequestId && !refundApprovalByRequest.has(refundRequestId)) refundApprovalByRequest.set(refundRequestId, approval);
  }
  const scopedRefunds = refunds.filter((refund) => {
    const approval = refundApprovalByRequest.get(refund.id);
    const details = (approval?.details || {}) as { approverId?: string; approverRoleId?: string; stage?: string; stepOrder?: number };
    const stage = details.stage || (refund.currentApprovalStep <= 1 ? 'GENERAL_CASHIER_REVIEW' : refund.currentApprovalStep === 2 ? 'ACCOUNTANT_REVIEW' : 'MANAGEMENT_REVIEW');
    // Older refund requests were created before the three-stage routing was
    // introduced and may contain a legacy manager assignment at step 1. Treat
    // those requests as unassigned cashier-stage work so they are not stranded.
    const assigned = stage === 'MANAGEMENT_REVIEW' || stage === 'MANAGER_REVIEW' || !details.stage || !details.approverId || details.approverId === user.id;
    // Keep every authorised department aware of the request.  The stage and
    // assignment are returned to the UI for visibility; the decision route
    // remains the authority that accepts or rejects the action.
    return true;
  });

  return NextResponse.json({
    data: {
      priceApprovals,
      refunds: scopedRefunds.map((item) => {
        const approval = refundApprovalByRequest.get(item.id);
        const details = (approval?.details || {}) as { stage?: string };
        const approvalStage = details.stage || (item.currentApprovalStep <= 1 ? 'GENERAL_CASHIER_REVIEW' : item.currentApprovalStep === 2 ? 'ACCOUNTANT_REVIEW' : 'MANAGEMENT_REVIEW');
        return {
          ...item,
          requestedAmount: Number(item.requestedAmount),
          approvedAmount: item.approvedAmount == null ? null : Number(item.approvedAmount),
          payment: item.payment ? { ...item.payment, amount: Number(item.payment.amount) } : null,
          approvalStage,
          approval: approval || null,
        };
      }),
      eventInvoices,
      stockTransfers,
      purchaseOrders: purchaseOrdersWithStockItems,
      corporateContracts,
      accountDeletions,
      emergencyCheckouts,
      skipperCheckouts: skipperCheckoutApprovals.map((approval) => ({
        ...approval,
        amount: approval.amount == null ? null : Number(approval.amount),
        approvalStage: 'ANY_APPROVED',
      })),
      reinstatementApprovals: reinstatementApprovals.map((approval) => ({ ...approval, approval: approval, approvalStage: 'ANY_APPROVED' })),
      stayTimingConcessions: stayTimingConcessionApprovals.map((approval) => ({
        ...approval,
        amount: approval.amount == null ? null : Number(approval.amount),
        approvalStage: 'ANY_APPROVED',
      })),
      guestServiceConcessions: guestServiceConcessionApprovals.map((approval) => ({
        ...approval,
        amount: approval.amount == null ? null : Number(approval.amount),
        approvalStage: 'ANY_APPROVED',
      })),
      guestAlertChanges: guestAlertChangeApprovals.map((approval) => ({
        ...approval,
        approvalStage: 'ANY_APPROVED',
      })),
      guestFolioTransfers: guestFolioTransferApprovals.map((approval) => ({ ...approval, approvalStage: 'ANY_APPROVED' })),
      guestCreditApplications: guestCreditApplicationApprovals.map((approval) => ({ ...approval, approvalStage: 'ANY_APPROVED' })),
      staffComplimentaryApprovals,
      frontdeskSessionRecoveries: frontdeskSessionRecoveries.map((approval) => ({ ...approval, approval, approvalStage: 'MANAGEMENT_REVIEW' })),
      paymentCorrections,
      role: user.role,
    },
  });
}
