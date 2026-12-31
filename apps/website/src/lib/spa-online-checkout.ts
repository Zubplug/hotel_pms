import crypto from 'node:crypto';
import prisma, {
  calculateSpaPointsEarned,
  calculateSpaPointsRedemption,
  extractSpaLoyaltyRules,
  PaymentMethod,
  resolveLoyaltyTier,
  StockTransactionSource,
  type Prisma,
} from '@hotel-pms/db';
import { getBookingPaymentAccount, resolveSecretRef } from '@/lib/payment-providers/booking-account';
import { PaystackProvider } from '@/lib/payment-providers/paystack';
import { FlutterwaveProvider } from '@/lib/payment-providers/flutterwave';
import {
  allocateOnlineAppointmentResourcesInTx,
  buildAppointmentIcs,
  resolvePublicDeliverySurcharge,
  resolvePublicSpaTarget,
  type SpaDeliveryMode,
} from '@/lib/spa-booking';
import { checkPackageEntitlement } from '@/lib/spa-entitlements';
import { hasPublicMobileDispatch } from '@/lib/spa-mobile-entitlements';
import { findActiveGiftCard, redeemGiftCardInConfig } from '@/lib/spa-gift-cards';
import { signConsultationRoomToken } from '@/lib/spa-consultation-auth';
import {
  buildSpaStepTimeline,
  computeSpaServiceSelectionPricing,
  convertWithLiveFx,
  extractProductDeliveryZones,
  extractSpaMobileDispatchConfig,
  extractSpaOnlinePaymentMode,
  extractSpaOperatingMode,
  matchSpaDeliveryZone,
  normalizeSpaServiceType,
  resolveFlutterwaveCheckoutCurrency,
  resolveSpaDepartment,
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  selectSpaStepsForSelection,
  validateSpaIntakeAndConsents,
} from '@hotel-pms/types';

export type SpaCheckoutCartItemInput = {
  type: 'PACKAGE' | 'MEMBERSHIP' | 'RETAIL';
  id: string;
  quantity: number;
};

export type SpaResolvedGateway = {
  providerName: 'PAYSTACK' | 'FLUTTERWAVE';
  provider: PaystackProvider | FlutterwaveProvider;
};

export async function resolveSpaGatewayProvider(propertyId: string): Promise<SpaResolvedGateway | null> {
  const account = await getBookingPaymentAccount(propertyId, 'BOOKING_ENGINE');
  if (account) {
    if (account.provider === 'FLUTTERWAVE') {
      const secret =
        account.secret ??
        (account.secretRef ? resolveSecretRef(account.secretRef, 'FLUTTERWAVE_SECRET_KEY') : process.env.FLUTTERWAVE_SECRET_KEY);
      const webhookSecret =
        account.webhookSecret ??
        (account.webhookSecretRef
          ? resolveSecretRef(account.webhookSecretRef, 'FLW_WEBHOOK_SECRET_HASH')
          : process.env.FLW_WEBHOOK_SECRET_HASH || '');
      if (secret) {
        return {
          providerName: 'FLUTTERWAVE',
          provider: new FlutterwaveProvider(secret, webhookSecret),
        };
      }
    } else {
      const secret =
        account.secret ??
        (account.secretRef ? resolveSecretRef(account.secretRef, 'PAYSTACK_SECRET_KEY') : process.env.PAYSTACK_SECRET_KEY);
      if (secret) {
        return {
          providerName: 'PAYSTACK',
          provider: new PaystackProvider(secret),
        };
      }
    }
  }

  if (process.env.PAYSTACK_SECRET_KEY) {
    return {
      providerName: 'PAYSTACK',
      provider: new PaystackProvider(process.env.PAYSTACK_SECRET_KEY),
    };
  }
  return null;
}

function makeCode(prefix: string): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${y}${m}${day}-${rand}`;
}

export function computeEndDateForCycle(startDate: Date, billingCycle: string): Date {
  const d = new Date(startDate.getTime());
  if (billingCycle === 'ANNUAL') {
    d.setFullYear(d.getFullYear() + 1);
  } else if (billingCycle === 'QUARTERLY') {
    d.setMonth(d.getMonth() + 3);
  } else {
    d.setMonth(d.getMonth() + 1);
  }
  return d;
}

export function computeOnlineCartSummary(
  lines: Array<{ label: string; unitPrice: number; quantity: number; kind: 'PACKAGE' | 'MEMBERSHIP' | 'RETAIL' | 'TREATMENT' | 'FEE' }>,
) {
  const normalized = lines.map((l) => {
    const qty = Math.max(1, Math.floor(Number(l.quantity) || 1));
    const unit = Math.max(0, Number(l.unitPrice) || 0);
    return {
      ...l,
      quantity: qty,
      unitPrice: Number(unit.toFixed(2)),
      lineTotal: Number((unit * qty).toFixed(2)),
    };
  });
  const totalAmount = Number(normalized.reduce((sum, l) => sum + l.lineTotal, 0).toFixed(2));
  return { lines: normalized, totalAmount };
}

async function ensurePrepaidProduct(tx: any, propertyId: string, outletId: string) {
  let cat = await tx.productCategory.findFirst({ where: { outletId, name: 'Spa Online & Prepaid' } });
  if (!cat) {
    cat = await tx.productCategory.create({
      data: { outletId, name: 'Spa Online & Prepaid', sortOrder: 95, fnbClass: 'OTHER', isActive: true },
    });
  }
  let prod = await tx.posProduct.findFirst({ where: { categoryId: cat.id, itemCode: 'SPA-ONLINE-ITEM' } });
  if (!prod) {
    prod = await tx.posProduct.create({
      data: {
        propertyId,
        categoryId: cat.id,
        name: 'Spa Online Booking / Prepaid Service',
        itemCode: 'SPA-ONLINE-ITEM',
        price: 0,
        taxTreatment: 'EXEMPT',
        inventoryMode: 'NON_STOCK',
        isActive: true,
      },
    });
  }
  return prod;
}

async function ensureGlAccount(
  tx: any,
  propertyId: string,
  code: string,
  name: string,
  type: 'ASSET' | 'LIABILITY' | 'REVENUE' | 'EXPENSE',
  category: string,
  normalBalance: 'DEBIT' | 'CREDIT',
): Promise<string> {
  const existing = await tx.chartOfAccount.findUnique({
    where: { propertyId_code: { propertyId, code } },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await tx.chartOfAccount.create({
    data: { propertyId, code, name, type, category, normalBalance, isActive: true },
    select: { id: true },
  });
  return created.id;
}

export async function initializeSpaOnlineCheckout(params: {
  slug: string;
  origin: string;
  locationCode?: string | null;
  zone?: string | null;
  kind: 'STOREFRONT_CART' | 'APPOINTMENT_PREPAY';
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  redeemPoints?: number | null;
  giftCardCode?: string | null;
  paymentMode?: 'PAY_ONLINE' | 'PAY_AT_SPA';
  fulfillmentMode?: 'PICKUP' | 'DELIVERY';
  deliveryAddress?: string | null;
  deliveryZoneId?: string | null;
  customerCurrency?: string | null;
  detectedCountry?: string | null;
  resolveSessionEmail?: (organizationId: string, propertyId: string) => string | null;
  items?: SpaCheckoutCartItemInput[];
  appointment?: {
    spaServiceId: string;
    variantId?: string | null;
    addonIds?: string[] | null;
    therapistId?: string | null;
    roomId?: string | null;
    resourceId?: string | null;
    equipmentId?: string | null;
    deliveryMode?: 'IN_SPA' | 'HOTEL_ROOM' | 'HOME_SERVICE' | 'OFFICE_SERVICE';
    deliveryAddress?: string | null;
    scheduledStartIso: string;
    customerType?: 'EXTERNAL' | 'HOTEL_GUEST';
    roomNumber?: string | null;
    notes?: string | null;
    consultationChannel?: 'CHAT' | 'VOICE' | 'VIDEO' | null;
  };
}) {
  const resolved = await resolvePublicSpaTarget(params.slug, params.locationCode);
  if (!resolved) {
    throw new Error('Online Spa storefront is not available for this location');
  }
  const { property, organization, location } = resolved;
  const gateway = await resolveSpaGatewayProvider(property.id);

  let linesToCharge: Array<{
    kind: 'PACKAGE' | 'MEMBERSHIP' | 'RETAIL' | 'TREATMENT' | 'FEE';
    id: string;
    posProductId?: string | null;
    stockItemId?: string | null;
    label: string;
    unitPrice: number;
    quantity: number;
    variantId?: string | null;
    variantName?: string | null;
    serviceCode?: string | null;
    department?: string | null;
    serviceType?: string | null;
    addons?: Array<{ id: string; name: string; price: number; durationMinutes: number }>;
  }> = [];

  if (params.kind === 'APPOINTMENT_PREPAY') {
    if (!params.appointment) throw new Error('Appointment details are required for online booking payment');
    const appointmentInput = params.appointment;
    const start = new Date(appointmentInput.scheduledStartIso);
    if (Number.isNaN(start.getTime()) || start.getTime() < Date.now() - 5 * 60_000) {
      throw new Error('Selected appointment slot must be in the future');
    }
    const service = await prisma.spaService.findFirst({
      where: {
        id: appointmentInput.spaServiceId,
        organizationId: organization.id,
        propertyId: property.id,
        spaLocationId: location.id,
        isActive: true,
      },
      include: {
        variants: { where: { isActive: true }, orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }] },
        addonLinks: { include: { addon: true } },
      },
    });
    if (!service) throw new Error('Selected treatment is no longer active');

    const selectedVariant = appointmentInput.variantId
      ? service.variants.find((v) => v.id === appointmentInput.variantId)
      : service.variants.find((v) => v.isDefault) ?? service.variants[0] ?? null;
    if (appointmentInput.variantId && !selectedVariant) {
      throw new Error('Selected treatment variant is not available');
    }
    const linkedAddons = service.addonLinks.map((link) => link.addon).filter((addon) => addon.isActive);
    const selectedAddonIds = Array.from(new Set(appointmentInput.addonIds ?? []));
    const selectedAddons = selectedAddonIds.map((id) => {
      const addon = linkedAddons.find((a) => a.id === id);
      if (!addon) throw new Error('One or more selected add-ons are not available for this treatment');
      return addon;
    });
    const pricing = computeSpaServiceSelectionPricing({
      basePrice: Number(service.price),
      baseDurationMinutes: service.durationMinutes,
      baseBufferMinutes: service.bufferMinutes,
      variant: selectedVariant
        ? {
            id: selectedVariant.id,
            name: selectedVariant.name,
            price: Number(selectedVariant.price),
            durationMinutes: selectedVariant.durationMinutes,
            bufferMinutes: selectedVariant.bufferMinutes,
          }
        : null,
      addons: selectedAddons.map((addon) => ({
        id: addon.id,
        name: addon.name,
        price: Number(addon.price),
        durationMinutes: addon.durationMinutes,
        bufferMinutes: addon.bufferMinutes,
      })),
    });

    const deliveryMode = (appointmentInput.deliveryMode || 'IN_SPA') as SpaDeliveryMode;
    const supported =
      Array.isArray(service.supportedDeliveryModes) && service.supportedDeliveryModes.length > 0
        ? service.supportedDeliveryModes
        : ['IN_SPA'];
    if (!supported.includes(deliveryMode)) {
      throw new Error(`${service.name} does not support ${deliveryMode.replace(/_/g, ' ').toLowerCase()}`);
    }
    if (property.propertyType === 'STANDALONE_SPA' && deliveryMode === 'HOTEL_ROOM') {
      throw new Error('Hotel room delivery is not available for standalone spas');
    }
    if ((deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE') && !appointmentInput.deliveryAddress?.trim()) {
      throw new Error('Please enter a destination address for home or office callout service');
    }

    const guestCount = Math.min(6, Math.max(1, Math.floor(Number((appointmentInput as any).guestCount) || 1)));
    const groupMode: 'SEQUENTIAL' | 'PARALLEL' =
      guestCount > 1 && (appointmentInput as any).groupMode === 'PARALLEL' ? 'PARALLEL' : 'SEQUENTIAL';

    linesToCharge.push({
      kind: 'TREATMENT',
      id: service.id,
      posProductId: service.posProductId,
      label: `${selectedVariant ? `${service.name} — ${selectedVariant.name}` : service.name}${guestCount > 1 ? ` (${guestCount} people)` : ''}`,
      unitPrice: pricing.unitPrice,
      quantity: guestCount,
      variantId: selectedVariant?.id ?? null,
      variantName: selectedVariant?.name ?? null,
      serviceCode: service.code ?? null,
      department: resolveSpaDepartment({ department: service.department, serviceType: service.serviceType, treatmentType: service.treatmentType }),
      serviceType: normalizeSpaServiceType({ serviceType: service.serviceType, treatmentType: service.treatmentType }),
      addons: selectedAddons.map((addon) => ({
        id: addon.id,
        name: addon.name,
        price: Number(addon.price),
        durationMinutes: addon.durationMinutes,
      })),
    });

    if (appointmentInput.equipmentId) {
      const equip = await prisma.spaEquipment.findFirst({
        where: {
          id: appointmentInput.equipmentId,
          organizationId: organization.id,
          propertyId: property.id,
          spaLocationId: location.id,
          isActive: true,
        },
      });
      if (!equip) throw new Error('Selected equipment add-on is not available');
      const eqFee = Number(equip.extraFee || 0);
      if (eqFee > 0) {
        linesToCharge.push({
          kind: 'FEE',
          id: equip.id,
          label: `Equipment Add-On: ${equip.name}`,
          unitPrice: eqFee,
          quantity: 1,
        });
      }
    }

    const deliveryFee = resolvePublicDeliverySurcharge({
      deliveryMode,
      locationFeeConfig: location.deliveryFeeConfig,
      serviceSurcharges: service.deliverySurcharges,
    });
    if (deliveryFee > 0) {
      const travelTrips = groupMode === 'PARALLEL' ? guestCount : 1;
      linesToCharge.push({
        kind: 'FEE',
        id: `delivery-${deliveryMode}`,
        label:
          travelTrips > 1
            ? `Delivery / Callout Surcharge (${deliveryMode.replace(/_/g, ' ')}) × ${travelTrips} specialists`
            : `Delivery / Callout Surcharge (${deliveryMode.replace(/_/g, ' ')})`,
        unitPrice: deliveryFee,
        quantity: travelTrips,
      });
    }
  } else {
    const requested = params.items ?? [];
    if (requested.length === 0) throw new Error('Cart is empty');
    const hasPackagesEntitlement = await checkPackageEntitlement(organization.id, property.id);

    for (const item of requested) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      if (item.type === 'PACKAGE') {
        if (!hasPackagesEntitlement) throw new Error('Online package sales require Spa Professional plan or higher');
        const pkg = await prisma.spaPackage.findFirst({
          where: { id: item.id, organizationId: organization.id, propertyId: property.id, spaLocationId: location.id, isActive: true },
        });
        if (!pkg) throw new Error('Selected Spa package is no longer available');
        linesToCharge.push({ kind: 'PACKAGE', id: pkg.id, label: pkg.name, unitPrice: Number(pkg.price), quantity: qty });
      } else if (item.type === 'MEMBERSHIP') {
        if (!hasPackagesEntitlement) throw new Error('Online membership sign-ups require Spa Professional plan or higher');
        const plan = await prisma.spaMembershipPlan.findFirst({
          where: { id: item.id, organizationId: organization.id, propertyId: property.id, spaLocationId: location.id, isActive: true },
        });
        if (!plan) throw new Error('Selected membership plan is no longer available');
        linesToCharge.push({ kind: 'MEMBERSHIP', id: plan.id, label: `${plan.name} Membership`, unitPrice: Number(plan.price), quantity: qty });
      } else if (item.type === 'RETAIL') {
        const retail = await prisma.spaRetailProduct.findFirst({
          where: {
            id: item.id,
            organizationId: organization.id,
            propertyId: property.id,
            spaLocationId: location.id,
            isActive: true,
            isSellableOnline: true,
          },
          include: {
            posProduct: { select: { id: true, name: true } },
            stockItem: { select: { id: true, name: true, quantityOnHand: true } },
          },
        });
        if (!retail) throw new Error('Selected retail product is not available online');
        const availableStock = Number(retail.stockItem?.quantityOnHand ?? 0);
        if (retail.stockItem && availableStock < qty) {
          throw new Error(`Insufficient stock for ${retail.posProduct?.name || retail.stockItem.name} (${availableStock} remaining)`);
        }
        linesToCharge.push({
          kind: 'RETAIL',
          id: retail.id,
          posProductId: retail.posProductId,
          stockItemId: retail.stockItemId,
          label: retail.posProduct?.name || retail.stockItem?.name || 'Spa Product',
          unitPrice: Number(retail.retailPrice),
          quantity: qty,
        });
      }
    }
  }

  const hasRetailItems =
    params.kind === 'STOREFRONT_CART' && linesToCharge.some((line) => line.kind === 'RETAIL');
  const isMobileOnlyLocation = extractSpaOperatingMode(location.deliveryFeeConfig) === 'MOBILE_ONLY';
  const fulfillmentMode: 'PICKUP' | 'DELIVERY' =
    hasRetailItems && (isMobileOnlyLocation || params.fulfillmentMode === 'DELIVERY')
      ? 'DELIVERY'
      : 'PICKUP';
  const deliveryAddress =
    fulfillmentMode === 'DELIVERY' ? params.deliveryAddress?.trim() || '' : '';
  if (fulfillmentMode === 'DELIVERY' && deliveryAddress.length < 5) {
    throw new Error('Please enter a delivery address for product delivery.');
  }
  const activeDeliveryZones = extractProductDeliveryZones(location.deliveryFeeConfig).filter(
    (z) => z.isActive !== false,
  );
  let matchedDeliveryZoneName: string | null = null;
  let deliveryFee = 0;
  if (fulfillmentMode === 'DELIVERY') {
    if (activeDeliveryZones.length === 0) {
      throw new Error(
        'Delivery zones are not configured for this Spa yet. Please contact the Spa to complete your order.',
      );
    }
    const { zone, matches } = matchSpaDeliveryZone(
      activeDeliveryZones,
      deliveryAddress,
      params.deliveryZoneId,
    );
    if (!zone) {
      throw new Error(
        matches.length > 1
          ? 'More than one delivery area matches this address. Please select your delivery area.'
          : 'We could not determine your delivery area from that address. Please select your delivery area.',
      );
    }
    deliveryFee = Math.max(0, Number(zone.deliveryFee) || 0);
    matchedDeliveryZoneName = zone.name;
  }
  if (fulfillmentMode === 'DELIVERY' && deliveryFee > 0) {
    linesToCharge.push({
      kind: 'FEE',
      id: 'PRODUCT_DELIVERY',
      label: matchedDeliveryZoneName
        ? `Product Delivery Fee (${matchedDeliveryZoneName})`
        : 'Product Delivery Fee',
      unitPrice: deliveryFee,
      quantity: 1,
      department: 'SPA',
      serviceType: 'DELIVERY_FEE',
    });
  }

  const summary = computeOnlineCartSummary(linesToCharge);
  if (summary.totalAmount <= 0) {
    throw new Error('Checkout total must be greater than zero');
  }

  const configuredPaymentMode = isMobileOnlyLocation
    ? 'PAY_ONLINE'
    : extractSpaOnlinePaymentMode(location.deliveryFeeConfig);
  const requestedPaymentMode = params.paymentMode === 'PAY_AT_SPA' ? 'PAY_AT_SPA' : 'PAY_ONLINE';
  if (configuredPaymentMode === 'PAY_ONLINE' && requestedPaymentMode === 'PAY_AT_SPA') {
    throw new Error('This Spa requires online payment to complete checkout.');
  }
  if (configuredPaymentMode === 'PAY_AT_SPA' && requestedPaymentMode === 'PAY_ONLINE') {
    throw new Error('This Spa currently accepts payment at the Spa only.');
  }
  const paymentMode = requestedPaymentMode;
  if (params.kind === 'STOREFRONT_CART' && paymentMode === 'PAY_AT_SPA') {
    const outletId = location.posOutletId;
    if (!outletId) {
      throw new Error('This Spa location is not linked to a POS outlet yet. Please contact the Spa.');
    }
    const currency = property.baseCurrency || 'NGN';
    const orderNumber = makeCode('SPAO');
    const createdOrder = await prisma.$transaction(async (tx) => {
      const businessDate = property.businessDate ?? new Date();
      let posSession = await tx.posSession.findFirst({
        where: { propertyId: property.id, outletId, controlStatus: 'OPEN' },
        orderBy: { openedAt: 'desc' },
      });
      if (!posSession) {
        const staff = await tx.staff.findFirst({
          where: { organizationId: organization.id, userId: { not: null } },
          select: { userId: true },
        });
        posSession = await tx.posSession.create({
          data: {
            propertyId: property.id,
            outletId,
            businessDate,
            controlStatus: 'OPEN',
            bankType: 'CENTRAL',
            bankingModel: 'CENTRAL_CASHIER',
            openingCash: 0,
            openedBy: staff?.userId || organization.id,
          },
        });
      }

      const fallbackProd = await ensurePrepaidProduct(tx, property.id, outletId);
      const noteParts = [
        `Online Spa Order (PAY AT SPA · ${fulfillmentMode === 'DELIVERY' ? 'DELIVERY' : 'PICKUP'})`,
        `Customer: ${params.customerName.trim()} (${params.customerPhone.trim()}, ${params.customerEmail.trim().toLowerCase()})`,
        ...(fulfillmentMode === 'DELIVERY' ? [`Delivery Address: ${deliveryAddress}`] : []),
        ...(deliveryFee > 0 ? [`Delivery Fee: ${deliveryFee}`] : []),
        ...(params.zone?.trim() ? [`Zone: ${params.zone.trim()}`] : []),
      ];

      return tx.posOrder.create({
        data: {
          propertyId: property.id,
          outletId,
          sessionId: posSession.id,
          orderNumber,
          orderType: fulfillmentMode === 'DELIVERY' ? 'ONLINE_WEB' : 'WALK_IN',
          status: 'SUBMITTED',
          paymentStatus: 'UNPAID',
          businessDate,
          subtotal: summary.totalAmount,
          taxAmount: 0,
          discount: 0,
          serviceCharge: 0,
          total: summary.totalAmount,
          displayName: params.customerName.trim(),
          notes: noteParts.join(' · '),
          operationId: `spa_pas_${property.id}_${orderNumber}`,
          items: {
            create: linesToCharge.map((line) => ({
              productId: line.posProductId || fallbackProd.id,
              productName: line.label,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              subtotal: Number((line.unitPrice * line.quantity).toFixed(2)),
              taxRate: 0,
              taxAmount: 0,
              total: Number((line.unitPrice * line.quantity).toFixed(2)),
              kitchenStatus: 'PENDING',
              ...(line.kind === 'FEE'
                ? {
                    serviceDepartmentSnapshot: 'SPA',
                    serviceTypeSnapshot: line.serviceType ?? 'DELIVERY_FEE',
                  }
                : {}),
            })),
          },
        },
        select: { id: true, orderNumber: true, total: true },
      });
    });

    return {
      instantPayAtSpa: true,
      instantPaidByPoints: false,
      paymentMode: 'PAY_AT_SPA' as const,
      fulfillmentMode,
      deliveryFee,
      deliveryAddress: deliveryAddress || null,
      orderId: createdOrder.id,
      orderNumber: createdOrder.orderNumber,
      amount: Number(createdOrder.total),
      currency,
      receipt: {
        orderNumber: createdOrder.orderNumber,
        fulfillmentMode,
        deliveryFee,
        amount: Number(createdOrder.total),
      },
    };
  }

  let payableAmount = summary.totalAmount;
  let loyaltyDiscountAmount = 0;
  let redeemedPoints = 0;
  let loyaltyGuestId: string | null = null;
  const sessionEmail = params.resolveSessionEmail?.(organization.id, property.id) ?? null;

  if (params.redeemPoints && params.redeemPoints > 0) {
    if (!sessionEmail) {
      throw new Error('Sign in with your email in My Dashboard before redeeming loyalty points online');
    }
    const loyaltyProgram = await prisma.spaLoyaltyProgram.findUnique({ where: { propertyId: property.id } });
    if (!loyaltyProgram || !loyaltyProgram.isEnabled) {
      throw new Error('Loyalty points redemption is currently paused by this spa');
    }
    const signedInGuests = await prisma.guest.findMany({
      where: {
        organizationId: organization.id,
        propertyId: property.id,
        email: { equals: sessionEmail, mode: 'insensitive' },
      },
      select: { id: true },
    });
    const signedInGuestIds = signedInGuests.map((g) => g.id);
    const loyaltyAccount =
      signedInGuestIds.length > 0
        ? await prisma.spaLoyaltyAccount.findFirst({
            where: { organizationId: organization.id, propertyId: property.id, guestId: { in: signedInGuestIds } },
            orderBy: [{ pointsBalance: 'desc' }, { updatedAt: 'desc' }],
          })
        : null;
    if (!loyaltyAccount || loyaltyAccount.pointsBalance <= 0) {
      throw new Error('No loyalty points balance available on your account');
    }
    const redemption = calculateSpaPointsRedemption({
      billTotal: summary.totalAmount,
      pointsBalance: loyaltyAccount.pointsBalance,
      requestedPoints: params.redeemPoints,
      program: {
        isEnabled: loyaltyProgram.isEnabled,
        nairaPerPoint: Number(loyaltyProgram.nairaPerPoint),
        minRedeemPoints: loyaltyProgram.minRedeemPoints,
        maxRedeemPercentOfBill: loyaltyProgram.maxRedeemPercentOfBill,
      },
    });
    redeemedPoints = redemption.pointsUsed;
    loyaltyDiscountAmount = redemption.discountAmount;
    payableAmount = redemption.remainingPayable;
    loyaltyGuestId = loyaltyAccount.guestId;
  }

  let appliedGiftCardCode: string | null = null;
  let giftCardDiscountAmount = 0;
  if (params.giftCardCode && params.giftCardCode.trim().length > 0 && payableAmount > 0) {
    const giftCard = findActiveGiftCard(location.deliveryFeeConfig, params.giftCardCode);
    if (!giftCard) {
      throw new Error('Gift card code is invalid, not yet paid, or has zero remaining balance.');
    }
    giftCardDiscountAmount = Math.min(giftCard.remainingBalance, payableAmount);
    appliedGiftCardCode = giftCard.code;
    payableAmount = Math.max(0, Math.round((payableAmount - giftCardDiscountAmount) * 100) / 100);
  }

  if (payableAmount > 0 && !gateway) {
    throw new Error(
      'Online card payment is not configured yet for this Spa property. Please select Reserve & Pay at Spa or configure Paystack/Flutterwave in Portal Payment Settings.',
    );
  }

  const currency = property.baseCurrency || 'NGN';
  const mobileConfig = extractSpaMobileDispatchConfig(location.deliveryFeeConfig);
  const targetClientCurrency = resolveFlutterwaveCheckoutCurrency({
    requestedCurrency: params.customerCurrency,
    detectedCountry: params.detectedCountry,
    baseCurrency: currency,
  });

  let chargeCurrency = currency;
  let chargeAmount = payableAmount;
  let fxRateUsed = 1;
  let fxSourceUsed: string = 'IDENTITY';

  if (
    payableAmount > 0 &&
    gateway?.providerName === 'FLUTTERWAVE' &&
    mobileConfig.enableMultiCurrency &&
    targetClientCurrency !== currency.toUpperCase() &&
    (await hasPublicMobileDispatch(organization.id, property.id))
  ) {
    const fx = await convertWithLiveFx({
      amount: payableAmount,
      fromCurrency: currency,
      toCurrency: targetClientCurrency,
      baseCurrency: currency,
    });
    if (fx.converted) {
      chargeCurrency = fx.currency;
      chargeAmount = fx.amount;
      fxRateUsed = fx.rate;
      fxSourceUsed = fx.source;
    }
  }

  const providerRef = `SPAONL-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const idempotencyKey = `spa_online_${property.id}_${providerRef}`;

  const metadataPayload = {
    kind: 'SPA_ONLINE_CHECKOUT',
    checkoutType: params.kind,
    slug: params.slug,
    organizationId: organization.id,
    propertyId: property.id,
    spaLocationId: location.id,
    locationName: location.name,
    zone: params.zone?.trim() || null,
    fulfillmentMode,
    deliveryFee,
    deliveryAddress: deliveryAddress || null,
    customerName: params.customerName.trim(),
    customerPhone: params.customerPhone.trim(),
    customerEmail: (sessionEmail || params.customerEmail).trim().toLowerCase(),
    grossAmount: summary.totalAmount,
    baseCurrency: currency,
    baseAmount: payableAmount,
    chargedCurrency: chargeCurrency,
    chargedAmount: chargeAmount,
    fxRate: fxRateUsed,
    fxSource: fxSourceUsed,
    detectedCountry: params.detectedCountry || null,
    loyaltyDiscountAmount,
    redeemPoints: redeemedPoints,
    loyaltyGuestId,
    giftCardCode: appliedGiftCardCode,
    giftCardDiscountAmount,
    lines: linesToCharge,
    appointment: params.appointment ?? null,
    fulfilled: false,
  };

  if (payableAmount <= 0 && (redeemedPoints > 0 || giftCardDiscountAmount > 0)) {
    const instantProvider = giftCardDiscountAmount > 0 && redeemedPoints === 0 ? 'GIFT_CARD' : 'LOYALTY_POINTS';
    const receipt = await prisma.$transaction(async (tx) => {
      const bpt = await tx.bookingPaymentTransaction.create({
        data: {
          organizationId: organization.id,
          propertyId: property.id,
          provider: instantProvider,
          providerRef,
          amount: 0,
          currency,
          status: 'PENDING',
          idempotencyKey,
          metadata: metadataPayload as any,
        },
        select: { id: true },
      });
      return fulfillSpaOnlineTx(tx, { bptId: bpt.id, providerTransactionId: providerRef });
    });

    return {
      instantPaidByPoints: true,
      provider: instantProvider,
      providerRef,
      authorizationUrl: null,
      amount: 0,
      currency,
      receipt,
    };
  }

  const bpt = await prisma.bookingPaymentTransaction.create({
    data: {
      organizationId: organization.id,
      propertyId: property.id,
      provider: gateway!.providerName,
      providerRef,
      amount: chargeAmount,
      currency: chargeCurrency,
      status: 'PENDING',
      idempotencyKey,
      metadata: metadataPayload as any,
    },
    select: { id: true },
  });

  try {
    const callbackUrl = `${params.origin.replace(/\/$/, '')}/spa-book/${encodeURIComponent(params.slug)}?location=${encodeURIComponent(location.code)}&paymentRef=${encodeURIComponent(providerRef)}`;
    const initialized = await gateway!.provider.initializeTransaction({
      amount: chargeAmount,
      currency: chargeCurrency,
      email: params.customerEmail.trim(),
      customerName: params.customerName.trim(),
      customerPhone: params.customerPhone.trim(),
      reference: providerRef,
      callbackUrl,
    });
    return {
      instantPaidByPoints: false,
      provider: gateway!.providerName,
      providerRef: initialized.providerRef || providerRef,
      authorizationUrl: initialized.authorizationUrl,
      amount: chargeAmount,
      currency: chargeCurrency,
    };
  } catch (err) {
    await prisma.bookingPaymentTransaction.update({
      where: { id: bpt.id },
      data: { status: 'FAILED', metadata: { error: err instanceof Error ? err.message : 'Init failed' } as any },
    });
    throw err;
  }
}

async function redeemPointsOnlineInTx(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    propertyId: string;
    guestId: string;
    billTotal: number;
    requestedPoints: number;
    referenceId: string;
    description: string;
    operationId: string;
  },
) {
  const program = await tx.spaLoyaltyProgram.findUnique({ where: { propertyId: params.propertyId } });
  if (!program || !program.isEnabled) {
    throw new Error('Loyalty program is disabled');
  }
  await tx.$queryRaw`SELECT id FROM "Guest" WHERE id = ${params.guestId}::uuid FOR UPDATE`;
  const account = await tx.spaLoyaltyAccount.findUnique({
    where: { propertyId_guestId: { propertyId: params.propertyId, guestId: params.guestId } },
  });
  const result = calculateSpaPointsRedemption({
    billTotal: params.billTotal,
    pointsBalance: account?.pointsBalance ?? 0,
    requestedPoints: params.requestedPoints,
    program: {
      isEnabled: program.isEnabled,
      nairaPerPoint: Number(program.nairaPerPoint),
      minRedeemPoints: program.minRedeemPoints,
      maxRedeemPercentOfBill: program.maxRedeemPercentOfBill,
    },
  });
  if (result.pointsUsed <= 0 || !account) return { ...result, pointsBalance: account?.pointsBalance ?? 0 };
  const nextBalance = Math.max(0, (account?.pointsBalance ?? 0) - result.pointsUsed);
  await tx.spaLoyaltyAccount.update({
    where: { id: account.id },
    data: {
      pointsBalance: nextBalance,
      lifetimePointsRedeemed: { increment: result.pointsUsed },
    },
  });
  await tx.spaLoyaltyTransaction.create({
    data: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      accountId: account.id,
      guestId: params.guestId,
      type: 'REDEEM',
      points: -result.pointsUsed,
      nairaValue: result.discountAmount,
      balanceAfter: nextBalance,
      referenceType: 'ONLINE_CHECKOUT',
      referenceId: params.referenceId,
      description: params.description,
      operationId: params.operationId,
    },
  });
  return { ...result, pointsBalance: nextBalance };
}

async function awardPointsOnlineInTx(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    propertyId: string;
    guestId: string;
    paidServiceRevenue: number;
    paidRetailRevenue: number;
    paidPackageRevenue: number;
    paidMembershipRevenue: number;
    referenceId: string;
    description: string;
    operationId: string;
  },
) {
  const program = await tx.spaLoyaltyProgram.findUnique({ where: { propertyId: params.propertyId } });
  if (!program || !program.isEnabled) return null;

  await tx.$queryRaw`SELECT id FROM "Guest" WHERE id = ${params.guestId}::uuid FOR UPDATE`;
  let account = await tx.spaLoyaltyAccount.findUnique({
    where: { propertyId_guestId: { propertyId: params.propertyId, guestId: params.guestId } },
  });
  if (!account) {
    const welcome = Math.max(0, Number(program.welcomeBonusPoints ?? 0));
    const initialTier = resolveLoyaltyTier(welcome);
    account = await tx.spaLoyaltyAccount.create({
      data: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        guestId: params.guestId,
        pointsBalance: welcome,
        lifetimePointsEarned: welcome,
        lifetimePointsRedeemed: 0,
        tierName: initialTier.name,
      },
    });
    if (welcome > 0) {
      await tx.spaLoyaltyTransaction.create({
        data: {
          organizationId: params.organizationId,
          propertyId: params.propertyId,
          accountId: account.id,
          guestId: params.guestId,
          type: 'ADJUSTMENT',
          points: welcome,
          nairaValue: Number((welcome * Number(program.nairaPerPoint)).toFixed(2)),
          balanceAfter: welcome,
          referenceType: 'WELCOME_BONUS',
          referenceId: account.id,
          description: `${program.programName} welcome bonus`,
          operationId: `${params.operationId}_welcome`,
        },
      });
    }
  }

  let eligibleNetPaid = 0;
  if (program.earnOnServices) eligibleNetPaid += Math.max(0, params.paidServiceRevenue);
  if (program.earnOnRetail) eligibleNetPaid += Math.max(0, params.paidRetailRevenue);
  if (program.earnOnPackages) eligibleNetPaid += Math.max(0, params.paidPackageRevenue);
  if (program.earnOnMemberships) eligibleNetPaid += Math.max(0, params.paidMembershipRevenue);

  const loc = await tx.spaLocation.findFirst({
    where: { organizationId: params.organizationId, propertyId: params.propertyId, isActive: true },
    select: { deliveryFeeConfig: true },
    orderBy: { createdAt: 'asc' },
  });
  const extRules = extractSpaLoyaltyRules(loc?.deliveryFeeConfig);

  const earned = calculateSpaPointsEarned({
    eligibleNetPaid,
    lifetimePointsEarned: account.lifetimePointsEarned,
    program: {
      isEnabled: program.isEnabled,
      earnCurrencyUnit: Number(program.earnCurrencyUnit),
      earnPointsPerUnit: Number(program.earnPointsPerUnit),
    },
    minEarnSpend: extRules.minEarnSpend,
    maxPointsPerOrder: extRules.maxPointsPerOrder,
    itemRules: extRules.itemRules,
  });

  if (earned.pointsEarned <= 0) {
    return { pointsEarned: 0, tierName: earned.tierName, pointsBalance: account.pointsBalance };
  }

  const nextBalance = account.pointsBalance + earned.pointsEarned;
  const nextLifetime = account.lifetimePointsEarned + earned.pointsEarned;
  const nextTier = resolveLoyaltyTier(nextLifetime);

  await tx.spaLoyaltyAccount.update({
    where: { id: account.id },
    data: {
      pointsBalance: nextBalance,
      lifetimePointsEarned: nextLifetime,
      tierName: nextTier.name,
    },
  });
  await tx.guest.updateMany({
    where: { id: params.guestId, propertyId: params.propertyId },
    data: {
      isVip: nextTier.name !== 'BRONZE' ? true : undefined,
      vipLevel: nextTier.name !== 'BRONZE' ? nextTier.name : undefined,
    },
  });
  const earnValue = Number((earned.pointsEarned * Number(program.nairaPerPoint)).toFixed(2));
  await tx.spaLoyaltyTransaction.create({
    data: {
      organizationId: params.organizationId,
      propertyId: params.propertyId,
      accountId: account.id,
      guestId: params.guestId,
      type: 'EARN',
      points: earned.pointsEarned,
      nairaValue: earnValue,
      balanceAfter: nextBalance,
      referenceType: 'ONLINE_CHECKOUT',
      referenceId: params.referenceId,
      description: `${params.description} (${nextTier.multiplier}x ${nextTier.name})`,
      operationId: params.operationId,
    },
  });
  return { pointsEarned: earned.pointsEarned, tierName: nextTier.name, pointsBalance: nextBalance };
}

export async function verifyAndFulfillSpaCheckout(params: { slug: string; reference: string }) {
  const bpt = await prisma.bookingPaymentTransaction.findFirst({
    where: { providerRef: params.reference.trim() },
  });
  if (!bpt) {
    throw new Error('Payment transaction reference not found');
  }
  const meta = (bpt.metadata as Record<string, any> | null) ?? {};
  if (meta.kind !== 'SPA_ONLINE_CHECKOUT') {
    throw new Error('Reference does not belong to a Spa online checkout');
  }
  if (bpt.status === 'SUCCESS' && meta.fulfilled === true && meta.receipt) {
    return { alreadyProcessed: true, receipt: meta.receipt };
  }

  const gateway = await resolveSpaGatewayProvider(bpt.propertyId);
  if (!gateway) {
    throw new Error('Payment gateway credentials unavailable to verify transaction');
  }

  const verified = await gateway.provider.verifyTransaction(bpt.providerRef!);
  if (!verified.isSuccessful) {
    await prisma.bookingPaymentTransaction.update({
      where: { id: bpt.id },
      data: { status: 'FAILED', providerTxId: verified.providerTransactionId },
    });
    throw new Error('Payment has not succeeded yet. Please complete payment or retry verification.');
  }
  if (verified.amount + 0.01 < Number(bpt.amount)) {
    throw new Error('Verified payment amount is less than the order total');
  }

  const receipt = await prisma.$transaction((tx) =>
    fulfillSpaOnlineTx(tx, { bptId: bpt.id, providerTransactionId: verified.providerTransactionId }),
  );

  return { alreadyProcessed: false, receipt };
}

async function fulfillSpaOnlineTx(
  tx: Prisma.TransactionClient,
  input: { bptId: string; providerTransactionId?: string | null },
) {
  const freshTx = await tx.bookingPaymentTransaction.findUniqueOrThrow({ where: { id: input.bptId } });
  const freshMeta = (freshTx.metadata as Record<string, any> | null) ?? {};
  if (freshTx.status === 'SUCCESS' && freshMeta.fulfilled === true && freshMeta.receipt) {
    return freshMeta.receipt;
  }

  const spaLocationId = String(freshMeta.spaLocationId);
  await tx.$queryRaw`SELECT id FROM "SpaLocation" WHERE id = ${spaLocationId}::uuid FOR UPDATE`;

  const [property, location] = await Promise.all([
    tx.property.findUniqueOrThrow({ where: { id: freshTx.propertyId } }),
    tx.spaLocation.findUniqueOrThrow({ where: { id: spaLocationId } }),
  ]);
  if (!location.posOutletId) {
    throw new Error('Spa location does not have a linked POS outlet');
  }

  if (freshMeta.giftCardCode && Number(freshMeta.giftCardDiscountAmount || 0) > 0) {
    const gcRedeem = redeemGiftCardInConfig(
      location.deliveryFeeConfig,
      String(freshMeta.giftCardCode),
      Number(freshMeta.giftCardDiscountAmount),
      String(freshTx.providerRef || freshTx.id),
    );
    if (gcRedeem.appliedAmount > 0) {
      await tx.spaLocation.update({
        where: { id: location.id },
        data: { deliveryFeeConfig: gcRedeem.nextConfig as any },
      });
    }
  }

  const customerName = String(freshMeta.customerName || 'Online Spa Guest');
  const customerPhone = String(freshMeta.customerPhone || '');
  const customerEmail = String(freshMeta.customerEmail || '');
  const parts = customerName.trim().split(/\s+/);
  let guest = freshMeta.loyaltyGuestId
    ? await tx.guest.findUnique({ where: { id: String(freshMeta.loyaltyGuestId) }, select: { id: true } })
    : null;
  if (!guest) {
    guest = await tx.guest.findFirst({
      where: {
        organizationId: freshTx.organizationId,
        propertyId: freshTx.propertyId,
        OR: [
          ...(customerPhone ? [{ phone: customerPhone }] : []),
          ...(customerEmail ? [{ email: customerEmail }] : []),
        ],
      },
      select: { id: true },
    });
  }
  if (!guest) {
    guest = await tx.guest.create({
      data: {
        organizationId: freshTx.organizationId,
        propertyId: freshTx.propertyId,
        firstName: parts[0] || customerName,
        lastName: parts.slice(1).join(' ') || 'Guest',
        phone: customerPhone || null,
        email: customerEmail || null,
      },
      select: { id: true },
    });
  }

    const businessDate = property.businessDate ?? new Date();
    let posSession = await tx.posSession.findFirst({
      where: { propertyId: freshTx.propertyId, outletId: location.posOutletId, controlStatus: 'OPEN' },
      orderBy: [{ openedAt: 'desc' }],
    });
    if (!posSession) {
      const staff = await tx.staff.findFirst({
        where: { organizationId: freshTx.organizationId, userId: { not: null } },
        select: { userId: true },
      });
      posSession = await tx.posSession.create({
        data: {
          propertyId: freshTx.propertyId,
          outletId: location.posOutletId,
          businessDate,
          controlStatus: 'OPEN',
          bankType: 'CENTRAL',
          bankingModel: 'CENTRAL_CASHIER',
          openingCash: 0,
          openedBy: staff?.userId || freshTx.organizationId,
        },
      });
    }

    const prepaidFallbackProd = await ensurePrepaidProduct(tx, freshTx.propertyId, location.posOutletId);
    const lines = (freshMeta.lines as Array<{
      kind: 'PACKAGE' | 'MEMBERSHIP' | 'RETAIL' | 'TREATMENT' | 'FEE';
      id: string;
      posProductId?: string | null;
      stockItemId?: string | null;
      label: string;
      unitPrice: number;
      quantity: number;
      variantId?: string | null;
      variantName?: string | null;
      serviceCode?: string | null;
      department?: string | null;
      serviceType?: string | null;
      addons?: Array<{ id: string; name: string; price: number; durationMinutes: number }>;
    }>) ?? [];

    const orderItemsPayload = lines.map((line) => ({
      productId: line.posProductId || prepaidFallbackProd.id,
      productName: line.label,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      subtotal: Number((line.unitPrice * line.quantity).toFixed(2)),
      taxRate: 0,
      taxAmount: 0,
      total: Number((line.unitPrice * line.quantity).toFixed(2)),
      kitchenStatus: 'COMPLETED',
      ...(line.kind === 'TREATMENT' || line.kind === 'FEE'
        ? {
            serviceCodeSnapshot: line.serviceCode ?? null,
            serviceDepartmentSnapshot: line.department ?? 'SPA',
            serviceTypeSnapshot: line.serviceType ?? null,
            variantNameSnapshot: line.variantName ?? null,
            addonsSnapshot: line.addons && line.addons.length > 0 ? line.addons : undefined,
          }
        : {}),
    }));

    const orderNumber = makeCode('SPAO');
    const grossAmount = Number(freshMeta.grossAmount ?? freshTx.amount);
    const requestedRedeem = Number(freshMeta.redeemPoints ?? 0);
    let loyaltyRedemption: { pointsUsed: number; discountAmount: number; pointsBalance: number } | null = null;
    if (requestedRedeem > 0) {
      loyaltyRedemption = await redeemPointsOnlineInTx(tx, {
        organizationId: freshTx.organizationId,
        propertyId: freshTx.propertyId,
        guestId: guest.id,
        billTotal: grossAmount,
        requestedPoints: requestedRedeem,
        referenceId: freshTx.providerRef || freshTx.id,
        description: `Redeemed on Online Spa Checkout #${orderNumber}`,
        operationId: `spa_onl_redeem_${freshTx.id}`,
      });
    }

    const loyaltyDiscountAmount = Number(freshMeta.loyaltyDiscountAmount ?? loyaltyRedemption?.discountAmount ?? 0);
    const netPaid = Number(freshTx.amount);

    const order = await tx.posOrder.create({
      data: {
        propertyId: freshTx.propertyId,
        outletId: location.posOutletId,
        sessionId: posSession.id,
        orderNumber,
        orderType: freshMeta.fulfillmentMode === 'DELIVERY' ? 'ONLINE_WEB' : 'WALK_IN',
        status: 'CLOSED',
        paymentStatus: 'PAID',
        businessDate,
        subtotal: grossAmount,
        taxAmount: 0,
        discount: loyaltyDiscountAmount,
        serviceCharge: 0,
        total: netPaid,
        displayName: customerName,
        notes: `Online Spa Checkout (${freshTx.provider}: ${freshTx.providerRef})${freshMeta.fulfillmentMode === 'DELIVERY' ? ` · DELIVERY to ${freshMeta.deliveryAddress || 'address provided'}` : freshMeta.checkoutType === 'STOREFRONT_CART' ? ' · PICKUP' : ''}${freshMeta.zone ? ` · Zone: ${freshMeta.zone}` : ""}`,
        operationId: `spa_onl_ord_${freshTx.id}`,
        closedAt: new Date(),
        items: { create: orderItemsPayload },
      },
    });

    if (netPaid > 0) {
      await tx.posPayment.create({
        data: {
          orderId: order.id,
          method: PaymentMethod.PAYMENT_GATEWAY,
          status: 'CONFIRMED',
          amount: netPaid,
          currency: freshTx.currency,
          sessionId: posSession.id,
          reference: freshTx.providerRef,
          gateway: freshTx.provider,
          gatewayTransactionId: input.providerTransactionId || freshTx.providerRef,
          operationId: `spa_onl_pay_${freshTx.id}`,
          businessDate,
          paidAt: new Date(),
        },
      });
    }

    const issuedPackages: Array<{ id: string; packageCode: string; name: string; totalCredits: number; expiresAt: string | null }> = [];
    const issuedMemberships: Array<{ id: string; membershipNumber: string; name: string; credits: number; endDate: string }> = [];
    let createdAppointment: {
      id: string;
      appointmentNumber: string;
      serviceName: string;
      scheduledStart: string;
      confirmationIcs: string;
      consultationRoomId?: string | null;
      consultationAccessToken?: string | null;
    } | null = null;

    let serviceRevenue = 0;
    let retailRevenue = 0;
    let packageRevenue = 0;
    let membershipRevenue = 0;
    let deferredLiability = 0;
    let totalCogs = 0;

    for (const line of lines) {
      const lineTotal = Number((line.unitPrice * line.quantity).toFixed(2));
      if (line.kind === 'PACKAGE') {
        packageRevenue += lineTotal;
        deferredLiability += lineTotal;
        const pkg = await tx.spaPackage.findUniqueOrThrow({
          where: { id: line.id },
          include: { eligibleItems: true },
        });
        const validityDays = pkg.validityDays || 180;
        const expiresAt = new Date(Date.now() + validityDays * 86_400_000);
        const unitAllocated = Number((Number(pkg.price) / Math.max(1, pkg.totalCredits)).toFixed(4));
        for (let i = 0; i < line.quantity; i++) {
          const packageCode = makeCode('PKG');
          const purchase = await tx.spaPackagePurchase.create({
            data: {
              organizationId: freshTx.organizationId,
              propertyId: freshTx.propertyId,
              spaLocationId: location.id,
              spaPackageId: pkg.id,
              guestId: guest.id,
              posOrderId: order.id,
              packageCode,
              customerName,
              customerPhone: customerPhone || null,
              status: 'ACTIVE',
              totalCredits: pkg.totalCredits,
              remainingCredits: pkg.totalCredits,
              purchasePrice: pkg.price,
              unitAllocatedValue: unitAllocated,
              expiresAt,
              packageNameSnapshot: pkg.name,
              packageTypeSnapshot: pkg.packageType,
              eligibleServiceSnapshot:
                pkg.eligibleItems.length > 0
                  ? pkg.eligibleItems
                  : pkg.eligibleServiceId
                    ? [{ serviceId: pkg.eligibleServiceId }]
                    : [],
              validityDaysSnapshot: pkg.validityDays,
            },
          });
          issuedPackages.push({
            id: purchase.id,
            packageCode: purchase.packageCode,
            name: pkg.name,
            totalCredits: purchase.totalCredits,
            expiresAt: purchase.expiresAt?.toISOString() ?? null,
          });
        }
      } else if (line.kind === 'MEMBERSHIP') {
        membershipRevenue += lineTotal;
        deferredLiability += lineTotal;
        const plan = await tx.spaMembershipPlan.findUniqueOrThrow({ where: { id: line.id } });
        const startDate = new Date();
        const endDate = computeEndDateForCycle(startDate, plan.billingCycle);
        for (let i = 0; i < line.quantity; i++) {
          const membershipNumber = makeCode('MBR');
          const mbr = await tx.spaMembership.create({
            data: {
              organizationId: freshTx.organizationId,
              propertyId: freshTx.propertyId,
              spaLocationId: location.id,
              membershipPlanId: plan.id,
              guestId: guest.id,
              posOrderId: order.id,
              membershipNumber,
              customerName,
              customerPhone: customerPhone || null,
              status: 'ACTIVE',
              startDate,
              endDate,
              nextRenewalDate: endDate,
              totalCycleCredits: plan.includedCreditsPerCycle,
              remainingCycleCredits: plan.includedCreditsPerCycle,
              purchasePrice: plan.price,
              planNameSnapshot: plan.name,
              planCodeSnapshot: plan.code,
              eligibleServiceTypesSnapshot: plan.eligibleServiceTypes ?? [],
            },
          });
          issuedMemberships.push({
            id: mbr.id,
            membershipNumber: mbr.membershipNumber,
            name: plan.name,
            credits: mbr.remainingCycleCredits,
            endDate: mbr.endDate.toISOString(),
          });
        }
      } else if (line.kind === 'RETAIL') {
        retailRevenue += lineTotal;
        if (line.stockItemId && location.warehouseId) {
          const stockItem = await tx.stockItem.findUnique({ where: { id: line.stockItemId } });
          if (stockItem) {
            const qtyBefore = Number(stockItem.quantityOnHand);
            const qtyToDeduct = Math.min(qtyBefore, line.quantity);
            const unitCost = Number(stockItem.costPrice || 0);
            const lineCogs = Number((unitCost * qtyToDeduct).toFixed(4));
            totalCogs += lineCogs;

            if (qtyToDeduct > 0) {
              await tx.stockItem.update({
                where: { id: stockItem.id },
                data: { quantityOnHand: { decrement: qtyToDeduct } },
              });
              const batches = await tx.stockBatch.findMany({
                where: {
                  stockItemId: stockItem.id,
                  warehouseId: location.warehouseId,
                  quantityRemaining: { gt: 0 },
                },
                orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }],
              });
              let remaining = qtyToDeduct;
              for (const batch of batches) {
                if (remaining <= 0) break;
                const take = Math.min(remaining, Number(batch.quantityRemaining));
                await tx.stockBatch.update({
                  where: { id: batch.id },
                  data: { quantityRemaining: { decrement: take } },
                });
                remaining -= take;
              }
              await tx.stockTransaction.create({
                data: {
                  propertyId: freshTx.propertyId,
                  stockItemId: stockItem.id,
                  warehouseId: location.warehouseId,
                  source: StockTransactionSource.SALE,
                  quantity: -qtyToDeduct,
                  unitCost,
                  quantityBefore: qtyBefore,
                  quantityAfter: Number((qtyBefore - qtyToDeduct).toFixed(4)),
                  totalValue: -lineCogs,
                  reference: order.orderNumber,
                  notes: `Online Spa storefront order #${order.orderNumber}`,
                  businessDate,
                  operationId: `spa_onl_stk_${order.id}_${stockItem.id}`,
                },
              });
            }
          }
        }
      } else if (line.kind === 'FEE') {
        serviceRevenue += lineTotal;
      } else if (line.kind === 'TREATMENT' && freshMeta.appointment) {
        serviceRevenue += lineTotal;
        const apptInput = freshMeta.appointment as {
          spaServiceId: string;
          variantId?: string | null;
          addonIds?: string[] | null;
          therapistId?: string | null;
          roomId?: string | null;
          resourceId?: string | null;
          equipmentId?: string | null;
          deliveryMode?: SpaDeliveryMode;
          deliveryAddress?: string | null;
          consultationChannel?: string | null;
          scheduledStartIso: string;
          customerType?: 'EXTERNAL' | 'HOTEL_GUEST';
          roomNumber?: string | null;
          notes?: string | null;
          intakes?: Array<{ appointmentItemId?: string | null; fieldKey: string; label: string; value?: string | null }>;
          consents?: Array<{ appointmentItemId?: string | null; templateId?: string | null; title: string; body: string; version?: string | null; signedName?: string | null }>;
          patchTestDate?: string | null;
        };
        const service = await tx.spaService.findUniqueOrThrow({
          where: { id: apptInput.spaServiceId },
          include: {
            variants: { where: { isActive: true }, orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }] },
            addonLinks: { include: { addon: true } },
            steps: { where: { isActive: true }, orderBy: [{ sequence: 'asc' }] },
            formFields: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }] },
            consentTemplates: { where: { isActive: true }, orderBy: [{ createdAt: 'asc' }] },
          },
        });
        const variantId = line.variantId ?? apptInput.variantId ?? null;
        const selectedVariant = variantId
          ? service.variants.find((v) => v.id === variantId) ?? null
          : service.variants.find((v) => v.isDefault) ?? service.variants[0] ?? null;
        const selectedAddonIds = Array.from(new Set(line.addons?.map((a) => a.id) ?? apptInput.addonIds ?? []));
        const selectedFormFields = selectSpaFormFieldsForVariant(service.formFields ?? [], selectedVariant?.id ?? null);
        const selectedConsentTemplates = selectSpaConsentTemplatesForVariant(service.consentTemplates ?? [], selectedVariant?.id ?? null);
        const intakeErrors = validateSpaIntakeAndConsents({
          fields: selectedFormFields,
          consentTemplates: selectedConsentTemplates,
          intakes: apptInput.intakes ?? [],
          consents: apptInput.consents ?? [],
        });
        if (intakeErrors.length > 0) throw new Error(intakeErrors[0]);
        const linkedAddons = service.addonLinks.map((link) => link.addon).filter((addon) => addon.isActive);
        const selectedAddons = selectedAddonIds
          .map((id) => linkedAddons.find((a) => a.id === id))
          .filter((a): a is (typeof linkedAddons)[number] => Boolean(a));
        const pricing = computeSpaServiceSelectionPricing({
          basePrice: Number(service.price),
          baseDurationMinutes: service.durationMinutes,
          baseBufferMinutes: service.bufferMinutes,
          variant: selectedVariant
            ? {
                id: selectedVariant.id,
                name: selectedVariant.name,
                price: Number(selectedVariant.price),
                durationMinutes: selectedVariant.durationMinutes,
                bufferMinutes: selectedVariant.bufferMinutes,
              }
            : null,
          addons: selectedAddons.map((addon) => ({
            id: addon.id,
            name: addon.name,
            price: Number(addon.price),
            durationMinutes: addon.durationMinutes,
            bufferMinutes: addon.bufferMinutes,
          })),
        });
        const serviceTypeSnapshot = normalizeSpaServiceType({ serviceType: service.serviceType, treatmentType: service.treatmentType });
        const departmentSnapshot = resolveSpaDepartment({ department: service.department, serviceType: serviceTypeSnapshot });
        const addonsSnapshot = selectedAddons.map((addon) => ({
          id: addon.id,
          name: addon.name,
          price: Number(addon.price),
          durationMinutes: addon.durationMinutes,
        }));
        const deliveryMode = (apptInput.deliveryMode || 'IN_SPA') as SpaDeliveryMode;
        const deliveryFee = resolvePublicDeliverySurcharge({
          deliveryMode,
          locationFeeConfig: location.deliveryFeeConfig,
          serviceSurcharges: service.deliverySurcharges,
        });
        const selectedEquip = apptInput.equipmentId
          ? await tx.spaEquipment.findUnique({ where: { id: apptInput.equipmentId } })
          : null;
        const equipmentFee = selectedEquip ? Number(selectedEquip.extraFee || 0) : 0;

        const start = new Date(apptInput.scheduledStartIso);
        const serviceSteps = selectSpaStepsForSelection(service.steps ?? [], { variantId: selectedVariant?.id ?? null });
        const explicitStepMinutes = serviceSteps.reduce(
          (sum, step) => sum + Math.max(0, Number(step.durationMinutes || 0)),
          0,
        );
        const hasExplicitSteps = explicitStepMinutes > 0;
        const addonMinutesForSteps = selectedAddons.reduce((sum, addon) => sum + Number(addon.durationMinutes || 0), 0);
        const effectiveDurationMinutes = Math.max(
          1,
          hasExplicitSteps ? explicitStepMinutes + addonMinutesForSteps : pricing.durationMinutes || service.durationMinutes || 60,
        );
        const durationMs = effectiveDurationMinutes * 60_000;
        const turnaround = Math.max(
          pricing.bufferMinutes ?? service.bufferMinutes ?? 0,
          location.defaultTurnaroundMinutes,
        );
        const end = new Date(start.getTime() + durationMs);
        const bufferEnd = new Date(end.getTime() + turnaround * 60_000);
        const stepTimeline = hasExplicitSteps
          ? buildSpaStepTimeline({
              steps: serviceSteps,
              variantId: selectedVariant?.id ?? null,
              start,
              fallbackName: service.name,
              fallbackDurationMinutes: effectiveDurationMinutes,
            })
          : [];

        const { therapistIds, chosenRoomId, chosenResourceId } = await allocateOnlineAppointmentResourcesInTx(tx, {
          spaLocationId: location.id,
          serviceId: service.id,
          variantId: selectedVariant?.id ?? null,
          addonIds: apptInput.addonIds ?? [],
          requiresRoomType: service.requiresRoomType,
          requiredTherapists: service.requiredTherapists || 1,
          defaultTurnaroundMinutes: location.defaultTurnaroundMinutes,
          serviceBufferMinutes: turnaround,
          deliveryMode,
          isConsultation: service.isConsultation,
          preferredTherapistId: apptInput.therapistId,
          preferredRoomId: apptInput.roomId,
          preferredResourceId: apptInput.resourceId ?? null,
          start,
          bufferEnd,
          strictPreferred: false,
          allowUnassignedMobileFallback: true,
        });
        const primaryTherapistId = therapistIds[0] ?? null;

        const appointmentNumber = makeCode('SPA');
        const isHotelGuest = property.propertyType !== 'STANDALONE_SPA' && apptInput.customerType === 'HOTEL_GUEST';
        const appt = await tx.spaAppointment.create({
          data: {
            organizationId: freshTx.organizationId,
            propertyId: freshTx.propertyId,
            spaLocationId: location.id,
            appointmentNumber,
            source: 'ONLINE',
            customerType: isHotelGuest ? 'HOTEL_GUEST' : 'EXTERNAL',
            deliveryMode,
            deliveryAddress: apptInput.deliveryAddress?.trim() || null,
            deliveryFee,
            guestId: guest.id,
            posOrderId: order.id,
            roomNumberSnapshot: isHotelGuest && apptInput.roomNumber ? apptInput.roomNumber : null,
            customerName,
            customerPhone: customerPhone || null,
            customerEmail: customerEmail || null,
            status: 'CONFIRMED',
            scheduledStart: start,
            scheduledEnd: end,
            catalogueSnapshotVersion: 1,
            serviceSummarySnapshot: {
              serviceId: service.id,
              serviceName: service.name,
              serviceCode: service.code ?? null,
              department: departmentSnapshot,
              serviceType: serviceTypeSnapshot,
              variantId: selectedVariant?.id ?? null,
              variantName: selectedVariant?.name ?? null,
              addons: addonsSnapshot,
              durationMinutes: effectiveDurationMinutes,
              bufferMinutes: turnaround,
              basePrice: pricing.basePrice,
              addonsTotal: pricing.addonsTotal,
              unitPrice: pricing.unitPrice,
            },
            notes: `${apptInput.notes ? `${apptInput.notes} (Paid Online: ${freshTx.providerRef})` : `Paid Online (${freshTx.providerRef})`}${freshMeta.zone ? ` · Zone: ${freshMeta.zone}` : ""}`,
          },
        });
        const appItem = await tx.spaAppointmentItem.create({
          data: {
            appointmentId: appt.id,
            spaServiceId: service.id,
            variantId: selectedVariant?.id ?? null,
            therapistId: primaryTherapistId,
            roomId: chosenRoomId,
            resourceId: chosenResourceId,
            equipmentId: selectedEquip?.id ?? null,
            equipmentFee,
            scheduledStart: start,
            scheduledEnd: end,
            durationMinutes: effectiveDurationMinutes,
            bufferMinutes: turnaround,
            unitPrice: pricing.unitPrice,
            taxRate: service.taxRate,
            serviceNameSnapshot: service.name,
            serviceCodeSnapshot: service.code ?? null,
            departmentSnapshot,
            serviceTypeSnapshot,
            variantNameSnapshot: selectedVariant?.name ?? null,
            variantCodeSnapshot: selectedVariant?.code ?? null,
            addonsSnapshot,
            serviceBasePrice: pricing.basePrice,
            addonsTotal: pricing.addonsTotal,
            taxTreatmentSnapshot: service.taxTreatment ?? null,
            status: 'CONFIRMED',
          },
        });
        if (stepTimeline.length > 0) {
          await tx.spaAppointmentItemStep.createMany({
            data: stepTimeline.map((step) => ({
              appointmentItemId: appItem.id,
              sequence: step.sequence,
              nameSnapshot: step.name,
              durationMinutes: step.durationMinutes,
              scheduledStart: new Date(step.scheduledStart),
              scheduledEnd: new Date(step.scheduledEnd),
              status: 'PENDING',
              therapistId: step.holdsTherapist ? primaryTherapistId : null,
              resourceId: step.holdsResource ? chosenResourceId : null,
            })),
          });
        }
        const intakeRows = [...(apptInput.intakes ?? [])];
        if (apptInput.patchTestDate) {
          intakeRows.push({ fieldKey: 'patch_test_date', label: 'Patch test date', value: apptInput.patchTestDate, appointmentItemId: null });
        }
        if (intakeRows.length > 0) {
          await tx.spaAppointmentIntake.createMany({
            data: intakeRows.map((row) => ({
              organizationId: freshTx.organizationId,
              propertyId: freshTx.propertyId,
              appointmentId: appt.id,
              appointmentItemId: row.appointmentItemId ?? null,
              fieldKey: row.fieldKey,
              labelSnapshot:
                selectedFormFields.find((field) => field.fieldKey === row.fieldKey)?.label || row.label || row.fieldKey,
              value: row.value ?? null,
            })),
          });
        }
        const consentRows = (apptInput.consents ?? []).map((row) => {
          const template = selectedConsentTemplates.find(
            (item) => (row.templateId && item.id === row.templateId) || item.title === row.title,
          );
          return {
            organizationId: freshTx.organizationId,
            propertyId: freshTx.propertyId,
            appointmentId: appt.id,
            appointmentItemId: row.appointmentItemId ?? null,
            templateId: template?.id ?? row.templateId ?? null,
            titleSnapshot: template?.title ?? row.title,
            bodySnapshot: template?.body ?? row.body,
            version: template?.version ?? row.version ?? '1.0',
            signedName: row.signedName?.trim() || null,
            signedAt: row.signedName?.trim() ? new Date() : null,
          };
        });
        if (consentRows.length > 0) {
          await tx.spaAppointmentConsent.createMany({ data: consentRows });
        }

        if (therapistIds.length > 0) {
          const share = Number((1 / therapistIds.length).toFixed(4));
          await tx.spaAppointmentItemTherapist.createMany({
            data: therapistIds.map((tid, idx) => ({
              appointmentItemId: appItem.id,
              therapistId: tid,
              role: idx === 0 ? 'PRIMARY' : 'ASSISTANT',
              commissionShare: idx === 0 ? Number((1 - share * (therapistIds.length - 1)).toFixed(4)) : share,
            })),
          });
        }
        const holdingSteps = hasExplicitSteps ? stepTimeline.filter((step) => step.holdsTherapist) : [];
        const therapistBookings =
          hasExplicitSteps && stepTimeline.length > 0
            ? therapistIds.flatMap((tid) =>
                holdingSteps.map((step, sIdx) => ({
                  organizationId: freshTx.organizationId,
                  propertyId: freshTx.propertyId,
                  spaLocationId: location.id,
                  appointmentId: appt.id,
                  appointmentItemId: appItem.id,
                  therapistId: tid,
                  startsAt: new Date(step.scheduledStart),
                  endsAt: new Date(step.scheduledEnd),
                  bufferEndsAt: sIdx === holdingSteps.length - 1 ? bufferEnd : new Date(step.scheduledEnd),
                  status: 'CONFIRMED',
                })),
              )
            : therapistIds.map((tid) => ({
                organizationId: freshTx.organizationId,
                propertyId: freshTx.propertyId,
                spaLocationId: location.id,
                appointmentId: appt.id,
                appointmentItemId: appItem.id,
                therapistId: tid,
                startsAt: start,
                endsAt: end,
                bufferEndsAt: bufferEnd,
                status: 'CONFIRMED',
              }));
        if (therapistIds.length > 0 || chosenRoomId || chosenResourceId) {
          await tx.spaResourceBooking.createMany({
            data: [
              ...therapistBookings,
              ...(chosenResourceId
                ? [{ organizationId: freshTx.organizationId, propertyId: freshTx.propertyId, spaLocationId: location.id, appointmentId: appt.id, appointmentItemId: appItem.id, resourceId: chosenResourceId, roomId: chosenRoomId, startsAt: start, endsAt: end, bufferEndsAt: bufferEnd, status: 'CONFIRMED' }]
                : chosenRoomId
                  ? [{ organizationId: freshTx.organizationId, propertyId: freshTx.propertyId, spaLocationId: location.id, appointmentId: appt.id, appointmentItemId: appItem.id, roomId: chosenRoomId, startsAt: start, endsAt: end, bufferEndsAt: bufferEnd, status: 'CONFIRMED' }]
                  : []),
            ],
          });
        }
        let consultationRoomId: string | null = null;
        let consultationAccessToken: string | null = null;
        if (!service.isConsultation) {
          await tx.spaTreatmentSession.create({
            data: {
              organizationId: freshTx.organizationId,
              propertyId: freshTx.propertyId,
              spaLocationId: location.id,
              appointmentItemId: appItem.id,
              therapistId: primaryTherapistId,
              roomId: chosenRoomId,
              status: 'READY',
            },
          });
        } else if (primaryTherapistId) {
          const consultationChannel = apptInput.consultationChannel || (Array.isArray(service.consultationChannels) && service.consultationChannels.length > 0 ? service.consultationChannels[0] : 'CHAT');
          const room = await tx.spaConsultationRoom.create({
            data: {
              organizationId: freshTx.organizationId,
              propertyId: freshTx.propertyId,
              spaLocationId: location.id,
              appointmentId: appt.id,
              appointmentItemId: appItem.id,
              consultantId: primaryTherapistId,
              customerId: guest.id,
              channel: consultationChannel,
              consultationTier: service.consultationTier || 'STANDARD',
              status: 'SCHEDULED',
              scheduledStart: start,
              scheduledEnd: end,
            },
          });
          consultationRoomId = room.id;
          try {
            consultationAccessToken = signConsultationRoomToken(room.id);
          } catch {
            consultationAccessToken = null;
          }
          await tx.spaAppointment.update({
            where: { id: appt.id },
            data: { consultationChannel },
          });
        }
        createdAppointment = {
          id: appt.id,
          appointmentNumber: appt.appointmentNumber,
          serviceName: selectedVariant ? `${service.name} — ${selectedVariant.name}` : service.name,
          scheduledStart: appt.scheduledStart.toISOString(),
          consultationRoomId,
          consultationAccessToken,
          confirmationIcs: buildAppointmentIcs({
            id: appt.id,
            appointmentNumber: appt.appointmentNumber,
            spaName: location.name,
            serviceName: selectedVariant ? `${service.name} — ${selectedVariant.name}` : service.name,
            customerName,
            startIso: appt.scheduledStart.toISOString(),
            endIso: appt.scheduledEnd.toISOString(),
          }),
        };
      }
    }

    // Balanced GL Journal entry (1110 Payment Gateway Clearing -> 4150 Service / 4160 Retail / 2350 Deferred Liability)
    const payRatio = grossAmount > 0 ? netPaid / grossAmount : 0;
    let scaledSvc = Number((serviceRevenue * payRatio).toFixed(2));
    let scaledRet = Number((retailRevenue * payRatio).toFixed(2));
    let scaledLiab = Number((deferredLiability * payRatio).toFixed(2));

    const creditDiff = Number((netPaid - (scaledSvc + scaledRet + scaledLiab)).toFixed(2));
    if (netPaid > 0 && creditDiff !== 0) {
      if (scaledLiab >= scaledSvc && scaledLiab >= scaledRet && scaledLiab > 0) {
        scaledLiab = Number((scaledLiab + creditDiff).toFixed(2));
      } else if (scaledSvc >= scaledRet && scaledSvc > 0) {
        scaledSvc = Number((scaledSvc + creditDiff).toFixed(2));
      } else if (scaledRet > 0) {
        scaledRet = Number((scaledRet + creditDiff).toFixed(2));
      }
    }

    const glLines: Array<{ accountId: string; debit: number; credit: number; description: string }> = [];
    if (netPaid > 0) {
      const gatewayGl = await ensureGlAccount(tx, freshTx.propertyId, '1110', 'Credit Card & Gateway Receivable', 'ASSET', 'Current Assets', 'DEBIT');
      glLines.push({
        accountId: gatewayGl,
        debit: netPaid,
        credit: 0,
        description: `Online Spa Checkout (${freshTx.provider} ${freshTx.providerRef})`,
      });
      if (scaledSvc > 0) {
        const svcGl = await ensureGlAccount(tx, freshTx.propertyId, '4150', 'Spa Service Revenue', 'REVENUE', 'Operating Revenue', 'CREDIT');
        glLines.push({ accountId: svcGl, debit: 0, credit: scaledSvc, description: 'Online Spa service revenue' });
      }
      if (scaledRet > 0) {
        const retGl = await ensureGlAccount(tx, freshTx.propertyId, '4160', 'Spa Retail Revenue', 'REVENUE', 'Operating Revenue', 'CREDIT');
        glLines.push({ accountId: retGl, debit: 0, credit: scaledRet, description: 'Online Spa retail revenue' });
      }
      if (scaledLiab > 0) {
        const liabGl = await ensureGlAccount(tx, freshTx.propertyId, '2350', 'Spa Prepaid & Package Liability', 'LIABILITY', 'Current Liabilities', 'CREDIT');
        glLines.push({ accountId: liabGl, debit: 0, credit: scaledLiab, description: 'Online Spa prepaid package/membership liability' });
      }
    }
    if (totalCogs > 0) {
      const cogsGl = await ensureGlAccount(tx, freshTx.propertyId, '5050', 'Cost of Spa Retail Goods', 'EXPENSE', 'Cost of Goods Sold', 'DEBIT');
      const invGl = await ensureGlAccount(tx, freshTx.propertyId, '1200', 'Inventory', 'ASSET', 'Current Assets', 'CREDIT');
      glLines.push({ accountId: cogsGl, debit: Number(totalCogs.toFixed(2)), credit: 0, description: 'Online Spa retail COGS' });
      glLines.push({ accountId: invGl, debit: 0, credit: Number(totalCogs.toFixed(2)), description: 'Online Spa inventory release' });
    }

    if (glLines.length > 0) {
      const totalDebit = Number(glLines.reduce((s, l) => s + l.debit, 0).toFixed(4));
      const totalCredit = Number(glLines.reduce((s, l) => s + l.credit, 0).toFixed(4));
      await tx.journalEntry.create({
        data: {
          propertyId: freshTx.propertyId,
          entryNumber: `JE-SPA-${order.orderNumber}`,
          entryDate: businessDate,
          reference: order.orderNumber,
          description: `Online Spa Checkout #${order.orderNumber}`,
          source: 'AUTO_REVENUE',
          status: 'POSTED',
          totalDebit,
          totalCredit,
          createdBy: posSession.openedBy,
          postedBy: posSession.openedBy,
          postedAt: new Date(),
          lines: {
            create: glLines.map((line) => ({
              accountId: line.accountId,
              debit: line.debit,
              credit: line.credit,
              description: line.description,
            })),
          },
        },
      });
    }

    const loyaltyAward = await awardPointsOnlineInTx(tx, {
      organizationId: freshTx.organizationId,
      propertyId: freshTx.propertyId,
      guestId: guest.id,
      paidServiceRevenue: Number((serviceRevenue * payRatio).toFixed(2)),
      paidRetailRevenue: Number((retailRevenue * payRatio).toFixed(2)),
      paidPackageRevenue: Number((packageRevenue * payRatio).toFixed(2)),
      paidMembershipRevenue: Number((membershipRevenue * payRatio).toFixed(2)),
      referenceId: order.id,
      description: `Earned on Online Spa order #${order.orderNumber}`,
      operationId: `spa_onl_earn_${freshTx.id}`,
    });

    const receiptPayload = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      provider: freshTx.provider,
      reference: freshTx.providerRef,
      amount: netPaid,
      grossAmount,
      loyaltyDiscountAmount,
      currency: freshTx.currency,
      customerName,
      locationName: location.name,
      paidAt: new Date().toISOString(),
      issuedPackages,
      issuedMemberships,
      appointment: createdAppointment,
      loyalty: {
        redeemedPoints: loyaltyRedemption?.pointsUsed ?? 0,
        discountAmount: loyaltyDiscountAmount,
        pointsEarned: loyaltyAward?.pointsEarned ?? 0,
        tierName: loyaltyAward?.tierName ?? null,
        pointsBalance: loyaltyAward?.pointsBalance ?? loyaltyRedemption?.pointsBalance ?? null,
      },
      items: lines.map((l) => ({ label: l.label, kind: l.kind, quantity: l.quantity, unitPrice: l.unitPrice })),
    };

    await tx.bookingPaymentTransaction.update({
      where: { id: freshTx.id },
      data: {
        status: 'SUCCESS',
        webhookVerified: true,
        providerTxId: input.providerTransactionId || freshTx.providerRef,
        metadata: {
          ...freshMeta,
          fulfilled: true,
          receipt: receiptPayload,
        } as any,
      },
    });

    return receiptPayload;
}
