import { notFound } from "next/navigation";
import prisma from "@hotel-pms/db";
import { resolvePublicSpaTarget } from "@/lib/spa-booking";
import { checkPackageEntitlement } from "@/lib/spa-entitlements";
import { resolveSpaGatewayProvider } from "@/lib/spa-online-checkout";
import { resolveSpaDepartment } from "@hotel-pms/types";
import { SpaBookingClient } from "./SpaBookingClient";
import "./spa-portal.css";

export const dynamic = "force-dynamic";

export default async function PublicSpaBookingPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string; source?: string; zone?: string }>;
}) {
  const { slug } = await props.params;
  const { location: locationCode, source, zone } = await props.searchParams;

  const resolved = await resolvePublicSpaTarget(slug, locationCode);
  if (!resolved) notFound();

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
      include: {
        category: { select: { name: true } },
        variants: {
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        },
        addonLinks: {
          where: { addon: { isActive: true } },
          include: { addon: true },
          orderBy: [{ sortOrder: "asc" }],
        },
      },
      orderBy: [{ name: "asc" }],
    }),
    prisma.spaTherapist.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      select: { id: true, displayName: true, specialties: true, bio: true },
      orderBy: [{ displayName: "asc" }],
    }),
    prisma.spaEquipment.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      select: { id: true, name: true, serialCode: true, extraFee: true, quantity: true },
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
          select: { id: true, name: true, description: true, packageType: true, totalCredits: true, validityDays: true, price: true },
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
          select: { id: true, name: true, description: true, billingCycle: true, includedCreditsPerCycle: true, discountPercent: true, price: true },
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
        posProduct: { select: { id: true, name: true, image: true } },
        stockItem: { select: { id: true, quantityOnHand: true } },
      },
      orderBy: [{ createdAt: "desc" }],
    }),
    resolveSpaGatewayProvider(property.id),
    prisma.spaLoyaltyProgram.findUnique({ where: { propertyId: property.id } }),
  ]);

  return (
    <SpaBookingClient
      slug={slug}
      source={source ?? null}
      zone={zone ?? null}
      spa={{
        name: location.name,
        code: location.code,
        propertyType: property.propertyType,
        organizationName: property.bookingSite?.siteName || organization.name,
        primaryColor: property.bookingSite?.primaryColor || organization.primaryColor || "#0f766e",
        deliveryFeeConfig: (location.deliveryFeeConfig as Record<string, number> | null) ?? {},
      }}
      locations={locations.map((l) => ({ id: l.id, name: l.name, code: l.code }))}
      services={services.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        imageUrl: s.imageUrl,
        treatmentType: s.serviceType || s.treatmentType,
        serviceType: s.serviceType || s.treatmentType,
        department:
          s.department ||
          resolveSpaDepartment({ serviceType: s.serviceType, treatmentType: s.treatmentType }),
        durationMinutes: s.durationMinutes,
        requiredTherapists: s.requiredTherapists || 1,
        supportedDeliveryModes: s.supportedDeliveryModes?.length ? s.supportedDeliveryModes : ["IN_SPA"],
        deliverySurcharges: (s.deliverySurcharges as Record<string, number> | null) ?? null,
        price: Number(s.price),
        categoryName: s.category?.name ?? "Signature Treatments",
        variants: s.variants.map((v) => ({
          id: v.id,
          name: v.name,
          code: v.code,
          description: v.description,
          durationMinutes: v.durationMinutes,
          bufferMinutes: v.bufferMinutes,
          price: Number(v.price),
          isDefault: v.isDefault,
        })),
        addons: s.addonLinks.map((link) => ({
          id: link.addon.id,
          linkId: link.id,
          variantId: link.variantId,
          name: link.addon.name,
          code: link.addon.code,
          description: link.addon.description,
          price: Number(link.addon.price),
          durationMinutes: link.addon.durationMinutes,
        })),
      }))}
      therapists={therapists}
      equipment={equipment.map((eq) => ({
        id: eq.id,
        name: eq.name,
        category: eq.serialCode ?? null,
        extraFee: Number(eq.extraFee),
        availableUnits: eq.quantity,
      }))}
      packages={packages.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        packageType: p.packageType,
        totalCredits: p.totalCredits,
        validityDays: p.validityDays,
        price: Number(p.price),
      }))}
      membershipPlans={membershipPlans.map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        billingCycle: m.billingCycle,
        includedCreditsPerCycle: m.includedCreditsPerCycle,
        discountPercent: Number(m.discountPercent),
        price: Number(m.price),
      }))}
      retailProducts={retailProducts
        .filter((r) => !r.stockItem || Number(r.stockItem.quantityOnHand) > 0)
        .map((r) => ({
          id: r.id,
          name: r.posProduct?.name || "Spa Product",
          brand: r.brand,
          variantLabel: r.variantLabel,
          imageUrl: r.imageUrl || r.posProduct?.image || null,
          price: Number(r.retailPrice),
          availableQty: r.stockItem ? Number(r.stockItem.quantityOnHand) : 99,
        }))}
      onlinePaymentAvailable={Boolean(gateway)}
      loyaltyProgram={
        loyaltyProgram?.isEnabled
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
          : null
      }
    />
  );
}
