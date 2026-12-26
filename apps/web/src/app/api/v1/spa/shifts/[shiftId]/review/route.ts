import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  canReviewSpaShift,
  reviewSpaShift,
  SPA_VARIANCE_REASON_CODES,
  SpaShiftReviewError,
} from '@/lib/spa/shift-review-service';

const reviewSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('START_REVIEW'),
    propertyId: z.string().uuid().optional(),
  }),
  z.object({
    action: z.literal('APPROVE'),
    propertyId: z.string().uuid().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    action: z.literal('APPROVE_WITH_VARIANCE'),
    propertyId: z.string().uuid().optional(),
    reasonCode: z.enum(SPA_VARIANCE_REASON_CODES),
    notes: z.string().trim().min(3, 'Please add a short reviewer note explaining this variance.').max(500),
  }),
  z.object({
    action: z.literal('RETURN'),
    propertyId: z.string().uuid().optional(),
    notes: z.string().trim().min(3, 'Please enter a reason for returning this shift.').max(500),
  }),
  z.object({
    action: z.literal('RECONCILE'),
    propertyId: z.string().uuid().optional(),
    depositReference: z.string().trim().max(120).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  }),
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ shiftId: string }> },
) {
  try {
    const { shiftId } = await context.params;
    if (!z.string().uuid().safeParse(shiftId).success) {
      return NextResponse.json({ error: 'Invalid shift ID' }, { status: 400 });
    }

    const body = await request.json();
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid shift review action' },
        { status: 400 },
      );
    }

    const authRes = await authorizeSpaApi({
      propertyId: parsed.data.propertyId,
      capability: 'MODULE_SPA_CORE',
      permission: { resource: 'spa.reports', action: 'view' },
    });
    if ('error' in authRes) return authRes.error;
    if (!authRes.ctx.propertyId) {
      return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });
    }

    const session = await auth();
    const user = session?.user as
      | {
          role?: string | null;
          capabilities?: string[];
          isLodgeCoreAdmin?: boolean;
          isSuperAdmin?: boolean;
        }
      | undefined;

    if (
      !canReviewSpaShift({
        role: user?.role,
        capabilities: user?.capabilities,
        isLodgeCoreAdmin: user?.isLodgeCoreAdmin,
        isSuperAdmin: user?.isSuperAdmin,
      })
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Only Spa managers, supervisors, or finance reviewers can approve shifts.' },
        { status: 403 },
      );
    }

    const result = await reviewSpaShift({
      ...parsed.data,
      shiftId,
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
      actorId: authRes.userId,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof SpaShiftReviewError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return handleSpaApiError(err, 'Failed to process shift review');
  }
}
