import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { readCustomerSessionFromRequest } from '@/lib/spa-customer-auth';

function getConsultationSecret(): string {
  const secret = process.env.CONSULTATION_TOKEN_SECRET || process.env.NEXTAUTH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('CONSULTATION_TOKEN_SECRET or NEXTAUTH_SECRET must be configured in production');
  }
  return 'lodgecore-local-consultation-secret';
}

export function signConsultationRoomToken(roomId: string): string {
  const secret = getConsultationSecret();
  const payload = `room:${roomId}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function verifyConsultationRoomToken(token: string | null | undefined, roomId: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  try {
    const [payloadB64, sigHex] = parts;
    const payload = Buffer.from(payloadB64, 'base64url').toString('utf8');
    if (payload !== `room:${roomId}`) return false;
    const secret = getConsultationSecret();
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function signConsultationChatToken(roomId: string, actorId: string, expiresAtIso: string): string {
  const secret = getConsultationSecret();
  const payload = `${roomId}:${actorId}:${expiresAtIso}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function verifyConsultationChatToken(token: string | null | undefined, roomId: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  try {
    const [payloadB64, sigHex] = parts;
    const payload = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const segs = payload.split(':');
    if (segs.length < 3 || segs[0] !== roomId) return false;
    const expiresAtIso = segs.slice(2).join(':');
    if (Date.now() > new Date(expiresAtIso).getTime()) return false;
    const secret = getConsultationSecret();
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Authorizes a customer request to a consultation room using EITHER:
 * 1. Verified OTP customer session cookie matching the appointment email or guestId, OR
 * 2. Valid signed room-link token (`?token=` or `x-consultation-token` header), OR
 * 3. Valid unexpired chat token (`x-chat-token` or `Authorization: Bearer`).
 */
export async function authorizeCustomerConsultationRequest(
  req: NextRequest,
  room: { id: string; organizationId: string; propertyId: string; appointmentId: string; customerId: string | null },
): Promise<{ ok: true; customerId: string | null } | { ok: false; status: number; error: string }> {
  const queryToken = req.nextUrl.searchParams.get('token');
  const headerToken = req.headers.get('x-consultation-token');
  const chatHeader =
    req.headers.get('x-chat-token') ||
    (req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || null);

  if (
    verifyConsultationRoomToken(queryToken || headerToken, room.id) ||
    verifyConsultationChatToken(chatHeader, room.id)
  ) {
    return { ok: true, customerId: room.customerId };
  }

  const session = readCustomerSessionFromRequest(req, room.organizationId, room.propertyId);
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: 'Please sign in or use your private consultation link to access this room.',
    };
  }

  const appointment = await prisma.spaAppointment.findUnique({
    where: { id: room.appointmentId },
    select: { customerEmail: true, guestId: true, customerPhone: true },
  });
  if (!appointment) {
    return { ok: false, status: 404, error: 'Consultation appointment not found' };
  }

  const emailMatches =
    appointment.customerEmail &&
    appointment.customerEmail.toLowerCase() === session.email.toLowerCase();

  let guestMatches = false;
  if (!emailMatches) {
    const guests = await prisma.guest.findMany({
      where: {
        organizationId: room.organizationId,
        propertyId: room.propertyId,
        email: { equals: session.email, mode: 'insensitive' },
      },
      select: { id: true, phone: true },
    });
    const ids = new Set(guests.map((g) => g.id));
    const phones = new Set(guests.map((g) => g.phone).filter(Boolean));
    guestMatches =
      Boolean(room.customerId && ids.has(room.customerId)) ||
      Boolean(appointment.guestId && ids.has(appointment.guestId)) ||
      Boolean(appointment.customerPhone && phones.has(appointment.customerPhone));
  }

  if (!emailMatches && !guestMatches) {
    return { ok: false, status: 403, error: 'This consultation does not belong to your account.' };
  }

  return { ok: true, customerId: room.customerId || appointment.guestId };
}
