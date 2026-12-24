import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getSpaShiftOverview, manageSpaShift } from '@/lib/spa/pos-service';

const shiftActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('OPEN_SHIFT'),
    propertyId: z.string().uuid().optional(),
    spaLocationId: z.string().uuid().optional().nullable(),
    openingCash: z.coerce.number().min(0).default(0),
    notes: z.string().trim().max(300).nullable().optional(),
  }),
  z.object({
    action: z.literal('CASH_MOVEMENT'),
    propertyId: z.string().uuid().optional(),
    sessionId: z.string().uuid(),
    direction: z.enum(['CASH_IN', 'CASH_OUT']),
    amount: z.coerce.number().positive(),
    reason: z.string().trim().min(3).max(240),
  }),
  z.object({
    action: z.literal('CLOSE_SHIFT'),
    propertyId: z.string().uuid().optional(),
    sessionId: z.string().uuid(),
    actualCash: z.coerce.number().min(0),
    declarationNotes: z.string().trim().max(500).nullable().optional(),
  }),
]);

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const spaLocationId = request.nextUrl.searchParams.get('spaLocationId');
  const authResult = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.pos', action: 'operate' },
    requireExplicitPosPermission: 'operate',
  });
  if ('error' in authResult) return authResult.error;
  const { ctx } = authResult;
  if (!ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const overview = await getSpaShiftOverview({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId,
    });
    return NextResponse.json(overview);
  } catch (err) {
    return handleSpaApiError(err, 'Failed to load shift overview');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = shiftActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid shift request' },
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

    const result = await manageSpaShift({
      ...parsed.data,
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      actorId: ctx.userId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleSpaApiError(err, 'Failed to update shift');
  }
}
