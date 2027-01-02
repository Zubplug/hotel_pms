'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Award,
  BarChart3,
  Clock,
  CreditCard,
  Download,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaTableHeadClass,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import {
  type DailyRevenuePoint,
  SpaDepartmentBars,
  SpaPaymentMixChart,
  SpaRevenueTrendChart,
} from '@/components/spa/admin/SpaRevenueCharts';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type SpaReportPayload = {
  location: { id: string; name: string };
  windowDays: number;
  dailyRevenueSeries?: DailyRevenuePoint[];
  revenue: {
    serviceRevenue: number;
    retailRevenue: number;
    totalRevenue: number;
    todayServiceRevenue: number;
    todayRetailRevenue: number;
    prepaidSold: number;
    prepaidRedeemed: number;
  };
  profitability: {
    serviceRevenue: number;
    directCost: number;
    netMargin: number;
    marginPercent: number;
    consumableCostTotal: number;
    totalCommissionAccrued: number;
    outstandingCommissionLiability: number;
  };
  operations: {
    totalAppointments: number;
    completedAppointments: number;
    convertedToPos: number;
    cancelledOrNoShow: number;
    completionRatePct: number;
    posConversionPct: number;
  };
  inventory: {
    skuCount: number;
    lowStockCount: number;
    stockValuation: number;
    wastageValue: number;
  };
  therapistLeaderboard: Array<{
    therapistId: string;
    displayName: string;
    sessionsCompleted: number;
    serviceValue: number;
    commissionEarned: number;
  }>;
  revenueByDepartment: Array<{ department: string; revenue: number }>;
  revenueByServiceType: Array<{ serviceType: string; revenue: number }>;
  revenueByVariant: Array<{ variantName: string; revenue: number }>;
  salesByCategory?: Array<{ category: string; revenue: number }>;
  salesByService?: Array<{ name: string; quantity: number; revenue: number }>;
  salesByProduct?: Array<{ name: string; quantity: number; revenue: number }>;
  salesByCashier?: Array<{ cashier: string; orders: number; revenue: number }>;
  paymentMethodBreakdown?: Array<{ method: string; amount: number }>;
  financialControls?: { discountTotal: number; refundTotal: number; outstandingTotal: number };
  shiftVariances?: Array<{
    id: string;
    status: string;
    businessDate: string;
    openedAt: string;
    closedAt: string | null;
    openingCash: number;
    expectedCash: number;
    actualCash: number | null;
    variance: number | null;
    cashSales: number;
    cashRefunds: number;
  }>;
  processingTime: { completedSessions: number; avgActualMinutes: number; avgScheduledMinutes: number };
  resourceUtilization: Array<{ resourceName: string; sessions: number; minutes: number }>;
};

export default function SpaReportsPage() {
  const { provider } = useLodgeCoreProvider();
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<SpaReportPayload | null>(null);

  useSpaPageLoading(loading && !report);

  const loadReport = useCallback(async (silent = false) => {
    const cacheKey = `spa_reports_${days}`;
    const cached = getSpaViewCache<SpaReportPayload>(cacheKey);
    if (cached && !silent) {
      setReport(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    const res = await provider.spa.getReports({ days });
    if (res.error) {
      if (!silent && !cached) setError(res.error);
      setLoading(false);
      return;
    }
    const nextReport: SpaReportPayload | null = res.data || null;
    setReport(nextReport);
    if (nextReport) {
      setSpaViewCache<SpaReportPayload>(cacheKey, nextReport);
    }
    setLoading(false);
  }, [days, provider]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExportCsv = () => {
    if (!report) return;
    const rows = [
      ['Section', 'Metric', 'Value'],
      ['Location', 'Spa Location', report.location.name],
      ['Window', 'Days', String(report.windowDays)],
      ['Revenue', 'Spa Service Revenue (GL 4150)', String(report.revenue.serviceRevenue)],
      ['Revenue', 'Spa Retail Revenue (GL 4160)', String(report.revenue.retailRevenue)],
      ['Revenue', 'Total Spa POS Revenue', String(report.revenue.totalRevenue)],
      ['Liability (2350)', 'Prepaid Packages/Memberships Sold', String(report.revenue.prepaidSold)],
      ['Liability (2350)', 'Prepaid Credits Redeemed', String(report.revenue.prepaidRedeemed)],
      ['Profitability', 'Consumables Cost (GL 5060)', String(report.profitability.consumableCostTotal)],
      ['Profitability', 'Commission Expense (GL 6150)', String(report.profitability.totalCommissionAccrued)],
      ['Profitability', 'Treatment Contribution Margin', String(report.profitability.netMargin)],
      ['Profitability', 'Contribution Margin %', `${report.profitability.marginPercent}%`],
      ['Liability (2155)', 'Outstanding Commission Liability', String(report.profitability.outstandingCommissionLiability)],
      ['Operations', 'Total Appointments', String(report.operations.totalAppointments)],
      ['Operations', 'Completed Appointments', String(report.operations.completedAppointments)],
      ['Operations', 'POS Conversion %', `${report.operations.posConversionPct}%`],
      ['Inventory', 'Stock Valuation', String(report.inventory.stockValuation)],
      ['Inventory', 'Wastage Value', String(report.inventory.wastageValue)],
      [],
      ['Therapist', 'Sessions Completed', 'Service Value', 'Commission Earned'],
      ...report.therapistLeaderboard.map((t) => [
        t.displayName,
        String(t.sessionsCompleted),
        String(t.serviceValue),
        String(t.commissionEarned),
      ]),
    ];

    const csv = rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `spa-financial-report-${report.windowDays}d.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const serviceSharePct =
    report && report.revenue.totalRevenue > 0
      ? Math.round((report.revenue.serviceRevenue / report.revenue.totalRevenue) * 100)
      : 0;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow={`${report?.location.name || 'Spa'} • GL 4150 / 4160 Analytics`}
        title="Financial Control & Analytics"
        description="Treatment vs retail P&L, consumable BOM cost, commission liabilities, prepaid recognition, payment mix, and therapist productivity."
        actions={
          <>
            <SpaSelect
              value={String(days)}
              onValueChange={(v) => setDays(Number(v))}
              searchable={false}
              aria-label="Report time window"
              className="w-40"
              options={[
                { value: '7', label: 'Last 7 Days' },
                { value: '30', label: 'Last 30 Days' },
                { value: '90', label: 'Last 90 Days' },
                { value: '365', label: 'Last 365 Days' },
              ]}
            />
            <button onClick={handleExportCsv} disabled={!report} className={spaPrimaryBtnClass}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </>
        }
      />

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 sm:text-sm">
          <span>{error}</span>
          <button onClick={() => void loadReport()} className="font-semibold underline hover:text-amber-100">
            Retry
          </button>
        </div>
      )}

      {loading && !report ? (
        <SpaContentSkeleton variant="dashboard" />
      ) : report ? (
        <>
          {/* Revenue & Margin KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            <SpaKpiCard
              label="Service Revenue (GL 4150)"
              value={formatNaira(report.revenue.serviceRevenue)}
              sublabel={`Today: ${formatNaira(report.revenue.todayServiceRevenue)}`}
              icon={Sparkles}
              tone="teal"
            />
            <SpaKpiCard
              label="Retail Product Sales (GL 4160)"
              value={formatNaira(report.revenue.retailRevenue)}
              sublabel={`Today: ${formatNaira(report.revenue.todayRetailRevenue)}`}
              icon={ShoppingBag}
              tone="sky"
            />
            <SpaKpiCard
              label="Treatment Contribution Margin"
              value={formatNaira(report.profitability.netMargin)}
              sublabel={`${report.profitability.marginPercent}% after BOM & commissions`}
              icon={TrendingUp}
              tone="gold"
            />
            <SpaKpiCard
              label="Unpaid Commission (2155)"
              value={formatNaira(report.profitability.outstandingCommissionLiability)}
              sublabel={`Accrued (${report.windowDays}d): ${formatNaira(report.profitability.totalCommissionAccrued)}`}
              icon={Wallet}
              tone="amber"
              href="/spa/commissions"
            />
          </div>

          {/* Interactive Revenue Trend + Payment Mix Charts */}
          <div className="grid gap-4 lg:grid-cols-3">
            <SpaSectionCard
              title="Revenue Trend"
              subtitle={`Daily service vs retail revenue (${report.windowDays}d window)`}
              icon={BarChart3}
              className="lg:col-span-2"
            >
              {report.dailyRevenueSeries && report.dailyRevenueSeries.length > 0 ? (
                <SpaRevenueTrendChart data={report.dailyRevenueSeries} windowDays={report.windowDays} />
              ) : (
                <SpaEmptyState
                  icon={BarChart3}
                  title="No daily revenue series"
                  description="Revenue buckets appear once POS orders are settled in this period."
                  compact
                />
              )}
            </SpaSectionCard>

            <SpaSectionCard
              title="Payment Method Mix"
              subtitle="Collections by tender type"
              icon={CreditCard}
            >
              <SpaPaymentMixChart data={report.paymentMethodBreakdown ?? []} />
            </SpaSectionCard>
          </div>

          {/* Revenue Split + Profitability & Liability + Operations Funnel + Stock Valuation */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SpaSectionCard
              title="Service vs Retail & Deferred Liability"
              subtitle="GL revenue split and prepaid recognition"
              icon={Sparkles}
            >
              <div className="space-y-4">
                <div>
                  <div className="mb-1.5 flex justify-between text-xs font-medium text-slate-300">
                    <span>Treatments ({serviceSharePct}%)</span>
                    <span>Retail ({report.revenue.totalRevenue > 0 ? 100 - serviceSharePct : 0}%)</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-sky-500/20">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#2dd4bf] to-[#d894a3] transition-all"
                      style={{ width: `${serviceSharePct}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    Combined POS Revenue:{' '}
                    <strong className="font-semibold text-white tabular-nums">
                      {formatNaira(report.revenue.totalRevenue)}
                    </strong>
                  </p>
                </div>
                <div className="space-y-2.5 border-t border-white/[0.06] pt-3 text-xs sm:text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Prepaid Sold (GL 2350 Cr)</span>
                    <span className="font-semibold text-white tabular-nums">
                      {formatNaira(report.revenue.prepaidSold)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Credits Redeemed (2350 → 4150)</span>
                    <span className="font-semibold text-teal-300 tabular-nums">
                      {formatNaira(report.revenue.prepaidRedeemed)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Consumable BOM Cost (GL 5060)</span>
                    <span className="font-semibold text-[#e5aeb9] tabular-nums">
                      -{formatNaira(report.profitability.consumableCostTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Commission Expense (GL 6150)</span>
                    <span className="font-semibold text-[#e5aeb9] tabular-nums">
                      -{formatNaira(report.profitability.totalCommissionAccrued)}
                    </span>
                  </div>
                </div>
              </div>
            </SpaSectionCard>

            <SpaSectionCard
              title="Appointment & Checkout Funnel"
              subtitle="Booking completion to POS conversion"
              icon={Activity}
            >
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                  <div className="text-[11px] text-slate-400">Bookings</div>
                  <div className="mt-1 text-xl font-semibold text-white tabular-nums">
                    {report.operations.totalAppointments}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                  <div className="text-[11px] text-slate-400">Completed ({report.operations.completionRatePct}%)</div>
                  <div className="mt-1 text-xl font-semibold text-teal-300 tabular-nums">
                    {report.operations.completedAppointments}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                  <div className="text-[11px] text-slate-400">Checked Out at POS</div>
                  <div className="mt-1 text-xl font-semibold text-sky-300 tabular-nums">
                    {report.operations.convertedToPos}
                  </div>
                  <div className="text-[10px] text-slate-500">{report.operations.posConversionPct}% of completed</div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                  <div className="text-[11px] text-slate-400">Cancelled / No-Show</div>
                  <div className="mt-1 text-xl font-semibold text-[#e5aeb9] tabular-nums">
                    {report.operations.cancelledOrNoShow}
                  </div>
                </div>
              </div>
            </SpaSectionCard>

            <SpaSectionCard
              title="Stock Valuation & Wastage"
              subtitle="Inventory balance and recorded loss"
              icon={Package}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5">
                  <div>
                    <div className="text-[11px] text-slate-400">Current Stock Valuation</div>
                    <div className="mt-0.5 text-xl font-semibold text-white tabular-nums">
                      {formatNaira(report.inventory.stockValuation)}
                    </div>
                  </div>
                  <span className="rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 tabular-nums">
                    {report.inventory.skuCount} SKUs
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5">
                  <div>
                    <div className="text-[11px] text-slate-400">Recorded Wastage ({report.windowDays}d)</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#e5aeb9] tabular-nums">
                      {formatNaira(report.inventory.wastageValue)}
                    </div>
                  </div>
                  <span
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                      report.inventory.lowStockCount > 0
                        ? 'border-amber-400/30 bg-amber-500/15 text-amber-200'
                        : 'border-teal-400/30 bg-teal-500/15 text-teal-200'
                    }`}
                  >
                    {report.inventory.lowStockCount} Low Stock
                  </span>
                </div>
              </div>
            </SpaSectionCard>
          </div>

          {/* Therapist Performance Leaderboard */}
          <SpaSectionCard
            title="Therapist Performance Leaderboard"
            subtitle="Completed treatment revenue and accrued commission contribution"
            icon={Award}
            action={
              <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-slate-300 tabular-nums">
                {report.therapistLeaderboard.length} active performer(s)
              </span>
            }
          >
            {report.therapistLeaderboard.length === 0 ? (
              <SpaEmptyState
                icon={Award}
                title="No completed sessions yet"
                description={`No completed therapist sessions recorded in this ${report.windowDays}-day window.`}
                compact
              />
            ) : (
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <table className="w-full min-w-[640px] text-xs sm:text-sm">
                  <thead className={spaTableHeadClass}>
                    <tr>
                      <th className="px-4 py-3 text-left">Rank</th>
                      <th className="px-4 py-3 text-left">Therapist</th>
                      <th className="px-4 py-3 text-right">Sessions</th>
                      <th className="px-4 py-3 text-right">Service Revenue</th>
                      <th className="px-4 py-3 text-right">Commission</th>
                      <th className="px-4 py-3 text-right">Net Contribution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {report.therapistLeaderboard.map((t, idx) => (
                      <tr key={t.therapistId} className="transition hover:bg-white/[0.025]">
                        <td className="px-4 py-3 font-semibold text-slate-400 tabular-nums">#{idx + 1}</td>
                        <td className="px-4 py-3 font-semibold text-white">{t.displayName}</td>
                        <td className="px-4 py-3 text-right text-slate-300 tabular-nums">{t.sessionsCompleted}</td>
                        <td className="px-4 py-3 text-right font-medium text-white tabular-nums">
                          {formatNaira(t.serviceValue)}
                        </td>
                        <td className="px-4 py-3 text-right text-amber-300 tabular-nums">
                          {formatNaira(t.commissionEarned)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-teal-300 tabular-nums">
                          {formatNaira(Math.max(0, t.serviceValue - t.commissionEarned))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SpaSectionCard>

          {/* Catalogue breakdowns */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SpaSectionCard title="Revenue by Department" subtitle="Category performance breakdown">
              <SpaDepartmentBars rows={report.revenueByDepartment ?? []} />
            </SpaSectionCard>

            <SpaSectionCard title="Revenue by Service Type" subtitle="Service classification split">
              <div className="space-y-2.5">
                {(report.revenueByServiceType ?? []).map((r) => (
                  <div
                    key={r.serviceType}
                    className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2 text-xs sm:text-sm"
                  >
                    <span className="truncate text-slate-300">{r.serviceType}</span>
                    <span className="shrink-0 font-semibold text-white tabular-nums">{formatNaira(r.revenue)}</span>
                  </div>
                ))}
                {(report.revenueByServiceType ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No service type revenue in this window.</p>
                )}
              </div>
            </SpaSectionCard>

            <SpaSectionCard title="Revenue by Variant" subtitle="Option & duration mix">
              <div className="space-y-2.5">
                {(report.revenueByVariant ?? []).map((r) => (
                  <div
                    key={r.variantName}
                    className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2 text-xs sm:text-sm"
                  >
                    <span className="truncate text-slate-300">{r.variantName}</span>
                    <span className="shrink-0 font-semibold text-white tabular-nums">{formatNaira(r.revenue)}</span>
                  </div>
                ))}
                {(report.revenueByVariant ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No variant revenue in this window.</p>
                )}
              </div>
            </SpaSectionCard>
          </div>

          {/* Processing Time & Resource Utilization */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SpaSectionCard title="Processing Time" subtitle="Actual vs scheduled session duration" icon={Clock}>
              <div className="grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-3 sm:gap-3">
                <div className="min-w-0 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-center">
                  <div className="text-[11px] text-slate-400">Completed</div>
                  <div className="mt-1 text-lg font-semibold text-white tabular-nums">
                    {report.processingTime.completedSessions}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-center">
                  <div className="text-[11px] text-slate-400">Avg Actual</div>
                  <div className="mt-1 text-lg font-semibold text-teal-300 tabular-nums">
                    {report.processingTime.avgActualMinutes}m
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-center">
                  <div className="text-[11px] text-slate-400">Avg Sched.</div>
                  <div className="mt-1 text-lg font-semibold text-slate-200 tabular-nums">
                    {report.processingTime.avgScheduledMinutes}m
                  </div>
                </div>
              </div>
            </SpaSectionCard>

            <SpaSectionCard title="Resource Utilization" subtitle="Room and suite booking hours">
              <div className="space-y-2">
                {(report.resourceUtilization ?? []).map((r) => (
                  <div
                    key={r.resourceName}
                    className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2 text-xs sm:text-sm"
                  >
                    <span className="truncate text-slate-300">{r.resourceName}</span>
                    <span className="shrink-0 font-semibold text-white tabular-nums">
                      {r.sessions} sessions · {r.minutes} min
                    </span>
                  </div>
                ))}
                {(report.resourceUtilization ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No resource utilization in this window.</p>
                )}
              </div>
            </SpaSectionCard>
          </div>

          {/* POS Financial Controls & Collections */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <SpaSectionCard title="Discounts, Refunds & Balances" subtitle="Revenue adjustments and receivables">
              <div className="space-y-2.5 text-xs sm:text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-400">Discounts Granted</span>
                  <span className="font-semibold text-amber-300 tabular-nums">
                    {formatNaira(report.financialControls?.discountTotal ?? 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Refunds &amp; Voids</span>
                  <span className="font-semibold text-[#e5aeb9] tabular-nums">
                    {formatNaira(report.financialControls?.refundTotal ?? 0)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-white/[0.06] pt-2">
                  <span className="text-slate-400">Outstanding Balances</span>
                  <span className="font-semibold text-[#e5c177] tabular-nums">
                    {formatNaira(report.financialControls?.outstandingTotal ?? 0)}
                  </span>
                </div>
              </div>
            </SpaSectionCard>

            <SpaSectionCard title="Collections by Payment Method" subtitle="Exact settled amounts">
              <div className="space-y-2 text-xs sm:text-sm">
                {(report.paymentMethodBreakdown ?? []).map((p) => (
                  <div key={p.method} className="flex justify-between gap-2">
                    <span className="text-slate-400">{p.method.replace(/_/g, ' ')}</span>
                    <span className="font-semibold text-white tabular-nums">{formatNaira(p.amount)}</span>
                  </div>
                ))}
                {(report.paymentMethodBreakdown ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No payments recorded in this window.</p>
                )}
              </div>
            </SpaSectionCard>

            <SpaSectionCard title="Sales by Cashier" subtitle="POS operator volume" icon={Users}>
              <div className="space-y-2 text-xs sm:text-sm">
                {(report.salesByCashier ?? []).map((c) => (
                  <div key={c.cashier} className="flex justify-between gap-2">
                    <span className="truncate text-slate-400">
                      {c.cashier} <span className="text-slate-500">({c.orders})</span>
                    </span>
                    <span className="shrink-0 font-semibold text-white tabular-nums">{formatNaira(c.revenue)}</span>
                  </div>
                ))}
                {(report.salesByCashier ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No cashier transactions yet.</p>
                )}
              </div>
            </SpaSectionCard>
          </div>

          {/* Best-Performing Services & Products */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SpaSectionCard title="Best-Performing Treatments & Services" subtitle="Top 10 by revenue">
              <div className="space-y-2">
                {(report.salesByService ?? []).slice(0, 10).map((s, idx) => (
                  <div
                    key={s.name}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2 text-xs sm:text-sm"
                  >
                    <span className="truncate text-slate-200">
                      <span className="mr-2 text-slate-500 tabular-nums">#{idx + 1}</span>
                      {s.name} <span className="text-xs text-slate-500">({s.quantity}×)</span>
                    </span>
                    <span className="shrink-0 font-semibold text-teal-300 tabular-nums">{formatNaira(s.revenue)}</span>
                  </div>
                ))}
                {(report.salesByService ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No service sales recorded in this window.</p>
                )}
              </div>
            </SpaSectionCard>

            <SpaSectionCard title="Best-Selling Retail Products" subtitle="Top 10 by revenue">
              <div className="space-y-2">
                {(report.salesByProduct ?? []).slice(0, 10).map((p, idx) => (
                  <div
                    key={p.name}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2 text-xs sm:text-sm"
                  >
                    <span className="truncate text-slate-200">
                      <span className="mr-2 text-slate-500 tabular-nums">#{idx + 1}</span>
                      {p.name} <span className="text-xs text-slate-500">({p.quantity}×)</span>
                    </span>
                    <span className="shrink-0 font-semibold text-[#e5c177] tabular-nums">{formatNaira(p.revenue)}</span>
                  </div>
                ))}
                {(report.salesByProduct ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No product sales recorded in this window.</p>
                )}
              </div>
            </SpaSectionCard>
          </div>

          {/* Shift Variances */}
          {(report.shiftVariances ?? []).length > 0 && (
            <SpaSectionCard
              title="Cashier Shift Reconciliation & Variances"
              subtitle="Opening float vs expected and counted cash"
              icon={Wallet}
              action={
                <Link
                  href="/spa/shifts"
                  className="inline-flex items-center rounded-lg border border-[#d4a853]/30 bg-[#d4a853]/10 px-3 py-1.5 text-[11px] font-semibold text-[#e5c177] transition hover:bg-[#d4a853]/20"
                >
                  Review &amp; Approve →
                </Link>
              }
            >
              <div className="overflow-x-auto -mx-4 sm:mx-0">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className={spaTableHeadClass}>
                    <tr>
                      <th className="px-4 py-2.5">Opened</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Opening</th>
                      <th className="px-4 py-2.5 text-right">Cash Sales</th>
                      <th className="px-4 py-2.5 text-right">Expected</th>
                      <th className="px-4 py-2.5 text-right">Actual</th>
                      <th className="px-4 py-2.5 text-right">Variance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {report.shiftVariances!.map((sh) => (
                      <tr key={sh.id} className="transition hover:bg-white/[0.025]">
                        <td className="px-4 py-2.5 text-slate-300">{new Date(sh.openedAt).toLocaleString()}</td>
                        <td className="px-4 py-2.5">
                          <span className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                            {sh.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                          {formatNaira(sh.openingCash)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                          {formatNaira(sh.cashSales)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-white tabular-nums">
                          {formatNaira(sh.expectedCash)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">
                          {sh.actualCash != null ? formatNaira(sh.actualCash) : '—'}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                            !sh.variance || Math.abs(sh.variance) < 0.01
                              ? 'text-teal-300'
                              : sh.variance > 0
                                ? 'text-sky-300'
                                : 'text-[#e5aeb9]'
                          }`}
                        >
                          {sh.variance != null ? formatNaira(sh.variance) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SpaSectionCard>
          )}
        </>
      ) : null}
    </div>
  );
}
