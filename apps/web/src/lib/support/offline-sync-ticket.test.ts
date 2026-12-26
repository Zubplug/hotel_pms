import assert from 'node:assert/strict';
import test from 'node:test';
import { createOfflineSyncTicket } from './offline-sync-ticket';

function makeMockDb() {
  let created: any = null;
  return {
    getCreated: () => created,
    supportTicket: {
      findUnique: async () => null,
      create: async (args: any) => {
        created = args.data;
        return created;
      },
    },
  };
}

test('classifies Windows Winsock WSANO_DATA DNS failure as retryable TRANSIENT_TRANSPORT / NORMAL', async () => {
  const db = makeMockDb();
  const ticket = await createOfflineSyncTicket(db, {
    organizationId: 'org-1',
    propertyId: 'prop-1',
    deviceId: 'dev-1',
    channel: 'POS',
    idempotencyKey: 'SUPPORT_SYNC_ERROR:POS:abc',
    eventType: 'POS_CASH_MOVEMENT',
    aggregateType: 'POS_CASH_MOVEMENT',
    aggregateId: '06d1ecd1-49a1-451d-87d5-b8a8f79d0cb3',
    error: 'The requested name is valid, but no data of the requested type was found. (pms.zubplug.com.ng:443)',
    attemptCount: 237,
  });

  assert.equal(ticket.priority, 'NORMAL');
  assert.equal(ticket.metadata.failureClass, 'TRANSIENT_TRANSPORT');
  assert.equal(ticket.metadata.retryable, true);
  assert.match(ticket.description, /temporarily interrupted/i);
});

test('keeps permanent rejections as PERMANENT / HIGH / non-retryable', async () => {
  const db = makeMockDb();
  const ticket = await createOfflineSyncTicket(db, {
    organizationId: 'org-1',
    propertyId: 'prop-1',
    channel: 'POS',
    idempotencyKey: 'SUPPORT_SYNC_ERROR:POS:def',
    eventType: 'POS_CASH_MOVEMENT',
    aggregateType: 'POS_CASH_MOVEMENT',
    aggregateId: 'agg-2',
    error: 'INVALID_CASH_MOVEMENT: source and destination cash accounts are required',
  });

  assert.equal(ticket.priority, 'HIGH');
  assert.equal(ticket.metadata.failureClass, 'PERMANENT');
  assert.equal(ticket.metadata.retryable, false);
});
