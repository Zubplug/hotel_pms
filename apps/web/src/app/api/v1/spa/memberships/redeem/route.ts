import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { redeemSpaCredit } from '@/lib/spa/membership-service';

const redeemSchema = z.object({
  propertyId: z.string().uuid().optional(),
  sourceType: z.enum(['PACKAGE', 'MEMBERSHIP']),
  sourceId: z.string().uuid(),
  creditsCount: z.coerce.number().int().min(1).default(1),
  appointmentId: z.string().uuid().nullable().optional(),
  appointmentItemId: z.string().uuid().nullable().optional(),
  sessionId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  operationId: z.string().trim().max(140).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = redeemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid redemption payload' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      capability: 'MODULE_SPA_PACKAGES',
      permission: { resource: 'spa.pos', action: 'operate' },
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const operationId =
      parsed.data.operationId || `spa-redeem-${parsed.data.sourceId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const result = await redeemSpaCredit({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      sourceType: parsed.data.sourceType,
      sourceId: parsed.data.sourceId,
      creditsCount: parsed.data.creditsCount,
      appointmentId: parsed.data.appointmentId,
      appointmentItemId: parsed.data.appointmentItemId,
      sessionId: parsed.data.sessionId,
      notes: parsed.data.notes,
      actorId: ctx.userId,
      operationId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleSpaApiError(err);
  }
}
