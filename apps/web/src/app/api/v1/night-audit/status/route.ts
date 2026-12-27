import { NextResponse } from 'next/server';
import { requireOrganizationContext } from '@/lib/organization-access';
import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/api-response';
import { resolveUser } from '@/lib/resolve-user';
import { assertPropertyAccess } from '@/lib/property-access';
import prisma from '@hotel-pms/db';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { getOperationalReview, getSystemIntegrity, getFinancialAudit, getCashReconciliation, getFnbControl } from '@/lib/night-audit-service';
import { activeOccupancyWhere } from '@/lib/room-occupancy';

export async function GET(req: NextRequest) {
  try {
    // Use the shared resolver directly so mobile Bearer JWTs and web
    // sessions follow the same authentication path as the other APIs.
    // The previous auth()-first branch could bypass mobile token resolution
    // and return 401 even though /api/mobile/v1/me was authenticated.
    const user = await resolveUser(req);
    
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);

    const userRole = user.role;
    const ALLOWED_ROLES = ['NIGHT_AUDITOR', 'ACCOUNTANT', 'MANAGER', 'HOTEL_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'CEO', 'GENERAL_MANAGER', 'DIRECTOR', 'FINANCE_MANAGER', 'GENERAL_CASHIER', 'FRONT_DESK_SUPERVISOR'];
    if (!ALLOWED_ROLES.includes(userRole)) {
      return errorResponse('FORBIDDEN', 'Insufficient permissions to view night audit status', 403);
    }

    const { searchParams } = req.nextUrl;
    const propertyId = searchParams.get('propertyId');

    if (!propertyId) return errorResponse('BAD_REQUEST', 'Missing propertyId', 400);
    const organizationContext = await requireOrganizationContext(user.id);
    if (!organizationContext.propertyIds.includes(propertyId)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { id: true, name: true, businessDate: true, timezone: true, auditStatus: true, lastAuditAt: true, baseCurrency: true, requireAuditAcknowledgements: true }
    });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const businessDate = property.businessDate ?? getPropertyBusinessDate(property.timezone);
    // Normalise to a plain YYYY-MM-DD string so the mobile client always receives
    // a predictable format regardless of whether Prisma returned a Date or string.
    const bDate: any = businessDate;
    const businessDateStr = bDate instanceof Date
      ? bDate.toISOString().slice(0, 10)
      : (typeof bDate === 'string' ? bDate.slice(0, 10) : String(bDate).slice(0, 10));
    const localToday = getPropertyBusinessDate(property.timezone);
    const [currentAudit, activeAudit, lastCompletedAudit] = await Promise.all([
      prisma.nightAudit.findUnique({ 
        where: { propertyId_businessDate: { propertyId, businessDate } },
        include: {
          acknowledgements: true,
          closePackage: true,
          journalEntries: { where: { status: 'POSTED', isReversed: false }, select: { id: true } },
        }
      }),
      prisma.nightAudit.findFirst({
        where: { propertyId, status: { in: ['IN_PROGRESS', 'POSTING'] } },
        orderBy: { startedAt: 'desc' }
      }),
      prisma.nightAudit.findFirst({
        where: { propertyId, status: { in: ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'] } },
        orderBy: [{ businessDate: 'desc' }, { completedAt: 'desc' }],
        include: { financialSnapshot: true },
      }),
    ]);
    const activeAuditIsStale = Boolean(
      activeAudit?.updatedAt && activeAudit.updatedAt.getTime() < Date.now() - 10 * 60 * 1000
    );

    const auditStaffIds = [currentAudit?.runBy, activeAudit?.runBy, lastCompletedAudit?.runBy].filter((id): id is string => Boolean(id));
    const auditStaff = auditStaffIds.length
      ? await prisma.staff.findMany({
          where: { id: { in: auditStaffIds } },
          select: { id: true, firstName: true, lastName: true, position: true },
        })
      : [];
    const auditStaffMap = new Map(auditStaff.map((staff) => [staff.id, staff]));
    const withAuditOwner = (audit: any) => audit ? {
      ...audit,
      runByStaff: audit.runBy ? auditStaffMap.get(audit.runBy) || null : null,
    } : audit;

    // Run all checks in parallel for maximum performance
    const [operational, system, financial, cash, fnb] = await Promise.all([
      getOperationalReview(organizationContext, propertyId),
      getSystemIntegrity(organizationContext, propertyId),
      getFinancialAudit(organizationContext, propertyId),
      getCashReconciliation(organizationContext, propertyId),
      getFnbControl(organizationContext, propertyId)
    ]);

    const trendStart = new Date(businessDate);
    trendStart.setUTCDate(trendStart.getUTCDate() - 6);
    const [rooms, inHouseGuests, charges, payments, latePostings, sessions, trend, activityFeed, financialSnapshot, journalTotals, accountingPeriod, transactionExceptions, refundTotals, folioActivity, posOrdersForAnalytics, representedPosFolioItems] = await Promise.all([
      prisma.room.findMany({ where: { propertyId, isActive: true, deletedAt: null }, select: { status: true } }),
      prisma.reservation.count({
        where: {
          propertyId,
          status: 'CHECKED_IN',
          reservationRooms: { some: activeOccupancyWhere(propertyId) },
        }
      }),
      prisma.folioItem.aggregate({ where: { folio: { propertyId }, businessDate, type: 'CHARGE', voidedAt: null }, _sum: { amount: true } }),
      prisma.folioItem.aggregate({ where: { folio: { propertyId }, businessDate, type: { in: ['PAYMENT', 'REFUND'] }, voidedAt: null }, _sum: { amount: true } }),
      prisma.folioItem.count({ where: { folio: { propertyId }, businessDate, isLatePosting: true, voidedAt: null } }),
      prisma.posSession.aggregate({ where: { propertyId, businessDate }, _sum: { variance: true } }),
      prisma.nightAudit.findMany({ 
        where: { propertyId, status: { in: ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'] }, businessDate: { gte: trendStart, lte: businessDate } },
        orderBy: { businessDate: 'asc' }, 
        take: 7, 
        select: { 
          id: true,
          businessDate: true, 
          totalRevenue: true, 
          occupancy: true, 
          adr: true, 
          revpar: true,
          financialSnapshot: true,
          closePackage: { select: { controlSummary: true } },
        } 
      }),
      (async () => {
        const bd = bDate instanceof Date ? bDate : new Date(businessDate);
        const [dbEvents, voidItems, exceptions, posSessions] = await Promise.all([
          prisma.hotelActivityEvent.findMany({ where: { propertyId, businessDate: bd }, orderBy: { occurredAt: 'desc' }, take: 100 }),
          prisma.folioItem.findMany({ where: { folio: { propertyId }, businessDate: bd, voidedAt: { not: null } }, select: { id: true, voidedAt: true, voidReason: true, description: true, amount: true, currency: true, type: true }, take: 20, orderBy: { voidedAt: 'desc' } }),
          prisma.transactionException.findMany({ where: { propertyId, businessDate: bd }, select: { id: true, questionedAt: true, status: true, questionReason: true }, take: 20, orderBy: { questionedAt: 'desc' } }),
          prisma.posSession.findMany({ where: { propertyId, businessDate: bd, status: 'CLOSED' }, select: { id: true, closedAt: true, variance: true, outlet: { select: { name: true } } }, take: 20, orderBy: { closedAt: 'desc' } }),
        ]);

        const events = [...dbEvents];

        for (const v of voidItems) {
          if (v.voidedAt) {
            events.push({
              id: `void-${v.id}`,
              propertyId,
              businessDate: bd,
              occurredAt: v.voidedAt,
              category: 'FINANCIAL',
              eventType: 'VOID',
              actorName: 'System',
              title: `${v.type} Voided`,
              description: v.voidReason || `Voided: ${v.description}`,
              amount: Number(v.amount),
              currency: v.currency,
              severity: 'WARNING',
            } as any);
          }
        }

        for (const e of exceptions) {
          events.push({
            id: `exc-${e.id}`,
            propertyId,
            businessDate: bd,
            occurredAt: e.questionedAt,
            category: 'FINANCIAL',
            eventType: 'EXCEPTION',
            actorName: 'System',
            title: `Exception: ${e.status}`,
            description: e.questionReason,
            amount: 0,
            currency: property.baseCurrency,
            severity: 'WARNING',
          } as any);
        }

        for (const s of posSessions) {
          if (s.closedAt) {
            events.push({
              id: `sess-${s.id}`,
              propertyId,
              businessDate: bd,
              occurredAt: s.closedAt,
              category: 'FRONT_DESK',
              eventType: 'SESSION_CLOSED',
              actorName: s.outlet?.name || 'POS',
              title: 'POS Session Closed',
              description: `Session closed with ${Number(s.variance) !== 0 ? 'a variance of ' + Number(s.variance) : 'no variance'}.`,
              amount: Number(s.variance),
              currency: property.baseCurrency,
              severity: Number(s.variance) !== 0 ? 'WARNING' : 'INFO',
            } as any);
          }
        }

        return events.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime()).slice(0, 100);
      })(),
      currentAudit ? prisma.nightAuditFinancialSnapshot.findUnique({ where: { nightAuditId: currentAudit.id } }) : Promise.resolve(null),
      prisma.journalEntry.aggregate({
        where: { propertyId, ...(currentAudit ? { nightAuditId: currentAudit.id } : { entryDate: businessDate }), status: 'POSTED', isReversed: false },
        _sum: { totalDebit: true, totalCredit: true },
        _count: { id: true },
      }),
      prisma.accountingPeriod.findFirst({
        where: { propertyId, periodStart: { lte: businessDate }, periodEnd: { gte: businessDate } },
        select: { id: true, name: true, status: true, periodStart: true, periodEnd: true },
      }),
      prisma.transactionException.count({
        where: { propertyId, businessDate, status: { in: ['OPEN', 'PENDING_APPROVAL'] } },
      }),
      prisma.refund.aggregate({
        where: { propertyId, businessDate, status: 'COMPLETED' },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.folioItem.groupBy({
        by: ['type'],
        where: { folio: { propertyId }, businessDate, voidedAt: null },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.posOrder.findMany({
        where: { propertyId, businessDate, status: 'CLOSED', paymentStatus: 'PAID' },
        select: { id: true, total: true, payments: { where: { status: { in: ['CONFIRMED', 'PAID'] } }, select: { amount: true, method: true } } },
      }),
      prisma.folioItem.findMany({
        where: { folio: { propertyId }, businessDate, type: 'CHARGE', source: 'POS', posTransactionId: { not: null }, voidedAt: null },
        select: { posTransactionId: true },
      })
    ]);

    const representedPosOrderIds = new Set(representedPosFolioItems.map((item) => item.posTransactionId).filter((id): id is string => Boolean(id)));
    const directPosRevenue = posOrdersForAnalytics.reduce((sum, order) => {
      if (representedPosOrderIds.has(order.id)) return sum;
      const complimentary = order.payments
        .filter((payment) => String(payment.method).toUpperCase() === 'COMPLIMENTARY')
        .reduce((paymentSum, payment) => paymentSum + Number(payment.amount || 0), 0);
      return sum + Math.max(0, Number(order.total || 0) - complimentary);
    }, 0);

    const roomAnalysis = rooms.reduce((result: Record<string, number>, room) => {
      result[room.status] = (result[room.status] || 0) + 1;
      return result;
    }, {});

    // Rebuild room revenue from the posting source so legacy room charges
    // incorrectly stored with revenueCategory=OTHER still render as Rooms.
    const trendAuditIds = trend.map((audit) => audit.id).filter(Boolean);
    const roomRevenueByAudit = trendAuditIds.length > 0
      ? await prisma.folioItem.groupBy({
          by: ['nightAuditRunId'],
          where: {
            folio: { propertyId },
            nightAuditRunId: { in: trendAuditIds },
            type: 'CHARGE',
            source: { in: ['ROOM_CHARGE', 'DAY_USE_ROOM_CHARGE'] },
            voidedAt: null,
          },
          _sum: { amount: true },
        })
      : [];
    const roomRevenueMap = new Map(roomRevenueByAudit.map((row) => [row.nightAuditRunId, Number(row._sum.amount || 0)]));
    const normalizedTrend = trend.map((audit) => {
      const sourceRoomRevenue = roomRevenueMap.get(audit.id);
      if (sourceRoomRevenue === undefined) return audit;
      return {
        ...audit,
        financialSnapshot: audit.financialSnapshot
          ? { ...audit.financialSnapshot, roomRevenue: sourceRoomRevenue }
          : audit.financialSnapshot,
      };
    });

    const snapshotTotals = financialSnapshot ? {
      roomRevenue: Number(financialSnapshot.roomRevenue || 0),
      fnbRevenue: Number(financialSnapshot.fnbRevenue || 0),
      poolRevenue: Number((financialSnapshot.paymentTotals as any)?.poolRevenue || 0),
      otherRevenue: Number(financialSnapshot.otherRevenue || 0),
      taxes: Number(financialSnapshot.taxes || 0),
      discounts: Number(financialSnapshot.discounts || 0),
      refunds: Number(financialSnapshot.refunds || 0),
      grossRevenue: Number(financialSnapshot.grossRevenue || 0),
      netRevenue: Number(financialSnapshot.netRevenue || 0),
    } : null;
    const ledgerDifference = Number(journalTotals._sum.totalDebit || 0) - Number(journalTotals._sum.totalCredit || 0);
    // Calculate readiness score
    let blockers = 0;
    let warnings = 0;

    // Operational blockers/warnings
    if (operational.arrivals.length > 0) blockers++;
    if (operational.departures.length > 0) blockers++;
    if (operational.roomReconciliation.some(r => r.issue)) warnings++;

    // System blockers/warnings
    if (system.openPosSessions.length > 0) blockers++;
    if (system.openFrontdeskSessions.length > 0) blockers++;
    if ((system.shiftReviews?.length ?? 0) > 0) blockers++;
    if (system.financialSyncConflicts.length > 0) blockers++;
    if ((system.openPosOrders?.length ?? 0) > 0) blockers++;

    // Financial blockers/warnings
    if (financial.highBalances.length > 0) warnings++;
    if (financial.pendingDiscounts?.length > 0) warnings++;
    if (financial.unverifiedComplimentary?.length > 0) blockers++;
    if (financial.pendingCheckInBypasses?.length > 0) blockers++;
    if (financial.pendingCityLedgerApprovals?.length > 0) blockers++;
    if (financial.pendingGuestFolioTransfers?.length > 0) blockers++;
    if (financial.pendingReinstatementApprovals?.length > 0) blockers++;
    if (financial.pendingStayTimingConcessions?.length > 0) blockers++;
    if (financial.pendingGuestServiceConcessions?.length > 0) blockers++;
    if (financial.emergencyFrontdeskOperations?.length > 0) blockers++;
    if (financial.eventHall?.blockers > 0) blockers++;
    if (financial.guestAmenity?.blockers?.length) blockers++;
    if (financial.guestAmenity?.zeroCostItems?.length) warnings++;
    if (financial.eventHall?.warnings > 0) warnings++;
    
    // Cash blockers/warnings
    // Cash handovers are informational for the auditor and must not prevent close.
    if (cash.cashHandovers.length > 0) warnings++;
    if (cash.unverifiedTransactions.length > 0) blockers++;
    if (cash.bankDeposits.length > 0) warnings++;

    // F&B blockers/warnings
    // F&B checks overlap with the system POS checks for the same records.
    // Count only records not already represented there, avoiding duplicate blockers.
    const systemOrderIds = new Set((system.openPosOrders || []).map((order: any) => order.id));
    const systemSessionIds = new Set((system.openPosSessions || []).map((session: any) => session.id));
    const additionalFnbOpenOrders = fnb.exceptions.openOrders.filter((order: any) => !systemOrderIds.has(order.id));
    const additionalFnbOpenSessions = fnb.exceptions.openSessions.filter((session: any) => !systemSessionIds.has(session.id));
    if (additionalFnbOpenOrders.length > 0) blockers++;
    if (additionalFnbOpenSessions.length > 0) blockers++;
    if (fnb.exceptions.unreviewedVoids.length > 0) warnings++;
    if (fnb.exceptions.cashVarianceSessions.length > 0) warnings++;

    const linkedJournalCount = currentAudit?.journalEntries?.length || 0;
    const balanceProofStatus = (currentAudit?.closePackage?.balanceProof as any)?.status || 'INCOMPLETE';
    const balanceProofHasVariance = balanceProofStatus === 'HAS_VARIANCE';
    const balanceProofIncomplete = balanceProofStatus === 'INCOMPLETE';
    const missingLinkedJournal = currentAudit?.status === 'COMPLETED'
      && Number(financialSnapshot?.grossRevenue || 0) > 0
      && linkedJournalCount === 0;
    const closeStatus = activeAudit
      ? 'IN_PROGRESS'
      : currentAudit?.status === 'FAILED'
        ? 'FAILED'
        : ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'].includes(currentAudit?.status || '')
          ? (blockers > 0 || missingLinkedJournal ? 'CANNOT_CLOSE' : balanceProofHasVariance ? 'HAS_VARIANCE' : transactionExceptions > 0 || balanceProofIncomplete ? 'HAS_UNRESOLVED_EXCEPTIONS' : 'COMPLETED')
        : blockers > 0
            ? 'CANNOT_CLOSE'
            : 'READY';
    const insightCandidates = [
      latePostings > 0 ? { severity: 'MEDIUM', title: 'Late postings detected', detail: `${latePostings} folio item${latePostings === 1 ? '' : 's'} were posted late for this business date.`, metric: latePostings } : null,
      transactionExceptions > 0 ? { severity: 'HIGH', title: 'Financial exceptions remain open', detail: `${transactionExceptions} payment exception${transactionExceptions === 1 ? '' : 's'} require review before close.`, metric: transactionExceptions } : null,
      Number(sessions._sum.variance || 0) !== 0 ? { severity: 'HIGH', title: 'Cashier variance requires attention', detail: `POS session variance totals ${Number(sessions._sum.variance || 0).toLocaleString()}.`, metric: Number(sessions._sum.variance || 0) } : null,
      missingLinkedJournal ? { severity: 'HIGH', title: 'Night Audit journal package is incomplete', detail: 'Revenue was closed, but no posted journal is linked directly to this audit run for drill-down traceability.', metric: 0 } : null,
      balanceProofHasVariance ? { severity: 'HIGH', title: 'Balance proof has variance', detail: 'One or more dated subledger balances do not agree with the expected closing balance.', metric: 0 } : null,
      snapshotTotals && snapshotTotals.grossRevenue > 0 && snapshotTotals.fnbRevenue === 0 ? { severity: 'MEDIUM', title: 'No F&B revenue captured', detail: 'The completed snapshot contains no F&B/POS revenue for this date.', metric: 0 } : null,
      financial.guestAmenity?.blockers?.length ? { severity: 'HIGH', title: 'Guest amenity stock cannot be posted', detail: financial.guestAmenity.blockers.join(' '), metric: financial.guestAmenity.blockers.length } : null,
      financial.guestAmenity?.zeroCostItems?.length ? { severity: 'MEDIUM', title: 'Guest amenity reference costs in use', detail: `${financial.guestAmenity.zeroCostItems.join(', ')} have zero inventory cost; the configured reference cost will be used.`, metric: financial.guestAmenity.zeroCostItems.length } : null,
    ].filter(Boolean);
    
    // Single canonical state field — the UI should branch exclusively on this.
    type AuditState = 'IN_PROGRESS' | 'POSTING' | 'COMPLETED' | 'COMPLETED_WITH_EXCEPTIONS' | 'FAILED' | 'OVERDUE' | 'PENDING';
    const auditState: AuditState =
      activeAudit?.status === 'IN_PROGRESS' ? 'IN_PROGRESS' :
      activeAudit?.status === 'POSTING'     ? 'POSTING' :
      property.auditStatus === 'COMPLETED_WITH_EXCEPTIONS' && businessDate.getTime() > localToday.getTime() ? 'COMPLETED_WITH_EXCEPTIONS' :
      currentAudit?.status === 'COMPLETED_WITH_EXCEPTIONS' ? 'COMPLETED_WITH_EXCEPTIONS' :
      currentAudit?.status === 'COMPLETED'  ? 'COMPLETED' :
      currentAudit?.status === 'FAILED'     ? 'FAILED' :
      businessDate.getTime() > localToday.getTime() ? 'PENDING' :
      businessDate.getTime() < localToday.getTime() ? 'OVERDUE' :
                                              'PENDING';

    // The business date is the unit of work for Night Audit. A completed
    // audit must never be started again, while the next audit becomes
    // available only after the property calendar advances to a new day.
    const currentAuditCompleted = ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'].includes(currentAudit?.status || '');
    const canStartAudit = !activeAudit
      && !currentAuditCompleted
      && businessDate.getTime() < localToday.getTime();
    const auditStartBlockedReason = activeAudit
      ? 'Night Audit is already in progress.'
      : currentAuditCompleted
        ? `Night Audit for ${businessDateStr} is already completed.`
        : businessDate.getTime() >= localToday.getTime()
          ? `Night Audit becomes available after the property calendar advances beyond ${businessDateStr}.`
          : null;

    return successResponse({
      property,
      businessDate: businessDateStr,
      currentAudit: withAuditOwner(currentAudit),
      activeAudit: withAuditOwner(activeAudit),
      lastCompletedAudit: withAuditOwner(lastCompletedAudit),
      // auditState is the single canonical status field. Use this in the UI.
      auditState,
      canStartAudit,
      canResumeAudit: activeAudit?.status === 'IN_PROGRESS' || activeAuditIsStale,
      auditRecoveryAvailable: activeAuditIsStale,
      auditHeartbeatAt: activeAudit?.updatedAt || null,
      auditStartBlockedReason,
      // Legacy fields kept for backwards compatibility:
      auditPhase: activeAudit?.status || (currentAudit?.status ?? 'PENDING'),
      auditInProgress: Boolean(activeAudit),
      auditDue: !activeAudit && (property.auditStatus === 'FAILED' || businessDate < localToday),
      isBusinessDayAudited: !activeAudit && ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'].includes(currentAudit?.status || ''),
      analytics: {
        // Folio charges do not include paid POS orders that have not yet been
        // mirrored into a folio item. Add only those unrepresented orders so
        // POS revenue is neither omitted nor double-counted.
        revenue: Number(charges._sum.amount || 0) + directPosRevenue,
        payments: Number(payments._sum.amount || 0),
        cashVariance: Number(sessions._sum.variance || 0),
        latePostings,
        inHouseGuests,
        rooms: { total: rooms.length, occupied: roomAnalysis.OCCUPIED || 0, available: roomAnalysis.AVAILABLE || 0, outOfOrder: roomAnalysis.OUT_OF_ORDER || 0 },
        trend: normalizedTrend,
      },
      activityFeed,
      financialSnapshot,
      accounting: {
        period: accountingPeriod,
        journal: {
          postedEntryCount: journalTotals._count.id,
          debit: Number(journalTotals._sum.totalDebit || 0),
          credit: Number(journalTotals._sum.totalCredit || 0),
          difference: ledgerDifference,
          status: Math.abs(ledgerDifference) < 0.01 ? 'BALANCED' : 'OUT_OF_BALANCE',
        },
        transactionExceptions,
        refunds: { amount: Number(refundTotals._sum.amount || 0), count: refundTotals._count.id },
        folioActivity: folioActivity.map((row) => ({ type: row.type, amount: Number(row._sum.amount || 0), count: row._count.id })),
      },
      closeControl: {
        status: closeStatus,
        snapshot: snapshotTotals,
        hasOpeningClosingBalance: balanceProofStatus === 'PROVEN',
        balanceProofStatus,
        package: currentAudit?.closePackage || null,
        linkedJournalEntryCount: linkedJournalCount,
      },
      insights: insightCandidates,
      operational,
      system,
      financial,
      cash,
      fnb,
      summary: { blockers, warnings }
    });

  } catch (err: any) {
    if (err.message && err.message.includes(':')) {
      const [code, msg] = err.message.split(':');
      const statusCode = code === 'NOT_FOUND' ? 404 : (code === 'FORBIDDEN' ? 403 : 409);
      return errorResponse(code, msg, statusCode);
    }
    console.error('[Night Audit Status GET]', err);
    return errorResponse('INTERNAL_ERROR', err.message, 500);
  }
}
