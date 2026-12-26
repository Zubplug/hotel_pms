import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { backfillMissingSpaCodes } from '@/lib/spa/inventory-service';

const backfillSchema = z.object({
  propertyId: z.string().uuid().optional(),
  spaLocationId: z.string().uuid().optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json().catch(() => ({}));
    const parsed = backfillSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
    }

    const authResult = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      permission: { resource: 'spa.inventory', action: 'manage' },
    });
    if ('error' in authResult) return authResult.error;
    if (!authResult.ctx.propertyId) {
      return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });
    }

    const result = await backfillMissingSpaCodes({
      organizationId: authResult.ctx.organizationId,
      propertyId: authResult.ctx.propertyId,
      spaLocationId: parsed.data.spaLocationId,
      actorId: authResult.userId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleSpaApiError(err, 'Failed to generate missing SKUs and barcodes');
  }
}
