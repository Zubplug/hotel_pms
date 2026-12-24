import prisma from '@hotel-pms/db';
import { resolveDisplaySpaName } from '@hotel-pms/types';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { computeTreatmentContribution } from '@/lib/spa/commission-utils';

export async function getSpaFinancialReport(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  days?: number;
}) {
  const defaultLoc = await ensureDefaultSpaLocation(params.organizationId, params.propertyId);
  const [loc, property] = await Promise.all([
    params.spaLocationId
      ? prisma.spaLocation
          .findFirst({ where: { id: params.spaLocationId, propertyId: params.propertyId } })
          .then((found) => found || defaultLoc)
      : Promise.resolve(defaultLoc),
    prisma.property.findUnique({
      where: { id: params.propertyId },
      select: { name: true },
    }),
  ]);

  const days = Math.min(365, Math.max(1, params.days ?? 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60_000);
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  const [orders, appointments, sessions, commissions, stockItems, wasteTx, creditLedger, allOrders, shifts] = await Promise.all([
    loc.posOutletId
      ? prisma.posOrder.findMany({
          where: { propertyId: params.propertyId, outletId: loc.posOutletId, createdAt: { gte: since }, status: { not: 'VOIDED' } },
          include: {
            items: { include: { product: { include: { spaRetailProduct: { select: { id: true } }, category: { select: { name: true } } } } } },
            payments: { where: { status: { in: ['CONFIRMED', 'PAID'] } } },
          },
          orderBy: [{ createdAt: 'desc' }],
        })
      : [],
    prisma.spaAppointment.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, scheduledStart: { gte: since } },
      select: { id: true, status: true, posOrderId: true, scheduledStart: true },
    }),
    prisma.spaTreatmentSession.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        status: 'COMPLETED',
        completedAt: { gte: since },
      },
      include: {
        therapist: { select: { id: true, displayName: true } },
        room: { select: { id: true, name: true } },
        appointmentItem: { include: { service: { select: { id: true, name: true, price: true } }, resource: { select: { id: true, name: true } } } },
      },
    }),
    prisma.spaCommission.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, spaLocationId: loc.id, earnedAt: { gte: since } },
      select: { therapistId: true, commissionAmount: true, status: true },
    }),
    loc.warehouseId
      ? prisma.stockItem.findMany({
          where: { propertyId: params.propertyId, warehouseId: loc.warehouseId, isActive: true },
          select: { id: true, name: true, stockType: true, quantityOnHand: true, costPrice: true, reorderLevel: true },
        })
      : [],
    loc.warehouseId
      ? prisma.stockTransaction.findMany({
          where: { propertyId: params.propertyId, warehouseId: loc.warehouseId, source: 'WASTE', timestamp: { gte: since } },
          select: { totalValue: true },
        })
      : [],
    prisma.spaCreditLedger.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, createdAt: { gte: since } },
      select: { entryType: true, amountDelta: true, creditsDelta: true },
    }),
    loc.posOutletId
      ? prisma.posOrder.findMany({
          where: { propertyId: params.propertyId, outletId: loc.posOutletId, createdAt: { gte: since } },
          select: {
            id: true,
            status: true,
            paymentStatus: true,
            total: true,
            discount: true,
            serverStaff: { select: { id: true, firstName: true, lastName: true } },
            payments: { select: { method: true, amount: true, status: true } },
          },
        })
      : [],
    loc.posOutletId
      ? prisma.posSession.findMany({
          where: { propertyId: params.propertyId, outletId: loc.posOutletId, openedAt: { gte: since } },
          select: {
            id: true,
            status: true,
            businessDate: true,
            openedAt: true,
            closedAt: true,
            openingCash: true,
            expectedCash: true,
            actualCash: true,
            variance: true,
            cashSales: true,
            cashRefunds: true,
          },
          orderBy: { openedAt: 'desc' },
          take: 30,
        })
      : [],
  ]);

  let serviceRevenue = 0;
  let retailRevenue = 0;
  let todayServiceRevenue = 0;
  let todayRetailRevenue = 0;
  let productsSoldToday = 0;
  let productsSoldPeriod = 0;
  const dailyRevenueMap = new Map<
    string,
    { date: string; serviceRevenue: number; retailRevenue: number; orders: number }
  >();
  // Pre-seed continuous date buckets (capped to last 90 days for chart clarity)
  const chartDays = Math.min(days, 90);
  const baseDay = new Date();
  baseDay.setUTCHours(0, 0, 0, 0);
  for (let i = chartDays - 1; i >= 0; i -= 1) {
    const d = new Date(baseDay.getTime() - i * 24 * 60 * 60_000);
    const key = d.toISOString().slice(0, 10);
    dailyRevenueMap.set(key, { date: key, serviceRevenue: 0, retailRevenue: 0, orders: 0 });
  }
  const departmentRevenue = new Map<string, number>();
  const serviceTypeRevenue = new Map<string, number>();
  const variantRevenue = new Map<string, number>();
  const categoryRevenue = new Map<string, number>();
  const serviceSalesMap = new Map<string, { name: string; quantity: number; revenue: number }>();
  const productSalesMap = new Map<string, { name: string; quantity: number; revenue: number }>();

  for (const ord of orders) {
    const isToday = ord.createdAt >= todayStart;
    const dayKey = ord.createdAt.toISOString().slice(0, 10);
    const dayBucket = dailyRevenueMap.get(dayKey);
    if (dayBucket) dayBucket.orders += 1;
    for (const item of ord.items) {
      const amt = Number(item.total);
      const qty = Number(item.quantity || 0);
      const hasServiceSnapshot = Boolean(
        item.serviceCodeSnapshot ||
          item.serviceDepartmentSnapshot ||
          item.serviceTypeSnapshot ||
          item.variantNameSnapshot ||
          item.addonsSnapshot,
      );
      // Snapshot first. Old rows without a snapshot fall back to the legacy retail link.
      const isRetail = hasServiceSnapshot
        ? false
        : Boolean(item.product?.spaRetailProduct) || item.product?.category?.name === 'Spa Retail';
      const catName = item.product?.category?.name || (isRetail ? 'Retail Products' : item.serviceDepartmentSnapshot || 'Spa Treatments');
      categoryRevenue.set(catName, (categoryRevenue.get(catName) ?? 0) + amt);
      if (isRetail) {
        retailRevenue += amt;
        productsSoldPeriod += qty;
        if (isToday) {
          todayRetailRevenue += amt;
          productsSoldToday += qty;
        }
        if (dayBucket) dayBucket.retailRevenue += amt;
        const cur = productSalesMap.get(item.productName) || { name: item.productName, quantity: 0, revenue: 0 };
        cur.quantity += qty;
        cur.revenue += amt;
        productSalesMap.set(item.productName, cur);
      } else {
        serviceRevenue += amt;
        if (isToday) todayServiceRevenue += amt;
        if (dayBucket) dayBucket.serviceRevenue += amt;
        const department = item.serviceDepartmentSnapshot || 'SPA';
        const serviceType = item.serviceTypeSnapshot || 'OTHER';
        departmentRevenue.set(department, (departmentRevenue.get(department) ?? 0) + amt);
        serviceTypeRevenue.set(serviceType, (serviceTypeRevenue.get(serviceType) ?? 0) + amt);
        const variantName = item.variantNameSnapshot || 'Standard';
        variantRevenue.set(variantName, (variantRevenue.get(variantName) ?? 0) + amt);
        const cur = serviceSalesMap.get(item.productName) || { name: item.productName, quantity: 0, revenue: 0 };
        cur.quantity += qty;
        cur.revenue += amt;
        serviceSalesMap.set(item.productName, cur);
      }
    }
  }

  let discountTotal = 0;
  let refundTotal = 0;
  let outstandingTotal = 0;
  const paymentMethodMap = new Map<string, number>();
  const cashierSalesMap = new Map<string, { cashier: string; orders: number; revenue: number }>();

  for (const ord of allOrders) {
    if (ord.status === 'VOIDED') {
      refundTotal += Number(ord.total || 0);
      continue;
    }
    discountTotal += Number(ord.discount || 0);
    const cashierName = ord.serverStaff ? `${ord.serverStaff.firstName} ${ord.serverStaff.lastName}`.trim() : 'Unassigned';
    const cRow = cashierSalesMap.get(cashierName) || { cashier: cashierName, orders: 0, revenue: 0 };
    cRow.orders += 1;
    cRow.revenue += Number(ord.total || 0);
    cashierSalesMap.set(cashierName, cRow);

    let paid = 0;
    for (const p of ord.payments) {
      if (p.status === 'CONFIRMED' || p.status === 'PAID') {
        const amt = Number(p.amount || 0);
        paid += amt;
        paymentMethodMap.set(p.method, (paymentMethodMap.get(p.method) ?? 0) + amt);
      } else if (p.status === 'REFUNDED') {
        refundTotal += Number(p.amount || 0);
      }
    }
    if (ord.paymentStatus === 'UNPAID' || ord.paymentStatus === 'PARTIALLY_PAID') {
      outstandingTotal += Math.max(0, Number(ord.total || 0) - paid);
    }
  }

  const consumableCostTotal = sessions.reduce((s, x) => s + Number(x.consumableCostTotal ?? 0), 0);
  const totalCommissionAccrued = commissions.reduce((s, c) => s + Number(c.commissionAmount), 0);
  const outstandingCommissionLiability = commissions
    .filter((c) => c.status === 'ACCRUED' || c.status === 'APPROVED')
    .reduce((s, c) => s + Number(c.commissionAmount), 0);

  const contribution = computeTreatmentContribution({
    serviceRevenue,
    consumableCost: consumableCostTotal,
    commissionCost: totalCommissionAccrued,
  });

  // Therapist leaderboard
  const therapistMap = new Map<
    string,
    { therapistId: string; displayName: string; sessionsCompleted: number; serviceValue: number; commissionEarned: number }
  >();
  for (const sess of sessions) {
    if (!sess.therapist) continue;
    const cur = therapistMap.get(sess.therapist.id) || {
      therapistId: sess.therapist.id,
      displayName: sess.therapist.displayName,
      sessionsCompleted: 0,
      serviceValue: 0,
      commissionEarned: 0,
    };
    cur.sessionsCompleted += 1;
    cur.serviceValue += Number(sess.appointmentItem.unitPrice ?? 0);
    therapistMap.set(sess.therapist.id, cur);
  }
  for (const c of commissions) {
    const cur = therapistMap.get(c.therapistId);
    if (cur) cur.commissionEarned += Number(c.commissionAmount);
  }

  const processingActualMinutes: number[] = [];
  const processingScheduledMinutes: number[] = [];
  const resourceUtilizationMap = new Map<string, { resourceName: string; sessions: number; minutes: number }>();
  for (const sess of sessions) {
    if (sess.startedAt && sess.completedAt) {
      const actual = Math.max(0, (new Date(sess.completedAt).getTime() - new Date(sess.startedAt).getTime()) / 60000 - (sess.totalPausedSeconds || 0) / 60);
      processingActualMinutes.push(actual);
    }
    const scheduled = Number(sess.appointmentItem?.durationMinutes ?? 0);
    if (scheduled > 0) processingScheduledMinutes.push(scheduled);
    const resourceName =
      sess.appointmentItem?.resource?.name || sess.room?.name || 'Unassigned';
    const cur = resourceUtilizationMap.get(resourceName) || { resourceName, sessions: 0, minutes: 0 };
    cur.sessions += 1;
    cur.minutes += scheduled > 0 ? scheduled : 0;
    resourceUtilizationMap.set(resourceName, cur);
  }

  const avgActualMinutes =
    processingActualMinutes.length > 0
      ? processingActualMinutes.reduce((a, b) => a + b, 0) / processingActualMinutes.length
      : 0;
  const avgScheduledMinutes =
    processingScheduledMinutes.length > 0
      ? processingScheduledMinutes.reduce((a, b) => a + b, 0) / processingScheduledMinutes.length
      : 0;

  const totalAppointments = appointments.length;
  const completedAppointments = appointments.filter((a) => a.status === 'COMPLETED').length;
  const convertedToPos = appointments.filter((a) => Boolean(a.posOrderId)).length;
  const cancelledOrNoShow = appointments.filter((a) => a.status === 'CANCELLED' || a.status === 'NO_SHOW').length;

  const stockValuation = stockItems.reduce((s, it) => s + Math.max(0, Number(it.quantityOnHand)) * Number(it.costPrice), 0);
  const wastageValue = wasteTx.reduce((s, w) => s + Math.abs(Number(w.totalValue)), 0);
  const prepaidSold = creditLedger
    .filter((l) => l.entryType === 'PURCHASE' || l.entryType === 'RENEWAL')
    .reduce((s, l) => s + Number(l.amountDelta), 0);
  const prepaidRedeemed = creditLedger
    .filter((l) => l.entryType === 'REDEMPTION')
    .reduce((s, l) => s + Math.abs(Number(l.amountDelta)), 0);

  const dailyRevenueSeries = Array.from(dailyRevenueMap.values()).map((row) => ({
    date: row.date,
    label: new Date(`${row.date}T12:00:00Z`).toLocaleDateString('en-NG', {
      month: 'short',
      day: 'numeric',
    }),
    serviceRevenue: Number(row.serviceRevenue.toFixed(2)),
    retailRevenue: Number(row.retailRevenue.toFixed(2)),
    totalRevenue: Number((row.serviceRevenue + row.retailRevenue).toFixed(2)),
    orders: row.orders,
  }));

  const recentTransactions = orders.slice(0, 8).map((ord) => ({
    id: ord.id,
    orderNumber: ord.orderNumber,
    customerName: ord.displayName || 'Walk-in Guest',
    itemSummary:
      ord.items
        .slice(0, 2)
        .map((it) => it.productName)
        .join(', ') || 'Spa Sale',
    status: ord.status,
    paymentStatus: ord.paymentStatus,
    total: Number(ord.total || 0),
    createdAt: ord.createdAt.toISOString(),
  }));

  return {
    location: { id: loc.id, name: resolveDisplaySpaName(loc.name, property?.name) },
    windowDays: days,
    dailyRevenueSeries,
    recentTransactions,
    revenueByDepartment: Array.from(departmentRevenue.entries())
      .map(([department, revenue]) => ({ department, revenue: Number(revenue.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue),
    revenueByServiceType: Array.from(serviceTypeRevenue.entries())
      .map(([serviceType, revenue]) => ({ serviceType, revenue: Number(revenue.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue),
    revenueByVariant: Array.from(variantRevenue.entries())
      .map(([variantName, revenue]) => ({ variantName, revenue: Number(revenue.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue),
    salesByCategory: Array.from(categoryRevenue.entries())
      .map(([category, revenue]) => ({ category, revenue: Number(revenue.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue),
    salesByService: Array.from(serviceSalesMap.values())
      .map((s) => ({ ...s, revenue: Number(s.revenue.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20),
    salesByProduct: Array.from(productSalesMap.values())
      .map((p) => ({ ...p, revenue: Number(p.revenue.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20),
    salesByCashier: Array.from(cashierSalesMap.values())
      .map((c) => ({ ...c, revenue: Number(c.revenue.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue),
    paymentMethodBreakdown: Array.from(paymentMethodMap.entries())
      .map(([method, amount]) => ({ method, amount: Number(amount.toFixed(2)) }))
      .sort((a, b) => b.amount - a.amount),
    financialControls: {
      discountTotal: Number(discountTotal.toFixed(2)),
      refundTotal: Number(refundTotal.toFixed(2)),
      outstandingTotal: Number(outstandingTotal.toFixed(2)),
    },
    shiftVariances: shifts.map((sh) => ({
      id: sh.id,
      status: sh.status,
      businessDate: sh.businessDate.toISOString(),
      openedAt: sh.openedAt.toISOString(),
      closedAt: sh.closedAt?.toISOString() ?? null,
      openingCash: Number(sh.openingCash),
      expectedCash: Number(sh.expectedCash),
      actualCash: sh.actualCash != null ? Number(sh.actualCash) : null,
      variance: sh.variance != null ? Number(sh.variance) : null,
      cashSales: Number(sh.cashSales),
      cashRefunds: Number(sh.cashRefunds),
    })),
    revenue: {
      serviceRevenue: Number(serviceRevenue.toFixed(2)),
      retailRevenue: Number(retailRevenue.toFixed(2)),
      totalRevenue: Number((serviceRevenue + retailRevenue).toFixed(2)),
      todayServiceRevenue: Number(todayServiceRevenue.toFixed(2)),
      todayRetailRevenue: Number(todayRetailRevenue.toFixed(2)),
      prepaidSold: Number(prepaidSold.toFixed(2)),
      prepaidRedeemed: Number(prepaidRedeemed.toFixed(2)),
    },
    profitability: {
      ...contribution,
      consumableCostTotal: Number(consumableCostTotal.toFixed(2)),
      totalCommissionAccrued: Number(totalCommissionAccrued.toFixed(2)),
      outstandingCommissionLiability: Number(outstandingCommissionLiability.toFixed(2)),
    },
    operations: {
      totalAppointments,
      completedAppointments,
      convertedToPos,
      cancelledOrNoShow,
      completionRatePct: totalAppointments > 0 ? Number(((completedAppointments / totalAppointments) * 100).toFixed(1)) : 0,
      posConversionPct: completedAppointments > 0 ? Number(((convertedToPos / completedAppointments) * 100).toFixed(1)) : 0,
    },
    inventory: {
      skuCount: stockItems.length,
      lowStockCount: stockItems.filter((i) => i.reorderLevel != null && Number(i.quantityOnHand) <= Number(i.reorderLevel)).length,
      stockValuation: Number(stockValuation.toFixed(2)),
      wastageValue: Number(wastageValue.toFixed(2)),
      productsSoldToday,
      productsSoldPeriod,
    },
    therapistLeaderboard: Array.from(therapistMap.values()).sort((a, b) => b.serviceValue - a.serviceValue),
    processingTime: {
      completedSessions: sessions.length,
      avgActualMinutes: Number(avgActualMinutes.toFixed(1)),
      avgScheduledMinutes: Number(avgScheduledMinutes.toFixed(1)),
    },
    resourceUtilization: Array.from(resourceUtilizationMap.values())
      .map((r) => ({ resourceName: r.resourceName, sessions: r.sessions, minutes: Number(r.minutes.toFixed(0)) }))
      .sort((a, b) => b.sessions - a.sessions),
  };
}
