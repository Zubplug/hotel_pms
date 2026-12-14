import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { transferSpaStock } from '@/lib/spa/inventory-service';

const TransferSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  stockItemId: z.string().uuid(),
  fromWarehouseId: z.string().uuid(),
  toWarehouseId: z.string().uuid(),
  quantity: z.coerce.number().positive(),
  notes: z.string().trim().max(300).optional().nullable(),
  operationId: z.string().trim().min(4).max(140).optional(),
});

export async function POST(req: NextRequest) {
  let body: z.infer<typeof TransferSchema>;
  try {
    body = TransferSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid stock transfer payload' }, { status: 400 });
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    capability: 'MODULE_SPA_MULTI_BRANCH',
    permission: { resource: 'spa.inventory', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const result = await transferSpaStock({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      stockItemId: body.stockItemId,
      fromWarehouseId: body.fromWarehouseId,
      toWarehouseId: body.toWarehouseId,
      quantity: body.quantity,
      notes: body.notes ?? null,
      actorId: authRes.userId,
      operationId: body.operationId || `spa-trf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to transfer Spa stock');
  }
}
