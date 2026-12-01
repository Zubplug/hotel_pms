import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requireOrganizationContext } from '@/lib/organization-access';
import { hasPermission } from '@/lib/rbac';
import { createPropertyEnrollmentSecret, PropertyLicenseError, requirePropertyLicense } from '@/lib/pos/property-licensing';
import { createAuditLog } from '@/lib/audit';

async function authorize(request: NextRequest, propertyId: string) {
  const session = await auth();
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
  const context = await requireOrganizationContext(session.user.id);
  if (!context.propertyIds.includes(propertyId)) return { error: NextResponse.json({ error: 'Property access denied' }, { status: 403 }) };
  if (!(await hasPermission(session.user.id, 'property_license', 'manage', propertyId))) {
    return { error: NextResponse.json({ error: 'Property license management permission required' }, { status: 403 }) };
  }
  return { session };
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const propertyId = (await params).id;
  try {
    const authorized = await authorize(_request, propertyId);
    if ('error' in authorized) return authorized.error;
    const license = await prisma.propertyLicenseEnrollment.findUnique({
      where: { propertyId },
      select: { propertyId: true, keyId: true, status: true, expiresAt: true, activatedAt: true, lastUsedAt: true, activationCount: true, rotatedAt: true, revokedAt: true },
    });
    try {
      const entitlement = await requirePropertyLicense(prisma, propertyId);
      return NextResponse.json({ data: { eligible: true, license, subscriptionExpiresAt: entitlement.expiresAt, propertyId } });
    } catch (error) {
      if (error instanceof PropertyLicenseError) {
        return NextResponse.json({
          data: { eligible: false, reason: error.code, license: null, subscriptionExpiresAt: null, propertyId },
        });
      }
      throw error;
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to read property license' }, { status: 400 });
  }
}

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const propertyId = (await params).id;
  try {
    const authorized = await authorize(_request, propertyId);
    if ('error' in authorized) return authorized.error;
    const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, organizationId: true } });
    if (!property) return NextResponse.json({ error: 'Property not found' }, { status: 404 });
    await requirePropertyLicense(prisma, propertyId);

    const generated = createPropertyEnrollmentSecret();
    const license = await prisma.propertyLicenseEnrollment.upsert({
      where: { propertyId },
      create: { organizationId: property.organizationId, propertyId, keyId: generated.keyId, keyHash: generated.keyHash, createdBy: authorized.session.user.id },
      update: { organizationId: property.organizationId, keyId: generated.keyId, keyHash: generated.keyHash, status: 'ACTIVE', revokedAt: null, rotatedAt: new Date(), createdBy: authorized.session.user.id },
      select: { propertyId: true, keyId: true, status: true, expiresAt: true, rotatedAt: true },
    });
    await createAuditLog({
      organizationId: property.organizationId,
      propertyId,
      userId: authorized.session.user.id,
      action: 'PROPERTY_POS_LICENSE_ROTATED',
      resource: 'property_license_enrollment',
      resourceId: propertyId,
      newValue: { keyId: license.keyId, status: license.status, rotatedAt: license.rotatedAt },
    });
    return NextResponse.json({ data: { license, enrollmentKey: generated.rawKey, warning: 'Store this key securely. It will not be shown again.' } }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to generate property license' }, { status: 400 });
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const propertyId = (await params).id;
  try {
    const authorized = await authorize(_request, propertyId);
    if ('error' in authorized) return authorized.error;
    const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { organizationId: true } });
    if (!property) return NextResponse.json({ error: 'Property not found' }, { status: 404 });
    const license = await prisma.propertyLicenseEnrollment.update({ where: { propertyId }, data: { status: 'REVOKED', revokedAt: new Date() }, select: { propertyId: true, status: true, revokedAt: true } });
    await createAuditLog({
      organizationId: property.organizationId,
      propertyId,
      userId: authorized.session.user.id,
      action: 'PROPERTY_POS_LICENSE_REVOKED',
      resource: 'property_license_enrollment',
      resourceId: propertyId,
      newValue: { status: license.status, revokedAt: license.revokedAt },
    });
    return NextResponse.json({ data: license });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to revoke property license' }, { status: 400 });
  }
}
