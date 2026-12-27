import { NextRequest, NextResponse } from 'next/server';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { getTherapistDashboardData } from '@/lib/spa/therapist-portal-service';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(req: NextRequest) {
  const propertyId = req.nextUrl.searchParams.get('propertyId');
  const authRes = await authorizeTherapistApi({
    propertyId,
    permission: { resource: 'spa.therapist.dashboard', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const data = await getTherapistDashboardData(authRes.ctx);
    return NextResponse.json({
      ...data,
      practitioner: authRes.ctx.therapist,
      canAccessConsultations: authRes.ctx.canAccessConsultations,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load practitioner dashboard');
  }
}
