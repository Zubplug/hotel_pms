import { NextRequest, NextResponse } from "next/server";
import prisma from "@hotel-pms/db";
import { computePublicSpaSlots, resolvePublicSpaTarget, type OperatingHoursMap } from "@/lib/spa-booking";
import { checkPackageEntitlement } from "@/lib/spa-entitlements";
import { resolveSpaGatewayProvider } from "@/lib/spa-online-checkout";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const { searchParams } = new URL(req.url);
  const locationCode = searchParams.get("location");
  const serviceId = searchParams.get("serviceId");
  const dateStr = searchParams.get("date");
  const therapistId = searchParams.get("therapistId");
  const deliveryMode = searchParams.get("deliveryMode");

  const resolved = await resolvePublicSpaTarget(slug, locationCode);
  if (!resolved) {
    return NextResponse.json(
      { error: "Online Spa booking is not available for this location" },
      { status: 404 },
    );
  }

  const { property, organization, location, locations } = resolved;

  const hasPackages = await checkPackageEntitlement(organization.id, property.id);
  const [services, therapists, equipment, packages, membershipPlans, retailProducts, gateway, loyaltyProgram] = await Promise.all([
    prisma.spaService.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      include: { category: { select: { id: true, name: true } } },
      orderBy: [{ name: "asc" }],
    }),
    prisma.spaTherapist.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      select: {
        id: true,
        displayName: true,
        specialties: true,
        bio: true,
      },
      orderBy: [{ displayName: "asc" }],
    }),
    prisma.spaEquipment.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        serialCode: true,
        extraFee: true,
        quantity: true,
      },
      orderBy: [{ name: "asc" }],
    }),
    hasPackages
      ? prisma.spaPackage.findMany({
          where: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: location.id,
            isActive: true,
          },
          select: {
            id: true,
            name: true,
            description: true,
            packageType: true,
            totalCredits: true,
            validityDays: true,
            price: true,
          },
          orderBy: [{ price: "asc" }],
        })
      : Promise.resolve([]),
    hasPackages
      ? prisma.spaMembershipPlan.findMany({
          where: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: location.id,
            isActive: true,
          },
          select: {
            id: true,
            name: true,
            description: true,
            billingCycle: true,
            includedCreditsPerCycle: true,
            discountPercent: true,
            price: true,
          },
          orderBy: [{ price: "asc" }],
        })
      : Promise.resolve([]),
    prisma.spaRetailProduct.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
        isSellableOnline: true,
      },
      include: {
        posProduct: { select: { id: true, name: true, itemCode: true, image: true } },
        stockItem: { select: { id: true, quantityOnHand: true, baseUnit: true } },
      },
      orderBy: [{ createdAt: "desc" }],
    }),
    resolveSpaGatewayProvider(property.id),
    prisma.spaLoyaltyProgram.findUnique({ where: { propertyId: property.id } }),
  ]);

  let suggestions: Awaited<ReturnType<typeof computePublicSpaSlots>> = [];
  if (serviceId && dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    suggestions = await computePublicSpaSlots({
      organizationId: organization.id,
      propertyId: property.id,
      spaLocationId: location.id,
      serviceId,
      dateStr,
      preferredTherapistId: therapistId,
      deliveryMode,
      operatingHours: (location.operatingHours as OperatingHoursMap | null) ?? null,
      defaultTurnaroundMinutes: location.defaultTurnaroundMinutes,
    });
  }

  return NextResponse.json({
    spa: {
      name: location.name,
      code: location.code,
      timezone: location.timezone,
      propertyType: property.propertyType,
      propertyName: property.name,
      deliveryFeeConfig: location.deliveryFeeConfig ?? {},
      organizationName: property.bookingSite?.siteName || organization.name,
      logoUrl: property.bookingSite?.logoUrl || organization.logoUrl,
      primaryColor: property.bookingSite?.primaryColor || organization.primaryColor || "#0f766e",
    },
    locations: locations.map((l) => ({ id: l.id, name: l.name, code: l.code })),
    services: services.map((s) => ({
      id: s.id,
      name: s.name,
      code: s.code,
      description: s.description,
      imageUrl: s.imageUrl,
      treatmentType: s.treatmentType,
      durationMinutes: s.durationMinutes,
      requiredTherapists: s.requiredTherapists || 1,
      supportedDeliveryModes: s.supportedDeliveryModes?.length ? s.supportedDeliveryModes : ["IN_SPA"],
      deliverySurcharges: s.deliverySurcharges ?? null,
      price: Number(s.price),
      categoryName: s.category?.name ?? "Signature Treatments",
    })),
    therapists,
    equipment: equipment.map((eq) => ({
      id: eq.id,
      name: eq.name,
      category: eq.serialCode ?? null,
      extraFee: Number(eq.extraFee),
      availableUnits: eq.quantity,
    })),
    packages: packages.map((p) => ({ ...p, price: Number(p.price) })),
    membershipPlans: membershipPlans.map((m) => ({
      ...m,
      discountPercent: Number(m.discountPercent),
      price: Number(m.price),
    })),
    retailProducts: retailProducts
      .filter((r) => !r.stockItem || Number(r.stockItem.quantityOnHand) > 0)
      .map((r) => ({
        id: r.id,
        name: r.posProduct?.name || "Spa Product",
        brand: r.brand,
        variantLabel: r.variantLabel,
        imageUrl: r.imageUrl || r.posProduct?.image || null,
        price: Number(r.retailPrice),
        availableQty: r.stockItem ? Number(r.stockItem.quantityOnHand) : 99,
      })),
    onlinePaymentAvailable: Boolean(gateway),
    loyaltyProgram: loyaltyProgram?.isEnabled
      ? {
          isEnabled: true,
          programName: loyaltyProgram.programName,
          earnCurrencyUnit: Number(loyaltyProgram.earnCurrencyUnit),
          earnPointsPerUnit: Number(loyaltyProgram.earnPointsPerUnit),
          nairaPerPoint: Number(loyaltyProgram.nairaPerPoint),
          minRedeemPoints: loyaltyProgram.minRedeemPoints,
          maxRedeemPercentOfBill: loyaltyProgram.maxRedeemPercentOfBill,
          allowPartialRedemption: loyaltyProgram.allowPartialRedemption,
        }
      : null,
    suggestions,
  });
}
