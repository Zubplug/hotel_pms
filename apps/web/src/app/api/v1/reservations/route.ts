import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse, paginatedResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { NotificationEngine } from '@/lib/notification-engine';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { SharedReservationService } from '@/lib/services/reservation-service';
import { hasCommercialModuleAccess } from '@/lib/auth/module-access';
import { getFolioBalance } from '@/lib/finance/folio-balance';
import {
  getNextBusinessDate,
  getPropertyBusinessDate,
  parseUtcDateOnly,
  validateReservationBusinessDates,
} from '@/lib/date-utils';

const VALID_RESERVATION_STATUSES = new Set([
  'INQUIRY',
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
  'NO_SHOW',
  'EXPIRED',
]);


export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const { searchParams } = req.nextUrl;
    const page     = Math.max(1, parseInt(searchParams.get('page')     ?? '1'));
    const pageSize = Math.min(250, parseInt(searchParams.get('pageSize') ?? '20'));
    const search   = searchParams.get('search') ?? '';
    const status   = searchParams.get('status') ?? '';
    const propertyId = searchParams.get('propertyId') ?? '';

    const requestedStatuses = status
      .split(',')
      .map((value) => value.trim().toUpperCase())
      .filter((value) => VALID_RESERVATION_STATUSES.has(value));

    const allowedPropertyIds = (await requireOrganizationContext(session.user.id)).propertyIds;
    if (allowedPropertyIds.length === 0) {
      return paginatedResponse([], { page, pageSize, total: 0, totalPages: 0 });
    }

    const propertyWhere: Record<string, unknown> = {
      propertyId: {
        in: propertyId && allowedPropertyIds.includes(propertyId)
          ? [propertyId]
          : allowedPropertyIds,
      },
      deletedAt: null,
    };
    const where: Record<string, unknown> = {
      ...propertyWhere,
      ...(requestedStatuses.length === 1
        ? { status: requestedStatuses[0] }
        : requestedStatuses.length > 1
          ? { status: { in: requestedStatuses } }
          : {}),
      ...(search
        ? {
            OR: [
              { confirmationNumber: { contains: search, mode: 'insensitive' } },
              { primaryGuest: { firstName: { contains: search, mode: 'insensitive' } } },
              { primaryGuest: { lastName:  { contains: search, mode: 'insensitive' } } },
              { primaryGuest: { email:     { contains: search, mode: 'insensitive' } } },
              { primaryGuest: { phone:     { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const targetPropertyIds = propertyId && allowedPropertyIds.includes(propertyId)
      ? [propertyId]
      : allowedPropertyIds;
    const primaryProperty = await prisma.property.findUnique({
      where: { id: targetPropertyIds[0] },
      select: { businessDate: true, timezone: true },
    });
    const today = (primaryProperty?.businessDate && parseUtcDateOnly(primaryProperty.businessDate))
      || getPropertyBusinessDate(primaryProperty?.timezone || 'Africa/Lagos');
    const tomorrow = getNextBusinessDate(today);
    const analyticsWhere = propertyWhere;

    const [total, reservations, statusCounts, sourceCounts, arrivalsToday, departuresToday, inHouse] = await Promise.all([
      prisma.reservation.count({ where }),
      prisma.reservation.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        // Front-desk lists should surface the newest booking/activity first.
        // The client also applies this ordering for the offline provider.
        orderBy: { updatedAt: 'desc' },
        include: {
          primaryGuest: { select: { firstName: true, lastName: true, email: true, phone: true, isVip: true, vipLevel: true, preferences: true } },
          priorities: { select: { id: true, type: true, level: true, reason: true } },
          property: { select: { name: true, city: true } },
          folios: {
            where: { type: { in: ['MAIN', 'ROOM'] }, status: { not: 'VOID' } },
            select: { balance: true, totalCharges: true, totalPayments: true },
            orderBy: { createdAt: 'asc' },
            take: 1,
          },
          reservationRooms: {
            // Preserve the room context for no-show reservations in Front Desk
            // history. A no-show is no longer operationally active, but it is
            // still an auditable reservation record and must remain visible.
            where: { status: { in: ['ACTIVE', 'NO_SHOW'] } },
            include: {
              room: { select: { number: true, status: true, roomType: { select: { name: true } } } },
            },
          },
          party: { select: { id: true, reference: true, payerGuestId: true, payerReservationId: true, billingMode: true, status: true } },
        },
      }),
      prisma.reservation.groupBy({ where: analyticsWhere, by: ['status'], _count: { _all: true } }),
      prisma.reservation.groupBy({ where: analyticsWhere, by: ['source'], _count: { _all: true } }),
      prisma.reservation.count({ where: { ...analyticsWhere, checkIn: { gte: today, lt: tomorrow }, status: { notIn: ['CANCELLED', 'NO_SHOW', 'EXPIRED'] } } }),
      prisma.reservation.count({ where: { ...analyticsWhere, checkOut: { gte: today, lt: tomorrow }, status: { in: ['CONFIRMED', 'CHECKED_IN'] } } }),
      prisma.reservation.count({ where: { ...analyticsWhere, status: 'CHECKED_IN' } }),
    ]);

    const normalizedReservations = reservations.map((reservation) => {
      const primaryFolio = reservation.folios?.[0];
      return {
        ...reservation,
        folio: primaryFolio
          ? { balance: getFolioBalance(primaryFolio).signedBalance }
          : undefined,
      };
    });

    return NextResponse.json({
      success: true,
      data: normalizedReservations,
      meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      analytics: {
        arrivalsToday,
        departuresToday,
        inHouse,
        activeBookings: statusCounts.filter((item) => ['INQUIRY', 'PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(item.status)).reduce((sum, item) => sum + item._count._all, 0),
        status: statusCounts.map((item) => ({ name: item.status, value: item._count._all })),
        source: sourceCounts.map((item) => ({ name: item.source, value: item._count._all })),
      },
    });
  } catch (err) {
    console.error('[Reservations GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Unexpected error', 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const body = await req.json();
        let reqPropertyId = body?.propertyId;
        if (reqPropertyId && !ctx.propertyIds.includes(reqPropertyId)) return NextResponse.json({ error: 'Forbidden property' }, { status: 403 });
    const { propertyId, guestId, guestDetails, checkIn, checkOut, roomTypeId, roomId, adults, children, corporateAccountId, adjustmentType, adjustmentValue, adjustmentReason, acknowledgedByStaffId, compBeneficiaryType, compBeneficiaryStaffId, compSettlementType } = body;

    if (!propertyId || (!guestId && !guestDetails) || !checkIn || !checkOut || !roomTypeId || !roomId) {
      return errorResponse('BAD_REQUEST', 'Missing required fields', 400);
    }
    if (!guestId && (!guestDetails?.phone || String(guestDetails.phone).trim().length < 7)) {
      return errorResponse('BAD_REQUEST', 'A phone number is required for a new guest profile', 400);
    }
    if ((adjustmentType === 'COMP_FULL' || adjustmentType === 'COMP_PARTIAL') && !acknowledgedByStaffId) {
      return errorResponse('BAD_REQUEST', 'Acknowledging staff is required for complimentary reservations', 400);
    }
    if ((adjustmentType === 'DISCOUNT_FIXED' || adjustmentType === 'DISCOUNT_PERCENTAGE') && !acknowledgedByStaffId) {
      return errorResponse('BAD_REQUEST', 'Acknowledging staff is required for discounted reservations', 400);
    }

    const allowedPropertyIds = (await requireOrganizationContext(session.user.id)).propertyIds;
    if (!allowedPropertyIds.includes(propertyId)) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }
    if (await isNightAuditTransactionLocked(propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Night audit cutover is in progress. New reservation financial activity resumes after the new business date is active.', 409);
    }

    const property = await prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    const authoritativeBusinessDate = (property.businessDate && parseUtcDateOnly(property.businessDate))
      || getPropertyBusinessDate(property.timezone || 'Africa/Lagos');
    const dateValidation = validateReservationBusinessDates({
      checkIn,
      checkOut,
      businessDate: authoritativeBusinessDate,
      isWalkIn: body?.isWalkIn === true,
    });
    if (!dateValidation.ok) {
      return errorResponse('BAD_REQUEST', dateValidation.message, 400);
    }
    const { checkIn: checkInDate, checkOut: checkOutDate } = dateValidation;
    const nights = Math.max(1, Math.ceil((checkOutDate.getTime() - checkInDate.getTime()) / (1000 * 60 * 60 * 24)));

    // 1. Authoritative Room and RoomType Check
    const room = await prisma.room.findFirst({
      where: { id: roomId, propertyId, roomTypeId },
      include: { roomType: true },
    });

    if (!room) {
      return errorResponse('NOT_FOUND', 'Room not found or does not belong to property/room type', 404);
    }

    let baseRate = room.roomType.baseRate;
    const currency = room.roomType.currency || 'NGN';
    let ratePlanId = '';

    if (corporateAccountId) {
      if (!(await hasCommercialModuleAccess(ctx.organizationId, 'MODULE_CORPORATE', propertyId))) {
        return errorResponse('PAYMENT_REQUIRED', 'An active Corporate module entitlement is required for Corporate Client reservations.', 402);
      }
      const corporateAccount = await prisma.corporateAccount.findUnique({
        where: { id: corporateAccountId },
        include: { ratePlan: true }
      });
      if (!corporateAccount || corporateAccount.propertyId !== propertyId) {
        return errorResponse('BAD_REQUEST', 'Corporate account is not valid for this property', 400);
      }
      if (!corporateAccount.isActive) {
        return errorResponse('CONFLICT', 'This corporate account is inactive and cannot be used for new reservations', 409);
      }
      if (corporateAccount?.ratePlan) {
        ratePlanId = corporateAccount.ratePlan.id;
        const rate = await prisma.rate.findFirst({
          where: { ratePlanId, roomTypeId }
        });
        if (rate && (rate as any).amount) {
          baseRate = (rate as any).amount;
        } else if (rate && (rate as any).baseAmount) {
          baseRate = (rate as any).baseAmount;
        }
      }
    }

    if (!ratePlanId) {
      const defaultRatePlan = await prisma.ratePlan.findFirst({
        where: { propertyId: { in: ctx.propertyIds as string[] } }
      });
      if (defaultRatePlan) ratePlanId = defaultRatePlan.id;
    }

    const totalAmount = Number(baseRate) * nights;

    // 2. Create the Reservation transactionally
    const newReservation = await SharedReservationService.createReservation({
        propertyId,
        organizationId: property.organizationId,
        guestId,
        guestDetails,
        checkIn: checkInDate,
        checkOut: checkOutDate,
        roomTypeId,
        roomId: room.id,
        adults: parseInt(adults) || 1,
        children: parseInt(children) || 0,
        corporateAccountId,
        ratePlanId,
        currency,
        adjustmentType,
        adjustmentValue: Number(adjustmentValue),
        adjustmentReason,
        acknowledgedByStaffId,
        compBeneficiaryType,
        compBeneficiaryStaffId,
        compSettlementType,
        createdBy: (session.user as any).staffId || session.user.id,
        userEmail: session.user.email ?? undefined,
        userRole: (session.user as any).role,
        ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
        userAgent: req.headers.get('user-agent') || 'Unknown',
        requestId: req.headers.get('x-request-id') || crypto.randomUUID()
    });

    const reservation = { newReservation, organizationId: property.organizationId };
    

    if (reservation.organizationId) {
      await NotificationEngine.emit({
        type: 'SIGNIFICANT_BOOKING',
        organizationId: reservation.organizationId,
        propertyId: propertyId,
        entityType: 'reservation',
        entityId: reservation.newReservation.id,
        idempotencyKey: `sig_booking_${reservation.newReservation.id}`,
        metadata: {
           bookingValue: totalAmount,
           isVip: false // We can check guest VIP status here later
        }
      });

      await NotificationEngine.emit({
        type: 'RESERVATION_CREATED',
        organizationId: reservation.organizationId,
        propertyId: propertyId,
        entityType: 'reservation',
        entityId: reservation.newReservation.id,
        idempotencyKey: `res_created_${reservation.newReservation.id}`,
      });
    }

    return successResponse(reservation.newReservation, 201);
  } catch (err: any) {
    console.error('[Reservations POST]', err);
    // Handle PostgreSQL exclusion constraint violation (P2004 or P2010 usually, or raw database error)
    if (err.code === 'P2010' || err.code === 'P2002' || (err.message && err.message.includes('ReservationRoom_no_overlap'))) {
      return errorResponse('CONFLICT', 'The selected room is no longer available for these dates', 409);
    }
    return errorResponse('INTERNAL_ERROR', 'Unexpected error', 500);
  }
}
