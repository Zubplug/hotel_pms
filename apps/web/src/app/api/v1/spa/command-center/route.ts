import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { extractSpaOperatingMode, resolveDisplaySpaName } from '@hotel-pms/types';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';
import { computeCommandCenterState } from '@/lib/spa/scheduler-engine';
import { getSpaFinancialReport } from '@/lib/spa/reports-service';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');
  const spaLocationId = searchParams.get('spaLocationId');
  const rawDays = Number(searchParams.get('days') || 30);
  const days = [7, 14, 30, 90].includes(rawDays) ? rawDays : 30;

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  const orgId = authRes.ctx.organizationId;
  const propId = authRes.ctx.propertyId;

  try {
    const defaultLoc = await ensureDefaultSpaLocation(orgId, propId);
    const targetLocId = spaLocationId || defaultLoc.id;

    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(now);
    dayEnd.setHours(23, 59, 59, 999);
    const expiryWarnDate = new Date(now.getTime() + 30 * 24 * 60 * 60_000);

    const [
      property,
      operatingMode,
      locations,
      appointments,
      recentBookings,
      therapists,
      rooms,
      servicesCount,
      equipmentCount,
      report,
      membershipRedemptionsToday,
      expiringBatchesCount,
      pendingConsultationsCount,
      activeCustomersCount,
      todayOrdersCount,
      activeSubscription,
    ] = await Promise.all([
      prisma.property.findUnique({ where: { id: propId }, select: { name: true } }),
      getSpaOperatingMode(propId),
      prisma.spaLocation.findMany({
        where: { organizationId: orgId, propertyId: propId },
        include: {
          posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
          warehouse: { select: { id: true, name: true, isActive: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.spaAppointment.findMany({
        where: {
          organizationId: orgId,
          propertyId: propId,
          spaLocationId: targetLocId,
          scheduledStart: { gte: dayStart, lte: dayEnd },
        },
        include: {
          items: {
            include: {
              service: { select: { id: true, name: true, code: true, durationMinutes: true, bufferMinutes: true, allowPause: true, requiredTherapists: true, imageUrl: true } },
              therapist: { select: { id: true, displayName: true } },
              therapists: { include: { therapist: { select: { id: true, displayName: true } } }, orderBy: { role: 'asc' } },
              room: { select: { id: true, name: true, code: true, status: true } },
              equipment: { select: { id: true, name: true, extraFee: true } },
              session: true,
            },
          },
        },
        orderBy: [{ scheduledStart: 'asc' }],
      }),
      prisma.spaAppointment.findMany({
        where: {
          organizationId: orgId,
          propertyId: propId,
          spaLocationId: targetLocId,
        },
        select: {
          id: true,
          appointmentNumber: true,
          customerName: true,
          source: true,
          status: true,
          scheduledStart: true,
          createdAt: true,
          items: {
            select: {
              service: { select: { name: true } },
              unitPrice: true,
            },
            take: 2,
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.spaTherapist.findMany({
        where: { organizationId: orgId, propertyId: propId, spaLocationId: targetLocId, isActive: true },
        select: { id: true, displayName: true, specialties: true, isActive: true, staffId: true },
        orderBy: [{ displayName: 'asc' }],
      }),
      prisma.spaRoom.findMany({
        where: { organizationId: orgId, propertyId: propId, spaLocationId: targetLocId, isActive: true },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.spaService.count({ where: { organizationId: orgId, propertyId: propId, isActive: true } }),
      prisma.spaEquipment.count({ where: { organizationId: orgId, propertyId: propId, isActive: true } }),
      getSpaFinancialReport({ organizationId: orgId, propertyId: propId, spaLocationId: targetLocId, days }),
      prisma.spaCreditLedger.count({
        where: {
          organizationId: orgId,
          propertyId: propId,
          entryType: 'REDEMPTION',
          createdAt: { gte: dayStart, lte: dayEnd },
        },
      }),
      defaultLoc.warehouseId
        ? prisma.stockBatch.count({
            where: {
              propertyId: propId,
              warehouseId: defaultLoc.warehouseId,
              quantityRemaining: { gt: 0 },
              expiryDate: { lte: expiryWarnDate },
            },
          })
        : Promise.resolve(0),
      prisma.spaConsultationRoom
        .count({
          where: {
            organizationId: orgId,
            propertyId: propId,
            spaLocationId: targetLocId,
            status: { in: ['SCHEDULED', 'WAITING', 'LIVE'] },
          },
        })
        .catch(() => 0),
      prisma.spaAppointment
        .findMany({
          where: {
            organizationId: orgId,
            propertyId: propId,
            spaLocationId: targetLocId,
          },
          select: { guestId: true, customerName: true },
          distinct: ['guestId', 'customerName'],
          take: 5000,
        })
        .then((rows) => rows.length)
        .catch(() => 0),
      defaultLoc.posOutletId
        ? prisma.posOrder.count({
            where: {
              propertyId: propId,
              outletId: defaultLoc.posOutletId,
              status: { not: 'VOIDED' },
              createdAt: { gte: dayStart, lte: dayEnd },
            },
          })
        : Promise.resolve(0),
      prisma.subscription
        .findFirst({
          where: {
            organizationId: orgId,
            status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] },
          },
          orderBy: [{ createdAt: 'desc' }],
          select: {
            status: true,
            currentPeriodEnd: true,
            plan: { select: { name: true, code: true } },
          },
        })
        .catch(() => null),
    ]);

    const normalizedLocations = locations.map((loc) => ({
      ...loc,
      name: resolveDisplaySpaName(loc.name, property?.name),
    }));

    const serializedApps = appointments.map((a) => ({
      ...a,
      scheduledStart: a.scheduledStart.toISOString(),
      scheduledEnd: a.scheduledEnd.toISOString(),
      checkedInAt: a.checkedInAt?.toISOString() ?? null,
      completedAt: a.completedAt?.toISOString() ?? null,
      items: a.items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice),
        scheduledStart: it.scheduledStart.toISOString(),
        scheduledEnd: it.scheduledEnd.toISOString(),
        session: it.session
          ? {
              ...it.session,
              startedAt: it.session.startedAt?.toISOString() ?? null,
              pausedAt: it.session.pausedAt?.toISOString() ?? null,
              completedAt: it.session.completedAt?.toISOString() ?? null,
            }
          : null,
      })),
    }));

    const opsBoard = computeCommandCenterState({
      appointments: serializedApps as any,
      therapists: therapists as any,
      rooms: rooms as any,
      nowMs: now.getTime(),
    });

    const todayStatusCounts = {
      pending: 0,
      confirmed: 0,
      checkedIn: 0,
      inProgress: 0,
      completed: 0,
      cancelled: 0,
      walkIns: 0,
    };
    for (const a of appointments) {
      const st = String(a.status || '').toUpperCase();
      if (st === 'PENDING' || st === 'BOOKED') todayStatusCounts.pending += 1;
      else if (st === 'CONFIRMED') todayStatusCounts.confirmed += 1;
      else if (st === 'CHECKED_IN') todayStatusCounts.checkedIn += 1;
      else if (st === 'IN_PROGRESS') todayStatusCounts.inProgress += 1;
      else if (st === 'COMPLETED') todayStatusCounts.completed += 1;
      else if (st === 'CANCELLED' || st === 'NO_SHOW') todayStatusCounts.cancelled += 1;
      if (String(a.source || '').toUpperCase() === 'WALK_IN') todayStatusCounts.walkIns += 1;
    }

    const targetLocation = locations.find((l) => l.id === targetLocId) ?? locations[0];
    const isMobileOnly = Boolean(
      targetLocation && extractSpaOperatingMode(targetLocation.deliveryFeeConfig) === 'MOBILE_ONLY',
    );

    return NextResponse.json({
      operatingMode,
      isMobileOnly,
      propertyId: propId,
      defaultLocationId: targetLocId,
      subscription: activeSubscription
        ? (() => {
            const expiryDate = activeSubscription.currentPeriodEnd;
            const daysRemaining = Math.max(
              0,
              Math.ceil((expiryDate.getTime() - now.getTime()) / (24 * 60 * 60_000)),
            );
            return {
              planName: activeSubscription.plan?.name || 'Custom Plan',
              planCode: activeSubscription.plan?.code || null,
              status: activeSubscription.status,
              expiresAt: expiryDate.toISOString(),
              daysRemaining,
            };
          })()
        : null,
      locations: normalizedLocations,
      rooms,
      setupCounts: {
        services: servicesCount,
        therapists: therapists.length,
        rooms: rooms.length,
        equipment: equipmentCount,
      },
      kpis: {
        todayServiceRevenue: report.revenue.todayServiceRevenue,
        todayRetailRevenue: report.revenue.todayRetailRevenue,
        periodTotalRevenue: report.revenue.totalRevenue,
        periodServiceRevenue: report.revenue.serviceRevenue,
        periodRetailRevenue: report.revenue.retailRevenue,
        productsSoldToday: report.inventory.productsSoldToday ?? 0,
        productsSoldPeriod: report.inventory.productsSoldPeriod ?? 0,
        todayOrdersCount,
        membershipRedemptionsToday,
        outstandingCommissionLiability: report.profitability.outstandingCommissionLiability,
        outstandingPaymentsTotal: report.financialControls.outstandingTotal,
        discountTotal: report.financialControls.discountTotal,
        refundTotal: report.financialControls.refundTotal,
        lowStockCount: report.inventory.lowStockCount,
        expiringBatchesCount,
        posConversionPct: report.operations.posConversionPct,
        completionRatePct: report.operations.completionRatePct,
        periodAppointments: report.operations.totalAppointments,
        periodCompletedAppointments: report.operations.completedAppointments,
        pendingConsultationsCount,
        activeCustomersCount,
        walkInsToday: todayStatusCounts.walkIns,
      },
      todayStatusCounts,
      analytics: {
        windowDays: report.windowDays,
        dailyRevenueSeries: report.dailyRevenueSeries ?? [],
        revenueByDepartment: report.revenueByDepartment ?? [],
        paymentMethodBreakdown: report.paymentMethodBreakdown ?? [],
        topServices: (report.salesByService ?? []).slice(0, 5),
        topProducts: (report.salesByProduct ?? []).slice(0, 5),
        therapistLeaderboard: (report.therapistLeaderboard ?? []).slice(0, 5),
      },
      activity: {
        recentTransactions: report.recentTransactions ?? [],
        recentBookings: recentBookings.map((b) => ({
          id: b.id,
          appointmentNumber: b.appointmentNumber,
          customerName: b.customerName,
          source: b.source,
          status: b.status,
          serviceSummary: b.items.map((it) => it.service?.name).filter(Boolean).join(', ') || 'Spa Service',
          estimatedTotal: b.items.reduce((sum, it) => sum + Number(it.unitPrice || 0), 0),
          scheduledStart: b.scheduledStart.toISOString(),
          createdAt: b.createdAt.toISOString(),
        })),
      },
      opsBoard,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load Spa Command Center');
  }
}
