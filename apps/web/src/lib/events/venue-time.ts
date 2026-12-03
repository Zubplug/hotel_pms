import { fromZonedTime } from 'date-fns-tz';

export const DEFAULT_VENUE_TIMEZONE = 'Africa/Lagos';

const NAIVE_ISO_DATE_TIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

/**
 * Parses timestamps from Postgres (UTC ISO with Z) or SQLite desktop cache
 * (which may emit naive UTC ISO strings without a trailing Z) consistently.
 */
export function parseVenueInstant(value: Date | string): Date {
  if (value instanceof Date) return value;
  const trimmed = String(value).trim();
  if (NAIVE_ISO_DATE_TIME_RE.test(trimmed)) {
    return new Date(`${trimmed}Z`);
  }
  return new Date(trimmed);
}

/** Resolves a valid property IANA timezone, defaulting to Nigeria time (Africa/Lagos). */
export function resolveVenueTimeZone(
  timezone?: string | null,
  currency?: string | null,
): string {
  const candidate = timezone?.trim();
  const normalizedCurrency = currency?.trim().toUpperCase();
  if (!candidate) return DEFAULT_VENUE_TIMEZONE;
  if (candidate === 'UTC' && (!normalizedCurrency || normalizedCurrency === 'NGN')) {
    return DEFAULT_VENUE_TIMEZONE;
  }
  try {
    new Intl.DateTimeFormat('en-NG', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_VENUE_TIMEZONE;
  }
}

/** Returns YYYY-MM-DD in the given venue timezone regardless of browser/OS timezone. */
export function getVenueDayKey(
  value: Date | string = new Date(),
  timeZone: string = DEFAULT_VENUE_TIMEZONE,
): string {
  const instant = parseVenueInstant(value);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** Adds or subtracts whole calendar days from a YYYY-MM-DD day key. */
export function shiftVenueDayKey(dayKey: string, deltaDays: number): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return shifted.toISOString().slice(0, 10);
}

/** Computes exact UTC [start, end) boundaries for a YYYY-MM-DD day in `timeZone`. */
export function getVenueDayRange(
  dayKey: string,
  timeZone: string = DEFAULT_VENUE_TIMEZONE,
): { start: Date; end: Date } {
  const nextKey = shiftVenueDayKey(dayKey, 1);
  return {
    start: fromZonedTime(`${dayKey}T00:00:00`, timeZone),
    end: fromZonedTime(`${nextKey}T00:00:00`, timeZone),
  };
}

/** Converts YYYY-MM-DD into a calendar Date matching EventTimeline's local date getters. */
export function calendarDateFromDayKey(dayKey: string): Date {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Formats YYYY-MM-DD in Nigerian locale using the venue timezone explicitly. */
export function formatVenueDayLabel(
  dayKey: string,
  timeZone: string = DEFAULT_VENUE_TIMEZONE,
): string {
  const midday = fromZonedTime(`${dayKey}T12:00:00`, timeZone);
  return midday.toLocaleDateString('en-NG', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** Formats HH:mm (24h) in the venue timezone (e.g. Africa/Lagos). */
export function formatVenueClock(
  value: Date | string,
  timeZone: string = DEFAULT_VENUE_TIMEZONE,
): string {
  return new Intl.DateTimeFormat('en-NG', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parseVenueInstant(value));
}
