import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(req: NextRequest) {
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.performance', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  if (!ctx.therapistId) {
    return NextResponse.json({ linked: false, metrics: null, categories: [], commissions: null });
  }

  try {
    const [items, ratings, commissions] = await Promise.all([
      prisma.spaAppointmentItem.findMany({
        where: {
          OR: [
            { therapistId: ctx.therapistId },
            { therapists: { some: { therapistId: ctx.therapistId } } },
          ],
          appointment: {
            organizationId: ctx.organizationId,
            propertyId: ctx.propertyId,
          },
        },
        select: {
          durationMinutes: true,
          serviceNameSnapshot: true,
          departmentSnapshot: true,
          service: { select: { name: true, category: { select: { name: true } } } },
          appointment: {
            select: {
              status: true,
              guestId: true,
              customerEmail: true,
              customerPhone: true,
              customerName: true,
            },
          },
        },
        take: 1000,
      }),
      prisma.spaAppointmentRating.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          therapistId: ctx.therapistId,
        },
        select: { rating: true, review: true, tags: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.spaCommission.findMany({
        where: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
          therapistId: ctx.therapistId,
          status: { not: 'REVERSED' },
        },
        select: {
          id: true,
          serviceNameSnapshot: true,
          commissionAmount: true,
          status: true,
          earnedAt: true,
        },
        orderBy: { earnedAt: 'desc' },
        take: 50,
      }),
    ]);

    const totalAssigned = items.length;
    const completed = items.filter((i) => i.appointment.status === 'COMPLETED');
    const cancelledOrNoShow = items.filter((i) =>
      ['CANCELLED', 'NO_SHOW'].includes(i.appointment.status),
    );
    const totalTreatmentMinutes = completed.reduce((s, i) => s + Number(i.durationMinutes ?? 0), 0);
    const avgDurationMinutes =
      completed.length > 0 ? Math.round(totalTreatmentMinutes / completed.length) : 0;
    const completionRate =
      totalAssigned > 0 ? Math.round((completed.length / totalAssigned) * 100) : 0;

    // Repeat client rate strictly within practitioner's own completed clients
    const visitCounts = new Map<string, number>();
    for (const i of completed) {
      const key =
        i.appointment.guestId ||
        (i.appointment.customerEmail || i.appointment.customerPhone || i.appointment.customerName)
          .trim()
          .toLowerCase();
      visitCounts.set(key, (visitCounts.get(key) ?? 0) + 1);
    }
    const uniqueClients = visitCounts.size;
    const repeatClients = Array.from(visitCounts.values()).filter((c) => c > 1).length;
    const repeatClientRate =
      uniqueClients > 0 ? Math.round((repeatClients / uniqueClients) * 100) : 0;

    // Category breakdown
    const catMap = new Map<string, { category: string; count: number; minutes: number }>();
    for (const i of completed) {
      const cat = i.service?.category?.name || i.departmentSnapshot || 'General';
      const entry = catMap.get(cat) ?? { category: cat, count: 0, minutes: 0 };
      entry.count += 1;
      entry.minutes += Number(i.durationMinutes ?? 0);
      catMap.set(cat, entry);
    }

    const ratingAvg =
      ratings.length > 0
        ? Number((ratings.reduce((s, r) => s + r.rating, 0) / ratings.length).toFixed(2))
        : null;

    // Personal commission totals ONLY (no business revenue, no other employees)
    let accrued = 0;
    let approved = 0;
    let paid = 0;
    for (const c of commissions) {
      const amt = Number(c.commissionAmount ?? 0);
      if (c.status === 'ACCRUED') accrued += amt;
      else if (c.status === 'APPROVED') approved += amt;
      else if (c.status === 'PAID') paid += amt;
    }

    return NextResponse.json({
      linked: true,
      metrics: {
        totalAssigned,
        completedCount: completed.length,
        cancelledOrNoShowCount: cancelledOrNoShow.length,
        totalTreatmentMinutes,
        avgDurationMinutes,
        completionRate,
        uniqueClients,
        repeatClients,
        repeatClientRate,
        ratingAvg,
        ratingCount: ratings.length,
      },
      categories: Array.from(catMap.values()).sort((a, b) => b.count - a.count),
      recentRatings: ratings.slice(0, 10).map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
      commissions: {
        accrued,
        approved,
        paid,
        total: accrued + approved + paid,
        recent: commissions.slice(0, 15).map((c) => ({
          id: c.id,
          serviceName: c.serviceNameSnapshot || 'Spa Treatment',
          amount: Number(c.commissionAmount ?? 0),
          status: c.status,
          earnedAt: c.earnedAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load performance metrics');
  }
}
