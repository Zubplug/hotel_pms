import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { hasPermission } from '@/lib/rbac';
import { assertPropertyAccess } from '@/lib/property-access';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { lockOrchestrator } from '@/lib/locks/orchestrator';
import crypto from 'crypto';
import { NotificationEngine } from '@/lib/notification-engine';
import { requireOrganizationContext } from "@/lib/organization-access";
import { upsertCheckoutHousekeepingTask } from '@/lib/housekeeping-task';
import { routeFoliosToCityLedger } from '@/lib/finance/route-folio-to-city-ledger';
import { applyAvailableFolioCredit } from '@/lib/finance/apply-folio-credit';
import { applyAvailableGuestLedgerCredit } from '@/lib/finance/apply-guest-ledger-credit';
import { reconcileFolioBalanceFromCounters } from '@/lib/finance/reconcile-folio-balance';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { getApprovedRoomDiscount } from '@/lib/finance/approved-room-discount';
import { fulfilReachBooking } from '@/lib/reach-commission';
import { hasEntitlement } from '@/lib/auth/entitlement';
import { computeRateBreakdown, resolveBreakdownConfig } from '@/lib/room-rate-breakdown';
import { resolveUser } from '@/lib/resolve-user';
import { recordReservationCheckoutAudit } from '@/lib/audit/reservation-checkout-audit';
import { refreshReservationPartyStatus } from '@/lib/services/reservation-party-service';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const mobileUser = session?.user ? null : await resolveUser(req);
    const actor: any = session?.user || mobileUser;
    if (!actor) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    const actorId = actor.id;
    const actorEmail = actor.email || '';
    const actorRole = String(actor.role || 'STAFF').toUpperCase();
    const ctx = await requireOrganizationContext(actorId);

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const emergency = body.emergency === true;
    const emergencyReason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const emergencyIdempotencyKey = `EMERGENCY_CHECKOUT:${id}`;
    if (emergency && emergencyReason.length < 10) {
      return errorResponse('INVALID_REQUEST', 'A clear reason of at least 10 characters is required for emergency checkout.', 400);
    }
    const onlineFrontDeskRoles = ['RECEPTIONIST', 'FRONT_DESK', 'FRONT_DESK_CASHIER'];
    const forceSkipper = body.forceSkipper === true;
    const skipperReason = typeof body.reason === 'string' ? body.reason.trim() : '';
    // City Ledger skipper checkout must use the approval-request workflow.
    // Keep this legacy endpoint from becoming an approval bypass.
    if (forceSkipper) {
      return errorResponse('APPROVAL_REQUIRED', 'Request and obtain City Ledger approval before skipper checkout.', 409);
    }
    if (forceSkipper && skipperReason.length < 10) {
      return errorResponse('INVALID_REQUEST', 'A clear reason of at least 10 characters is required for a City Ledger transfer.', 400);
    }

    const reservation = await prisma.reservation.findUnique({
      where: { id },
      select: { 
        id: true, status: true, propertyId: true, partyId: true, corporateAccountId: true, corporateBookingApplicationId: true, primaryGuestId: true, confirmationNumber: true, checkIn: true, checkOut: true, ratePlanSnapshot: true,
        primaryGuest: { select: { firstName: true, lastName: true, phone: true } },
        corporateAccount: {
          select: {
            id: true,
            name: true,
            creditLimit: true,
            exemptFromHighBalance: true,
            cityLedgerAccountId: true,
            ratePlan: { select: { includeFoodAllocation: true } },
          },
        },
        reservationRooms: { include: { room: true } } 
      },
    });

    if (!reservation) return errorResponse('NOT_FOUND', 'Reservation not found', 404);

    if (emergency) {
      const existingEmergency = await prisma.frontdeskEmergencyOperation.findUnique({
        where: { idempotencyKey: emergencyIdempotencyKey },
      });
      if (existingEmergency) return successResponse(existingEmergency);
    }
    if (reservation.status !== 'CHECKED_IN') {
      return errorResponse('INVALID_STATE', `Cannot check out a reservation with status ${reservation.status}`, 409);
    }

    await assertPropertyAccess(actorId, reservation.propertyId);
    if (await isNightAuditTransactionLocked(reservation.propertyId)) {
      return errorResponse('NIGHT_AUDIT_IN_PROGRESS', 'Check-out is temporarily paused while Night Audit is posting.', 409);
    }
    const userRole = actorRole;
    const isNightAuditor = userRole === 'NIGHT_AUDITOR' || userRole === 'GENERAL_CASHIER' || userRole === 'MANAGER' || userRole === 'ADMIN' || userRole === 'SUPER_ADMIN';
    const canCheckOut = await hasPermission(actorId, 'reservation', 'update', reservation.propertyId);
    const canPostCityLedger = await hasPermission(actorId, 'LEDGER', 'CREATE', reservation.propertyId);
    if (!canCheckOut && !canPostCityLedger && !isNightAuditor) return errorResponse('FORBIDDEN', 'Insufficient permissions to complete checkout', 403);

    const checkoutProperty = await prisma.property.findUnique({
      where: { id: reservation.propertyId },
      select: { organizationId: true, businessDate: true, timezone: true, settings: true, keyAccessMode: true },
    });
    if (!checkoutProperty) throw new Error('PROPERTY_NOT_FOUND');
    const manualKeyMode = checkoutProperty.keyAccessMode === 'MANUAL_KEY';
    if (manualKeyMode && emergency) {
      return errorResponse('MANUAL_KEY_NORMAL_FLOW', 'This property uses manual room keys. Complete the normal checkout flow; emergency encoder checkout is not applicable.', 409);
    }
    if (!emergency && onlineFrontDeskRoles.includes(actorRole) && !manualKeyMode) {
      return errorResponse('DESKTOP_REQUIRED', 'Normal Front Desk checkout must be completed from the LodgeCore Desktop terminal. Use Emergency Checkout only when the terminal is unavailable.', 409);
    }
    const professionalOperationsEnabled = await hasEntitlement(
      checkoutProperty.organizationId,
      'MODULE_OPERATIONS',
      reservation.propertyId,
    );

    // Run the operational checkout transaction
    const txResult = await prisma.$transaction(async (tx: any) => {
      // Serialize checkout attempts for this reservation. This prevents two
      // rapid clicks (or two terminals) from creating duplicate City Ledger
      // transfers before either request changes the reservation status.
      const lockedReservation = await tx.$queryRaw<any[]>`
        SELECT id, status
        FROM "Reservation"
        WHERE id = ${id}::uuid
        FOR UPDATE
      `;
      if (!lockedReservation[0] || lockedReservation[0].status !== 'CHECKED_IN') {
        throw new Error('RESERVATION_STATE_CHANGED');
      }

      // 1. Verify and Lock Financial State (Check Folios)
      // Note: In Postgres, FOR UPDATE ensures that concurrent transactions modifying these folios are blocked.
      let folios = await tx.$queryRaw<any[]>`
        SELECT id, balance, version, currency
        FROM "Folio" 
        WHERE "reservationId" = ${id}::uuid AND status = 'OPEN'
        FOR UPDATE
      `;

      if (reservation.corporateAccountId) {
        const sharedCorporateFolios = await tx.$queryRaw<any[]>`
          SELECT id, balance, version, currency
          FROM "Folio"
          WHERE "corporateAccountId" = ${reservation.corporateAccountId}::uuid
            AND "propertyId" = ${reservation.propertyId}::uuid
            AND "type" = 'CITY_LEDGER'
            AND "status" = 'OPEN'
          FOR UPDATE
        `;
        // Corporate guests do not have personal folios. Their charges live only
        // on the company's shared CITY_LEDGER folio.
        folios = sharedCorporateFolios;
      }

      // Repair stale cached balances before applying checkout rules. This is
      // important for older folios where an advance was applied and the room
      // charge arrived later: equal charges/payments must be settled, not a
      // false guest credit that forces a retain/refund decision.
      if (!reservation.corporateAccountId) {
        for (const folio of folios) {
          const reconciledBalance = await reconcileFolioBalanceFromCounters(tx, folio.id);
          if (reconciledBalance != null) folio.balance = Number(reconciledBalance);
        }
      }

      // Day-use/same-day stays must be charged at checkout because they will
      // no longer be CHECKED_IN when Night Audit selects overnight guests.
      // The deterministic operation key prevents a duplicate if another
      // workflow already posted the room charge for this business date.
      const dayUseProperty = await tx.property.findUnique({
        where: { id: reservation.propertyId },
        select: { businessDate: true, timezone: true },
      });
      if (!dayUseProperty) throw new Error('PROPERTY_NOT_FOUND');
      const operationalDate = dayUseProperty.businessDate || getPropertyBusinessDate(dayUseProperty.timezone);
      // A guest can check out early on the arrival date even when the original
      // reservation was scheduled for tomorrow. Day-use is determined by the
      // actual operational checkout date, not the scheduled reservation date.
      const sameDayStay = reservation.checkIn.toISOString().slice(0, 10) === operationalDate.toISOString().slice(0, 10);
      if (sameDayStay && folios.length > 0) {
        const auditKeyPrefix = `ROOM_CHARGE_${reservation.id}_`;
        const chargeAlreadyPosted = await tx.folioItem.findFirst({
          where: {
            folioId: { in: folios.map((folio: { id: string }) => folio.id) },
            source: { in: ['ROOM_CHARGE', 'DAY_USE_ROOM_CHARGE'] },
            operationId: { startsWith: auditKeyPrefix },
          },
          select: { id: true },
        });

        if (!chargeAlreadyPosted) {
          const targetFolio = folios[0];
          for (const room of reservation.reservationRooms.filter((item: any) => item.status === 'ACTIVE')) {
            const lockedCorporateNight = (reservation.corporateAccountId || reservation.corporateBookingApplicationId)
              ? ((reservation.ratePlanSnapshot as any)?.nightlyBreakdown || []).find((night: any) => night.date === operationalDate.toISOString().slice(0, 10))
              : null;
            const grossAmount = Number(lockedCorporateNight?.grossRate ?? room.rateAmount ?? 0);
            if (grossAmount <= 0) continue;
            const discount = await getApprovedRoomDiscount(tx, room, grossAmount);
            const amount = Math.max(0, grossAmount - discount);
            if (amount <= 0) continue;
            const operationId = `${auditKeyPrefix}${reservation.checkIn.toISOString().slice(0, 10)}:DAY_USE:${room.id}`;
            const breakdownConfig = resolveBreakdownConfig((checkoutProperty.settings as any) || {});
            const refreshedBreakdown = computeRateBreakdown(amount, breakdownConfig, discount > 0, room.roomTypeId, null);
            const breakdown = lockedCorporateNight && discount <= 0
              ? {
                  ...lockedCorporateNight,
                  grossRate: discount > 0 ? grossAmount : amount,
                  totalReconciled: Number(lockedCorporateNight.componentTotal || amount),
                  balanced: true,
                  vat: Number(lockedCorporateNight.vatAmount || 0),
                  serviceCharge: Number(lockedCorporateNight.serviceChargeAmount || 0),
                  complimentaryFoodAllocation: Number(lockedCorporateNight.complimentaryFoodAmount || 0),
                  isComplimentaryFoodAllocated: Number(lockedCorporateNight.complimentaryFoodAmount || 0) > 0,
                  complimentaryFoodNetRevenue: Number(lockedCorporateNight.complimentaryFoodNetRevenue ?? refreshedBreakdown.complimentaryFoodNetRevenue),
                  complimentaryFoodVatAmount: Number(lockedCorporateNight.complimentaryFoodVatAmount ?? refreshedBreakdown.complimentaryFoodVatAmount),
                  complimentaryFoodServiceChargeAmount: Number(lockedCorporateNight.complimentaryFoodServiceChargeAmount ?? refreshedBreakdown.complimentaryFoodServiceChargeAmount),
                  corporateOverrideApplied: true,
                }
              : computeRateBreakdown(
                  discount > 0 ? grossAmount : amount,
                  {
                    ...breakdownConfig,
                    enabled: breakdownConfig.enabled && professionalOperationsEnabled,
                  },
                  discount > 0,
                  room.roomTypeId,
                  reservation.corporateAccount?.ratePlan?.includeFoodAllocation ?? null,
                );
            const chargeLines = [
              {
                type: 'CHARGE',
                revenueCategory: 'ROOM',
                revenueClass: 'ROOM',
                amount: breakdown.netAccommodation,
                description: `Net Accommodation for ${operationalDate.toISOString().slice(0, 10)}`,
                operationId,
              },
              ...(breakdown.complimentaryFoodAmount > 0 ? [{
                type: 'CHARGE',
                revenueCategory: 'FNB',
                revenueClass: 'FOOD',
                amount: breakdown.complimentaryFoodNetRevenue,
                description: `${breakdown.complimentaryAllocationName} for ${operationalDate.toISOString().slice(0, 10)}`,
                operationId: `${operationId}:FNB`,
              }] : []),
              ...(breakdown.complimentaryFoodVatAmount > 0 ? [{
                type: 'TAX', revenueCategory: 'TAX', revenueClass: 'VAT', amount: breakdown.complimentaryFoodVatAmount,
                description: `Breakfast VAT (${(breakdownConfig.breakfastVatRate * 100).toFixed(1)}%) for ${operationalDate.toISOString().slice(0, 10)}`,
                operationId: `${operationId}:FNB:VAT`,
              }] : []),
              ...(breakdown.complimentaryFoodServiceChargeAmount > 0 ? [{
                type: 'CHARGE', revenueCategory: 'OTHER', revenueClass: 'SERVICE_CHARGE', amount: breakdown.complimentaryFoodServiceChargeAmount,
                description: `Breakfast Service Charge (${(breakdownConfig.breakfastServiceChargeRate * 100).toFixed(0)}%) for ${operationalDate.toISOString().slice(0, 10)}`,
                operationId: `${operationId}:FNB:SC`,
              }] : []),
              ...(breakdown.vatAmount > 0 ? [{
                type: 'TAX',
                revenueCategory: 'TAX',
                revenueClass: 'VAT',
                amount: breakdown.vatAmount,
                description: `VAT (${(breakdownConfig.vatRate * 100).toFixed(1)}%) for ${operationalDate.toISOString().slice(0, 10)}`,
                operationId: `${operationId}:VAT`,
              }] : []),
              ...(breakdown.serviceChargeAmount > 0 ? [{
                type: 'CHARGE',
                revenueCategory: 'OTHER',
                revenueClass: 'SERVICE_CHARGE',
                amount: breakdown.serviceChargeAmount,
                description: `Service Charge (${(breakdownConfig.serviceChargeRate * 100).toFixed(0)}%) for ${operationalDate.toISOString().slice(0, 10)}`,
                operationId: `${operationId}:SC`,
              }] : []),
              ...(discount > 0 ? [{
                type: 'DISCOUNT',
                revenueCategory: 'ROOM',
                revenueClass: 'ROOM',
                amount: -discount,
                description: `Approved room discount for ${operationalDate.toISOString().slice(0, 10)}`,
                operationId: `${operationId}:CONCESSION`,
              }] : []),
            ];
            for (const line of chargeLines) {
              await tx.folioItem.create({
                data: {
                  folioId: targetFolio.id,
                  businessDate: reservation.checkIn,
                  type: line.type,
                  source: 'DAY_USE_ROOM_CHARGE',
                  revenueCategory: line.revenueCategory,
                  revenueClass: line.revenueClass,
                  description: line.description,
                  quantity: 1,
                  unitAmount: line.amount,
                  amount: line.amount,
                  baseAmount: line.amount,
                  currency: room.currency || targetFolio.currency || 'NGN',
                  postedBy: actorId,
                  operationId: line.operationId,
                  reservationId: reservation.id,
                  guestId: reservation.primaryGuestId,
                },
              });
            }
            await tx.folio.update({
              where: { id: targetFolio.id },
              data: {
                totalCharges: { increment: amount },
                balance: { increment: amount },
                version: { increment: 1 },
              },
            });
            targetFolio.balance = Number(targetFolio.balance) + amount;
            targetFolio.version += 1;
          }
        }
      }

      // Before treating a guest's folio as debt, consume both kinds of
      // available credit: normal folio credit and previous-stay credit held
      // in the City Ledger. This is especially important for recovered room
      // charges, which may have been posted after the original audit attempt.
      if (!reservation.corporateAccountId && reservation.primaryGuestId) {
        const propertyMeta = await tx.property.findUnique({
          where: { id: reservation.propertyId },
          select: { organizationId: true, businessDate: true, timezone: true },
        });
        if (!propertyMeta) throw new Error('PROPERTY_NOT_FOUND');
        const checkoutBusinessDate = propertyMeta.businessDate || getPropertyBusinessDate(propertyMeta.timezone);

        for (const folio of folios) {
          const outstanding = Number(folio.balance);
          if (outstanding <= 0.01) continue;

          const sameFolioCreditApplied = await applyAvailableFolioCredit(tx, {
            folioId: folio.id,
            propertyId: reservation.propertyId,
            guestId: reservation.primaryGuestId,
            reservationId: reservation.id,
            amount: outstanding,
            currency: folio.currency || 'NGN',
            source: 'CHECKOUT_GUEST_CREDIT',
            description: `Applied guest credit at checkout for reservation ${reservation.confirmationNumber}`,
            appliedBy: actorId,
            operationKey: `CHECKOUT_GUEST_CREDIT:${reservation.id}:${folio.id}`,
            businessDate: checkoutBusinessDate,
          });
          const cityLedgerCreditApplied = await applyAvailableGuestLedgerCredit(tx, {
            folioId: folio.id,
            propertyId: reservation.propertyId,
            organizationId: propertyMeta.organizationId,
            guestId: reservation.primaryGuestId,
            reservationId: reservation.id,
            amount: Math.max(0, outstanding - sameFolioCreditApplied),
            currency: folio.currency || 'NGN',
            appliedBy: actorId,
            operationKey: `CHECKOUT_GUEST_CREDIT:${reservation.id}:${folio.id}`,
            businessDate: checkoutBusinessDate,
            description: `Applied previous-stay guest credit at checkout for reservation ${reservation.confirmationNumber}`,
          });

          const totalApplied = sameFolioCreditApplied + cityLedgerCreditApplied;
          if (totalApplied > 0.01) {
            folio.balance = outstanding - totalApplied;
            // City Ledger applications increment the folio version; ordinary
            // folio-credit applications only change the balance.
            if (cityLedgerCreditApplied > 0.01) folio.version += 1;
          }

          const reconciledBalance = await reconcileFolioBalanceFromCounters(tx, folio.id);
          if (reconciledBalance) folio.balance = Number(reconciledBalance);
        }
      }

      const checkoutFolios = reservation.corporateAccountId
        ? await Promise.all(folios.map(async (folio: any) => {
            const items = await tx.folioItem.findMany({
              where: { folioId: folio.id, reservationId: reservation.id, voidedAt: null },
              select: { amount: true },
            });
            return { ...folio, balance: items.reduce((sum: number, item: any) => sum + Number(item.amount), 0) };
          }))
        : folios;
      const totalBalance = checkoutFolios.reduce((sum: number, folio: any) => sum + Number(folio.balance), 0);

      if (reservation.corporateAccount && Number(reservation.corporateAccount.creditLimit) > 0 && !reservation.corporateAccount.exemptFromHighBalance && totalBalance > Number(reservation.corporateAccount.creditLimit)) {
        throw new Error('CREDIT_LIMIT_EXCEEDED: Corporate checkout balance exceeds the account credit limit. Manager authorization is required.');
      }

      let routeToSkipper = false;
      let targetAccountId: string | undefined;

      if (!reservation.corporateAccountId && totalBalance > 0 && forceSkipper) {
        if (!canPostCityLedger && !['MANAGER', 'ACCOUNTANT', 'NIGHT_AUDITOR', 'ADMIN', 'SUPER_ADMIN', 'GENERAL_CASHIER'].includes(userRole)) {
          throw new Error('FORBIDDEN_SKIPPER_CHECKOUT');
        }
        const skipperAccount = await tx.cityLedgerAccount.findFirst({
          where: { propertyId: reservation.propertyId, type: 'SKIPPER', status: 'ACTIVE' }
        });
        if (!skipperAccount) {
          throw new Error('NO_SKIPPER_ACCOUNT');
        }
        targetAccountId = skipperAccount.id;
        routeToSkipper = true;
      }

      let routeToGuestLedger = false;
      if (!reservation.corporateAccountId && totalBalance < -0.01) {
        // Lock property to ensure race-safe ledger provisioning
        const propRes = await tx.$queryRaw<any[]>`SELECT id, "organizationId" FROM "Property" WHERE id = ${reservation.propertyId}::uuid FOR UPDATE`;
        const orgId = propRes[0].organizationId;
        
        let guestLedgerAccount = await tx.cityLedgerAccount.findFirst({
          where: { propertyId: reservation.propertyId, type: 'REFUND_PAYABLE', name: 'Pending Guest Refunds', status: 'ACTIVE' }
        });
        if (!guestLedgerAccount) {
          guestLedgerAccount = await tx.cityLedgerAccount.create({
            data: {
              organizationId: orgId,
              propertyId: reservation.propertyId,
              name: 'Pending Guest Refunds',
              type: 'REFUND_PAYABLE',
              currency: folios[0]?.currency || 'NGN'
            }
          });
        }
        targetAccountId = guestLedgerAccount.id;
        routeToGuestLedger = true;
      }

      if ((reservation.corporateAccountId || routeToSkipper || routeToGuestLedger) && Math.abs(totalBalance) > 0.01) {
        await routeFoliosToCityLedger({
          tx,
          folios: checkoutFolios,
          reservationId: reservation.id,
          guestId: reservation.primaryGuestId,
          propertyId: reservation.propertyId,
          corporateAccountId: reservation.corporateAccountId || undefined,
          targetAccountId,
          guestName: (routeToSkipper || routeToGuestLedger) && reservation.primaryGuest ? `${reservation.primaryGuest.firstName} ${reservation.primaryGuest.lastName}` : undefined,
          guestPhone: (routeToSkipper || routeToGuestLedger) && reservation.primaryGuest?.phone ? reservation.primaryGuest.phone : undefined,
          confirmationNumber: reservation.confirmationNumber,
          createdBy: actorId,
          reason: skipperReason || undefined,
          keepFolioOpen: Boolean(reservation.corporateAccountId),
        });
      } else if (totalBalance > 0) {
        throw new Error('PAYMENT_REQUIRED');
      }

      // 2. Transition reservation to CHECKED_OUT
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      await tx.reservation.update({
        where: { id },
        data: { status: 'CHECKED_OUT', checkOut: today },
      });
      if (reservation.partyId) {
        await refreshReservationPartyStatus(tx, reservation.partyId);
      }
      await tx.reservationRoom.updateMany({
        where: { reservationId: id },
        data: { checkOut: today },
      });

      // 3. Start room cleaning and create housekeeping tasks
      const businessDate = new Date();
      businessDate.setUTCHours(0, 0, 0, 0); // Simplified business date
      
      let tasksCreated = 0;
      for (const rr of reservation.reservationRooms) {
        if (rr.room) {
          // Check for back-to-back same day arrivals for HIGH priority
          const nextReservation = await tx.reservationRoom.findFirst({
            where: {
              roomId: rr.room.id,
              checkIn: {
                gte: businessDate,
                lt: new Date(businessDate.getTime() + 86400000)
              },
              reservation: { status: 'CONFIRMED' }
            },
            include: { reservation: { include: { priorities: true } } }
          });
          
          let priority = 'NORMAL';
          if (nextReservation) {
            priority = 'HIGH';
            if (nextReservation.reservation.priorities?.some((p: any) => p.type === 'VIP' || p.type === 'MANAGEMENT')) {
              priority = 'CRITICAL';
            }
          }

          await tx.room.update({
            where: { id: rr.room.id },
            data: { status: 'DIRTY', housekeepingStatus: 'CLEANING' },
          });

          // Idempotency: upsert by unique idempotencyKey
          const { task: hskTask } = await upsertCheckoutHousekeepingTask(tx, {
            reservationId: id,
            propertyId: reservation.propertyId,
            roomId: rr.room.id,
            priority,
            businessDate,
            notes: priority === 'HIGH' ? 'Back-to-back arrival expected today.' : null,
          });
          
          if (hskTask.createdAt >= businessDate) { // Rough check if just created
            tasksCreated++;
          }
        }
      }

      // 4. Close the Folios
      for (const folio of reservation.corporateAccountId ? [] : folios) {
        await tx.folio.update({
          where: { id: folio.id, version: folio.version },
          data: {
            status: 'CLOSED',
            closedAt: new Date(),
            closedBy: actorId,
            version: { increment: 1 }
          }
        });
      }

      // Reach commissions are earned only after a completed stay. Payment
      // webhooks intentionally do not settle commissions: a payment receipt
      // is not proof that the guest completed the stay. Use completed
      // reservation payments already recorded by the front desk, and leave
      // city-ledger/skipper stays for later reconciliation when collected.
      const reachBookings = await tx.referralBooking.findMany({
        where: { reservationId: id, status: 'BOOKED' },
        select: { id: true, currency: true },
      });
      if (reachBookings.length > 0) {
        const completedPayments = await tx.payment.aggregate({
          where: { reservationId: id, status: 'COMPLETED' },
          _sum: { amount: true },
        });
        const collectedRevenue = Number(completedPayments._sum.amount || 0);
        for (const booking of reachBookings) {
          await fulfilReachBooking(tx, {
            referralBookingId: booking.id,
            collectedRevenue,
            actorId,
            now: today,
          });
        }
      }

      // 5. Audit Logging
      const property = await tx.property.findUnique({ where: { id: reservation.propertyId } });
      if (property) {
        const checkoutDate = today;
        await recordReservationCheckoutAudit(tx, {
          organizationId: property.organizationId,
          propertyId: property.id,
          reservationId: id,
          operationId: req.headers.get('x-request-id') || crypto.randomUUID(),
          operatorId: actorId,
          operatorEmail: actorEmail,
          operatorRole: actorRole,
          businessDate: checkoutProperty.businessDate || checkoutDate,
          occurredAt: new Date(),
          source: emergency ? 'ONLINE_FRONTDESK_EMERGENCY' : 'ONLINE_FRONTDESK',
          previousStatus: reservation.status,
          previousCheckOut: reservation.checkOut,
          checkOut: checkoutDate,
          metadata: { foliosClosed: folios.length, housekeepingTasksQueued: tasksCreated, emergency },
          ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
          userAgent: req.headers.get('user-agent') || 'Unknown',
        });
      }
      return property;
    }, {
      // Checkout atomically posts folio/City Ledger/GL activity, closes the
      // stay, queues housekeeping, and writes the audit trail. The default
      // Prisma interactive-transaction timeout is 5s, which is too short for
      // this intentional multi-ledger workflow and can expire before the
      // journal entry is created.
      maxWait: 10_000,
      timeout: 30_000,
    });

    if (txResult) {
      await NotificationEngine.emit({
        type: 'CHECK_OUT',
        organizationId: txResult.organizationId,
        propertyId: reservation.propertyId,
        entityType: 'reservation',
        entityId: id,
        idempotencyKey: `checkout_${id}_${Date.now()}`
      });
    }

    // 6. Queue credential revocation (non-blocking)
    let revokedCount = 0;
    // Emergency checkout must not dispatch physical-card revocation before
    // Night Audit reviews the cloud operation. Normal desktop checkout keeps
    // the existing immediate revocation behaviour.
    if (!emergency && !manualKeyMode) {
      try {
        revokedCount = await lockOrchestrator.revokeReservationCredentials(id, reservation.propertyId);
      } catch (hwErr) {
        console.error('[Check-Out] Revocation dispatch failed (non-blocking):', hwErr);
      }
    }

    let emergencyOperation = null;
    if (emergency) {
      emergencyOperation = await prisma.frontdeskEmergencyOperation.upsert({
        where: { idempotencyKey: emergencyIdempotencyKey },
        create: {
          propertyId: reservation.propertyId,
          reservationId: id,
          operationType: 'CHECK_OUT',
          status: 'PENDING_NIGHT_AUDIT_REVIEW',
          idempotencyKey: emergencyIdempotencyKey,
          reason: emergencyReason || 'Desktop terminal unavailable',
          requestedByUserId: actorId,
          businessDate: checkoutProperty.businessDate || getPropertyBusinessDate(checkoutProperty.timezone),
          cardEncodingRequired: false,
          cardEncodingStatus: manualKeyMode ? 'NOT_REQUIRED' : 'AWAITING_NIGHT_AUDIT_APPROVAL',
          cloudCompletedAt: new Date(),
          metadata: { source: 'ONLINE_FRONTDESK_EMERGENCY', accessMode: manualKeyMode ? 'MANUAL_KEY' : 'HARDWARE_ENCODER', revokedCredentials: revokedCount, originalCheckOut: reservation.checkOut.toISOString().slice(0, 10), originalReservationStatus: 'CHECKED_IN' },
        },
        update: {
          status: 'PENDING_NIGHT_AUDIT_REVIEW',
          cardEncodingStatus: manualKeyMode ? 'NOT_REQUIRED' : 'AWAITING_NIGHT_AUDIT_APPROVAL',
          cloudCompletedAt: new Date(),
        },
      });
      await prisma.auditLog.create({
        data: {
          organizationId: checkoutProperty.organizationId,
          propertyId: reservation.propertyId,
          userId: actorId,
          userEmail: actorEmail,
          userRole: actorRole,
          action: 'FRONTDESK_EMERGENCY_CHECK_OUT_COMPLETED',
          resource: 'FrontdeskEmergencyOperation',
          resourceId: emergencyOperation.id,
          newValue: { reservationId: id, accessMode: manualKeyMode ? 'MANUAL_KEY' : 'HARDWARE_ENCODER', hardwareStatus: manualKeyMode ? 'NOT_REQUIRED' : revokedCount > 0 ? 'PENDING_DESKTOP_REVOCATION' : 'NOT_REQUIRED' },
          ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
          userAgent: req.headers.get('user-agent') || 'Unknown',
          requestId: req.headers.get('x-request-id') || crypto.randomUUID(),
        },
      });
    }

    return successResponse({
      message: 'Check-out complete.',
      revokedCredentials: revokedCount,
      revocationStatus: revokedCount > 0 ? 'QUEUED' : 'NONE',
      ...(emergency ? {
        emergencyOperationId: emergencyOperation?.id,
        cloudStatus: 'COMPLETED',
        hardwareStatus: manualKeyMode ? 'NOT_REQUIRED' : revokedCount > 0 ? 'PENDING_DESKTOP_REVOCATION' : 'NOT_REQUIRED',
      } : {}),
    });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Check-Out POST]', err);

    if (message === 'PAYMENT_REQUIRED') {
      return errorResponse('PAYMENT_REQUIRED', 'Guest must settle outstanding balance before check-out.', 402);
    }
    if (message === 'REFUND_REQUIRED') {
      return errorResponse('PAYMENT_REQUIRED', 'Guest has a credit balance. Please process a refund before check-out.', 402);
    }
    if (message === 'FORBIDDEN_SKIPPER_CHECKOUT') {
      return errorResponse('FORBIDDEN', 'Only Managers, General Cashiers, and Accountants can check out guests as Skippers.', 403);
    }
    if (message === 'NO_SKIPPER_ACCOUNT') {
      return errorResponse('BAD_REQUEST', 'No active City Ledger account found for Skippers. Please create one first.', 400);
    }
    if (message === 'RESERVATION_STATE_CHANGED') {
      return errorResponse('INVALID_STATE', 'This reservation is no longer checked in. Refresh the room list before trying again.', 409);
    }
    if (message.includes('RETRYABLE_ACCOUNTING_CONFIG') || message.includes('No open accounting period found')) {
      return errorResponse('ACCOUNTING_NOT_READY', 'City Ledger checkout is temporarily unavailable because the property accounting setup is not ready. Ask an accountant to open the business-date period and verify the City Ledger mappings.', 409);
    }

    return errorResponse('INTERNAL_ERROR', message, 500);
  }
}
