import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const QuerySchema = z.object({
  propertyId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  status: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  consultantId: z.string().uuid().optional(),
});

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const parsed = QuerySchema.safeParse({
    propertyId: sp.get('propertyId') || undefined,
    locationId: sp.get('locationId') || undefined,
    status: sp.get('status') || undefined,
    from: sp.get('from') || undefined,
    to: sp.get('to') || undefined,
    consultantId: sp.get('consultantId') || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid query' }, { status: 400 });
  }
  const q = parsed.data;

  const authRes = await authorizeSpaApi({
    propertyId: q.propertyId,
    permission: { resource: 'spa.appointments', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  const orgId = authRes.ctx.organizationId;
  const propId = authRes.ctx.propertyId;
  if (!propId) return NextResponse.json({ error: 'Property context required' }, { status: 400 });

  try {
    const where: any = { organizationId: orgId, propertyId: propId };
    if (q.locationId) where.spaLocationId = q.locationId;
    if (q.status) where.status = q.status;
    if (q.consultantId) where.consultantId = q.consultantId;
    if (q.from || q.to) {
      where.scheduledStart = {};
      if (q.from) where.scheduledStart.gte = new Date(q.from);
      if (q.to) where.scheduledStart.lte = new Date(q.to);
    }

    const rooms = await prisma.spaConsultationRoom.findMany({
      where,
      include: {
        appointment: { select: { id: true, appointmentNumber: true, customerName: true, customerPhone: true, customerEmail: true } },
        consultant: { select: { id: true, displayName: true } },
      },
      orderBy: { scheduledStart: 'asc' },
    });

    return NextResponse.json({ rooms });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load consultations');
  }
}