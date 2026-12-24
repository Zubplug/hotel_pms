import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeCustomerConsultationRequest } from '@/lib/spa-consultation-auth';

const SendSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  attachmentId: z.string().uuid().optional().nullable(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> },
) {
  try {
    const { id: roomId } = await params;
    const room = await prisma.spaConsultationRoom.findUnique({
      where: { id: roomId },
      include: { appointment: true },
    });
    if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

    const authCheck = await authorizeCustomerConsultationRequest(req, room);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    const cursor = req.nextUrl.searchParams.get('cursor');
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 50), 100);

    const where: any = { roomId };
    if (cursor) {
      const cursorMsg = await prisma.spaConsultationMessage.findUnique({ where: { id: cursor } });
      if (cursorMsg) where.createdAt = { gt: cursorMsg.createdAt };
    }

    const messages = await prisma.spaConsultationMessage.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      take: limit,
    });

    return NextResponse.json({ messages });
  } catch (error) {
    console.error('Customer messages GET error:', error);
    return NextResponse.json({ error: 'Failed to load messages' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> },
) {
  try {
    const { id: roomId } = await params;
    const body = SendSchema.parse(await req.json());
    const room = await prisma.spaConsultationRoom.findUnique({ where: { id: roomId } });
    if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

    const authCheck = await authorizeCustomerConsultationRequest(req, room);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    if (['CANCELLED', 'NO_SHOW', 'ENDED'].includes(room.status)) {
      return NextResponse.json({ error: 'Consultation is not active' }, { status: 400 });
    }

    const appointment = await prisma.spaAppointment.findUnique({ where: { id: room.appointmentId } });
    const customerId = authCheck.customerId || room.customerId || appointment?.guestId || null;

    const message = await prisma.spaConsultationMessage.create({
      data: {
        organizationId: room.organizationId,
        propertyId: room.propertyId,
        roomId,
        senderType: 'CUSTOMER',
        senderId: customerId,
        body: body.body,
        attachmentId: body.attachmentId || null,
      },
    });

    return NextResponse.json({ message });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message || 'Invalid input' }, { status: 400 });
    }
    console.error('Customer messages POST error:', error);
    return NextResponse.json({ error: 'Failed to send message' }, { status: 500 });
  }
}