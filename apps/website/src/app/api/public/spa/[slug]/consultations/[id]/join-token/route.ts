import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { issueLiveKitToken } from '@/lib/livekit-token';
import {
  authorizeCustomerConsultationRequest,
  signConsultationChatToken,
} from '@/lib/spa-consultation-auth';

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

    // Require verified OTP session OR valid signed room token.
    const authCheck = await authorizeCustomerConsultationRequest(req, room);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    // Status gate
    if (['CANCELLED', 'NO_SHOW', 'ENDED'].includes(room.status)) {
      return NextResponse.json({ error: 'Consultation is not joinable' }, { status: 400 });
    }
    if (room.scheduledEnd && new Date() > new Date(room.scheduledEnd.getTime() + 30 * 60_000)) {
      return NextResponse.json({ error: 'Consultation window expired' }, { status: 400 });
    }

    const guestId = authCheck.customerId || room.customerId || room.appointment?.guestId || room.appointmentId;

    // Record join & notify staff when customer enters waiting room for the first time.
    if (!room.customerJoinedAt) {
      await prisma.spaConsultationRoom.update({
        where: { id: roomId },
        data: {
          customerJoinedAt: new Date(),
          status: room.status === 'SCHEDULED' ? 'WAITING' : room.status,
        },
      });
      await prisma.spaConsultationEvent
        .create({
          data: {
            organizationId: room.organizationId,
            propertyId: room.propertyId,
            roomId,
            eventType: 'CUSTOMER_JOINED',
            actorType: 'CUSTOMER',
            actorId: room.customerId || room.appointment?.guestId || null,
          },
        })
        .catch(() => {});
      await prisma.notification
        .create({
          data: {
            organizationId: room.organizationId,
            propertyId: room.propertyId,
            recipientType: 'staff',
            channel: 'in_app',
            subject: `Customer Waiting for ${room.channel} Consultation`,
            body: `${room.appointment?.customerName || 'A customer'} is waiting in consultation room (${room.appointment?.appointmentNumber || roomId.slice(0, 8)}).`,
            status: 'sent',
            sentAt: new Date(),
            category: 'GUESTS',
            priority: 'P1',
          },
        })
        .catch(() => {});
    }

    const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const chatToken = signConsultationChatToken(roomId, guestId, expiresAt);

    let livekit: { token: string; url: string } | null = null;
    if (room.channel === 'VOICE' || room.channel === 'VIDEO') {
      livekit = issueLiveKitToken({
        roomName: `consultation-${roomId}`,
        identity: `customer-${guestId}`,
        displayName: room.appointment?.customerName || 'Customer',
      });
    }

    return NextResponse.json({
      token: chatToken,
      expiresAt,
      roomName: `consultation-${roomId}`,
      channel: room.channel,
      livekitUrl: livekit?.url || null,
      livekitToken: livekit?.token || null,
    });
  } catch (error) {
    console.error('Customer join-token error:', error);
    return NextResponse.json({ error: 'Failed to issue join token' }, { status: 500 });
  }
}