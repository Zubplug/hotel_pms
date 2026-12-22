import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';

const createCategorySchema = z.object({
  kind: z.literal('CATEGORY'),
  spaLocationId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).default(0),
});

const deliveryModeEnum = z.enum(['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE']);
const deliverySurchargeSchema = z
  .record(deliveryModeEnum, z.coerce.number().min(0))
  .nullable()
  .optional();

const createServiceSchema = z.object({
  kind: z.literal('SERVICE').optional().default('SERVICE'),
  spaLocationId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(40),
  description: z.string().trim().max(500).nullable().optional(),
  treatmentType: z.enum(['MASSAGE', 'FACIAL', 'BODY_TREATMENT', 'SCRUB', 'AROMATHERAPY', 'HYDROTHERAPY', 'OTHER']).default('MASSAGE'),
  durationMinutes: z.number().int().min(5).max(480).default(60),
  bufferMinutes: z.number().int().min(0).max(120).default(15),
  price: z.number().min(0),
  taxRate: z.number().min(0).max(100).default(0),
  taxTreatment: z.enum(['STANDARD', 'ZERO_RATED', 'EXEMPT']).default('STANDARD'),
  requiresRoomType: z.string().trim().max(40).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  supportedDeliveryModes: z.array(deliveryModeEnum).min(1).default(['IN_SPA']),
  deliverySurcharges: deliverySurchargeSchema,
  requiredTherapists: z.coerce.number().int().min(1).max(6).default(1),
  allowPause: z.boolean().default(true),
  isConsultation: z.boolean().optional().default(false),
  consultationTier: z.enum(['STANDARD', 'PROFESSIONAL']).optional().default('STANDARD'),
  consultationChannels: z.array(z.enum(['CHAT', 'VOICE', 'VIDEO'])).optional(),
  consultationDurationOptions: z.array(z.number().int().min(5).max(480)).optional(),
});

const updateServiceSchema = z.object({
  id: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  treatmentType: z.enum(['MASSAGE', 'FACIAL', 'BODY_TREATMENT', 'SCRUB', 'AROMATHERAPY', 'HYDROTHERAPY', 'OTHER']).optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  bufferMinutes: z.number().int().min(0).max(120).optional(),
  price: z.number().min(0).optional(),
  taxRate: z.number().min(0).max(100).optional(),
  taxTreatment: z.enum(['STANDARD', 'ZERO_RATED', 'EXEMPT']).optional(),
  requiresRoomType: z.string().trim().max(40).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  supportedDeliveryModes: z.array(deliveryModeEnum).min(1).optional(),
  deliverySurcharges: deliverySurchargeSchema,
  requiredTherapists: z.coerce.number().int().min(1).max(6).optional(),
  allowPause: z.boolean().optional(),
  isActive: z.boolean().optional(),
  isConsultation: z.boolean().optional(),
  consultationTier: z.enum(['STANDARD', 'PROFESSIONAL']).optional(),
  consultationChannels: z.array(z.enum(['CHAT', 'VOICE', 'VIDEO'])).optional(),
  consultationDurationOptions: z.array(z.number().int().min(5).max(480)).optional(),
});

export async function GET(request: NextRequest) {
  const locationId = request.nextUrl.searchParams.get('spaLocationId');
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const authResult = await authorizeSpaApi({ propertyId });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;

  const whereScope = {
    organizationId: ctx.organizationId,
    ...(ctx.propertyId ? { propertyId: ctx.propertyId } : {}),
    ...(locationId ? { spaLocationId: locationId } : {}),
  };

  const [categories, services] = await Promise.all([
    prisma.spaServiceCategory.findMany({
      where: whereScope,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    }),
    prisma.spaService.findMany({
      where: whereScope,
      include: {
        category: { select: { id: true, name: true } },
        posProduct: { select: { id: true, itemCode: true, isActive: true } },
        productRecommendations: {
          where: { isActive: true },
          include: { posProduct: { select: { id: true, name: true, price: true, itemCode: true } } },
          orderBy: { priority: 'asc' },
        },
      },
      orderBy: [{ name: 'asc' }],
    }),
  ]);

  return NextResponse.json({ categories, services });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (body?.kind === 'CATEGORY') {
      const parsed = createCategorySchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid category payload' }, { status: 400 });
      }
      const location = await prisma.spaLocation.findUnique({ where: { id: parsed.data.spaLocationId } });
      if (!location) return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });

      const authResult = await authorizeSpaApi({
        propertyId: location.propertyId,
        permission: { resource: 'spa.services', action: 'manage' },
      });
      if ('error' in authResult) return authResult.error;
      if (location.organizationId !== authResult.ctx.organizationId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const category = await prisma.spaServiceCategory.create({
        data: {
          organizationId: location.organizationId,
          propertyId: location.propertyId,
          spaLocationId: location.id,
          name: parsed.data.name,
          sortOrder: parsed.data.sortOrder,
        },
      });
      return NextResponse.json({ category }, { status: 201 });
    }

    const parsed = createServiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid service payload' }, { status: 400 });
    }

    const location = await prisma.spaLocation.findUnique({ where: { id: parsed.data.spaLocationId } });
    if (!location) return NextResponse.json({ error: 'Spa location not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: location.propertyId,
      permission: { resource: 'spa.services', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (location.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const normalizedCode = parsed.data.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '-');

    const service = await prisma.$transaction(async (tx) => {
      let posProductId: string | null = null;
      if (location.posOutletId) {
        const categoryRecord = parsed.data.categoryId
          ? await tx.spaServiceCategory.findUnique({ where: { id: parsed.data.categoryId }, select: { name: true } })
          : null;
        const posCategoryName = categoryRecord?.name || 'Spa Treatments';
        let posCategory = await tx.productCategory.findFirst({
          where: { outletId: location.posOutletId, name: posCategoryName },
          select: { id: true },
        });
        if (!posCategory) {
          posCategory = await tx.productCategory.create({
            data: {
              outletId: location.posOutletId,
              name: posCategoryName,
              productionStation: 'DIRECT',
              fnbClass: 'OTHER',
            },
            select: { id: true },
          });
        }
        const cleanImageUrl = parsed.data.imageUrl?.trim() || null;
        const posProduct = await tx.posProduct.create({
          data: {
            propertyId: location.propertyId,
            categoryId: posCategory.id,
            name: parsed.data.name,
            itemCode: `SPA-${location.propertyId.slice(0, 6).toUpperCase()}-${normalizedCode}-${Math.floor(100 + Math.random() * 900)}`,
            description: parsed.data.description ?? null,
            image: cleanImageUrl,
            price: parsed.data.price,
            taxRate: parsed.data.taxRate,
            taxTreatment: parsed.data.taxTreatment,
            inventoryMode: 'NON_STOCK',
            productionStation: 'DIRECT',
          },
          select: { id: true },
        });
        posProductId = posProduct.id;
      }

      return tx.spaService.create({
        data: {
          organizationId: location.organizationId,
          propertyId: location.propertyId,
          spaLocationId: location.id,
          categoryId: parsed.data.categoryId ?? null,
          posProductId,
          name: parsed.data.name,
          code: normalizedCode,
          description: parsed.data.description ?? null,
          treatmentType: parsed.data.treatmentType,
          durationMinutes: parsed.data.durationMinutes,
          bufferMinutes: parsed.data.bufferMinutes,
          price: parsed.data.price,
          taxRate: parsed.data.taxRate,
          taxTreatment: parsed.data.taxTreatment,
          requiresRoomType: parsed.data.requiresRoomType ?? null,
          imageUrl: parsed.data.imageUrl?.trim() || null,
          supportedDeliveryModes: parsed.data.supportedDeliveryModes,
          deliverySurcharges:
            parsed.data.deliverySurcharges === null
              ? Prisma.JsonNull
              : (parsed.data.deliverySurcharges as Prisma.InputJsonValue | undefined),
          requiredTherapists: parsed.data.requiredTherapists,
          allowPause: parsed.data.allowPause,
          isConsultation: parsed.data.isConsultation ?? false,
          consultationTier: parsed.data.consultationTier ?? 'STANDARD',
          consultationChannels: parsed.data.consultationChannels ?? [],
          consultationDurationOptions: parsed.data.consultationDurationOptions ?? [],
        },
        include: {
          category: { select: { id: true, name: true } },
          posProduct: { select: { id: true, itemCode: true, isActive: true } },
        },
      });
    });

    return NextResponse.json({ service }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to create Spa service');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = updateServiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid service update' }, { status: 400 });
    }

    const existing = await prisma.spaService.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return NextResponse.json({ error: 'Spa service not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.services', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const service = await prisma.$transaction(async (tx) => {
      const cleanImageUrl = parsed.data.imageUrl !== undefined ? (parsed.data.imageUrl?.trim() || null) : undefined;
      if (existing.posProductId) {
        await tx.posProduct.update({
          where: { id: existing.posProductId },
          data: {
            ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
            ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
            ...(cleanImageUrl !== undefined ? { image: cleanImageUrl } : {}),
            ...(parsed.data.price !== undefined ? { price: parsed.data.price } : {}),
            ...(parsed.data.taxRate !== undefined ? { taxRate: parsed.data.taxRate } : {}),
            ...(parsed.data.taxTreatment !== undefined ? { taxTreatment: parsed.data.taxTreatment } : {}),
            ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          },
        });
      }

      return tx.spaService.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.categoryId !== undefined ? { categoryId: parsed.data.categoryId } : {}),
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
          ...(parsed.data.treatmentType !== undefined ? { treatmentType: parsed.data.treatmentType } : {}),
          ...(parsed.data.durationMinutes !== undefined ? { durationMinutes: parsed.data.durationMinutes } : {}),
          ...(parsed.data.bufferMinutes !== undefined ? { bufferMinutes: parsed.data.bufferMinutes } : {}),
          ...(parsed.data.price !== undefined ? { price: parsed.data.price } : {}),
          ...(parsed.data.taxRate !== undefined ? { taxRate: parsed.data.taxRate } : {}),
          ...(parsed.data.taxTreatment !== undefined ? { taxTreatment: parsed.data.taxTreatment } : {}),
          ...(parsed.data.requiresRoomType !== undefined ? { requiresRoomType: parsed.data.requiresRoomType } : {}),
          ...(cleanImageUrl !== undefined ? { imageUrl: cleanImageUrl } : {}),
          ...(parsed.data.supportedDeliveryModes !== undefined ? { supportedDeliveryModes: parsed.data.supportedDeliveryModes } : {}),
          ...(parsed.data.deliverySurcharges !== undefined
            ? {
                deliverySurcharges:
                  parsed.data.deliverySurcharges === null
                    ? Prisma.JsonNull
                    : (parsed.data.deliverySurcharges as Prisma.InputJsonValue),
              }
            : {}),
          ...(parsed.data.requiredTherapists !== undefined ? { requiredTherapists: parsed.data.requiredTherapists } : {}),
          ...(parsed.data.allowPause !== undefined ? { allowPause: parsed.data.allowPause } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          ...(parsed.data.isConsultation !== undefined ? { isConsultation: parsed.data.isConsultation } : {}),
          ...(parsed.data.consultationTier !== undefined ? { consultationTier: parsed.data.consultationTier } : {}),
          ...(parsed.data.consultationChannels !== undefined ? { consultationChannels: parsed.data.consultationChannels } : {}),
          ...(parsed.data.consultationDurationOptions !== undefined ? { consultationDurationOptions: parsed.data.consultationDurationOptions } : {}),
        },
        include: {
          category: { select: { id: true, name: true } },
          posProduct: { select: { id: true, itemCode: true, isActive: true } },
        },
      });
    });

    return NextResponse.json({ service });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa service');
  }
}
