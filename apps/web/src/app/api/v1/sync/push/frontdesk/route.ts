import { NextRequest, NextResponse } from "next/server";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import prisma, { readCorporateCreditExposure, PaymentMethod } from "@hotel-pms/db";
import { createHash, randomUUID } from "crypto";
import { compare } from "bcryptjs";
import { NotificationEngine } from "@/lib/notification-engine";
import { encrypt } from "@/lib/encryption";
import { getReducedStayEstimate } from "@/lib/refunds/reduced-stay";
import { calculateNoShowAssessment } from "@/lib/refunds/no-show";
import { calculateFolioTotals } from "@/lib/finance/folio-totals";
import { applyAvailableFolioCredit } from "@/lib/finance/apply-folio-credit";
import { applyAvailableGuestLedgerCredit } from "@/lib/finance/apply-guest-ledger-credit";
import { reconcileFolioBalanceFromCounters } from "@/lib/finance/reconcile-folio-balance";
import { isNightAuditCutoverActive, reconcileOfflineSessionOpenDate } from "@/lib/night-audit-guard";
import { ensureFrontdeskRecoveryShiftWithClient, type FrontdeskRecoveryShiftArgs } from "@/lib/frontdesk-recovery";
import { getPropertyBusinessDate, reconcileOfflineReservationDates } from "@/lib/date-utils";
import { getApprovedRoomDiscount } from "@/lib/finance/approved-room-discount";
import { computeRateBreakdown, resolveBreakdownConfig } from "@/lib/room-rate-breakdown";
import { hasEntitlement } from "@/lib/auth/entitlement";
import { InventoryService } from "@/lib/inventory/InventoryService";
import { routeFoliosToCityLedger } from "@/lib/finance/route-folio-to-city-ledger";
import { FolioPaymentAccountingService } from "@/lib/services/folio-payment-accounting-service";
import { CityLedgerAccountingService } from "@/lib/services/city-ledger-accounting-service";
import { GeneralLedgerService } from "@/lib/services/general-ledger-service";
import { GLMappingService } from "@/lib/services/gl-mapping-service";
import { queueCancellationRefunds as queueCancellationRefundsProfessional } from "@/lib/finance/queue-cancellation-refund";
import { QueuePublisher } from "@/lib/integrations/ota/queue";
import { fulfilReachBooking } from "@/lib/reach-commission";
import { emitShiftDecisionNotification } from '@/lib/services/shift-notification-service';
import { isConcessionManagementPosition } from '@/lib/concession-accountability';
import { createOfflineSyncTicket, resolveOfflineSyncTicket } from '@/lib/support/offline-sync-ticket';
import { recordReservationCheckoutAudit } from '@/lib/audit/reservation-checkout-audit';
import { SharedReservationService } from '@/lib/services/reservation-service';
import { addReservationPartyMember } from '@/lib/services/reservation-party-service';
import {
  hasExistingNightAuditRoomChargeForDayUse,
  resolveCloudFolioIdForEvent,
} from '@/lib/sync/folio-resolution';
import {
  FRONTDESK_SESSION_EVENTS,
  cloudWinsOperationalConflict,
  requiresFrontdeskSession,
  shouldAutoSubmitRecoveryShift,
} from '@/lib/frontdesk-financial-policy';

const parseLocalDateString = (dateString: string | Date | undefined): Date | undefined => {
  if (!dateString) return undefined;
  if (dateString instanceof Date) return dateString;
  const datePart = String(dateString).split('T')[0];
  return new Date(datePart + 'T00:00:00.000Z');
};

const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

const isDependencyNotReadyError = (error: unknown): boolean =>
  typeof (error as any)?.message === "string" &&
  (error as any).message.startsWith("DEPENDENCY_NOT_READY:");

// Recovery sessions are created before the enclosing HotelEvent transaction
// because older offline events may arrive without a cashier session ID. Use a
// stable UUID for that recovery record so retrying the same event cannot create
// another temporary session after the first one has already been submitted.
function recoverySessionIdForEvent(idempotencyKey: string, eventId: string): string {
  const digest = createHash("sha256")
    .update(`frontdesk-recovery:${idempotencyKey || eventId}`)
    .digest("hex");
  const bytes = Buffer.from(digest.slice(0, 32), "hex");
  // UUID v5 shape: deterministic, while still valid for Prisma's UUID type.
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

// Separate offline financial events from the same cashier/business date must
// share one recovery shift. This prevents one temporary shift per event when
// a terminal reconnects with several deferred operations at once.
function recoverySessionIdForScope(propertyId: string, staffId: string, businessDate: Date): string {
  const digest = createHash("sha256")
    .update(`frontdesk-recovery-scope:${propertyId}:${staffId}:${businessDate.toISOString().slice(0, 10)}`)
    .digest("hex");
  const bytes = Buffer.from(digest.slice(0, 32), "hex");
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Recovery shifts are a controlled late-posting mechanism, not a way to
 * bypass Night Audit. Keep the decision at the creation boundary so a
 * reconnect racing the audit close cannot create a new financial session.
 */
async function assertFrontdeskRecoveryAllowed(propertyId: string): Promise<void> {
  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { auditStatus: true },
  });
  if (!property) throw new Error("PROPERTY_NOT_FOUND");

  const auditStatus = String(property.auditStatus || "OPEN").toUpperCase();
  if (["IN_PROGRESS", "POSTING", "FAILED", "PENDING", "OVERDUE"].includes(auditStatus)) {
    throw new Error(`RETRYABLE_SHIFT_REOPEN:Night Audit is not complete (${auditStatus})`);
  }
  if (await isNightAuditCutoverActive(propertyId)) {
    throw new Error("RETRYABLE_SHIFT_REOPEN:Night Audit is in progress");
  }
}

async function resolveBeneficiaryStaff(tx: any, value: unknown, propertyId: string) {
  if (!isUuid(value)) throw new Error("INVALID_BENEFICIARY_STAFF");
  const staff = await tx.staff.findFirst({
    where: { id: value, propertyAccess: { has: propertyId }, isActive: true },
    select: { id: true },
  });
  if (!staff) throw new Error("INVALID_BENEFICIARY_STAFF");
  return staff.id;
}

async function resolveAcknowledgingStaff(tx: any, value: unknown, propertyId: string) {
  if (!isUuid(value)) throw new Error("INVALID_ACKNOWLEDGING_STAFF");
  const staff = await tx.staff.findFirst({
    where: { id: value, propertyAccess: { has: propertyId }, isActive: true },
    select: { id: true, position: true },
  });
  if (!staff || !isConcessionManagementPosition(staff.position)) throw new Error("INVALID_ACKNOWLEDGING_STAFF");
  return staff.id;
}

function isMatchingCheckoutTransfer(checkoutEvent: any, transferEvent: any): boolean {
  if (
    checkoutEvent?.aggregateType !== "RESERVATION" ||
    checkoutEvent?.eventType !== "CHECK_OUT" ||
    transferEvent?.aggregateType !== "FOLIO" ||
    transferEvent?.eventType !== "GUEST_CREDIT_TRANSFER"
  ) return false;

  const transferPayload = typeof transferEvent.payloadJson === "string"
    ? (() => {
        try { return JSON.parse(transferEvent.payloadJson); } catch { return {}; }
      })()
    : (transferEvent.payloadJson || {});
  return transferPayload.reservationId === checkoutEvent.aggregateId;
}

/**
 * Persist the approval side-effect for an offline discount independently of
 * HotelEvent idempotency. A discount event may be recorded before its room
 * dependency exists, or the original transaction may fail after the event is
 * recorded. Reconciliation must therefore be safe to run repeatedly.
 */
async function reconcileOfflineRoomDiscount(
  tx: any,
  args: {
    propertyId: string;
    aggregateId: string;
    idempotencyKey: string;
    actorId: string;
    payload: Record<string, any>;
  },
) {
  const reservationRoomId = args.payload.reservationRoomId || args.aggregateId;
  const resRoom = await tx.reservationRoom.findUnique({
    where: { id: reservationRoomId },
    include: { reservation: true },
  });

  if (resRoom && resRoom.reservation.propertyId !== args.propertyId) {
    throw new Error(`DISCOUNT_PROPERTY_MISMATCH: Reservation room ${reservationRoomId} is not in this property`);
  }

  const existingApprovalId = typeof resRoom?.discountApprovalId === 'string'
    ? resRoom.discountApprovalId.replace(/^PENDING:/, '')
    : null;
  const existingDiscountIsPending = typeof resRoom?.discountApprovalId === 'string'
    && resRoom.discountApprovalId.startsWith('PENDING:');
  const hasExistingDiscount = Boolean(
    ['PERCENTAGE', 'FIXED_AMOUNT'].includes(String(resRoom?.discountType || '').toUpperCase()) &&
    (existingApprovalId || Number(resRoom?.discountAmount || 0) > 0 || Number(resRoom?.discountPercent || 0) > 0),
  );
  if (hasExistingDiscount && args.payload.replaceExistingDiscount !== true) {
    throw new Error('DISCOUNT_REPLACEMENT_CONFIRMATION_REQUIRED: an existing room discount must be explicitly replaced');
  }

  const approval = await tx.approvalRequest.upsert({
    where: { idempotencyKey: `offline_discount:${args.idempotencyKey}` },
    create: {
      propertyId: args.propertyId,
      type: "DISCOUNT",
      status: "PENDING",
      executionStatus: "NOT_APPLIED",
      requestedBy: args.actorId,
      amount: Number(args.payload.discountAmount || args.payload.amount || 0),
      currency: resRoom?.currency || args.payload.currency || "NGN",
      reason: args.payload.reason || "Offline room discount request",
      details: {
        ...args.payload,
        reservationRoomId,
        dependencyStatus: resRoom ? "READY" : "WAITING_FOR_RESERVATION_ROOM",
      },
      snapshot: {
        ...args.payload,
        targetType: "RESERVATION_ROOM",
        reservationRoomId,
        originalRate: resRoom ? Number(resRoom.rateAmount) : null,
      },
      beneficiaryType: args.payload.beneficiaryType || "GUEST",
      beneficiaryGuestId: args.payload.beneficiaryGuestId || resRoom?.reservation?.primaryGuestId || null,
      beneficiaryStaffId: isUuid(args.payload.beneficiaryStaffId) ? args.payload.beneficiaryStaffId : null,
      acknowledgedByStaffId: isUuid(args.payload.acknowledgedByStaffId) ? args.payload.acknowledgedByStaffId : null,
      acknowledgedAt: isUuid(args.payload.acknowledgedByStaffId) ? new Date() : null,
      idempotencyKey: `offline_discount:${args.idempotencyKey}`,
    },
    update: {
      details: {
        ...args.payload,
        reservationRoomId,
        dependencyStatus: resRoom ? "READY" : "WAITING_FOR_RESERVATION_ROOM",
      },
      snapshot: {
        ...args.payload,
        targetType: "RESERVATION_ROOM",
        reservationRoomId,
        originalRate: resRoom ? Number(resRoom.rateAmount) : null,
      },
      beneficiaryType: args.payload.beneficiaryType || "GUEST",
      beneficiaryGuestId: args.payload.beneficiaryGuestId || resRoom?.reservation?.primaryGuestId || null,
      beneficiaryStaffId: isUuid(args.payload.beneficiaryStaffId) ? args.payload.beneficiaryStaffId : null,
      acknowledgedByStaffId: isUuid(args.payload.acknowledgedByStaffId) ? args.payload.acknowledgedByStaffId : null,
      acknowledgedAt: isUuid(args.payload.acknowledgedByStaffId) ? new Date() : null,
    },
  });

  if (resRoom) {
    if (existingApprovalId && existingApprovalId !== approval.id && existingDiscountIsPending) {
      await tx.approvalRequest.updateMany({
        where: { id: existingApprovalId, type: 'DISCOUNT', status: 'PENDING' },
        data: { status: 'CANCELLED', reviewedBy: args.actorId, reviewedAt: new Date() },
      });
    }
    // Preserve an approved discount while a replacement waits for approval.
    // Pending requests can still be replaced immediately because they are not
    // active concessions.
    if (!hasExistingDiscount || existingDiscountIsPending) {
      await tx.reservationRoom.update({
        where: { id: resRoom.id },
        data: {
          discountType: args.payload.discountType || 'PERCENTAGE',
          discountAmount: Number(args.payload.discountAmount || 0),
          discountPercent: Number(args.payload.discountPercent || 0),
          discountReason: args.payload.reason || 'Offline room discount request',
          discountApprovalId: `PENDING:${approval.id}`,
        },
      });
    }
  }

  return approval;
}

async function queueCancellationRefunds(
  tx: any,
  reservation: any,
  propertyId: string,
  organizationId: string,
  requestedById: string,
  reason: string,
) {
  const workflowRules = await tx.refundApprovalRule.findMany({
    where: { propertyId, isActive: true },
    orderBy: { stepOrder: "asc" },
  });
  for (const folio of reservation.folios || []) {
    for (const payment of folio.payments || []) {
      if (payment.status !== "COMPLETED") continue;
      const refunded = payment.refunds
        .filter((refund: any) => refund.status !== "FAILED")
        .reduce((sum: number, refund: any) => sum + Number(refund.amount), 0);
      const pending = await tx.refundRequest.aggregate({
        where: {
          paymentId: payment.id,
          status: { in: ["PENDING_APPROVAL", "APPROVED", "PROCESSING"] as any },
        },
        _sum: { requestedAmount: true },
      });
      const amount =
        Number(payment.amount) -
        refunded -
        Number(pending._sum.requestedAmount || 0);
      if (amount <= 0) continue;
      const idempotencyKey = `reservation_cancel_refund_${reservation.id}_${payment.id}`;
      if (await tx.refundRequest.findUnique({ where: { idempotencyKey } }))
        continue;
      const matchingRules = workflowRules.filter(
        (rule: any) =>
          (rule.minAmount == null || amount >= Number(rule.minAmount)) &&
          (rule.maxAmount == null || amount <= Number(rule.maxAmount)),
      );
      const firstRule = matchingRules[0];
      const fallbackRoleName =
        amount > 250000
          ? "FINANCE_MANAGER"
          : amount > 50000
            ? "MANAGER"
            : "FRONT_DESK_MANAGER";
      const role = firstRule?.roleId
        ? await tx.role.findUnique({ where: { id: firstRule.roleId } })
        : await tx.role.findFirst({
            where: { organizationId, name: fallbackRoleName },
          });
      const candidate = firstRule?.approverId
        ? { userId: firstRule.approverId }
        : role
          ? await tx.userRole.findFirst({
              where: {
                roleId: role.id,
                userId: { not: requestedById },
                OR: [{ propertyId }, { propertyId: null }],
              },
              select: { userId: true },
            })
          : null;
      const request = await tx.refundRequest.create({
        data: {
          organizationId,
          propertyId,
          reservationId: reservation.id,
          folioId: folio.id,
          paymentId: payment.id,
          guestId: reservation.primaryGuestId,
          requestedAmount: amount,
          currency: payment.currency,
          requestedMethod: "ORIGINAL_PAYMENT",
          category: "RESERVATION_CANCELLED",
          reason: `Reservation cancelled: ${reason}`,
          requestedById,
          currentApproverId: candidate?.userId,
          approvalRoleId: role?.id,
          currentApprovalStep: firstRule?.stepOrder || 1,
          idempotencyKey,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      await tx.approvalRequest.create({
        data: {
          propertyId,
          type: "REFUND",
          status: "PENDING",
          requestedBy: requestedById,
          amount,
          currency: payment.currency,
          reason: request.reason,
          details: {
            refundRequestId: request.id,
            category: request.category,
            requestedAmount: amount,
            requestedMethod: "ORIGINAL_PAYMENT",
            approverRoleId: role?.id,
            approverId: candidate?.userId,
            stepOrder: firstRule?.stepOrder || 1,
          },
          expiresAt: request.expiresAt,
        },
      });
    }
  }
}

async function queueBeds24InventorySync(tx: any, args: { propertyId: string; organizationId: string; eventId: string; eventType: string; }) {
  const inventoryEvents = new Set([
    "CREATE", "WALK_IN", "CHECK_IN", "CHECK_OUT", "CANCEL", "NO_SHOW",
    "REINSTATE", "REASSIGN_ROOM", "EXTEND_STAY", "ROOM_STATUS_UPDATE",
  ]);
  if (!inventoryEvents.has(args.eventType)) return [] as string[];

  const connections = await tx.channelConnection.findMany({
    where: { propertyId: args.propertyId, provider: "BEDS24", status: "CONNECTED" },
    include: { roomMappings: { where: { isActive: true, lodgecoreRoomTypeId: { not: null } } } },
  });
  const eventIds: string[] = [];
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 30);

  for (const connection of connections) {
    const inventory: any[] = [];
    for (const mapping of connection.roomMappings) {
      const roomTypeId = mapping.lodgecoreRoomTypeId;
      if (!roomTypeId) continue;
      const totalRooms = await tx.room.count({ where: { propertyId: args.propertyId, roomTypeId, isActive: true } });
      for (let cursor = new Date(start); cursor < end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        const nextDate = new Date(cursor);
        nextDate.setUTCDate(nextDate.getUTCDate() + 1);
        const booked = await tx.reservationRoom.count({
          where: {
            roomTypeId,
            status: "ACTIVE",
            checkIn: { lt: nextDate },
            checkOut: { gt: cursor },
            reservation: { propertyId: args.propertyId, status: { in: ["CONFIRMED", "CHECKED_IN"] } },
          },
        });
        inventory.push({
          date: cursor.toISOString(),
          externalRoomTypeId: mapping.externalRoomTypeId,
          availableRooms: Math.max(0, totalRooms - booked),
        });
      }
    }
    if (!inventory.length) continue;
    const syncEvent = await tx.channelSyncEvent.create({
      data: {
        organizationId: args.organizationId,
        propertyId: args.propertyId,
        provider: "BEDS24",
        direction: "OUTBOUND",
        eventType: "AVAILABILITY",
        entityId: args.eventId,
        payload: { inventory, changeOrigin: "LOCAL", sourceEventId: args.eventId },
        status: "PENDING",
      },
    });
    eventIds.push(syncEvent.id);
  }
  return eventIds;
}

export async function POST(req: NextRequest) {
  const requestId = randomUUID();
  try {
    const body = await req.json();
    const { propertyId, events } = body;
    console.info(
      `[sync/frontdesk-push] request=${requestId} received propertyId=${propertyId ?? "missing"} events=${Array.isArray(events) ? events.length : "invalid"}`,
    );

    if (!propertyId || !events || !Array.isArray(events)) {
      return NextResponse.json(
        { error: "Invalid payload format" },
        { status: 400 },
      );
    }

    const authResult = await authenticateSyncRequest(req, propertyId);
    if (!authResult.success) {
      console.warn(
        `[sync/frontdesk-push] request=${requestId} rejected propertyId=${propertyId} error=${authResult.error}`,
      );
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status },
      );
    }
    if (!authResult.isDevice) {
      console.warn(
        `[sync/frontdesk-push] request=${requestId} rejected propertyId=${propertyId} error=Must be a device`,
      );
      return NextResponse.json({ error: "Must be a device" }, { status: 403 });
    }

    // Verify terminal and property
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
    });
    if (!property) {
      return NextResponse.json(
        { error: "Property not found" },
        { status: 404 },
      );
    }
    // Front Desk synchronization is a core PMS capability. The sync transport
    // itself must remain available to Starter/PMS properties.
    const pmsEnabled = await hasEntitlement(
      property.organizationId,
      "MODULE_PMS",
      propertyId,
    );
    if (!pmsEnabled) {
      return NextResponse.json(
        { error: "Subscription expired or PMS entitlement is unavailable" },
        { status: 402 },
      );
    }
    // Operations remains an optional capability inside the PMS sync payload;
    // it controls professional rate breakdowns without blocking core sync.
    const professionalOperationsEnabled = await hasEntitlement(
      property.organizationId,
      "MODULE_OPERATIONS",
      propertyId,
    );
    const hasFinancialEvents = events.some((event: any) =>
      FRONTDESK_SESSION_EVENTS.has(String(event?.eventType || "")) &&
      event?.payload?.frontdeskTransaction !== false,
    );
    if (hasFinancialEvents && await isNightAuditCutoverActive(propertyId)) {
      return NextResponse.json(
        {
          error:
            "Night audit is in progress. Financial synchronization is temporarily paused.",
        },
        { status: 409 },
      );
    }

    const device = { id: authResult.deviceId as string };
    const authoritativeBusinessDate =
      property.businessDate ||
      getPropertyBusinessDate("Africa/Lagos", new Date());

    console.info(
      `[sync/frontdesk-push] request=${requestId} authorized terminalId=${device.id} propertyId=${propertyId} events=${events.length}`,
    );

    const results = [];
    const otaSyncEventIds: string[] = [];
    const otaInventoryQueued = new Set<string>();

    // Process outbox events sequentially. A desktop checkout can produce two
    // events on different aggregates: a FOLIO/GUEST_CREDIT_TRANSFER and a
    // RESERVATION/CHECK_OUT. The checkout handler is also responsible for
    // repairing a missing same-day room charge. If the transfer is processed
    // first, it moves the negative folio balance to zero, the checkout repair
    // then adds the room charge, and checkout incorrectly fails with
    // PAYMENT_REQUIRED. Keep the checkout ahead of its matching transfer so
    // the authoritative checkout transaction settles the folio first; the
    // transfer will then be a safe no-op when no credit remains.
    const orderedEvents = [...events].sort((left: any, right: any) => {
      const leftIsCheckout = left.aggregateType === "RESERVATION" && left.eventType === "CHECK_OUT";
      const rightIsCheckout = right.aggregateType === "RESERVATION" && right.eventType === "CHECK_OUT";
      const leftIsTransfer = left.aggregateType === "FOLIO" && left.eventType === "GUEST_CREDIT_TRANSFER";
      const rightIsTransfer = right.aggregateType === "FOLIO" && right.eventType === "GUEST_CREDIT_TRANSFER";

      const leftMatchesTransfer = leftIsCheckout && isMatchingCheckoutTransfer(left, right);
      const rightMatchesTransfer = rightIsCheckout && isMatchingCheckoutTransfer(right, left);
      if (leftMatchesTransfer && rightIsTransfer) return -1;
      if (rightMatchesTransfer && leftIsTransfer) return 1;
      return 0;
    });

    // Process outbox events sequentially
    for (const event of orderedEvents) {
      const {
        id,
        idempotencyKey,
        aggregateType,
        aggregateId: rawAggregateId,
        aggregateVersion,
        eventType,
        occurredAt,
        sequence,
        payloadJson,
        operatorId,
      } = event;
      let aggregateId = rawAggregateId;

      try {
        const payload = JSON.parse(payloadJson || "{}");
        if (eventType === 'SUPPORT_SYNC_ERROR') {
          const failedEventType = String(payload.failedEventType || 'UNKNOWN');
          const failedAggregateType = String(payload.failedAggregateType || aggregateType);
          const failedAggregateId = String(payload.failedAggregateId || aggregateId);
          await createOfflineSyncTicket(prisma, {
            organizationId: property.organizationId,
            propertyId,
            deviceId: device.id,
            operatorId,
            channel: 'FRONTDESK',
            idempotencyKey,
            eventType: failedEventType,
            aggregateType: failedAggregateType,
            aggregateId: failedAggregateId,
            error: String(payload.error || 'Unknown offline synchronization error'),
            attemptCount: Number(payload.attemptCount || 0),
            occurredAt: payload.occurredAt || occurredAt,
          });

          // A transport timeout can happen after the cloud transaction commits.
          // Confirm that case from the immutable event log and close the
          // diagnostic ticket immediately; the local retry remains idempotent.
          const occurredAtDate = new Date(String(payload.occurredAt || occurredAt || ''));
          const confirmedEvent = await prisma.hotelEvent.findFirst({
            where: {
              propertyId,
              aggregateType: failedAggregateType,
              aggregateId: failedAggregateId,
              eventType: failedEventType,
              ...(Number.isNaN(occurredAtDate.getTime())
                ? {}
                : {
                    occurredAt: {
                      gte: new Date(occurredAtDate.getTime() - 2 * 60 * 1000),
                      lte: new Date(occurredAtDate.getTime() + 2 * 60 * 1000),
                    },
                  }),
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          });
          if (confirmedEvent) {
            await resolveOfflineSyncTicket(prisma, {
              organizationId: property.organizationId,
              propertyId,
              channel: 'FRONTDESK',
              eventId: confirmedEvent.id,
              eventType: failedEventType,
              aggregateType: failedAggregateType,
              aggregateId: failedAggregateId,
            });
          }
          results.push({ id, status: 'SYNCED', error: 'Support ticket created' });
          continue;
        }
        let resultStatus = "SYNCED";
        // Only FOLIO and RESERVATION are version-checked aggregates in this
        // endpoint. Other event types are append-only or have no cloud version
        // field; older clients commonly submitted the default version=1 for
        // each event. Keep the incoming version for diagnostics while using a
        // stable per-event version for HotelEvent persistence so events on the
        // same non-versioned aggregate cannot become false OCC conflicts.
        const hotelEventAggregateVersion =
          aggregateType !== "FOLIO" && aggregateType !== "RESERVATION"
            ? (() => {
                let hash = 0;
                for (const char of String(idempotencyKey || id)) {
                  hash = (hash * 31 + char.charCodeAt(0)) | 0;
                }
                return Math.max(1, hash === -2147483648 ? 2147483647 : Math.abs(hash));
              })()
            : aggregateVersion;
        if (aggregateType === "FOLIO") {
          const resolvedFolio = await resolveCloudFolioIdForEvent(prisma, {
            aggregateId,
            propertyId,
            reservationId: payload.reservationId ?? payload.ReservationId,
            corporateAccountId: payload.corporateAccountId ?? payload.CorporateAccountId,
            accountId: payload.accountId ?? payload.AccountId,
          });
          if (resolvedFolio && resolvedFolio.folioId !== aggregateId) {
            console.log(
              `[sync/push] Rebound stale offline folio ${aggregateId} -> cloud ${resolvedFolio.folioId} (${resolvedFolio.resolvedVia}) for ${eventType}`
            );
            aggregateId = resolvedFolio.folioId;
          }
        }
        const actorId = isUuid(operatorId) ? operatorId : device.id;
        let sessionBusinessDate: Date | null = null;
        // A recovery shift that does not exist yet. It is created inside the
        // main event transaction so a failed event leaves no stray shift.
        let pendingRecoveryShift: FrontdeskRecoveryShiftArgs | null = null;
        if (
          requiresFrontdeskSession(eventType, payload.frontdeskTransaction) &&
          payload.frontdeskSessionId
        ) {
          // A terminal can retain the ID of the cashier session that was open
          // when the event was created. If that session was closed, returned,
          // finalized, or belongs to another operator before the terminal
          // reconnects, treat the ID exactly like a missing session and use
          // the deterministic recovery-shift path below. Do not turn a valid
          // offline deposit into a permanent sync failure merely because its
          // original custody session is no longer writable.
          const providedSession = await prisma.frontdeskSession.findUnique({
            where: { id: String(payload.frontdeskSessionId) },
            select: {
              id: true,
              propertyId: true,
              staffId: true,
              status: true,
              controlStatus: true,
            },
          });
          const eventStaff = await prisma.staff.findFirst({
            where: {
              OR: [{ id: actorId }, { userId: actorId }],
              propertyAccess: { has: propertyId },
            },
            select: { id: true },
          });
          const providedSessionIsWritable = Boolean(
            providedSession &&
              providedSession.propertyId === propertyId &&
              (providedSession.staffId === actorId || providedSession.staffId === eventStaff?.id) &&
              providedSession.status === "OPEN" &&
              (providedSession.controlStatus == null || providedSession.controlStatus === "OPEN")
          );
          if (!providedSessionIsWritable) {
            payload.originalFrontdeskSessionId = payload.frontdeskSessionId;
            delete payload.frontdeskSessionId;
            payload.__staleFrontdeskSession = true;
          }
        }
        if (requiresFrontdeskSession(eventType, payload.frontdeskTransaction) && !payload.frontdeskSessionId) {
          // Older offline clients may not have attached a cashier session to
          // a financial event. Recover it after Night Audit with a zero-float
          // shift owned by the original staff member. Tender operations are
          // deliberately left open for normal cashier cash declaration and
          // approval; only non-tender charge operations are auto-submitted.
          const recoveryStaff = await prisma.staff.findFirst({
            where: { OR: [{ id: actorId }, { userId: actorId }], propertyAccess: { has: propertyId }, isActive: true },
            select: { id: true },
          });
          if (!recoveryStaff) throw new Error("FRONTDESK_STAFF_REQUIRED: Cannot recover financial event without the original staff member.");
          const recoveryDate = parseLocalDateString(payload.businessDate) || authoritativeBusinessDate;
          // A missing session ID does not automatically mean that a recovery
          // shift is required. Older offline clients may omit the ID even
          // though the operator has already opened the current shift. Attach
          // the deferred event to that authoritative active shift first so a
          // normal cashier does not receive a second temporary shift.
          const activeOperatorSession = await prisma.frontdeskSession.findFirst({
            where: {
              propertyId,
              staffId: recoveryStaff.id,
              businessDate: recoveryDate,
              status: "OPEN",
              controlStatus: "OPEN",
            },
            orderBy: { openedAt: "desc" },
            select: { id: true },
          });
          if (activeOperatorSession) {
            payload.frontdeskSessionId = activeOperatorSession.id;
            payload.__autoRecoveryShift = false;
          } else {
            const scopedRecoveryId = recoverySessionIdForScope(propertyId, recoveryStaff.id, recoveryDate);
            const recoveryId = recoverySessionIdForEvent(String(idempotencyKey || ""), String(id));
            const scopedRecoveryShift = await prisma.frontdeskSession.findUnique({
              where: { id: scopedRecoveryId },
              select: { id: true, shiftReference: true, status: true, controlStatus: true, approvalDecision: true },
            });
            const existingRecoveryShift = scopedRecoveryShift &&
              !["RECONCILED", "APPROVED", "APPROVED_WITH_VARIANCE", "DEPOSIT_PENDING", "DEPOSITED", "HANDED_OVER"].includes(
                String(scopedRecoveryShift.controlStatus || scopedRecoveryShift.status || "").toUpperCase(),
              ) &&
              !["APPROVED", "APPROVED_WITH_VARIANCE"].includes(String(scopedRecoveryShift.approvalDecision || "").toUpperCase())
              ? scopedRecoveryShift
              : await prisma.frontdeskSession.findFirst({
                where: {
                  propertyId,
                  staffId: recoveryStaff.id,
                  businessDate: recoveryDate,
                  shiftReference: { startsWith: "FD-RECOVERY-" },
                  status: { in: ["OPEN", "CLOSED", "RETURNED"] },
                  controlStatus: { notIn: ["RECONCILED", "APPROVED", "APPROVED_WITH_VARIANCE", "DEPOSIT_PENDING", "DEPOSITED", "HANDED_OVER"] },
                  OR: [
                    { approvalDecision: null },
                    { approvalDecision: { notIn: ["APPROVED", "APPROVED_WITH_VARIANCE"] } },
                  ],
                },
                orderBy: { updatedAt: "desc" },
                select: { id: true, shiftReference: true, status: true, controlStatus: true, approvalDecision: true },
                });
            if (existingRecoveryShift) {
              payload.frontdeskSessionId = existingRecoveryShift.id;
              payload.__autoRecoveryShift = existingRecoveryShift.shiftReference.startsWith("FD-RECOVERY-");
            } else {
              await assertFrontdeskRecoveryAllowed(propertyId);
              // Use the scope ID for the first recovery in this cashier/date
              // window. If that canonical session was already finalized, use
              // the event ID so a genuinely late event cannot reopen it.
              const newRecoveryId = scopedRecoveryShift ? recoveryId : scopedRecoveryId;
              pendingRecoveryShift = {
                id: newRecoveryId,
                propertyId,
                staffId: recoveryStaff.id,
                businessDate: recoveryDate,
              };
              payload.frontdeskSessionId = newRecoveryId;
              payload.__autoRecoveryShift = true;
            }
          }
        }
        if (
          requiresFrontdeskSession(eventType, payload.frontdeskTransaction)
        ) {
          const frontdeskSessionId = payload.frontdeskSessionId;
          if (!frontdeskSessionId)
            throw new Error(
              "FRONTDESK_SHIFT_REQUIRED: Transaction has no cashier session.",
            );

          if (pendingRecoveryShift && pendingRecoveryShift.id === frontdeskSessionId) {
            // The planned recovery shift does not exist yet. It is created
            // inside the main event transaction below. Use its business date
            // for posting and skip the lookup on the not-yet-existing row.
            sessionBusinessDate = pendingRecoveryShift.businessDate;
          } else {
            let frontdeskSession = await prisma.frontdeskSession.findUnique({
              where: { id: frontdeskSessionId },
            });
            const frontdeskStaff = await prisma.staff.findFirst({
              where: { OR: [{ id: actorId }, { userId: actorId }], propertyAccess: { has: propertyId } },
              select: { id: true },
            });
            if (
              !frontdeskSession ||
              frontdeskSession.propertyId !== propertyId ||
              (frontdeskSession.staffId !== actorId && frontdeskSession.staffId !== frontdeskStaff?.id) ||
              (frontdeskSession.status !== "OPEN" && frontdeskSession.status !== "CLOSED" && frontdeskSession.status !== "RETURNED")
            ) {
              throw new Error(
                "FRONTDESK_SHIFT_CLOSED: Cashier session is missing, closed, or belongs to another receptionist.",
              );
            }

            if (frontdeskSession.status !== "OPEN") {
              const lockedControlStatuses = ["HANDOVER_PENDING", "HANDED_OVER", "DEPOSITED", "RECONCILED"];
              if (lockedControlStatuses.includes(String(frontdeskSession.controlStatus))) {
                // A finalized shift is immutable. Route a late event to a
                // deterministic zero-float recovery shift instead of retrying
                // forever against the closed cashier session. This preserves
                // the original custody/audit chain while allowing the event's
                // charge or payment to post on the correct business date.
                const recoveryDate = frontdeskSession.businessDate;
                const recoveryStaffId = frontdeskSession.staffId;
                const scopedRecoveryId = recoverySessionIdForScope(propertyId, recoveryStaffId, recoveryDate);
                const recoveryEventId = recoverySessionIdForEvent(String(idempotencyKey || ""), String(id));
                const scopedRecoveryShift = await prisma.frontdeskSession.findUnique({
                  where: { id: scopedRecoveryId },
                  select: { id: true, shiftReference: true, status: true, controlStatus: true, approvalDecision: true },
                });
                const existingRecoveryShift = scopedRecoveryShift &&
                  !["RECONCILED", "APPROVED", "APPROVED_WITH_VARIANCE", "DEPOSIT_PENDING", "DEPOSITED", "HANDED_OVER"].includes(
                    String(scopedRecoveryShift.controlStatus || scopedRecoveryShift.status || "").toUpperCase(),
                  )
                  ? scopedRecoveryShift
                  : await prisma.frontdeskSession.findFirst({
                    where: {
                      propertyId,
                      staffId: recoveryStaffId,
                      businessDate: recoveryDate,
                      shiftReference: { startsWith: "FD-RECOVERY-" },
                      status: { in: ["OPEN", "CLOSED", "RETURNED"] },
                      controlStatus: { notIn: ["RECONCILED", "APPROVED", "APPROVED_WITH_VARIANCE", "DEPOSIT_PENDING", "DEPOSITED", "HANDED_OVER"] },
                      OR: [{ approvalDecision: null }, { approvalDecision: { notIn: ["APPROVED", "APPROVED_WITH_VARIANCE"] } }],
                    },
                    orderBy: { updatedAt: "desc" },
                    select: { id: true, shiftReference: true, status: true, controlStatus: true, approvalDecision: true },
                  });
                const recoveryId = existingRecoveryShift?.id || (scopedRecoveryShift ? recoveryEventId : scopedRecoveryId);
                if (!existingRecoveryShift) {
                  await assertFrontdeskRecoveryAllowed(propertyId);
                  pendingRecoveryShift = {
                    id: recoveryId,
                    propertyId,
                    staffId: recoveryStaffId,
                    businessDate: recoveryDate,
                  };
                } else {
                  frontdeskSession = await prisma.frontdeskSession.findUnique({ where: { id: recoveryId } });
                }
                payload.frontdeskSessionId = recoveryId;
                payload.__autoRecoveryShift = true;
              }
            }

            if (pendingRecoveryShift && pendingRecoveryShift.id === payload.frontdeskSessionId) {
              sessionBusinessDate = pendingRecoveryShift.businessDate;
            } else {
              if (!frontdeskSession) {
                throw new Error("FRONTDESK_SHIFT_REQUIRED: Recovery cashier session could not be created.");
              }

              sessionBusinessDate = frontdeskSession.businessDate;
            }
          }
        }

        // A validated cashier session owns the accounting date for all
        // session-bound financial events. This preserves a still-open
        // yesterday shift when the event is synced after midnight instead of
        // silently re-dating the credit/payment/charge to today.
        const postingBusinessDate = sessionBusinessDate ?? authoritativeBusinessDate;
        if (sessionBusinessDate) {
          const payloadBusinessDateValue = payload.businessDate ?? payload.BusinessDate;
          const payloadBusinessDate = parseLocalDateString(payloadBusinessDateValue);
          if (payloadBusinessDate && payloadBusinessDate.getTime() !== sessionBusinessDate.getTime()) {
            // The session is the accounting-date authority. Preserve the
            // terminal's stale value for audit traceability, but make the
            // persisted event payload agree with the date used for posting.
            if (payload.originalBusinessDate == null) {
              payload.originalBusinessDate = payloadBusinessDateValue;
            }
            payload.businessDate = postingBusinessDate.toISOString();
            delete payload.BusinessDate;
          }
        }

        // 1 & 2. Atomic Concurrency Control & Execution within a Single Transaction
        await prisma.$transaction(async (tx) => {
          let staffOperatorId = actorId;
          if (isUuid(actorId)) {
            const staffRec = await tx.staff.findFirst({
              where: { OR: [{ id: actorId }, { userId: actorId }] },
              select: { id: true }
            });
            if (staffRec) staffOperatorId = staffRec.id;
          }

          // 1. Idempotency Check (inside transaction lock)
          const existingEvent = await tx.hotelEvent.findUnique({
            where: { idempotencyKey },
            include: { syncConflict: true },
          });

          if (existingEvent) {
            const e = new Error("IDEMPOTENCY_DUPLICATE");
            (e as any).existingEvent = existingEvent;
            throw e;
          }

          // The recovery till and shift commit with the event (or roll back
          // with it), so a failed sync leaves no stray recovery shift behind.
          if (pendingRecoveryShift) {
            await ensureFrontdeskRecoveryShiftWithClient(tx, pendingRecoveryShift);
          }

          let updatedCount = 0;

          if (aggregateType === "POOL_ENTRY") {
            const entryId = String(payload.id || payload.Id || aggregateId);
            const propertyEntryId = String(payload.propertyId || payload.PropertyId || propertyId);
            if (propertyEntryId !== propertyId) throw new Error("POOL_ENTRY_PROPERTY_MISMATCH");
            const facilityId = String(payload.facilityId || payload.FacilityId || "");
            const passTypeId = String(payload.passTypeId || payload.PassTypeId || "");
            const status = String(payload.status || payload.Status || "ACTIVE").toUpperCase();
            const existingEntry = await tx.poolEntry.findUnique({ where: { id: entryId } });
            if (!existingEntry) {
              await tx.poolEntry.create({
                data: {
                  id: entryId,
                  propertyId,
                  facilityId,
                  passTypeId,
                  guestId: payload.guestId || payload.GuestId || null,
                  reservationId: payload.reservationId || payload.ReservationId || null,
                  folioId: payload.folioId || payload.FolioId || null,
                  posOrderId: payload.posOrderId || payload.PosOrderId || null,
                  entryNumber: String(payload.entryNumber || payload.EntryNumber || `POOL-${entryId.slice(0, 8).toUpperCase()}`),
                  identifier: payload.identifier || payload.Identifier || null,
                  status,
                  entryDate: new Date(payload.entryDate || payload.EntryDate || authoritativeBusinessDate),
                  admittedAt: payload.admittedAt || payload.AdmittedAt ? new Date(payload.admittedAt || payload.AdmittedAt) : null,
                  exitedAt: payload.exitedAt || payload.ExitedAt ? new Date(payload.exitedAt || payload.ExitedAt) : null,
                  guestCount: Number(payload.guestCount || payload.GuestCount || 1),
                  waiverAccepted: Boolean(payload.waiverAccepted ?? payload.WaiverAccepted),
                  notes: payload.notes || payload.Notes || null,
                  createdBy: isUuid(actorId) ? actorId : null,
                  checkedInBy: status === "ACTIVE" && isUuid(actorId) ? actorId : null,
                  checkedOutBy: status === "COMPLETED" && isUuid(actorId) ? actorId : null,
                  operationId: String(payload.operationId || payload.OperationId || idempotencyKey),
                  deviceId: device.id,
                },
              });
            } else {
              await tx.poolEntry.update({
                where: { id: entryId },
                data: {
                  status,
                  identifier: payload.identifier || payload.Identifier || existingEntry.identifier,
                  notes: payload.notes || payload.Notes || existingEntry.notes,
                  admittedAt: payload.admittedAt || payload.AdmittedAt ? new Date(payload.admittedAt || payload.AdmittedAt) : existingEntry.admittedAt,
                  exitedAt: payload.exitedAt || payload.ExitedAt ? new Date(payload.exitedAt || payload.ExitedAt) : existingEntry.exitedAt,
                  checkedOutBy: status === "COMPLETED" && isUuid(actorId) ? actorId : existingEntry.checkedOutBy,
                },
              });
            }
            updatedCount = 1;
          } else if (aggregateType === "FRONTDESK_SESSION") {
            updatedCount = 1;
          } else if (aggregateType === "FOLIO") {
            const res = await tx.folio.updateMany({
              where: { id: aggregateId, version: aggregateVersion },
              data: { version: { increment: 1 } },
            });
            updatedCount = res.count;

            // Checkout can authoritatively repair/post the day-use breakdown
            // while an offline terminal is still holding the older folio
            // version. The terminal then replays the same POST_CHARGE (for
            // example the FNB allocation) and would otherwise be recorded as
            // an OCC conflict before the charge handler gets to its normal
            // idempotency check. If the exact operation is already present,
            // accept the replay as a harmless no-op; do not increment the
            // folio or create another financial line.
            if (
              updatedCount === 0 &&
              (eventType === "POST_CHARGE" || eventType === "ROOM_CHARGE")
            ) {
              const replayedCharge = await tx.folioItem.findFirst({
                where: {
                  folioId: aggregateId,
                  OR: [
                    { posTransactionId: idempotencyKey },
                    { operationId: idempotencyKey },
                  ],
                  voidedAt: null,
                },
                select: { id: true },
              });
              if (replayedCharge) {
                updatedCount = 1;
                console.log(
                  `[sync/push] ${eventType} idempotent accept for already-posted charge ${idempotencyKey}`
                );
              }

              // A checkout may have posted another day-use component on the
              // cloud after this edge event was created. Charges are append-only
              // operations, so a version mismatch must not discard a valid
              // component that is not already present. Rebase the event onto
              // the current folio version; the idempotency check above still
              // makes retries a no-op and the charge handler below remains the
              // single place that changes financial totals.
              if (!replayedCharge && updatedCount === 0) {
                const rebased = await tx.folio.updateMany({
                  where: { id: aggregateId, propertyId },
                  data: { version: { increment: 1 } },
                });
                updatedCount = rebased.count;
                if (updatedCount > 0) {
                  console.log(
                    `[sync/push] rebased stale ${eventType} ${idempotencyKey} onto current folio version`
                  );
                }
              }
            }

            // Safe fallback & idempotency bypass for offline folios (e.g. CITY_LEDGER_SETTLEMENT, ADVANCE_DEPOSIT)
            if (updatedCount === 0 && eventType === "CITY_LEDGER_SETTLEMENT") {
              const amount = Number(payload.amount ?? payload.Amount);
              const invoiceNumber = String(
                payload.invoiceNumber ||
                  `AR-${payload.confirmationNumber || aggregateId}-${String(aggregateId).slice(0, 8).toUpperCase()}`
              );

              // 1. Resolve cloud folio if aggregateId is an edge/offline folio ID
              let targetFolio = await tx.folio.findUnique({
                where: { id: aggregateId },
              });

              if (!targetFolio && payload.reservationId) {
                targetFolio = await tx.folio.findFirst({
                  where: { reservationId: payload.reservationId, propertyId },
                });
                if (!targetFolio) {
                  const res = await tx.reservation.findUnique({
                    where: { id: payload.reservationId },
                    select: { corporateAccountId: true },
                  });
                  if (res?.corporateAccountId) {
                    targetFolio = await tx.folio.findFirst({
                      where: {
                        corporateAccountId: res.corporateAccountId,
                        propertyId,
                        type: "CITY_LEDGER",
                        status: "OPEN",
                      },
                    });
                  }
                }
              }

              if (!targetFolio && payload.accountId) {
                const clAcc = await tx.cityLedgerAccount.findUnique({
                  where: { id: payload.accountId },
                  include: { CorporateAccount: true },
                });
                if (clAcc?.CorporateAccount?.length) {
                  const corpIds = clAcc.CorporateAccount.map((c) => c.id);
                  targetFolio = await tx.folio.findFirst({
                    where: {
                      corporateAccountId: { in: corpIds },
                      propertyId,
                      type: "CITY_LEDGER",
                      status: "OPEN",
                    },
                  });
                }
              }

              if (!targetFolio) {
                targetFolio = await tx.folio.findFirst({
                  where: {
                    propertyId,
                    type: "CITY_LEDGER",
                    corporateAccountId: null,
                    reservationId: null,
                    status: "OPEN",
                  },
                });
              }

              // 2. Check if already settled on cloud
              const existing = await tx.cityLedgerEntry.findFirst({
                where: {
                  OR: [
                    {
                      folioId: targetFolio ? targetFolio.id : aggregateId,
                      type: "TRANSFER_IN",
                      reference: invoiceNumber,
                    },
                    ...(payload.reservationId
                      ? [{ reservationId: payload.reservationId, type: "TRANSFER_IN" as const, amount }]
                      : []),
                    ...(payload.confirmationNumber
                      ? [{ reference: { startsWith: `AR-${payload.confirmationNumber}` } }]
                      : []),
                  ],
                },
              });

              if (existing) {
                // Settlement already posted on server — idempotent, succeed silently
                updatedCount = 1;
                console.log(
                  `[sync/push] CITY_LEDGER_SETTLEMENT idempotent accept for already-settled reservation ${payload.reservationId || aggregateId}`
                );
              } else if (targetFolio) {
                // Cloud folio found, accept at current cloud version to maintain monotonicity
                await tx.folio.updateMany({
                  where: { id: targetFolio.id },
                  data: { version: { increment: 1 } },
                });
                updatedCount = 1;
                console.log(
                  `[sync/push] CITY_LEDGER_SETTLEMENT auto-resolved version mismatch for folio ${targetFolio.id} (edge folio ${aggregateId})`
                );
              }
            } else if (
              updatedCount === 0 &&
              (eventType === "ADVANCE_DEPOSIT" || eventType === "ADVANCE_DEPOSIT_REQUEST")
            ) {
              let targetFolio = await tx.folio.findUnique({
                where: { id: aggregateId, propertyId },
              });
              if (!targetFolio && payload.reservationId) {
                targetFolio = await tx.folio.findFirst({
                  where: { reservationId: payload.reservationId, propertyId, status: "OPEN" },
                });
              }
              if (targetFolio) {
                await tx.folio.updateMany({
                  where: { id: targetFolio.id },
                  data: { version: { increment: 1 } },
                });
                updatedCount = 1;
                console.log(
                  `[sync/push] ${eventType} auto-resolved version mismatch for folio ${targetFolio.id} (edge folio ${aggregateId})`
                );
              }
            } else if (
              updatedCount === 0 &&
              eventType === "GUEST_CREDIT_TRANSFER"
            ) {
              // Checkout credit transfers are derived from the edge folio
              // balance. A newer cloud event may legitimately have changed
              // the folio version before this transfer arrives, so the edge
              // version must not turn a safe checkout reconciliation into a
              // manual financial conflict.
              const targetFolio = await tx.folio.findUnique({
                where: { id: aggregateId, propertyId },
                select: {
                  id: true,
                  balance: true,
                  totalCharges: true,
                  totalPayments: true,
                  currency: true,
                  reservationId: true,
                  reservation: {
                    select: { status: true, primaryGuestId: true },
                  },
                },
              });

              if (targetFolio) {
                const transferReference = `CR_SYNC_${idempotencyKey}`;
                const alreadyRouted = await tx.cityLedgerEntry.findFirst({
                  where: { reference: transferReference },
                  select: { id: true },
                });
                const targetCharges = Number(targetFolio.totalCharges);
                const targetPayments = Number(targetFolio.totalPayments);
                const targetBalance = Number.isFinite(targetCharges) && Number.isFinite(targetPayments)
                  ? targetCharges - targetPayments
                  : Number(targetFolio.balance || 0);
                const availableCredit = Math.max(0, -targetBalance);
                const guestMatches = !targetFolio.reservation?.primaryGuestId ||
                  targetFolio.reservation.primaryGuestId === payload.guestId;
                const reservationMatches = !payload.reservationId ||
                  targetFolio.reservationId === payload.reservationId;
                const currencyMatches = !payload.currency ||
                  targetFolio.currency === payload.currency;
                const checkoutCompleted = targetFolio.reservation?.status === "CHECKED_OUT";

                if (alreadyRouted || availableCredit <= 0.01) {
                  // The cloud already settled the credit, or there is no
                  // remaining credit to route. Treat this as an idempotent
                  // no-op and let the normal event persistence complete.
                  updatedCount = 1;
                } else if (
                  checkoutCompleted &&
                  guestMatches &&
                  reservationMatches &&
                  currencyMatches
                ) {
                  // Accept at the current cloud version. The authoritative
                  // GUEST_CREDIT_TRANSFER handler below will reconcile the
                  // amount from the locked cloud balance rather than trusting
                  // the stale offline amount.
                  await tx.folio.updateMany({
                    where: { id: targetFolio.id },
                    data: { version: { increment: 1 } },
                  });
                  updatedCount = 1;
                  console.log(
                    `[sync/push] GUEST_CREDIT_TRANSFER auto-reconciled version mismatch for folio ${targetFolio.id}`
                  );
                }
              }
            } else if (
              updatedCount === 0 &&
              eventType === "GUEST_FOLIO_TRANSFER_REQUEST"
            ) {
              // This event only requests approval; it does not apply the
              // transfer on the edge. The approval handler below revalidates
              // both folios and the available credit, so a newer source-folio
              // version is safe to reconcile here while the source remains
              // open. Idempotency prevents duplicate approval records.
              const sourceFolioId = String(payload.sourceFolioId || aggregateId);
              const sourceFolio = await tx.folio.findUnique({
                where: { id: sourceFolioId, propertyId },
                select: { id: true, status: true },
              });
              if (sourceFolio?.status === "OPEN") {
                await tx.folio.updateMany({
                  where: { id: sourceFolio.id },
                  data: { version: { increment: 1 } },
                });
                updatedCount = 1;
                console.log(
                  `[sync/push] GUEST_FOLIO_TRANSFER_REQUEST version-mismatch auto-reconciled for ${sourceFolio.id}`
                );
              }
            }
          } else if (aggregateType === "RESERVATION") {
            if (eventType === "CREATE") {
              updatedCount = 1; // Bypass version lock since it doesn't exist yet
            } else {
              const res = await tx.reservation.updateMany({
                where: { id: aggregateId, version: aggregateVersion },
                data: { version: { increment: 1 } },
              });
              updatedCount = res.count;

              // Safe version-mismatch bypass for CHECK_OUT.
              // Night Audit folio operations can increment the server version
              // while the desktop still holds an older cached version. A checkout
              // is idempotent and safe to force-apply when:
              //   (a) the reservation is still CHECKED_IN (not already checked out), AND
              //   (b) the folio balance is zero (no outstanding charges or refunds).
              // If the reservation is already CHECKED_OUT (e.g. processed server-side
              // while the desktop was offline), we also succeed silently — pure idempotency.
              if (updatedCount === 0 && eventType === "CHECK_OUT") {
                const current = await tx.reservation.findUnique({
                  where: { id: aggregateId },
                  select: { status: true },
                });
                if (current?.status === "CHECKED_OUT") {
                  // Already checked out — idempotent, succeed silently
                  updatedCount = 1;
                  console.log(
                    `[sync/push] CHECK_OUT idempotent accept for already-CHECKED_OUT reservation ${aggregateId}`
                  );
                } else if (current?.status === "CHECKED_IN") {
                  const folioBalances = await tx.folio.findMany({
                    where: { reservationId: aggregateId, propertyId },
                    select: { balance: true },
                  });
                  const totalBalance = folioBalances.reduce(
                    (sum: number, f: any) => sum + Number(f.balance), 0
                  );
                  if (Math.abs(totalBalance) <= 0.01) {
                    // Accept at current server version — bump version to maintain monotonicity
                    await tx.reservation.updateMany({
                      where: { id: aggregateId },
                      data: { version: { increment: 1 } },
                    });
                    updatedCount = 1;
                    console.log(
                      `[sync/push] CHECK_OUT version-mismatch auto-resolved for ${aggregateId} ` +
                      `(desktop v${aggregateVersion}, balance ${totalBalance})`
                    );
                  }
                }
              } else if (updatedCount === 0 && eventType === "SKIPPER_CHECKOUT_REQUESTED") {
                // A skipper request is an idempotent operational checkout plus
                // a separate approval record. If another cloud operation has
                // advanced the reservation version, accept the request while
                // the reservation is still in a valid checked-in/checked-out
                // state. The idempotency key below prevents duplicates.
                const current = await tx.reservation.findUnique({
                  where: { id: aggregateId },
                  select: { status: true },
                });
                if (current?.status === "CHECKED_IN" || current?.status === "CHECKED_OUT") {
                  await tx.reservation.updateMany({
                    where: { id: aggregateId },
                    data: { version: { increment: 1 } },
                  });
                  updatedCount = 1;
                  console.log(
                    `[sync/push] SKIPPER_CHECKOUT_REQUESTED version-mismatch auto-reconciled for ${aggregateId}`
                  );
                }
              } else if (updatedCount === 0 && eventType === "EXTEND_STAY") {
                const current = await tx.reservation.findUnique({
                  where: { id: aggregateId },
                  select: { status: true },
                });
                // Only allow auto-resolving if it's an active reservation
                if (current?.status === "CONFIRMED" || current?.status === "CHECKED_IN") {
                  await tx.reservation.updateMany({
                    where: { id: aggregateId },
                    data: { version: { increment: 1 } },
                  });
                  updatedCount = 1;
                  console.log(
                    `[sync/push] EXTEND_STAY version-mismatch auto-resolved for ${aggregateId} ` +
                    `(desktop v${aggregateVersion})`
                  );
                }
              } else if (updatedCount === 0 && eventType === "CHECK_IN") {
                const current = await tx.reservation.findUnique({
                  where: { id: aggregateId },
                  select: { status: true },
                });
                if (current?.status === "CHECKED_IN" || current?.status === "CHECKED_OUT") {
                  // The cloud already processed this arrival, or the guest
                  // has since completed checkout. Treat the stale offline
                  // arrival as idempotently reconciled; never reopen a stay
                  // that the cloud has already closed.
                  updatedCount = 1;
                  console.log(
                    `[sync/push] CHECK_IN stale event reconciled for ${aggregateId} ` +
                    `(cloud status ${current.status})`
                  );
                } else if (current?.status === "CONFIRMED") {
                  // The arrival is still valid; only the desktop version is
                  // stale. Rebase onto the current cloud version and let the
                  // normal CHECK_IN handler occupy the assigned room.
                  await tx.reservation.updateMany({
                    where: { id: aggregateId },
                    data: { version: { increment: 1 } },
                  });
                  updatedCount = 1;
                  console.log(
                    `[sync/push] CHECK_IN version-mismatch auto-resolved for ${aggregateId} ` +
                    `(desktop v${aggregateVersion})`
                  );
                }
              }
            }
          } else if (aggregateType === "RESERVATION_PARTY") {
            updatedCount = 1;
          } else if (
            aggregateType === "HOUSEKEEPING_TASK" ||
            aggregateType === "MAINTENANCE_TICKET" ||
            aggregateType === "GUEST" ||
            aggregateType === "ROOM" ||
            aggregateType === "LAUNDRY_ORDER" ||
            aggregateType === "RESERVATION_ROOM" ||
            aggregateType === "CITY_LEDGER" // append-only; idempotency guarded inside handler
          ) {
            updatedCount = 1; // No version field on cloud for these yet
          } else if (aggregateType === "POS_ORDER" || aggregateType === "POS_VOID") {
            // POS void/replacement outbox events mutate the order aggregate.
            const orderId = aggregateType === "POS_VOID"
              ? (payload.orderId || payload.OrderId || aggregateId)
              : aggregateId;
            const res = await tx.posOrder.updateMany({
              where: { id: orderId, version: aggregateVersion },
              data: { version: { increment: 1 } },
            });
            updatedCount = res.count;
          }

          if (updatedCount === 0) {
            if (aggregateType === "RESERVATION" && eventType !== "CREATE") {
              const reservation = await tx.reservation.findUnique({
                where: { id: aggregateId },
              });
              if (!reservation)
                throw new Error(
                  `DEPENDENCY_NOT_READY: Reservation ${aggregateId} has not been created yet`,
                );
            }

            // Retrieve actual version to report in the conflict
            let currentVersion = 1;
            if (aggregateType === "FOLIO") {
              const resolvedFolio = await resolveCloudFolioIdForEvent(tx, {
                aggregateId,
                propertyId,
                reservationId: payload.reservationId ?? payload.ReservationId,
                corporateAccountId: payload.corporateAccountId ?? payload.CorporateAccountId,
                accountId: payload.accountId ?? payload.AccountId,
              });
              if (resolvedFolio) currentVersion = resolvedFolio.version;
            } else if (aggregateType === "RESERVATION") {
              const r = await tx.reservation.findUnique({
                where: { id: aggregateId },
              });
              if (r) currentVersion = r.version;
            }

            const e = new Error("CONCURRENCY_CONFLICT");
            (e as any).currentVersion = currentVersion;
            throw e;
          }

          // Authoritative Domain Routing
          if (
            aggregateType === "FRONTDESK_SESSION" &&
            eventType === "FRONTDESK_SESSION_OPENED"
          ) {
            const sessionId = payload.sessionId || aggregateId;
            // LocalRepository serializes nested session members with their C# names
            // (BusinessDate / ShiftReference), while the explicitly named members are camelCase.
            const businessDateValue =
              payload.businessDate ?? payload.BusinessDate;
            const businessDate = new Date(businessDateValue);
            const openedAt = occurredAt ? new Date(occurredAt) : new Date();
            const shiftReference =
              payload.shiftReference ?? payload.ShiftReference;
            if (Number.isNaN(businessDate.getTime())) {
              throw new Error(
                "Invalid FRONTDESK_SESSION_OPENED payload: businessDate is required.",
              );
            }
            if (!shiftReference) {
              throw new Error(
                "Invalid FRONTDESK_SESSION_OPENED payload: shiftReference is required.",
              );
            }
            if (Number.isNaN(openedAt.getTime())) {
              throw new Error("Invalid FRONTDESK_SESSION_OPENED payload: occurredAt is required.");
            }
            const approvedRecovery = await tx.approvalRequest.findFirst({
              where: {
                propertyId,
                type: "FRONTDESK_SESSION_OPEN_RECOVERY",
                status: "APPROVED",
                executionStatus: { in: ["NOT_APPLIED", "APPLYING"] },
                details: { path: ["sessionId"], equals: sessionId },
              },
              orderBy: { reviewedAt: "desc" },
              select: { id: true, details: true },
            });
            const recoveryDecision =
              (approvedRecovery?.details as any)?.decision === "ORIGINAL_DATE"
                ? "ORIGINAL_DATE"
                : "CLOUD_DATE";
            const reconciledDate = reconcileOfflineSessionOpenDate({
              propertyBusinessDate: property.businessDate ?? authoritativeBusinessDate,
              sessionBusinessDate: businessDate,
              occurredAt: openedAt,
              timezone: property.timezone || "Africa/Lagos",
              approvedRecovery: approvedRecovery
                ? { approvalId: approvedRecovery.id, decision: recoveryDecision }
                : null,
            });
            const correctedBusinessDate = reconciledDate.businessDate;
            const existingSession = await tx.frontdeskSession.findUnique({
              where: { id: sessionId },
            });
            if (!existingSession) {
              // One Front Desk till can hold only one open shift. The web
              // shift-open route and the desktop enforce this locally, but a
              // second terminal or a queued offline recovery can reach the
              // cloud while another shift still holds the till. Block here so
              // the recovery opens on its own till only after the busy shift
              // is closed or handed over. The desktop retries after cooldown.
              const busyTillSession = await tx.frontdeskSession.findFirst({
                where: {
                  propertyId,
                  cashAccountId: payload.cashAccountId,
                  id: { not: sessionId },
                  status: { in: ["OPEN", "CLOSING"] },
                  controlStatus: "OPEN",
                },
                select: { shiftReference: true },
              });
              if (busyTillSession) {
                throw new Error(
                  `FRONTDESK_TILL_IN_USE: Front Desk till already has an open shift (${busyTillSession.shiftReference}). Close or hand over that shift before this shift can sync.`,
                );
              }
              const cashAccount = await tx.cashAccount.findFirst({
                where: {
                  id: payload.cashAccountId,
                  propertyId,
                  type: "FRONTDESK_TILL",
                  isActive: true,
                },
              });
              if (!cashAccount) {
                throw new Error(
                  "FRONTDESK_TILL_REQUIRED: Offline session must use an active Front Desk Till.",
                );
              }
              await tx.frontdeskSession.create({
                data: {
                  id: sessionId,
                  propertyId,
                  staffId: payload.staffId || actorId,
                  cashAccountId: payload.cashAccountId,
                  shiftReference,
                  businessDate: correctedBusinessDate,
                  openingFloat: Number(payload.openingFloat || 0),
                  systemExpectedCash: Number(payload.openingFloat || 0),
                },
              });
              await tx.frontdeskSessionAudit.create({
                data: {
                  frontdeskSessionId: sessionId,
                  action: "OPENED",
                  performedBy: actorId,
                  notes: reconciledDate.recoveryApplied
                    ? `Offline session synchronized with manager-approved recovery (${reconciledDate.recoveryDecision}, approval ${reconciledDate.approvalId}); business date ${correctedBusinessDate.toISOString().slice(0, 10)}`
                    : reconciledDate.corrected
                      ? `Offline session synchronized; stale business date corrected from ${businessDate.toISOString().slice(0, 10)} to ${correctedBusinessDate.toISOString().slice(0, 10)}`
                      : "Offline session synchronized",
                },
              });
            }
            if (approvedRecovery && reconciledDate.recoveryApplied) {
              await tx.approvalRequest.update({
                where: { id: approvedRecovery.id },
                data: {
                  executionStatus: "APPLIED",
                  details: {
                    ...(approvedRecovery.details as any),
                    appliedAt: new Date().toISOString(),
                    appliedBy: actorId,
                    resolvedSessionId: sessionId,
                    resolvedBusinessDate: correctedBusinessDate.toISOString().slice(0, 10),
                  },
                },
              });
            }
          } else if (
            aggregateType === "FRONTDESK_SESSION" &&
            eventType === "FRONTDESK_SESSION_CLOSED"
          ) {
            const sessionId = payload.sessionId || aggregateId;
            const current = await tx.frontdeskSession.findUnique({
              where: { id: sessionId },
              include: { cashMovements: true },
            });
            if (!current)
              throw new Error(
                `DEPENDENCY_NOT_READY: Front Desk session ${sessionId} has not been created yet`,
              );
            if (
              [
                "APPROVED",
                "APPROVED_WITH_VARIANCE",
                "HANDOVER_PENDING",
                "HANDED_OVER",
                "DEPOSITED",
                "RECONCILED",
              ].includes(String(current.controlStatus))
            ) {
              throw new Error(
                "CONCURRENCY_CONFLICT: controlled Front Desk shift cannot be closed again",
              );
            }
            const movementTotal = (types: string[]) =>
              current.cashMovements
                .filter((movement: any) => types.includes(movement.type))
                .reduce(
                  (sum: number, movement: any) =>
                    sum + Number(movement.amount || 0),
                  0,
                );
            const expectedCash =
              Number(current.openingFloat || 0) +
              movementTotal(["PAYMENT", "CASH_IN", "CASH_TRANSFER_IN"]) -
              movementTotal([
                "REFUND",
                "PAID_OUT",
                "CASH_DROP",
                "CASH_TRANSFER_OUT",
              ]);
            const declaredCash = Number(payload.declaredCash || 0);
            const variance = declaredCash - expectedCash;
            await tx.frontdeskSession.update({
              where: { id: sessionId },
              data: {
                status: "CLOSED",
                controlStatus: "SUBMITTED",
                varianceStatus: variance === 0 ? null : "OPEN",
                submittedAt: occurredAt ? new Date(occurredAt) : new Date(),
                submittedBy: actorId,
                closingAt: occurredAt ? new Date(occurredAt) : new Date(),
                closedAt: occurredAt ? new Date(occurredAt) : new Date(),
                declaredCash,
                systemExpectedCash: expectedCash,
                variance,
              },
            });
            await tx.reconciliationException.updateMany({
              where: { frontdeskSessionId: sessionId, status: "OPEN" },
              data: {
                status: Math.abs(variance) <= 0.01 ? "RESOLVED" : "SUPERSEDED",
                resolvedBy: actorId,
                resolvedAt: occurredAt ? new Date(occurredAt) : new Date(),
                resolutionNotes:
                  Math.abs(variance) <= 0.01
                    ? "Offline shift resubmitted with zero variance."
                    : "Superseded by offline shift resubmission.",
              },
            });
            await tx.frontdeskSessionAudit.create({
              data: {
                frontdeskSessionId: sessionId,
                action: "CLOSED",
                performedBy: actorId,
                notes: "Offline close synchronized",
              },
            });
          } else if (
            aggregateType === "FRONTDESK_SESSION" &&
            eventType === "FRONTDESK_SESSION_REVIEWED"
          ) {
            const sessionId = payload.sessionId || aggregateId;
            const current = await tx.frontdeskSession.findUnique({
              where: { id: sessionId },
            });
            if (!current)
              throw new Error(
                `DEPENDENCY_NOT_READY: Front Desk session ${sessionId} has not been created yet`,
              );
            if (current.staffId === actorId)
              throw new Error(
                "SEGREGATION_OF_DUTIES: Operator cannot approve their own shift",
              );
            if (
              [
                "APPROVED",
                "APPROVED_WITH_VARIANCE",
                "HANDOVER_PENDING",
                "HANDED_OVER",
                "DEPOSITED",
                "RECONCILED",
              ].includes(String(current.controlStatus))
            ) {
              throw new Error(
                "CONCURRENCY_CONFLICT: controlled Front Desk shift cannot be reviewed again",
              );
            }
            const decision = String(payload.decision || "").toUpperCase();
            let nextControlStatus =
              decision === "APPROVED_WITH_VARIANCE"
                ? "APPROVED_WITH_VARIANCE"
                : decision === "APPROVED"
                  ? "APPROVED"
                  : "RETURNED";
            let nextStatus = "CLOSED";
            let handoverId = null;

            if (
              nextControlStatus === "APPROVED" ||
              nextControlStatus === "APPROVED_WITH_VARIANCE"
            ) {
              const expectedCash = Number(current.systemExpectedCash || 0);
              const declaredCash = Number(current.declaredCash || 0);
              const variance = Number(current.variance || 0);

              if (expectedCash === 0 && declaredCash === 0 && variance === 0) {
                // Cashless shift: bypass handover and go straight to RECONCILED
                nextControlStatus = "RECONCILED";
                nextStatus = "CLOSED";
                await tx.shiftControlAudit.create({
                  data: {
                    id: randomUUID(),
                    propertyId: current.propertyId,
                    frontdeskSessionId: sessionId,
                    action: "SHIFT_CASHLESS_ACKNOWLEDGED",
                    fromStatus: "APPROVED",
                    toStatus: "RECONCILED",
                    performedBy: actorId,
                    idempotencyKey: `audit_cashless_${randomUUID()}`,
                    metadata: { expectedCash: 0, declaredCash: 0, variance: 0 },
                  },
                });
              } else {
                // Shift has cash: create handover
                handoverId = randomUUID();
                await tx.cashHandover.create({
                  data: {
                    id: handoverId,
                    propertyId: current.propertyId,
                    handoverReference: `HO-${Date.now()}-${randomUUID().split("-")[0].toUpperCase().substring(0, 4)}`,
                    amount: declaredCash,
                    handedOverById: current.staffId,
                    notes:
                      "Automatically created upon offline shift approval sync.",
                    status: "PENDING",
                  },
                });
                await tx.shiftControlAudit.create({
                  data: {
                    id: randomUUID(),
                    propertyId: current.propertyId,
                    frontdeskSessionId: sessionId,
                    action: "HANDOVER_CREATED",
                    fromStatus: nextControlStatus,
                    toStatus: "HANDOVER_PENDING",
                    performedBy: actorId,
                    idempotencyKey: `audit_ho_${randomUUID()}`,
                  },
                });
                nextControlStatus = "HANDOVER_PENDING";
                nextStatus = "HANDOVER_PENDING";
              }
            }

            const isApprovedZeroVariance = decision === "APPROVED";
            const isRejected = decision === "REJECTED";
            await tx.frontdeskSession.update({
              where: { id: sessionId },
              data: {
                status: nextStatus as any,
                controlStatus: nextControlStatus as any,
                cashHandoverId: handoverId,
                varianceStatus:
                  decision === "APPROVED_WITH_VARIANCE"
                    ? "ACCEPTED"
                    : isApprovedZeroVariance
                      ? "BALANCED"
                      : isRejected
                        ? null
                        : current.varianceStatus,
                ...(isRejected
                  ? {
                      declaredCash: null,
                      variance: null,
                      closedAt: null,
                      submittedAt: null,
                      submittedBy: null,
                    }
                  : {}),
                approvalDecision: decision,
                approvalNotes: payload.notes || null,
                approvedBy: isRejected ? null : actorId,
                approvedAt: isRejected
                  ? null
                  : payload.reviewedAt
                    ? new Date(payload.reviewedAt)
                    : new Date(),
              },
            });
            if (isRejected || isApprovedZeroVariance) {
              await tx.reconciliationException.updateMany({
                where: { frontdeskSessionId: sessionId, status: "OPEN" },
                data: {
                  status: isRejected ? "SUPERSEDED" : "RESOLVED",
                  resolvedBy: actorId,
                  resolvedAt: payload.reviewedAt
                    ? new Date(payload.reviewedAt)
                    : new Date(),
                  resolutionNotes: isRejected
                    ? payload.notes || "Shift returned for correction."
                    : "Shift approved with zero variance.",
                },
              });
            }
            await tx.frontdeskSessionAudit.create({
              data: {
                frontdeskSessionId: sessionId,
                action: "REVIEWED",
                performedBy: actorId,
                notes: payload.notes || `Decision: ${decision}`,
              },
            });
          } else if (
            eventType === "CREATE" &&
            aggregateType === "RESERVATION"
          ) {
            const property = await tx.property.findUnique({
              where: { id: propertyId },
            });
            let finalGuestId = payload.GuestId || payload.guestId;

            // If a GuestId is provided, check if it exists in the cloud DB
            if (finalGuestId) {
              const existingGuest = await tx.guest.findUnique({
                where: { id: finalGuestId },
              });
              if (existingGuest && existingGuest.propertyId !== propertyId) {
                throw new Error("Guest does not belong to this property");
              }
              if (!existingGuest && payload.Guest) {
                // C# generated a local GuestId, but it's not in the cloud yet.
                await tx.guest.create({
                  data: {
                    id: finalGuestId,
                    organizationId: property?.organizationId || "",
                    propertyId,
                    firstName: payload.Guest.FirstName || "Unknown",
                    lastName: payload.Guest.LastName || "Guest",
                    email: payload.Guest.Email,
                    phone: payload.Guest.Phone,
                    gender: payload.Guest.Gender,
                  },
                });
              } else if (!existingGuest) {
                // No payload.Guest provided and it doesn't exist, we can't do much but fail
                throw new Error(
                  `GuestId ${finalGuestId} does not exist and no Guest details provided`,
                );
              }
            } else if (payload.Guest) {
              // Fallback: create guest in cloud with auto-generated ID
              const g = await tx.guest.create({
                data: {
                  organizationId: property?.organizationId || "",
                  propertyId,
                  firstName: payload.Guest.FirstName || "Unknown",
                  lastName: payload.Guest.LastName || "Guest",
                  email: payload.Guest.Email,
                  phone: payload.Guest.Phone,
                  gender: payload.Guest.Gender,
                },
              });
              finalGuestId = g.id;
            }

            if (!finalGuestId)
              throw new Error("Missing GuestId for reservation");

            const reqRoomId = payload.RoomId || payload.roomId;
            const reqRoomTypeId = payload.RoomTypeId || payload.roomTypeId;

            let room = null;
            let roomType = null;

            if (reqRoomId) {
              room = await tx.room.findFirst({
                where: { id: reqRoomId, propertyId },
                include: { roomType: true },
              });
              if (!room) throw new Error("Room not found or unauthorized");
              roomType = room.roomType;
            } else if (reqRoomTypeId) {
              roomType = await tx.roomType.findFirst({
                where: { id: reqRoomTypeId, propertyId },
              });
              if (!roomType)
                throw new Error("RoomType not found or unauthorized");
            } else {
              roomType = await tx.roomType.findFirst({
                where: { propertyId, isActive: true },
              });
              if (!roomType)
                throw new Error("No room types available for property");
            }

            const rawCheckInDate = parseLocalDateString(
              payload.CheckInDate || payload.checkInDate || payload.checkIn,
            )!;
            const rawCheckOutDate = parseLocalDateString(
              payload.CheckOutDate || payload.checkOutDate || payload.checkOut,
            )!;
            if (
              !rawCheckInDate ||
              !rawCheckOutDate ||
              isNaN(rawCheckInDate.getTime()) ||
              isNaN(rawCheckOutDate.getTime()) ||
              rawCheckOutDate <= rawCheckInDate
            ) {
              throw new Error("Check-out must be after check-in");
            }
            const dateReconciliation = reconcileOfflineReservationDates({
              checkIn: rawCheckInDate,
              checkOut: rawCheckOutDate,
              propertyBusinessDate: property?.businessDate ?? authoritativeBusinessDate,
              isWalkIn: Boolean(payload.IsWalkIn ?? payload.isWalkIn),
              clientBusinessDate: payload.ClientBusinessDate ?? payload.clientBusinessDate,
              occurredAt,
              propertyTimezone: property?.timezone || "Africa/Lagos",
            });
            const checkInDate = dateReconciliation.checkIn;
            const checkOutDate = dateReconciliation.checkOut;
            const nights = Math.max(
              1,
              Math.ceil(
                (checkOutDate.getTime() - checkInDate.getTime()) /
                  (1000 * 60 * 60 * 24),
              ),
            );
            let baseRate = Number(roomType.baseRate);
            const currency = roomType.currency || "NGN";

            let finalRatePlanId = "";
            const corporateAccountId =
              payload.CorporateAccountId || payload.corporateAccountId;
            if (corporateAccountId) {
              const corporateAccount = await tx.corporateAccount.findUnique({
                where: { id: corporateAccountId },
                include: { ratePlan: true },
              });
              if (!corporateAccount || corporateAccount.propertyId !== propertyId) {
                throw new Error("Corporate account is not valid for this property");
              }
              if (!corporateAccount.isActive) {
                throw new Error("This corporate account is inactive and cannot be used for new reservations");
              }
              if (corporateAccount?.ratePlan) {
                finalRatePlanId = corporateAccount.ratePlan.id;
                const rate = await tx.rate.findFirst({
                  where: {
                    ratePlanId: finalRatePlanId,
                    roomTypeId: roomType.id,
                  },
                });
                if (rate && (rate as any).amount) {
                  baseRate = Number((rate as any).amount);
                } else if (rate && (rate as any).baseAmount) {
                  baseRate = Number((rate as any).baseAmount);
                }
              }
            }

            if (!finalRatePlanId) {
              const ratePlan = await tx.ratePlan.findFirst({
                where: { propertyId, isActive: true },
              });
              if (!ratePlan)
                throw new Error("No active RatePlan found for property");
              finalRatePlanId = ratePlan.id;
            }

            const amount = baseRate * nights;
            const requestedReservationRoomId =
              payload.ReservationRoomId || payload.reservationRoomId;

            await tx.reservation.create({
              data: {
                id: aggregateId,
                propertyId,
                primaryGuestId: finalGuestId,
                // Corporate identity is authoritative over the generic source
                // sent by an offline terminal. This keeps offline and online
                // corporate reservations consistent in reporting and audit.
                source: corporateAccountId
                  ? "CORPORATE"
                  : ((payload.Source || payload.source || "WALK_IN") as any),
                status: (payload.Status ||
                  payload.status ||
                  "CONFIRMED") as any,
                checkIn: checkInDate,
                checkOut: checkOutDate,
                adults: payload.Adults || payload.adults || 1,
                children: payload.Children || payload.children || 0,
                ratePlanId: finalRatePlanId,
                ratePlanSnapshot: { baseRate, currency, nights, total: amount },
                confirmationNumber: `RES-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 1000)}`,
                currency,
                corporateAccountId: corporateAccountId || null,
                createdBy: actorId,
                version: aggregateVersion,
              },
            });

            const createdReservationRoom = await tx.reservationRoom.create({
              data: {
                // Keep the edge ReservationRoom identity stable. Follow-up
                // offline events (discounts, comps, extensions) reference
                // this ID, so generating a new cloud ID breaks reconciliation.
                ...(isUuid(requestedReservationRoomId)
                  ? { id: requestedReservationRoomId }
                  : {}),
                reservationId: aggregateId,
                roomTypeId: roomType.id,
                roomId: room ? room.id : null,
                checkIn: checkInDate,
                checkOut: checkOutDate,
                adults: payload.Adults || payload.adults || 1,
                children: payload.Children || payload.children || 0,
                ratePlanId: finalRatePlanId,
                rateAmount: baseRate,
                currency,
                status: "ACTIVE",
                // Discount fields from front desk
                discountType: payload.discountType || payload.DiscountType || null,
                discountAmount: (payload.discountType === 'FIXED_AMOUNT' || payload.DiscountType === 'FIXED_AMOUNT' || payload.discountType === 'COMPLIMENTARY' || payload.DiscountType === 'COMPLIMENTARY')
                  ? Number(payload.discountValue || payload.DiscountValue || 0) : null,
                discountPercent: (payload.discountType === 'PERCENTAGE' || payload.DiscountType === 'PERCENTAGE')
                  ? Number(payload.discountValue || payload.DiscountValue || 0) : null,
                discountReason: payload.discountReason || payload.DiscountReason || null,
              },
            });

            // Link a discount request that arrived before its reservation
            // create event. This makes out-of-order offline batches recoverable
            // without requiring the front desk to submit the discount again.
            const waitingDiscounts = await tx.approvalRequest.findMany({
              where: {
                propertyId,
                type: "DISCOUNT",
                status: "PENDING",
                executionStatus: "NOT_APPLIED",
              },
            });
            for (const waitingDiscount of waitingDiscounts) {
              const waitingSnapshot = (waitingDiscount.snapshot || {}) as Record<string, unknown>;
              const waitingDetails = (waitingDiscount.details || {}) as Record<string, unknown>;
              const waitingRoomId = waitingSnapshot.reservationRoomId || waitingDetails.reservationRoomId;
              if (waitingRoomId !== createdReservationRoom.id) continue;

              await tx.reservationRoom.update({
                where: { id: createdReservationRoom.id },
                data: { discountApprovalId: `PENDING:${waitingDiscount.id}` },
              });
              await tx.approvalRequest.update({
                where: { id: waitingDiscount.id },
                data: {
                  details: { ...waitingDetails, dependencyStatus: "READY" },
                  snapshot: { ...waitingSnapshot, originalRate: Number(createdReservationRoom.rateAmount) },
                },
              });
            }

            // Create a PENDING ApprovalRequest if a discount was included on
            // the reservation-create event itself.
            const hasDiscount = !!(payload.discountType || payload.DiscountType);
            if (hasDiscount) {
              const managerId = payload.acknowledgedByStaffId || payload.AcknowledgedByStaffId || payload.discountApprovingManagerId || payload.DiscountApprovingManagerId || null;
              if (!managerId) throw new Error("INVALID_ACKNOWLEDGING_STAFF");
              await resolveAcknowledgingStaff(tx, managerId, propertyId);
              const discountType = payload.discountType || payload.DiscountType;
              const discountValue = Number(payload.discountValue || payload.DiscountValue || 0);
              if (discountType === 'COMPLIMENTARY') {
                const complimentaryAmount = discountValue > 0 ? discountValue : Number(createdReservationRoom.rateAmount);
                await tx.complimentaryRecord.create({
                  data: {
                    propertyId,
                    businessDate: property?.businessDate || authoritativeBusinessDate,
                    reference: `COMP_RES_${aggregateId}_${checkInDate.toISOString().slice(0, 10)}`,
                    sourceModule: 'FRONT_DESK',
                    roomId: createdReservationRoom.roomId,
                    guestId: payload.beneficiaryType === 'STAFF' ? null : finalGuestId,
                    operatorId: staffOperatorId,
                    operationId: `COMP_CREATE_${aggregateId}`,
                    grossAmount: complimentaryAmount,
                    complAmount: complimentaryAmount,
                    netAmount: 0,
                    beneficiaryType: (payload.beneficiaryType || payload.BeneficiaryType) === 'STAFF' ? 'STAFF' : 'GUEST',
                    staffId: (payload.beneficiaryType || payload.BeneficiaryType) === 'STAFF' && isUuid(payload.beneficiaryStaffId || payload.BeneficiaryStaffId) ? (payload.beneficiaryStaffId || payload.BeneficiaryStaffId) : null,
                    settlementType: (payload.beneficiaryType || payload.BeneficiaryType) === 'STAFF' && (payload.settlementType || payload.SettlementType) === 'STAFF_PAY_LATER' ? 'STAFF_PAY_LATER' : 'DUTY_MANAGER',
                    staffLiability: (payload.beneficiaryType || payload.BeneficiaryType) === 'STAFF' && (payload.settlementType || payload.SettlementType) === 'STAFF_PAY_LATER' ? complimentaryAmount : 0,
                    acknowledgedByStaffId: isUuid(managerId) ? managerId : null,
                    acknowledgedAt: isUuid(managerId) ? new Date(occurredAt || Date.now()) : null,
                    complType: complimentaryAmount >= Number(createdReservationRoom.rateAmount) ? 'FULL' : 'PARTIAL',
                    reason: payload.discountReason || payload.DiscountReason || 'Offline guest complimentary reservation',
                    notes: JSON.stringify({ acknowledgedByStaffId: managerId }),
                  },
                });
              } else {
                const discountApproval = await tx.approvalRequest.upsert({
                where: { idempotencyKey: `DISCOUNT:${aggregateId}` },
                create: {
                  propertyId,
                  type: 'DISCOUNT',
                  status: 'PENDING',
                  executionStatus: 'NOT_APPLIED',
                  requestedBy: actorId!,
                  amount: discountType === 'FIXED_AMOUNT' || discountType === 'COMPLIMENTARY' ? discountValue : 0,
                  currency,
                  reason: payload.discountReason || payload.DiscountReason || 'Front-desk discount',
                  details: {
                    reservationId: aggregateId,
                    reservationRoomId: createdReservationRoom.id,
                    discountType,
                    discountValue,
                    acknowledgedByManagerId: managerId,
                    requestedByStaffId: actorId,
                  },
                  snapshot: {
                    targetType: 'RESERVATION_ROOM',
                    reservationRoomId: createdReservationRoom.id,
                    originalRate: Number(createdReservationRoom.rateAmount),
                    discountType,
                    discountAmount: discountType === 'FIXED_AMOUNT' || discountType === 'COMPLIMENTARY' ? discountValue : 0,
                    discountPercent: discountType === 'PERCENTAGE' ? discountValue : 0,
                    reason: payload.discountReason || payload.DiscountReason || 'Front-desk discount',
                  },
                  idempotencyKey: `DISCOUNT:${aggregateId}`,
                },
                update: {},
                });
                // Link the approval back to the reservationRoom
                await tx.reservationRoom.update({
                  where: { id: createdReservationRoom.id },
                  data: { discountApprovalId: `PENDING:${discountApproval.id}` },
                });
              }
            }

            if (dateReconciliation.corrected || dateReconciliation.closedBusinessDateSync) {
              await tx.auditLog.create({
                data: {
                  organizationId: property?.organizationId || "",
                  propertyId,
                  userId: actorId,
                  action: dateReconciliation.corrected
                    ? "OFFLINE_RESERVATION_DATE_RECONCILED"
                    : "OFFLINE_RESERVATION_PAST_AUDIT_SYNC",
                  resource: "Reservation",
                  resourceId: aggregateId,
                  previousValue: {
                    checkIn: dateReconciliation.originalCheckIn.toISOString().slice(0, 10),
                    checkOut: dateReconciliation.originalCheckOut.toISOString().slice(0, 10),
                    clientBusinessDate: payload.ClientBusinessDate || payload.clientBusinessDate || null,
                  },
                  newValue: {
                    checkIn: checkInDate.toISOString().slice(0, 10),
                    checkOut: checkOutDate.toISOString().slice(0, 10),
                    cloudBusinessDate: (property?.businessDate ?? authoritativeBusinessDate).toISOString().slice(0, 10),
                    corrected: dateReconciliation.corrected,
                    correctionReason: dateReconciliation.correctionReason || null,
                    closedBusinessDateSync: dateReconciliation.closedBusinessDateSync,
                  },
                  requestId,
                },
              });
            }

            const propertyBusinessDateStr = (property?.businessDate ?? new Date()).toISOString().split('T')[0];
            const checkInStr = checkInDate.toISOString().split('T')[0];
            if (
              room &&
              (payload.Status || payload.status || "CONFIRMED") === "CONFIRMED" &&
              checkInStr === propertyBusinessDateStr
            ) {
              await tx.room.update({
                where: { id: room.id },
                data: { status: "RESERVED" },
              });
            }

            await tx.reservationGuest.create({
              data: {
                reservationId: aggregateId,
                guestId: finalGuestId,
                isPrimary: true,
              },
            });

            // 7D.1: Create Folio
            const sharedCorporateFolio = corporateAccountId
              ? await tx.folio.findFirst({
                  where: { propertyId, corporateAccountId, type: "CITY_LEDGER", status: "OPEN" },
                })
              : null;
              
            const existingRoomFolio = corporateAccountId
              ? null
              : await tx.folio.findFirst({
                  where: { reservationId: aggregateId, propertyId }
                });

            const newFolio = sharedCorporateFolio ?? existingRoomFolio ?? await tx.folio.create({
              data: {
                id: isUuid(payload.FolioId || payload.folioId) && !corporateAccountId
                  ? payload.FolioId || payload.folioId
                  : undefined,
                reservationId: corporateAccountId ? null : aggregateId,
                corporateAccountId: corporateAccountId || null,
                propertyId,
                guestId: corporateAccountId ? null : finalGuestId,
                folioNumber:
                  "FOL-" +
                  Math.floor(Math.random() * 1000000)
                    .toString()
                    .padStart(6, "0"),
                type: corporateAccountId ? "CITY_LEDGER" : "ROOM",
                status: "OPEN",
                currency: currency,
                totalCharges: 0,
                totalPayments: 0,
                balance: 0,
                version: 1,
              },
            });

          } else if (aggregateType === "RESERVATION_PARTY" && eventType === "ADD_MEMBER") {
            const partyId = String(payload.partyId || aggregateId);
            const party = await tx.reservationParty.findUnique({ where: { id: partyId }, select: { id: true, propertyId: true } });
            if (!party) throw new Error('Reservation party must sync before its new member');
            const existing = await tx.reservation.findUnique({ where: { id: String(payload.reservationId) }, select: { id: true } });
            if (!existing) {
              await addReservationPartyMember(tx, partyId, {
                guestId: String(payload.guestId), checkIn: parseLocalDateString(payload.checkIn)!, checkOut: parseLocalDateString(payload.checkOut)!, roomTypeId: String(payload.roomTypeId), roomId: String(payload.roomId || ''),
                adults: Number(payload.adults || 1), children: Number(payload.children || 0), adjustmentType: payload.adjustmentType, adjustmentValue: payload.adjustmentValue == null ? undefined : Number(payload.adjustmentValue), adjustmentReason: payload.adjustmentReason, acknowledgedByStaffId: payload.acknowledgedByStaffId,
                organizationId: property?.organizationId || '', requestId,
              } as any);
            }
            updatedCount = 1;
          } else if (aggregateType === "RESERVATION_PARTY" && eventType === "CREATE_PARTY") {
            const partyId = String(payload.partyId || payload.PartyId || aggregateId);
            const existingParty = await tx.reservationParty.findFirst({
              where: {
                OR: [
                  ...(isUuid(partyId) ? [{ id: partyId }] : []),
                  ...(payload.reference ? [{ reference: String(payload.reference) }] : []),
                ],
              },
              select: { id: true },
            });

            if (existingParty) {
              updatedCount = 1;
            } else {
              const members = Array.isArray(payload.reservations) ? payload.reservations : [];
              if (members.length < 2) throw new Error("A payer-led party requires at least two reservations");

              await SharedReservationService.createReservationParty({
                propertyId,
                organizationId: property?.organizationId || "",
                payerGuestId: payload.payerGuestId ? String(payload.payerGuestId) : undefined,
                source: payload.source === 'RESERVATION' ? 'RESERVATION' : 'WALK_IN',
                partyId: isUuid(partyId) ? partyId : undefined,
                reference: payload.reference ? String(payload.reference) : undefined,
                createdBy: operatorId,
                userEmail: "offline-terminal",
                userRole: "SYSTEM",
                userAgent: "LodgeCore Desktop Offline Sync",
                requestId,
                members: members.map((member: any) => ({
                  guestId: String(member.guestId),
                  guestDetails: member.guest ? {
                    firstName: String(member.guest.FirstName || member.guest.firstName || ''),
                    lastName: String(member.guest.LastName || member.guest.lastName || ''),
                    email: member.guest.Email || member.guest.email || undefined,
                    phone: member.guest.Phone || member.guest.phone || undefined,
                    gender: member.guest.Gender || member.guest.gender || undefined,
                  } : undefined,
                  reservationId: isUuid(member.reservationId) ? member.reservationId : undefined,
                  folioId: isUuid(member.folioId) ? member.folioId : undefined,
                  confirmationNumber: member.confirmationNumber ? String(member.confirmationNumber) : undefined,
                  checkIn: parseLocalDateString(member.checkIn)!,
                  checkOut: parseLocalDateString(member.checkOut)!,
                  roomTypeId: String(member.roomTypeId),
                  roomId: member.roomId ? String(member.roomId) : "",
                  adults: Number(member.adults || 1),
                  children: Number(member.children || 0),
                  adjustmentType: member.adjustmentType || (member.discountType === 'PERCENTAGE' ? 'DISCOUNT_PERCENTAGE' : member.discountType === 'FIXED_AMOUNT' ? 'DISCOUNT_FIXED' : undefined),
                  adjustmentValue: member.adjustmentValue ?? member.discountValue,
                  adjustmentReason: member.adjustmentReason || member.discountReason,
                  acknowledgedByStaffId: member.acknowledgedByStaffId || member.discountApprovingManagerId,
                })),
                tx,
              });
              updatedCount = 1;
            }
          } else if (aggregateType === "RESERVATION" && eventType === "CHECKIN_BYPASS") {
            const bypassOpId = payload.operationId || randomUUID();

            const existingBypass = await tx.checkInBypass.findUnique({
              where: { operationId: bypassOpId }
            });

            if (!existingBypass) {
              const operatorSession = await tx.frontdeskSession.findFirst({
                where: { propertyId, staffId: operatorId, controlStatus: 'OPEN' }
              });

              if (!operatorSession) {
                throw new Error("No open FrontdeskSession found for operator to bypass checkin.");
              }

              await tx.checkInBypass.create({
                data: {
                  operationId: bypassOpId,
                  propertyId,
                  reservationId: aggregateId,
                  frontdeskSessionId: operatorSession.id,
                  operatorId: operatorId,
                  acknowledgedByStaffId: payload.acknowledgedByStaffId,
                  reason: payload.reason,
                  status: 'PENDING',
                  businessDate: operatorSession.businessDate,
                }
              });
            }
          } else if (aggregateType === "RESERVATION" && eventType === "CHECK_IN") {
            const reservation = await tx.reservation.findUnique({
              where: { id: aggregateId },
            });
            if (!reservation)
              throw new Error(`Reservation ${aggregateId} not found`);

            // A stale retry must never reopen a reservation that the cloud
            // has already checked out. For an already checked-in reservation,
            // the event is also a harmless duplicate.
            if (reservation.status !== "CHECKED_OUT" && reservation.status !== "CHECKED_IN") {
              await tx.reservation.update({
                where: { id: aggregateId },
                data: { status: "CHECKED_IN" },
              });
              let roomIdToOccupy = payload.roomId;
              if (!roomIdToOccupy) {
                const activeResRoom = await tx.reservationRoom.findFirst({ where: { reservationId: aggregateId, status: "ACTIVE" } });
                if (activeResRoom && activeResRoom.roomId) {
                  roomIdToOccupy = activeResRoom.roomId;
                }
              }
              if (roomIdToOccupy) {
                await tx.room.update({
                  where: { id: roomIdToOccupy },
                  data: { status: "OCCUPIED" },
                });
              }
            }
          } else if (aggregateType === "RESERVATION" && eventType === "SKIPPER_CHECKOUT_REQUESTED") {
            const reservation = await tx.reservation.findUnique({
              where: { id: aggregateId },
              select: { id: true, propertyId: true, status: true, confirmationNumber: true, primaryGuestId: true, checkIn: true, checkOut: true, primaryGuest: { select: { firstName: true, lastName: true, phone: true } }, reservationRooms: { where: { status: "ACTIVE" }, select: { room: { select: { id: true, number: true } } } } },
            });
            if (!reservation) throw new Error(`Reservation ${aggregateId} not found`);
            if (!['CHECKED_IN', 'CHECKED_OUT'].includes(reservation.status)) throw new Error("SKIPPER_REQUEST_INVALID_STATE");
            const folios = await tx.folio.findMany({ where: { reservationId: aggregateId, propertyId, status: "OPEN" }, select: { id: true, balance: true, currency: true, totalCharges: true, totalPayments: true } });
            const amount = folios.reduce((sum: number, folio: any) => {
              const charges = Number(folio.totalCharges);
              const payments = Number(folio.totalPayments);
              const hasCounters = Number.isFinite(charges) && Number.isFinite(payments);
              return sum + (hasCounters ? charges - payments : Number(folio.balance || 0));
            }, 0);
            const requestKey = idempotencyKey || `SKIPPER_CHECKOUT_REQUEST:${aggregateId}:${postingBusinessDate.toISOString().slice(0, 10)}`;
            const payload = JSON.parse(payloadJson || "{}");
            const localBalanceAtRequest = Number(payload.requestedBalance);
            if (
              payload.offlineFinancialValidation === "SERVER_AUTHORITATIVE" &&
              Number.isFinite(localBalanceAtRequest) &&
              Math.abs(localBalanceAtRequest - amount) > 0.01
            ) {
              await tx.auditLog.create({
                data: {
                  organizationId: property.organizationId,
                  propertyId,
                  userId: isUuid(operatorId) ? operatorId : null,
                  userEmail: `offline-device:${device.id}`,
                  userRole: "OFFLINE_FRONT_DESK",
                  action: "OFFLINE_CHECKOUT_BALANCE_RECONCILIATION",
                  resource: "Reservation",
                  resourceId: aggregateId,
                  previousValue: { localBalanceAtRequest, currency: payload.currency || folios[0]?.currency || "NGN" },
                  newValue: { authoritativeBalance: amount, requestKey, source: "SERVER_AUTHORITATIVE" },
                  requestId,
                },
              });
            }
            if (amount > 0.01) {
              const existing = await tx.approvalRequest.findUnique({ where: { idempotencyKey: requestKey } });
              if (!existing) {
                await tx.approvalRequest.create({ data: { propertyId, type: "SKIPPER_CHECKOUT", status: "PENDING", requestedBy: isUuid(operatorId) ? operatorId : device.id, amount, currency: folios[0]?.currency || "NGN", reason: String(payload.reason || "Offline skipper checkout requested").trim(), idempotencyKey: requestKey, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), details: { stage: "ANY_APPROVED", reservationId: aggregateId, confirmationNumber: reservation.confirmationNumber, guestName: reservation.primaryGuest ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}`.trim() : "Unknown guest", guestPhone: reservation.primaryGuest?.phone || null, roomNumbers: reservation.reservationRooms.map((item: any) => item.room?.number).filter(Boolean), folioIds: folios.map((folio: any) => folio.id), requestedBalance: amount, requestedCurrency: folios[0]?.currency || "NGN", source: "OFFLINE_FRONTDESK", deviceId: device.id, offlineFinancialValidation: payload.offlineFinancialValidation || "SERVER_AUTHORITATIVE", localBalanceAtRequest: payload.requestedBalance ?? null }, snapshot: { reservationId: aggregateId, status: reservation.status, folios, amount, currency: folios[0]?.currency || "NGN", localBalanceAtRequest: payload.requestedBalance ?? null } } });
              }
            }
            // If the cached terminal balance was stale and the authoritative
            // folio is already settled, complete the normal operational
            // checkout without manufacturing a City Ledger approval.
            if (reservation.status === "CHECKED_IN") {
              await tx.reservation.update({ where: { id: aggregateId }, data: { status: "CHECKED_OUT", checkOut: postingBusinessDate } });
              await tx.reservationRoom.updateMany({ where: { reservationId: aggregateId, status: "ACTIVE" }, data: { checkOut: postingBusinessDate } });
              for (const assignment of reservation.reservationRooms) {
                if (assignment.room?.id) await tx.room.update({ where: { id: assignment.room.id }, data: { status: "DIRTY", housekeepingStatus: "CLEANING" } });
              }
              await recordReservationCheckoutAudit(tx, {
                organizationId: property.organizationId,
                propertyId,
                reservationId: aggregateId,
                operationId: idempotencyKey || id,
                operatorId: isUuid(operatorId) ? operatorId : null,
                operatorEmail: `offline-device:${device.id}`,
                operatorRole: 'OFFLINE_FRONT_DESK',
                deviceId: device.id,
                terminalId: device.id,
                businessDate: postingBusinessDate,
                occurredAt: occurredAt ? new Date(occurredAt) : new Date(),
                source: 'OFFLINE_FRONTDESK_SKIPPER_RECONCILIATION',
                previousStatus: reservation.status,
                checkOut: postingBusinessDate,
                metadata: { staleBalanceResolved: true, foliosSettled: true },
              });
            }
          } else if (aggregateType === "FOLIO" && eventType === "GUEST_FOLIO_TRANSFER_REQUEST") {
            const transfer = JSON.parse(payloadJson || "{}");
            const sourceFolioId = String(transfer.sourceFolioId || aggregateId);
            const targetFolioId = String(transfer.targetFolioId || "");
            const amount = Number(transfer.amount || 0);
            if (!targetFolioId || sourceFolioId === targetFolioId || amount <= 0.01) throw new Error("GUEST_FOLIO_TRANSFER_INVALID_REQUEST");
            const sourceFolio = await tx.folio.findUnique({ where: { id: sourceFolioId }, include: { reservation: { include: { primaryGuest: true } } } });
            const targetFolio = await tx.folio.findUnique({ where: { id: targetFolioId }, include: { reservation: { include: { primaryGuest: true } } } });
            if (!sourceFolio || !targetFolio) throw new Error("GUEST_FOLIO_TRANSFER_FOLIO_NOT_FOUND");
            if (sourceFolio.propertyId !== propertyId || targetFolio.propertyId !== propertyId) throw new Error("GUEST_FOLIO_TRANSFER_PROPERTY_MISMATCH");
            if (!sourceFolio.reservationId || !targetFolio.reservationId || sourceFolio.reservationId === targetFolio.reservationId) throw new Error("GUEST_FOLIO_TRANSFER_RESERVATION_INVALID");
            if (sourceFolio.status !== "OPEN" || targetFolio.status !== "OPEN") throw new Error("GUEST_FOLIO_TRANSFER_FOLIO_NOT_OPEN");
            if (sourceFolio.currency !== targetFolio.currency) throw new Error("GUEST_FOLIO_TRANSFER_CURRENCY_MISMATCH");
            const sourceCharges = Number(sourceFolio.totalCharges);
            const sourcePayments = Number(sourceFolio.totalPayments);
            const sourceBalance = Number.isFinite(sourceCharges) && Number.isFinite(sourcePayments)
              ? sourceCharges - sourcePayments
              : Number(sourceFolio.balance || 0);
            if (Math.max(0, -sourceBalance) + 0.01 < amount) throw new Error("GUEST_FOLIO_TRANSFER_INSUFFICIENT_CREDIT");
            const requestKey = idempotencyKey || `GUEST_FOLIO_TRANSFER_REQUEST:${sourceFolioId}:${targetFolioId}:${amount.toFixed(2)}:${postingBusinessDate.toISOString().slice(0, 10)}`;
            const existing = await tx.approvalRequest.findUnique({ where: { idempotencyKey: requestKey } });
            if (!existing) {
              const sourceGuest = sourceFolio.reservation?.primaryGuest;
              const targetGuest = targetFolio.reservation?.primaryGuest;
              const sourceGuestName = sourceGuest ? `${sourceGuest.firstName} ${sourceGuest.lastName}`.trim() : "Unknown guest";
              const targetGuestName = targetGuest ? `${targetGuest.firstName} ${targetGuest.lastName}`.trim() : "Unknown guest";
              await tx.approvalRequest.create({ data: { propertyId, type: "GUEST_FOLIO_TRANSFER", status: "PENDING", executionStatus: "NOT_APPLIED", requestedBy: isUuid(operatorId) ? operatorId : device.id, amount, currency: sourceFolio.currency, reason: String(transfer.reason || "Offline guest folio transfer requested").trim(), idempotencyKey: requestKey, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), details: { stage: "ANY_APPROVED", sourceFolioId, targetFolioId, sourceReservationId: sourceFolio.reservationId, targetReservationId: targetFolio.reservationId, sourceGuestName, targetGuestName, sourceConfirmationNumber: sourceFolio.reservation?.confirmationNumber, targetConfirmationNumber: targetFolio.reservation?.confirmationNumber, amount, currency: sourceFolio.currency, businessDate: postingBusinessDate.toISOString().slice(0, 10), source: "OFFLINE_FRONTDESK", deviceId: device.id }, snapshot: { sourceFolioId, targetFolioId, sourceBalance, targetBalance: Number(targetFolio.totalCharges) - Number(targetFolio.totalPayments), amount, currency: sourceFolio.currency } } });
              await tx.financialAuditLog.create({ data: { operationId: requestKey, propertyId, operationType: "GUEST_FOLIO_TRANSFER_REQUESTED", operatorId: isUuid(operatorId) ? operatorId : null, amount, currency: sourceFolio.currency, approvalStatus: "PENDING", businessDate: postingBusinessDate, idempotencyKey: `audit:${requestKey}`, metadata: { sourceFolioId, targetFolioId, source: "OFFLINE_FRONTDESK", idempotencyKey: requestKey } } });
            }
          } else if (aggregateType === "RESERVATION" && eventType === "CHECK_OUT") {
            // Desktop checkouts are queued while offline, so enforce the same
            // financial rule again when the event reaches the cloud. This must
            // happen inside the transaction before changing reservation/room state.
            const reservation = await tx.reservation.findUnique({
              where: { id: aggregateId },
              select: {
                status: true,
                confirmationNumber: true,
                corporateAccountId: true,
                primaryGuestId: true,
                checkIn: true,
                checkOut: true,
                reservationRooms: {
                  where: { status: "ACTIVE" },
                  select: {
                    id: true,
                    roomId: true,
                    roomTypeId: true,
                    room: { select: { roomType: { select: { name: true } } } },
                    rateAmount: true,
                    currency: true,
                    discountType: true,
                    discountAmount: true,
                    discountPercent: true,
                    discountApprovalId: true,
                  },
                },
              },
            });
            if (!reservation) throw new Error(`Reservation ${aggregateId} not found`);
            let folios = await tx.folio.findMany({
              where: { reservationId: aggregateId, propertyId },
              select: { id: true, balance: true, version: true, currency: true },
            });
            if (reservation.corporateAccountId) {
              const shared = await tx.folio.findMany({
                where: { corporateAccountId: reservation.corporateAccountId, propertyId, type: "CITY_LEDGER", status: "OPEN" },
                select: { id: true, balance: true, version: true, currency: true },
              });
              // Corporate guests use the company's shared folio only.
              folios = shared;
            }

            // Older desktop builds could submit CHECK_OUT without the day-use
            // ROOM_CHARGE event. Repair that gap at the authoritative boundary
            // before evaluating payment or closing the reservation.
            if (!reservation.corporateAccountId && folios.length > 0) {
              const sameDayCheckout =
                reservation.checkIn.toISOString().slice(0, 10) ===
                postingBusinessDate.toISOString().slice(0, 10);
              const targetFolio = folios[0];
              const dayUseOperationPrefix = `ROOM_CHARGE_${aggregateId}_${postingBusinessDate.toISOString().slice(0, 10)}:DAY_USE`;
              const existingDayUseCharge = await tx.folioItem.findFirst({
                where: { folioId: targetFolio.id, operationId: { startsWith: dayUseOperationPrefix }, voidedAt: null },
                select: { id: true },
              });
              const existingAuditRoomCharge = await hasExistingNightAuditRoomChargeForDayUse(tx, {
                folioId: targetFolio.id,
                reservationId: aggregateId,
                chargeSource: "DAY_USE_ROOM_CHARGE",
                postingBusinessDate,
              });

              if (sameDayCheckout && !existingDayUseCharge && !existingAuditRoomCharge) {
                const breakdownConfig = resolveBreakdownConfig((property.settings as any) || {});
                type DayUseLine = {
                  type: string;
                  revenueCategory: "ROOM" | "FNB" | "TAX" | "OTHER";
                  revenueClass: string;
                  amount: number;
                  description: string;
                  operationId: string;
                };
                const dayUseLines: DayUseLine[] = (await Promise.all(reservation.reservationRooms.map(async (room: any) => {
                  const grossAmount = Number(room.rateAmount || 0);
                  const discount = await getApprovedRoomDiscount(tx, room, grossAmount);
                  const amount = Math.max(0, grossAmount - discount);
                  if (amount <= 0.01) return [];
                  const operationId = `${dayUseOperationPrefix}:${room.id}`;
                  const breakdown = computeRateBreakdown(
                    discount > 0 ? grossAmount : amount,
                    {
                      ...breakdownConfig,
                      enabled: breakdownConfig.enabled && professionalOperationsEnabled,
                    },
                    discount > 0,
                    room.room?.roomType?.name || room.roomTypeId,
                    null,
                  );
                  return [
                    {
                      type: "CHARGE",
                      revenueCategory: "ROOM",
                      revenueClass: "ROOM",
                      amount: breakdown.netAccommodation,
                      description: `Net Accommodation for ${postingBusinessDate.toISOString().slice(0, 10)}`,
                      operationId,
                    },
                    ...(breakdown.complimentaryFoodAmount > 0 ? [{
                      type: "CHARGE",
                      revenueCategory: "FNB",
                      revenueClass: "FOOD",
                      amount: breakdown.complimentaryFoodNetRevenue,
                      description: `${breakdown.complimentaryAllocationName} for ${postingBusinessDate.toISOString().slice(0, 10)}`,
                      operationId: `${operationId}:FNB`,
                    }] : []),
                    ...(breakdown.complimentaryFoodVatAmount > 0 ? [{
                      type: "TAX", revenueCategory: "TAX", revenueClass: "VAT", amount: breakdown.complimentaryFoodVatAmount,
                      description: `Breakfast VAT (${(breakdownConfig.breakfastVatRate * 100).toFixed(1)}%) for ${postingBusinessDate.toISOString().slice(0, 10)}`,
                      operationId: `${operationId}:FNB:VAT`,
                    }] : []),
                    ...(breakdown.complimentaryFoodServiceChargeAmount > 0 ? [{
                      type: "CHARGE", revenueCategory: "OTHER", revenueClass: "SERVICE_CHARGE", amount: breakdown.complimentaryFoodServiceChargeAmount,
                      description: `Breakfast Service Charge (${(breakdownConfig.breakfastServiceChargeRate * 100).toFixed(0)}%) for ${postingBusinessDate.toISOString().slice(0, 10)}`,
                      operationId: `${operationId}:FNB:SC`,
                    }] : []),
                    ...(breakdown.vatAmount > 0 ? [{
                      type: "TAX",
                      revenueCategory: "TAX",
                      revenueClass: "VAT",
                      amount: breakdown.vatAmount,
                      description: `VAT (${(breakdownConfig.vatRate * 100).toFixed(1)}%) for ${postingBusinessDate.toISOString().slice(0, 10)}`,
                      operationId: `${operationId}:VAT`,
                    }] : []),
                    ...(breakdown.serviceChargeAmount > 0 ? [{
                      type: "CHARGE",
                      revenueCategory: "OTHER",
                      revenueClass: "SERVICE_CHARGE",
                      amount: breakdown.serviceChargeAmount,
                      description: `Service Charge (${(breakdownConfig.serviceChargeRate * 100).toFixed(0)}%) for ${postingBusinessDate.toISOString().slice(0, 10)}`,
                      operationId: `${operationId}:SC`,
                    }] : []),
                    ...(discount > 0 ? [{
                      type: "DISCOUNT",
                      revenueCategory: "ROOM",
                      revenueClass: "ROOM",
                      amount: -discount,
                      description: `Approved room discount for ${postingBusinessDate.toISOString().slice(0, 10)}`,
                      operationId: `${operationId}:CONCESSION`,
                    }] : []),
                  ] as DayUseLine[];
                }))).flat();
                const dayUseAmount = dayUseLines.reduce((sum: number, line: any) => sum + Number(line.amount), 0);
                if (dayUseAmount > 0.01) {
                  for (const line of dayUseLines) {
                    await tx.folioItem.create({
                      data: {
                        folioId: targetFolio.id,
                        reservationId: aggregateId,
                        guestId: reservation.primaryGuestId,
                        businessDate: postingBusinessDate,
                        type: line.type,
                        source: "DAY_USE_ROOM_CHARGE",
                        revenueCategory: line.revenueCategory,
                        revenueClass: line.revenueClass,
                        description: line.description,
                        quantity: 1,
                        unitAmount: line.amount,
                        amount: line.amount,
                        currency: targetFolio.currency || "NGN",
                        baseAmount: line.amount,
                        postedBy: actorId,
                        operationId: line.operationId,
                        deviceId: device.id,
                        isLatePosting: true,
                      },
                    });
                  }
                  await tx.folio.update({
                    where: { id: targetFolio.id },
                    data: {
                      totalCharges: { increment: dayUseAmount },
                      balance: { increment: dayUseAmount },
                      version: { increment: 1 },
                    },
                  });

                  const sameFolioApplied = await applyAvailableFolioCredit(tx, {
                    folioId: targetFolio.id,
                    propertyId,
                    guestId: reservation.primaryGuestId,
                    reservationId: aggregateId,
                    amount: dayUseAmount,
                    currency: targetFolio.currency || "NGN",
                    source: "CHECKOUT_GUEST_CREDIT",
                    description: `Applied guest credit at checkout for reservation ${reservation.confirmationNumber}`,
                    appliedBy: actorId,
                    operationKey: `CHECKOUT_GUEST_CREDIT:${aggregateId}:${targetFolio.id}`,
                    businessDate: postingBusinessDate,
                  });
                  await applyAvailableGuestLedgerCredit(tx, {
                    folioId: targetFolio.id,
                    propertyId,
                    organizationId: property.organizationId,
                    guestId: reservation.primaryGuestId,
                    reservationId: aggregateId,
                    amount: Math.max(0, dayUseAmount - sameFolioApplied),
                    currency: targetFolio.currency || "NGN",
                    appliedBy: actorId,
                    operationKey: `CHECKOUT_GUEST_CREDIT:${aggregateId}:${targetFolio.id}`,
                    businessDate: postingBusinessDate,
                    description: `Applied previous-stay guest credit at checkout for reservation ${reservation.confirmationNumber}`,
                  });
                  folios = await tx.folio.findMany({
                    where: { reservationId: aggregateId, propertyId },
                    select: { id: true, balance: true, version: true, currency: true },
                  });
                }
              }
            }

            // A guest-credit transfer may have reached the cloud before this
            // checkout event. In that case the transfer has created an OPEN
            // REFUND_OWED entry and offset the old negative folio balance, but
            // any room charge that was already on the folio still needs to
            // consume that credit before checkout evaluates payment. Keep the
            // sync path consistent with the online checkout path and apply
            // both same-folio and prior-stay credit here as well.
            if (!reservation.corporateAccountId && reservation.primaryGuestId) {
              for (const folio of folios) {
                const outstanding = Number(folio.balance);
                if (outstanding <= 0.01) continue;

                const sameFolioApplied = await applyAvailableFolioCredit(tx, {
                  folioId: folio.id,
                  propertyId,
                  guestId: reservation.primaryGuestId,
                  reservationId: aggregateId,
                  amount: outstanding,
                  currency: folio.currency || "NGN",
                  source: "CHECKOUT_GUEST_CREDIT",
                  description: `Applied guest credit at checkout for reservation ${reservation.confirmationNumber}`,
                  appliedBy: actorId,
                  operationKey: `CHECKOUT_GUEST_CREDIT:${aggregateId}:${folio.id}`,
                  businessDate: postingBusinessDate,
                });
                await applyAvailableGuestLedgerCredit(tx, {
                  folioId: folio.id,
                  propertyId,
                  organizationId: property.organizationId,
                  guestId: reservation.primaryGuestId,
                  reservationId: aggregateId,
                  amount: Math.max(0, outstanding - sameFolioApplied),
                  currency: folio.currency || "NGN",
                  appliedBy: actorId,
                  operationKey: `CHECKOUT_GUEST_CREDIT:${aggregateId}:${folio.id}`,
                  businessDate: postingBusinessDate,
                  description: `Applied previous-stay guest credit at checkout for reservation ${reservation.confirmationNumber}`,
                });
              }
              folios = await tx.folio.findMany({
                where: { reservationId: aggregateId, propertyId },
                select: { id: true, balance: true, version: true, currency: true },
              });
            }

            const checkoutFolios = reservation.corporateAccountId
              ? await Promise.all(folios.map(async (folio: any) => {
                  const items = await tx.folioItem.findMany({
                    where: { folioId: folio.id, reservationId: aggregateId, voidedAt: null },
                    select: { amount: true },
                  });
                  return { ...folio, balance: items.reduce((sum: number, item: any) => sum + Number(item.amount), 0) };
                }))
              : folios;
            const totalBalance = checkoutFolios.reduce(
              (sum: number, folio: any) => sum + Number(folio.balance),
              0,
            );
            if (reservation.corporateAccountId && Math.abs(totalBalance) > 0.01) {
              await routeFoliosToCityLedger({
                tx,
                folios: checkoutFolios,
                reservationId: aggregateId,
                guestId: reservation.primaryGuestId,
                propertyId,
                corporateAccountId: reservation.corporateAccountId,
                confirmationNumber: reservation.confirmationNumber,
                createdBy: actorId,
                keepFolioOpen: true,
              });
            } else if (totalBalance > 0.01) {
              // An offline terminal may have displayed a settled folio while
              // the cloud has a newer outstanding charge. Preserve the
              // operational checkout, but create the same controlled City
              // Ledger approval used by an explicit skipper request. This
              // keeps the room workflow moving without silently writing off
              // the receivable or trusting the stale desktop balance.
              const approvalKey = `OFFLINE_CHECKOUT_CITY_LEDGER:${aggregateId}:${postingBusinessDate.toISOString().slice(0, 10)}`;
              const existingApproval = await tx.approvalRequest.findUnique({ where: { idempotencyKey: approvalKey } });
              if (!existingApproval) {
                await tx.approvalRequest.create({
                  data: {
                    propertyId,
                    type: "SKIPPER_CHECKOUT",
                    status: "PENDING",
                    amount: totalBalance,
                    currency: checkoutFolios[0]?.currency || "NGN",
                    requestedBy: isUuid(actorId) ? actorId : device.id,
                    reason: "Offline checkout with outstanding folio balance; City Ledger approval required.",
                    idempotencyKey: approvalKey,
                    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
                    details: {
                      stage: "ANY_APPROVED",
                      reservationId: aggregateId,
                      confirmationNumber: reservation.confirmationNumber,
                      folioIds: checkoutFolios.map((folio: any) => folio.id),
                      requestedBalance: totalBalance,
                      requestedCurrency: checkoutFolios[0]?.currency || "NGN",
                      source: "OFFLINE_FRONTDESK_CHECKOUT_RECONCILIATION",
                      deviceId: device.id,
                      localBalanceAtRequest: payload.localCheckoutBalance ?? null,
                      offlineFinancialValidation: payload.offlineFinancialValidation || "SERVER_AUTHORITATIVE",
                    },
                    snapshot: {
                      reservationId: aggregateId,
                      status: reservation.status,
                      folios: checkoutFolios,
                      amount: totalBalance,
                      currency: checkoutFolios[0]?.currency || "NGN",
                    },
                  },
                });
              }
            } else if (totalBalance < -0.01) {
              // Auto-route guest credit to City Ledger to avoid checkout sync deadlocks
              const propRes = await tx.$queryRaw<any[]>`SELECT id, "organizationId" FROM "Property" WHERE id = ${propertyId}::uuid FOR UPDATE`;
              const orgId = propRes[0].organizationId;
              
              let guestLedgerAccount = await tx.cityLedgerAccount.findFirst({
                where: { propertyId, type: 'REFUND_PAYABLE', name: 'Pending Guest Refunds', status: 'ACTIVE' }
              });
              
              if (!guestLedgerAccount) {
                guestLedgerAccount = await tx.cityLedgerAccount.create({
                  data: {
                    organizationId: orgId,
                    propertyId,
                    name: 'Pending Guest Refunds',
                    type: 'REFUND_PAYABLE',
                    currency: checkoutFolios[0]?.currency || 'NGN'
                  }
                });
              }

              for (const folio of checkoutFolios) {
                const amount = Number(folio.balance);
                if (amount >= -0.01) continue;
                
                const creditAmount = Math.abs(amount);
                const refKey = `CR_SYNC_AUTO_${aggregateId}_${folio.id}`;
                
                await tx.cityLedgerEntry.create({
                  data: {
                    accountId: guestLedgerAccount.id,
                    propertyId,
                    guestId: reservation.primaryGuestId,
                    reservationId: aggregateId,
                    folioId: folio.id,
                    amount: creditAmount,
                    currency: folio.currency || 'NGN',
                    type: 'REFUND_OWED',
                    status: 'OPEN',
                    reason: 'Auto-routed guest credit to Guest Ledger upon checkout',
                    reference: refKey,
                    createdBy: actorId,
                  }
                });

                await tx.cityLedgerAccount.update({
                  where: { id: guestLedgerAccount.id },
                  data: { balance: { increment: creditAmount } }
                });

                await tx.folioItem.create({
                  data: {
                    folioId: folio.id,
                    businessDate: postingBusinessDate,
                    type: "CHARGE",
                    source: "CITY_LEDGER",
                    description: "City Ledger credit at checkout",
                    quantity: 1,
                    unitAmount: creditAmount,
                    amount: creditAmount,
                    currency: folio.currency || "NGN",
                    baseAmount: creditAmount,
                    postedBy: actorId,
                    deviceId: device.id,
                    isLatePosting: true,
                    posTransactionId: refKey,
                  },
                });

                await tx.folio.update({
                  where: { id: folio.id },
                  data: {
                    totalCharges: { increment: creditAmount },
                    balance: { increment: creditAmount },
                  },
                });

                await CityLedgerAccountingService.processCityLedgerRouting(
                  tx,
                  propertyId,
                  orgId,
                  actorId,
                  -creditAmount,
                  folio.id,
                  refKey,
                  `cl_sync_auto_${aggregateId}_${folio.id}`,
                  postingBusinessDate
                );
              }
            }

            const today = new Date(new Date().setHours(0, 0, 0, 0));
            await tx.reservation.update({
              where: { id: aggregateId },
              data: { status: "CHECKED_OUT", checkOut: today },
            });
            await tx.reservationRoom.updateMany({
              where: { reservationId: aggregateId },
              data: { checkOut: today },
            });
            await recordReservationCheckoutAudit(tx, {
              organizationId: property.organizationId,
              propertyId,
              reservationId: aggregateId,
              operationId: idempotencyKey || id,
              operatorId: isUuid(operatorId) ? operatorId : null,
              operatorEmail: `offline-device:${device.id}`,
              operatorRole: 'OFFLINE_FRONT_DESK',
              deviceId: device.id,
              terminalId: device.id,
              businessDate: postingBusinessDate,
              occurredAt: occurredAt ? new Date(occurredAt) : new Date(),
              source: 'OFFLINE_FRONTDESK',
              previousStatus: reservation.status,
              previousCheckOut: reservation.checkOut,
              checkOut: today,
              metadata: { foliosClosed: checkoutFolios.length, roomCount: reservation.reservationRooms.length },
            });
            const reachBookings = await tx.referralBooking.findMany({
              where: { reservationId: aggregateId, status: "BOOKED" },
              select: { id: true },
            });
            if (reachBookings.length > 0) {
              const completedPayments = await tx.payment.aggregate({
                where: { reservationId: aggregateId, status: "COMPLETED" },
                _sum: { amount: true },
              });
              const collectedRevenue = Number(completedPayments._sum.amount || 0);
              for (const booking of reachBookings) {
                await fulfilReachBooking(tx, { referralBookingId: booking.id, collectedRevenue, actorId: actorId!, now: today });
              }
            }
            // Checkout never makes a room immediately sellable. Every physical
            // room assigned to this reservation is released from occupancy and
            // enters the housekeeping workflow. This is authoritative for
            // multi-room reservations as well as older payloads containing only
            // one roomId. Availability is restored only after housekeeping.
            const assignedRoomIds = Array.from(new Set([
              ...reservation.reservationRooms
                .map((room: any) => room.roomId)
                .filter((roomId: any): roomId is string => typeof roomId === "string" && roomId.length > 0),
              ...(typeof payload.roomId === "string" ? [payload.roomId] : []),
            ]));
            if (assignedRoomIds.length) {
              await tx.room.updateMany({
                where: { id: { in: assignedRoomIds }, propertyId },
                data: { status: "DIRTY", housekeepingStatus: "CLEANING" },
              });
            }
          } else if (aggregateType === "RESERVATION" && eventType === "ROOM_CREDIT") {
            const amount = Number(payload.amount);
            if (!Number.isFinite(amount) || amount <= 0)
              throw new Error("Credit amount must be positive");
            const folio = await tx.folio.findUnique({
              where: { id: aggregateId, propertyId },
            });
            if (!folio) throw new Error("Folio not found or unauthorized");
            const credit = await tx.folioCredit.create({
              data: {
                folioId: aggregateId,
                reservationId: folio.reservationId,
                propertyId,
                amount,
                remainingAmount: amount,
                currency: payload.currency || "NGN",
                method: "OTHER",
                status: "AVAILABLE",
                notes: payload.description || "Room downgrade credit",
                receivedBy: actorId,
                deviceId: device.id,
                operationId: payload.operationId || id,
                idempotencyKey,
                businessDate: postingBusinessDate,
              },
            });
            await tx.financialAuditLog.create({
              data: {
                operationId: payload.operationId || id,
                propertyId,
                reservationId: folio.reservationId,
                folioId: aggregateId,
                creditId: credit.id,
                operationType: "ROOM_DOWNGRADE_CREDIT",
                amount,
                currency: payload.currency || folio.currency || "NGN",
                operatorId: actorId,
                deviceId: device.id,
                businessDate: postingBusinessDate,
                reason: payload.description || "Room downgrade credit",
                balanceBefore: folio.balance,
                balanceAfter: folio.balance,
                approvalStatus: "NOT_REQUIRED",
                idempotencyKey: `audit:${idempotencyKey}`,
                metadata: { eventType, source: "DESKTOP" },
              },
            });
            if (Number(folio.balance) > 0) {
              const debitAmount = Math.min(Number(folio.balance), amount);
              await applyAvailableFolioCredit(tx, {
                folioId: aggregateId,
                propertyId,
                reservationId: folio.reservationId,
                amount: debitAmount,
                currency: payload.currency || folio.currency || "NGN",
                source: "SYSTEM_AUTO_APPLY",
                description: "Auto-applied credit to outstanding debit",
                appliedBy: actorId,
                deviceId: device.id,
                operationKey: `AUTO_APPLY_${idempotencyKey}`,
                businessDate: postingBusinessDate,
              });
            }
          } else if (
            eventType === "ROOM_CHARGE" ||
            eventType === "POST_CHARGE"
          ) {
            if (eventType === "ROOM_CHARGE") {
              // ROOM_CHARGE is the controlled nightly accommodation posting.
              // It may only arrive from an authorized Night Audit operator;
              // Front Desk, POS, and laundry use POST_CHARGE with their own
              // source and can never impersonate nightly room revenue.
              const poster = await tx.staff.findUnique({
                where: { id: actorId },
                select: { isActive: true, position: true },
              });
              const auditPositions = new Set([
                "NIGHT_AUDITOR",
                "HOTEL_MANAGER",
                "MANAGER",
                "ADMIN",
                "SUPER_ADMIN",
              ]);
              if (!poster?.isActive || !auditPositions.has(String(poster.position).toUpperCase())) {
                throw new Error("ROOM_CHARGE_REQUIRES_NIGHT_AUDIT_AUTHORITY");
              }
            }
            const existingCharge = await tx.folioItem.findFirst({
              where: { posTransactionId: idempotencyKey },
            });
            if (existingCharge) {
              const e = new Error("IDEMPOTENCY_DUPLICATE");
              throw e;
            }

            const amount = Number(payload.amount);
            const itemType = payload.itemType || payload.type || "CHARGE";
            const isDiscountLine = itemType === "DISCOUNT" && amount < 0;
            if (!Number.isFinite(amount) || (!isDiscountLine && amount <= 0))
              throw new Error("Charge amount must be positive unless it is a discount line");
            const folio = await tx.folio.findUnique({
              where: { id: aggregateId, propertyId },
            });
            if (!folio) throw new Error("Folio not found or unauthorized");

            const chargeReservationId = folio.type === "CITY_LEDGER" ? payload.reservationId : folio.reservationId;
            const chargeGuestId = folio.type === "CITY_LEDGER" ? payload.guestId : folio.guestId;

            if (folio.type === "CITY_LEDGER" && (!chargeReservationId || !chargeGuestId)) {
              throw new Error("Corporate room charge requires a valid reservationId and guestId");
            }

            const chargeSource = payload.source || "ROOM_CHARGE";
            const alreadyBilledByNightAudit = await hasExistingNightAuditRoomChargeForDayUse(tx, {
              folioId: aggregateId,
              reservationId: chargeReservationId,
              chargeSource,
              postingBusinessDate,
            });
            if (alreadyBilledByNightAudit) {
              console.log(
                `[sync/push] Skipped duplicate DAY_USE_ROOM_CHARGE ${idempotencyKey}; reservation ${chargeReservationId} already billed by Night Audit (${alreadyBilledByNightAudit.id})`
              );
            } else {
            if (folio.type === "CITY_LEDGER" && amount > 0) {
              const corporateReservation = await tx.reservation.findFirst({
                where: { id: chargeReservationId, propertyId },
                select: { corporateAccountId: true },
              });
              if (!corporateReservation?.corporateAccountId) {
                throw new Error("CORPORATE_RESERVATION_NOT_FOUND");
              }
              // The desktop is replaying a charge that was already incurred
              // offline. Never discard that accounting event because the
              // account is now over limit; record a durable warning instead.
              try {
                const exposure = await readCorporateCreditExposure(tx, {
                  corporateAccountId: corporateReservation.corporateAccountId,
                  propertyId,
                  additionalAmount: amount,
                  excludeReservationId: chargeReservationId,
                });
                if (
                  exposure.creditLimit > 0 &&
                  !exposure.exemptFromHighBalance &&
                  exposure.projectedExposure > exposure.creditLimit + 0.01
                ) {
                  await tx.auditLog.create({
                    data: {
                      organizationId: property.organizationId,
                      propertyId,
                      userId: null,
                      userEmail: `offline-device:${device.id}`,
                      userRole: 'OFFLINE_FRONT_DESK',
                      action: 'CORPORATE_CREDIT_LIMIT_WARNING',
                      resource: 'CorporateAccount',
                      resourceId: corporateReservation.corporateAccountId,
                      newValue: {
                        source: 'OFFLINE_FRONT_DESK_REPLAY',
                        reservationId: chargeReservationId,
                        folioId: aggregateId,
                        operationId: idempotencyKey,
                        chargeAmount: amount,
                        projectedExposure: exposure.projectedExposure,
                        creditLimit: exposure.creditLimit,
                        message: 'Incurred charge posted; manager follow-up required.',
                      },
                      requestId,
                    },
                  });
                }
              } catch (creditError) {
                await tx.auditLog.create({
                  data: {
                    organizationId: property.organizationId,
                    propertyId,
                    userId: null,
                    userEmail: `offline-device:${device.id}`,
                    userRole: 'OFFLINE_FRONT_DESK',
                    action: 'CORPORATE_CREDIT_REVIEW_WARNING',
                    resource: 'CorporateAccount',
                    resourceId: corporateReservation.corporateAccountId,
                    newValue: {
                      source: 'OFFLINE_FRONT_DESK_REPLAY',
                      reservationId: chargeReservationId,
                      folioId: aggregateId,
                      operationId: idempotencyKey,
                      chargeAmount: amount,
                      message: `Exposure could not be evaluated: ${creditError instanceof Error ? creditError.message : String(creditError)}. Incurred charge posted; manager review required.`,
                    },
                    requestId,
                  },
                });
              }
            }

            const isPosCharge = String(chargeSource).toUpperCase() === 'POS';
            await tx.folioItem.create({
              data: {
                folioId: aggregateId,
                businessDate: postingBusinessDate,
                type: itemType,
                source: chargeSource,
                revenueCategory: payload.revenueCategory || (isPosCharge ? 'FNB' : undefined),
                revenueClass: payload.revenueClass || (isPosCharge ? 'FOOD' : undefined),
                description: payload.description,
                quantity: 1,
                unitAmount: amount,
                amount: amount,
                currency: payload.currency || "NGN",
                baseAmount: amount,
                postedBy: actorId,
                deviceId: device.id,
                isLatePosting: true,
                posTransactionId: idempotencyKey,
                operationId: idempotencyKey,
                reservationId: chargeReservationId,
                guestId: chargeGuestId,
              },
            });

            await tx.folio.update({
              where: { id: aggregateId },
              data: {
                totalCharges: { increment: amount },
                balance: { increment: amount },
              },
            });

            const creditAmount = Number(payload.creditApplicationAmount || 0);
            if (creditAmount > 0) {
              if (!Number.isFinite(creditAmount) || creditAmount > amount)
                throw new Error("Invalid credit application amount");
              let remainingToApply = creditAmount;
              const credits = await tx.folioCredit.findMany({
                where: {
                  folioId: aggregateId,
                  propertyId,
                  status: { in: ["AVAILABLE", "PARTIALLY_APPLIED"] },
                  remainingAmount: { gt: 0 },
                },
                orderBy: { createdAt: "asc" },
              });
              for (const credit of credits) {
                if (remainingToApply <= 0) break;
                const applied = Math.min(
                  remainingToApply,
                  Number(credit.remainingAmount),
                );
                const updated = await tx.folioCredit.updateMany({
                  where: { id: credit.id, remainingAmount: { gte: applied } },
                  data: {
                    remainingAmount: { decrement: applied },
                    status:
                      applied >= Number(credit.remainingAmount)
                        ? "EXHAUSTED"
                        : "PARTIALLY_APPLIED",
                  },
                });
                if (updated.count !== 1) continue;
                const application = await tx.folioCreditApplication.create({
                  data: {
                    creditId: credit.id,
                    folioId: aggregateId,
                    amount: applied,
                    currency: payload.currency || "NGN",
                    source: payload.source || "OTHER",
                    description: payload.description || "Applied guest credit",
                    idempotencyKey: `${payload.creditApplicationKey || `CREDIT_APPLICATION:${idempotencyKey}`}:${credit.id}`,
                    appliedBy: actorId,
                    deviceId: device.id,
                    businessDate: postingBusinessDate,
                  },
                });
                await tx.folio.update({
                  where: { id: aggregateId },
                  data: { balance: { decrement: applied } },
                });
                await tx.financialAuditLog.create({
                  data: {
                    operationId:
                      payload.creditApplicationKey ||
                      `CREDIT_APPLICATION:${idempotencyKey}`,
                    propertyId,
                    reservationId: folio.reservationId,
                    folioId: aggregateId,
                    creditId: credit.id,
                    creditApplicationId: application.id,
                    transactionId: idempotencyKey,
                    operationType: "CREDIT_APPLICATION",
                    amount: applied,
                    currency: payload.currency || folio.currency || "NGN",
                    operatorId: actorId,
                    deviceId: device.id,
                    businessDate: postingBusinessDate,
                    reason: payload.description || "Applied guest credit",
                    balanceBefore: credit.remainingAmount,
                    balanceAfter: Number(credit.remainingAmount) - applied,
                    approvalStatus: "NOT_REQUIRED",
                    idempotencyKey: `audit:${payload.creditApplicationKey || `CREDIT_APPLICATION:${idempotencyKey}`}:${credit.id}`,
                    metadata: { eventType, source: "DESKTOP" },
                  },
                });
                remainingToApply -= applied;
              }
            }

            // A payment may have been received before the charge reached the
            // server. Reconcile the cached balance after the complete event so
            // stale CloudBalance values cannot block offline checkout.
            await reconcileFolioBalanceFromCounters(tx, aggregateId);
            }
          } else if (aggregateType === "FOLIO" && eventType === "DISCOUNT_REQUESTED") {
            const folio = await tx.folio.findUnique({ where: { id: aggregateId, propertyId } });
            if (folio) {
              await tx.approvalRequest.upsert({
                where: { idempotencyKey: `offline_discount:${idempotencyKey}` },
                create: {
                  propertyId,
                  type: "DISCOUNT",
                  status: "PENDING",
                  executionStatus: "NOT_APPLIED",
                  requestedBy: actorId,
                  amount: Number(payload.discountAmount || 0),
                  currency: folio.currency || "NGN",
                  reason: payload.reason || "Offline folio discount request",
                  details: payload,
                  snapshot: { ...payload, targetType: "FOLIO_ITEM", folioId: aggregateId },
                  idempotencyKey: `offline_discount:${idempotencyKey}`,
                },
                update: {},
              });
            }
          } else if (aggregateType === "FOLIO" && eventType === "GUEST_CREDIT_TRANSFER") {
            const amount = Number(payload.amount);
            if (!Number.isFinite(amount) || amount <= 0) {
              throw new Error("Credit transfer amount must be positive");
            }
            if (!payload.guestId) {
              throw new Error("Guest ID is required for credit transfer");
            }

            const refKey = `CR_SYNC_${idempotencyKey}`;
            const existingEntry = await tx.cityLedgerEntry.findFirst({
              where: { reference: refKey }
            });

            if (!existingEntry) {
              // The desktop can be operating on stale/recovered local data. Never
              // trust its proposed credit amount: the server folio balance is the
              // financial source of truth. Lock the folio so two checkout syncs
              // cannot both route the same credit.
              const lockedFolios = await tx.$queryRaw<any[]>`
                SELECT id, "propertyId", "reservationId", "currency", "balance", "totalCharges", "totalPayments", "status"
                FROM "Folio"
                WHERE id = ${aggregateId}::uuid AND "propertyId" = ${propertyId}::uuid
                FOR UPDATE
              `;
              const lockedFolio = lockedFolios[0];
              if (!lockedFolio) throw new Error("Folio not found");

              // The first idempotency check happens before the folio lock for
              // the common path. Recheck after acquiring the lock so two
              // concurrent retries cannot both create REFUND_OWED entries.
              const existingEntryAfterLock = await tx.cityLedgerEntry.findFirst({
                where: { reference: refKey },
                select: { id: true },
              });
              if (existingEntryAfterLock) {
                throw new Error(
                  `GUEST_CREDIT_TRANSFER_IGNORED: transfer already recorded for ${refKey}`
                );
              }

              const folio = await tx.folio.findUnique({
                where: { id: aggregateId, propertyId },
                include: { reservation: true }
              });
              if (!folio) throw new Error("Folio not found");

              const lockedCharges = Number(lockedFolio.totalCharges);
              const lockedPayments = Number(lockedFolio.totalPayments);
              const authoritativeBalance = Number.isFinite(lockedCharges) && Number.isFinite(lockedPayments)
                ? lockedCharges - lockedPayments
                : Number(lockedFolio.balance || 0);
              const availableCredit = Math.max(0, -authoritativeBalance);
              if (availableCredit <= 0.01) {
                throw new Error(
                  `GUEST_CREDIT_TRANSFER_IGNORED: folio has no credit (authoritative balance ${authoritativeBalance})`
                );
              }
              if (
                folio.reservation?.primaryGuestId &&
                folio.reservation.primaryGuestId !== payload.guestId
              ) {
                throw new Error("GUEST_CREDIT_TRANSFER_REJECTED: guest does not match reservation");
              }
              if (payload.currency && payload.currency !== folio.currency) {
                throw new Error("GUEST_CREDIT_TRANSFER_REJECTED: currency does not match folio");
              }

              // A checkout can be retried after the desktop has already
              // calculated its transfer from an older local folio snapshot.
              // Once the matching reservation is CHECKED_OUT, the cloud folio
              // is authoritative: reconcile the transfer to the credit that
              // actually remains instead of turning a harmless stale amount
              // into a permanent desktop conflict. Transfers that are not
              // demonstrably linked to a completed checkout must still fail
              // closed when their amount differs.
              const isCompletedCheckoutTransfer =
                payload.reservationId === folio.reservationId &&
                folio.reservation?.status === "CHECKED_OUT";
              if (Math.abs(amount - availableCredit) > 0.01 && !isCompletedCheckoutTransfer) {
                throw new Error(
                  `GUEST_CREDIT_TRANSFER_REJECTED: requested ${amount} exceeds or differs from authoritative credit ${availableCredit}`
                );
              }
              const reconciledAmount = isCompletedCheckoutTransfer
                ? availableCredit
                : amount;

              // Lock property to ensure race-safe ledger provisioning
              const propRes = await tx.$queryRaw<any[]>`SELECT id, "organizationId" FROM "Property" WHERE id = ${propertyId}::uuid FOR UPDATE`;
              const orgId = propRes[0].organizationId;
              
              let guestLedgerAccount = await tx.cityLedgerAccount.findFirst({
                where: { propertyId, type: 'REFUND_PAYABLE', name: 'Pending Guest Refunds', status: 'ACTIVE' }
              });
              if (!guestLedgerAccount) {
                guestLedgerAccount = await tx.cityLedgerAccount.create({
                  data: {
                    organizationId: orgId,
                    propertyId,
                    name: 'Pending Guest Refunds',
                    type: 'REFUND_PAYABLE',
                    currency: folio.currency || 'NGN'
                  }
                });
              }

              // Create REFUND_OWED entry
              await tx.cityLedgerEntry.create({
                data: {
                  accountId: guestLedgerAccount.id,
                  propertyId,
                  guestId: payload.guestId || folio.reservation?.primaryGuestId,
                  reservationId: folio.reservationId,
                  folioId: aggregateId,
                  amount: reconciledAmount,
                  currency: folio.currency || "NGN",
                  type: 'REFUND_OWED',
                  status: 'OPEN',
                  reason: isCompletedCheckoutTransfer
                    ? `Auto-reconciled guest credit at offline checkout (requested ${amount}, authoritative ${reconciledAmount})`
                    : 'Auto-routed guest credit to Guest Ledger upon offline checkout',
                  reference: refKey,
                  createdBy: actorId,
                }
              });
              
              // Increment HOUSE account balance
              await tx.cityLedgerAccount.update({
                where: { id: guestLedgerAccount.id },
                data: { balance: { increment: reconciledAmount } }
              });

              // Create offsetting FolioItem
              await tx.folioItem.create({
                data: {
                  folioId: aggregateId,
                  businessDate: parseLocalDateString(payload.businessDate) || authoritativeBusinessDate,
                  type: "CHARGE",
                  source: "CITY_LEDGER",
                  description: "City Ledger credit at offline checkout",
                  quantity: 1,
                  unitAmount: reconciledAmount,
                  amount: reconciledAmount,
                  currency: folio.currency || "NGN",
                  baseAmount: reconciledAmount,
                  postedBy: actorId,
                  deviceId: device.id,
                  isLatePosting: true,
                  posTransactionId: idempotencyKey,
                },
              });

              await tx.folio.update({
                where: { id: aggregateId },
                data: {
                  totalCharges: { increment: reconciledAmount },
                  balance: { increment: reconciledAmount },
                },
              });

              // DOUBLE-ENTRY GL POSTING
              await CityLedgerAccountingService.processCityLedgerRouting(
                tx,
                propertyId,
                orgId,
                actorId,
                -reconciledAmount,
                aggregateId,
                refKey,
                `cl_sync_${idempotencyKey}`,
                authoritativeBusinessDate
              );
            }
          } else if (aggregateType === "CITY_LEDGER" && eventType === "GUEST_CREDIT_REFUND_REQUESTED") {
            const amount = Number(payload.amount);
            const creditEntryId = payload.cityLedgerEntryId || aggregateId;
            const guestId = payload.guestId;
            const accountType = String(payload.accountType || "GUEST_CREDIT").toUpperCase();
            const isCorporateAdvance = accountType === "CORPORATE";
            const requestedMethod = String(payload.requestedMethod || "BANK_TRANSFER").toUpperCase();
            const reason = String(payload.reason || "Guest requested refund of available folio credit").trim();
            const bankAccountName = String(payload.bankAccountName || "").trim();
            const bankAccountNumber = String(payload.bankAccountNumber || "").replace(/\s+/g, "");
            const bankName = String(payload.bankName || "").trim();

            if (!Number.isFinite(amount) || amount <= 0 || !isUuid(creditEntryId) || (!isCorporateAdvance && !isUuid(guestId))) {
              throw new Error("Refund requires valid entry and amount");
            }
            if (!["CASH", "BANK_TRANSFER"].includes(requestedMethod)) {
              throw new Error("Standalone guest credits can only be refunded by cash or bank transfer");
            }
            if (!reason) throw new Error("Guest credit refund reason is required");
            if (requestedMethod === "BANK_TRANSFER" && (!bankAccountName || !/^\d{6,20}$/.test(bankAccountNumber) || !bankName)) {
              throw new Error("Bank name, account name, and a valid account number are required");
            }

            const existingRequest = await tx.refundRequest.findUnique({ where: { idempotencyKey } });
            if (existingRequest) return;

            const entryRows = await tx.$queryRawUnsafe<any[]>(
              'SELECT id, amount, currency, status, "propertyId", "guestId", "accountId", "reservationId", "folioId", type FROM "CityLedgerEntry" WHERE id = $1::uuid AND "propertyId" = $2::uuid FOR UPDATE',
              creditEntryId,
              propertyId,
            );
            const entry = entryRows[0];
            const validGuestCredit = entry?.type === "REFUND_OWED" && entry.status === "OPEN" && entry.guestId === guestId;
            const validCorporateAdvance = entry?.type === "PAYMENT" && entry.status === "OPEN" && !entry.guestId;
            if (!entry || (isCorporateAdvance ? !validCorporateAdvance : !validGuestCredit)) {
              throw new Error("GUEST_CREDIT_NOT_AVAILABLE");
            }
            const account = await tx.cityLedgerAccount.findUnique({ where: { id: entry.accountId }, select: { type: true } });
            if (!account || account.type !== (isCorporateAdvance ? "CORPORATE" : "REFUND_PAYABLE")) throw new Error("INVALID_CREDIT_ACCOUNT");

            const allocations = await tx.cityLedgerAllocation.aggregate({ where: { paymentId: creditEntryId }, _sum: { amount: true } });
            const pending = await tx.refundRequest.aggregate({
              where: { cityLedgerEntryId: creditEntryId, status: { in: ["PENDING_APPROVAL", "APPROVED", "PROCESSING"] } },
              _sum: { requestedAmount: true },
            });
            const available = Number(entry.amount) - Number(allocations._sum.amount || 0);
            if (Number(pending._sum.requestedAmount || 0) + amount > available + 0.01) throw new Error("CREDIT_LIMIT_EXCEEDED");

            const propertyRecord = await tx.property.findUnique({ where: { id: propertyId }, select: { organizationId: true } });
            if (!propertyRecord) throw new Error("PROPERTY_NOT_FOUND");
            const accountantRole = await tx.role.findFirst({ where: { organizationId: propertyRecord.organizationId, name: { in: ["ACCOUNTANT", "FINANCE_MANAGER"] } } });
            const accountant = accountantRole ? await tx.userRole.findFirst({
              where: { roleId: accountantRole.id, userId: { not: actorId }, OR: [{ propertyId }, { propertyId: null }] },
              select: { userId: true },
            }) : null;
            const request = await tx.refundRequest.create({
              data: {
                organizationId: propertyRecord.organizationId,
                propertyId,
                reservationId: entry.reservationId || null,
                folioId: entry.folioId || null,
                guestId: isCorporateAdvance ? null : guestId,
                cityLedgerEntryId: creditEntryId,
                requestedAmount: amount,
                currency: entry.currency,
                requestedMethod,
                bankAccountName: requestedMethod === "BANK_TRANSFER" ? bankAccountName : null,
                bankAccountNumberEncrypted: requestedMethod === "BANK_TRANSFER" ? encrypt(bankAccountNumber) : null,
                bankName: requestedMethod === "BANK_TRANSFER" ? bankName : null,
                category: isCorporateAdvance ? "CORPORATE_ADVANCE_BALANCE" : "FOLIO_CREDIT_BALANCE",
                reason,
                supportingNotes: `Offline ${isCorporateAdvance ? "corporate advance" : "guest credit"} entry: ${creditEntryId}`,
                requestedById: actorId,
                currentApproverId: accountant?.userId || null,
                approvalRoleId: accountantRole?.id || null,
                currentApprovalStep: 1,
                idempotencyKey,
                expiresAt: new Date(Date.now() + 7 * 86400000),
              },
            });
            await tx.approvalRequest.create({
              data: {
                propertyId,
                type: "REFUND",
                status: "PENDING",
                requestedBy: actorId,
                amount,
                currency: entry.currency,
                reason,
                details: { refundRequestId: request.id, cityLedgerEntryId: creditEntryId, category: request.category, requestedAmount: amount, requestedMethod, approverId: accountant?.userId, approverRoleId: accountantRole?.id, stepOrder: 1, stage: "ACCOUNTANT_REVIEW", source: "OFFLINE_FRONTDESK" },
                expiresAt: request.expiresAt,
              },
            });
          } else if (aggregateType === "CITY_LEDGER" && eventType === "GUEST_CREDIT_APPLICATION") {
            const amount = Number(payload.amount);
            const guestId = payload.guestId;
            const creditEntryId = payload.creditEntryId || aggregateId;
            const folioId = payload.folioId;
            const allocationId = payload.allocationId;

            // Offline Front Desk requests are approval requests only. They do
            // not allocate credit or mutate a folio during sync. The approval
            // decision performs the financial transaction exactly once.
            if (payload.approvalRequestOnly === true) {
              const targetFolioId = String(payload.targetFolioId || '');
              const sourceGuestId = String(payload.sourceGuestId || payload.guestId || '');
              if (!Number.isFinite(amount) || amount <= 0 || !isUuid(creditEntryId) || !isUuid(targetFolioId) || !isUuid(sourceGuestId)) throw new Error('Invalid offline guest-credit approval request');
              const target = await tx.folio.findUnique({ where: { id: targetFolioId, propertyId }, include: { reservation: { select: { id: true, primaryGuestId: true } } } });
              const entry = await tx.cityLedgerEntry.findUnique({ where: { id: creditEntryId }, include: { allocations: { select: { amount: true } } } });
              if (!target?.reservation || target.status !== 'OPEN') throw new Error('Folio not found or not open');
              if (!entry || entry.propertyId !== propertyId || entry.guestId !== sourceGuestId || entry.type !== 'REFUND_OWED' || entry.status !== 'OPEN') throw new Error('GUEST_CREDIT_NOT_AVAILABLE');
              const available = Number(entry.amount) - entry.allocations.reduce((sum: number, allocation: any) => sum + Number(allocation.amount), 0);
              if (amount > available + 0.01) throw new Error('INSUFFICIENT_CREDIT');
              const existingApproval = await tx.approvalRequest.findUnique({ where: { idempotencyKey } });
              if (!existingApproval) await tx.approvalRequest.create({ data: { propertyId, type: 'GUEST_CREDIT_APPLICATION', status: 'PENDING', executionStatus: 'NOT_APPLIED', requestedBy: staffOperatorId, requestedAt: new Date(), amount, currency: payload.currency || target.currency, reason: String(payload.reason || 'Offline guest-credit application').trim(), idempotencyKey, expiresAt: new Date(Date.now() + 7 * 86400000), details: { stage: 'ANY_APPROVED', creditEntryId, sourceGuestId, targetFolioId, targetReservationId: target.reservation.id, targetGuestId: target.reservation.primaryGuestId, requestedAmount: amount, availableCredit: available, source: 'OFFLINE_FRONTDESK', deviceId: device.id }, snapshot: { creditEntryId, targetFolioId, amount, currency: payload.currency || target.currency } } });
              return;
            }

            if (!Number.isFinite(amount) || amount <= 0) {
              throw new Error("Guest credit application amount must be positive");
            }
            if (!isUuid(guestId) || !isUuid(creditEntryId) || !isUuid(folioId)) {
              throw new Error("Guest credit application requires valid guest, credit, and folio IDs");
            }

            const folio = await tx.folio.findUnique({
              where: { id: folioId, propertyId },
              include: { reservation: { select: { id: true, primaryGuestId: true } } },
            });
            if (!folio || !folio.reservation) throw new Error("Folio not found or has no reservation");
            if (folio.status !== "OPEN") throw new Error("Cannot apply credit to a closed folio");
            if (folio.reservation.primaryGuestId !== guestId) {
              throw new Error("Guest credit does not belong to the folio guest");
            }
            if (payload.currency && payload.currency !== folio.currency) {
              throw new Error("Currency mismatch. Expected " + folio.currency);
            }

            const existingAllocation = isUuid(allocationId)
              ? await tx.cityLedgerAllocation.findUnique({ where: { id: allocationId }, select: { id: true, folioId: true, paymentId: true } })
              : null;
            if (existingAllocation) {
              if (existingAllocation.folioId !== folioId || existingAllocation.paymentId !== creditEntryId) {
                throw new Error("Credit allocation id is already linked to another transaction");
              }
              return;
            }
            const existingApplication = await tx.folioItem.findFirst({
              where: { folioId, operationId: idempotencyKey, type: "PAYMENT", source: "CITY_LEDGER" },
              select: { id: true },
            });
            if (existingApplication) return;

            const lockedEntries = await tx.$queryRawUnsafe<any[]>(
              'SELECT id, amount, currency, status, "accountId", "guestId" FROM "CityLedgerEntry" WHERE id = $1::uuid AND "propertyId" = $2::uuid AND "type" = $3 AND "status" = $4 FOR UPDATE',
              creditEntryId,
              propertyId,
              "REFUND_OWED",
              "OPEN",
            );
            const entry = lockedEntries[0];
            if (!entry || entry.guestId !== guestId) {
              throw new Error("GUEST_CREDIT_NOT_AVAILABLE");
            }
            const requestedCurrency = String(payload.currency || folio.currency || "NGN").toUpperCase();
            const entryCurrency = String(entry.currency || "NGN").toUpperCase();
            const folioCurrency = String(folio.currency || "NGN").toUpperCase();
            if (requestedCurrency !== entryCurrency || requestedCurrency !== folioCurrency) {
              throw new Error(`Currency mismatch. Credit=${entryCurrency}, folio=${folioCurrency}`);
            }

            const allocationTotals = await tx.cityLedgerAllocation.aggregate({
              where: { paymentId: creditEntryId },
              _sum: { amount: true },
            });
            const available = Number(entry.amount) - Number(allocationTotals._sum.amount || 0);
            if (amount > available + 0.01) {
              throw new Error("INSUFFICIENT_CREDIT");
            }

            const allocationData: any = {
              paymentId: creditEntryId,
              folioId,
              amount,
              currency: folio.currency || entry.currency || "NGN",
              createdBy: staffOperatorId,
            };
            if (isUuid(allocationId)) allocationData.id = allocationId;

            const allocation = await tx.cityLedgerAllocation.create({ data: allocationData });
            const remaining = available - amount;

            await tx.cityLedgerAccount.update({
              where: { id: entry.accountId },
              data: { balance: { decrement: amount } },
            });
            if (remaining <= 0.01) {
              await tx.cityLedgerEntry.update({ where: { id: creditEntryId }, data: { status: "SETTLED" } });
            }

            const applicationDate = parseLocalDateString(payload.businessDate) || postingBusinessDate;
            await tx.folioItem.create({
              data: {
                folioId,
                businessDate: applicationDate,
                type: "PAYMENT",
                source: "CITY_LEDGER",
                description: payload.description || "Applied guest credit",
                quantity: 1,
                unitAmount: -amount,
                amount: -amount,
                currency: folio.currency || entry.currency || "NGN",
                baseAmount: -amount,
                postedBy: staffOperatorId,
                operationId: idempotencyKey,
                reservationId: folio.reservationId,
                guestId,
              },
            });
            await tx.folio.update({
              where: { id: folioId },
              data: {
                balance: { decrement: amount },
                totalPayments: { increment: amount },
                version: { increment: 1 },
              },
            });

            const propertyForJournal = await tx.property.findUnique({
              where: { id: propertyId },
              select: { organizationId: true },
            });
            await GeneralLedgerService.postJournal(
              {
                userId: staffOperatorId,
                propertyIds: [propertyId],
                organizationId: propertyForJournal?.organizationId || property.organizationId,
                role: "SYSTEM",
                permissions: [],
                outletIds: [],
              },
              {
                propertyId,
                entryDate: applicationDate,
                reference: "GUEST-CREDIT-APPLICATION-" + idempotencyKey,
                description: "Apply guest credit to folio (offline sync)",
                sourceModule: "AR",
                lines: [
                  { accountId: await GLMappingService.getGuestRefundsPayableAccount(propertyId), debit: amount, credit: 0, description: "Release guest refund payable", sourceType: "GUEST_CREDIT_APPLICATION", sourceId: folioId },
                  { accountId: await GLMappingService.getGuestLedgerAccount(propertyId), debit: 0, credit: amount, description: "Apply guest credit to folio", sourceType: "GUEST_CREDIT_APPLICATION", sourceId: folioId },
                ],
              },
              tx,
            );

            await tx.financialAuditLog.create({
              data: {
                operationId: idempotencyKey,
                propertyId,
                reservationId: folio.reservationId,
                folioId,
                guestId,
                amount,
                currency: folio.currency || "NGN",
                operatorId: staffOperatorId,
                deviceId: device.id,
                businessDate: applicationDate,
                operationType: "GUEST_CREDIT_APPLICATION",
                reason: payload.description || "Applied guest credit (offline sync)",
                approvalStatus: "NOT_REQUIRED",
                idempotencyKey: "audit:" + idempotencyKey,
                metadata: { source: "OFFLINE_GUEST_CREDIT_APPLICATION", creditEntryId, allocationId: allocation.id },
              },
            });
          } else if (aggregateType === "FOLIO" && eventType === "FOLIO_DISCOUNT_APPLIED") {
            const existingDiscount = await tx.folioItem.findFirst({
              where: { posTransactionId: idempotencyKey },
            });
            if (!existingDiscount) {
              const amount = Number(payload.amount || Math.abs(payload.unitAmount || 0));
              if (!Number.isFinite(amount) || amount <= 0)
                throw new Error("Discount amount must be positive");

              const folio = await tx.folio.findUnique({
                where: { id: aggregateId, propertyId },
              });
              if (!folio) throw new Error("Folio not found or unauthorized");

              await tx.folioItem.create({
                data: {
                folioId: aggregateId,
                businessDate: postingBusinessDate,
                type: "DISCOUNT",
                source: payload.source || "MANUAL",
                description: payload.description || payload.reason || "Discount Applied Offline",
                quantity: 1,
                unitAmount: -amount,
                amount: -amount,
                currency: folio.currency || "NGN",
                baseAmount: -amount,
                postedBy: actorId,
                deviceId: device.id,
                isLatePosting: true,
                posTransactionId: idempotencyKey,
                },
              });

              await tx.folio.update({
                where: { id: aggregateId },
                data: {
                  totalCharges: { decrement: amount },
                  balance: { decrement: amount },
                },
              });

              // POST DISCOUNT ACCOUNTING
              try {
                const discountGlAccountId = await GLMappingService.getDiscountAllowanceAccount(propertyId);
                const arGlAccountId = await GLMappingService.getGuestLedgerAccount(propertyId);

                await GeneralLedgerService.postJournal({
                  userId: actorId || 'system',
                  propertyIds: [propertyId],
                  organizationId: property.organizationId || '',
                  role: 'SYSTEM',
                  permissions: [],
                  outletIds: []
                } as any, {
                  propertyId,
                  entryDate: postingBusinessDate,
                  reference: `FOL_DISC_${aggregateId}_${idempotencyKey}`,
                  description: `Folio Discount - ${payload.description || payload.reason || 'Offline Applied'}`,
                  sourceModule: 'AR',
                  lines: [
                    {
                      accountId: discountGlAccountId,
                      debit: amount,
                      credit: 0,
                      description: `Discount Allowance for Folio ${aggregateId}`,
                      sourceType: 'FOLIO_DISCOUNT',
                      sourceId: idempotencyKey,
                    },
                    {
                      accountId: arGlAccountId,
                      debit: 0,
                      credit: amount,
                      description: `Relieve Guest Ledger for Folio ${aggregateId}`,
                      sourceType: 'FOLIO_DISCOUNT',
                      sourceId: idempotencyKey,
                    }
                  ]
                }, tx);
              } catch (e: any) {
                if (e.message?.includes('Missing') || e.message?.includes('mapping required') || e.message?.includes('is missing')) {
                  throw new Error(`RETRYABLE_ACCOUNTING_CONFIG: Accounting Configuration Required: ${e.message}`);
                }
                throw e;
              }

              const approvalKey = `approval:${idempotencyKey}`;
              await tx.approvalRequest.upsert({
                where: { idempotencyKey: approvalKey },
                create: {
                propertyId,
                type: "DISCOUNT",
                status: isUuid(payload.approverId || payload.approvedByStaffId) ? "APPROVED" : "PENDING",
                executionStatus: "APPLIED",
                requestedBy: actorId,
                reviewedBy: isUuid(payload.approverId || payload.approvedByStaffId)
                  ? (payload.approverId || payload.approvedByStaffId)
                  : null,
                reviewedAt: isUuid(payload.approverId || payload.approvedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                beneficiaryType: payload.beneficiaryType || "GUEST",
                beneficiaryGuestId: payload.beneficiaryGuestId || folio.guestId || null,
                beneficiaryStaffId: isUuid(payload.beneficiaryStaffId) ? payload.beneficiaryStaffId : null,
                acknowledgedByStaffId: isUuid(payload.acknowledgedByStaffId) ? payload.acknowledgedByStaffId : null,
                acknowledgedAt: isUuid(payload.acknowledgedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                amount: amount,
                currency: folio.currency || "NGN",
                reason: payload.description || payload.reason || "Offline Folio Discount",
                idempotencyKey: approvalKey,
                details: payload,
                },
                update: {},
              });
            }

          } else if (
            eventType === "ADVANCE_DEPOSIT_REQUEST" ||
            eventType === "CREDIT_ADJUSTMENT_REQUEST"
          ) {
            const amount = Number(payload.amount);
            if (!Number.isFinite(amount) || amount <= 0)
              throw new Error("Deposit amount must be positive");
            const folio = await tx.folio.findUnique({
              where: { id: aggregateId, propertyId },
            });
            if (!folio) throw new Error("Folio not found or unauthorized");
            const approvalKey = `approval:${idempotencyKey}`;
            const existingApproval = await tx.approvalRequest.findUnique({
              where: { idempotencyKey: approvalKey },
            });
            const approval =
              existingApproval ||
              (await tx.approvalRequest.create({
                data: {
                  propertyId,
                  type:
                    eventType === "CREDIT_ADJUSTMENT_REQUEST"
                      ? "CREDIT_ADJUSTMENT"
                      : "ADVANCE_DEPOSIT",
                  status: "PENDING",
                  requestedBy: actorId,
                  amount,
                  currency: payload.currency || folio.currency || "NGN",
                  reason:
                    payload.description ||
                    payload.notes ||
                    "Financial operation requires approval",
                  idempotencyKey: approvalKey,
                  details: {
                    folioId: aggregateId,
                    reservationId: folio.reservationId,
                    amount,
                    method: payload.method || "OTHER",
                    operationType:
                      eventType === "CREDIT_ADJUSTMENT_REQUEST"
                        ? "CREDIT_ADJUSTMENT"
                        : "ADVANCE_DEPOSIT",
                    reference: payload.reference || null,
                    notes: payload.notes || null,
                    operatorId: actorId,
                    deviceId: device.id,
                    sourceEventId: id,
                    sourceEventKey: idempotencyKey,
                  },
                },
              }));
            await tx.financialAuditLog.create({
              data: {
                operationId: idempotencyKey,
                approvalId: approval.id,
                propertyId,
                reservationId: folio.reservationId,
                folioId: aggregateId,
                operationType:
                  eventType === "CREDIT_ADJUSTMENT_REQUEST"
                    ? "CREDIT_ADJUSTMENT"
                    : "ADVANCE_DEPOSIT",
                amount,
                currency: payload.currency || folio.currency || "NGN",
                operatorId: actorId,
                deviceId: device.id,
                businessDate: postingBusinessDate,
                reason:
                  payload.description ||
                  payload.notes ||
                  "Financial operation requires approval",
                balanceBefore: folio.balance,
                balanceAfter: folio.balance,
                approvalStatus: "PENDING_APPROVAL",
                idempotencyKey: `audit:${idempotencyKey}`,
                metadata: { eventType, source: "DESKTOP" },
              },
            });
            resultStatus = "PENDING_APPROVAL";
          } else if (aggregateType === "FOLIO" && eventType === "ADVANCE_DEPOSIT") {
            const amount = Number(payload.amount);
            if (!Number.isFinite(amount) || amount <= 0)
              throw new Error("Deposit amount must be positive");

            let folio = await tx.folio.findUnique({
              where: { id: aggregateId, propertyId },
            });
            if (!folio && payload.reservationId) {
              folio = await tx.folio.findFirst({
                where: { reservationId: payload.reservationId, propertyId, status: "OPEN" },
              });
            }
            if (!folio) throw new Error("Folio not found or unauthorized");
            if (folio.status !== "OPEN")
              throw new Error("Cannot add a deposit to a closed folio");

            const targetFolioId = folio.id;

            const existingPayment = await tx.payment.findUnique({
              where: { idempotencyKey: `dep_pay_${idempotencyKey}` },
            });

            if (!existingPayment) {
              let methodStr = String(payload.method || "CASH").toUpperCase();
              const validMethods = [
                "CASH",
                "BANK_TRANSFER",
                "POS",
                "CARD",
                "CARD_OFFLINE",
                "PAYMENT_GATEWAY",
                "MOBILE_PAYMENT",
                "CHEQUE",
                "ROOM_CHARGE",
                "OTHER",
              ];
              if (!validMethods.includes(methodStr)) methodStr = "OTHER";

              await tx.folioCredit.create({
                data: {
                  folioId: targetFolioId,
                  reservationId: folio.reservationId,
                  propertyId,
                  amount,
                  remainingAmount: amount,
                  currency: payload.currency || folio.currency || "NGN",
                  method: methodStr as any,
                  status: "AVAILABLE",
                  reference: payload.reference || null,
                  notes: payload.notes || null,
                  receivedBy: actorId,
                  deviceId: device.id,
                  operationId: payload.operationId || id,
                  idempotencyKey,
                  businessDate: postingBusinessDate,
                },
              });

              await tx.payment.create({
                data: {
                  folioId: targetFolioId,
                  propertyId,
                  reservationId: folio.reservationId,
                  method: methodStr as any,
                  amount: amount,
                  currency: payload.currency || "NGN",
                  baseAmount: amount,
                  status: "COMPLETED",
                  businessDate: postingBusinessDate,
                  idempotencyKey: `dep_pay_${idempotencyKey}`,
                  receivedBy: actorId,
                  frontdeskSessionId: payload.frontdeskSessionId || null,
                  terminalId: payload.terminalId || device.id,
                  reference: payload.reference || null,
                  notes: payload.notes || null,
                },
              });

              if (payload.frontdeskSessionId && methodStr === "CASH") {
                const session = await tx.frontdeskSession.findUnique({
                  where: { id: payload.frontdeskSessionId },
                });
                if (session && session.status === "OPEN") {
                  await tx.cashAccount.update({
                    where: { id: session.cashAccountId },
                    data: { balance: { increment: amount } },
                  });
                  await tx.posCashMovement.create({
                    data: {
                      propertyId,
                      deviceId: device.id,
                      frontdeskSessionId: session.id,
                      userId: actorId,
                      amount,
                      currency: payload.currency || "NGN",
                      type: "PAYMENT",
                      sourceAccountId: session.cashAccountId,
                      destinationAccountId: session.cashAccountId,
                      reasonCode: "ADVANCE_DEPOSIT",
                      receiptReference: payload.reference || null,
                      operationId: `FD-DEPOSIT-${idempotencyKey}`,
                      businessDate: session.businessDate,
                    },
                  });
                }
              }

              // Increment totalPayments so the Payments counter in the folio
              // summary reflects the true money received via advance deposit.
              await tx.folio.update({
                where: { id: targetFolioId },
                data: { totalPayments: { increment: amount } },
              });

              if (Number(folio.balance) > 0) {
                const debitAmount = Math.min(Number(folio.balance), amount);
                await applyAvailableFolioCredit(tx, {
                  folioId: targetFolioId,
                  propertyId,
                  reservationId: folio.reservationId,
                  amount: debitAmount,
                  currency: payload.currency || folio.currency || "NGN",
                  source: "SYSTEM_AUTO_APPLY",
                  description: "Auto-applied credit to outstanding debit",
                  appliedBy: actorId,
                  deviceId: device.id,
                  operationKey: `AUTO_APPLY_${idempotencyKey}`,
                  businessDate: postingBusinessDate,
                });
              }
            } else {
              console.log(
                `[sync/push] ADVANCE_DEPOSIT already applied for idempotencyKey: ${idempotencyKey}`
              );
            }

            // An advance is a payment whether it is immediately applied to
            // an outstanding charge or remains available as guest credit.
            // The payment/counter writes above are authoritative; repair the
            // cached balance from them so an overpayment becomes a negative
            // credit balance and checkout/folio views do not use stale state.
            const latestFolio = await tx.folio.findUnique({
              where: { id: targetFolioId },
              select: { totalCharges: true, totalPayments: true, balance: true },
            });
            if (latestFolio) {
              const reconciledBalance = Number(latestFolio.totalCharges) - Number(latestFolio.totalPayments);
              if (Math.abs(Number(latestFolio.balance) - reconciledBalance) > 0.01) {
                await tx.folio.update({
                  where: { id: targetFolioId },
                  data: { balance: reconciledBalance, version: { increment: 1 } },
                });
              }
            }
          } else if (aggregateType === "FOLIO" && eventType === "PAYMENT_CORRECTION_REQUESTED") {
            const correctedMethodInput = String(payload.correctedMethod || "").toUpperCase();
            const validMethods = ["CASH", "POS", "BANK_TRANSFER", "CARD"];
            if (correctedMethodInput && !validMethods.includes(correctedMethodInput)) throw new Error("Invalid corrected payment method");
            if (!payload.reason || String(payload.reason).trim().length < 10) throw new Error("A correction reason of at least 10 characters is required");

            const originalPayment = await tx.payment.findFirst({
              where: {
                propertyId,
                OR: [
                  ...(payload.paymentId ? [{ id: String(payload.paymentId) }] : []),
                  ...(payload.paymentIdempotencyKey ? [{ idempotencyKey: String(payload.paymentIdempotencyKey) }] : []),
                ],
              },
                include: { folio: { include: { credits: true } }, property: true },
              });
            if (!originalPayment || originalPayment.folioId !== aggregateId) throw new Error("Payment not found or unauthorized");
            if (originalPayment.status !== "COMPLETED") throw new Error("Only completed payments can be corrected");
            const advanceDeposit = originalPayment.folio.credits.find((credit: any) =>
              credit.idempotencyKey && originalPayment.idempotencyKey === `dep_pay_${credit.idempotencyKey}`
            );
            if (!advanceDeposit) throw new Error("Only an unused advance deposit can be corrected");
            if (advanceDeposit.status !== "AVAILABLE" || Number(advanceDeposit.remainingAmount) < Number(advanceDeposit.amount) - 0.01) {
              throw new Error("This advance deposit has already been used and can no longer be corrected");
            }
            const businessDateKey = (value: Date | string | null) => value ? new Date(value).toISOString().slice(0, 10) : null;
            const propertyBusinessDateKey = businessDateKey(originalPayment.property.businessDate);
            if (!propertyBusinessDateKey
              || businessDateKey(originalPayment.businessDate) !== propertyBusinessDateKey
              || businessDateKey(advanceDeposit.businessDate) !== propertyBusinessDateKey) {
              throw new Error("Advance deposit corrections are available only on the current business date");
            }
            const correctedMethod = correctedMethodInput || String(originalPayment.method).toUpperCase();
            const correctedAmount = Number(payload.correctedAmount ?? originalPayment.amount);
            if (!Number.isFinite(correctedAmount) || correctedAmount <= 0) throw new Error("Invalid corrected payment amount");
            if (String(originalPayment.method).toUpperCase() === correctedMethod && Math.abs(Number(originalPayment.amount) - correctedAmount) < 0.005) throw new Error("The payment method and amount are unchanged");
            if (originalPayment.folio.status === "CLOSED") throw new Error("This folio is closed");

            const existingCorrection = await tx.paymentCorrection.findUnique({ where: { idempotencyKey } });
            if (!existingCorrection) {
              await tx.paymentCorrection.create({
                data: {
                  propertyId,
                  originalPaymentId: originalPayment.id,
                  originalMethod: String(originalPayment.method),
                  correctedMethod,
                  amount: originalPayment.amount,
                  correctedAmount,
                  currency: originalPayment.currency,
                  reason: String(payload.reason).trim(),
                  supportingReference: payload.supportingReference || null,
                  requestedById: actorId,
                  idempotencyKey,
                },
              });
              await tx.auditLog.create({
                data: {
                  organizationId: property.organizationId,
                  propertyId,
                  userId: actorId,
                  userEmail: null,
                  userRole: "FRONT_DESK",
                  action: "PAYMENT_CORRECTION_REQUESTED",
                  resource: "Payment",
                  resourceId: originalPayment.id,
                  newValue: { correctionIdempotencyKey: idempotencyKey, from: originalPayment.method, to: correctedMethod, originalAmount: originalPayment.amount, correctedAmount, reason: String(payload.reason).trim(), source: "DESKTOP" },
                  requestId,
                },
              });
            }
          } else if (aggregateType === "FOLIO" && eventType === "POST_PAYMENT") {
            // Folio-level payment — idempotent via posTransactionId uniqueness
            const amount = Number(payload.amount);
            if (!amount || amount <= 0)
              throw new Error("Payment amount must be positive");

            const folio = await tx.folio.findUnique({
              where: { id: aggregateId, propertyId },
            });
            if (!folio) throw new Error("Folio not found or unauthorized");
            const eventInvoiceId = payload.eventInvoiceId || null;
            const eventInvoice = eventInvoiceId
              ? await tx.eventInvoice.findFirst({ where: { id: eventInvoiceId, folioId: aggregateId, event: { propertyId } } })
              : null;
            if (eventInvoiceId && !eventInvoice) throw new Error("Event invoice not found or not linked to this folio");
            if (eventInvoice && ["DRAFT", "VOID"].includes(eventInvoice.status)) throw new Error("Only an issued event invoice can receive payment");

            // Idempotency: if a FolioItem already exists with this event's idempotencyKey, skip
            const existing = await tx.folioItem.findFirst({
              where: { posTransactionId: idempotencyKey },
            });
            if (!existing) {
              if (amount > Number(folio.balance) + 0.01)
                throw new Error("Payment amount exceeds outstanding balance");
              if (eventInvoice && amount > Number(eventInvoice.totalAmount) - Number(eventInvoice.paidAmount) + 0.01)
                throw new Error("Payment amount exceeds event invoice balance");
              await tx.folioItem.create({
                data: {
                  folioId: aggregateId,
                  businessDate: postingBusinessDate,
                  type: "PAYMENT",
                  source: "MANUAL",
                  description:
                    payload.description ||
                    `${payload.method || "PAYMENT"} payment`,
                  quantity: 1,
                  unitAmount: -amount,
                  amount: -amount,
                  currency: payload.currency || "NGN",
                  baseAmount: amount,
                  postedBy: actorId,
                  deviceId: device.id,
                  isLatePosting: true,
                  posTransactionId: idempotencyKey,
                },
              });

              // Also create the corresponding Payment record so the web UI can display payment method and receipts
              let methodStr = (payload.method || "CASH").toUpperCase();
              const validMethods = [
                "CASH",
                "BANK_TRANSFER",
                "POS",
                "CARD",
                "CARD_OFFLINE",
                "PAYMENT_GATEWAY",
                "MOBILE_PAYMENT",
                "CHEQUE",
                "ROOM_CHARGE",
                "OTHER",
              ];
              if (!validMethods.includes(methodStr)) methodStr = "OTHER";

              const payment = await tx.payment.create({
                data: {
                  folioId: aggregateId,
                  propertyId,
                  reservationId: folio.reservationId,
                  eventInvoiceId: eventInvoice?.id,
                  method: methodStr as any,
                  amount: amount,
                  currency: payload.currency || "NGN",
                  baseAmount: amount,
                  status: "COMPLETED",
                  businessDate: postingBusinessDate,
                  idempotencyKey: `pay_${idempotencyKey}`,
                  receivedBy: actorId,
                  frontdeskSessionId: payload.frontdeskSessionId || null,
                  terminalId: payload.terminalId || device.id,
                  reference: payload.reference || null,
                  authorizationCode: payload.authorizationCode || null,
                  notes: payload.notes || null,
                },
              });

              if (payload.frontdeskSessionId && methodStr === "CASH") {
                const session = await tx.frontdeskSession.findUnique({
                  where: { id: payload.frontdeskSessionId },
                });
                if (!session || session.status !== "OPEN")
                  throw new Error("Front desk session is not open");
                await tx.cashAccount.update({
                  where: { id: session.cashAccountId },
                  data: { balance: { increment: amount } },
                });
                await tx.posCashMovement.create({
                  data: {
                    propertyId,
                    deviceId: device.id,
                    frontdeskSessionId: session.id,
                    userId: actorId,
                    amount,
                    currency: payload.currency || "NGN",
                    type: "PAYMENT",
                    sourceAccountId: session.cashAccountId,
                    destinationAccountId: session.cashAccountId,
                    reasonCode: "FOLIO_PAYMENT",
                    receiptReference: payload.reference || null,
                    operationId: `FD-PAYMENT-${idempotencyKey}`,
                    businessDate: session.businessDate,
                  },
                });
              }

              await tx.folio.update({
                where: { id: aggregateId },
                data: {
                  totalPayments: { increment: amount },
                  balance: { decrement: amount },
                },
              });

              if (eventInvoice) {
                const paidAmount = Number(eventInvoice.paidAmount) + amount;
                await tx.eventInvoice.update({
                  where: { id: eventInvoice.id },
                  data: { paidAmount, status: paidAmount + 0.01 >= Number(eventInvoice.totalAmount) ? "PAID" : "PARTIAL" },
                });
              }

              // Safely construct double-entry GL inside the exact same sync transaction boundary
              // The service is shared with the online /api/v1/payments route.
              const organizationId = typeof property !== 'undefined' ? property.organizationId : null;
              await FolioPaymentAccountingService.processPaymentAccounting(
                tx,
                payment,
                propertyId,
                organizationId,
                actorId
              );
            }
          } else if (aggregateType === "CITY_LEDGER" && eventType === "CITY_LEDGER_PAYMENT") {
            const amount = Number(payload.amount);
            const accountId = payload.accountId;
            const invoiceId = payload.invoiceId || null;
            const accountType = String(payload.accountType || "").toUpperCase();
            const isCorporateAdvance = accountType === "CORPORATE" && payload.isCorporateAdvance === true;
            const frontdeskSessionId = payload.frontdeskSessionId;
            const method = String(payload.method || "BANK_TRANSFER").toUpperCase();
            const reference = String(payload.reference || "").trim();
            if (!Number.isFinite(amount) || amount <= 0 || !isUuid(accountId) || !isUuid(frontdeskSessionId) || !reference) throw new Error("City ledger payment requires account, shift, amount, and reference");
            if (!["CASH", "BANK_TRANSFER", "POS", "CARD", "CHEQUE", "OTHER"].includes(method)) throw new Error("Invalid city ledger payment method");
            const account = await tx.cityLedgerAccount.findUnique({ where: { id: accountId } });
            if (!account || account.propertyId !== propertyId || !["CORPORATE", "SKIPPER"].includes(account.type) || (accountType && account.type !== accountType)) throw new Error("CITY_LEDGER_ACCOUNT_NOT_AVAILABLE");
            const frontdeskSession = await tx.frontdeskSession.findUnique({ where: { id: frontdeskSessionId }, select: { propertyId: true, staffId: true, businessDate: true } });
            if (!frontdeskSession || frontdeskSession.propertyId !== propertyId) throw new Error("FRONTDESK_SHIFT_NOT_FOUND");
            if (account.type !== "CORPORATE" && !invoiceId) throw new Error("WALKOUT_INVOICE_REQUIRED");
            if (invoiceId && !isUuid(invoiceId)) throw new Error("INVALID_INVOICE");
            const invoice = invoiceId ? await tx.cityLedgerInvoice.findUnique({ where: { id: invoiceId } }) : null;
            if (invoiceId && (!invoice || invoice.accountId !== accountId || invoice.status === "PAID" || invoice.status === "VOID")) throw new Error("CITY_LEDGER_INVOICE_NOT_AVAILABLE");
            if (invoice && amount > Number(invoice.outstandingAmount) + 0.01) throw new Error("PAYMENT_EXCEEDS_INVOICE_BALANCE");
            const invoices = invoice
              ? [invoice]
              : await tx.cityLedgerInvoice.findMany({ where: { accountId, status: { in: ["OPEN", "PARTIALLY_PAID"] } }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] });
            if (!invoice && account.type !== "CORPORATE") throw new Error("WALKOUT_INVOICE_REQUIRED");
            // Idempotency belongs to the immutable offline operation key, not
            // the human-entered reference. Staff may legitimately use the
            // same reference (for example, "Transfer") for separate invoices
            // or collections; treating that text as a dedupe key silently
            // discards valid payments.
            const existingPayment = await tx.payment.findUnique({ where: { idempotencyKey } });
            if (existingPayment) return;
            let masterFolio = await tx.folio.findFirst({ where: { propertyId, type: "CITY_LEDGER", corporateAccountId: null, reservationId: null, status: "OPEN" } });
            if (!masterFolio) masterFolio = await tx.folio.create({ data: { propertyId, type: "CITY_LEDGER", status: "OPEN", currency: account.currency, folioNumber: `AR-${propertyId.slice(0, 8).toUpperCase()}-${Date.now().toString().slice(-6)}` } });
            const payment = await tx.payment.create({ data: { folioId: masterFolio.id, eventInvoiceId: invoice?.eventInvoiceId || undefined, propertyId, frontdeskSessionId, method: method as PaymentMethod, collectionSource: "RECEIVABLES", amount, currency: account.currency, baseAmount: amount, status: "COMPLETED", businessDate: frontdeskSession.businessDate, idempotencyKey, reference, receivedBy: frontdeskSession.staffId, notes: invoice ? `Front Desk city ledger settlement for ${invoice.invoiceNumber || invoiceId}` : "Front Desk corporate city ledger payment" } });
            await tx.folio.update({ where: { id: masterFolio.id }, data: { totalPayments: { increment: amount }, balance: { decrement: amount } } });
            let remaining = amount;
            let appliedAmount = 0;
            for (const openInvoice of invoices) {
              if (remaining <= 0.01) break;
              const applied = Math.min(remaining, Number(openInvoice.outstandingAmount));
              const invoiceRemaining = Number(openInvoice.outstandingAmount) - applied;
              await tx.cityLedgerInvoice.update({ where: { id: openInvoice.id }, data: { paidAmount: { increment: applied }, outstandingAmount: invoiceRemaining, status: invoiceRemaining <= 0.01 ? "PAID" : "PARTIALLY_PAID" } });
              if (openInvoice.eventInvoiceId) {
                const eventInvoice = await tx.eventInvoice.findUnique({ where: { id: openInvoice.eventInvoiceId }, select: { id: true, totalAmount: true, paidAmount: true } });
                if (eventInvoice) {
                  const paidAmount = Number(eventInvoice.paidAmount) + applied;
                  const nextStatus = paidAmount + 0.01 >= Number(eventInvoice.totalAmount) ? "PAID" : "PARTIAL";
                  await tx.eventInvoice.update({ where: { id: eventInvoice.id }, data: { paidAmount, status: nextStatus } });
                  if (nextStatus === "PAID") await tx.leaseBillingSchedule.updateMany({ where: { invoiceId: eventInvoice.id }, data: { status: "PAID" } });
                }
              }
              remaining -= applied;
              appliedAmount += applied;
            }
            // Corporate advances are created optimistically in the offline
            // desktop ledger. Reuse that UUID when materializing the cloud
            // entry so the next pull updates the placeholder instead of
            // importing a second PAYMENT row. Invoice settlements must keep
            // their own payment entry because their local row is the invoice.
            const offlineEntryId = isUuid(payload.entryId)
              ? payload.entryId
              : isUuid(aggregateId)
                ? aggregateId
                : undefined;
            const existingOfflineEntry = offlineEntryId
              ? await tx.cityLedgerEntry.findUnique({ where: { id: offlineEntryId }, select: { id: true } })
              : null;
            // The fallback also repairs advances queued by older desktop
            // builds, which did not include isCorporateAdvance in the event.
            const offlineAdvanceId = (isCorporateAdvance || (account.type === "CORPORATE" && !invoiceId)) && !existingOfflineEntry
              ? offlineEntryId
              : undefined;
            const paymentEntry = await tx.cityLedgerEntry.create({ data: { id: offlineAdvanceId, accountId, propertyId, amount, currency: account.currency, type: "PAYMENT", status: remaining <= 0.01 ? "SETTLED" : "OPEN", reference, reason: invoice ? `Settlement for invoice ${invoice.invoiceNumber || invoiceId}` : appliedAmount > 0.01 ? "Bulk corporate city ledger payment" : "Unapplied corporate advance", createdBy: actorId } });
            // Re-read the affected invoices so allocation rows mirror the exact FIFO applications.
            let allocationRemaining = amount;
            for (const openInvoice of invoices) {
              if (allocationRemaining <= 0.01) break;
              const applied = Math.min(allocationRemaining, Number(openInvoice.outstandingAmount));
              await tx.cityLedgerAllocation.create({ data: { paymentId: paymentEntry.id, invoiceId: openInvoice.id, amount: applied, currency: openInvoice.currency, createdBy: actorId } });
              if (Number(openInvoice.outstandingAmount) - applied <= 0.01) await tx.cityLedgerEntry.updateMany({ where: { invoiceId: openInvoice.id, type: "TRANSFER_IN", status: "OPEN" }, data: { status: "SETTLED" } });
              allocationRemaining -= applied;
            }
            if (appliedAmount > 0.01) await tx.cityLedgerAccount.update({ where: { id: accountId }, data: { balance: { decrement: appliedAmount } } });
            const propertyRecord = await tx.property.findUnique({ where: { id: propertyId }, select: { organizationId: true, businessDate: true, timezone: true } });
            const businessDate = propertyRecord?.businessDate || postingBusinessDate;
            const lines = [{ accountId: await GLMappingService.getAssetAccountForMethod(propertyId, method), debit: amount, credit: 0, description: `Receivable collection by ${method}`, sourceType: "CITY_LEDGER_PAYMENT", sourceId: payment.id }, ...(appliedAmount > 0.01 ? [{ accountId: await GLMappingService.getCityLedgerAccount(propertyId), debit: 0, credit: appliedAmount, description: "Reduce city ledger receivable", sourceType: "CITY_LEDGER_PAYMENT", sourceId: payment.id }] : [])];
            if (remaining > 0.01 && account.type === "CORPORATE") lines.push({ accountId: await GLMappingService.getCorporateAdvancesAccount(propertyId), debit: 0, credit: remaining, description: "Unapplied corporate advance", sourceType: "CITY_LEDGER_PAYMENT", sourceId: payment.id });
            await GeneralLedgerService.postJournal({ userId: actorId, propertyIds: [propertyId], organizationId: propertyRecord?.organizationId || property.organizationId, role: "SYSTEM", permissions: [], outletIds: [] }, { propertyId, entryDate: businessDate, reference: `CITY-LEDGER-PAYMENT-${idempotencyKey}`, description: invoice ? `Settle city ledger invoice ${invoice.invoiceNumber || invoiceId}` : "Corporate city ledger payment", sourceModule: "AR", lines }, tx);
          } else if (aggregateType === "FOLIO" && eventType === "CITY_LEDGER_SETTLEMENT") {
            const amount = Number(payload.amount ?? payload.Amount);
            const accountId = payload.accountId || payload.AccountId;
            if (!Number.isFinite(amount) || amount <= 0)
              throw new Error("Settlement amount must be positive");
            if (!accountId)
              throw new Error(
                "accountId is required for CITY_LEDGER_SETTLEMENT",
              );

            let folio = await tx.folio.findUnique({
              where: { id: aggregateId, propertyId },
            });
            if (!folio && payload.reservationId) {
              folio = await tx.folio.findFirst({
                where: { reservationId: payload.reservationId, propertyId },
              });
              if (!folio) {
                const res = await tx.reservation.findUnique({
                  where: { id: payload.reservationId },
                  select: { corporateAccountId: true },
                });
                if (res?.corporateAccountId) {
                  folio = await tx.folio.findFirst({
                    where: {
                      corporateAccountId: res.corporateAccountId,
                      propertyId,
                      type: "CITY_LEDGER",
                      status: "OPEN",
                    },
                  });
                }
              }
            }
            if (!folio && payload.accountId) {
              const clAcc = await tx.cityLedgerAccount.findUnique({
                where: { id: payload.accountId },
                include: { CorporateAccount: true },
              });
              if (clAcc?.CorporateAccount?.length) {
                const corpIds = clAcc.CorporateAccount.map((c) => c.id);
                folio = await tx.folio.findFirst({
                  where: {
                    corporateAccountId: { in: corpIds },
                    propertyId,
                    type: "CITY_LEDGER",
                    status: "OPEN",
                  },
                });
              }
            }
            if (!folio) {
              folio = await tx.folio.findFirst({
                where: {
                  propertyId,
                  type: "CITY_LEDGER",
                  corporateAccountId: null,
                  reservationId: null,
                  status: "OPEN",
                },
              });
            }
            if (!folio) throw new Error("Folio not found or unauthorized");

            const targetFolioId = folio.id;

            const invoiceNumber = String(
              payload.invoiceNumber ||
                `AR-${payload.confirmationNumber || aggregateId}-${String(aggregateId).slice(0, 8).toUpperCase()}`
            );
            const existing = await tx.cityLedgerEntry.findFirst({
              where: {
                OR: [
                  { folioId: targetFolioId, type: "TRANSFER_IN", reference: invoiceNumber },
                  ...(payload.reservationId
                    ? [{ reservationId: payload.reservationId, type: "TRANSFER_IN" as const, amount }]
                    : []),
                  ...(payload.confirmationNumber
                    ? [{ reference: { startsWith: `AR-${payload.confirmationNumber}` } }]
                    : []),
                ],
              },
            });
            if (!existing) {
              const issueDate = new Date();
              issueDate.setUTCHours(0, 0, 0, 0);
              const dueDate = new Date(issueDate);
              dueDate.setUTCDate(dueDate.getUTCDate() + 30);
              const invoice = await tx.cityLedgerInvoice.upsert({
                where: { propertyId_invoiceNumber: { propertyId, invoiceNumber } },
                create: {
                  propertyId,
                  accountId,
                  invoiceNumber,
                  issueDate,
                  dueDate,
                  description: String(payload.invoiceDescription || `Corporate folio transfer ${targetFolioId}`),
                  amount,
                  outstandingAmount: amount,
                  currency: payload.currency || "NGN",
                  createdBy: actorId,
                },
                update: {},
              });
              await tx.cityLedgerEntry.create({
                data: {
                  accountId,
                  propertyId,
                  reservationId: folio.reservationId || payload.reservationId,
                  folioId: targetFolioId,
                  amount,
                  currency: payload.currency || "NGN",
                  type: "TRANSFER_IN",
                  reference: invoiceNumber,
                  invoiceId: invoice.id,
                  reason:
                    "Auto-routed to City Ledger upon checkout (Offline sync)",
                  createdBy: actorId,
                },
              });
              await tx.cityLedgerAccount.update({
                where: { id: accountId },
                data: { balance: { increment: amount } },
              });
              // Offline checkout can create the invoice after an earlier
              // corporate payment was synced. Consume any unapplied payment
              // against this newly-created invoice before leaving it open.
              const corporateAccount = await tx.cityLedgerAccount.findUnique({
                where: { id: accountId },
                select: { type: true },
              });
              if (corporateAccount?.type === 'CORPORATE') {
                await CityLedgerAccountingService.applyAvailableCorporateAdvance(tx, {
                  propertyId,
                  organizationId: property.organizationId,
                  staffId: actorId,
                  accountId,
                  invoiceId: invoice.id,
                  amount,
                  currency: payload.currency || 'NGN',
                  businessDate: postingBusinessDate,
                });
              }
              await tx.folio.update({
                where: { id: targetFolioId },
                data: {
                  totalPayments: { increment: amount },
                  balance: { decrement: amount },
                },
              });

              await tx.folioItem.create({
                data: {
                  folioId: targetFolioId,
                  businessDate: postingBusinessDate,
                  type: "PAYMENT",
                  source: "CITY_LEDGER",
                  description: "City Ledger transfer at checkout",
                  quantity: 1,
                  unitAmount: -amount,
                  amount: -amount,
                  currency: payload.currency || "NGN",
                  baseAmount: -amount,
                  postedBy: actorId,
                  reservationId: payload.reservationId || folio.reservationId,
                  guestId: payload.guestId || folio.guestId,
                },
              });

              // Safely construct double-entry GL inside the exact same sync transaction boundary
              const propertyForGl = await tx.property.findUnique({
                where: { id: propertyId },
                select: { organizationId: true }
              });
              await CityLedgerAccountingService.processCityLedgerRouting(
                tx,
                propertyId,
                propertyForGl?.organizationId || null,
                actorId,
                amount,
                targetFolioId,
                invoiceNumber,
                `cl_sync_${targetFolioId}_${idempotencyKey}`,
                authoritativeBusinessDate
              );
            } else {
              console.log(
                `[sync/push] CITY_LEDGER_SETTLEMENT domain bypass: already settled for ${invoiceNumber}`
              );
            }
          } else if (aggregateType === "FOLIO" && eventType === "REFUND_REQUESTED") {
            const amount = Math.abs(Number(payload.amount ?? payload.Amount));
            const paymentId =
              payload.paymentId || payload.PaymentId || aggregateId;
            const payment = await tx.payment.findUnique({
              where: { id: paymentId },
              include: {
                folio: { include: { items: true } },
                reservation: true,
              },
            });
            if (!payment || payment.propertyId !== propertyId)
              throw new Error("Payment not found or unauthorized");
            if (!Number.isFinite(amount) || amount <= 0)
              throw new Error("Refund amount must be positive");
            const requestedMethod = String(
              payload.requestedMethod ||
                payload.refundMethod ||
                "ORIGINAL_PAYMENT",
            ).toUpperCase();
            if (
              !["CASH", "BANK_TRANSFER", "ORIGINAL_PAYMENT"].includes(
                requestedMethod,
              )
            )
              throw new Error("Invalid refund method");
            const category = String(
              payload.category || "MANUAL_ADJUSTMENT",
            ).toUpperCase();
            const reducedStayNights = Number(
              payload.reducedStayNights ?? payload.ReducedStayNights,
            );
            if (category === "REDUCED_STAY") {
              const roomChargeTotal = payment.folio.items
                .filter(
                  (item) =>
                    item.source === "ROOM_CHARGE" &&
                    item.type === "CHARGE" &&
                    !item.voidedAt,
                )
                .reduce((sum, item) => sum + Number(item.amount), 0);
              const estimate = getReducedStayEstimate({
                checkIn: payment.reservation?.checkIn,
                checkOut: payment.reservation?.checkOut,
                status: payment.reservation?.status,
                roomChargeTotal,
              });
              if (
                !Number.isInteger(reducedStayNights) ||
                reducedStayNights <= 0 ||
                reducedStayNights > estimate.availableNights ||
                Math.abs(
                  amount - reducedStayNights * estimate.nightlyRoomAmount,
                ) > 0.01
              )
                throw new Error("Invalid reduced-stay refund calculation");
            }
            const existingRequest = await tx.refundRequest.findUnique({
              where: { idempotencyKey },
            });
            if (!existingRequest) {
              const requesterId = isUuid(event.operatorId)
                ? event.operatorId
                : device.id;
              const bankAccountNumber = String(
                payload.bankAccountNumber || "",
              ).replace(/\s+/g, "");
              const request = await tx.refundRequest.create({
                data: {
                  organizationId: property.organizationId,
                  propertyId,
                  reservationId: payment.reservationId,
                  folioId: payment.folioId,
                  paymentId,
                  requestedAmount: amount,
                  currency: payload.currency || payment.currency,
                  requestedMethod,
                  bankAccountName:
                    requestedMethod === "BANK_TRANSFER"
                      ? payload.bankAccountName || null
                      : null,
                  bankAccountNumberEncrypted:
                    requestedMethod === "BANK_TRANSFER" && bankAccountNumber
                      ? encrypt(bankAccountNumber)
                      : null,
                  bankAccountLast4:
                    requestedMethod === "BANK_TRANSFER" && bankAccountNumber
                      ? bankAccountNumber.slice(-4)
                      : null,
                  bankName:
                    requestedMethod === "BANK_TRANSFER"
                      ? payload.bankName || null
                      : null,
                  bankCode:
                    requestedMethod === "BANK_TRANSFER"
                      ? payload.bankCode || null
                      : null,
                  category,
                  reason: payload.reason || "Offline refund request",
                  supportingNotes:
                    [
                      payload.supportingNotes || null,
                      category === "REDUCED_STAY"
                        ? `Reduced stay nights: ${reducedStayNights}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join("\n") || null,
                  requestedById: requesterId,
                  idempotencyKey,
                  expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                },
              });
              await tx.approvalRequest.create({
                data: {
                  propertyId,
                  type: "REFUND",
                  status: "PENDING",
                  requestedBy: requesterId,
                  amount,
                  currency: request.currency,
                  reason: request.reason,
                  expiresAt: request.expiresAt,
                  details: {
                    refundRequestId: request.id,
                    category: request.category,
                    requestedAmount: amount,
                    requestedMethod,
                    stepOrder: 1,
                  },
                },
              });
            }
          } else if (aggregateType === "RESERVATION" && eventType === "LATE_ARRIVAL") {
            const res = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: { folios: { include: { credits: { select: { remainingAmount: true, approvalStatus: true } } } } },
            });
            if (!res) throw new Error("Reservation not found or unauthorized");
            if (res.status !== "CONFIRMED")
              throw new Error(
                `Cannot record late arrival for a ${res.status} reservation`,
              );
            const hasAdvanceCredit = res.folios.some((folio) =>
              folio.credits.some((credit) =>
                Number(credit.remainingAmount) > 0.01 && ["NOT_REQUIRED", "APPROVED"].includes(credit.approvalStatus),
              ),
            );
            if (!hasAdvanceCredit) throw new Error("Record late arrival is available only for reservations with available approved advance credit.");
            await tx.reservation.update({
              where: { id: aggregateId },
              data: {
                lateArrivalExpected: true,
                lateArrivalNotes: payload.notes || null,
                lateArrivalAt: new Date(),
                lateArrivalBy: isUuid(event.operatorId)
                  ? event.operatorId
                  : null,
              },
            });
          } else if (aggregateType === "RESERVATION" && eventType === "NO_SHOW") {
            const res = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: {
                noShowPolicy: true,
                reservationRooms: {
                  where: { status: "ACTIVE" },
                  select: { roomId: true, checkIn: true, checkOut: true },
                },
                folios: {
                  include: {
                    items: true,
                    payments: { where: { status: "COMPLETED" } },
                    credits: { select: { remainingAmount: true, approvalStatus: true } },
                  },
                },
              },
            });
            if (!res) throw new Error("Reservation not found or unauthorized");
            if (res.status !== "CONFIRMED")
              throw new Error(
                `Cannot assess a ${res.status} reservation as no-show`,
              );
            const hasAdvanceCredit = res.folios.some((folio) =>
              folio.credits.some((credit) =>
                Number(credit.remainingAmount) > 0.01 && ["NOT_REQUIRED", "APPROVED"].includes(credit.approvalStatus),
              ),
            );
            if (!hasAdvanceCredit) throw new Error("No-show assessment is available only for reservations with available approved advance credit.");
            const overrideLateArrival = payload.overrideLateArrival === true;
            const overrideReason = String(payload.reason || "").trim();
            if (res.lateArrivalExpected && !overrideLateArrival)
              throw new Error("Late arrival is authorized for this reservation");
            if (res.lateArrivalExpected && overrideReason.length < 10)
              throw new Error("A reason of at least 10 characters is required to convert an authorized late arrival to no-show");
            const cutoff = new Date(res.checkIn);
            const [cutoffHour, cutoffMinute] = String(
              res.noShowPolicy?.cutoffTime || "02:00",
            )
              .split(":")
              .map(Number);
            cutoff.setUTCHours(
              24 + (Number.isFinite(cutoffHour) ? cutoffHour : 2),
              Number.isFinite(cutoffMinute) ? cutoffMinute : 0,
              0,
              0,
            );
            cutoff.setTime(
              cutoff.getTime() +
                (res.noShowPolicy?.gracePeriodMinutes || 0) * 60_000,
            );
            if (new Date() < cutoff)
              throw new Error(
                `No-show cutoff has not passed; eligible after ${cutoff.toISOString()}`,
              );
            const bookedValue =
              Number((res.ratePlanSnapshot as any)?.total || 0) ||
              res.folios
                .flatMap((folio) => folio.items)
                .filter(
                  (item) =>
                    item.type === "CHARGE" &&
                    item.source === "ROOM_CHARGE" &&
                    !item.voidedAt,
                )
                .reduce((sum, item) => sum + Number(item.amount), 0);
            const totalPaid = res.folios
              .flatMap((folio) => folio.payments)
              .reduce((sum, payment) => sum + Number(payment.amount), 0);
            const assessment = calculateNoShowAssessment({
              checkIn: res.checkIn,
              checkOut: res.checkOut,
              bookedValue,
              totalPaid,
              chargeType: res.noShowPolicy?.chargeType || "FIRST_NIGHT",
              chargeValue: Number(res.noShowPolicy?.chargeValue || 0),
              refundableUnusedNights:
                res.noShowPolicy?.refundableUnusedNights ?? true,
            });
            await tx.reservation.update({
              where: { id: aggregateId },
              data: {
                status: "NO_SHOW",
                lateArrivalExpected: false,
                noShowAt: new Date(),
                noShowBy: isUuid(event.operatorId) ? event.operatorId : null,
                noShowAssessedAt: new Date(),
                noShowChargeAmount: assessment.noShowCharge,
                noShowRefundableAmount: assessment.refundableAmount,
              },
            });
            await tx.reservationRoom.updateMany({
              where: { reservationId: aggregateId, status: "ACTIVE" },
              data: { status: "NO_SHOW" },
            });
            for (const reservationRoom of res.reservationRooms) {
              if (!reservationRoom.roomId) continue;
              const otherActive = await tx.reservationRoom.findFirst({
                where: {
                  roomId: reservationRoom.roomId,
                  reservationId: { not: aggregateId },
                  status: "ACTIVE",
                  checkIn: { lt: reservationRoom.checkOut },
                  checkOut: { gt: reservationRoom.checkIn },
                },
              });
              if (!otherActive) {
                await tx.room.update({
                  where: { id: reservationRoom.roomId },
                  data: { status: "AVAILABLE" },
                });
              }
            }
          } else if (aggregateType === "RESERVATION" && eventType === "REINSTATE") {
            const res = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: {
                noShowPolicy: true,
                reservationRooms: { where: { status: "NO_SHOW" } },
              },
            });
            if (!res) throw new Error("Reservation not found or unauthorized");
            if (res.status !== "NO_SHOW") throw new Error(`Cannot reinstate a ${res.status} reservation`);
            if (res.noShowPolicy?.allowReinstatement === false)
              throw new Error("Reinstatement is disabled by property policy");
            const activeRefund = await tx.refundRequest.findFirst({
              where: {
                reservationId: aggregateId,
                status: {
                  in: [
                    "PENDING_APPROVAL",
                    "APPROVED",
                    "PROCESSING",
                    "COMPLETED",
                  ],
                },
              },
            });
            if (activeRefund)
              throw new Error("Refund workflow prevents reinstatement");
            const requestedCheckIn = parseLocalDateString(payload.newCheckInDate) || parseLocalDateString(authoritativeBusinessDate) || parseLocalDateString(new Date())!;
            const businessDate = parseLocalDateString(authoritativeBusinessDate) || parseLocalDateString(new Date())!;
            if (requestedCheckIn < businessDate)
              throw new Error("The reinstatement arrival date cannot be before the current business date");
            const stayNights = Math.max(1, Math.ceil((res.checkOut.getTime() - res.checkIn.getTime()) / 86_400_000));
            const requestedCheckOut = new Date(requestedCheckIn.getTime() + stayNights * 86_400_000);
            const requestKey = `RESERVATION_REINSTATEMENT:${aggregateId}:${requestedCheckIn.toISOString().slice(0, 10)}`;
            await tx.approvalRequest.upsert({
              where: { idempotencyKey: requestKey },
              create: { propertyId, type: "RESERVATION_REINSTATEMENT", status: "PENDING", executionStatus: "NOT_APPLIED", requestedBy: isUuid(event.operatorId) ? event.operatorId : device.id, reason: String(payload.reason || "Offline reinstatement request").trim(), idempotencyKey: requestKey, details: { stage: "ANY_APPROVED", reservationId: aggregateId, confirmationNumber: res.confirmationNumber, oldCheckIn: res.checkIn.toISOString(), oldCheckOut: res.checkOut.toISOString(), newCheckIn: requestedCheckIn.toISOString().slice(0, 10), newCheckOut: requestedCheckOut.toISOString(), source: "OFFLINE_FRONTDESK", deviceId: device.id }, snapshot: { reservationId: aggregateId, status: res.status, checkIn: res.checkIn.toISOString(), checkOut: res.checkOut.toISOString() } },
              update: {},
            });
          } else if (aggregateType === "RESERVATION" && eventType === "CANCEL") {
            // Idempotent — if already cancelled, treat as success
            const res = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: {
                reservationRooms: {
                  where: { status: "ACTIVE" },
                  orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
                },
                folios: {
                  include: { payments: { include: { refunds: true } } },
                },
              },
            });
            if (!res) throw new Error("Reservation not found or unauthorized");
            if (res.status === "CHECKED_OUT")
              throw new Error("Cannot cancel a checked-out reservation");

            if (res.status !== "CANCELLED") {
              await tx.reservation.update({
                where: { id: aggregateId },
                data: {
                  status: "CANCELLED",
                  cancelledAt: new Date(),
                  cancelledBy: isUuid(event.operatorId) ? event.operatorId : null,
                  cancellationReason: payload.reason || "Offline reservation cancellation",
                },
              });

              // Mark active reservation rooms as cancelled
              await tx.reservationRoom.updateMany({
                where: { reservationId: aggregateId, status: "ACTIVE" },
                data: { status: "CANCELLED" },
              });

              // Free the room only if it still belongs to this reservation
              if (payload.roomId) {
                const roomStillBelongs = res.reservationRooms.some(
                  (rr: any) => rr.roomId === payload.roomId,
                );
                if (roomStillBelongs) {
                  // Only mark AVAILABLE if no other active reservation owns it
                  const otherActive = await tx.reservationRoom.findFirst({
                    where: {
                      roomId: payload.roomId,
                      status: "ACTIVE",
                      reservationId: { not: aggregateId },
                    },
                  });
                  if (!otherActive) {
                    await tx.room.update({
                      where: { id: payload.roomId },
                      data: { status: "AVAILABLE" },
                    });
                  }
                }
              }
            }
            await queueCancellationRefundsProfessional({
              tx,
              reservation: res,
              propertyId,
              organizationId: property.organizationId,
              requestedById: isUuid(event.operatorId) ? event.operatorId : device.id,
              reason: payload.reason || "Offline reservation cancellation",
            });
          } else if (aggregateType === "RESERVATION" && eventType === "REASSIGN_ROOM") {
            const { newRoomId, oldRoomId, newRoomNumber, reservationRoomId } = payload;
            if (!newRoomId)
              throw new Error("newRoomId is required for REASSIGN_ROOM");

            // Validate the reservation exists in this property
            const res = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: {
                reservationRooms: { where: { status: "ACTIVE" } },
                folios: { where: { type: "ROOM" }, include: { items: true } },
              },
            });
            if (!res) throw new Error("Reservation not found or unauthorized");
            if (res.status === "CHECKED_OUT" || res.status === "CANCELLED")
              throw new Error(
                `Cannot reassign room for a ${res.status} reservation`,
              );

            // Validate new room belongs to this property
            const newRoom = await tx.room.findFirst({
              where: { id: newRoomId, propertyId },
            });
            if (!newRoom) throw new Error("New room not found or unauthorized");

            // A room assignment is date-scoped. A future reservation may keep
            // the room reserved for its arrival window without making the room
            // unavailable for an earlier stay or room move.
            const assignmentToReplace = reservationRoomId
              ? res.reservationRooms.find((assignment: any) => assignment.id === reservationRoomId)
              : res.reservationRooms.find((assignment: any) => assignment.roomId === oldRoomId)
                || res.reservationRooms[0];
            const targetCheckIn = assignmentToReplace?.checkIn || res.checkIn;
            const targetCheckOut = assignmentToReplace?.checkOut || res.checkOut;

            const newRoomConflict = await tx.reservationRoom.findFirst({
              where: {
                roomId: newRoomId,
                status: "ACTIVE",
                reservationId: { not: aggregateId },
                checkIn: { lt: targetCheckOut },
                checkOut: { gt: targetCheckIn },
                reservation: {
                  status: { notIn: ["CHECKED_OUT", "CANCELLED", "NO_SHOW"] },
                },
              },
            });
            if (newRoomConflict)
              throw new Error(
                "New room is already assigned to another active reservation",
              );

            // LodgeCore reservations have exactly one active physical room.
            // Deactivate every stale active assignment before creating the one
            // replacement. Historical rows remain inactive for audit.
            // Room reassignment is operational state only. It must not create a
            // folio charge or credit here: Night Audit prices the active room
            // for each unposted business date, which prevents double posting
            // and preserves already-posted nights at their original rate.
            if (!assignmentToReplace)
              throw new Error("Active room assignment not found for reassignment");
            const previousRoomId = oldRoomId || assignmentToReplace.roomId;

            await tx.reservationRoom.updateMany({
              where: { reservationId: aggregateId, status: "ACTIVE" },
              data: { status: "INACTIVE" },
            });

            // Create new assignment
            const activeRoom = assignmentToReplace;
            const newRoomType = await tx.roomType.findUnique({
              where: { id: newRoom.roomTypeId },
              select: { baseRate: true },
            });
            const newRate = Number(newRoomType?.baseRate || activeRoom?.rateAmount || 0);
            await tx.reservationRoom.create({
              data: {
                reservationId: aggregateId,
                roomTypeId: newRoom.roomTypeId,
                roomId: newRoomId,
                checkIn: activeRoom?.checkIn || res.checkIn,
                checkOut: activeRoom?.checkOut || res.checkOut,
                adults: activeRoom?.adults || res.adults,
                children: activeRoom?.children || res.children,
                ratePlanId: activeRoom?.ratePlanId,
                rateAmount: newRate,
                currency: activeRoom?.currency || "NGN",
                discountType: activeRoom?.discountType,
                discountAmount: activeRoom?.discountAmount,
                discountPercent: activeRoom?.discountPercent,
                discountReason: activeRoom?.discountReason,
                discountApprovalId: activeRoom?.discountApprovalId,
                status: "ACTIVE",
              },
            });

            // Reach attribution is created only for online bookings, but the
            // booking may be reassigned by the offline front desk before
            // checkout. Keep the final room type authoritative for fulfilment.
            await tx.referralBooking.updateMany({
              where: { reservationId: aggregateId, status: "BOOKED" },
              data: { roomTypeId: newRoom.roomTypeId },
            });

            // Do not update the reservation snapshot or post a downgrade credit.
            // Both would alter financial history before the auditor has reviewed
            // the business date. The active ReservationRoom rate is the input
            // used by the next Night Audit run.

            // Release the old physical room. Checked-in guests require
            // housekeeping before the room becomes sellable; future arrivals
            // can release it directly back to inventory.
            const oldRoomIds = Array.from(new Set([
              ...res.reservationRooms
                .map((assignment: any) => assignment.roomId)
                .filter((roomId: any): roomId is string => typeof roomId === "string" && roomId.length > 0),
              ...(previousRoomId ? [previousRoomId] : []),
            ])).filter((roomId) => roomId !== newRoomId);
            if (oldRoomIds.length) {
              const stillOwned = await tx.reservationRoom.findMany({
                where: {
                  roomId: { in: oldRoomIds },
                  status: "ACTIVE",
                  reservation: {
                    status: { notIn: ["CHECKED_OUT", "CANCELLED", "NO_SHOW"] },
                  },
                },
                select: { roomId: true },
              });
              const stillOwnedIds = new Set(stillOwned.map((assignment: any) => assignment.roomId));
              const releasableRoomIds = oldRoomIds.filter((roomId) => !stillOwnedIds.has(roomId));
              if (releasableRoomIds.length) {
                await tx.room.updateMany({
                  where: { id: { in: releasableRoomIds }, propertyId },
                  data: {
                    status: res.status === "CHECKED_IN" ? "DIRTY" : "AVAILABLE",
                    housekeepingStatus: res.status === "CHECKED_IN" ? "CLEANING" : undefined,
                  },
                });
              }
            }
            // Occupy new room based on reservation status
            const propertyBusinessDateStr = (authoritativeBusinessDate || new Date()).toISOString().split('T')[0];
            const checkInStr = res.checkIn.toISOString().split('T')[0];
            const isToday = checkInStr === propertyBusinessDateStr;

            let newStatus = "AVAILABLE";
            if (res.status === "CHECKED_IN") {
              newStatus = "OCCUPIED";
            } else if (res.status === "CONFIRMED" && isToday) {
              newStatus = "RESERVED";
            }

            await tx.room.update({
              where: { id: newRoomId },
              data: { status: newStatus as any },
            });
          } else if (aggregateType === "RESERVATION" && eventType === "EXTEND_STAY") {
            const newCheckOut = parseLocalDateString(payload.newCheckOutDate);
            if (!newCheckOut || isNaN(newCheckOut.getTime()))
              throw new Error("Invalid newCheckOutDate");

            const res = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: { reservationRooms: { where: { status: "ACTIVE" } } },
            });
            if (!res) throw new Error("Reservation not found or unauthorized");
            if (res.status === "CHECKED_OUT") {
              // An offline terminal may have extended the stay before it
              // received a checkout performed elsewhere. Never reopen the
              // reservation automatically: checkout may already have closed
              // folios, released the room, or transferred a balance. Create a
              // controlled reinstatement request instead and let an authorized
              // reviewer validate the room and financial state.
              // Capture the current corporate ledger folio while the checkout
              // context is still authoritative. Corporate stays use a shared
              // CITY_LEDGER folio, so the approval must never guess by
              // reopening an arbitrary historical folio later.
              const corporateFolio = res.corporateAccountId
                ? await tx.folio.findFirst({
                    where: {
                      propertyId,
                      corporateAccountId: res.corporateAccountId,
                      type: "CITY_LEDGER",
                      status: { not: "VOID" },
                    },
                    orderBy: [{ status: "desc" }, { updatedAt: "desc" }],
                    select: { id: true, status: true },
                  })
                : null;
              const requestKey = `RESERVATION_REINSTATEMENT:${aggregateId}:${newCheckOut.toISOString().slice(0, 10)}`;
              await tx.approvalRequest.upsert({
                where: { idempotencyKey: requestKey },
                create: {
                  propertyId,
                  type: "RESERVATION_REINSTATEMENT",
                  status: "PENDING",
                  executionStatus: "NOT_APPLIED",
                  requestedBy: isUuid(event.operatorId) ? event.operatorId : device.id,
                  reason: "Offline stay extension arrived after checkout; authorization is required to reopen the stay.",
                  idempotencyKey: requestKey,
                  details: {
                    stage: "ANY_APPROVED",
                    recoveryMode: "CHECKED_OUT_EXTENSION",
                    reservationId: aggregateId,
                    confirmationNumber: res.confirmationNumber,
                    oldCheckIn: res.checkIn.toISOString(),
                    oldCheckOut: res.checkOut.toISOString(),
                    newCheckIn: res.checkIn.toISOString().slice(0, 10),
                    newCheckOut: newCheckOut.toISOString(),
                    source: "OFFLINE_FRONTDESK",
                    sourceEventId: id,
                    sourceEventKey: idempotencyKey,
                    deviceId: device.id,
                    operatorId: event.operatorId,
                    corporateFolioId: corporateFolio?.id || null,
                    corporateFolioStatus: corporateFolio?.status || null,
                  },
                  snapshot: {
                    reservationId: aggregateId,
                    status: res.status,
                    checkIn: res.checkIn,
                    checkOut: res.checkOut,
                    requestedCheckOut: newCheckOut,
                  },
                },
                update: {},
              });
              resultStatus = "PENDING_APPROVAL";
            } else if (res.status === "CANCELLED") {
              throw new Error(`Cannot extend a ${res.status} reservation`);
            } else if (newCheckOut <= res.checkIn)
              throw new Error("New checkout must be after check-in");
            else if (newCheckOut <= res.checkOut)
              throw new Error(
                "New checkout must be after the current checkout date",
              );

            if (res.status !== "CHECKED_OUT") {
              // Conflict check: any other reservation in the same room during extension period
              const activeRoom = res.reservationRooms[0];
            if (activeRoom?.roomId) {
              const conflict = await tx.reservationRoom.findFirst({
                where: {
                  roomId: activeRoom.roomId,
                  status: { notIn: ["INACTIVE", "CANCELLED", "NO_SHOW"] },
                  reservationId: { not: aggregateId },
                  AND: [
                    // Hotel stays use a half-open interval: [check-in,
                    // check-out). An exact-date handoff is valid.
                    { checkIn: { lt: newCheckOut } },
                    { checkOut: { gt: res.checkOut } },
                  ],
                },
              });
              if (conflict)
                throw new Error(
                  "Room is not available for the extended period",
                );
            }

            await tx.reservation.update({
              where: { id: aggregateId },
              data: {
                checkOut: newCheckOut,
                ratePlanSnapshot: {
                  ...((res.ratePlanSnapshot as any) || {}),
                  nights: Math.ceil(
                    (newCheckOut.getTime() - res.checkIn.getTime()) /
                      (1000 * 60 * 60 * 24),
                  ),
                  total:
                    Number(
                      activeRoom?.rateAmount ||
                        (res.ratePlanSnapshot as any)?.baseRate ||
                        0,
                    ) *
                    Math.ceil(
                      (newCheckOut.getTime() - res.checkIn.getTime()) /
                        (1000 * 60 * 60 * 24),
                    ),
                },
              },
            });

            if (activeRoom) {
              await tx.reservationRoom.update({
                where: { id: activeRoom.id },
                data: { checkOut: newCheckOut },
              });
            }

            // Extending a stay changes only the reservation dates. Room,
            // tax, service-charge, and breakfast lines are posted exclusively
            // by Night Audit for the newly eligible business date. This keeps
            // offline and online extensions financially identical and avoids
            // charging a guest when the extension is merely recorded.

            const autoSubmitRecoveryShift = payload.__autoRecoveryShift === true && shouldAutoSubmitRecoveryShift(eventType);
            if (autoSubmitRecoveryShift && payload.frontdeskSessionId) {
              await tx.frontdeskSession.update({
                where: { id: payload.frontdeskSessionId },
                data: {
                  status: "CLOSED",
                  controlStatus: "SUBMITTED",
                  varianceStatus: null,
                  declaredCash: 0,
                  systemExpectedCash: 0,
                  variance: 0,
                  closingAt: new Date(),
                  closedAt: new Date(),
                  submittedAt: new Date(),
                  submittedBy: staffOperatorId,
                },
              });
              await tx.frontdeskSessionAudit.create({
                data: {
                  frontdeskSessionId: payload.frontdeskSessionId,
                  action: "SUBMITTED",
                  performedBy: staffOperatorId,
                  notes: "Auto-recovery shift submitted for normal cashier/night-auditor approval after deferred extension posting.",
                },
              });
            }

            // Extend the eligible online referral booking by the additional
            // nights. The commission is still created exactly once at final
            // checkout, using the accumulated eligible revenue.
            const referralBooking = await tx.referralBooking.findUnique({
              where: { reservationId: aggregateId },
              select: { id: true, status: true },
            });
            if (referralBooking?.status === "BOOKED" && activeRoom?.rateAmount) {
              const addedNights = Math.ceil(
                (newCheckOut.getTime() - res.checkOut.getTime()) /
                  (1000 * 60 * 60 * 24),
              );
              if (addedNights > 0) {
                await tx.referralBooking.update({
                  where: { id: referralBooking.id },
                  data: {
                    eligibleRevenue: { increment: Number(activeRoom.rateAmount) * addedNights },
                  },
                });
              }
            }
            }
          } else if (aggregateType === "RESERVATION" && eventType === "KEYCARD_ENCODE") {
            const reservation = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: { reservationRooms: { where: { status: "ACTIVE" } } },
            });
            if (!reservation)
              throw new Error("Reservation not found or unauthorized");

            const roomId =
              payload.roomId || reservation.reservationRooms[0]?.roomId;
            if (!roomId)
              throw new Error("Keycard encode event has no room assignment");

            let doorLock = await tx.doorLock.findFirst({ where: { roomId } });
            if (!doorLock) {
              doorLock = await tx.doorLock.create({
                data: {
                  propertyId,
                  roomId,
                  lockCode: `ENCODER-${roomId}`,
                  provider: "DELUNS_ENCODER",
                  status: "ONLINE",
                },
              });
            }

            const encodeData = payload.encodeData || {};
            const credential = await tx.lockCredential.create({
              data: {
                reservationId: aggregateId,
                roomId,
                lockId: doorLock.id,
                credentialType: "rfid",
                status: "ACTIVE",
                validFrom: new Date(),
                validUntil: new Date(reservation.checkOut),
                cardSerialNumber: encodeData.cardSnr || null,
                metadata: encodeData,
              },
            });

            await tx.lockOperation.create({
              data: {
                propertyId,
                reservationId: aggregateId,
                roomId,
                lockId: doorLock.id,
                credentialId: credential.id,
                idempotencyKey: `KEYCARD_ENCODE:${aggregateId}:${payload.operationId || id}`,
                operation: "ENCODE_CARD",
                status: "COMPLETED",
                requestedAt: new Date(),
                startedAt: new Date(),
                completedAt: new Date(),
                metadata: { initiatedBy: actorId, responseData: encodeData },
              },
            });
          } else if (aggregateType === "RESERVATION" && eventType === "EDIT") {
            const res = await tx.reservation.findUnique({
              where: { id: aggregateId, propertyId },
              include: {
                reservationRooms: { orderBy: { createdAt: "desc" }, take: 1 },
              },
            });
            if (!res) throw new Error("Reservation not found or unauthorized");
            const p = payload;
            const isCheckoutCorrection = res.status === "CHECKED_IN"
              && typeof p.correctionReason === "string"
              && p.correctionReason.trim().length >= 3
              && p.checkOut
              && !p.checkIn && !p.roomId && !p.roomTypeId && !p.guestId
              && p.adults == null && p.children == null && p.specialRequests == null;
            if (isCheckoutCorrection) {
              const correctedCheckOut = parseLocalDateString(p.checkOut);
              if (!correctedCheckOut) throw new Error("Invalid corrected checkout date");
              if (correctedCheckOut >= res.checkOut) throw new Error("Correction date must be before the current checkout date");
              if (correctedCheckOut <= res.checkIn) throw new Error("Check-out must be after check-in");
              const businessDate = new Date(authoritativeBusinessDate);
              businessDate.setHours(0, 0, 0, 0);
              if (correctedCheckOut <= businessDate) throw new Error("Only future checkout dates can be corrected. Use the financial correction workflow for a current or past stay.");

              const linkedFolios = await tx.folio.findMany({
                where: { reservationId: aggregateId, propertyId },
                select: { id: true },
              });
              const postedCharge = await tx.folioItem.findFirst({
                where: {
                  OR: [
                    { reservationId: aggregateId },
                    { folioId: { in: linkedFolios.map((folio: any) => folio.id) } },
                  ],
                  type: { in: ["CHARGE", "TAX"] },
                  voidedAt: null,
                },
                select: { id: true },
              });
              if (postedCharge) throw new Error("This stay already has posted charges. Use the financial correction workflow.");

              const roomAssignment = res.reservationRooms[0];
              if (roomAssignment) {
                const overlap = await tx.reservationRoom.findFirst({
                  where: {
                    roomId: roomAssignment.roomId,
                    reservationId: { not: aggregateId },
                    status: { notIn: ["INACTIVE", "CANCELLED", "NO_SHOW"] },
                    reservation: { propertyId, status: { in: ["CONFIRMED", "CHECKED_IN"] } },
                    checkIn: { lt: correctedCheckOut },
                    checkOut: { gt: roomAssignment.checkIn },
                  },
                  select: { id: true },
                });
                if (overlap) throw new Error("The room is not available through the corrected checkout date");
              }

              await tx.reservation.update({ where: { id: aggregateId }, data: { checkOut: correctedCheckOut, version: { increment: 1 } } });
              if (roomAssignment) await tx.reservationRoom.update({ where: { id: roomAssignment.id }, data: { checkOut: correctedCheckOut } });
              await tx.auditLog.create({
                data: {
                  organizationId: property.organizationId,
                  propertyId,
                  userId: actorId,
                  userEmail: null,
                  userRole: "FRONT_DESK",
                  action: "RESERVATION_CHECKOUT_CORRECTED",
                  resource: "Reservation",
                  resourceId: aggregateId,
                  previousValue: { checkOut: res.checkOut },
                  newValue: { checkOut: correctedCheckOut, reason: p.correctionReason.trim(), financialAdjustment: "NONE", source: "DESKTOP" },
                  requestId,
                },
              });
            } else {
            if (res.status !== "CONFIRMED")
              throw new Error(`Edit Details is only available for confirmed reservations; current status is ${res.status}`);

            const newCheckIn = p.checkIn ? parseLocalDateString(p.checkIn)! : res.checkIn;
            const newCheckOut = p.checkOut
              ? parseLocalDateString(p.checkOut)!
              : res.checkOut;

            if (newCheckOut <= newCheckIn)
              throw new Error("Check-out must be after check-in");

            // Availability check when dates or room changed
            const newRoomId = p.roomId || res.reservationRooms[0]?.roomId;
            if (newRoomId && (p.checkIn || p.checkOut || p.roomId)) {
              const overlap = await tx.reservationRoom.findFirst({
                where: {
                  roomId: newRoomId,
                  reservationId: { not: aggregateId },
                  status: { notIn: ["INACTIVE", "CANCELLED", "NO_SHOW"] },
                  reservation: {
                    propertyId,
                    status: { in: ["CONFIRMED", "CHECKED_IN"] },
                  },
                  AND: [
                    { checkIn: { lt: newCheckOut } },
                    { checkOut: { gt: newCheckIn } },
                  ],
                },
              });
              if (overlap)
                throw new Error("Room is not available for the new dates");
            }

            // Recalculate rate if dates or room type changed using RoomType.baseRate
            let newRateAmount: number | undefined = res.reservationRooms[0]
              ?.rateAmount
              ? Number(res.reservationRooms[0].rateAmount)
              : undefined;
            const newRoomTypeId =
              p.roomTypeId || res.reservationRooms[0]?.roomTypeId;
            if (newRoomTypeId && (p.roomTypeId || p.checkIn || p.checkOut)) {
              const rt = await tx.roomType.findFirst({
                where: { id: newRoomTypeId, propertyId },
              });
              if (rt) {
                // ReservationRoom.rateAmount is the nightly rate. The total is
                // represented by the folio room-charge items and snapshot.
                newRateAmount = Number(rt.baseRate);
              }
            }

            await tx.reservation.update({
              where: { id: aggregateId },
              data: {
                primaryGuestId: p.guestId ?? res.primaryGuestId,
                checkIn: newCheckIn,
                checkOut: newCheckOut,
                adults: p.adults ?? res.adults,
                children: p.children ?? res.children,
                specialRequests: p.specialRequests ?? res.specialRequests,
                ...(newRateAmount !== undefined && newRoomTypeId
                  ? {
                      ratePlanSnapshot: {
                        ...((res.ratePlanSnapshot as any) || {}),
                        baseRate: newRateAmount,
                        nights: Math.ceil(
                          (newCheckOut.getTime() - newCheckIn.getTime()) /
                            (1000 * 60 * 60 * 24),
                        ),
                        total:
                          newRateAmount *
                          Math.ceil(
                            (newCheckOut.getTime() - newCheckIn.getTime()) /
                              (1000 * 60 * 60 * 24),
                          ),
                      },
                    }
                  : {}),
              },
            });

            if (res.reservationRooms[0]) {
              await tx.reservationRoom.update({
                where: { id: res.reservationRooms[0].id },
                data: {
                  roomId: newRoomId,
                  roomTypeId: newRoomTypeId,
                  checkIn: newCheckIn,
                  checkOut: newCheckOut,
                  adults: p.adults ?? res.reservationRooms[0].adults,
                  children: p.children ?? res.reservationRooms[0].children,
                  rateAmount: newRateAmount,
                },
              });
            }

            const folio = await tx.folio.findFirst({
              where: { reservationId: aggregateId, propertyId },
            });
            if (folio && (p.checkIn || p.checkOut || p.roomTypeId)) {
              // We no longer recreate room charges here in the incremental model.
            }
            }
          } else if (eventType === "EDIT_GUEST" && aggregateType === "GUEST") {
            const guestId = payload.guestId;
            if (guestId) {
              const existingGuest = await tx.guest.findUnique({
                where: { id: guestId },
              });
              if (existingGuest && existingGuest.propertyId === propertyId) {
                await tx.guest.update({
                  where: { id: guestId },
                  data: {
                    firstName: payload.firstName,
                    lastName: payload.lastName,
                    email: payload.email,
                    phone: payload.phone,
                  },
                });
              }
            }
          } else if (
            eventType === "ROOM_STATUS_UPDATE" &&
            aggregateType === "ROOM"
          ) {
            const room = await tx.room.findUnique({
              where: { id: aggregateId },
            });
            if (!room) throw new Error("Room not found or unauthorized");

            const newStatus = payload.newStatus;
            if (room.status !== newStatus) {
              await tx.room.update({
                where: { id: aggregateId },
                data: { status: newStatus },
              });

              await tx.roomStatusHistory.create({
                data: {
                  roomId: aggregateId,
                  propertyId: room.propertyId,
                  previousStatus: room.status,
                  newStatus: newStatus,
                  source: payload.source || "OFFLINE_SYNC",
                  changedBy: actorId,
                },
              });
            }
          } else if (
            aggregateType === "RESERVATION" &&
            eventType === "UPDATE_STAY_TIMING"
          ) {
            const res = await tx.reservation.findUnique({ where: { id: aggregateId } });
            if (res && res.propertyId === property.id) {
              const earlyCharge = payload.earlyCheckInCharge !== undefined && payload.earlyCheckInCharge !== null
                ? Number(Number(payload.earlyCheckInCharge).toFixed(2))
                : undefined;
              const lateCharge = payload.lateCheckOutCharge !== undefined && payload.lateCheckOutCharge !== null
                ? Number(Number(payload.lateCheckOutCharge).toFixed(2))
                : undefined;
              await tx.reservation.update({
                where: { id: aggregateId },
                data: {
                  ...(payload.earlyCheckIn !== undefined ? { earlyCheckIn: Boolean(payload.earlyCheckIn) } : {}),
                  ...(payload.lateCheckOut !== undefined ? { lateCheckOut: Boolean(payload.lateCheckOut) } : {}),
                  ...(earlyCharge !== undefined ? { earlyCheckInCharge: earlyCharge } : {}),
                  ...(lateCharge !== undefined ? { lateCheckOutCharge: lateCharge } : {}),
                  version: { increment: 1 },
                },
              });
              if (payload.concession && typeof payload.concession === "object") {
                const c = payload.concession;
                const calcFee = Number(Number(c.calculatedFee || 0).toFixed(2));
                const finalFee = Math.max(0, Number(Number(c.finalFee || 0).toFixed(2)));
                const discountAmount = Math.max(0, Number((calcFee - finalFee).toFixed(2)));
                const existingApproval = await tx.approvalRequest.findFirst({
                  where: {
                    propertyId: property.id,
                    type: "STAY_TIMING_CONCESSION",
                    status: "PENDING",
                    details: { path: ["operationId"], equals: idempotencyKey },
                  },
                });
                if (!existingApproval) {
                  await tx.approvalRequest.create({
                    data: {
                      propertyId: property.id,
                      type: "STAY_TIMING_CONCESSION",
                      status: "PENDING",
                      executionStatus: "NOT_APPLIED",
                      requestedBy: actorId && isUuid(actorId) ? actorId : property.id,
                      beneficiaryType: "GUEST",
                      beneficiaryGuestId: res.primaryGuestId,
                      amount: finalFee,
                      currency: res.currency || "NGN",
                      reason: String(c.reason || "Offline fee concession request"),
                      details: {
                        reservationId: res.id,
                        confirmationNumber: res.confirmationNumber,
                        kind: c.kind === "LATE_CHECK_OUT" ? "LATE_CHECK_OUT" : "EARLY_CHECK_IN",
                        concessionType: c.concessionType === "DISCOUNT" ? "DISCOUNT" : "WAIVER",
                        calculatedFee: calcFee,
                        discountAmount,
                        finalFee,
                        timeHHMM: c.timeHHMM || null,
                        currency: res.currency || "NGN",
                        operationId: idempotencyKey,
                        source: "OFFLINE_SYNC",
                      },
                    },
                  });
                }
              }
            }
          } else if (aggregateType === "ROOM_BLOCK") {
            if (eventType === "CREATE") {
              const roomId = payload.roomId || payload.RoomId;
              if (isUuid(roomId)) {
                const existing = isUuid(aggregateId)
                  ? await tx.roomBlock.findUnique({ where: { id: aggregateId } })
                  : null;
                if (!existing) {
                  await tx.roomBlock.create({
                    data: {
                      ...(isUuid(aggregateId) ? { id: aggregateId } : {}),
                      roomId,
                      propertyId: property.id,
                      type: payload.type || "OUT_OF_ORDER",
                      startDate: new Date(payload.startDate),
                      endDate: new Date(payload.endDate),
                      reason: String(payload.reason || "Offline room block"),
                      notes: payload.notes ? String(payload.notes) : null,
                      authorizedBy: actorId && isUuid(actorId) ? actorId : property.id,
                      status: "ACTIVE",
                    },
                  });
                }
              }
            } else if (eventType === "CANCEL" && isUuid(aggregateId)) {
              const existing = await tx.roomBlock.findUnique({ where: { id: aggregateId } });
              if (existing && existing.propertyId === property.id) {
                await tx.roomBlock.update({
                  where: { id: aggregateId },
                  data: { status: "CANCELLED" },
                });
              }
            }
          } else if (aggregateType === "GUEST_REQUEST") {
            if (eventType === "CREATE") {
              const reservationId = payload.reservationId || payload.ReservationId;
              const guestId = payload.guestId || payload.GuestId;
              if (isUuid(reservationId) && isUuid(guestId)) {
                const existing = isUuid(aggregateId)
                  ? await tx.guestServiceRequest.findUnique({ where: { id: aggregateId } })
                  : null;
                if (!existing) {
                  const concession =
                    payload.concession && typeof payload.concession === "object" && !Array.isArray(payload.concession)
                      ? (payload.concession as Record<string, any>)
                      : null;
                  const chargeVal = concession
                    ? Math.max(0, Number(concession.finalFee ?? 0))
                    : payload.charge !== undefined && payload.charge !== null
                      ? Number(Number(payload.charge).toFixed(2))
                      : null;
                  const baseDetails: Record<string, any> = {
                    operationId: idempotencyKey,
                    chargeOperationId: payload.chargeOperationId || `guest-req:charge:${aggregateId}`,
                    postedChargeTotal: concession ? null : (payload.postedChargeTotal ?? null),
                    source: "OFFLINE_SYNC",
                  };
                  if (concession) {
                    const catalogPrice = Math.max(0, Number(concession.catalogPrice ?? 0));
                    const finalFee = Math.max(0, Number(concession.finalFee ?? 0));
                    baseDetails.concessionStatus = "PENDING";
                    baseDetails.concessionType = concession.concessionType === "DISCOUNT" ? "DISCOUNT" : "WAIVER";
                    baseDetails.catalogItemId = concession.catalogItemId || null;
                    baseDetails.serviceName = String(concession.serviceName || payload.description || payload.type || "Guest Service").slice(0, 120);
                    baseDetails.catalogPrice = catalogPrice;
                    baseDetails.discountAmount = Math.max(0, catalogPrice - finalFee);
                    baseDetails.finalFee = finalFee;
                    baseDetails.concessionReason = String(concession.reason || "").trim();
                  }

                  const createdReq = await tx.guestServiceRequest.create({
                    data: {
                      ...(isUuid(aggregateId) ? { id: aggregateId } : {}),
                      propertyId: property.id,
                      reservationId,
                      guestId,
                      roomId: isUuid(payload.roomId) ? payload.roomId : null,
                      type: String(payload.type || "SPECIAL_REQUEST"),
                      status: String(payload.status || "PENDING"),
                      description: String(payload.description || ""),
                      scheduledFor: payload.scheduledFor ? new Date(payload.scheduledFor) : null,
                      charge: chargeVal,
                      details: baseDetails,
                    },
                  });

                  if (concession) {
                    const resRow = await tx.reservation.findUnique({
                      where: { id: reservationId },
                      select: {
                        confirmationNumber: true,
                        currency: true,
                        primaryGuest: { select: { firstName: true, lastName: true } },
                        reservationRooms: { select: { room: { select: { number: true } } }, take: 1 },
                      },
                    });
                    const currency = resRow?.currency || property.baseCurrency || "NGN";
                    const guestName = resRow?.primaryGuest
                      ? `${resRow.primaryGuest.firstName} ${resRow.primaryGuest.lastName}`.trim()
                      : "Guest";
                    const roomNumber = resRow?.reservationRooms?.[0]?.room?.number || "Unassigned";
                    const approval = await tx.approvalRequest.create({
                      data: {
                        propertyId: property.id,
                        type: "GUEST_SERVICE_CONCESSION",
                        status: "PENDING",
                        executionStatus: "NOT_APPLIED",
                        requestedBy: actorId && isUuid(actorId) ? actorId : "00000000-0000-0000-0000-000000000000",
                        amount: baseDetails.finalFee,
                        currency,
                        reason: baseDetails.concessionReason || "Offline guest service concession request",
                        details: {
                          guestServiceRequestId: createdReq.id,
                          reservationId,
                          confirmationNumber: resRow?.confirmationNumber || "",
                          guestName,
                          roomNumber,
                          serviceType: String(payload.type || "SPECIAL_REQUEST"),
                          serviceName: baseDetails.serviceName,
                          catalogItemId: baseDetails.catalogItemId,
                          concessionType: baseDetails.concessionType,
                          catalogPrice: baseDetails.catalogPrice,
                          discountAmount: baseDetails.discountAmount,
                          finalFee: baseDetails.finalFee,
                          currency,
                          source: "OFFLINE_SYNC",
                        },
                      },
                    });
                    await tx.guestServiceRequest.update({
                      where: { id: createdReq.id },
                      data: {
                        details: {
                          ...baseDetails,
                          concessionApprovalId: approval.id,
                        },
                      },
                    });
                  }
                }
              }
            } else if (eventType === "UPDATE_STATUS" && isUuid(aggregateId)) {
              const existing = await tx.guestServiceRequest.findUnique({ where: { id: aggregateId } });
              if (existing && existing.propertyId === property.id) {
                const status = String(payload.status || existing.status);
                const existingDetails =
                  existing.details && typeof existing.details === "object" && !Array.isArray(existing.details)
                    ? (existing.details as Record<string, any>)
                    : {};
                let nextDetails = existingDetails;

                if (status === "CANCELLED" && payload.reverseCharge !== false && !existingDetails.chargeReversedAt) {
                  const opBases = new Set<string>([`guest-req:${aggregateId}`, `guest-req:charge:${aggregateId}`]);
                  if (typeof existingDetails.chargeOperationId === "string" && existingDetails.chargeOperationId) {
                    opBases.add(existingDetails.chargeOperationId);
                  }
                  const candidateOpIds = Array.from(opBases).flatMap((base) => [base, `${base}:VAT`, `${base}:SC`]);
                  const itemsToVoid = await tx.folioItem.findMany({
                    where: { operationId: { in: candidateOpIds }, voidedAt: null },
                    select: { id: true, folioId: true, amount: true },
                  });
                  if (itemsToVoid.length > 0) {
                    const now = new Date();
                    const totalsByFolio = new Map<string, number>();
                    let reversedSum = 0;
                    for (const item of itemsToVoid) {
                      const amt = Number(item.amount || 0);
                      reversedSum += amt;
                      totalsByFolio.set(item.folioId, (totalsByFolio.get(item.folioId) ?? 0) + amt);
                    }
                    await tx.folioItem.updateMany({
                      where: { id: { in: itemsToVoid.map((i: any) => i.id) } },
                      data: {
                        voidedAt: now,
                        voidedBy: actorId && isUuid(actorId) ? actorId : null,
                        voidReason: "Guest request cancelled (offline sync)",
                      },
                    });
                    for (const [folioId, sum] of totalsByFolio.entries()) {
                      await tx.folio.update({
                        where: { id: folioId },
                        data: {
                          totalCharges: { decrement: Number(sum.toFixed(2)) },
                          balance: { decrement: Number(sum.toFixed(2)) },
                        },
                      });
                    }
                    nextDetails = {
                      ...existingDetails,
                      chargeReversedAt: now.toISOString(),
                      reversedAmount: Number(reversedSum.toFixed(2)),
                    };
                  }
                }

                await tx.guestServiceRequest.update({
                  where: { id: aggregateId },
                  data: {
                    status,
                    completedAt: status === "COMPLETED" ? (payload.completedAt ? new Date(payload.completedAt) : new Date()) : null,
                    details: nextDetails,
                  },
                });
              }
            } else if (eventType === "REPLY" && isUuid(aggregateId)) {
              const existing = await tx.guestServiceRequest.findUnique({ where: { id: aggregateId } });
              if (existing && existing.propertyId === property.id) {
                const msg = payload.message && typeof payload.message === "object" ? payload.message : null;
                if (msg && typeof msg.id === "string" && typeof msg.text === "string" && msg.text.trim()) {
                  const existingDetails =
                    existing.details && typeof existing.details === "object" && !Array.isArray(existing.details)
                      ? (existing.details as Record<string, any>)
                      : {};
                  const prevMessages = Array.isArray(existingDetails.messages) ? existingDetails.messages : [];
                  const alreadyExists = prevMessages.some((m: any) => m?.id === msg.id);
                  const nextMessages = alreadyExists ? prevMessages : [...prevMessages, msg];
                  const nextStatus =
                    typeof payload.status === "string" &&
                    ["PENDING", "ACKNOWLEDGED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(payload.status.toUpperCase())
                      ? payload.status.toUpperCase()
                      : undefined;
                  await tx.guestServiceRequest.update({
                    where: { id: aggregateId },
                    data: {
                      ...(nextStatus ? { status: nextStatus, completedAt: nextStatus === "COMPLETED" ? new Date() : null } : {}),
                      details: {
                        ...existingDetails,
                        messages: nextMessages,
                        lastReplyAt: msg.createdAt || new Date().toISOString(),
                      },
                    },
                  });
                }
              }
            }
          } else if (aggregateType === "RESERVATION" && eventType === "UPDATE_PRIORITIES" && isUuid(aggregateId)) {
            const reservation = await tx.reservation.findUnique({
              where: { id: aggregateId },
              select: { id: true, propertyId: true, deletedAt: true },
            });
            if (reservation && reservation.propertyId === property.id && !reservation.deletedAt) {
              const allowed = new Set(["VIP", "LOYALTY", "ACCESSIBILITY", "BACK_TO_BACK", "MANAGEMENT", "SPECIAL_REQUEST"]);
              const rawList = Array.isArray(payload.priorities) ? payload.priorities : [];
              const deduped = new Map<string, { type: any; level: number; reason: string | null }>();
              for (const item of rawList) {
                const t = String(item?.type || "").toUpperCase();
                if (!allowed.has(t)) continue;
                deduped.set(t, {
                  type: t,
                  level: Math.min(5, Math.max(1, Number(item?.level || 1))),
                  reason: typeof item?.reason === "string" && item.reason.trim() ? item.reason.trim().slice(0, 400) : null,
                });
              }
              await tx.reservationPriority.deleteMany({ where: { reservationId: reservation.id } });
              if (deduped.size > 0) {
                await tx.reservationPriority.createMany({
                  data: Array.from(deduped.values()).map((p) => ({
                    reservationId: reservation.id,
                    type: p.type,
                    level: p.level,
                    reason: p.reason,
                    createdBy: actorId && isUuid(actorId) ? actorId : null,
                  })),
                });
              }
            }
          } else if (aggregateType === "GUEST" && eventType === "UPDATE_ALERT" && isUuid(aggregateId)) {
            const guest = await tx.guest.findUnique({
              where: { id: aggregateId },
              select: { id: true, propertyId: true, firstName: true, lastName: true, preferences: true, deletedAt: true },
            });
            if (guest && guest.propertyId === property.id && !guest.deletedAt) {
              const existingPrefs =
                guest.preferences && typeof guest.preferences === "object" && !Array.isArray(guest.preferences)
                  ? (guest.preferences as Record<string, any>)
                  : {};
              const currentLevel = String(existingPrefs.guestAlert?.level || "NONE").toUpperCase();
              const rawLevel = String(payload.level || "NONE").toUpperCase();
              const level = ["INFO", "CAUTION", "DO_NOT_RENT"].includes(rawLevel) ? rawLevel : "NONE";
              const reasonText = typeof payload.reason === "string" ? payload.reason.trim().slice(0, 600) : "";
              const referenceText = typeof payload.reference === "string" && payload.reference.trim() ? payload.reference.trim().slice(0, 120) : null;
              const requestedByName = typeof payload.updatedByName === "string" ? payload.updatedByName : "Front Desk Staff";
              const nextPrefs: Record<string, any> = { ...existingPrefs };

              if (level === "DO_NOT_RENT" || currentLevel === "DO_NOT_RENT") {
                // Offline terminals cannot bypass Management Approval + Night Audit for DNR flags.
                const createdApproval = await tx.approvalRequest.create({
                  data: {
                    propertyId: property.id,
                    type: "GUEST_ALERT_CHANGE",
                    status: "PENDING",
                    requestedBy: actorId && isUuid(actorId) ? actorId : property.id,
                    beneficiaryGuestId: guest.id,
                    reason: reasonText || "Requested from offline Front Desk terminal",
                    details: {
                      guestId: guest.id,
                      guestName: `${guest.firstName} ${guest.lastName}`.trim(),
                      currentLevel,
                      currentReason: existingPrefs.guestAlert?.reason || "",
                      requestedLevel: level,
                      requestedReason: reasonText,
                      reference: referenceText,
                      requestedByName,
                      source: "OFFLINE_FRONTDESK",
                    },
                  },
                });
                nextPrefs.pendingGuestAlert = {
                  currentLevel,
                  requestedLevel: level,
                  reason: reasonText,
                  reference: referenceText,
                  requestedAt: typeof payload.updatedAt === "string" ? payload.updatedAt : new Date().toISOString(),
                  requestedByName,
                  requestedByStaffId: actorId && isUuid(actorId) ? actorId : null,
                  approvalRequestId: createdApproval.id,
                };
              } else if (level === "NONE") {
                delete nextPrefs.guestAlert;
              } else {
                nextPrefs.guestAlert = {
                  level,
                  reason: reasonText,
                  updatedAt: typeof payload.updatedAt === "string" ? payload.updatedAt : new Date().toISOString(),
                  updatedByName: requestedByName,
                  updatedByStaffId: actorId && isUuid(actorId) ? actorId : null,
                };
              }
              await tx.guest.update({
                where: { id: guest.id },
                data: { preferences: nextPrefs },
              });
            }
          } else if (aggregateType === "FRONTDESK_SHIFT_LOG") {
            try {
              if (eventType === "CREATE") {
                const existing = await tx.frontdeskShiftLog.findFirst({
                  where: {
                    OR: [
                      ...(isUuid(aggregateId) ? [{ id: aggregateId }] : []),
                      ...(idempotencyKey ? [{ operationId: idempotencyKey }] : []),
                    ],
                  },
                });
                if (!existing) {
                  await tx.frontdeskShiftLog.create({
                    data: {
                      ...(isUuid(aggregateId) ? { id: aggregateId } : {}),
                      organizationId: property.organizationId,
                      propertyId: property.id,
                      authorStaffId: isUuid(payload.authorStaffId) ? payload.authorStaffId : (actorId && isUuid(actorId) ? actorId : property.id),
                      authorName: String(payload.authorName || "Front Desk Staff"),
                      category: String(payload.category || "GENERAL"),
                      priority: String(payload.priority || "NORMAL"),
                      isPinned: Boolean(payload.isPinned),
                      message: String(payload.message || ""),
                      roomNumber: payload.roomNumber ? String(payload.roomNumber) : null,
                      reservationId: isUuid(payload.reservationId) ? payload.reservationId : null,
                      businessDate: payload.businessDate ? new Date(payload.businessDate) : (authoritativeBusinessDate || new Date()),
                      operationId: idempotencyKey || null,
                    },
                  });
                }
              } else if (eventType === "UPDATE" && isUuid(aggregateId)) {
                const existing = await tx.frontdeskShiftLog.findUnique({ where: { id: aggregateId } });
                if (existing && existing.propertyId === property.id) {
                  await tx.frontdeskShiftLog.update({
                    where: { id: aggregateId },
                    data: {
                      ...(payload.isPinned !== undefined ? { isPinned: Boolean(payload.isPinned) } : {}),
                      ...(payload.acknowledgedAt !== undefined
                        ? {
                            acknowledgedAt: payload.acknowledgedAt ? new Date(payload.acknowledgedAt) : null,
                            acknowledgedByStaffId: isUuid(payload.acknowledgedByStaffId) ? payload.acknowledgedByStaffId : existing.acknowledgedByStaffId,
                            acknowledgedByName: payload.acknowledgedByName ? String(payload.acknowledgedByName) : existing.acknowledgedByName,
                          }
                        : {}),
                      ...(payload.resolvedAt !== undefined
                        ? {
                            resolvedAt: payload.resolvedAt ? new Date(payload.resolvedAt) : null,
                            resolvedByStaffId: isUuid(payload.resolvedByStaffId) ? payload.resolvedByStaffId : existing.resolvedByStaffId,
                            resolvedByName: payload.resolvedByName ? String(payload.resolvedByName) : existing.resolvedByName,
                          }
                        : {}),
                      version: { increment: 1 },
                    },
                  });
                }
              }
            } catch (logErr: any) {
              if (logErr?.code !== "P2021") throw logErr;
            }
          } else if (aggregateType === "LOST_AND_FOUND") {
            try {
              if (eventType === "CREATE") {
                const existing = await tx.lostAndFoundItem.findFirst({
                  where: {
                    OR: [
                      ...(isUuid(aggregateId) ? [{ id: aggregateId }] : []),
                      ...(idempotencyKey ? [{ operationId: idempotencyKey }] : []),
                    ],
                  },
                });
                if (!existing) {
                  await tx.lostAndFoundItem.create({
                    data: {
                      ...(isUuid(aggregateId) ? { id: aggregateId } : {}),
                      organizationId: property.organizationId,
                      propertyId: property.id,
                      referenceCode: String(payload.referenceCode || `LF-${Date.now().toString(36).toUpperCase()}`),
                      itemName: String(payload.itemName || "Unnamed item"),
                      category: String(payload.category || "OTHER"),
                      description: payload.description ? String(payload.description) : null,
                      photoUrl: payload.photoUrl ? String(payload.photoUrl) : null,
                      foundLocation: String(payload.foundLocation || "Unknown"),
                      roomNumber: payload.roomNumber ? String(payload.roomNumber) : null,
                      foundByStaffId: isUuid(payload.foundByStaffId) ? payload.foundByStaffId : (actorId && isUuid(actorId) ? actorId : property.id),
                      foundByName: String(payload.foundByName || "Front Desk Staff"),
                      foundAt: payload.foundAt ? new Date(payload.foundAt) : new Date(),
                      storageLocation: payload.storageLocation ? String(payload.storageLocation) : null,
                      status: String(payload.status || (payload.storageLocation ? "STORED" : "FOUND")),
                      guestName: payload.guestName ? String(payload.guestName) : null,
                      guestPhone: payload.guestPhone ? String(payload.guestPhone) : null,
                      reservationId: isUuid(payload.reservationId) ? payload.reservationId : null,
                      operationId: idempotencyKey || null,
                    },
                  });
                }
              } else if (eventType === "UPDATE" && isUuid(aggregateId)) {
                const existing = await tx.lostAndFoundItem.findUnique({ where: { id: aggregateId } });
                if (existing && existing.propertyId === property.id) {
                  await tx.lostAndFoundItem.update({
                    where: { id: aggregateId },
                    data: {
                      ...(payload.status ? { status: String(payload.status) } : {}),
                      ...(payload.storageLocation !== undefined ? { storageLocation: payload.storageLocation ? String(payload.storageLocation) : null } : {}),
                      ...(payload.guestName !== undefined ? { guestName: payload.guestName ? String(payload.guestName) : null } : {}),
                      ...(payload.guestPhone !== undefined ? { guestPhone: payload.guestPhone ? String(payload.guestPhone) : null } : {}),
                      ...(payload.returnedToName !== undefined ? { returnedToName: payload.returnedToName ? String(payload.returnedToName) : null } : {}),
                      ...(payload.returnedToPhone !== undefined ? { returnedToPhone: payload.returnedToPhone ? String(payload.returnedToPhone) : null } : {}),
                      ...(payload.returnedIdType !== undefined ? { returnedIdType: payload.returnedIdType ? String(payload.returnedIdType) : null } : {}),
                      ...(payload.returnedNotes !== undefined ? { returnedNotes: payload.returnedNotes ? String(payload.returnedNotes) : null } : {}),
                      ...(payload.returnedByStaffId && isUuid(payload.returnedByStaffId) ? { returnedByStaffId: payload.returnedByStaffId } : {}),
                      ...(payload.returnedByName !== undefined ? { returnedByName: payload.returnedByName ? String(payload.returnedByName) : null } : {}),
                      ...(payload.returnedAt !== undefined ? { returnedAt: payload.returnedAt ? new Date(payload.returnedAt) : null } : {}),
                      ...(payload.disposedReason !== undefined ? { disposedReason: payload.disposedReason ? String(payload.disposedReason) : null } : {}),
                      ...(payload.disposedAt !== undefined ? { disposedAt: payload.disposedAt ? new Date(payload.disposedAt) : null } : {}),
                      version: { increment: 1 },
                    },
                  });
                }
              }
            } catch (lfErr: any) {
              if (lfErr?.code !== "P2021") throw lfErr;
            }
          } else if (aggregateType === "HOUSEKEEPING_TASK") {
            if (eventType === "CREATE") {
              const roomId = payload.RoomId || payload.roomId;
              if (!isUuid(roomId))
                throw new Error("Housekeeping task is missing a valid roomId");
              const room = await tx.room.findFirst({
                where: { id: roomId, propertyId },
              });
              if (!room)
                throw new Error(
                  "Housekeeping task room not found or unauthorized",
                );
              const taskType = payload.TaskType || payload.taskType || "CLEANING";
              const taskStatus = String(
                payload.Status || payload.status || "CLEANING",
              ).replace(/^(PENDING|ASSIGNED|CLEAN)$/i, "CLEANING") as any;
              const openTask = await tx.housekeepingTask.findFirst({
                where: {
                  propertyId,
                  roomId,
                  type: { in: ["STAYOVER", "CHECKOUT", "CLEANING"] },
                  status: { notIn: ["INSPECTED", "CANCELLED"] },
                },
                orderBy: { createdAt: "desc" },
              });
              await (openTask
                ? tx.housekeepingTask.update({
                    where: { id: openTask.id },
                    data: {
                      ...(String(taskType).toUpperCase() === "CHECKOUT" ? { type: "CHECKOUT" } : {}),
                      priority: payload.Priority || payload.priority || openTask.priority,
                      status: taskStatus,
                      businessDate: postingBusinessDate,
                    },
                  })
                : tx.housekeepingTask.create({
                    data: {
                      id: aggregateId,
                      propertyId,
                      roomId,
                      type: taskType,
                      priority: payload.Priority || payload.priority || "NORMAL",
                      status: taskStatus,
                      businessDate: postingBusinessDate,
                      assignedTo: isUuid(
                        payload.AssignedToUserId || payload.assignedToUserId,
                      )
                        ? payload.AssignedToUserId || payload.assignedToUserId
                        : null,
                    },
                  }));

              // When a CLEANING or STAYOVER task is created the room must
              // immediately become DIRTY so it never shows as AVAILABLE while
              // housekeeping is pending. Only skip this if the room is already
              // OCCUPIED (checked-in guest with a stayover task) — in that case
              // keep OCCUPIED but still record the housekeepingStatus.
              if (taskType === "CLEANING" || taskType === "STAYOVER" || taskType === "INSPECTION") {
                const checkedInAssignment = await tx.reservationRoom.findFirst({
                  where: {
                    roomId,
                    status: "ACTIVE",
                    reservation: { propertyId, status: "CHECKED_IN" },
                  },
                  select: { id: true },
                });
                const newRoomStatus =
                  checkedInAssignment ? "OCCUPIED" : "DIRTY";
                await tx.room.update({
                  where: { id: roomId },
                  data: {
                    status: newRoomStatus as any,
                    housekeepingStatus: "CLEANING",
                  },
                });
              }
            } else if (eventType === "UPDATE_STATUS") {
              const currentStatus = String(
                payload.Status || payload.status || "CLEANING",
              ).replace(/^(PENDING|ASSIGNED|CLEAN)$/i, "CLEANING");
              const updateData: any = { status: currentStatus as any };
              const taskType = payload.TaskType || payload.taskType;
              if (taskType) updateData.type = String(taskType).toUpperCase();
              if (currentStatus === "IN_PROGRESS") {
                updateData.startedAt = new Date();
              } else if (currentStatus === "COMPLETED") {
                updateData.completedAt = new Date();
              }
              // CREATE may have reconciled the local task into an existing
              // open task with a different cloud ID. Resolve that task by
              // room/type before failing, so a subsequent local status update
              // cannot become a permanent RETRY_EXHAUSTED event.
              let task = await tx.housekeepingTask.findUnique({
                where: { id: aggregateId },
                include: { room: { select: { status: true } } }
              });
              if (!task) {
                const roomId = payload.RoomId || payload.roomId;
                task = roomId
                  ? await tx.housekeepingTask.findFirst({
                      where: {
                        propertyId,
                        roomId,
                        status: { notIn: ["INSPECTED", "CANCELLED"] },
                        type: { in: ["STAYOVER", "CHECKOUT", "CLEANING"] },
                      },
                      orderBy: { createdAt: "desc" },
                      include: { room: { select: { status: true } } },
                    })
                  : null;
              }
              if (!task) {
                // A status update for a task already removed or superseded by
                // housekeeping is safely idempotent; there is no task left to
                // update and no accounting or room state to reverse.
                results.push({ id, status: "SYNCED", idempotencyKey, error: "HOUSEKEEPING_TASK_ALREADY_RESOLVED" });
              } else {
                await tx.housekeepingTask.update({
                  where: { id: task.id },
                  data: updateData,
                });
                task = await tx.housekeepingTask.findUnique({
                  where: { id: task.id },
                  include: { room: { select: { status: true } } }
                });
                if (!task) {
                  throw new Error("Housekeeping task disappeared while applying status update");
                }
                let roomStatus =
                  currentStatus === "CLEANING"
                    ? "DIRTY"
                    : currentStatus === "CLEAN"
                      ? "CLEAN"
                      : currentStatus === "INSPECTED"
                        ? "AVAILABLE"
                        : currentStatus === "MAINTENANCE_REQUIRED"
                          ? "MAINTENANCE"
                          : undefined;

                const checkedInReservation = await tx.reservationRoom.findFirst({
                  where: {
                    roomId: task.roomId,
                    status: "ACTIVE",
                    reservation: { propertyId, status: "CHECKED_IN" },
                  },
                  select: { id: true },
                });
                if (checkedInReservation && (roomStatus === "CLEANING" || roomStatus === "AVAILABLE")) {
                  roomStatus = "OCCUPIED"; // Or undefined, to not change it
                }

                await tx.room.update({
                  where: { id: task.roomId },
                  data: {
                    housekeepingStatus: currentStatus as any,
                    ...(roomStatus ? { status: roomStatus as any } : {}),
                  },
                });
              }
            }
          } else if (aggregateType === "MAINTENANCE_TICKET") {
            if (eventType === "CREATE") {
              // Ensure a category exists, else use a default or fail gracefully
              let cat = await tx.maintenanceCategory.findFirst({
                where: { propertyId },
              });
              if (!cat) {
                cat = await tx.maintenanceCategory.create({
                  data: {
                    propertyId,
                    name: "General",
                    description: "General Maintenance",
                  },
                });
              }
              const issueDescription = payload.IssueDescription || payload.issueDescription || "Maintenance issue reported from Front Desk.";
              const issueTitle = payload.Title || payload.title || issueDescription.slice(0, 120);
              await tx.maintenanceTicket.create({
                data: {
                  id: aggregateId,
                  propertyId,
                  roomId: payload.RoomId || payload.roomId,
                  location: payload.RoomNumber || payload.roomNumber || null,
                  categoryId: cat.id,
                  priority: (payload.Priority ||
                    payload.priority ||
                    "NORMAL") as any,
                  status: (payload.Status || payload.status || "OPEN") as any,
                  title: issueTitle,
                  description: issueDescription,
                  reportedBy: isUuid(payload.ReportedBy || payload.reportedBy)
                    ? payload.ReportedBy || payload.reportedBy
                    : actorId,
                },
              });

              const requiresRoomRestriction = Boolean(
                payload.RequiresRoomRestriction ?? payload.requiresRoomRestriction,
              ) || String(payload.Priority || payload.priority || "NORMAL").toUpperCase() === "CRITICAL";
              const maintenanceRoomId = payload.RoomId || payload.roomId;
              if (requiresRoomRestriction && maintenanceRoomId) {
                await tx.room.updateMany({
                  where: { id: maintenanceRoomId, propertyId },
                  data: { status: "OUT_OF_ORDER" },
                });
              }
            } else if (eventType === "RESOLVE") {
              const resolvedTicket = await tx.maintenanceTicket.update({
                where: { id: aggregateId },
                data: { status: "RESOLVED" },
              });

              if (resolvedTicket.roomId) {
                const activeTicketCount = await tx.maintenanceTicket.count({
                  where: {
                    roomId: resolvedTicket.roomId,
                    status: { in: ["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_PARTS"] },
                    id: { not: resolvedTicket.id },
                  },
                });

                if (activeTicketCount === 0) {
                  await tx.room.updateMany({
                    where: { id: resolvedTicket.roomId, propertyId },
                    data: { status: "DIRTY", housekeepingStatus: "CLEANING" },
                  });

                  // The offline client normally sends a companion task CREATE
                  // event. Keep this fallback idempotent for clients that
                  // sync the ticket resolution before that companion event.
                  const existingTask = await tx.housekeepingTask.findFirst({
                    where: {
                      propertyId,
                      roomId: resolvedTicket.roomId,
                      status: { notIn: ["INSPECTED", "CANCELLED"] },
                    },
                    orderBy: { createdAt: "desc" },
                  });
                  if (existingTask) {
                    await tx.housekeepingTask.update({
                      where: { id: existingTask.id },
                      data: { status: "CLEANING" },
                    });
                  } else {
                    await tx.housekeepingTask.create({
                      data: {
                        propertyId,
                        roomId: resolvedTicket.roomId,
                        type: "INSPECTION",
                        priority: "HIGH",
                        status: "CLEANING",
                        businessDate: postingBusinessDate,
                        notes: "Maintenance resolved; housekeeping must clean and inspect the room before release.",
                        idempotencyKey: `MAINTENANCE_${resolvedTicket.id}`,
                      },
                    });
                  }
                }
              }
            }
          } else if (aggregateType === "LAUNDRY_ORDER") {
            if (eventType === "LAUNDRY_ORDER_CREATED") {
              let finalGuestId = payload.guestId;
              const cType = payload.customerType || "IN_HOUSE";

              if (cType === "WALK_IN" && payload.guest) {
                const phone = payload.guest.Phone || payload.guest.phone;
                if (phone) {
                  const existingGuest = await tx.guest.findFirst({
                    where: {
                      phone: phone,
                      organizationId: property?.organizationId || "",
                      propertyId: propertyId,
                    },
                  });
                  if (existingGuest) {
                    finalGuestId = existingGuest.id;
                  } else {
                    const newGuest = await tx.guest.create({
                      data: {
                        id: finalGuestId,
                        organizationId: property?.organizationId || "",
                        propertyId,
                        firstName:
                          payload.guest.FirstName ||
                          payload.guest.firstName ||
                          "Walk-In",
                        lastName:
                          payload.guest.LastName ||
                          payload.guest.lastName ||
                          "Guest",
                        phone: phone,
                        email:
                          payload.guest.Email || payload.guest.email || null,
                      },
                    });
                    finalGuestId = newGuest.id;
                  }
                }
              }

              const orderItemsData = (payload.items || []).map((i: any) => ({
                itemId: i.itemId,
                quantity: i.quantity,
                unitPrice: i.unitPrice || 0,
                totalPrice: i.totalPrice || 0,
              }));

              await tx.laundryOrder.create({
                data: {
                  id: aggregateId,
                  propertyId,
                  customerType: cType,
                  reservationId:
                    cType === "IN_HOUSE" ? payload.reservationId : null,
                  roomId: cType === "IN_HOUSE" ? payload.roomId : null,
                  guestId: finalGuestId,
                  serviceType: payload.serviceType || "STANDARD",
                  specialNotes: payload.specialNotes || null,
                  totalAmount: payload.totalAmount || 0,
                  currency: "NGN", // Hardcoded currency for sync safety as per LodgeCore standard
                  status: payload.status || "PENDING",
                  createdAt: payload.requestedAt
                    ? new Date(payload.requestedAt)
                    : new Date(),
                  items: {
                    create: orderItemsData,
                  },
                },
              });

              await tx.laundryOrderStatusHistory.create({
                data: {
                  laundryOrderId: aggregateId,
                  newStatus: payload.status || "PENDING",
                  changedBy: actorId,
                  notes: "Order placed offline",
                },
              });
            } else if (eventType === "LAUNDRY_STATUS_UPDATED") {
              const order = await tx.laundryOrder.findUnique({
                where: { id: aggregateId },
                include: {
                  reservation: {
                    include: {
                      folios: { where: { type: "ROOM", status: "OPEN" } },
                    },
                  },
                },
              });
              if (!order) throw new Error("Laundry order not found");

              const newStatus = payload.status;
              if (order.status !== newStatus) {
                const updateData: any = { status: newStatus };
                if (newStatus === "COLLECTED") {
                  updateData.collectedAt = new Date();
                  updateData.collectedBy = actorId;
                } else if (newStatus === "READY") {
                  updateData.readyAt = new Date();
                } else if (newStatus === "DELIVERED") {
                  updateData.deliveredAt = new Date();
                  updateData.deliveredBy = actorId;

                  // ATOMIC FOLIO POSTING for DELIVERED
                  if (!order.folioItemId) {
                    let activeFolio;
                    if (order.customerType === "IN_HOUSE") {
                      const reservation = order.reservation;
                      if (!reservation)
                        throw new Error("IN_HOUSE order has no reservation");
                      activeFolio =
                        reservation.folios.length > 0
                          ? reservation.folios[0]
                          : await tx.folio.create({
                              data: {
                                reservationId: reservation.id,
                                propertyId: order.propertyId,
                                guestId: order.guestId,
                                folioNumber: `FOL-${Date.now()}`,
                                type: "ROOM",
                                status: "OPEN",
                                currency: order.currency,
                              },
                            });
                    } else if (order.customerType === "WALK_IN") {
                      const existingFolios = await tx.folio.findMany({
                        where: {
                          propertyId: order.propertyId,
                          guestId: order.guestId,
                          type: "WALK_IN",
                          status: "OPEN",
                        },
                        take: 1,
                      });
                      activeFolio =
                        existingFolios.length > 0
                          ? existingFolios[0]
                          : await tx.folio.create({
                              data: {
                                propertyId: order.propertyId,
                                guestId: order.guestId,
                                folioNumber: `FOL-${Date.now()}`,
                                type: "WALK_IN",
                                status: "OPEN",
                                currency: order.currency,
                              },
                            });
                    }

                    if (activeFolio && Number(order.totalAmount) > 0) {
                      const idempotencyKey = `${order.id}_DELIVERY_FOLIO_CHARGE`;
                      const existingCharge = await tx.folioItem.findFirst({
                        where: { posTransactionId: idempotencyKey },
                      });

                      let folioItem;
                      if (!existingCharge) {
                        folioItem = await tx.folioItem.create({
                          data: {
                            folioId: activeFolio.id,
                            businessDate: postingBusinessDate,
                            type: "CHARGE",
                            source: "LAUNDRY",
                            description: `Laundry Service - ${order.serviceType}`,
                            quantity: 1,
                            unitAmount: order.totalAmount,
                            amount: order.totalAmount,
                            currency: order.currency,
                            baseAmount: order.totalAmount,
                            postedBy: actorId,
                            posTransactionId: idempotencyKey,
                          },
                        });

                        await tx.folio.update({
                          where: { id: activeFolio.id },
                          data: {
                            totalCharges: { increment: order.totalAmount },
                            balance: { increment: order.totalAmount },
                          },
                        });

                        // GL Journal for Laundry Revenue
                        const guestLedgerAccountId = await GLMappingService.getGuestLedgerAccount(order.propertyId);
                        const laundryRevenueAccountId = await GLMappingService.getLaundryRevenueAccount(order.propertyId);

                        const existingJournal = await tx.journalEntry.findFirst({
                          where: { reference: idempotencyKey, propertyId: order.propertyId },
                        });

                        if (!existingJournal) {
                          await GeneralLedgerService.postJournal({ propertyIds: [order.propertyId] } as any, {
                            propertyId: order.propertyId,
                            entryDate: postingBusinessDate,
                            description: `Laundry Service - ${order.serviceType}`,
                            reference: idempotencyKey,
                            sourceModule: 'LAUNDRY',
                            lines: [
                              { accountId: guestLedgerAccountId, debit: Number(order.totalAmount), credit: 0, description: 'Guest Ledger (AR)' },
                              { accountId: laundryRevenueAccountId, debit: 0, credit: Number(order.totalAmount), description: 'Laundry Revenue' }
                            ]
                          }, tx);
                        }

                        await applyAvailableFolioCredit(tx, {
                          folioId: activeFolio.id,
                          propertyId: order.propertyId,
                          guestId: activeFolio.guestId,
                          reservationId: activeFolio.reservationId,
                          amount: Number(order.totalAmount),
                          currency: order.currency,
                          source: "LAUNDRY",
                          description: `Applied guest credit to Laundry Service - ${order.serviceType}`,
                          appliedBy: actorId,
                          operationKey: idempotencyKey,
                            businessDate: postingBusinessDate,
                        });
                      } else {
                        folioItem = existingCharge;
                      }
                      updateData.folioItemId = folioItem.id;
                    }
                  }
                }

                await tx.laundryOrder.update({
                  where: { id: aggregateId },
                  data: updateData,
                });

                await tx.laundryOrderStatusHistory.create({
                  data: {
                    laundryOrderId: aggregateId,
                    previousStatus: order.status,
                    newStatus: newStatus,
                    changedBy: actorId,
                    notes: `Status updated to ${newStatus} via offline sync`,
                  },
                });
              }
            }
          } else if (aggregateType === "COMPLIMENTARY_RECORD") {
            if (eventType === "COMPLIMENTARY_CREATED") {
              await tx.complimentaryRecord.create({
                data: {
                  id: aggregateId,
                  propertyId,
                  businessDate: payload.businessDate ? new Date(payload.businessDate) : authoritativeBusinessDate,
                  reference: payload.reference,
                  sourceModule: payload.sourceModule,
                  folioItemId: payload.folioItemId || null,
                  posOrderId: payload.posOrderId || null,
                  guestId: payload.guestId || null,
                  staffId: payload.staffId || null,
                  roomId: payload.roomId || null,
                  grossAmount: payload.grossAmount,
                  discountAmount: payload.discountAmount || 0,
                  complAmount: payload.complAmount,
                  netAmount: payload.netAmount,
                  amountPaid: payload.amountPaid || 0,
                  staffLiability: payload.staffLiability || 0,
                  complType: payload.complType,
                  reason: payload.reason,
                  notes: payload.notes || null,
                  operatorId: payload.operatorId,
                  approverId: payload.approverId || null,
                  status: payload.status || "PENDING_NIGHT_AUDIT",
                  operationId: payload.operationId || idempotencyKey,
                  deviceId: device.id,
                  createdAt: payload.createdAt ? new Date(payload.createdAt) : new Date(),
                }
              });
            } else if (eventType === "COMPLIMENTARY_VERIFIED") {
              await tx.complimentaryRecord.update({
                where: { id: aggregateId },
                data: {
                  status: "VERIFIED",
                  nightAuditorId: actorId,
                  verifiedAt: new Date()
                }
              });
            } else if (eventType === "COMPLIMENTARY_REJECTED") {
              await tx.complimentaryRecord.update({
                where: { id: aggregateId },
                data: {
                  status: "UNRESOLVED",
                  nightAuditorId: actorId,
                  rejectionReason: payload.rejectionReason
                }
              });
            } else if (eventType === "COMPLIMENTARY_RESOLVED") {
              await tx.complimentaryRecord.update({
                where: { id: aggregateId },
                data: {
                  status: payload.resolutionStatus || "ACCEPTED"
                }
              });
            }
          } else if (aggregateType === "STAFF_RECEIVABLE") {
            if (eventType === "RECEIVABLE_CREATED") {
              await tx.staffReceivable.create({
                data: {
                  id: aggregateId,
                  propertyId,
                  staffId: payload.staffId,
                  reference: payload.reference,
                  originalAmount: payload.originalAmount,
                  paidAmount: payload.paidAmount || 0,
                  outstanding: payload.outstanding || payload.originalAmount,
                  status: payload.status || "OUTSTANDING",
                  sourceId: payload.sourceId || null,
                  operationId: payload.operationId || idempotencyKey,
                  createdAt: payload.createdAt ? new Date(payload.createdAt) : new Date(),
                }
              });
            } else if (eventType === "RECEIVABLE_SETTLED") {
              await tx.staffReceivableSettlement.create({
                data: {
                  id: payload.settlementId,
                  receivableId: aggregateId,
                  amount: payload.amount,
                  method: payload.method,
                  paymentId: payload.paymentId || null,
                  payrollPeriodId: payload.payrollPeriodId || null,
                  payrollExportDate: payload.payrollExportDate ? new Date(payload.payrollExportDate) : null,
                  payrollReference: payload.payrollReference || null,
                  payrollStatus: payload.payrollStatus || "NOT_EXPORTED",
                  createdBy: actorId,
                  operationId: payload.operationId || idempotencyKey,
                  createdAt: payload.createdAt ? new Date(payload.createdAt) : new Date(),
                }
              });
              const rec = await tx.staffReceivable.findUnique({ where: { id: aggregateId } });
              if (rec) {
                const newPaid = Number(rec.paidAmount) + Number(payload.amount);
                const newOut = Number(rec.originalAmount) - newPaid;
                await tx.staffReceivable.update({
                  where: { id: aggregateId },
                  data: {
                    paidAmount: newPaid,
                    outstanding: newOut,
                    status: newOut <= 0 ? "PAID" : "PARTIAL"
                  }
                });
              }
            }
          } else if (aggregateType === "RESERVATION_ROOM") {
            if (eventType === "DISCOUNT_REQUESTED") {
              await reconcileOfflineRoomDiscount(tx, {
                propertyId,
                aggregateId,
                idempotencyKey,
                actorId,
                payload,
              });
            } else if (eventType === "COMPLIMENTARY_REQUESTED") {
              const beneficiaryType = payload.beneficiaryType === "STAFF" ? "STAFF" : "GUEST";
              const beneficiaryStaffId = beneficiaryType === "STAFF" ? await resolveBeneficiaryStaff(tx, payload.beneficiaryStaffId, propertyId) : null;
              const acknowledgedByStaffId = await resolveAcknowledgingStaff(tx, payload.acknowledgedByStaffId, propertyId);
              const reservationRoomId = payload.reservationRoomId || aggregateId;
              const resRoom = await tx.reservationRoom.findUnique({ where: { id: reservationRoomId }, include: { reservation: true } });
              if (!resRoom || resRoom.reservation.propertyId !== propertyId) {
                throw new Error(`DEPENDENCY_NOT_READY: Reservation room ${reservationRoomId} has not been created for this property yet`);
              }
              await tx.reservationRoom.update({
                where: { id: reservationRoomId },
                data: {
                  discountType: "COMPLIMENTARY",
                  discountAmount: payload.compType === "FULL"
                    ? Number(resRoom.rateAmount || payload.compAmount || 0)
                    : Number(payload.compAmount || 0),
                  discountApprovalId: `PENDING:${idempotencyKey}`,
                  discountReason: payload.reason || "Offline complimentary request",
                },
              });
              const complimentaryAmount = payload.compType === "FULL"
                ? Number(resRoom.rateAmount || payload.compAmount || 0)
                : Number(payload.compAmount || 0);
              await tx.complimentaryRecord.create({
                  data: {
                    propertyId,
                    businessDate: postingBusinessDate,
                    reference: `COMP_RES_${reservationRoomId}_${idempotencyKey}`,
                    sourceModule: "FRONT_DESK",
                    roomId: resRoom.roomId,
                    guestId: beneficiaryType === 'STAFF' ? null : resRoom.reservation?.primaryGuestId,
                    staffId: beneficiaryStaffId,
                    beneficiaryType,
                    settlementType: beneficiaryType === 'STAFF' && payload.settlementType === 'STAFF_PAY_LATER' ? 'STAFF_PAY_LATER' : 'DUTY_MANAGER',
                    staffLiability: beneficiaryType === 'STAFF' && payload.settlementType === 'STAFF_PAY_LATER' ? complimentaryAmount : 0,
                    acknowledgedByStaffId,
                    acknowledgedAt: new Date(occurredAt || Date.now()),
                    operatorId: staffOperatorId,
                    operationId: idempotencyKey,
                    grossAmount: complimentaryAmount,
                    complAmount: complimentaryAmount,
                    netAmount: 0,
                    complType: payload.compType === "FULL" ? "FULL" : "PARTIAL",
                    reason: payload.reason || "Offline complimentary request",
                    notes: JSON.stringify({
                      acknowledgedByStaffId: payload.acknowledgedByStaffId || null,
                      reservation: payload.reservation || null,
                    })
                  }
              });
            } else if (eventType === "DISCOUNT_APPLIED") {
              const resRoom = await tx.reservationRoom.findUnique({
                where: { id: aggregateId },
                include: { reservation: true }
              });
              if (!resRoom) {
                // Never acknowledge a discount that was not applied. The
                // reservation-create event may still be in the queue; the
                // desktop must retry this event after that dependency lands.
                throw new Error(
                  `DEPENDENCY_NOT_READY: Reservation room ${aggregateId} has not been created yet`,
                );
              }
              const acknowledgedByStaffId = await resolveAcknowledgingStaff(tx, payload.acknowledgedByStaffId, propertyId);

              // Create an ApprovalRequest so it appears in Night Audit
              // Variances. Use the event key, never Date.now(), so retries
              // cannot create duplicate approvals.
              const discountApproval = await tx.approvalRequest.upsert({
                where: { idempotencyKey: `disc_req_${idempotencyKey}` },
                create: {
                  propertyId,
                  type: "DISCOUNT",
                  status: "APPROVED",
                  executionStatus: "APPLIED",
                  requestedBy: actorId,
                  reviewedBy: isUuid(payload.approverId || payload.approvedByStaffId)
                    ? (payload.approverId || payload.approvedByStaffId)
                    : null,
                  reviewedAt: isUuid(payload.approverId || payload.approvedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                  beneficiaryType: payload.beneficiaryType || "GUEST",
                  beneficiaryGuestId: payload.beneficiaryGuestId || resRoom.reservation?.primaryGuestId || null,
                  beneficiaryStaffId: isUuid(payload.beneficiaryStaffId) ? payload.beneficiaryStaffId : null,
                  acknowledgedByStaffId,
                  acknowledgedAt: acknowledgedByStaffId ? new Date(occurredAt || Date.now()) : null,
                  amount: payload.discountAmount || payload.amount,
                  currency: resRoom.currency || "NGN",
                  reason: payload.reason || "Offline Room Discount",
                  details: payload,
                  idempotencyKey: `disc_req_${idempotencyKey}`
                },
                update: {
                  status: "APPROVED",
                  executionStatus: "APPLIED",
                  reviewedAt: new Date(),
                },
              });

              // Night Audit only applies reservation-room discounts linked to
              // an approved request. Keep the approval link on the room so a
              // synced discount is actually used for the room charge.
              await tx.reservationRoom.update({
                where: { id: aggregateId },
                data: {
                  discountType: payload.discountType,
                  discountAmount: payload.discountAmount || payload.amount,
                  discountPercent: payload.discountPercent || payload.percentage,
                  discountReason: payload.reason,
                  discountApprovalId: discountApproval.id,
                }
              });
            } else if (eventType === "COMPLIMENTARY_APPLIED") {
              const beneficiaryType = payload.beneficiaryType === "STAFF" ? "STAFF" : "GUEST";
              const beneficiaryStaffId = beneficiaryType === "STAFF" ? await resolveBeneficiaryStaff(tx, payload.beneficiaryStaffId, propertyId) : null;
              const resRoom = await tx.reservationRoom.findUnique({
                where: { id: aggregateId },
                include: { reservation: true }
              });
              if (resRoom) {
                const acknowledgedByStaffId = await resolveAcknowledgingStaff(tx, payload.acknowledgedByStaffId, propertyId);
                await tx.reservationRoom.update({
                  where: { id: aggregateId },
                  data: {
                    discountType: "COMPLIMENTARY",
                    discountAmount: payload.compAmount,
                    discountReason: payload.reason,
                  }
                });

                await tx.complimentaryRecord.create({
                  data: {
                    propertyId,
                    businessDate: postingBusinessDate,
                    reference: `COMP_RES_${aggregateId}_${Date.now()}`,
                    sourceModule: "FRONT_DESK",
                    roomId: resRoom.roomId,
                    guestId: beneficiaryType === 'STAFF' ? null : resRoom.reservation?.primaryGuestId,
                    staffId: beneficiaryStaffId,
                    beneficiaryType,
                    acknowledgedByStaffId,
                    acknowledgedAt: new Date(occurredAt || Date.now()),
                    operatorId: staffOperatorId,
                    operationId: idempotencyKey,
                    grossAmount: payload.compAmount,
                    complAmount: payload.compAmount,
                    netAmount: 0,
                    staffLiability: beneficiaryType === "STAFF" && payload.settlementType === "STAFF_PAY_LATER" ? payload.compAmount : 0,
                    complType: payload.compType === "FULL" ? "FULL" : "PARTIAL",
                    reason: payload.reason || "Complimentary Applied Offline"
                  }
                });
              }
            }
          } else if (aggregateType === "POS_VOID" && eventType === "CREATE") {
            const operationId = payload.operationId || payload.OperationId || idempotencyKey;
            const existingVoid = await tx.posVoid.findUnique({ where: { operationId } });
            if (!existingVoid) {
              const orderId = payload.orderId || payload.OrderId || aggregateId;
              const itemId = payload.orderItemId || payload.OrderItemId || payload.originalOrderItemId || null;
              const order = await tx.posOrder.findUnique({
                where: { id: orderId },
                include: { items: true },
              });
              if (!order) throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${orderId} has not reached the cloud yet`);

              const item = itemId ? order.items.find((candidate: any) => candidate.id === itemId) : null;
              if (itemId && !item) throw new Error(`POS order item ${itemId} was not found`);

              if (item && !item.voidReason) {
                await tx.posOrderItem.update({
                  where: { id: item.id },
                  data: {
                    voidReason: payload.reason || payload.Reason || 'Voided',
                    subtotal: 0,
                    total: 0,
                    taxAmount: 0,
                    unitPrice: 0,
                  },
                });
              }

              const remainingItems = await tx.posOrderItem.findMany({
                where: { orderId },
                select: { total: true, voidReason: true },
              });
              const orderTotal = remainingItems.reduce(
                (sum: number, candidate: any) => sum + Number(candidate.total || 0),
                0,
              );
              await tx.posOrder.update({
                where: { id: orderId },
                data: { subtotal: orderTotal, total: orderTotal, updatedAt: new Date() },
              });

              const allItemsVoided = remainingItems.length > 0 && remainingItems.every(
                (candidate: any) => candidate.voidReason || Number(candidate.total || 0) === 0,
              );
              if (allItemsVoided) {
                await InventoryService.restoreSale(orderId, actorId, `pos_void_restore_${operationId}`, tx);
              }

              await tx.posVoid.create({
                data: {
                  id: isUuid(payload.id || payload.Id) ? (payload.id || payload.Id) : randomUUID(),
                  orderId,
                  orderItemId: itemId,
                  replacedByItemId: payload.replacedByItemId || payload.ReplacedByItemId || null,
                  reason: payload.reason || payload.Reason || 'Voided',
                  authorizerId: isUuid(payload.approverId || payload.AuthorizerId)
                    ? (payload.approverId || payload.AuthorizerId)
                    : null,
                  operationId,
                  businessDate: order.businessDate,
                  deviceId: payload.deviceId || payload.DeviceId || device.id,
                },
              });
            }
          } else if (aggregateType === "POS_ORDER") {
            if (eventType === "DISCOUNT_REQUESTED") {
              throw new Error("POS_DISCOUNTS_DISABLED: POS discounts are only available from Front Desk");
              const order = await tx.posOrder.findUnique({ where: { id: aggregateId }, include: { folio: { select: { guestId: true } } } });
              if (order) {
                await tx.approvalRequest.upsert({
                  where: { idempotencyKey: `offline_discount:${idempotencyKey}` },
                  create: {
                    propertyId,
                    outletId: order!.outletId,
                    type: "DISCOUNT",
                    status: "PENDING",
                    executionStatus: "NOT_APPLIED",
                    requestedBy: actorId,
                    beneficiaryType: payload.beneficiaryType || "GUEST",
                    beneficiaryGuestId: payload.beneficiaryGuestId || order!.folio?.guestId || null,
                    beneficiaryStaffId: isUuid(payload.beneficiaryStaffId) ? payload.beneficiaryStaffId : null,
                    acknowledgedByStaffId: isUuid(payload.acknowledgedByStaffId) ? payload.acknowledgedByStaffId : null,
                    acknowledgedAt: isUuid(payload.acknowledgedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                    amount: payload.amount || payload.discountAmount || 0,
                    currency: "NGN",
                    reason: payload.reason || "Offline POS discount request",
                    details: payload,
                    snapshot: { ...payload, targetType: "POS_ORDER", orderId: aggregateId },
                    idempotencyKey: `offline_discount:${idempotencyKey}`
                  },
                  update: {},
                });
              }
            } else if (eventType === "POS_COMPLIMENTARY_REQUESTED") {
              const beneficiaryType = payload.beneficiaryType === "STAFF" ? "STAFF" : "GUEST";
              const beneficiaryStaffId = beneficiaryType === "STAFF" ? await resolveBeneficiaryStaff(tx, payload.beneficiaryStaffId, propertyId) : null;
              const order = await tx.posOrder.findUnique({ where: { id: aggregateId }, include: { folio: { select: { guestId: true } } } });
              if (order) {
                await tx.complimentaryRecord.create({
                  data: {
                    propertyId,
                    businessDate: order.businessDate || authoritativeBusinessDate,
                    reference: `COMP_POS_${aggregateId}_${id}`,
                    sourceModule: "POS",
                    posOrderId: aggregateId,
                    staffId: beneficiaryStaffId,
                    beneficiaryType,
                    acknowledgedByStaffId: isUuid(payload.acknowledgedByStaffId) ? payload.acknowledgedByStaffId : null,
                    acknowledgedAt: isUuid(payload.acknowledgedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                    operatorId: staffOperatorId,
                    operationId: idempotencyKey,
                    grossAmount: payload.compAmount || 0,
                    complAmount: payload.compAmount || 0,
                    netAmount: 0,
                    staffLiability: beneficiaryType === "STAFF" && payload.settlementType === "STAFF_PAY_LATER" ? payload.compAmount || 0 : 0,
                    complType: payload.compType === "FULL" ? "FULL" : "PARTIAL",
                    reason: payload.reason || "Offline POS complimentary request"
                  }
                });
              }
            } else if (eventType === "DISCOUNT_APPLIED") {
              throw new Error("POS_DISCOUNTS_DISABLED: POS discounts are only available from Front Desk");
              // Usually handled in POS sync, but Front Desk sync might receive it occasionally.
              const order = await tx.posOrder.findUnique({ where: { id: aggregateId }, include: { folio: { select: { guestId: true } } } });
              if (order) {
                const amount = Number(payload.amount || payload.discountAmount || 0);
                const percentage = Number(payload.discountPercent || payload.percentage || 0);
                const effectiveDiscount = amount > 0
                  ? amount
                  : Number(order!.subtotal || 0) * (percentage / 100);
                await tx.posOrder.update({
                  where: { id: aggregateId },
                  data: {
                    discount: effectiveDiscount,
                    total: Math.max(0, Number(order!.subtotal || 0) + Number(order!.serviceCharge || 0) + Number(order!.taxAmount || 0) - effectiveDiscount)
                  }
                });
                await tx.approvalRequest.upsert({
                  where: { idempotencyKey: `pos_disc_${aggregateId}_${idempotencyKey}` },
                  create: {
                    propertyId,
                    outletId: order!.outletId,
                    type: "DISCOUNT",
                    status: "APPROVED",
                    executionStatus: "APPLIED",
                    requestedBy: actorId,
                    reviewedBy: isUuid(payload.approverId || payload.approvedByStaffId)
                      ? (payload.approverId || payload.approvedByStaffId)
                      : null,
                    reviewedAt: isUuid(payload.approverId || payload.approvedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                    beneficiaryType: payload.beneficiaryType || "GUEST",
                    beneficiaryGuestId: payload.beneficiaryGuestId || order!.folio?.guestId || null,
                    beneficiaryStaffId: isUuid(payload.beneficiaryStaffId) ? payload.beneficiaryStaffId : null,
                    acknowledgedByStaffId: isUuid(payload.acknowledgedByStaffId) ? payload.acknowledgedByStaffId : null,
                    acknowledgedAt: isUuid(payload.acknowledgedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                    amount: effectiveDiscount,
                    currency: "NGN",
                    reason: payload.reason || "Offline POS Discount",
                    details: payload,
                    idempotencyKey: `pos_disc_${aggregateId}_${idempotencyKey}`
                  },
                  update: {
                    status: "APPROVED",
                    executionStatus: "APPLIED",
                    amount: effectiveDiscount,
                  },
                });
              }
            } else if (eventType === "POS_COMPLIMENTARY_APPLIED") {
              const beneficiaryType = payload.beneficiaryType === "STAFF" ? "STAFF" : "GUEST";
              const beneficiaryStaffId = beneficiaryType === "STAFF" ? await resolveBeneficiaryStaff(tx, payload.beneficiaryStaffId, propertyId) : null;
              const order = await tx.posOrder.findUnique({ where: { id: aggregateId } });
              if (order) {
                await tx.posOrder.update({
                  where: { id: aggregateId },
                  data: {
                    discount: { increment: payload.compAmount },
                    total: Math.max(0, Number(order.total || 0) - Number(payload.compAmount))
                  }
                });
                await tx.complimentaryRecord.create({
                  data: {
                    propertyId,
                    businessDate: order.businessDate || authoritativeBusinessDate,
                    reference: `COMP_POS_${aggregateId}_${Date.now()}`,
                    sourceModule: "POS",
                    posOrderId: aggregateId,
                    staffId: beneficiaryStaffId,
                    beneficiaryType,
                    acknowledgedByStaffId: isUuid(payload.acknowledgedByStaffId) ? payload.acknowledgedByStaffId : null,
                    acknowledgedAt: isUuid(payload.acknowledgedByStaffId) ? new Date(occurredAt || Date.now()) : null,
                    operatorId: staffOperatorId,
                    operationId: idempotencyKey,
                    grossAmount: payload.compAmount,
                    complAmount: payload.compAmount,
                    netAmount: 0,
                    staffLiability: beneficiaryType === "STAFF" && payload.settlementType === "STAFF_PAY_LATER" ? payload.compAmount : 0,
                    complType: payload.compType === "FULL" ? "FULL" : "PARTIAL",
                    reason: payload.reason || "POS Complimentary Offline"
                  }
                });
              }
            }
          } else {
            throw new Error(`Unknown eventType: ${eventType}`);
          }

          // 3. Save Immutable HotelEvent (Subject to unique constraint on aggregateVersion)
          await tx.hotelEvent.create({
            data: {
              id,
              idempotencyKey,
              propertyId,
              deviceId: device.id,
              operatorId: actorId,
              aggregateType,
              aggregateId,
              aggregateVersion: hotelEventAggregateVersion,
              eventType,
              occurredAt: new Date(occurredAt || Date.now()),
              sequence,
              payload,
            },
          });

          const affectsInventory = new Set([
            "CREATE", "WALK_IN", "CHECK_IN", "CHECK_OUT", "CANCEL", "NO_SHOW",
            "REINSTATE", "REASSIGN_ROOM", "EXTEND_STAY", "ROOM_STATUS_UPDATE",
          ]).has(eventType);
          if (resultStatus === "SYNCED" && affectsInventory && !otaInventoryQueued.has(propertyId)) {
            otaInventoryQueued.add(propertyId);
            otaSyncEventIds.push(...await queueBeds24InventorySync(tx, {
              propertyId,
              organizationId: property.organizationId,
              eventId: id,
              eventType,
            }));
          }
        });

        results.push({ id, status: resultStatus, idempotencyKey });

        // A manager may review a shift from an offline Front Desk terminal.
        // Publish the decision only after the sync transaction commits so the
        // offline Front Desk and POS queues never announce a rolled-back review.
        if (
          aggregateType === "FRONTDESK_SESSION" &&
          eventType === "FRONTDESK_SESSION_REVIEWED" &&
          property.organizationId
        ) {
          try {
            const decision = String(payload.decision || '').toUpperCase();
            if (decision === 'APPROVED' || decision === 'APPROVED_WITH_VARIANCE' || decision === 'REJECTED') {
              const reviewedSession = await prisma.frontdeskSession.findUnique({
                where: { id: aggregateId },
                select: { shiftReference: true, variance: true },
              });
              await emitShiftDecisionNotification({
                organizationId: property.organizationId,
                propertyId,
                shiftId: aggregateId,
                shiftType: 'FRONT_DESK',
                decision: (decision === 'REJECTED' ? 'RETURNED' : decision) as 'APPROVED' | 'RETURNED' | 'APPROVED_WITH_VARIANCE',
                shiftReference: reviewedSession?.shiftReference,
                variance: reviewedSession?.variance == null ? null : Number(reviewedSession.variance),
                notes: payload.notes || null,
                idempotencyKey: `offline_frontdesk_shift_decision_${idempotencyKey || id}`,
              });
            }
          } catch (notificationError) {
            console.error('[Frontdesk Sync] Shift notification failed', notificationError);
          }
        }

        // Post-transaction notifications for mobile hub parity
        if (aggregateType === "RESERVATION") {
          try {
            let notificationType = null;
            if (eventType === "CREATE" || eventType === "WALK_IN")
              notificationType = "NEW_RESERVATION";
            else if (eventType === "CHECK_IN") notificationType = "CHECK_IN";
            else if (eventType === "CHECK_OUT") notificationType = "CHECK_OUT";
            else if (eventType === "CANCEL") notificationType = "CANCEL";
            else if (eventType === "CHECKIN_BYPASS") notificationType = "CHECKIN_BYPASS_CREATED";

            if (notificationType && property.organizationId) {
              const eventId = idempotencyKey || id;
              await NotificationEngine.emit({
                type: notificationType,
                organizationId: property.organizationId,
                propertyId: property.id,
                entityType: "reservation",
                entityId: aggregateId,
                metadata: {
                  ...payload,
                  operatorName: "Sync Service",
                  businessDate: payload.businessDate || authoritativeBusinessDate?.toISOString() || new Date().toISOString()
                },
                idempotencyKey: `sync_${notificationType}_${eventId}`,
              });
            }
          } catch (notifErr) {
            console.error(
              `[Push Sync] Failed to emit notification for ${eventType}:`,
              notifErr,
            );
          }
        } else if (
          aggregateType === "FOLIO" &&
          (eventType === "POST_PAYMENT" || eventType === "ADVANCE_DEPOSIT")
        ) {
          try {
            if (property.organizationId) {
              const amount = Number(payload.amount);
              // The financial transaction has already committed. Notification
              // delivery is a post-commit side effect and must not hold the
              // sync response open until the desktop's 30-second timeout.
              await Promise.race([
                NotificationEngine.emit({
                  type: "PAYMENT_RECEIVED",
                  organizationId: property.organizationId,
                  propertyId: property.id,
                  entityType: "folio",
                  entityId: aggregateId,
                  metadata: {
                    amount: amount > 0 ? amount : -amount,
                    currency: payload.currency || "NGN",
                    method:
                      payload.method ||
                      (eventType === "ADVANCE_DEPOSIT" ? "TOP-UP" : "PAYMENT"),
                    operatorName: "Sync Service"
                  },
                  idempotencyKey: `sync_PAYMENT_${idempotencyKey || id}`,
                }),
                new Promise<void>(resolve => setTimeout(resolve, 1000)),
              ]);
            }
          } catch (notifErr) {
            console.error(
              `[Push Sync] Failed to emit notification for ${eventType}:`,
              notifErr,
            );
          }
        } else if (aggregateType === "COMPLIMENTARY_RECORD" && (eventType === "COMPLIMENTARY_CREATED" || eventType === "COMPLIMENTARY_APPLIED" || eventType === "COMPLIMENTARY_REQUESTED")) {
          try {
            if (property.organizationId) {
              await NotificationEngine.emit({
                type: "COMPLIMENTARY_RECORDED",
                organizationId: property.organizationId,
                propertyId: property.id,
                entityType: "complimentary",
                entityId: aggregateId,
                metadata: {
                  amount: Number(payload.grossAmount || payload.compAmount || 0),
                  currency: "NGN",
                  reason: payload.reason || "Offline Sync",
                  businessDate: payload.businessDate || authoritativeBusinessDate?.toISOString() || new Date().toISOString(),
                  operatorName: await (async () => {
                    if (actorId && isUuid(actorId)) {
                      const op = await prisma.staff.findFirst({ where: { OR: [{ userId: actorId }, { id: actorId }] }, select: { firstName: true, lastName: true } });
                      if (op) return `${op.firstName} ${op.lastName}`.trim();
                    }
                    return "System";
                  })(),
                  target: payload.guestId ? "Guest/Room" : "Order/Folio"
                },
                idempotencyKey: `sync_COMPL_${eventType}_${idempotencyKey || id}`,
              });
            }
          } catch (notifErr) {
            console.error(`[Push Sync] Failed to emit notification for ${eventType}:`, notifErr);
          }
        } else if (
          (aggregateType === "RESERVATION_ROOM" || aggregateType === "POS_ORDER") &&
          (eventType === "DISCOUNT_APPLIED" || eventType === "DISCOUNT_REQUESTED")
        ) {
          try {
            if (property.organizationId) {
              await NotificationEngine.emit({
                type: "DISCOUNT_APPLIED",
                organizationId: property.organizationId,
                propertyId: property.id,
                entityType: aggregateType === "POS_ORDER" ? "order" : "reservation",
                entityId: aggregateId,
                metadata: {
                  amount: Number(payload.amount || payload.discountAmount || 0),
                  percentage: payload.percentage || payload.discountPercent,
                  currency: "NGN",
                  reason: payload.reason || "Offline Sync",
                  businessDate: payload.businessDate || authoritativeBusinessDate?.toISOString() || new Date().toISOString(),
                  operatorName: await (async () => {
                    if (actorId && isUuid(actorId)) {
                      const op = await prisma.staff.findFirst({ where: { OR: [{ userId: actorId }, { id: actorId }] }, select: { firstName: true, lastName: true } });
                      if (op) return `${op.firstName} ${op.lastName}`.trim();
                    }
                    return "System";
                  })(),
                  target: aggregateType === "POS_ORDER" ? "POS Order" : "Reservation"
                },
                idempotencyKey: `sync_DISCOUNT_${eventType}_${idempotencyKey || id}`,
              });
            }
          } catch (notifErr) {
            console.error(`[Push Sync] Failed to emit notification for ${eventType}:`, notifErr);
          }
        }
      } catch (err: any) {
        if (err.message === "IDEMPOTENCY_DUPLICATE") {
          // The HotelEvent may have been persisted by an earlier attempt
          // before its approval side-effect completed. Reconcile the
          // side-effect before treating the event as a harmless duplicate.
          if (
            aggregateType === "RESERVATION_ROOM" &&
            eventType === "DISCOUNT_REQUESTED" &&
            err.existingEvent
          ) {
            try {
              await prisma.$transaction(async (tx: any) => {
                await reconcileOfflineRoomDiscount(tx, {
                  propertyId,
                  aggregateId: rawAggregateId,
                  idempotencyKey,
                  actorId: isUuid(err.existingEvent.operatorId)
                    ? err.existingEvent.operatorId
                    : device.id,
                  payload: (err.existingEvent.payload || {}) as Record<string, any>,
                });
              });
            } catch (reconciliationError: any) {
              console.error(
                `[sync/frontdesk-push] failed to reconcile duplicate discount ${idempotencyKey}:`,
                reconciliationError,
              );
              results.push({
                id,
                status: "FAILED",
                idempotencyKey,
                error: reconciliationError.message,
              });
              continue;
            }
          }

          // The duplicate marker may be reconstructed by Prisma/transaction
          // wrappers without carrying the original event object. A duplicate
          // is still safely idempotent in that case; only classify it as a
          // conflict when the relation is actually present.
          if (err.existingEvent?.syncConflict) {
            results.push({
              id,
              status: "CONFLICT",
              idempotencyKey,
              error: "Already flagged as conflict.",
            });
          } else {
            results.push({ id, status: "SYNCED", idempotencyKey });
          }
        } else if (isDependencyNotReadyError(err)) {
          // A dependent offline event must remain retryable until its parent
          // event is accepted. It is not a business rejection and must never
          // become a manager conflict/dead letter merely because the terminal
          // reconnected before the parent reservation reached the cloud.
          results.push({
            id,
            status: "RETRY",
            idempotencyKey,
            error: err.message,
          });
        } else if (
          (err.message === "CONCURRENCY_CONFLICT" || err.code === "P2002") &&
          !cloudWinsOperationalConflict(eventType)
        ) {
          // If the unique constraint violation is on idempotencyKey, treat it as a successful duplicate
            if (err.code === "P2002" && err.meta?.target && (
              (Array.isArray(err.meta.target) && err.meta.target.includes("idempotencyKey")) ||
              (typeof err.meta.target === "string" && err.meta.target.includes("idempotencyKey"))
            )) {
              console.log(`[sync/push] Handled P2002 idempotencyKey conflict as SYNCED for ${idempotencyKey}`);
              results.push({ id, status: "SYNCED", idempotencyKey });
              continue;
            }

            if (err.code === "P2002" && aggregateType === "RESERVATION" && eventType === "CREATE") {
              // A reservation CREATE can be retried after a timeout. If the
              // reservation ID is already present and its immutable identity
              // matches the edge payload, the first attempt succeeded and
              // only its response was lost. Treat it as idempotently synced.
              // Never auto-accept a same-ID, different-property or different-
              // guest reservation; that remains a manager-visible conflict.
              const existingReservation = await prisma.reservation.findUnique({
                where: { id: rawAggregateId },
                select: {
                  id: true,
                  propertyId: true,
                  primaryGuestId: true,
                  checkIn: true,
                  checkOut: true,
                },
              });
              const conflictPayload = JSON.parse(payloadJson || "{}");
              const payloadCheckIn = parseLocalDateString(
                conflictPayload.CheckInDate || conflictPayload.checkInDate || conflictPayload.checkIn,
              );
              const payloadCheckOut = parseLocalDateString(
                conflictPayload.CheckOutDate || conflictPayload.checkOutDate || conflictPayload.checkOut,
              );
              const payloadGuestId = conflictPayload.GuestId || conflictPayload.guestId;
              const reconciledConflictDates =
                payloadCheckIn && payloadCheckOut && payloadCheckOut > payloadCheckIn
                  ? reconcileOfflineReservationDates({
                      checkIn: payloadCheckIn,
                      checkOut: payloadCheckOut,
                      propertyBusinessDate: authoritativeBusinessDate,
                      isWalkIn: Boolean(conflictPayload.IsWalkIn ?? conflictPayload.isWalkIn),
                    })
                  : null;
              const datesMatch =
                (!payloadCheckIn || existingReservation?.checkIn.getTime() === payloadCheckIn.getTime()) &&
                (!payloadCheckOut || existingReservation?.checkOut.getTime() === payloadCheckOut.getTime());
              const reconciledDatesMatch =
                !!reconciledConflictDates &&
                existingReservation?.checkIn.getTime() === reconciledConflictDates.checkIn.getTime() &&
                existingReservation?.checkOut.getTime() === reconciledConflictDates.checkOut.getTime();
              const identityMatches = !!existingReservation &&
                existingReservation.propertyId === propertyId &&
                (!payloadGuestId || existingReservation.primaryGuestId === payloadGuestId) &&
                (datesMatch || reconciledDatesMatch);

              if (identityMatches) {
                results.push({
                  id,
                  status: "SYNCED",
                  idempotencyKey,
                  error: "ALREADY_APPLIED: reservation already exists with matching identity",
                });
                continue;
              }
            }

            if (err.code === "P2002") {
              console.warn(`[sync/push] P2002 error details for event ${id}:`, err.meta);
            }
            // If P2002, it means another thread inserted the same aggregateVersion for this aggregate.
            let expectedVersion = err.currentVersion || aggregateVersion;

            if (err.code === "P2002") {
              // Fetch the true actual version from DB to populate the conflict correctly
              try {
                if (aggregateType === "FOLIO") {
                  const parsed = JSON.parse(payloadJson || "{}");
                  const resolvedFolio = await resolveCloudFolioIdForEvent(prisma, {
                    aggregateId: rawAggregateId,
                    propertyId,
                    reservationId: parsed?.reservationId ?? parsed?.ReservationId,
                    corporateAccountId: parsed?.corporateAccountId ?? parsed?.CorporateAccountId,
                    accountId: parsed?.accountId ?? parsed?.AccountId,
                  });
                  if (resolvedFolio) expectedVersion = resolvedFolio.version;
                } else if (aggregateType === "RESERVATION") {
                  const r = await prisma.reservation.findUnique({
                    where: { id: rawAggregateId },
                  });
                  if (r) expectedVersion = r.version;
                }
              } catch (e) {}
            }
            // We must record the HotelEvent and SyncConflict outside the failed business transaction
            try {
              await prisma.$transaction(async (tx2) => {
                const parsedPayload = JSON.parse(payloadJson || "{}");
                const ev = await tx2.hotelEvent.upsert({
                  where: { id },
                  update: {
                    idempotencyKey,
                    payload: parsedPayload
                  },
                  create: {
                    id,
                    idempotencyKey,
                    propertyId,
                    deviceId: device.id,
                    operatorId: isUuid(operatorId) ? operatorId : device.id,
                    aggregateType,
                    aggregateId: rawAggregateId,
                    aggregateVersion,
                    eventType,
                    occurredAt: new Date(occurredAt || Date.now()),
                    sequence,
                    payload: parsedPayload,
                  },
                });

                await tx2.syncConflict.upsert({
                  where: { hotelEventId: ev.id },
                  update: {
                    expectedVersion: expectedVersion,
                    receivedVersion: aggregateVersion,
                    status: "PENDING"
                  },
                  create: {
                    propertyId,
                    hotelEventId: ev.id,
                    aggregateType,
                    aggregateId: rawAggregateId,
                    expectedVersion: expectedVersion,
                    receivedVersion: aggregateVersion,
                    conflictReason:
                      "Optimistic Concurrency Failure: Edge node operated on stale state.",
                    status: "PENDING",
                  },
                });
              });
              results.push({
                id,
                status: "CONFLICT",
                idempotencyKey,
                error: "Concurrency conflict. Manager resolution required.",
              });
            } catch (conflictErr: any) {
              console.error(
                `Error saving conflict for event ${id}:`,
                conflictErr,
              );
              results.push({
                id,
                status: "FAILED",
                idempotencyKey,
                error: "Failed to record conflict state.",
              });
            }
        } else if (
          (
            err.message === "CONCURRENCY_CONFLICT" ||
            err.code === "P2002" ||
            (
              aggregateType === "RESERVATION" &&
              (eventType === "EDIT" || eventType === "CANCEL") &&
              /checked[ -]?out|cancelled/i.test(String(err.message || ""))
            )
          ) &&
          cloudWinsOperationalConflict(eventType)
        ) {
          // The cloud is authoritative for operational projections. Preserve
          // the rejected edge event as resolved evidence, then let the next
          // pull replace the terminal state. Financial mutations deliberately
          // do not enter this branch.
          let expectedVersion = err.currentVersion || aggregateVersion;
          if (aggregateType === "RESERVATION") {
            const authoritativeReservation = await prisma.reservation.findUnique({
              where: { id: rawAggregateId, propertyId },
              select: { version: true },
            });
            if (authoritativeReservation) expectedVersion = authoritativeReservation.version;
          }
          try {
            await prisma.$transaction(async (tx2) => {
              const parsedPayload = JSON.parse(payloadJson || "{}");
              const ev = await tx2.hotelEvent.upsert({
                where: { id },
                update: { idempotencyKey, payload: parsedPayload },
                create: {
                  id,
                  idempotencyKey,
                  propertyId,
                  deviceId: device.id,
                  operatorId: isUuid(operatorId) ? operatorId : device.id,
                  aggregateType,
                  aggregateId: rawAggregateId,
                  aggregateVersion,
                  eventType,
                  occurredAt: new Date(occurredAt || Date.now()),
                  sequence,
                  payload: parsedPayload,
                },
              });
              await tx2.syncConflict.upsert({
                where: { hotelEventId: ev.id },
                update: {
                  expectedVersion,
                  receivedVersion: aggregateVersion,
                  conflictReason: "Cloud-authoritative operational state superseded stale offline mutation.",
                  status: "RESOLVED",
                  resolvedBy: isUuid(operatorId) ? operatorId : null,
                  resolvedAt: new Date(),
                  resolution: "CLOUD_WON_OPERATIONAL_STATE",
                },
                create: {
                  propertyId,
                  hotelEventId: ev.id,
                  aggregateType,
                  aggregateId: rawAggregateId,
                  expectedVersion,
                  receivedVersion: aggregateVersion,
                  conflictReason: "Cloud-authoritative operational state superseded stale offline mutation.",
                  status: "RESOLVED",
                  resolvedBy: isUuid(operatorId) ? operatorId : null,
                  resolvedAt: new Date(),
                  resolution: "CLOUD_WON_OPERATIONAL_STATE",
                },
              });
            });
            results.push({
              id,
              status: "CLOUD_WON",
              idempotencyKey,
              error: "Cloud state retained; the local operational change was superseded and will be refreshed.",
            });
          } catch (cloudResolutionError) {
            console.error(`Error recording cloud-authoritative resolution for event ${id}:`, cloudResolutionError);
            results.push({ id, status: "FAILED", idempotencyKey, error: "Failed to record cloud-authoritative resolution." });
          }
        } else if (
          aggregateType === "CITY_LEDGER" &&
          eventType === "GUEST_CREDIT_APPLICATION" &&
          ["INSUFFICIENT_CREDIT", "GUEST_CREDIT_NOT_AVAILABLE"].includes(err.message)
        ) {
          // A concurrent terminal consumed the credit. Return a conflict so
          // the desktop marks its optimistic local allocation CONFLICTED and
          // reverses the local payment mirror.
          results.push({
            id,
            status: "CONFLICT",
            idempotencyKey,
            error: err.message,
          });
        } else if (
          aggregateType === "CITY_LEDGER" &&
          eventType === "GUEST_CREDIT_REFUND_REQUESTED"
        ) {
          // Refund requests are approval workflows, not retryable financial
          // mutations. A rejected request must be surfaced to Front Desk and
          // must not remain indefinitely in local PENDING_APPROVAL state.
          results.push({
            id,
            status: "CONFLICT",
            idempotencyKey,
            error: err.message,
          });
        } else if (
          aggregateType === "FOLIO" &&
          eventType === "GUEST_CREDIT_TRANSFER" &&
          typeof err.message === "string" &&
          err.message.startsWith("GUEST_CREDIT_TRANSFER_IGNORED:")
        ) {
          // A stale desktop checkout can submit a transfer after the cloud folio
          // has already settled. This is a safe no-op, not a financial conflict:
          // there is no credit to allocate and no balance to reconcile.
          // Preserve the reason in the per-event result.  The desktop uses
          // this diagnostic to roll back its optimistic local credit mirror
          // when the transfer was only a safe no-op (for example, because the
          // authoritative cloud folio still had a positive balance).
          results.push({ id, status: "SYNCED", idempotencyKey, error: err.message });
        } else if (
          aggregateType === "FOLIO" &&
          eventType === "GUEST_CREDIT_TRANSFER" &&
          typeof err.message === "string" &&
          err.message.startsWith("GUEST_CREDIT_TRANSFER_REJECTED:")
        ) {
          // The edge event was based on stale local folio state. Preserve it as a
          // conflict for operator review; never manufacture a guest credit.
          results.push({
            id,
            status: "CONFLICT",
            idempotencyKey,
            error: err.message,
          });
        } else if (
          aggregateType === "FRONTDESK_SESSION" &&
          eventType === "FRONTDESK_SESSION_OPENED" &&
          typeof err.message === "string" &&
          err.message.startsWith("NIGHT_AUDIT_REQUIRED:")
        ) {
          // A multi-day stale offline session cannot be corrected silently.
          // Raise one manager review item per session so the Approval Center
          // can decide the accounting date, then write the event on retry.
          const recoveryPayload = (() => {
            try { return JSON.parse(payloadJson || "{}"); } catch { return {}; }
          })();
          const recoverySessionId = String(recoveryPayload.sessionId || recoveryPayload.SessionId || aggregateId);
          const requestedBusinessDate = new Date(recoveryPayload.businessDate ?? recoveryPayload.BusinessDate);
          const recoveryOpenedAt = new Date(occurredAt);
          const existingRecovery = await prisma.approvalRequest.findUnique({
            where: { idempotencyKey: `frontdesk-session-recovery:${recoverySessionId}` },
            select: { status: true, details: true },
          });
          if (existingRecovery?.status === "REJECTED") {
            // Rejection is a final management decision. Return a permanent
            // error so the terminal stops auto-retrying and shows the shift
            // for manual resolution instead of looping every cooldown.
            const rejectionComment = String((existingRecovery.details as any)?.rejectionComment || "").trim();
            results.push({
              id,
              status: "FAILED",
              idempotencyKey,
              error: `FRONTDESK_SESSION_RECOVERY_REJECTED:Manager rejected the offline shift recovery. Resolve the terminal shift manually before it can sync.${rejectionComment ? ` Reason: ${rejectionComment}` : ""} ${err.message.replace(/^NIGHT_AUDIT_REQUIRED:/, "")}`,
            });
          } else {
            try {
              await prisma.approvalRequest.upsert({
                where: { idempotencyKey: `frontdesk-session-recovery:${recoverySessionId}` },
                update: {},
                create: {
                  propertyId,
                  type: "FRONTDESK_SESSION_OPEN_RECOVERY",
                  status: "PENDING",
                  executionStatus: "NOT_APPLIED",
                  requestedBy: isUuid(operatorId) ? operatorId : device.id,
                  reason: err.message.replace(/^NIGHT_AUDIT_REQUIRED:/, ""),
                  idempotencyKey: `frontdesk-session-recovery:${recoverySessionId}`,
                  details: {
                    stage: "MANAGEMENT_REVIEW",
                    sessionId: recoverySessionId,
                    shiftReference: recoveryPayload.shiftReference ?? recoveryPayload.ShiftReference ?? null,
                    staffId: isUuid(recoveryPayload.staffId) ? recoveryPayload.staffId : null,
                    cashAccountId: recoveryPayload.cashAccountId ?? recoveryPayload.CashAccountId ?? null,
                    requestedBusinessDate: Number.isNaN(requestedBusinessDate.getTime()) ? null : requestedBusinessDate.toISOString().slice(0, 10),
                    openedAt: Number.isNaN(recoveryOpenedAt.getTime()) ? null : recoveryOpenedAt.toISOString(),
                    cloudBusinessDateAtRequest: (property.businessDate ?? authoritativeBusinessDate).toISOString().slice(0, 10),
                    source: "OFFLINE_FRONTDESK",
                    deviceId: device.id,
                  },
                },
              });
            } catch (recoveryError) {
              console.error(`[sync/frontdesk-push] failed to raise session recovery request for ${recoverySessionId}:`, recoveryError);
            }
            results.push({ id, status: "FAILED", idempotencyKey, error: err.message });
          }
        } else {
          console.error(`Error processing event ${id}:`, err);
          results.push({
            id,
            status: "FAILED",
            idempotencyKey,
            error: err.message,
          });
        }
      }
    }

    for (const syncEventId of otaSyncEventIds) {
      await QueuePublisher.scheduleOtaSync(syncEventId);
    }

    for (const result of results) {
      if (result.status !== 'SYNCED') continue;
      const syncedEvent = orderedEvents.find((event: any) => String(event.id) === String(result.id));
      if (!syncedEvent || syncedEvent.eventType === 'SUPPORT_SYNC_ERROR') continue;
      await resolveOfflineSyncTicket(prisma, {
        organizationId: property.organizationId,
        propertyId,
        channel: 'FRONTDESK',
        eventId: String(syncedEvent.id),
        eventType: syncedEvent.eventType,
        aggregateType: syncedEvent.aggregateType,
        aggregateId: String(syncedEvent.aggregateId),
      });
    }

    return NextResponse.json(
      {
        status: "SUCCESS",
        results,
      },
      { status: 200 },
    );
  } catch (error: any) {
    console.error(`[sync/frontdesk-push] request=${requestId} failed`, error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
