import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { errorResponse, successResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { assertPropertyAccess } from '@/lib/property-access';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate, validateReservationBusinessDates } from '@/lib/date-utils';
import { addReservationPartyMember } from '@/lib/services/reservation-party-service';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const actor = session.user as any;
    const ctx = await requireOrganizationContext(actor.id);
    const { id } = await params;
    const party = await prisma.reservationParty.findUnique({ where: { id }, select: { propertyId: true } });
    if (!party) return errorResponse('NOT_FOUND', 'Reservation party not found', 404);
    if (!ctx.propertyIds.includes(party.propertyId)) return errorResponse('FORBIDDEN', 'No access to this property', 403);
    await assertPropertyAccess(actor.id, party.propertyId);
    if (await isNightAuditTransactionLocked(party.propertyId)) return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Night Audit is posting. Add the guest after the close completes.', 409);

    const body = await req.json();
    const checkIn = new Date(body?.checkIn);
    const checkOut = new Date(body?.checkOut);
    if (!body?.guestId || !body?.roomTypeId || !body?.roomId || Number.isNaN(checkIn.getTime()) || Number.isNaN(checkOut.getTime()) || checkOut <= checkIn) {
      return errorResponse('BAD_REQUEST', 'A guest, room, room type, and valid dates are required', 400);
    }
    const property = await prisma.property.findUnique({ where: { id: party.propertyId }, select: { organizationId: true, businessDate: true, timezone: true } });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);
    const dateValidation = validateReservationBusinessDates({ checkIn, checkOut, businessDate: property.businessDate || getPropertyBusinessDate(property.timezone || 'Africa/Lagos') });
    if (!dateValidation.ok) return errorResponse('BAD_REQUEST', dateValidation.message, 400);
    const result = await prisma.$transaction((tx) => addReservationPartyMember(tx, id, {
      ...body,
      guestId: String(body.guestId), roomTypeId: String(body.roomTypeId), roomId: String(body.roomId),
      checkIn: dateValidation.checkIn, checkOut: dateValidation.checkOut,
      organizationId: property.organizationId, createdBy: actor.staffId || actor.id,
      userEmail: actor.email || 'system', userRole: actor.role || 'STAFF',
      ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1', userAgent: req.headers.get('user-agent') || 'Unknown',
      requestId: req.headers.get('x-request-id') || undefined,
    }));
    return successResponse(result, 201);
  } catch (error: any) {
    console.error('[Reservation Party Member POST]', error);
    return errorResponse('BAD_REQUEST', error?.message || 'Unable to add party member', 400);
  }
}
