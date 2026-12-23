import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { accrueSpaSessionCommissionInTx } from '@/lib/spa/commission-service';

const EndSchema = z.object({
  notes: z.string().trim().max(4000).optional().nullable(),
  professionalSummary: z.string().trim().max(8000).optional().nullable(),
  followUps: z.array(z.object({
    type: z.enum(['TREATMENT', 'PRODUCT', 'NOTE']),
    referenceId: z.string().uuid().optional().nullable(),
    note: z.string().trim().max(1000),
  })).optional(),
});

export async function POST(
  req: NextRequest,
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
    const body = EndSchema.parse(await req.json().catch(() => ({})));

    // Idempotent: if already ended, return existing
    if (room.status === 'ENDED') {
      return NextResponse.json({ room, alreadyEnded: true });
    }

    const endedAt = new Date();
    const startedAt = room.startedAt || room.scheduledStart;
    const durationSeconds = Math.max(0, Math.round((endedAt.getTime() - new Date(startedAt).getTime()) / 1000));

    const updated = await prisma.spaConsultationRoom.update({
      where: { id },
      data: {
        status: 'ENDED',
        endedAt,
        durationSeconds,
      },
    });

    await prisma.spaConsultationEvent.create({
      data: {
        organizationId: room.organizationId,
        propertyId: room.propertyId,
        roomId: id,
        eventType: 'SESSION_ENDED',
        actorType: 'CONSULTANT',
        actorId: room.consultantId,
        metadata: { durationSeconds, notes: body.notes || null },
      },
    });

    if (body.notes) {
      await prisma.spaAppointmentItem.updateMany({
        where: { appointmentId: room.appointmentId },
        data: { consultationNotes: body.notes },
      });
    }
    if (body.professionalSummary) {
      await prisma.spaConsultationRoom.update({
        where: { id },
        data: { professionalSummary: body.professionalSummary },
      });
    }

    if (body.followUps && body.followUps.length > 0) {
      await prisma.spaConsultationFollowUp.createMany({
        data: body.followUps.map((f) => ({
          organizationId: room.organizationId,
          propertyId: room.propertyId,
          appointmentId: room.appointmentId,
          roomId: id,
          type: f.type,
          referenceId: f.referenceId || null,
          note: f.note,
        })),
      });
    }

    await prisma.spaAppointment.update({
      where: { id: room.appointmentId },
      data: { consultationEndedAt: endedAt, status: 'COMPLETED', completedAt: endedAt },
    });

    // Accrue consultant commission (idempotent via sessionId_therapistId).
    try {
      const appointment = await prisma.spaAppointment.findUnique({
        where: { id: room.appointmentId },
        include: { items: { include: { service: true } } },
      });
      const item = appointment?.items?.[0];
      const service = item?.service;
      if (service && room.consultantId) {
        await prisma.$transaction(async (tx: any) => {
          await accrueSpaSessionCommissionInTx(tx, {
            sessionId: room.id,
            organizationId: room.organizationId,
            propertyId: room.propertyId,
            spaLocationId: room.spaLocationId,
            therapistId: room.consultantId,
            spaServiceId: service.id,
            variantId: item?.variantId ?? null,
            variantName: item?.variantNameSnapshot ?? null,
            serviceName: item?.serviceNameSnapshot ?? service.name,
            department: item?.departmentSnapshot ?? (service as { department?: string | null }).department ?? null,
            serviceType: item?.serviceTypeSnapshot ?? (service as { serviceType?: string | null }).serviceType ?? null,
            appointmentItemId: item?.id ?? null,
            servicePrice: Number(item?.unitPrice ?? service.price),
            taxRate: Number(service.taxRate),
            taxTreatment: service.taxTreatment,
            actorId: room.consultantId,
          });
        });
      }
    } catch (commErr) {
      console.error('Consultation commission accrual error:', commErr);
    }

    return NextResponse.json({ room: updated, durationSeconds });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message || 'Invalid input' }, { status: 400 });
    }
    return handleSpaApiError(error, 'Failed to end consultation');
  }
}