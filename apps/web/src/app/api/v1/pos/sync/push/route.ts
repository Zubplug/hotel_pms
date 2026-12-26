import { NextRequest, NextResponse } from "next/server";
import prisma from "@hotel-pms/db";
import type { PosOrderType } from "@hotel-pms/db";
import crypto, { randomUUID } from "crypto";
import { InventoryService } from "@/lib/inventory/InventoryService";
import { assertOfflineSessionOpenDate, isNightAuditCutoverActive } from "@/lib/night-audit-guard";
import { requireOrganizationContext } from "@/lib/organization-access";
import { PosPaymentAccountingService } from "@/lib/services/pos-payment-accounting-service";
import { BreakfastEntitlementService } from "@/lib/services/breakfast-entitlement-service";
import { NotificationEngine } from "@/lib/notification-engine";
import { getPropertyBusinessDate } from "@/lib/date-utils";
import { hasEntitlement } from "@/lib/auth/entitlement";
import { verifyDeviceCredential } from "@/lib/pos/device-credential";
import { resolveSelectedModifiers } from "@/lib/pos/modifier-validation";
import { calculatePosTotals } from "@/lib/finance/pos-tax";
import { sendOrderNotification, type CommerceNotificationEvent } from "@/lib/commerce/notifications";
import { createOfflineSyncTicket, resolveOfflineSyncTicket } from '@/lib/support/offline-sync-ticket';

function isOnlineCommerceOrder(order: { orderType?: unknown; notes?: string | null } | null | undefined) {
  return String(order?.orderType || '').toUpperCase() === 'ONLINE_WEB'
    || String(order?.notes || '').includes('[Online Order]');
}

async function reconcileOnlineCommerceStatus(event: any, payload: any) {
  if (event.aggregateType !== 'POS_ORDER') return;
  if (!['ORDER_UPDATED', 'ORDER_COMPLETED', 'ORDER_CLOSED'].includes(String(event.eventType))) return;

  const localStatus = String(
    payload.status || payload.Status ||
    (event.eventType === 'ORDER_COMPLETED' || event.eventType === 'ORDER_CLOSED' ? 'COMPLETED' : '')
  ).toUpperCase();
  const requestedCommerceStatus = String(payload.fulfillmentStatus || payload.FulfillmentStatus || payload.commerceStatus || payload.CommerceStatus || '').toUpperCase();
  const commerceStatus = ['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(requestedCommerceStatus)
    ? requestedCommerceStatus
    : localStatus === 'IN_SERVICE'
    ? 'PREPARING'
    : localStatus === 'READY'
      ? 'READY'
      : ['COMPLETED', 'CLOSED'].includes(localStatus)
        ? 'DELIVERED'
        : localStatus === 'CANCELLED' || localStatus === 'VOIDED'
          ? 'CANCELLED'
          : null;
  if (!commerceStatus) return;

  const order = await prisma.posOrder.findUnique({
    where: { id: event.aggregateId },
    select: { id: true, orderType: true, notes: true },
  });
  if (!order || !isOnlineCommerceOrder(order)) return;

  // The acknowledgement normally stores reportedPosOrderId. During the
  // narrow race where staff updates an order before that acknowledgement is
  // committed, recover the cloud order from the immutable order reference in
  // the local note instead of dropping the customer notification.
  const orderRef = order.notes?.match(/\[Online Order\]\s+([^|\s]+)/i)?.[1];

  const commerceOrder = await prisma.commerceOrder.findFirst({
    where: {
      OR: [
        { reportedPosOrderId: event.aggregateId },
        ...(orderRef ? [{ orderRef }] : []),
      ],
    },
    include: {
      customer: { select: { name: true, phone: true, email: true } },
      store: { select: { id: true, notifySmsEnabled: true, notifyEmailEnabled: true, termiiSenderName: true } },
    },
  });
  if (!commerceOrder || !commerceOrder.customer) return;
  if (commerceOrder.status === commerceStatus) return;

  const eventByStatus: Record<string, CommerceNotificationEvent> = {
    PREPARING: 'PREPARING',
    READY: 'READY',
    READY_FOR_PICKUP: 'READY_FOR_PICKUP',
    OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
    DELIVERED: 'DELIVERED',
    CANCELLED: 'CANCELLED',
  };
  await prisma.commerceOrder.update({
    where: { id: commerceOrder.id },
    data: {
      status: commerceStatus,
      ...(commerceStatus === 'DELIVERED' ? { deliveredNotifiedAt: new Date() } : {}),
    },
  });
  await sendOrderNotification({
    orderId: commerceOrder.id,
    storeId: commerceOrder.store.id,
    event: eventByStatus[commerceStatus],
    customer: {
      name: commerceOrder.customer.name,
      phone: commerceOrder.customer.phone,
      email: commerceOrder.customer.email ?? undefined,
    },
    store: {
      notifySmsEnabled: commerceOrder.store.notifySmsEnabled,
      notifyEmailEnabled: commerceOrder.store.notifyEmailEnabled,
      termiiSenderName: commerceOrder.store.termiiSenderName,
    },
  });
}

// Legacy desktop SyncEvents use operation IDs such as `op_<device>_<ticks>`,
// while HotelEvent.id is a PostgreSQL UUID. Keep the legacy ID as the
// idempotency key, but generate a separate UUID for the database primary key.
function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Recover a queued offline POS event whose original shift was closed before
 * the terminal reconnected. This is deliberately a shift-only recovery:
 * the event idempotency key, order id, payment id, and amount are never
 * changed. A new shift is created only after the cloud control plane confirms
 * that the property has rolled over, Night Audit is complete, and the
 * operator's previous shift was approved.
 */
async function recoverLockedPosShift(tx: any, input: {
  terminal: any;
  event: any;
  payload: any;
  incomingSessionId?: string | null;
  operatorId?: string | null;
  propertyId: string;
}) {
  const { terminal, event, payload, propertyId } = input;
  const operatorId = input.operatorId || (isUuid(event.operatorId) ? event.operatorId : null);
  const localSessionId = input.incomingSessionId || null;
  if (!operatorId || !localSessionId) {
    throw new Error('RETRYABLE_SHIFT_REOPEN:operator and original POS shift are required for automatic recovery');
  }

  const property = await tx.property.findUnique({
    where: { id: propertyId },
    select: { id: true, businessDate: true, timezone: true, auditStatus: true, settings: true },
  });
  if (!property?.businessDate) {
    throw new Error('RETRYABLE_SHIFT_REOPEN:property business date is not available');
  }

  // The push route already blocks an active cutover. Keep the explicit checks
  // here as well because this function may be reached after a retry and must
  // never create a shift during an incomplete rollover.
  const auditStatus = String(property.auditStatus || 'OPEN').toUpperCase();
  if (['IN_PROGRESS', 'POSTING', 'FAILED', 'PENDING', 'OVERDUE'].includes(auditStatus)) {
    throw new Error(`RETRYABLE_SHIFT_REOPEN:Night Audit is not complete (${auditStatus})`);
  }
  const currentPropertyDate = getPropertyBusinessDate(property.timezone || 'UTC');
  if (property.businessDate.toISOString().slice(0, 10) < currentPropertyDate.toISOString().slice(0, 10)) {
    throw new Error(`RETRYABLE_SHIFT_REOPEN:business date has not rolled over to ${currentPropertyDate.toISOString().slice(0, 10)}`);
  }

  const outlet = terminal.outletId
    ? await tx.posOutlet.findUnique({ where: { id: terminal.outletId }, select: { bankingModel: true } })
    : null;
  const bankingModel = String(outlet?.bankingModel || (property.settings as any)?.pos?.bankingModel || 'CENTRAL_CASHIER').toUpperCase();
  const bankType = bankingModel === 'SERVER_BANKING' ? 'SERVER' : bankingModel === 'STATION_BANKING' ? 'STATION' : 'CENTRAL';
  const outletId = terminal.outletId;
  const dayStart = new Date(property.businessDate);
  dayStart.setUTCHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

  const previous = await tx.posSession.findFirst({
    where: {
      propertyId,
      outletId,
      bankType,
      ...(bankType === 'SERVER'
        ? { primaryOperatorId: operatorId }
        : bankType === 'STATION'
          ? { deviceId: terminal.id, bankingModel: 'STATION_BANKING' }
          : { bankingModel: 'CENTRAL_CASHIER' }),
      status: { not: 'OPEN' },
    },
    orderBy: { openedAt: 'desc' },
    select: { id: true, approvalDecision: true, status: true, controlStatus: true },
  });
  const previousControlStatus = String(previous?.controlStatus || '').toUpperCase();
  const previousWasApproved = ['APPROVED', 'APPROVED_WITH_VARIANCE'].includes(
    String(previous?.approvalDecision || '').toUpperCase(),
  );
  const previousWasFinalized = [
    'APPROVED',
    'APPROVED_WITH_VARIANCE',
    'HANDOVER_PENDING',
    'DEPOSITED',
    'RECONCILED',
    'HANDED_OVER',
  ].includes(previousControlStatus);
  if (previous && !previousWasApproved && !previousWasFinalized) {
    throw new Error('RETRYABLE_SHIFT_REOPEN:previous POS shift is awaiting approval');
  }

  let session = await tx.posSession.findFirst({
    where: bankType === 'SERVER'
      ? { propertyId, outletId, primaryOperatorId: operatorId, bankType: 'SERVER', businessDate: { gte: dayStart, lt: dayEnd }, status: 'OPEN', controlStatus: 'OPEN' }
      : bankType === 'STATION'
        ? { propertyId, outletId, deviceId: terminal.id, bankType: 'STATION', bankingModel: 'STATION_BANKING', businessDate: { gte: dayStart, lt: dayEnd }, status: 'OPEN', controlStatus: 'OPEN' }
        : { propertyId, outletId, bankType: 'CENTRAL', bankingModel: 'CENTRAL_CASHIER', businessDate: { gte: dayStart, lt: dayEnd }, status: 'OPEN', controlStatus: 'OPEN' },
    orderBy: { openedAt: 'asc' },
  });

  if (!session) {
    session = await tx.posSession.create({
      data: {
        propertyId,
        outletId,
        // PosTerminal and PosDevice are separate control-plane records. Do
        // not put the terminal UUID into the PosSession.deviceId FK; the
        // session remains valid without a device link during recovery.
        deviceId: null,
        businessDate: property.businessDate,
        openingCash: 0,
        expectedCash: 0,
        openedBy: operatorId,
        primaryOperatorId: bankType !== 'CENTRAL' ? operatorId : null,
        bankingModel,
        bankType,
        status: 'OPEN',
        controlStatus: 'OPEN',
        reason: `Automatic offline recovery for queued POS event ${event.idempotencyKey}`,
      },
    });
  }

  // A recovered financial shift also needs the operator-session projection.
  // POS_SETTLEMENT and POS_CASH_MOVEMENT resolve their source session through
  // this table before writing the controlled ledger record. Reusing the
  // recovery shift ID keeps both projections linked without reopening or
  // mutating the original finalized shift.
  const recoveryOperatorSession = await tx.posOperatorSession.findUnique({
    where: { id: session.id },
  });
  if (!recoveryOperatorSession) {
    await tx.posOperatorSession.create({
      data: {
        id: session.id,
        terminalId: terminal.id,
        outletId,
        operatorId,
        status: 'ACTIVE',
        startedAt: new Date(event.occurredAt || Date.now()),
        lastActivityAt: new Date(event.occurredAt || Date.now()),
        deviceSessionId: localSessionId,
      },
    });
  }

  await tx.posSessionAlias.upsert({
    where: { localSessionId },
    create: { localSessionId, canonicalSessionId: session.id, propertyId, terminalId: terminal.id, operatorId },
    update: { canonicalSessionId: session.id, terminalId: terminal.id, operatorId },
  });

  payload.SessionId = session.id;
  payload.sessionId = session.id;
  event.sessionId = session.id;
  return session;
}

// Handle POS Sync Push supporting both Legacy SyncEvents and new HotelEvents
export async function POST(req: NextRequest) {
  const requestId = randomUUID();
  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      console.warn(`[sync/pos-push] request=${requestId} rejected missing bearer token`);
      return NextResponse.json({ error: "Missing or invalid authorization" }, { status: 401 });
    }
    const token = authHeader.substring(7);
    const body = await req.json();
    console.info(`[sync/pos-push] request=${requestId} received propertyId=${body.propertyId ?? "missing"} events=${Array.isArray(body.events) ? body.events.length : "invalid"}`);

    if (!body.events || !Array.isArray(body.events)) {
      console.warn(`[sync/pos-push] request=${requestId} rejected invalid events array`);
      return NextResponse.json({ error: "Invalid payload format" }, { status: 400 });
    }

    if (body.events.length === 0) {
      return NextResponse.json({ accepted: [], alreadyProcessed: [], rejected: [], conflicts: [], serverCursor: "seq_0", results: [] });
    }

    // Determine Property ID from terminal or payload. For simplicity, assume all events are from same terminal.
    // In legacy, terminalId is on the event. In new, deviceId is on the event.
    const firstEvent = body.events[0];
    const terminalId = firstEvent.terminalId || firstEvent.deviceId;
    
    if (!terminalId) {
       console.warn(`[sync/pos-push] request=${requestId} rejected missing terminal identity firstEvent=${firstEvent.operationId ?? firstEvent.id ?? "unknown"}`);
       return NextResponse.json({ error: "Missing terminal identity" }, { status: 400 });
    }

    const terminal = await prisma.posTerminal.findUnique({
      where: { id: terminalId },
      include: { outlet: { include: { property: true } } }
    });

    if (!terminal || terminal.registrationState !== 'REGISTERED') {
      console.warn(`[sync/pos-push] request=${requestId} rejected terminalId=${terminalId} found=${!!terminal} state=${terminal?.registrationState ?? "missing"}`);
      return NextResponse.json({ error: "Terminal inactive or unauthorized" }, { status: 403 });
    }
    if (!(await verifyDeviceCredential(token, terminal.deviceCredentialHash))) {
      return NextResponse.json({ error: "Invalid device token" }, { status: 401 });
    }
    
    const propertyId = terminal.outlet?.propertyId;
    const terminalProperty = terminal.outlet?.property;
    if (!propertyId || !terminalProperty) {
      console.warn(`[sync/pos-push] request=${requestId} rejected terminalId=${terminalId} has no property`);
      return NextResponse.json({ error: "Terminal not associated with a property" }, { status: 400 });
    }

    if (!(await hasEntitlement(terminal.organisationId, 'MODULE_PMS', propertyId))) {
      return NextResponse.json({ error: "Subscription expired or POS entitlement is unavailable" }, { status: 402 });
    }

    if (await isNightAuditCutoverActive(propertyId)) {
      return NextResponse.json({ error: "Night audit is in progress. POS synchronization is temporarily paused." }, { status: 409 });
    }

    console.info(`[sync/pos-push] request=${requestId} authorized terminalId=${terminal.id} propertyId=${propertyId} events=${body.events.length}`);

    const results: any[] = [];
    const accepted: string[] = [];
    const alreadyProcessed: string[] = [];
    const rejected: string[] = [];
    const conflicts: string[] = [];
    const blockedParentOrderIds = new Set<string>();
    let lastSequenceNumber = 0;

    // Desktop normally sends sequence order, but older clients can batch
    // events from multiple local writes. Enforce the causal order at the API
    // boundary so an order is materialized before its payment/completion.
    const orderedEvents = [...body.events].sort((a: any, b: any) =>
      Number(a.sequenceNumber ?? a.sequence ?? 0) - Number(b.sequenceNumber ?? b.sequence ?? 0)
    );

    for (const rawEvent of orderedEvents) {
      const isLegacy = !!rawEvent.operationId;
      
      // Compatibility Layer: Map Legacy SyncEvent to HotelEvent envelope
      const event = isLegacy ? {
        id: rawEvent.operationId,
        idempotencyKey: rawEvent.operationId,
        propertyId: propertyId,
        deviceId: rawEvent.terminalId,
        sessionId: rawEvent.sessionId,
        operatorId: rawEvent.operatorId,
        aggregateType: rawEvent.entityType,
        aggregateId: rawEvent.entityId,
        aggregateVersion: 1, // Legacy events don't have version tracking; assume 1 or fetch from DB
        eventType: rawEvent.operationType,
        occurredAt: rawEvent.createdAt,
        sequence: rawEvent.sequenceNumber,
        payloadJson: rawEvent.payloadJson
      } : {
        id: rawEvent.id,
        idempotencyKey: rawEvent.idempotencyKey,
        propertyId: rawEvent.propertyId || propertyId,
        deviceId: rawEvent.deviceId,
        sessionId: rawEvent.sessionId,
        operatorId: rawEvent.operatorId,
        aggregateType: rawEvent.aggregateType,
        aggregateId: rawEvent.aggregateId,
        aggregateVersion: rawEvent.aggregateVersion,
        eventType: rawEvent.eventType,
        occurredAt: rawEvent.occurredAt,
        sequence: rawEvent.sequence,
        payloadJson: typeof rawEvent.payload === 'string' ? rawEvent.payload : JSON.stringify(rawEvent.payload || {})
      };
      const hotelEventId = isUuid(event.id) ? event.id : randomUUID();
      // Legacy payloads may contain an operation ID in operatorId. Staff
      // foreign keys are UUIDs, so never pass an opaque legacy ID through.
      const operatorId = isUuid(event.operatorId) ? event.operatorId : null;
      if (!isUuid(event.aggregateId)) {
        rejected.push(event.id);
        results.push({ id: event.id, status: 'FAILED', idempotencyKey: event.idempotencyKey, error: 'Invalid POS aggregate ID; expected a UUID.' });
        continue;
      }

      try {
        const payload = typeof event.payloadJson === 'string' ? JSON.parse(event.payloadJson || '{}') : event.payloadJson;
        if (event.eventType === 'SUPPORT_SYNC_ERROR') {
          const failedEventType = String(payload.failedEventType || 'UNKNOWN');
          const failedAggregateType = String(payload.failedAggregateType || event.aggregateType);
          const failedAggregateId = String(payload.failedAggregateId || event.aggregateId);
          await createOfflineSyncTicket(prisma, {
            organizationId: terminal.organisationId,
            propertyId,
            deviceId: terminal.id,
            operatorId: event.operatorId,
            channel: 'POS',
            idempotencyKey: event.idempotencyKey,
            eventType: failedEventType,
            aggregateType: failedAggregateType,
            aggregateId: failedAggregateId,
            error: String(payload.error || 'Unknown offline synchronization error'),
            attemptCount: Number(payload.attemptCount || 0),
            occurredAt: payload.occurredAt || event.occurredAt,
          });
          const occurredAtDate = new Date(String(payload.occurredAt || event.occurredAt || ''));
          const confirmedEvent = await prisma.hotelEvent.findFirst({
            where: {
              propertyId,
              aggregateType: failedAggregateType,
              aggregateId: failedAggregateId,
              eventType: failedEventType,
              syncConflict: null,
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
              organizationId: terminal.organisationId,
              propertyId,
              channel: 'POS',
              eventId: confirmedEvent.id,
              eventType: failedEventType,
              aggregateType: failedAggregateType,
              aggregateId: failedAggregateId,
            });
          }
          accepted.push(event.id);
          results.push({ id: event.id, status: 'SYNCED', idempotencyKey: event.idempotencyKey, error: 'Support ticket created' });
          continue;
        }

        // Older desktop clients used generic CREATE/UPDATE operation names
        // while the server handlers use business event names. Canonicalize
        // by aggregate so those events are not merely recorded as synced
        // without materializing their financial records.
        if (isLegacy) {
          const legacyOperation = String(event.eventType || '').toUpperCase();
          if (event.aggregateType === 'POS_SETTLEMENT' && ['CREATE', 'UPDATE'].includes(legacyOperation)) {
            event.eventType = 'POS_SETTLEMENT';
          } else if ((event.aggregateType === 'POS_CASH_MOVEMENT' || event.aggregateType === 'CASH_MOVEMENT') && ['CREATE', 'UPDATE'].includes(legacyOperation)) {
            event.eventType = 'POS_CASH_MOVEMENT';
          } else if (event.aggregateType === 'POS_SESSION' && legacyOperation === 'UPDATE') {
            event.eventType = 'POS_SESSION_UPDATED';
          }
        }

        // A parent order can be permanently rejected by validation (for
        // example, an inactive modifier). Do not execute its payment,
        // completion, or item events in the same batch; those events cannot
        // succeed without a cloud parent and must not be reported as
        // retryable ORDER_NOT_FOUND failures.
        const dependentParentId = event.aggregateType === 'POS_ORDER'
          ? event.aggregateId
          : (payload.OrderId || payload.orderId || payload.PosOrderId || payload.posOrderId);
        if (typeof dependentParentId === 'string'
          && blockedParentOrderIds.has(dependentParentId)
          && !(event.aggregateType === 'POS_ORDER' && event.eventType === 'ORDER_CREATED')) {
          rejected.push(event.id);
          results.push({
            id: event.id,
            status: 'FAILED',
            idempotencyKey: event.idempotencyKey,
            error: `PARENT_ORDER_REJECTED: POS order ${dependentParentId} was rejected by cloud validation`,
          });
          continue;
        }
        
        // POS payment replay can include GL mapping, journal lines, audit-log
        // writes, inventory posting, and session updates. Prisma's default
        // 5-second interactive timeout is too short for that deliberate
        // atomic boundary, especially on Neon under normal contention.
        await prisma.$transaction(async (tx: any) => {
          // 1. Idempotency Check
          const existingEvent = await tx.hotelEvent.findUnique({ 
            where: { idempotencyKey: event.idempotencyKey },
            include: { syncConflict: true }
          });

          if (existingEvent) {
             const e = new Error('IDEMPOTENCY_DUPLICATE');
             (e as any).existingEvent = existingEvent;
             throw e;
          }

          // A terminal may have created a local shift while another terminal
          // already owned the active server shift. Resolve the local ID before
          // validating or materializing later offline orders.
          let incomingSessionId = payload.SessionId || payload.sessionId || payload.PosSessionId || payload.posSessionId || event.sessionId;
          if (incomingSessionId && event.eventType !== 'POS_SESSION_STARTED') {
            const alias = await tx.posSessionAlias.findUnique({ where: { localSessionId: incomingSessionId } });
            if (alias) {
              payload.SessionId = alias.canonicalSessionId;
              event.sessionId = alias.canonicalSessionId;
              // Session lifecycle events use the local session ID as their
              // aggregate ID. Translate that ID too, otherwise transactions
              // can sync successfully but the later offline close/submission
              // cannot find the canonical server session.
              if (event.aggregateType === 'POS_SESSION' || event.aggregateType === 'POS_OPERATOR_SESSION') {
                event.aggregateId = alias.canonicalSessionId;
              }
            }
          }

          // Offline transactions are accepted only while their server-side
          // POS shift is still OPEN. A terminal may have gone offline before
          // an auditor submitted the shift, so local state is not authoritative.
          const transactionEventTypes = new Set([
            'ORDER_CREATED', 'ORDER_UPDATED', 'ORDER_ITEMS_ADDED', 'ORDER_COMPLETED',
            'ORDER_CLOSED', 'ORDER_CHECK_SPLIT', 'ORDER_CHECKS_MERGED', 'ORDER_TABLE_TRANSFERRED', 'ORDER_MERGED', 'ORDER_SHIFT_CARRIED_FORWARD', 'CHECK_PAID', 'PAYMENT_RECORDED', 'PAYMENT_PENDING_APPROVAL',
            'POS_PAYMENT', 'POS_ORDER_ITEM', 'POS_KOT', 'POS_VOID', 'POS_CASH_MOVEMENT',
            'POS_SETTLEMENT',
            'CASH_MOVEMENT', 'REFUND_REQUESTED', 'DISCOUNT_APPLIED',
            'BREAKFAST_REDEEMED', 'BREAKFAST_REDEMPTION', 'POOL_ENTRY_CREATED', 'POOL_ENTRY_UPDATED', 'POOL_OPERATION'
          ]);
          if (transactionEventTypes.has(String(event.eventType))) {
            let sessionId = payload.SessionId || payload.sessionId || payload.PosSessionId || payload.posSessionId || event.sessionId;
            const orderId = payload.OrderId || payload.orderId || payload.kot?.OrderId || payload.kot?.orderId || (event.aggregateType === 'POS_ORDER' ? event.aggregateId : null);
            if (!sessionId && orderId) {
              const order = await tx.posOrder.findUnique({ where: { id: orderId }, select: { sessionId: true } });
              sessionId = order?.sessionId;
            }

            let currentSession = sessionId
              ? await tx.posSession.findUnique({
                  where: { id: sessionId },
                  select: { id: true, status: true, controlStatus: true },
                })
              : null;

            const shiftIsUnavailable = !currentSession
              || currentSession.status !== 'OPEN'
              || currentSession.controlStatus !== 'OPEN';

            if (shiftIsUnavailable) {
              // Ordinary offline POS transactions are allowed to remain in
              // the local ledger while disconnected. Once they reconnect,
              // recover them onto a fresh cloud-approved shift instead of
              // sending them to permanent manual review. The helper performs
              // the authoritative business-date, Night Audit, and previous
              // shift-approval checks inside this same transaction.
              // The alias key is a UUID. When a legacy event has no session,
              // use its stable order aggregate so all child events for that
              // order recover onto the same canonical shift.
              const recoverySessionId = sessionId
                || (isUuid(orderId) ? orderId : null)
                || (isUuid(event.aggregateId) ? event.aggregateId : null)
                || randomUUID();
              const recovered = await recoverLockedPosShift(tx, {
                terminal,
                event,
                payload,
                incomingSessionId: recoverySessionId,
                operatorId: operatorId
                  || (isUuid(payload.OperatorId) ? payload.OperatorId : null)
                  || (isUuid(payload.operatorId) ? payload.operatorId : null)
                  || (isUuid(payload.CreatedBy) ? payload.CreatedBy : null)
                  || (isUuid(payload.createdBy) ? payload.createdBy : null),
                propertyId,
              });
              sessionId = recovered.id;
              incomingSessionId = recovered.id;
              currentSession = recovered;
            }
            if (!sessionId) throw new Error('SHIFT_LOCKED: offline transaction has no POS shift');
            if (currentSession?.status === 'OPEN' && currentSession.controlStatus === 'PENDING_CLOUD_APPROVAL') {
              throw new Error('RETRYABLE_CLOUD_APPROVAL: POS shift is waiting for Cloud Night Audit approval');
            }
            if (!currentSession || currentSession.status !== 'OPEN' || currentSession.controlStatus !== 'OPEN') {
              throw new Error('SHIFT_LOCKED: POS shift is no longer open; open a new approved shift');
            }
          }
          
          // Legacy desktop SyncEvents do not carry aggregate versions. They
          // are already ordered by the terminal sequence, so do not apply the
          // newer OCC gate to them.
          const isCreationEvent = ['ORDER_CREATED', 'POS_SESSION_STARTED', 'POS_OPERATOR_SESSION_STARTED'].includes(event.eventType);
          let updatedCount = (isLegacy || isCreationEvent) ? 1 : 0;
          
          // 2. Lock & Verify OCC Version
          if (!isLegacy && !isCreationEvent) {
             if (event.aggregateType === 'POS_ORDER') {
               const res = await tx.posOrder.updateMany({
                 where: { id: event.aggregateId, version: event.aggregateVersion },
                 data: { version: { increment: 1 } }
               });
               updatedCount = res.count;
             } else if (event.aggregateType === 'POS_SESSION' || event.aggregateType === 'POS_OPERATOR_SESSION') {
               const res = await tx.posOperatorSession.updateMany({
                 where: { id: event.aggregateId, version: event.aggregateVersion },
                 data: { version: { increment: 1 } }
               });
               updatedCount = res.count;
             } else if (event.aggregateType === 'POS_CHECK') {
               const res = await tx.posCheck.updateMany({
                 where: { id: event.aggregateId, version: event.aggregateVersion },
                 data: { version: { increment: 1 } }
               });
               updatedCount = res.count;
             } else if (event.aggregateType === 'POS_SETTLEMENT' || event.aggregateType === 'POS_CASH_MOVEMENT' || event.aggregateType === 'CASH_MOVEMENT') {
               const sId = payload.SessionId || payload.sessionId || payload.PosSessionId || payload.posSessionId;
               if (sId) {
                  const res = await tx.posOperatorSession.updateMany({
                    where: { id: sId, version: event.aggregateVersion },
                    data: { version: { increment: 1 } }
                  });
                  updatedCount = res.count;
               } else {
                  updatedCount = 1;
               }
             } else {
               // For POS_PAYMENT, POS_ORDER_ITEM, POS_KOT the aggregate is usually the PosOrder. 
               // We map those to update the Order version.
               if (payload.OrderId || payload.orderId) {
                  const oId = payload.OrderId || payload.orderId;
                  const res = await tx.posOrder.updateMany({
                    where: { id: oId, version: event.aggregateVersion },
                    data: { version: { increment: 1 } }
                  });
                  updatedCount = res.count;
               } else {
                  // No OCC for this specific non-aggregate entity (e.g. unknown payload)
                  updatedCount = 1; 
               }
             }
          }

          if (updatedCount === 0) {
             let currentVersion = 1;
             if (event.aggregateType === 'POS_ORDER') {
                const o = await tx.posOrder.findUnique({ where: { id: event.aggregateId }});
                if (o) currentVersion = o.version;
             } else if (event.aggregateType === 'POS_SESSION' || event.aggregateType === 'POS_OPERATOR_SESSION') {
                const s = await tx.posOperatorSession.findUnique({ where: { id: event.aggregateId }});
                if (s) currentVersion = s.version;
             } else if (event.aggregateType === 'POS_CHECK') {
                const c = await tx.posCheck.findUnique({ where: { id: event.aggregateId }});
                if (c) currentVersion = c.version;
             } else if (event.aggregateType === 'POS_SETTLEMENT' || event.aggregateType === 'POS_CASH_MOVEMENT' || event.aggregateType === 'CASH_MOVEMENT') {
                const sId = payload.SessionId || payload.sessionId || payload.PosSessionId || payload.posSessionId;
                if (sId) {
                   const s = await tx.posOperatorSession.findUnique({ where: { id: sId }});
                   if (s) currentVersion = s.version;
                }
             } else if (payload.OrderId || payload.orderId) {
                const o = await tx.posOrder.findUnique({ where: { id: (payload.OrderId || payload.orderId) }});
                if (o) currentVersion = o.version;
             }
             const e = new Error('CONCURRENCY_CONFLICT');
             (e as any).currentVersion = currentVersion;
             throw e;
          }

          // 3. Apply Business Mutations
          if (event.eventType === 'POS_SESSION_STARTED') {
             const existingSession = await tx.posSession.findUnique({ where: { id: event.aggregateId }});
             if (!existingSession) {
                 const sessionOpenedAt = new Date(payload.OpenedAt || event.occurredAt);
                 const requestedBusinessDate = new Date(payload.BusinessDate || payload.businessDate || sessionOpenedAt);
                 const cloudBusinessDate = new Date(
                   terminalProperty.businessDate || getPropertyBusinessDate(terminalProperty.timezone),
                 );
                 const dayKey = (value: Date) => value.toISOString().slice(0, 10);
                 const requestedDay = dayKey(requestedBusinessDate);
                 const cloudDay = dayKey(cloudBusinessDate);
                 let sessionBusinessDate = requestedBusinessDate;
                 let businessDateWasReconciled = false;
                 const sessionBankType = payload.BankType || payload.bankType || 'SERVER';
                 const sessionBankingModel = payload.BankingModel || payload.bankingModel || 'SERVER_BANKING';
                 const sessionPropertyId = payload.PropertyId || payload.propertyId || terminal.propertyId;
                 const sessionOutletId = payload.OutletId || payload.outletId || terminal.outletId;
                 const sessionPrimaryOperatorId = isUuid(payload.PrimaryOperatorId) ? payload.PrimaryOperatorId : operatorId;
                 const cloudAuditStatus = String(terminalProperty.auditStatus || 'OPEN').toUpperCase();
                 const requiresCloudApproval = ['PENDING', 'FAILED', 'OVERDUE'].includes(cloudAuditStatus);
                 if (requestedDay < cloudDay) {
                   // The terminal opened while disconnected and is catching
                   // up after the cloud rolled the business date forward.
                   // Cloud owns accounting date assignment, so reconcile the
                   // session instead of dead-lettering the local operation.
                   sessionBusinessDate = cloudBusinessDate;
                   businessDateWasReconciled = true;
                 } else {
                   // Future-dated offline sessions remain controlled by the
                   // cloud and are returned as retryable audit/date errors.
                   assertOfflineSessionOpenDate({
                     propertyBusinessDate: cloudBusinessDate,
                     sessionBusinessDate: requestedBusinessDate,
                     occurredAt: sessionOpenedAt,
                     timezone: terminalProperty.timezone || 'Africa/Lagos',
                   });
                 }

                 // The partial unique index protects the database, but a
                 // read-then-create sequence can still race when two offline
                 // terminals reconnect together. Serialize this exact shift
                 // key so the second event can alias to the first session.
                 const sessionLockKey = [
                   sessionPropertyId,
                   sessionOutletId,
                   sessionPrimaryOperatorId || 'none',
                   sessionBusinessDate.toISOString().slice(0, 10),
                   sessionBankType,
                 ].join(':');
                 await tx.$executeRawUnsafe(
                   'SELECT pg_advisory_xact_lock(hashtext($1))',
                   sessionLockKey,
                 );

                 const existingOpenSession = await tx.posSession.findFirst({
                   where: sessionBankType === 'SERVER'
                     ? {
                         propertyId: sessionPropertyId,
                         outletId: sessionOutletId,
                         primaryOperatorId: sessionPrimaryOperatorId,
                         businessDate: sessionBusinessDate,
                         bankType: 'SERVER',
                         status: 'OPEN',
                       }
                     : sessionBankType === 'STATION'
                       ? {
                           propertyId: sessionPropertyId,
                           outletId: sessionOutletId,
                           deviceId: terminal.id,
                           businessDate: sessionBusinessDate,
                           bankType: 'STATION',
                           bankingModel: 'STATION_BANKING',
                           status: 'OPEN',
                         }
                       : {
                         propertyId: sessionPropertyId,
                         outletId: sessionOutletId,
                         businessDate: sessionBusinessDate,
                         bankType: 'CENTRAL',
                         bankingModel: 'CENTRAL_CASHIER',
                         status: 'OPEN',
                       },
                   orderBy: { openedAt: 'asc' },
                 });

                 if (existingOpenSession) {
                   await tx.posSessionAlias.upsert({
                     where: { localSessionId: event.aggregateId },
                     create: {
                       localSessionId: event.aggregateId,
                       canonicalSessionId: existingOpenSession.id,
                       propertyId: sessionPropertyId,
                       terminalId: terminal.id,
                       operatorId,
                     },
                     update: { canonicalSessionId: existingOpenSession.id, terminalId: terminal.id, operatorId },
                   });
                 } else {
                 // The desktop sends its local identifier string (e.g. dev_xxx) as DeviceId.
                 // PosSession.deviceId is a UUID FK — resolve it to the real PosDevice.id.
                 const rawDeviceId = payload.DeviceId || event.deviceId;
                 let resolvedDeviceId: string | null = null;

                 if (isUuid(rawDeviceId)) {
                   // Already a UUID — verify it exists
                   const devById = await tx.posDevice.findUnique({ where: { id: rawDeviceId }, select: { id: true } });
                   if (devById) resolvedDeviceId = devById.id;
                 }
                 if (!resolvedDeviceId && rawDeviceId) {
                   // Identifier string — look up by identifier
                   const devByIdent = await tx.posDevice.findUnique({ where: { identifier: String(rawDeviceId) }, select: { id: true } });
                   if (devByIdent) resolvedDeviceId = devByIdent.id;
                 }
                 // NOTE: deviceId is nullable on PosSession (schema: "Made optional to allow
                 // Cashier Takeovers across devices"). If the desktop sent an unresolvable
                 // identifier — e.g. a local SQLite ID not yet registered in production —
                 // we store null rather than guessing among multiple active devices on the
                 // same outlet (which would link the session to the wrong terminal).
                 // resolvedDeviceId remains null if neither lookup succeeded.

                 await tx.posSession.create({
                     data: {
                         id: event.aggregateId,
                         propertyId: sessionPropertyId,
                         outletId: sessionOutletId,
                         deviceId: resolvedDeviceId,
                         bankingModel: sessionBankingModel,
                         bankType: sessionBankType,
                         primaryOperatorId: sessionPrimaryOperatorId,
                         openedBy: isUuid(payload.UserId) ? payload.UserId : operatorId,
                         status: payload.Status || 'OPEN',
                         controlStatus: requiresCloudApproval ? 'PENDING_CLOUD_APPROVAL' : 'OPEN',
                         reason: businessDateWasReconciled
                           ? `Offline business date reconciled from ${requestedDay} to cloud date ${cloudDay}`
                           : requiresCloudApproval
                             ? `Waiting for Cloud Night Audit approval (${cloudAuditStatus})`
                             : (payload.Reason || payload.reason || undefined),
                         businessDate: sessionBusinessDate,
                         openingCash: payload.OpeningCash || 0,
                         expectedCash: payload.OpeningCash || 0,
                         openedAt: sessionOpenedAt
                     }
                 });
                 }
             }
             
             // Also create the Operator Session.
             // terminalId must be the PosTerminal UUID from the authenticated terminal context.
             const sessionAlias = await tx.posSessionAlias.findUnique({ where: { localSessionId: event.aggregateId } });
             const operatorSessionId = sessionAlias?.canonicalSessionId || event.aggregateId;
             const existingOpSession = await tx.posOperatorSession.findUnique({ where: { id: operatorSessionId }});
             if (!existingOpSession) {
                 await tx.posOperatorSession.create({
                     data: {
                         id: operatorSessionId,
                         terminalId: terminal.id, // Use the authenticated terminal UUID, not raw event.deviceId
                         outletId: terminal.outletId,
                         operatorId,
                         status: "ACTIVE",
                         startedAt: new Date(event.occurredAt)
                     }
                 });
             }
          }
          else if (event.eventType === 'POOL_OPERATION' || event.aggregateType === 'POOL_OPERATION') {
            const operation = payload.Data || payload.data || payload;
            const action = String(payload.Action || payload.action || operation.action || '').toLowerCase();
            const propertyId = event.propertyId;
            if (String(payload.PropertyId || payload.propertyId || propertyId) !== propertyId) throw new Error('POOL_OPERATION_PROPERTY_MISMATCH');
            const actorId = event.operatorId || null;
            if (action === 'safety_check') {
              await tx.poolSafetyCheck.create({ data: { id: String(operation.id || event.aggregateId), propertyId, facilityId: String(operation.facilityId), checkType: String(operation.checkType || 'OPENING'), status: String(operation.status || 'PASS'), chlorine: operation.chlorine == null ? undefined : Number(operation.chlorine), ph: operation.ph == null ? undefined : Number(operation.ph), notes: operation.notes ? String(operation.notes) : undefined, checkedBy: actorId } });
            } else if (action === 'incident') {
              await tx.poolIncident.create({ data: { id: String(operation.id || event.aggregateId), propertyId, facilityId: String(operation.facilityId), entryId: operation.entryId ? String(operation.entryId) : undefined, severity: String(operation.severity || 'LOW'), title: String(operation.title || 'Pool incident'), description: String(operation.description || ''), createdBy: actorId } });
            } else if (action === 'update_incident') {
              await tx.poolIncident.update({ where: { id: String(operation.id) }, data: { status: String(operation.status || 'OPEN'), resolvedAt: String(operation.status || '').toUpperCase() === 'RESOLVED' ? new Date() : undefined } });
            } else if (action === 'book_resource') {
              const resourceId = String(operation.resourceId || '');
              const startAt = new Date(operation.startAt);
              const endAt = new Date(operation.endAt);
              const resource = await tx.poolResource.findFirst({ where: { id: resourceId, propertyId, isActive: true } });
              if (!resource) throw new Error('RESOURCE_NOT_FOUND');
              const overlap = await tx.poolResourceBooking.findFirst({ where: { resourceId, status: { in: ['BOOKED', 'ACTIVE'] }, startAt: { lt: endAt }, endAt: { gt: startAt } } });
              if (overlap) throw new Error('RESOURCE_BOOKED');
              await tx.poolResourceBooking.create({ data: { id: String(operation.id || event.aggregateId), propertyId, resourceId, entryId: operation.entryId ? String(operation.entryId) : undefined, startAt, endAt, status: 'BOOKED', notes: operation.notes ? String(operation.notes) : undefined, createdBy: actorId } });
            } else if (action === 'update_booking') {
              await tx.poolResourceBooking.update({ where: { id: String(operation.id) }, data: { status: String(operation.status || 'BOOKED') } });
            } else if (action === 'update_resource') {
              await tx.poolResource.update({ where: { id: String(operation.id) }, data: { ...(operation.name !== undefined ? { name: String(operation.name).trim() } : {}), ...(operation.code !== undefined ? { code: String(operation.code).toUpperCase().trim() } : {}), ...(operation.type !== undefined ? { type: String(operation.type).toUpperCase() } : {}), ...(operation.status !== undefined ? { status: String(operation.status).toUpperCase() } : {}), ...(operation.isActive !== undefined ? { isActive: Boolean(operation.isActive) } : {}) } });
            } else if (action === 'configure_pass') {
              await tx.poolPassType.update({ where: { id: String(operation.passTypeId) }, data: { ...(operation.name !== undefined ? { name: String(operation.name).trim() } : {}), ...(operation.code !== undefined ? { code: String(operation.code).toUpperCase().trim() } : {}), ...(operation.guestClass !== undefined ? { guestClass: String(operation.guestClass).toUpperCase() } : {}), ...(operation.productId !== undefined ? { productId: operation.productId ? String(operation.productId) : null } : {}), ...(operation.price !== undefined ? { price: Number(operation.price) } : {}), ...(operation.currency !== undefined ? { currency: String(operation.currency).toUpperCase() } : {}), ...(operation.maxDuration !== undefined ? { maxDuration: Number(operation.maxDuration) } : {}), ...(operation.isComplimentary !== undefined ? { isComplimentary: Boolean(operation.isComplimentary) } : {}), ...(operation.isActive !== undefined ? { isActive: Boolean(operation.isActive) } : {}) } });
            } else if (action === 'create_pass') {
              await tx.poolPassType.create({ data: { id: String(operation.id || event.aggregateId), propertyId, facilityId: String(operation.facilityId), name: String(operation.name || 'Pool pass'), code: String(operation.code || `PASS-${event.aggregateId.slice(0, 6)}`).toUpperCase(), guestClass: String(operation.guestClass || 'ADULT'), price: Number(operation.price || 0), currency: String(operation.currency || 'NGN'), maxDuration: Number(operation.maxDuration || 480), isComplimentary: Boolean(operation.isComplimentary), isActive: operation.isActive !== false } });
            } else if (action === 'create_resource') {
              await tx.poolResource.create({ data: { id: String(operation.id || event.aggregateId), propertyId, facilityId: String(operation.facilityId), name: String(operation.name || 'Pool resource'), code: String(operation.code || `RESOURCE-${event.aggregateId.slice(0, 6)}`).toUpperCase(), type: String(operation.type || 'LOUNGER'), status: String(operation.status || 'AVAILABLE'), isActive: operation.isActive !== false } });
            } else if (action === 'update_facility') {
              await tx.poolFacility.update({ where: { id: String(operation.facilityId) }, data: { name: operation.name == null ? undefined : String(operation.name), code: operation.code == null ? undefined : String(operation.code).toUpperCase(), capacity: operation.capacity == null ? undefined : Number(operation.capacity), status: operation.status == null ? undefined : String(operation.status) } });
            } else {
              throw new Error('POOL_OPERATION_UNSUPPORTED');
            }
          }
          else if (event.eventType === 'POOL_ENTRY_CREATED' || (event.aggregateType === 'POOL_ENTRY' && event.eventType !== 'POOL_ENTRY_UPDATED')) {
             const existingEntry = await tx.poolEntry.findUnique({ where: { id: event.aggregateId } });
             if (!existingEntry) {
               const facilityId = payload.FacilityId || payload.facilityId;
               const passTypeId = payload.PassTypeId || payload.passTypeId;
               const entryDate = new Date(payload.EntryDate || payload.entryDate || event.occurredAt);
               const entryDayStart = new Date(Date.UTC(entryDate.getUTCFullYear(), entryDate.getUTCMonth(), entryDate.getUTCDate()));
               const entryDayEnd = new Date(entryDayStart);
               entryDayEnd.setUTCDate(entryDayEnd.getUTCDate() + 1);
               const guestCount = Math.max(1, Number(payload.GuestCount || payload.guestCount || 1));
               const facility = await tx.poolFacility.findFirst({ where: { id: facilityId, propertyId: event.propertyId, isActive: true } });
               const passType = await tx.poolPassType.findFirst({ where: { id: passTypeId, facilityId, propertyId: event.propertyId, isActive: true } });
               if (!facility || !passType) throw new Error('POOL_CONFIGURATION_NOT_FOUND');
               await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${facilityId}:${entryDate.toISOString().slice(0, 10)}`}, 0))`;
               const active = await tx.poolEntry.aggregate({ where: { propertyId: event.propertyId, facilityId, status: 'ACTIVE', entryDate: { gte: entryDayStart, lt: entryDayEnd } }, _sum: { guestCount: true } });
               if (Number(active._sum.guestCount || 0) + guestCount > facility.capacity) throw new Error('POOL_CAPACITY_EXCEEDED');
               await tx.poolEntry.create({ data: {
                 id: event.aggregateId,
                 propertyId: event.propertyId,
                 facilityId,
                 passTypeId,
                 guestId: payload.GuestId || payload.guestId || null,
                 reservationId: payload.ReservationId || payload.reservationId || null,
                 folioId: payload.FolioId || payload.folioId || null,
                 posOrderId: payload.PosOrderId || payload.posOrderId || null,
                 entryNumber: payload.EntryNumber || payload.entryNumber || `POOL-SYNC-${event.aggregateId.slice(0, 8).toUpperCase()}`,
                 identifier: payload.Identifier || payload.identifier || null,
                 status: payload.Status || payload.status || 'ACTIVE',
                 entryDate,
                 admittedAt: payload.AdmittedAt || payload.admittedAt ? new Date(payload.AdmittedAt || payload.admittedAt) : new Date(event.occurredAt),
                 guestCount,
                 waiverAccepted: Boolean(payload.WaiverAccepted ?? payload.waiverAccepted),
                 operationId: payload.OperationId || payload.operationId || event.idempotencyKey,
                 deviceId: event.deviceId,
                 createdBy: event.operatorId || null,
                 checkedInBy: event.operatorId || null,
               } });
             }
          }
          else if (event.eventType === 'POOL_ENTRY_UPDATED') {
            const entry = await tx.poolEntry.findFirst({ where: { id: event.aggregateId, propertyId: event.propertyId }, include: { facility: true } });
            if (!entry) throw new Error('POOL_ENTRY_NOT_FOUND');
            const nextStatus = String(payload.Status || payload.status || '').toUpperCase();
            if (!['RESERVED', 'ACTIVE', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) throw new Error('POOL_ENTRY_STATUS_INVALID');
            if (nextStatus === 'ACTIVE' && entry.status !== 'ACTIVE') {
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${entry.facilityId}:${entry.entryDate.toISOString().slice(0, 10)}`}, 0))`;
              const active = await tx.poolEntry.aggregate({ where: { propertyId: event.propertyId, facilityId: entry.facilityId, status: 'ACTIVE', id: { not: entry.id } }, _sum: { guestCount: true } });
              if (Number(active._sum.guestCount || 0) + entry.guestCount > entry.facility.capacity) throw new Error('POOL_CAPACITY_EXCEEDED');
            }
            const updateData: any = { status: nextStatus };
            if (payload.AdmittedAt || payload.admittedAt) updateData.admittedAt = new Date(payload.AdmittedAt || payload.admittedAt);
            if (payload.ExitedAt || payload.exitedAt) updateData.exitedAt = new Date(payload.ExitedAt || payload.exitedAt);
            if (nextStatus === 'COMPLETED' && !updateData.exitedAt) updateData.exitedAt = new Date(event.occurredAt);
            if (nextStatus === 'ACTIVE' && !updateData.admittedAt) updateData.admittedAt = new Date(event.occurredAt);
            await tx.poolEntry.update({ where: { id: entry.id }, data: updateData });
          }
          else if (event.eventType === 'ORDER_CREATED') {
             const existingOrder = await tx.posOrder.findUnique({ where: { id: event.aggregateId }});
             if (!existingOrder) {
                 const tableId = payload.TableId || null;
                 
                 // If the order has a table, try to occupy it atomically
                 if (tableId) {
                     const updateResult = await tx.posTable.updateMany({
                         where: {
                             id: tableId,
                             OR: [
                                 { currentOrderId: null },
                                 { currentOrderId: event.aggregateId }
                             ]
                         },
                         data: { currentOrderId: event.aggregateId }
                     });
                     
                     if (updateResult.count === 0) {
                         // Table is already occupied by someone else! Conflict.
                         await tx.syncConflict.create({
                             data: { propertyId,
                                 aggregateType: 'POS_ORDER',
                                 aggregateId: event.aggregateId,
                                 conflictReason: `Table ${tableId} is already occupied by another order.`,
                                 localData: payload,
                                 cloudData: {},
                                 status: 'PENDING'
                             }
                         });
                         // We must throw to trigger the CONFLICT state in the desktop's sync engine
                         const e = new Error('CONCURRENCY_CONFLICT');
                         (e as any).currentVersion = event.aggregateVersion;
                         throw e;
                     }
                 }
                 
                 const orderItems = payload.Items || payload.items || [];
                 const orderProductIds = orderItems.map((item: any) => item.ProductId || item.productId).filter(Boolean);
                 const orderProducts = orderProductIds.length
                   ? await tx.posProduct.findMany({
                       where: { id: { in: orderProductIds }, propertyId },
                       select: {
                       id: true,
                       name: true,
                       taxRate: true,
                       taxTreatment: true,
                         modifiers: {
                           select: { id: true, name: true, price: true, isActive: true, stockItemId: true, quantity: true, unitOfMeasure: true, groupName: true, groupRequired: true, groupMaxSelect: true },
                         },
                       },
                     })
                   : [];
                 const orderProductMap = new Map(orderProducts.map((product: any) => [product.id, product]));
                 const normalizedOrderItems = orderItems.map((item: any) => {
                   const product = orderProductMap.get(item.ProductId || item.productId);
                   return product
                     ? { ...item, resolvedModifiers: resolveSelectedModifiers(product, item.Modifiers || item.modifiers) }
                     : { ...item, resolvedModifiers: [] };
                 });
                 const sessionId = isUuid(payload.SessionId) ? payload.SessionId : null;
                 const linkedSession = sessionId
                   ? await tx.posSession.findUnique({
                       where: { id: sessionId },
                       select: { id: true, propertyId: true, outletId: true, businessDate: true, status: true }
                     })
                   : null;
                 if (linkedSession && linkedSession.propertyId !== propertyId) {
                     throw new Error(`POS session ${sessionId} belongs to a different property`);
                 }
                 // The cloud must not trust a stale BusinessDate from an
                 // offline terminal. A valid session owns the date; otherwise
                 // fall back to the property's current business date.
                 const propertyDate = await tx.property.findUnique({
                   where: { id: propertyId },
                   select: { businessDate: true }
                 });
                 const authoritativeBusinessDate = linkedSession?.businessDate ?? propertyDate?.businessDate ?? new Date();
                 const cloudOutletId = linkedSession?.outletId || payload.OutletId || terminal.outletId;
                 const outletPolicy = await tx.posOutlet.findUnique({
                   where: { id: cloudOutletId },
                   select: { propertyId: true, taxMode: true, serviceChargeRate: true, roomServiceFee: true },
                 });
                 if (!outletPolicy || outletPolicy.propertyId !== propertyId) throw new Error('POS_OUTLET_NOT_FOUND');
                 const syncTaxMode = String((outletPolicy as any).taxMode || 'INCLUSIVE').toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE';
                 const requestedOrderType = String(payload.OrderType || payload.orderType || 'TABLE').toUpperCase();
                 const cloudOrderType: PosOrderType = ['TABLE', 'WALK_IN', 'ROOM_SERVICE', 'TAKEAWAY', 'BAR', 'ONLINE_WEB'].includes(requestedOrderType)
                   ? requestedOrderType as PosOrderType
                   : 'TAKEAWAY';
                 const roomServiceFee = cloudOrderType === 'ROOM_SERVICE'
                   ? Number((outletPolicy as any).roomServiceFee || 0)
                   : 0;
                 const serverTotals = calculatePosTotals(
                   normalizedOrderItems.map((item: any) => {
                     const product: any = orderProductMap.get(item.ProductId || item.productId);
                     return {
                       quantity: Number(item.Quantity ?? item.quantity ?? 0),
                       unitPrice: Number(item.UnitPrice ?? item.unitPrice ?? 0),
                       taxRate: Number(product?.taxRate || 0),
                       taxTreatment: product?.taxTreatment,
                     };
                   }),
                   syncTaxMode,
                   Number((outletPolicy as any).serviceChargeRate || 0),
                   roomServiceFee,
                 );
                 const createdOrder = await tx.posOrder.create({
                     data: {
                         id: event.aggregateId,
                         propertyId: propertyId,
                         outletId: cloudOutletId,
                         sessionId: linkedSession?.id || sessionId,
                         orderNumber: payload.OrderNumber || `ORD-${event.aggregateId.split('-')[0].toUpperCase()}`,
                         status: payload.Status || 'SUBMITTED',
                         paymentStatus: ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUNDED'].includes(String(payload.PaymentStatus || payload.paymentStatus || '').toUpperCase())
                           ? String(payload.PaymentStatus || payload.paymentStatus).toUpperCase()
                           : 'UNPAID',
                         subtotal: serverTotals.subtotal,
                         taxAmount: serverTotals.taxAmount,
                         serviceCharge: serverTotals.serviceCharge,
                         roomServiceFee,
                         total: serverTotals.total,
                         // ONLINE_WEB is a first-class cloud type as well as the
                         // local desktop marker, so reconciliation and reporting
                         // can identify online orders without overloading TAKEAWAY.
                         orderType: cloudOrderType,
                         notes: payload.Notes || payload.notes || (requestedOrderType === 'ONLINE_WEB' ? '[Online Order]' : null),
                         tableId: tableId,
                         businessDate: authoritativeBusinessDate,
                         serverStaffId: operatorId,
                         createdAt: new Date(event.occurredAt),
                         items: {
                           create: normalizedOrderItems.map((item: any, index: number) => ({
                             id: item.Id || item.id || crypto.randomUUID(),
                             productId: item.ProductId || item.productId || null,
                             productName: item.ProductName || item.productName || 'POS item',
                             quantity: Number(item.Quantity ?? item.quantity ?? 0),
                             unitPrice: Number(item.UnitPrice ?? item.unitPrice ?? 0),
                             subtotal: serverTotals.lines[index].subtotal,
                             taxRate: serverTotals.lines[index].taxRate,
                             taxAmount: serverTotals.lines[index].taxAmount,
                             total: serverTotals.lines[index].total,
                             course: item.Course ?? item.course ?? null,
                             kitchenStatus: item.KitchenStatus || item.kitchenStatus || 'PENDING',
                             modifiers: item.resolvedModifiers.length
                               ? { create: item.resolvedModifiers }
                               : undefined,
                           }))
                         }
                     },
                     include: { items: { include: { modifiers: true } } }
                 });

                 // Desktop ORDER_CREATED carries its KOTs inside the order
                 // payload. Preserve each station when materializing them in
                 // the cloud production queue.
                 const orderKots = payload.Kots || payload.kots || [];
                 for (const kot of orderKots) {
                   const itemIds = JSON.parse(kot.ItemIdsJson || kot.itemIdsJson || '[]');
                   const station = String(kot.ProductionStation || kot.productionStation || 'KITCHEN').toUpperCase();
                   const batchItems = createdOrder.items.filter((item: any) => itemIds.includes(item.id));
                   await tx.posProductionBatch.create({
                     data: {
                       id: kot.Id || kot.id || crypto.randomUUID(),
                       orderId: event.aggregateId,
                       batchNumber: 1,
                       station,
                       status: 'PENDING',
                       firedAt: new Date(kot.FiredAt || kot.firedAt || event.occurredAt),
                       firedByStaffId: operatorId,
                       items: {
                         create: batchItems.map((item: any) => ({
                           orderItemId: item.id,
                           productName: item.productName,
                           quantity: item.quantity,
                           modifiers: item.modifiers?.map((modifier: any) => ({ name: modifier.name, price: Number(modifier.price || 0) })) || [],
                           course: item.course,
                         }))
                       }
                     }
                   });
                 }
                 }
             }
          else if (event.eventType === 'ORDER_CHECK_SPLIT') {
              const orderId = payload.orderId || payload.OrderId || event.aggregateId;
              const order = await tx.posOrder.findUnique({
                  where: { id: orderId },
                  select: { id: true, propertyId: true }
              });
              if (!order) {
                  throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${orderId} has not reached the cloud yet`);
              }

              const checkPayload = payload.check || payload.Check;
              if (!checkPayload) throw new Error('INVALID_CHECK_SPLIT: check details are required');
              const checkId = checkPayload.id || checkPayload.Id;
              if (!checkId) throw new Error('INVALID_CHECK_SPLIT: check id is required');
              const itemIds = payload.itemIds || payload.ItemIds || [];
              if (!Array.isArray(itemIds) || itemIds.length === 0) {
                  throw new Error('INVALID_CHECK_SPLIT: at least one item is required');
              }

              const items = await tx.posOrderItem.findMany({
                  where: { id: { in: itemIds }, orderId },
                  select: { id: true, checkId: true },
              });
              if (items.length !== itemIds.length) {
                  throw new Error('INVALID_CHECK_SPLIT: one or more items do not belong to this order');
              }
              const paidCheckIds = items.map((item: any) => item.checkId).filter(Boolean);
              if (paidCheckIds.length) {
                  const paidCheck = await tx.posCheck.findFirst({
                      where: { id: { in: paidCheckIds }, status: 'PAID' },
                      select: { id: true },
                  });
                  if (paidCheck) throw new Error('INVALID_CHECK_SPLIT: paid-check items cannot be moved');
              }

              await tx.posCheck.upsert({
                  where: { id: checkId },
                  create: {
                      id: checkId,
                      orderId,
                      checkNumber: checkPayload.checkNumber || checkPayload.CheckNumber || `SYNC-${checkId.slice(0, 8).toUpperCase()}`,
                      total: Number(checkPayload.total ?? checkPayload.Total ?? 0),
                      status: 'OPEN',
                      operationId: checkPayload.operationId || checkPayload.OperationId || event.idempotencyKey,
                      businessDate: new Date(checkPayload.businessDate || checkPayload.BusinessDate || event.occurredAt),
                  },
                  update: {
                      total: Number(checkPayload.total ?? checkPayload.Total ?? 0),
                      updatedAt: new Date(event.occurredAt),
                  },
              });
              await tx.posOrderItem.updateMany({
                  where: { id: { in: itemIds }, orderId },
                  data: { checkId },
              });
          }
          else if (event.eventType === 'ORDER_SHIFT_CARRIED_FORWARD') {
              const order = await tx.posOrder.findUnique({
                where: { id: event.aggregateId },
                select: { id: true, propertyId: true, outletId: true, status: true, paymentStatus: true },
              });
              if (!order) throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${event.aggregateId} has not reached the cloud yet`);

              const terminalOrder = ['COMPLETED', 'CLOSED', 'VOIDED', 'CANCELLED', 'MERGED'].includes(String(order.status).toUpperCase())
                || ['PAID', 'REFUNDED'].includes(String(order.paymentStatus).toUpperCase());
              if (terminalOrder) throw new Error('INVALID_SHIFT_CARRY_FORWARD: completed or settled orders cannot move to a current shift');
              const currentShift = await tx.posSession.findUnique({
                where: { id: event.sessionId },
                select: { id: true, propertyId: true, outletId: true, businessDate: true, status: true, controlStatus: true },
              });
              if (!currentShift || currentShift.status !== 'OPEN' || currentShift.controlStatus !== 'OPEN') {
                throw new Error('SHIFT_LOCKED: current POS shift is not open');
              }
              if (currentShift.propertyId !== order.propertyId || currentShift.outletId !== order.outletId) {
                throw new Error('INVALID_SHIFT_CARRY_FORWARD: order and current shift belong to different outlets');
              }

              const businessDate = currentShift.businessDate;
              await tx.posOrder.update({
                where: { id: order.id },
                data: { sessionId: currentShift.id, businessDate, updatedAt: new Date(event.occurredAt) },
              });
              await tx.posPayment.updateMany({ where: { orderId: order.id }, data: { sessionId: currentShift.id, businessDate } });
              await tx.posCheck.updateMany({ where: { orderId: order.id }, data: { businessDate } });
              await tx.posKot.updateMany({ where: { orderId: order.id }, data: { businessDate } });
              await tx.posVoid.updateMany({ where: { orderId: order.id }, data: { businessDate } });
              await tx.posDiscount.updateMany({ where: { orderId: order.id }, data: { businessDate } });
          }
          else if (event.eventType === 'CHECK_PAID') {
              const checkId = event.aggregateId;
              const check = await tx.posCheck.findUnique({ where: { id: checkId }, select: { id: true } });
              if (!check) throw new Error(`RETRYABLE_CHECK_NOT_FOUND: POS check ${checkId} has not reached the cloud yet`);
              await tx.posCheck.update({ where: { id: checkId }, data: { status: 'PAID', updatedAt: new Date(event.occurredAt) } });
          }
          else if (event.eventType === 'ORDER_CHECKS_MERGED') {
              const orderId = payload.orderId || payload.OrderId || event.aggregateId;
              const order = await tx.posOrder.findUnique({ where: { id: orderId }, select: { id: true } });
              if (!order) throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${orderId} has not reached the cloud yet`);
              const checkIds = payload.checkIds || payload.CheckIds || [];
              const checks = await tx.posCheck.findMany({ where: { orderId }, select: { id: true, status: true } });
              if (checks.some((check: any) => check.status === 'PAID')) throw new Error('INVALID_CHECK_MERGE: paid checks cannot be recombined');
              const payments = await tx.posPayment.findMany({ where: { orderId, amount: { gt: 0 }, status: { notIn: ['REFUNDED', 'CANCELLED', 'VOIDED'] } }, select: { status: true } });
              if (payments.some((payment: any) => ['PENDING', 'PENDING_APPROVAL', 'PENDING_NIGHT_AUDIT', 'PENDING_GATEWAY', 'CONFIRMED', 'PAID', 'COMPLETED', 'SETTLED'].includes(payment.status))) {
                  throw new Error('INVALID_CHECK_MERGE: paid or pending payments cannot be recombined');
              }
              await tx.posOrderItem.updateMany({ where: { orderId }, data: { checkId: null } });
              await tx.posCheck.updateMany({ where: { orderId, status: 'OPEN', ...(checkIds.length ? { id: { in: checkIds } } : {}) }, data: { status: 'MERGED', updatedAt: new Date(event.occurredAt) } });
          }
          else if (event.eventType === 'ORDER_TABLE_TRANSFERRED') {
              const order = await tx.posOrder.findUnique({ where: { id: event.aggregateId }, select: { id: true } });
              if (!order) throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${event.aggregateId} has not reached the cloud yet`);
              const targetTableId = payload.targetTableId || payload.TargetTableId;
              if (!targetTableId) throw new Error('INVALID_TABLE_TRANSFER: target table is required');
              const target = await tx.posTable.findUnique({ where: { id: targetTableId }, select: { id: true, currentOrderId: true } });
              if (!target) throw new Error('INVALID_TABLE_TRANSFER: target table was not found');
              if (target.currentOrderId && target.currentOrderId !== event.aggregateId) throw new Error('CONCURRENCY_CONFLICT: target table is occupied');
              await tx.posTable.updateMany({ where: { currentOrderId: event.aggregateId }, data: { currentOrderId: null, updatedAt: new Date(event.occurredAt) } });
              await tx.posTable.update({ where: { id: targetTableId }, data: { currentOrderId: event.aggregateId, updatedAt: new Date(event.occurredAt) } });
              await tx.posOrder.update({ where: { id: event.aggregateId }, data: { tableId: targetTableId, updatedAt: new Date(event.occurredAt) } });
          }
          else if (event.eventType === 'ORDER_MERGED') {
              const sourceOrderId = payload.sourceOrderId || payload.SourceOrderId;
              const targetOrderId = payload.targetOrderId || payload.TargetOrderId;
              if (!sourceOrderId || !targetOrderId) throw new Error('INVALID_ORDER_MERGE: both orders are required');
              const [source, target] = await Promise.all([
                tx.posOrder.findUnique({ where: { id: sourceOrderId }, select: { id: true, propertyId: true } }),
                tx.posOrder.findUnique({ where: { id: targetOrderId }, select: { id: true, propertyId: true } }),
              ]);
              if (!source || !target) throw new Error('RETRYABLE_ORDER_NOT_FOUND: both merge orders must reach the cloud first');
              if (source.propertyId !== target.propertyId) throw new Error('INVALID_ORDER_MERGE: orders belong to different properties');
              const sourceItemIds = payload.sourceItemIds || payload.SourceItemIds || [];
              await tx.posOrderItem.updateMany({
                where: Array.isArray(sourceItemIds) && sourceItemIds.length > 0
                  ? { id: { in: sourceItemIds }, orderId: sourceOrderId }
                  : { orderId: sourceOrderId },
                data: { orderId: targetOrderId },
              });
              await tx.posOrder.update({ where: { id: targetOrderId }, data: {
                total: Number(payload.targetTotal ?? payload.TargetTotal ?? 0),
                subtotal: Number(payload.targetSubtotal ?? payload.TargetSubtotal ?? 0),
                taxAmount: Number(payload.targetTaxAmount ?? payload.TargetTaxAmount ?? 0),
                serviceCharge: Number(payload.targetServiceCharge ?? payload.TargetServiceCharge ?? 0),
                tipAmount: Number(payload.targetTipAmount ?? payload.TargetTipAmount ?? 0),
                updatedAt: new Date(event.occurredAt),
              } });
              await tx.posOrder.update({ where: { id: sourceOrderId }, data: { status: 'MERGED', total: 0, subtotal: 0, taxAmount: 0, serviceCharge: 0, tipAmount: 0, updatedAt: new Date(event.occurredAt) } });
              await tx.posTable.updateMany({ where: { currentOrderId: sourceOrderId }, data: { currentOrderId: null, updatedAt: new Date(event.occurredAt) } });
          }
          else if (event.eventType === 'DISCOUNT_APPLIED') {
              throw new Error('POS_DISCOUNTS_DISABLED: POS discounts are only available from Front Desk');
              const orderId = event.aggregateId;
              const { amount, percentage, reason, requestHash, approverId, newTotal } = payload;
              
              const property = await tx.property.findUnique({ where: { id: event.propertyId } });
              const settings = property?.settings as any || {};
              const autoAmount = settings.autoApproveDiscountAmount || 0;
              const autoPercent = settings.autoApproveDiscountPercent || 0;

              let requiresApproval = false;
              if (amount > autoAmount && autoAmount > 0) requiresApproval = true;
              if (percentage > autoPercent && autoPercent > 0) requiresApproval = true;

              if (requiresApproval && !approverId) {
                  throw new Error('SECURITY: Discount requires manager approval but none was provided');
              }
              
              const expectedPayload = `${event.propertyId}:${terminal!.outletId}:${event.deviceId}:${orderId}:${amount}:${percentage}:${reason}:${event.operatorId}:${approverId || ''}`;
              const expectedHash = crypto.createHash('sha256').update(expectedPayload).digest('hex');
              
              if (requestHash !== expectedHash) {
                  throw new Error(`SECURITY: Discount hash mismatch. Expected ${expectedHash} but got ${requestHash}`);
              }

              const order = await tx.posOrder.findUnique({ where: { id: orderId } });
              if (!order) {
                  throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${orderId} has not reached the cloud yet`);
              }

              const subtotal = Number(order.subtotal);
              const effectiveDiscount = amount > 0 ? amount : subtotal * (percentage / 100);

              await tx.posOrder.update({
                  where: { id: orderId },
                  data: {
                      discount: effectiveDiscount,
                      // POS item prices are gross and already include VAT and
                      // F&B service charge. Only the separate room-service
                      // fee is added to the discounted order total.
                      total: Math.max(0, subtotal + Number(order.roomServiceFee || 0) - effectiveDiscount),
                      updatedAt: new Date()
                  }
              });
          }
          else if (event.eventType === 'ORDER_UPDATED') {
              const existingOrder = await tx.posOrder.findUnique({ where: { id: event.aggregateId }, select: { id: true, orderType: true, notes: true } });
              if (!existingOrder) {
                  throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${event.aggregateId} has not reached the cloud yet`);
              }
              const newStatus = String(payload.status || payload.Status || '').toUpperCase();
              if (isOnlineCommerceOrder(existingOrder) && (newStatus === 'CANCELLED' || newStatus === 'VOIDED')) {
                  throw new Error('FNB_MANAGER_REQUIRED: Commerce order cancellation must be approved by the F&B manager.');
              }
              await tx.posOrder.update({
                where: { id: event.aggregateId },
                data: {
                  status: payload.status || payload.Status,
                  ...(payload.fulfillmentStatus || payload.FulfillmentStatus ? { fulfillmentStatus: payload.fulfillmentStatus || payload.FulfillmentStatus } : {}),
                  notes: payload.notes || payload.Notes,
                  updatedAt: new Date(),
                }
              });
              
              if (newStatus === 'CLOSED' || newStatus === 'CANCELLED' || newStatus === 'VOIDED') {
                await tx.posTable.updateMany({
                  where: { currentOrderId: event.aggregateId },
                  data: { currentOrderId: null }
                });
              }
              if (newStatus === 'CANCELLED' || newStatus === 'VOIDED') {
                await InventoryService.restoreSale(
                  event.aggregateId,
                  event.operatorId || 'desktop-sync',
                  `op_restore_${newStatus.toLowerCase()}_${event.aggregateId}`,
                  tx
                );
              }
              // ─── INVENTORY HOOK for ORDER_UPDATED → CLOSED ────────────────
              // Desktop sometimes uses ORDER_UPDATED with status=COMPLETED/CLOSED
              // instead of emitting a dedicated ORDER_CLOSED event. Catch both.
              if (newStatus === 'CLOSED' || newStatus === 'COMPLETED') {
                await InventoryService.commitSaleInTransaction(
                  tx,
                  event.aggregateId,
                  event.operatorId || 'desktop-sync',
                  `op_sale_desktop_${event.aggregateId}`
                );
              }
              // ─────────────────────────────────────────────────────────────
          }
          else if (event.eventType === 'PAYMENT_RECORDED' || event.eventType === 'PAYMENT_PENDING_APPROVAL') {
              const method = payload.Method || payload.method || 'CASH';
              const orderId = payload.OrderId || payload.orderId || event.aggregateId;
              const order = await tx.posOrder.findUnique({ 
                where: { id: orderId },
                select: {
                  id: true, total: true, subtotal: true, taxAmount: true, serviceCharge: true, roomServiceFee: true, discount: true,
                  status: true, orderType: true, businessDate: true, sessionId: true, folioId: true, reservationId: true,
                  propertyId: true, property: { select: { organizationId: true } },
                  outlet: { select: { taxMode: true, serviceChargeRate: true, roomServiceFee: true } },
                  items: { select: { quantity: true, unitPrice: true, taxRate: true, product: { select: { taxTreatment: true, taxRate: true } } } },
                }
              });
              if (!order) {
                  // A payment cannot be applied safely until ORDER_CREATED has
                  // been accepted. Leave it retryable instead of dead-lettering
                  // it with a misleading foreign-key error.
                  throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${orderId} has not reached the cloud yet`);
              }
              const submittedPaymentAmount = Number(payload.Amount ?? payload.amount);
              if (!Number.isFinite(submittedPaymentAmount) || submittedPaymentAmount < 0) {
                  throw new Error('INVALID_PAYMENT_AMOUNT: POS payment amount must be a finite non-negative number');
              }
              let paymentAmount = submittedPaymentAmount;
              const orderType = String(order.orderType || '').toUpperCase();
              const roomServiceFee = orderType === 'ROOM_SERVICE'
                ? Number(order.outlet.roomServiceFee || 0)
                : 0;
              const authoritativeTotals = calculatePosTotals(
                order.items.map((item: any) => ({
                  quantity: Number(item.quantity),
                  unitPrice: Number(item.unitPrice),
                  taxRate: Number(item.product?.taxRate ?? item.taxRate ?? 0),
                  taxTreatment: item.product?.taxTreatment,
                })),
                String(order.outlet.taxMode || 'INCLUSIVE').toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE',
                Number(order.outlet.serviceChargeRate || 0),
                roomServiceFee,
              );
              const authoritativeOrderTotal = Math.max(
                0,
                authoritativeTotals.total - Number(order.discount || 0),
              );

              // Every offline payment must use the same authoritative gross
              // total as online POS. Item prices already contain VAT and the
              // F&B service charge; only room-service delivery is additive.
              // This also repairs older orders whose header total included the
              // embedded F&B service charge a second time, without changing
              // the payment amount or creating a fictitious collection.
              await tx.posOrder.update({
                where: { id: order.id },
                data: {
                  subtotal: authoritativeTotals.subtotal,
                  taxAmount: authoritativeTotals.taxAmount,
                  serviceCharge: authoritativeTotals.serviceCharge,
                  roomServiceFee,
                  total: authoritativeOrderTotal,
                  updatedAt: new Date(event.occurredAt),
                },
              });
              (order as any).subtotal = authoritativeTotals.subtotal;
              (order as any).taxAmount = authoritativeTotals.taxAmount;
              (order as any).serviceCharge = authoritativeTotals.serviceCharge;
              (order as any).roomServiceFee = roomServiceFee;
              (order as any).total = authoritativeOrderTotal;

              const isBreakfastRedemption = Boolean(payload.breakfastRedemption || payload.BreakfastRedemption) || String(payload.Reference || payload.reference || '').startsWith('BREAKFAST_ENTITLEMENT');
              if (String(method).toUpperCase() === 'COMPLIMENTARY' && !isBreakfastRedemption) {
                  // Keep the cloud's correction for the full complimentary
                  // settlement, including when the order total was already
                  // current and only the submitted offline amount was stale.
                  paymentAmount = authoritativeOrderTotal;
              }
              const paymentPendingApproval = event.eventType === 'PAYMENT_PENDING_APPROVAL' || String(payload.Status || payload.status || '').toUpperCase() === 'PENDING';
              const payment = await tx.posPayment.create({
                  data: {
                      id: payload.Id || payload.id || crypto.randomUUID(), // If entityId was the order, payment needs its own ID
                      orderId,
                      amount: paymentAmount,
                      method: method,
                      currency: payload.Currency || payload.currency || 'NGN',
                      status: paymentPendingApproval ? "PENDING" : "CONFIRMED",
                      ...(String(method).toUpperCase() === 'ROOM_CHARGE' && !paymentPendingApproval
                        ? {
                            verificationStatus: 'VERIFIED',
                            verifiedAt: new Date(event.occurredAt),
                            verificationNotes: 'Automatically verified: posted to an in-house guest folio as a room charge.',
                          }
                        : {}),
                      operationId: event.idempotencyKey,
                      businessDate: order.businessDate,
                      sessionId: order.sessionId,
                      processedById: isUuid(payload.processedById) ? payload.processedById : operatorId,
                      createdAt: new Date(event.occurredAt),
                      reference: payload.Reference || payload.reference || event.idempotencyKey
                  }
              });
              const complimentary = payload.complimentary || payload.Complimentary;
              if (String(method).toUpperCase() === 'COMPLIMENTARY' && complimentary && !payload.breakfastRedemption) {
                const ackId = complimentary.acknowledgedByStaffId;
                const beneficiaryType = complimentary.beneficiaryType === 'STAFF' ? 'STAFF' : 'GUEST';
                const ack = isUuid(ackId) ? await tx.staff.findFirst({ where: { id: ackId, propertyAccess: { has: order.propertyId }, isActive: true }, select: { id: true, position: true } }) : null;
                const ackRole = String(ack?.position || '').toUpperCase().replace(/[ -]+/g, '_');
                const managementRoles = new Set(['CEO', 'SUPER_ADMIN', 'ADMIN', 'DIRECTOR', 'GENERAL_MANAGER', 'HOTEL_MANAGER', 'MANAGER', 'FNB_MANAGER', 'RESTAURANT_MANAGER', 'BANQUET_MANAGER', 'EVENT_MANAGER', 'FINANCE_MANAGER', 'ACCOUNTANT', 'NIGHT_AUDITOR', 'OUTLET_MANAGER', 'DEPARTMENT_HEAD', 'HOD']);
                if (!ack || !managementRoles.has(ackRole)) throw new Error('INVALID_ACKNOWLEDGING_STAFF');
                const beneficiaryStaff = beneficiaryType === 'STAFF' && isUuid(complimentary.beneficiaryStaffId)
                  ? await tx.staff.findFirst({ where: { id: complimentary.beneficiaryStaffId, propertyAccess: { has: order.propertyId }, isActive: true }, select: { id: true } })
                  : null;
                if (beneficiaryType === 'STAFF' && !beneficiaryStaff) throw new Error('INVALID_BENEFICIARY_STAFF');
                const beneficiaryGuest = beneficiaryType === 'GUEST' && isUuid(complimentary.beneficiaryGuestId)
                  ? await tx.reservation.findFirst({ where: { propertyId: order.propertyId, primaryGuestId: complimentary.beneficiaryGuestId, status: 'CHECKED_IN' }, select: { id: true, primaryGuestId: true } })
                  : null;
                if (beneficiaryType === 'GUEST' && !beneficiaryGuest) throw new Error('INVALID_BENEFICIARY_GUEST');
                const beneficiaryFolio = beneficiaryType === 'GUEST'
                  ? await tx.folio.findFirst({ where: { propertyId: order.propertyId, reservationId: beneficiaryGuest?.id }, select: { id: true, reservationId: true, currency: true } })
                  : null;
                if (beneficiaryType === 'GUEST' && !beneficiaryFolio) throw new Error('INVALID_BENEFICIARY_FOLIO');
                const folioItem = beneficiaryFolio ? await tx.folioItem.create({ data: {
                  folioId: beneficiaryFolio.id,
                  reservationId: beneficiaryGuest?.id || beneficiaryFolio.reservationId,
                  guestId: complimentary.beneficiaryGuestId,
                  businessDate: order.businessDate,
                  type: 'COMPLIMENTARY',
                  source: 'POS',
                  revenueCategory: 'FNB',
                  revenueClass: 'COMPLIMENTARY_ALLOWANCE',
                  description: `Audit-only complimentary allowance · POS order #${order.id}`,
                  quantity: 1,
                  unitAmount: paymentAmount,
                  amount: paymentAmount,
                  currency: beneficiaryFolio.currency || payload.Currency || payload.currency || 'NGN',
                  baseAmount: paymentAmount,
                  posTransactionId: payment.id,
                  postedBy: operatorId,
                  operationId: `COMP_POS_FOLIO_${payment.id}`,
                  originalBusinessDate: order.businessDate,
                } }) : null;
                await tx.complimentaryRecord.create({ data: {
                  propertyId: order.propertyId,
                  businessDate: order.businessDate,
                  reference: `COMP_POS_PAYMENT_${payment.id}`,
                  sourceModule: 'POS',
                  folioItemId: folioItem?.id || null,
                  posOrderId: order.id,
                  guestId: beneficiaryType === 'GUEST' ? beneficiaryGuest?.primaryGuestId || null : null,
                  staffId: beneficiaryStaff?.id || null,
                  beneficiaryType,
                  settlementType: complimentary.settlementType === 'STAFF_PAY_LATER' ? 'STAFF_PAY_LATER' : 'DUTY_MANAGER',
                  acknowledgedByStaffId: ack.id,
                  acknowledgedAt: new Date(event.occurredAt),
                  operatorId: operatorId,
                  operationId: `COMP_POS_PAYMENT_${payment.id}`,
                  grossAmount: paymentAmount,
                  complAmount: paymentAmount,
                  netAmount: 0,
                  staffLiability: beneficiaryType === 'STAFF' && complimentary.settlementType === 'STAFF_PAY_LATER' ? paymentAmount : 0,
                  complType: paymentAmount >= Number(order.total) ? 'FULL' : 'PARTIAL',
                  reason: complimentary.reason || 'POS complimentary payment',
                } });
              }
              // Fetch full relations needed for double-entry GL logic
              const orderWithRelations = await tx.posOrder.findUnique({
                where: { id: orderId },
                include: {
                  property: { select: { organizationId: true } },
                  items: { include: { product: { include: { category: true, spaRetailProduct: { select: { id: true } } } } } }
                }
              });

              // Safely construct double-entry GL inside the exact same sync transaction boundary
              let commerceAccountingAlreadyPosted = false;
              if (orderWithRelations && isOnlineCommerceOrder(orderWithRelations)) {
                const onlineCommerceOrder = await tx.commerceOrder.findFirst({
                  where: {
                    OR: [
                      { reportedPosOrderId: orderId },
                      ...(orderWithRelations.notes?.match(/\[Online Order\]\s+([^|\s]+)/i)?.[1]
                        ? [{ orderRef: orderWithRelations.notes.match(/\[Online Order\]\s+([^|\s]+)/i)![1] }]
                        : []),
                    ],
                  },
                  select: { payment: { select: { accountingStatus: true } } },
                });
                commerceAccountingAlreadyPosted = onlineCommerceOrder?.payment?.accountingStatus === 'POSTED';
              }

              if (orderWithRelations && !paymentPendingApproval && !commerceAccountingAlreadyPosted) {
                await PosPaymentAccountingService.processPaymentAccounting(
                  tx,
                  payment,
                  orderWithRelations,
                  operatorId
                );
              }

              // Update cashSales on PosSession if it's a CASH payment
              if (method === 'CASH' && order.sessionId) {
                  await tx.posSession.update({
                      where: { id: order.sessionId },
                      data: { cashSales: { increment: payload.Amount ?? payload.amount } }
                  });
              }

              // Offline terminals persist the payment and order events
              // separately. Keep the cloud order header authoritative as soon
              // as confirmed payments cover the order, even if the later
              // ORDER_COMPLETED event is delayed or lost.
              if (!paymentPendingApproval && !['CANCELLED', 'VOIDED'].includes(order.status)) {
                  const confirmed = await tx.posPayment.aggregate({
                      where: { orderId, status: { in: ['CONFIRMED', 'PAID'] } },
                      _sum: { amount: true },
                  });
                  const confirmedTotal = Number(confirmed._sum.amount || 0);
                  if (confirmedTotal >= Number(order.total)) {
                      await tx.posOrder.update({
                          where: { id: orderId },
                          data: { paymentStatus: 'PAID', status: 'CLOSED', closedAt: new Date(), updatedAt: new Date() },
                      });
                  } else if (confirmedTotal > 0) {
                      await tx.posOrder.update({
                          where: { id: orderId },
                          data: { paymentStatus: 'PARTIALLY_PAID', updatedAt: new Date() },
                      });
                  }
              }
              // Note: SERVER_BANKING logic runs separately (e.g. at end of shift/cash drop),
              // but we ensure non-cash doesn't increment cash balances.
          }
          else if (event.eventType === 'BREAKFAST_REDEEMED' || event.aggregateType === 'BREAKFAST_REDEMPTION') {
              const resId = payload.ReservationId || payload.reservationId;
              const covers = Number(payload.CoversRedeemed ?? payload.coversRedeemed ?? 1);
              const opId = payload.OperationId || payload.operationId || event.idempotencyKey;
              const busDate = new Date(payload.BusinessDate || payload.businessDate || event.occurredAt);

              if (resId) {
                const res = await tx.reservation.findUnique({
                  where: { id: resId },
                  include: {
                    reservationRooms: {
                      where: { status: 'ACTIVE' },
                      include: { room: true },
                    },
                  }
                });
                const roomNum = payload.RoomNumber || payload.roomNumber || res?.reservationRooms?.[0]?.room?.number || '';

                // Atomically revalidate in-house status, corporate rate policy, discount suppression,
                // and cover allowance with transaction-level advisory locking
                await BreakfastEntitlementService.recordRedemption(
                  {
                    propertyId,
                    reservationId: resId,
                    roomNumber: roomNum,
                    businessDate: busDate,
                    coversRedeemed: covers,
                    posOrderId: payload.PosOrderId || payload.posOrderId || null,
                    serverStaffId: operatorId || undefined,
                    operationId: opId,
                    method: payload.Method || payload.method || 'POS_TICKET',
                    menuItemId: payload.MenuItemId || payload.menuItemId || undefined,
                    menuItemName: payload.MenuItemName || payload.menuItemName || undefined,
                    allowCheckedOutFromAuditSnapshot: true,
                  },
                  tx,
                );
              }
          }
          else if (event.eventType === 'REFUND_REQUESTED') {
              const amount = Math.abs(Number(payload.Amount ?? payload.amount));
              if (!Number.isFinite(amount) || amount <= 0) throw new Error('Refund amount must be positive');
              await tx.approvalRequest.create({
                data: {
                  propertyId: event.propertyId,
                  type: 'REFUND',
                  status: 'PENDING',
                  requestedBy: operatorId,
                  amount,
                  currency: payload.Currency || payload.currency || 'NGN',
                  reason: payload.Reason || payload.reason || 'POS refund request',
                  details: {
                    posRefund: true,
                    orderId: payload.OrderId || payload.orderId || event.aggregateId,
                    method: payload.Method || payload.method || 'CASH',
                    amount,
                    sourceEventId: event.id,
                    sourceIdempotencyKey: event.idempotencyKey
                  }
                }
              });
          }
          else if (event.eventType === 'ORDER_CLOSED' || event.eventType === 'ORDER_COMPLETED') {
              const existingOrder = await tx.posOrder.findUnique({ where: { id: event.aggregateId }, select: { id: true } });
              if (!existingOrder) {
                  throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${event.aggregateId} has not reached the cloud yet`);
              }
              await tx.posOrder.update({
                  where: { id: event.aggregateId },
                  data: {
                    status: "CLOSED",
                    ...(payload.fulfillmentStatus || payload.FulfillmentStatus ? { fulfillmentStatus: payload.fulfillmentStatus || payload.FulfillmentStatus } : {}),
                    updatedAt: new Date(),
                  }
              });
              await tx.posTable.updateMany({
                  where: { currentOrderId: event.aggregateId },
                  data: { currentOrderId: null }
              });
              // ─── INVENTORY HOOK ───────────────────────────────────────────
              // Deduct stock for all menu items with linked RecipeIngredients.
              // Uses a deterministic operationId so if the SyncEngine retries
              // this event it will be a no-op (idempotency guard inside postSale).
              await InventoryService.commitSaleInTransaction(
                tx,
                event.aggregateId,
                event.operatorId || 'desktop-sync',
                `op_sale_desktop_${event.aggregateId}`
              );
              // ─────────────────────────────────────────────────────────────
          }
          else if (event.eventType === 'OFFLINE_DISCOUNT_APPROVAL') {
              throw new Error('POS_DISCOUNTS_DISABLED: POS discounts are only available from Front Desk');
              // 1. Cloud reconciliation of offline manager PIN approvals
              // The desktop POS verified the manager PIN. Now we validate and persist the approval.
              const amount = Math.abs(Number(payload.Amount ?? payload.amount ?? 0));
              const percentage = Number(payload.Percentage ?? payload.percentage ?? 0);
              
              if (amount === 0 && percentage === 0) throw new Error('Discount amount or percentage must be positive');
              
              // Find if this idempotency key already exists to prevent duplicate applications
              const existing = await tx.approvalRequest.findUnique({
                 where: { idempotencyKey: event.idempotencyKey }
              });
              
              if (!existing) {
                 await tx.approvalRequest.create({
                    data: {
                       propertyId: propertyId,
                       outletId: terminal!.outletId,
                       type: 'DISCOUNT',
                       // An offline approval is inherently APPROVED by the local manager PIN check.
                       // However, if the payload indicates a cloud validation failure later, this could change.
                       status: 'APPROVED',
                       executionStatus: 'APPLIED', // If the desktop already applied it to the order
                       requestedBy: operatorId,
                       reviewedBy: isUuid(payload.ManagerId || payload.managerId) ? (payload.ManagerId || payload.managerId) : null,
                       reviewedAt: new Date(event.occurredAt),
                       beneficiaryType: payload.beneficiaryType || 'GUEST',
                       beneficiaryGuestId: payload.beneficiaryGuestId || null,
                       beneficiaryStaffId: isUuid(payload.beneficiaryStaffId) ? payload.beneficiaryStaffId : null,
                       acknowledgedByStaffId: isUuid(payload.acknowledgedByStaffId) ? payload.acknowledgedByStaffId : null,
                       acknowledgedAt: isUuid(payload.acknowledgedByStaffId) ? new Date(event.occurredAt) : null,
                       amount: amount,
                       reason: payload.Reason || payload.reason || 'Offline Manager Approval',
                       snapshot: {
                          offlineApproval: true,
                          percentage: percentage,
                          orderId: payload.OrderId || payload.orderId,
                          terminalId: terminalId,
                          deviceId: event.deviceId,
                       },
                       idempotencyKey: event.idempotencyKey
                    }
                 });
                 // We don't execute a financial mutation here because the Desktop client 
                 // will simultaneously sync the updated ORDER_ITEMS with the discounted subtotal.
                 // The server will accept the discount field ONLY IF an ApprovalRequest exists.
              }
          }
          else if (event.eventType === 'ORDER_ITEMS_ADDED') {
              const parentOrderId = event.aggregateId;
              const parentOrder = await tx.posOrder.findUnique({ where: { id: parentOrderId }, select: { id: true, orderType: true, roomServiceFee: true, outlet: { select: { taxMode: true, serviceChargeRate: true, roomServiceFee: true } } } });
              if (!parentOrder) {
                  throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${parentOrderId} has not reached the cloud yet`);
              }
              const nestedOrder = payload.order || payload.Order;
              const nestedKots = payload.kots || payload.Kots || [];
              const nestedItems = nestedOrder?.Items || nestedOrder?.items || [];
              const candidateItems = Array.isArray(nestedItems) && nestedItems.length > 0
                ? nestedItems
                : (Array.isArray(payload) ? payload : (payload.Items || payload.items || []));
              const existingItemIds = new Set(
                (await tx.posOrderItem.findMany({ where: { orderId: parentOrderId }, select: { id: true } }))
                  .map((item: any) => item.id),
              );
              // Offline Fire More sends the complete updated order snapshot.
              // Materialize only unseen items so original items are never
              // duplicated during incremental sync.
              const seenItemIds = new Set(existingItemIds);
              const items = candidateItems.filter((item: any) => {
                const itemId = item.Id || item.id;
                // Offline Fire More sends a complete snapshot. Guard both
                // against items already in the cloud and duplicate rows in
                // the same snapshot.
                if (!itemId || seenItemIds.has(itemId)) return false;
                seenItemIds.add(itemId);
                return true;
              });
              const addedProductIds = items.map((item: any) => item.ProductId || item.productId).filter(Boolean);
              const addedProducts = addedProductIds.length
                ? await tx.posProduct.findMany({
                    where: { id: { in: addedProductIds }, propertyId },
                    select: {
                      id: true,
                      name: true,
                      taxRate: true,
                      taxTreatment: true,
                      modifiers: {
                    select: { id: true, name: true, price: true, isActive: true, stockItemId: true, quantity: true, unitOfMeasure: true, groupName: true, groupRequired: true, groupMaxSelect: true },
                      },
                    },
                  })
                : [];
              const addedProductMap = new Map(addedProducts.map((product: any) => [product.id, product]));
              const normalizedAddedItems = items.map((item: any) => {
                const product = addedProductMap.get(item.ProductId || item.productId);
                return product
                  ? { ...item, resolvedModifiers: resolveSelectedModifiers(product, item.Modifiers || item.modifiers) }
                  : { ...item, resolvedModifiers: [] };
              });
              for (const item of normalizedAddedItems) {
                  const product = addedProductMap.get(item.ProductId || item.productId) as any;
                  const lineTotals = calculatePosTotals([{
                    quantity: Number(item.Quantity ?? item.quantity ?? 0),
                    unitPrice: Number(item.UnitPrice ?? item.unitPrice ?? 0),
                    taxRate: Number(product?.taxRate ?? 0),
                    taxTreatment: product?.taxTreatment || 'STANDARD',
                  }], String(parentOrder.outlet.taxMode || 'INCLUSIVE').toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE', Number(parentOrder.outlet.serviceChargeRate || 0)).lines[0];
                  const discountAmount = Number(item.Discount ?? item.discount ?? 0);
                  
                  if (discountAmount > 0) {
                      // 5. Strict Cloud Reconciliation / Validation for Offline Approvals
                      // Before blindly accepting a discount amount from the desktop client,
                      // verify that an authorized manager PIN override event was synced.
                      const recentApprovals = await tx.approvalRequest.findMany({
                          where: {
                              propertyId: propertyId,
                              type: 'DISCOUNT',
                              status: 'APPROVED'
                          },
                          orderBy: { createdAt: 'desc' },
                          take: 50
                      });
                      
                      const hasApproval = recentApprovals.some((a: any) => 
                          (a.snapshot as any)?.orderId === (item.OrderId || item.orderId || event.aggregateId)
                      );
                      
                      if (!hasApproval) {
                          // Flagging/rejection logic for suspicious approvals
                          console.warn(`[sync] request=${requestId} rejected UNAUTHORIZED_DISCOUNT on order ${event.aggregateId}`);
                          throw new Error(`UNAUTHORIZED_DISCOUNT: Discount of ${discountAmount} applied to item ${item.Id || item.id} without a valid Manager PIN approval event.`);
                      }
                  }

                  await tx.posOrderItem.create({
                      data: {
                          id: item.Id || item.id || crypto.randomUUID(),
                          orderId: item.OrderId || item.orderId || event.aggregateId,
                          productId: item.ProductId || item.productId || null,
                          productName: item.ProductName || item.productName || 'POS item',
                          quantity: Number(item.Quantity ?? item.quantity ?? 0),
                          unitPrice: Number(item.UnitPrice ?? item.unitPrice ?? 0),
                          subtotal: lineTotals.subtotal,
                          discount: discountAmount,
                          taxRate: lineTotals.taxRate,
                          taxAmount: lineTotals.taxAmount,
                          total: Math.max(0, lineTotals.total - discountAmount),
                          notes: item.Notes || item.notes,
                          course: item.Course ?? item.course ?? null,
                          modifiers: item.resolvedModifiers.length
                            ? { create: item.resolvedModifiers }
                            : undefined,
                      }
                  });
              }
              if (items.length > 0) {
                  const orderId = items[0].OrderId || items[0].orderId || event.aggregateId;
                  const currentOrder = await tx.posOrder.findUnique({
                    where: { id: orderId },
                    include: {
                      outlet: { select: { taxMode: true, serviceChargeRate: true, roomServiceFee: true } },
                      items: { where: { voidReason: null }, select: { quantity: true, unitPrice: true, productId: true, taxRate: true, taxAmount: true, subtotal: true, total: true, discount: true } },
                    },
                  });
                  if (currentOrder) {
                      const productIds = currentOrder.items.map((item: any) => item.productId).filter(Boolean);
                      const products = productIds.length
                        ? await tx.posProduct.findMany({ where: { id: { in: productIds } }, select: { id: true, taxRate: true, taxTreatment: true } })
                        : [];
                      const productsById = new Map<string, any>(products.map((product: any) => [product.id, product] as [string, any]));
                      const authoritativeTotals = calculatePosTotals(
                        currentOrder.items.map((item: any) => {
                          const product = item.productId ? productsById.get(item.productId) : null;
                          return {
                            quantity: Number(item.quantity),
                            unitPrice: Number(item.unitPrice),
                            taxRate: Number(product?.taxRate ?? item.taxRate ?? 0),
                            taxTreatment: product?.taxTreatment || 'STANDARD',
                          };
                        }),
                        String(currentOrder.outlet.taxMode || 'INCLUSIVE').toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE',
                        Number(currentOrder.outlet.serviceChargeRate || 0),
                        String(currentOrder.orderType || '').toUpperCase() === 'ROOM_SERVICE'
                          ? Number(currentOrder.outlet.roomServiceFee || currentOrder.roomServiceFee || 0)
                          : 0,
                      );
                      const effectiveDiscount = Number(currentOrder.discount || 0);
                      await tx.posOrder.update({
                          where: { id: orderId },
                          data: {
                            subtotal: authoritativeTotals.subtotal,
                            taxAmount: authoritativeTotals.taxAmount,
                            serviceCharge: authoritativeTotals.serviceCharge,
                            total: Math.max(0, authoritativeTotals.total - effectiveDiscount),
                            ...(nestedOrder?.Status || nestedOrder?.status
                              ? { status: nestedOrder.Status || nestedOrder.status }
                              : {}),
                          }
                      });
                  }
              }

              for (const kot of nestedKots) {
                let itemIds: string[] = [];
                try { itemIds = JSON.parse(kot.ItemIdsJson || kot.itemIdsJson || '[]'); } catch { }
                const station = String(kot.ProductionStation || kot.productionStation || 'KITCHEN').toUpperCase();
                const batchItems = normalizedAddedItems.filter((item: any) => itemIds.includes(item.Id || item.id));
                if (batchItems.length === 0) continue;
                const latestBatch = await tx.posProductionBatch.aggregate({
                  where: { orderId: event.aggregateId, station: station as any },
                  _max: { batchNumber: true },
                });
                await tx.posProductionBatch.create({
                  data: {
                    id: kot.Id || kot.id || crypto.randomUUID(),
                    orderId: event.aggregateId,
                    batchNumber: (latestBatch._max.batchNumber ?? 0) + 1,
                    station,
                    status: 'PENDING',
                    firedAt: new Date(kot.FiredAt || kot.firedAt || event.occurredAt),
                    firedByStaffId: operatorId,
                    items: {
                      create: batchItems.map((item: any) => ({
                        orderItemId: item.Id || item.id,
                        productName: item.ProductName || item.productName || 'POS item',
                        quantity: Number(item.Quantity ?? item.quantity ?? 0),
                        modifiers: item.resolvedModifiers || [],
                        course: item.Course ?? item.course ?? null,
                      }))
                    }
                  }
                });
              }
          }
          else if (event.eventType === 'KOT_CREATED') {
              // Desktop KOT events are wrapped as { kot, itemIds } and use
              // System.Text.Json property names. Accept both wrapped and flat
              // payloads so BAR station data is not lost during sync.
              const kot = payload.kot || payload.Kot || payload;
              const rawItems = payload.items || payload.Items || kot.items || kot.Items || [];
              const station = String(kot.productionStation || kot.ProductionStation
                  || payload.station || payload.Station || 'KITCHEN').toUpperCase();
              const kotOrderId = kot.orderId || kot.OrderId || event.aggregateId;
              const kotOrder = await tx.posOrder.findUnique({ where: { id: kotOrderId }, select: { id: true, orderType: true } });
              if (!kotOrder) {
                  throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${kotOrderId} has not reached the cloud yet`);
              }
              const roomServiceOperationId =
                  kot.roomServiceOperationId || kot.RoomServiceOperationId ||
                  (kotOrder.orderType === 'ROOM_SERVICE' && String(kot.operationId || kot.OperationId || '').startsWith('kot_')
                      ? (kot.operationId || kot.OperationId)
                  : null);
              let serializedItemIds: string[] = [];
              try { serializedItemIds = JSON.parse(kot.ItemIdsJson || kot.itemIdsJson || '[]'); } catch { }
              const rawItemIds = [...new Set([
                ...rawItems.map((item: any) => item.orderItemId || item.OrderItemId || item.id || item.Id),
                ...serializedItemIds,
              ].filter(Boolean))];
              const persistedKotItems = rawItemIds.length
                ? await tx.posOrderItem.findMany({ where: { id: { in: rawItemIds } }, include: { modifiers: true } })
                : [];
              const persistedKotItemMap = new Map<string, any>(persistedKotItems.map((item: any) => [item.id, item]));
              const batchItems = rawItems.length
                ? rawItems
                : persistedKotItems.map((item: any) => ({
                    id: item.id,
                    orderItemId: item.id,
                    productName: item.productName,
                    quantity: item.quantity,
                    modifiers: item.modifiers,
                    course: item.course,
                  }));
              const batchData = {
                  id: kot.id || kot.Id || crypto.randomUUID(),
                  orderId: kotOrderId,
                  ...(roomServiceOperationId ? { roomServiceOperationId } : {}),
                  batchNumber: Number(kot.batchNumber || kot.BatchNumber || 1),
                  station: station as any,
                  firedAt: new Date(event.occurredAt),
                  firedByStaffId: operatorId,
                  items: {
                      create: batchItems.map((item: any) => {
                        const orderItemId = item.orderItemId || item.OrderItemId || item.id || item.Id;
                        const persistedItem = persistedKotItemMap.get(orderItemId);
                        return ({
                          id: item.id || item.Id || crypto.randomUUID(),
                          orderItemId,
                          productName: item.productName || item.ProductName,
                          quantity: item.quantity || item.Quantity,
                          modifiers: item.modifiers || item.Modifiers || persistedItem?.modifiers?.map((modifier: any) => ({ name: modifier.name, price: Number(modifier.price || 0) })) || [],
                          course: item.course || item.Course
                        });
                      })
                  }
              };

              if (roomServiceOperationId) {
                  // Replayed/offline room-service KOTs become harmless updates.
                  await tx.posProductionBatch.upsert({
                      where: { roomServiceOperationId },
                      create: batchData,
                      update: {},
                  });
              } else {
                  // Normal POS refires are intentionally not deduplicated.
                  await tx.posProductionBatch.create({ data: batchData });
              }
          }
          else if (event.eventType === 'POS_VOID' || (event.aggregateType === 'POS_VOID' && event.eventType === 'CREATE')) {
              const operationId = payload.OperationId || payload.operationId || event.idempotencyKey;
              const existingVoid = await tx.posVoid.findUnique({ where: { operationId } });
              if (!existingVoid) {
                  const orderId = payload.OrderId || payload.orderId || event.aggregateId;
                  const itemId = payload.OrderItemId || payload.orderItemId || null;
                  const order = await tx.posOrder.findUnique({ where: { id: orderId }, include: { items: true } });
                  if (!order) throw new Error(`RETRYABLE_ORDER_NOT_FOUND: POS order ${orderId} has not reached the cloud yet`);
                  const item = itemId ? order.items.find((candidate: any) => candidate.id === itemId) : null;
                  if (itemId && !item) throw new Error(`POS order item ${itemId} was not found`);

                  if (item && !item.voidReason) {
                      await tx.posOrderItem.update({
                          where: { id: item.id },
                          data: { voidReason: payload.Reason || payload.reason || 'Voided', subtotal: 0, total: 0, taxAmount: 0, unitPrice: 0 },
                      });
                  }
                  const remainingItems = await tx.posOrderItem.findMany({ where: { orderId }, select: { total: true, voidReason: true } });
                  const orderTotal = remainingItems.reduce((sum: number, candidate: any) => sum + Number(candidate.total || 0), 0);
                  const allItemsVoided = remainingItems.length > 0 && remainingItems.every((candidate: any) => candidate.voidReason || Number(candidate.total || 0) === 0);
                  await tx.posOrder.update({
                      where: { id: orderId },
                      data: {
                          subtotal: orderTotal,
                          total: orderTotal,
                          ...(allItemsVoided ? { status: 'VOIDED' } : {}),
                          updatedAt: new Date(),
                      },
                  });
                  if (allItemsVoided) {
                      await InventoryService.restoreSale(orderId, operatorId || 'SYSTEM', `pos_void_restore_${operationId}`, tx);
                  }
                  await tx.posVoid.create({
                      data: {
                          id: isUuid(payload.Id || payload.id) ? (payload.Id || payload.id) : crypto.randomUUID(),
                          orderId,
                          orderItemId: itemId,
                          replacedByItemId: payload.ReplacedByItemId || payload.replacedByItemId || null,
                          reason: payload.Reason || payload.reason || 'Voided',
                          authorizerId: isUuid(payload.AuthorizerId || payload.authorizerId) ? (payload.AuthorizerId || payload.authorizerId) : null,
                          operationId,
                          businessDate: order.businessDate,
                          deviceId: payload.DeviceId || payload.deviceId || event.deviceId,
                      },
                  });
              }
          }
          else if (event.eventType === 'POS_SETTLEMENT') {
              const operationId = payload.OperationId || payload.operationId || event.idempotencyKey;
              
              const existing = await tx.posSettlement.findUnique({
                  where: { operationId }
              });
              if (existing) {
                  // A handover/approval update has its own idempotency key.
                  // Apply the state change to the existing settlement instead
                  // of treating the event as a harmless duplicate.
                  if (payload.Status || payload.status || payload.AuthorizerId || payload.authorizerId) {
                    await tx.posSettlement.update({
                      where: { id: existing.id },
                      data: {
                        ...(payload.Status || payload.status ? { status: payload.Status || payload.status } : {}),
                        ...(payload.AuthorizerId || payload.authorizerId ? {
                          authorizerId: isUuid(payload.AuthorizerId || payload.authorizerId) ? (payload.AuthorizerId || payload.authorizerId) : null
                        } : {})
                      }
                    });
                  }
              } else {
                  const session = await tx.posOperatorSession.findUnique({
                      where: { id: payload.SessionId || payload.sessionId }
                  });
                  if (!session) throw new Error(`RETRYABLE_SESSION_NOT_FOUND: POS session ${payload.SessionId || payload.sessionId} has not reached the cloud yet`);

                  // The desktop declaration is evidence, not the source of
                  // truth. Recalculate the cash position from the cloud
                  // ledger after all preceding events have been materialized.
                  const settlementSession = await tx.posSession.findUnique({
                    where: { id: session.id },
                    include: { payments: true, cashMovements: true, settlements: true }
                  });
                  if (!settlementSession) throw new Error(`RETRYABLE_SESSION_NOT_FOUND: POS session ${session.id} is unavailable`);
                  const protectedControlStates = ['SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'APPROVED_WITH_VARIANCE', 'HANDOVER_PENDING', 'DEPOSITED', 'RECONCILED', 'HANDED_OVER'];
                  const canRecoverMissingSettlement = settlementSession.status === 'CLOSED'
                    && settlementSession.controlStatus === 'SUBMITTED'
                    && settlementSession.settlements.length === 0;
                  if ((settlementSession.status !== 'OPEN' || protectedControlStates.includes(String(settlementSession.controlStatus)))
                    && !canRecoverMissingSettlement) {
                    const conflict = new Error('CONCURRENCY_CONFLICT: settlement cannot be appended to a financially controlled shift');
                    (conflict as any).currentVersion = settlementSession.controlStatus;
                    throw conflict;
                  }
                  const cashSales = settlementSession.payments
                    .filter((p: any) => ['CONFIRMED', 'PAID'].includes(p.status) && p.method === 'CASH')
                    .reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0);
                  const movementTotal = (types: string[]) => settlementSession.cashMovements
                    .filter((m: any) => types.includes(m.type))
                    .reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
                  const expectedCash = Number(settlementSession.openingCash || 0)
                    + cashSales
                    + movementTotal(['CASH_IN', 'CASH_TRANSFER_IN'])
                    - movementTotal(['CASH_DROP', 'PAID_OUT', 'CASH_TRANSFER_OUT'])
                    - movementTotal(['REFUND', 'REFUND_CASH']);
                  const rawDeclaredCash = payload.ActualCash ?? payload.actualCash;
                  if (rawDeclaredCash === undefined || rawDeclaredCash === null || rawDeclaredCash === '') {
                    throw new Error('INVALID_SETTLEMENT: declared cash is required before submitting the POS shift');
                  }
                  const declaredCash = Number(rawDeclaredCash);
                  if (!Number.isFinite(declaredCash) || declaredCash < 0) {
                    throw new Error('INVALID_SETTLEMENT: declared cash must be a valid non-negative amount');
                  }
                  const calculatedVariance = declaredCash - expectedCash;

                  await tx.posSettlement.create({
                      data: {
                          id: payload.Id || payload.id || crypto.randomUUID(),
                          sessionId: session.id,
                          propertyId: propertyId,
                          outletId: session.outletId,
                          deviceId: payload.DeviceId || payload.deviceId || event.deviceId,
                          sessionOwnerId: isUuid(payload.SessionOwnerId || payload.sessionOwnerId) ? (payload.SessionOwnerId || payload.sessionOwnerId) : session.operatorId,
                          operatorId: isUuid(payload.OperatorId || payload.operatorId) ? (payload.OperatorId || payload.operatorId) : operatorId,
                          businessDate: payload.BusinessDate ? new Date(payload.BusinessDate) : session.startedAt,
                          expectedCash,
                          actualCash: declaredCash,
                          variance: calculatedVariance,
                          authorizerId: isUuid(payload.AuthorizerId || payload.authorizerId) ? (payload.AuthorizerId || payload.authorizerId) : null,
                          settledAt: payload.SettledAt ? new Date(payload.SettledAt) : new Date(event.occurredAt),
                          status: payload.Status || 'SETTLED',
                          operationId,
                      }
                  });

                  await tx.posOperatorSession.update({
                      where: { id: session.id },
                      data: {
                          status: 'ENDED',
                          endedAt: payload.SettledAt ? new Date(payload.SettledAt) : new Date(event.occurredAt),
                      }
                  });

                  // Keep the legacy POS session projection in step with the
                  // operator session used by the financial ledger.
                  await tx.posSession.updateMany({
                    where: { id: session.id },
                    data: {
                      status: 'CLOSED',
                      controlStatus: 'SUBMITTED',
                      expectedCash,
                      actualCash: declaredCash,
                      variance: calculatedVariance,
                      closedAt: payload.SettledAt ? new Date(payload.SettledAt) : new Date(event.occurredAt),
                      closedBy: isUuid(payload.OperatorId || payload.operatorId) ? (payload.OperatorId || payload.operatorId) : operatorId,
                      updatedAt: new Date(event.occurredAt || Date.now())
                    }
                  });

                  // Queue for Night Audit reconciliation
                  await tx.approvalRequest.create({
                    data: {
                      propertyId: propertyId,
                      type: 'SHIFT_RECONCILIATION',
                      status: 'PENDING',
                      requestedBy: isUuid(payload.OperatorId || payload.operatorId) ? (payload.OperatorId || payload.operatorId) : operatorId,
                      reason: `POS shift reconciliation for session ${session.id}`,
                      idempotencyKey: `POS_SHIFT_RECONCILIATION:${session.id}:${operationId}`,
                      details: {
                        targetType: 'POS_SESSION',
                        targetId: session.id,
                        variance: calculatedVariance,
                        expectedCash: expectedCash,
                        actualCash: declaredCash,
                        businessDate: payload.BusinessDate ? new Date(payload.BusinessDate).toISOString() : session.startedAt.toISOString()
                      },
                      snapshot: {
                        targetType: 'POS_SESSION',
                        targetId: session.id,
                        variance: calculatedVariance,
                        expectedCash,
                        actualCash: declaredCash,
                        businessDate: payload.BusinessDate ? new Date(payload.BusinessDate).toISOString() : session.startedAt.toISOString(),
                        source: 'OFFLINE_POS_SETTLEMENT',
                        deviceId: payload.DeviceId || payload.deviceId || event.deviceId,
                      },
                    }
                  });
              }
          }
          else if (event.eventType === 'POS_SESSION_UPDATED') {
              const sessionId = event.aggregateId;
              const status = payload.Status || payload.status;
              const controlStatus = payload.ControlStatus || payload.controlStatus;
              const closedAt = payload.ClosedAt || payload.closedAt;
              const currentSession = await tx.posSession.findUnique({
                where: { id: event.aggregateId },
                include: { payments: true, cashMovements: true }
              });
              if (!currentSession) {
                throw new Error(`RETRYABLE_SESSION_NOT_FOUND: POS operator session ${event.aggregateId} has not reached the cloud yet`);
              }
              const finalControlStates = ['SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'APPROVED_WITH_VARIANCE', 'HANDOVER_PENDING', 'DEPOSITED', 'RECONCILED', 'HANDED_OVER'];
              if (finalControlStates.includes(String(currentSession.controlStatus)) && status && status !== currentSession.status) {
                const conflict = new Error('CONCURRENCY_CONFLICT: controlled shift cannot be overwritten by a late offline status event');
                (conflict as any).currentVersion =  currentSession.controlStatus;
                throw conflict;
              }

              // Offline close and settlement events are separate records and
              // can arrive out of order. Never let the close projection become
              // SUBMITTED while the declaration is missing. New desktop
              // clients include settlement evidence in this lifecycle event,
              // allowing us to recover atomically when POS_SETTLEMENT was lost
              // or rejected during the original sync.
              const isSubmittedClose = status === 'CLOSED' && controlStatus === 'SUBMITTED';
              if (isSubmittedClose) {
                const settlement = await tx.posSettlement.findFirst({
                  where: { sessionId },
                  orderBy: { settledAt: 'desc' },
                });
                const hasActualCash = payload.ActualCash !== undefined || payload.actualCash !== undefined;
                if (!settlement && !hasActualCash) {
                  throw new Error('RETRYABLE_SETTLEMENT_REQUIRED: POS close cannot be submitted without a cash declaration');
                }

                if (!settlement && hasActualCash) {
                  const cashSales = currentSession.payments
                    .filter((p: any) => ['CONFIRMED', 'PAID'].includes(p.status) && p.method === 'CASH')
                    .reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0);
                  const movementTotal = (types: string[]) => currentSession.cashMovements
                    .filter((m: any) => types.includes(m.type))
                    .reduce((sum: number, m: any) => sum + Number(m.amount || 0), 0);
                  const expectedCash = Number(currentSession.openingCash || 0)
                    + cashSales
                    + movementTotal(['CASH_IN', 'CASH_TRANSFER_IN'])
                    - movementTotal(['CASH_DROP', 'PAID_OUT', 'CASH_TRANSFER_OUT'])
                    - movementTotal(['REFUND', 'REFUND_CASH']);
                  const declaredCash = Number(payload.ActualCash ?? payload.actualCash);
                  if (!Number.isFinite(declaredCash) || declaredCash < 0) {
                    throw new Error('INVALID_SETTLEMENT: offline cash declaration must be a valid non-negative amount');
                  }
                  const calculatedVariance = declaredCash - expectedCash;
                  const settlementOperationId = String(
                    payload.SettlementOperationId
                      || payload.settlementOperationId
                      || `${event.idempotencyKey}:settlement`
                  );

                  await tx.posSettlement.create({
                    data: {
                      id: isUuid(payload.SettlementId || payload.settlementId)
                        ? (payload.SettlementId || payload.settlementId)
                        : crypto.randomUUID(),
                      sessionId,
                      propertyId,
                      outletId: currentSession.outletId,
                      deviceId: payload.DeviceId || payload.deviceId || event.deviceId || 'offline-sync',
                      sessionOwnerId: isUuid(payload.SessionOwnerId || payload.sessionOwnerId)
                        ? (payload.SessionOwnerId || payload.sessionOwnerId)
                        : currentSession.primaryOperatorId || currentSession.openedBy,
                      operatorId: isUuid(payload.OperatorId || payload.operatorId)
                        ? (payload.OperatorId || payload.operatorId)
                        : currentSession.primaryOperatorId || currentSession.openedBy,
                      businessDate: currentSession.businessDate,
                      expectedCash,
                      actualCash: declaredCash,
                      variance: calculatedVariance,
                      authorizerId: isUuid(payload.AuthorizerId || payload.authorizerId)
                        ? (payload.AuthorizerId || payload.authorizerId)
                        : null,
                      settledAt: payload.SettledAt || payload.settledAt
                        ? new Date(payload.SettledAt || payload.settledAt)
                        : new Date(event.occurredAt),
                      status: payload.SettlementStatus || payload.settlementStatus || 'SETTLED',
                      operationId: settlementOperationId,
                    },
                  });

                  // Use the server-calculated values in the projection. The
                  // offline declaration is evidence, not the expected-cash
                  // source of truth.
                  await tx.posSession.update({
                    where: { id: sessionId },
                    data: { expectedCash, actualCash: declaredCash, variance: calculatedVariance },
                  });
                }
              }
              let opStatus;
              if (status === 'RECONCILIATION_REQUIRED' || status === 'CLOSED' || status === 'CLOSING') {
                opStatus = 'ENDED';
              } else if (status === 'OPEN') {
                opStatus = 'ACTIVE';
              }

              await tx.posOperatorSession.updateMany({
                where: { id: sessionId },
                data: {
                  ...(opStatus ? { status: opStatus } : {}),
                  ...(closedAt ? { endedAt: new Date(closedAt) } : {})
                }
              });
              await tx.posSession.updateMany({
                where: { id: sessionId },
                data: {
                  ...(status ? { status } : {}),
                  ...(controlStatus ? { controlStatus } : {}),
                  ...(closedAt ? { closedAt: new Date(closedAt) } : {}),
                  closedBy: operatorId,
                  updatedAt: new Date(event.occurredAt || Date.now())
                }
              });
          }
          else if (event.eventType === 'POS_CASH_MOVEMENT' || event.eventType === 'CASH_MOVEMENT') {
              const operationId = payload.OperationId || payload.operationId || event.idempotencyKey;

              const existing = await tx.posCashMovement.findFirst({
                  where: { operationId }
              });
              if (!existing) {
                  const sessionId = payload.PosSessionId || payload.posSessionId || payload.SessionId || payload.sessionId;
                  const session = await tx.posOperatorSession.findUnique({
                      where: { id: sessionId }
                  });
                  if (!session) {
                      throw new Error(`RETRYABLE_SESSION_NOT_FOUND: POS session ${sessionId} has not reached the cloud yet`);
                  }

                  const requestedSourceAccountId = payload.SourceAccountId || payload.sourceAccountId;
                  const requestedDestinationAccountId = payload.DestinationAccountId || payload.destinationAccountId;
                  const posSession = await tx.posSession.findUnique({
                    where: { id: session.id },
                    select: { outletId: true, bankingModel: true, bankType: true },
                  });
                  const fallbackAccountType = posSession?.bankingModel === 'SERVER_BANKING'
                    ? 'SERVER_BANK'
                    : posSession?.bankingModel === 'STATION_BANKING'
                      ? 'STATION_BANK'
                      : posSession?.bankType === 'EMERGENCY'
                        ? 'EMERGENCY_BANK'
                        : 'CENTRAL_BANK';
                  let fallbackAccount = await tx.cashAccount.findFirst({
                    where: { propertyId, outletId: posSession?.outletId || session.outletId, type: fallbackAccountType, isActive: true },
                    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
                    select: { id: true },
                  });
                  if (!fallbackAccount) {
                    fallbackAccount = await tx.cashAccount.create({
                      data: {
                        propertyId,
                        outletId: posSession?.outletId || session.outletId,
                        name: `${fallbackAccountType.replace('_', ' ')} – POS`,
                        type: fallbackAccountType,
                        isDefault: true,
                        balance: 0,
                        isActive: true,
                      },
                      select: { id: true },
                    });
                  }
                  const sourceAccountId = isUuid(requestedSourceAccountId) ? requestedSourceAccountId : fallbackAccount.id;
                  const destinationAccountId = isUuid(requestedDestinationAccountId) ? requestedDestinationAccountId : fallbackAccount.id;
                  if (!isUuid(sourceAccountId) || !isUuid(destinationAccountId)) {
                      throw new Error(`INVALID_CASH_MOVEMENT: source and destination cash accounts are required for operation ${operationId}`);
                  }

                  await tx.posCashMovement.create({
                      data: {
                          id: payload.Id || payload.id || crypto.randomUUID(),
                          propertyId: propertyId,
                          posSessionId: session.id,
                          deviceId: payload.DeviceId || payload.deviceId || event.deviceId,
                          userId: isUuid(payload.UserId || payload.userId) ? (payload.UserId || payload.userId) : operatorId,
                          amount: Number(payload.Amount ?? payload.amount ?? 0),
                          type: payload.Type || payload.type || 'CASH_IN',
                          sourceAccountId,
                          destinationAccountId,
                          reasonCode: payload.ReasonCode || payload.reasonCode || 'MANUAL',
                          notes: payload.Notes || payload.notes || null,
                          receiptReference: payload.ReceiptReference || payload.receiptReference || null,
                          businessDate: payload.BusinessDate || payload.businessDate ? new Date(payload.BusinessDate || payload.businessDate) : null,
                          operationId,
                          authorizedBy: isUuid(payload.AuthorizedBy || payload.authorizedBy) ? (payload.AuthorizedBy || payload.authorizedBy) : null,
                      }
                  });
              }
          }

          // 4. Save Immutable HotelEvent
          await tx.hotelEvent.create({
            data: {
              id: hotelEventId,
              idempotencyKey: event.idempotencyKey,
              propertyId: event.propertyId,
              deviceId: event.deviceId,
              operatorId,
              aggregateType: event.aggregateType,
              aggregateId: event.aggregateId,
              aggregateVersion: event.aggregateVersion,
              eventType: event.eventType,
              occurredAt: new Date(event.occurredAt || Date.now()),
              sequence: event.sequence,
              payload: payload
            }
          });

          // Optional: Record in Legacy PosProcessedEvent for strict backward compatibility monitoring
          // (Can be removed in Phase 3.7)
          await tx.posProcessedEvent.create({
            data: {
              eventId: event.idempotencyKey,
              terminalId: event.deviceId,
              outletId: terminal.outletId,
              sessionId: payload.SessionId || null,
              operatorId: event.operatorId || null,
              entityType: event.aggregateType,
              entityId: event.aggregateId,
              operation: event.eventType,
              payload: payload,
              createdAt: new Date()
            }
          });

          accepted.push(event.id);
          results.push({ id: event.id, status: 'SYNCED', idempotencyKey: event.idempotencyKey });
          lastSequenceNumber = event.sequence;
        }, { maxWait: 10000, timeout: 30000 });
        
        // 5. Post-transaction notifications for mobile parity
        // Emit only after successful DB commit
        if (event.aggregateType === 'POS_ORDER' && ['ORDER_UPDATED', 'ORDER_COMPLETED', 'ORDER_CLOSED'].includes(String(event.eventType))) {
            try {
                const onlinePayload = typeof event.payloadJson === 'string'
                  ? JSON.parse(event.payloadJson || '{}')
                  : (event.payloadJson || {});
                await reconcileOnlineCommerceStatus(event, onlinePayload);
            } catch (commerceNotificationError) {
                // The POS event is already committed. Notification failure must
                // not turn a successful financial sync into a retry/duplicate;
                // the notification log remains available for reconciliation.
                console.error('[POS Sync] Failed to reconcile online Commerce status:', commerceNotificationError);
            }
        }
        if (event.eventType === 'PAYMENT_RECORDED') {
            try {
                const syncedPayload = typeof event.payloadJson === 'string' ? JSON.parse(event.payloadJson || '{}') : (event.payloadJson || {});
                const method = String(syncedPayload.Method || syncedPayload.method || '').toUpperCase();
                const orderId = syncedPayload.OrderId || syncedPayload.orderId || event.aggregateId;
                if (method === 'ROOM_CHARGE') {
                    const roomChargeOrder = await prisma.posOrder.findUnique({
                        where: { id: orderId },
                        select: {
                            folioId: true,
                            reservationId: true,
                            propertyId: true,
                            property: { select: { organizationId: true } },
                        }
                    });
                    const reservation = roomChargeOrder?.reservationId
                      ? await prisma.reservation.findUnique({ where: { id: roomChargeOrder.reservationId }, select: { primaryGuestId: true } })
                      : null;
                    const guest = reservation?.primaryGuestId
                      ? await prisma.guest.findUnique({ where: { id: reservation.primaryGuestId }, select: { firstName: true, lastName: true } })
                      : null;
                    const reservationRoom = roomChargeOrder?.reservationId
                      ? await prisma.reservationRoom.findFirst({ where: { reservationId: roomChargeOrder.reservationId }, select: { room: { select: { number: true } } } })
                      : null;
                    if (roomChargeOrder?.folioId && roomChargeOrder.property.organizationId) {
                        const guestName = guest ? `${guest.firstName} ${guest.lastName}`.trim() : 'Guest';
                        const roomNumber = reservationRoom?.room?.number || '—';
                        await NotificationEngine.emit({
                            type: 'POS_ROOM_CHARGE_POSTED',
                            organizationId: roomChargeOrder.property.organizationId,
                            propertyId: roomChargeOrder.propertyId,
                            entityType: 'folio',
                            entityId: roomChargeOrder.folioId,
                            metadata: {
                                notificationType: 'POS_ROOM_CHARGE_POSTED',
                                guestName,
                                roomNumber,
                                amount: Number(syncedPayload.Amount || syncedPayload.amount || 0),
                                currency: syncedPayload.Currency || syncedPayload.currency || 'NGN',
                                orderId,
                                folioId: roomChargeOrder.folioId,
                            },
                            idempotencyKey: `sync_POS_ROOM_CHARGE_${event.idempotencyKey || event.id}`,
                        });
                    }
                }
            } catch (notifErr) {
                console.error(`[POS Sync] Failed to emit room charge notification for ${event.eventType}:`, notifErr);
            }
        }
        if (event.aggregateType === 'POS_ORDER' && (event.eventType === 'ORDER_CLOSED' || event.eventType === 'ORDER_COMPLETED' || event.eventType === 'ORDER_CREATED')) {
            try {
                let operatorName = "Sync Service";
                if (event.operatorId) {
                    const op = await prisma.staff.findFirst({ where: { OR: [{ userId: event.operatorId }, { id: event.operatorId }] }, select: { firstName: true, lastName: true } });
                    if (op) operatorName = `${op.firstName} ${op.lastName}`.trim();
                }

                let outletName = terminal.outletId;
                if (terminal.outletId) {
                    const out = await prisma.posOutlet.findUnique({ where: { id: terminal.outletId }, select: { name: true } });
                    if (out) outletName = out.name;
                }

                const payload = typeof event.payloadJson === 'string' ? JSON.parse(event.payloadJson || '{}') : (event.payloadJson || {});
                let amount = Number(payload.Total || payload.total || 0);
                let orderNumber = payload.OrderNumber || payload.orderNumber || event.aggregateId;
                let items = payload.Items || payload.items || [];
                let itemsCount = items.length;
                
                // On ORDER_CLOSED, the desktop payload is just a status update and lacks the full total and items.
                // Fetch the authoritative order details from the database.
                if (amount === 0 || event.eventType === 'ORDER_CLOSED' || event.eventType === 'ORDER_COMPLETED') {
                    const dbOrder = await prisma.posOrder.findUnique({
                        where: { id: event.aggregateId },
                        include: { items: true }
                    });
                    if (dbOrder) {
                        amount = Number(dbOrder.total || 0);
                        orderNumber = dbOrder.orderNumber;
                        itemsCount = dbOrder.items.length;
                    }
                }
                
                // Get org ID securely 
                const property = await prisma.property.findUnique({ where: { id: terminal.propertyId }, select: { organizationId: true, id: true } });
                
                if (property?.organizationId) {
                  await NotificationEngine.emit({
                    type: "POS_SALE_SYNCED",
                    organizationId: property.organizationId,
                    propertyId: property.id,
                    entityType: "order",
                    entityId: event.aggregateId,
                    metadata: {
                      total: amount,
                      currency: "NGN",
                      operatorName: operatorName,
                      orderNumber: orderNumber,
                      outletName: outletName,
                      itemsCount: itemsCount,
                      eventType: event.eventType
                    },
                    idempotencyKey: `sync_POS_SALE_${event.eventType}_${event.idempotencyKey || event.id}`
                  });
                }
            } catch (notifErr) {
                console.error(`[Push Sync] Failed to emit notification for ${event.eventType}:`, notifErr);
            }
        }
        
      } catch (err: any) {
        if (err.message === 'IDEMPOTENCY_DUPLICATE') {
           alreadyProcessed.push(event.id);
           results.push({ id: event.id, status: err.existingEvent?.syncConflict ? 'CONFLICT' : 'SYNCED', idempotencyKey: event.idempotencyKey });
        } else if (err.message === 'CONCURRENCY_CONFLICT') {
           if (event.aggregateType === 'POS_ORDER' && event.eventType === 'ORDER_CREATED') {
             blockedParentOrderIds.add(event.aggregateId);
           }
           let expectedVersion = err.currentVersion || event.aggregateVersion;
           try {
             await prisma.$transaction(async (tx2: any) => {
                const ev = await tx2.hotelEvent.create({
                  data: {
                    id: hotelEventId,
                    idempotencyKey: event.idempotencyKey,
                    propertyId: event.propertyId,
                    deviceId: event.deviceId,
                    operatorId,
                    aggregateType: event.aggregateType,
                    aggregateId: event.aggregateId,
                    aggregateVersion: event.aggregateVersion,
                    eventType: event.eventType,
                    occurredAt: new Date(event.occurredAt || Date.now()),
                    sequence: event.sequence,
                    payload: typeof event.payloadJson === 'string' ? JSON.parse(event.payloadJson || '{}') : event.payloadJson
                  }
                });
                
                await tx2.syncConflict.create({
                  data: {
                    propertyId: event.propertyId,
                    hotelEventId: ev.id,
                    aggregateType: event.aggregateType,
                    aggregateId: event.aggregateId,
                    expectedVersion: expectedVersion,
                    receivedVersion: event.aggregateVersion,
                    conflictReason: 'Optimistic Concurrency Failure: POS terminal operated on stale state.',
                    status: 'PENDING'
                  }
                });
             });
             conflicts.push(event.id);
             results.push({ id: event.id, status: 'CONFLICT', idempotencyKey: event.idempotencyKey, error: 'Concurrency conflict. Manager resolution required.' });
           } catch (conflictErr: any) {
             rejected.push(event.id);
             results.push({ id: event.id, status: 'FAILED', idempotencyKey: event.idempotencyKey, error: 'Failed to record conflict state.' });
           }
        } else if (err.message?.startsWith('RETRYABLE_')
          || err.message?.startsWith('NIGHT_AUDIT_REQUIRED:')
          || err.message?.startsWith('NIGHT_AUDIT_IN_PROGRESS:')
          || err.code === 'P2028'
          || /transaction (already closed|not found|expired)/i.test(String(err.message || ''))) {
           rejected.push(event.id);
           results.push({ id: event.id, status: 'RETRY', idempotencyKey: event.idempotencyKey, error: `RETRYABLE_TRANSACTION: ${err.message}` });
        } else {
           console.error(`Error processing POS event ${event.id}:`, err);
           if (event.aggregateType === 'POS_ORDER' && event.eventType === 'ORDER_CREATED') {
             blockedParentOrderIds.add(event.aggregateId);
           }
           rejected.push(event.id);
           results.push({ id: event.id, status: 'FAILED', idempotencyKey: event.idempotencyKey, error: err.message });
        }
      }
    }

    for (const result of results) {
      if (result.status !== 'SYNCED') continue;
      const syncedEvent = orderedEvents.find((event: any) => String(event.id) === String(result.id));
      if (!syncedEvent || syncedEvent.eventType === 'SUPPORT_SYNC_ERROR') continue;
      await resolveOfflineSyncTicket(prisma, {
        organizationId: terminal.organisationId,
        propertyId,
        channel: 'POS',
        eventId: String(syncedEvent.id),
        eventType: syncedEvent.eventType,
        aggregateType: syncedEvent.aggregateType,
        aggregateId: String(syncedEvent.aggregateId),
      });
    }

    console.info(`[sync/pos-push] request=${requestId} completed accepted=${accepted.length} alreadyProcessed=${alreadyProcessed.length} rejected=${rejected.length} conflicts=${conflicts.length}`);
    return NextResponse.json({
      accepted,
      alreadyProcessed,
      rejected,
      conflicts,
      serverCursor: `seq_${lastSequenceNumber}`,
      results
    }, { status: 200 });

  } catch (error) {
    console.error(`[sync/pos-push] request=${requestId} failed`, error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
