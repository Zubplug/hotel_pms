import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolveDisplaySpaName } from '@hotel-pms/types';
import {
  allocateOnlineAppointmentResourcesInTx,
  buildAppointmentIcs,
  resolvePublicSpaTarget,
  type SpaDeliveryMode,
} from '@/lib/spa-booking';
import { readCustomerSessionFromRequest } from '@/lib/spa-customer-auth';

const RescheduleSchema = z.object({
  scheduledStartIso: z.string().datetime(),
  therapistId: z.string().uuid().optional().nullable(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Spa portal not available' }, { status: 404 });
  }
  const { organization, property, location } = resolved;

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  if (!session) {
    return NextResponse.json({ error: 'Please sign in to reschedule an appointment' }, { status: 401 });
  }

  let body: z.infer<typeof RescheduleSchema>;
  try {
    body = RescheduleSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid reschedule request' },
      { status: 400 },
    );
  }

  const newStart = new Date(body.scheduledStartIso);
  if (Number.isNaN(newStart.getTime()) || newStart.getTime() < Date.now() + 30 * 60_000) {
    return NextResponse.json({ error: 'Please choose a new time at least 30 minutes from now' }, { status: 400 });
  }

  try {
    const matchingGuests = await prisma.guest.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        email: { equals: session.email, mode: 'insensitive' },
      },
      select: { id: true },
    });
    const guestIds = matchingGuests.map((g) => g.id);

    const appt = await prisma.spaAppointment.findFirst({
      where: {
        id,
        organizationId: organization.id,
        propertyId: property.id,
        OR: [
          { customerEmail: { equals: session.email, mode: 'insensitive' } },
          ...(guestIds.length ? [{ guestId: { in: guestIds } }] : []),
        ],
      },
      include: {
        spaLocation: true,
        items: {
          include: {
            service: true,
          },
          orderBy: [{ scheduledStart: 'asc' }],
        },
        consultationRoom: { select: { id: true } },
      },
    });

    if (!appt) {
      return NextResponse.json({ error: 'Appointment not found in your customer account' }, { status: 404 });
    }
    if (!['BOOKED', 'CONFIRMED'].includes(appt.status)) {
      return NextResponse.json({ error: `Appointment cannot be rescheduled when status is ${appt.status}` }, { status: 400 });
    }
    if (appt.scheduledStart.getTime() <= Date.now() + 2 * 60 * 60_000) {
      return NextResponse.json(
        { error: 'Online rescheduling closes 2 hours before appointment time. Please contact Spa Reception.' },
        { status: 400 },
      );
    }

    const primaryItem = appt.items[0];
    if (!primaryItem || !primaryItem.service) {
      return NextResponse.json({ error: 'Unable to determine treatment details for rescheduling' }, { status: 400 });
    }

    const durationMs = Math.max(15, Math.round((appt.scheduledEnd.getTime() - appt.scheduledStart.getTime()) / 60_000)) * 60_000;
    const turnaround = Math.max(
      Number(primaryItem.service.bufferMinutes ?? 0),
      appt.spaLocation?.defaultTurnaroundMinutes ?? location.defaultTurnaroundMinutes,
    );
    const newEnd = new Date(newStart.getTime() + durationMs);
    const bufferEnd = new Date(newEnd.getTime() + turnaround * 60_000);
    const deliveryMode = (appt.deliveryMode || 'IN_SPA') as SpaDeliveryMode;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SpaLocation" WHERE id = ${appt.spaLocationId}::uuid FOR UPDATE`;

      const { therapistIds, chosenRoomId, chosenResourceId } = await allocateOnlineAppointmentResourcesInTx(tx, {
        spaLocationId: appt.spaLocationId,
        serviceId: primaryItem.spaServiceId,
        variantId: primaryItem.variantId ?? null,
        requiresRoomType: primaryItem.service.requiresRoomType,
        requiredTherapists: primaryItem.service.requiredTherapists || 1,
        defaultTurnaroundMinutes: appt.spaLocation?.defaultTurnaroundMinutes ?? location.defaultTurnaroundMinutes,
        serviceBufferMinutes: primaryItem.service.bufferMinutes,
        deliveryMode,
        isConsultation: primaryItem.service.isConsultation,
        preferredTherapistId: body.therapistId ?? primaryItem.therapistId ?? null,
        start: newStart,
        bufferEnd,
        strictPreferred: Boolean(body.therapistId),
        excludeAppointmentId: appt.id,
      });

      const primaryTherapistId = therapistIds[0] ?? primaryItem.therapistId ?? null;

      const savedAppt = await tx.spaAppointment.update({
        where: { id: appt.id },
        data: {
          scheduledStart: newStart,
          scheduledEnd: newEnd,
          notes: appt.notes
            ? `${appt.notes} | Rescheduled online`
            : 'Rescheduled online by customer',
        },
      });

      await tx.spaAppointmentItem.update({
        where: { id: primaryItem.id },
        data: {
          scheduledStart: newStart,
          scheduledEnd: newEnd,
          therapistId: primaryTherapistId,
          roomId: chosenRoomId,
          resourceId: chosenResourceId,
        },
      });

      // Keep therapist assignment links aligned
      if (therapistIds.length > 0) {
        await tx.spaAppointmentItemTherapist.deleteMany({
          where: { appointmentItemId: primaryItem.id },
        });
        const share = Number((1 / therapistIds.length).toFixed(4));
        for (let idx = 0; idx < therapistIds.length; idx++) {
          await tx.spaAppointmentItemTherapist.create({
            data: {
              appointmentItemId: primaryItem.id,
              therapistId: therapistIds[idx],
              role: idx === 0 ? 'PRIMARY' : 'CO_THERAPIST',
              commissionShare: share,
            },
          });
        }
      }

      // Keep resource booking rows aligned
      await tx.spaResourceBooking.deleteMany({
        where: { appointmentId: appt.id },
      });
      for (const tid of therapistIds) {
        await tx.spaResourceBooking.create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: appt.spaLocationId,
            appointmentId: appt.id,
            appointmentItemId: primaryItem.id,
            therapistId: tid,
            startsAt: newStart,
            endsAt: newEnd,
            bufferEndsAt: bufferEnd,
            status: 'CONFIRMED',
          },
        });
      }
      if (chosenRoomId) {
        await tx.spaResourceBooking.create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: appt.spaLocationId,
            appointmentId: appt.id,
            appointmentItemId: primaryItem.id,
            roomId: chosenRoomId,
            startsAt: newStart,
            endsAt: newEnd,
            bufferEndsAt: bufferEnd,
            status: 'CONFIRMED',
          },
        });
      }
      if (chosenResourceId) {
        await tx.spaResourceBooking.create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: appt.spaLocationId,
            appointmentId: appt.id,
            appointmentItemId: primaryItem.id,
            resourceId: chosenResourceId,
            startsAt: newStart,
            endsAt: newEnd,
            bufferEndsAt: bufferEnd,
            status: 'CONFIRMED',
          },
        });
      }

      if (appt.consultationRoom?.id) {
        await tx.spaConsultationRoom.update({
          where: { id: appt.consultationRoom.id },
          data: {
            scheduledStart: newStart,
            scheduledEnd: newEnd,
            ...(primaryTherapistId ? { consultantId: primaryTherapistId } : {}),
          },
        });
      }

      await tx.notification
        .create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            recipientType: 'staff',
            channel: 'in_app',
            subject: `Appointment Rescheduled: ${appt.appointmentNumber}`,
            body: `${appt.customerName} rescheduled ${primaryItem.service.name} to ${newStart.toISOString()}.`,
            status: 'sent',
            sentAt: new Date(),
            category: 'GUESTS',
            priority: 'P2',
          },
        })
        .catch(() => {});

      return savedAppt;
    });

    const confirmationIcs = buildAppointmentIcs({
      id: updated.id,
      appointmentNumber: updated.appointmentNumber,
      spaName: resolveDisplaySpaName(appt.spaLocation?.name || location.name, property.name),
      serviceName: primaryItem.serviceNameSnapshot || primaryItem.service.name,
      customerName: appt.customerName,
      startIso: newStart.toISOString(),
      endIso: newEnd.toISOString(),
    });

    return NextResponse.json({
      appointment: {
        id: updated.id,
        appointmentNumber: updated.appointmentNumber,
        scheduledStart: newStart.toISOString(),
        scheduledEnd: newEnd.toISOString(),
        status: updated.status,
      },
      confirmationIcs,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reschedule appointment';
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
