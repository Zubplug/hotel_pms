import prisma, { FolioItemSource, PaymentMethod } from '@hotel-pms/db';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { getSpaOperatingMode } from '@/lib/spa/spa-access';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { GLMappingService } from '@/lib/services/gl-mapping-service';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
import { reconcileFolioBalanceFromCounters } from '@/lib/finance/reconcile-folio-balance';
import {
  computeMembershipEndDate,
  computeUnitCreditValue,
  isSpaServiceEligibleForMembership,
  isSpaServiceEligibleForPackage,
  validatePrepaidCreditRedemption,
} from '@/lib/spa/membership-utils';

async function resolveSpaSaleContext(
  tx: any,
  input: {
    organizationId: string;
    propertyId: string;
    spaLocationId?: string | null;
    paymentMethod: PaymentMethod;
    folioId?: string | null;
    reservationId?: string | null;
    amount: number;
    description: string;
    actorId: string;
    operationId: string;
  },
) {
  const defaultLoc = await ensureDefaultSpaLocation(input.organizationId, input.propertyId);
  const loc = input.spaLocationId
    ? (await tx.spaLocation.findFirst({ where: { id: input.spaLocationId, propertyId: input.propertyId } })) || defaultLoc
    : defaultLoc;
  if (!loc.posOutletId) throw new Error('Spa POS outlet is not provisioned');

  const property = await tx.property.findUniqueOrThrow({
    where: { id: input.propertyId },
    select: { id: true, organizationId: true, propertyType: true, businessDate: true, timezone: true, baseCurrency: true },
  });
  const businessDate = property.businessDate || getPropertyBusinessDate(property.timezone);
  const operatingMode = property.propertyType === 'STANDALONE_SPA' ? 'STANDALONE' : 'HOTEL_INTEGRATED';

  let resolvedFolioId = input.folioId || null;
  let resolvedReservationId = input.reservationId || null;
  if (input.paymentMethod === 'ROOM_CHARGE') {
    if (operatingMode === 'STANDALONE') {
      throw new Error('Room charging is disabled on Standalone Spa accounts');
    }
    const folio = resolvedFolioId
      ? await tx.folio.findUnique({ where: { id: resolvedFolioId }, include: { reservation: true } })
      : resolvedReservationId
        ? await tx.folio.findFirst({
            where: { propertyId: input.propertyId, reservationId: resolvedReservationId, status: 'OPEN', type: 'ROOM' },
            include: { reservation: true },
          })
        : null;
    if (!folio || folio.status === 'CLOSED') throw new Error('An open guest room folio is required');
    if (folio.reservation && folio.reservation.status !== 'CHECKED_IN') {
      throw new Error('Guest must be checked in for Room Charge');
    }
    resolvedFolioId = folio.id;
    resolvedReservationId = folio.reservationId;
  }

  let posSession = await tx.posSession.findFirst({
    where: { propertyId: input.propertyId, outletId: loc.posOutletId, status: 'OPEN', controlStatus: 'OPEN' },
    orderBy: { openedAt: 'desc' },
  });
  if (!posSession) {
    posSession = await tx.posSession.create({
      data: {
        propertyId: input.propertyId,
        outletId: loc.posOutletId,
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

  let cat = await tx.productCategory.findFirst({ where: { outletId: loc.posOutletId, name: 'Spa Memberships & Packages' } });
  if (!cat) {
    cat = await tx.productCategory.create({
      data: { outletId: loc.posOutletId, name: 'Spa Memberships & Packages', sortOrder: 90, fnbClass: 'OTHER', isActive: true },
    });
  }
  let posProd = await tx.posProduct.findFirst({ where: { categoryId: cat.id, itemCode: 'SPA-PREPAID' } });
  if (!posProd) {
    posProd = await tx.posProduct.create({
      data: {
        propertyId: input.propertyId,
        categoryId: cat.id,
        name: 'Spa Prepaid Package / Membership',
        itemCode: 'SPA-PREPAID',
        price: input.amount,
        taxTreatment: 'EXEMPT',
        inventoryMode: 'NON_STOCK',
        isActive: true,
        createdBy: input.actorId,
      },
    });
  }

  const order = await tx.posOrder.create({
    data: {
      propertyId: input.propertyId,
      outletId: loc.posOutletId,
      sessionId: posSession.id,
      folioId: resolvedFolioId || undefined,
      reservationId: resolvedReservationId || undefined,
      orderNumber: `SPAP-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      orderType: 'WALK_IN',
      status: 'CLOSED',
      paymentStatus: 'PAID',
      businessDate,
      subtotal: input.amount,
      taxAmount: 0,
      discount: 0,
      serviceCharge: 0,
      total: input.amount,
      displayName: input.description,
      operationId: `pos-${input.operationId}`,
      closedAt: new Date(),
      items: {
        create: {
          productId: posProd.id,
          productName: input.description,
          quantity: 1,
          unitPrice: input.amount,
          subtotal: input.amount,
          taxRate: 0,
          taxAmount: 0,
          total: input.amount,
          kitchenStatus: 'COMPLETED',
        },
      },
    },
  });

  if (input.paymentMethod === 'ROOM_CHARGE' && resolvedFolioId) {
    await tx.folioItem.create({
      data: {
        folioId: resolvedFolioId,
        businessDate,
        type: 'CHARGE',
        source: FolioItemSource.SPA,
        revenueCategory: 'OTHER',
        revenueClass: 'SPA',
        description: `${input.description} - Order #${order.orderNumber}`,
        quantity: 1,
        unitAmount: input.amount,
        amount: input.amount,
        currency: property.baseCurrency || 'NGN',
        baseAmount: input.amount,
        posTransactionId: order.id,
        postedBy: input.actorId,
        operationId: `folio_prepaid_${input.operationId}`,
        reservationId: resolvedReservationId || undefined,
      },
    });
    await tx.folio.update({
      where: { id: resolvedFolioId },
      data: { totalCharges: { increment: input.amount }, balance: { increment: input.amount } },
    });
    await reconcileFolioBalanceFromCounters(tx, resolvedFolioId);
  }

  const payment = await tx.posPayment.create({
    data: {
      orderId: order.id,
      method: input.paymentMethod,
      amount: input.amount,
      currency: property.baseCurrency || 'NGN',
      status: 'CONFIRMED',
      sessionId: posSession.id,
      reference: order.orderNumber,
      operationId: `pay-${input.operationId}`,
      businessDate,
      paidAt: new Date(),
    },
  });

  if (input.paymentMethod === 'CASH') {
    await tx.posSession.update({ where: { id: posSession.id }, data: { cashSales: { increment: input.amount } } });
  }

  // Deferred Revenue Accounting Rule: Debit Tender Asset -> Credit 2350 Spa Prepaid Liability (NEVER 4150 upfront)
  await GLMappingService.ensureSpaGlAccounts(input.propertyId, tx);
  const assetGlId = await GLMappingService.getAssetAccountForMethod(input.propertyId, input.paymentMethod);
  const liabilityGlId = await GLMappingService.getSpaPrepaidLiabilityAccount(input.propertyId);

  const journal = await GeneralLedgerService.postJournal(
    {
      userId: input.actorId,
      propertyIds: [input.propertyId],
      organizationId: input.organizationId,
      role: 'SYSTEM',
      permissions: [],
      outletIds: [],
    } as any,
    {
      propertyId: input.propertyId,
      entryDate: businessDate,
      reference: order.orderNumber,
      description: `Spa Prepaid Sale (${input.description}) -> Liability 2350`,
      sourceModule: 'POS',
      lines: [
        {
          accountId: assetGlId,
          debit: input.amount,
          credit: 0,
          description: `Prepaid tender (${input.paymentMethod})`,
          sourceType: 'SPA_PREPAID_SALE',
          sourceId: payment.id,
          outletId: loc.posOutletId,
        },
        {
          accountId: liabilityGlId,
          debit: 0,
          credit: input.amount,
          description: `Deferred Spa package/membership liability`,
          sourceType: 'SPA_PREPAID_SALE',
          sourceId: payment.id,
          outletId: loc.posOutletId,
        },
      ],
    },
    tx,
  );

  return { location: loc, order, businessDate, journalEntryId: journal?.id ?? null };
}

export async function getSpaMembershipsOverview(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
}) {
  const defaultLoc = await ensureDefaultSpaLocation(params.organizationId, params.propertyId);
  const loc = params.spaLocationId
    ? (await prisma.spaLocation.findFirst({ where: { id: params.spaLocationId, propertyId: params.propertyId } })) || defaultLoc
    : defaultLoc;
  const operatingMode = await getSpaOperatingMode(params.propertyId);

  const [plans, memberships, packages, packagePurchases, ledgerEntries, services] = await Promise.all([
    prisma.spaMembershipPlan.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id },
      orderBy: [{ price: 'asc' }],
    }),
    prisma.spaMembership.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id },
      include: { plan: { select: { id: true, name: true, billingCycle: true, discountPercent: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
    }),
    prisma.spaPackage.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id },
      include: {
        eligibleService: { select: { id: true, name: true, price: true } },
        eligibleItems: true,
      },
      orderBy: [{ price: 'asc' }],
    }),
    prisma.spaPackagePurchase.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id },
      include: {
        spaPackage: {
          select: {
            id: true,
            name: true,
            packageType: true,
            eligibleServiceId: true,
            isShareable: true,
            eligibleItems: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
    }),
    prisma.spaCreditLedger.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId },
      include: {
        membership: { select: { membershipNumber: true, customerName: true } },
        packagePurchase: { select: { packageCode: true, customerName: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 80,
    }),
    prisma.spaService.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, isActive: true },
      select: { id: true, name: true, price: true },
      orderBy: [{ name: 'asc' }],
    }),
  ]);

  const deferredLiabilityBalance = ledgerEntries.reduce((sum, entry) => sum + Number(entry.amountDelta), 0);

  return {
    operatingMode,
    location: { id: loc.id, name: loc.name },
    plans,
    memberships,
    packages,
    packagePurchases,
    ledgerEntries,
    services,
    deferredLiabilityBalance: Math.max(0, Number(deferredLiabilityBalance.toFixed(2))),
  };
}

export async function createSpaMembershipPlan(input: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  name: string;
  code: string;
  description?: string | null;
  billingCycle: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  price: number;
  includedCreditsPerCycle: number;
  discountPercent: number;
  eligibleServiceTypes?: string[];
}) {
  const loc = await ensureDefaultSpaLocation(input.organizationId, input.propertyId);
  const spaLocationId = input.spaLocationId || loc.id;
  return prisma.spaMembershipPlan.create({
    data: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      spaLocationId,
      name: input.name.trim(),
      code: input.code.trim().toUpperCase(),
      description: input.description?.trim() || null,
      billingCycle: input.billingCycle,
      price: input.price,
      includedCreditsPerCycle: input.includedCreditsPerCycle,
      discountPercent: input.discountPercent,
      eligibleServiceTypes: input.eligibleServiceTypes ?? [],
      isActive: true,
    },
  });
}

export async function createSpaPackageTemplate(input: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  name: string;
  code: string;
  description?: string | null;
  packageType: 'SESSION_BUNDLE' | 'COUPLES' | 'FAMILY' | 'CORPORATE';
  totalCredits: number;
  validityDays: number;
  price: number;
  eligibleServiceId?: string | null;
  eligibleItems?: Array<{
    serviceId?: string | null;
    variantId?: string | null;
    department?: string | null;
    serviceType?: string | null;
  }>;
  isShareable?: boolean;
}) {
  const loc = await ensureDefaultSpaLocation(input.organizationId, input.propertyId);
  const spaLocationId = input.spaLocationId || loc.id;
  const eligibleItems = (input.eligibleItems ?? []).filter(
    (item) => item.serviceId || item.variantId || item.department || item.serviceType,
  );
  return prisma.spaPackage.create({
    data: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      spaLocationId,
      name: input.name.trim(),
      code: input.code.trim().toUpperCase(),
      description: input.description?.trim() || null,
      packageType: input.packageType,
      totalCredits: input.totalCredits,
      validityDays: input.validityDays,
      price: input.price,
      eligibleServiceId: input.eligibleServiceId || null,
      isShareable: input.isShareable ?? ['COUPLES', 'FAMILY', 'CORPORATE'].includes(input.packageType),
      isActive: true,
      eligibleItems: {
        create: eligibleItems.map((item) => ({
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          spaServiceId: item.serviceId || null,
          variantId: item.variantId || null,
          department: item.department ? item.department.trim().toUpperCase() : null,
          serviceType: item.serviceType || null,
        })),
      },
    },
    include: { eligibleItems: true },
  });
}

export async function sellSpaMembership(input: {
  id?: string;
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  membershipPlanId: string;
  guestId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  paymentMethod: PaymentMethod;
  folioId?: string | null;
  reservationId?: string | null;
  actorId: string;
  operationId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.spaMembership.findUnique({ where: { operationId: input.operationId } });
    if (existing) return { membership: existing, idempotent: true };

    const plan = await tx.spaMembershipPlan.findFirst({
      where: { id: input.membershipPlanId, organizationId: input.organizationId, propertyId: input.propertyId },
    });
    if (!plan) throw new Error('Membership plan not found');

    const price = Number(plan.price);
    const sale = await resolveSpaSaleContext(tx, {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      spaLocationId: input.spaLocationId || plan.spaLocationId,
      paymentMethod: input.paymentMethod,
      folioId: input.folioId,
      reservationId: input.reservationId,
      amount: price,
      description: `Spa Membership: ${plan.name} (${input.customerName})`,
      actorId: input.actorId,
      operationId: input.operationId,
    });

    const startDate = new Date();
    const endDate = computeMembershipEndDate(startDate, plan.billingCycle);
    const unitAllocatedValue = computeUnitCreditValue(price, plan.includedCreditsPerCycle);
    const membershipNumber = `MBR-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    const membership = await tx.spaMembership.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        spaLocationId: sale.location.id,
        membershipPlanId: plan.id,
        guestId: input.guestId || null,
        posOrderId: sale.order.id,
        membershipNumber,
        customerName: input.customerName.trim(),
        customerPhone: input.customerPhone?.trim() || null,
        status: 'ACTIVE',
        startDate,
        endDate,
        nextRenewalDate: endDate,
        totalCycleCredits: plan.includedCreditsPerCycle,
        remainingCycleCredits: plan.includedCreditsPerCycle,
        purchasePrice: price,
        unitAllocatedValue,
        discountPercent: plan.discountPercent,
        planNameSnapshot: plan.name,
        planCodeSnapshot: plan.code,
        eligibleServiceTypesSnapshot: plan.eligibleServiceTypes ?? [],
        operationId: input.operationId,
      },
      include: { plan: true },
    });

    await tx.spaCreditLedger.create({
      data: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        membershipId: membership.id,
        posOrderId: sale.order.id,
        entryType: 'PURCHASE',
        creditsDelta: plan.includedCreditsPerCycle,
        amountDelta: price,
        journalEntryId: sale.journalEntryId,
        notes: `Membership issued: ${membershipNumber} (${plan.name})`,
        actorId: input.actorId,
        operationId: `led-${input.operationId}`,
      },
    });

    return { membership, order: sale.order };
  });
}

export async function sellSpaPackage(input: {
  id?: string;
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  spaPackageId: string;
  guestId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  paymentMethod: PaymentMethod;
  folioId?: string | null;
  reservationId?: string | null;
  actorId: string;
  operationId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.spaPackagePurchase.findUnique({ where: { operationId: input.operationId } });
    if (existing) return { packagePurchase: existing, idempotent: true };

    const pkg = await tx.spaPackage.findFirst({
      where: { id: input.spaPackageId, organizationId: input.organizationId, propertyId: input.propertyId },
      include: { eligibleItems: true },
    });
    if (!pkg) throw new Error('Spa package template not found');

    const price = Number(pkg.price);
    const sale = await resolveSpaSaleContext(tx, {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      spaLocationId: input.spaLocationId || pkg.spaLocationId,
      paymentMethod: input.paymentMethod,
      folioId: input.folioId,
      reservationId: input.reservationId,
      amount: price,
      description: `Spa Package: ${pkg.name} (${input.customerName})`,
      actorId: input.actorId,
      operationId: input.operationId,
    });

    const expiresAt = new Date(Date.now() + pkg.validityDays * 24 * 60 * 60_000);
    const unitAllocatedValue = computeUnitCreditValue(price, pkg.totalCredits);
    const packageCode = `PKG-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

    const packagePurchase = await tx.spaPackagePurchase.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        spaLocationId: sale.location.id,
        spaPackageId: pkg.id,
        guestId: input.guestId || null,
        posOrderId: sale.order.id,
        packageCode,
        customerName: input.customerName.trim(),
        customerPhone: input.customerPhone?.trim() || null,
        status: 'ACTIVE',
        totalCredits: pkg.totalCredits,
        remainingCredits: pkg.totalCredits,
        purchasePrice: price,
        unitAllocatedValue,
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
        operationId: input.operationId,
      },
      include: { spaPackage: true },
    });

    await tx.spaCreditLedger.create({
      data: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        packagePurchaseId: packagePurchase.id,
        posOrderId: sale.order.id,
        entryType: 'PURCHASE',
        creditsDelta: pkg.totalCredits,
        amountDelta: price,
        journalEntryId: sale.journalEntryId,
        notes: `Package sold: ${packageCode} (${pkg.name})`,
        actorId: input.actorId,
        operationId: `led-${input.operationId}`,
      },
    });

    return { packagePurchase, order: sale.order };
  });
}

export async function redeemSpaCredit(input: {
  organizationId: string;
  propertyId: string;
  sourceType: 'PACKAGE' | 'MEMBERSHIP';
  sourceId: string;
  creditsCount?: number;
  appointmentId?: string | null;
  appointmentItemId?: string | null;
  sessionId?: string | null;
  notes?: string | null;
  actorId: string;
  operationId: string;
}) {
  const creditsCount = Math.max(1, input.creditsCount ?? 1);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.spaCreditLedger.findUnique({ where: { operationId: input.operationId } });
    if (existing) return { ledger: existing, idempotent: true };

    const property = await tx.property.findUniqueOrThrow({
      where: { id: input.propertyId },
      select: { businessDate: true, timezone: true },
    });
    const businessDate = property.businessDate || getPropertyBusinessDate(property.timezone);

    let recognizedRevenueAmount = 0;
    let spaLocationId = '';
    let label = '';

    const item = input.appointmentItemId
      ? await tx.spaAppointmentItem.findFirst({
          where: { id: input.appointmentItemId },
          select: {
            id: true,
            spaServiceId: true,
            variantId: true,
            serviceNameSnapshot: true,
            variantNameSnapshot: true,
            departmentSnapshot: true,
            serviceTypeSnapshot: true,
            service: { select: { name: true, serviceType: true, department: true, treatmentType: true } },
          },
        })
      : null;
    const itemServiceType =
      item?.serviceTypeSnapshot ?? item?.service?.serviceType ?? item?.service?.treatmentType ?? null;
    const itemDepartment = item?.departmentSnapshot ?? item?.service?.department ?? null;
    const itemServiceName = item?.serviceNameSnapshot ?? item?.service?.name ?? null;
    const itemVariantName = item?.variantNameSnapshot ?? null;

    if (input.sourceType === 'PACKAGE') {
      const pkgPurchase = await tx.spaPackagePurchase.findFirst({
        where: { id: input.sourceId, organizationId: input.organizationId, propertyId: input.propertyId },
        include: { spaPackage: { include: { eligibleItems: true } } },
      });
      if (!pkgPurchase) throw new Error('Package purchase not found');

      const pkg = pkgPurchase.spaPackage;
      const isRestricted = pkg.eligibleItems.length > 0 || Boolean(pkg.eligibleServiceId);
      if (isRestricted && !item) {
        throw new Error('Select a treatment item before redeeming a restricted package');
      }
      if (
        isRestricted &&
        !isSpaServiceEligibleForPackage(
          {
            serviceId: item?.spaServiceId ?? null,
            variantId: item?.variantId ?? null,
            serviceType: itemServiceType,
            department: itemDepartment,
          },
          pkg.eligibleItems,
          pkg.eligibleServiceId,
        )
      ) {
        throw new Error('This package does not cover the selected service or variant');
      }
      const result = validatePrepaidCreditRedemption({
        source: {
          id: pkgPurchase.id,
          status: pkgPurchase.status,
          remainingCredits: pkgPurchase.remainingCredits,
          unitAllocatedValue: Number(pkgPurchase.unitAllocatedValue),
          expiresAt: pkgPurchase.expiresAt,
        },
        creditsRequested: creditsCount,
      });
      recognizedRevenueAmount = result.recognizedRevenueAmount;
      spaLocationId = pkgPurchase.spaLocationId;
      label = `Package ${pkgPurchase.packageCode}`;

      await tx.spaPackagePurchase.update({
        where: { id: pkgPurchase.id },
        data: { remainingCredits: result.nextRemaining, status: result.nextStatus },
      });
    } else {
      const mbr = await tx.spaMembership.findFirst({
        where: { id: input.sourceId, organizationId: input.organizationId, propertyId: input.propertyId },
        include: { plan: true },
      });
      if (!mbr) throw new Error('Membership not found');

      const eligibleTypes = mbr.plan.eligibleServiceTypes ?? [];
      const isRestricted = eligibleTypes.length > 0;
      if (isRestricted && !item) {
        throw new Error('Select a treatment item before redeeming a restricted membership');
      }
      if (
        isRestricted &&
        !isSpaServiceEligibleForMembership(
          { serviceType: itemServiceType, department: itemDepartment },
          { eligibleServiceTypes: eligibleTypes },
        )
      ) {
        throw new Error('This membership plan does not cover the selected service');
      }
      const result = validatePrepaidCreditRedemption({
        source: {
          id: mbr.id,
          status: mbr.status,
          remainingCredits: mbr.remainingCycleCredits,
          unitAllocatedValue: Number(mbr.unitAllocatedValue),
          expiresAt: mbr.endDate,
        },
        creditsRequested: creditsCount,
      });
      recognizedRevenueAmount = result.recognizedRevenueAmount;
      spaLocationId = mbr.spaLocationId;
      label = `Membership ${mbr.membershipNumber}`;

      await tx.spaMembership.update({
        where: { id: mbr.id },
        data: { remainingCycleCredits: result.nextRemaining },
      });
    }

    // Recognition Accounting: Debit 2350 Spa Prepaid Liability -> Credit 4150 Spa Service Revenue
    let journalEntryId: string | null = null;
    if (recognizedRevenueAmount > 0) {
      await GLMappingService.ensureSpaGlAccounts(input.propertyId, tx);
      const liabilityGlId = await GLMappingService.getSpaPrepaidLiabilityAccount(input.propertyId);
      const serviceRevGlId = await GLMappingService.getPosRevenueAccount(input.propertyId, 'SPA_SERVICE');
      const loc = await tx.spaLocation.findUnique({ where: { id: spaLocationId }, select: { posOutletId: true } });

      const journal = await GeneralLedgerService.postJournal(
        {
          userId: input.actorId,
          propertyIds: [input.propertyId],
          organizationId: input.organizationId,
          role: 'SYSTEM',
          permissions: [],
          outletIds: [],
        } as any,
        {
          propertyId: input.propertyId,
          entryDate: businessDate,
          reference: input.operationId,
          description: `Spa Prepaid Credit Redemption (${label}) -> Recognize Revenue 4150`,
          sourceModule: 'POS',
          lines: [
            {
              accountId: liabilityGlId,
              debit: recognizedRevenueAmount,
              credit: 0,
              description: `Release deferred liability (${label})`,
              sourceType: 'SPA_CREDIT_REDEMPTION',
              sourceId: input.sourceId,
              outletId: loc?.posOutletId ?? undefined,
            },
            {
              accountId: serviceRevGlId,
              debit: 0,
              credit: recognizedRevenueAmount,
              description: `Recognize Spa service revenue (${label})`,
              sourceType: 'SPA_CREDIT_REDEMPTION',
              sourceId: input.sourceId,
              outletId: loc?.posOutletId ?? undefined,
            },
          ],
        },
        tx,
      );
      journalEntryId = journal?.id ?? null;
    }

    const ledger = await tx.spaCreditLedger.create({
      data: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        membershipId: input.sourceType === 'MEMBERSHIP' ? input.sourceId : null,
        packagePurchaseId: input.sourceType === 'PACKAGE' ? input.sourceId : null,
        appointmentItemId: input.appointmentItemId ?? null,
        sessionId: input.sessionId ?? null,
        serviceNameSnapshot: itemServiceName,
        departmentSnapshot: itemDepartment,
        variantNameSnapshot: itemVariantName,
        creditDescriptionSnapshot: itemServiceName
          ? itemVariantName
            ? `${itemServiceName} (${itemVariantName})`
            : itemServiceName
          : null,
        entryType: 'REDEMPTION',
        creditsDelta: -creditsCount,
        amountDelta: -recognizedRevenueAmount,
        journalEntryId,
        notes: input.notes?.trim() || `Redeemed ${creditsCount} credit(s) from ${label}`,
        actorId: input.actorId,
        operationId: input.operationId,
      },
    });

    if (input.appointmentItemId) {
      await tx.spaAppointmentItem.update({
        where: { id: input.appointmentItemId },
        data: {
          packagePurchaseId: input.sourceType === 'PACKAGE' ? input.sourceId : null,
          membershipId: input.sourceType === 'MEMBERSHIP' ? input.sourceId : null,
          creditRedeemedAt: new Date(),
        },
      });
    }

    if (input.appointmentId) {
      // Mark appointment settled with a sentinel or linked orderless state? Keep posOrderId null or set settled note cleanly.
      const remainingUnpaid = await tx.spaAppointmentItem.count({
        where: { appointmentId: input.appointmentId, creditRedeemedAt: null, status: { not: 'CANCELLED' } },
      });
      if (remainingUnpaid === 0) {
        await tx.spaAppointment.update({
          where: { id: input.appointmentId },
          data: { notes: `Settled via ${label}` },
        });
      }
    }

    return { ledger, recognizedRevenueAmount, journalEntryId };
  });
}
