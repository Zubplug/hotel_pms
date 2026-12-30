import { createHash } from 'crypto';

/**
 * Creates an idempotent HQ support ticket for a desktop sync diagnostic.
 * The original local event is never changed or acknowledged by this helper.
 */
export async function createOfflineSyncTicket(db: any, input: {
  organizationId: string;
  propertyId: string;
  deviceId?: string | null;
  operatorId?: string | null;
  channel: 'FRONTDESK' | 'POS' | 'SPA';
  idempotencyKey: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  error: string;
  attemptCount?: number;
  occurredAt?: string | Date | null;
}) {
  const digest = createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 24).toUpperCase();
  const number = `LC-SYNC-${digest}`;
  const existing = await db.supportTicket.findUnique({ where: { number } });
  if (existing) return existing;

  const isPermanentFailure = /DEAD.?LETTER|PERMANENT|UNAUTHORIZED|REJECTED|INVALID/i.test(input.error);
  const isTransientTransportFailure = /TIMEOUT|TIMED\s+OUT|NETWORK|GATEWAY|503|502|504|HTTPREQUESTEXCEPTION|SOCKETEXCEPTION|CONNECTION.*(?:RESET|CLOSED|REFUSED)|FORCIBLY CLOSED|UNREACHABLE|OPERATION\s+(?:WAS\s+)?CANCEL(?:L)?ED|TRANSPORT|SSL|TLS|EPIPE|ECONNRESET|ECONNREFUSED|DNS|NO\s+SUCH\s+HOST|HOST\s+NOT\s+FOUND|NAME\s+OR\s+SERVICE\s+NOT\s+KNOWN|REQUESTED\s+NAME\s+IS\s+VALID|NO\s+DATA\s+OF\s+THE\s+REQUESTED\s+TYPE|WSANO_DATA|WSAHOST_NOT_FOUND|EAI_AGAIN/i.test(input.error);
  const priority = isPermanentFailure
    ? 'HIGH'
    : isTransientTransportFailure ? 'NORMAL' : 'HIGH';
  const description = isTransientTransportFailure
    ? [
        `An offline ${input.channel === 'POS' ? 'POS' : 'Front Desk'} synchronization request was temporarily interrupted before the cloud response was received.`,
        `Operation: ${input.eventType} · ${input.aggregateType}/${input.aggregateId}`,
        `Transport detail: ${input.error}`,
        'The original local event remains queued and retryable. No cloud financial posting is assumed until an idempotent retry is confirmed.',
      ].join('\n')
    : [
        `An offline ${input.channel === 'POS' ? 'POS' : 'Front Desk'} synchronization event was not accepted by the cloud.`,
        `Operation: ${input.eventType} · ${input.aggregateType}/${input.aggregateId}`,
        `Error: ${input.error}`,
        'The original local event remains in the desktop queue for retry or controlled resolution.',
      ].join('\n');
  return db.supportTicket.create({
    data: {
      organizationId: input.organizationId,
      number,
      subject: `${input.channel} synchronization requires attention`,
      description,
      status: 'OPEN',
      priority,
      requesterEmail: `offline-device:${input.deviceId || 'unknown'}`,
      metadata: {
        source: 'OFFLINE_SYNC',
        channel: input.channel,
        propertyId: input.propertyId,
        deviceId: input.deviceId || null,
        operatorId: input.operatorId || null,
        idempotencyKey: input.idempotencyKey,
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        error: input.error.slice(0, 4000),
        retryable: isTransientTransportFailure,
        failureClass: isPermanentFailure ? 'PERMANENT' : isTransientTransportFailure ? 'TRANSIENT_TRANSPORT' : 'UNKNOWN',
        attemptCount: input.attemptCount || 0,
        occurredAt: input.occurredAt ? new Date(input.occurredAt).toISOString() : null,
      },
    },
  });
}

/**
 * Closes a legacy or current offline-sync diagnostic once the original event
 * is confirmed by the cloud. This is deliberately scoped to one matching
 * ticket and never changes the financial event itself.
 */
export async function resolveOfflineSyncTicket(db: any, input: {
  organizationId: string;
  propertyId: string;
  channel: 'FRONTDESK' | 'POS' | 'SPA';
  eventId?: string | null;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
}) {
  const openTickets = await db.supportTicket.findMany({
    where: { organizationId: input.organizationId, status: 'OPEN' },
    select: { id: true, metadata: true },
  });
  const matches = openTickets.filter((ticket: any) => {
    const metadata = ticket.metadata && typeof ticket.metadata === 'object' ? ticket.metadata : {};
    if (metadata.source !== 'OFFLINE_SYNC'
      || metadata.channel !== input.channel
      || metadata.propertyId !== input.propertyId
      || metadata.eventType !== input.eventType
      || metadata.aggregateType !== input.aggregateType
      || metadata.aggregateId !== input.aggregateId) return false;

    const eventIds = Array.isArray(metadata.eventIds) ? metadata.eventIds.map(String) : [];
    return eventIds.length === 0 || !input.eventId || eventIds.includes(String(input.eventId));
  });

  // If several diagnostics describe the same aggregate, leave them for HQ
  // rather than closing an ambiguous ticket automatically.
  if (matches.length !== 1) return null;
  const ticket = matches[0];
  const currentMetadata = ticket.metadata && typeof ticket.metadata === 'object' ? ticket.metadata : {};
  return db.supportTicket.update({
    where: { id: ticket.id },
    data: {
      status: 'RESOLVED',
      resolvedAt: new Date(),
      metadata: {
        ...currentMetadata,
        resolvedAutomatically: true,
        resolutionReason: 'OFFLINE_SYNC_CONFIRMED',
        resolvedEventId: input.eventId || null,
        resolvedAt: new Date().toISOString(),
      },
    },
  });
}
