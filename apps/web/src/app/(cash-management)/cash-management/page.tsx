import React from 'react';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatCurrency } from '@/lib/utils';
import {
  Wallet,
  ArrowDownToLine,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  TrendingUp,
  Landmark,
  ShieldCheck,
  Users,
  Banknote,
  BarChart3,
  Building2,
  CircleAlert,
  CircleDollarSign,
  ClipboardCheck,
  Receipt,
  ChevronRight,
} from 'lucide-react';
import {
  CashEmptyState,
  CashHeroHeader,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
} from '@/components/cash-management/cash-treasury-ui';

export default async function GeneralCashierDashboardPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const propertyId = (session.user as any).propertyId;
  if (!propertyId) redirect('/hub');

  const property = await prisma.property.findUnique({
    where: { id: propertyId },
    select: { name: true, baseCurrency: true, businessDate: true },
  });
  if (!property) redirect('/hub');
  const businessDate = property.businessDate ?? new Date();
  const trendStartDate = new Date(businessDate);
  trendStartDate.setDate(trendStartDate.getDate() - 6);

  const activeOutletShifts = await prisma.posSession.findMany({
    where: { propertyId, status: 'OPEN' },
    include: { outlet: true, primaryOperator: true },
  });

  const [
    safeAccount,
    revenue,
    frontDeskRevenue,
    pettyCash,
    pendingApprovals,
    pendingReviewPosShifts,
    activeFrontDeskShifts,
    pendingReviewFrontDeskShifts,
    pendingHandovers,
    pendingDeposits,
    receivablesExposure,
    posPaymentMix,
    frontDeskPaymentMix,
    posRevenueTrend,
    frontDeskRevenueTrend,
  ] = await Promise.all([
    prisma.cashAccount.findFirst({
      where: { propertyId, type: 'SAFE', isActive: true },
      select: { balance: true },
    }),
    prisma.posPayment.aggregate({
      where: {
        order: { propertyId },
        businessDate,
        status: 'CONFIRMED',
        amount: { gt: 0 },
      },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: {
        propertyId,
        createdAt: {
          gte: businessDate,
          lt: new Date(businessDate.getTime() + 86_400_000),
        },
        status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] },
      },
      _sum: { amount: true },
    }),
    prisma.posCashMovement.aggregate({
      where: { propertyId, businessDate, type: 'PAID_OUT' },
      _sum: { amount: true },
    }),
    prisma.approvalRequest.count({
      where: { propertyId, status: 'PENDING' },
    }),
    prisma.posSession.findMany({
      where: {
        propertyId,
        controlStatus: { in: ['SUBMITTED', 'UNDER_REVIEW', 'RETURNED'] },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        outlet: true,
        primaryOperator: true,
        settlements: { orderBy: { settledAt: 'desc' }, take: 1 },
        payments: true,
        cashMovements: true,
        orders: { select: { status: true } },
      },
    }),
    prisma.frontdeskSession.findMany({
      where: {
        propertyId,
        status: { in: ['OPEN', 'CLOSING'] },
      },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      include: {
        staff: true,
        cashAccount: true,
        payments: true,
        cashMovements: true,
        exceptions: true,
      },
    }),
    prisma.frontdeskSession.findMany({
      where: {
        propertyId,
        controlStatus: { in: ['SUBMITTED', 'UNDER_REVIEW', 'RETURNED'] },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        staff: true,
        cashAccount: true,
        payments: true,
        cashMovements: true,
        exceptions: true,
      },
    }),
    prisma.cashHandover.aggregate({
      where: { propertyId, status: 'PENDING' },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.bankDeposit.findMany({
      where: {
        propertyId,
        status: { in: ['PENDING_HANDOVER', 'HANDED_OVER', 'UNDER_RECONCILIATION', 'EXCEPTION'] },
      },
      select: { expectedAmount: true, status: true },
    }),
    prisma.folio.aggregate({
      where: { propertyId, status: 'OPEN', balance: { gt: 0 } },
      _count: { _all: true },
      _sum: { balance: true },
    }),
    prisma.posPayment.findMany({
      where: {
        order: { propertyId },
        businessDate,
        status: 'CONFIRMED',
        amount: { gt: 0 },
      },
      select: { method: true, amount: true },
    }),
    prisma.payment.findMany({
      where: {
        propertyId,
        createdAt: { gte: businessDate, lt: new Date(businessDate.getTime() + 86_400_000) },
        status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] },
        amount: { gt: 0 },
      },
      select: { method: true, amount: true },
    }),
    prisma.posPayment.findMany({
      where: {
        order: { propertyId },
        businessDate: { gte: trendStartDate, lte: businessDate },
        status: 'CONFIRMED',
        amount: { gt: 0 },
      },
      select: { businessDate: true, amount: true },
    }),
    prisma.payment.findMany({
      where: {
        propertyId,
        businessDate: { gte: trendStartDate, lte: businessDate },
        status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED'] },
        amount: { gt: 0 },
      },
      select: { businessDate: true, amount: true },
    }),
  ]);

  const currency = property.baseCurrency;
  const todayRevenue =
    Number(revenue._sum?.amount || 0) + Number(frontDeskRevenue._sum?.amount || 0);
  const cashInDrawer = Number(safeAccount?.balance || 0);
  const pettyCashPayouts = Number(pettyCash._sum?.amount || 0);
  const pendingDrops = activeOutletShifts.length + activeFrontDeskShifts.length;
  const pendingHandoverCount = pendingHandovers._count._all;
  const pendingHandoverAmount = Number(pendingHandovers._sum.amount || 0);
  const depositExceptionCount = pendingDeposits.filter((deposit) => deposit.status === 'EXCEPTION').length;
  const depositPipelineAmount = pendingDeposits.reduce((sum, deposit) => sum + Number(deposit.expectedAmount), 0);
  const receivablesCount = receivablesExposure._count._all;
  const receivablesAmount = Number(receivablesExposure._sum.balance || 0);
  const paymentMix = [...posPaymentMix, ...frontDeskPaymentMix].reduce<Record<string, number>>((mix, payment) => {
    mix[payment.method] = (mix[payment.method] || 0) + Number(payment.amount);
    return mix;
  }, {});
  const paymentMixRows = Object.entries(paymentMix).sort(([, amountA], [, amountB]) => amountB - amountA);
  const paymentMixTotal = paymentMixRows.reduce((sum, [, amount]) => sum + amount, 0);
  const revenueByDate = new Map<string, number>();
  [...posRevenueTrend, ...frontDeskRevenueTrend].forEach((payment) => {
    const key = payment.businessDate.toISOString().slice(0, 10);
    revenueByDate.set(key, (revenueByDate.get(key) || 0) + Number(payment.amount));
  });
  const revenueTrend = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(trendStartDate);
    date.setDate(trendStartDate.getDate() + index);
    const key = date.toISOString().slice(0, 10);
    return { key, date, amount: revenueByDate.get(key) || 0 };
  });
  const peakRevenueDay = revenueTrend.reduce((peak, day) => day.amount > peak.amount ? day : peak, revenueTrend[0]);
  const averageDailyRevenue = revenueTrend.reduce((sum, day) => sum + day.amount, 0) / revenueTrend.length;
  const trendMax = Math.max(...revenueTrend.map((day) => day.amount), 1);
  // `primaryOperator` is not populated for every legacy/offline POS shift.
  // Those sessions still retain the staff identity in `openedBy`, so resolve
  // it before displaying the queue instead of incorrectly showing "System".
  const posOpenedByIds = Array.from(
    new Set(
      pendingReviewPosShifts
        .map((shift) => shift.openedBy)
        .filter((id): id is string => Boolean(id))
    )
  );
  const openedByStaff = posOpenedByIds.length
    ? await prisma.staff.findMany({
        where: { OR: [{ id: { in: posOpenedByIds } }, { userId: { in: posOpenedByIds } }] },
        select: { id: true, userId: true, firstName: true, lastName: true },
      })
    : [];
  const openedByStaffMap = new Map();
  openedByStaff.forEach((staff) => {
    openedByStaffMap.set(staff.id, staff);
    if (staff.userId) openedByStaffMap.set(staff.userId, staff);
  });

  const queueItems = [
    ...pendingReviewPosShifts.map((shift) => ({
      id: shift.id,
      type: 'POS' as const,
      label: shift.outlet.name,
      operator: (() => {
        const operator = shift.primaryOperator || openedByStaffMap.get(shift.openedBy);
        return operator
          ? `${operator.firstName} ${operator.lastName}`.trim()
          : 'Unassigned operator';
      })(),
      status: shift.controlStatus || 'SUBMITTED',
      expected: Number(shift.openingCash || 0) + Number(shift.cashSales || 0) + Number(shift.cashIn || 0) - Number(shift.cashRefunds || 0) - Number(shift.cashOut || 0),
      declared: shift.actualCash == null ? null : Number(shift.actualCash),
      variance: shift.actualCash == null ? null : Number(shift.actualCash) - (Number(shift.openingCash || 0) + Number(shift.cashSales || 0) + Number(shift.cashIn || 0) - Number(shift.cashRefunds || 0) - Number(shift.cashOut || 0)),
      updatedAt: shift.updatedAt,
    })),
    ...pendingReviewFrontDeskShifts.map((shift) => ({
      id: shift.id,
      type: 'FRONT DESK' as const,
      label: shift.cashAccount.name,
      operator: `${shift.staff.firstName} ${shift.staff.lastName}`,
      status: shift.controlStatus || 'SUBMITTED',
      expected: Number(shift.systemExpectedCash),
      declared: shift.declaredCash == null ? null : Number(shift.declaredCash),
      variance: shift.variance == null ? null : Number(shift.variance),
      updatedAt: shift.updatedAt,
    })),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  const reviewExceptions = queueItems.filter((item) => item.status === 'RETURNED').length;
  const controlIssues = pendingDrops + pendingHandoverCount + depositExceptionCount + reviewExceptions;
  const controlPulse = controlIssues === 0 ? 'Clear' : controlIssues < 4 ? 'Monitor' : 'Action needed';
  const closeReadiness = pendingDrops === 0 && pendingHandoverCount === 0 && depositExceptionCount === 0 && reviewExceptions === 0 ? 'READY' : 'IN_PROGRESS';

  const businessDateLabel = businessDate.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const attentionItems = [
    {
      label: 'Unreviewed shifts',
      detail:
        queueItems.length === 0
          ? 'All submitted shifts reviewed'
          : `${queueItems.length} shift${queueItems.length === 1 ? '' : 's'} waiting for sign-off`,
      count: queueItems.length,
      href: '/reports/shift',
      severity: reviewExceptions > 0 ? 'rose' : queueItems.length > 0 ? 'amber' : 'emerald',
      icon: ClipboardCheck,
    },
    {
      label: 'Pending handovers',
      detail:
        pendingHandoverCount === 0
          ? 'No handovers awaiting receipt'
          : `${formatCurrency(pendingHandoverAmount, currency)} in transit`,
      count: pendingHandoverCount,
      href: '/handovers',
      severity: pendingHandoverCount > 0 ? 'amber' : 'emerald',
      icon: ArrowLeftRight,
    },
    {
      label: 'Deposit exceptions',
      detail:
        depositExceptionCount === 0
          ? `${formatCurrency(depositPipelineAmount, currency)} in deposit pipeline`
          : `${depositExceptionCount} deposit exception${depositExceptionCount === 1 ? '' : 's'}`,
      count: depositExceptionCount,
      href: '/deposits',
      severity: depositExceptionCount > 0 ? 'rose' : 'emerald',
      icon: Landmark,
    },
    {
      label: 'Pending approvals',
      detail:
        pendingApprovals === 0
          ? 'No approval requests pending'
          : `${pendingApprovals} authorization request${pendingApprovals === 1 ? '' : 's'}`,
      count: pendingApprovals,
      href: '/cashier/approval-center',
      severity: pendingApprovals > 0 ? 'indigo' : 'emerald',
      icon: ShieldCheck,
    },
  ] as const;

  const custodySteps = [
    {
      step: '01',
      label: 'Collected Today',
      value: formatCurrency(todayRevenue, currency),
      sub: 'Confirmed POS + Front Desk',
      href: '/cash-management/room-analysis',
      tone: 'text-emerald-700 bg-emerald-50 border-emerald-200/80',
    },
    {
      step: '02',
      label: 'Open Tills',
      value: `${pendingDrops}`,
      sub: `${activeOutletShifts.length} POS · ${activeFrontDeskShifts.length} Desk`,
      href: '/cash-management/shifts',
      tone: pendingDrops > 0 ? 'text-amber-700 bg-amber-50 border-amber-200/80' : 'text-slate-700 bg-slate-50 border-slate-200',
    },
    {
      step: '03',
      label: 'Awaiting Review',
      value: `${queueItems.length}`,
      sub: reviewExceptions > 0 ? `${reviewExceptions} returned` : 'Shift sign-off queue',
      href: '/reports/shift',
      tone: reviewExceptions > 0 ? 'text-rose-700 bg-rose-50 border-rose-200/80' : queueItems.length > 0 ? 'text-indigo-700 bg-indigo-50 border-indigo-200/80' : 'text-slate-700 bg-slate-50 border-slate-200',
    },
    {
      step: '04',
      label: 'Pending Handovers',
      value: formatCurrency(pendingHandoverAmount, currency),
      sub: `${pendingHandoverCount} awaiting receipt`,
      href: '/handovers',
      tone: pendingHandoverCount > 0 ? 'text-amber-700 bg-amber-50 border-amber-200/80' : 'text-slate-700 bg-slate-50 border-slate-200',
    },
    {
      step: '05',
      label: 'Deposit Pipeline',
      value: formatCurrency(depositPipelineAmount, currency),
      sub: `${pendingDeposits.length} active batch${pendingDeposits.length === 1 ? '' : 'es'}`,
      href: '/deposits',
      tone: depositExceptionCount > 0 ? 'text-rose-700 bg-rose-50 border-rose-200/80' : 'text-slate-700 bg-slate-50 border-slate-200',
    },
  ];

  const quickActions = [
    {
      label: 'Review submitted shifts',
      detail: `${queueItems.length} awaiting sign-off`,
      href: '/reports/shift',
      icon: ShieldCheck,
      tone: 'border-indigo-200/80 bg-indigo-50 text-indigo-700',
    },
    {
      label: 'Receive cash handovers',
      detail: `${pendingHandoverCount} pending custody`,
      href: '/handovers',
      icon: Banknote,
      tone: 'border-amber-200/80 bg-amber-50 text-amber-700',
    },
    {
      label: 'Reconcile bank deposits',
      detail: `${depositExceptionCount} exception${depositExceptionCount === 1 ? '' : 's'}`,
      href: '/deposits',
      icon: Landmark,
      tone: 'border-emerald-200/80 bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Record cash expenses',
      detail: `${formatCurrency(pettyCashPayouts, currency)} paid out today`,
      href: '/expenses',
      icon: Receipt,
      tone: 'border-slate-200 bg-slate-100 text-slate-700',
    },
    {
      label: 'Follow up receivables',
      detail: `${receivablesCount} open folio${receivablesCount === 1 ? '' : 's'}`,
      href: '/reports/receivables',
      icon: Users,
      tone: 'border-violet-200/80 bg-violet-50 text-violet-700',
    },
    {
      label: 'Approval center',
      detail: `${pendingApprovals} pending request${pendingApprovals === 1 ? '' : 's'}`,
      href: '/cashier/approval-center',
      icon: ClipboardCheck,
      tone: 'border-sky-200/80 bg-sky-50 text-sky-700',
    },
  ];

  const openShiftRows = [
    ...activeOutletShifts.map((shift) => ({
      id: shift.id,
      channel: 'POS' as const,
      location: shift.outlet?.name || 'POS Outlet',
      operator: shift.primaryOperator
        ? `${shift.primaryOperator.firstName} ${shift.primaryOperator.lastName}`.trim()
        : 'Assigned cashier',
      expected:
        Number(shift.openingCash || 0) +
        Number(shift.cashSales || 0) +
        Number(shift.cashIn || 0) -
        Number(shift.cashRefunds || 0) -
        Number(shift.cashOut || 0),
      status: shift.status,
      updatedAt: shift.updatedAt,
    })),
    ...activeFrontDeskShifts.map((shift) => ({
      id: shift.id,
      channel: 'FRONT DESK' as const,
      location: shift.cashAccount?.name || 'Front Desk Drawer',
      operator: shift.staff ? `${shift.staff.firstName} ${shift.staff.lastName}`.trim() : 'Front desk cashier',
      expected: Number(shift.systemExpectedCash || 0),
      status: shift.status,
      updatedAt: shift.updatedAt,
    })),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  const statusTone =
    controlIssues === 0 ? 'emerald' : controlIssues < 4 ? 'amber' : 'rose';

  const statusSeverityClasses: Record<string, string> = {
    emerald: 'border-emerald-200/80 bg-emerald-50 text-emerald-700',
    amber: 'border-amber-200/80 bg-amber-50 text-amber-700',
    rose: 'border-rose-200/80 bg-rose-50 text-rose-700',
    indigo: 'border-indigo-200/80 bg-indigo-50 text-indigo-700',
  };

  return (
    <div className="min-h-full bg-[#f6f7f9] text-slate-900">
      <CashHeroHeader
        eyebrow="Cash Management · General Cashier"
        title="Financial Control Center"
        description="Live visibility across confirmed collections, cashier shift custody, safe holdings, handovers, expenses, and bank deposits."
        pulseTone={statusTone}
        statusBadge={
          <CashStatusBadge
            status={closeReadiness === 'READY' ? 'VERIFIED' : controlIssues < 4 ? 'PENDING' : 'EXCEPTION'}
            label={closeReadiness === 'READY' ? 'Ready for Day Close' : `${controlPulse} · ${controlIssues} open`}
          />
        }
        metaStrip={
          <>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
              <Building2 className="h-3.5 w-3.5 text-slate-500" />
              {property.name}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
              <CalendarDays className="h-3.5 w-3.5 text-slate-500" />
              {businessDateLabel}
            </span>
          </>
        }
        actions={
          <>
            <Link
              href="/cash-management/shifts"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            >
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              Shifts
            </Link>
            <Link
              href="/handovers"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500" />
              Handovers
            </Link>
            <Link
              href="/deposits"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            >
              <Landmark className="h-3.5 w-3.5 text-slate-500" />
              Deposits
            </Link>
            <Link
              href="/expenses"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              <Receipt className="h-3.5 w-3.5" />
              Expenses
            </Link>
          </>
        }
      />

      <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {/* Cash Custody Flow Strip */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Cash Custody Pipeline
            </p>
            <p className="text-xs text-slate-500">
              Distinct custody states — never combined into a single balance
            </p>
          </div>
          <div className="grid divide-y divide-slate-100 sm:grid-cols-2 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
            {custodySteps.map((item, idx) => (
              <Link
                key={item.step}
                href={item.href}
                className="group relative flex flex-col justify-between p-4 transition hover:bg-slate-50/80"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${item.tone}`}>
                    {item.step}
                  </span>
                  {idx < custodySteps.length - 1 && (
                    <ChevronRight className="hidden h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 lg:block" />
                  )}
                </div>
                <div className="mt-3">
                  <p className="text-xs font-medium text-slate-500">{item.label}</p>
                  <p className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 tabular-nums">
                    {item.value}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">{item.sub}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* 8 Financial KPI Cards (distinct custody & operational states) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <CashMetricTile
            label="Collections Today"
            value={formatCurrency(todayRevenue, currency)}
            helper="Confirmed POS + Front Desk"
            tone="emerald"
            icon={<CircleDollarSign className="h-4 w-4" />}
            href="/cash-management/room-analysis"
          />
          <CashMetricTile
            label="General Cashier Safe"
            value={formatCurrency(cashInDrawer, currency)}
            helper="Active safe account balance"
            tone="indigo"
            icon={<Wallet className="h-4 w-4" />}
            href="/handovers"
          />
          <CashMetricTile
            label="Pending Handovers"
            value={formatCurrency(pendingHandoverAmount, currency)}
            helper={`${pendingHandoverCount} awaiting receipt confirmation`}
            tone={pendingHandoverCount > 0 ? 'amber' : 'slate'}
            icon={<ArrowLeftRight className="h-4 w-4" />}
            href="/handovers"
          />
          <CashMetricTile
            label="Deposit Pipeline"
            value={formatCurrency(depositPipelineAmount, currency)}
            helper={`${pendingDeposits.length} unverified batch${pendingDeposits.length === 1 ? '' : 'es'}`}
            tone={depositExceptionCount > 0 ? 'rose' : 'emerald'}
            icon={<Landmark className="h-4 w-4" />}
            href="/deposits"
          />
          <CashMetricTile
            label="Petty Cash Paid Out"
            value={formatCurrency(pettyCashPayouts, currency)}
            helper="POS paid-out movements today"
            tone="slate"
            icon={<Receipt className="h-4 w-4" />}
            href="/expenses"
          />
          <CashMetricTile
            label="Open Cashier Shifts"
            value={`${pendingDrops}`}
            helper={pendingDrops ? `${activeOutletShifts.length} POS · ${activeFrontDeskShifts.length} Front Desk` : 'All tills accounted for'}
            tone={pendingDrops > 0 ? 'amber' : 'emerald'}
            icon={<ArrowDownToLine className="h-4 w-4" />}
            href="/cash-management/shifts"
          />
          <CashMetricTile
            label="Shifts Awaiting Review"
            value={`${queueItems.length}`}
            helper={reviewExceptions > 0 ? `${reviewExceptions} returned for correction` : 'Submitted for GC sign-off'}
            tone={reviewExceptions > 0 ? 'rose' : queueItems.length > 0 ? 'violet' : 'emerald'}
            icon={<ClipboardCheck className="h-4 w-4" />}
            href="/reports/shift"
          />
          <CashMetricTile
            label="Open Receivables"
            value={formatCurrency(receivablesAmount, currency)}
            helper={`${receivablesCount} open folio${receivablesCount === 1 ? '' : 's'} with balance`}
            tone="violet"
            icon={<Users className="h-4 w-4" />}
            href="/reports/receivables"
          />
        </div>

        {/* Management Attention Panel */}
        <CashPanel
          eyebrow="Control Monitoring"
          title="Management Attention"
          subtitle="Live exception counts derived directly from shifts, handovers, bank deposits, and approvals."
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={statusTone}
          action={
            <CashStatusBadge
              status={controlIssues === 0 ? 'VERIFIED' : controlIssues < 4 ? 'PENDING' : 'EXCEPTION'}
              label={controlIssues === 0 ? 'All clear' : `${controlIssues} active`}
            />
          }
          bodyClassName="p-4 sm:p-5"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {attentionItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className="group flex items-center gap-3 rounded-xl border border-slate-200/90 bg-slate-50/50 p-3.5 transition hover:border-slate-300 hover:bg-white"
                >
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${statusSeverityClasses[item.severity]}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-slate-900">{item.label}</p>
                      <span className="text-xs font-semibold text-slate-700 tabular-nums">{item.count}</span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{item.detail}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </CashPanel>

        {/* 7-Day Trend & Payment Method Mix */}
        <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
          <CashPanel
            eyebrow="Collection Performance"
            title="Seven-Day Collection Trend"
            subtitle="Confirmed POS and front-desk collections by business date."
            icon={<BarChart3 className="h-4 w-4" />}
            tone="indigo"
            action={
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-right">
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Daily Average
                </p>
                <p className="text-xs font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(averageDailyRevenue, currency)}
                </p>
              </div>
            }
            bodyClassName="p-5 sm:p-6"
          >
            <div className="flex h-48 items-end gap-2 sm:gap-4">
              {revenueTrend.map((day) => {
                const isToday = day.key === businessDate.toISOString().slice(0, 10);
                const height = day.amount === 0 ? 5 : Math.max((day.amount / trendMax) * 100, 8);
                return (
                  <div
                    key={day.key}
                    className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2"
                  >
                    <div className="relative flex h-full w-full items-end justify-center">
                      <div
                        className="pointer-events-none absolute z-10 hidden whitespace-nowrap rounded-lg border border-slate-200 bg-slate-900 px-2.5 py-1 text-[10px] font-semibold text-white shadow-lg tabular-nums group-hover:block"
                        style={{ bottom: `calc(${height}% + 0.5rem)` }}
                      >
                        {formatCurrency(day.amount, currency)}
                      </div>
                      <div
                        className={`w-full max-w-12 rounded-t-md transition-all ${
                          isToday
                            ? 'bg-indigo-600'
                            : 'bg-slate-200 group-hover:bg-slate-400'
                        }`}
                        style={{ height: `${height}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wider ${
                        isToday ? 'text-indigo-700' : 'text-slate-500'
                      }`}
                    >
                      {day.date.toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 3)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs">
              <span className="text-slate-600">
                Peak day:{' '}
                <strong className="text-slate-900">
                  {peakRevenueDay.date.toLocaleDateString('en-GB', { weekday: 'long' })}
                </strong>{' '}
                ·{' '}
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(peakRevenueDay.amount, currency)}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-indigo-700">
                <span className="h-2 w-2 rounded-full bg-indigo-600" />
                Active Business Date
              </span>
            </div>
          </CashPanel>

          <CashPanel
            eyebrow="Payment Intelligence"
            title="Today's Collection Mix"
            subtitle="Confirmed tenders across Front Desk and POS."
            icon={<TrendingUp className="h-4 w-4" />}
            tone="emerald"
            bodyClassName="p-5 sm:p-6"
          >
            {paymentMixRows.length === 0 ? (
              <div className="flex h-44 items-center justify-center text-xs text-slate-500">
                No confirmed collections recorded yet.
              </div>
            ) : (
              <div className="space-y-4">
                {paymentMixRows.slice(0, 5).map(([method, amount], index) => {
                  const percentage = paymentMixTotal ? (amount / paymentMixTotal) * 100 : 0;
                  return (
                    <div key={method}>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-medium capitalize text-slate-700">
                          {method.replace(/_/g, ' ').toLowerCase()}
                        </span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(amount, currency)}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${
                            index === 0
                              ? 'bg-slate-900'
                              : index === 1
                              ? 'bg-indigo-600'
                              : index === 2
                              ? 'bg-emerald-500'
                              : 'bg-slate-400'
                          }`}
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                      <p className="mt-1 text-right text-[10px] text-slate-500 tabular-nums">
                        {percentage.toFixed(1)}% of collections
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-500">Total Confirmed</span>
                <span className="text-sm font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(paymentMixTotal, currency)}
                </span>
              </div>
            </div>
          </CashPanel>
        </div>

        {/* Open Shifts & Quick Workflows */}
        <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <CashPanel
            eyebrow="Active Custody"
            title="Open Cashier Shifts"
            subtitle="Live POS and Front Desk sessions currently holding cash floats."
            icon={<Clock className="h-4 w-4" />}
            tone="amber"
            action={
              <Link
                href="/cash-management/shifts"
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 transition hover:text-slate-900"
              >
                View all <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          >
            {openShiftRows.length === 0 ? (
              <CashEmptyState
                icon={<CheckCircle2 className="h-6 w-6 text-emerald-500" />}
                title="No open cashier shifts"
                description="All POS and Front Desk tills are closed and accounted for."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70">
                      <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Channel
                      </th>
                      <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Location
                      </th>
                      <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Cashier
                      </th>
                      <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Expected Cash
                      </th>
                      <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {openShiftRows.slice(0, 6).map((shift) => (
                      <tr key={`${shift.channel}-${shift.id}`} className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              shift.channel === 'POS'
                                ? 'border-sky-200 bg-sky-50 text-sky-800'
                                : 'border-violet-200 bg-violet-50 text-violet-800'
                            }`}
                          >
                            {shift.channel}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-medium text-slate-900">{shift.location}</td>
                        <td className="px-5 py-3.5 text-xs text-slate-600">{shift.operator}</td>
                        <td className="px-5 py-3.5 text-right text-xs font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(shift.expected, currency)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <CashStatusBadge status={shift.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CashPanel>

          <CashPanel
            eyebrow="Workspace Shortcuts"
            title="Cashier Workflows"
            subtitle="Jump directly to authorized operational and control queues."
            icon={<CircleAlert className="h-4 w-4" />}
            tone="slate"
            bodyClassName="p-4 sm:p-5"
          >
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-1">
              {quickActions.map((action) => {
                const ActionIcon = action.icon;
                return (
                  <Link
                    key={action.label}
                    href={action.href}
                    className="group flex items-center gap-3 rounded-xl border border-slate-200/90 bg-white p-3 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${action.tone}`}>
                      <ActionIcon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-900">
                        {action.label}
                      </span>
                      <span className="block truncate text-[11px] text-slate-500">
                        {action.detail}
                      </span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-700" />
                  </Link>
                );
              })}
            </div>
          </CashPanel>
        </div>

        {/* Pending Review Queue */}
        <CashPanel
          eyebrow="Shift Verification"
          title="Pending Review Queue"
          subtitle="Submitted POS and Front Desk shifts awaiting General Cashier verification."
          icon={<ShieldCheck className="h-4 w-4" />}
          tone="indigo"
          action={
            queueItems.length > 0 ? (
              <span className="inline-flex h-6 min-w-[26px] items-center justify-center rounded-full border border-indigo-200 bg-indigo-50 px-2 text-xs font-semibold text-indigo-700 tabular-nums">
                {queueItems.length}
              </span>
            ) : undefined
          }
        >
          {queueItems.length === 0 ? (
            <CashEmptyState
              icon={<CheckCircle2 className="h-6 w-6 text-emerald-500" />}
              title="All caught up"
              description="Every submitted till session has been reviewed and verified."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70">
                    <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Type
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Location
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Operator
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Status
                    </th>
                    <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Expected
                    </th>
                    <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Declared
                    </th>
                    <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Variance
                    </th>
                    <th className="px-5 py-3 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {queueItems.map((item) => {
                    const varianceNegative = item.variance !== null && item.variance < 0;
                    const variancePositive = item.variance !== null && item.variance > 0;
                    return (
                      <tr
                        key={`${item.type}-${item.id}`}
                        className="transition-colors hover:bg-slate-50/70"
                      >
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              item.type === 'POS'
                                ? 'border-sky-200 bg-sky-50 text-sky-800'
                                : 'border-violet-200 bg-violet-50 text-violet-800'
                            }`}
                          >
                            {item.type}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-medium text-slate-900">{item.label}</td>
                        <td className="px-5 py-3.5 text-xs text-slate-600">{item.operator}</td>
                        <td className="px-5 py-3.5">
                          <CashStatusBadge status={item.status} />
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs font-medium text-slate-800 tabular-nums">
                          {formatCurrency(item.expected, currency)}
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs font-medium text-slate-800 tabular-nums">
                          {item.declared == null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            formatCurrency(item.declared, currency)
                          )}
                        </td>
                        <td
                          className={`px-5 py-3.5 text-right text-xs font-semibold tabular-nums ${
                            varianceNegative
                              ? 'text-rose-600'
                              : variancePositive
                              ? 'text-amber-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {item.variance == null ? (
                            <span className="font-normal text-slate-400">—</span>
                          ) : (
                            formatCurrency(item.variance, currency)
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link
                            href={`/reports/shift?shiftId=${encodeURIComponent(item.id)}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
                          >
                            Review
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CashPanel>
      </div>
    </div>
  );
}
