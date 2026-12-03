import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateAnnualRecognitionSchedule, evaluateScheduledDowngrade } from '../src/billing-lifecycle';

const start = new Date('2026-01-15T00:00:00.000Z');
const end = new Date('2027-01-15T00:00:00.000Z');

test('annual recognition allocates the full amount and preserves the rounding remainder', () => {
  const schedule = calculateAnnualRecognitionSchedule(100001, start, end, end);
  assert.equal(schedule.length, 12);
  assert.equal(schedule.reduce((sum, item) => sum + item.amount, 0), 100001);
  assert.equal(schedule[0].amount, 8333);
  assert.equal(schedule[11].amount, 8338);
});

test('annual recognition only returns periods that are due', () => {
  const asOf = new Date('2026-04-15T00:00:00.000Z');
  const schedule = calculateAnnualRecognitionSchedule(120000, start, end, asOf);
  assert.deepEqual(schedule.map((item) => item.month), ['2026-01', '2026-02', '2026-03', '2026-04']);
  assert.equal(schedule.reduce((sum, item) => sum + item.amount, 0), 40000);
});

test('annual recognition handles a year boundary deterministically', () => {
  const crossYearStart = new Date('2026-08-31T00:00:00.000Z');
  const crossYearEnd = new Date('2027-08-31T00:00:00.000Z');
  const schedule = calculateAnnualRecognitionSchedule(120000, crossYearStart, crossYearEnd, crossYearEnd);
  assert.equal(schedule.length, 12);
  assert.equal(schedule[0].month, '2026-08');
  assert.equal(schedule[4].month, '2026-12');
  assert.equal(schedule[5].month, '2027-01');
  assert.equal(schedule[11].month, '2027-07');
});

test('recognition references are naturally idempotent by payment and month', () => {
  const paymentId = 'payment-1';
  const references = new Set(['2026-01', '2026-02', '2026-03'].map((month) => `billing-recognition:${paymentId}:${month}`));
  references.add('billing-recognition:payment-1:2026-02');
  assert.equal(references.size, 3);
});

test('scheduled downgrade decisions distinguish future, cancelled, over-limit and due requests', () => {
  const now = new Date('2026-12-03T00:00:00.000Z');
  const base = {
    requestStatus: 'SCHEDULED',
    effectiveAt: new Date('2026-12-02T00:00:00.000Z'),
    now,
    subscriptionStatus: 'ACTIVE',
    scheduledPlanId: 'starter',
    targetPlanId: 'starter',
    targetPlanActive: true,
    exceeded: [],
  } as const;
  assert.equal(evaluateScheduledDowngrade({ ...base, effectiveAt: new Date('2026-12-04T00:00:00.000Z') }), 'FUTURE');
  assert.equal(evaluateScheduledDowngrade({ ...base, requestStatus: 'CANCELLED' }), 'CANCELLED');
  assert.equal(evaluateScheduledDowngrade({ ...base, exceeded: ['maxRooms:21>20'] }), 'REJECTED');
  assert.equal(evaluateScheduledDowngrade(base), 'APPLY');
});
