import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import {
  STARTER_PACKS,
  STARTER_PACK_BY_KEY,
  buildRetailItemCode,
} from '@/lib/spa/starter-catalog';

const importSchema = z.object({
  propertyId: z.string().uuid().nullable().optional(),
  spaLocationId: z.string().uuid().nullable().optional(),
  packKeys: z.array(z.string().min(1)).min(1, 'Select at least one starter pack'),
  activateImmediately: z.boolean().optional().default(false),
});

export async function GET(request: NextRequest) {
  try {
    const propertyId = request.nextUrl.searchParams.get('propertyId');
    const spaLocationId = request.nextUrl.searchParams.get('spaLocationId');
    const authResult = await authorizeSpaApi({
      propertyId,
      permission: { resource: 'spa.services', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;

    const location = spaLocationId
      ? await prisma.spaLocation.findFirst({
          where: { id: spaLocationId, organizationId: ctx.organizationId, propertyId: ctx.propertyId },
        })
      : await ensureDefaultSpaLocation(ctx.organizationId, ctx.propertyId);

    if (!location) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }

    const [existingServices, existingRetail] = await Promise.all([
      prisma.spaService.findMany({
        where: { spaLocationId: location.id },
        select: { code: true },
      }),
      prisma.spaRetailProduct.findMany({
        where: { spaLocationId: location.id },
        select: { barcode: true },
      }),
    ]);

    const serviceCodeSet = new Set(existingServices.map((s) => s.code));
    const retailCodeSet = new Set(existingRetail.map((r) => r.barcode).filter(Boolean));

    const packs = STARTER_PACKS.map((pack) => {
      const totalCount = pack.services.length + pack.retailProducts.length;
      const existingCount =
        pack.services.filter((s) => serviceCodeSet.has(s.code)).length +
        pack.retailProducts.filter((r) => retailCodeSet.has(buildRetailItemCode(location.id, r.sku))).length;
      return {
        key: pack.key,
        label: pack.label,
        department: pack.department,
        description: pack.description,
        serviceCount: pack.services.length,
        addonCount: pack.addons.length,
        retailCount: pack.retailProducts.length,
        totalCount,
        existingCount,
      };
    });

    return NextResponse.json({
      spaLocationId: location.id,
      hasPosOutlet: Boolean(location.posOutletId),
      packs,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load starter catalog');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid starter catalog request' },
        { status: 400 },
      );
    }

    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId ?? null,
      permission: { resource: 'spa.services', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;

    const selectedPacks = parsed.data.packKeys
      .map((key) => STARTER_PACK_BY_KEY.get(key))
      .filter((pack): pack is NonNullable<typeof pack> => Boolean(pack));

    if (selectedPacks.length === 0) {
      return NextResponse.json({ error: 'No valid starter packs selected' }, { status: 400 });
    }

    const location = parsed.data.spaLocationId
      ? await prisma.spaLocation.findFirst({
          where: {
            id: parsed.data.spaLocationId,
            organizationId: ctx.organizationId,
            propertyId: ctx.propertyId,
          },
        })
      : await ensureDefaultSpaLocation(ctx.organizationId, ctx.propertyId);

    if (!location) {
      return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });
    }

    const activateImmediately = parsed.data.activateImmediately === true;

    const summary = await prisma.$transaction(
      async (tx) => {
        const counts = {
          categoriesCreated: 0,
          servicesCreated: 0,
          servicesSkipped: 0,
          variantsCreated: 0,
          addonsCreated: 0,
          retailCreated: 0,
          retailSkipped: 0,
          retailNeedsOutlet: false,
        };

        const categoryIdByName = new Map<string, string>();
        const existingCategories = await tx.spaServiceCategory.findMany({
          where: { spaLocationId: location.id },
          select: { id: true, name: true },
        });
        for (const cat of existingCategories) {
          categoryIdByName.set(cat.name, cat.id);
        }

        const existingServices = await tx.spaService.findMany({
          where: { spaLocationId: location.id },
          select: { id: true, code: true, serviceType: true },
        });
        const serviceByCode = new Map(existingServices.map((s) => [s.code, s]));
        const newlyCreatedServices: Array<{ id: string; code: string; serviceType: string }> = [];

        // 1. Categories + Services + Variants (zero-touch for pre-existing services)
        for (const pack of selectedPacks) {
          for (const svc of pack.services) {
            let categoryId = categoryIdByName.get(svc.categoryName);
            if (!categoryId) {
              const createdCat = await tx.spaServiceCategory.create({
                data: {
                  organizationId: ctx.organizationId,
                  propertyId: ctx.propertyId,
                  spaLocationId: location.id,
                  name: svc.categoryName,
                  sortOrder: svc.categorySortOrder,
                  isActive: true,
                },
                select: { id: true },
              });
              categoryId = createdCat.id;
              categoryIdByName.set(svc.categoryName, categoryId);
              counts.categoriesCreated += 1;
            }

            if (serviceByCode.has(svc.code)) {
              counts.servicesSkipped += 1;
              continue;
            }

            const createdSvc = await tx.spaService.create({
              data: {
                organizationId: ctx.organizationId,
                propertyId: ctx.propertyId,
                spaLocationId: location.id,
                categoryId,
                name: svc.name,
                code: svc.code,
                description: svc.description,
                treatmentType: svc.treatmentType,
                department: svc.department,
                serviceType: svc.serviceType,
                durationMinutes: svc.durationMinutes,
                bufferMinutes: svc.bufferMinutes,
                price: svc.price,
                taxRate: 7.5,
                taxTreatment: 'STANDARD',
                requiresRoomType: svc.requiresRoomType,
                supportedDeliveryModes: ['IN_SPA'],
                requiredTherapists: svc.requiredTherapists,
                allowPause: !svc.isConsultation,
                isActive: activateImmediately,
                patchTestRequiredHours: svc.patchTestRequiredHours,
                isConsultation: Boolean(svc.isConsultation),
                consultationTier: svc.consultationTier ?? 'STANDARD',
                consultationChannels: svc.consultationChannels ?? [],
              },
              select: { id: true, code: true, serviceType: true },
            });
            serviceByCode.set(svc.code, createdSvc);
            newlyCreatedServices.push(createdSvc);
            counts.servicesCreated += 1;

            if (svc.variants && svc.variants.length > 0) {
              for (const variant of svc.variants) {
                await tx.spaServiceVariant.create({
                  data: {
                    organizationId: ctx.organizationId,
                    propertyId: ctx.propertyId,
                    spaLocationId: location.id,
                    spaServiceId: createdSvc.id,
                    name: variant.name,
                    code: variant.code,
                    durationMinutes: variant.durationMinutes,
                    bufferMinutes: variant.bufferMinutes,
                    price: variant.price,
                    isDefault: variant.isDefault,
                    isActive: true,
                    sortOrder: variant.sortOrder,
                  },
                });
                counts.variantsCreated += 1;
              }
            }
          }
        }

        // 2. Add-ons + Links (only linked to services newly created in this import)
        const existingAddons = await tx.spaServiceAddon.findMany({
          where: { spaLocationId: location.id },
          select: { id: true, code: true },
        });
        const addonIdByCode = new Map(existingAddons.map((a) => [a.code, a.id]));
        const allLocationServices = newlyCreatedServices;

        for (const pack of selectedPacks) {
          for (const addon of pack.addons) {
            let addonId = addonIdByCode.get(addon.code);
            if (!addonId) {
              const createdAddon = await tx.spaServiceAddon.create({
                data: {
                  organizationId: ctx.organizationId,
                  propertyId: ctx.propertyId,
                  spaLocationId: location.id,
                  name: addon.name,
                  code: addon.code,
                  description: addon.description,
                  price: addon.price,
                  durationMinutes: addon.durationMinutes,
                  bufferMinutes: addon.bufferMinutes,
                  isActive: true,
                  sortOrder: addon.sortOrder,
                },
                select: { id: true },
              });
              addonId = createdAddon.id;
              addonIdByCode.set(addon.code, addonId);
              counts.addonsCreated += 1;
            }

            const matchingServices = allLocationServices.filter((s) =>
              addon.linkServiceTypes.includes(s.serviceType as typeof addon.linkServiceTypes[number]),
            );
            if (matchingServices.length > 0) {
              const existingLinks = await tx.spaServiceAddonLink.findMany({
                where: {
                  addonId,
                  variantId: null,
                  spaServiceId: { in: matchingServices.map((s) => s.id) },
                },
                select: { spaServiceId: true },
              });
              const linkedIds = new Set(existingLinks.map((l) => l.spaServiceId));
              for (const svc of matchingServices) {
                if (linkedIds.has(svc.id)) continue;
                await tx.spaServiceAddonLink.create({
                  data: {
                    spaServiceId: svc.id,
                    addonId,
                    variantId: null,
                    isDefault: false,
                    sortOrder: 0,
                  },
                });
              }
            }
          }
        }

        // 3. Retail Products (requires linked POS outlet)
        const retailItems = selectedPacks.flatMap((pack) => pack.retailProducts);
        if (retailItems.length > 0) {
          if (!location.posOutletId) {
            counts.retailNeedsOutlet = true;
          } else {
            let retailCategory = await tx.productCategory.findFirst({
              where: { outletId: location.posOutletId, name: 'Spa Retail' },
              select: { id: true },
            });
            if (!retailCategory) {
              retailCategory = await tx.productCategory.create({
                data: {
                  outletId: location.posOutletId,
                  name: 'Spa Retail',
                  sortOrder: 50,
                  productionStation: 'NONE',
                  fnbClass: 'OTHER',
                  isActive: true,
                },
                select: { id: true },
              });
            }

            for (const item of retailItems) {
              const itemCode = buildRetailItemCode(location.id, item.sku);
              let posProduct = await tx.posProduct.findUnique({
                where: { itemCode },
                select: { id: true },
              });
              if (!posProduct) {
                posProduct = await tx.posProduct.create({
                  data: {
                    propertyId: ctx.propertyId,
                    categoryId: retailCategory.id,
                    name: item.name,
                    itemCode,
                    description: item.description,
                    price: item.price,
                    staffPricePercent: 100,
                    taxRate: 7.5,
                    taxTreatment: 'STANDARD',
                    isActive: activateImmediately,
                    inventoryMode: 'NON_STOCK',
                  },
                  select: { id: true },
                });
              }

              const existingRetail = await tx.spaRetailProduct.findUnique({
                where: { posProductId: posProduct.id },
                select: { id: true },
              });
              if (existingRetail) {
                counts.retailSkipped += 1;
              } else {
                await tx.spaRetailProduct.create({
                  data: {
                    organizationId: ctx.organizationId,
                    propertyId: ctx.propertyId,
                    spaLocationId: location.id,
                    posProductId: posProduct.id,
                    brand: item.brand,
                    variantLabel: item.variantLabel,
                    barcode: itemCode,
                    retailPrice: item.price,
                    isSellableOnline: activateImmediately,
                    isActive: activateImmediately,
                  },
                });
                counts.retailCreated += 1;
              }
            }
          }
        }

        return counts;
      },
      { maxWait: 10000, timeout: 60000 },
    );

    return NextResponse.json({
      ok: true,
      spaLocationId: location.id,
      activateImmediately,
      imported: summary,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to import starter catalog');
  }
}
