import { NextRequest, NextResponse } from 'next/server';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { canReviewSpaShift, listSpaShiftsForReview } from '@/lib/spa/shift-review-service';
import { auth } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const propertyId = request.nextUrl.searchParams.get('propertyId');
  const spaLocationId = request.nextUrl.searchParams.get('spaLocationId');
  const status = request.nextUrl.searchParams.get('status');
  const limitParam = Number(request.nextUrl.searchParams.get('limit') || '60');

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.reports', action: 'view' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });
  }

  try {
    const [session, data] = await Promise.all([
      auth(),
      listSpaShiftsForReview({
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        spaLocationId,
        status,
        limit: Number.isFinite(limitParam) ? limitParam : 60,
      }),
    ]);

    const user = session?.user as
      | {
          role?: string | null;
          capabilities?: string[];
          isLodgeCoreAdmin?: boolean;
          isSuperAdmin?: boolean;
        }
      | undefined;

    return NextResponse.json({
      ...data,
      canApprove: canReviewSpaShift({
        role: user?.role,
        capabilities: user?.capabilities,
        isLodgeCoreAdmin: user?.isLodgeCoreAdmin,
        isSuperAdmin: user?.isSuperAdmin,
      }),
    });
  } catch (err) {
    return handleSpaApiError(err, 'Failed to load Spa shifts for review');
  }
}
