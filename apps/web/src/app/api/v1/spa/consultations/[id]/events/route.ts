import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { authorizeConsultationRoom } from '@/lib/spa/consultation-auth';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const room = await prisma.spaConsultationRoom.findUnique({ where: { id } });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeConsultationRoom(room, 'view');
  if ('error' in authRes) return authRes.error;

  try {
    const events = await prisma.spaConsultationEvent.findMany({
      where: { roomId: id },
      orderBy: { createdAt: 'asc' },
    });
    return NextResponse.json({ events });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load events');
  }
}