import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeConsultationList } from '@/lib/spa/consultation-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const QuerySchema = z.object({
  propertyId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  status: z.string().optional(),
  channel: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  consultantId: z.string().uuid().optional(),
  search: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const parsed = QuerySchema.safeParse({
    propertyId: sp.get('propertyId') || undefined,
    locationId: sp.get('locationId') || undefined,
    status: sp.get('status') || undefined,
    channel: sp.get('channel') || undefined,
    from: sp.get('from') || undefined,
    to: sp.get('to') || undefined,
    consultantId: sp.get('consultantId') || undefined,
    search: sp.get('search') || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid query' }, { status: 400 });
  }
  const q = parsed.data;

  const authRes = await authorizeConsultationList(q.propertyId);
  if ('error' in authRes) return authRes.error;
  const { organizationId: orgId, propertyId: propId, isStaffManager, therapistId } = authRes.ctx;

  if (!isStaffManager && !therapistId) {
    return NextResponse.json({ rooms: [], isStaffManager: false, therapistId: null });
  }

  try {
    const where: any = { organizationId: orgId, propertyId: propId };
    if (q.locationId) where.spaLocationId = q.locationId;
    if (q.status) where.status = q.status;
    if (q.channel) where.channel = q.channel;
    if (!isStaffManager && therapistId) {
      where.consultantId = therapistId;
    } else if (q.consultantId) {
      where.consultantId = q.consultantId;
    }
    if (q.from || q.to) {
      where.scheduledStart = {};
      if (q.from) where.scheduledStart.gte = new Date(q.from);
      if (q.to) where.scheduledStart.lte = new Date(q.to);
    }

    const rooms = await prisma.spaConsultationRoom.findMany({
      where,
      include: {
        appointment: {
          select: {
            id: true,
            appointmentNumber: true,
            customerName: true,
            customerPhone: true,
            customerEmail: true,
            status: true,
            items: {
              select: {
                id: true,
                serviceNameSnapshot: true,
                service: { select: { name: true } },
              },
              take: 1,
            },
          },
        },
        consultant: { select: { id: true, displayName: true, consultantPhotoUrl: true } },
        rating: { select: { rating: true, review: true } },
        _count: { select: { messages: true, followUps: true } },
      },
      orderBy: { scheduledStart: 'desc' },
      take: 120,
    });

    const term = q.search?.trim().toLowerCase();
    const filtered = term
      ? rooms.filter(
          (r) =>
            (r.appointment?.customerName || '').toLowerCase().includes(term) ||
            (r.appointment?.appointmentNumber || '').toLowerCase().includes(term) ||
            (r.consultant?.displayName || '').toLowerCase().includes(term) ||
            (r.appointment?.items?.[0]?.serviceNameSnapshot || r.appointment?.items?.[0]?.service?.name || '')
              .toLowerCase()
              .includes(term),
        )
      : rooms;

    return NextResponse.json({
      rooms: filtered,
      isStaffManager,
      therapistId,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load consultations');
  }
}