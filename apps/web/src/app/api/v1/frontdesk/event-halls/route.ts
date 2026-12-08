import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requireOrganizationContext } from '@/lib/organization-access';
import { hasCommercialModuleAccess } from '@/lib/auth/module-access';

export async function GET(req: NextRequest) {
  const session = await auth();
  const propertyId = req.nextUrl.searchParams.get('propertyId') || session?.user?.propertyId;
  if (!propertyId) return NextResponse.json({ error: 'Property is required.' }, { status: 400 });
  if (!session?.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const context = await requireOrganizationContext(session.user.id);
  if (!context.propertyIds.includes(propertyId)) return NextResponse.json({ error: 'No access to this property' }, { status: 403 });
  if (!(await hasCommercialModuleAccess(context.organizationId, 'MODULE_CORPORATE', propertyId))) {
    return NextResponse.json({ error: 'Corporate module entitlement required' }, { status: 402 });
  }
  const halls = await prisma.hall.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true, code: true, capacity: true }, orderBy: { name: 'asc' } });
  return NextResponse.json({ success: true, data: halls });
}
