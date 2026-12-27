import prisma from '@hotel-pms/db';
import type { Prisma } from '@hotel-pms/db';
import { getPropertyBusinessDate, getNextBusinessDate } from '@/lib/date-utils';
import crypto from 'crypto';
import { TenantContext } from './organization-access';
import { postEventInvoiceRevenue } from './events/event-revenue-accounting';
import { computeRateBreakdown, resolveBreakdownConfig } from '@/lib/room-rate-breakdown';
import { getGuestAmenityAuditControl } from '@/lib/services/guest-amenity-service';
import { hasEntitlement } from '@/lib/auth/entitlement';

export async function getOperationalReview(ctx: TenantContext, propertyId: string) {
  if (!ctx.propertyIds.includes(propertyId)) throw new Error('FORBIDDEN');
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property) throw new Error('NOT_FOUND:Property not found');
  const businessDate = property.businessDate ?? getPropertyBusinessDate(property.timezone, new Date());

  const arrivals = await prisma.reservation.findMany({
    // An authorised late arrival is an explicit Front Desk resolution. It
    // remains CONFIRMED so the room stays reserved, but it must not be treated
    // as an unprocessed arrival blocker for Night Audit.
    where: { propertyId, checkIn: businessDate, status: 'CONFIRMED', lateArrivalExpected: false },
    select: { id: true, status: true, checkIn: true, checkOut: true, confirmationNumber: true, primaryGuestId: true, primaryGuest: { select: { firstName: true, lastName: true } }, reservationRooms: { where: { status: 'ACTIVE' }, select: { room: { select: { number: true } } } }, folios: { select: { balance: true } } }
  });

  const departures = await prisma.reservation.findMany({
    where: { propertyId, checkOut: businessDate, status: 'CHECKED_IN' },
    select: { id: true, status: true, checkIn: true, checkOut: true, confirmationNumber: true, primaryGuestId: true, primaryGuest: { select: { firstName: true, lastName: true } }, reservationRooms: { where: { status: 'ACTIVE' }, select: { room: { select: { number: true } } } }, folios: { select: { balance: true } } }
  });

  const rooms = await prisma.room.findMany({
    where: { propertyId },
    select: { id: true, number: true, status: true, housekeepingStatus: true }
  });

  const activeRoomReservations = await prisma.reservationRoom.findMany({
    where: {
      reservation: { propertyId, status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
      status: 'ACTIVE',
      roomId: { not: null },
    },
    select: { roomId: true, checkIn: true, reservation: { select: { status: true } } },
  });
  const expectedByRoom = new Map(activeRoomReservations.map((reservationRoom) => [reservationRoom.roomId!, reservationRoom]));
  const businessDateKey = businessDate.toISOString().slice(0, 10);

  const roomReconciliation = rooms.map(room => {
    const reservation = expectedByRoom.get(room.id);
    const reservationStatus = reservation?.reservation.status;
    const arrivesToday = reservation?.checkIn.toISOString().slice(0, 10) === businessDateKey;
    const expected = room.status === 'OUT_OF_ORDER'
      ? 'OOO'
      : reservationStatus === 'CHECKED_IN' ? 'OCCUPIED' : reservationStatus === 'CONFIRMED' && arrivesToday ? 'RESERVED' : 'AVAILABLE';
    
    // We only care about PMS status mismatch vs Reservation status for discrepancies.
    // Housekeeping status (e.g. INSPECTED while OCCUPIED) is operationally valid and shouldn't block audit.
    const pmsMismatch = expected !== 'OOO' && room.status !== expected && !(expected === 'AVAILABLE' && room.status === 'RESERVED');
    const issue = pmsMismatch;

    return {
      roomId: room.id,
      roomNumber: room.number,
      pmsStatus: room.status,
      hkStatus: room.housekeepingStatus,
      expected,
      issue
    };
  });

  return { arrivals, departures, roomReconciliation };
}

export async function getSystemIntegrity(ctx: TenantContext, propertyId: string) {
  if (!ctx.propertyIds.includes(propertyId)) throw new Error('FORBIDDEN');
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property) throw new Error('NOT_FOUND:Property not found');
  const businessDate = property.businessDate ?? getPropertyBusinessDate(property.timezone, new Date());

  const rawPosSessions = await prisma.posSession.findMany({
    where: { propertyId, businessDate, status: { in: ['OPEN', 'RECONCILIATION_REQUIRED'] } },
    select: {
      id: true,
      outletId: true,
      outlet: { select: { name: true } },
      status: true,
      controlStatus: true,
      bankingModel: true,
      bankType: true,
      openedBy: true,
      openedAt: true,
      openingCash: true,
      cashSales: true,
      cashRefunds: true,
      cashIn: true,
      cashOut: true,
      expectedCash: true,
      actualCash: true,
      variance: true,
      primaryOperator: { select: { firstName: true, lastName: true, employeeId: true } },
      device: { select: { name: true, identifier: true } },
      payments: {
        where: { method: 'CASH', status: { in: ['CONFIRMED', 'PAID'] } },
        select: { amount: true },
      },
      cashMovements: {
        select: { type: true, amount: true },
      },
    }
  });

  const processedPosSessions = rawPosSessions.map(session => {
    const cashSales = session.payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const movementTotal = (types: string[]) => session.cashMovements.filter((m) => types.includes(m.type)).reduce((sum, m) => sum + Number(m.amount || 0), 0);
    const calculatedExpectedCash = Number(session.openingCash || 0) + cashSales 
      + movementTotal(['CASH_IN', 'CASH_TRANSFER_IN']) 
      - movementTotal(['CASH_DROP', 'PAID_OUT', 'CASH_TRANSFER_OUT']) 
      - movementTotal(['REFUND', 'REFUND_CASH']);
      
    // Use the calculated value if the session is OPEN (where DB expectedCash might be 0/null), otherwise prefer the DB value.
    const expectedCash = session.status === 'OPEN' ? calculatedExpectedCash : Number(session.expectedCash ?? calculatedExpectedCash);
    const { payments, cashMovements, openingCash, primaryOperator, device, ...rest } = session;
    void [payments, cashMovements, openingCash];
    const openedByName = primaryOperator
      ? `${primaryOperator.firstName} ${primaryOperator.lastName}`.trim()
      : 'Unknown operator';
    return { ...rest, primaryOperator, device, openedByName, cashSales, expectedCash };
  });

  // SERVER-banking sessions that are RECONCILIATION_REQUIRED have already been submitted
  // by the waiter. The physical cash handover is handled separately. Offline sessions
  // waiting for Cloud approval are also intentionally excluded: they contain no posted
  // financial activity and must not prevent the audit that will release them.
  const openPosSessions = processedPosSessions.filter(s =>
    s.status === 'OPEN' && s.controlStatus === 'OPEN'
  );

  const rawFrontdeskSessions = await prisma.frontdeskSession.findMany({
    where: { propertyId, businessDate, status: { in: ['OPEN', 'CLOSING'] }, controlStatus: 'OPEN' },
    select: {
      id: true,
      shiftReference: true,
      status: true,
      controlStatus: true,
      openedAt: true,
      openingFloat: true,
      systemExpectedCash: true,
      staff: { select: { firstName: true, lastName: true } },
      payments: {
        where: { method: 'CASH', status: { in: ['COMPLETED', 'POSTED', 'SETTLED'] } },
        select: { amount: true }
      },
      cashMovements: {
        select: { type: true, amount: true }
      }
    },
  });

  const openFrontdeskSessions = rawFrontdeskSessions.map(session => {
    const cashReceipts = session.payments.reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const movementTotal = (types: string[]) => session.cashMovements.filter((m) => types.includes(m.type)).reduce((sum, m) => sum + Number(m.amount || 0), 0);
    
    const calculatedExpectedCash = Number(session.openingFloat || 0) + cashReceipts 
      + movementTotal(['CASH_IN', 'CASH_TRANSFER_IN'])
      - movementTotal(['REFUND', 'REFUND_CASH', 'PAID_OUT', 'CASH_DROP', 'CASH_TRANSFER_OUT']);
      
    const expectedCash = session.status === 'OPEN' ? calculatedExpectedCash : Number(session.systemExpectedCash ?? calculatedExpectedCash);
    const { payments, cashMovements, ...rest } = session;
    void [payments, cashMovements];
    const cashIn = movementTotal(['CASH_IN', 'CASH_TRANSFER_IN']);
    const cashOut = movementTotal(['REFUND', 'REFUND_CASH', 'PAID_OUT', 'CASH_DROP', 'CASH_TRANSFER_OUT']);
    return {
      ...rest,
      staffName: `${session.staff.firstName} ${session.staff.lastName}`.trim(),
      cashReceipts,
      cashIn,
      cashOut,
      expectedCash // Inject dynamically calculated expected cash
    };
  });

  // Submitted shifts are operationally closed by the cashier, but still need
  // an independent review before they are treated as fully controlled. Keep
  // this separate from open-session blockers: the auditor reviews these
  // records, but never closes the cashier's shift from the audit screen.
  const [posShiftReviews, frontdeskShiftReviews] = await Promise.all([
    prisma.posSession.findMany({
      where: { propertyId, businessDate, controlStatus: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
      select: {
        id: true, status: true, controlStatus: true, openedAt: true, closedAt: true,
        submittedAt: true, expectedCash: true, actualCash: true, variance: true,
        outlet: { select: { name: true } },
        primaryOperator: { select: { firstName: true, lastName: true } },
      },
      orderBy: { submittedAt: 'asc' },
    }),
    prisma.frontdeskSession.findMany({
      where: { propertyId, businessDate, controlStatus: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
      select: {
        id: true, status: true, controlStatus: true, openedAt: true, closedAt: true,
        submittedAt: true, systemExpectedCash: true, declaredCash: true, variance: true,
        shiftReference: true,
        staff: { select: { firstName: true, lastName: true } },
      },
      orderBy: { submittedAt: 'asc' },
    }),
  ]);

  const shiftReviews = [
    ...posShiftReviews.map(session => ({
      ...session,
      type: 'POS',
      displayName: session.outlet?.name || 'POS register',
      operatorName: session.primaryOperator ? `${session.primaryOperator.firstName} ${session.primaryOperator.lastName}`.trim() : 'Unknown operator',
      expectedCash: Number(session.expectedCash || 0),
      declaredCash: Number(session.actualCash || 0),
      variance: Number(session.variance || 0),
    })),
    ...frontdeskShiftReviews.map(session => ({
      ...session,
      type: 'FRONT_DESK',
      displayName: `Front Desk · ${session.shiftReference}`,
      operatorName: `${session.staff.firstName} ${session.staff.lastName}`.trim(),
      expectedCash: Number(session.systemExpectedCash || 0),
      declaredCash: Number(session.declaredCash || 0),
      variance: Number(session.variance || 0),
    })),
  ].sort((a, b) => new Date(a.submittedAt || a.closedAt || a.openedAt).getTime() - new Date(b.submittedAt || b.closedAt || b.openedAt).getTime());

  const syncConflicts = await prisma.syncConflict.findMany({
    where: { propertyId, status: 'PENDING' },
    include: { hotelEvent: true }
  });
  
  const financialSyncConflicts = syncConflicts.filter(c => {
    const et = c.hotelEvent?.eventType?.toUpperCase() || '';
    return et.includes('PAYMENT') || et.includes('CHARGE') || et.includes('REFUND') || c.aggregateType === 'FOLIO';
  });

  // Open POS orders — waiters must settle or void these before the day can close.
  // This is read-only from the auditor's perspective; they notify the waiter.
  const rawOpenPosOrders = await prisma.posOrder.findMany({
    where: {
      outlet: { propertyId },
      businessDate,
      paymentStatus: { not: 'PAID' },
      status: { notIn: ['VOIDED', 'CANCELLED', 'CLOSED'] },
    },
    select: {
      id: true,
      propertyId: true,
      orderNumber: true,
      displayName: true,
      tableNumber: true,
      orderType: true,
      status: true,
      paymentStatus: true,
      total: true,
      createdAt: true,
      session: { select: { id: true } },
      serverStaff: { select: { firstName: true, lastName: true } },
      outlet: { select: { name: true } },
      items: { select: { total: true, voidReason: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const openPosOrders = rawOpenPosOrders
    // Older POS_VOID sync events could zero every line without updating the
    // order header. Do not keep those stale fully-voided orders as blockers.
    .filter(o => o.items.length === 0 || o.items.some(item => !item.voidReason && Number(item.total || 0) > 0))
    .map(o => ({
    id: o.id,
    propertyId: o.propertyId,
    orderNumber: o.orderNumber,
    displayName: o.displayName,
    tableNumber: o.tableNumber,
    orderType: o.orderType,
    status: o.status,
    paymentStatus: o.paymentStatus,
    total: Number(o.total),
    outletName: o.outlet?.name ?? 'Unknown Outlet',
    waiterName: o.serverStaff
      ? `${o.serverStaff.firstName} ${o.serverStaff.lastName}`.trim()
      : 'Unknown',
    sessionId: o.session?.id ?? null,
    createdAt: o.createdAt,
    }));

  return { openPosSessions, openFrontdeskSessions, shiftReviews, syncConflicts, financialSyncConflicts, openPosOrders };
}

/**
 * Reconciles event and recurring-hall revenue for the business date and
 * exposes actionable Night Audit controls so the auditor can generate,
 * approve & issue, or reject & cancel business-day events and leases directly
 * during Night Audit.
 */
export async function getEventHallAuditControl(ctx: TenantContext, propertyId: string, auditDate?: Date) {
  if (!ctx.propertyIds.includes(propertyId)) throw new Error('FORBIDDEN');
  const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { timezone: true, businessDate: true } });
  if (!property) throw new Error('NOT_FOUND:Property not found');
  const businessDate = auditDate || property.businessDate || getPropertyBusinessDate(property.timezone, new Date());
  const nextDate = getNextBusinessDate(businessDate);
  const prevBufferDate = new Date(businessDate.getTime() - 86400000);
  const nextBufferDate = new Date(nextDate.getTime() + 86400000);

  const [dueSchedules, invoices, activeDayEvents, voidedSchedulesCount] = await Promise.all([
    prisma.leaseBillingSchedule.findMany({
      where: { dueDate: businessDate, status: 'PENDING', leaseContract: { propertyId, isActive: true } },
      select: {
        id: true,
        amount: true,
        dueDate: true,
        periodStart: true,
        periodEnd: true,
        usageCount: true,
        leaseContract: {
          select: {
            id: true,
            eventId: true,
            contactName: true,
            hall: { select: { name: true } },
            corporateAccount: { select: { name: true } },
          },
        },
      },
      orderBy: { dueDate: 'asc' },
    }),
    prisma.eventInvoice.findMany({
      where: {
        OR: [
          { propertyId, leaseBillingSchedule: { dueDate: businessDate } },
          { event: { propertyId, startDate: { gte: prevBufferDate, lt: nextBufferDate } } },
          { event: { propertyId, bookings: { some: { status: { not: 'CANCELLED' }, startTime: { gte: prevBufferDate, lt: nextBufferDate } } } } },
        ],
      },
      select: {
        id: true,
        status: true,
        workflowStatus: true,
        subTotal: true,
        totalDiscount: true,
        totalTax: true,
        totalAmount: true,
        paidAmount: true,
        currency: true,
        requestedDiscount: true,
        discountReason: true,
        rejectionReason: true,
        submittedAt: true,
        approvedAt: true,
        rejectedAt: true,
        issuedAt: true,
        createdAt: true,
        folioId: true,
        cityLedgerAccountId: true,
        event: {
          select: {
            id: true,
            name: true,
            status: true,
            contactName: true,
            startDate: true,
            endDate: true,
            recurrenceRule: true,
            guest: { select: { firstName: true, lastName: true } },
            corporateAccount: { select: { name: true } },
            bookings: {
              where: { startTime: { gte: prevBufferDate, lt: nextBufferDate } },
              select: { id: true, startTime: true, endTime: true, status: true, hall: { select: { name: true } } },
            },
          },
        },
        items: { orderBy: { id: 'asc' }, select: { id: true, description: true, category: true, quantity: true, unitPrice: true, grossAmount: true, requestedDiscount: true, discountAmount: true, taxAmount: true, totalPrice: true, discountReason: true } },
        leaseBillingSchedule: {
          select: {
            id: true,
            dueDate: true,
            periodStart: true,
            periodEnd: true,
            status: true,
            leaseContract: {
              select: {
                id: true,
                contactName: true,
                hall: { select: { name: true } },
                corporateAccount: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    prisma.event.findMany({
      where: {
        propertyId,
        status: { not: 'CANCELLED' },
        bookings: {
          some: {
            status: { not: 'CANCELLED' },
            startTime: { gte: prevBufferDate, lt: nextBufferDate },
          },
        },
      },
      select: {
        id: true,
        name: true,
        contactName: true,
        startDate: true,
        endDate: true,
        recurrenceRule: true,
        guest: { select: { firstName: true, lastName: true } },
        corporateAccount: { select: { name: true } },
        banquetPackage: { select: { name: true, basePrice: true } },
        bookings: {
          where: { status: { not: 'CANCELLED' }, startTime: { gte: prevBufferDate, lt: nextBufferDate } },
          select: {
            id: true,
            startTime: true,
            endTime: true,
            hall: { select: { name: true, rate: true } },
            equipmentBookings: { select: { quantity: true, equipment: { select: { rentalPrice: true } } } },
          },
        },
        invoices: {
          where: { status: { not: 'VOID' } },
          select: { id: true },
        },
        leaseContract: {
          select: {
            id: true,
            schedules: {
              where: {
                periodStart: { lte: businessDate },
                periodEnd: { gte: businessDate },
                status: { not: 'VOID' },
              },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    }),
    prisma.leaseBillingSchedule.count({
      where: { dueDate: businessDate, status: 'VOID', leaseContract: { propertyId } },
    }),
  ]);

  const targetDateStr = businessDate.toISOString().slice(0, 10);
  const candidateInvoiceIds = Array.from(
    new Set([
      ...invoices.map((invoice) => invoice.id),
      ...activeDayEvents.flatMap((event) => event.invoices.map((invoice) => invoice.id)),
    ]),
  );
  const scopedGenerationLogs = candidateInvoiceIds.length
    ? await prisma.auditLog.findMany({
        where: {
          propertyId,
          resource: 'EventInvoice',
          action: 'NIGHT_AUDIT_EVENT_INVOICE_GENERATED',
          resourceId: { in: candidateInvoiceIds },
        },
        select: { resourceId: true, newValue: true },
      })
    : [];
  const scopedBusinessDateByInvoiceId = new Map<string, string>();
  for (const log of scopedGenerationLogs) {
    if (!log.newValue || typeof log.newValue !== 'object' || Array.isArray(log.newValue)) continue;
    const payload = log.newValue as Record<string, unknown>;
    if (payload.scopedToBusinessDate === true && typeof payload.businessDate === 'string') {
      scopedBusinessDateByInvoiceId.set(log.resourceId, payload.businessDate.slice(0, 10));
    }
  }

  const serviceInvoices = invoices.filter((invoice) => {
    if (invoice.leaseBillingSchedule) {
      return invoice.leaseBillingSchedule.dueDate.getTime() === businessDate.getTime();
    }
    if (scopedBusinessDateByInvoiceId.has(invoice.id)) {
      return scopedBusinessDateByInvoiceId.get(invoice.id) === targetDateStr;
    }
    const eventStartsOnDate = Boolean(
      invoice.event?.startDate &&
      getPropertyBusinessDate(property.timezone, invoice.event.startDate).getTime() === businessDate.getTime(),
    );
    const hasBookingOnDate = Boolean(
      invoice.event?.bookings?.some(
        (booking) =>
          booking.status !== 'CANCELLED' &&
          getPropertyBusinessDate(property.timezone, booking.startTime).getTime() === businessDate.getTime(),
      ),
    );
    return eventStartsOnDate || hasBookingOnDate;
  });

  const nonVoidServiceInvoices = serviceInvoices.filter((invoice) => invoice.status !== 'VOID');
  const rejectedCount =
    serviceInvoices.filter((invoice) => invoice.status === 'VOID' && invoice.workflowStatus === 'REJECTED').length +
    voidedSchedulesCount;

  const invoiceIds = nonVoidServiceInvoices.map((invoice) => invoice.id);
  const [journals, folioItems] = await Promise.all([
    invoiceIds.length ? prisma.journalEntry.findMany({ where: { propertyId, reference: { in: invoiceIds.map((id) => `EVENT-INVOICE-${id}`) }, status: 'POSTED', isReversed: false }, select: { reference: true } }) : [],
    nonVoidServiceInvoices.filter((invoice) => invoice.folioId).length
      ? prisma.folioItem.findMany({ where: { folioId: { in: nonVoidServiceInvoices.map((invoice) => invoice.folioId).filter((id): id is string => Boolean(id)) }, operationId: { startsWith: 'EVENT-INV-' }, voidedAt: null }, select: { operationId: true, folioId: true } })
      : [],
  ]);
  const postedJournalIds = new Set(journals.map((journal) => journal.reference?.replace('EVENT-INVOICE-', '')));
  const postedFolioInvoiceIds = new Set(folioItems.map((item) => item.operationId?.match(/^EVENT-INV-([0-9a-f-]+)-/)?.[1]).filter(Boolean));
  const pendingBillingPeriods = dueSchedules.map((schedule) => ({
    id: schedule.id,
    eventId: schedule.leaseContract.eventId,
    amount: Number(schedule.amount),
    dueDate: schedule.dueDate,
    periodStart: schedule.periodStart,
    periodEnd: schedule.periodEnd,
    usageCount: schedule.usageCount,
    hallName: schedule.leaseContract.hall?.name || 'Hall',
    customer: schedule.leaseContract.corporateAccount?.name || schedule.leaseContract.contactName,
  }));

  const unbilledEvents = activeDayEvents
    .filter((event) => {
      if (event.leaseContract?.schedules?.length) return false;
      const hasCoveringInvoice = event.invoices.some(
        (inv) =>
          !scopedBusinessDateByInvoiceId.has(inv.id) ||
          scopedBusinessDateByInvoiceId.get(inv.id) === targetDateStr,
      );
      if (hasCoveringInvoice) return false;
      return event.bookings.some(
        (booking) => getPropertyBusinessDate(property.timezone, booking.startTime).getTime() === businessDate.getTime(),
      );
    })
    .map((event) => {
      const dayBookings = event.bookings.filter(
        (booking) => getPropertyBusinessDate(property.timezone, booking.startTime).getTime() === businessDate.getTime(),
      );
      const estimatedHall = dayBookings.reduce((sum, booking) => sum + Number(booking.hall.rate || 0), 0);
      const estimatedEquipment = dayBookings.reduce(
        (sum, booking) =>
          sum + booking.equipmentBookings.reduce((eqSum, eq) => eqSum + Number(eq.equipment.rentalPrice || 0) * eq.quantity, 0),
        0,
      );
      const estimatedFood = event.banquetPackage ? Number(event.banquetPackage.basePrice || 0) * dayBookings.length : 0;
      const customer = event.corporateAccount?.name
        || `${event.guest?.firstName || ''} ${event.guest?.lastName || ''}`.trim()
        || event.contactName;
      return {
        id: event.id,
        name: event.name,
        customer,
        startDate: dayBookings[0]?.startTime || event.startDate,
        hallNames: [...new Set(dayBookings.map((b) => b.hall.name))].join(', '),
        occurrenceCountOnDate: dayBookings.length,
        isRecurring: Boolean(event.recurrenceRule),
        estimatedAmount: estimatedHall + estimatedEquipment + estimatedFood,
      };
    });

  const awaitingApproval = nonVoidServiceInvoices.filter(
    (invoice) => ['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'REJECTED'].includes(invoice.workflowStatus) && !['ISSUED', 'PARTIAL', 'PAID'].includes(invoice.status),
  );
  const approvedAwaitingIssue = nonVoidServiceInvoices.filter(
    (invoice) => invoice.workflowStatus === 'APPROVED' && ['DRAFT', 'UNPAID'].includes(invoice.status),
  );
  const missingRevenuePosting = nonVoidServiceInvoices.filter(
    (invoice) => ['ISSUED', 'PARTIAL', 'PAID'].includes(invoice.status) && !postedJournalIds.has(invoice.id) && !postedFolioInvoiceIds.has(invoice.id),
  );
  const postedCount = nonVoidServiceInvoices.filter(
    (invoice) => ['ISSUED', 'PARTIAL', 'PAID'].includes(invoice.status) && (postedJournalIds.has(invoice.id) || postedFolioInvoiceIds.has(invoice.id)),
  ).length;
  const reviewInvoices = nonVoidServiceInvoices.map((invoice) => {
    const bookingsOnDate = (invoice.event?.bookings || []).filter(
      (booking) =>
        booking.status !== 'CANCELLED' &&
        getPropertyBusinessDate(property.timezone, booking.startTime).getTime() === businessDate.getTime(),
    );
    const isPosted = postedJournalIds.has(invoice.id) || postedFolioInvoiceIds.has(invoice.id);
    return {
      ...invoice,
      subTotal: Number(invoice.subTotal),
      totalDiscount: Number(invoice.totalDiscount),
      totalTax: Number(invoice.totalTax),
      totalAmount: Number(invoice.totalAmount),
      paidAmount: Number(invoice.paidAmount),
      requestedDiscount: Number(invoice.requestedDiscount),
      isRevenuePosted: isPosted,
      isRecurring: Boolean(invoice.leaseBillingSchedule || invoice.event?.recurrenceRule),
      bookingsOnDateCount: bookingsOnDate.length,
      hallNamesOnDate: [...new Set(bookingsOnDate.map((b) => b.hall?.name).filter(Boolean))],
      items: invoice.items.map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        grossAmount: Number(item.grossAmount),
        requestedDiscount: Number(item.requestedDiscount),
        discountAmount: Number(item.discountAmount),
        taxAmount: Number(item.taxAmount),
        totalPrice: Number(item.totalPrice),
      })),
    };
  });

  const actionRequiredCount =
    pendingBillingPeriods.length +
    unbilledEvents.length +
    awaitingApproval.length +
    approvedAwaitingIssue.length +
    missingRevenuePosting.length;

  return {
    businessDate,
    pendingBillingPeriods,
    unbilledEvents,
    awaitingApproval: awaitingApproval.map((invoice) => ({ id: invoice.id, amount: Number(invoice.totalAmount), status: invoice.workflowStatus, customer: invoice.leaseBillingSchedule?.leaseContract.corporateAccount?.name || invoice.leaseBillingSchedule?.leaseContract.contactName || invoice.event?.name || 'Event' })),
    approvedAwaitingIssue: approvedAwaitingIssue.map((invoice) => ({ id: invoice.id, amount: Number(invoice.totalAmount), customer: invoice.leaseBillingSchedule?.leaseContract.corporateAccount?.name || invoice.leaseBillingSchedule?.leaseContract.contactName || invoice.event?.name || 'Event' })),
    missingRevenuePosting: missingRevenuePosting.map((invoice) => ({ id: invoice.id, amount: Number(invoice.totalAmount), customer: invoice.leaseBillingSchedule?.leaseContract.corporateAccount?.name || invoice.leaseBillingSchedule?.leaseContract.contactName || invoice.event?.name || 'Event' })),
    reviewInvoices,
    postedCount,
    rejectedCount,
    blockers: actionRequiredCount,
    warnings: 0,
    nextDate,
  };
}

/** Recognize issued corporate event/hall invoices exactly once on service date. */
export async function postEventHallRevenueForDate(propertyId: string, userId: string, businessDate: Date) {
  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { organizationId: true, timezone: true },
  });
  if (!property) throw new Error('NOT_FOUND:Property not found');

  const invoices = await prisma.eventInvoice.findMany({
    where: {
      status: { in: ['ISSUED', 'PARTIAL', 'PAID'] },
      cityLedgerAccountId: { not: null },
      OR: [{ propertyId }, { event: { propertyId } }],
    },
    include: {
      items: true,
      event: { select: { startDate: true } },
      leaseBillingSchedule: { select: { dueDate: true } },
    },
  });

  let postedCount = 0;
  for (const invoice of invoices) {
    const serviceDate = invoice.leaseBillingSchedule
      ? invoice.leaseBillingSchedule.dueDate
      : invoice.event?.startDate
        ? getPropertyBusinessDate(property.timezone, invoice.event.startDate)
        : null;
    if (!serviceDate || serviceDate.getTime() !== businessDate.getTime()) continue;

    const posted = await prisma.$transaction(async (tx) => postEventInvoiceRevenue(tx, {
      propertyId,
      organizationId: property.organizationId,
      userId,
      entryDate: serviceDate,
      invoice,
    }), { timeout: 30000 });
    if (posted) postedCount += 1;
  }
  return { postedCount };
}

/** Submit due draft event/hall invoices for review without approving or issuing them. */
export async function submitDueEventInvoicesForReview(propertyId: string, userId: string, businessDate: Date) {
  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { organizationId: true, timezone: true },
  });
  if (!property) throw new Error('NOT_FOUND:Property not found');

  const invoices = await prisma.eventInvoice.findMany({
    where: {
      workflowStatus: 'DRAFT',
      status: { notIn: ['VOID', 'PAID'] },
      OR: [{ propertyId }, { event: { propertyId } }],
    },
    select: {
      id: true,
      event: { select: { startDate: true } },
      leaseBillingSchedule: { select: { dueDate: true } },
    },
  });

  let submittedCount = 0;
  for (const invoice of invoices) {
    const serviceDate = invoice.leaseBillingSchedule
      ? invoice.leaseBillingSchedule.dueDate
      : invoice.event?.startDate
        ? getPropertyBusinessDate(property.timezone, invoice.event.startDate)
        : null;
    if (!serviceDate || serviceDate.getTime() !== businessDate.getTime()) continue;

    await prisma.$transaction(async (tx) => {
      const current = await tx.eventInvoice.findUnique({
        where: { id: invoice.id },
        select: { workflowStatus: true, status: true, submittedBy: true, submittedAt: true, version: true },
      });
      if (!current || current.workflowStatus !== 'DRAFT' || ['VOID', 'PAID'].includes(current.status)) return;

      await tx.eventInvoice.update({
        where: { id: invoice.id },
        data: {
          workflowStatus: 'SUBMITTED',
          submittedBy: userId,
          submittedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: property.organizationId,
          propertyId,
          userId,
          action: 'EVENT_INVOICE_AUTO_SUBMITTED_FOR_REVIEW',
          resource: 'EventInvoice',
          resourceId: invoice.id,
          previousValue: { workflowStatus: current.workflowStatus },
          newValue: { workflowStatus: 'SUBMITTED', source: 'NIGHT_AUDIT' },
          requestId: crypto.randomUUID(),
        },
      });
      submittedCount += 1;
    });
  }
  return { submittedCount };
}

export async function getFinancialAudit(ctx: TenantContext, propertyId: string) {
  if (!ctx.propertyIds.includes(propertyId)) throw new Error('FORBIDDEN');
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property) throw new Error('NOT_FOUND:Property not found');
  const professionalOperationsEnabled = await hasEntitlement(property.organizationId, 'MODULE_OPERATIONS', propertyId);
  const businessDate = property.businessDate ?? getPropertyBusinessDate(property.timezone, new Date());

  const openFolios = await prisma.folio.findMany({
    where: { propertyId, status: 'OPEN', balance: { not: 0 } },
    select: { 
      id: true, 
      folioNumber: true,
      balance: true, 
      reservationId: true, 
      reservation: { 
        select: { 
          confirmationNumber: true,
          primaryGuest: { select: { firstName: true, lastName: true } },
          reservationRooms: { select: { room: { select: { number: true } } }, take: 1 }
        } 
      },
      items: {
        // Only future-dated lines are needed to calculate the current
        // consumed balance. Loading the complete folio history here made the
        // status endpoint grow with every stay and eventually hit the proxy
        // timeout in production.
        where: { businessDate: { gt: businessDate } },
        select: {
          amount: true,
          businessDate: true,
          type: true
        }
      }
    }
  });

  // Flag folios whose balance exceeds the property-configured threshold.
  // Configurable via Property.nightAuditHighBalanceThreshold (default: 1,000,000).
  const highBalanceThreshold = Number(property.nightAuditHighBalanceThreshold ?? 1000000);
  
  const highBalances = openFolios
    .map(f => {
      // Calculate consumed balance to avoid flagging guests for future room charges
      // Start with the full ledger balance
      let currentBalance = Number(f.balance);
      
      // Subtract any charges that are posted for future dates (after today's audit date)
      for (const item of f.items) {
        if (item.businessDate > businessDate) {
          if (item.type === 'CHARGE' || item.type === 'TAX') {
            currentBalance -= Number(item.amount);
          } else if (item.type === 'DISCOUNT') {
            currentBalance += Number(item.amount);
          }
        }
      }
      
      return {
        ...f,
        balance: currentBalance, // Override the display balance
        creditLimit: highBalanceThreshold
      };
    })
    .filter(f => f.balance > highBalanceThreshold);


  const roomCharges = await prisma.folioItem.findMany({
    where: { 
      folio: { propertyId }, 
      type: 'CHARGE', 
      // Night Audit posts room revenue with source ROOM_CHARGE. Keep the review
      // query aligned with the posting service so rate variance analysis
      // actually sees the charges generated by the audit.
      source: { in: ['ROOM_CHARGE', 'DAY_USE_ROOM_CHARGE'] },
      businessDate 
    },
    select: {
      unitAmount: true,
      baseAmount: true,
      folio: {
        select: {
          reservationId: true,
          reservation: { select: { primaryGuest: { select: { firstName: true, lastName: true } } } },
        },
      },
    },
  });
  
  const rateVariances = roomCharges.filter(charge => Number(charge.unitAmount) !== Number(charge.baseAmount));

  // Fetch pending discount approvals for checked-in reservations
  // so the Night Auditor can review and approve them before running the audit
  const pendingDiscounts = await prisma.approvalRequest.findMany({
    where: {
      propertyId,
      type: 'DISCOUNT',
      status: 'PENDING',
    },
    select: {
      id: true,
      reason: true,
      createdAt: true,
      requestedAt: true,
      details: true,
      snapshot: true,
      amount: true,
      currency: true,
      requestedBy: true,
      reviewedBy: true,
      reviewedAt: true,
      acknowledgedByStaffId: true,
      acknowledgedAt: true,
    }
  });

  // Unresolved emergency City Ledger transfers are hard blockers. They must
  // be posted or otherwise resolved before the business date can close.
  const pendingApprovalWhere: Prisma.ApprovalRequestWhereInput = {
    propertyId,
    OR: [
      { status: 'PENDING' },
      { status: 'APPROVED', executionStatus: { in: ['NOT_APPLIED', 'APPLYING', 'FAILED'] } },
    ],
  };
  const [pendingCityLedgerApprovals, pendingGuestFolioTransfers, pendingGuestCreditApplications, pendingReinstatementApprovals, pendingStayTimingConcessions, pendingGuestServiceConcessions, pendingGuestAlertChanges] = await Promise.all([
    prisma.approvalRequest.findMany({
    where: {
      type: 'SKIPPER_CHECKOUT',
      ...pendingApprovalWhere,
    },
    orderBy: { createdAt: 'asc' },
    take: 200,
    }),
    prisma.approvalRequest.findMany({ where: { ...pendingApprovalWhere, type: 'GUEST_FOLIO_TRANSFER' }, orderBy: { createdAt: 'asc' }, take: 200 }),
    prisma.approvalRequest.findMany({ where: { ...pendingApprovalWhere, type: 'GUEST_CREDIT_APPLICATION' }, orderBy: { createdAt: 'asc' }, take: 200 }),
    prisma.approvalRequest.findMany({ where: { propertyId, type: 'RESERVATION_REINSTATEMENT', status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200 }),
    prisma.approvalRequest.findMany({ where: { propertyId, type: 'STAY_TIMING_CONCESSION', status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200 }),
    prisma.approvalRequest.findMany({ where: { propertyId, type: 'GUEST_SERVICE_CONCESSION', status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200 }),
    prisma.approvalRequest.findMany({ where: { propertyId, type: 'GUEST_ALERT_CHANGE', status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200 }),
  ]);

  // ApprovalRequest intentionally stores staff IDs and an immutable JSON
  // snapshot rather than hard relations. Resolve those IDs here so the audit
  // screen shows accountable names and the actual reservation context.
  const jsonRecord = (value: Prisma.JsonValue | null): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const approvalSnapshot = (approval: typeof pendingDiscounts[number]) => {
    return {
      details: jsonRecord(approval.details),
      snapshot: jsonRecord(approval.snapshot),
    };
  };
  const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const firstString = (...values: unknown[]): string | null =>
    values.find((value): value is string => typeof value === 'string' && value.length > 0) ?? null;
  const reservationRoomIds = pendingDiscounts
    .map((approval) => {
      const { details, snapshot } = approvalSnapshot(approval);
      return snapshot.reservationRoomId || details.reservationRoomId;
    })
    .filter(isUuid);
  const approvalRooms = await prisma.reservationRoom.findMany({
    where: { id: { in: reservationRoomIds }, reservation: { propertyId } },
    select: {
      id: true,
      checkIn: true,
      checkOut: true,
      rateAmount: true,
      currency: true,
      discountType: true,
      discountAmount: true,
      discountPercent: true,
      discountReason: true,
      room: { select: { number: true, roomType: { select: { name: true } } } },
      reservation: {
        select: {
          confirmationNumber: true,
          primaryGuest: { select: { firstName: true, lastName: true } },
          corporateAccount: { select: { name: true, code: true } },
        },
      },
    },
  });
  const approvalRoomById = new Map(approvalRooms.map((room) => [room.id, room]));
  const staffIds = Array.from(new Set(pendingDiscounts.flatMap((approval) => {
    const { details, snapshot } = approvalSnapshot(approval);
    return [approval.requestedBy, approval.reviewedBy, approval.acknowledgedByStaffId, details.acknowledgedBy, details.acknowledgedById, details.acknowledgedByStaffId, snapshot.acknowledgedBy, snapshot.acknowledgedById, snapshot.acknowledgedByStaffId]
      .filter(isUuid);
  })));
  const approvalStaff = await prisma.staff.findMany({
    where: { id: { in: staffIds } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const staffById = new Map(approvalStaff.map((staff) => [staff.id, staff]));
  const staffName = (id: string | null | undefined) => {
    if (!id) return null;
    const staff = staffById.get(id);
    return staff ? `${staff.firstName} ${staff.lastName}`.trim() : null;
  };
  const enrichedPendingDiscounts = pendingDiscounts.map((approval) => {
    const { details, snapshot } = approvalSnapshot(approval);
    const reservationRoomId = firstString(snapshot.reservationRoomId, details.reservationRoomId);
    const room = typeof reservationRoomId === 'string' ? approvalRoomById.get(reservationRoomId) : undefined;
    const acknowledgedById = firstString(
      approval.acknowledgedByStaffId,
      details.acknowledgedBy,
      details.acknowledgedById,
      details.acknowledgedByStaffId,
      snapshot.acknowledgedBy,
      snapshot.acknowledgedById,
      snapshot.acknowledgedByStaffId,
    );
    return {
      ...approval,
      requester: staffById.get(approval.requestedBy) || null,
      requestedByName: staffName(approval.requestedBy) || approval.requestedBy,
      acknowledgedByName: staffName(acknowledgedById) || (typeof acknowledgedById === 'string' ? acknowledgedById : null),
      reservationRoomId,
      reservationRoom: room || null,
      roomStatus: room ? 'READY' : 'WAITING_FOR_RESERVATION_ROOM',
    };
  }).filter((approval) => approval.roomStatus === 'READY');

  // Build the exact room-charge proposal shown to the auditor before posting.
  // Keep this aligned with executeNightAudit's eligibility and concession rules.
  const previewReservations = await prisma.reservation.findMany({
    where: {
      propertyId,
      status: 'CHECKED_IN',
      reservationRooms: { some: { status: 'ACTIVE', checkIn: { lte: businessDate }, checkOut: { gt: businessDate } } },
    },
    select: {
      id: true,
      confirmationNumber: true,
      adults: true,
      children: true,
      primaryGuest: { select: { firstName: true, lastName: true } },
      reservationRooms: {
        where: { status: 'ACTIVE' },
        select: {
          id: true,
          rateAmount: true,
          currency: true,
          discountType: true,
          discountAmount: true,
          discountPercent: true,
          discountReason: true,
          discountApprovalId: true,
          room: { select: { number: true, roomType: { select: { name: true } } } },
        },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      },
      folios: { where: { type: { in: ['MAIN', 'ROOM', 'CITY_LEDGER'] }, status: 'OPEN' }, select: { id: true } },
      corporateAccount: { select: { ratePlan: { select: { includeFoodAllocation: true } } } },
    },
  });
  const previewApprovalIds = previewReservations.flatMap((reservation) =>
    reservation.reservationRooms
      .map((room) => room.discountApprovalId)
      .filter((id): id is string => Boolean(id)),
  );
  const previewApprovals = previewApprovalIds.length
    ? await prisma.approvalRequest.findMany({ where: { id: { in: previewApprovalIds.map((id) => id.startsWith('PENDING:') ? id.slice(8) : id) } }, select: { id: true, status: true } })
    : [];
  const previewApprovalStatus = new Map(previewApprovals.map((approval) => [approval.id, approval.status]));
  const previewChargeKeys = previewReservations.map((reservation) => `ROOM_CHARGE_${reservation.id}_${businessDate.toISOString().slice(0, 10)}`);
  const existingPreviewCharges = previewChargeKeys.length
    ? await prisma.folioItem.findMany({ where: { operationId: { in: previewChargeKeys } }, select: { operationId: true } })
    : [];
  const existingPreviewKeys = new Set(existingPreviewCharges.map((item) => item.operationId));
  const pendingNightAuditPostings = previewReservations.flatMap((reservation) => {
    const room = reservation.reservationRooms[0];
    const operationId = `ROOM_CHARGE_${reservation.id}_${businessDate.toISOString().slice(0, 10)}`;
    if (!room || !reservation.folios[0] || existingPreviewKeys.has(operationId)) return [];
    const gross = Number(room.rateAmount || 0);
    const approvalId = room.discountApprovalId ? (room.discountApprovalId.startsWith('PENDING:') ? room.discountApprovalId.slice(8) : room.discountApprovalId) : null;
    const approvalApproved = approvalId ? previewApprovalStatus.get(approvalId) === 'APPROVED' : false;
    let discount = 0;
    if (approvalApproved && room.discountType === 'FIXED_AMOUNT') discount = Math.min(gross, Number(room.discountAmount || 0));
    if (approvalApproved && room.discountType === 'PERCENTAGE') discount = Math.min(gross, gross * Number(room.discountPercent || 0) / 100);

    // Match executeNightAudit: the original gross is decomposed and any
    // approved concession is posted separately as a contra-revenue line.
    const effectiveGross = discount > 0 ? gross : Math.max(0, gross - discount);
    const settings = property.settings && typeof property.settings === 'object' && !Array.isArray(property.settings)
      ? property.settings as Prisma.JsonObject
      : null;
    const savedBreakdownConfig = resolveBreakdownConfig(settings);
    const breakdownConfig = {
      ...savedBreakdownConfig,
      enabled: savedBreakdownConfig.enabled && professionalOperationsEnabled,
    };
    // Only a linked corporate account makes this a corporate stay. A
    // reservation can use a rate plan labelled CORPORATE while still having
    // a normal room folio; that must not suppress complimentary food.
    const corporateRatePlan = reservation.corporateAccount?.ratePlan || null;
    const corporateFoodAllocationOverride = corporateRatePlan
      ? Boolean(corporateRatePlan.includeFoodAllocation)
      : null;

    const rateBreakdown = computeRateBreakdown({
      grossRate: effectiveGross,
      config: breakdownConfig,
      hasApprovedDiscount: discount > 0,
      corporateFoodAllocationOverride,
    });

    return [{
      id: reservation.id,
      operationId,
      roomNumber: room.room?.number || '—',
      roomType: room.room?.roomType?.name || null,
      guestName: `${reservation.primaryGuest?.firstName || ''} ${reservation.primaryGuest?.lastName || ''}`.trim() || 'Guest',
      guestCount: Math.max(1, Number(reservation.adults || 0) + Number(reservation.children || 0)),
      confirmationNumber: reservation.confirmationNumber,
      currency: room.currency || property.baseCurrency || 'NGN',
      grossAmount: gross,
      discountAmount: discount,
      netAmount: effectiveGross,
      amount: effectiveGross,
      discountType: discount > 0 ? room.discountType : null,
      discountReason: discount > 0 ? room.discountReason : null,
      rateBreakdown,
    }];
  });

  // Fetch unverified Complimentary transactions for the business date
  // These are hard blockers for the Night Audit.
  const unverifiedComplimentary = await prisma.complimentaryRecord.findMany({
    where: {
      propertyId,
      businessDate,
      status: { in: ['PENDING_NIGHT_AUDIT', 'UNRESOLVED'] }
    },
    include: {
      operator: { select: { firstName: true, lastName: true } },
      approver: { select: { firstName: true, lastName: true } },
      acknowledgedBy: { select: { firstName: true, lastName: true } },
      staff: { select: { firstName: true, lastName: true } }
    }
  });

  const complimentaryRoomIds = unverifiedComplimentary
    .map((record) => record.roomId)
    .filter((id): id is string => Boolean(id));
  const complimentaryRooms = await prisma.reservationRoom.findMany({
    where: { roomId: { in: complimentaryRoomIds }, reservation: { propertyId } },
    orderBy: { createdAt: 'desc' },
    select: {
      roomId: true,
      checkIn: true,
      checkOut: true,
      room: { select: { number: true, roomType: { select: { name: true } } } },
      reservation: {
        select: {
          confirmationNumber: true,
          primaryGuest: { select: { firstName: true, lastName: true } },
          corporateAccount: { select: { name: true, code: true } },
        },
      },
    },
  });
  const complimentaryRoomById = new Map<string, typeof complimentaryRooms[number]>();
  for (const room of complimentaryRooms) {
    if (room.roomId && !complimentaryRoomById.has(room.roomId)) complimentaryRoomById.set(room.roomId, room);
  }
  const complimentaryAcknowledgers = await prisma.staff.findMany({
    where: {
      id: {
        in: unverifiedComplimentary.flatMap((record) => {
          if (record.acknowledgedByStaffId) return [record.acknowledgedByStaffId];
          if (!record.notes) return [];
          try {
            const notes = JSON.parse(record.notes) as Record<string, unknown>;
            return typeof notes.acknowledgedByStaffId === 'string' ? [notes.acknowledgedByStaffId] : [];
          } catch { return []; }
        }),
      },
    },
    select: { id: true, firstName: true, lastName: true },
  });
  const complimentaryAcknowledgersById = new Map(complimentaryAcknowledgers.map((staff) => [staff.id, staff]));
  const enrichedComplimentary = unverifiedComplimentary.map((record) => {
    let acknowledgedByStaffId: string | null = record.acknowledgedByStaffId;
    if (!acknowledgedByStaffId && record.notes) {
      try { acknowledgedByStaffId = (JSON.parse(record.notes) as Record<string, unknown>).acknowledgedByStaffId as string || null; } catch { /* legacy notes */ }
    }
    const acknowledgedBy = record.acknowledgedBy || (acknowledgedByStaffId ? complimentaryAcknowledgersById.get(acknowledgedByStaffId) : null);
    return {
      ...record,
      reservationRoom: record.roomId ? complimentaryRoomById.get(record.roomId) || null : null,
      requestedByName: record.operator ? `${record.operator.firstName} ${record.operator.lastName}`.trim() : record.operatorId,
      acknowledgedByName: acknowledgedBy ? `${acknowledgedBy.firstName} ${acknowledgedBy.lastName}`.trim() : acknowledgedByStaffId,
    };
  });

  // A legacy/front-desk path can mark a reservation room as COMPLIMENTARY
  // without creating its control record. Surface that orphaned concession in
  // the wizard instead of allowing the room-charge stage to fail with an
  // unexplained reservation error.
  const complimentaryRoomReservations = await prisma.reservationRoom.findMany({
    where: {
      discountType: 'COMPLIMENTARY',
      status: 'ACTIVE',
      checkIn: { lte: businessDate },
      checkOut: { gt: businessDate },
      reservation: { propertyId },
    },
    select: {
      id: true,
      roomId: true,
      rateAmount: true,
      currency: true,
      discountReason: true,
      reservation: {
        select: {
          id: true,
          confirmationNumber: true,
          createdBy: true,
          primaryGuest: { select: { id: true, firstName: true, lastName: true } },
        },
      },
      room: { select: { number: true } },
    },
  });
  const representedComplimentaryRecords = await prisma.complimentaryRecord.findMany({
    // Complimentary approval belongs to the reservation/guest's concession,
    // not to each physical room-night. Any existing non-reversed record
    // represents the concession; counting only verified records would also
    // add a synthetic missing-approval entry for a pending offline record.
    // Keep this scoped by guest because the same room can be reused later.
    where: {
      propertyId,
      roomId: { not: null },
      guestId: { not: null },
      status: { not: 'REVERSED' },
    },
    select: { roomId: true, guestId: true },
  });
  const representedComplimentaryRooms = new Set(
    representedComplimentaryRecords
      .map((record) => record.roomId && record.guestId ? `${record.roomId}:${record.guestId}` : null)
      .filter((key): key is string => Boolean(key)),
  );
  const missingComplimentaryRecords = complimentaryRoomReservations
    .filter((room) => {
      const representationKey = room.roomId && room.reservation.primaryGuest?.id
        ? `${room.roomId}:${room.reservation.primaryGuest.id}`
        : null;
      return Boolean(representationKey && !representedComplimentaryRooms.has(representationKey));
    })
    .map((room) => ({
      id: `MISSING_COMP_${room.id}`,
      isMissingApproval: true,
      propertyId,
      businessDate,
      reference: `COMP_MISSING_${room.id}`,
      sourceModule: 'FRONT_DESK',
      roomId: room.roomId,
      guestId: room.reservation.primaryGuest?.id || null,
      grossAmount: room.rateAmount,
      complAmount: room.rateAmount,
      netAmount: 0,
      complType: 'FULL',
      reason: room.discountReason || 'Complimentary reservation requires review',
      operatorId: room.reservation.createdBy,
      status: 'PENDING_NIGHT_AUDIT',
      operator: null,
      approver: null,
      acknowledgedBy: null,
      staff: null,
      reservationRoom: {
        roomId: room.roomId,
        room: room.room,
        reservation: {
          confirmationNumber: room.reservation.confirmationNumber,
          primaryGuest: room.reservation.primaryGuest,
        },
      },
      requestedByName: room.reservation.createdBy || 'Reservation operator',
      acknowledgedByName: null,
      reservationRoomId: room.id,
      reservationId: room.reservation.id,
      currency: room.currency,
    }));

  // Fetch unverified Check-In Bypasses
  // These represent unresolved financial exceptions where check-in occurred without deposit.
  const pendingCheckInBypasses = await prisma.checkInBypass.findMany({
    where: {
      propertyId,
      status: { in: ['PENDING', 'REJECTED'] }
    },
    include: {
      operator: { select: { firstName: true, lastName: true } },
      acknowledgedBy: { select: { firstName: true, lastName: true } },
      reservation: { select: { confirmationNumber: true, primaryGuest: { select: { firstName: true, lastName: true } }, folios: { select: { balance: true } } } }
    }
  });

  const eventHall = await getEventHallAuditControl(ctx, propertyId, businessDate);
  const guestAmenity = await getGuestAmenityAuditControl(propertyId, businessDate);
  // Payment corrections are unresolved financial controls until an eligible
  // reviewer approves or rejects them. Include the original payment context
  // so the Night Audit wizard can review the request without a second queue.
  const paymentCorrectionsRaw = await prisma.paymentCorrection.findMany({
    where: { propertyId, status: 'REQUESTED' },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });
  const correctionPaymentIds = paymentCorrectionsRaw.map((correction) => correction.originalPaymentId);
  const correctionPayments = correctionPaymentIds.length
    ? await prisma.payment.findMany({
        where: { id: { in: correctionPaymentIds } },
        select: {
          id: true, amount: true, currency: true, method: true, reference: true,
          reservation: {
            select: {
              confirmationNumber: true,
              primaryGuest: { select: { firstName: true, lastName: true } },
              reservationRooms: { where: { status: { not: 'CANCELLED' } }, select: { room: { select: { number: true } } }, take: 1 },
            },
          },
        },
      })
    : [];
  const correctionPaymentById = new Map(correctionPayments.map((payment) => [payment.id, payment]));
  const paymentCorrections = paymentCorrectionsRaw.map((correction) => ({
    ...correction,
    amount: Number(correction.amount),
    correctedAmount: Number(correction.correctedAmount),
    originalPayment: correctionPaymentById.get(correction.originalPaymentId) || null,
  }));

  // Emergency browser check-ins/check-outs complete the cloud operation but
  // must remain visible to Night Audit until the auditor authorises the
  // physical card work (or rejects the exception).
  const emergencyFrontdeskOperations = await prisma.frontdeskEmergencyOperation.findMany({
    where: {
      propertyId,
      // Rejected checkouts are routed to the Accountant/Finance approval center.
      // Night Audit should not receive the reopen decision a second time.
      status: { in: ['PENDING_NIGHT_AUDIT_REVIEW', 'CLOUD_COMPLETED_HARDWARE_PENDING'] },
      businessDate,
    },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });

  return { openFolios, highBalances, rateVariances, pendingDiscounts: enrichedPendingDiscounts, pendingCityLedgerApprovals, pendingGuestFolioTransfers, pendingGuestCreditApplications, pendingReinstatementApprovals, pendingStayTimingConcessions, pendingGuestServiceConcessions, pendingGuestAlertChanges, pendingNightAuditPostings, unverifiedComplimentary: [...enrichedComplimentary, ...missingComplimentaryRecords], pendingCheckInBypasses, paymentCorrections, emergencyFrontdeskOperations, eventHall, guestAmenity };
}

export async function getCashReconciliation(ctx: TenantContext, propertyId: string) {
  if (!ctx.propertyIds.includes(propertyId)) throw new Error('FORBIDDEN');
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property) throw new Error('NOT_FOUND:Property not found');
  
  const businessDate = property.businessDate ?? getPropertyBusinessDate(property.timezone);
  const nextBusinessDate = getNextBusinessDate(businessDate);
  const [cashHandovers, bankDeposits, unverifiedPayments, unverifiedPosPayments] = await Promise.all([
    prisma.cashHandover.findMany({
      where: { propertyId, handedOverAt: { gte: businessDate, lt: nextBusinessDate }, status: 'PENDING' },
      select: { id: true, amount: true, handedOverAt: true, status: true, handedOverBy: { select: { firstName: true, lastName: true } } },
    }),
    prisma.bankDeposit.findMany({
      where: {
        propertyId,
        status: { notIn: ['RECONCILED', 'DEPOSITED'] },
        OR: [
          { depositDate: { gte: businessDate, lt: nextBusinessDate } },
          { depositDate: null, createdAt: { gte: businessDate, lt: nextBusinessDate } },
        ],
      },
    }),
    prisma.payment.findMany({
    where: {
      propertyId,
      method: { in: ['BANK_TRANSFER', 'POS'] },
      verificationStatus: 'UNVERIFIED',
      OR: [
        { originalBusinessDate: businessDate },
        { originalBusinessDate: null, createdAt: { gte: businessDate, lt: nextBusinessDate } },
      ],
    },
    select: {
      id: true, amount: true, currency: true, method: true, reference: true,
      createdAt: true, verificationStatus: true,
      folio: {
        select: {
          folioNumber: true,
          reservation: {
            select: {
              primaryGuest: { select: { firstName: true, lastName: true } },
              reservationRooms: {
                select: { room: { select: { number: true } } },
              },
            }
          }
        }
      },
      frontdeskSession: {
        select: {
          shiftReference: true,
          staff: { select: { firstName: true, lastName: true } }
        }
      },
    },
    }),
    prisma.posPayment.findMany({
    where: {
      method: { in: ['BANK_TRANSFER', 'POS'] },
      verificationStatus: 'UNVERIFIED',
      businessDate: businessDate,
      order: { outlet: { propertyId } }
    },
    select: {
      id: true, amount: true, currency: true, method: true, reference: true,
      createdAt: true, verificationStatus: true,
      order: {
        select: {
          id: true,
          outlet: { select: { name: true } },
          folio: {
            select: {
              folioNumber: true,
              reservation: {
                select: {
                  primaryGuest: { select: { firstName: true, lastName: true } },
                  reservationRooms: {
                    select: { room: { select: { number: true } } },
                  },
                },
              },
            },
          },
        }
      },
      session: { select: { id: true } },
    },
    }),
  ]);

  return { 
    cashHandovers, 
    bankDeposits, 
    unverifiedTransactions: [...unverifiedPayments, ...unverifiedPosPayments],
    tolerance: property.cashVarianceNightAuditTolerance 
  };
}

export async function getFnbControl(ctx: TenantContext, propertyId: string) {
  if (!ctx.propertyIds.includes(propertyId)) throw new Error('FORBIDDEN');
  const property = await prisma.property.findUnique({ where: { id: propertyId } });
  if (!property) throw new Error('NOT_FOUND:Property not found');
  const businessDate = property.businessDate ?? getPropertyBusinessDate(property.timezone, new Date());

  const rawOrders = await prisma.posOrder.findMany({
    where: { propertyId, businessDate, status: { notIn: ['VOIDED', 'CANCELLED'] } },
    select: {
      id: true, subtotal: true, total: true, status: true, paymentStatus: true,
      outlet: { select: { id: true, name: true } },
      serverStaff: { select: { firstName: true, lastName: true } },
      items: { select: { total: true, voidReason: true } },
      payments: { select: { amount: true, method: true, status: true } },
    },
  });

  // Payment settlement is authoritative for this control. Older/offline POS
  // writes can persist a paid order with a stale SUBMITTED/IN_SERVICE header;
  // those orders must not block Night Audit or disappear from revenue totals.
  const isSettledOrder = (order: typeof rawOrders[number]) =>
    order.paymentStatus === 'PAID' &&
    order.payments.some((payment) => ['PAID', 'CONFIRMED'].includes(String(payment.status)));
  const settledOrders = rawOrders.filter(isSettledOrder);
  const openOrders = rawOrders.filter(o =>
    (o.status !== 'CLOSED' || !isSettledOrder(o))
    && (o.items.length === 0 || o.items.some(item => !item.voidReason && Number(item.total || 0) > 0))
  );
  
  const rawSessions = await prisma.posSession.findMany({
    where: { propertyId, businessDate },
    select: { id: true, outletId: true, status: true, openingCash: true, expectedCash: true, actualCash: true, variance: true, openedAt: true, closedAt: true, outlet: { select: { name: true } }, primaryOperator: { select: { firstName: true, lastName: true } }, device: { select: { name: true } } },
  });

  // RECONCILIATION_REQUIRED sessions have already been submitted by the cashier
  // and are handled through cashier reconciliation, not by the auditor.
  const openSessions = rawSessions.filter(s => s.status === 'OPEN');
  
  const voids = await prisma.posVoid.findMany({
    where: { businessDate, order: { propertyId } },
    select: { id: true, authorizerId: true, order: { select: { id: true, orderNumber: true, outlet: { select: { id: true, name: true } } } } },
  });
  const unreviewedVoids = voids.filter(v => !v.authorizerId);

  const discounts = await prisma.posDiscount.findMany({
    where: { businessDate, order: { propertyId } },
    select: { id: true, amount: true, order: { select: { id: true, orderNumber: true, outlet: { select: { id: true, name: true } } } } },
  });

  const payments = await prisma.posPayment.findMany({
    where: { businessDate, order: { propertyId }, status: { in: ['PAID', 'CONFIRMED', 'REFUNDED'] } },
    select: { id: true, amount: true, method: true, status: true, order: { select: { id: true, orderNumber: true, outlet: { select: { id: true, name: true } } } } },
  });

  const comps = payments.filter(p => p.method === 'COMPLIMENTARY' && ['PAID', 'CONFIRMED'].includes(String(p.status)));
  const refunds = payments.filter(p => p.status === 'REFUNDED');
  const collectedPayments = payments.filter(p => p.status === 'PAID' || p.status === 'CONFIRMED');

  const settledOrderIds = new Set(settledOrders.map((order) => order.id));
  const grossSales = settledOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0);
  const totalDiscounts = discounts.filter((discount) => settledOrderIds.has(discount.order.id)).reduce((sum, d) => sum + Number(d.amount || 0), 0);
  
  const outlets = Array.from(new Set(rawOrders.map(o => o.outlet.id))).map(outletId => {
    const oOrders = settledOrders.filter(o => o.outlet.id === outletId);
    const outletName = rawOrders.find((order) => order.outlet.id === outletId)?.outlet.name || 'Unknown Outlet';
    const oDiscounts = discounts.filter(d => settledOrderIds.has(d.order.id) && d.order.outlet.id === outletId);
    const oPayments = collectedPayments.filter(p => settledOrderIds.has(p.order.id) && p.order.outlet.id === outletId);
    const oComps = comps.filter(p => settledOrderIds.has(p.order.id) && p.order.outlet.id === outletId);
    const oSessions = rawSessions.filter(s => s.outletId === outletId);
    const variance = oSessions.reduce((sum, s) => sum + Number(s.variance || 0), 0);

    return {
      outletId,
      name: outletName,
      orders: oOrders.length,
      gross: oOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0),
      discounts: oDiscounts.reduce((sum, d) => sum + Number(d.amount || 0), 0),
      comps: oComps.reduce((sum, c) => sum + Number(c.amount || 0), 0),
      net: oOrders.reduce((sum, o) => {
        const complimentary = o.payments
          .filter((payment) => payment.method === 'COMPLIMENTARY' && ['PAID', 'CONFIRMED'].includes(String(payment.status)))
          .reduce((paymentSum, payment) => paymentSum + Number(payment.amount || 0), 0);
        return sum + Math.max(0, Number(o.total || 0) - complimentary);
      }, 0),
      payments: oPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0),
      variance
    };
  });

  const totalComps = comps.reduce((sum, c) => sum + Number(c.amount || 0), 0);
  const netRevenue = settledOrders.reduce((sum, o) => {
    const complimentary = o.payments
      .filter((payment) => payment.method === 'COMPLIMENTARY' && ['PAID', 'CONFIRMED'].includes(String(payment.status)))
      .reduce((paymentSum, payment) => paymentSum + Number(payment.amount || 0), 0);
    return sum + Math.max(0, Number(o.total || 0) - complimentary);
  }, 0);
  const totalPayments = collectedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const totalRefunds = refunds.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const totalVariance = rawSessions.reduce((sum, s) => sum + Number(s.variance || 0), 0);

  return {
    metrics: { grossSales, discounts: totalDiscounts, voids: voids.length, comps: totalComps, netRevenue, payments: totalPayments, refunds: totalRefunds, variance: totalVariance },
    exceptions: { openOrders, openSessions, unreviewedVoids, cashVarianceSessions: rawSessions.filter(s => Number(s.variance || 0) !== 0) },
    outlets,
    sessions: rawSessions.map(s => ({
      id: s.id,
      cashier: s.primaryOperator ? `${s.primaryOperator.firstName} ${s.primaryOperator.lastName}` : 'Unknown',
      terminal: s.device?.name || 'Unknown',
      outlet: s.outlet.name,
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      openingCash: Number(s.openingCash || 0),
      expectedCash: Number(s.expectedCash || 0),
      actualCash: s.actualCash === null ? null : Number(s.actualCash),
      variance: Number(s.variance || 0),
      status: s.status
    }))
  };
}
