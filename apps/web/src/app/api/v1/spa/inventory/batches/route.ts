import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { receiveSpaStockBatch } from '@/lib/spa/inventory-service';

const receiveBatchSchema = z.object({
  propertyId: z.string().uuid().optional(),
  spaLocationId: z.string().uuid().optional(),
  stockItemId: z.string().uuid(),
  batchNumber: z.string().trim().min(1).max(80),
  expiryDate: z.string().nullable().optional(),
  quantity: z.coerce.number().positive(),
  unitCost: z.coerce.number().min(0).default(0),
  supplierName: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  operationId: z.string().trim().max(120).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = receiveBatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid batch receipt payload' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      capability: 'MODULE_SPA_CONSUMABLES',
      permission: { resource: 'spa.inventory', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const result = await receiveSpaStockBatch({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId: parsed.data.spaLocationId,
      stockItemId: parsed.data.stockItemId,
      batchNumber: parsed.data.batchNumber,
      expiryDate: parsed.data.expiryDate,
      quantity: parsed.data.quantity,
      unitCost: parsed.data.unitCost,
      supplierName: parsed.data.supplierName,
      notes: parsed.data.notes,
      operationId: parsed.data.operationId,
      actorId: ctx.userId,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleSpaApiError(err);
  }
}
