import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const search = (searchParams.get('search') || '').trim();
  const fromParam = searchParams.get('from');
  const toParam = searchParams.get('to');

  const authRes = await authorizeTherapistApi({
    propertyId: searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.history', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  if (!ctx.therapistId) {
    return NextResponse.json({ linked: false, records: [] });
  }

  const where: any = {
    OR: [
      { therapistId: ctx.therapistId },
      { therapists: { some: { therapistId: ctx.therapistId } } },
    ],
    appointment: {
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      status: 'COMPLETED',
    },
  };

  if (fromParam || toParam) {
    where.scheduledStart = {};
    if (fromParam && !Number.isNaN(Date.parse(fromParam))) where.scheduledStart.gte = new Date(fromParam);
    if (toParam && !Number.isNaN(Date.parse(toParam))) {
      const end = new Date(toParam);
      end.setHours(23, 59, 59, 999);
      where.scheduledStart.lte = end;
    }
  }

  if (search) {
    where.AND = [
      {
        OR: [
          { appointment: { customerName: { contains: search, mode: 'insensitive' } } },
          { appointment: { appointmentNumber: { contains: search, mode: 'insensitive' } } },
          { serviceNameSnapshot: { contains: search, mode: 'insensitive' } },
          { service: { name: { contains: search, mode: 'insensitive' } } },
        ],
      },
    ];
  }

  try {
    const items = await prisma.spaAppointmentItem.findMany({
      where,
      include: {
        service: { select: { name: true, category: { select: { name: true } } } },
        room: { select: { name: true } },
        session: {
          select: {
            id: true,
            status: true,
            startedAt: true,
            completedAt: true,
            totalPausedSeconds: true,
            therapistNotes: true,
            recommendedProductNote: true,
          },
        },
        appointment: {
          select: {
            id: true,
            appointmentNumber: true,
            customerName: true,
            completedAt: true,
            appointmentRating: { select: { rating: true, review: true, tags: true } },
            intakes: {
              where: {
                OR: [
                  { fieldKey: { startsWith: 'therapist_aftercare:' } },
                  { fieldKey: { startsWith: 'therapist_product_usage:' } },
                  { fieldKey: { startsWith: 'therapist_internal_note:' } },
                ],
              },
              select: { fieldKey: true, labelSnapshot: true, value: true },
            },
          },
        },
      },
      orderBy: { scheduledStart: 'desc' },
      take: 150,
    });

    const records = items.map((it) => {
      const sid = it.session?.id ?? '';
      const aftercare = it.appointment.intakes
        .filter((i) => sid && i.fieldKey === `therapist_aftercare:${sid}`)
        .map((i) => {
          try {
            return String(JSON.parse(i.value || '{}').text || i.value || '');
          } catch {
            return i.value || '';
          }
        })
        .filter(Boolean);
      const products = it.appointment.intakes
        .filter((i) => sid && i.fieldKey === `therapist_product_usage:${sid}`)
        .map((i) => i.labelSnapshot.replace(/^Product Used:\s*/i, ''));

      return {
        id: it.id,
        sessionId: it.session?.id ?? null,
        appointmentId: it.appointment.id,
        appointmentNumber: it.appointment.appointmentNumber,
        customerName: it.appointment.customerName,
        serviceName: it.serviceNameSnapshot || it.service?.name || 'Spa Treatment',
        category: it.service?.category?.name ?? it.departmentSnapshot ?? null,
        roomName: it.room?.name ?? null,
        scheduledStart: it.scheduledStart.toISOString(),
        completedAt: it.session?.completedAt?.toISOString() ?? it.appointment.completedAt?.toISOString() ?? null,
        durationMinutes: it.durationMinutes,
        actualDurationSeconds:
          it.session?.startedAt && it.session?.completedAt
            ? Math.max(
                0,
                Math.floor((it.session.completedAt.getTime() - it.session.startedAt.getTime()) / 1000) -
                  (it.session.totalPausedSeconds || 0),
              )
            : null,
        productsUsed: products,
        aftercare,
        rating: it.appointment.appointmentRating
          ? {
              rating: it.appointment.appointmentRating.rating,
              review: it.appointment.appointmentRating.review,
              tags: it.appointment.appointmentRating.tags,
            }
          : null,
        immutable: true,
      };
    });

    return NextResponse.json({ linked: true, records });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load treatment history');
  }
}
