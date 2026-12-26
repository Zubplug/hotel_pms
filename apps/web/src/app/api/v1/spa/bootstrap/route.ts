import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';
import { SPA_CATALOG } from '@hotel-pms/types';

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;

  const { ctx } = authResult;
  if (!ctx.propertyId) {
    return NextResponse.json({ error: 'No active property found for Spa workspace' }, { status: 400 });
  }

  try {
    const [, defaultLocation] = await Promise.all([
      ensureSpaRolesAndPermissions(ctx.organizationId),
      ensureDefaultSpaLocation(ctx.organizationId, ctx.propertyId),
    ]);

    const [operatingMode, locations, servicesCount, therapistsCount, roomsCount, equipmentCount] = await Promise.all([
      getSpaOperatingMode(ctx.propertyId),
      prisma.spaLocation.findMany({
        where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId },
        include: {
          posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
          warehouse: { select: { id: true, name: true, isActive: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.spaService.count({ where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, isActive: true } }),
      prisma.spaTherapist.count({ where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, isActive: true } }),
      prisma.spaRoom.count({ where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, isActive: true } }),
      prisma.spaEquipment.count({ where: { organizationId: ctx.organizationId, propertyId: ctx.propertyId, isActive: true } }),
    ]);

    return NextResponse.json({
      operatingMode,
      propertyId: ctx.propertyId,
      organizationId: ctx.organizationId,
      defaultLocationId: defaultLocation.id,
      locations,
      catalog: SPA_CATALOG,
      counts: {
        services: servicesCount,
        therapists: therapistsCount,
        rooms: roomsCount,
        equipment: equipmentCount,
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to initialize Spa workspace');
  }
}
