import crypto from 'crypto';

export type MobileDispatchStage = 'SCHEDULED' | 'EN_ROUTE' | 'ARRIVED';

export interface MobileDispatchState {
  stage: MobileDispatchStage;
  zoneId?: string | null;
  zoneName?: string | null;
  landmark?: string | null;
  travelBufferMinutes?: number;
  enRouteAt?: string | null;
  enRouteBy?: string | null;
  arrivedAt?: string | null;
  arrivedBy?: string | null;
  requireArrivalPin: boolean;
  pinHash?: string | null;
  pinVerifiedAt?: string | null;
  pinVerifiedBy?: string | null;
  emergencyDispatchContact?: string | null;
}

const DISPATCH_MARKER_PREFIX = '[[MOBILE_DISPATCH:';
const DISPATCH_MARKER_SUFFIX = ']]';

export function generateArrivalPin(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashArrivalPin(pin: string, appointmentSalt: string): string {
  return crypto
    .createHash('sha256')
    .update(`${appointmentSalt}:${pin.trim()}`)
    .digest('hex');
}

export function verifyArrivalPin(pin: string, expectedHash: string, appointmentSalt: string): boolean {
  const actual = Buffer.from(hashArrivalPin(pin, appointmentSalt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/** Splits human-readable appointment notes from the embedded mobile dispatch JSON payload. */
export function parseAppointmentDispatchNotes(rawNotes: string | null | undefined): {
  cleanNotes: string | null;
  dispatch: MobileDispatchState | null;
} {
  if (!rawNotes) return { cleanNotes: null, dispatch: null };
  const startIdx = rawNotes.indexOf(DISPATCH_MARKER_PREFIX);
  if (startIdx === -1) {
    return { cleanNotes: rawNotes.trim() || null, dispatch: null };
  }
  const endIdx = rawNotes.indexOf(DISPATCH_MARKER_SUFFIX, startIdx + DISPATCH_MARKER_PREFIX.length);
  if (endIdx === -1) {
    return { cleanNotes: rawNotes.trim() || null, dispatch: null };
  }
  const jsonPart = rawNotes.slice(startIdx + DISPATCH_MARKER_PREFIX.length, endIdx);
  const before = rawNotes.slice(0, startIdx).trim();
  const after = rawNotes.slice(endIdx + DISPATCH_MARKER_SUFFIX.length).trim();
  const cleanNotes = [before, after].filter(Boolean).join('\n') || null;
  try {
    const parsed = JSON.parse(jsonPart) as MobileDispatchState;
    if (!parsed || typeof parsed !== 'object') return { cleanNotes, dispatch: null };
    return { cleanNotes, dispatch: parsed };
  } catch {
    return { cleanNotes, dispatch: null };
  }
}

/** Serializes updated dispatch state alongside preserved human-readable notes (zero migration storage). */
export function serializeAppointmentDispatchNotes(
  existingNotes: string | null | undefined,
  dispatch: MobileDispatchState,
): string {
  const { cleanNotes } = parseAppointmentDispatchNotes(existingNotes);
  const marker = `${DISPATCH_MARKER_PREFIX}${JSON.stringify(dispatch)}${DISPATCH_MARKER_SUFFIX}`;
  return cleanNotes ? `${cleanNotes}\n${marker}` : marker;
}

/** Returns a safe public/therapist view of dispatch state (never exposing pinHash). */
export function redactDispatchForClient(dispatch: MobileDispatchState | null) {
  if (!dispatch) return null;
  const { pinHash: _omit, ...safe } = dispatch;
  return {
    ...safe,
    pinRequired: Boolean(dispatch.requireArrivalPin && !dispatch.pinVerifiedAt),
    pinVerified: Boolean(dispatch.pinVerifiedAt),
  };
}

export function isValidDispatchTransition(current: MobileDispatchStage, next: MobileDispatchStage): boolean {
  if (current === 'SCHEDULED' && next === 'EN_ROUTE') return true;
  if (current === 'EN_ROUTE' && next === 'ARRIVED') return true;
  return false;
}

export function buildMapsNavigationUrl(address: string | null | undefined, landmark?: string | null): string | null {
  const query = [address?.trim(), landmark?.trim()].filter(Boolean).join(', ');
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
