import type { Metadata } from "next";
import { headers } from "next/headers";
import prisma from "@hotel-pms/db";
import { signPublicCatalogUrl } from "@hotel-pms/storage";
import { resolvePublicSpaTarget } from "@/lib/spa-booking";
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
  type SpaServiceHubKey,
} from "@hotel-pms/types";
import {
  isBarberService,
  isBeautyMaintenanceService,
  isSalonBeautyService,
  isSpaTreatmentService,
  type EquipmentItem,
  type LoyaltyProgramPublic,
  type MembershipPlanItem,
  type PackageItem,
  type RetailProductItem,
  type ServiceItem,
  type SpaInfo,
  type TherapistItem,
} from "@/app/spa-book/[slug]/components/types";

export type SpaPortalLoadedData = {
  slug: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
  equipment: EquipmentItem[];
  packages: PackageItem[];
  membershipPlans: MembershipPlanItem[];
  retailProducts: RetailProductItem[];
  popularServiceIds: string[];
  onlinePaymentAvailable: boolean;
  loyaltyProgram: LoyaltyProgramPublic | null;
};

export async function buildSpaPageMetadata(params: {
  slug: string;
  locationCode?: string | null;
  sectionTitle?: string;
  sectionDescription?: string;
}): Promise<Metadata> {
  const { slug, locationCode, sectionTitle, sectionDescription } = params;
  const resolved = await resolvePublicSpaTarget(slug, locationCode).catch(() => null);
  const spaName = resolveDisplaySpaName(resolved?.location.name, resolved?.property.name);
  const orgName =
    resolved?.property.bookingSite?.siteName || resolved?.organization.name || "LodgeCore";
  const encodedSlug = encodeURIComponent(slug);
  const rawShareImage =
    extractSpaOpeningImageUrl(resolved?.location.deliveryFeeConfig) ||
    extractHeroImageUrl(resolved?.location.deliveryFeeConfig) ||
    null;
  const shareImageUrl = rawShareImage ? await signPublicCatalogUrl(rawShareImage) : null;

  const title = sectionTitle
    ? `${sectionTitle} — ${spaName}`
    : `${spaName} — Book Treatments, Salon & Consultations`;
  const description =
    sectionDescription ||
    `Discover luxury spa rituals, skincare products, consultations, salon & barber services, packages and memberships at ${spaName}.`;

  return {
    title,
    description,
    manifest: `/spa-book/${encodedSlug}/manifest.webmanifest`,
    icons: {
      icon: [
        { url: `/spa-book/${encodedSlug}/icon/192`, sizes: "192x192", type: "image/png" },
        { url: `/spa-book/${encodedSlug}/icon/512`, sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: `/spa-book/${encodedSlug}/icon/180`, sizes: "180x180", type: "image/png" }],
    },
    appleWebApp: {
      capable: true,
      title: spaName,
      statusBarStyle: "default",
    },
    openGraph: {
      title: sectionTitle ? `${sectionTitle} | ${spaName}` : `${spaName} | ${orgName}`,
      description,
      ...(shareImageUrl ? { images: [{ url: shareImageUrl, alt: spaName }] } : {}),
    },
    twitter: {
      card: shareImageUrl ? "summary_large_image" : "summary",
      title: sectionTitle ? `${sectionTitle} | ${spaName}` : `${spaName} | ${orgName}`,
      description,
      ...(shareImageUrl ? { images: [shareImageUrl] } : {}),
    },
  };
}

export async function loadSpaPortalData(
  slug: string,
  locationCode?: string | null,
): Promise<SpaPortalLoadedData | null> {
  const resolved = await resolvePublicSpaTarget(slug, locationCode);
  if (!resolved) return null;

  const { property, organization, location, locations } = resolved;

  const hasPackages = await checkPackageEntitlement(organization.id, property.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60_000);

  const [
    services,
    therapists,
    equipment,
    packages,
    membershipPlans,
    retailProducts,
    gateway,
    loyaltyProgram,
    popularItems,
  ] = await Promise.all([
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
        therapistQualifications: {
          select: { therapistId: true },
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
          select: {
            id: true,
            name: true,
            description: true,
            packageType: true,
            totalCredits: true,
            validityDays: true,
            price: true,
            isShareable: true,
            eligibleService: {
              select: { id: true, name: true, durationMinutes: true },
            },
            eligibleItems: {
              select: {
                id: true,
                department: true,
                serviceType: true,
                service: { select: { id: true, name: true, durationMinutes: true, department: true } },
                variant: { select: { id: true, name: true } },
              },
            },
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
            eligibleServiceTypes: true,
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
        posProduct: {
          select: {
            id: true,
            name: true,
            description: true,
            itemCode: true,
            image: true,
            category: { select: { name: true } },
          },
        },
        stockItem: { select: { id: true, quantityOnHand: true, baseUnit: true } },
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

  const mappedServices: ServiceItem[] = await Promise.all(services.map(async (s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      imageUrl: await signPublicCatalogUrl(s.imageUrl),
      treatmentType: s.serviceType || s.treatmentType,
      serviceType: s.serviceType || s.treatmentType,
      department:
        s.department ||
        resolveSpaDepartment({ serviceType: s.serviceType, treatmentType: s.treatmentType }),
      durationMinutes: s.durationMinutes,
      requiredTherapists: s.requiredTherapists || 1,
      supportedDeliveryModes: s.supportedDeliveryModes?.length
        ? s.supportedDeliveryModes
        : ["IN_SPA"],
      deliverySurcharges: (s.deliverySurcharges as Record<string, number> | null) ?? null,
      patchTestRequiredHours: s.patchTestRequiredHours ?? null,
      isConsultation: Boolean(s.isConsultation),
      consultationTier: s.consultationTier || "STANDARD",
      consultationChannels: s.consultationChannels ?? [],
      consultationDurationOptions: s.consultationDurationOptions ?? [],
      price: Number(s.price),
      categoryName: s.category?.name ?? "Signature Treatments",
      qualifiedTherapistIds: (s.therapistQualifications ?? []).map((q) => q.therapistId),
      variants: (s.variants ?? []).map((v) => ({
        id: v.id,
        name: v.name,
        code: v.code,
        description: v.description,
        durationMinutes: v.durationMinutes,
        bufferMinutes: v.bufferMinutes,
        price: resolveSpaVariantUnitPrice(Number(s.price), Number(v.price)),
        isDefault: Boolean(v.isDefault),
        patchTestRequiredHours: v.patchTestRequiredHours ?? null,
      })),
      formFields: (s.formFields ?? []).map((f) => ({
        id: f.id,
        variantId: f.variantId ?? null,
        fieldKey: f.fieldKey,
        label: f.label,
        fieldType: f.fieldType,
        options: f.options ?? null,
        required: Boolean(f.required),
        isSafety: Boolean(f.isSafety),
        sortOrder: f.sortOrder,
      })),
      consentTemplates: (s.consentTemplates ?? []).map((c) => ({
        id: c.id,
        variantId: c.variantId ?? null,
        title: c.title,
        body: c.body,
        version: c.version,
        requiresSignature: Boolean(c.requiresSignature),
      })),
      addons: (s.addonLinks ?? [])
        .filter((l) => l.addon && l.addon.isActive)
        .map((l) => ({
          id: l.addon.id,
          linkId: l.id,
          variantId: l.variantId ?? null,
          name: l.addon.name,
          code: l.addon.code,
          description: l.addon.description,
          price: Number(l.addon.price),
          durationMinutes: l.addon.durationMinutes,
        })),
  })));

  const configuredHubCategories = extractEnabledHubCategories(location.deliveryFeeConfig);
  const autoHubCategories: SpaServiceHubKey[] = [];
  if (mappedServices.some(isSpaTreatmentService)) autoHubCategories.push("TREATMENTS");
  if (retailProducts.length > 0) autoHubCategories.push("PRODUCTS");
  if (mappedServices.some((s) => Boolean(s.isConsultation))) autoHubCategories.push("CONSULTATIONS");
  if (mappedServices.some((s) => !s.isConsultation && isSalonBeautyService(s))) autoHubCategories.push("SALON");
  if (mappedServices.some((s) => !s.isConsultation && isBeautyMaintenanceService(s))) autoHubCategories.push("BEAUTY_MAINTENANCE");
  if (mappedServices.some((s) => !s.isConsultation && isBarberService(s))) autoHubCategories.push("BARBER");
  if (packages.length > 0 || membershipPlans.length > 0) autoHubCategories.push("PACKAGES");

  const activeHubCategories =
    configuredHubCategories !== null ? configuredHubCategories : autoHubCategories;

  return {
    slug,
    spa: {
      name: resolveDisplaySpaName(location.name, property.name),
      code: location.code,
      propertyType: property.propertyType,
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
      phone: property.phone || null,
      email: property.email || null,
      address:
        [property.address, property.city, property.state, property.country]
          .filter(Boolean)
          .join(", ") || null,
      city: property.city || null,
      state: property.state || null,
      operatingHours:
        (location.operatingHours as Record<
          string,
          { open?: string; close?: string; closed?: boolean }
        > | null) ?? null,
      deliveryFeeConfig: extractDeliveryFeeNumbers(location.deliveryFeeConfig),
      deliveryZones: extractSpaDeliveryZones(location.deliveryFeeConfig).filter((z) => z.isActive !== false),
      onlinePaymentMode: extractSpaOnlinePaymentMode(location.deliveryFeeConfig),
      operatingMode: extractSpaOperatingMode(location.deliveryFeeConfig),
      requireArrivalPin: extractSpaMobileDispatchConfig(location.deliveryFeeConfig).requireArrivalPin,
      travelFeeMode: extractSpaMobileDispatchConfig(location.deliveryFeeConfig).travelFeeMode,
      flatCalloutFee: extractSpaMobileDispatchConfig(location.deliveryFeeConfig).flatCalloutFee,
      visitorCountry: await (async () => {
        try {
          const h = await headers();
          return detectVisitorCountryFromHeaders(h) || property.country || null;
        } catch {
          return property.country || null;
        }
      })(),
      enabledHubCategories: configuredHubCategories,
      activeHubCategories,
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
    },
    locations: locations.map((l) => ({
      id: l.id,
      name: resolveDisplaySpaName(l.name, property.name),
      code: l.code,
    })),
    services: mappedServices,
    therapists: await Promise.all(
      therapists.map(async (t) => {
        const { cleanBio, meta } = extractTherapistPhotoMeta(t.bio, t.consultantPhotoUrl);
        const signedPhotos = (
          await Promise.all(meta.approved.slice(0, 5).map((u) => signPublicCatalogUrl(u)))
        ).filter((u): u is string => Boolean(u));
        const primaryPhoto = (await signPublicCatalogUrl(t.consultantPhotoUrl)) || signedPhotos[0] || null;
        const badges: string[] = [];
        const rawBio = t.bio || '';
        const kycMatch = /\[\[APPLICATION_KYC:([\s\S]*?)\]\]/.exec(rawBio);
        let hasVerifiedKyc = false;
        if (kycMatch) {
          try {
            const kyc = JSON.parse(kycMatch[1]) as Record<string, unknown>;
            hasVerifiedKyc = Boolean(
              kyc.govIdUrl || kyc.idNumber || kyc.verifiedAt || kyc.identityConfirmed,
            );
          } catch {
            hasVerifiedKyc = false;
          }
        }
        if (hasVerifiedKyc) {
          badges.push('ID Verified');
        }
        if ((t.qualifiedServices ?? []).length > 0 || /certif/i.test(rawBio)) {
          badges.push('Certified');
        }
        if (
          (t.specialties ?? []).some((s) => /bridal|makeup|mua|glam|wedding/i.test(s)) ||
          /bridal|makeup|glam/i.test(rawBio)
        ) {
          badges.push('Bridal Specialist');
        }
        if (extractSpaOperatingMode(location.deliveryFeeConfig) === 'MOBILE_ONLY') {
          badges.push('Mobile Ready');
        }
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
          verificationBadges: badges,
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
    equipment: equipment.map((eq) => ({
      id: eq.id,
      name: eq.name,
      category: eq.serialCode ?? null,
      extraFee: Number(eq.extraFee),
      availableUnits: eq.quantity,
    })),
    packages: packages.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      packageType: p.packageType,
      totalCredits: p.totalCredits,
      validityDays: p.validityDays,
      price: Number(p.price),
      isShareable: Boolean(p.isShareable),
      eligibleServiceName: p.eligibleService?.name ?? null,
      eligibleItems: (p.eligibleItems ?? []).map((it) => ({
        id: it.id,
        serviceId: it.service?.id ?? null,
        serviceName: it.service?.name ?? null,
        variantName: it.variant?.name ?? null,
        durationMinutes: it.service?.durationMinutes ?? null,
        department: it.department || it.service?.department || null,
        serviceType: it.serviceType ?? null,
      })),
    })),
    membershipPlans: membershipPlans.map((m) => ({
      id: m.id,
      name: m.name,
      description: m.description,
      billingCycle: m.billingCycle,
      includedCreditsPerCycle: m.includedCreditsPerCycle,
      discountPercent: Number(m.discountPercent),
      price: Number(m.price),
      eligibleServiceTypes: m.eligibleServiceTypes ?? [],
    })),
    retailProducts: await Promise.all(
      retailProducts.map(async (r) => {
        const qty = r.stockItem ? Math.max(0, Math.floor(Number(r.stockItem.quantityOnHand))) : 99;
        return {
          id: r.id,
          name: r.posProduct?.name || "Spa Product",
          brand: r.brand,
          variantLabel: r.variantLabel,
          description: r.posProduct?.description || null,
          categoryName: r.posProduct?.category?.name || null,
          sku: r.posProduct?.itemCode || r.barcode || null,
          imageUrl: await signPublicCatalogUrl(r.imageUrl || r.posProduct?.image || null),
          price: Number(r.retailPrice),
          availableQty: qty,
          inStock: !r.stockItem || qty > 0,
          unitLabel: r.stockItem?.baseUnit || null,
        };
      }),
    ),
    popularServiceIds,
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
  };
}
