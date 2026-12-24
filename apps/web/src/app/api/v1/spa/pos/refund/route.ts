import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { refundSpaOrder } from '@/lib/spa/pos-service';

const refundSchema = z.object({
  propertyId: z.string().uuid().optional(),
  orderId: z.string().uuid(),
  reason: z.string().trim().min(3).max(240),
  amount: z.coerce.number().positive().optional(),
  mode: z.enum(['REFUND', 'VOID']).optional().default('REFUND'),
  operationId: z.string().trim().max(140).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = refundSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid refund payload' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      permission: { resource: 'spa.pos', action: 'refund' },
      requireExplicitPosPermission: 'refund',
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const result = await refundSpaOrder({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      orderId: parsed.data.orderId,
      reason: parsed.data.reason,
      amount: parsed.data.amount,
      mode: parsed.data.mode,
      actorId: ctx.userId,
      operationId: parsed.data.operationId || `spa-ref-${parsed.data.orderId}-${Date.now()}`,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleSpaApiError(err);
  }
}
