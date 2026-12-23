import prisma, { FolioItemSource, PaymentMethod, type Prisma } from '@hotel-pms/db';
import { randomUUID } from 'crypto';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { isNightAuditTransactionLocked } from '@/lib/night-audit-guard';
import { InventoryService } from '@/lib/inventory/InventoryService';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
import { PosPaymentAccountingService } from '@/lib/services/pos-payment-accounting-service';
import { applyAvailableFolioCredit } from '@/lib/finance/apply-folio-credit';
import { applyAvailableGuestLedgerCredit } from '@/lib/finance/apply-guest-ledger-credit';
import { reconcileFolioBalanceFromCounters } from '@/lib/finance/reconcile-folio-balance';
import {
  calculateSpaCheckoutSummary,
  evaluateSpaVoucher,
  type SpaCartLineInput,
  type SpaSplitPaymentInput,
  validateSpaSplitPayments,
} from '@/lib/spa/pos-utils';

import {
  awardSpaPointsInTx,
  ensureGuestInTx,
  getOrDefaultSpaLoyaltyProgram,
  redeemSpaPointsInTx,
  reverseLoyaltyForRefundInTx,
} from '@/lib/spa/loyalty-service';

async function ensureSpaServiceProductCategory(tx: any, outletId: string) {
  let category = await tx.productCategory.findFirst({
    where: { outletId, name: 'Spa Treatments' },
  });
  if (!category) {
    category = await tx.productCategory.create({
      data: {
        outletId,
        name: 'Spa Treatments',
        sortOrder: 10,
        fnbClass: 'OTHER',
        isActive: true,
      },
    });
  }
  return category;
}

async function ensureSpaServicePosProductInTx(
  tx: any,
  params: { propertyId: string; outletId: string; spaServiceId: string; actorId?: string | null },
) {
  const service = await tx.spaService.findUnique({ where: { id: params.spaServiceId } });
  if (!service) throw new Error(`Spa service not found: ${params.spaServiceId}`);
  if (service.posProductId) {
    const prod = await tx.posProduct.findUnique({ where: { id: service.posProductId } });
    if (prod) return { service, posProduct: prod };
  }

  const category = await ensureSpaServiceProductCategory(tx, params.outletId);
  const itemCode = `SPAS-${service.id.slice(0, 8).toUpperCase()}`;
  const posProduct = await tx.posProduct.create({
    data: {
      propertyId: params.propertyId,
      categoryId: category.id,
      name: service.name,
      itemCode,
      description: service.description,
      image: service.imageUrl ?? null,
      price: service.price,
      taxRate: service.taxRate,
      taxTreatment: service.taxTreatment,
      inventoryMode: 'NON_STOCK',
      isActive: true,
      createdBy: params.actorId ?? null,
    },
  });
  const updatedService = await tx.spaService.update({
    where: { id: service.id },
    data: { posProductId: posProduct.id },
  });
  return { service: updatedService, posProduct };
}

export async function getSpaPosWorkspace(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
}) {
  const defaultLoc = await ensureDefaultSpaLocation(params.organizationId, params.propertyId);
  const location = params.spaLocationId
    ? await prisma.spaLocation.findFirst({
        where: { id: params.spaLocationId, organizationId: params.organizationId, propertyId: params.propertyId },
        include: { posOutlet: true, warehouse: true },
      }) || defaultLoc
    : defaultLoc;

  const operatingMode = await getSpaOperatingMode(params.propertyId);
  const outletId = location.posOutletId;

  const [services, retailProducts, appointments, openSessions, recentOrders, vouchers, loyaltyProgram] = await Promise.all([
    prisma.spaService.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: location.id, isActive: true },
      include: {
        category: { select: { id: true, name: true } },
        variants: {
          where: { isActive: true },
          orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
          select: {
            id: true,
            name: true,
            code: true,
            price: true,
            durationMinutes: true,
            bufferMinutes: true,
            isDefault: true,
          },
        },
        addonLinks: {
          include: { addon: true },
          orderBy: { sortOrder: 'asc' },
        },
        productRecommendations: {
          where: { isActive: true },
          include: { posProduct: { select: { id: true, name: true, price: true, itemCode: true, image: true } } },
          orderBy: { priority: 'asc' },
        },
      },
      orderBy: [{ name: 'asc' }],
    }),
    prisma.spaRetailProduct.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: location.id, isActive: true },
      include: {
        posProduct: { select: { id: true, name: true, itemCode: true, price: true, taxRate: true, taxTreatment: true, image: true } },
        stockItem: { select: { id: true, name: true, baseUnit: true, quantityOnHand: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    }),
    prisma.spaAppointment.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: location.id,
        status: { in: ['CONFIRMED', 'BOOKED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'] },
        posOrderId: null,
      },
      include: {
        items: {
          include: {
            service: { select: { id: true, name: true, price: true, taxRate: true, taxTreatment: true, posProductId: true, imageUrl: true } },
            therapist: { select: { id: true, displayName: true } },
            therapists: { include: { therapist: { select: { id: true, displayName: true } } }, orderBy: { role: 'asc' } },
            room: { select: { id: true, name: true } },
            equipment: { select: { id: true, name: true, extraFee: true } },
            session: { select: { id: true, status: true, recommendedProductNote: true } },
          },
          orderBy: { scheduledStart: 'asc' },
        },
      },
      orderBy: [{ scheduledStart: 'asc' }],
      take: 60,
    }),
    outletId
      ? prisma.posSession.findMany({
          where: { propertyId: params.propertyId, outletId, status: 'OPEN' },
          orderBy: { openedAt: 'desc' },
          take: 5,
        })
      : [],
    outletId
      ? prisma.posOrder.findMany({
          where: { propertyId: params.propertyId, outletId },
          include: {
            items: { select: { id: true, productName: true, quantity: true, unitPrice: true, total: true } },
            payments: { select: { id: true, method: true, amount: true, status: true, paidAt: true } },
          },
          orderBy: [{ createdAt: 'desc' }],
          take: 25,
        })
      : [],
    prisma.spaVoucher.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, isActive: true },
      orderBy: [{ createdAt: 'desc' }],
      take: 50,
    }),
    getOrDefaultSpaLoyaltyProgram(prisma, params.organizationId, params.propertyId).then((prog) => ({
      ...prog,
      earnCurrencyUnit: Number(prog.earnCurrencyUnit),
      earnPointsPerUnit: Number(prog.earnPointsPerUnit),
      nairaPerPoint: Number(prog.nairaPerPoint),
    })),
  ]);

  return {
    operatingMode,
    propertyId: params.propertyId,
    location,
    services,
    retailProducts,
    appointments,
    openSessions,
    recentOrders,
    vouchers,
    loyaltyProgram,
  };
}

export async function checkoutSpaOrder(input: {
  id?: string;
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  appointmentId?: string | null;
  sessionId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  guestId?: string | null;
  reservationId?: string | null;
  roomId?: string | null;
  folioId?: string | null;
  roomNumber?: string | null;
  discountAmount?: number;
  voucherCode?: string | null;
  redeemPoints?: number | null;
  notes?: string | null;
  items: SpaCartLineInput[];
  payments: SpaSplitPaymentInput[];
  actorId: string;
  staffId?: string | null;
  operationId: string;
  deviceId?: string | null;
}) {
  if (!input.items.length) throw new Error('Cart cannot be empty');

  return prisma.$transaction(async (tx) => {
    const existingOrder = await tx.posOrder.findUnique({
      where: { operationId: input.operationId },
      include: { items: true, payments: true },
    });
    if (existingOrder) {
      return { order: existingOrder, idempotent: true };
    }

    const defaultLoc = await ensureDefaultSpaLocation(input.organizationId, input.propertyId);
    const loc = input.spaLocationId
      ? (await tx.spaLocation.findFirst({ where: { id: input.spaLocationId, propertyId: input.propertyId } })) || defaultLoc
      : defaultLoc;
    if (!loc.posOutletId) throw new Error('Spa POS outlet is not provisioned');

    const outlet = await tx.posOutlet.findUniqueOrThrow({ where: { id: loc.posOutletId } });
    const property = await tx.property.findUniqueOrThrow({
      where: { id: input.propertyId },
      select: { id: true, organizationId: true, propertyType: true, businessDate: true, timezone: true, baseCurrency: true },
    });
    const operatingMode = property.propertyType === 'STANDALONE_SPA' ? 'STANDALONE' : 'HOTEL_INTEGRATED';
    const businessDate = property.businessDate || getPropertyBusinessDate(property.timezone);

    if (await isNightAuditTransactionLocked(input.propertyId, businessDate)) {
      throw new Error('Night audit is in progress. Spa POS checkout is temporarily paused.');
    }

    // Re-price Spa service lines from the live catalogue. Client names and prices are not trusted.
    type PosItemSnapshot = {
      serviceCodeSnapshot: string;
      serviceDepartmentSnapshot: string;
      serviceTypeSnapshot: string;
      variantNameSnapshot: string | null;
      addonsSnapshot: Array<{ id: string; name: string; code: string; price: number; durationMinutes: number }>;
    };
    const pricedItems: SpaCartLineInput[] = [];
    const itemSnapshots: Array<PosItemSnapshot | null> = [];
    for (const line of input.items) {
      if (line.kind !== 'SERVICE' || !line.spaServiceId) {
        pricedItems.push(line);
        itemSnapshots.push(null);
        continue;
      }
      const service = await tx.spaService.findFirst({
        where: {
          id: line.spaServiceId,
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          spaLocationId: loc.id,
          isActive: true,
        },
      });
      if (!service) throw new Error('Selected Spa service is inactive or does not belong to this location');

      const variant = line.variantId
        ? await tx.spaServiceVariant.findFirst({
            where: { id: line.variantId, spaServiceId: service.id, isActive: true },
          })
        : await tx.spaServiceVariant.findFirst({
            where: { spaServiceId: service.id, isDefault: true, isActive: true },
          });
      if (line.variantId && !variant) {
        throw new Error(`Selected variant is not available for ${service.name}`);
      }

      const requestedAddonIds = Array.from(new Set((line.addonIds ?? []).filter((id): id is string => Boolean(id))));
      const addonLinks = requestedAddonIds.length
        ? await tx.spaServiceAddonLink.findMany({
            where: {
              spaServiceId: service.id,
              addonId: { in: requestedAddonIds },
              addon: { isActive: true },
              OR: [{ variantId: null }, ...(variant ? [{ variantId: variant.id }] : [])],
            },
            include: { addon: true },
          })
        : [];
      const addons = requestedAddonIds.map((addonId) => {
        const link = addonLinks.find((l) => l.addonId === addonId);
        if (!link) throw new Error(`Selected add-on is not available for ${service.name}`);
        return link.addon;
      });

      const basePrice = Number(variant?.price ?? service.price);
      const addonsTotal = addons.reduce((sum, addon) => sum + Number(addon.price), 0);
      const unitPrice = Math.round((basePrice + addonsTotal + Number.EPSILON) * 100) / 100;
      if (Math.abs(unitPrice - Number(line.unitPrice)) > 0.01) {
        throw new Error(
          `SPA_PRICE_MISMATCH: ${service.name} must be billed at ${unitPrice} but the cart sent ${Number(line.unitPrice)}. Refresh the cart and try again.`,
        );
      }

      pricedItems.push({
        ...line,
        name: service.name,
        unitPrice,
        taxRate: Number(variant?.taxRate ?? service.taxRate),
        taxTreatment: service.taxTreatment,
      });
      itemSnapshots.push({
        serviceCodeSnapshot: service.code,
        serviceDepartmentSnapshot: service.department || 'SPA',
        serviceTypeSnapshot: service.serviceType || service.treatmentType || 'OTHER',
        variantNameSnapshot: variant?.name ?? null,
        addonsSnapshot: addons.map((addon) => ({
          id: addon.id,
          name: addon.name,
          code: addon.code,
          price: Number(addon.price),
          durationMinutes: addon.durationMinutes,
        })),
      });
    }

    // Resolve hotel folio if ROOM_CHARGE is among split legs
    let resolvedFolioId = input.folioId || null;
    let resolvedReservationId = input.reservationId || null;
    let resolvedRoomId = input.roomId || null;

    if (input.payments.some((p) => p.method === 'ROOM_CHARGE')) {
      if (operatingMode === 'STANDALONE') {
        throw new Error('Room charging is unavailable on Standalone Spa accounts');
      }
      const folio = resolvedFolioId
        ? await tx.folio.findUnique({ where: { id: resolvedFolioId }, include: { reservation: true } })
        : resolvedReservationId
          ? await tx.folio.findFirst({
              where: { propertyId: input.propertyId, reservationId: resolvedReservationId, status: 'OPEN', type: 'ROOM' },
              include: { reservation: true },
            })
          : null;
      if (!folio) throw new Error('Open Hotel Room Folio not found for this guest');
      if (folio.status === 'CLOSED') throw new Error('Selected hotel folio is closed');
      if (folio.reservation && folio.reservation.status !== 'CHECKED_IN') {
        throw new Error('Hotel guest must be currently checked in to charge a room');
      }
      resolvedFolioId = folio.id;
      resolvedReservationId = folio.reservationId;
    }

    let effectiveDiscount = Number(input.discountAmount ?? 0);
    if (input.voucherCode && input.voucherCode.trim().length > 0) {
      const normalizedCode = input.voucherCode.trim().toUpperCase();
      const voucher = await tx.spaVoucher.findFirst({
        where: {
          organizationId: input.organizationId,
          code: normalizedCode,
        },
      });
      if (!voucher) throw new Error(`Promo voucher "${normalizedCode}" was not found`);
      const preVoucher = calculateSpaCheckoutSummary({
        items: pricedItems,
        discountAmount: 0,
        taxMode: String(outlet.taxMode || 'INCLUSIVE').toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE',
        serviceChargeRate: Number(outlet.serviceChargeRate ?? 0),
      });
      const evaluated = evaluateSpaVoucher({
        voucher: {
          code: voucher.code,
          name: voucher.name,
          discountType: voucher.discountType,
          value: Number(voucher.value),
          minSpend: voucher.minSpend != null ? Number(voucher.minSpend) : null,
          maxUses: voucher.maxUses,
          usedCount: voucher.usedCount,
          expiresAt: voucher.expiresAt,
          isActive: voucher.isActive,
        },
        grossAmount: preVoucher.grossTotal,
      });
      effectiveDiscount = Math.max(effectiveDiscount, evaluated.discountAmount);
      await tx.spaVoucher.update({
        where: { id: voucher.id },
        data: { usedCount: { increment: 1 } },
      });
    }

    const taxMode = String(outlet.taxMode || 'INCLUSIVE').toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE';
    const serviceChargeRate = Number(outlet.serviceChargeRate ?? 0);
    const resolvedOrderId = input.id ?? randomUUID();
    const orderNumber = `SPA-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    let resolvedGuestId = input.guestId || null;
    if (!resolvedGuestId && input.appointmentId) {
      const appt = await tx.spaAppointment.findUnique({
        where: { id: input.appointmentId },
        select: { guestId: true },
      });
      resolvedGuestId = appt?.guestId || null;
    }
    if (!resolvedGuestId && resolvedFolioId) {
      const folioRow = await tx.folio.findUnique({
        where: { id: resolvedFolioId },
        select: { guestId: true, reservation: { select: { primaryGuestId: true } } },
      });
      resolvedGuestId = folioRow?.guestId || folioRow?.reservation?.primaryGuestId || null;
    }
    const loyaltyProgramInTx = await getOrDefaultSpaLoyaltyProgram(tx, input.organizationId, input.propertyId);
    if (
      !resolvedGuestId &&
      ((input.redeemPoints && input.redeemPoints > 0) ||
        (input.customerPhone?.trim() && loyaltyProgramInTx.isEnabled))
    ) {
      resolvedGuestId = await ensureGuestInTx(tx, {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
      });
    }

    const preLoyaltySummary = calculateSpaCheckoutSummary({
      items: pricedItems,
      discountAmount: effectiveDiscount,
      taxMode,
      serviceChargeRate,
    });

    let loyaltyRedemption: Awaited<ReturnType<typeof redeemSpaPointsInTx>> | null = null;
    if (input.redeemPoints && input.redeemPoints > 0) {
      if (!resolvedGuestId) {
        throw new Error('Select or register a guest profile before redeeming loyalty points');
      }
      loyaltyRedemption = await redeemSpaPointsInTx(tx, {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        guestId: resolvedGuestId,
        billTotal: preLoyaltySummary.netTotal,
        requestedPoints: input.redeemPoints,
        referenceType: 'POS_ORDER',
        referenceId: resolvedOrderId,
        description: `Redeemed on Spa POS order ${orderNumber}`,
        actorId: input.actorId,
        operationId: `${input.operationId}_redeem`,
      });
      effectiveDiscount = Math.round((effectiveDiscount + loyaltyRedemption.discountAmount) * 100) / 100;
    }

    const summary = calculateSpaCheckoutSummary({
      items: pricedItems,
      discountAmount: effectiveDiscount,
      taxMode,
      serviceChargeRate,
    });

    validateSpaSplitPayments({
      payments: input.payments,
      netTotal: summary.netTotal,
      operatingMode,
      hasFolioId: Boolean(resolvedFolioId),
    });

    // Resolve or lazily open an active Spa POS shift session
    let posSession = input.sessionId
      ? await tx.posSession.findFirst({ where: { id: input.sessionId, outletId: outlet.id, status: 'OPEN' } })
      : null;
    if (!posSession) {
      posSession = await tx.posSession.findFirst({
        where: { propertyId: input.propertyId, outletId: outlet.id, status: 'OPEN', controlStatus: 'OPEN' },
        orderBy: { openedAt: 'desc' },
      });
    }
    if (!posSession) {
      posSession = await tx.posSession.create({
        data: {
          propertyId: input.propertyId,
          outletId: outlet.id,
          businessDate,
          status: 'OPEN',
          controlStatus: 'OPEN',
          bankType: 'CENTRAL',
          bankingModel: 'CENTRAL_CASHIER',
          openingCash: 0,
          openedBy: input.actorId,
        },
      });
    }
    const resolvedStaffId =
      input.staffId ||
      (await tx.staff.findFirst({ where: { userId: input.actorId, organizationId: input.organizationId }, select: { id: true } }))?.id ||
      null;

    // Resolve each cart item to a real PosProduct so InventoryService and GL accounting work seamlessly
    const resolvedItems: Array<{
      productId: string;
      productName: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
      taxRate: number;
      taxAmount: number;
      total: number;
      snapshot: PosItemSnapshot | null;
    }> = [];

    for (let i = 0; i < pricedItems.length; i++) {
      const line = pricedItems[i];
      const taxLine = summary.lines[i];
      let productId = line.posProductId || null;

      if (line.kind === 'SERVICE' && line.spaServiceId) {
        const ensured = await ensureSpaServicePosProductInTx(tx, {
          propertyId: input.propertyId,
          outletId: outlet.id,
          spaServiceId: line.spaServiceId,
          actorId: input.actorId,
        });
        productId = ensured.posProduct.id;
      } else if (!productId) {
        const cat = await ensureSpaServiceProductCategory(tx, outlet.id);
        const existingAdHoc = await tx.posProduct.findFirst({
          where: {
            propertyId: input.propertyId,
            categoryId: cat.id,
            name: line.name,
            inventoryMode: 'NON_STOCK',
            isActive: true,
          },
          select: { id: true },
        });
        if (existingAdHoc) {
          productId = existingAdHoc.id;
        } else {
          const adHoc = await tx.posProduct.create({
            data: {
              propertyId: input.propertyId,
              categoryId: cat.id,
              name: line.name,
              price: line.unitPrice,
              taxRate: Number(line.taxRate ?? 0),
              taxTreatment: line.taxTreatment || 'STANDARD',
              inventoryMode: 'NON_STOCK',
              isActive: true,
              createdBy: input.actorId,
            },
          });
          productId = adHoc.id;
        }
      }

      if (!productId) {
        throw new Error(`Unable to resolve POS product for item "${line.name}"`);
      }

      resolvedItems.push({
        productId,
        productName: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        subtotal: taxLine.subtotal,
        taxRate: taxLine.taxRate,
        taxAmount: taxLine.taxAmount,
        total: taxLine.total,
        snapshot: itemSnapshots[i] ?? null,
      });
    }

    await GLMappingService.ensureSpaGlAccounts(input.propertyId, tx);

    const order = await tx.posOrder.create({
      data: {
        id: resolvedOrderId,
        propertyId: input.propertyId,
        outletId: outlet.id,
        sessionId: posSession.id,
        serverStaffId: resolvedStaffId || undefined,
        folioId: resolvedFolioId || undefined,
        reservationId: resolvedReservationId || undefined,
        roomId: resolvedRoomId || undefined,
        orderNumber,
        orderType: 'WALK_IN',
        status: 'SUBMITTED',
        paymentStatus: 'UNPAID',
        businessDate,
        subtotal: summary.subtotal,
        taxAmount: summary.taxAmount,
        discount: summary.discount,
        serviceCharge: summary.serviceCharge,
        total: summary.netTotal,
        displayName: input.customerName.trim(),
        tableNumber: input.roomNumber || undefined,
        notes: input.notes || undefined,
        operationId: input.operationId,
        deviceId: input.deviceId || undefined,
        items: {
          create: resolvedItems.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            subtotal: it.subtotal,
            taxRate: it.taxRate,
            taxAmount: it.taxAmount,
            total: it.total,
            ...(it.snapshot
              ? {
                  serviceCodeSnapshot: it.snapshot.serviceCodeSnapshot,
                  serviceDepartmentSnapshot: it.snapshot.serviceDepartmentSnapshot,
                  serviceTypeSnapshot: it.snapshot.serviceTypeSnapshot,
                  variantNameSnapshot: it.snapshot.variantNameSnapshot,
                  addonsSnapshot: it.snapshot.addonsSnapshot as unknown as Prisma.InputJsonValue,
                }
              : {}),
            kitchenStatus: 'COMPLETED',
          })),
        },
      },
      include: {
        property: true,
        outlet: true,
        items: { include: { product: { include: { category: true, spaRetailProduct: { select: { id: true } } } } } },
      },
    });

    const createdPayments = [];
    for (let idx = 0; idx < input.payments.length; idx++) {
      const leg = input.payments[idx];
      const legOpId = `${input.operationId}_leg_${idx}`;

      if (leg.method === 'ROOM_CHARGE' && resolvedFolioId) {
        const folio = await tx.folio.findUniqueOrThrow({ where: { id: resolvedFolioId }, include: { reservation: true } });
        if (folio.corporateAccountId) {
          const corp = await tx.corporateAccount.findUnique({ where: { id: folio.corporateAccountId } });
          if (!corp || !corp.isActive) throw new Error('Corporate account inactive');
          if (Number(corp.creditLimit) > 0 && !corp.exemptFromHighBalance && Number(folio.balance) + leg.amount > Number(corp.creditLimit)) {
            throw new Error('CREDIT_LIMIT_EXCEEDED: Spa charge exceeds corporate credit limit');
          }
        }

        await tx.folioItem.create({
          data: {
            folioId: folio.id,
            businessDate,
            type: 'CHARGE',
            source: FolioItemSource.SPA,
            revenueCategory: 'OTHER',
            revenueClass: 'SPA',
            description: `Spa Room Charge - Order #${order.orderNumber}`,
            quantity: 1,
            unitAmount: leg.amount,
            amount: leg.amount,
            currency: property.baseCurrency || 'NGN',
            baseAmount: leg.amount,
            posTransactionId: order.id,
            postedBy: input.actorId,
            operationId: `folio_chg_${legOpId}`,
            reservationId: resolvedReservationId || folio.reservationId,
            guestId: folio.guestId,
          },
        });

        await tx.folio.update({
          where: { id: folio.id },
          data: { totalCharges: { increment: leg.amount }, balance: { increment: leg.amount } },
        });

        const sameFolioApplied = await applyAvailableFolioCredit(tx, {
          folioId: folio.id,
          propertyId: input.propertyId,
          guestId: folio.guestId,
          reservationId: resolvedReservationId || folio.reservationId,
          amount: leg.amount,
          currency: property.baseCurrency || 'NGN',
          source: 'SPA',
          description: `Applied folio credit to Spa charge - Order #${order.orderNumber}`,
          appliedBy: input.actorId,
          operationKey: `SPA_CREDIT:${legOpId}`,
          businessDate,
        });

        if (property.organizationId && folio.guestId && (resolvedReservationId || folio.reservationId)) {
          await applyAvailableGuestLedgerCredit(tx, {
            folioId: folio.id,
            propertyId: input.propertyId,
            organizationId: property.organizationId,
            guestId: folio.guestId,
            reservationId: (resolvedReservationId || folio.reservationId)!,
            amount: Math.max(0, leg.amount - sameFolioApplied),
            currency: property.baseCurrency || 'NGN',
            appliedBy: input.actorId,
            operationKey: `SPA_CREDIT:${legOpId}`,
            businessDate,
            description: `Applied previous-stay guest credit to Spa charge - Order #${order.orderNumber}`,
          });
        }
        await reconcileFolioBalanceFromCounters(tx, folio.id);
      }

      const payment = await tx.posPayment.create({
        data: {
          orderId: order.id,
          method: leg.method as PaymentMethod,
          amount: leg.amount,
          currency: property.baseCurrency || 'NGN',
          status: 'CONFIRMED',
          sessionId: posSession.id,
          processedById: resolvedStaffId || undefined,
          reference: leg.reference || order.orderNumber,
          operationId: legOpId,
          businessDate,
          deviceId: input.deviceId || undefined,
          paidAt: new Date(),
          ...(leg.method === 'ROOM_CHARGE'
            ? {
                verificationStatus: 'VERIFIED',
                verifiedAt: new Date(),
                verificationNotes: 'Automatically verified: posted to checked-in guest folio from Spa POS.',
              }
            : {}),
        },
      });
      createdPayments.push(payment);

      if (leg.method === 'CASH') {
        await tx.posSession.update({
          where: { id: posSession.id },
          data: { cashSales: { increment: leg.amount } },
        });
      }

      await PosPaymentAccountingService.processPaymentAccounting(
        tx,
        payment,
        order as any,
        resolvedStaffId || input.actorId,
      );
    }

    // Deduct retail product inventory (treatments have inventoryMode = NON_STOCK)
    await InventoryService.commitSaleInTransaction(tx, order.id, input.actorId, `SPA_SALE_${input.operationId}`);

    const closedOrder = await tx.posOrder.update({
      where: { id: order.id },
      data: {
        paymentStatus: 'PAID',
        status: 'CLOSED',
        closedAt: new Date(),
      },
      include: { items: true, payments: true },
    });

    if (input.appointmentId) {
      await tx.spaAppointment.updateMany({
        where: { id: input.appointmentId, organizationId: input.organizationId, propertyId: input.propertyId },
        data: { posOrderId: closedOrder.id },
      });
    }

    let loyaltyAward: Awaited<ReturnType<typeof awardSpaPointsInTx>> | null = null;
    if (resolvedGuestId && summary.netTotal > 0) {
      let serviceGross = 0;
      let retailGross = 0;
      for (let i = 0; i < pricedItems.length; i++) {
        const lineTotal = Number(summary.lines[i]?.total ?? 0);
        if (pricedItems[i].kind === 'SERVICE') {
          serviceGross += lineTotal;
        } else {
          retailGross += lineTotal;
        }
      }
      const grossLines = serviceGross + retailGross;
      const serviceAmountPaid =
        grossLines > 0 ? Math.round(((serviceGross / grossLines) * summary.netTotal) * 100) / 100 : summary.netTotal;
      const retailAmountPaid = Math.round((summary.netTotal - serviceAmountPaid) * 100) / 100;

      loyaltyAward = await awardSpaPointsInTx(tx, {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        guestId: resolvedGuestId,
        serviceAmountPaid,
        retailAmountPaid,
        referenceType: 'POS_ORDER',
        referenceId: closedOrder.id,
        description: `Earned on Spa POS order ${closedOrder.orderNumber}`,
        actorId: input.actorId,
        operationId: `${input.operationId}_earn`,
      });
    }

    return {
      order: closedOrder,
      payments: createdPayments,
      summary,
      loyalty: {
        guestId: resolvedGuestId,
        redeemedPoints: loyaltyRedemption?.pointsUsed ?? 0,
        discountAmount: loyaltyRedemption?.discountAmount ?? 0,
        pointsEarned: loyaltyAward?.pointsEarned ?? 0,
        tierName: loyaltyAward?.tierName ?? null,
        pointsBalance: loyaltyAward?.balanceAfter ?? loyaltyRedemption?.balanceAfter ?? null,
      },
    };
  });
}

export async function refundSpaOrder(input: {
  organizationId: string;
  propertyId: string;
  orderId: string;
  reason: string;
  actorId: string;
  operationId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existingVoid = await tx.posVoid.findUnique({ where: { operationId: input.operationId } });
    if (existingVoid) return { success: true, idempotent: true };

    const order = await tx.posOrder.findFirst({
      where: { id: input.orderId, propertyId: input.propertyId },
      include: {
        property: { select: { organizationId: true, baseCurrency: true } },
        payments: true,
      },
    });
    if (!order) throw new Error('Spa POS order not found');
    if (order.status === 'VOIDED') throw new Error('Order has already been refunded/voided');

    await InventoryService.restoreSale(order.id, input.actorId, `SPA_REFUND_${input.operationId}`, tx);

    await tx.posVoid.create({
      data: {
        orderId: order.id,
        reason: input.reason.trim(),
        authorizerId: input.actorId,
        businessDate: order.businessDate,
        operationId: input.operationId,
      },
    });

    let cashTotal = 0;
    const confirmedPayments = order.payments.filter((p) => p.status === 'CONFIRMED' || p.status === 'PAID');
    for (const pay of confirmedPayments) {
      await tx.posPayment.update({
        where: { id: pay.id },
        data: { status: 'REFUNDED' },
      });
      if (pay.method === 'CASH') {
        cashTotal += Number(pay.amount);
      }

      const assetAccountId = await GLMappingService.getAssetAccountForMethod(order.propertyId, pay.method);
      const refundGlAccount = await tx.chartOfAccount.findFirst({
        where: { propertyId: order.propertyId, code: '4910', isActive: true },
      });
      if (refundGlAccount) {
        const payAmt = Number(pay.amount);
        await GeneralLedgerService.postJournal(
          {
            userId: input.actorId,
            propertyIds: [order.propertyId],
            organizationId: input.organizationId,
            role: 'SYSTEM',
            permissions: [],
            outletIds: [],
          } as any,
          {
            propertyId: order.propertyId,
            entryDate: order.businessDate,
            reference: `REFUND-${order.orderNumber}`,
            description: `Spa POS Refund (${input.reason}) - Order #${order.orderNumber}`,
            sourceModule: 'POS',
            lines: [
              {
                accountId: refundGlAccount.id,
                debit: payAmt,
                credit: 0,
                description: `Spa refund contra-revenue for ${order.orderNumber}`,
                sourceType: 'POS_REFUND',
                sourceId: pay.id,
                outletId: order.outletId,
              },
              {
                accountId: assetAccountId,
                debit: 0,
                credit: payAmt,
                description: `Spa refund reversal (${pay.method}) for ${order.orderNumber}`,
                sourceType: 'POS_REFUND',
                sourceId: pay.id,
                outletId: order.outletId,
              },
            ],
          },
          tx,
        );
      }
    }

    if (cashTotal > 0 && order.sessionId) {
      await tx.posSession.update({
        where: { id: order.sessionId },
        data: { cashRefunds: { increment: cashTotal } },
      });
    }

    if (order.folioId) {
      const folioCharges = await tx.folioItem.findMany({
        where: { folioId: order.folioId, posTransactionId: order.id, type: 'CHARGE', voidedAt: null },
      });
      for (const fi of folioCharges) {
        await tx.folioItem.create({
          data: {
            folioId: order.folioId,
            businessDate: order.businessDate,
            type: 'ADJUSTMENT',
            source: FolioItemSource.SPA,
            revenueCategory: 'OTHER',
            revenueClass: 'SPA',
            description: `Refund reversal: ${fi.description} (${input.reason})`,
            quantity: 1,
            unitAmount: -Math.abs(Number(fi.amount)),
            amount: -Math.abs(Number(fi.amount)),
            currency: fi.currency,
            baseAmount: -Math.abs(Number(fi.baseAmount)),
            postedBy: input.actorId,
            operationId: `folio_ref_${input.operationId}_${fi.id}`,
            reservationId: fi.reservationId,
            guestId: fi.guestId,
          },
        });
      }
      await reconcileFolioBalanceFromCounters(tx, order.folioId);
    }

    await tx.posOrder.update({
      where: { id: order.id },
      data: { status: 'VOIDED', updatedBy: input.actorId },
    });

    await tx.spaAppointment.updateMany({
      where: { posOrderId: order.id },
      data: { posOrderId: null },
    });

    await reverseLoyaltyForRefundInTx(tx, {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      referenceId: order.id,
      actorId: input.actorId,
      operationId: input.operationId,
    });

    return { success: true, orderId: order.id };
  });
}
