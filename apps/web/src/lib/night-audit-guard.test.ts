import { describe, expect, it, vi } from 'vitest';

// The date reconciliation helpers are pure; keep the database client out of
// this unit test so it runs without a generated Prisma client.
vi.mock('@hotel-pms/db', () => ({ default: {} }));

import { reconcileOfflineSessionOpenDate } from './night-audit-guard';

describe('reconcileOfflineSessionOpenDate', () => {
  it('corrects a stale cached date when the session was opened on the current property date', () => {
    const result = reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-11-28T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-11-27T00:00:00.000Z'),
      occurredAt: new Date('2026-11-28T10:43:02.000Z'),
      timezone: 'Africa/Lagos',
    });

    expect(result).toEqual({
      businessDate: new Date('2026-11-28T00:00:00.000Z'),
      corrected: true,
    });
  });

  it('keeps a valid session date unchanged', () => {
    const result = reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-11-28T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-11-28T00:00:00.000Z'),
      occurredAt: new Date('2026-11-28T10:43:02.000Z'),
      timezone: 'Africa/Lagos',
    });

    expect(result).toEqual({
      businessDate: new Date('2026-11-28T00:00:00.000Z'),
      corrected: false,
    });
  });

  it('does not silently create a historical shift several days after its date', () => {
    expect(() => reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-11-30T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-11-27T00:00:00.000Z'),
      occurredAt: new Date('2026-11-28T10:43:02.000Z'),
      timezone: 'Africa/Lagos',
    })).toThrow('NIGHT_AUDIT_REQUIRED');
  });

  it('does not correct a session that is more than one day stale', () => {
    expect(() => reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-11-28T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-11-26T00:00:00.000Z'),
      occurredAt: new Date('2026-11-28T10:43:02.000Z'),
      timezone: 'Africa/Lagos',
    })).toThrow('NIGHT_AUDIT_REQUIRED');
  });

  it('rejects a session date ahead of the cloud property date', () => {
    expect(() => reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-11-28T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-11-29T00:00:00.000Z'),
      occurredAt: new Date('2026-11-28T10:43:02.000Z'),
      timezone: 'Africa/Lagos',
    })).toThrow('ahead of the property date');
  });

  it('accepts a multi-day stale session when a manager approved CLOUD_DATE recovery', () => {
    const result = reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-12-21T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-12-18T00:00:00.000Z'),
      occurredAt: new Date('2026-12-21T10:05:38.000Z'),
      timezone: 'Africa/Lagos',
      approvedRecovery: { approvalId: 'approval-1', decision: 'CLOUD_DATE' },
    });

    expect(result).toEqual({
      businessDate: new Date('2026-12-21T00:00:00.000Z'),
      corrected: true,
      recoveryApplied: true,
      recoveryDecision: 'CLOUD_DATE',
      approvalId: 'approval-1',
    });
  });

  it('keeps the original date with approval only while that date is still the open business date', () => {
    const result = reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-12-18T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-12-18T00:00:00.000Z'),
      occurredAt: new Date('2026-12-21T10:05:38.000Z'),
      timezone: 'Africa/Lagos',
      approvedRecovery: { approvalId: 'approval-2', decision: 'ORIGINAL_DATE' },
    });

    expect(result).toEqual({
      businessDate: new Date('2026-12-18T00:00:00.000Z'),
      corrected: false,
      recoveryApplied: true,
      recoveryDecision: 'ORIGINAL_DATE',
      approvalId: 'approval-2',
    });

    expect(() => reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-12-21T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-12-18T00:00:00.000Z'),
      occurredAt: new Date('2026-12-21T10:05:38.000Z'),
      timezone: 'Africa/Lagos',
      approvedRecovery: { approvalId: 'approval-3', decision: 'ORIGINAL_DATE' },
    })).toThrow('NIGHT_AUDIT_REQUIRED');
  });

  it('still rejects a multi-day stale session without a manager approval', () => {
    expect(() => reconcileOfflineSessionOpenDate({
      propertyBusinessDate: new Date('2026-12-21T00:00:00.000Z'),
      sessionBusinessDate: new Date('2026-12-18T00:00:00.000Z'),
      occurredAt: new Date('2026-12-21T10:05:38.000Z'),
      timezone: 'Africa/Lagos',
    })).toThrow('NIGHT_AUDIT_REQUIRED');
  });
});
