import { NextRequest, NextResponse } from "next/server";
import prisma from "@hotel-pms/db";
import { resolvePublicSpaTarget } from "@/lib/spa-booking";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const query = (req.nextUrl.searchParams.get("q") || "").trim();
  if (query.length < 4) {
    return NextResponse.json({ error: "Enter a phone number or email address (min 4 characters)" }, { status: 400 });
  }

  const resolved = await resolvePublicSpaTarget(slug);
  if (!resolved) {
    return NextResponse.json({ error: "Spa portal not available" }, { status: 404 });
  }

  const { organization, property } = resolved;

  const [appointments, memberships, packages] = await Promise.all([
    prisma.spaAppointment.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        OR: [
          { customerPhone: { equals: query, mode: "insensitive" } },
          { customerEmail: { equals: query, mode: "insensitive" } },
        ],
      },
      include: {
        items: {
          include: {
            service: { select: { name: true, durationMinutes: true } },
            therapist: { select: { displayName: true } },
          },
        },
      },
      orderBy: [{ scheduledStart: "desc" }],
      take: 10,
    }),
    prisma.spaMembership.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        OR: [
          { customerPhone: { equals: query, mode: "insensitive" } },
          { membershipNumber: { equals: query.toUpperCase() } },
        ],
      },
      include: { plan: { select: { name: true, billingCycle: true } } },
      orderBy: [{ endDate: "desc" }],
      take: 10,
    }),
    prisma.spaPackagePurchase.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        OR: [
          { customerPhone: { equals: query, mode: "insensitive" } },
          { packageCode: { equals: query.toUpperCase() } },
        ],
      },
      include: { spaPackage: { select: { name: true, packageType: true } } },
      orderBy: [{ createdAt: "desc" }],
      take: 10,
    }),
  ]);

  return NextResponse.json({
    appointments: appointments.map((a) => ({
      id: a.id,
      appointmentNumber: a.appointmentNumber,
      customerName: a.customerName,
      status: a.status,
      scheduledStart: a.scheduledStart.toISOString(),
      scheduledEnd: a.scheduledEnd.toISOString(),
      treatments: a.items.map((i) => ({
        name: i.serviceNameSnapshot || i.service?.name || "Treatment",
        variantName: i.variantNameSnapshot || null,
        therapist: i.therapist?.displayName || null,
      })),
    })),
    memberships: memberships.map((m) => ({
      id: m.id,
      membershipNumber: m.membershipNumber,
      planName: m.planNameSnapshot || m.plan.name,
      status: m.status,
      remainingCycleCredits: m.remainingCycleCredits,
      totalCycleCredits: m.totalCycleCredits,
      endDate: m.endDate.toISOString(),
    })),
    packages: packages.map((p) => ({
      id: p.id,
      packageCode: p.packageCode,
      packageName: p.packageNameSnapshot || p.spaPackage.name,
      status: p.status,
      remainingCredits: p.remainingCredits,
      totalCredits: p.totalCredits,
      expiresAt: p.expiresAt?.toISOString() ?? null,
    })),
  });
}
