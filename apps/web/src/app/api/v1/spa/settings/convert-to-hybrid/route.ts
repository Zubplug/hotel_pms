import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const propertyId = typeof body?.propertyId === 'string' ? body.propertyId : null;

  const authRes = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  try {
    const existing = await prisma.property.findFirst({
      where: { id: authRes.ctx.propertyId, organizationId: authRes.ctx.organizationId },
      select: { id: true, name: true, propertyType: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Property not found' }, { status: 404 });
    }
    if (existing.propertyType !== 'STANDALONE_SPA') {
      return NextResponse.json({
        property: existing,
        alreadyHotelEnabled: true,
      });
    }

    const updated = await prisma.property.update({
      where: { id: existing.id },
      data: { propertyType: 'HYBRID' },
      select: { id: true, name: true, propertyType: true },
    });

    return NextResponse.json({
      property: updated,
      convertedToHybrid: true,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to upgrade property to Hybrid Hotel + Spa mode');
  }
}
