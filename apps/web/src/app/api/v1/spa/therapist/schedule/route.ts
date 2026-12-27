import { NextRequest, NextResponse } from 'next/server';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { getTherapistScheduleData } from '@/lib/spa/therapist-portal-service';
import { handleSpaApiError } from '@/lib/spa/api-auth';

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const propertyId = searchParams.get('propertyId');
  const authRes = await authorizeTherapistApi({
    propertyId,
    permission: { resource: 'spa.therapist.appointments', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;

  const fromParam = searchParams.get('from');
  const toParam = searchParams.get('to');
  const now = new Date();
  const from = fromParam && !Number.isNaN(Date.parse(fromParam))
    ? new Date(fromParam)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = toParam && !Number.isNaN(Date.parse(toParam))
    ? new Date(toParam)
    : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

  try {
    const data = await getTherapistScheduleData(authRes.ctx, { from, to });
    return NextResponse.json({
      ...data,
      from: from.toISOString(),
      to: to.toISOString(),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load practitioner schedule');
  }
}
