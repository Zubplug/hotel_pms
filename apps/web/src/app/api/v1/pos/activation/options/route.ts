import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { requirePropertyOperationsLicense, verifyPropertyEnrollmentKey } from '@/lib/pos/property-licensing';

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
      where: { propertyId: verified.property.id, isActive: true },
      select: { id: true, name: true, type: true, posType: true },
      orderBy: { name: 'asc' },
    });

    // Front Desk is included with MODULE_PMS. Restaurant/POS outlets require
    // the additional operations entitlement and are omitted when unavailable.
    const eligibleOutlets = [] as typeof outlets;
    for (const outlet of outlets) {
      if (outlet.posType === 'FRONT_DESK') {
        eligibleOutlets.push(outlet);
        continue;
      }
      try {
        await requirePropertyOperationsLicense(prisma, verified.property.id, verified.property.organizationId);
        eligibleOutlets.push(outlet);
      } catch {
        // Do not expose ineligible POS outlets in the provisioning selector.
      }
    }

    return NextResponse.json({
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
