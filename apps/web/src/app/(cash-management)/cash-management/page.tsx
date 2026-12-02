import React from 'react';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatCurrency } from '@/lib/utils';
import {
  Wallet,
  Receipt,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  AlertTriangle,
  RotateCcw,
  ArrowRight,
  ArrowUpRight,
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
} from 'lucide-react';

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

  const kpiCards = [
    {
      label: "Today's Collections",
      value: formatCurrency(todayRevenue, currency),
      helper: 'Confirmed POS + front desk',
      icon: CircleDollarSign,
      iconTone: 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300',
      topLine: 'from-emerald-400/50 via-emerald-400/10 to-transparent',
      valueColor: 'text-white',
    },
    {
      label: 'Controlled Safe',
      value: formatCurrency(cashInDrawer, currency),
      helper: 'Current physical vault balance',
      icon: Wallet,
      iconTone: 'border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]',
      topLine: 'from-indigo-400/50 via-indigo-400/10 to-transparent',
      valueColor: 'text-white',
    },
    {
      label: 'Open Tills',
      value: `${pendingDrops}`,
      helper: pendingDrops ? 'Awaiting shift close or drop' : 'All tills accounted for',
      icon: ArrowDownToLine,
      iconTone: 'border-amber-400/25 bg-amber-500/12 text-amber-300',
      topLine: 'from-amber-400/50 via-amber-400/10 to-transparent',
      valueColor: pendingDrops > 0 ? 'text-amber-300' : 'text-white',
    },
    {
      label: 'Review Queue',
      value: `${queueItems.length}`,
      helper: queueItems.length ? 'Shift submissions awaiting sign-off' : 'No reviews waiting',
      icon: ClipboardCheck,
      iconTone: 'border-violet-400/25 bg-violet-500/12 text-violet-300',
      topLine: 'from-violet-400/50 via-violet-400/10 to-transparent',
      valueColor: queueItems.length ? 'text-violet-300' : 'text-white',
    },
    {
      label: 'Control Exceptions',
      value: `${depositExceptionCount + reviewExceptions}`,
      helper: `${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'} pending`,
      icon: CircleAlert,
      iconTone: 'border-rose-400/25 bg-rose-500/12 text-rose-300',
      topLine: 'from-rose-400/50 via-rose-400/10 to-transparent',
      valueColor: controlIssues > 0 ? 'text-rose-300' : 'text-white',
    },
  ];

  const statusMeta: Record<string, { label: string; icon: React.ElementType; pill: string }> = {
    SUBMITTED: {
      label: 'Submitted',
      icon: Clock,
      pill: 'border border-sky-400/25 bg-sky-500/10 text-sky-200',
    },
    UNDER_REVIEW: {
      label: 'Under Review',
      icon: RotateCcw,
      pill: 'border border-violet-400/25 bg-violet-500/10 text-violet-200',
    },
    RETURNED: {
      label: 'Returned',
      icon: AlertTriangle,
      pill: 'border border-rose-400/30 bg-rose-500/15 text-rose-200',
    },
  };

  const quickActions = [
    {
      label: 'Review submitted shifts',
      detail: `${queueItems.length} awaiting attention`,
      href: '/reports/shift',
      icon: ShieldCheck,
      tone: 'border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]',
    },
    {
      label: 'Receive handovers',
      detail: `${pendingHandoverCount} pending custody`,
      href: '/handovers',
      icon: Banknote,
      tone: 'border-amber-400/25 bg-amber-500/12 text-amber-300',
    },
    {
      label: 'Reconcile deposits',
      detail: `${depositExceptionCount} exception${depositExceptionCount === 1 ? '' : 's'}`,
      href: '/deposits',
      icon: Landmark,
      tone: 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300',
    },
    {
      label: 'Follow up receivables',
      detail: `${receivablesCount} open folio${receivablesCount === 1 ? '' : 's'}`,
      href: '/reports/receivables',
      icon: Users,
      tone: 'border-violet-400/25 bg-violet-500/12 text-violet-300',
    },
  ];

  const controlSignals = [
    {
      label: 'Till control',
      detail:
        pendingDrops === 0
          ? 'All active tills accounted for'
          : `${pendingDrops} active till${pendingDrops === 1 ? '' : 's'} open`,
      value: pendingDrops,
      tone:
        pendingDrops === 0
          ? 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
          : 'border-amber-400/25 bg-amber-500/12 text-amber-300',
    },
    {
      label: 'Cash custody',
      detail:
        pendingHandoverCount === 0
          ? 'No handovers awaiting receipt'
          : `${formatCurrency(pendingHandoverAmount, currency)} awaiting receipt`,
      value: pendingHandoverCount,
      tone:
        pendingHandoverCount === 0
          ? 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
          : 'border-amber-400/25 bg-amber-500/12 text-amber-300',
    },
    {
      label: 'Audit exceptions',
      detail:
        depositExceptionCount + reviewExceptions === 0
          ? 'No returned reviews or deposit variances'
          : `${depositExceptionCount + reviewExceptions} item${
              depositExceptionCount + reviewExceptions === 1 ? '' : 's'
            } require follow-up`,
      value: depositExceptionCount + reviewExceptions,
      tone:
        depositExceptionCount + reviewExceptions === 0
          ? 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
          : 'border-rose-400/25 bg-rose-500/12 text-rose-300',
    },
  ];

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      {/* Treasury Hero */}
      <header className="relative overflow-hidden border-b border-white/[0.08] bg-[#09090B] px-4 py-6 sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_0%,rgba(229,193,123,0.12),transparent_38%),radial-gradient(circle_at_10%_0%,rgba(52,211,153,0.08),transparent_34%)]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#E5C17B]/45 to-transparent" />
        <div className="relative mx-auto flex max-w-[1520px] flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_0_4px_rgba(52,211,153,0.14)]" />
                General Cashier Control Center
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  controlIssues === 0
                    ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                    : controlIssues < 4
                    ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
                    : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
                }`}
              >
                {controlPulse} Controls
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-[32px] sm:leading-tight">
              Stay ahead of the cash position.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
              Unified treasury cockpit for shift collections, safe custody, bank deposits, and audit exception governance.
            </p>
          </div>

          <div className="flex flex-col items-start gap-2.5 lg:items-end">
            <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 backdrop-blur-sm">
              <CalendarDays className="h-4 w-4 shrink-0 text-[#E5C17B]" />
              <span className="text-xs font-semibold text-slate-200">{businessDateLabel}</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Building2 className="h-3.5 w-3.5 text-[#E5C17B]" />
              <span className="font-medium text-slate-200">{property.name}</span>
              <span className="text-slate-600">•</span>
              <span className="text-emerald-300">{closeReadiness === 'READY' ? 'Ready for Close' : 'Controls Active'}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        {/* KPI Strip */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_40px_rgba(0,0,0,0.45)] transition hover:-translate-y-0.5 hover:border-[#E5C17B]/30 hover:bg-[#15171F]"
              >
                <div className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${card.topLine}`} />
                <div className="flex items-start justify-between gap-3">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${card.iconTone}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <ArrowUpRight className="h-4 w-4 text-slate-600 transition group-hover:text-slate-300" />
                </div>
                <div className="mt-4 min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    {card.label}
                  </p>
                  <p className={`mt-1.5 text-2xl font-black leading-none tracking-tight tabular-nums ${card.valueColor}`}>
                    {card.value}
                  </p>
                  <p className="mt-2 truncate text-xs text-slate-500">{card.helper}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Revenue Intelligence & Safe Position */}
        <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216]/95 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-300">
                  <BarChart3 className="h-4 w-4" />
                  Collection Performance
                </div>
                <h2 className="mt-1 text-lg font-semibold text-white">Seven-Day Collection Trend</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Confirmed POS and front-desk collections by business date.
                </p>
              </div>
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] px-3.5 py-2 text-right">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  Daily Average
                </p>
                <p className="mt-0.5 text-sm font-black text-white tabular-nums">
                  {formatCurrency(averageDailyRevenue, currency)}
                </p>
              </div>
            </div>

            <div className="mt-8 flex h-48 items-end gap-2 sm:gap-4">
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
                        className="pointer-events-none absolute z-10 hidden whitespace-nowrap rounded-lg border border-white/10 bg-[#0D0E12] px-2.5 py-1 text-[10px] font-semibold text-[#F8F6F0] shadow-xl tabular-nums group-hover:block"
                        style={{ bottom: `calc(${height}% + 0.5rem)` }}
                      >
                        {formatCurrency(day.amount, currency)}
                      </div>
                      <div
                        className={`w-full max-w-12 rounded-t-lg transition-all ${
                          isToday
                            ? 'bg-gradient-to-t from-indigo-600 to-cyan-300 shadow-[0_0_24px_rgba(99,102,241,0.35)]'
                            : 'bg-[#E5C17B]/28 group-hover:bg-[#E5C17B]/60'
                        }`}
                        style={{ height: `${height}%` }}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wider ${
                        isToday ? 'text-cyan-300' : 'text-slate-500'
                      }`}
                    >
                      {day.date.toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 3)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-4 text-xs">
              <span className="text-slate-400">
                Peak day:{' '}
                <strong className="text-white">
                  {peakRevenueDay.date.toLocaleDateString('en-GB', { weekday: 'long' })}
                </strong>{' '}
                ·{' '}
                <span className="tabular-nums text-emerald-300">
                  {formatCurrency(peakRevenueDay.amount, currency)}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-cyan-300">
                <span className="h-2 w-2 rounded-full bg-cyan-300" /> Active Business Date
              </span>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216]/95 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E5C17B]">
                  <Wallet className="h-4 w-4" />
                  Cash Position
                </div>
                <h2 className="mt-1 text-lg font-semibold text-white">Custody at a Glance</h2>
              </div>
              <Link
                href="/handovers"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5C17B] transition hover:text-[#F6DFB0]"
              >
                Open custody <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-5 rounded-2xl border border-[#E5C17B]/25 bg-gradient-to-br from-[#E5C17B]/[0.1] via-[#15171F] to-[#0D0E12] p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#E5C17B]">
                Controlled Safe Balance
              </p>
              <p className="mt-2 text-2xl font-black tracking-tight text-white tabular-nums">
                {formatCurrency(cashInDrawer, currency)}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-white/[0.08] pt-3 text-xs">
                <span className="text-slate-400">Petty cash paid out</span>
                <span className="font-semibold text-rose-300 tabular-nums">
                  {formatCurrency(pettyCashPayouts, currency)}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-amber-400/20 bg-amber-500/[0.08] px-4 py-3">
                <span className="text-xs font-medium text-amber-200">Awaiting handover receipt</span>
                <span className="text-right text-xs font-bold text-white tabular-nums">
                  {pendingHandoverCount} · {formatCurrency(pendingHandoverAmount, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] px-4 py-3">
                <span className="text-xs font-medium text-emerald-200">Deposit pipeline</span>
                <span className="text-xs font-bold text-white tabular-nums">
                  {formatCurrency(depositPipelineAmount, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-violet-400/20 bg-violet-500/[0.08] px-4 py-3">
                <span className="text-xs font-medium text-violet-200">Open receivables</span>
                <span className="text-xs font-bold text-white tabular-nums">
                  {formatCurrency(receivablesAmount, currency)}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Control Pulse */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#111216]/95 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)] sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
                  Today&apos;s Control Pulse
                </p>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    controlIssues === 0
                      ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                      : controlIssues < 4
                      ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
                      : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
                  }`}
                >
                  {controlPulse}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Real-time telemetry across open till shifts, custody backlogs, and exceptions.
              </p>
            </div>
            <Link
              href="/reports/shift"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5C17B] hover:text-[#F6DFB0]"
            >
              View controls <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            {controlSignals.map((signal) => (
              <div
                key={signal.label}
                className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5"
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-sm font-black tabular-nums ${signal.tone}`}
                >
                  {signal.value}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">{signal.label}</p>
                  <p className="truncate text-xs text-slate-400">{signal.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Close Readiness Strip */}
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216] text-[#F8F6F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)]">
          <div className="flex flex-col gap-3 border-b border-white/[0.07] bg-white/[0.02] px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-300">
                <ShieldCheck className="h-4 w-4" />
                Cashier Close Readiness
              </div>
              <h2 className="mt-1 text-lg font-semibold text-white">
                Three Controls Before Day Close
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Live custody and reconciliation checks across tills, handovers, and bank batches.
              </p>
            </div>
            <span
              className={`inline-flex w-fit items-center rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${
                closeReadiness === 'READY'
                  ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-400/25 bg-amber-500/10 text-amber-200'
              }`}
            >
              {closeReadiness === 'READY' ? 'Ready for Close' : 'Controls in Progress'}
            </span>
          </div>
          <div className="grid gap-px bg-white/[0.07] sm:grid-cols-3">
            <Link href="/reports/shift" className="bg-[#111216] p-5 transition hover:bg-[#171922]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Till Reconciliation
                </span>
                <ClipboardCheck className="h-4 w-4 text-[#E5C17B]" />
              </div>
              <p className="mt-3 text-2xl font-black text-white tabular-nums">{queueItems.length}</p>
              <p className="mt-1 text-xs text-slate-400">
                shift{queueItems.length === 1 ? '' : 's'} awaiting cashier review
              </p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#E5C17B]">
                Open review queue <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
            <Link href="/handovers" className="bg-[#111216] p-5 transition hover:bg-[#171922]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Cash Custody
                </span>
                <Banknote className="h-4 w-4 text-amber-300" />
              </div>
              <p className="mt-3 text-2xl font-black text-white tabular-nums">
                {formatCurrency(pendingHandoverAmount, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {pendingHandoverCount} handover{pendingHandoverCount === 1 ? '' : 's'} awaiting receipt
              </p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
                Receive custody <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
            <Link href="/deposits" className="bg-[#111216] p-5 transition hover:bg-[#171922]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Bank Pipeline
                </span>
                <Landmark className="h-4 w-4 text-emerald-300" />
              </div>
              <p className="mt-3 text-2xl font-black text-white tabular-nums">
                {formatCurrency(depositPipelineAmount, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {depositExceptionCount} deposit exception{depositExceptionCount === 1 ? '' : 's'}
              </p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                Review deposits <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          </div>
        </section>

        {/* Control Snapshot & Collection Mix */}
        <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
          <section className="rounded-2xl border border-white/[0.08] bg-[#111216]/95 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E5C17B]">
                  Control Snapshot
                </p>
                <h2 className="mt-1 text-lg font-semibold text-white">Actionable Workflows</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Priority custody queues, bank batches, and guest receivables.
                </p>
              </div>
              <Link
                href="/reports/shift"
                className="hidden items-center gap-1 text-xs font-semibold text-[#E5C17B] hover:text-[#F6DFB0] sm:flex"
              >
                Open controls <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-4">
                <div className="flex items-center justify-between">
                  <Banknote className="h-4 w-4 text-amber-300" />
                  <span className="text-[10px] font-bold tracking-wider text-amber-300">CUSTODY</span>
                </div>
                <p className="mt-3 text-2xl font-black text-white tabular-nums">{pendingHandoverCount}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  handover{pendingHandoverCount === 1 ? '' : 's'} pending
                </p>
                <p className="mt-2.5 text-xs font-semibold text-amber-200 tabular-nums">
                  {formatCurrency(pendingHandoverAmount, currency)}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] p-4">
                <div className="flex items-center justify-between">
                  <Landmark className="h-4 w-4 text-emerald-300" />
                  <span className="text-[10px] font-bold tracking-wider text-emerald-300">DEPOSITS</span>
                </div>
                <p className="mt-3 text-2xl font-black text-white tabular-nums">{depositExceptionCount}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  deposit exception{depositExceptionCount === 1 ? '' : 's'}
                </p>
                <p className="mt-2.5 text-xs font-semibold text-emerald-200 tabular-nums">
                  {formatCurrency(depositPipelineAmount, currency)} in pipeline
                </p>
              </div>

              <div className="rounded-xl border border-violet-400/20 bg-violet-500/[0.08] p-4">
                <div className="flex items-center justify-between">
                  <Users className="h-4 w-4 text-violet-300" />
                  <span className="text-[10px] font-bold tracking-wider text-violet-300">RECEIVABLES</span>
                </div>
                <p className="mt-3 text-2xl font-black text-white tabular-nums">{receivablesCount}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  open guest folio{receivablesCount === 1 ? '' : 's'}
                </p>
                <p className="mt-2.5 text-xs font-semibold text-violet-200 tabular-nums">
                  {formatCurrency(receivablesAmount, currency)} outstanding
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
              {quickActions.map((action) => {
                const ActionIcon = action.icon;
                return (
                  <Link
                    key={action.label}
                    href={action.href}
                    className="group flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5 transition hover:border-[#E5C17B]/35 hover:bg-white/[0.05]"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${action.tone}`}
                    >
                      <ActionIcon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-white">{action.label}</span>
                      <span className="block text-[11px] text-slate-400">{action.detail}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:text-[#E5C17B]" />
                  </Link>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-[#111216]/95 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-300">
                  Payment Intelligence
                </p>
                <h2 className="mt-1 text-lg font-semibold text-white">Today&apos;s Collection Mix</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Confirmed front-desk and POS settlements by tender.
                </p>
              </div>
              <TrendingUp className="h-5 w-5 text-emerald-300" />
            </div>

            {paymentMixRows.length === 0 ? (
              <div className="flex h-48 items-center justify-center text-xs text-slate-500">
                No confirmed collections recorded yet.
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                {paymentMixRows.slice(0, 5).map(([method, amount], index) => {
                  const percentage = paymentMixTotal ? (amount / paymentMixTotal) * 100 : 0;
                  return (
                    <div key={method}>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-semibold capitalize text-slate-200">
                          {method.replace(/_/g, ' ').toLowerCase()}
                        </span>
                        <span className="font-bold text-white tabular-nums">
                          {formatCurrency(amount, currency)}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]">
                        <div
                          className={`h-full rounded-full ${
                            index === 0
                              ? 'bg-[#E5C17B]'
                              : index === 1
                              ? 'bg-emerald-400'
                              : index === 2
                              ? 'bg-amber-400'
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

            <div className="mt-6 border-t border-white/[0.07] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-400">Total Confirmed Collections</span>
                <span className="text-sm font-black text-white tabular-nums">
                  {formatCurrency(paymentMixTotal, currency)}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Pending Review Queue */}
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)]">
          <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.02] px-6 py-5">
            <div>
              <h2 className="text-base font-semibold text-white">Pending Review Queue</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Submitted POS & Front Desk shifts awaiting General Cashier verification.
              </p>
            </div>
            {queueItems.length > 0 && (
              <span className="inline-flex h-6 min-w-[26px] items-center justify-center rounded-full border border-[#E5C17B]/35 bg-[#E5C17B]/15 px-2 text-xs font-bold text-[#F3DDA8] tabular-nums">
                {queueItems.length}
              </span>
            )}
          </div>

          {queueItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/12">
                <CheckCircle2 className="h-7 w-7 text-emerald-300" />
              </div>
              <p className="text-sm font-semibold text-white">All caught up!</p>
              <p className="mt-1 text-xs text-slate-400">
                Every submitted till session has been reviewed and verified.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/[0.07] bg-white/[0.02]">
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Type
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Location
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Operator
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Status
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Expected
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Declared
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Variance
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {queueItems.map((item) => {
                    const meta = statusMeta[item.status] || statusMeta['SUBMITTED'];
                    const StatusIcon = meta.icon;
                    const varianceNegative = item.variance !== null && item.variance < 0;
                    const variancePositive = item.variance !== null && item.variance > 0;
                    return (
                      <tr
                        key={`${item.type}-${item.id}`}
                        className="transition-colors hover:bg-white/[0.03]"
                      >
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                              item.type === 'POS'
                                ? 'border-sky-400/25 bg-sky-500/10 text-sky-200'
                                : 'border-violet-400/25 bg-violet-500/10 text-violet-200'
                            }`}
                          >
                            {item.type}
                          </span>
                        </td>
                        <td className="px-6 py-4 font-semibold text-white">{item.label}</td>
                        <td className="px-6 py-4 text-xs text-slate-300">{item.operator}</td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.pill}`}
                          >
                            <StatusIcon className="h-3 w-3" />
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right font-medium text-slate-200 tabular-nums">
                          {formatCurrency(item.expected, currency)}
                        </td>
                        <td className="px-6 py-4 text-right font-medium text-slate-200 tabular-nums">
                          {item.declared == null ? (
                            <span className="text-slate-500">—</span>
                          ) : (
                            formatCurrency(item.declared, currency)
                          )}
                        </td>
                        <td
                          className={`px-6 py-4 text-right font-semibold tabular-nums ${
                            varianceNegative
                              ? 'text-rose-300'
                              : variancePositive
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {item.variance == null ? (
                            <span className="font-normal text-slate-500">—</span>
                          ) : (
                            formatCurrency(item.variance, currency)
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <Link
                            href={`/reports/shift?shiftId=${encodeURIComponent(item.id)}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5C17B]/35 bg-[#E5C17B]/12 px-3 py-1.5 text-xs font-semibold text-[#F6DFB0] transition hover:bg-[#E5C17B]/20 hover:text-[#F8F6F0]"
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
        </div>
      </div>
    </div>
  );
}
