import { Prisma } from '@hotel-pms/db';
import { SharedReservationService } from '@/lib/services/reservation-service';

/** Keep the party header consistent after an individual reservation changes state. */
export async function refreshReservationPartyStatus(
  tx: Prisma.TransactionClient,
  partyId: string,
) {
  const reservations = await tx.reservation.findMany({
    where: { partyId },
    select: { status: true },
  });

  if (reservations.length === 0) return null;

  const activeStatuses = new Set(['CONFIRMED', 'CHECKED_IN', 'PENDING', 'INQUIRY']);
  const status = reservations.every((reservation) =>
    ['CHECKED_OUT', 'CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(reservation.status),
  )
    ? 'CLOSED'
    : reservations.some((reservation) => !activeStatuses.has(reservation.status))
      ? 'PARTIALLY_CHECKED_OUT'
      : 'OPEN';

  return tx.reservationParty.update({
    where: { id: partyId },
    data: { status },
  });
}

export async function addReservationPartyMember(
  tx: Prisma.TransactionClient,
  partyId: string,
  params: {
    guestId: string; checkIn: Date; checkOut: Date; roomTypeId: string; roomId: string;
    adults?: number; children?: number; ratePlanId?: string; specialRequests?: string;
    adjustmentType?: string; adjustmentValue?: number; adjustmentReason?: string;
    acknowledgedByStaffId?: string; compBeneficiaryType?: 'GUEST' | 'STAFF';
    compBeneficiaryStaffId?: string; compSettlementType?: 'DUTY_MANAGER' | 'STAFF_PAY_LATER';
    createdBy?: string; organizationId: string; userEmail?: string; userRole?: string;
    ipAddress?: string; userAgent?: string; requestId?: string;
  },
) {
  const party = await tx.reservationParty.findUnique({
    where: { id: partyId },
    include: { reservations: { select: { id: true, primaryGuestId: true } } },
  });
  if (!party) throw new Error('Reservation party not found');
  if (party.status === 'CLOSED' || party.status === 'CANCELLED') throw new Error('This reservation party is closed');
  if (party.reservations.length >= 20) throw new Error('A reservation party cannot contain more than 20 reservations');
  if (party.reservations.some((reservation) => reservation.primaryGuestId === params.guestId)) {
    throw new Error('This guest is already linked to the reservation party');
  }

  const reservation = await SharedReservationService.createReservation({
    propertyId: party.propertyId,
    organizationId: params.organizationId,
    guestId: params.guestId,
    checkIn: params.checkIn,
    checkOut: params.checkOut,
    roomTypeId: params.roomTypeId,
    roomId: params.roomId,
    adults: params.adults ?? 1,
    children: params.children ?? 0,
    ratePlanId: params.ratePlanId,
    specialRequests: params.specialRequests,
    adjustmentType: params.adjustmentType,
    adjustmentValue: params.adjustmentValue,
    adjustmentReason: params.adjustmentReason,
    acknowledgedByStaffId: params.acknowledgedByStaffId,
    compBeneficiaryType: params.compBeneficiaryType,
    compBeneficiaryStaffId: params.compBeneficiaryStaffId,
    compSettlementType: params.compSettlementType,
    source: 'WALK_IN',
    createdBy: params.createdBy,
    createdByType: 'STAFF',
    userEmail: params.userEmail,
    userRole: params.userRole,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    requestId: params.requestId,
    partyId,
    partyRole: 'MEMBER',
    tx,
  });

  const payerReservation = party.payerReservationId
    ? await tx.reservation.findUnique({ where: { id: party.payerReservationId }, select: { folios: { where: { type: { in: ['MAIN', 'ROOM'] }, status: 'OPEN' }, orderBy: { createdAt: 'asc' }, take: 1, select: { id: true } } } })
    : null;
  const memberFolio = await tx.folio.findFirst({ where: { reservationId: reservation.id, status: 'OPEN' }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (memberFolio && payerReservation?.folios[0]) {
    await tx.folio.update({ where: { id: memberFolio.id }, data: { billingFolioId: payerReservation.folios[0].id } });
  }
  await refreshReservationPartyStatus(tx, partyId);
  return { partyId, reservation };
}
