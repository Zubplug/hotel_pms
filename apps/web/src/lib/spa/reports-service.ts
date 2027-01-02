import prisma from '@hotel-pms/db';
import { resolveDisplaySpaName } from '@hotel-pms/types';
import { ensureDefaultSpaLocation } from '@/lib/spa/bootstrap';
import { computeTreatmentContribution } from '@/lib/spa/commission-utils';

const LAGOS_OFFSET_MS = 60 * 60_000; // Africa/Lagos is UTC+1 (no DST)

/** Format a Date into YYYY-MM-DD in Africa/Lagos (WAT) */
function toLagosDateKey(date: Date): string {
  return new Date(date.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

/** Start of a YYYY-MM-DD calendar day in Africa/Lagos (UTC+1) */
function lagosStartOfDay(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00.000+01:00`);
}

/** End of a YYYY-MM-DD calendar day in Africa/Lagos (UTC+1) */
function lagosEndOfDay(dateKey: string): Date {
  return new Date(`${dateKey}T23:59:59.999+01:00`);
}

function isValidDateKey(value?: string | null): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function pctDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || Math.abs(previous) < 0.01) {
    return current > 0 ? 100 : null;
  }
  return round2(((current - previous) / Math.abs(previous)) * 100);
}

function normalizeClientKey(appt: {
  guestId?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  customerName?: string | null;
}): string | null {
  if (appt.guestId) return `g:${appt.guestId}`;
  const phone = (appt.customerPhone || '').replace(/\D+/g, '');
  if (phone.length >= 7) return `p:${phone.slice(-10)}`;
  const email = (appt.customerEmail || '').trim().toLowerCase();
  if (email) return `e:${email}`;
  const name = (appt.customerName || '').trim().toLowerCase();
  if (name && name !== 'walk-in guest') return `n:${name}`;
  return null;
}

export async function getSpaFinancialReport(params: {
  organizationId: string;
  propertyId: string;
  spaLocationId?: string | null;
  days?: number;
  from?: string | null;
  to?: string | null;
}) {
  const defaultLoc = await ensureDefaultSpaLocation(params.organizationId, params.propertyId);
  const [allLocations, property] = await Promise.all([
    prisma.spaLocation.findMany({
      where: { organizationId: params.organizationId, propertyId: params.propertyId, isActive: true },
      select: {
        id: true,
        name: true,
        posOutletId: true,
        warehouseId: true,
      },
      orderBy: [{ createdAt: 'asc' }],
    }),
    prisma.property.findUnique({
      where: { id: params.propertyId },
      select: { name: true },
    }),
  ]);

  const loc =
    (params.spaLocationId ? allLocations.find((l) => l.id === params.spaLocationId) : null) ||
    allLocations.find((l) => l.id === defaultLoc.id) ||
    defaultLoc;

  const todayKey = toLagosDateKey(new Date());
  const todayStart = lagosStartOfDay(todayKey);

  let fromKey: string;
  let toKey: string;
  let days: number;

  if (isValidDateKey(params.from) && isValidDateKey(params.to) && params.from <= params.to) {
    fromKey = params.from;
    toKey = params.to;
    const spanMs = lagosEndOfDay(toKey).getTime() - lagosStartOfDay(fromKey).getTime();
    days = Math.min(366, Math.max(1, Math.round(spanMs / (24 * 60 * 60_000))));
  } else {
    days = Math.min(365, Math.max(1, params.days ?? 30));
    toKey = todayKey;
    const startMs = todayStart.getTime() - (days - 1) * 24 * 60 * 60_000;
    fromKey = toLagosDateKey(new Date(startMs));
  }

  const periodStart = lagosStartOfDay(fromKey);
  const periodEnd = lagosEndOfDay(toKey);
  const spanDurationMs = Math.max(24 * 60 * 60_000, periodEnd.getTime() - periodStart.getTime() + 1);
  const prevEnd = new Date(periodStart.getTime() - 1);
  const prevStart = new Date(periodStart.getTime() - spanDurationMs);

  const [
    orders,
    periodPayments,
    appointments,
    sessions,
    commissions,
    stockItems,
    wasteTx,
    creditLedger,
    allOrders,
    shifts,
    prevOrders,
    prevAppointments,
    prevRefundPayments,
    payrollPeriods,
    expenseClaims,
    prevExpenseClaims,
  ] = await Promise.all([
    loc.posOutletId
      ? prisma.posOrder.findMany({
          where: {
            propertyId: params.propertyId,
            outletId: loc.posOutletId,
            createdAt: { gte: periodStart, lte: periodEnd },
            status: { not: 'VOIDED' },
          },
          include: {
            items: {
              include: {
                product: {
                  include: {
                    spaRetailProduct: {
                      select: {
                        id: true,
                        stockItem: { select: { costPrice: true } },
                      },
                    },
                    category: { select: { name: true } },
                  },
                },
              },
            },
            payments: { where: { status: { in: ['CONFIRMED', 'PAID'] } } },
          },
          orderBy: [{ createdAt: 'desc' }],
        })
      : [],
    // Tender collections scoped by payment settlement timestamp (paidAt fallback to createdAt)
    loc.posOutletId
      ? prisma.posPayment.findMany({
          where: {
            order: {
              propertyId: params.propertyId,
              outletId: loc.posOutletId,
            },
            status: { in: ['CONFIRMED', 'PAID', 'REFUNDED'] },
            OR: [
              { paidAt: { gte: periodStart, lte: periodEnd } },
              { paidAt: null, createdAt: { gte: periodStart, lte: periodEnd } },
            ],
          },
          select: {
            id: true,
            method: true,
            amount: true,
            status: true,
            paidAt: true,
            createdAt: true,
          },
        })
      : [],
    prisma.spaAppointment.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        scheduledStart: { gte: periodStart, lte: periodEnd },
      },
      select: {
        id: true,
        status: true,
        posOrderId: true,
        scheduledStart: true,
        guestId: true,
        customerPhone: true,
        customerEmail: true,
        customerName: true,
      },
    }),
    prisma.spaTreatmentSession.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        status: 'COMPLETED',
        completedAt: { gte: periodStart, lte: periodEnd },
      },
      include: {
        therapist: { select: { id: true, displayName: true } },
        room: { select: { id: true, name: true } },
        appointmentItem: {
          include: {
            service: { select: { id: true, name: true, price: true } },
            resource: { select: { id: true, name: true } },
          },
        },
      },
    }),
    // Phase 1 fix: Exclude VOIDED & REVERSED commissions from accrued totals and leaderboard
    prisma.spaCommission.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        earnedAt: { gte: periodStart, lte: periodEnd },
        status: { notIn: ['VOIDED', 'REVERSED'] },
      },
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
          where: {
            propertyId: params.propertyId,
            warehouseId: loc.warehouseId,
            source: 'WASTE',
            timestamp: { gte: periodStart, lte: periodEnd },
          },
          select: { totalValue: true },
        })
      : [],
    prisma.spaCreditLedger.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        createdAt: { gte: periodStart, lte: periodEnd },
      },
      select: { entryType: true, amountDelta: true, creditsDelta: true },
    }),
    loc.posOutletId
      ? prisma.posOrder.findMany({
          where: {
            propertyId: params.propertyId,
            outletId: loc.posOutletId,
            createdAt: { gte: periodStart, lte: periodEnd },
          },
          select: {
            id: true,
            status: true,
            paymentStatus: true,
            total: true,
            discount: true,
            taxAmount: true,
            serviceCharge: true,
            tipAmount: true,
            serverStaff: { select: { id: true, firstName: true, lastName: true } },
            payments: { select: { method: true, amount: true, status: true } },
          },
        })
      : [],
    loc.posOutletId
      ? prisma.posSession.findMany({
          where: {
            propertyId: params.propertyId,
            outletId: loc.posOutletId,
            openedAt: { gte: periodStart, lte: periodEnd },
          },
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
    // Previous period orders for MoM/PoP comparison
    loc.posOutletId
      ? prisma.posOrder.findMany({
          where: {
            propertyId: params.propertyId,
            outletId: loc.posOutletId,
            createdAt: { gte: prevStart, lte: prevEnd },
            status: { not: 'VOIDED' },
          },
          select: { id: true, total: true },
        })
      : [],
    prisma.spaAppointment.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        scheduledStart: { gte: prevStart, lte: prevEnd },
      },
      select: { id: true, status: true },
    }),
    loc.posOutletId
      ? prisma.posPayment.findMany({
          where: {
            order: { propertyId: params.propertyId, outletId: loc.posOutletId },
            status: 'REFUNDED',
            OR: [
              { paidAt: { gte: prevStart, lte: prevEnd } },
              { paidAt: null, createdAt: { gte: prevStart, lte: prevEnd } },
            ],
          },
          select: { amount: true },
        })
      : [],
    // Approved/Paid payroll periods overlapping this window (for P&L & statutory tax summary)
    prisma.payrollPeriod.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        status: { in: ['APPROVED', 'PAID'] },
        startDate: { lte: periodEnd },
        endDate: { gte: periodStart },
      },
      include: {
        payslips: {
          select: {
            basicSalary: true,
            housingAllowance: true,
            transportAllowance: true,
            otherAllowances: true,
            overtime: true,
            grossEarnings: true,
            spaCommission: true,
            payeTax: true,
            pensionEmployee: true,
            pensionEmployer: true,
            nhf: true,
            nsitf: true,
            totalDeductions: true,
            netPay: true,
          },
        },
      },
    }),
    // Approved / Reimbursed operating expense claims in window
    prisma.expenseClaim.findMany({
      where: {
        propertyId: params.propertyId,
        status: { in: ['APPROVED_FOR_PAYMENT', 'REIMBURSED'] },
        OR: [
          { paidAt: { gte: periodStart, lte: periodEnd } },
          { paidAt: null, approvedAt: { gte: periodStart, lte: periodEnd } },
          { paidAt: null, approvedAt: null, createdAt: { gte: periodStart, lte: periodEnd } },
        ],
      },
      select: { category: true, amount: true, status: true },
    }),
    // Prior-period approved/reimbursed operating expenses for category spike alerts
    prisma.expenseClaim.findMany({
      where: {
        propertyId: params.propertyId,
        status: { in: ['APPROVED_FOR_PAYMENT', 'REIMBURSED'] },
        OR: [
          { paidAt: { gte: prevStart, lte: prevEnd } },
          { paidAt: null, approvedAt: { gte: prevStart, lte: prevEnd } },
          { paidAt: null, approvedAt: null, createdAt: { gte: prevStart, lte: prevEnd } },
        ],
      },
      select: { category: true, amount: true },
    }),
  ]);

  let serviceRevenue = 0;
  let retailRevenue = 0;
  let retailCogsTotal = 0;
  let todayServiceRevenue = 0;
  let todayRetailRevenue = 0;
  let productsSoldToday = 0;
  let productsSoldPeriod = 0;

  const dailyRevenueMap = new Map<
    string,
    { date: string; serviceRevenue: number; retailRevenue: number; orders: number }
  >();
  // Pre-seed continuous date buckets in Africa/Lagos (capped to last 90 days of the window for chart clarity)
  const chartDays = Math.min(days, 90);
  const chartEndMs = lagosStartOfDay(toKey).getTime();
  for (let i = chartDays - 1; i >= 0; i -= 1) {
    const key = toLagosDateKey(new Date(chartEndMs - i * 24 * 60 * 60_000));
    dailyRevenueMap.set(key, { date: key, serviceRevenue: 0, retailRevenue: 0, orders: 0 });
  }

  const departmentRevenue = new Map<string, number>();
  const serviceTypeRevenue = new Map<string, number>();
  const variantRevenue = new Map<string, number>();
  const categoryRevenue = new Map<string, number>();
  const serviceSalesMap = new Map<string, { name: string; quantity: number; revenue: number }>();
  const productSalesMap = new Map<string, { name: string; quantity: number; revenue: number; cogs: number }>();

  for (const ord of orders) {
    const isToday = ord.createdAt >= todayStart;
    const dayKey = toLagosDateKey(ord.createdAt);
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
      const catName =
        item.product?.category?.name ||
        (isRetail ? 'Retail Products' : item.serviceDepartmentSnapshot || 'Spa Treatments');
      categoryRevenue.set(catName, (categoryRevenue.get(catName) ?? 0) + amt);

      if (isRetail) {
        retailRevenue += amt;
        const unitCost = Number(item.product?.spaRetailProduct?.stockItem?.costPrice ?? 0);
        const lineCogs = Math.max(0, unitCost) * Math.max(0, qty);
        retailCogsTotal += lineCogs;
        productsSoldPeriod += qty;
        if (isToday) {
          todayRetailRevenue += amt;
          productsSoldToday += qty;
        }
        if (dayBucket) dayBucket.retailRevenue += amt;
        const cur = productSalesMap.get(item.productName) || {
          name: item.productName,
          quantity: 0,
          revenue: 0,
          cogs: 0,
        };
        cur.quantity += qty;
        cur.revenue += amt;
        cur.cogs += lineCogs;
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

  // Phase 1 fix: Separate voidTotal from refundTotal, no double counting
  let discountTotal = 0;
  let voidTotal = 0;
  let outstandingTotal = 0;
  let taxCollected = 0;
  let serviceChargeTotal = 0;
  let tipTotal = 0;
  const cashierSalesMap = new Map<string, { cashier: string; orders: number; revenue: number }>();

  for (const ord of allOrders) {
    if (ord.status === 'VOIDED') {
      voidTotal += Number(ord.total || 0);
      continue;
    }
    discountTotal += Number(ord.discount || 0);
    taxCollected += Number(ord.taxAmount || 0);
    serviceChargeTotal += Number(ord.serviceCharge || 0);
    tipTotal += Number(ord.tipAmount || 0);

    const cashierName = ord.serverStaff
      ? `${ord.serverStaff.firstName} ${ord.serverStaff.lastName}`.trim()
      : 'Unassigned';
    const cRow = cashierSalesMap.get(cashierName) || { cashier: cashierName, orders: 0, revenue: 0 };
    cRow.orders += 1;
    cRow.revenue += Number(ord.total || 0);
    cashierSalesMap.set(cashierName, cRow);

    let paid = 0;
    for (const p of ord.payments) {
      if (p.status === 'CONFIRMED' || p.status === 'PAID') {
        paid += Number(p.amount || 0);
      }
    }
    if (ord.paymentStatus === 'UNPAID' || ord.paymentStatus === 'PARTIALLY_PAID') {
      outstandingTotal += Math.max(0, Number(ord.total || 0) - paid);
    }
  }

  // Phase 1 fix: Cash collections by payment method scoped by payment settlement timestamp
  const paymentMethodMap = new Map<string, number>();
  let refundTotal = 0;
  let totalCashCollected = 0;
  for (const p of periodPayments) {
    const amt = Number(p.amount || 0);
    if (p.status === 'CONFIRMED' || p.status === 'PAID') {
      totalCashCollected += amt;
      paymentMethodMap.set(p.method, (paymentMethodMap.get(p.method) ?? 0) + amt);
    } else if (p.status === 'REFUNDED') {
      refundTotal += amt;
    }
  }

  const consumableCostTotal = sessions.reduce((s, x) => s + Number(x.consumableCostTotal ?? 0), 0);
  const totalCommissionAccrued = commissions.reduce((s, c) => s + Number(c.commissionAmount), 0);
  const outstandingCommissionLiability = commissions
    .filter((c) => c.status === 'ACCRUED' || c.status === 'APPROVED' || c.status === 'RELEASED')
    .reduce((s, c) => s + Number(c.commissionAmount), 0);

  const contribution = computeTreatmentContribution({
    serviceRevenue,
    consumableCost: consumableCostTotal,
    commissionCost: totalCommissionAccrued,
  });

  // Payroll & statutory summary from approved/paid payroll periods overlapping window
  let fixedSalaryCost = 0; // Excludes spaCommission so GL 6150 is not double counted
  let payrollSpaCommissionsIncluded = 0;
  let payrollPaye = 0;
  let payrollPensionEmployee = 0;
  let payrollPensionEmployer = 0;
  let payrollNhf = 0;
  let payrollNsitf = 0;
  let payrollNetPay = 0;
  let payslipCount = 0;

  for (const pp of payrollPeriods) {
    for (const ps of pp.payslips) {
      payslipCount += 1;
      const baseAndAllowances =
        Number(ps.basicSalary ?? 0) +
        Number(ps.housingAllowance ?? 0) +
        Number(ps.transportAllowance ?? 0) +
        Number(ps.otherAllowances ?? 0) +
        Number(ps.overtime ?? 0);
      fixedSalaryCost += baseAndAllowances;
      payrollSpaCommissionsIncluded += Number(ps.spaCommission ?? 0);
      payrollPaye += Number(ps.payeTax ?? 0);
      payrollPensionEmployee += Number(ps.pensionEmployee ?? 0);
      payrollPensionEmployer += Number(ps.pensionEmployer ?? 0);
      payrollNhf += Number(ps.nhf ?? 0);
      payrollNsitf += Number(ps.nsitf ?? 0);
      payrollNetPay += Number(ps.netPay ?? 0);
    }
  }
  const employerStatutoryCost = payrollPensionEmployer + payrollNsitf;
  const totalFixedPayrollCost = fixedSalaryCost + employerStatutoryCost;

  // Operating expenses from approved/reimbursed ExpenseClaim
  const expenseByCategoryMap = new Map<string, number>();
  let operatingExpensesTotal = 0;
  for (const claim of expenseClaims) {
    const amt = Number(claim.amount ?? 0);
    operatingExpensesTotal += amt;
    const cat = (claim.category || 'OTHER').replace(/_/g, ' ');
    expenseByCategoryMap.set(cat, (expenseByCategoryMap.get(cat) ?? 0) + amt);
  }

  const prevExpenseByCategoryMap = new Map<string, number>();
  for (const claim of prevExpenseClaims) {
    const amt = Number(claim.amount ?? 0);
    const cat = (claim.category || 'OTHER').replace(/_/g, ' ');
    prevExpenseByCategoryMap.set(cat, (prevExpenseByCategoryMap.get(cat) ?? 0) + amt);
  }

  const allExpenseCats = new Set<string>([
    ...expenseByCategoryMap.keys(),
    ...prevExpenseByCategoryMap.keys(),
  ]);
  const expenseCategoryComparisons = Array.from(allExpenseCats)
    .map((category) => {
      const currentAmount = round2(expenseByCategoryMap.get(category) ?? 0);
      const previousAmount = round2(prevExpenseByCategoryMap.get(category) ?? 0);
      const deltaAmount = round2(currentAmount - previousAmount);
      const deltaPct = pctDelta(currentAmount, previousAmount);
      const isNew = previousAmount <= 0 && currentAmount >= 10_000;
      const isSpike = isNew || (deltaPct != null && deltaPct >= 20 && currentAmount >= 5_000);
      return {
        category,
        currentAmount,
        previousAmount,
        deltaAmount,
        deltaPct,
        isNew,
        isSpike,
      };
    })
    .sort((a, b) => b.currentAmount - a.currentAmount);

  const expenseSpikeAlerts = expenseCategoryComparisons
    .filter((row) => row.isSpike)
    .sort((a, b) => (b.deltaPct ?? 100) - (a.deltaPct ?? 100));

  const wastageValue = wasteTx.reduce((s, w) => s + Math.abs(Number(w.totalValue)), 0);

  // Full Standalone Spa P&L Waterfall
  const grossSales = serviceRevenue + retailRevenue;
  const netSales = Math.max(0, grossSales - refundTotal);
  const directCogs = consumableCostTotal + retailCogsTotal;
  const grossProfit = netSales - directCogs;
  const grossMarginPct = netSales > 0 ? round2((grossProfit / netSales) * 100) : 0;
  const retailGrossProfit = Math.max(0, retailRevenue - retailCogsTotal);
  const retailMarginPct = retailRevenue > 0 ? round2((retailGrossProfit / retailRevenue) * 100) : 0;
  const contributionAfterCommissions = grossProfit - totalCommissionAccrued;
  const totalOperatingExpenses = totalFixedPayrollCost + operatingExpensesTotal + wastageValue;
  const netOperatingProfit = contributionAfterCommissions - totalOperatingExpenses;
  const netOperatingMarginPct = netSales > 0 ? round2((netOperatingProfit / netSales) * 100) : 0;

  // Therapist leaderboard (VOIDED & REVERSED already excluded from commissions query)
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
  let totalScheduledMinutes = 0;
  const resourceUtilizationMap = new Map<string, { resourceName: string; sessions: number; minutes: number }>();
  for (const sess of sessions) {
    if (sess.startedAt && sess.completedAt) {
      const actual = Math.max(
        0,
        (new Date(sess.completedAt).getTime() - new Date(sess.startedAt).getTime()) / 60000 -
          (sess.totalPausedSeconds || 0) / 60,
      );
      processingActualMinutes.push(actual);
    }
    const scheduled = Number(sess.appointmentItem?.durationMinutes ?? 0);
    if (scheduled > 0) {
      processingScheduledMinutes.push(scheduled);
      totalScheduledMinutes += scheduled;
    }
    const resourceName = sess.appointmentItem?.resource?.name || sess.room?.name || 'Unassigned';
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

  // Client Economics: New vs Returning, Rebooking Rate, AOV, RevPATH
  const clientVisitCounts = new Map<string, number>();
  for (const appt of appointments) {
    if (appt.status === 'CANCELLED' || appt.status === 'NO_SHOW') continue;
    const key = normalizeClientKey(appt);
    if (!key) continue;
    clientVisitCounts.set(key, (clientVisitCounts.get(key) ?? 0) + 1);
  }
  const activeClientCount = clientVisitCounts.size;
  const repeatClientsInWindow = Array.from(clientVisitCounts.values()).filter((cnt) => cnt >= 2).length;
  const guestIdsInWindow = Array.from(
    new Set(appointments.map((a) => a.guestId).filter((id): id is string => Boolean(id))),
  );
  let returningGuestIds = new Set<string>();
  if (guestIdsInWindow.length > 0) {
    const priorVisits = await prisma.spaAppointment.findMany({
      where: {
        organizationId: params.organizationId,
        propertyId: params.propertyId,
        spaLocationId: loc.id,
        guestId: { in: guestIdsInWindow },
        scheduledStart: { lt: periodStart },
        status: { notIn: ['CANCELLED', 'NO_SHOW'] },
      },
      select: { guestId: true },
      distinct: ['guestId'],
    });
    returningGuestIds = new Set(priorVisits.map((v) => v.guestId).filter((id): id is string => Boolean(id)));
  }
  const returningClients = Array.from(clientVisitCounts.entries()).filter(([key, cnt]) => {
    if (key.startsWith('g:')) return returningGuestIds.has(key.slice(2)) || cnt >= 2;
    return cnt >= 2;
  }).length;
  const newClients = Math.max(0, activeClientCount - returningClients);
  const returningClientPct = activeClientCount > 0 ? round2((returningClients / activeClientCount) * 100) : 0;
  const rebookingRatePct = activeClientCount > 0 ? round2((repeatClientsInWindow / activeClientCount) * 100) : 0;
  const averageOrderValue = orders.length > 0 ? round2(grossSales / orders.length) : 0;
  const totalTreatmentHours = totalScheduledMinutes / 60;
  const revenuePerTreatmentHour = totalTreatmentHours > 0 ? round2(serviceRevenue / totalTreatmentHours) : 0;

  // Previous period comparison
  const prevRefundTotal = prevRefundPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const prevGrossRevenue = prevOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const prevNetRevenue = Math.max(0, prevGrossRevenue - prevRefundTotal);
  const prevCompletedAppointments = prevAppointments.filter((a) => a.status === 'COMPLETED').length;
  const prevAverageOrderValue = prevOrders.length > 0 ? prevGrossRevenue / prevOrders.length : 0;

  const totalAppointments = appointments.length;
  const completedAppointments = appointments.filter((a) => a.status === 'COMPLETED').length;
  const convertedToPos = appointments.filter((a) => Boolean(a.posOrderId)).length;
  const cancelledOrNoShow = appointments.filter((a) => a.status === 'CANCELLED' || a.status === 'NO_SHOW').length;

  const stockValuation = stockItems.reduce(
    (s, it) => s + Math.max(0, Number(it.quantityOnHand)) * Number(it.costPrice),
    0,
  );
  const prepaidSold = creditLedger
    .filter((l) => l.entryType === 'PURCHASE' || l.entryType === 'RENEWAL')
    .reduce((s, l) => s + Number(l.amountDelta), 0);
  const prepaidRedeemed = creditLedger
    .filter((l) => l.entryType === 'REDEMPTION')
    .reduce((s, l) => s + Math.abs(Number(l.amountDelta)), 0);

  const dailyRevenueSeries = Array.from(dailyRevenueMap.values()).map((row) => ({
    date: row.date,
    label: new Date(`${row.date}T12:00:00+01:00`).toLocaleDateString('en-NG', {
      month: 'short',
      day: 'numeric',
    }),
    serviceRevenue: round2(row.serviceRevenue),
    retailRevenue: round2(row.retailRevenue),
    totalRevenue: round2(row.serviceRevenue + row.retailRevenue),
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
    locations: allLocations.map((l) => ({
      id: l.id,
      name: resolveDisplaySpaName(l.name, property?.name),
    })),
    windowDays: days,
    period: {
      from: fromKey,
      to: toKey,
      timezone: 'Africa/Lagos',
    },
    comparison: {
      previousGrossRevenue: round2(prevGrossRevenue),
      previousNetRevenue: round2(prevNetRevenue),
      grossRevenueDeltaPct: pctDelta(grossSales, prevGrossRevenue),
      netRevenueDeltaPct: pctDelta(netSales, prevNetRevenue),
      orderCount: orders.length,
      previousOrderCount: prevOrders.length,
      ordersDeltaPct: pctDelta(orders.length, prevOrders.length),
      completedAppointmentsDeltaPct: pctDelta(completedAppointments, prevCompletedAppointments),
      averageOrderValueDeltaPct: pctDelta(averageOrderValue, prevAverageOrderValue),
    },
    pnl: {
      grossServiceRevenue: round2(serviceRevenue),
      grossRetailRevenue: round2(retailRevenue),
      grossSales: round2(grossSales),
      refunds: round2(refundTotal),
      voids: round2(voidTotal),
      discounts: round2(discountTotal),
      netSales: round2(netSales),
      consumableCost: round2(consumableCostTotal),
      retailCogs: round2(retailCogsTotal),
      totalCogs: round2(directCogs),
      grossProfit: round2(grossProfit),
      grossMarginPct,
      retailGrossProfit: round2(retailGrossProfit),
      retailMarginPct,
      commissionExpense: round2(totalCommissionAccrued),
      contributionAfterCommissions: round2(contributionAfterCommissions),
      fixedSalaryCost: round2(fixedSalaryCost),
      employerStatutoryCost: round2(employerStatutoryCost),
      totalFixedPayrollCost: round2(totalFixedPayrollCost),
      operatingExpensesTotal: round2(operatingExpensesTotal),
      wastageValue: round2(wastageValue),
      totalOperatingExpenses: round2(totalOperatingExpenses),
      netOperatingProfit: round2(netOperatingProfit),
      netOperatingMarginPct,
      expenseByCategory: Array.from(expenseByCategoryMap.entries())
        .map(([category, amount]) => ({ category, amount: round2(amount) }))
        .sort((a, b) => b.amount - a.amount),
      expenseCategoryComparisons,
      expenseSpikeAlerts,
    },
    taxAndStatutory: {
      taxCollected: round2(taxCollected),
      serviceChargeTotal: round2(serviceChargeTotal),
      tipTotal: round2(tipTotal),
      payrollPeriodsCount: payrollPeriods.length,
      payslipCount,
      payeTax: round2(payrollPaye),
      pensionEmployee: round2(payrollPensionEmployee),
      pensionEmployer: round2(payrollPensionEmployer),
      nhf: round2(payrollNhf),
      nsitf: round2(payrollNsitf),
      totalStatutoryRemittance: round2(
        payrollPaye + payrollPensionEmployee + payrollPensionEmployer + payrollNhf + payrollNsitf,
      ),
      payrollSpaCommissionsIncluded: round2(payrollSpaCommissionsIncluded),
      payrollNetPay: round2(payrollNetPay),
    },
    clientMetrics: {
      averageOrderValue,
      activeClients: activeClientCount,
      newClients,
      returningClients,
      returningClientPct,
      rebookingRatePct,
      totalTreatmentHours: round2(totalTreatmentHours),
      revenuePerTreatmentHour,
    },
    dailyRevenueSeries,
    recentTransactions,
    revenueByDepartment: Array.from(departmentRevenue.entries())
      .map(([department, revenue]) => ({ department, revenue: round2(revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    revenueByServiceType: Array.from(serviceTypeRevenue.entries())
      .map(([serviceType, revenue]) => ({ serviceType, revenue: round2(revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    revenueByVariant: Array.from(variantRevenue.entries())
      .map(([variantName, revenue]) => ({ variantName, revenue: round2(revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    salesByCategory: Array.from(categoryRevenue.entries())
      .map(([category, revenue]) => ({ category, revenue: round2(revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    salesByService: Array.from(serviceSalesMap.values())
      .map((s) => ({ ...s, revenue: round2(s.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20),
    salesByProduct: Array.from(productSalesMap.values())
      .map((p) => ({
        ...p,
        revenue: round2(p.revenue),
        cogs: round2(p.cogs),
        grossMargin: round2(Math.max(0, p.revenue - p.cogs)),
      }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20),
    salesByCashier: Array.from(cashierSalesMap.values())
      .map((c) => ({ ...c, revenue: round2(c.revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    paymentMethodBreakdown: Array.from(paymentMethodMap.entries())
      .map(([method, amount]) => ({ method, amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount),
    financialControls: {
      discountTotal: round2(discountTotal),
      refundTotal: round2(refundTotal),
      voidTotal: round2(voidTotal),
      outstandingTotal: round2(outstandingTotal),
      totalCashCollected: round2(totalCashCollected),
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
      serviceRevenue: round2(serviceRevenue),
      retailRevenue: round2(retailRevenue),
      totalRevenue: round2(grossSales),
      netRevenue: round2(netSales),
      todayServiceRevenue: round2(todayServiceRevenue),
      todayRetailRevenue: round2(todayRetailRevenue),
      prepaidSold: round2(prepaidSold),
      prepaidRedeemed: round2(prepaidRedeemed),
    },
    profitability: {
      ...contribution,
      consumableCostTotal: round2(consumableCostTotal),
      retailCogsTotal: round2(retailCogsTotal),
      totalCommissionAccrued: round2(totalCommissionAccrued),
      outstandingCommissionLiability: round2(outstandingCommissionLiability),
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
      lowStockCount: stockItems.filter(
        (i) => i.reorderLevel != null && Number(i.quantityOnHand) <= Number(i.reorderLevel),
      ).length,
      stockValuation: round2(stockValuation),
      wastageValue: round2(wastageValue),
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
