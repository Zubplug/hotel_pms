import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VENUE_TIMEZONE,
  formatVenueClock,
  formatVenueDayLabel,
  getVenueDayKey,
  getVenueDayRange,
  parseVenueInstant,
  resolveVenueTimeZone,
  shiftVenueDayKey,
} from '../lib/events/venue-time';

describe('Front Desk Events Nigeria / Venue Timezone Handling', () => {
  it('defaults empty or desktop legacy UTC timezone on NGN properties to Africa/Lagos', () => {
    expect(resolveVenueTimeZone(undefined, 'NGN')).toBe(DEFAULT_VENUE_TIMEZONE);
    expect(resolveVenueTimeZone('', 'NGN')).toBe(DEFAULT_VENUE_TIMEZONE);
    expect(resolveVenueTimeZone('UTC', 'NGN')).toBe(DEFAULT_VENUE_TIMEZONE);
    expect(resolveVenueTimeZone('UTC', null)).toBe(DEFAULT_VENUE_TIMEZONE);
    expect(resolveVenueTimeZone('Europe/London', 'GBP')).toBe('Europe/London');
  });

  it('parses naive SQLite ISO timestamps identically to Postgres UTC ISO timestamps in Africa/Lagos', () => {
    const sqliteNaive = parseVenueInstant('2026-12-03T08:00:00');
    const postgresIso = parseVenueInstant('2026-12-03T08:00:00.000Z');
    expect(sqliteNaive.getTime()).toBe(postgresIso.getTime());
    // 08:00 UTC is 09:00 WAT (Nigeria time, UTC+1)
    expect(formatVenueClock(sqliteNaive, 'Africa/Lagos')).toBe('09:00');
    expect(formatVenueClock(postgresIso, 'Africa/Lagos')).toBe('09:00');
  });

  it('computes exact Nigeria day boundaries around midnight WAT (23:00 UTC)', () => {
    // 23:30 UTC on Dec 3 is 00:30 WAT on Dec 4 in Nigeria
    expect(getVenueDayKey('2026-12-03T23:30:00Z', 'Africa/Lagos')).toBe('2026-12-04');
    // 22:30 UTC on Dec 3 is 23:30 WAT on Dec 3 in Nigeria
    expect(getVenueDayKey('2026-12-03T22:30:00Z', 'Africa/Lagos')).toBe('2026-12-03');

    const { start, end } = getVenueDayRange('2026-12-03', 'Africa/Lagos');
    expect(start.toISOString()).toBe('2026-12-02T23:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-03T23:00:00.000Z');
    expect(shiftVenueDayKey('2026-12-03', 1)).toBe('2026-12-04');
    expect(formatVenueDayLabel('2026-12-03', 'Africa/Lagos')).toContain('2026');
  });
});
