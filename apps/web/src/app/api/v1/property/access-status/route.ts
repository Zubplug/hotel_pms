import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const user = session.user as any;
  const { searchParams } = new URL(req.url);
  const requestedPropertyId = (searchParams.get('propertyId') || '').trim();
  const allowedPropertyIds: string[] = Array.isArray(user.propertyIds) ? user.propertyIds : [];
  const propertyId =
    requestedPropertyId && (user.isLodgeCoreAdmin || allowedPropertyIds.includes(requestedPropertyId))
      ? requestedPropertyId
      : allowedPropertyIds[0] || user.propertyId || '';

  if (!propertyId) {
    return NextResponse.json({
      suspended: false,
      isActive: true,
      propertyId: null,
      propertyName: null,
      suspendedAt: null,
      suspensionReason: null,
    });
  }

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { id: true, name: true, isActive: true, suspendedAt: true, settings: true },
  });

  if (!property) {
    return NextResponse.json({
      suspended: false,
      isActive: true,
      propertyId,
      propertyName: null,
      suspendedAt: null,
      suspensionReason: null,
    });
  }

  const settings = (property.settings && typeof property.settings === 'object' ? property.settings : {}) as Record<string, any>;
  const suspension = settings.suspension && typeof settings.suspension === 'object' ? settings.suspension : null;
  const suspended = !property.isActive;

  return NextResponse.json({
    propertyId: property.id,
    propertyName: property.name,
    isActive: property.isActive,
    suspended,
    suspendedAt: suspended ? (property.suspendedAt?.toISOString() ?? suspension?.suspendedAt ?? null) : null,
    suspensionReason: suspended ? (suspension?.reason ? String(suspension.reason) : 'This property has been suspended by LodgeCore HQ.') : null,
  });
}
