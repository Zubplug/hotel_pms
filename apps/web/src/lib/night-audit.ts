import prisma, { readCorporateCreditExposure, type Prisma } from '@hotel-pms/db';
import { getPropertyBusinessDate, getNextBusinessDate } from '@/lib/date-utils';
import crypto from 'crypto';
import { NotificationEngine } from '@/lib/notification-engine';
import { applyAvailableFolioCredit } from '@/lib/finance/apply-folio-credit';
import { applyAvailableGuestLedgerCredit } from '@/lib/finance/apply-guest-ledger-credit';
import { reconcileFolioBalanceFromCounters } from '@/lib/finance/reconcile-folio-balance';
import { postNightAuditJournal, buildNightAuditBalanceProof } from './night-audit-accounting';
import { fulfilReachBooking } from './reach-commission';
import { processLeaseBilling } from './events/lease-actions';
import { resolveBreakdownConfig, computeRateBreakdown, type RateBreakdownResult } from './room-rate-breakdown';
import { postGuestAmenityPackInTransaction } from './services/guest-amenity-service';
import { hasEntitlement } from '@/lib/auth/entitlement';
import type { TenantContext } from './organization-access';

const BATCH_SIZE = 50;
const PROGRESS_CHECKPOINT_INTERVAL = 10;

type RoomChargeFolioItemData = {
  folioId: string;
  businessDate: Date;
  type: string;
  source: 'ROOM_CHARGE';
  revenueCategory: 'ROOM' | 'FNB' | 'OTHER' | 'TAX';
  revenueClass?: string;
  description: string;
  quantity: number;
  unitAmount: number;
  amount: number;
  baseAmount: number;
  currency: string;
  postedBy: string;
  nightAuditRunId: string;
  operationId: string;
  discountApprovalId: string | null;
  reservationId: string;
  guestId: string | null;
};

type RoomRevenueCategory = RoomChargeFolioItemData['revenueCategory'];

type MissingRoomChargeComponent = {
  type: string;
  revenueCategory: RoomRevenueCategory;
  revenueClass: string;
  amount: number;
  description: string;
  operationId: string;
};

type BreakfastReservationSnapshotSource = {
  id: string;
  primaryGuestId: string | null;
  adults: number;
  primaryGuest: { firstName: string | null; lastName: string | null } | null;
  corporateAccount: { ratePlan: { includeFoodAllocation: boolean } | null } | null;
  reservationRooms: Array<{
    id: string;
    roomId: string | null;
    discountType: string | null;
    discountAmount: unknown;
    room: { number: string } | null;
  }>;
};

type RoomStatusCount = {
  status: string;
  _count: { status: number };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getStringRecord(value: unknown): Record<string, string> {
  const record = isRecord(value) ? value : {};
  return Object.fromEntries(
    Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}
// Production Neon currently provisions a very small application pool for the
// web process (the affected property reported connection_limit=3). A room
// charge and its amenity fulfilment each use an interactive transaction, so a
// six-wide wave can request more connections than the pool can provide and
// make the audit fail before accounting finalization. Leave one connection
// available for progress/finalization and ordinary staff requests.
function getAuditConcurrency() {
  const configuredLimit = Number(
    process.env.PRISMA_CONNECTION_LIMIT ||
    process.env.DATABASE_CONNECTION_LIMIT ||
    process.env.DATABASE_URL?.match(/[?&]connection_limit=(\d+)/)?.[1] ||
    3,
  );
  const poolLimit = Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 3;
  // With a pool of three, leave two connections available for the audit
  // heartbeat/finalization and normal property traffic. A retry must never
  // turn a transient pool shortage into another failed audit.
  return Math.max(1, Math.min(2, poolLimit - 2));
}

const ROOM_CHARGE_CONCURRENCY = getAuditConcurrency();
const STALE_AUDIT_TIMEOUT_MS = 10 * 60 * 1000;

async function markNightAuditStage(auditId: string, stage: string, details?: string) {
  await prisma.nightAudit.update({
    where: { id: auditId },
    data: {
      updatedAt: new Date(),
      notes: details ? `AUDIT_STAGE:${stage} ${details}` : `AUDIT_STAGE:${stage}`,
    },
  });
}

import { getOperationalReview, getSystemIntegrity, getFinancialAudit, getCashReconciliation, getFnbControl, postEventHallRevenueForDate, submitDueEventInvoicesForReview } from './night-audit-service';

export async function getNightAuditPreview(ctx: TenantContext, propertyId: string) {
  const [operational, system, financial, cash] = await Promise.all([
    getOperationalReview(ctx, propertyId),
    getSystemIntegrity(ctx, propertyId),
    getFinancialAudit(ctx, propertyId),
    getCashReconciliation(ctx, propertyId)
  ]);

  let blockers = 0;
  let warnings = 0;

  if (operational.arrivals.length > 0) blockers++;
  if (operational.departures.length > 0) blockers++;
  if (operational.roomReconciliation.some((room: { issue: boolean }) => room.issue)) warnings++;

  if (system.openPosSessions.length > 0) blockers++;
  if (system.openFrontdeskSessions.length > 0) blockers++;
  if (system.financialSyncConflicts.length > 0) blockers++;

  if (financial.highBalances.length > 0) warnings++;
  if (financial.unverifiedComplimentary?.length > 0) blockers++;
  if (financial.paymentCorrections?.length > 0) blockers++;
  if (financial.pendingGuestCreditApplications?.length > 0) blockers++;
  if (financial.emergencyFrontdeskOperations?.length > 0) blockers++;
  if (financial.eventHall?.blockers > 0) blockers++;
  if (cash.unverifiedTransactions?.length > 0) blockers++;
  if (financial.eventHall?.warnings > 0) warnings++;

  return {
    operational,
    system,
    financial,
    cash,
    summary: { blockers, warnings }
  };
}

export async function executeNightAudit(
  ctx: TenantContext,
  propertyId: string, 
  userId: string | null, 
  userEmail: string | null | undefined, 
  userRole: string = 'SYSTEM', 
  reqIp: string = '127.0.0.1', 
  reqUserAgent: string = 'SYSTEM'
) {
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property) throw new Error('NOT_FOUND:Property not found');

  const propertyBusinessDate = property.businessDate ?? getPropertyBusinessDate(property.timezone, new Date());
  const professionalOperationsEnabled = await hasEntitlement(property.organizationId, 'MODULE_OPERATIONS', propertyId);
  const currentCalendarDate = getPropertyBusinessDate(property.timezone, new Date());

  const failedAudit = await prisma.nightAudit.findFirst({
    // A failed run normally remains on the current business date. The
    // `lt` case is retained for properties that were already rolled forward
    // by the pre-fix cutover flow and need to be recovered safely.
    where: { propertyId, status: 'FAILED', businessDate: { lte: propertyBusinessDate } },
    orderBy: { businessDate: 'desc' }
  });
  const isRecovery = Boolean(failedAudit);
  const businessDate = failedAudit?.businessDate || propertyBusinessDate;
  // Night Audit closes the previous hotel business date after midnight. Once
  // that run rolls the property forward to today, today must remain open for
  // operations; otherwise a second audit can be started on the same calendar
  // day and close today's business date prematurely. Failed prior runs are
  // explicitly allowed through the recovery path above.
  if (businessDate.getTime() >= currentCalendarDate.getTime()) {
    throw new Error(`BLOCKER:Cannot execute audit for ${businessDate.toISOString().slice(0, 10)}. Night Audit is available after the business date has ended.`);
  }
  const nextBusinessDate = getNextBusinessDate(businessDate);
  const legacyRolloverDetected = Boolean(
    failedAudit &&
    businessDate.getTime() < propertyBusinessDate.getTime() &&
    nextBusinessDate.getTime() === propertyBusinessDate.getTime()
  );
  const cutoffAt = new Date();
  const runReference = `NA-${propertyId}-${businessDate.toISOString().split('T')[0]}`;

  // Preparation checks happen before the short cutover lock. Existing shifts
  // must be reconciled before the old business date can be closed.
  if (!isRecovery) {
    const { openPosSessions, openFrontdeskSessions, shiftReviews, financialSyncConflicts, openPosOrders } = await getSystemIntegrity(ctx, propertyId);
    const operationalReview = await getOperationalReview(ctx, propertyId);
    const { unverifiedComplimentary, pendingCheckInBypasses, paymentCorrections: financialPaymentCorrections = [], emergencyFrontdeskOperations = [], pendingReinstatementApprovals = [], pendingStayTimingConcessions = [], pendingGuestServiceConcessions = [], pendingGuestCreditApplications = [] } = await getFinancialAudit(ctx, propertyId);
    if (pendingStayTimingConcessions.length > 0) throw new Error('BLOCKER:Cannot execute audit. Pending early check-in / late check-out fee waiver or discount approvals must be reviewed first.');
    if (pendingGuestServiceConcessions.length > 0) throw new Error('BLOCKER:Cannot execute audit. Pending guest service fee waiver or discount approvals must be reviewed first.');
    const { unverifiedTransactions } = await getCashReconciliation(ctx, propertyId);
    const { exceptions: { openOrders: additionalFnbOpenOrders, openSessions: additionalFnbOpenSessions } } = await getFnbControl(ctx, propertyId);
    
    if (unverifiedComplimentary.length > 0) throw new Error('BLOCKER:Cannot execute audit. Unverified complimentary transactions must be resolved.');
    if (pendingCheckInBypasses.length > 0) throw new Error('BLOCKER:Cannot execute audit. Pending check-in bypasses must be resolved.');
    if (financialPaymentCorrections.length > 0) throw new Error('BLOCKER:Cannot execute audit. Payment corrections must be approved or rejected first.');
    if (emergencyFrontdeskOperations.length > 0) throw new Error('BLOCKER:Cannot execute audit. Emergency front-desk operations require Night Audit review.');
    if (pendingReinstatementApprovals.length > 0) throw new Error('BLOCKER:Cannot execute audit. Pending reservation reinstatement approvals must be reviewed first.');
    if (pendingGuestCreditApplications.length > 0) throw new Error('BLOCKER:Cannot execute audit. Pending guest-credit applications must be reviewed first.');
    if (unverifiedTransactions.length > 0) throw new Error('BLOCKER:Cannot execute audit. Unverified cash/bank transactions exist.');
    
    if (openPosSessions.length > 0 || additionalFnbOpenSessions.length > 0) throw new Error('BLOCKER:Cannot execute audit. There are open POS sessions.');
    if (openFrontdeskSessions.length > 0) throw new Error('BLOCKER:Cannot execute audit. There are open front-desk cashier shifts.');
    if (shiftReviews.length > 0) throw new Error('BLOCKER:Cannot execute audit. Cashier shifts must be independently reviewed and approved first.');
    if (openPosOrders.length > 0 || additionalFnbOpenOrders.length > 0) throw new Error('BLOCKER:Cannot execute audit. There are open POS orders.');

    if (operationalReview.arrivals.length > 0) {
      throw new Error(`BLOCKER:Cannot execute audit. ${operationalReview.arrivals.length} pending check-in(s) must be processed first.`);
    }
    if (operationalReview.departures.length > 0) {
      throw new Error(`BLOCKER:Cannot execute audit. ${operationalReview.departures.length} pending check-out(s) must be processed first.`);
    }
    
    if (financialSyncConflicts.length > 0) throw new Error('BLOCKER:Cannot execute audit. There are unresolved financial sync conflicts.');
    // Auto-close RECONCILIATION_REQUIRED POS sessions with zero expected cash.
    // These are SERVER-banking waiter sessions already submitted; no physical
    // cash handover is needed so the Night Audit closes them automatically.
    const zeroVarianceSessions = await prisma.posSession.findMany({
      where: {
        propertyId,
        businessDate: property.businessDate ?? getPropertyBusinessDate(property.timezone, new Date()),
        status: 'RECONCILIATION_REQUIRED',
        expectedCash: 0,
      },
      select: { id: true }
    });
    if (zeroVarianceSessions.length > 0) {
      await prisma.posSession.updateMany({
        where: { id: { in: zeroVarianceSessions.map(s => s.id) } },
        data: { status: 'CLOSED', closedAt: new Date() }
      });
      console.log(`[Night Audit] Auto-closed ${zeroVarianceSessions.length} zero-variance RECONCILIATION_REQUIRED POS session(s).`);
    }
  }

  // Serialize audit starts on the property row. The old date is locked only
  // for this transaction; after it commits, the property is on the new date
  // and normal front-desk/POS activity can resume.
  const auditRun = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${propertyId}::uuid FOR UPDATE`;
    const current = await tx.property.findUnique({ where: { id: propertyId } });
    if (!current) throw new Error('NOT_FOUND:Property not found');
    // Older versions advanced the property date before posting. Restore that
    // state before recovery so the failed date is again the active business
    // date. New runs never advance the date in this opening transaction.
    if (legacyRolloverDetected) {
      await tx.property.update({
        where: { id: propertyId },
        data: { businessDate, auditStatus: 'FAILED' },
      });
      current.businessDate = businessDate;
    }

    if (current.businessDate?.getTime() !== businessDate.getTime()) {
      throw new Error('CONFLICT:Business date changed before Night Audit started.');
    }

    const existing = await tx.nightAudit.findUnique({
      where: { propertyId_businessDate: { propertyId, businessDate } }
    });
    if (['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'].includes(existing?.status || '')) {
      throw new Error(`CONFLICT:Night Audit for ${businessDate.toISOString().split('T')[0]} has already been completed.`);
    }
    if (existing?.status === 'IN_PROGRESS' || existing?.status === 'POSTING') {
      const isStale = existing.updatedAt && (existing.updatedAt.getTime() < Date.now() - STALE_AUDIT_TIMEOUT_MS);
      if (isStale) {
        const recovered = await tx.nightAudit.updateMany({
          where: { id: existing.id, status: existing.status, updatedAt: existing.updatedAt },
          data: { status: 'FAILED', notes: 'Auto-recovered stale audit run', completedAt: new Date(), updatedAt: new Date() }
        });
        if (recovered.count === 0) {
           throw new Error('CONFLICT:Night Audit is currently being recovered by another process.');
        }
        await tx.auditLog.create({
          data: {
             organizationId: property.organizationId,
             propertyId,
             userId,
             userEmail: userEmail || 'unknown@system.local',
             userRole,
             action: 'NIGHT_AUDIT_STALE_RECOVERED',
             resource: 'NightAudit',
             resourceId: existing.id,
             newValue: { previousStatus: existing.status, lastUpdated: existing.updatedAt },
             ipAddress: reqIp,
             userAgent: reqUserAgent,
             requestId: crypto.randomUUID(),
          }
        });
        existing.status = 'FAILED';
      } else {
        throw new Error('CONFLICT:Night Audit is already in progress for this business date.');
      }
    }
    if (isRecovery && existing?.status !== 'FAILED') {
      throw new Error('CONFLICT:Failed Night Audit recovery record is no longer available.');
    }

    const run = existing
      ? await tx.nightAudit.update({
          where: { id: existing.id },
          data: { status: 'IN_PROGRESS', runBy: userId, startedAt: cutoffAt, cutoffAt, runReference }
        })
      : await tx.nightAudit.create({
          data: { propertyId, businessDate, status: 'IN_PROGRESS', startedAt: cutoffAt, cutoffAt, runBy: userId, runReference }
        });

    await tx.auditLog.create({
      data: {
        organizationId: current.organizationId,
        propertyId,
        userId,
        userEmail: userEmail || 'unknown@system.local',
        userRole,
        action: 'NIGHT_AUDIT_STARTED',
        resource: 'NightAudit',
        resourceId: run.id,
        newValue: { businessDate, nextBusinessDate, runReference, phase: isRecovery ? 'RECOVERY' : 'CUTOVER' },
        ipAddress: reqIp,
        userAgent: reqUserAgent,
        requestId: crypto.randomUUID(),
      }
    });

    await tx.nightAudit.update({ where: { id: run.id }, data: { status: 'POSTING' } });
    // Keep the current business date unchanged while posting. It is advanced
    // only in the final atomic completion transaction below.
    await tx.property.update({ where: { id: propertyId }, data: { auditStatus: 'POSTING' } });

    // Activate rooms for reservations starting on the new business date
    const nextBusinessDateStr = nextBusinessDate.toISOString().split('T')[0];
    const newArrivals = await tx.reservationRoom.findMany({
      where: {
        reservation: { propertyId, status: 'CONFIRMED' },
        status: 'ACTIVE',
        roomId: { not: null },
      },
      include: { room: true }
    });

    const roomsToReserve: string[] = [];
    for (const arrival of newArrivals) {
      if (
        arrival.checkIn.toISOString().split('T')[0] === nextBusinessDateStr
        && arrival.room
        && ['AVAILABLE', 'CLEAN', 'INSPECTED'].includes(arrival.room.status)
      ) {
        roomsToReserve.push(arrival.room.id);
      }
    }
    if (roomsToReserve.length > 0) {
      await tx.room.updateMany({
        where: { id: { in: roomsToReserve }, status: { in: ['AVAILABLE', 'CLEAN', 'INSPECTED'] } },
        data: { status: 'RESERVED' },
      });
    }

    return run;
  });

  const postingExceptions: Array<{
    reservationId: string;
    confirmationNumber: string;
    guestName: string;
    roomNumber: string | null;
    stage: 'ROOM_CHARGE' | 'GUEST_AMENITIES' | 'HOUSEKEEPING' | 'CORPORATE_CREDIT_WARNING';
    message: string;
  }> = [];
  let leaseBilling = { processedCount: 0 };

  try {
    // Every audit posting must have an accountable actor. Scheduled callers
    // must use a dedicated system identity rather than impersonating staff.
    if (!userId) throw new Error('AUTHENTICATED_AUDITOR_REQUIRED: Night Audit requires an authenticated actor.');
    const actorId = userId;
    await markNightAuditStage(auditRun.id, 'PREPARING', `businessDate=${businessDate.toISOString().slice(0, 10)}`);

    // Generate all recurring hall billing periods due on the date being
    // closed before the close package is finalized. This keeps the billing
    // cutoff aligned with the audited business date rather than the date
    // after the property rolls forward.
    try {
      await markNightAuditStage(auditRun.id, 'RECURRING_BILLING');
      leaseBilling = await processLeaseBilling(propertyId, actorId ? { userId: actorId } : undefined, undefined, businessDate);
    } catch (leaseError) {
      throw new Error(`BLOCKER:Recurring hall billing could not be generated for ${businessDate.toISOString().slice(0, 10)}: ${leaseError instanceof Error ? leaseError.message : String(leaseError)}`);
    }

    // Night Audit may submit due draft invoices into the review queue, but it
    // never approves or issues them. Accounting and Cashier remain separate
    // control steps.
    if (actorId) {
      await markNightAuditStage(auditRun.id, 'EVENT_INVOICES');
      await submitDueEventInvoicesForReview(propertyId, actorId, businessDate);
    }

    // Revenue is recognized at the event/service date, never when a future
    // event invoice is issued. The journal reference is idempotent, so a
    // retry or recovery audit cannot recognize the same invoice twice.
    await markNightAuditStage(auditRun.id, 'EVENT_REVENUE');
    await postEventHallRevenueForDate(propertyId, actorId || userId || 'system', businessDate);

    // 3. Post Room Charges
    const eligibleReservations = await prisma.reservation.findMany({
    where: {
      propertyId,
      status: 'CHECKED_IN',
      // Only charge rooms occupied on the audit business date. A stale
      // CHECKED_IN status must not make a departed reservation eligible.
      reservationRooms: {
        some: {
          status: 'ACTIVE',
          checkIn: { lte: businessDate },
          checkOut: { gt: businessDate },
        },
      },
    },
    include: {
      primaryGuest: true,
      priorities: true,
      reservationRooms: {
        where: { status: 'ACTIVE' },
        include: { room: { include: { roomType: { select: { name: true } } } } },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      },
      folios: { where: { type: { in: ['MAIN', 'ROOM', 'CITY_LEDGER'] }, status: 'OPEN' } },
      party: {
        include: {
          payerReservation: {
            include: { folios: { where: { type: { in: ['MAIN', 'ROOM'] }, status: 'OPEN' } } },
          },
        },
      },
      ratePlan: true,
      corporateAccount: { include: { ratePlan: true } },
    }
    });

    let totalTasksCreated = 0;
    let totalTasksSkipped = 0;
    let totalRoomChargesPosted = 0;
    let errors = 0;
    let lastHeartbeat = Date.now();
    let lastProgressAt = lastHeartbeat;
    let lastReportedProcessed = 0;
    let amenitiesStageMarked = false;
    await markNightAuditStage(auditRun.id, 'ROOM_CHARGES', `eligible=${eligibleReservations.length}`);
    for (let i = 0; i < eligibleReservations.length; i += BATCH_SIZE) {
      const batch = eligibleReservations.slice(i, i + BATCH_SIZE);

      for (let offset = 0; offset < batch.length; offset += ROOM_CHARGE_CONCURRENCY) {
        const postingBatch = batch.slice(offset, offset + ROOM_CHARGE_CONCURRENCY);
        await Promise.all(postingBatch.map(async (reservation) => {
      try {
        await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
          // Re-read the assignment inside the posting transaction. The
          // candidate list is loaded before posting begins, so it can contain
          // a room that was replaced afterward. The newest active assignment
          // is the guest's authoritative room for this audit.
          const currentAssignments = await tx.reservationRoom.findMany({
            where: { reservationId: reservation.id, status: 'ACTIVE' },
            include: { room: { include: { roomType: { select: { name: true } } } } },
            orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          });
          const activeRoom = currentAssignments[0] || null;

          if (currentAssignments.length > 1) {
            console.warn(
              `[Night Audit] Reservation ${reservation.id} has ${currentAssignments.length} active room assignments; using ${activeRoom?.room?.number || activeRoom?.roomId || 'latest assignment'}.`,
            );
          }
          
          // Post Room Charge Idempotently
          if (reservation.folios && reservation.folios.length > 0 || reservation.corporateAccountId) {
            const sharedCorporateFolio = reservation.corporateAccountId
              ? await tx.folio.findFirst({
                  where: {
                    propertyId,
                    corporateAccountId: reservation.corporateAccountId,
                    type: 'CITY_LEDGER',
                    status: 'OPEN',
                  },
                })
              : null;
            const payerFolio = reservation.party?.billingMode === 'LEAD_PAYER'
              ? reservation.party.payerReservation?.folios?.[0]
              : null;
            const mainFolio = reservation.corporateAccountId
              ? sharedCorporateFolio
              : payerFolio || reservation.folios[0];
            if (!mainFolio) {
              throw new Error(
                reservation.corporateAccountId
                  ? `Shared corporate CITY_LEDGER folio missing for reservation ${reservation.id}`
                  : `Open room folio missing for reservation ${reservation.id}`,
              );
            }
            const roomChargeKey = `ROOM_CHARGE_${reservation.id}_${businessDate.toISOString().split('T')[0]}`;
            
            const isCorporateCharge = Boolean(reservation.corporateAccountId || reservation.corporateBookingApplicationId);

            // Corporate rooms share one CITY_LEDGER folio. Their idempotency
            // must therefore be reservation-specific; checking only the folio
            // would make the first room suppress every later room.
            const existingCharge = await tx.folioItem.findFirst({
              where: isCorporateCharge
                ? {
                    OR: [
                      { operationId: roomChargeKey },
                      // Compatibility with the short-lived extension posting
                      // path: an already-posted late extension covers this
                      // business date and must not be charged again by audit.
                      {
                        reservationId: reservation.id,
                        source: 'ROOM_CHARGE',
                        businessDate,
                        originalBusinessDate: businessDate,
                        isLatePosting: true,
                        voidedAt: null,
                      },
                    ],
                  }
                : {
                    folioId: mainFolio.id,
                    // A day-use charge is the room charge for this stay date.
                    // Older checkout/sync flows could post DAY_USE_ROOM_CHARGE
                    // first and then Night Audit would add a second ROOM_CHARGE
                    // for the same folio/date. Treat either source as the
                    // idempotent charge so the guest is never billed twice.
                    OR: [
                      // The operation key is stable across failed-audit
                      // recovery runs and is the primary duplicate guard.
                      { operationId: roomChargeKey, voidedAt: null },
                      // Reservation-scoped fallbacks support rows written by
                      // older builds before operationId was consistently set.
                      { reservationId: reservation.id, source: 'ROOM_CHARGE', businessDate, voidedAt: null },
                      { source: 'DAY_USE_ROOM_CHARGE', businessDate, voidedAt: null },
                      // Compatibility with the short-lived extension posting
                      // path. Do not duplicate a legacy late extension charge
                      // when the next Night Audit reaches the same date.
                      {
                        reservationId: reservation.id,
                        source: 'ROOM_CHARGE',
                        businessDate,
                        originalBusinessDate: businessDate,
                        isLatePosting: true,
                        voidedAt: null,
                      },
                    ],
                },
            });

            // A previous recovery may have created the room charge before the
            // credit-allocation step completed. Reconciliation must therefore
            // also run for an existing charge, while remaining bounded to the
            // net amount of this room charge.
            let roomChargeAmountForCredit = 0;
            if (existingCharge) {
              const concession = await tx.folioItem.aggregate({
                where: { operationId: `${roomChargeKey}:CONCESSION`, voidedAt: null },
                _sum: { amount: true },
              });
              roomChargeAmountForCredit = Math.max(0, Number(existingCharge.amount) + Number(concession._sum.amount || 0));

              // Recovery safety: older audit builds could commit the net room
              // line (and sometimes VAT) without the breakfast/service-charge
              // siblings. Treat the main ROOM_CHARGE line as idempotent, but
              // backfill only the missing component lines instead of skipping
              // the reservation or duplicating the net accommodation charge.
              if (!isCorporateCharge && existingCharge.source === 'ROOM_CHARGE' && existingCharge.operationId === roomChargeKey && activeRoom) {
                const grossRate = Number(activeRoom.rateAmount || 0);
                const savedBreakdownConfig = resolveBreakdownConfig(isRecord(property.settings) ? property.settings : undefined);
                const breakdownConfig = {
                  ...savedBreakdownConfig,
                  enabled: savedBreakdownConfig.enabled && professionalOperationsEnabled,
                };
                const breakdown = computeRateBreakdown(grossRate, breakdownConfig, false, activeRoom.room?.roomType?.name || activeRoom.roomTypeId, null);
                const netMatches = Math.abs(Number(existingCharge.amount) - breakdown.netAccommodation) <= 0.02;
                if (netMatches && breakdown.componentTotal > Number(existingCharge.amount) + 0.01) {
                  const componentIds = [`${roomChargeKey}:FNB`, `${roomChargeKey}:FNB:VAT`, `${roomChargeKey}:FNB:SC`, `${roomChargeKey}:VAT`, `${roomChargeKey}:SC`];
                  const existingComponents = await tx.folioItem.findMany({
                    where: { folioId: mainFolio.id, operationId: { in: componentIds }, voidedAt: null },
                    select: { operationId: true },
                  });
                  const existingComponentIds = new Set(existingComponents.map((item: { operationId: string | null }) => item.operationId));
                  const roomChargeComponents: MissingRoomChargeComponent[] = [];
                  if (breakdown.complimentaryFoodAmount > 0) {
                    roomChargeComponents.push({
                      type: 'CHARGE', revenueCategory: 'FNB', revenueClass: 'FOOD', amount: breakdown.complimentaryFoodNetRevenue,
                      description: `${breakdown.complimentaryAllocationName} for ${businessDate.toISOString().split('T')[0]}`, operationId: `${roomChargeKey}:FNB`,
                    });
                  }
                  if (breakdown.complimentaryFoodVatAmount > 0) {
                    roomChargeComponents.push({
                      type: 'TAX', revenueCategory: 'TAX', revenueClass: 'VAT', amount: breakdown.complimentaryFoodVatAmount,
                      description: `Breakfast VAT (${(breakdownConfig.breakfastVatRate * 100).toFixed(1)}%) for ${businessDate.toISOString().split('T')[0]}`, operationId: `${roomChargeKey}:FNB:VAT`,
                    });
                  }
                  if (breakdown.complimentaryFoodServiceChargeAmount > 0) {
                    roomChargeComponents.push({
                      type: 'CHARGE', revenueCategory: 'OTHER', revenueClass: 'SERVICE_CHARGE', amount: breakdown.complimentaryFoodServiceChargeAmount,
                      description: `Breakfast Service Charge (${(breakdownConfig.breakfastServiceChargeRate * 100).toFixed(0)}%) for ${businessDate.toISOString().split('T')[0]}`, operationId: `${roomChargeKey}:FNB:SC`,
                    });
                  }
                  if (breakdown.vatAmount > 0) {
                    roomChargeComponents.push({
                      type: 'TAX', revenueCategory: 'TAX', revenueClass: 'VAT', amount: breakdown.vatAmount,
                      description: `VAT (${(breakdownConfig.vatRate * 100).toFixed(1)}%) for ${businessDate.toISOString().split('T')[0]}`, operationId: `${roomChargeKey}:VAT`,
                    });
                  }
                  if (breakdown.serviceChargeAmount > 0) {
                    roomChargeComponents.push({
                      type: 'CHARGE', revenueCategory: 'OTHER', revenueClass: 'SERVICE_CHARGE', amount: breakdown.serviceChargeAmount,
                      description: `Service Charge (${(breakdownConfig.serviceChargeRate * 100).toFixed(0)}%) for ${businessDate.toISOString().split('T')[0]}`, operationId: `${roomChargeKey}:SC`,
                    });
                  }
                  const missingComponents = roomChargeComponents.filter((line) => !existingComponentIds.has(line.operationId));

                  for (const line of missingComponents) {
                    await tx.folioItem.create({
                      data: {
                        folioId: mainFolio.id,
                        businessDate,
                        type: line.type,
                        source: 'ROOM_CHARGE',
                        revenueCategory: line.revenueCategory,
                        revenueClass: line.revenueClass,
                        description: line.description,
                        quantity: 1,
                        unitAmount: line.amount,
                        amount: line.amount,
                        baseAmount: line.amount,
                        currency: activeRoom.currency || property.supportedCurrencies[0] || 'NGN',
                        postedBy: actorId!,
                        nightAuditRunId: auditRun.id,
                        operationId: line.operationId,
                        reservationId: reservation.id,
                        guestId: reservation.primaryGuestId,
                      },
                    });
                  }
                  const missingTotal = missingComponents.reduce((sum, line) => sum + line.amount, 0);
                  if (missingTotal > 0.01) {
                    await tx.folio.update({
                      where: { id: mainFolio.id },
                      data: { totalCharges: { increment: missingTotal }, balance: { increment: missingTotal }, version: { increment: 1 } },
                    });
                  }
                  roomChargeAmountForCredit = breakdown.grossRate;
                }
              }
            }

            if (!existingCharge) {
              let originalRate = activeRoom
                ? Number(activeRoom.rateAmount || 0)
                : 0;
              let chargeCurrency = activeRoom?.currency || property.supportedCurrencies[0] || 'NGN';

              // Website promotion pricing is a locked commercial room rate.
              // Use it for the original promoted stay so Night Audit cannot
              // repost the undiscounted rate. Extension nights use the
              // separately locked extension rate.
              const snapshot = isRecord(reservation.ratePlanSnapshot) ? reservation.ratePlanSnapshot : {};
              const websitePromotion = isRecord(snapshot.promotion) ? snapshot.promotion : null;
              const originalStayCheckOutValue = snapshot.originalStayCheckOut;
              const originalStayCheckOut = typeof originalStayCheckOutValue === 'string' || typeof originalStayCheckOutValue === 'number'
                ? new Date(originalStayCheckOutValue)
                : null;
              const originalStayNights = Math.max(1, Number(snapshot.originalStayNights ?? snapshot.nights ?? 1));
              if (websitePromotion?.subtotal != null && (!originalStayCheckOut || businessDate < originalStayCheckOut)) {
                originalRate = Number(websitePromotion.subtotal) / originalStayNights;
              } else if (snapshot.extensionRatePerNight != null) {
                originalRate = Number(snapshot.extensionRatePerNight);
              }

              // Corporate reservations keep the originally selected rate on
              // ReservationRoom. Resolve the negotiated corporate rate for
              // the room type and audit date before posting the charge.
              const nightlyBreakdown: Array<Record<string, unknown>> = [];
              if (Array.isArray(snapshot.nightlyBreakdown)) {
                for (const entry of snapshot.nightlyBreakdown) {
                  if (isRecord(entry)) nightlyBreakdown.push(entry);
                }
              }
              const lockedCorporateNight = isCorporateCharge && activeRoom
                ? nightlyBreakdown.find((night) => night.date === businessDate.toISOString().slice(0, 10))
                : null;
              const rateDecision = isRecord(snapshot.rateDecision) ? snapshot.rateDecision : null;
              const isCorporateApiSnapshot = rateDecision?.kind === 'CORPORATE_CONTRACT_RULE';
              if (isCorporateApiSnapshot && !lockedCorporateNight) {
                throw new Error(`BLOCKER:Corporate API reservation ${reservation.id} has no locked room-charge breakdown for ${businessDate.toISOString().slice(0, 10)}.`);
              }
              if (lockedCorporateNight?.grossRate != null) {
                originalRate = Number(lockedCorporateNight.grossRate);
                chargeCurrency = activeRoom.currency || chargeCurrency;
              } else if (isCorporateCharge && activeRoom && reservation.corporateAccount?.ratePlanId) {
                const corporateRate = await tx.rate.findFirst({
                  where: {
                    propertyId,
                    ratePlanId: reservation.corporateAccount.ratePlanId,
                    roomTypeId: activeRoom.roomTypeId,
                    effectiveFrom: { lte: businessDate },
                    OR: [{ effectiveTo: null }, { effectiveTo: { gte: businessDate } }],
                    dayOfWeek: { has: businessDate.getUTCDay() },
                  },
                  orderBy: { effectiveFrom: 'desc' },
                });
                if (corporateRate) {
                  originalRate = Number(corporateRate.amount);
                  chargeCurrency = corporateRate.currency || chargeCurrency;
                }
              }
              
              // Calculate discount only if Night Auditor has APPROVED it
              let discountDeduction = 0;
              let discountApprovalId = activeRoom?.discountApprovalId || null;
              let discountNote = '';

              // Complimentary room requests are verified by the Night Auditor
              // through ComplimentaryRecord rather than ApprovalRequest.
              const verifiedComplimentary = activeRoom?.roomId
                ? await tx.complimentaryRecord.findFirst({
                    where: {
                      propertyId,
                      roomId: activeRoom.roomId,
                      guestId: reservation.primaryGuestId,
                      sourceModule: 'FRONT_DESK',
                      status: 'VERIFIED',
                    },
                    select: { id: true, complAmount: true, complType: true },
                  })
                : null;

              const unresolvedComplimentary = activeRoom?.roomId
                ? await tx.complimentaryRecord.findFirst({
                    where: {
                      propertyId,
                      roomId: activeRoom.roomId,
                      guestId: reservation.primaryGuestId,
                      sourceModule: 'FRONT_DESK',
                      status: { in: ['PENDING_NIGHT_AUDIT', 'UNRESOLVED'] },
                    },
                    select: { id: true },
                  })
                : null;

              if (unresolvedComplimentary || (activeRoom?.discountType === 'COMPLIMENTARY' && !verifiedComplimentary)) {
                throw new Error(
                  `BLOCKER:Complimentary room for reservation ${reservation.id} must be verified before room charges are posted.`,
                );
              }

              if (verifiedComplimentary) {
                discountDeduction = verifiedComplimentary.complType === 'FULL'
                  ? originalRate
                  : Math.min(originalRate, Number(verifiedComplimentary.complAmount || 0));
                discountNote = ' (complimentary approved by Night Auditor)';
              }

              if (!verifiedComplimentary && activeRoom?.discountType && discountApprovalId) {
                // Check approval status
                // Reservation creation stores a pending marker until the approval
                // endpoint replaces it with the canonical approval ID.
                const approvalId = discountApprovalId.startsWith('PENDING:')
                  ? discountApprovalId.slice('PENDING:'.length)
                  : discountApprovalId;
                const approval = await tx.approvalRequest.findUnique({
                  where: { id: approvalId },
                  select: { status: true },
                });

                if (approval?.status === 'APPROVED') {
                  if (activeRoom.discountType === 'FIXED_AMOUNT') {
                    discountDeduction = Number(activeRoom.discountAmount || 0);
                  } else if (activeRoom.discountType === 'PERCENTAGE') {
                    discountDeduction = originalRate * (Number(activeRoom.discountPercent || 0) / 100);
                  } else if (activeRoom.discountType === 'COMPLIMENTARY') {
                    const compAmt = Number(activeRoom.discountAmount || 0);
                    if (compAmt > 0) {
                      discountDeduction = compAmt;
                    } else {
                      discountDeduction = originalRate;
                    }
                  }
                } else {
                  // Discount not approved — charge full rate and note it
                  const statusLabel = approval?.status === 'PENDING' ? 'pending auditor approval' : 'rejected';
                  discountNote = ` (discount ${statusLabel} — full rate applied)`;
                  discountApprovalId = null; // don't link unapproved discount to folio
                }
              }
              
              const effectiveRate = Math.max(0, originalRate - discountDeduction);
              roomChargeAmountForCredit = effectiveRate;
              const auditDateLabel = businessDate.toISOString().split('T')[0];

              // Keep gross room revenue and the guest concession as separate
              // folio lines. This is the hotel-accounting treatment for a
              // complimentary night: Room Revenue is credited at gross, then
              // Guest Complimentary (contra-revenue) is debited for the
              // approved concession. The folio balance remains net.
              const grossRoomCharge = discountDeduction > 0 ? originalRate : effectiveRate;
              if (isCorporateCharge && reservation.corporateAccount) {
                // This charge has already been incurred by the guest. Credit
                // exposure is therefore a warning at Night Audit, never a
                // reason to suppress the accounting entry.
                try {
                  const exposure = await readCorporateCreditExposure(tx, {
                    corporateAccountId: reservation.corporateAccount.id,
                    propertyId,
                    additionalAmount: grossRoomCharge,
                    excludeReservationId: reservation.id,
                  });
                  if (
                    exposure.creditLimit > 0 &&
                    !exposure.exemptFromHighBalance &&
                    exposure.projectedExposure > exposure.creditLimit + 0.01
                  ) {
                    postingExceptions.push({
                      reservationId: reservation.id,
                      confirmationNumber: reservation.confirmationNumber,
                      guestName: reservation.primaryGuest
                        ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim()
                        : 'Unknown Guest',
                      roomNumber: activeRoom?.room?.number || null,
                      stage: 'CORPORATE_CREDIT_WARNING',
                      message: `Corporate account is over its credit limit after an incurred room charge (${exposure.projectedExposure.toFixed(2)} exposure against ${exposure.creditLimit.toFixed(2)} limit). Charge posted; manager follow-up required.`,
                    });
                  }
                } catch (error) {
                  // A consumed stay must remain financially complete even if
                  // the corporate account cannot currently be evaluated.
                  postingExceptions.push({
                    reservationId: reservation.id,
                    confirmationNumber: reservation.confirmationNumber,
                    guestName: reservation.primaryGuest
                      ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim()
                      : 'Unknown Guest',
                    roomNumber: activeRoom?.room?.number || null,
                    stage: 'CORPORATE_CREDIT_WARNING',
                    message: `Corporate credit exposure could not be evaluated (${error instanceof Error ? error.message : String(error)}). Charge posted; manager review required.`,
                  });
                }
              }

              // ── Room Rate Breakdown (VAT + SC + Complimentary Breakfast Allocation) ──
              // Read the accountant-configured breakdown from property settings.
              // The gross room charge is decomposed into four GL-mapped components.
              const savedBreakdownConfig = resolveBreakdownConfig(isRecord(property.settings) ? property.settings : undefined);
              const breakdownConfig = {
                ...savedBreakdownConfig,
                enabled: savedBreakdownConfig.enabled && professionalOperationsEnabled,
              };
              const roomTypeName = activeRoom?.room?.roomType?.name || activeRoom?.roomTypeId || undefined;
              const isDiscountedStay = discountDeduction > 0 || Boolean(verifiedComplimentary);
              // A rate plan's type is not proof that this reservation is
              // corporate. Corporate reservations are identified by the
              // linked corporate account and its shared CITY_LEDGER folio.
              // Some ordinary reservations use a plan labelled CORPORATE;
              // they must not lose their breakfast allocation.
              const corporateRatePlan = reservation.corporateAccount?.ratePlan || null;
              const corporateFoodAllocationOverride = corporateRatePlan ? Boolean(corporateRatePlan.includeFoodAllocation) : null;
              const refreshedBreakdown = computeRateBreakdown(grossRoomCharge, breakdownConfig, isDiscountedStay, roomTypeName, corporateFoodAllocationOverride);
              let breakdown: RateBreakdownResult = refreshedBreakdown;
              if (lockedCorporateNight && discountDeduction <= 0) {
                const lockedNumber = (field: string, fallback: number) => {
                  const value = lockedCorporateNight[field];
                  return value == null ? fallback : Number(value);
                };
                const netAccommodation = lockedNumber('netAccommodation', refreshedBreakdown.netAccommodation);
                const vatAmount = lockedNumber('vatAmount', refreshedBreakdown.vatAmount);
                const serviceChargeAmount = lockedNumber('serviceChargeAmount', refreshedBreakdown.serviceChargeAmount);
                const complimentaryFoodAmount = lockedNumber('complimentaryFoodAmount', refreshedBreakdown.complimentaryFoodAmount);
                const componentTotal = lockedNumber('componentTotal', grossRoomCharge);
                breakdown = {
                  ...refreshedBreakdown,
                  grossRate: grossRoomCharge,
                  netAccommodation,
                  vatAmount,
                  serviceChargeAmount,
                  complimentaryFoodAmount,
                  complimentaryFoodNetRevenue: lockedNumber('complimentaryFoodNetRevenue', refreshedBreakdown.complimentaryFoodNetRevenue),
                  complimentaryFoodVatAmount: lockedNumber('complimentaryFoodVatAmount', refreshedBreakdown.complimentaryFoodVatAmount),
                  complimentaryFoodServiceChargeAmount: lockedNumber('complimentaryFoodServiceChargeAmount', refreshedBreakdown.complimentaryFoodServiceChargeAmount),
                  complimentaryAllocationName: typeof lockedCorporateNight.complimentaryAllocationName === 'string'
                    ? lockedCorporateNight.complimentaryAllocationName
                    : refreshedBreakdown.complimentaryAllocationName,
                  componentTotal,
                  totalReconciled: componentTotal,
                  balanced: true,
                  vat: vatAmount,
                  serviceCharge: serviceChargeAmount,
                  complimentaryFoodAllocation: complimentaryFoodAmount,
                  isComplimentaryFoodAllocated: complimentaryFoodAmount > 0,
                  corporateOverrideApplied: true,
                };
              }

              // Insert all revenue components in one database round trip.
              // The surrounding transaction keeps these rows atomic with the
              // folio balance update and preserves operation-key idempotency.
              const sharedFolioItem = {
                folioId: mainFolio.id,
                businessDate,
                source: 'ROOM_CHARGE' as const,
                quantity: 1,
                currency: chargeCurrency,
                postedBy: actorId!,
                nightAuditRunId: auditRun.id,
                reservationId: reservation.id,
                guestId: reservation.primaryGuestId,
              };
              const roomChargeItems: RoomChargeFolioItemData[] = [{
                ...sharedFolioItem,
                type: 'CHARGE',
                revenueCategory: 'ROOM',
                description: `Net Accommodation for ${auditDateLabel}${discountDeduction > 0 ? ' (gross)' : discountNote}`,
                unitAmount: breakdown.netAccommodation,
                amount: breakdown.netAccommodation,
                baseAmount: breakdown.netAccommodation,
                operationId: roomChargeKey,
                discountApprovalId: null,
              }];
              if (breakdown.complimentaryFoodAmount > 0) {
                roomChargeItems.push({
                  ...sharedFolioItem,
                  type: 'CHARGE',
                  revenueCategory: 'FNB',
                  revenueClass: 'FOOD',
                  description: `${breakdown.complimentaryAllocationName} for ${auditDateLabel}`,
                  unitAmount: breakdown.complimentaryFoodNetRevenue,
                  amount: breakdown.complimentaryFoodNetRevenue,
                  baseAmount: breakdown.complimentaryFoodNetRevenue,
                  operationId: `${roomChargeKey}:FNB`,
                  discountApprovalId: null,
                });
              }
              if (breakdown.complimentaryFoodVatAmount > 0) {
                roomChargeItems.push({
                  ...sharedFolioItem,
                  type: 'TAX',
                  revenueCategory: 'TAX',
                  revenueClass: 'VAT',
                  description: `Breakfast VAT (${(breakdownConfig.breakfastVatRate * 100).toFixed(1)}%) for ${auditDateLabel}`,
                  unitAmount: breakdown.complimentaryFoodVatAmount,
                  amount: breakdown.complimentaryFoodVatAmount,
                  baseAmount: breakdown.complimentaryFoodVatAmount,
                  operationId: `${roomChargeKey}:FNB:VAT`,
                  discountApprovalId: null,
                });
              }
              if (breakdown.complimentaryFoodServiceChargeAmount > 0) {
                roomChargeItems.push({
                  ...sharedFolioItem,
                  type: 'CHARGE',
                  revenueCategory: 'OTHER',
                  revenueClass: 'SERVICE_CHARGE',
                  description: `Breakfast Service Charge (${(breakdownConfig.breakfastServiceChargeRate * 100).toFixed(0)}%) for ${auditDateLabel}`,
                  unitAmount: breakdown.complimentaryFoodServiceChargeAmount,
                  amount: breakdown.complimentaryFoodServiceChargeAmount,
                  baseAmount: breakdown.complimentaryFoodServiceChargeAmount,
                  operationId: `${roomChargeKey}:FNB:SC`,
                  discountApprovalId: null,
                });
              }
              if (breakdown.vatAmount > 0) {
                roomChargeItems.push({
                  ...sharedFolioItem,
                  type: 'TAX',
                  revenueCategory: 'TAX',
                  revenueClass: 'VAT',
                  description: `VAT (${(breakdownConfig.vatRate * 100).toFixed(1)}%) for ${auditDateLabel}`,
                  unitAmount: breakdown.vatAmount,
                  amount: breakdown.vatAmount,
                  baseAmount: breakdown.vatAmount,
                  operationId: `${roomChargeKey}:VAT`,
                  discountApprovalId: null,
                });
              }
              if (breakdown.serviceChargeAmount > 0) {
                roomChargeItems.push({
                  ...sharedFolioItem,
                  type: 'CHARGE',
                  revenueCategory: 'OTHER',
                  revenueClass: 'SERVICE_CHARGE',
                  description: `Service Charge (${(breakdownConfig.serviceChargeRate * 100).toFixed(0)}%) for ${auditDateLabel}`,
                  unitAmount: breakdown.serviceChargeAmount,
                  amount: breakdown.serviceChargeAmount,
                  baseAmount: breakdown.serviceChargeAmount,
                  operationId: `${roomChargeKey}:SC`,
                  discountApprovalId: null,
                });
              }
              if (discountDeduction > 0) {
                roomChargeItems.push({
                  ...sharedFolioItem,
                  type: verifiedComplimentary ? 'COMPLIMENTARY' : 'DISCOUNT',
                  revenueCategory: 'ROOM',
                  description: verifiedComplimentary
                    ? `Guest Complimentary for ${auditDateLabel}`
                    : `Approved room discount for ${auditDateLabel}`,
                  unitAmount: -discountDeduction,
                  amount: -discountDeduction,
                  baseAmount: -discountDeduction,
                  operationId: `${roomChargeKey}:CONCESSION`,
                  discountApprovalId,
                });
              }
              await tx.folioItem.createMany({ data: roomChargeItems });

              if (verifiedComplimentary && discountDeduction > 0) {
                const concessionItem = await tx.folioItem.findFirst({
                  where: { folioId: mainFolio.id, operationId: `${roomChargeKey}:CONCESSION` },
                  select: { id: true },
                });
                if (!concessionItem) {
                  throw new Error(`Missing complimentary concession row for reservation ${reservation.id}`);
                }
                await tx.complimentaryRecord.updateMany({
                  where: { id: verifiedComplimentary.id },
                  data: { folioItemId: concessionItem.id },
                });
              }

              // Update the folio with the net amount after the concession.
              // The folio balance reflects the total guest-facing charge (grossRoomCharge - discount).
              await tx.folio.update({
                where: { id: mainFolio.id },
                data: {
                  balance: { increment: effectiveRate },
                  totalCharges: { increment: effectiveRate }
                }
              });

              totalRoomChargesPosted++;
            } else {
              // Recovery runs are idempotent: the failed attempt may already
              // have created this charge. Do not increment the metric again;
              // roomChargesPosted represents unique charge items, not retry
              // attempts.
            }

            if (!isCorporateCharge && roomChargeAmountForCredit > 0.01 && reservation.primaryGuestId) {
              // Apply the property's normal folio credit first, then consume
              // any previous-stay credit held in the City Ledger. This also
              // repairs charges created by an earlier recovery attempt.
              const sameFolioCreditApplied = await applyAvailableFolioCredit(tx, {
                folioId: mainFolio.id,
                propertyId,
                guestId: reservation.primaryGuestId,
                reservationId: reservation.id,
                amount: roomChargeAmountForCredit,
                currency: activeRoom?.currency || property.supportedCurrencies[0] || 'NGN',
                source: 'NIGHT_AUDIT_ROOM_CHARGE',
                description: `Applied guest credit to room charge - ${businessDate.toISOString().split('T')[0]}`,
                appliedBy: actorId!,
                operationKey: roomChargeKey,
                businessDate,
              });
              await applyAvailableGuestLedgerCredit(tx, {
                folioId: mainFolio.id,
                propertyId,
                organizationId: property.organizationId,
                guestId: reservation.primaryGuestId,
                reservationId: reservation.id,
                amount: Math.max(0, roomChargeAmountForCredit - sameFolioCreditApplied),
                currency: activeRoom?.currency || property.supportedCurrencies[0] || 'NGN',
                appliedBy: actorId!,
                operationKey: roomChargeKey,
                businessDate,
                description: `Applied previous-stay guest credit to room charge - ${businessDate.toISOString().split('T')[0]}`,
              });
            }

            // Advance payments can arrive before this night's room charge.
            // Rebuild the cached balance after all credit applications so the
            // posting order cannot leave a stale debt on the folio.
            await reconcileFolioBalanceFromCounters(tx, mainFolio.id);
          }

          // Generate Housekeeping Tasks Idempotently. Housekeeping is best
          // effort: a task conflict or room update failure must not roll back
          // the room charge that was already posted in this transaction.
          try {
            for (const rr of currentAssignments) {
              const room = rr.room;
              if (!room) continue;

            const hkIdempotencyKey = `STAYOVER_${reservation.id}_${room.id}_${nextBusinessDate.toISOString().split('T')[0]}`;
            
            const existingTask = await tx.housekeepingTask.findUnique({
              where: { idempotencyKey: hkIdempotencyKey }
            });

            if (existingTask) {
              totalTasksSkipped++;
              continue; 
            }

            let taskPriority = 'NORMAL';
            if (reservation.priorities && reservation.priorities.some((priority: { type: string }) => priority.type === 'VIP')) {
              taskPriority = 'CRITICAL';
            }

            await tx.housekeepingTask.create({
              data: {
                idempotencyKey: hkIdempotencyKey,
                propertyId,
                roomId: room.id,
                type: 'STAYOVER',
                priority: taskPriority,
                status: 'CLEANING',
                businessDate: nextBusinessDate,
                notes: 'Auto-generated via Night Audit'
              }
            });

            await tx.room.update({
              where: { id: room.id },
              data: {
                housekeepingStatus: 'CLEANING',
                ...(!['OUT_OF_ORDER', 'OUT_OF_SERVICE', 'MAINTENANCE', 'BLOCKED'].includes(room.status)
                  ? { status: 'OCCUPIED' }
                  : {})
              }
            });
            
              totalTasksCreated++;
            }
          } catch (e) {
            console.error(`[Night Audit] Housekeeping task failed for reservation ${reservation.id}; room charge retained:`, e);
            errors++;
            postingExceptions.push({
              reservationId: reservation.id,
              confirmationNumber: reservation.confirmationNumber,
              guestName: reservation.primaryGuest
                ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim()
                : 'Unknown Guest',
              roomNumber: currentAssignments[0]?.room?.number || null,
              stage: 'HOUSEKEEPING',
              message: e instanceof Error ? e.message : String(e),
            });
          }
        }, { maxWait: 10000, timeout: 30000 });

        // Amenity fulfilment is deliberately outside the room-charge
        // transaction. A shortage or configuration problem must never roll
        // back an otherwise valid room charge or stop financial cutover.
        if (professionalOperationsEnabled) {
          if (!amenitiesStageMarked) {
            amenitiesStageMarked = true;
            await markNightAuditStage(auditRun.id, 'GUEST_AMENITIES');
          }
          try {
            const amenityResult = await prisma.$transaction((tx: Prisma.TransactionClient) => postGuestAmenityPackInTransaction(tx, {
              propertyId,
              nightAuditId: auditRun.id,
              reservationId: reservation.id,
              roomId: reservation.reservationRooms[0]?.roomId || null,
              businessDate,
              guestCount: Math.max(1, Number(reservation.adults || 0) + Number(reservation.children || 0)),
              actorId,
            }), { maxWait: 10000, timeout: 30000 });

            if (amenityResult.shortageQuantity > 0) {
              errors += 1;
              postingExceptions.push({
                reservationId: reservation.id,
                confirmationNumber: reservation.confirmationNumber,
                guestName: reservation.primaryGuest
                  ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim()
                  : 'Unknown Guest',
                roomNumber: reservation.reservationRooms[0]?.room?.number || null,
                stage: 'GUEST_AMENITIES',
                message: `Guest amenities partially fulfilled: ${amenityResult.issuedQuantity} issued, ${amenityResult.shortageQuantity} unavailable. ${amenityResult.shortages.map((item) => `${item.name}: ${item.shortage} ${item.unit} short`).join('; ')}`,
              });
            }
          } catch (amenityError) {
            // This is an operational exception, not a financial posting
            // failure. The audit remains eligible to close and the exception
            // is retained for housekeeping/inventory follow-up.
            errors += 1;
            postingExceptions.push({
              reservationId: reservation.id,
              confirmationNumber: reservation.confirmationNumber,
              guestName: reservation.primaryGuest
                ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim()
                : 'Unknown Guest',
              roomNumber: reservation.reservationRooms[0]?.room?.number || null,
              stage: 'GUEST_AMENITIES',
              message: `Guest amenity fulfilment could not be recorded: ${amenityError instanceof Error ? amenityError.message : String(amenityError)}`,
            });
          }
        }
      } catch (e) {
        console.error(`[Night Audit] Failed to process stayover for reservation ${reservation.id}:`, e);
        errors++;
        postingExceptions.push({
          reservationId: reservation.id,
          confirmationNumber: reservation.confirmationNumber,
          guestName: reservation.primaryGuest
            ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim()
            : 'Unknown Guest',
          roomNumber: reservation.reservationRooms?.[0]?.room?.number || null,
          stage: 'ROOM_CHARGE',
          message: e instanceof Error ? e.message : String(e),
        });
      }
        }));

        // Persist progress after each bounded wave. The audit remains in
        // POSTING until every wave completes, but operators get a live and
        // durable count even when the property has many occupied rooms.
        const processed = Math.min(i + offset + postingBatch.length, eligibleReservations.length);
        const checkpointDue = processed - lastReportedProcessed >= PROGRESS_CHECKPOINT_INTERVAL
          || Date.now() - lastProgressAt >= 5000
          || processed === eligibleReservations.length;
        if (checkpointDue) {
          await prisma.nightAudit.update({
            where: { id: auditRun.id },
            data: {
              updatedAt: new Date(),
              notes: `AUDIT_STAGE:ROOM_CHARGES processed=${processed} total=${eligibleReservations.length}`,
            },
          }).catch((e) => console.error('[Night Audit] Progress update failed:', e));
          lastReportedProcessed = processed;
          lastProgressAt = Date.now();
          lastHeartbeat = lastProgressAt;
        } else if (Date.now() - lastHeartbeat > 15000) {
          await prisma.nightAudit.update({
            where: { id: auditRun.id },
            data: { updatedAt: new Date() },
          }).catch((e) => console.error('[Night Audit] Heartbeat failed:', e));
          lastHeartbeat = Date.now();
        }
      }
    }

    await markNightAuditStage(auditRun.id, 'REFERRALS');

    // Reconcile any completed-stay referrals that were created or checked out
    // while the desktop client was offline, or whose first fulfilment attempt
    // failed. This pass is deliberately idempotent: fulfilReachBooking locks
    // the booking and returns the existing commission on repeated audits.
    const pendingReachBookings = await prisma.referralBooking.findMany({
      where: {
        propertyId,
        status: 'BOOKED',
        reservation: { propertyId, status: 'CHECKED_OUT' },
        commission: null,
      },
      select: { id: true, reservationId: true },
    });
    for (const reachBooking of pendingReachBookings) {
      try {
        await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
          const paymentTotal = await tx.payment.aggregate({
            where: { reservationId: reachBooking.reservationId, status: 'COMPLETED' },
            _sum: { amount: true },
          });
          const collectedRevenue = Number(paymentTotal._sum.amount || 0);
          if (collectedRevenue > 0) {
            await fulfilReachBooking(tx, {
              referralBookingId: reachBooking.id,
              collectedRevenue,
              actorId: actorId || userId || '',
              now: new Date(),
            });
          }
        });
      } catch (error) {
        // A single referral must not prevent the property close package from
        // completing; the next audit/reconciliation retry can safely retry it.
        console.error(`[Night Audit] Reach fulfilment failed for ${reachBooking.id}:`, error);
      }
    }

  await markNightAuditStage(auditRun.id, 'FINALIZING');

  // The date was already rolled during cutover. Finish the previous date's
  // posting work and publish a final, immutable audit result.
    const [revenueByCategory, otherItemsByType, roomCount, occupiedCount, posOrders, posFolioItems, guestAmenityTotals, recognizedEventJournals] = await Promise.all([
      prisma.folioItem.groupBy({
        by: ['source', 'revenueCategory', 'revenueClass'],
        where: { folio: { propertyId }, businessDate, type: 'CHARGE', voidedAt: null },
        _sum: { amount: true }
      }),
      prisma.folioItem.groupBy({
        by: ['type'],
        where: { folio: { propertyId }, businessDate, type: { in: ['TAX', 'DISCOUNT', 'REFUND', 'COMPLIMENTARY'] }, voidedAt: null },
        _sum: { amount: true }
      }),
      prisma.room.count({ where: { propertyId, isActive: true } }),
      prisma.reservationRoom.count({
        where: {
          roomId: { not: null },
          status: 'ACTIVE',
          checkIn: { lte: businessDate },
          checkOut: { gt: businessDate },
          reservation: { propertyId, status: 'CHECKED_IN' },
        },
      }),
      prisma.posOrder.findMany({
        // Offline POS orders can have confirmed payments while their header
        // paymentStatus remains UNPAID. Count closed orders with confirmed
        // payments so F&B revenue is not omitted from the audit snapshot.
        where: { propertyId, businessDate, status: 'CLOSED', payments: { some: { status: 'CONFIRMED' } } },
        select: {
          id: true,
          total: true,
          subtotal: true,
          taxAmount: true,
          serviceCharge: true,
          outletId: true,
          items: { select: { quantity: true, unitPrice: true, subtotal: true, product: { select: { itemCode: true } } } },
          payments: { where: { status: 'CONFIRMED' }, select: { amount: true, method: true } },
        },
      }),
      prisma.folioItem.findMany({
        // POS folio items are identified by their POS transaction link. Avoid
        // filtering on the source enum here because older generated Prisma
        // clients may not contain the current POS enum value.
        where: { folio: { propertyId }, businessDate, type: 'CHARGE', posTransactionId: { not: null }, voidedAt: null },
        select: { posTransactionId: true },
      }),
      prisma.stockTransaction.aggregate({
        where: { propertyId, businessDate, source: 'GUEST_AMENITY' },
        _sum: { totalValue: true },
        _count: { id: true },
      }),
      prisma.journalEntry.findMany({
        where: {
          propertyId,
          entryDate: businessDate,
          status: 'POSTED',
          isReversed: false,
          reference: { startsWith: 'EVENT-INVOICE-' },
        },
        select: { reference: true },
      }),
    ]);

    const recognizedCorporateInvoiceIds = recognizedEventJournals
      .map((entry) => entry.reference?.replace('EVENT-INVOICE-', ''))
      .filter((id): id is string => Boolean(id));
    const recognizedCorporateInvoices = recognizedCorporateInvoiceIds.length
      ? await prisma.eventInvoice.findMany({
          where: { id: { in: recognizedCorporateInvoiceIds }, folioId: null, status: { not: 'VOID' } },
          select: { id: true, items: { select: { category: true, grossAmount: true, discountAmount: true, taxAmount: true, totalPrice: true } } },
        })
      : [];

    let roomRevenueVal = 0, fnbRevenueVal = 0, eventFoodRevenueVal = 0, eventHallRevenueVal = 0, eventEquipmentRevenueVal = 0, poolRevenueVal = 0, otherRevenueVal = 0, taxesVal = 0, serviceChargeVal = 0, discountsVal = 0, refundsVal = 0;

    for (const invoice of recognizedCorporateInvoices) {
      for (const item of invoice.items) {
        const gross = Number(item.grossAmount || item.totalPrice || 0);
        const discount = Number(item.discountAmount || 0);
        const tax = Number(item.taxAmount || 0);
        const cat = String(item.category || 'OTHER').toUpperCase();
        if (cat === 'EQUIPMENT') eventEquipmentRevenueVal += gross;
        else if (cat === 'FOOD') eventFoodRevenueVal += gross;
        else eventHallRevenueVal += gross;
        discountsVal += discount;
        taxesVal += tax;
      }
    }
    const ancillaryRevenueByDepartment = new Map<string, number>();
    const sourceLabels: Record<string, string> = {
      SPA: 'Spa',
      LAUNDRY: 'Laundry',
      TRANSPORT: 'Transport',
      TELEPHONE: 'Telephone',
      INTERNET: 'Internet',
      MINIBAR: 'Minibar',
      CITY_LEDGER: 'City Ledger',
      MANUAL: 'Manual Revenue',
    };

    for (const group of revenueByCategory) {
      const amt = Number(group._sum?.amount || 0);
      const revenueClass = String(group.revenueClass || '').toUpperCase();
      // Event billing uses revenueClass to preserve Hall, Equipment, and Food
      // revenue even though event folio items use the generic OTHER source.
      if (revenueClass === 'HALL') {
        eventHallRevenueVal += amt;
        continue;
      }
      if (revenueClass === 'EQUIPMENT') {
        eventEquipmentRevenueVal += amt;
        continue;
      }
      if (revenueClass === 'FOOD' && group.source === 'OTHER') {
        eventFoodRevenueVal += amt;
        continue;
      }
      // ROOM_CHARGE items with revenueCategory=FNB are the Complimentary Breakfast
      // Allocation — they are F&B revenue (GL 4250), not room revenue.
      // Service Charge items are tracked separately in serviceChargeVal.
      // Only ROOM_CHARGE items with revenueCategory=ROOM count as accommodation revenue.
      if ((group.source === 'ROOM_CHARGE' || group.source === 'DAY_USE_ROOM_CHARGE') && group.revenueCategory === 'FNB') fnbRevenueVal += amt;
      else if ((group.source === 'ROOM_CHARGE' || group.source === 'DAY_USE_ROOM_CHARGE') && group.revenueCategory === 'OTHER') serviceChargeVal += amt;
      else if (group.source === 'ROOM_CHARGE' || group.source === 'DAY_USE_ROOM_CHARGE' || group.revenueCategory === 'ROOM') roomRevenueVal += amt;
      else if (group.source === 'POS' || group.revenueCategory === 'FNB') fnbRevenueVal += amt;
      else if (group.revenueCategory === 'OTHER') {
        const department = sourceLabels[String(group.source)] || 'Other';
        if (department === 'Other') otherRevenueVal += amt;
        else ancillaryRevenueByDepartment.set(department, (ancillaryRevenueByDepartment.get(department) || 0) + amt);
      }
      else if (group.revenueCategory === 'TAX') taxesVal += amt;
    }

    // POS orders paid directly by cash/card are not represented by folio
    // items. Add them to F&B revenue, while excluding room-charge orders that
    // already have a POS folio item so the same sale is never counted twice.
    const posOutlets = await prisma.posOutlet.findMany({ where: { propertyId }, select: { id: true, type: true } });
    const outletTypes = new Map(posOutlets.map((outlet: { id: string; type: string }) => [outlet.id, outlet.type]));

    const posFolioOrderIds = new Set(posFolioItems.map((item) => item.posTransactionId).filter(Boolean));
    for (const order of posOrders) {
      if (posFolioOrderIds.has(order.id)) continue;
      const complimentary = order.payments
        .filter((payment) => String(payment.method).toUpperCase() === 'COMPLIMENTARY')
        .reduce((sum, payment) => sum + Number(payment.amount), 0);
      
      const netPaid = Math.max(0, Number(order.total) - complimentary);
      const outletType = order.outletId ? outletTypes.get(order.outletId) : null;
      
      let allocatedRevenue = 0;
      let orderPool = 0;
      let orderFnb = 0;
      
      for (const item of (order.items || [])) {
        // Some legacy/offline POS payloads persisted subtotal as zero while
        // retaining the authoritative quantity and unit price. A zero here
        // makes the whole paid order look like residual/Other revenue.
        const persistedSubtotal = Number(item.subtotal);
        const itemSubtotal = persistedSubtotal > 0
          ? persistedSubtotal
          : Number(item.quantity) * Number(item.unitPrice);
        if (itemSubtotal <= 0) continue;
        allocatedRevenue += itemSubtotal;
        
        const isPoolPass = item.product?.itemCode?.startsWith('REC-POOL');
        if (isPoolPass || outletType === 'RECREATION') {
          orderPool += itemSubtotal;
        } else {
          orderFnb += itemSubtotal;
        }
      }
      
      const tax = Number(order.taxAmount || 0);
      const serviceCharge = Number(order.serviceCharge || 0);
      
      // Allocate partial payments in the same order as the bill: revenue,
      // then tax, then service charge. Never classify a payment shortfall as
      // Other Revenue merely because the order was only partly settled.
      const revenuePaid = Math.min(netPaid, allocatedRevenue);
      const revenueRatio = allocatedRevenue > 0 ? revenuePaid / allocatedRevenue : 0;
      fnbRevenueVal += orderFnb * revenueRatio;
      poolRevenueVal += orderPool * revenueRatio;

      let unapplied = Math.max(0, netPaid - revenuePaid);
      const taxPaid = Math.min(tax, unapplied);
      taxesVal += taxPaid;
      unapplied -= taxPaid;
      const serviceChargePaid = Math.min(serviceCharge, unapplied);
      serviceChargeVal += serviceChargePaid;
      unapplied -= serviceChargePaid;

      // A legacy order can have no item allocation. Its paid net amount is
      // still POS/F&B production, not Other Revenue; only a true overage is
      // left in Other Revenue for accountant review.
      if (allocatedRevenue === 0) {
        fnbRevenueVal += Math.max(0, netPaid - tax - serviceCharge);
        unapplied = 0;
      }
      if (unapplied > 0.01) otherRevenueVal += unapplied;
    }

    for (const group of otherItemsByType) {
      const amt = Number(group._sum?.amount || 0);
      if (group.type === 'TAX') taxesVal += amt;
      else if (group.type === 'DISCOUNT' || group.type === 'COMPLIMENTARY') discountsVal += Math.abs(amt);
      else if (group.type === 'REFUND') refundsVal += amt;
    }

    // Since NightAuditFinancialSnapshot schema does not have a pool or service charge bucket,
    // we logically fold them into otherRevenueVal and taxes for the gross calculations.
    // The departmentReconciliation accurately reflects their GL split.
    const ancillaryRevenueTotal = [...ancillaryRevenueByDepartment.values()].reduce((sum, amount) => sum + amount, 0);
    const schemaOtherRevenue = otherRevenueVal + ancillaryRevenueTotal + eventFoodRevenueVal + poolRevenueVal + serviceChargeVal + eventHallRevenueVal + eventEquipmentRevenueVal;

    const grossRevenueVal = roomRevenueVal + fnbRevenueVal + schemaOtherRevenue;
    const netRevenueVal = grossRevenueVal - discountsVal - refundsVal;

    const totalRoomRevenue = roomRevenueVal;
    const guestAmenityCostVal = Math.abs(Number(guestAmenityTotals._sum.totalValue || 0));
    const netRoomContributionVal = totalRoomRevenue - guestAmenityCostVal;
    const totalRevenueValue = grossRevenueVal;
    const occupancy = roomCount ? (occupiedCount / roomCount) * 100 : 0;
    const adr = occupiedCount ? totalRoomRevenue / occupiedCount : 0;
  const revpar = roomCount ? totalRoomRevenue / roomCount : 0;
  const journalBusinessDate = new Date(businessDate.getTime());

  const roomChargeExceptions = postingExceptions.filter((exception) => exception.stage === 'ROOM_CHARGE');
  if (roomChargeExceptions.length > 0) {
    throw new Error(
      `BLOCKER:Night Audit could not post ${roomChargeExceptions.length} room charge(s). Resolve the listed financial posting errors and retry the audit.`,
    );
  }

  const [completedAudit, finalErrors, finalHasExceptions] = await prisma.$transaction(async (tx) => {
    let txErrors = errors;
    const uniqueRoomChargeCount = await tx.folioItem.count({
      where: {
        folio: { propertyId },
        nightAuditRunId: auditRun.id,
        source: 'ROOM_CHARGE',
        type: 'CHARGE',
        voidedAt: null,
      },
    });
    const journalPosting = await postNightAuditJournal(tx, {
      propertyId,
      businessDate: journalBusinessDate,
      auditId: auditRun.id,
      createdBy: userId,
    });
    if (journalPosting.status !== 'POSTED') {
      txErrors++;
      console.error('[Night Audit] Accounting journal was not posted:', journalPosting);
      throw new Error(`BLOCKER:Night Audit cannot close without a posted accounting journal (${journalPosting.status}).`);
    }

    const postedJournals = await tx.journalEntry.findMany({
      where: { propertyId, entryDate: journalBusinessDate, status: 'POSTED', isReversed: false },
      select: { id: true },
    });
    const journalLines = postedJournals.length ? await tx.journalEntryLine.findMany({
      where: { entryId: { in: postedJournals.map((entry) => entry.id) } },
      select: { debit: true, credit: true, account: { select: { code: true } } },
    }) : [];
    
    const glCredit = (code: string) => journalLines.filter((line) => line.account.code === code).reduce((sum, line) => sum + Number(line.credit), 0);
    const glDebit = (code: string) => journalLines.filter((line) => line.account.code === code).reduce((sum, line) => sum + Number(line.debit), 0);
    const revenueMap = getStringRecord(isRecord(property.settings) ? isRecord(property.settings.accountingConfig) ? property.settings.accountingConfig.revenueAccounts : undefined : undefined);
    const eventHallCode = revenueMap.EVENT_HALL || '4300';
    const eventEquipmentCode = revenueMap.EVENT_EQUIPMENT || '4300';
    const eventTotal = eventHallRevenueVal + eventEquipmentRevenueVal;
    const sharedEventGl = eventHallCode === eventEquipmentCode ? glCredit(eventHallCode) : 0;
    const eventHallGl = eventHallCode === eventEquipmentCode
      ? (eventTotal > 0 ? sharedEventGl * eventHallRevenueVal / eventTotal : 0)
      : glCredit(eventHallCode);
    const eventEquipmentGl = eventHallCode === eventEquipmentCode
      ? sharedEventGl - eventHallGl
      : glCredit(eventEquipmentCode);
    const otherRevenueTotal = otherRevenueVal + ancillaryRevenueTotal;
    const otherRevenueGl = glCredit('4400');
    const allocateOtherGl = (amount: number) => otherRevenueTotal > 0 ? otherRevenueGl * amount / otherRevenueTotal : 0;
    // F&B GL 4250 contains gross POS/room-F&B credits. Complimentary POS
    // sales are intentionally excluded from the source revenue total, so
    // remove their 4950 contra-revenue debit before reconciling. Event Food
    // shares 4250 and must receive only its proportional share; assigning the
    // full GL balance to both departments creates a permanent false variance.
    const netFnbGl = glCredit('4250') - glDebit('4950');
    const fnbAndEventFoodSource = fnbRevenueVal + eventFoodRevenueVal;
    const eventFoodGl = fnbAndEventFoodSource > 0
      ? netFnbGl * (eventFoodRevenueVal / fnbAndEventFoodSource)
      : 0;
    const departmentReconciliation = [
      { department: 'Rooms', source: roomRevenueVal, gl: glCredit('4050') },
      { department: 'F&B/POS', source: fnbRevenueVal, gl: netFnbGl - eventFoodGl },
      { department: 'Event Food', source: eventFoodRevenueVal, gl: eventFoodGl },
      { department: 'Recreation/Pool', source: poolRevenueVal, gl: glCredit('4100') },
      { department: 'Event Hall', source: eventHallRevenueVal, gl: eventHallGl },
      { department: 'Event Equipment', source: eventEquipmentRevenueVal, gl: eventEquipmentGl },
      { department: 'Other', source: otherRevenueVal, gl: allocateOtherGl(otherRevenueVal) },
      ...[...ancillaryRevenueByDepartment.entries()].map(([department, source]) => ({ department, source, gl: allocateOtherGl(source) })),
      { department: 'Taxes', source: taxesVal, gl: glCredit('2200') },
      { department: 'Service Charge', source: serviceChargeVal, gl: glCredit('2210') },
    ].map((row) => ({ ...row, difference: row.source - row.gl, status: Math.abs(row.source - row.gl) < 0.01 ? 'MATCHED' : 'VARIANCE' }));
    
    const hasDepartmentVariance = departmentReconciliation.some((row) => row.status === 'VARIANCE');
    
    const balanceProofRows = await buildNightAuditBalanceProof(tx, { propertyId, businessDate });
    const balanceRows = balanceProofRows.map((row) => ({ ...row, propertyId, businessDate }));
    const balanceProofStatus = balanceProofRows.every((row) => row.status === 'PROVEN') ? 'PROVEN' : balanceProofRows.some((row) => row.status === 'HAS_VARIANCE') ? 'HAS_VARIANCE' : 'INCOMPLETE';
    
    const [paymentMethodTotals, unresolvedExceptionCount, latePostingCount, voidCount, adjustmentCount, cashTotals] = await Promise.all([
      tx.payment.groupBy({ by: ['method'], where: { propertyId, businessDate, status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] } }, _sum: { amount: true }, _count: { id: true } }),
      tx.transactionException.count({ where: { propertyId, businessDate, status: { in: ['OPEN', 'PENDING_APPROVAL'] } } }),
      tx.folioItem.count({ where: { folio: { propertyId }, businessDate, isLatePosting: true, voidedAt: null } }),
      tx.folioItem.count({ where: { folio: { propertyId }, businessDate, voidedAt: { not: null } } }),
      tx.folioItem.count({ where: { folio: { propertyId }, businessDate, type: 'ADJUSTMENT', voidedAt: null } }),
      tx.posSession.aggregate({ where: { propertyId, businessDate }, _sum: { expectedCash: true, actualCash: true, variance: true } }),
    ]);
    const paymentTotals = paymentMethodTotals.map((row) => ({ method: row.method, amount: Number(row._sum.amount || 0), count: row._count.id }));
    const snapshotReconciliationStatus = balanceProofStatus === 'PROVEN' && journalPosting.status === 'POSTED' && unresolvedExceptionCount === 0 && !hasDepartmentVariance ? 'RECONCILED' : 'HAS_EXCEPTIONS';
    // Balance-proof and department variances are retained in the close
    // package as reconciliation exceptions. They must not change the audit
    // lifecycle state: the financial posting is complete when the journal is
    // posted, while the reconciliation controls remain open for review.
    const closeHasExceptions = postingExceptions.length > 0
      || hasDepartmentVariance
      || balanceProofStatus !== 'PROVEN'
      || unresolvedExceptionCount > 0
      || (grossRevenueVal > 0 && postedJournals.length === 0);
    
    const closeSourceTotals = {
      roomRevenue: roomRevenueVal,
      fnbRevenue: fnbRevenueVal,
      otherRevenue: schemaOtherRevenue,
      taxes: taxesVal,
      discounts: discountsVal,
      refunds: refundsVal,
      grossRevenue: grossRevenueVal,
      netRevenue: netRevenueVal,
      guestAmenityCost: guestAmenityCostVal,
      netRoomContribution: netRoomContributionVal,
      paymentTotals,
      cashExpected: Number(cashTotals._sum.expectedCash || 0),
      cashDeclared: Number(cashTotals._sum.actualCash || 0),
      cashVariance: Number(cashTotals._sum.variance || 0),
      unresolvedExceptionCount,
      latePostingCount,
      voidCount,
      adjustmentCount,
    };
    const closeBalanceProof = {
      status: balanceProofStatus,
      reason: 'Account-level balance rows are preserved with the close package; unavailable ledgers remain explicitly marked.',
      ledgers: balanceProofRows,
      journal: { postedEntryCount: postedJournals.length, status: journalPosting.status, missingAccounts: journalPosting.missingAccounts },
    };
    const closeControlSummary = {
      errors: txErrors,
      roomChargesPosted: uniqueRoomChargeCount,
      tasksCreated: totalTasksCreated,
      tasksSkipped: totalTasksSkipped,
      occupancy,
      adr,
      revpar,
      journalPosting,
      balanceProofStatus,
      departmentReconciliation,
    };
    const closeReportManifest = [
      'managers-flash', 'detailed-revenue', 'trial-balance', 'cashier-summary',
      'payment-method-reconciliation', 'tax-summary', 'guest-ledger', 'city-ledger',
      'no-show', 'room-status', 'voids-and-adjustments', 'discounts-and-complimentary',
      'refunds', 'late-postings', 'pos-settlement', 'exception-register',
      'audit-acknowledgements', 'final-gl-journal',
    ].map((key) => ({ key, auditId: auditRun.id, businessDate: businessDate.toISOString() }));
    
    const closePackageHash = crypto.createHash('sha256').update(JSON.stringify({
      runReference,
      businessDate: businessDate.toISOString(),
      closeSourceTotals,
      closeBalanceProof,
      closeControlSummary,
      closeReportManifest,
      journalEntryIds: postedJournals.map((entry) => entry.id),
      journalPosting,
      departmentReconciliation,
    })).digest('hex');

    // Freeze the movement register at the audit cutoff. Reports for this
    // business date must remain stable even if the reservations change after
    // the audit completes.
    const movementCapturedAt = new Date();
    const movementReservations = await tx.reservation.findMany({
      where: {
        propertyId,
        OR: [{ checkIn: businessDate }, { checkOut: businessDate }],
      },
      select: {
        id: true,
        confirmationNumber: true,
        source: true,
        status: true,
        checkIn: true,
        checkOut: true,
        adults: true,
        children: true,
        primaryGuest: { select: { firstName: true, lastName: true } },
        reservationRooms: {
          where: {
            checkIn: { lte: businessDate },
            checkOut: { gte: businessDate },
          },
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { room: { select: { number: true, roomType: { select: { name: true } } } } },
        },
        folios: { select: { balance: true } },
      },
    });
    const movementSnapshots = movementReservations.flatMap((reservation) => {
      const cancelled = reservation.status === 'CANCELLED';
      const guestName = `${reservation.primaryGuest?.firstName || ''} ${reservation.primaryGuest?.lastName || ''}`.replace(/\s+/g, ' ').trim() || 'Unknown guest';
      const room = reservation.reservationRooms[0]?.room;
      const folioBalance = reservation.folios.reduce((sum, folio) => sum + Number(folio.balance || 0), 0);
      const base = {
        nightAuditId: auditRun.id,
        propertyId,
        businessDate,
        reservationId: reservation.id,
        confirmationNumber: reservation.confirmationNumber,
        guestName,
        roomNumber: room?.number ? String(room.number) : null,
        roomType: room?.roomType?.name || null,
        source: String(reservation.source),
        status: String(reservation.status),
        adults: reservation.adults,
        children: reservation.children,
        folioBalance,
        capturedAt: movementCapturedAt,
      };
      if (cancelled) return [{ ...base, movementType: 'CANCELLATION' }];
      const rows = [] as Array<typeof base & { movementType: string }>;
      if (reservation.checkIn.getTime() === businessDate.getTime()) rows.push({ ...base, movementType: 'ARRIVAL' });
      if (reservation.checkOut.getTime() === businessDate.getTime()) rows.push({ ...base, movementType: 'DEPARTURE' });
      return rows;
    });
    await tx.nightAuditMovementSnapshot.deleteMany({ where: { nightAuditId: auditRun.id } });
    if (movementSnapshots.length) {
      await tx.nightAuditMovementSnapshot.createMany({ data: movementSnapshots });
    }

    // Freeze the breakfast entitlement at the same audit cutoff as the other
    // operational snapshots. Offline terminals must use this audited list for
    // the new business date; deriving eligibility from a later reservation
    // status can lose a guest after checkout or after a stale sync.
    const breakfastConfig = resolveBreakdownConfig(isRecord(property.settings) ? property.settings : undefined);
    const breakfastReservations = await tx.reservation.findMany({
      where: {
        propertyId,
        status: 'CHECKED_IN',
        reservationRooms: {
          some: {
            status: 'ACTIVE',
            checkIn: { lte: businessDate },
            checkOut: { gt: businessDate },
          },
        },
      },
      select: {
        id: true,
        primaryGuestId: true,
        adults: true,
        primaryGuest: { select: { firstName: true, lastName: true } },
        corporateAccount: { select: { ratePlan: { select: { includeFoodAllocation: true } } } },
        reservationRooms: {
          where: {
            status: 'ACTIVE',
            checkIn: { lte: businessDate },
            checkOut: { gt: businessDate },
          },
          select: {
            id: true,
            roomId: true,
            adults: true,
            discountType: true,
            discountAmount: true,
            room: { select: { number: true } },
          },
        },
      },
    }) as BreakfastReservationSnapshotSource[];
    const breakfastSnapshotRows = breakfastReservations.flatMap((reservation) => {
      const corporateFoodOverride = reservation.corporateAccount?.ratePlan
        ? Boolean(reservation.corporateAccount.ratePlan.includeFoodAllocation)
        : null;
      const guestName = `${reservation.primaryGuest?.firstName || ''} ${reservation.primaryGuest?.lastName || ''}`.replace(/\s+/g, ' ').trim() || 'In-House Guest';
      const maxCoversAllowed = Math.max(1, reservation.adults || 1);

      return reservation.reservationRooms.map((room) => {
        const isDiscounted = Boolean(room.discountType) || Number(room.discountAmount || 0) > 0;
        const eligible = typeof corporateFoodOverride === 'boolean'
          ? corporateFoodOverride
          : !isDiscounted || breakfastConfig.allowComplimentaryFoodOnDiscountedRooms;
        const reason = eligible
          ? null
          : corporateFoodOverride === false
            ? 'Complimentary breakfast is excluded under this corporate rate agreement.'
            : 'Complimentary breakfast is suppressed on discounted room rates.';

        return {
          id: crypto.randomUUID(),
          propertyId,
          businessDate,
          redeemableBusinessDate: nextBusinessDate,
          reservationId: reservation.id,
          reservationRoomId: room.id,
          guestId: reservation.primaryGuestId!,
          roomId: room.roomId,
          roomNumber: room.room?.number || 'Unassigned',
          guestName,
          maxCoversAllowed,
          status: eligible ? 'ELIGIBLE' : 'INELIGIBLE',
          reason,
        };
      });
    });
    await tx.breakfastEligibilitySnapshot.deleteMany({
      where: { propertyId, redeemableBusinessDate: nextBusinessDate },
    });
    if (breakfastSnapshotRows.length) {
      await tx.breakfastEligibilitySnapshot.createMany({ data: breakfastSnapshotRows });
    }

    const runUpdate = await tx.nightAudit.update({
      where: { id: auditRun.id },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(),
        tasksCreated: { increment: totalTasksCreated },
        tasksSkipped: { increment: totalTasksSkipped },
        roomChargesPosted: uniqueRoomChargeCount,
        errors: { increment: txErrors },
        exceptions: postingExceptions.length > 0 ? postingExceptions : undefined,
        totalRoomRevenue,
        totalRevenue: totalRevenueValue,
        occupancy,
        adr,
        revpar,
      }
    });

    // A new business date closes the operational window for unresolved
    // amenity shortages from earlier audits. They remain immutable evidence,
    // but must never appear in the new housekeeping queue or be issued after
    // the guest's audit window has expired.
    await tx.guestAmenityFulfillment.updateMany({
      where: {
        propertyId,
        businessDate: { lt: businessDate },
        status: { in: ['PENDING', 'PARTIALLY_FULFILLED'] },
        voidedAt: null,
      },
      data: {
        status: 'VOIDED',
        reason: 'Voided when a subsequent Night Audit completed for the property.',
        voidedAt: new Date(),
        voidedByNightAuditId: auditRun.id,
      },
    });

    await tx.nightAuditFinancialSnapshot.create({
      data: {
        nightAuditId: auditRun.id,
        roomRevenue: roomRevenueVal,
        guestAmenityCost: guestAmenityCostVal,
        netRoomContribution: netRoomContributionVal,
        fnbRevenue: fnbRevenueVal,
        otherRevenue: schemaOtherRevenue,
        taxes: taxesVal,
        discounts: discountsVal,
        refunds: refundsVal,
        grossRevenue: grossRevenueVal,
        netRevenue: netRevenueVal,
        paymentTotals,
        cashExpected: Number(cashTotals._sum.expectedCash || 0),
        cashDeclared: Number(cashTotals._sum.actualCash || 0),
        cashVariance: Number(cashTotals._sum.variance || 0),
        unresolvedExceptionCount,
        latePostingCount,
        voidCount,
        adjustmentCount,
        journalEntryIds: postedJournals.map((entry) => entry.id),
        reconciliationStatus: snapshotReconciliationStatus,
        snapshotHash: closePackageHash,
        finalizedAt: new Date(),
      }
    });

    await tx.nightAuditClosePackage.create({
      data: {
        nightAuditId: auditRun.id,
        propertyId,
        businessDate,
        status: closeHasExceptions
          ? 'COMPLETED_WITH_EXCEPTIONS'
          : 'COMPLETED',
        sourceTotals: closeSourceTotals,
        balanceProof: closeBalanceProof,
        controlSummary: closeControlSummary,
        reportManifest: closeReportManifest,
        journalEntryIds: postedJournals.map((entry) => entry.id),
        packageHash: closePackageHash,
        createdBy: userId,
        finalizedAt: new Date(),
        accountBalances: { create: balanceRows },
      },
    });

    await tx.property.update({
      where: { id: propertyId },
      data: {
        businessDate: nextBusinessDate,
        breakfastEligibilitySnapshotDate: nextBusinessDate,
        lastAuditAt: new Date(),
        auditStatus: 'COMPLETED'
      }
    });

    // Offline terminals may have opened operational shifts while the cloud
    // audit was pending. Their session-start events are accepted as
    // PENDING_CLOUD_APPROVAL, while orders/payments remain retryable. Once
    // this audit closes, move those sessions onto the newly-open business
    // date and release them atomically so queued transactions can post.
    await tx.posSession.updateMany({
      where: {
        propertyId,
        status: 'OPEN',
        controlStatus: 'PENDING_CLOUD_APPROVAL',
        businessDate,
      },
      data: {
        businessDate: nextBusinessDate,
        controlStatus: 'OPEN',
        reason: `Cloud Night Audit approved offline shift for ${nextBusinessDate.toISOString().slice(0, 10)}`,
      },
    });

    const roomStatusCounts = await tx.room.groupBy({
      by: ['status'],
      where: { propertyId },
      _count: { status: true }
    });
    const outOfOrderRooms = (roomStatusCounts as RoomStatusCount[]).find((room) => room.status === 'OUT_OF_ORDER')?._count.status ?? 0;
    const outOfServiceRooms = ((roomStatusCounts as RoomStatusCount[]).find((room) => room.status === 'OUT_OF_SERVICE')?._count.status ?? 0)
      + ((roomStatusCounts as RoomStatusCount[]).find((room) => room.status === 'MAINTENANCE')?._count.status ?? 0);
    const blockedRooms = (roomStatusCounts as RoomStatusCount[]).find((room) => room.status === 'BLOCKED')?._count.status ?? 0;

    await tx.occupancySnapshot.upsert({
      where: { propertyId_businessDate: { propertyId, businessDate } },
      create: {
        propertyId,
        businessDate,
        totalRooms: roomCount,
        occupiedRooms: occupiedCount,
        availableRooms: Math.max(0, roomCount - occupiedCount - outOfOrderRooms - outOfServiceRooms - blockedRooms),
        outOfOrderRooms,
        outOfServiceRooms,
        blockedRooms,
        occupancyPct: occupancy,
        adr,
        revpar,
        currency: property.supportedCurrencies?.[0] || 'NGN',
      },
      update: {
        occupancyPct: occupancy,
        adr,
        revpar,
        totalRooms: roomCount,
        occupiedRooms: occupiedCount,
        availableRooms: Math.max(0, roomCount - occupiedCount - outOfOrderRooms - outOfServiceRooms - blockedRooms),
        outOfOrderRooms,
        outOfServiceRooms,
        blockedRooms,
      }
    });

    await tx.auditLog.create({
      data: {
        organizationId: property.organizationId,
        propertyId,
        userId,
        userEmail: userEmail || 'unknown@system.local',
        userRole,
        action: 'NIGHT_AUDIT_COMPLETED',
        resource: 'NightAudit',
        resourceId: auditRun.id,
        newValue: {
          tasksCreated: totalTasksCreated,
          chargesPosted: totalRoomChargesPosted,
          phase: 'COMPLETED',
          businessDate,
          nextBusinessDate,
          occupancy,
          totalRoomRevenue,
        },
        ipAddress: reqIp,
        userAgent: reqUserAgent,
        requestId: crypto.randomUUID(),
      }
    });

    await tx.hotelActivityEvent.create({
      data: {
        propertyId,
        businessDate,
        occurredAt: new Date(),
        category: 'NIGHT_AUDIT',
        eventType: 'NIGHT_AUDIT_COMPLETED',
        actorId: userId,
        actorName: 'SYSTEM',
        title: `Night Audit Completed for ${businessDate.toISOString().split('T')[0]}`,
        description: `Successfully closed business date. Gross Revenue: ${grossRevenueVal.toLocaleString()}.`,
        severity: 'INFO',
        metadata: {
          auditId: auditRun.id,
          tasksCreated: totalTasksCreated,
          errors: txErrors
        }
      }
    });

    return [runUpdate, txErrors, closeHasExceptions];
  }, { maxWait: 15000, timeout: 60000 });
  
  errors = finalErrors;
  const completedWithExceptions = Boolean(finalHasExceptions);

  try {
    const prop = await prisma.property.findUnique({ where: { id: propertyId } });
    if (prop) {
      await NotificationEngine.emit({
        type: completedWithExceptions ? 'NIGHT_AUDIT_DISCREPANCY' : 'NIGHT_AUDIT_COMPLETED',
        organizationId: prop.organizationId,
        propertyId: prop.id,
        entityType: 'night_audit',
        entityId: completedAudit.id,
        idempotencyKey: `night_audit_completed_${completedAudit.id}`,
        metadata: {
          tasksCreated: totalTasksCreated,
          errors,
          completedWithExceptions,
        }
      });
    }
  } catch (notifErr) {
    console.error('[Night Audit] Failed to emit completion notification', notifErr);
  }

  return {
    auditId: completedAudit.id,
    tasksCreated: totalTasksCreated,
    tasksSkipped: totalTasksSkipped,
    roomChargesPosted: totalRoomChargesPosted,
    leaseInvoicesGenerated: leaseBilling.processedCount,
    errors,
    completedWithExceptions,
  };
  } catch (error) {
    await prisma.nightAudit.update({
      where: { id: auditRun.id },
      data: {
        status: 'FAILED',
        completedAt: null,
        errors: postingExceptions.length > 0 ? postingExceptions.length : 1,
        exceptions: postingExceptions.length > 0 ? postingExceptions : undefined,
        notes: error instanceof Error ? error.message : String(error),
      }
    }).catch((updateError) => console.error('[Night Audit] Failed to mark run FAILED:', updateError));
    await prisma.property.update({
      where: { id: propertyId },
      data: { auditStatus: 'FAILED' }
    }).catch((updateError) => console.error('[Night Audit] Failed to mark property audit FAILED:', updateError));
    throw error;
  }
}
