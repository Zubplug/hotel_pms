import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { updateSpaAppointmentStatus } from '@/lib/spa/appointment-service';

const patchSchema = z.object({
  action: z.enum(['CONFIRM', 'CHECK_IN', 'CANCEL', 'NO_SHOW', 'RESCHEDULE', 'ASSIGN_THERAPIST']),
  reason: z.string().trim().max(300).nullable().optional(),
  scheduledStart: z.string().datetime().optional(),
  itemId: z.string().min(1).optional(),
  therapistId: z.string().min(1).optional(),
  roomId: z.string().min(1).nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid status update' }, { status: 400 });
    }

    const existing = await prisma.spaAppointment.findUnique({
      where: { id },
      select: {
        id: true,
        propertyId: true,
        organizationId: true,
        status: true,
        scheduledStart: true,
        scheduledEnd: true,
        notes: true,
      },
    });
    if (!existing) return NextResponse.json({ error: 'Appointment not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.appointments', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (parsed.data.action === 'RESCHEDULE') {
      if (!['PENDING', 'BOOKED', 'CONFIRMED'].includes(existing.status)) {
        return NextResponse.json(
          { error: `Only pending or confirmed appointments can be rescheduled (current: ${existing.status}).` },
          { status: 409 },
        );
      }
      if (!parsed.data.scheduledStart) {
        return NextResponse.json({ error: 'New start date & time is required.' }, { status: 400 });
      }
      const nextStart = new Date(parsed.data.scheduledStart);
      if (Number.isNaN(nextStart.getTime())) {
        return NextResponse.json({ error: 'Invalid date & time.' }, { status: 400 });
      }
      const deltaMs = nextStart.getTime() - existing.scheduledStart.getTime();
      const durationMs = Math.max(15 * 60_000, existing.scheduledEnd.getTime() - existing.scheduledStart.getTime());
      const nextEnd = new Date(nextStart.getTime() + durationMs);
      const reasonNote = parsed.data.reason?.trim()
        ? `Rescheduled: ${parsed.data.reason.trim()}`
        : `Rescheduled to ${nextStart.toISOString()}`;
      const nextNotes = existing.notes ? `${existing.notes}\n${reasonNote}` : reasonNote;

      const appointment = await prisma.$transaction(async (tx) => {
        const items = await tx.spaAppointmentItem.findMany({
          where: { appointmentId: existing.id, status: { not: 'CANCELLED' } },
          include: { steps: { select: { id: true, scheduledStart: true, scheduledEnd: true } } },
        });
        for (const item of items) {
          await tx.spaAppointmentItem.update({
            where: { id: item.id },
            data: {
              scheduledStart: new Date(item.scheduledStart.getTime() + deltaMs),
              scheduledEnd: new Date(item.scheduledEnd.getTime() + deltaMs),
            },
          });
          for (const step of item.steps) {
            await tx.spaAppointmentItemStep.update({
              where: { id: step.id },
              data: {
                scheduledStart: new Date(step.scheduledStart.getTime() + deltaMs),
                scheduledEnd: new Date(step.scheduledEnd.getTime() + deltaMs),
              },
            });
          }
        }
        return tx.spaAppointment.update({
          where: { id: existing.id },
          data: {
            scheduledStart: nextStart,
            scheduledEnd: nextEnd,
            notes: nextNotes,
          },
        });
      });

      return NextResponse.json({ appointment });
    }

    if (parsed.data.action === 'ASSIGN_THERAPIST') {
      if (['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(existing.status)) {
        return NextResponse.json(
          { error: `Cannot assign therapist on a ${existing.status.toLowerCase()} appointment.` },
          { status: 409 },
        );
      }
      if (!parsed.data.therapistId) {
        return NextResponse.json({ error: 'Therapist is required.' }, { status: 400 });
      }

      const targetItem = await prisma.spaAppointmentItem.findFirst({
        where: {
          ...(parsed.data.itemId ? { id: parsed.data.itemId } : {}),
          appointmentId: existing.id,
        },
        select: { id: true },
      });
      if (!targetItem) {
        return NextResponse.json({ error: 'Appointment item not found.' }, { status: 404 });
      }

      const appointment = await prisma.$transaction(async (tx) => {
        await tx.spaAppointmentItem.update({
          where: { id: targetItem.id },
          data: {
            therapistId: parsed.data.therapistId,
            ...(parsed.data.roomId ? { roomId: parsed.data.roomId } : {}),
          },
        });
        await tx.spaAppointmentItemTherapist.deleteMany({
          where: {
            appointmentItemId: targetItem.id,
            OR: [{ role: 'PRIMARY' }, { therapistId: parsed.data.therapistId! }],
          },
        });
        await tx.spaAppointmentItemTherapist.create({
          data: {
            appointmentItemId: targetItem.id,
            therapistId: parsed.data.therapistId!,
            role: 'PRIMARY',
            commissionShare: 1,
          },
        });
        await tx.spaTreatmentSession.updateMany({
          where: { appointmentItemId: targetItem.id },
          data: { therapistId: parsed.data.therapistId! },
        });
        return tx.spaAppointment.findUnique({
          where: { id: existing.id },
          include: {
            items: {
              include: {
                service: true,
                therapist: true,
                therapists: { include: { therapist: true } },
                room: true,
                session: true,
              },
            },
          },
        });
      });

      return NextResponse.json({ appointment });
    }

    const appointment = await updateSpaAppointmentStatus({
      appointmentId: existing.id,
      organizationId: existing.organizationId,
      action: parsed.data.action,
      reason: parsed.data.reason,
    });

    return NextResponse.json({ appointment });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa appointment');
  }
}
