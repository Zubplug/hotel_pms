import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authenticateSyncRequest } from '@/lib/sync-auth';
import { hasSpaAccess } from '@/lib/spa/spa-access';
import {
  createSpaAppointment,
  SpaBookingConflictError,
  transitionSpaTreatmentSession,
  updateSpaAppointmentStatus,
} from '@/lib/spa/appointment-service';
import {
  adjustSpaStock,
  receiveSpaStockBatch,
  saveSpaServiceBom,
  upsertSpaInventoryItem,
} from '@/lib/spa/inventory-service';
import { checkoutSpaOrder, refundSpaOrder } from '@/lib/spa/pos-service';
import { adjustSpaGuestPoints, updateSpaLoyaltyProgram } from '@/lib/spa/loyalty-service';
import {
  createSpaMembershipPlan,
  createSpaPackageTemplate,
  redeemSpaCredit,
  sellSpaMembership,
  sellSpaPackage,
} from '@/lib/spa/membership-service';

type SpaOutboxPayload = {
  id?: string;
  eventId?: string;
  operationId?: string;
  eventType?: string;
  type?: string;
  aggregateId?: string;
  operatorId?: string;
  payload?: any;
  payloadJson?: string;
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const propertyId = typeof body?.propertyId === 'string' ? body.propertyId.trim() : '';
    const deviceId = typeof body?.deviceId === 'string' ? body.deviceId.trim() : undefined;
    const events: SpaOutboxPayload[] = Array.isArray(body?.events) ? body.events : [];

    if (!propertyId) {
      return NextResponse.json({ error: 'propertyId is required' }, { status: 400 });
    }

    const authResult = await authenticateSyncRequest(req, propertyId);
    if (!authResult.success) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { id: true, organizationId: true },
    });
    if (!property) {
      return NextResponse.json({ error: 'Property not found' }, { status: 404 });
    }

    if (!(await hasSpaAccess(property.organizationId, propertyId))) {
      return NextResponse.json({ error: 'Active Spa & Wellness entitlement is required' }, { status: 402 });
    }

    const results: Array<{ eventId: string; status: 'APPLIED' | 'CONFLICT' | 'FAILED'; error?: string }> = [];

    for (const rawEvent of events) {
      const eventId = String(rawEvent.id || rawEvent.eventId || rawEvent.operationId || '');
      const eventType = String(rawEvent.eventType || rawEvent.type || '').toUpperCase();
      const rawPayload = rawEvent.payload ?? rawEvent.payloadJson;
      const payload = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload ?? {};
      const operationId = String(rawEvent.operationId || payload.operationId || eventId);

      try {
        if (eventType === 'SPA_APPOINTMENT_CREATED') {
          await createSpaAppointment({
            id: payload.id,
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId,
            source: payload.source ?? 'WALK_IN',
            customerType: payload.customerType ?? 'EXTERNAL',
            deliveryMode: payload.deliveryMode ?? 'IN_SPA',
            deliveryAddress: payload.deliveryAddress ?? null,
            deliveryFee: payload.deliveryFee ?? null,
            guestId: payload.guestId ?? null,
            reservationId: payload.reservationId ?? null,
            roomNumber: payload.roomNumber ?? null,
            customerName: payload.customerName,
            customerPhone: payload.customerPhone ?? null,
            customerEmail: payload.customerEmail ?? null,
            scheduledStart: new Date(payload.scheduledStart),
            notes: payload.notes ?? null,
            operationId,
            deviceId,
            items: payload.items ?? [],
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (
          eventType === 'SPA_APPOINTMENT_CHECKIN' ||
          eventType === 'SPA_APPOINTMENT_CANCEL' ||
          eventType === 'SPA_APPOINTMENT_NOSHOW'
        ) {
          const action =
            eventType === 'SPA_APPOINTMENT_CHECKIN'
              ? 'CHECK_IN'
              : eventType === 'SPA_APPOINTMENT_NOSHOW'
                ? 'NO_SHOW'
                : 'CANCEL';
          await updateSpaAppointmentStatus({
            appointmentId: String(payload.appointmentId || rawEvent.aggregateId),
            organizationId: property.organizationId,
            action,
            reason: payload.reason ?? null,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_SESSION_TRANSITION') {
          await transitionSpaTreatmentSession({
            sessionId: String(payload.sessionId || rawEvent.aggregateId),
            organizationId: property.organizationId,
            action: payload.action,
            therapistNotes: payload.therapistNotes,
            recommendedProductNote: payload.recommendedProductNote,
            operationId,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_ROOM_STATUS') {
          await prisma.spaRoom.updateMany({
            where: {
              id: String(payload.roomId || rawEvent.aggregateId),
              organizationId: property.organizationId,
              propertyId,
            },
            data: { status: String(payload.status || 'AVAILABLE') },
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_STOCK_ITEM_UPSERT') {
          await upsertSpaInventoryItem({
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId,
            stockItemId: payload.stockItemId,
            name: payload.name,
            sku: payload.sku,
            barcode: payload.barcode,
            baseUnit: payload.baseUnit || 'UNIT',
            stockType: payload.stockType || 'SELLABLE',
            costPrice: Number(payload.costPrice ?? 0),
            reorderLevel: payload.reorderLevel ?? null,
            trackBatches: payload.trackBatches ?? true,
            sellInPos: Boolean(payload.sellInPos),
            isSellableOnline: payload.isSellableOnline !== undefined ? Boolean(payload.isSellableOnline) : undefined,
            retailPrice: payload.retailPrice != null ? Number(payload.retailPrice) : null,
            brand: payload.brand ?? null,
            variantLabel: payload.variantLabel ?? null,
            imageUrl: payload.imageUrl ?? null,
            initialQuantity: payload.initialQuantity != null ? Number(payload.initialQuantity) : undefined,
            initialBatchNumber: payload.initialBatchNumber ?? null,
            initialExpiryDate: payload.initialExpiryDate ?? null,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_BATCH_RECEIVED') {
          await receiveSpaStockBatch({
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId,
            stockItemId: payload.stockItemId,
            batchNumber: payload.batchNumber,
            expiryDate: payload.expiryDate,
            quantity: Number(payload.quantity ?? 0),
            unitCost: Number(payload.unitCost ?? 0),
            supplierName: payload.supplierName,
            notes: payload.notes,
            operationId,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_STOCK_ADJUSTED') {
          await adjustSpaStock({
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId,
            stockItemId: payload.stockItemId,
            stockBatchId: payload.stockBatchId,
            quantityDelta: Number(payload.quantityDelta ?? 0),
            reason: payload.reason || 'WASTE',
            notes: payload.notes,
            operationId,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_BOM_SAVED') {
          await saveSpaServiceBom({
            organizationId: property.organizationId,
            propertyId,
            spaServiceId: payload.spaServiceId,
            consumables: payload.consumables ?? [],
            recommendations: payload.recommendations ?? [],
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_POS_CHECKOUT') {
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          await checkoutSpaOrder({
            id: payload.id,
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId,
            appointmentId: payload.appointmentId ?? null,
            sessionId: payload.sessionId ?? null,
            customerName: payload.customerName || 'Walk-In Guest',
            customerPhone: payload.customerPhone ?? null,
            reservationId: payload.reservationId ?? null,
            roomId: payload.roomId ?? null,
            folioId: payload.folioId ?? null,
            roomNumber: payload.roomNumber ?? null,
            discountAmount: Number(payload.discountAmount ?? 0),
            voucherCode: payload.voucherCode ?? null,
            guestId: payload.guestId ?? null,
            redeemPoints: payload.redeemPoints != null ? Number(payload.redeemPoints) : null,
            notes: payload.notes ?? null,
            items: payload.items ?? [],
            payments: payload.payments ?? [],
            actorId: String(fallbackActor),
            staffId: payload.staffId ?? null,
            operationId,
            deviceId,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_POS_REFUND') {
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          await refundSpaOrder({
            organizationId: property.organizationId,
            propertyId,
            orderId: String(payload.orderId || rawEvent.aggregateId),
            reason: payload.reason || 'Spa POS Refund',
            actorId: String(fallbackActor),
            operationId,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_MEMBERSHIP_ACTION') {
          const act = String(payload.action || '').toUpperCase();
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          if (act === 'CREATE_PLAN') {
            await createSpaMembershipPlan({ ...payload, organizationId: property.organizationId, propertyId });
          } else if (act === 'CREATE_PACKAGE') {
            await createSpaPackageTemplate({ ...payload, organizationId: property.organizationId, propertyId });
          } else if (act === 'SELL_MEMBERSHIP') {
            await sellSpaMembership({ ...payload, organizationId: property.organizationId, propertyId, actorId: String(fallbackActor), operationId });
          } else if (act === 'SELL_PACKAGE') {
            await sellSpaPackage({ ...payload, organizationId: property.organizationId, propertyId, actorId: String(fallbackActor), operationId });
          }
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_CREDIT_REDEEMED') {
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          await redeemSpaCredit({
            organizationId: property.organizationId,
            propertyId,
            sourceType: payload.sourceType,
            sourceId: payload.sourceId,
            creditsCount: Number(payload.creditsCount ?? 1),
            appointmentId: payload.appointmentId ?? null,
            appointmentItemId: payload.appointmentItemId ?? null,
            sessionId: payload.sessionId ?? null,
            notes: payload.notes ?? null,
            actorId: String(fallbackActor),
            operationId,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_LOYALTY_PROGRAM_UPDATED') {
          await updateSpaLoyaltyProgram({
            organizationId: property.organizationId,
            propertyId,
            isEnabled: Boolean(payload.isEnabled),
            programName: String(payload.programName || 'Wellness Rewards'),
            earnCurrencyUnit: Number(payload.earnCurrencyUnit ?? 1000),
            earnPointsPerUnit: Number(payload.earnPointsPerUnit ?? 10),
            earnOnServices: payload.earnOnServices ?? true,
            earnOnRetail: payload.earnOnRetail ?? true,
            earnOnPackages: payload.earnOnPackages ?? true,
            earnOnMemberships: payload.earnOnMemberships ?? true,
            welcomeBonusPoints: Number(payload.welcomeBonusPoints ?? 0),
            nairaPerPoint: Number(payload.nairaPerPoint ?? 10),
            minRedeemPoints: Number(payload.minRedeemPoints ?? 50),
            maxRedeemPercentOfBill: Number(payload.maxRedeemPercentOfBill ?? 100),
            allowPartialRedemption: payload.allowPartialRedemption ?? true,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_LOYALTY_ADJUSTED') {
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          await adjustSpaGuestPoints({
            organizationId: property.organizationId,
            propertyId,
            guestId: String(payload.guestId),
            pointsDelta: Number(payload.pointsDelta),
            reason: String(payload.reason || 'Desktop offline adjustment'),
            actorId: String(fallbackActor),
            operationId,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else {
          results.push({ eventId, status: 'FAILED', error: `Unsupported Spa sync event: ${eventType}` });
        }
      } catch (err) {
        if (err instanceof SpaBookingConflictError) {
          console.warn('[sync/push/spa] Booking conflict detected:', {
            propertyId,
            appointmentId: String(payload.id || rawEvent.aggregateId || operationId),
            resourceType: err.resourceType,
            resourceId: err.resourceId,
            message: err.message,
          });
          results.push({ eventId, status: 'CONFLICT', error: err.message });
        } else {
          results.push({
            eventId,
            status: 'FAILED',
            error: err instanceof Error ? err.message : 'Unable to apply Spa outbox event',
          });
        }
      }
    }

    return NextResponse.json({ success: true, results });
  } catch (error) {
    console.error('[sync/push/spa] Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
