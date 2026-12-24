import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { authorizeConsultationRoom } from '@/lib/spa/consultation-auth';

const SendSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  attachmentId: z.string().uuid().optional().nullable(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const room = await prisma.spaConsultationRoom.findUnique({ where: { id } });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeConsultationRoom(room, 'view');
  if ('error' in authRes) return authRes.error;

  try {
    const cursor = req.nextUrl.searchParams.get('cursor');
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') || 50), 100);
    const where: any = { roomId: id };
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
    return handleSpaApiError(error, 'Failed to load messages');
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const room = await prisma.spaConsultationRoom.findUnique({ where: { id } });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeConsultationRoom(room, 'manage');
  if ('error' in authRes) return authRes.error;

  try {
    const body = SendSchema.parse(await req.json());
    if (['CANCELLED', 'NO_SHOW', 'ENDED'].includes(room.status)) {
      return NextResponse.json({ error: 'Consultation is not active' }, { status: 400 });
    }
    const message = await prisma.spaConsultationMessage.create({
      data: {
        organizationId: room.organizationId,
        propertyId: room.propertyId,
        roomId: id,
        senderType: 'CONSULTANT',
        senderId: room.consultantId,
        body: body.body,
        attachmentId: body.attachmentId || null,
      },
    });
    return NextResponse.json({ message });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message || 'Invalid input' }, { status: 400 });
    }
    return handleSpaApiError(error, 'Failed to send message');
  }
}