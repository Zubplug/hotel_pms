import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { resolvePublicSpaTarget } from '@/lib/spa-booking';
import { readCustomerSessionFromRequest } from '@/lib/spa-customer-auth';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  const resolved = await resolvePublicSpaTarget(slug, req.nextUrl.searchParams.get('location'));
  if (!resolved) {
    return NextResponse.json({ error: 'Spa portal not available' }, { status: 404 });
  }
  const { organization, property } = resolved;

  const session = readCustomerSessionFromRequest(req, organization.id, property.id);
  if (!session) {
    return NextResponse.json({ error: 'Please sign in to cancel an appointment' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const reason = typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'Customer self-service cancellation';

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
    select: { id: true, appointmentNumber: true, status: true, scheduledStart: true, customerName: true },
  });

  if (!appt) {
    return NextResponse.json({ error: 'Appointment not found in your customer account' }, { status: 404 });
  }
  if (!['BOOKED', 'CONFIRMED'].includes(appt.status)) {
    return NextResponse.json({ error: `Appointment cannot be cancelled when status is ${appt.status}` }, { status: 400 });
  }
  if (appt.scheduledStart.getTime() <= Date.now() + 2 * 60 * 60_000) {
    return NextResponse.json(
      { error: 'Online cancellation closes 2 hours before appointment time. Please call Spa Reception.' },
      { status: 400 },
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const cancelled = await tx.spaAppointment.update({
      where: { id: appt.id },
      data: {
        status: 'CANCELLED',
        cancelReason: reason,
        cancelledAt: new Date(),
      },
    });
    await tx.spaAppointmentItem.updateMany({
      where: { appointmentId: appt.id },
      data: { status: 'CANCELLED' },
    });
    await tx.spaResourceBooking.updateMany({
      where: { appointmentId: appt.id },
      data: { status: 'CANCELLED' },
    });
    const activeRoom = await tx.spaConsultationRoom.findFirst({
      where: {
        appointmentId: appt.id,
        status: { notIn: ['ENDED', 'CANCELLED', 'NO_SHOW'] },
      },
      select: { id: true },
    });
    if (activeRoom) {
      await tx.spaConsultationRoom.update({
        where: { id: activeRoom.id },
        data: { status: 'CANCELLED', endedAt: new Date() },
      });
      await tx.spaConsultationEvent
        .create({
          data: {
            organizationId: organization.id,
            propertyId: property.id,
            roomId: activeRoom.id,
            eventType: 'ROOM_CANCELLED',
            actorType: 'CUSTOMER',
            metadata: { reason, source: 'portal_cancel' },
          },
        })
        .catch(() => {});
    }
    await tx.notification
      .create({
        data: {
          organizationId: organization.id,
          propertyId: property.id,
          recipientType: 'staff',
          channel: 'in_app',
          subject: `Customer Cancelled Appointment ${appt.appointmentNumber}`,
          body: `${appt.customerName} cancelled online: ${reason}`,
          status: 'sent',
          sentAt: new Date(),
          category: 'GUESTS',
          priority: 'P2',
        },
      })
      .catch(() => {});
    return cancelled;
  });

  return NextResponse.json({ appointment: updated });
}
