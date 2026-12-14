import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  adjustSpaGuestPoints,
  getSpaLoyaltyOverview,
  updateSpaLoyaltyProgram,
} from '@/lib/spa/loyalty-service';

const UpdateProgramSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  isEnabled: z.boolean(),
  programName: z.string().trim().min(2).max(120),
  earnCurrencyUnit: z.coerce.number().positive(),
  earnPointsPerUnit: z.coerce.number().positive(),
  earnOnServices: z.boolean().default(true),
  earnOnRetail: z.boolean().default(true),
  earnOnPackages: z.boolean().default(true),
  earnOnMemberships: z.boolean().default(true),
  welcomeBonusPoints: z.coerce.number().int().min(0).default(0),
  nairaPerPoint: z.coerce.number().positive(),
  minRedeemPoints: z.coerce.number().int().min(0).default(50),
  maxRedeemPercentOfBill: z.coerce.number().int().min(1).max(100).default(100),
  allowPartialRedemption: z.boolean().default(true),
});

const AdjustPointsSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  guestId: z.string().uuid(),
  pointsDelta: z.coerce.number().int().refine((n) => n !== 0, 'Adjustment cannot be 0'),
  reason: z.string().trim().min(2).max(240),
});

export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('propertyId');
  const guestId = req.nextUrl.searchParams.get('guestId');
  const authRes = await authorizeSpaApi({
    propertyId,
    permission: { resource: 'spa.pos', action: 'operate' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const overview = await getSpaLoyaltyOverview({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      guestId,
    });
    return NextResponse.json(overview);
  } catch (err) {
    return handleSpaApiError(err, 'Unable to load loyalty overview');
  }
}

export async function PUT(req: NextRequest) {
  let body: z.infer<typeof UpdateProgramSchema>;
  try {
    body = UpdateProgramSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid loyalty rule settings' }, { status: 400 });
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const program = await updateSpaLoyaltyProgram({
      ...body,
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
    });
    return NextResponse.json({ program });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to update loyalty program settings');
  }
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof AdjustPointsSchema>;
  try {
    body = AdjustPointsSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid adjustment payload' }, { status: 400 });
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    permission: { resource: 'spa.settings', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const result = await adjustSpaGuestPoints({
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      guestId: body.guestId,
      pointsDelta: body.pointsDelta,
      reason: body.reason,
      actorId: authRes.userId,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to adjust guest loyalty points');
  }
}
