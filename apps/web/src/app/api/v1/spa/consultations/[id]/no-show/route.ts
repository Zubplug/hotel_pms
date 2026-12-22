import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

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
    if (room.status === 'ENDED' || room.status === 'CANCELLED' || room.status === 'NO_SHOW') {
      return NextResponse.json({ error: 'Consultation is already closed' }, { status: 400 });
    }

    const updated = await prisma.spaConsultationRoom.update({
      where: { id },
      data: { status: 'NO_SHOW', endedAt: new Date() },
    });

    await prisma.spaConsultationEvent.create({
      data: {
        organizationId: room.organizationId,
        propertyId: room.propertyId,
        roomId: id,
        eventType: 'NO_SHOW_MARKED',
        actorType: 'STAFF',
      },
    });

    await prisma.spaAppointment.update({
      where: { id: room.appointmentId },
      data: { status: 'NO_SHOW' },
    });

    return NextResponse.json({ room: updated });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to mark no-show');
  }
}