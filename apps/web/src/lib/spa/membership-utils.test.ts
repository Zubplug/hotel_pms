import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMembershipEndDate,
  computeUnitCreditValue,
  validatePrepaidCreditRedemption,
} from './membership-utils';

test('computeUnitCreditValue splits package price evenly across credits', () => {
  assert.equal(computeUnitCreditValue(150000, 5), 30000);
  assert.equal(computeUnitCreditValue(280000, 10), 28000);
});

test('computeMembershipEndDate computes monthly, quarterly, and annual cycles accurately', () => {
  const start = new Date('2026-01-15T10:00:00.000Z');
  assert.equal(computeMembershipEndDate(start, 'MONTHLY').toISOString().slice(0, 10), '2026-02-15');
  assert.equal(computeMembershipEndDate(start, 'QUARTERLY').toISOString().slice(0, 10), '2026-04-15');
  assert.equal(computeMembershipEndDate(start, 'ANNUAL').toISOString().slice(0, 10), '2027-01-15');
});

test('validatePrepaidCreditRedemption enforces remaining credits and expiry and outputs exact deferred revenue release', () => {
  const res = validatePrepaidCreditRedemption({
    source: {
      id: 'pkg-1',
      status: 'ACTIVE',
      remainingCredits: 1,
      unitAllocatedValue: 30000,
      expiresAt: '2027-01-01T00:00:00.000Z',
    },
    creditsRequested: 1,
    now: new Date('2026-12-13T12:00:00.000Z'),
  });
  assert.deepEqual(res, {
    nextRemaining: 0,
    nextStatus: 'EXHAUSTED',
    recognizedRevenueAmount: 30000,
  });

  assert.throws(
    () =>
      validatePrepaidCreditRedemption({
        source: {
          id: 'pkg-2',
          status: 'ACTIVE',
          remainingCredits: 4,
          unitAllocatedValue: 25000,
          expiresAt: '2026-12-01T00:00:00.000Z',
        },
        creditsRequested: 1,
        now: new Date('2026-12-13T12:00:00.000Z'),
      }),
    /expired/i,
  );
});
