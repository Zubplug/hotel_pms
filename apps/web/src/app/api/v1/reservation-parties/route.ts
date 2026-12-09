import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import { errorResponse, successResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { assertPropertyAccess } from '@/lib/property-access';
import { SharedReservationService } from '@/lib/services/reservation-service';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate, validateReservationBusinessDates } from '@/lib/date-utils';
import prisma from '@hotel-pms/db';

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const actor = session.user as any;
    const ctx = await requireOrganizationContext(actor.id);
    const body = await req.json();
    const propertyId = String(body?.propertyId || '');
    const source = body?.source === 'RESERVATION' ? 'RESERVATION' : 'WALK_IN';
    const payerGuestId = body?.payerGuestId ? String(body.payerGuestId) : undefined;
    const members = Array.isArray(body?.members) ? body.members : [];
    if (!propertyId || !ctx.propertyIds.includes(propertyId)) return errorResponse('FORBIDDEN', 'No access to this property', 403);
    if (members.length < 2) return errorResponse('BAD_REQUEST', 'A party requires a lead payer and at least one additional reservation', 400);
    await assertPropertyAccess(actor.id, propertyId);
    if (await isNightAuditTransactionLocked(propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Night Audit is posting. Linked reservations can be created after the close is complete.', 409);
    }
    const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { organizationId: true } });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const normalizedMembers = members.map((member: any) => ({
      guestId: member.guestId ? String(member.guestId) : undefined,
      guestDetails: member.guestDetails ? {
        firstName: String(member.guestDetails.firstName || '').trim(),
        lastName: String(member.guestDetails.lastName || '').trim(),
        email: member.guestDetails.email ? String(member.guestDetails.email).trim() : undefined,
        phone: member.guestDetails.phone ? String(member.guestDetails.phone).trim() : undefined,
        gender: member.guestDetails.gender ? String(member.guestDetails.gender) : undefined,
      } : undefined,
      checkIn: new Date(member.checkIn),
      checkOut: new Date(member.checkOut),
      roomTypeId: String(member.roomTypeId || ''),
      roomId: String(member.roomId || ''),
      adults: Number(member.adults || 1),
      children: Number(member.children || 0),
      ratePlanId: member.ratePlanId ? String(member.ratePlanId) : undefined,
      specialRequests: member.specialRequests ? String(member.specialRequests) : undefined,
      adjustmentType: member.adjustmentType ? String(member.adjustmentType) : undefined,
      adjustmentValue: member.adjustmentValue === undefined || member.adjustmentValue === null ? undefined : Number(member.adjustmentValue),
      adjustmentReason: member.adjustmentReason ? String(member.adjustmentReason) : undefined,
      acknowledgedByStaffId: member.acknowledgedByStaffId ? String(member.acknowledgedByStaffId) : undefined,
      compBeneficiaryType: member.compBeneficiaryType === 'STAFF' ? 'STAFF' : member.compBeneficiaryType === 'GUEST' ? 'GUEST' : undefined,
      compBeneficiaryStaffId: member.compBeneficiaryStaffId ? String(member.compBeneficiaryStaffId) : undefined,
      compSettlementType: member.compSettlementType === 'STAFF_PAY_LATER' ? 'STAFF_PAY_LATER' : member.compSettlementType === 'DUTY_MANAGER' ? 'DUTY_MANAGER' : undefined,
    }));
    if (normalizedMembers.some((member: any) => ((!member.guestId && !member.guestDetails?.firstName) || (member.guestDetails && (!member.guestDetails.firstName || !member.guestDetails.lastName)) || !member.roomTypeId || !member.roomId || Number.isNaN(member.checkIn.getTime()) || Number.isNaN(member.checkOut.getTime()) || member.checkOut <= member.checkIn))) {
      return errorResponse('BAD_REQUEST', 'Each party reservation needs an existing guest or complete new guest details, room, room type, and valid dates', 400);
    }
    const propertyRecord = await prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true, timezone: true } });
    const businessDate = propertyRecord?.businessDate || getPropertyBusinessDate(propertyRecord?.timezone || 'Africa/Lagos');
    for (const member of normalizedMembers) {
      const dateValidation = validateReservationBusinessDates({ checkIn: member.checkIn, checkOut: member.checkOut, businessDate });
      if (!dateValidation.ok) return errorResponse('BAD_REQUEST', dateValidation.message, 400);
      member.checkIn = dateValidation.checkIn;
      member.checkOut = dateValidation.checkOut;
    }
    const result = await SharedReservationService.createReservationParty({
      propertyId,
      source,
      organizationId: property.organizationId,
      payerGuestId,
      members: normalizedMembers,
      createdBy: actor.staffId || actor.id,
      userEmail: actor.email || 'system',
      userRole: actor.role || 'STAFF',
      ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'Unknown',
      requestId: req.headers.get('x-request-id') || undefined,
    });
    return successResponse(result, 201);
  } catch (error: any) {
    console.error('[Reservation Parties POST]', error);
    return errorResponse('BAD_REQUEST', error?.message || 'Unable to create linked reservations', 400);
  }
}
