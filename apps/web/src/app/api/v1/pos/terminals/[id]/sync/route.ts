import { NextRequest, NextResponse } from 'next/server';
import prisma, { effectiveSubscriptionDeadline, getOperationalSubscription } from '@hotel-pms/db';
import { hasEntitlement } from '@/lib/auth/entitlement';
import { compare } from 'bcryptjs';
import { requireOrganizationContext } from "@/lib/organization-access";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const terminalId = (await params).id;
    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Missing or invalid authorization header' }, { status: 401 });
    }

    const deviceToken = authHeader.split(' ')[1];

    const terminal = await prisma.posTerminal.findUnique({
      where: { id: terminalId },
      include: { outlet: true }
    });

    if (!terminal) {
      return NextResponse.json({ error: 'Terminal not found' }, { status: 404 });
    }

    if (terminal.registrationState !== 'REGISTERED') {
      return NextResponse.json({ error: `Terminal is ${terminal.registrationState.toLowerCase()}` }, { status: 403 });
    }

    const isTokenValid = await compare(deviceToken, terminal.deviceCredentialHash);
    if (!isTokenValid) {
      return NextResponse.json({ error: 'Invalid device token' }, { status: 401 });
    }

    const [subscription, entitled] = await Promise.all([
      getOperationalSubscription(prisma, terminal.organisationId),
      hasEntitlement(terminal.organisationId, 'MODULE_PMS', terminal.propertyId),
    ]);
    if (!subscription || !entitled) {
      return NextResponse.json({ error: 'Subscription expired or terminal entitlement is unavailable' }, { status: 402 });
    }

    // Update last sync time
    await prisma.posTerminal.update({
      where: { id: terminalId },
      data: { lastSyncAt: new Date(), lastSeenAt: new Date() }
    });

    // Fetch syncing data
    // 0. Property settings (needed for bankingModel)
    const property = await prisma.property.findUnique({
      where: { id: terminal.propertyId },
      select: { id: true, name: true, settings: true, businessDate: true, timezone: true }
    });
    const bankingModel = terminal.outlet.bankingModel || (property?.settings as any)?.pos?.bankingModel || 'CENTRAL_CASHIER';

    // 1. Staff (including PIN hashes)
    const staffAccess = await prisma.staffPosOutletAccess.findMany({
      where: { outletId: terminal.outletId },
      include: { staff: true }
    });

    const staff = staffAccess.map((sa: any) => sa.staff);

    // 2. Categories & Products
    const categories = await prisma.productCategory.findMany({
      where: { outletId: terminal.outletId, isActive: true },
      include: { products: { where: { isActive: true } } }
    });

    // 3. Tables/Floor Plans
    const floorPlans = await prisma.posFloorPlan.findMany({
      where: { outletId: terminal.outletId, isActive: true },
      include: { tables: { where: { isActive: true } } }
    });

    return NextResponse.json({
      data: {
        terminal: {
          id: terminal.id,
          terminalCode: terminal.terminalCode,
          name: terminal.name,
          terminalType: terminal.terminalType,
          licenseState: terminal.licenseState,
          licenseExpiresAt: effectiveSubscriptionDeadline(subscription),
          revokedAt: terminal.revokedAt,
          autoLockSeconds: terminal.autoLockSeconds ?? terminal.outlet.autoLockSeconds
        },
        // Property config — desktop SyncEngine reads bankingModel from here
        property: {
          id: property?.id,
          name: property?.name,
          bankingModel,
          businessDate: property?.businessDate,
          timezone: property?.timezone
        },
        staff: staff.map((s: any) => ({
          id: s.id,
          firstName: s.firstName,
          lastName: s.lastName,
          position: s.position,
          posPinHash: s.posPinHash, // SECURE: Only sent here
          posTokenVersion: s.posTokenVersion
        })),
        categories,
        floorPlans
      }
    });
  } catch (error: any) {
    console.error('Terminal Sync Error:', error);
    return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
