import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { authorizeConsultationRoom } from '@/lib/spa/consultation-auth';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const room = await prisma.spaConsultationRoom.findUnique({ where: { id } });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeConsultationRoom(room, 'manage');
  if ('error' in authRes) return authRes.error;

  const body = (await req.json().catch(() => ({}))) as {
    waivePayment?: boolean;
    waiveReason?: string;
  };

  try {
    if (room.status === 'ENDED' || room.status === 'CANCELLED' || room.status === 'NO_SHOW') {
      return NextResponse.json({ error: 'Consultation is not startable' }, { status: 400 });
    }

    // Payment gate for priced consultations (complimentary ₦0 sessions start immediately)
    const appt = await prisma.spaAppointment.findUnique({
      where: { id: room.appointmentId },
      select: {
        id: true,
        posOrderId: true,
        items: { select: { unitPrice: true, equipmentFee: true, status: true } },
      },
    });
    const activeItems = (appt?.items ?? []).filter((it) => it.status !== 'CANCELLED');
    const dueTotal =
      Math.round(
        activeItems.reduce((s, it) => s + Number(it.unitPrice || 0) + Number(it.equipmentFee || 0), 0) * 100,
      ) / 100;
    const posOrder = appt?.posOrderId
      ? await prisma.posOrder.findUnique({
          where: { id: appt.posOrderId },
          select: {
            id: true,
            status: true,
            payments: { select: { amount: true, status: true } },
          },
        })
      : null;
    const paidSum = (posOrder?.payments ?? [])
      .filter((p) => p.status === 'CONFIRMED' || p.status === 'PAID')
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const orderStatus = String(posOrder?.status || '').toUpperCase();
    const isPaid =
      dueTotal <= 0 ||
      orderStatus === 'PAID' ||
      orderStatus === 'COMPLETED' ||
      orderStatus === 'CLOSED' ||
      paidSum >= dueTotal - 0.5;

    if (!isPaid) {
      const waiverReason = typeof body.waiveReason === 'string' ? body.waiveReason.trim() : '';
      if (!body.waivePayment || waiverReason.length < 3) {
        return NextResponse.json(
          {
            error: `Payment of ₦${dueTotal.toLocaleString()} is required before starting this consultation. Collect payment in Spa POS first, or provide a waiver reason.`,
            code: 'PAYMENT_REQUIRED',
            amountDue: dueTotal,
          },
          { status: 402 },
        );
      }
      await prisma.spaConsultationEvent.create({
        data: {
          organizationId: room.organizationId,
          propertyId: room.propertyId,
          roomId: id,
          eventType: 'PAYMENT_WAIVED',
          actorType: 'STAFF',
          actorId: authRes.ctx?.userId || room.consultantId,
          metadata: { amountDue: dueTotal, reason: waiverReason } as any,
        },
      });
    }

    const updated = await prisma.spaConsultationRoom.update({
      where: { id },
      data: {
        status: 'ACTIVE',
        startedAt: room.startedAt || new Date(),
      },
    });

    await prisma.spaConsultationEvent.create({
      data: {
        organizationId: room.organizationId,
        propertyId: room.propertyId,
        roomId: id,
        eventType: 'SESSION_STARTED',
        actorType: 'CONSULTANT',
        actorId: room.consultantId,
      },
    });

    await prisma.spaAppointment.update({
      where: { id: room.appointmentId },
      data: { consultationStartedAt: updated.startedAt, status: 'IN_PROGRESS' },
    });

    return NextResponse.json({ room: updated });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to start consultation');
  }
}