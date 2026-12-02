import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requireOrganizationContext } from "@/lib/organization-access";
import { requirePlanLimit } from '@/lib/auth/entitlement';
import { requireEntitlement } from '@/lib/auth/entitlement';

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const { searchParams } = new URL(req.url);
    const propertyId = searchParams.get('propertyId') || (session.user as any).propertyId;

    if (!propertyId) {
      return NextResponse.json({ error: 'propertyId is required' }, { status: 400 });
    }

    if (!ctx.propertyIds.includes(String(propertyId))) return NextResponse.json({ error: 'Forbidden property' }, { status: 403 });
    await requireEntitlement(ctx.organizationId, 'MODULE_OPERATIONS', String(propertyId));
    const role = String((session.user as any).role || ctx.role || '').toUpperCase();
    const globalOutletRoles = ['SUPER_ADMIN', 'ADMIN', 'OWNER', 'MANAGER', 'GENERAL_MANAGER', 'GENERAL_CASHIER', 'CEO', 'DIRECTOR', 'ACCOUNTANT', 'HOTEL_MANAGER'];
    const outletScopedRoles = ['FNB_MANAGER', 'RESTAURANT_MANAGER', 'BANQUET_MANAGER', 'EVENT_MANAGER', 'OUTLET_HEAD', 'OUTLET_MANAGER'];
    const outlets = await prisma.posOutlet.findMany({
      where: {
        propertyId: String(propertyId),
        ...(outletScopedRoles.includes(role) && !globalOutletRoles.includes(role)
          ? { id: { in: ctx.outletIds as string[] } }
          : {}),
      },
      orderBy: { name: 'asc' }
    });

    return NextResponse.json({ data: outlets });
  } catch (error: any) {
    console.error('Error fetching POS outlets:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user || !['SUPER_ADMIN', 'HOTEL_MANAGER', 'DIRECTOR'].includes(String(session.user.role || '').toUpperCase())) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const data = await req.json();
        let reqPropertyId = data?.propertyId;
        if (reqPropertyId && !ctx.propertyIds.includes(reqPropertyId)) return NextResponse.json({ error: 'Forbidden property' }, { status: 403 });
        let reqOutletId = data?.outletId;
        if (reqOutletId && !ctx.outletIds.includes(reqOutletId)) return NextResponse.json({ error: 'Forbidden outlet' }, { status: 403 });
    const propertyId = data.propertyId || (session.user as any).propertyId;
    const { name, isActive } = data;
    const taxMode = String(data.taxMode || 'INCLUSIVE').toUpperCase();
    const serviceChargeRate = Number(data.serviceChargeRate ?? 0);
    const roomServiceFee = Number(data.roomServiceFee ?? 0);
    const allowedPosTypes = ['RESTAURANT_POS', 'BAR_POS', 'POOL_POS', 'CLUB_POS', 'FRONT_DESK', 'KITCHEN_DISPLAY', 'BACK_OFFICE'];
    const requestedType = data.type ? String(data.type).toUpperCase() : 'RESTAURANT';
    const requestedPosType = data.posType ? String(data.posType) : 'RESTAURANT_POS';
    const desktopTerminalEnabled = data.desktopTerminalEnabled !== undefined
      ? Boolean(data.desktopTerminalEnabled)
      : !['KITCHEN_DISPLAY', 'BACK_OFFICE'].includes(requestedPosType);
    const posType = requestedType === 'FRONT_DESK'
      ? 'FRONT_DESK'
      : desktopTerminalEnabled ? requestedPosType : 'BACK_OFFICE';

    if (!propertyId || !name) {
      return NextResponse.json({ error: 'propertyId and name are required' }, { status: 400 });
    }
    if (!allowedPosTypes.includes(posType)) {
      return NextResponse.json({ error: 'Invalid POS type' }, { status: 400 });
    }
    if (!['INCLUSIVE', 'EXCLUSIVE'].includes(taxMode) || !Number.isFinite(serviceChargeRate) || serviceChargeRate < 0 || serviceChargeRate > 100 || !Number.isFinite(roomServiceFee) || roomServiceFee < 0) {
      return NextResponse.json({ error: 'Invalid tax policy' }, { status: 400 });
    }
    await requireEntitlement(ctx.organizationId, 'MODULE_OPERATIONS', String(propertyId));

    const currentOutletCount = await prisma.posOutlet.count({ where: { propertyId: String(propertyId), isActive: true } });
    await requirePlanLimit(ctx.organizationId, 'maxOutlets', currentOutletCount);

    const outlet = await prisma.posOutlet.create({
      data: {
        propertyId: String(propertyId),
        name: String(name),
        type: requestedType,
        posType: posType as any,
        desktopTerminalEnabled,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        taxMode,
        serviceChargeRate,
        roomServiceFee
      }
    });

    return NextResponse.json({ data: outlet });
  } catch (error: any) {
    console.error('Error creating POS outlet:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user || !['SUPER_ADMIN', 'HOTEL_MANAGER', 'DIRECTOR'].includes(String(session.user.role || '').toUpperCase())) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);
    const body = await req.json();
    const outletId = String(body?.outletId || '');
    const bankingModel = body?.bankingModel == null ? null : String(body.bankingModel).toUpperCase();
    const taxMode = body?.taxMode == null ? undefined : String(body.taxMode).toUpperCase();
    const serviceChargeRate = body?.serviceChargeRate == null ? undefined : Number(body.serviceChargeRate);
    const roomServiceFee = body?.roomServiceFee == null ? undefined : Number(body.roomServiceFee);
    if (!outletId) return NextResponse.json({ error: 'outletId is required' }, { status: 400 });
    if (bankingModel !== null && !['SERVER_BANKING', 'CENTRAL_CASHIER', 'STATION_BANKING'].includes(bankingModel)) {
      return NextResponse.json({ error: 'Invalid banking model' }, { status: 400 });
    }
    if (taxMode !== undefined && !['INCLUSIVE', 'EXCLUSIVE'].includes(taxMode)) return NextResponse.json({ error: 'Invalid tax mode' }, { status: 400 });
    if (serviceChargeRate !== undefined && (!Number.isFinite(serviceChargeRate) || serviceChargeRate < 0 || serviceChargeRate > 100)) return NextResponse.json({ error: 'Invalid service-charge rate' }, { status: 400 });
    if (roomServiceFee !== undefined && (!Number.isFinite(roomServiceFee) || roomServiceFee < 0)) return NextResponse.json({ error: 'Invalid room-service fee' }, { status: 400 });

    const role = String((session.user as any).role || ctx.role || '').toUpperCase();
    const globalOutletRoles = ['SUPER_ADMIN', 'ADMIN', 'OWNER', 'MANAGER', 'GENERAL_MANAGER', 'GENERAL_CASHIER', 'CEO', 'DIRECTOR', 'ACCOUNTANT', 'HOTEL_MANAGER'];
    const outlet = await prisma.posOutlet.findUnique({ where: { id: outletId } });
    if (!outlet || !ctx.propertyIds.includes(outlet.propertyId) || (!globalOutletRoles.includes(role) && !ctx.outletIds.includes(outlet.id))) {
      return NextResponse.json({ error: 'Forbidden outlet' }, { status: 403 });
    }
    const updated = await prisma.posOutlet.update({
      where: { id: outlet.id },
      data: { bankingModel, ...(taxMode !== undefined ? { taxMode } : {}), ...(serviceChargeRate !== undefined ? { serviceChargeRate } : {}), ...(roomServiceFee !== undefined ? { roomServiceFee } : {}) },
    });
    return NextResponse.json({ data: updated });
  } catch (error: any) {
    console.error('Error updating POS outlet:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
