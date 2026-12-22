import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

export async function POST(req: NextRequest) {
  const authRes = await authorizeSpaApi({
    permission: { resource: 'spa.appointments', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const cutoff = new Date(Date.now() - 10 * 60 * 1000);
    const candidates = await prisma.spaConsultationRoom.findMany({
      where: {
        status: { in: ['SCHEDULED', 'WAITING'] },
        scheduledStart: { lte: cutoff },
        customerJoinedAt: null,
      },
    });

    let marked = 0;
    for (const room of candidates) {
      await prisma.spaConsultationRoom.update({
        where: { id: room.id },
        data: { status: 'NO_SHOW', endedAt: new Date() },
      });
      await prisma.spaConsultationEvent.create({
        data: {
          organizationId: room.organizationId,
          propertyId: room.propertyId,
          roomId: room.id,
          eventType: 'NO_SHOW_MARKED',
          actorType: 'SYSTEM',
        },
      });
      await prisma.spaAppointment.update({
        where: { id: room.appointmentId },
        data: { status: 'NO_SHOW' },
      });
      marked++;
    }

    return NextResponse.json({ marked });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to run no-show job');
  }
}