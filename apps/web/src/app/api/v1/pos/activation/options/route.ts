import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { requirePropertyOperationsLicense, requireSpaOutletLicense, verifyPropertyEnrollmentKey } from '@/lib/pos/property-licensing';

/**
 * Resolves a property enrollment key into safe activation choices. The key is
 * accepted only in the request body so it never appears in a URL or browser
 * history. No terminal is created by this endpoint.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const enrollmentKey = typeof body?.enrollmentKey === 'string' ? body.enrollmentKey.trim() : '';
    if (!enrollmentKey) {
      return NextResponse.json({ error: 'A property enrollment key is required' }, { status: 400 });
    }

    const verified = await verifyPropertyEnrollmentKey(prisma, enrollmentKey);
    const outlets = await prisma.posOutlet.findMany({
      where: { propertyId: verified.property.id, isActive: true, desktopTerminalEnabled: true },
      select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true },
      orderBy: { name: 'asc' },
    });

    const isSpaOutlet = (outlet: { type: string; posType: string }) =>
      outlet.type === 'SPA' || outlet.posType === 'SPA_POS' || outlet.posType === 'SPA_RECEPTION';

    // Front Desk is included with MODULE_PMS; Spa outlets require MODULE_SPA_CORE;
    // Restaurant/POS outlets require MODULE_OPERATIONS.
    let hasOperationsLicense = false;
    if (outlets.some((outlet) => outlet.posType !== 'FRONT_DESK' && !isSpaOutlet(outlet))) {
      try {
        await requirePropertyOperationsLicense(prisma, verified.property.id, verified.property.organizationId);
        hasOperationsLicense = true;
      } catch {
        hasOperationsLicense = false;
      }
    }

    let hasSpaLicense = false;
    if (outlets.some(isSpaOutlet)) {
      try {
        await requireSpaOutletLicense(prisma, verified.property.id, verified.property.organizationId);
        hasSpaLicense = true;
      } catch {
        hasSpaLicense = false;
      }
    }

    const eligibleOutlets = outlets.filter((outlet) => {
      if (isSpaOutlet(outlet)) return hasSpaLicense;
      if (outlet.posType === 'FRONT_DESK') return true;
      return hasOperationsLicense;
    });

    return NextResponse.json({
      success: true,
      data: {
        property: { id: verified.property.id, name: verified.property.name },
        subscriptionExpiresAt: verified.expiresAt,
        outlets: eligibleOutlets,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to validate enrollment key';
    return NextResponse.json({ error: message }, { status: message.includes('required') ? 400 : 402 });
  }
}
