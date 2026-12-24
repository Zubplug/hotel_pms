import { NextRequest, NextResponse } from 'next/server';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getSpaPosWorkspace } from '@/lib/spa/pos-service';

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
    const workspace = await getSpaPosWorkspace({
      organizationId: ctx.organizationId,
      propertyId: ctx.propertyId,
      spaLocationId,
    });
    return NextResponse.json(workspace);
  } catch (err) {
    return handleSpaApiError(err);
  }
}
