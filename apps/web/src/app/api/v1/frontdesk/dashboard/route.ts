import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { requireOrganizationContext } from "@/lib/organization-access";
import { reconcileRoomOccupancy } from '@/lib/room-occupancy';
import { getFolioBalance } from '@/lib/finance/folio-balance';
import { getNextBusinessDate, getPropertyBusinessDate, parseUtcDateOnly } from '@/lib/date-utils';
import { getPriorityScore, parseGuestAlert } from '@/lib/guest-alerts';

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const url = new URL(req.url);
    const propertyId = url.searchParams.get('propertyId');
    if (!propertyId) return errorResponse('BAD_REQUEST', 'Property ID is required', 400);
    if (!(ctx.propertyIds as string[]).includes(propertyId) && !(session.user as any).isSuperAdmin) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }

    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });

    if (!property) return errorResponse('NOT_FOUND', 'Property not found', 404);

    // The property business date is authoritative. The server clock is only
    // a fallback for properties that have not been initialized yet.
    const tz = property.timezone || 'Africa/Lagos';
    const businessDate = (property.businessDate && parseUtcDateOnly(property.businessDate))
      || getPropertyBusinessDate(tz);
    // Keep the physical room table aligned with the authoritative reservation
    // occupancy before returning dashboard and room-status figures.
    await reconcileRoomOccupancy(propertyId, businessDate);
    
    // Arrivals, departures, and walk-in defaults stay anchored to the active
    // property business date until Night Audit rolls the business day forward.
    const businessTomorrow = getNextBusinessDate(businessDate);
    const todayDateRange = { gte: businessDate, lt: businessTomorrow };

    // 2. Fetch KPIs
    const [arrivalsCount, departuresCount, inHouseCount, hardwareAgent, rooms] = await Promise.all([
      // Arrivals: checking in today
      prisma.reservation.count({
        where: { propertyId, checkIn: todayDateRange, status: 'CONFIRMED' }
      }),
      // Departures: checked-in guests whose stay expires today
      prisma.reservation.count({
        where: { propertyId, checkOut: todayDateRange, status: 'CHECKED_IN' }
      }),
      // In-House: Currently Checked In
      prisma.reservation.count({
        where: { propertyId, status: 'CHECKED_IN' }
      }),
      // Hardware Status
      prisma.hardwareAgent.findFirst({
        where: { propertyId, enabled: true },
        orderBy: { lastHeartbeat: 'desc' }
      }),
      // Room stats
      prisma.room.findMany({
        where: { propertyId, isActive: true },
        select: { status: true }
      })
    ]);

    const totalRooms = rooms.length;
    const availableRooms = rooms.filter((r: any) => ['AVAILABLE', 'CLEAN', 'INSPECTED'].includes(r.status)).length;

    let encoderStatus = 'OFFLINE';
    let encoderMessage = 'Check the front-desk hardware connection.';
    let agentName = hardwareAgent ? hardwareAgent.name : 'Windows Lock Agent';
    if (hardwareAgent && hardwareAgent.lastHeartbeat) {
      const diffSecs = (Date.now() - hardwareAgent.lastHeartbeat.getTime()) / 1000;
      if (diffSecs < 60) {
        encoderStatus = 'ONLINE';
        encoderMessage = `${agentName} · Last heartbeat: ${Math.floor(diffSecs)} seconds ago`;
      } else {
        encoderMessage = `Last seen ${Math.floor(diffSecs / 60)} minutes ago`;
      }
    }

    // 3. Fetch Detailed Arrivals List
    const arrivals = await prisma.reservation.findMany({
      where: { propertyId, checkIn: todayDateRange, status: 'CONFIRMED' },
      include: {
        primaryGuest: true,
        priorities: { select: { id: true, type: true, level: true, reason: true } },
        reservationRooms: { include: { room: { include: { roomType: true } } } },
        folios: { include: { credits: true } },
        corporateAccount: { select: { name: true, code: true } },
      }
    });

    // Keep the late-arrival queue independent from today's arrival list so an
    // authorised late arrival is not lost after its original arrival date.
    const lateArrivalReservations = await prisma.reservation.findMany({
      where: { propertyId, status: 'CONFIRMED', lateArrivalExpected: true },
      include: {
        primaryGuest: true,
        priorities: { select: { id: true, type: true, level: true, reason: true } },
        reservationRooms: { include: { room: { include: { roomType: true } } } },
        folios: { include: { credits: true } },
        corporateAccount: { select: { name: true, code: true } },
      }
    });

    // 4. Fetch Detailed Departures List
    const departures = await prisma.reservation.findMany({
      where: { propertyId, checkOut: todayDateRange, status: 'CHECKED_IN' },
      include: {
        primaryGuest: true,
        priorities: { select: { id: true, type: true, level: true, reason: true } },
        reservationRooms: { include: { room: true } },
        folios: { include: { credits: true } },
        corporateAccount: { select: { name: true, code: true } },
      }
    });

    // Payment-required reflects only charges already posted to the folio.
    // Extending a stay changes dates; Night Audit posts the added room night.
    const inHouseReservations = await prisma.reservation.findMany({
      where: { propertyId, status: 'CHECKED_IN' },
      include: {
        primaryGuest: true,
        reservationRooms: { include: { room: true } },
        folios: { include: { credits: true } },
        corporateAccount: { select: { name: true, code: true } },
      }
    });
    const departingRoomIdsToday = new Set(
      departures.flatMap((departure: any) =>
        (departure.reservationRooms || []).map((assignment: any) => assignment.room?.id).filter(Boolean),
      ),
    );

    const formatGuestList = (resList: any[]) => resList.map(res => {
      const folio = res.folios?.[0];
      const balance = folio ? getFolioBalance(folio).signedBalance : null;
      const availableCredit = folio?.credits?.reduce((sum: number, credit: any) => sum + Math.max(0, Number(credit.remainingAmount || 0)), 0) || 0;
      const assignedRoom = res.reservationRooms?.[0]?.room;
      const corporateBilling = Boolean(res.corporateAccountId || res.corporateBookingApplicationId);
      const billingLabel = corporateBilling
        ? `City Ledger · ${res.corporateAccount?.name || res.corporateAccount?.code || 'Corporate account'}`
        : null;
      const turnoverToday = res.status === 'CONFIRMED'
        && assignedRoom?.status === 'OCCUPIED'
        && departingRoomIdsToday.has(assignedRoom.id);
      
      let arrivalStatus = 'Ready';
      let arrivalColor = 'green';
      
      if (res.status === 'CHECKED_IN') {
        arrivalStatus = 'Checked In';
        arrivalColor = 'blue';
      } else if (balance !== null && balance > 0) {
        arrivalStatus = 'Payment Due';
        arrivalColor = 'yellow';
      } else if (!res.reservationRooms?.[0]?.room) {
        arrivalStatus = 'Unassigned';
        arrivalColor = 'yellow';
      } else if (res.reservationRooms[0].room.status === 'OUT_OF_ORDER' || res.reservationRooms[0].room.status === 'MAINTENANCE') {
        arrivalStatus = 'Room Issue';
        arrivalColor = 'red';
      }

      const roomStatus = turnoverToday ? 'TURNOVER_TODAY' : assignedRoom?.status || 'UNKNOWN';
      const guestAlert = parseGuestAlert(res.primaryGuest?.preferences);
      const priorities = Array.isArray(res.priorities) ? res.priorities : [];
      const priorityScore = getPriorityScore({
        isVip: res.primaryGuest?.isVip === true,
        guestAlert,
        priorities,
      });

      return {
        id: res.id,
        guestId: res.primaryGuest?.id || res.primaryGuestId || null,
        guestName: res.primaryGuest ? `${res.primaryGuest.firstName} ${res.primaryGuest.lastName}` : 'Unknown',
        guestPhone: res.primaryGuest?.phone || '',
        confirmationNumber: res.confirmationNumber,
        roomName: res.reservationRooms?.[0]?.room?.number || 'Unassigned',
        roomTypeName: res.reservationRooms?.[0]?.room?.roomType?.name || '',
        arrivalTime: property.checkInTime || '14:00', // Uses property config instead of hardcoded time
        checkOutDate: res.checkOut.toISOString(),
        checkOutTime: property.checkOutTime || '12:00',
        stayEndsToday: res.status === 'CHECKED_IN' && res.checkOut >= businessDate && res.checkOut < businessTomorrow,
        balance,
        billingLabel,
        availableCredit,
        status: res.status,
        lateArrivalExpected: res.lateArrivalExpected === true,
        isVip: res.primaryGuest?.isVip === true,
        vipLevel: res.primaryGuest?.vipLevel || null,
        guestNotes: res.primaryGuest?.notes || null,
        guestAlert,
        priorities,
        priorityScore,
        specialRequests: res.specialRequests || null,
        internalNotes: res.internalNotes || null,
        earlyCheckIn: res.earlyCheckIn === true,
        lateCheckOut: res.lateCheckOut === true,
        earlyCheckInCharge: res.earlyCheckInCharge !== null ? Number(res.earlyCheckInCharge) : null,
        lateCheckOutCharge: res.lateCheckOutCharge !== null ? Number(res.lateCheckOutCharge) : null,
        arrivalState: { label: arrivalStatus, color: arrivalColor },
        roomStatus
      };
    });

    const paymentRequired = inHouseReservations.flatMap(res => {
      const folio = res.folios?.[0];
      const availableCredit = folio?.credits?.reduce((sum: number, credit: any) => sum + Math.max(0, Number(credit.remainingAmount || 0)), 0) || 0;
      const balance = folio ? getFolioBalance(folio).signedBalance : 0;
      if (balance <= 0.01) return [];
      const room = res.reservationRooms?.[0]?.room;
      const corporateBilling = Boolean(res.corporateAccountId || res.corporateBookingApplicationId);
      return [{
        id: res.id,
        guestName: res.primaryGuest ? `${res.primaryGuest.firstName} ${res.primaryGuest.lastName}` : 'Unknown',
        guestPhone: res.primaryGuest?.phone || '',
        confirmationNumber: res.confirmationNumber,
        roomName: room?.number || 'Unassigned',
        roomStatus: room?.status || 'UNKNOWN',
        balance: folio ? Number(folio.balance || 0) : null,
        availableCredit,
        extensionNights: 0,
        extensionCharge: 0,
        amountDue: balance,
        status: res.status,
        billingLabel: corporateBilling
          ? `City Ledger · ${res.corporateAccount?.name || res.corporateAccount?.code || 'Corporate account'}`
          : null,
      }];
    });

    const [pendingRequestsCount, wakeUpDueCount, activeRoomBlocksCount] = await Promise.all([
      prisma.guestServiceRequest.count({
        where: { propertyId, isActive: true, status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] } },
      }).catch(() => 0),
      prisma.guestServiceRequest.count({
        where: {
          propertyId,
          isActive: true,
          type: 'WAKE_UP_CALL',
          status: { in: ['PENDING', 'ACKNOWLEDGED'] },
        },
      }).catch(() => 0),
      prisma.roomBlock.count({
        where: { propertyId, status: 'ACTIVE', endDate: { gte: businessDate } },
      }).catch(() => 0),
    ]);

    let unacknowledgedLogsCount = 0;
    let pinnedLogsCount = 0;
    try {
      [unacknowledgedLogsCount, pinnedLogsCount] = await Promise.all([
        prisma.frontdeskShiftLog.count({
          where: { propertyId, acknowledgedAt: null, resolvedAt: null },
        }),
        prisma.frontdeskShiftLog.count({
          where: { propertyId, isPinned: true, resolvedAt: null },
        }),
      ]);
    } catch {
      // Safe fallback until migration 20261226233000_add_frontdesk_shift_log is applied
    }

    const formattedArrivals = formatGuestList(arrivals).sort(
      (a, b) => Number(b.priorityScore || 0) - Number(a.priorityScore || 0),
    );
    const vipArrivalsCount = formattedArrivals.filter((a) => a.isVip).length;
    const priorityArrivalsCount = formattedArrivals.filter(
      (a) => a.isVip || (Array.isArray(a.priorities) && a.priorities.length > 0),
    ).length;
    const alertArrivalsCount = formattedArrivals.filter((a) => a.guestAlert?.hasAlert).length;

    return successResponse({
      property: {
        name: property.name,
      },
      businessDate: businessDate.toISOString(),
      kpis: {
        arrivals: arrivalsCount,
        departures: departuresCount,
        inHouse: inHouseCount,
        roomsAvailable: availableRooms,
        roomsTotal: totalRooms
      },
      briefing: {
        vipArrivals: vipArrivalsCount,
        priorityArrivals: priorityArrivalsCount,
        alertArrivals: alertArrivalsCount,
        pendingRequests: pendingRequestsCount,
        wakeUpsDue: wakeUpDueCount,
        unacknowledgedLogs: unacknowledgedLogsCount,
        pinnedLogs: pinnedLogsCount,
        activeRoomBlocks: activeRoomBlocksCount,
      },
      hardware: {
        status: encoderStatus,
        message: encoderMessage,
        name: agentName
      },
      arrivals: formattedArrivals,
      lateArrivals: formatGuestList(lateArrivalReservations),
      departures: formatGuestList(departures),
      paymentRequired
    });

  } catch (err) {
    console.error('[FrontDesk Dashboard GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Unexpected error', 500);
  }
}
