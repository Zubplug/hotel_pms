import { NextRequest, NextResponse } from "next/server";
import prisma, { getEffectiveLimit } from "@hotel-pms/db";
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
    const [properties, maxTerminals] = await Promise.all([
      prisma.property.findMany({
        where: { organizationId },
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true, city: true, country: true, isActive: true },
      }),
      getEffectiveLimit(prisma, { organizationId, limit: "maxTerminals" }),
    ]);

    const data = await Promise.all(properties.map(async (property) => {
      const [license, eligibility, outlets, terminals] = await Promise.all([
        prisma.propertyLicenseEnrollment.findUnique({
          where: { propertyId: property.id },
          select: {
            propertyId: true,
            keyId: true,
            status: true,
            expiresAt: true,
            activatedAt: true,
            lastUsedAt: true,
            activationCount: true,
            rotatedAt: true,
            revokedAt: true,
          },
        }),
        resolvePropertyLicense(property.id, organizationId),
        prisma.posOutlet.findMany({
          where: { propertyId: property.id, isActive: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true },
        }),
        prisma.posTerminal.findMany({
          where: { propertyId: property.id, organisationId: organizationId },
          orderBy: { registeredAt: "desc" },
          select: {
            id: true,
            terminalCode: true,
            name: true,
            terminalType: true,
            registrationState: true,
            licenseState: true,
            lastSyncAt: true,
            lastSeenAt: true,
            registeredAt: true,
            revokedAt: true,
            outlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
          },
        }),
      ]);
      return { property, eligibility, license, outlets, terminals };
    }));

    const activeTerminalCount = data.reduce(
      (sum, row) => sum + row.terminals.filter((t) => t.registrationState !== "REVOKED").length,
      0,
    );

    return NextResponse.json({
      data,
      meta: {
        maxTerminals,
        activeTerminalCount,
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unable to load terminal licensing";
    return NextResponse.json(
      { error: msg },
      { status: msg === "FORBIDDEN" ? 403 : 401 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { propertyId?: string };
    if (!body.propertyId) return NextResponse.json({ error: "Property is required" }, { status: 400 });
    const property = await authorizedProperty(body.propertyId);
    const eligibility = await resolvePropertyLicense(property.id, property.organizationId);
    if (!eligibility.eligible) {
      return NextResponse.json(
        {
          error: "Property is not entitled to desktop enrollment (requires an active PMS or Spa subscription).",
          code: eligibility.reason,
        },
        { status: 402 },
      );
    }
    const generated = createPropertyEnrollmentSecret();
    const license = await prisma.propertyLicenseEnrollment.upsert({
      where: { propertyId: property.id },
      create: { organizationId: property.organizationId, propertyId: property.id, keyId: generated.keyId, keyHash: generated.keyHash },
      update: { organizationId: property.organizationId, keyId: generated.keyId, keyHash: generated.keyHash, status: "ACTIVE", revokedAt: null, rotatedAt: new Date() },
      select: { propertyId: true, keyId: true, status: true, expiresAt: true, rotatedAt: true },
    });
    return NextResponse.json({ data: { license, enrollmentKey: generated.rawKey } }, { status: 201 });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unable to generate enrollment key";
    return NextResponse.json({ error: msg }, { status: msg === "FORBIDDEN" ? 403 : 400 });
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
