'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Layers,
  MapPin,
  Package,
  Printer,
  Repeat,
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
  spaInputClass,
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
import { SpaGatewayBalancesCard } from '@/components/spa/admin/SpaGatewayBalancesCard';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type ReportTab = 'overview' | 'pnl' | 'sales' | 'team' | 'cash';
type DatePreset = '7d' | '30d' | 'this_month' | 'last_month' | '90d' | 'ytd' | 'custom';

type SpaReportPayload = {
  location: { id: string; name: string };
  locations?: Array<{ id: string; name: string }>;
  windowDays: number;
  period?: { from: string; to: string; timezone: string };
  comparison?: {
    previousGrossRevenue: number;
    previousNetRevenue: number;
    grossRevenueDeltaPct: number | null;
    netRevenueDeltaPct: number | null;
    orderCount: number;
    previousOrderCount: number;
    ordersDeltaPct: number | null;
    completedAppointmentsDeltaPct: number | null;
    averageOrderValueDeltaPct: number | null;
  };
  pnl?: {
    grossServiceRevenue: number;
    grossRetailRevenue: number;
    grossSales: number;
    refunds: number;
    voids: number;
    discounts: number;
    netSales: number;
    consumableCost: number;
    retailCogs: number;
    totalCogs: number;
    grossProfit: number;
    grossMarginPct: number;
    retailGrossProfit: number;
    retailMarginPct: number;
    commissionExpense: number;
    contributionAfterCommissions: number;
    fixedSalaryCost: number;
    employerStatutoryCost: number;
    totalFixedPayrollCost: number;
    operatingExpensesTotal: number;
    wastageValue: number;
    totalOperatingExpenses: number;
    netOperatingProfit: number;
    netOperatingMarginPct: number;
    expenseByCategory: Array<{ category: string; amount: number }>;
    expenseCategoryComparisons?: Array<{
      category: string;
      currentAmount: number;
      previousAmount: number;
      deltaAmount: number;
      deltaPct: number | null;
      isNew: boolean;
      isSpike: boolean;
    }>;
    expenseSpikeAlerts?: Array<{
      category: string;
      currentAmount: number;
      previousAmount: number;
      deltaAmount: number;
      deltaPct: number | null;
      isNew: boolean;
      isSpike: boolean;
    }>;
  };
  taxAndStatutory?: {
    taxCollected: number;
    serviceChargeTotal: number;
    tipTotal: number;
    payrollPeriodsCount: number;
    payslipCount: number;
    payeTax: number;
    pensionEmployee: number;
    pensionEmployer: number;
    nhf: number;
    nsitf: number;
    totalStatutoryRemittance: number;
    payrollSpaCommissionsIncluded: number;
    payrollNetPay: number;
  };
  clientMetrics?: {
    averageOrderValue: number;
    activeClients: number;
    newClients: number;
    returningClients: number;
    returningClientPct: number;
    rebookingRatePct: number;
    totalTreatmentHours: number;
    revenuePerTreatmentHour: number;
  };
  dailyRevenueSeries?: DailyRevenuePoint[];
  revenue: {
    serviceRevenue: number;
    retailRevenue: number;
    totalRevenue: number;
    netRevenue?: number;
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
    retailCogsTotal?: number;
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
  salesByProduct?: Array<{ name: string; quantity: number; revenue: number; cogs?: number; grossMargin?: number }>;
  salesByCashier?: Array<{ cashier: string; orders: number; revenue: number }>;
  paymentMethodBreakdown?: Array<{ method: string; amount: number }>;
  financialControls?: {
    discountTotal: number;
    refundTotal: number;
    voidTotal?: number;
    outstandingTotal: number;
    totalCashCollected?: number;
  };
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

function toDateInputValue(d: Date): string {
  const lagos = new Date(d.getTime() + 60 * 60_000);
  return lagos.toISOString().slice(0, 10);
}

function resolvePresetRange(preset: DatePreset, customFrom: string, customTo: string): { from?: string; to?: string; days?: number } {
  const now = new Date();
  const lagosNow = new Date(now.getTime() + 60 * 60_000);
  const year = lagosNow.getUTCFullYear();
  const month = lagosNow.getUTCMonth();

  switch (preset) {
    case '7d':
      return { days: 7 };
    case '30d':
      return { days: 30 };
    case '90d':
      return { days: 90 };
    case 'this_month': {
      const from = `${year}-${String(month + 1).padStart(2, '0')}-01`;
      return { from, to: toDateInputValue(now) };
    }
    case 'last_month': {
      const prevYear = month === 0 ? year - 1 : year;
      const prevMonth = month === 0 ? 11 : month - 1;
      const lastDay = new Date(Date.UTC(prevYear, prevMonth + 1, 0)).getUTCDate();
      return {
        from: `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-01`,
        to: `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      };
    }
    case 'ytd':
      return { from: `${year}-01-01`, to: toDateInputValue(now) };
    case 'custom':
      return customFrom && customTo && customFrom <= customTo ? { from: customFrom, to: customTo } : { days: 30 };
  }
}

function DeltaPill({ value }: { value: number | null | undefined }) {
  if (value == null || !Number.isFinite(value)) return null;
  const positive = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
        positive
          ? 'border border-teal-400/25 bg-teal-500/15 text-teal-300'
          : 'border border-rose-400/25 bg-rose-500/15 text-rose-300'
      }`}
    >
      {positive ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
      {positive ? '+' : ''}
      {value.toFixed(1)}% vs prior
    </span>
  );
}

const REPORT_TABS: Array<{ id: ReportTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'pnl', label: 'P&L & Tax', icon: Landmark },
  { id: 'sales', label: 'Sales & Catalogue', icon: Layers },
  { id: 'team', label: 'Team & Utilization', icon: Award },
  { id: 'cash', label: 'Cash Control & Shifts', icon: Wallet },
];

export default function SpaReportsPage() {
  const { provider } = useLodgeCoreProvider();
  const [tab, setTab] = useState<ReportTab>('overview');
  const [preset, setPreset] = useState<DatePreset>('30d');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date(Date.now() - 29 * 24 * 60 * 60_000);
    return toDateInputValue(d);
  });
  const [customTo, setCustomTo] = useState(() => toDateInputValue(new Date()));
  const [selectedLocationId, setSelectedLocationId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<SpaReportPayload | null>(null);

  useSpaPageLoading(loading && !report);

  const rangeParams = useMemo(
    () => resolvePresetRange(preset, customFrom, customTo),
    [preset, customFrom, customTo],
  );

  const loadReport = useCallback(
    async (silent = false) => {
      const locKey = selectedLocationId || 'default';
      const rangeKey = rangeParams.from && rangeParams.to ? `${rangeParams.from}_${rangeParams.to}` : `${rangeParams.days ?? 30}d`;
      const cacheKey = `spa_reports_v2_${locKey}_${rangeKey}`;
      const cached = getSpaViewCache<SpaReportPayload>(cacheKey);
      if (cached && !silent) {
        setReport(cached);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      setError(null);
      const res = await provider.spa.getReports({
        spaLocationId: selectedLocationId || null,
        days: rangeParams.days,
        from: rangeParams.from,
        to: rangeParams.to,
      });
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
    },
    [provider, selectedLocationId, rangeParams],
  );

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleExportCsv = () => {
    if (!report) return;
    const pnl = report.pnl;
    const tax = report.taxAndStatutory;
    const clients = report.clientMetrics;
    const rows: string[][] = [
      ['Section', 'Metric', 'Value'],
      ['Header', 'Spa Location', report.location.name],
      ['Header', 'Period From (WAT)', report.period?.from || ''],
      ['Header', 'Period To (WAT)', report.period?.to || ''],
      ['Header', 'Window Days', String(report.windowDays)],
      [],
      ['P&L Statement', 'Gross Service Revenue (GL 4150)', String(pnl?.grossServiceRevenue ?? report.revenue.serviceRevenue)],
      ['P&L Statement', 'Gross Retail Revenue (GL 4160)', String(pnl?.grossRetailRevenue ?? report.revenue.retailRevenue)],
      ['P&L Statement', 'Gross Sales', String(pnl?.grossSales ?? report.revenue.totalRevenue)],
      ['P&L Statement', 'Less: Refunds', String(pnl?.refunds ?? report.financialControls?.refundTotal ?? 0)],
      ['P&L Statement', 'Net Sales', String(pnl?.netSales ?? report.revenue.totalRevenue)],
      ['P&L Statement', 'Less: Consumable BOM Cost (GL 5060)', String(pnl?.consumableCost ?? report.profitability.consumableCostTotal)],
      ['P&L Statement', 'Less: Retail COGS', String(pnl?.retailCogs ?? report.profitability.retailCogsTotal ?? 0)],
      ['P&L Statement', 'Gross Profit', String(pnl?.grossProfit ?? 0)],
      ['P&L Statement', 'Gross Margin %', `${pnl?.grossMarginPct ?? 0}%`],
      ['P&L Statement', 'Less: Therapist Commissions (GL 6150)', String(pnl?.commissionExpense ?? report.profitability.totalCommissionAccrued)],
      ['P&L Statement', 'Contribution After Commissions', String(pnl?.contributionAfterCommissions ?? report.profitability.netMargin)],
      ['P&L Statement', 'Less: Fixed Staff Salaries & Allowances', String(pnl?.fixedSalaryCost ?? 0)],
      ['P&L Statement', 'Less: Employer Statutory (Pension Er + NSITF)', String(pnl?.employerStatutoryCost ?? 0)],
      ['P&L Statement', 'Less: Approved Operating Expenses', String(pnl?.operatingExpensesTotal ?? 0)],
      ['P&L Statement', 'Less: Inventory Wastage', String(pnl?.wastageValue ?? report.inventory.wastageValue)],
      ['P&L Statement', 'Net Operating Profit (EBITDA)', String(pnl?.netOperatingProfit ?? 0)],
      ['P&L Statement', 'Net Operating Margin %', `${pnl?.netOperatingMarginPct ?? 0}%`],
      [],
      ['Tax & Statutory', 'VAT / Sales Tax Collected', String(tax?.taxCollected ?? 0)],
      ['Tax & Statutory', 'Service Charge', String(tax?.serviceChargeTotal ?? 0)],
      ['Tax & Statutory', 'Tips', String(tax?.tipTotal ?? 0)],
      ['Tax & Statutory', 'PAYE Tax Payable', String(tax?.payeTax ?? 0)],
      ['Tax & Statutory', 'Employee Pension (8%)', String(tax?.pensionEmployee ?? 0)],
      ['Tax & Statutory', 'Employer Pension (10%)', String(tax?.pensionEmployer ?? 0)],
      ['Tax & Statutory', 'NHF', String(tax?.nhf ?? 0)],
      ['Tax & Statutory', 'NSITF', String(tax?.nsitf ?? 0)],
      ['Tax & Statutory', 'Total Statutory Remittance', String(tax?.totalStatutoryRemittance ?? 0)],
      [],
      ['Client Economics', 'Average Order Value', String(clients?.averageOrderValue ?? 0)],
      ['Client Economics', 'Active Clients', String(clients?.activeClients ?? 0)],
      ['Client Economics', 'New Clients', String(clients?.newClients ?? 0)],
      ['Client Economics', 'Returning Clients', String(clients?.returningClients ?? 0)],
      ['Client Economics', 'Rebooking Rate %', `${clients?.rebookingRatePct ?? 0}%`],
      ['Client Economics', 'Revenue per Treatment Hour', String(clients?.revenuePerTreatmentHour ?? 0)],
      [],
      ['Cash Controls', 'Discounts Granted', String(report.financialControls?.discountTotal ?? 0)],
      ['Cash Controls', 'Refunds Issued', String(report.financialControls?.refundTotal ?? 0)],
      ['Cash Controls', 'Voided Orders', String(report.financialControls?.voidTotal ?? 0)],
      ['Cash Controls', 'Outstanding Receivables', String(report.financialControls?.outstandingTotal ?? 0)],
      ['Cash Controls', 'Prepaid Sold (GL 2350)', String(report.revenue.prepaidSold)],
      ['Cash Controls', 'Prepaid Redeemed (2350 -> 4150)', String(report.revenue.prepaidRedeemed)],
      ['Cash Controls', 'Unpaid Commission Liability (2155)', String(report.profitability.outstandingCommissionLiability)],
      [],
      ['Daily Trend', 'Date', 'Service Revenue', 'Retail Revenue', 'Total Revenue', 'Orders'],
      ...(report.dailyRevenueSeries ?? []).map((d) => [
        d.date,
        d.label,
        String(d.serviceRevenue),
        String(d.retailRevenue),
        String(d.totalRevenue),
        String(d.orders),
      ]),
      [],
      ['Payment Method', 'Collected Amount'],
      ...(report.paymentMethodBreakdown ?? []).map((p) => [p.method, String(p.amount)]),
      [],
      ['Top Services', 'Quantity', 'Revenue'],
      ...(report.salesByService ?? []).map((s) => [s.name, String(s.quantity), String(s.revenue)]),
      [],
      ['Top Retail Products', 'Quantity', 'Revenue', 'COGS', 'Gross Margin'],
      ...(report.salesByProduct ?? []).map((p) => [
        p.name,
        String(p.quantity),
        String(p.revenue),
        String(p.cogs ?? 0),
        String(p.grossMargin ?? p.revenue),
      ]),
      [],
      ['Therapist', 'Sessions Completed', 'Service Value', 'Commission Earned', 'Net Contribution'],
      ...report.therapistLeaderboard.map((t) => [
        t.displayName,
        String(t.sessionsCompleted),
        String(t.serviceValue),
        String(t.commissionEarned),
        String(Math.max(0, t.serviceValue - t.commissionEarned)),
      ]),
      [],
      ['Cashier', 'Orders', 'Revenue'],
      ...(report.salesByCashier ?? []).map((c) => [c.cashier, String(c.orders), String(c.revenue)]),
      [],
      ['Shift Opened', 'Status', 'Opening Cash', 'Cash Sales', 'Expected Cash', 'Actual Cash', 'Variance'],
      ...(report.shiftVariances ?? []).map((sh) => [
        sh.openedAt,
        sh.status,
        String(sh.openingCash),
        String(sh.cashSales),
        String(sh.expectedCash),
        sh.actualCash != null ? String(sh.actualCash) : '',
        sh.variance != null ? String(sh.variance) : '',
      ]),
    ];

    const csv = rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = report.period ? `${report.period.from}_to_${report.period.to}` : `${report.windowDays}d`;
    link.download = `spa-executive-finance-report-${suffix}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const serviceSharePct =
    report && report.revenue.totalRevenue > 0
      ? Math.round((report.revenue.serviceRevenue / report.revenue.totalRevenue) * 100)
      : 0;

  const pnl = report?.pnl;
  const tax = report?.taxAndStatutory;
  const clients = report?.clientMetrics;
  const comp = report?.comparison;
  const periodLabel = report?.period ? `${report.period.from} → ${report.period.to} (WAT)` : `Last ${report?.windowDays ?? 30} days`;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6 print:max-w-none print:space-y-4">
      <SpaPageHeader
        eyebrow={`${report?.location.name || 'Spa'} • ${periodLabel} • GL 4150 / 4160 / 5060 / 6150`}
        title="Financial Control & Analytics"
        description="Executive P&L, tax & statutory remittance, treatment vs retail margins, client retention economics, and cashier reconciliation."
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {report?.locations && report.locations.length > 1 && (
              <div className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                <SpaSelect
                  value={selectedLocationId || report.location.id}
                  onValueChange={(v) => setSelectedLocationId(v)}
                  searchable={false}
                  aria-label="Spa branch location"
                  className="w-44"
                  options={report.locations.map((loc) => ({ value: loc.id, label: loc.name }))}
                />
              </div>
            )}
            <SpaSelect
              value={preset}
              onValueChange={(v) => setPreset(v as DatePreset)}
              searchable={false}
              aria-label="Report period"
              className="w-40"
              options={[
                { value: '7d', label: 'Last 7 Days' },
                { value: '30d', label: 'Last 30 Days' },
                { value: 'this_month', label: 'This Month' },
                { value: 'last_month', label: 'Last Month' },
                { value: '90d', label: 'Last 90 Days' },
                { value: 'ytd', label: 'Year to Date' },
                { value: 'custom', label: 'Custom Range' },
              ]}
            />
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className={`${spaInputClass} w-36 py-1.5 text-xs`}
                  aria-label="Start date"
                />
                <span className="text-xs text-slate-500">to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className={`${spaInputClass} w-36 py-1.5 text-xs`}
                  aria-label="End date"
                />
              </div>
            )}
            <button onClick={() => window.print()} disabled={!report} className={spaSecondaryBtnClass}>
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
            <button onClick={handleExportCsv} disabled={!report} className={spaPrimaryBtnClass}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        }
      />

      {/* Executive Tab Navigation */}
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#0b1526]/80 p-1.5 print:hidden">
        {REPORT_TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                active
                  ? 'border border-[#2dd4bf]/30 bg-[#2dd4bf]/15 text-teal-200 shadow-sm'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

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
          {/* ================= OVERVIEW TAB ================= */}
          {tab === 'overview' && (
            <div className="space-y-6">
              {(pnl?.expenseSpikeAlerts ?? []).length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <div>
                      <span className="font-semibold text-amber-200">Expense Spike Alert: </span>
                      {pnl!.expenseSpikeAlerts!.slice(0, 3).map((alert, i) => (
                        <span key={alert.category}>
                          {i > 0 ? ' • ' : ''}
                          <strong>{alert.category}</strong>{' '}
                          {alert.isNew
                            ? `new (${formatNaira(alert.currentAmount)})`
                            : `up +${alert.deltaPct?.toFixed(1)}% vs prior (${formatNaira(alert.currentAmount)})`}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    onClick={() => setTab('pnl')}
                    className="shrink-0 font-semibold text-amber-200 underline hover:text-white"
                  >
                    Inspect P&amp;L →
                  </button>
                </div>
              )}

              {/* Primary KPI Row with Period-over-Period Deltas */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <SpaKpiCard
                    label="Net Revenue (After Refunds)"
                    value={formatNaira(pnl?.netSales ?? report.revenue.totalRevenue)}
                    sublabel={`Gross: ${formatNaira(report.revenue.totalRevenue)} · Today: ${formatNaira(
                      report.revenue.todayServiceRevenue + report.revenue.todayRetailRevenue,
                    )}`}
                    icon={Sparkles}
                    tone="teal"
                  />
                  <div className="px-1">
                    <DeltaPill value={comp?.netRevenueDeltaPct} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <SpaKpiCard
                    label="Gross Profit (Services + Retail)"
                    value={formatNaira(pnl?.grossProfit ?? report.profitability.netMargin)}
                    sublabel={`${pnl?.grossMarginPct ?? report.profitability.marginPercent}% after BOM & retail COGS`}
                    icon={TrendingUp}
                    tone="sky"
                  />
                  <div className="px-1">
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      Retail margin: {pnl?.retailMarginPct ?? 0}%
                    </span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <SpaKpiCard
                    label="Net Operating Profit (EBITDA)"
                    value={formatNaira(pnl?.netOperatingProfit ?? report.profitability.netMargin)}
                    sublabel={`${pnl?.netOperatingMarginPct ?? 0}% after payroll, opex & wastage`}
                    icon={Landmark}
                    tone="gold"
                  />
                  <div className="px-1">
                    <button
                      onClick={() => setTab('pnl')}
                      className="text-[11px] font-semibold text-[#e5c177] hover:underline"
                    >
                      View full P&amp;L waterfall →
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <SpaKpiCard
                    label="Unpaid Commission (2155)"
                    value={formatNaira(report.profitability.outstandingCommissionLiability)}
                    sublabel={`Active accrued: ${formatNaira(report.profitability.totalCommissionAccrued)}`}
                    icon={Wallet}
                    tone="amber"
                    href="/spa/commissions"
                  />
                  <div className="px-1">
                    <span className="text-[11px] text-slate-500">Voided &amp; reversed excluded</span>
                  </div>
                </div>
              </div>

              {/* Client & Unit Economics Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-white/[0.07] bg-[#0b1526]/70 p-4">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                    <span>Avg Ticket (AOV)</span>
                    <ShoppingBag className="h-3.5 w-3.5 text-teal-400/70" />
                  </div>
                  <div className="mt-1.5 text-xl font-semibold text-white tabular-nums">
                    {formatNaira(clients?.averageOrderValue ?? 0)}
                  </div>
                  <div className="mt-1.5">
                    <DeltaPill value={comp?.averageOrderValueDeltaPct} />
                  </div>
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-[#0b1526]/70 p-4">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                    <span>New vs Returning</span>
                    <Users className="h-3.5 w-3.5 text-sky-400/70" />
                  </div>
                  <div className="mt-1.5 text-xl font-semibold text-white tabular-nums">
                    {clients?.newClients ?? 0} <span className="text-sm font-normal text-slate-500">/</span>{' '}
                    <span className="text-teal-300">{clients?.returningClients ?? 0}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {clients?.returningClientPct ?? 0}% returning ({clients?.activeClients ?? 0} clients)
                  </div>
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-[#0b1526]/70 p-4">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                    <span>Rebooking Rate</span>
                    <Repeat className="h-3.5 w-3.5 text-[#e5c177]/80" />
                  </div>
                  <div className="mt-1.5 text-xl font-semibold text-white tabular-nums">
                    {clients?.rebookingRatePct ?? 0}%
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">Clients with 2+ visits</div>
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-[#0b1526]/70 p-4">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                    <span>Rev / Treatment Hr</span>
                    <Clock className="h-3.5 w-3.5 text-[#d894a3]/80" />
                  </div>
                  <div className="mt-1.5 text-xl font-semibold text-white tabular-nums">
                    {formatNaira(clients?.revenuePerTreatmentHour ?? 0)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {clients?.totalTreatmentHours ?? 0} booked hrs
                  </div>
                </div>
              </div>

              {/* Revenue Trend + Payment Mix Charts */}
              <div className="grid gap-4 lg:grid-cols-3">
                <SpaSectionCard
                  title="Revenue Trend"
                  subtitle={`Daily service vs retail revenue (${periodLabel})`}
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

                <SpaSectionCard title="Payment Method Mix" subtitle="Collections by settlement date" icon={CreditCard}>
                  <SpaPaymentMixChart data={report.paymentMethodBreakdown ?? []} />
                </SpaSectionCard>
              </div>

              {/* Revenue Split + Funnel + Stock Valuation */}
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
                        Combined Gross Sales:{' '}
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
                        <div className="text-[11px] text-slate-400">Recorded Wastage</div>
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
            </div>
          )}

          {/* ================= P&L & TAX TAB ================= */}
          {tab === 'pnl' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <SpaSectionCard
                title="Statement of Profit & Loss (P&L)"
                subtitle={`Standalone Spa income statement · ${periodLabel}`}
                icon={FileSpreadsheet}
                className="lg:col-span-2"
              >
                <div className="overflow-x-auto -mx-4 sm:mx-0">
                  <table className="w-full min-w-[460px] text-xs sm:text-sm">
                    <thead className={spaTableHeadClass}>
                      <tr>
                        <th className="px-4 py-2.5 text-left">Line Item</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                        <th className="px-4 py-2.5 text-right">% of Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {(() => {
                        const netBase = pnl?.netSales || 0;
                        const pct = (v: number) => (netBase > 0 ? `${((v / netBase) * 100).toFixed(1)}%` : '—');
                        const row = (
                          label: string,
                          amount: number,
                          opts?: { bold?: boolean; indent?: boolean; negative?: boolean; highlight?: 'teal' | 'gold' | 'rose' },
                        ) => {
                          const color =
                            opts?.highlight === 'teal'
                              ? 'text-teal-300'
                              : opts?.highlight === 'gold'
                                ? 'text-[#e5c177]'
                                : opts?.highlight === 'rose'
                                  ? 'text-rose-300'
                                  : opts?.negative
                                    ? 'text-[#e5aeb9]'
                                    : 'text-white';
                          return (
                            <tr
                              key={label}
                              className={opts?.bold ? 'bg-white/[0.03] font-semibold' : 'hover:bg-white/[0.02]'}
                            >
                              <td className={`px-4 py-2.5 ${opts?.indent ? 'pl-8 text-slate-400' : 'text-slate-200'}`}>
                                {label}
                              </td>
                              <td className={`px-4 py-2.5 text-right tabular-nums ${color}`}>
                                {opts?.negative && amount > 0 ? `-${formatNaira(amount)}` : formatNaira(amount)}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-400 tabular-nums">{pct(Math.abs(amount))}</td>
                            </tr>
                          );
                        };
                        return (
                          <>
                            {row('Service Revenue (GL 4150)', pnl?.grossServiceRevenue ?? 0, { indent: true })}
                            {row('Retail Product Sales (GL 4160)', pnl?.grossRetailRevenue ?? 0, { indent: true })}
                            {row('Gross Sales', pnl?.grossSales ?? 0, { bold: true })}
                            {row('Less: Customer Refunds', pnl?.refunds ?? 0, { indent: true, negative: true })}
                            {row('Net Sales', pnl?.netSales ?? 0, { bold: true, highlight: 'teal' })}
                            {row('Less: Consumable BOM Cost (GL 5060)', pnl?.consumableCost ?? 0, { indent: true, negative: true })}
                            {row('Less: Retail Product COGS', pnl?.retailCogs ?? 0, { indent: true, negative: true })}
                            {row('Gross Profit', pnl?.grossProfit ?? 0, { bold: true, highlight: 'teal' })}
                            {row('Less: Therapist Commissions (GL 6150)', pnl?.commissionExpense ?? 0, { indent: true, negative: true })}
                            {row('Contribution Margin', pnl?.contributionAfterCommissions ?? 0, { bold: true })}
                            {row('Less: Fixed Staff Salaries & Allowances', pnl?.fixedSalaryCost ?? 0, { indent: true, negative: true })}
                            {row('Less: Employer Statutory (Pension Er + NSITF)', pnl?.employerStatutoryCost ?? 0, {
                              indent: true,
                              negative: true,
                            })}
                            {row('Less: Approved Operating Expenses', pnl?.operatingExpensesTotal ?? 0, { indent: true, negative: true })}
                            {row('Less: Inventory Wastage', pnl?.wastageValue ?? 0, { indent: true, negative: true })}
                            {row('Net Operating Profit (EBITDA)', pnl?.netOperatingProfit ?? 0, {
                              bold: true,
                              highlight: (pnl?.netOperatingProfit ?? 0) >= 0 ? 'gold' : 'rose',
                            })}
                          </>
                        );
                      })()}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-[11px] text-slate-500">
                  Fixed payroll pulls from approved/paid payroll runs overlapping this period and excludes spa commissions so GL 6150 is never double-counted. Voided orders ({formatNaira(pnl?.voids ?? 0)}) are excluded from Gross Sales; discounts granted ({formatNaira(pnl?.discounts ?? 0)}) are already reflected in net line totals.
                </p>
              </SpaSectionCard>

              <div className="space-y-4">
                <SpaSectionCard title="Tax & Statutory Remittance" subtitle="Sales taxes & Nigerian payroll obligations" icon={Landmark}>
                  <div className="space-y-2.5 text-xs sm:text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">VAT / Tax Collected</span>
                      <span className="font-semibold text-white tabular-nums">{formatNaira(tax?.taxCollected ?? 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Service Charge</span>
                      <span className="font-semibold text-white tabular-nums">{formatNaira(tax?.serviceChargeTotal ?? 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Staff Tips</span>
                      <span className="font-semibold text-teal-300 tabular-nums">{formatNaira(tax?.tipTotal ?? 0)}</span>
                    </div>
                    <div className="my-2 border-t border-white/[0.06] pt-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Payroll Statutory ({tax?.payrollPeriodsCount ?? 0} run{tax?.payrollPeriodsCount === 1 ? '' : 's'} · {tax?.payslipCount ?? 0} slips)
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">PAYE Tax Payable</span>
                      <span className="font-semibold text-white tabular-nums">{formatNaira(tax?.payeTax ?? 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Employee Pension (8%)</span>
                      <span className="font-semibold text-white tabular-nums">{formatNaira(tax?.pensionEmployee ?? 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Employer Pension (10%)</span>
                      <span className="font-semibold text-white tabular-nums">{formatNaira(tax?.pensionEmployer ?? 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">NHF (2.5%)</span>
                      <span className="font-semibold text-white tabular-nums">{formatNaira(tax?.nhf ?? 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">NSITF (1%)</span>
                      <span className="font-semibold text-white tabular-nums">{formatNaira(tax?.nsitf ?? 0)}</span>
                    </div>
                    <div className="flex justify-between border-t border-white/[0.08] pt-2.5 font-semibold">
                      <span className="text-slate-200">Total Statutory Remittance</span>
                      <span className="text-[#e5c177] tabular-nums">{formatNaira(tax?.totalStatutoryRemittance ?? 0)}</span>
                    </div>
                  </div>
                </SpaSectionCard>

                <SpaSectionCard title="Approved Operating Expenses" subtitle="Category spend vs prior period" icon={FileText}>
                  <div className="space-y-2.5 text-xs sm:text-sm">
                    {(pnl?.expenseCategoryComparisons ?? []).map((e) => (
                      <div key={e.category} className="rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-slate-200">{e.category}</span>
                          <span className="shrink-0 font-semibold text-white tabular-nums">
                            {formatNaira(e.currentAmount)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-500 tabular-nums">Prior: {formatNaira(e.previousAmount)}</span>
                          {e.isNew ? (
                            <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              NEW
                            </span>
                          ) : e.deltaPct != null ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                e.isSpike
                                  ? 'border border-rose-400/30 bg-rose-500/15 text-rose-200'
                                  : e.deltaPct > 0
                                    ? 'border border-amber-400/25 bg-amber-500/10 text-amber-200'
                                    : 'border border-teal-400/25 bg-teal-500/10 text-teal-200'
                              }`}
                            >
                              {e.deltaPct > 0 ? `+${e.deltaPct.toFixed(1)}%` : `${e.deltaPct.toFixed(1)}%`}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                    {(pnl?.expenseCategoryComparisons ?? []).length === 0 && (
                      <p className="text-xs text-slate-500">No approved expense claims in this period.</p>
                    )}
                  </div>
                </SpaSectionCard>
              </div>
            </div>
          )}

          {/* ================= SALES & CATALOGUE TAB ================= */}
          {tab === 'sales' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <SpaSectionCard title="Revenue by Department" subtitle="Service department performance">
                  <SpaDepartmentBars rows={report.revenueByDepartment ?? []} />
                </SpaSectionCard>

                <SpaSectionCard title="Sales by Category" subtitle="Combined treatment & retail categories">
                  <div className="space-y-2.5">
                    {(report.salesByCategory ?? []).map((c) => (
                      <div
                        key={c.category}
                        className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-[#08111e] px-3 py-2 text-xs sm:text-sm"
                      >
                        <span className="truncate text-slate-300">{c.category}</span>
                        <span className="shrink-0 font-semibold text-white tabular-nums">{formatNaira(c.revenue)}</span>
                      </div>
                    ))}
                    {(report.salesByCategory ?? []).length === 0 && (
                      <p className="text-xs text-slate-500">No category sales in this window.</p>
                    )}
                  </div>
                </SpaSectionCard>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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

                <SpaSectionCard title="Best-Selling Retail Products" subtitle="Top 10 with COGS & gross margin">
                  {(report.salesByProduct ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">No product sales recorded in this window.</p>
                  ) : (
                    <div className="overflow-x-auto -mx-4 sm:mx-0">
                      <table className="w-full min-w-[440px] text-xs">
                        <thead className={spaTableHeadClass}>
                          <tr>
                            <th className="px-3 py-2 text-left">Product</th>
                            <th className="px-3 py-2 text-right">Qty</th>
                            <th className="px-3 py-2 text-right">Revenue</th>
                            <th className="px-3 py-2 text-right">COGS</th>
                            <th className="px-3 py-2 text-right">Margin</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {(report.salesByProduct ?? []).slice(0, 10).map((p) => (
                            <tr key={p.name} className="hover:bg-white/[0.025]">
                              <td className="px-3 py-2 font-medium text-slate-200">{p.name}</td>
                              <td className="px-3 py-2 text-right text-slate-400 tabular-nums">{p.quantity}</td>
                              <td className="px-3 py-2 text-right font-semibold text-white tabular-nums">
                                {formatNaira(p.revenue)}
                              </td>
                              <td className="px-3 py-2 text-right text-[#e5aeb9] tabular-nums">
                                {formatNaira(p.cogs ?? 0)}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-[#e5c177] tabular-nums">
                                {formatNaira(p.grossMargin ?? p.revenue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </SpaSectionCard>
              </div>
            </div>
          )}

          {/* ================= TEAM & UTILIZATION TAB ================= */}
          {tab === 'team' && (
            <div className="space-y-6">
              <SpaSectionCard
                title="Therapist Performance Leaderboard"
                subtitle="Completed treatment revenue and active commission contribution (voided/reversed excluded)"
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
            </div>
          )}

          {/* ================= CASH CONTROL & SHIFTS TAB ================= */}
          {tab === 'cash' && (
            <div className="space-y-6">
              <SpaGatewayBalancesCard variant="card" />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <SpaSectionCard title="Adjustments & Receivables" subtitle="Discounts, refunds, voids & AR">
                  <div className="space-y-2.5 text-xs sm:text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Discounts Granted</span>
                      <span className="font-semibold text-amber-300 tabular-nums">
                        {formatNaira(report.financialControls?.discountTotal ?? 0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Refunds Issued (Settled)</span>
                      <span className="font-semibold text-[#e5aeb9] tabular-nums">
                        {formatNaira(report.financialControls?.refundTotal ?? 0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Voided Orders</span>
                      <span className="font-semibold text-slate-300 tabular-nums">
                        {formatNaira(report.financialControls?.voidTotal ?? 0)}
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

                <SpaSectionCard title="Collections by Payment Method" subtitle="Scoped by payment settlement date">
                  <div className="space-y-2 text-xs sm:text-sm">
                    {(report.paymentMethodBreakdown ?? []).map((p) => (
                      <div key={p.method} className="flex justify-between gap-2">
                        <span className="text-slate-400">{p.method.replace(/_/g, ' ')}</span>
                        <span className="font-semibold text-white tabular-nums">{formatNaira(p.amount)}</span>
                      </div>
                    ))}
                    {(report.paymentMethodBreakdown ?? []).length === 0 && (
                      <p className="text-xs text-slate-500">No payments settled in this window.</p>
                    )}
                    <div className="flex justify-between border-t border-white/[0.06] pt-2 font-semibold">
                      <span className="text-slate-200">Total Collected</span>
                      <span className="text-teal-300 tabular-nums">
                        {formatNaira(report.financialControls?.totalCashCollected ?? 0)}
                      </span>
                    </div>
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
                {(report.shiftVariances ?? []).length === 0 ? (
                  <SpaEmptyState
                    icon={Wallet}
                    title="No shifts in this period"
                    description="Cashier shifts opened during this date range will appear here for reconciliation."
                    compact
                  />
                ) : (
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
                )}
              </SpaSectionCard>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
