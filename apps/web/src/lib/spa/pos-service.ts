import prisma, { FolioItemSource, PaymentMethod, type Prisma } from '@hotel-pms/db';
import { randomUUID } from 'crypto';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { resolveSpaVariantUnitPrice } from '@hotel-pms/types';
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
    ? (await prisma.spaLocation.findFirst({
        where: { id: params.spaLocationId, organizationId: params.organizationId, propertyId: params.propertyId },
        include: { posOutlet: true, warehouse: true },
      })) || defaultLoc
    : defaultLoc;

  const operatingMode = await getSpaOperatingMode(params.propertyId);
  const outletId = location.posOutletId;
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  const [
    property,
    services,
    retailProducts,
    therapists,
    appointments,
    openSessions,
    recentOrders,
    todayOrders,
    vouchers,
    loyaltyProgram,
    packages,
    membershipPlans,
  ] = await Promise.all([
    prisma.property.findUnique({
      where: { id: params.propertyId },
      select: {
        id: true,
        name: true,
        address: true,
        city: true,
        state: true,
        country: true,
        phone: true,
        email: true,
        baseCurrency: true,
      },
    }),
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
        stockItem: { select: { id: true, name: true, baseUnit: true, quantityOnHand: true, reorderLevel: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    }),
    prisma.spaTherapist.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: location.id, isActive: true },
      select: {
        id: true,
        displayName: true,
        specialties: true,
        acceptingWalkIns: true,
        qualifiedServices: { select: { serviceId: true } },
      },
      orderBy: [{ displayName: 'asc' }],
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
            service: {
              select: {
                id: true,
                name: true,
                price: true,
                taxRate: true,
                taxTreatment: true,
                posProductId: true,
                imageUrl: true,
                department: true,
                serviceType: true,
              },
            },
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
      take: 80,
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
            serverStaff: { select: { id: true, firstName: true, lastName: true } },
            items: {
              select: {
                id: true,
                productName: true,
                quantity: true,
                unitPrice: true,
                subtotal: true,
                taxAmount: true,
                total: true,
                notes: true,
                serviceDepartmentSnapshot: true,
                serviceTypeSnapshot: true,
                variantNameSnapshot: true,
              },
            },
            payments: {
              select: {
                id: true,
                method: true,
                amount: true,
                status: true,
                reference: true,
                paidAt: true,
              },
            },
            voids: {
              select: { id: true, reason: true, authorizerId: true, createdAt: true },
              orderBy: { createdAt: 'desc' },
            },
            spaAppointments: { select: { id: true, appointmentNumber: true }, take: 1 },
          },
          orderBy: [{ createdAt: 'desc' }],
          take: 60,
        })
      : [],
    outletId
      ? prisma.posOrder.findMany({
          where: { propertyId: params.propertyId, outletId, createdAt: { gte: todayStart } },
          include: {
            items: {
              select: {
                quantity: true,
                total: true,
                serviceCodeSnapshot: true,
                serviceDepartmentSnapshot: true,
                product: { select: { spaRetailProduct: { select: { id: true } } } },
              },
            },
            payments: { select: { method: true, amount: true, status: true } },
            spaAppointments: { select: { id: true }, take: 1 },
          },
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
    prisma.spaPackage.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, isActive: true },
      orderBy: [{ createdAt: 'desc' }],
      take: 40,
    }),
    prisma.spaMembershipPlan.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, isActive: true },
      orderBy: [{ createdAt: 'desc' }],
      take: 40,
    }),
  ]);

  let todaySales = 0;
  let transactionCount = 0;
  let servicesSold = 0;
  let productsSold = 0;
  let outstandingBalances = 0;
  let unpaidCount = 0;
  let walkInCount = 0;
  let appointmentCount = 0;
  const paymentMethodBreakdown: Record<string, number> = {};

  for (const ord of todayOrders) {
    if (ord.status === 'VOIDED' || ord.status === 'CANCELLED') continue;
    transactionCount += 1;
    const total = Number(ord.total || 0);
    todaySales += total;
    if (ord.spaAppointments && ord.spaAppointments.length > 0) appointmentCount += 1;
    else walkInCount += 1;

    let paid = 0;
    for (const p of ord.payments) {
      if (p.status === 'CONFIRMED' || p.status === 'PAID') {
        const amt = Number(p.amount || 0);
        paid += amt;
        paymentMethodBreakdown[p.method] = Math.round(((paymentMethodBreakdown[p.method] || 0) + amt) * 100) / 100;
      }
    }
    const due = Math.max(0, total - paid);
    if (due > 0.5 || ord.paymentStatus === 'UNPAID' || ord.paymentStatus === 'PARTIALLY_PAID') {
      outstandingBalances += due;
      unpaidCount += 1;
    }
    for (const it of ord.items) {
      const qty = Number(it.quantity || 0);
      const isRetail = !it.serviceCodeSnapshot && !it.serviceDepartmentSnapshot && Boolean(it.product?.spaRetailProduct);
      if (isRetail) productsSold += qty;
      else servicesSold += qty;
    }
  }

  return {
    operatingMode,
    propertyId: params.propertyId,
    property,
    location,
    services,
    retailProducts,
    therapists: therapists.map((t) => ({
      id: t.id,
      displayName: t.displayName,
      specialties: t.specialties,
      acceptingWalkIns: t.acceptingWalkIns,
      qualifiedServiceIds: t.qualifiedServices.map((q) => q.serviceId),
    })),
    appointments,
    openSessions,
    recentOrders,
    vouchers,
    loyaltyProgram,
    packages,
    membershipPlans,
    posMetrics: {
      todaySales: Math.round(todaySales * 100) / 100,
      transactionCount,
      servicesSold,
      productsSold,
      avgTicket: transactionCount > 0 ? Math.round((todaySales / transactionCount) * 100) / 100 : 0,
      outstandingBalances: Math.round(outstandingBalances * 100) / 100,
      unpaidCount,
      walkInCount,
      appointmentCount,
      paymentMethodBreakdown,
    },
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
  tipAmount?: number;
  allowPartial?: boolean;
  voucherCode?: string | null;
  redeemPoints?: number | null;
  notes?: string | null;
  items: SpaCartLineInput[];
  payments: SpaSplitPaymentInput[];
  actorId: string;
  staffId?: string | null;
  operationId: string;
  deviceId?: string | null;
  requireOpenShift?: boolean;
  allowHistoricalInactiveService?: boolean;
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
      let service = await tx.spaService.findFirst({
        where: {
          id: line.spaServiceId,
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          spaLocationId: loc.id,
          isActive: true,
        },
      });
      if (!service && input.allowHistoricalInactiveService) {
        service = await tx.spaService.findFirst({
          where: {
            id: line.spaServiceId,
            organizationId: input.organizationId,
            propertyId: input.propertyId,
          },
        });
      }
      if (!service) throw new Error('Selected Spa service is inactive or does not belong to this location');

      let variant = line.variantId
        ? await tx.spaServiceVariant.findFirst({
            where: { id: line.variantId, spaServiceId: service.id, isActive: true },
          })
        : await tx.spaServiceVariant.findFirst({
            where: { spaServiceId: service.id, isDefault: true, isActive: true },
          });
      if (!variant && line.variantId && input.allowHistoricalInactiveService) {
        variant = await tx.spaServiceVariant.findFirst({
          where: { id: line.variantId, spaServiceId: service.id },
        });
      }
      if (line.variantId && !variant && !input.allowHistoricalInactiveService) {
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
      const addons = requestedAddonIds
        .map((addonId) => {
          const link = addonLinks.find((l) => l.addonId === addonId);
          if (!link) {
            if (input.allowHistoricalInactiveService) return null;
            throw new Error(`Selected add-on is not available for ${service.name}`);
          }
          return link.addon;
        })
        .filter((a): a is NonNullable<typeof a> => a !== null);

      const basePrice = resolveSpaVariantUnitPrice(Number(service.price), variant ? Number(variant.price) : null);
      const addonsTotal = addons.reduce((sum, addon) => sum + Number(addon.price), 0);
      const catalogUnitPrice = Math.round((basePrice + addonsTotal + Number.EPSILON) * 100) / 100;
      const submittedUnitPrice = Number(line.unitPrice);
      const hasPriceMismatch = Math.abs(catalogUnitPrice - submittedUnitPrice) > 0.01;
      if (hasPriceMismatch && !input.allowHistoricalInactiveService) {
        throw new Error(
          `SPA_PRICE_MISMATCH: ${service.name} must be billed at ${catalogUnitPrice} but the cart sent ${submittedUnitPrice}. Refresh the cart and try again.`,
        );
      }
      const unitPrice =
        input.allowHistoricalInactiveService && Number.isFinite(submittedUnitPrice) && submittedUnitPrice >= 0
          ? Math.round((submittedUnitPrice + Number.EPSILON) * 100) / 100
          : catalogUnitPrice;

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
      tipAmount: input.tipAmount ?? 0,
      taxMode,
      serviceChargeRate,
    });

    const paymentCheck = validateSpaSplitPayments({
      payments: input.payments,
      netTotal: summary.netTotal,
      operatingMode,
      hasFolioId: Boolean(resolvedFolioId),
      allowPartial: input.allowPartial,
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
    if (!posSession && input.requireOpenShift !== false) {
      throw new Error('Active cashier shift required. Open a shift before processing POS transactions.');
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
      notes: string | null;
      snapshot: PosItemSnapshot | null;
    }> = [];

    for (let i = 0; i < pricedItems.length; i++) {
      const line = pricedItems[i];
      const taxLine = summary.lines[i];
      let productId = line.posProductId || null;

      if (line.kind === 'SERVICE' && line.spaServiceId) {
        if (input.requireOpenShift !== false) {
          const svcRow = await tx.spaService.findFirst({
            where: { id: line.spaServiceId, organizationId: input.organizationId, propertyId: input.propertyId },
            select: { isActive: true, name: true },
          });
          if (!svcRow || !svcRow.isActive) {
            throw new Error(`Service "${line.name}" is inactive or unavailable for sale.`);
          }
        }
        const ensured = await ensureSpaServicePosProductInTx(tx, {
          propertyId: input.propertyId,
          outletId: outlet.id,
          spaServiceId: line.spaServiceId,
          actorId: input.actorId,
        });
        productId = ensured.posProduct.id;
      } else if (line.kind === 'RETAIL' && productId && input.requireOpenShift !== false) {
        const retailRow = await tx.spaRetailProduct.findFirst({
          where: {
            organizationId: input.organizationId,
            propertyId: input.propertyId,
            spaLocationId: loc.id,
            posProductId: productId,
          },
          include: {
            stockItem: { select: { quantityOnHand: true, name: true } },
            posProduct: { select: { isActive: true, name: true } },
          },
        });
        if (retailRow && (!retailRow.isActive || (retailRow.posProduct && !retailRow.posProduct.isActive))) {
          throw new Error(`Product "${line.name}" is inactive or unavailable for sale.`);
        }
        if (retailRow?.stockItem && Number(retailRow.stockItem.quantityOnHand ?? 0) < Number(line.quantity || 1)) {
          throw new Error(
            `Insufficient stock for "${line.name}" (available: ${Number(retailRow.stockItem.quantityOnHand ?? 0)}).`,
          );
        }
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

      const itemNoteParts: string[] = [];
      if (line.specialistName?.trim()) itemNoteParts.push(`Specialist: ${line.specialistName.trim()}`);
      if (line.notes?.trim()) itemNoteParts.push(line.notes.trim());

      resolvedItems.push({
        productId,
        productName: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        subtotal: taxLine.subtotal,
        taxRate: taxLine.taxRate,
        taxAmount: taxLine.taxAmount,
        total: taxLine.total,
        notes: itemNoteParts.length > 0 ? itemNoteParts.join(' | ') : null,
        snapshot: itemSnapshots[i] ?? null,
      });
    }

    await GLMappingService.ensureSpaGlAccounts(input.propertyId, tx);

    const orderNoteParts: string[] = [];
    if (input.notes?.trim()) orderNoteParts.push(input.notes.trim());
    if (summary.tipAmount > 0) orderNoteParts.push(`Tip: ₦${summary.tipAmount.toFixed(2)}`);
    if (input.voucherCode?.trim()) orderNoteParts.push(`Voucher: ${input.voucherCode.trim().toUpperCase()}`);
    if (resolvedGuestId) orderNoteParts.push(`GuestRef:${resolvedGuestId}`);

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
        notes: orderNoteParts.length > 0 ? orderNoteParts.join(' | ') : undefined,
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
            notes: it.notes || undefined,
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

    const isFullyPaid = paymentCheck.paymentStatus === 'PAID';
    const nextPaymentStatus =
      paymentCheck.paymentStatus === 'PAID'
        ? 'PAID'
        : paymentCheck.paymentStatus === 'PARTIAL'
          ? 'PARTIALLY_PAID'
          : 'UNPAID';

    // Only commit finalized retail inventory deduction once full payment is recorded and verified.
    if (isFullyPaid) {
      await InventoryService.commitSaleInTransaction(tx, order.id, input.actorId, `SPA_SALE_${input.operationId}`);
    }

    const closedOrder = await tx.posOrder.update({
      where: { id: order.id },
      data: {
        paymentStatus: nextPaymentStatus,
        status: isFullyPaid ? 'CLOSED' : 'SUBMITTED',
        closedAt: isFullyPaid ? new Date() : null,
      },
      include: {
        serverStaff: { select: { id: true, firstName: true, lastName: true } },
        items: true,
        payments: true,
      },
    });

    if (input.appointmentId && isFullyPaid) {
      await tx.spaAppointment.updateMany({
        where: { id: input.appointmentId, organizationId: input.organizationId, propertyId: input.propertyId },
        data: { posOrderId: closedOrder.id },
      });
    }

    let loyaltyAward: Awaited<ReturnType<typeof awardSpaPointsInTx>> | null = null;
    if (isFullyPaid && resolvedGuestId && summary.netBeforeTip > 0) {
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
        grossLines > 0 ? Math.round(((serviceGross / grossLines) * summary.netBeforeTip) * 100) / 100 : summary.netBeforeTip;
      const retailAmountPaid = Math.round((summary.netBeforeTip - serviceAmountPaid) * 100) / 100;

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
      balanceDue: paymentCheck.balanceDue,
      loyalty: {
        guestId: resolvedGuestId,
        redeemedPoints: loyaltyRedemption?.pointsUsed ?? 0,
        discountAmount: loyaltyRedemption?.discountAmount ?? 0,
        pointsEarned: loyaltyAward?.pointsEarned ?? 0,
        tierName: loyaltyAward?.tierName ?? null,
        pointsBalance: loyaltyAward?.balanceAfter ?? loyaltyRedemption?.balanceAfter ?? null,
      },
    };
  }, { maxWait: 15000, timeout: 60000 });
}

export async function settleSpaOrderBalance(input: {
  organizationId: string;
  propertyId: string;
  orderId: string;
  folioId?: string | null;
  reservationId?: string | null;
  guestId?: string | null;
  payments: SpaSplitPaymentInput[];
  actorId: string;
  operationId: string;
  requireOpenShift?: boolean;
}) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.posOrder.findFirst({
      where: { id: input.orderId, propertyId: input.propertyId },
      include: {
        property: { select: { id: true, organizationId: true, propertyType: true, businessDate: true, timezone: true, baseCurrency: true } },
        outlet: true,
        items: true,
        payments: true,
      },
    });
    if (!order) throw new Error('Spa POS order not found');
    if (order.status === 'VOIDED' || order.status === 'CANCELLED') {
      throw new Error('Cannot collect payment on a voided or cancelled order');
    }

    const total = Number(order.total || 0);
    const alreadyPaid = order.payments
      .filter((p) => p.status === 'CONFIRMED' || p.status === 'PAID')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const remaining = Math.round(Math.max(0, total - alreadyPaid) * 100) / 100;
    if (remaining <= 0.5) {
      return { order, alreadyPaid: true, balanceDue: 0 };
    }

    const operatingMode = order.property.propertyType === 'STANDALONE_SPA' ? 'STANDALONE' : 'HOTEL_INTEGRATED';
    const businessDate = order.property.businessDate || getPropertyBusinessDate(order.property.timezone);
    const resolvedFolioId = input.folioId || order.folioId || null;
    const resolvedReservationId = input.reservationId || order.reservationId || null;

    const addCheck = validateSpaSplitPayments({
      payments: input.payments,
      netTotal: remaining,
      operatingMode,
      hasFolioId: Boolean(resolvedFolioId),
      allowPartial: true,
    });

    const resolvedStaffId =
      (await tx.staff.findFirst({ where: { userId: input.actorId, organizationId: input.organizationId }, select: { id: true } }))?.id ||
      order.serverStaffId ||
      null;

    // Ensure open session for cash tracking & enforce shift requirement
    const openSession = await tx.posSession.findFirst({
      where: { propertyId: input.propertyId, outletId: order.outletId, status: 'OPEN', controlStatus: 'OPEN' },
      orderBy: { openedAt: 'desc' },
      select: { id: true },
    });
    if (!openSession && input.requireOpenShift !== false) {
      throw new Error('Active cashier shift required. Open a shift before collecting balance payments.');
    }
    const sessionId = openSession?.id ?? order.sessionId ?? null;

    for (let idx = 0; idx < input.payments.length; idx++) {
      const leg = input.payments[idx];
      const legOpId = `${input.operationId}_settle_${idx}`;

      if (leg.method === 'ROOM_CHARGE' && resolvedFolioId) {
        const folio = await tx.folio.findUniqueOrThrow({ where: { id: resolvedFolioId }, include: { reservation: true } });
        if (folio.status === 'CLOSED') throw new Error('Selected hotel folio is closed');
        await tx.folioItem.create({
          data: {
            folioId: folio.id,
            businessDate,
            type: 'CHARGE',
            source: FolioItemSource.SPA,
            revenueCategory: 'OTHER',
            revenueClass: 'SPA',
            description: `Spa Balance Settlement - Order #${order.orderNumber}`,
            quantity: 1,
            unitAmount: leg.amount,
            amount: leg.amount,
            currency: order.property.baseCurrency || 'NGN',
            baseAmount: leg.amount,
            posTransactionId: order.id,
            postedBy: input.actorId,
            operationId: `folio_settle_${legOpId}`,
            reservationId: resolvedReservationId || folio.reservationId,
            guestId: folio.guestId,
          },
        });
        await tx.folio.update({
          where: { id: folio.id },
          data: { totalCharges: { increment: leg.amount }, balance: { increment: leg.amount } },
        });
        await reconcileFolioBalanceFromCounters(tx, folio.id);
      }

      const payment = await tx.posPayment.create({
        data: {
          orderId: order.id,
          method: leg.method as PaymentMethod,
          amount: leg.amount,
          currency: order.property.baseCurrency || 'NGN',
          status: 'CONFIRMED',
          sessionId: sessionId || undefined,
          processedById: resolvedStaffId || undefined,
          reference: leg.reference || order.orderNumber,
          operationId: legOpId,
          businessDate,
          paidAt: new Date(),
        },
      });

      if (leg.method === 'CASH' && sessionId) {
        await tx.posSession.update({
          where: { id: sessionId },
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

    const isNowPaid = addCheck.balanceDue <= 0.5;
    if (isNowPaid) {
      await InventoryService.commitSaleInTransaction(
        tx,
        order.id,
        input.actorId,
        `SPA_SALE_${order.operationId || order.id}`,
      );
    }

    const updatedOrder = await tx.posOrder.update({
      where: { id: order.id },
      data: {
        paymentStatus: isNowPaid ? 'PAID' : 'PARTIALLY_PAID',
        status: isNowPaid ? 'CLOSED' : 'SUBMITTED',
        closedAt: isNowPaid ? new Date() : null,
        folioId: resolvedFolioId || order.folioId || undefined,
      },
      include: {
        serverStaff: { select: { id: true, firstName: true, lastName: true } },
        items: true,
        payments: true,
      },
    });

    if (isNowPaid) {
      const guestMatch = order.notes?.match(/GuestRef:([0-9a-f-]{36})/i);
      const resolvedGuestId = input.guestId || guestMatch?.[1] || null;
      if (resolvedGuestId && total > 0) {
        await awardSpaPointsInTx(tx, {
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          guestId: resolvedGuestId,
          serviceAmountPaid: total,
          retailAmountPaid: 0,
          referenceType: 'POS_ORDER',
          referenceId: order.id,
          description: `Earned on settled Spa POS order ${order.orderNumber}`,
          actorId: input.actorId,
          operationId: `${input.operationId}_earn`,
        }).catch(() => {});
      }
    }

    return { order: updatedOrder, balanceDue: addCheck.balanceDue };
  }, { maxWait: 15000, timeout: 60000 });
}

export async function refundSpaOrder(input: {
  organizationId: string;
  propertyId: string;
  orderId: string;
  reason: string;
  amount?: number;
  mode?: 'REFUND' | 'VOID';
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

    const confirmedPayments = order.payments.filter((p) => p.status === 'CONFIRMED' || p.status === 'PAID');
    const totalConfirmed = confirmedPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const isPartialRefund =
      input.mode !== 'VOID' &&
      input.amount != null &&
      input.amount > 0 &&
      input.amount < totalConfirmed - 0.5;

    if (isPartialRefund) {
      const partialAmt = Math.round(Number(input.amount) * 100) / 100;
      await tx.posVoid.create({
        data: {
          orderId: order.id,
          reason: `[Partial Refund ₦${partialAmt.toLocaleString()}] ${input.reason.trim()}`,
          authorizerId: input.actorId,
          businessDate: order.businessDate,
          operationId: input.operationId,
        },
      });

      const primaryPay = confirmedPayments[0];
      if (primaryPay) {
        const assetAccountId = await GLMappingService.getAssetAccountForMethod(order.propertyId, primaryPay.method);
        const refundGlAccount = await tx.chartOfAccount.findFirst({
          where: { propertyId: order.propertyId, code: '4910', isActive: true },
        });
        if (refundGlAccount) {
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
              reference: `PREFUND-${order.orderNumber}`,
              description: `Spa POS Partial Refund (${input.reason}) - Order #${order.orderNumber}`,
              sourceModule: 'POS',
              lines: [
                {
                  accountId: refundGlAccount.id,
                  debit: partialAmt,
                  credit: 0,
                  description: `Partial refund contra-revenue for ${order.orderNumber}`,
                  sourceType: 'POS_REFUND',
                  sourceId: primaryPay.id,
                  outletId: order.outletId,
                },
                {
                  accountId: assetAccountId,
                  debit: 0,
                  credit: partialAmt,
                  description: `Partial refund (${primaryPay.method}) for ${order.orderNumber}`,
                  sourceType: 'POS_REFUND',
                  sourceId: primaryPay.id,
                  outletId: order.outletId,
                },
              ],
            },
            tx,
          );
        }
        if (primaryPay.method === 'CASH' && order.sessionId) {
          await tx.posSession.update({
            where: { id: order.sessionId },
            data: { cashRefunds: { increment: partialAmt } },
          });
        }
      }

      const nextNotes = [order.notes, `Partial Refund: ₦${partialAmt.toFixed(2)} (${input.reason.trim()})`]
        .filter(Boolean)
        .join(' | ');
      await tx.posOrder.update({
        where: { id: order.id },
        data: { notes: nextNotes, updatedBy: input.actorId },
      });

      return { success: true, orderId: order.id, partial: true, refundedAmount: partialAmt };
    }

    await InventoryService.restoreSale(order.id, input.actorId, `SPA_REFUND_${input.operationId}`, tx);

    await tx.posVoid.create({
      data: {
        orderId: order.id,
        reason: `[${input.mode === 'VOID' ? 'Void' : 'Full Refund'}] ${input.reason.trim()}`,
        authorizerId: input.actorId,
        businessDate: order.businessDate,
        operationId: input.operationId,
      },
    });

    let cashTotal = 0;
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
  }, { maxWait: 15000, timeout: 60000 });
}

export async function getSpaShiftOverview(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
}) {
  const defaultLoc = await ensureDefaultSpaLocation(params.organizationId, params.propertyId);
  const loc = params.spaLocationId
    ? (await prisma.spaLocation.findFirst({
        where: { id: params.spaLocationId, organizationId: params.organizationId, propertyId: params.propertyId },
      })) || defaultLoc
    : defaultLoc;

  if (!loc.posOutletId) {
    return { activeShift: null, recentShifts: [], breakdown: {}, voidCount: 0, outstandingCount: 0, auditTrail: [] };
  }

  const [activeShift, recentShifts] = await Promise.all([
    prisma.posSession.findFirst({
      where: { propertyId: params.propertyId, outletId: loc.posOutletId, status: 'OPEN' },
      include: {
        primaryOperator: { select: { id: true, firstName: true, lastName: true } },
        controlAudits: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
      orderBy: { openedAt: 'desc' },
    }),
    prisma.posSession.findMany({
      where: { propertyId: params.propertyId, outletId: loc.posOutletId, status: { not: 'OPEN' } },
      include: { primaryOperator: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { closedAt: 'desc' },
      take: 15,
    }),
  ]);

  const breakdown: Record<string, number> = {};
  let totalSales = 0;
  let totalRefunds = 0;
  let voidCount = 0;
  let outstandingCount = 0;

  if (activeShift) {
    const orders = await prisma.posOrder.findMany({
      where: { propertyId: params.propertyId, sessionId: activeShift.id },
      include: { payments: true },
    });
    for (const o of orders) {
      if (o.status === 'VOIDED') {
        voidCount += 1;
        totalRefunds += Number(o.total || 0);
        continue;
      }
      totalSales += Number(o.total || 0);
      if (o.paymentStatus === 'UNPAID' || o.paymentStatus === 'PARTIALLY_PAID') {
        outstandingCount += 1;
      }
      for (const p of o.payments) {
        if (p.status === 'CONFIRMED' || p.status === 'PAID') {
          breakdown[p.method] = Math.round(((breakdown[p.method] || 0) + Number(p.amount || 0)) * 100) / 100;
        }
      }
    }
  }

  const expectedCash = activeShift
    ? Math.round(
        (Number(activeShift.openingCash || 0) +
          Number(activeShift.cashSales || 0) +
          Number(activeShift.cashIn || 0) -
          Number(activeShift.cashOut || 0) -
          Number(activeShift.cashRefunds || 0)) *
          100,
      ) / 100
    : 0;

  return {
    locationId: loc.id,
    activeShift: activeShift
      ? {
          id: activeShift.id,
          status: activeShift.status,
          controlStatus: activeShift.controlStatus,
          openedAt: activeShift.openedAt.toISOString(),
          businessDate: activeShift.businessDate.toISOString(),
          cashierName: activeShift.primaryOperator
            ? `${activeShift.primaryOperator.firstName} ${activeShift.primaryOperator.lastName}`.trim()
            : 'Cashier',
          openingCash: Number(activeShift.openingCash),
          cashSales: Number(activeShift.cashSales),
          cashRefunds: Number(activeShift.cashRefunds),
          cashIn: Number(activeShift.cashIn),
          cashOut: Number(activeShift.cashOut),
          expectedCash,
          totalSales: Math.round(totalSales * 100) / 100,
          totalRefunds: Math.round(totalRefunds * 100) / 100,
        }
      : null,
    breakdown,
    voidCount,
    outstandingCount,
    auditTrail: activeShift?.controlAudits.map((a) => ({
      id: a.id,
      action: a.action,
      reason: a.reason,
      createdAt: a.createdAt.toISOString(),
    })) ?? [],
    recentShifts: recentShifts.map((s) => ({
      id: s.id,
      status: s.status,
      businessDate: s.businessDate.toISOString(),
      openedAt: s.openedAt.toISOString(),
      closedAt: s.closedAt?.toISOString() ?? null,
      cashierName: s.primaryOperator
        ? `${s.primaryOperator.firstName} ${s.primaryOperator.lastName}`.trim()
        : 'Cashier',
      openingCash: Number(s.openingCash),
      expectedCash: Number(s.expectedCash),
      actualCash: s.actualCash != null ? Number(s.actualCash) : null,
      variance: s.variance != null ? Number(s.variance) : null,
      cashSales: Number(s.cashSales),
      cashRefunds: Number(s.cashRefunds),
      reasonNotes: s.reasonNotes,
    })),
  };
}

export async function manageSpaShift(
  input:
    | {
        action: 'OPEN_SHIFT';
        id?: string | null;
        deviceId?: string | null;
        operationId?: string | null;
        organizationId: string;
        propertyId: string;
        spaLocationId?: string | null;
        openingCash: number;
        notes?: string | null;
        actorId: string;
        fromOfflineSync?: boolean;
      }
    | {
        action: 'CASH_MOVEMENT';
        operationId?: string | null;
        organizationId: string;
        propertyId: string;
        spaLocationId?: string | null;
        deviceId?: string | null;
        sessionId: string;
        direction: 'CASH_IN' | 'CASH_OUT';
        amount: number;
        reason: string;
        actorId: string;
        fromOfflineSync?: boolean;
      }
    | {
        action: 'CLOSE_SHIFT';
        operationId?: string | null;
        organizationId: string;
        propertyId: string;
        spaLocationId?: string | null;
        deviceId?: string | null;
        sessionId: string;
        actualCash: number;
        declarationNotes?: string | null;
        actorId: string;
        fromOfflineSync?: boolean;
      },
) {
  if (input.action === 'OPEN_SHIFT') {
    if (input.id) {
      const existingById = await prisma.posSession.findFirst({
        where: { id: input.id, propertyId: input.propertyId },
      });
      if (existingById) return { shift: existingById, duplicate: true };
    }

    const defaultLoc = await ensureDefaultSpaLocation(input.organizationId, input.propertyId);
    const loc = input.spaLocationId
      ? (await prisma.spaLocation.findFirst({ where: { id: input.spaLocationId, propertyId: input.propertyId } })) || defaultLoc
      : defaultLoc;
    if (!loc.posOutletId) throw new Error('Spa POS outlet is not configured');

    const property = await prisma.property.findUniqueOrThrow({
      where: { id: input.propertyId },
      select: { businessDate: true, timezone: true },
    });
    const businessDate = property.businessDate || getPropertyBusinessDate(property.timezone);
    const existing = await prisma.posSession.findFirst({
      where: { propertyId: input.propertyId, outletId: loc.posOutletId, status: 'OPEN' },
    });
    if (existing) {
      // Preserve offline shift ID -> active server shift ID mapping so follow-up
      // CASH_MOVEMENT / CLOSE_SHIFT events referencing input.id resolve cleanly.
      if (input.id && input.id !== existing.id) {
        await prisma.shiftControlAudit.upsert({
          where: { idempotencyKey: `spa-shift-alias-${input.id}` },
          update: {},
          create: {
            propertyId: input.propertyId,
            posSessionId: existing.id,
            action: 'OFFLINE_SHIFT_ALIAS',
            fromStatus: 'OPEN',
            toStatus: 'OPEN',
            performedBy: input.actorId,
            reason: `Mapped offline shift ${input.id} to active server shift ${existing.id}`,
            idempotencyKey: `spa-shift-alias-${input.id}`,
          },
        });
      }
      return { shift: existing, alreadyOpen: true };
    }

    const staff = await prisma.staff.findFirst({
      where: { userId: input.actorId, organizationId: input.organizationId },
      select: { id: true },
    });

    const shift = await prisma.$transaction(async (tx) => {
      const created = await tx.posSession.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          propertyId: input.propertyId,
          outletId: loc.posOutletId!,
          ...(input.deviceId ? { deviceId: input.deviceId } : {}),
          businessDate,
          status: 'OPEN',
          controlStatus: 'OPEN',
          bankType: 'CENTRAL',
          bankingModel: 'CENTRAL_CASHIER',
          openingCash: input.openingCash,
          expectedCash: input.openingCash,
          openedBy: input.actorId,
          primaryOperatorId: staff?.id ?? null,
          reasonNotes: input.notes || null,
        },
      });
      const idemKey = input.operationId || `spa-shift-open-${created.id}`;
      await tx.shiftControlAudit.upsert({
        where: { idempotencyKey: idemKey },
        update: {},
        create: {
          propertyId: input.propertyId,
          posSessionId: created.id,
          action: 'OPEN_SHIFT',
          toStatus: 'OPEN',
          performedBy: input.actorId,
          reason: input.notes || `Opened shift with ₦${Number(input.openingCash).toLocaleString()} float`,
          idempotencyKey: idemKey,
        },
      });
      return created;
    });
    return { shift };
  }

  if (input.action === 'CASH_MOVEMENT') {
    const idemKey = input.operationId || `spa-shift-${input.direction.toLowerCase()}-${input.sessionId}-${randomUUID()}`;
    if (input.operationId) {
      const priorAudit = await prisma.shiftControlAudit.findUnique({
        where: { idempotencyKey: input.operationId },
      });
      if (priorAudit) {
        const existingSession = await prisma.posSession.findFirst({
          where: { id: input.sessionId, propertyId: input.propertyId },
        });
        return { shift: existingSession, duplicate: true };
      }
    }

    return prisma.$transaction(async (tx) => {
      let session = await tx.posSession.findFirst({
        where: { id: input.sessionId, propertyId: input.propertyId, status: 'OPEN' },
      });
      if (!session && input.fromOfflineSync) {
        const alias = await tx.shiftControlAudit.findUnique({
          where: { idempotencyKey: `spa-shift-alias-${input.sessionId}` },
          select: { posSessionId: true },
        });
        if (alias?.posSessionId) {
          session = await tx.posSession.findFirst({
            where: { id: alias.posSessionId, propertyId: input.propertyId, status: 'OPEN' },
          });
        }
        if (!session && input.deviceId) {
          session = await tx.posSession.findFirst({
            where: { propertyId: input.propertyId, deviceId: input.deviceId, status: 'OPEN' },
            orderBy: { openedAt: 'desc' },
          });
        }
        if (!session) {
          return { shift: null, skipped: true, reason: 'Active shift not found or already closed' };
        }
      }
      if (!session) throw new Error('Active shift not found');

      const amount = Math.round(Number(input.amount) * 100) / 100;
      const nextCashIn = Number(session.cashIn) + (input.direction === 'CASH_IN' ? amount : 0);
      const nextCashOut = Number(session.cashOut) + (input.direction === 'CASH_OUT' ? amount : 0);
      const expectedCash =
        Math.round(
          (Number(session.openingCash) + Number(session.cashSales) + nextCashIn - nextCashOut - Number(session.cashRefunds)) * 100,
        ) / 100;

      const updated = await tx.posSession.update({
        where: { id: session.id },
        data: {
          cashIn: nextCashIn,
          cashOut: nextCashOut,
          expectedCash,
        },
      });
      await tx.shiftControlAudit.create({
        data: {
          propertyId: input.propertyId,
          posSessionId: session.id,
          action: input.direction,
          performedBy: input.actorId,
          reason: `${input.direction === 'CASH_IN' ? 'Added' : 'Withdrew'} ₦${amount.toLocaleString()}: ${input.reason}`,
          idempotencyKey: idemKey,
        },
      });
      return { shift: updated };
    });
  }

  // CLOSE_SHIFT
  return prisma.$transaction(async (tx) => {
    let existing = await tx.posSession.findFirst({
      where: { id: input.sessionId, propertyId: input.propertyId },
    });
    if (!existing && input.fromOfflineSync) {
      const alias = await tx.shiftControlAudit.findUnique({
        where: { idempotencyKey: `spa-shift-alias-${input.sessionId}` },
        select: { posSessionId: true },
      });
      if (alias?.posSessionId) {
        existing = await tx.posSession.findFirst({
          where: { id: alias.posSessionId, propertyId: input.propertyId },
        });
      }
      if (!existing && input.deviceId) {
        existing = await tx.posSession.findFirst({
          where: { propertyId: input.propertyId, deviceId: input.deviceId, status: 'OPEN' },
          orderBy: { openedAt: 'desc' },
        });
      }
      if (!existing && input.spaLocationId) {
        const loc = await tx.spaLocation.findFirst({
          where: { id: input.spaLocationId, propertyId: input.propertyId },
          select: { posOutletId: true },
        });
        if (loc?.posOutletId) {
          existing = await tx.posSession.findFirst({
            where: { propertyId: input.propertyId, outletId: loc.posOutletId, status: 'OPEN' },
            orderBy: { openedAt: 'desc' },
          });
        }
      }
      if (!existing) {
        return {
          shift: null,
          expectedCash: 0,
          actualCash: Math.round(Number(input.actualCash) * 100) / 100,
          variance: 0,
          duplicate: true,
          skipped: true,
        };
      }
    }
    if (!existing) throw new Error('Active shift not found or already closed');
    if (existing.status === 'CLOSED') {
      return {
        shift: existing,
        expectedCash: Number(existing.expectedCash),
        actualCash: Number(existing.actualCash ?? 0),
        variance: Number(existing.variance ?? 0),
        duplicate: true,
      };
    }

    const expectedCash =
      Math.round(
        (Number(existing.openingCash) +
          Number(existing.cashSales) +
          Number(existing.cashIn) -
          Number(existing.cashOut) -
          Number(existing.cashRefunds)) *
          100,
      ) / 100;
    const actualCash = Math.round(Number(input.actualCash) * 100) / 100;
    const variance = Math.round((actualCash - expectedCash) * 100) / 100;

    const updated = await tx.posSession.update({
      where: { id: existing.id },
      data: {
        status: 'CLOSED',
        controlStatus: 'SUBMITTED',
        expectedCash,
        actualCash,
        variance,
        varianceStatus: Math.abs(variance) < 0.01 ? 'BALANCED' : variance > 0 ? 'OVERAGE' : 'SHORTAGE',
        reasonNotes: input.declarationNotes || existing.reasonNotes || null,
        closedBy: input.actorId,
        closedAt: new Date(),
        submittedBy: input.actorId,
        submittedAt: new Date(),
      },
    });
    const idemKey = input.operationId || `spa-shift-close-${existing.id}`;
    await tx.shiftControlAudit.upsert({
      where: { idempotencyKey: idemKey },
      update: {},
      create: {
        propertyId: input.propertyId,
        posSessionId: existing.id,
        action: 'CLOSE_SHIFT',
        fromStatus: 'OPEN',
        toStatus: 'CLOSED',
        performedBy: input.actorId,
        reason: input.declarationNotes || `Closed shift (Expected ₦${expectedCash.toLocaleString()}, Actual ₦${actualCash.toLocaleString()}, Variance ₦${variance.toLocaleString()})`,
        idempotencyKey: idemKey,
      },
    });
    return { shift: updated, expectedCash, actualCash, variance };
  });
}
