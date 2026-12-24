import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Cormorant_Garamond, Plus_Jakarta_Sans } from "next/font/google";
import prisma from "@hotel-pms/db";
import { resolvePublicSpaTarget } from "@/lib/spa-booking";
import { checkPackageEntitlement } from "@/lib/spa-entitlements";
import { resolveSpaGatewayProvider } from "@/lib/spa-online-checkout";
import { resolveSpaDepartment } from "@hotel-pms/types";
import { SpaBookingClient } from "./SpaBookingClient";
import "./spa-portal.css";

const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-spa-serif",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-spa-sans",
  display: "swap",
});

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#17251F",
};

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ location?: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const { location } = await props.searchParams;
  const resolved = await resolvePublicSpaTarget(slug, location).catch(() => null);
  const spaName = resolved?.location.name || "Spa & Wellness";
  const orgName = resolved?.property.bookingSite?.siteName || resolved?.organization.name || "LodgeCore";

  return {
    title: `${spaName} — Book Treatments, Salon & Consultations`,
    description: `Discover luxury spa rituals, skincare products, consultations, salon & barber services, packages and memberships at ${spaName}.`,
    manifest: `/spa-book/${encodeURIComponent(slug)}/manifest.webmanifest`,
    icons: {
      icon: [
        { url: `/spa-book/${encodeURIComponent(slug)}/icon/192`, sizes: "192x192", type: "image/png" },
        { url: `/spa-book/${encodeURIComponent(slug)}/icon/512`, sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: `/spa-book/${encodeURIComponent(slug)}/icon/180`, sizes: "180x180", type: "image/png" }],
    },
    appleWebApp: {
      capable: true,
      title: spaName,
      statusBarStyle: "default",
    },
    openGraph: {
      title: `${spaName} | ${orgName}`,
      description: `Book spa treatments, consultations, salon, barber & wellness packages online.`,
    },
  };
}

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
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60_000);

  const [services, therapists, equipment, packages, membershipPlans, retailProducts, gateway, loyaltyProgram, popularItems] = await Promise.all([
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
        formFields: {
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
        consentTemplates: {
          where: { isActive: true },
          orderBy: [{ createdAt: "asc" }],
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
      select: {
        id: true,
        displayName: true,
        specialties: true,
        bio: true,
        isConsultant: true,
        consultationChannels: true,
        languages: true,
        consultantBio: true,
        consultantPhotoUrl: true,
        consultantRatingAvg: true,
        consultantRatingCount: true,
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
    prisma.spaAppointmentItem
      .groupBy({
        by: ["spaServiceId"],
        where: {
          appointment: {
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: location.id,
            status: { notIn: ["CANCELLED", "NO_SHOW"] },
            scheduledStart: { gte: ninetyDaysAgo },
          },
        },
        _count: { spaServiceId: true },
        orderBy: { _count: { spaServiceId: "desc" } },
        take: 10,
      })
      .catch(() => []),
  ]);

  const popularServiceIds = popularItems.map((p) => p.spaServiceId);

  return (
    <div className={`${cormorant.variable} ${jakarta.variable}`}>
      <SpaBookingClient
        slug={slug}
        source={source ?? null}
        zone={zone ?? null}
        spa={{
          name: location.name,
          code: location.code,
          propertyType: property.propertyType,
          organizationName: property.bookingSite?.siteName || organization.name,
          logoUrl: property.bookingSite?.logoUrl || organization.logoUrl || null,
          primaryColor: property.bookingSite?.primaryColor || organization.primaryColor || "#1E6B5C",
          phone: property.phone || null,
          email: property.email || null,
          address: [property.address, property.city, property.state, property.country].filter(Boolean).join(", ") || null,
          city: property.city || null,
          state: property.state || null,
          operatingHours: (location.operatingHours as Record<string, { open?: string; close?: string; closed?: boolean }> | null) ?? null,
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
          patchTestRequiredHours: s.patchTestRequiredHours ?? null,
          isConsultation: Boolean(s.isConsultation),
          consultationTier: s.consultationTier || "STANDARD",
          consultationChannels: s.consultationChannels ?? [],
          consultationDurationOptions: s.consultationDurationOptions ?? [],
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
            patchTestRequiredHours: v.patchTestRequiredHours ?? null,
          })),
          formFields: (s.formFields ?? []).map((f) => ({
            id: f.id,
            variantId: f.variantId ?? null,
            fieldKey: f.fieldKey,
            label: f.label,
            fieldType: f.fieldType,
            options: f.options ?? null,
            required: f.required,
            isSafety: f.isSafety,
            sortOrder: f.sortOrder,
          })),
          consentTemplates: (s.consentTemplates ?? []).map((t) => ({
            id: t.id,
            variantId: t.variantId ?? null,
            title: t.title,
            body: t.body,
            version: t.version,
            requiresSignature: t.requiresSignature,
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
        therapists={therapists.map((t) => ({
          id: t.id,
          displayName: t.displayName,
          specialties: t.specialties,
          bio: t.bio,
          isConsultant: Boolean(t.isConsultant),
          consultationChannels: t.consultationChannels ?? [],
          languages: t.languages ?? [],
          consultantBio: t.consultantBio ?? null,
          consultantPhotoUrl: t.consultantPhotoUrl ?? null,
          consultantRatingAvg: t.consultantRatingAvg != null ? Number(t.consultantRatingAvg) : null,
          consultantRatingCount: t.consultantRatingCount ?? 0,
        }))}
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
        popularServiceIds={popularServiceIds}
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
    </div>
  );
}
