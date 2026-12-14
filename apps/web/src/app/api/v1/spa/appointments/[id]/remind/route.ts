import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;

  const existing = await prisma.spaAppointment.findUnique({
    where: { id },
    include: {
      spaLocation: { select: { name: true } },
      items: { include: { service: { select: { name: true } } } },
    },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Appointment not found' }, { status: 404 });
  }

  const authRes = await authorizeSpaApi({
    propertyId: existing.propertyId,
    permission: { resource: 'spa.appointments', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (existing.organizationId !== authRes.ctx.organizationId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const now = new Date();
    const serviceNames = existing.items.map((i) => i.service?.name || 'Treatment').join(', ');
    const whenFormatted = existing.scheduledStart.toLocaleString('en-NG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const channel = existing.customerEmail ? 'email' : existing.customerPhone ? 'sms' : 'in_app';
    const [updated] = await prisma.$transaction([
      prisma.spaAppointment.update({
        where: { id: existing.id },
        data: { reminderSentAt: now },
      }),
      prisma.notification.create({
        data: {
          organizationId: existing.organizationId,
          propertyId: existing.propertyId,
          recipientType: 'guest',
          recipientId: existing.guestId,
          recipientEmail: existing.customerEmail,
          recipientPhone: existing.customerPhone,
          channel,
          subject: `Spa Appointment Reminder (${existing.appointmentNumber})`,
          body: `Reminder for ${existing.customerName}: your ${serviceNames} at ${existing.spaLocation.name} is scheduled for ${whenFormatted}.`,
          status: 'sent',
          sentAt: now,
          category: 'GUESTS',
          priority: 'P2',
          metadata: {
            spaAppointmentId: existing.id,
            appointmentNumber: existing.appointmentNumber,
          },
        },
      }),
    ]);

    return NextResponse.json({
      appointment: updated,
      dispatchedChannel: channel,
      reminderSentAt: now.toISOString(),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to dispatch appointment reminder');
  }
}
