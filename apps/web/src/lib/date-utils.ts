/**
 * Returns the current date interpreted in the property's timezone, normalized to UTC midnight.
 * This is crucial for Night Audit to ensure the "Business Date" stays correct regardless of Server execution time.
 */
export function getPropertyBusinessDate(timezone: string = 'Africa/Lagos', date = new Date()): Date {
  const formatter = new Intl.DateTimeFormat('en-CA', { 
    timeZone: timezone, 
    year: 'numeric', 
    month: '2-digit', 
    day: '2-digit' 
  });
  
  // Format returns "YYYY-MM-DD" in the specified timezone
  const formatted = formatter.format(date);
  
  // Create a UTC date representing 00:00:00 of that local day
  const businessDate = new Date(`${formatted}T00:00:00Z`);
  return businessDate;
}

/**
 * Returns the "next" business date (+1 day) from a given business date.
 */
export function getNextBusinessDate(businessDate: Date): Date {
  const nextDate = new Date(businessDate.getTime());
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  return nextDate;
}

const ISO_DATE_PREFIX_REGEX = /^(\d{4})-(\d{2})-(\d{2})/;

function extractDateParts(value: string | Date | null | undefined): { year: number; month: number; day: number } | null {
  if (!value) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return {
      year: value.getUTCFullYear(),
      month: value.getUTCMonth() + 1,
      day: value.getUTCDate(),
    };
  }

  const trimmed = String(value).trim();
  const match = ISO_DATE_PREFIX_REGEX.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
      probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
    ) {
      return { year, month, day };
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
  };
}

/**
 * Parses a date string or UTC Date into a UTC midnight Date (`YYYY-MM-DDT00:00:00.000Z`).
 * Use on the server for `@db.Date` fields and UTC business-date comparisons.
 */
export function parseUtcDateOnly(value: string | Date | null | undefined): Date | null {
  const parts = extractDateParts(value);
  if (!parts) return null;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

/**
 * Parses an authoritative business date (e.g. `"2026-12-06T00:00:00.000Z"` or `"2026-12-06"`)
 * into a local-midnight `Date` without timezone day-shift for calendar/DatePicker UIs.
 */
export function parseBusinessDateToLocalDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const parts = extractDateParts(value);
  if (!parts) return null;
  return new Date(parts.year, parts.month - 1, parts.day);
}

/**
 * Formats a UTC-midnight Date as `YYYY-MM-DD`.
 */
export function formatUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type ReservationBusinessDateValidation =
  | { ok: true; checkIn: Date; checkOut: Date }
  | { ok: false; message: string };

/**
 * Enforces property business-date invariants for reservation creation:
 * - Check-out must be after check-in.
 * - Check-in cannot be earlier than the active property business date.
 * - Walk-in check-in must match the active property business date (even past calendar midnight before Night Audit rollover).
 */
export function validateReservationBusinessDates(params: {
  checkIn: string | Date | null | undefined;
  checkOut: string | Date | null | undefined;
  businessDate: string | Date | null | undefined;
  isWalkIn?: boolean;
}): ReservationBusinessDateValidation {
  const checkIn = parseUtcDateOnly(params.checkIn);
  const checkOut = parseUtcDateOnly(params.checkOut);
  const businessDate = parseUtcDateOnly(params.businessDate);

  if (!checkIn || !checkOut) {
    return { ok: false, message: 'Check-in and check-out must be valid dates' };
  }
  if (!businessDate) {
    return { ok: false, message: 'Property business date is unavailable' };
  }
  if (checkOut <= checkIn) {
    return { ok: false, message: 'Check-out must be after check-in' };
  }
  if (checkIn < businessDate) {
    return {
      ok: false,
      message: `Check-in date cannot be earlier than the active business date (${formatUtcDateKey(businessDate)}).`,
    };
  }
  if (params.isWalkIn && checkIn.getTime() !== businessDate.getTime()) {
    return {
      ok: false,
      message: `Walk-in check-in date must match the active business date (${formatUtcDateKey(businessDate)}).`,
    };
  }

  return { ok: true, checkIn, checkOut };
}

export interface OfflineReservationDateReconciliation {
  checkIn: Date;
  checkOut: Date;
  corrected: boolean;
  closedBusinessDateSync: boolean;
  originalCheckIn: Date;
  originalCheckOut: Date;
}

/**
 * Authoritatively reconciles an offline-created reservation's dates against the
 * cloud property business date on sync push without blocking valid offline work:
 * - If an offline walk-in arrived with a post-midnight calendar check-in ahead
 *   of the cloud's active pre-audit business date (e.g. 25th -> 26th while
 *   cloud is still on 24th), cloud pulls it back to `businessDate -> businessDate + nights`.
 * - If the offline terminal operated on an earlier business day (e.g. 24th) and
 *   cloud Night Audit rolled forward while offline (cloud is now 25th), cloud
 *   accepts the stay and flags `closedBusinessDateSync` for audit visibility.
 */
export function reconcileOfflineReservationDates(params: {
  checkIn: string | Date;
  checkOut: string | Date;
  propertyBusinessDate: string | Date;
  isWalkIn?: boolean;
}): OfflineReservationDateReconciliation {
  const originalCheckIn = parseUtcDateOnly(params.checkIn);
  const originalCheckOut = parseUtcDateOnly(params.checkOut);
  const businessDate = parseUtcDateOnly(params.propertyBusinessDate);

  if (!originalCheckIn || !originalCheckOut || originalCheckOut <= originalCheckIn) {
    throw new Error('Check-out must be after check-in');
  }
  if (!businessDate) {
    return {
      checkIn: originalCheckIn,
      checkOut: originalCheckOut,
      corrected: false,
      closedBusinessDateSync: false,
      originalCheckIn,
      originalCheckOut,
    };
  }

  if (params.isWalkIn && originalCheckIn > businessDate) {
    const stayNights = Math.max(
      1,
      Math.round((originalCheckOut.getTime() - originalCheckIn.getTime()) / (1000 * 60 * 60 * 24)),
    );
    const correctedCheckOut = new Date(businessDate.getTime());
    correctedCheckOut.setUTCDate(correctedCheckOut.getUTCDate() + stayNights);
    return {
      checkIn: businessDate,
      checkOut: correctedCheckOut,
      corrected: true,
      closedBusinessDateSync: false,
      originalCheckIn,
      originalCheckOut,
    };
  }

  return {
    checkIn: originalCheckIn,
    checkOut: originalCheckOut,
    corrected: false,
    closedBusinessDateSync: originalCheckIn < businessDate,
    originalCheckIn,
    originalCheckOut,
  };
}

export interface BusinessDateRange {
  gte: Date;
  lt?: Date;
}

/**
 * Resolves a Prisma `businessDate` range filter anchored to the property's active
 * UTC business date (instead of the host server's calendar midnight).
 * Supports explicit `YYYY-MM-DD` date filters as well as `'today'`, `'yesterday'`,
 * `'week'`, `'this_week'`, and `'all'` ranges.
 */
export function resolveBusinessDateRangeFilter(params: {
  businessDate?: string | Date | null;
  timezone?: string | null;
  explicitDate?: string | null;
  range?: string | null;
}): BusinessDateRange | undefined {
  const explicit = parseUtcDateOnly(params.explicitDate);
  if (explicit) {
    return { gte: explicit, lt: getNextBusinessDate(explicit) };
  }

  const normalizedRange = (params.range || 'today').trim().toLowerCase();
  if (normalizedRange === 'all') {
    return undefined;
  }

  const anchor =
    parseUtcDateOnly(params.businessDate) ||
    getPropertyBusinessDate(params.timezone || 'Africa/Lagos');

  if (normalizedRange === 'yesterday') {
    const start = new Date(anchor.getTime());
    start.setUTCDate(start.getUTCDate() - 1);
    return { gte: start, lt: anchor };
  }

  if (normalizedRange === 'week' || normalizedRange === 'this_week') {
    const start = new Date(anchor.getTime());
    const daysSinceMonday = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - daysSinceMonday);
    return { gte: start, lt: getNextBusinessDate(anchor) };
  }

  return { gte: anchor, lt: getNextBusinessDate(anchor) };
}
