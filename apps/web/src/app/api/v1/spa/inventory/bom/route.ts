import { NextRequest, NextResponse } from 'next/server';
import { UnitOfMeasure } from '@hotel-pms/db';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { saveSpaServiceBom } from '@/lib/spa/inventory-service';

const saveBomSchema = z.object({
  propertyId: z.string().uuid().optional(),
  spaServiceId: z.string().uuid(),
  consumables: z
    .array(
      z.object({
        stockItemId: z.string().uuid(),
        quantity: z.coerce.number().positive(),
        unitOfMeasure: z.nativeEnum(UnitOfMeasure).default(UnitOfMeasure.UNIT),
        consumptionType: z.enum(['CONSUMABLE', 'DISPOSABLE', 'LAUNDRY_ALLOCATION']).default('CONSUMABLE'),
        autoDeductOnComplete: z.boolean().default(true),
      }),
    )
    .default([]),
  scopedConsumables: z
    .array(
      z.object({
        variantId: z.string().uuid().nullable().optional(),
        addonId: z.string().uuid().nullable().optional(),
        stockItemId: z.string().uuid(),
        quantity: z.coerce.number().positive(),
        unitOfMeasure: z.nativeEnum(UnitOfMeasure).default(UnitOfMeasure.UNIT),
        consumptionType: z.enum(['CONSUMABLE', 'DISPOSABLE', 'LAUNDRY_ALLOCATION']).default('CONSUMABLE'),
        autoDeductOnComplete: z.boolean().default(true),
      }),
    )
    .default([]),
  recommendations: z
    .array(
      z.object({
        posProductId: z.string().uuid(),
        reasonNote: z.string().trim().max(240).nullable().optional(),
        priority: z.coerce.number().int().min(0).optional(),
      }),
    )
    .default([]),
});

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = saveBomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid service BOM payload' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      capability: 'MODULE_SPA_CONSUMABLES',
      permission: { resource: 'spa.inventory', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const service = await saveSpaServiceBom({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaServiceId: parsed.data.spaServiceId,
      consumables: parsed.data.consumables,
      scopedConsumables: parsed.data.scopedConsumables,
      recommendations: parsed.data.recommendations,
    });
    return NextResponse.json({ service });
  } catch (err) {
    return handleSpaApiError(err);
  }
}
