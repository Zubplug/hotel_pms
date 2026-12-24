import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { settleSpaOrderBalance } from '@/lib/spa/pos-service';

const settleSchema = z.object({
  propertyId: z.string().uuid().optional(),
  orderId: z.string().uuid(),
  folioId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  guestId: z.string().uuid().nullable().optional(),
  operationId: z.string().trim().min(4).max(140).optional(),
  payments: z
    .array(
      z.object({
        method: z.enum(['CASH', 'POS', 'CARD', 'BANK_TRANSFER', 'MOBILE_PAYMENT', 'ROOM_CHARGE']),
        amount: z.coerce.number().positive(),
        reference: z.string().trim().max(120).nullable().optional(),
      }),
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = settleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid settlement payload' },
        { status: 400 },
      );
    }

    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      permission: { resource: 'spa.pos', action: 'operate' },
      requireExplicitPosPermission: 'operate',
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const result = await settleSpaOrderBalance({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      orderId: parsed.data.orderId,
      folioId: parsed.data.folioId ?? null,
      reservationId: parsed.data.reservationId ?? null,
      guestId: parsed.data.guestId ?? null,
      payments: parsed.data.payments,
      actorId: ctx.userId,
      operationId: parsed.data.operationId || `spa-settle-${parsed.data.orderId}-${Date.now()}`,
      requireOpenShift: true,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleSpaApiError(err, 'Failed to collect balance');
  }
}
