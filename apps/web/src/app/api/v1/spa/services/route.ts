import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma, { Prisma } from '@hotel-pms/db';
import { canonicalizeCatalogUrl, signPublicCatalogUrl } from '@hotel-pms/storage';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  resolveSpaDepartment,
  spaDepartmentSchema,
  spaResourceKindSchema,
  spaServiceTypeSchema,
} from '@hotel-pms/types';

const createCategorySchema = z.object({
  kind: z.literal('CATEGORY'),
  spaLocationId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).default(0),
});

const deliveryModeEnum = z.enum(['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE']);

const resourceRequirementSchema = z.object({
  variantId: z.string().uuid().nullable().optional(),
  addonId: z.string().uuid().nullable().optional(),
  resourceKind: spaResourceKindSchema,
  resourceId: z.string().uuid().nullable().optional(),
  quantity: z.coerce.number().int().min(1).max(10).default(1),
  allowFallback: z.boolean().default(false),
});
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
  treatmentType: spaServiceTypeSchema.default('MASSAGE'),
  serviceType: spaServiceTypeSchema.optional(),
  department: spaDepartmentSchema.optional(),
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
  resourceRequirements: z.array(resourceRequirementSchema).optional(),
  patchTestRequiredHours: z.number().int().min(0).max(720).nullable().optional(),
});

const updateServiceSchema = z.object({
  id: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  treatmentType: spaServiceTypeSchema.optional(),
  serviceType: spaServiceTypeSchema.optional(),
  department: spaDepartmentSchema.optional(),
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
  resourceRequirements: z.array(resourceRequirementSchema).optional(),
  patchTestRequiredHours: z.number().int().min(0).max(720).nullable().optional(),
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
        variants: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
        addonLinks: {
          where: { addon: { isActive: true } },
          include: { addon: true },
          orderBy: [{ sortOrder: 'asc' }],
        },
        resourceRequirements: { orderBy: [{ resourceKind: 'asc' }] },
        steps: { where: { isActive: true }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] },
        formFields: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
        consentTemplates: { where: { isActive: true }, orderBy: [{ createdAt: 'asc' }] },
        productRecommendations: {
          where: { isActive: true },
          include: { posProduct: { select: { id: true, name: true, price: true, itemCode: true } } },
          orderBy: { priority: 'asc' },
        },
      },
      orderBy: [{ name: 'asc' }],
    }),
  ]);

  const signedServices = await Promise.all(
    services.map(async (s) => ({
      ...s,
      imageUrl: await signPublicCatalogUrl(s.imageUrl),
    })),
  );

  return NextResponse.json({ categories, services: signedServices });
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
    const effectiveServiceType = parsed.data.serviceType ?? parsed.data.treatmentType;
    const effectiveDepartment = resolveSpaDepartment({
      department: parsed.data.department,
      serviceType: effectiveServiceType,
    });

    if (parsed.data.categoryId) {
      const category = await prisma.spaServiceCategory.findFirst({
        where: { id: parsed.data.categoryId, spaLocationId: location.id },
        select: { id: true },
      });
      if (!category) {
        return NextResponse.json({ error: 'Category does not belong to the selected Spa location' }, { status: 400 });
      }
    }

    for (const req of parsed.data.resourceRequirements ?? []) {
      if (req.variantId) {
        return NextResponse.json({ error: 'Create variants first, then add variant resource requirements from service options' }, { status: 400 });
      }
      if (req.addonId) {
        return NextResponse.json({ error: 'Create add-ons first, then add add-on resource requirements from service options' }, { status: 400 });
      }
      if (req.resourceId) {
        const resource = await prisma.spaResource.findFirst({
          where: { id: req.resourceId, spaLocationId: location.id },
          select: { id: true },
        });
        if (!resource) {
          return NextResponse.json({ error: 'Required resource does not belong to the selected Spa location' }, { status: 400 });
        }
      }
    }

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
        const cleanImageUrl = canonicalizeCatalogUrl(parsed.data.imageUrl);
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

      const created = await tx.spaService.create({
        data: {
          organizationId: location.organizationId,
          propertyId: location.propertyId,
          spaLocationId: location.id,
          categoryId: parsed.data.categoryId ?? null,
          posProductId,
          name: parsed.data.name,
          code: normalizedCode,
          description: parsed.data.description ?? null,
          treatmentType: effectiveServiceType,
          serviceType: effectiveServiceType,
          department: effectiveDepartment,
          durationMinutes: parsed.data.durationMinutes,
          bufferMinutes: parsed.data.bufferMinutes,
          price: parsed.data.price,
          taxRate: parsed.data.taxRate,
          taxTreatment: parsed.data.taxTreatment,
          requiresRoomType: parsed.data.requiresRoomType ?? null,
          imageUrl: canonicalizeCatalogUrl(parsed.data.imageUrl),
          supportedDeliveryModes: parsed.data.supportedDeliveryModes,
          deliverySurcharges:
            parsed.data.deliverySurcharges === null
              ? Prisma.JsonNull
              : (parsed.data.deliverySurcharges as Prisma.InputJsonValue | undefined),
          requiredTherapists: parsed.data.requiredTherapists,
          allowPause: parsed.data.allowPause,
          patchTestRequiredHours: parsed.data.patchTestRequiredHours ?? null,
          isConsultation: parsed.data.isConsultation ?? false,
          consultationTier: parsed.data.consultationTier ?? 'STANDARD',
          consultationChannels: parsed.data.consultationChannels ?? [],
          consultationDurationOptions: parsed.data.consultationDurationOptions ?? [],
        },
      });

      if (parsed.data.resourceRequirements && parsed.data.resourceRequirements.length > 0) {
        await tx.spaServiceResourceRequirement.createMany({
          data: parsed.data.resourceRequirements.map((req) => ({
            organizationId: location.organizationId,
            propertyId: location.propertyId,
            spaLocationId: location.id,
            spaServiceId: created.id,
            variantId: null,
            addonId: null,
            resourceKind: req.resourceKind,
            resourceId: req.resourceId ?? null,
            quantity: req.quantity,
            allowFallback: req.allowFallback,
          })),
        });
      }

      return tx.spaService.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          category: { select: { id: true, name: true } },
          posProduct: { select: { id: true, itemCode: true, isActive: true } },
          resourceRequirements: { orderBy: [{ resourceKind: 'asc' }] },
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

    if (parsed.data.categoryId) {
      const category = await prisma.spaServiceCategory.findFirst({
        where: { id: parsed.data.categoryId, spaLocationId: existing.spaLocationId },
        select: { id: true },
      });
      if (!category) {
        return NextResponse.json({ error: 'Category does not belong to the selected Spa location' }, { status: 400 });
      }
    }

    const nextServiceType = parsed.data.serviceType ?? parsed.data.treatmentType;
    const nextDepartment =
      parsed.data.department ??
      (nextServiceType ? resolveSpaDepartment({ serviceType: nextServiceType }) : undefined);

    const service = await prisma.$transaction(async (tx) => {
      const cleanImageUrl = parsed.data.imageUrl !== undefined ? canonicalizeCatalogUrl(parsed.data.imageUrl) : undefined;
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

      if (parsed.data.resourceRequirements !== undefined) {
        for (const req of parsed.data.resourceRequirements) {
          if (req.variantId) {
            const variant = await tx.spaServiceVariant.findFirst({
              where: { id: req.variantId, spaServiceId: existing.id },
              select: { id: true },
            });
            if (!variant) throw new Error('Resource requirement variant does not belong to this service');
          }
          if (req.addonId) {
            const link = await tx.spaServiceAddonLink.findFirst({
              where: { spaServiceId: existing.id, addonId: req.addonId },
              select: { id: true },
            });
            if (!link) throw new Error('Resource requirement add-on is not linked to this service');
          }
          if (req.resourceId) {
            const resource = await tx.spaResource.findFirst({
              where: { id: req.resourceId, spaLocationId: existing.spaLocationId },
              select: { id: true },
            });
            if (!resource) throw new Error('Required resource does not belong to this Spa location');
          }
        }
        await tx.spaServiceResourceRequirement.deleteMany({ where: { spaServiceId: existing.id } });
        if (parsed.data.resourceRequirements.length > 0) {
          await tx.spaServiceResourceRequirement.createMany({
            data: parsed.data.resourceRequirements.map((req) => ({
              organizationId: existing.organizationId,
              propertyId: existing.propertyId,
              spaLocationId: existing.spaLocationId,
              spaServiceId: existing.id,
              variantId: req.variantId ?? null,
              addonId: req.addonId ?? null,
              resourceKind: req.resourceKind,
              resourceId: req.resourceId ?? null,
              quantity: req.quantity,
              allowFallback: req.allowFallback,
            })),
          });
        }
      }

      return tx.spaService.update({
        where: { id: existing.id },
        data: {
          ...(parsed.data.categoryId !== undefined ? { categoryId: parsed.data.categoryId } : {}),
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
          ...(nextServiceType !== undefined ? { treatmentType: nextServiceType, serviceType: nextServiceType } : {}),
          ...(nextDepartment !== undefined ? { department: nextDepartment } : {}),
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
          ...(parsed.data.patchTestRequiredHours !== undefined ? { patchTestRequiredHours: parsed.data.patchTestRequiredHours } : {}),
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
          ...(parsed.data.isConsultation !== undefined ? { isConsultation: parsed.data.isConsultation } : {}),
          ...(parsed.data.consultationTier !== undefined ? { consultationTier: parsed.data.consultationTier } : {}),
          ...(parsed.data.consultationChannels !== undefined ? { consultationChannels: parsed.data.consultationChannels } : {}),
          ...(parsed.data.consultationDurationOptions !== undefined ? { consultationDurationOptions: parsed.data.consultationDurationOptions } : {}),
        },
        include: {
          category: { select: { id: true, name: true } },
          posProduct: { select: { id: true, itemCode: true, isActive: true } },
          variants: true,
          addonLinks: { include: { addon: true } },
          resourceRequirements: { orderBy: [{ resourceKind: 'asc' }] },
          steps: { where: { isActive: true }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] },
          formFields: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
          consentTemplates: { where: { isActive: true }, orderBy: [{ createdAt: 'asc' }] },
        },
      });
    });

    return NextResponse.json({ service });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update Spa service');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const kind = body?.kind === 'CATEGORY' ? 'CATEGORY' : 'SERVICE';

    if (!id) {
      return NextResponse.json({ error: 'ID is required' }, { status: 400 });
    }

    if (kind === 'CATEGORY') {
      const existing = await prisma.spaServiceCategory.findUnique({
        where: { id },
        include: { _count: { select: { services: true } } },
      });
      if (!existing) return NextResponse.json({ error: 'Category not found' }, { status: 404 });

      const authResult = await authorizeSpaApi({
        propertyId: existing.propertyId,
        permission: { resource: 'spa.services', action: 'manage' },
      });
      if ('error' in authResult) return authResult.error;
      if (existing.organizationId !== authResult.ctx.organizationId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      if (existing._count.services > 0) {
        return NextResponse.json(
          { error: `Move or delete the ${existing._count.services} service(s) in this category first.` },
          { status: 409 },
        );
      }

      await prisma.spaServiceCategory.delete({ where: { id: existing.id } });
      return NextResponse.json({ deleted: true, id: existing.id });
    }

    const existing = await prisma.spaService.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            appointmentItems: true,
          },
        },
      },
    });
    if (!existing) return NextResponse.json({ error: 'Service not found' }, { status: 404 });

    const authResult = await authorizeSpaApi({
      propertyId: existing.propertyId,
      permission: { resource: 'spa.services', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (existing.organizationId !== authResult.ctx.organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (existing._count.appointmentItems > 0) {
      // Preserve historical appointment & accounting integrity by archiving instead of hard deleting.
      await prisma.$transaction(async (tx) => {
        await tx.spaService.update({
          where: { id: existing.id },
          data: { isActive: false },
        });
        if (existing.posProductId) {
          await tx.posProduct.update({
            where: { id: existing.posProductId },
            data: { isActive: false },
          });
        }
      });

      return NextResponse.json({
        deleted: false,
        deactivated: true,
        id: existing.id,
        message: `${existing.name} has ${existing._count.appointmentItems} past booking(s), so it was safely deactivated instead of permanently deleted.`,
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.spaService.delete({ where: { id: existing.id } });
      if (existing.posProductId) {
        await tx.posProduct.update({
          where: { id: existing.posProductId },
          data: { isActive: false },
        }).catch(() => null);
      }
    });

    return NextResponse.json({
      deleted: true,
      deactivated: false,
      id: existing.id,
      message: `${existing.name} deleted.`,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to delete Spa service');
  }
}
