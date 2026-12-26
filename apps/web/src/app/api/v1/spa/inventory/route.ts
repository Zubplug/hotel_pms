import { NextRequest, NextResponse } from 'next/server';
import { StockItemType, UnitOfMeasure } from '@hotel-pms/db';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  archiveSpaInventoryItem,
  getSpaInventoryOverview,
  upsertSpaInventoryItem,
} from '@/lib/spa/inventory-service';

const upsertItemSchema = z.object({
  propertyId: z.string().uuid().optional(),
  spaLocationId: z.string().uuid().optional(),
  stockItemId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().max(80).nullable().optional(),
  barcode: z.string().trim().max(80).nullable().optional(),
  baseUnit: z.nativeEnum(UnitOfMeasure).default(UnitOfMeasure.UNIT),
  stockType: z.nativeEnum(StockItemType).default(StockItemType.SELLABLE),
  costPrice: z.coerce.number().min(0).default(0),
  reorderLevel: z.coerce.number().min(0).nullable().optional(),
  trackBatches: z.boolean().optional(),
  sellInPos: z.boolean().optional(),
  isSellableOnline: z.boolean().optional(),
  retailPrice: z.coerce.number().min(0).nullable().optional(),
  brand: z.string().trim().max(120).nullable().optional(),
  variantLabel: z.string().trim().max(120).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  initialQuantity: z.coerce.number().min(0).optional(),
  initialBatchNumber: z.string().trim().max(80).nullable().optional(),
  initialExpiryDate: z.string().nullable().optional(),
});

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const spaLocationId = request.nextUrl.searchParams.get('spaLocationId');
  const authResult = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.inventory', action: 'manage' },
  });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;
  if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const overview = await getSpaInventoryOverview({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId,
    });
    return NextResponse.json(overview);
  } catch (err) {
    return handleSpaApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = upsertItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid inventory item payload' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      permission: { resource: 'spa.inventory', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const result = await upsertSpaInventoryItem({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId: parsed.data.spaLocationId,
      stockItemId: parsed.data.stockItemId,
      name: parsed.data.name,
      sku: parsed.data.sku,
      barcode: parsed.data.barcode,
      baseUnit: parsed.data.baseUnit,
      stockType: parsed.data.stockType,
      costPrice: parsed.data.costPrice,
      reorderLevel: parsed.data.reorderLevel,
      trackBatches: parsed.data.trackBatches,
      sellInPos: parsed.data.sellInPos,
      isSellableOnline: parsed.data.isSellableOnline,
      retailPrice: parsed.data.retailPrice,
      brand: parsed.data.brand,
      variantLabel: parsed.data.variantLabel,
      imageUrl: parsed.data.imageUrl,
      initialQuantity: parsed.data.initialQuantity,
      initialBatchNumber: parsed.data.initialBatchNumber,
      initialExpiryDate: parsed.data.initialExpiryDate,
      actorId: ctx.userId,
    });

    return NextResponse.json(result, { status: parsed.data.stockItemId ? 200 : 201 });
  } catch (err) {
    return handleSpaApiError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const stockItemId = request.nextUrl.searchParams.get('stockItemId') || '';
    const spaLocationId = request.nextUrl.searchParams.get('spaLocationId');
    const propertyId = request.nextUrl.searchParams.get('propertyId');
    if (!z.string().uuid().safeParse(stockItemId).success) {
      return NextResponse.json({ error: 'Valid stockItemId is required' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId,
      permission: { resource: 'spa.inventory', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (!authResult.ctx.propertyId) {
      return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });
    }

    const result = await archiveSpaInventoryItem({
      organizationId: authResult.ctx.organizationId,
      propertyId: authResult.ctx.propertyId,
      spaLocationId,
      stockItemId,
      actorId: authResult.userId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleSpaApiError(err, 'Failed to archive inventory item');
  }
}
