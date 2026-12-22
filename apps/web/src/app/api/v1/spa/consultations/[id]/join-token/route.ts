import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import crypto from 'crypto';
import { issueLiveKitToken } from '@/lib/spa/livekit-token';

function signToken(payload: string): string {
  const secret = process.env.CONSULTATION_TOKEN_SECRET || process.env.NEXTAUTH_SECRET || 'dev-secret';
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;

  const room = await prisma.spaConsultationRoom.findUnique({ where: { id } });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeSpaApi({
    propertyId: room.propertyId,
    permission: { resource: 'spa.appointments', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (room.organizationId !== authRes.ctx.organizationId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    if (['CANCELLED', 'NO_SHOW', 'ENDED'].includes(room.status)) {
      return NextResponse.json({ error: 'Consultation is not joinable' }, { status: 400 });
    }

    if (!room.consultantJoinedAt) {
      await prisma.spaConsultationRoom.update({
        where: { id },
        data: { consultantJoinedAt: new Date(), status: room.status === 'SCHEDULED' || room.status === 'WAITING' ? 'ACTIVE' : room.status },
      });
    }

    const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const chatPayload = `${id}:${room.consultantId}:${expiresAt}`;
    const chatToken = `${Buffer.from(chatPayload).toString('base64')}.${signToken(chatPayload)}`;

    let livekit: { token: string; url: string } | null = null;
    if (room.channel === 'VOICE' || room.channel === 'VIDEO') {
      livekit = issueLiveKitToken({
        roomName: `consultation-${id}`,
        identity: `consultant-${room.consultantId}`,
        displayName: 'Consultant',
      });
    }

    return NextResponse.json({
      token: chatToken,
      expiresAt,
      roomName: `consultation-${id}`,
      livekitUrl: livekit?.url || null,
      livekitToken: livekit?.token || null,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to issue join token');
  }
}