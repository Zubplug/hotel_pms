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
  channel: 'FRONTDESK' | 'POS';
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

  const priority = /DEAD.?LETTER|PERMANENT|UNAUTHORIZED|REJECTED|INVALID/i.test(input.error)
    ? 'HIGH'
    : /TIMEOUT|NETWORK|GATEWAY|503|502|504/i.test(input.error) ? 'NORMAL' : 'HIGH';
  return db.supportTicket.create({
    data: {
      organizationId: input.organizationId,
      number,
      subject: `${input.channel} synchronization requires attention`,
      description: [
        `An offline ${input.channel === 'POS' ? 'POS' : 'Front Desk'} synchronization event was not accepted by the cloud.`,
        `Operation: ${input.eventType} · ${input.aggregateType}/${input.aggregateId}`,
        `Error: ${input.error}`,
        'The original local event remains in the desktop queue for retry or controlled resolution.',
      ].join('\n'),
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
        attemptCount: input.attemptCount || 0,
        occurredAt: input.occurredAt ? new Date(input.occurredAt).toISOString() : null,
      },
    },
  });
}
