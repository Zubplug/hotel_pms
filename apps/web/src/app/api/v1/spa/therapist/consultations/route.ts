import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(req: NextRequest) {
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.consultations', action: 'access' },
    requireConsultant: true,
    allowManagerOverride: false,
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  if (!ctx.therapistId) {
    return NextResponse.json({ authorized: false, rooms: [] });
  }

  try {
    const rooms = await prisma.spaConsultationRoom.findMany({
      where: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        consultantId: ctx.therapistId,
      },
      include: {
        appointment: {
          select: {
            id: true,
            appointmentNumber: true,
            customerName: true,
            customerEmail: true,
            status: true,
          },
        },
        appointmentItem: {
          select: {
            serviceNameSnapshot: true,
            service: { select: { name: true } },
            durationMinutes: true,
          },
        },
      },
      orderBy: [{ scheduledStart: 'desc' }],
      take: 60,
    });

    return NextResponse.json({
      authorized: true,
      rooms: rooms.map((r) => ({
        id: r.id,
        status: r.status,
        channel: r.channel,
        scheduledStart: r.scheduledStart.toISOString(),
        scheduledEnd: r.scheduledEnd.toISOString(),
        appointmentId: r.appointment?.id ?? null,
        appointmentNumber: r.appointment?.appointmentNumber ?? null,
        customerName: r.appointment?.customerName ?? 'Client',
        serviceName:
          r.appointmentItem?.serviceNameSnapshot ||
          r.appointmentItem?.service?.name ||
          'Virtual Consultation',
        durationMinutes: r.appointmentItem?.durationMinutes ?? null,
      })),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load consultations');
  }
}
