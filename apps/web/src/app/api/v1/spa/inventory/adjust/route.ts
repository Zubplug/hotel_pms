import { NextRequest, NextResponse } from 'next/server';
import { AdjustmentReason } from '@hotel-pms/db';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { adjustSpaStock } from '@/lib/spa/inventory-service';

const adjustStockSchema = z.object({
  propertyId: z.string().uuid().optional(),
  spaLocationId: z.string().uuid().optional(),
  stockItemId: z.string().uuid(),
  stockBatchId: z.string().uuid().nullable().optional(),
  quantityDelta: z.coerce.number().refine((v) => v !== 0, 'Quantity change must be non-zero'),
  reason: z.nativeEnum(AdjustmentReason).default(AdjustmentReason.WASTE),
  notes: z.string().trim().max(300).nullable().optional(),
  operationId: z.string().trim().max(120).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = adjustStockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid stock adjustment payload' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      permission: { resource: 'spa.inventory', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const result = await adjustSpaStock({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId: parsed.data.spaLocationId,
      stockItemId: parsed.data.stockItemId,
      stockBatchId: parsed.data.stockBatchId,
      quantityDelta: parsed.data.quantityDelta,
      reason: parsed.data.reason,
      notes: parsed.data.notes,
      operationId: parsed.data.operationId,
      actorId: ctx.userId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleSpaApiError(err);
  }
}
