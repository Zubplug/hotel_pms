import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';
import { computeCommandCenterState } from '@/lib/spa/scheduler-engine';
import { getSpaFinancialReport } from '@/lib/spa/reports-service';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');
  const spaLocationId = searchParams.get('spaLocationId');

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
      operatingMode,
      locations,
      appointments,
      therapists,
      rooms,
      servicesCount,
      equipmentCount,
      report,
      membershipRedemptionsToday,
      expiringBatchesCount,
    ] = await Promise.all([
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
      getSpaFinancialReport({ organizationId: orgId, propertyId: propId, spaLocationId: targetLocId, days: 30 }),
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
    ]);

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

    return NextResponse.json({
      operatingMode,
      propertyId: propId,
      defaultLocationId: targetLocId,
      locations,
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
        membershipRedemptionsToday,
        outstandingCommissionLiability: report.profitability.outstandingCommissionLiability,
        lowStockCount: report.inventory.lowStockCount,
        expiringBatchesCount,
        posConversionPct: report.operations.posConversionPct,
      },
      opsBoard,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load Spa Command Center');
  }
}
