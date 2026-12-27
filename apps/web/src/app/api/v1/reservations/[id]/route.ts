import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { assertPropertyAccess } from '@/lib/property-access';
import { calculateFolioTotals } from '@/lib/finance/folio-totals';
import { applyAvailableFolioCredit } from '@/lib/finance/apply-folio-credit';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { getFolioBalance } from '@/lib/finance/folio-balance';
import { requireOrganizationContext } from "@/lib/organization-access";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const { id } = await params;

    const reservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        primaryGuest: {
          include: {
            reservations: {
              where: { id: { not: id } }, // Exclude current reservation
              orderBy: { checkIn: 'desc' },
              take: 5,
              include: {
                property: { select: { name: true } },
                reservationRooms: { include: { room: { select: { number: true } } } }
              }
            }
          }
        },
        property: { select: { id: true, name: true, city: true, businessDate: true } },
        priorities: { orderBy: { createdAt: 'asc' } },
        party: {
          include: {
            payerGuest: { select: { id: true, firstName: true, lastName: true } },
            reservations: {
              orderBy: { createdAt: 'asc' },
              select: {
                id: true, confirmationNumber: true, status: true, partyRole: true, primaryGuestId: true,
                primaryGuest: { select: { id: true, firstName: true, lastName: true } },
                reservationRooms: { select: { room: { select: { id: true, number: true } } } },
                folios: { where: { type: { in: ['ROOM', 'MAIN'] } }, select: { id: true, billingFolioId: true, status: true, balance: true } },
              },
            },
          },
        },
        noShowPolicy: true,
        corporateAccount: {
          select: {
            id: true,
            name: true,
            code: true,
            depositPolicy: true,
            ratePlan: {
              select: {
                id: true,
                name: true,
                code: true,
                rates: { select: { roomTypeId: true, amount: true, currency: true } },
              },
            },
          },
        },
        reservationRooms: {
          include: {
            room: {
              include: {
                doorLocks: { select: { id: true, lockCode: true, provider: true, status: true } },
                roomType: { select: { name: true, defaultBedConfig: true, baseRate: true, currency: true } },
              },
            },
          },
        },
        lockOperations: {
          orderBy: { requestedAt: 'desc' },
          take: 20,
          include: {
            command: { select: { responseData: true, status: true, completedAt: true } }
          }
        },
        lockCredentials: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            status: true,
            credentialType: true,
            validFrom: true,
            validUntil: true,
            issuedAt: true,
            revokedAt: true,
            cardSerialNumber: true,
            metadata: true,
          },
        },
        folios: {
          include: {
            items: { orderBy: { createdAt: 'asc' } },
            payments: { 
              orderBy: { createdAt: 'desc' },
              include: { refunds: { orderBy: { createdAt: 'desc' } } } 
            },
            credits: { orderBy: { createdAt: 'asc' } },
            creditApplications: { orderBy: { createdAt: 'asc' }, select: { amount: true } }
          }
        },
      },
    });

    if (!reservation) return errorResponse('NOT_FOUND', 'Reservation not found', 404);

    // Guest credit is a guest-level receivable, not only a FolioCredit voucher.
    // Include the unused portion of open refund entries so credits created by a
    // previous stay remain visible on the guest's current reservation.
    const guestCreditEntries = reservation.primaryGuestId
      ? await prisma.cityLedgerEntry.findMany({
          where: { guestId: reservation.primaryGuestId, type: 'REFUND_OWED', status: 'OPEN' },
          include: { allocations: { select: { amount: true } } },
        })
      : [];
    const guestCreditAvailable = guestCreditEntries.reduce((sum, entry) => {
      const allocated = entry.allocations.reduce((entrySum, allocation) => entrySum + Number(allocation.amount), 0);
      return sum + Math.max(0, Number(entry.amount) - allocated);
    }, 0);

    // Corporate reservations share one account-level CITY_LEDGER folio. It is
    // not linked by reservationId, so load it explicitly for this reservation.
    const sharedCorporateFolio = reservation.corporateAccountId
      ? await prisma.folio.findFirst({
          where: {
            propertyId: reservation.propertyId,
            corporateAccountId: reservation.corporateAccountId,
            type: 'CITY_LEDGER',
            status: 'OPEN',
          },
          include: {
            items: { orderBy: { createdAt: 'asc' } },
            payments: {
              orderBy: { createdAt: 'desc' },
              include: { refunds: { orderBy: { createdAt: 'desc' } } },
            },
            credits: { orderBy: { createdAt: 'asc' } },
            creditApplications: { orderBy: { createdAt: 'asc' }, select: { amount: true } },
          },
        })
      : null;

    // Fetch the Audit Log explicitly because Prisma relations to a generic resourceId can be messy
    const auditLogs = await prisma.auditLog.findMany({
      where: {
        resource: 'Reservation',
        resourceId: id,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    await assertPropertyAccess(session.user.id, reservation.propertyId);

    const seenActiveCardSerials = new Set<string>();
    const lockCredentials = reservation.lockCredentials.filter((credential) => {
      if (credential.status !== 'ACTIVE' || !credential.cardSerialNumber) return true;
      if (seenActiveCardSerials.has(credential.cardSerialNumber)) return false;
      seenActiveCardSerials.add(credential.cardSerialNumber);
      return true;
    });

    const loadedFolios = reservation.corporateAccountId
      ? (sharedCorporateFolio ? [sharedCorporateFolio] : [])
      : reservation.folios;
    const folios = loadedFolios.map((folio) => ({
      ...folio,
      // Use the stored DB balance — it is maintained transactionally and is always
      // authoritative. Computing it as totalCharges - totalPayments - creditApplications
      // was fragile: advance deposits increment both totalPayments (cash received)
      // AND creditApplications (credit applied), causing double-subtraction.
      balance: getFolioBalance(folio).signedBalance,
      availableCredit: folio.credits.reduce((sum, credit) => sum + Number(credit.remainingAmount), 0) + guestCreditAvailable,
      appliedCreditAmount: folio.creditApplications.reduce((sum, application) => sum + Number(application.amount), 0),
      // Total of ALL advance deposits / credits ever received (regardless of status).
      // Used by FolioSection to show correct "Payments received" even when credits are EXHAUSTED.
      totalCreditsReceived: folio.credits.reduce((sum, credit) => sum + Number(credit.amount), 0),
    }));
    const corporateRates = new Map(
      (reservation.corporateAccount?.ratePlan?.rates || []).map((rate) => [rate.roomTypeId, rate]),
    );
    const reservationRooms = reservation.reservationRooms.map((room) => {
      const corporateRate = reservation.corporateAccount
        ? corporateRates.get(room.roomTypeId)
        : undefined;
      return {
        ...room,
        corporateRateAmount: corporateRate?.amount ?? null,
        corporateRateCurrency: corporateRate?.currency ?? null,
        corporateRatePlanName: reservation.corporateAccount?.ratePlan?.name ?? null,
      };
    });

    return successResponse({ ...reservation, reservationRooms, folios, lockCredentials, auditLogs });
  } catch (err: any) {
    if (err?.code === 'FORBIDDEN') return errorResponse('FORBIDDEN', err.message, 403);
    return errorResponse('INTERNAL_ERROR', err instanceof Error ? err.message : String(err), 500, err instanceof Error ? { stack: err.stack } : undefined);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);
    
    const { id } = await params;
    const body = await req.json();
        let reqPropertyId = body?.propertyId;
        if (reqPropertyId && !ctx.propertyIds.includes(reqPropertyId)) return NextResponse.json({ error: 'Forbidden property' }, { status: 403 });
    
    // First, verify property access and get the existing reservation
    const existingReservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        reservationRooms: true,
        folios: { select: { id: true, billingFolioId: true, items: { select: { type: true, voidedAt: true } } } },
        property: { select: { organizationId: true, businessDate: true, timezone: true } }
      }
    });

    if (!existingReservation) return errorResponse('NOT_FOUND', 'Reservation not found', 404);
    await assertPropertyAccess(session.user.id, existingReservation.propertyId);
    if (await isNightAuditTransactionLocked(existingReservation.propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Night audit cutover is in progress. Reservation changes resume after the new business date is active.', 409);
    }

    const {
      guestId,
      checkIn,
      checkOut,
      roomId,
      roomTypeId,
      adults,
      children,
      specialRequests,
      correctionReason
    } = body;
    const isRoomReassignment = (!!roomId || !!roomTypeId)
      && checkIn === undefined
      && checkOut === undefined
      && guestId === undefined
      && adults === undefined
      && children === undefined
      && specialRequests === undefined;

    // A synced extension can be corrected safely while the shortened dates
    // are still future and no folio charge has been posted. This is a
    // controlled correction, not a general checked-in reservation edit.
    const isCheckoutCorrection = existingReservation.status === 'CHECKED_IN'
      && typeof checkOut === 'string'
      && typeof correctionReason === 'string'
      && correctionReason.trim().length >= 3
      && checkIn === undefined
      && roomId === undefined
      && roomTypeId === undefined
      && guestId === undefined
      && adults === undefined
      && children === undefined
      && specialRequests === undefined;

    if (isCheckoutCorrection) {
      const currentCheckOut = existingReservation.reservationRooms[0]?.checkOut || existingReservation.checkOut;
      const correctedCheckOut = new Date(checkOut);
      currentCheckOut.setHours(0, 0, 0, 0);
      correctedCheckOut.setHours(0, 0, 0, 0);
      if (Number.isNaN(correctedCheckOut.getTime())) return errorResponse('BAD_REQUEST', 'Check-out must be a valid date', 400);
      if (correctedCheckOut >= currentCheckOut) return errorResponse('BAD_REQUEST', 'Correction date must be before the current checkout date', 400);
      if (correctedCheckOut <= existingReservation.checkIn) return errorResponse('BAD_REQUEST', 'Check-out must be after check-in', 400);
      const propertyBusinessDate = new Date(existingReservation.property.businessDate ?? new Date());
      propertyBusinessDate.setHours(0, 0, 0, 0);
      if (correctedCheckOut <= propertyBusinessDate) {
        return errorResponse('CONFLICT', 'Only future checkout dates can be corrected. Use the financial correction workflow for a current or past stay.', 409);
      }

      const folioIds = existingReservation.folios.flatMap((folio: any) => [folio.id, folio.billingFolioId]).filter(Boolean);
      const postedCharge = existingReservation.folios.some((folio: any) =>
        folio.items.some((item: any) => ['CHARGE', 'TAX'].includes(item.type) && !item.voidedAt),
      );
      if (folioIds.length > 0) {
        const linkedCharge = await prisma.folioItem.findFirst({
          where: { folioId: { in: folioIds }, type: { in: ['CHARGE', 'TAX'] }, voidedAt: null },
          select: { id: true },
        });
        if (postedCharge || linkedCharge) return errorResponse('CONFLICT', 'This stay already has posted charges. Use the financial correction workflow.', 409);
      }

      const roomIdForCorrection = existingReservation.reservationRooms[0]?.roomId;
      if (roomIdForCorrection) {
        const overlap = await prisma.reservationRoom.findFirst({
          where: {
            roomId: roomIdForCorrection,
            reservationId: { not: id },
            status: { notIn: ['CANCELLED', 'NO_SHOW', 'INACTIVE'] },
            reservation: { propertyId: existingReservation.propertyId, status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
            checkIn: { lt: correctedCheckOut },
            checkOut: { gt: existingReservation.reservationRooms[0]?.checkIn || existingReservation.checkIn },
          },
          select: { id: true },
        });
        if (overlap) return errorResponse('CONFLICT', 'The room is not available through the corrected checkout date', 409);
      }

      const requestId = req.headers.get('x-request-id') || crypto.randomUUID();
      await prisma.$transaction(async (tx: any) => {
        await tx.reservation.update({ where: { id }, data: { checkOut: correctedCheckOut, version: { increment: 1 } } });
        if (existingReservation.reservationRooms[0]) {
          await tx.reservationRoom.update({ where: { id: existingReservation.reservationRooms[0].id }, data: { checkOut: correctedCheckOut } });
        }
        await tx.auditLog.create({
          data: {
            organizationId: existingReservation.property.organizationId,
            propertyId: existingReservation.propertyId,
            userId: session.user.id,
            userEmail: session.user.email || '',
            userRole: (session.user as any).role || 'STAFF',
            action: 'RESERVATION_CHECKOUT_CORRECTED',
            resource: 'Reservation',
            resourceId: id,
            previousValue: { checkOut: currentCheckOut },
            newValue: { checkOut: correctedCheckOut, reason: correctionReason.trim(), financialAdjustment: 'NONE' },
            ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
            userAgent: req.headers.get('user-agent') || '',
            requestId,
          },
        });
      });
      return successResponse({ success: true, corrected: true, checkOut: correctedCheckOut, financialAdjustment: 'NONE' });
    }

    // The Edit Details contract is intentionally limited to confirmed
    // reservations. Checked-in guests use the dedicated room reassignment,
    // extend-stay, checkout, and folio workflows so an edit cannot bypass
    // their operational and financial controls.
    if (existingReservation.status !== 'CONFIRMED') {
      return errorResponse('BAD_REQUEST', `Edit Details is only available for confirmed reservations; current status is ${existingReservation.status}`, 400);
    }

    // Check if dates or room changed to perform availability check
    let needsAvailabilityCheck = false;
    let newCheckInDate = existingReservation.reservationRooms[0]?.checkIn;
    let newCheckOutDate = existingReservation.reservationRooms[0]?.checkOut;
    let newRoomId = existingReservation.reservationRooms[0]?.roomId;
    let newRoomTypeId = existingReservation.reservationRooms[0]?.roomTypeId;

    if (checkIn && new Date(checkIn).getTime() !== newCheckInDate.getTime()) {
      newCheckInDate = new Date(checkIn);
      if (isNaN(newCheckInDate.getTime())) return errorResponse('BAD_REQUEST', 'Check-in must be a valid date', 400);
      needsAvailabilityCheck = true;
    }
    if (checkOut && new Date(checkOut).getTime() !== newCheckOutDate.getTime()) {
      newCheckOutDate = new Date(checkOut);
      if (isNaN(newCheckOutDate.getTime())) return errorResponse('BAD_REQUEST', 'Check-out must be a valid date', 400);
      needsAvailabilityCheck = true;
    }
    if (newCheckOutDate <= newCheckInDate) {
      return errorResponse('BAD_REQUEST', 'Check-out must be after check-in', 400);
    }
    if (roomId && roomId !== newRoomId) {
      newRoomId = roomId;
      needsAvailabilityCheck = true;
    }
    if (roomTypeId && roomTypeId !== newRoomTypeId) {
      newRoomTypeId = roomTypeId;
      needsAvailabilityCheck = true;
    }

    if (needsAvailabilityCheck && newRoomId) {
      // Re-verify availability EXCLUDING this reservation
      const overlappingRooms = await prisma.reservationRoom.findMany({
        where: {
          roomId: newRoomId,
          reservationId: { not: id },
          reservation: { status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
          status: { notIn: ['CANCELLED', 'NO_SHOW'] },
          AND: [
            { checkIn: { lt: newCheckOutDate } },
            { checkOut: { gt: newCheckInDate } },
          ],
        }
      });
      if (overlappingRooms.length > 0) {
        return errorResponse('CONFLICT', 'The selected room is not available for these dates', 409);
      }
    }

    let newTotalAmount = (existingReservation.ratePlanSnapshot as any)?.total || 0;
    let newRateAmount = existingReservation.reservationRooms[0]?.rateAmount;
    let roomMoveAdjustment = 0;

    // Recalculate pricing if room type or dates changed
    if (newRoomTypeId && newCheckInDate && newCheckOutDate && 
        (newRoomTypeId !== existingReservation.reservationRooms[0]?.roomTypeId || 
         newCheckInDate.getTime() !== existingReservation.reservationRooms[0]?.checkIn.getTime() || 
         newCheckOutDate.getTime() !== existingReservation.reservationRooms[0]?.checkOut.getTime())) {
      
      const rt = await prisma.roomType.findUnique({ where: { id: newRoomTypeId } });
      if (!rt) return errorResponse('NOT_FOUND', 'Room type not found', 404);

      newRateAmount = rt.baseRate;
      const pricingStart = newCheckInDate;
      const nights = Math.max(0, Math.ceil((newCheckOutDate.getTime() - pricingStart.getTime()) / (1000 * 60 * 60 * 24)));
      newTotalAmount = Number(newRateAmount) * nights;
      roomMoveAdjustment = (Number(newRateAmount) - Number(existingReservation.reservationRooms[0]?.rateAmount || 0)) * nights;
      if (isRoomReassignment) {
        newTotalAmount = Number((existingReservation.ratePlanSnapshot as any)?.total || 0) + roomMoveAdjustment;
      }
    }

    // Begin atomic transaction
    const updated = await prisma.$transaction(async (tx: any) => {
      // Re-check inside the transaction. The earlier availability check is
      // useful for fast feedback, but cannot prevent two terminals from
      // selecting the same room concurrently.
      if (needsAvailabilityCheck && newRoomId) {
        const transactionalOverlap = await tx.reservationRoom.findFirst({
          where: {
            roomId: newRoomId,
            reservationId: { not: id },
            reservation: { status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
            status: { notIn: ['CANCELLED', 'NO_SHOW', 'INACTIVE'] },
            checkIn: { lt: newCheckOutDate },
            checkOut: { gt: newCheckInDate },
          },
          select: { id: true },
        });
        if (transactionalOverlap) {
          throw new Error('The selected room is no longer available for these dates');
        }
      }

      // 1. Update ReservationRoom
      const updatedResRoom = await tx.reservationRoom.update({
        where: { id: existingReservation.reservationRooms[0].id },
        data: {
          roomId: newRoomId,
          roomTypeId: newRoomTypeId,
          checkIn: newCheckInDate,
          checkOut: newCheckOutDate,
          adults: adults ?? existingReservation.reservationRooms[0].adults,
          children: children ?? existingReservation.reservationRooms[0].children,
          rateAmount: newRateAmount,
        }
      });

      // 2. Update Reservation
      const updatedRes = await tx.reservation.update({
        where: { id },
        data: {
          primaryGuestId: guestId ?? existingReservation.primaryGuestId,
          ratePlanSnapshot: { ...(existingReservation.ratePlanSnapshot as object), total: newTotalAmount, baseRate: newRateAmount },
          specialRequests: specialRequests ?? existingReservation.specialRequests,
          checkIn: newCheckInDate,
          checkOut: newCheckOutDate,
          adults: adults ?? existingReservation.adults,
          children: children ?? existingReservation.children,
        }
      });

      // 3. Update Folio Ledger

      // Determine audit events inside transaction
      const organizationId = existingReservation.property.organizationId;
      const propertyId = existingReservation.propertyId;
      
      const auditEvents: any[] = [];
      const commonAuditData = {
        organizationId,
        propertyId,
        userId: session.user.id,
        userEmail: session.user.email,
        userRole: (session.user as any).role || 'STAFF',
        resource: 'Reservation',
        resourceId: id,
        ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
        userAgent: req.headers.get('user-agent') || 'Unknown',
        requestId: req.headers.get('x-request-id') || crypto.randomUUID(),
      };

      if (newRoomId !== existingReservation.reservationRooms[0]?.roomId) {
        auditEvents.push({
          ...commonAuditData,
          action: 'ROOM_CHANGED',
          previousValue: { roomId: existingReservation.reservationRooms[0]?.roomId },
          newValue: { roomId: newRoomId },
        });
      }

      if (newCheckInDate.getTime() !== existingReservation.reservationRooms[0]?.checkIn.getTime() || 
          newCheckOutDate.getTime() !== existingReservation.reservationRooms[0]?.checkOut.getTime()) {
        auditEvents.push({
          ...commonAuditData,
          action: 'DATES_CHANGED',
          previousValue: { checkIn: existingReservation.reservationRooms[0]?.checkIn, checkOut: existingReservation.reservationRooms[0]?.checkOut },
          newValue: { checkIn: newCheckInDate, checkOut: newCheckOutDate },
        });
      }
      
      if (guestId && guestId !== existingReservation.primaryGuestId) {
        auditEvents.push({
          ...commonAuditData,
          action: 'GUEST_CHANGED',
          previousValue: { guestId: existingReservation.primaryGuestId },
          newValue: { guestId },
        });
      }

      if (newRoomTypeId !== existingReservation.reservationRooms[0]?.roomTypeId) {
        auditEvents.push({
          ...commonAuditData,
          action: 'ROOM_TYPE_CHANGED',
          previousValue: { roomTypeId: existingReservation.reservationRooms[0]?.roomTypeId },
          newValue: { roomTypeId: newRoomTypeId },
        });
      }

      const oldTotalAmount = (existingReservation.ratePlanSnapshot as any)?.total || 0;
      if (Number(newTotalAmount) !== Number(oldTotalAmount)) {
        auditEvents.push({
          ...commonAuditData,
          action: 'RATE_CHANGED',
          previousValue: { 
            rateAmount: existingReservation.reservationRooms[0]?.rateAmount,
            totalAmount: oldTotalAmount
          },
          newValue: { 
            rateAmount: newRateAmount,
            totalAmount: newTotalAmount 
          },
        });
      }

      auditEvents.push({
        ...commonAuditData,
        action: 'RESERVATION_UPDATED',
        previousValue: { status: existingReservation.status },
        newValue: { status: updatedRes.status },
      });

      await tx.auditLog.createMany({
        data: auditEvents
      });

      return { updatedRes, updatedResRoom };
    });

    return successResponse(updated.updatedRes);
  } catch (err: any) {
    console.error('[Reservation PATCH]', err);
    if (err?.code === 'P2004' || String(err).includes('P2004')) { // Exclusion constraint
      return errorResponse('CONFLICT', 'Room is already booked for these dates (Constraint Error)', 409);
    }
    return errorResponse('INTERNAL_ERROR', 'An unexpected error occurred', 500);
  }
}
