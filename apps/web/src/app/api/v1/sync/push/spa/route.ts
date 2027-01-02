import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authenticateSyncRequest } from '@/lib/sync-auth';
import { hasSpaAccess } from '@/lib/spa/spa-access';
import { recordCashExpenseOnOpenShift } from '@/lib/spa/expense-shift-sync';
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
import { checkoutSpaOrder, manageSpaShift, refundSpaOrder } from '@/lib/spa/pos-service';
import { adjustSpaGuestPoints, updateSpaLoyaltyProgram } from '@/lib/spa/loyalty-service';
import {
  createSpaMembershipPlan,
  createSpaPackageTemplate,
  redeemSpaCredit,
  sellSpaMembership,
  sellSpaPackage,
} from '@/lib/spa/membership-service';
import { createOfflineSyncTicket } from '@/lib/support/offline-sync-ticket';
import {
  extractOrderContactFromNotes,
  sendSpaFulfillmentNotifications,
} from '@/lib/email/spa-order-fulfillment-email';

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
          let resolvedGuestId: string | null = payload.guestId ?? null;
          if (resolvedGuestId) {
            const exists = await prisma.guest.findFirst({
              where: { id: resolvedGuestId },
              select: { id: true },
            });
            if (!exists) resolvedGuestId = null;
          }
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
            guestId: resolvedGuestId,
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
            intakes: payload.intakes ?? undefined,
            consents: payload.consents ?? undefined,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (
          eventType === 'SPA_APPOINTMENT_CONFIRM' ||
          eventType === 'SPA_APPOINTMENT_CHECKIN' ||
          eventType === 'SPA_APPOINTMENT_CANCEL' ||
          eventType === 'SPA_APPOINTMENT_NOSHOW'
        ) {
          const action =
            eventType === 'SPA_APPOINTMENT_CONFIRM'
              ? 'CONFIRM'
              : eventType === 'SPA_APPOINTMENT_CHECKIN'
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
          const roomId = String(payload.roomId || rawEvent.aggregateId);
          const status = String(payload.status || 'AVAILABLE');
          await prisma.spaRoom.updateMany({
            where: {
              id: roomId,
              organizationId: property.organizationId,
              propertyId,
            },
            data: { status },
          });
          await prisma.spaResource.updateMany({
            where: { legacyRoomId: roomId, organizationId: property.organizationId, propertyId },
            data: { status },
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_RESOURCE_STATUS') {
          const resourceId = String(payload.resourceId || rawEvent.aggregateId);
          const status = String(payload.status || 'AVAILABLE');
          const resource = await prisma.spaResource.findFirst({
            where: { id: resourceId, organizationId: property.organizationId, propertyId },
            select: { id: true, legacyRoomId: true },
          });
          if (resource) {
            await prisma.spaResource.update({ where: { id: resource.id }, data: { status } });
            if (resource.legacyRoomId) {
              await prisma.spaRoom.updateMany({ where: { id: resource.legacyRoomId }, data: { status } });
            }
          }
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_RESOURCE_UPSERT') {
          const spaLocationId = String(payload.spaLocationId || '');
          const code = String(payload.code || '').trim();
          const name = String(payload.name || code).trim();
          if (!spaLocationId || !code) {
            throw new Error('spaLocationId and code are required');
          }
          await prisma.spaResource.upsert({
            where: { spaLocationId_code: { spaLocationId, code } },
            update: {
              name,
              kind: payload.kind || 'ROOM',
              capacity: Number(payload.capacity ?? 1),
              status: payload.status || 'AVAILABLE',
              turnaroundMinutes: Number(payload.turnaroundMinutes ?? 0),
              notes: payload.notes ?? null,
              isActive: payload.isActive !== false,
            },
            create: {
              organizationId: property.organizationId,
              propertyId,
              spaLocationId,
              name,
              code,
              kind: payload.kind || 'ROOM',
              capacity: Number(payload.capacity ?? 1),
              status: payload.status || 'AVAILABLE',
              turnaroundMinutes: Number(payload.turnaroundMinutes ?? 0),
              notes: payload.notes ?? null,
              isActive: payload.isActive !== false,
            },
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_APPOINTMENT_RESCHEDULED') {
          const appointmentId = String(payload.appointmentId || rawEvent.aggregateId);
          const updateData: any = {};
          if (payload.scheduledStart) updateData.scheduledStart = new Date(payload.scheduledStart);
          if (payload.scheduledEnd) updateData.scheduledEnd = new Date(payload.scheduledEnd);
          if (typeof payload.reason === 'string' && payload.reason.trim()) {
            const existingApp = await prisma.spaAppointment.findFirst({
              where: { id: appointmentId, organizationId: property.organizationId, propertyId },
              select: { notes: true },
            });
            const entry = `Rescheduled: ${payload.reason.trim()}`;
            updateData.notes = existingApp?.notes ? `${existingApp.notes}\n${entry}` : entry;
          }
          if (Object.keys(updateData).length > 0) {
            await prisma.spaAppointment.updateMany({
              where: { id: appointmentId, organizationId: property.organizationId, propertyId },
              data: updateData,
            });
          }
          if (Array.isArray(payload.items)) {
            for (const item of payload.items) {
              if (!item?.id) continue;
              const itemData: any = {};
              if (item.scheduledStart) itemData.scheduledStart = new Date(item.scheduledStart);
              if (item.scheduledEnd) itemData.scheduledEnd = new Date(item.scheduledEnd);
              if (item.durationMinutes != null) itemData.durationMinutes = Number(item.durationMinutes);
              if (Object.keys(itemData).length > 0) {
                await prisma.spaAppointmentItem.updateMany({
                  where: { id: item.id },
                  data: itemData,
                });
              }
            }
          }
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_APPOINTMENT_THERAPIST_ASSIGNED') {
          const appointmentId = String(payload.appointmentId || rawEvent.aggregateId);
          const itemId = payload.itemId ? String(payload.itemId) : null;
          const therapistId = payload.therapistId ? String(payload.therapistId) : null;
          const roomId = payload.roomId ? String(payload.roomId) : null;

          if (therapistId) {
            const targetItem = await prisma.spaAppointmentItem.findFirst({
              where: {
                ...(itemId ? { id: itemId } : {}),
                appointmentId,
                appointment: { organizationId: property.organizationId, propertyId },
              },
              select: { id: true },
            });

            if (targetItem) {
              await prisma.$transaction(async (tx) => {
                await tx.spaAppointmentItem.update({
                  where: { id: targetItem.id },
                  data: {
                    therapistId,
                    ...(roomId ? { roomId } : {}),
                  },
                });
                await tx.spaAppointmentItemTherapist.deleteMany({
                  where: {
                    appointmentItemId: targetItem.id,
                    OR: [{ role: 'PRIMARY' }, { therapistId }],
                  },
                });
                await tx.spaAppointmentItemTherapist.create({
                  data: {
                    appointmentItemId: targetItem.id,
                    therapistId,
                    role: 'PRIMARY',
                    commissionShare: 1,
                  },
                });
                await tx.spaTreatmentSession.updateMany({
                  where: { appointmentItemId: targetItem.id },
                  data: { therapistId },
                });
              });
            }
          }
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_INTAKE_SAVED') {
          const appointmentId = String(payload.appointmentId || rawEvent.aggregateId);
          const intakes = Array.isArray(payload.intakes) ? payload.intakes : [];
          await prisma.spaAppointmentIntake.deleteMany({ where: { appointmentId } });
          if (intakes.length > 0) {
            await prisma.spaAppointmentIntake.createMany({
              data: intakes.map((intake: any) => ({
                appointmentId,
                appointmentItemId: intake.appointmentItemId ?? null,
                fieldKey: String(intake.fieldKey),
                labelSnapshot: String(intake.labelSnapshot ?? intake.fieldKey),
                value: String(intake.value ?? ''),
                capturedAt: intake.capturedAt ? new Date(intake.capturedAt) : new Date(),
                capturedBy: intake.capturedBy ?? null,
              })),
            });
          }
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_CONSENT_SAVED') {
          const appointmentId = String(payload.appointmentId || rawEvent.aggregateId);
          const consents = Array.isArray(payload.consents) ? payload.consents : [];
          await prisma.spaAppointmentConsent.deleteMany({ where: { appointmentId } });
          if (consents.length > 0) {
            await prisma.spaAppointmentConsent.createMany({
              data: consents.map((consent: any) => ({
                appointmentId,
                appointmentItemId: consent.appointmentItemId ?? null,
                templateId: consent.templateId ?? null,
                titleSnapshot: String(consent.titleSnapshot ?? ''),
                bodySnapshot: String(consent.bodySnapshot ?? ''),
                version: Number(consent.version ?? 1),
                signedName: String(consent.signedName ?? ''),
                signedAt: consent.signedAt ? new Date(consent.signedAt) : new Date(),
                capturedBy: consent.capturedBy ?? null,
              })),
            });
          }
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
        } else if (eventType === 'SPA_RETAIL_BARCODE_UPDATED') {
          const retailProductId = String(payload.retailProductId || rawEvent.aggregateId || '').trim();
          const stockItemId = String(payload.stockItemId || '').trim();
          const posProductId = String(payload.posProductId || '').trim();
          const barcode = String(payload.barcode || '').trim();
          if (!barcode || (!retailProductId && !stockItemId && !posProductId)) {
            results.push({ eventId, status: 'FAILED', error: 'Invalid retail barcode update payload' });
          } else {
            await prisma.$transaction(async (tx) => {
              const retail = retailProductId
                ? await tx.spaRetailProduct.findFirst({
                    where: { id: retailProductId, propertyId, organizationId: property.organizationId },
                    select: { id: true, stockItemId: true, posProductId: true },
                  })
                : await tx.spaRetailProduct.findFirst({
                    where: {
                      propertyId,
                      organizationId: property.organizationId,
                      ...(stockItemId ? { stockItemId } : {}),
                      ...(posProductId ? { posProductId } : {}),
                    },
                    select: { id: true, stockItemId: true, posProductId: true },
                  });
              if (!retail) throw new Error('Retail product not found');

              await tx.spaRetailProduct.update({
                where: { id: retail.id },
                data: { barcode },
              });
              const resolvedStockId = stockItemId || retail.stockItemId;
              if (resolvedStockId) {
                await tx.stockItem.updateMany({
                  where: { id: resolvedStockId, propertyId },
                  data: { barcode },
                });
              }
              const resolvedPosId = posProductId || retail.posProductId;
              if (resolvedPosId) {
                await tx.posProduct.updateMany({
                  where: { id: resolvedPosId, propertyId },
                  data: { itemCode: barcode },
                });
              }
              await tx.auditLog.create({
                data: {
                  organizationId: property.organizationId,
                  propertyId,
                  userId: rawEvent.operatorId || payload.actorId || undefined,
                  action: 'SPA_RETAIL_BARCODE_OFFLINE_UPDATED',
                  resource: 'SPA_RETAIL_PRODUCT',
                  resourceId: retail.id,
                  requestId: operationId || eventId,
                  newValue: { barcode, stockItemId: resolvedStockId, posProductId: resolvedPosId, deviceId },
                },
              });
            });
            results.push({ eventId, status: 'APPLIED' });
          }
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
            requireOpenShift: false,
            allowHistoricalInactiveService: true,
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
        } else if (eventType === 'SPA_SHIFT_OPENED') {
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          await manageSpaShift({
            action: 'OPEN_SHIFT',
            id: payload.id || payload.sessionId || rawEvent.aggregateId,
            deviceId: deviceId || null,
            operationId,
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId ?? null,
            openingCash: Number(payload.openingCash ?? 0),
            notes: payload.notes ?? null,
            actorId: String(fallbackActor),
            fromOfflineSync: true,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_SHIFT_CASH_MOVEMENT') {
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          await manageSpaShift({
            action: 'CASH_MOVEMENT',
            operationId,
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId ?? null,
            deviceId: deviceId || null,
            sessionId: String(payload.sessionId || rawEvent.aggregateId),
            direction: String(payload.direction || '').toUpperCase() === 'CASH_OUT' ? 'CASH_OUT' : 'CASH_IN',
            amount: Number(payload.amount ?? 0),
            reason: String(payload.reason || 'Cash movement'),
            actorId: String(fallbackActor),
            fromOfflineSync: true,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_SHIFT_CLOSED') {
          const fallbackActor =
            rawEvent.operatorId ||
            payload.actorId ||
            (await prisma.staff.findFirst({ where: { organizationId: property.organizationId, userId: { not: null } }, select: { userId: true } }))?.userId ||
            property.organizationId;
          await manageSpaShift({
            action: 'CLOSE_SHIFT',
            operationId,
            organizationId: property.organizationId,
            propertyId,
            spaLocationId: payload.spaLocationId ?? null,
            deviceId: deviceId || null,
            sessionId: String(payload.sessionId || rawEvent.aggregateId),
            actualCash: Number(payload.actualCash ?? 0),
            declarationNotes: payload.declarationNotes ?? payload.notes ?? null,
            actorId: String(fallbackActor),
            fromOfflineSync: true,
          });
          results.push({ eventId, status: 'APPLIED' });
        } else if (eventType === 'SPA_GIFT_CARD_REDEEM') {
          const spaLocationId = String(payload.spaLocationId || rawEvent.aggregateId || '').trim();
          const targetCode = String(payload.code || '').trim().toUpperCase();
          const requestedAmount = Math.max(0, Number(payload.amount ?? 0));
          const redeemRef = String(payload.ref || operationId || eventId).trim();
          const redeemedAt = typeof payload.redeemedAt === 'string' && payload.redeemedAt
            ? payload.redeemedAt
            : new Date().toISOString();

          if (!spaLocationId || !targetCode || requestedAmount <= 0) {
            results.push({ eventId, status: 'FAILED', error: 'Invalid gift card redemption payload' });
          } else {
            await prisma.$transaction(async (tx) => {
              const loc = await tx.spaLocation.findFirst({
                where: { id: spaLocationId, propertyId, organizationId: property.organizationId },
                select: { id: true, deliveryFeeConfig: true },
              });
              if (!loc) throw new Error('Spa location not found');
              const obj =
                loc.deliveryFeeConfig && typeof loc.deliveryFeeConfig === 'object' && !Array.isArray(loc.deliveryFeeConfig)
                  ? { ...(loc.deliveryFeeConfig as Record<string, unknown>) }
                  : {};
              const rawCards = Array.isArray(obj.giftCards) ? [...obj.giftCards] : [];
              const idx = rawCards.findIndex(
                (item: any) =>
                  item && typeof item === 'object' && String(item.code || '').trim().toUpperCase() === targetCode,
              );
              if (idx < 0) throw new Error(`Gift card ${targetCode} not found`);

              const existing = { ...(rawCards[idx] as Record<string, any>) };
              const redemptions = Array.isArray(existing.redemptions) ? [...existing.redemptions] : [];
              if (redemptions.some((r: any) => String(r?.ref || '') === redeemRef)) {
                return;
              }
              const currentBalance = Math.max(0, Number(existing.remainingBalance ?? existing.amount ?? 0));
              const applied = Math.min(currentBalance, Math.round(requestedAmount * 100) / 100);
              const remaining = Math.max(0, Math.round((currentBalance - applied) * 100) / 100);
              existing.remainingBalance = remaining;
              existing.status = remaining <= 0.01 ? 'REDEEMED' : existing.status;
              existing.redemptions = [...redemptions, { amount: applied, ref: redeemRef, redeemedAt }];
              rawCards[idx] = existing;

              await tx.spaLocation.update({
                where: { id: loc.id },
                data: { deliveryFeeConfig: { ...obj, giftCards: rawCards } as any },
              });
              await tx.auditLog.create({
                data: {
                  organizationId: property.organizationId,
                  propertyId,
                  userId: rawEvent.operatorId || payload.actorId || undefined,
                  action: 'SPA_GIFT_CARD_OFFLINE_REDEEMED',
                  resource: 'SPA_LOCATION',
                  resourceId: loc.id,
                  requestId: operationId || eventId,
                  newValue: { code: targetCode, applied, remaining, ref: redeemRef, deviceId },
                },
              });
            });
            results.push({ eventId, status: 'APPLIED' });
          }
        } else if (eventType === 'SPA_ORDER_FULFILLMENT_UPDATED') {
          const targetOrderId = String(payload.orderId || rawEvent.aggregateId || '').trim();
          const nextStatus = String(payload.fulfillmentStatus || '').trim().toUpperCase();
          const extraNote = typeof payload.note === 'string' ? payload.note.trim() : '';
          if (!targetOrderId || !nextStatus) {
            results.push({ eventId, status: 'FAILED', error: 'Invalid fulfillment update payload' });
          } else {
            let noticeOrder: {
              orderNumber: string;
              notes: string | null;
              displayName: string | null;
              propertyName: string;
              propertyPhone: string | null;
            } | null = null;
            await prisma.$transaction(async (tx) => {
              const existing = await tx.posOrder.findFirst({
                where: { id: targetOrderId, propertyId },
                select: {
                  id: true,
                  orderNumber: true,
                  notes: true,
                  displayName: true,
                  property: { select: { name: true, phone: true } },
                },
              });
              if (!existing) throw new Error('Order not found');
              const cleaned = (existing.notes || '').replace(/\[FULFILLMENT:[A-Z_]+\]/gi, '').trim();
              const merged = [`[FULFILLMENT:${nextStatus}]`, cleaned, extraNote].filter(Boolean).join('\n');
              await tx.posOrder.update({
                where: { id: existing.id },
                data: { notes: merged },
              });
              await tx.auditLog.create({
                data: {
                  organizationId: property.organizationId,
                  propertyId,
                  userId: rawEvent.operatorId || payload.actorId || undefined,
                  action: 'SPA_ORDER_FULFILLMENT_UPDATED',
                  resource: 'POS_ORDER',
                  resourceId: existing.id,
                  requestId: operationId || eventId,
                  newValue: { fulfillmentStatus: nextStatus, note: extraNote || null, deviceId },
                },
              });
              noticeOrder = {
                orderNumber: existing.orderNumber,
                notes: existing.notes,
                displayName: existing.displayName,
                propertyName: existing.property?.name || 'Spa & Wellness',
                propertyPhone: existing.property?.phone ?? null,
              };
            });

            if (noticeOrder) {
              const info = noticeOrder as {
                orderNumber: string;
                notes: string | null;
                displayName: string | null;
                propertyName: string;
                propertyPhone: string | null;
              };
              const contact = extractOrderContactFromNotes(info.notes);
              await sendSpaFulfillmentNotifications({
                email: contact.email,
                phone: contact.phone,
                customerName: info.displayName,
                orderNumber: info.orderNumber,
                propertyName: info.propertyName,
                propertyPhone: info.propertyPhone,
                status: nextStatus,
                deliveryAddress: contact.deliveryAddress,
                note: extraNote || null,
              }).catch(() => {});
            }

            results.push({ eventId, status: 'APPLIED' });
          }
        } else if (eventType === 'SPA_CONSULTATION_REQUEST_UPDATED') {
          const requestId = String(payload.id || rawEvent.aggregateId || '');
          const nextStatus = String(payload.status || 'IN_PROGRESS').toUpperCase();
          if (!requestId || !['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(nextStatus)) {
            results.push({ eventId, status: 'FAILED', error: 'Invalid consultation request update payload' });
          } else {
            const ticket = await prisma.supportTicket.findFirst({
              where: { id: requestId, organizationId: property.organizationId },
            });
            const meta = (ticket?.metadata as Record<string, unknown> | null) ?? {};
            if (!ticket || meta.source !== 'SPA_CONSULTATION_REQUEST' || (meta.propertyId && String(meta.propertyId) !== propertyId)) {
              results.push({ eventId, status: 'CONFLICT', error: 'Consultation request not found for this property' });
            } else {
              const updatedMeta = {
                ...meta,
                ...(payload.staffNote !== undefined ? { staffNote: payload.staffNote } : {}),
                ...(payload.appointmentId ? { appointmentId: String(payload.appointmentId) } : {}),
                lastUpdatedAt: new Date().toISOString(),
              };
              await prisma.supportTicket.update({
                where: { id: ticket.id },
                data: {
                  status: nextStatus,
                  ...(payload.assignee !== undefined ? { assignee: payload.assignee || null } : {}),
                  resolvedAt: nextStatus === 'RESOLVED' || nextStatus === 'CLOSED' ? (ticket.resolvedAt ?? new Date()) : null,
                  metadata: updatedMeta as any,
                },
              });
              results.push({ eventId, status: 'APPLIED' });
            }
          }
        } else if (eventType === 'SPA_EXPENSE_RECORDED') {
          const claimNumber = String(payload.claimNumber || '').trim();
          const amount = Number(payload.amount || 0);
          const description = String(payload.description || '').trim();
          const category = String(payload.category || 'OTHER').trim().toUpperCase();
          const requestedPaymentMethod =
            String(payload.requestedPaymentMethod || 'CASH').toUpperCase() === 'BANK_TRANSFER'
              ? 'BANK_TRANSFER'
              : 'CASH';
          const staffId = String(rawEvent.operatorId || payload.actorId || '').trim();
          if (!claimNumber || !Number.isFinite(amount) || amount <= 0 || description.length < 3 || !staffId) {
            results.push({ eventId, status: 'FAILED', error: 'Invalid offline Spa expense payload' });
          } else {
            const existing = await prisma.expenseClaim.findFirst({ where: { claimNumber } });
            if (existing) {
              results.push({ eventId, status: 'APPLIED' });
            } else {
              const staffRow = await prisma.staff.findFirst({
                where: { id: staffId, organizationId: property.organizationId },
                select: { id: true },
              });
              if (!staffRow) {
                results.push({ eventId, status: 'CONFLICT', error: 'Submitting staff account not found for this organization' });
              } else {
                const created = await prisma.expenseClaim.create({
                  data: {
                    propertyId,
                    staffId: staffRow.id,
                    claimNumber,
                    category,
                    amount,
                    currency: String(payload.currency || 'NGN'),
                    description,
                    receiptUrl: payload.receiptUrl ? String(payload.receiptUrl) : null,
                    requestedPaymentMethod,
                    status: 'PENDING_APPROVAL',
                  },
                });
                await prisma.auditLog.create({
                  data: {
                    organizationId: property.organizationId,
                    propertyId,
                    userId: staffRow.id,
                    requestId: operationId || eventId,
                    action: 'SPA_EXPENSE_OFFLINE_RECORDED',
                    resource: 'EXPENSE_CLAIM',
                    resourceId: created.id,
                    newValue: {
                      claimNumber: created.claimNumber,
                      category: created.category,
                      amount: Number(created.amount),
                      requestedPaymentMethod,
                      deviceId: deviceId || payload.deviceId || null,
                    },
                  },
                }).catch(() => {});
                if (requestedPaymentMethod === 'CASH') {
                  await recordCashExpenseOnOpenShift({
                    propertyId,
                    actorId: staffRow.id,
                    claimNumber: created.claimNumber,
                    amount: Number(created.amount),
                    description: created.description,
                    category: created.category,
                  }).catch(() => {});
                }
                results.push({ eventId, status: 'APPLIED' });
              }
            }
          }
        } else if (eventType === 'SUPPORT_SYNC_ERROR') {
          const failedEventType = String(payload.failedEventType || 'UNKNOWN');
          const failedAggregateType = String(payload.failedAggregateType || 'SPA');
          const failedAggregateId = String(payload.failedAggregateId || rawEvent.aggregateId || propertyId);
          await createOfflineSyncTicket(prisma, {
            organizationId: property.organizationId,
            propertyId,
            deviceId: deviceId || undefined,
            operatorId: rawEvent.operatorId || payload.actorId || undefined,
            channel: 'SPA',
            idempotencyKey: operationId || eventId,
            eventType: failedEventType,
            aggregateType: failedAggregateType,
            aggregateId: failedAggregateId,
            error: String(payload.error || 'Unknown offline Spa synchronization error'),
            attemptCount: Number(payload.attemptCount || 0),
            occurredAt: payload.occurredAt || new Date().toISOString(),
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
