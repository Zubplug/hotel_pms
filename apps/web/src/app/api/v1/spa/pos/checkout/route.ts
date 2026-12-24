import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { checkoutSpaOrder } from '@/lib/spa/pos-service';

const checkoutSchema = z.object({
  id: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  spaLocationId: z.string().uuid().optional(),
  appointmentId: z.string().uuid().nullable().optional(),
  sessionId: z.string().uuid().nullable().optional(),
  customerName: z.string().trim().min(1).max(160),
  customerPhone: z.string().trim().max(40).nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  roomId: z.string().uuid().nullable().optional(),
  folioId: z.string().uuid().nullable().optional(),
  roomNumber: z.string().trim().max(32).nullable().optional(),
  discountAmount: z.coerce.number().min(0).default(0),
  tipAmount: z.coerce.number().min(0).default(0),
  allowPartial: z.boolean().optional().default(false),
  voucherCode: z.string().trim().max(40).nullable().optional(),
  guestId: z.string().uuid().nullable().optional(),
  redeemPoints: z.coerce.number().int().min(0).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  operationId: z.string().trim().min(4).max(140).optional(),
  items: z
    .array(
      z.object({
        kind: z.enum(['SERVICE', 'RETAIL']),
        spaServiceId: z.string().uuid().nullable().optional(),
        variantId: z.string().uuid().nullable().optional(),
        addonIds: z.array(z.string().uuid()).optional(),
        posProductId: z.string().uuid().nullable().optional(),
        specialistId: z.string().uuid().nullable().optional(),
        specialistName: z.string().trim().max(120).nullable().optional(),
        notes: z.string().trim().max(240).nullable().optional(),
        name: z.string().trim().min(1).max(160),
        quantity: z.coerce.number().positive(),
        unitPrice: z.coerce.number().min(0),
        taxRate: z.coerce.number().min(0).max(100).optional(),
        taxTreatment: z.string().optional(),
      }),
    )
    .min(1),
  payments: z
    .array(
      z.object({
        method: z.enum(['CASH', 'POS', 'CARD', 'BANK_TRANSFER', 'MOBILE_PAYMENT', 'ROOM_CHARGE']),
        amount: z.coerce.number().positive(),
        reference: z.string().trim().max(120).nullable().optional(),
      }),
    )
    .default([]),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid Spa checkout payload' }, { status: 400 });
    }
    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      permission: { resource: 'spa.pos', action: 'operate' },
      requireExplicitPosPermission: 'operate',
    });
    if ('error' in authResult) return authResult.error;
    const { ctx } = authResult;
    if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

    const operationId = parsed.data.operationId || `spa-checkout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const result = await checkoutSpaOrder({
      ...parsed.data,
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      actorId: ctx.userId,
      operationId,
      requireOpenShift: true,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleSpaApiError(err);
  }
}
