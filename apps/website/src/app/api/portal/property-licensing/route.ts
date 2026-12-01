import { NextRequest, NextResponse } from "next/server";
import prisma from "@hotel-pms/db";
import { requirePortalAdmin } from "@/lib/portal-authorization";
import { createPropertyEnrollmentSecret, resolvePropertyLicense } from "@/lib/property-license";

async function authorizedProperty(propertyId: string) {
  const { organizationId } = await requirePortalAdmin();
  const property = await prisma.property.findFirst({ where: { id: propertyId, organizationId }, select: { id: true, organizationId: true } });
  if (!property) throw new Error("PROPERTY_NOT_FOUND");
  return property;
}

export async function GET() {
  try {
    const { organizationId } = await requirePortalAdmin();
    const properties = await prisma.property.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } });
    const data = await Promise.all(properties.map(async (property) => {
      const license = await prisma.propertyLicenseEnrollment.findUnique({ where: { propertyId: property.id }, select: { propertyId: true, keyId: true, status: true, expiresAt: true, activatedAt: true, lastUsedAt: true, activationCount: true, rotatedAt: true, revokedAt: true } });
      const eligibility = await resolvePropertyLicense(property.id, organizationId);
      return { property, eligibility, license };
    }));
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to load terminal licensing" }, { status: 401 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { propertyId?: string };
    if (!body.propertyId) return NextResponse.json({ error: "Property is required" }, { status: 400 });
    const property = await authorizedProperty(body.propertyId);
    const eligibility = await resolvePropertyLicense(property.id, property.organizationId);
    if (!eligibility.eligible) return NextResponse.json({ error: `Property is not entitled to MODULE_PMS`, code: eligibility.reason }, { status: 402 });
    const generated = createPropertyEnrollmentSecret();
    const license = await prisma.propertyLicenseEnrollment.upsert({
      where: { propertyId: property.id },
      create: { organizationId: property.organizationId, propertyId: property.id, keyId: generated.keyId, keyHash: generated.keyHash },
      update: { organizationId: property.organizationId, keyId: generated.keyId, keyHash: generated.keyHash, status: "ACTIVE", revokedAt: null, rotatedAt: new Date() },
      select: { propertyId: true, keyId: true, status: true, expiresAt: true, rotatedAt: true },
    });
    return NextResponse.json({ data: { license, enrollmentKey: generated.rawKey } }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to generate enrollment key" }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json() as { propertyId?: string };
    if (!body.propertyId) return NextResponse.json({ error: "Property is required" }, { status: 400 });
    const property = await authorizedProperty(body.propertyId);
    const license = await prisma.propertyLicenseEnrollment.update({ where: { propertyId: property.id }, data: { status: "REVOKED", revokedAt: new Date() }, select: { propertyId: true, status: true, revokedAt: true } });
    return NextResponse.json({ data: license });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to revoke enrollment key" }, { status: 400 });
  }
}
