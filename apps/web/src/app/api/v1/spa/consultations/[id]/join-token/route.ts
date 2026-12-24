import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { authorizeConsultationRoom } from '@/lib/spa/consultation-auth';
import crypto from 'crypto';
import { issueLiveKitToken } from '@/lib/spa/livekit-token';

function signToken(payload: string): string {
  const secret = process.env.CONSULTATION_TOKEN_SECRET || process.env.NEXTAUTH_SECRET;
  const key = secret || (process.env.NODE_ENV === 'production' ? '' : 'lodgecore-local-consultation-secret');
  if (!key) throw new Error('CONSULTATION_TOKEN_SECRET or NEXTAUTH_SECRET must be set');
  return crypto.createHmac('sha256', key).update(payload).digest('hex');
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;

  const room = await prisma.spaConsultationRoom.findUnique({
    where: { id },
    include: { consultant: { select: { displayName: true } } },
  });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeConsultationRoom(room, 'manage');
  if ('error' in authRes) return authRes.error;

  try {
    if (['CANCELLED', 'NO_SHOW', 'ENDED'].includes(room.status)) {
      return NextResponse.json({ error: 'Consultation is not joinable' }, { status: 400 });
    }

    if (!room.consultantJoinedAt) {
      await prisma.spaConsultationRoom.update({
        where: { id },
        data: {
          consultantJoinedAt: new Date(),
          status: room.status === 'SCHEDULED' || room.status === 'WAITING' ? 'ACTIVE' : room.status,
        },
      });
      await prisma.spaConsultationEvent
        .create({
          data: {
            organizationId: room.organizationId,
            propertyId: room.propertyId,
            roomId: id,
            eventType: 'CONSULTANT_JOINED',
            actorType: 'CONSULTANT',
            actorId: room.consultantId,
          },
        })
        .catch(() => {});
    }

    const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const chatPayload = `${id}:${room.consultantId}:${expiresAt}`;
    const chatToken = `${Buffer.from(chatPayload).toString('base64url')}.${signToken(chatPayload)}`;

    let livekit: { token: string; url: string } | null = null;
    if (room.channel === 'VOICE' || room.channel === 'VIDEO') {
      livekit = issueLiveKitToken({
        roomName: `consultation-${id}`,
        identity: `consultant-${room.consultantId}`,
        displayName: room.consultant?.displayName || 'Specialist',
      });
    }

    return NextResponse.json({
      token: chatToken,
      expiresAt,
      roomName: `consultation-${id}`,
      channel: room.channel,
      livekitUrl: livekit?.url || null,
      livekitToken: livekit?.token || null,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to issue join token');
  }
}