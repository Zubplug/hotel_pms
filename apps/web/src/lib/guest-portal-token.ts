import { createHmac, timingSafeEqual } from 'crypto';

function getSecret(): string {
  const secret = process.env.QR_ROOM_SERVICE_SECRET || process.env.AUTH_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error('[guestPortalToken] Missing QR_ROOM_SERVICE_SECRET or AUTH_SECRET.');
  }
  return secret;
}

export interface GuestPortalSession {
  reservationId: string;
  propertyId: string;
  guestId: string;
  exp: number;
}

/** Sign a 24-hour HMAC-SHA256 session token for a verified guest booking. */
export function signGuestPortalToken(args: {
  reservationId: string;
  propertyId: string;
  guestId: string;
  ttlSeconds?: number;
}): string {
  const exp = Math.floor(Date.now() / 1000) + (args.ttlSeconds ?? 86_400);
  const payload = Buffer.from(
    JSON.stringify({
      r: args.reservationId,
      p: args.propertyId,
      g: args.guestId,
      e: exp,
    }),
  ).toString('base64url');
  const sig = createHmac('sha256', getSecret()).update(payload).digest('base64url').slice(0, 22);
  return `${payload}.${sig}`;
}

/** Verify a guest portal session token. Returns null if invalid, tampered, or expired. */
export function verifyGuestPortalToken(token: string): GuestPortalSession | null {
  try {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;

    const expectedSig = createHmac('sha256', getSecret()).update(payload).digest('base64url').slice(0, 22);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      r?: string;
      p?: string;
      g?: string;
      e?: number;
    };
    if (!parsed.r || !parsed.p || !parsed.g || !parsed.e) return null;
    if (parsed.e < Math.floor(Date.now() / 1000)) return null;

    return {
      reservationId: parsed.r,
      propertyId: parsed.p,
      guestId: parsed.g,
      exp: parsed.e,
    };
  } catch {
    return null;
  }
}
