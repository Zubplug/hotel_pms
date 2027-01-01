import { NextRequest, NextResponse } from "next/server";
import prisma from "@hotel-pms/db";
import { signPublicCatalogUrl } from "@hotel-pms/storage";
import { computePublicSpaSlots, resolvePublicSpaTarget, type OperatingHoursMap } from "@/lib/spa-booking";
import { checkPackageEntitlement } from "@/lib/spa-entitlements";
import { resolveSpaGatewayProvider } from "@/lib/spa-online-checkout";
import { detectVisitorCountryFromHeaders } from "@/lib/visitor-country";
import {
  extractDeliveryFeeNumbers,
  extractEnabledHubCategories,
  extractHeroImageUrl,
  extractHubImages,
  extractSpaAppIconUrl,
  extractSpaDeliveryZones,
  extractSpaLogoUrl,
  extractSpaOnlinePaymentMode,
  extractSpaOpeningImageUrl,
  extractSpaOperatingMode,
  extractSpaMobileDispatchConfig,
  extractTherapistPhotoMeta,
  resolveDisplaySpaName,
  resolveSpaDepartment,
  resolveSpaVariantUnitPrice,
} from "@hotel-pms/types";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const { searchParams } = new URL(req.url);
  const locationCode = searchParams.get("location");
  const serviceId = searchParams.get("serviceId");
  const variantId = searchParams.get("variantId");
  const dateStr = searchParams.get("date");
  const therapistId = searchParams.get("therapistId");
  const deliveryMode = searchParams.get("deliveryMode");
  const addonIdsParam = searchParams.get("addonIds");
  const addonIds = addonIdsParam ? addonIdsParam.split(",").filter(Boolean) : [];

  const resolved = await resolvePublicSpaTarget(slug, locationCode);
  if (!resolved) {
    return NextResponse.json(
      { error: "Online Spa booking is not available for this location" },
      { status: 404 },
    );
  }

  const { property, organization, location, locations } = resolved;

  const hasPackages = await checkPackageEntitlement(organization.id, property.id);
  const [services, therapists, equipment, resources, packages, membershipPlans, retailProducts, gateway, loyaltyProgram] = await Promise.all([
    prisma.spaService.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      include: {
        category: { select: { id: true, name: true } },
        variants: {
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        },
        addonLinks: {
          where: { addon: { isActive: true } },
          include: { addon: true },
          orderBy: [{ sortOrder: "asc" }],
        },
        resourceRequirements: { orderBy: [{ resourceKind: "asc" }] },
        formFields: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        consentTemplates: { where: { isActive: true }, orderBy: [{ createdAt: "asc" }] },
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
        acceptingWalkIns: true,
        isConsultant: true,
        consultationChannels: true,
        languages: true,
        consultantBio: true,
        consultantPhotoUrl: true,
        consultantRatingAvg: true,
        consultantRatingCount: true,
        qualifiedServices: {
          select: { serviceId: true },
        },
        schedules: {
          where: { isWorking: true },
          select: { dayOfWeek: true, startTime: true, endTime: true },
          orderBy: [{ dayOfWeek: "asc" }],
        },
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
    prisma.spaResource.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        code: true,
        kind: true,
        capacity: true,
        status: true,
        turnaroundMinutes: true,
        legacyRoomId: true,
      },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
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
      variantId,
      addonIds,
      dateStr,
      preferredTherapistId: therapistId,
      deliveryMode,
      operatingHours: (location.operatingHours as OperatingHoursMap | null) ?? null,
      defaultTurnaroundMinutes: location.defaultTurnaroundMinutes,
    });
  }

  return NextResponse.json({
    spa: {
      name: resolveDisplaySpaName(location.name, property.name),
      code: location.code,
      timezone: location.timezone,
      propertyType: property.propertyType,
      propertyName: property.name,
      phone: property.phone || null,
      email: property.email || null,
      address: [property.address, property.city, property.state, property.country].filter(Boolean).join(", ") || null,
      city: property.city || null,
      state: property.state || null,
      operatingHours: location.operatingHours ?? null,
      deliveryFeeConfig: extractDeliveryFeeNumbers(location.deliveryFeeConfig),
      deliveryZones: extractSpaDeliveryZones(location.deliveryFeeConfig).filter((z) => z.isActive !== false),
      onlinePaymentMode: extractSpaOnlinePaymentMode(location.deliveryFeeConfig),
      operatingMode: extractSpaOperatingMode(location.deliveryFeeConfig),
      requireArrivalPin: extractSpaMobileDispatchConfig(location.deliveryFeeConfig).requireArrivalPin,
      travelFeeMode: extractSpaMobileDispatchConfig(location.deliveryFeeConfig).travelFeeMode,
      flatCalloutFee: extractSpaMobileDispatchConfig(location.deliveryFeeConfig).flatCalloutFee,
      visitorCountry:
        req.nextUrl.searchParams.get("country")?.toUpperCase() ||
        detectVisitorCountryFromHeaders(req.headers),
      enabledHubCategories: extractEnabledHubCategories(location.deliveryFeeConfig),
      hubImages: Object.fromEntries(
        (
          await Promise.all(
            Object.entries(extractHubImages(location.deliveryFeeConfig)).map(
              async ([k, url]) => [k, await signPublicCatalogUrl(url)] as const,
            ),
          )
        ).filter((entry): entry is readonly [string, string] => Boolean(entry[1])),
      ),
      heroImageUrl: await signPublicCatalogUrl(extractHeroImageUrl(location.deliveryFeeConfig)),
      organizationName: property.bookingSite?.siteName || organization.name,
      logoUrl: await signPublicCatalogUrl(
        extractSpaLogoUrl(location.deliveryFeeConfig) ||
          property.bookingSite?.logoUrl ||
          organization.logoUrl ||
          null,
      ),
      appIconUrl: await signPublicCatalogUrl(extractSpaAppIconUrl(location.deliveryFeeConfig)),
      openingImageUrl: await signPublicCatalogUrl(extractSpaOpeningImageUrl(location.deliveryFeeConfig)),
      primaryColor: property.bookingSite?.primaryColor || organization.primaryColor || "#1E6B5C",
    },
    locations: locations.map((l) => ({
      id: l.id,
      name: resolveDisplaySpaName(l.name, property.name),
      code: l.code,
    })),
    services: await Promise.all(services.map(async (s) => ({
      id: s.id,
      name: s.name,
      code: s.code,
      description: s.description,
      imageUrl: await signPublicCatalogUrl(s.imageUrl),
      treatmentType: s.serviceType || s.treatmentType,
      serviceType: s.serviceType || s.treatmentType,
      department:
        s.department ||
        resolveSpaDepartment({ serviceType: s.serviceType, treatmentType: s.treatmentType }),
      durationMinutes: s.durationMinutes,
      patchTestRequiredHours: s.patchTestRequiredHours ?? null,
      requiredTherapists: s.requiredTherapists || 1,
      supportedDeliveryModes: s.supportedDeliveryModes?.length ? s.supportedDeliveryModes : ["IN_SPA"],
      deliverySurcharges: s.deliverySurcharges ?? null,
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
        price: resolveSpaVariantUnitPrice(Number(s.price), Number(v.price)),
        isDefault: v.isDefault,
        attributes: v.attributes ?? null,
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
      resourceRequirements: s.resourceRequirements.map((req) => ({
        id: req.id,
        variantId: req.variantId,
        addonId: req.addonId,
        resourceKind: req.resourceKind,
        resourceId: req.resourceId,
        quantity: req.quantity,
        allowFallback: req.allowFallback,
      })),
      addons: s.addonLinks.map((link) => ({
        linkId: link.id,
        variantId: link.variantId,
        isDefault: link.isDefault,
        id: link.addon.id,
        name: link.addon.name,
        code: link.addon.code,
        description: link.addon.description,
        price: Number(link.addon.price),
        durationMinutes: link.addon.durationMinutes,
        bufferMinutes: link.addon.bufferMinutes,
        attributes: link.addon.attributes ?? null,
      })),
    }))),
    therapists: await Promise.all(
      therapists.map(async (t) => {
        const { cleanBio, meta } = extractTherapistPhotoMeta(t.bio, t.consultantPhotoUrl);
        const signedPhotos = (
          await Promise.all(meta.approved.slice(0, 5).map((u) => signPublicCatalogUrl(u)))
        ).filter((u): u is string => Boolean(u));
        const primaryPhoto = (await signPublicCatalogUrl(t.consultantPhotoUrl)) || signedPhotos[0] || null;
        return {
          id: t.id,
          displayName: t.displayName,
          specialties: t.specialties,
          bio: cleanBio || null,
          acceptingWalkIns: Boolean(t.acceptingWalkIns),
          isConsultant: Boolean(t.isConsultant),
          consultationChannels: t.consultationChannels ?? [],
          languages: t.languages ?? [],
          consultantBio: t.consultantBio ?? null,
          consultantPhotoUrl: primaryPhoto,
          photos: signedPhotos.length > 0 ? signedPhotos : primaryPhoto ? [primaryPhoto] : [],
          consultantRatingAvg: t.consultantRatingAvg != null ? Number(t.consultantRatingAvg) : null,
          consultantRatingCount: t.consultantRatingCount ?? 0,
          qualifiedServiceIds: (t.qualifiedServices ?? []).map((q) => q.serviceId),
          workingDays: (t.schedules ?? []).map((sch) => ({
            dayOfWeek: sch.dayOfWeek,
            startTime: sch.startTime,
            endTime: sch.endTime,
          })),
        };
      }),
    ),
    resources,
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
    retailProducts: await Promise.all(
      retailProducts
        .filter((r) => !r.stockItem || Number(r.stockItem.quantityOnHand) > 0)
        .map(async (r) => ({
          id: r.id,
          name: r.posProduct?.name || "Spa Product",
          brand: r.brand,
          variantLabel: r.variantLabel,
          imageUrl: await signPublicCatalogUrl(r.imageUrl || r.posProduct?.image || null),
          price: Number(r.retailPrice),
          availableQty: r.stockItem ? Number(r.stockItem.quantityOnHand) : 99,
        })),
    ),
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
