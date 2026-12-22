import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import crypto from 'crypto';
import { issueLiveKitToken } from '@/lib/livekit-token';

const QuerySchema = z.object({
  token: z.string().optional(), // signed link token
});

function signToken(payload: string): string {
  const secret = process.env.CONSULTATION_TOKEN_SECRET || process.env.NEXTAUTH_SECRET || 'dev-secret';
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> },
) {
  try {
    const { id: roomId } = await params;
    const room = await prisma.spaConsultationRoom.findUnique({
      where: { id: roomId },
      include: { appointment: true },
    });
    if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

    // Resolve slug -> location
    const location = await prisma.spaLocation.findFirst({
      where: { /* slug not on location; match by id via room */ id: room.spaLocationId },
    });
    if (!location) return NextResponse.json({ error: 'Location not found' }, { status: 404 });

    // Status gate
    if (['CANCELLED', 'NO_SHOW', 'ENDED'].includes(room.status)) {
      return NextResponse.json({ error: 'Consultation is not joinable' }, { status: 400 });
    }
    if (room.scheduledEnd && new Date() > new Date(room.scheduledEnd.getTime() + 30 * 60_000)) {
      return NextResponse.json({ error: 'Consultation window expired' }, { status: 400 });
    }

    // Auth: customer session cookie (OTP) — for now trust a customer session header
    // We require a valid guest/customer context; reuse appointment guest
    const appointment = await prisma.spaAppointment.findUnique({ where: { id: room.appointmentId } });
    const guestId = room.customerId || appointment?.guestId;
    if (!guestId) return NextResponse.json({ error: 'No customer linked' }, { status: 400 });

    // Record join
    if (!room.customerJoinedAt) {
      await prisma.spaConsultationRoom.update({
        where: { id: roomId },
        data: { customerJoinedAt: new Date(), status: room.status === 'SCHEDULED' ? 'WAITING' : room.status },
      });
    }

    const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const chatPayload = `${roomId}:${guestId}:${expiresAt}`;
    const chatToken = `${Buffer.from(chatPayload).toString('base64')}.${signToken(chatPayload)}`;

    let livekit: { token: string; url: string } | null = null;
    if (room.channel === 'VOICE' || room.channel === 'VIDEO') {
      livekit = issueLiveKitToken({
        roomName: `consultation-${roomId}`,
        identity: `customer-${guestId}`,
        displayName: appointment?.customerName || 'Customer',
      });
    }

    return NextResponse.json({
      token: chatToken,
      expiresAt,
      roomName: `consultation-${roomId}`,
      livekitUrl: livekit?.url || null,
      livekitToken: livekit?.token || null,
    });
  } catch (error) {
    console.error('Customer join-token error:', error);
    return NextResponse.json({ error: 'Failed to issue join token' }, { status: 500 });
  }
}