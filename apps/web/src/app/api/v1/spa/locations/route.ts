import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { canonicalizeCatalogUrl, signPublicCatalogUrl } from '@hotel-pms/storage';
import { getEffectiveLimit, requirePlanLimit } from '@/lib/auth/entitlement';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getMobileDispatchEntitlement, hasSpaCapability } from '@/lib/spa/spa-access';
import {
  extractDeliveryFeeNumbers,
  extractEnabledHubCategories,
  extractHeroImageUrl,
  extractHubImages,
  extractSpaAppIconUrl,
  extractSpaDeliveryZones,
  extractSpaLogoUrl,
  extractSpaMobileDispatchConfig,
  extractSpaOnlinePaymentMode,
  extractSpaOpeningImageUrl,
  extractSpaOperatingMode,
  resolveDisplaySpaName,
  spaDeliveryZoneSchema,
  spaMobileDispatchConfigSchema,
  spaOnlinePaymentModeSchema,
  spaOperatingModeSchema,
  spaServiceHubKeySchema,
  type SpaServiceHubKey,
} from '@hotel-pms/types';

async function signHubImages(config: unknown): Promise<Partial<Record<SpaServiceHubKey, string>>> {
  const raw = extractHubImages(config);
  const entries = await Promise.all(
    Object.entries(raw).map(async ([k, url]) => [k, await signPublicCatalogUrl(url)] as const),
  );
  const out: Partial<Record<SpaServiceHubKey, string>> = {};
  for (const [k, signed] of entries) {
    if (signed) out[k as SpaServiceHubKey] = signed;
  }
  return out;
}

const hubImagesSchema = z
  .record(spaServiceHubKeySchema, z.string().trim().max(1500).nullable())
  .optional();

const deliveryFeeConfigSchema = z
  .record(z.enum(['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE', 'PRODUCT_DELIVERY']), z.coerce.number().min(0))
  .optional();

const enabledHubCategoriesSchema = z.array(spaServiceHubKeySchema).nullable().optional();
const deliveryZonesSchema = z.array(spaDeliveryZoneSchema).max(200).nullable().optional();

const createLocationSchema = z.object({
  propertyId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(32),
  timezone: z.string().trim().min(2).max(80).default('Africa/Lagos'),
  defaultTurnaroundMinutes: z.number().int().min(0).max(120).default(15),
  allowOnlineBooking: z.boolean().default(false),
  deliveryFeeConfig: deliveryFeeConfigSchema,
  enabledHubCategories: enabledHubCategoriesSchema,
  deliveryZones: deliveryZonesSchema,
  onlinePaymentMode: spaOnlinePaymentModeSchema.optional(),
  operatingMode: spaOperatingModeSchema.optional(),
  mobileDispatch: spaMobileDispatchConfigSchema.optional(),
});

const updateLocationSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  timezone: z.string().trim().min(2).max(80).optional(),
  defaultTurnaroundMinutes: z.number().int().min(0).max(120).optional(),
  allowOnlineBooking: z.boolean().optional(),
  operatingHours: z.record(z.unknown()).optional(),
  deliveryFeeConfig: deliveryFeeConfigSchema,
  enabledHubCategories: enabledHubCategoriesSchema,
  hubImages: hubImagesSchema,
  heroImageUrl: z.string().trim().max(1500).nullable().optional(),
  logoUrl: z.string().trim().max(1500).nullable().optional(),
  appIconUrl: z.string().trim().max(1500).nullable().optional(),
  openingImageUrl: z.string().trim().max(1500).nullable().optional(),
  deliveryZones: deliveryZonesSchema,
  onlinePaymentMode: spaOnlinePaymentModeSchema.optional(),
  operatingMode: spaOperatingModeSchema.optional(),
  mobileDispatch: spaMobileDispatchConfigSchema.partial().optional(),
  consultationTranscriptRetentionMonths: z.coerce.number().int().min(0).max(120).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;

  const { ctx } = authResult;
  const [locations, property, activeLocationsCount, canMultiBranch, maxSpaLocations] = await Promise.all([
    prisma.spaLocation.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(ctx.propertyId ? { propertyId: ctx.propertyId } : {}),
      },
      include: {
        posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
        warehouse: { select: { id: true, name: true, isActive: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    ctx.propertyId
      ? prisma.property.findUnique({
          where: { id: ctx.propertyId },
          select: {
            code: true,
            name: true,
            propertyType: true,
            organization: { select: { slug: true } },
            bookingEngineConfig: { select: { publicSlug: true } },
            bookingSite: {
              select: { publicSlug: true, customDomain: true, domainStatus: true },
            },
          },
        })
      : Promise.resolve(null),
    prisma.spaLocation.count({
      where: { organizationId: ctx.organizationId, isActive: true },
    }),
    hasSpaCapability(ctx.organizationId, 'MODULE_SPA_MULTI_BRANCH', ctx.propertyId),
    getEffectiveLimit(ctx.organizationId, 'maxSpaLocations'),
  ]);
  const withinLocationLimit =
    maxSpaLocations === null || (maxSpaLocations > 0 && activeLocationsCount + 1 <= maxSpaLocations);
  const canAddLocation = (activeLocationsCount < 1 || canMultiBranch) && withinLocationLimit;
  const publicSlug =
    property?.bookingSite?.publicSlug ||
    property?.bookingEngineConfig?.publicSlug ||
    property?.organization?.slug ||
    property?.code ||
    null;
  const customDomain =
    property?.bookingSite?.customDomain &&
    ['VERIFIED', 'ACTIVE'].includes(String(property.bookingSite.domainStatus || '').toUpperCase())
      ? property.bookingSite.customDomain
      : null;
  const websiteOrigin = (process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://lodgecore.zubplug.com.ng').replace(/\/$/, '');
  const enrichedLocations = await Promise.all(
    locations.map(async (loc) => ({
      ...loc,
      name: resolveDisplaySpaName(loc.name, property?.name),
      deliveryFeeConfig: extractDeliveryFeeNumbers(loc.deliveryFeeConfig),
      enabledHubCategories: extractEnabledHubCategories(loc.deliveryFeeConfig),
      hubImages: await signHubImages(loc.deliveryFeeConfig),
      heroImageUrl: await signPublicCatalogUrl(extractHeroImageUrl(loc.deliveryFeeConfig)),
      logoUrl: await signPublicCatalogUrl(extractSpaLogoUrl(loc.deliveryFeeConfig)),
      appIconUrl: await signPublicCatalogUrl(extractSpaAppIconUrl(loc.deliveryFeeConfig)),
      openingImageUrl: await signPublicCatalogUrl(extractSpaOpeningImageUrl(loc.deliveryFeeConfig)),
      deliveryZones: extractSpaDeliveryZones(loc.deliveryFeeConfig),
      onlinePaymentMode: extractSpaOnlinePaymentMode(loc.deliveryFeeConfig),
      operatingMode: extractSpaOperatingMode(loc.deliveryFeeConfig),
      mobileDispatch: extractSpaMobileDispatchConfig(loc.deliveryFeeConfig),
    })),
  );
  const { isMobileOnlyPlan, hasMobileDispatch } = await getMobileDispatchEntitlement(
    ctx.organizationId,
    ctx.propertyId,
  );
  const activeSubscription = await prisma.subscription
    .findFirst({
      where: {
        organizationId: ctx.organizationId,
        status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] },
      },
      orderBy: [{ createdAt: 'desc' }],
      select: {
        status: true,
        currentPeriodEnd: true,
        plan: { select: { name: true, code: true } },
      },
    })
    .catch(() => null);
  const nowMs = Date.now();
  const subscription = activeSubscription
    ? {
        planName: activeSubscription.plan?.name || 'Custom Plan',
        planCode: activeSubscription.plan?.code || null,
        status: activeSubscription.status,
        expiresAt: activeSubscription.currentPeriodEnd.toISOString(),
        daysRemaining: Math.max(
          0,
          Math.ceil((activeSubscription.currentPeriodEnd.getTime() - nowMs) / (24 * 60 * 60_000)),
        ),
        billingPortalUrl: websiteOrigin,
      }
    : null;
  return NextResponse.json({
    locations: enrichedLocations,
    subscription,
    publicSlug,
    customDomain,
    websiteOrigin,
    propertyType: property?.propertyType ?? null,
    isMobileOnlyPlan,
    hasMobileDispatch,
    canMultiBranch,
    maxSpaLocations,
    activeLocationsCount,
    canAddLocation,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createLocationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid location payload' }, { status: 400 });
    }

    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      capability: parsed.data.allowOnlineBooking ? 'MODULE_SPA_ONLINE_BOOKING' : 'MODULE_SPA_CORE',
      permission: { resource: 'spa.settings', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const activeLocations = await prisma.spaLocation.count({
      where: { organizationId: ctx.organizationId, isActive: true },
    });
    if (activeLocations >= 1) {
      const canMultiBranch = await hasSpaCapability(ctx.organizationId, 'MODULE_SPA_MULTI_BRANCH', ctx.propertyId);
      if (!canMultiBranch) {
        return NextResponse.json(
          { error: 'Payment Required: active entitlement MODULE_SPA_MULTI_BRANCH was not found' },
          { status: 402 },
        );
      }
    }
    await requirePlanLimit(ctx.organizationId, 'maxSpaLocations', activeLocations);

    const normalizedCode = parsed.data.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '-');

    const location = await prisma.$transaction(async (tx) => {
      const posOutlet = await tx.posOutlet.create({
        data: {
          propertyId: ctx.propertyId!,
          name: parsed.data.name,
          type: 'SPA',
          posType: 'SPA_RECEPTION',
          taxMode: 'INCLUSIVE',
          desktopTerminalEnabled: true,
          isActive: true,
        },
        select: { id: true },
      });

      const warehouse = await tx.warehouse.create({
        data: {
          propertyId: ctx.propertyId!,
          name: `${parsed.data.name} Store`,
          location: parsed.data.name,
          posOutletId: posOutlet.id,
          isActive: true,
        },
        select: { id: true },
      });

      return tx.spaLocation.create({
        data: {
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId!,
          posOutletId: posOutlet.id,
          warehouseId: warehouse.id,
          name: parsed.data.name,
          code: normalizedCode,
          timezone: parsed.data.timezone,
          defaultTurnaroundMinutes: parsed.data.defaultTurnaroundMinutes,
          allowOnlineBooking: parsed.data.allowOnlineBooking,
          deliveryFeeConfig: {
            ...(parsed.data.deliveryFeeConfig ?? {
              IN_SPA: 0,
              HOTEL_ROOM: 0,
              HOME_SERVICE: 0,
              OFFICE_SERVICE: 0,
            }),
            ...(parsed.data.enabledHubCategories !== undefined && parsed.data.enabledHubCategories !== null
              ? { enabledHubCategories: Array.from(new Set(parsed.data.enabledHubCategories)) }
              : {}),
          } as any,
        },
        include: {
          posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
          warehouse: { select: { id: true, name: true, isActive: true } },
        },
      });
    });

    return NextResponse.json(
      {
        location: {
          ...location,
          deliveryFeeConfig: extractDeliveryFeeNumbers(location.deliveryFeeConfig),
          enabledHubCategories: extractEnabledHubCategories(location.deliveryFeeConfig),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create Spa location');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = updateLocationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid update payload' }, { status: 400 });
    }

    const existing = await prisma.spaLocation.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      capability: parsed.data.allowOnlineBooking === true ? 'MODULE_SPA_ONLINE_BOOKING' : 'MODULE_SPA_CORE',
      permission: { resource: 'spa.settings', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    let nextDeliveryFeeConfig: Record<string, unknown> | undefined;
    if (
      parsed.data.deliveryFeeConfig !== undefined ||
      parsed.data.enabledHubCategories !== undefined ||
      parsed.data.hubImages !== undefined ||
      parsed.data.heroImageUrl !== undefined ||
      parsed.data.logoUrl !== undefined ||
      parsed.data.appIconUrl !== undefined ||
      parsed.data.openingImageUrl !== undefined ||
      parsed.data.deliveryZones !== undefined ||
      parsed.data.onlinePaymentMode !== undefined ||
      parsed.data.operatingMode !== undefined ||
      parsed.data.mobileDispatch !== undefined
    ) {
      const existingConfig =
        existing.deliveryFeeConfig && typeof existing.deliveryFeeConfig === 'object' && !Array.isArray(existing.deliveryFeeConfig)
          ? { ...(existing.deliveryFeeConfig as Record<string, unknown>) }
          : {};
      if (parsed.data.deliveryFeeConfig !== undefined) {
        Object.assign(existingConfig, parsed.data.deliveryFeeConfig);
      }
      if (parsed.data.enabledHubCategories !== undefined) {
        if (parsed.data.enabledHubCategories === null) {
          delete existingConfig.enabledHubCategories;
        } else {
          existingConfig.enabledHubCategories = Array.from(new Set(parsed.data.enabledHubCategories));
        }
      }
      if (parsed.data.hubImages !== undefined) {
        const currentImages = { ...extractHubImages(existingConfig) };
        for (const [k, rawUrl] of Object.entries(parsed.data.hubImages)) {
          const clean = rawUrl ? canonicalizeCatalogUrl(rawUrl) : null;
          if (clean) {
            currentImages[k as SpaServiceHubKey] = clean;
          } else {
            delete currentImages[k as SpaServiceHubKey];
          }
        }
        if (Object.keys(currentImages).length === 0) {
          delete existingConfig.hubImages;
        } else {
          existingConfig.hubImages = currentImages;
        }
      }
      if (parsed.data.heroImageUrl !== undefined) {
        const clean = parsed.data.heroImageUrl ? canonicalizeCatalogUrl(parsed.data.heroImageUrl) : null;
        if (clean) {
          existingConfig.heroImageUrl = clean;
        } else {
          delete existingConfig.heroImageUrl;
        }
      }
      for (const field of ['logoUrl', 'appIconUrl', 'openingImageUrl'] as const) {
        const val = parsed.data[field];
        if (val !== undefined) {
          const clean = val ? canonicalizeCatalogUrl(val) : null;
          if (clean) {
            existingConfig[field] = clean;
          } else {
            delete existingConfig[field];
          }
        }
      }
      if (parsed.data.deliveryZones !== undefined) {
        if (parsed.data.deliveryZones === null || parsed.data.deliveryZones.length === 0) {
          delete existingConfig.deliveryZones;
        } else {
          existingConfig.deliveryZones = parsed.data.deliveryZones;
        }
      }
      if (parsed.data.onlinePaymentMode !== undefined) {
        const { isMobileOnlyPlan } = await getMobileDispatchEntitlement(
          authResult.ctx.organizationId,
          existing.propertyId,
        );
        if (isMobileOnlyPlan && parsed.data.onlinePaymentMode !== 'PAY_ONLINE') {
          return NextResponse.json(
            { error: 'Mobile-Only Spa properties only support Pay Online (prepaid) checkout.' },
            { status: 403 },
          );
        }
        existingConfig.onlinePaymentMode = parsed.data.onlinePaymentMode;
      }
      if (parsed.data.operatingMode !== undefined || parsed.data.mobileDispatch !== undefined) {
        const { isMobileOnlyPlan, hasMobileDispatch } = await getMobileDispatchEntitlement(
          authResult.ctx.organizationId,
          existing.propertyId,
        );
        if (parsed.data.operatingMode !== undefined) {
          if (isMobileOnlyPlan && parsed.data.operatingMode !== 'MOBILE_ONLY') {
            return NextResponse.json(
              { error: 'The Mobile Spa plan is locked to MOBILE_ONLY operating mode. Upgrade to a full Spa plan to enable in-spa treatment rooms.' },
              { status: 403 },
            );
          }
          if (!isMobileOnlyPlan && parsed.data.operatingMode === 'MOBILE_ONLY') {
            return NextResponse.json(
              { error: 'Mobile-Only operating mode is only available on the Mobile Spa plan.' },
              { status: 403 },
            );
          }
          existingConfig.operatingMode = parsed.data.operatingMode;
        }
        if (parsed.data.mobileDispatch !== undefined) {
          if (!hasMobileDispatch) {
            return NextResponse.json(
              { error: 'Mobile dispatch settings require the Mobile Spa plan or Mobile Dispatch Add-on.' },
              { status: 403 },
            );
          }
          const existingMobile = extractSpaMobileDispatchConfig(existingConfig);
          existingConfig.mobileDispatch = {
            ...existingMobile,
            ...parsed.data.mobileDispatch,
          };
        }
      }
      nextDeliveryFeeConfig = existingConfig;
    }

    const location = await prisma.spaLocation.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.timezone !== undefined ? { timezone: parsed.data.timezone } : {}),
        ...(parsed.data.defaultTurnaroundMinutes !== undefined ? { defaultTurnaroundMinutes: parsed.data.defaultTurnaroundMinutes } : {}),
        ...(parsed.data.allowOnlineBooking !== undefined ? { allowOnlineBooking: parsed.data.allowOnlineBooking } : {}),
        ...(parsed.data.operatingHours !== undefined ? { operatingHours: parsed.data.operatingHours as any } : {}),
        ...(nextDeliveryFeeConfig !== undefined ? { deliveryFeeConfig: nextDeliveryFeeConfig as any } : {}),
        ...(parsed.data.consultationTranscriptRetentionMonths !== undefined
          ? { consultationTranscriptRetentionMonths: parsed.data.consultationTranscriptRetentionMonths }
          : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
      include: {
        posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
        warehouse: { select: { id: true, name: true, isActive: true } },
      },
    });

    return NextResponse.json({
      location: {
        ...location,
        deliveryFeeConfig: extractDeliveryFeeNumbers(location.deliveryFeeConfig),
        enabledHubCategories: extractEnabledHubCategories(location.deliveryFeeConfig),
        hubImages: await signHubImages(location.deliveryFeeConfig),
        heroImageUrl: await signPublicCatalogUrl(extractHeroImageUrl(location.deliveryFeeConfig)),
        logoUrl: await signPublicCatalogUrl(extractSpaLogoUrl(location.deliveryFeeConfig)),
        appIconUrl: await signPublicCatalogUrl(extractSpaAppIconUrl(location.deliveryFeeConfig)),
        openingImageUrl: await signPublicCatalogUrl(extractSpaOpeningImageUrl(location.deliveryFeeConfig)),
        deliveryZones: extractSpaDeliveryZones(location.deliveryFeeConfig),
        onlinePaymentMode: extractSpaOnlinePaymentMode(location.deliveryFeeConfig),
        operatingMode: extractSpaOperatingMode(location.deliveryFeeConfig),
        mobileDispatch: extractSpaMobileDispatchConfig(location.deliveryFeeConfig),
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa location');
  }
}
