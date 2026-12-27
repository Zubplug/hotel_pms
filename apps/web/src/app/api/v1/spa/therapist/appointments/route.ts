import { NextRequest, NextResponse } from 'next/server';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import {
  getTherapistAppointments,
  type TherapistAppointmentFilter,
} from '@/lib/spa/therapist-portal-service';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const VALID_FILTERS = new Set<TherapistAppointmentFilter>([
  'all',
  'today',
  'upcoming',
  'waiting',
  'checked_in',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
]);

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const propertyId = searchParams.get('propertyId');
  const rawFilter = (searchParams.get('filter') || 'all').toLowerCase() as TherapistAppointmentFilter;
  const filter: TherapistAppointmentFilter = VALID_FILTERS.has(rawFilter) ? rawFilter : 'all';
  const search = searchParams.get('search');
  const date = searchParams.get('date');

  const authRes = await authorizeTherapistApi({
    propertyId,
    permission: { resource: 'spa.therapist.appointments', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const data = await getTherapistAppointments(authRes.ctx, { filter, search, date });
    return NextResponse.json(data);
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load practitioner appointments');
  }
}
