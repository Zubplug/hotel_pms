import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;

  const room = await prisma.spaConsultationRoom.findUnique({
    where: { id },
    include: {
      appointment: true,
      consultant: true,
      messages: { orderBy: { createdAt: 'asc' } },
      events: { orderBy: { createdAt: 'asc' } },
      rating: true,
      followUps: true,
    },
  });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeSpaApi({
    propertyId: room.propertyId,
    permission: { resource: 'spa.appointments', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  if (room.organizationId !== authRes.ctx.organizationId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    return NextResponse.json({ room, appointment: room.appointment, messages: room.messages, events: room.events, rating: room.rating, followUps: room.followUps });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load consultation');
  }
}