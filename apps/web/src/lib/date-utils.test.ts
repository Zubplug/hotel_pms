import { describe, expect, it } from 'vitest';
import {
  formatUtcDateKey,
  getNextBusinessDate,
  parseBusinessDateToLocalDate,
  parseUtcDateOnly,
  reconcileOfflineReservationDates,
  resolveBusinessDateRangeFilter,
  validateReservationBusinessDates,
} from './date-utils';

describe('date-utils business date reservation helpers', () => {
  it('parses business date strings to UTC midnight without timezone drift', () => {
    const utcDate = parseUtcDateOnly('2026-12-24T23:55:00.000Z');
    expect(utcDate).not.toBeNull();
    expect(formatUtcDateKey(utcDate!)).toBe('2026-12-24');
    expect(formatUtcDateKey(getNextBusinessDate(utcDate!))).toBe('2026-12-25');
  });

  it('parses authoritative ISO business dates to matching local calendar day', () => {
    const local = parseBusinessDateToLocalDate('2026-12-24T00:00:00.000Z');
    expect(local).not.toBeNull();
    expect(local!.getFullYear()).toBe(2026);
    expect(local!.getMonth()).toBe(11);
    expect(local!.getDate()).toBe(24);
  });

  it('accepts a pre-audit midnight walk-in on the active business day (24th -> 25th)', () => {
    const result = validateReservationBusinessDates({
      checkIn: '2026-12-24',
      checkOut: '2026-12-25',
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      isWalkIn: true,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(formatUtcDateKey(result.checkIn)).toBe('2026-12-24');
      expect(formatUtcDateKey(result.checkOut)).toBe('2026-12-25');
    }
  });

  it('rejects a walk-in stamped with the post-midnight calendar day before Night Audit rollover', () => {
    const result = validateReservationBusinessDates({
      checkIn: '2026-12-25',
      checkOut: '2026-12-26',
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      isWalkIn: true,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('2026-12-24');
    }
  });

  it('allows future non-walk-in bookings starting on or after the active business day', () => {
    const future = validateReservationBusinessDates({
      checkIn: '2026-12-27',
      checkOut: '2026-12-29',
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      isWalkIn: false,
    });
    expect(future.ok).toBe(true);
  });

  it('rejects a same-day non-walk-in reservation', () => {
    const sameDay = validateReservationBusinessDates({
      checkIn: '2026-12-24',
      checkOut: '2026-12-25',
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      isWalkIn: false,
    });

    expect(sameDay.ok).toBe(false);
    if (!sameDay.ok) {
      expect(sameDay.message).toContain('must start after');
    }
  });

  it('rejects reservations with check-in earlier than the active business day', () => {
    const past = validateReservationBusinessDates({
      checkIn: '2026-12-23',
      checkOut: '2026-12-24',
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
    });
    expect(past.ok).toBe(false);
  });

  it('cloud authoritatively corrects a stale-calendar offline walk-in (25th->26th when cloud businessDate is 24th)', () => {
    const reconciled = reconcileOfflineReservationDates({
      checkIn: '2026-12-25',
      checkOut: '2026-12-26',
      propertyBusinessDate: new Date('2026-12-24T00:00:00.000Z'),
      isWalkIn: true,
    });
    expect(reconciled.corrected).toBe(true);
    expect(reconciled.closedBusinessDateSync).toBe(false);
    expect(formatUtcDateKey(reconciled.checkIn)).toBe('2026-12-24');
    expect(formatUtcDateKey(reconciled.checkOut)).toBe('2026-12-25');
  });

  it('accepts without blocking an offline stay synced after cloud Night Audit rolled forward', () => {
    const reconciled = reconcileOfflineReservationDates({
      checkIn: '2026-12-24',
      checkOut: '2026-12-25',
      propertyBusinessDate: new Date('2026-12-25T00:00:00.000Z'),
      isWalkIn: true,
    });
    expect(reconciled.corrected).toBe(false);
    expect(reconciled.closedBusinessDateSync).toBe(true);
    expect(formatUtcDateKey(reconciled.checkIn)).toBe('2026-12-24');
    expect(formatUtcDateKey(reconciled.checkOut)).toBe('2026-12-25');
  });

  it('rolls a stale offline walk-in into the new business day when created after rollover', () => {
    const reconciled = reconcileOfflineReservationDates({
      checkIn: '2026-12-15',
      checkOut: '2026-12-16',
      propertyBusinessDate: '2026-12-16',
      clientBusinessDate: '2026-12-15',
      occurredAt: '2026-12-16T01:30:00.000Z',
      propertyTimezone: 'Africa/Lagos',
      isWalkIn: true,
    });

    expect(reconciled.corrected).toBe(true);
    expect(reconciled.correctionReason).toBe('STALE_OFFLINE_ROLLOVER');
    expect(formatUtcDateKey(reconciled.checkIn)).toBe('2026-12-16');
    expect(formatUtcDateKey(reconciled.checkOut)).toBe('2026-12-17');
  });

  it('keeps a walk-in genuinely created on the previous business day unchanged', () => {
    const reconciled = reconcileOfflineReservationDates({
      checkIn: '2026-12-15',
      checkOut: '2026-12-16',
      propertyBusinessDate: '2026-12-16',
      clientBusinessDate: '2026-12-15',
      occurredAt: '2026-12-15T22:30:00.000Z',
      propertyTimezone: 'Africa/Lagos',
      isWalkIn: true,
    });

    expect(reconciled.corrected).toBe(false);
    expect(reconciled.closedBusinessDateSync).toBe(true);
    expect(formatUtcDateKey(reconciled.checkIn)).toBe('2026-12-15');
    expect(formatUtcDateKey(reconciled.checkOut)).toBe('2026-12-16');
  });

  it('anchors POS today/yesterday/week filters to property businessDate rather than wall clock', () => {
    const todayRange = resolveBusinessDateRangeFilter({
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      range: 'today',
    });
    expect(todayRange).toBeDefined();
    expect(formatUtcDateKey(todayRange!.gte)).toBe('2026-12-24');
    expect(formatUtcDateKey(todayRange!.lt!)).toBe('2026-12-25');

    const yesterdayRange = resolveBusinessDateRangeFilter({
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      range: 'yesterday',
    });
    expect(yesterdayRange).toBeDefined();
    expect(formatUtcDateKey(yesterdayRange!.gte)).toBe('2026-12-23');
    expect(formatUtcDateKey(yesterdayRange!.lt!)).toBe('2026-12-24');

    // 2026-12-24 is Thursday -> Monday is 2026-12-21
    const weekRange = resolveBusinessDateRangeFilter({
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      range: 'week',
    });
    expect(weekRange).toBeDefined();
    expect(formatUtcDateKey(weekRange!.gte)).toBe('2026-12-21');
    expect(formatUtcDateKey(weekRange!.lt!)).toBe('2026-12-25');

    const explicitRange = resolveBusinessDateRangeFilter({
      businessDate: new Date('2026-12-24T00:00:00.000Z'),
      explicitDate: '2026-12-22',
      range: 'today',
    });
    expect(explicitRange).toBeDefined();
    expect(formatUtcDateKey(explicitRange!.gte)).toBe('2026-12-22');
    expect(formatUtcDateKey(explicitRange!.lt!)).toBe('2026-12-23');

    expect(resolveBusinessDateRangeFilter({ businessDate: '2026-12-24', range: 'all' })).toBeUndefined();
  });
});
