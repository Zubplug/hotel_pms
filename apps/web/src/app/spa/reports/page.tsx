'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Download,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';

type SpaReportPayload = {
  location: { id: string; name: string };
  windowDays: number;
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

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await provider.spa.getReports({ days });
    if (res.error) {
      setError(res.error);
      setLoading(false);
      return;
    }
    setReport(res.data || null);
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
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>{report?.location.name || 'Spa'} • Service (4150) vs Retail (4160) &amp; GL Analytics</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">Spa Financial Control &amp; Analytics</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Tracks treatment vs retail P&amp;L, consumable BOM cost, commission liabilities, prepaid recognition, and therapist productivity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-medium text-slate-700"
          >
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
            <option value={365}>Last 365 Days</option>
          </select>
          <button
            onClick={loadReport}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleExportCsv}
            disabled={!report}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={loadReport} className="underline font-medium">
            Retry
          </button>
        </div>
      )}

      {loading && !report ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Compiling spa financial ledger and analytics...
        </div>
      ) : report ? (
        <>
          {/* Revenue & Margin KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Service Revenue (GL 4150)</span>
                <Sparkles className="w-4 h-4 text-teal-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2">{formatNaira(report.revenue.serviceRevenue)}</p>
              <p className="text-xs text-slate-500 mt-1">Today: {formatNaira(report.revenue.todayServiceRevenue)}</p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Retail Product Sales (GL 4160)</span>
                <ShoppingBag className="w-4 h-4 text-indigo-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2">{formatNaira(report.revenue.retailRevenue)}</p>
              <p className="text-xs text-slate-500 mt-1">Today: {formatNaira(report.revenue.todayRetailRevenue)}</p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Treatment Contribution Margin</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2">{formatNaira(report.profitability.netMargin)}</p>
              <p className="text-xs text-emerald-700 font-semibold mt-1">
                {report.profitability.marginPercent}% after consumables &amp; commissions
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Unpaid Commission Liability (2155)</span>
                <Wallet className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2">
                {formatNaira(report.profitability.outstandingCommissionLiability)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Total accrued ({report.windowDays}d): {formatNaira(report.profitability.totalCommissionAccrued)}
              </p>
            </div>
          </div>

          {/* Revenue Split + Profitability & Liability */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-900">Service vs Retail Mix &amp; Deferred Liability</h2>
              <div>
                <div className="flex justify-between text-xs font-medium text-slate-600 mb-1.5">
                  <span>Treatments ({serviceSharePct}%)</span>
                  <span>Retail ({report.revenue.totalRevenue > 0 ? 100 - serviceSharePct : 0}%)</span>
                </div>
                <div className="w-full h-3 rounded-full bg-indigo-100 overflow-hidden">
                  <div className="h-full bg-teal-600" style={{ width: `${serviceSharePct}%` }} />
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  Combined Spa POS Revenue: <strong className="text-slate-900">{formatNaira(report.revenue.totalRevenue)}</strong>
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Prepaid Sold (GL 2350 Cr)</span>
                  <span className="font-semibold text-slate-900">{formatNaira(report.revenue.prepaidSold)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Credits Redeemed (2350 → 4150)</span>
                  <span className="font-semibold text-teal-700">{formatNaira(report.revenue.prepaidRedeemed)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Consumable BOM Cost (GL 5060)</span>
                  <span className="font-semibold text-rose-700">-{formatNaira(report.profitability.consumableCostTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Commission Expense (GL 6150)</span>
                  <span className="font-semibold text-rose-700">-{formatNaira(report.profitability.totalCommissionAccrued)}</span>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-bold text-slate-900">Appointment &amp; Checkout Funnel</h2>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Bookings</div>
                  <div className="text-xl font-bold text-slate-900">{report.operations.totalAppointments}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Completed ({report.operations.completionRatePct}%)</div>
                  <div className="text-xl font-bold text-emerald-700">{report.operations.completedAppointments}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Checked Out at POS</div>
                  <div className="text-xl font-bold text-teal-700">{report.operations.convertedToPos}</div>
                  <div className="text-[11px] text-slate-500">{report.operations.posConversionPct}% of completed</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Cancelled / No-Show</div>
                  <div className="text-xl font-bold text-rose-700">{report.operations.cancelledOrNoShow}</div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-bold text-slate-900">Spa Stock Valuation &amp; Wastage</h2>
              </div>
              <div className="space-y-3 pt-1">
                <div className="rounded-lg bg-slate-50 p-3 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-500">Current Stock Valuation</div>
                    <div className="text-xl font-bold text-slate-900">{formatNaira(report.inventory.stockValuation)}</div>
                  </div>
                  <span className="text-xs font-semibold px-2 py-1 rounded-md bg-white border border-slate-200 text-slate-700">
                    {report.inventory.skuCount} SKUs
                  </span>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-500">Recorded Wastage ({report.windowDays}d)</div>
                    <div className="text-lg font-bold text-rose-700">{formatNaira(report.inventory.wastageValue)}</div>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2 py-1 rounded-md ${
                      report.inventory.lowStockCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {report.inventory.lowStockCount} Low Stock
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Therapist Performance Leaderboard */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-bold text-slate-900">Therapist Performance Leaderboard</h2>
              </div>
              <span className="text-xs text-slate-500">{report.therapistLeaderboard.length} active performer(s)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Rank</th>
                    <th className="px-4 py-3 text-left">Therapist</th>
                    <th className="px-4 py-3 text-right">Sessions Completed</th>
                    <th className="px-4 py-3 text-right">Service Revenue</th>
                    <th className="px-4 py-3 text-right">Commission Accrued</th>
                    <th className="px-4 py-3 text-right">Net Contribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.therapistLeaderboard.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No completed therapist sessions in this {report.windowDays}-day window.
                      </td>
                    </tr>
                  ) : (
                    report.therapistLeaderboard.map((t, idx) => (
                      <tr key={t.therapistId} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 font-semibold text-slate-500">#{idx + 1}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{t.displayName}</td>
                        <td className="px-4 py-3 text-right text-slate-700">{t.sessionsCompleted}</td>
                        <td className="px-4 py-3 text-right font-medium text-slate-900">{formatNaira(t.serviceValue)}</td>
                        <td className="px-4 py-3 text-right text-amber-700">{formatNaira(t.commissionEarned)}</td>
                        <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                          {formatNaira(Math.max(0, t.serviceValue - t.commissionEarned))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Catalogue breakdowns */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Revenue by Department</h2>
              <div className="space-y-2">
                {(report.revenueByDepartment ?? []).map((r) => (
                  <div key={r.department} className="flex justify-between text-sm">
                    <span className="text-slate-600">{r.department}</span>
                    <span className="font-semibold text-slate-900">{formatNaira(r.revenue)}</span>
                  </div>
                ))}
                {(report.revenueByDepartment ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No department revenue in this window.</p>
                )}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Revenue by Service Type</h2>
              <div className="space-y-2">
                {(report.revenueByServiceType ?? []).map((r) => (
                  <div key={r.serviceType} className="flex justify-between text-sm">
                    <span className="text-slate-600">{r.serviceType}</span>
                    <span className="font-semibold text-slate-900">{formatNaira(r.revenue)}</span>
                  </div>
                ))}
                {(report.revenueByServiceType ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No service type revenue in this window.</p>
                )}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Revenue by Variant</h2>
              <div className="space-y-2">
                {(report.revenueByVariant ?? []).map((r) => (
                  <div key={r.variantName} className="flex justify-between text-sm">
                    <span className="text-slate-600">{r.variantName}</span>
                    <span className="font-semibold text-slate-900">{formatNaira(r.revenue)}</span>
                  </div>
                ))}
                {(report.revenueByVariant ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No variant revenue in this window.</p>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Processing Time</h2>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-slate-600">Completed sessions</span><span className="font-semibold text-slate-900">{report.processingTime.completedSessions}</span></div>
                <div className="flex justify-between"><span className="text-slate-600">Avg actual minutes</span><span className="font-semibold text-slate-900">{report.processingTime.avgActualMinutes}</span></div>
                <div className="flex justify-between"><span className="text-slate-600">Avg scheduled minutes</span><span className="font-semibold text-slate-900">{report.processingTime.avgScheduledMinutes}</span></div>
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Resource Utilization</h2>
              <div className="space-y-2">
                {(report.resourceUtilization ?? []).map((r) => (
                  <div key={r.resourceName} className="flex justify-between text-sm">
                    <span className="text-slate-600">{r.resourceName}</span>
                    <span className="font-semibold text-slate-900">{r.sessions} sessions / {r.minutes} min</span>
                  </div>
                ))}
                {(report.resourceUtilization ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No resource utilization in this window.</p>
                )}
              </div>
            </div>
          </div>

          {/* POS Financial Controls & Collections */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <h2 className="text-sm font-bold text-slate-900">Discounts, Refunds &amp; Balances</h2>
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-slate-600">Discounts Granted</span><span className="font-semibold text-amber-700">{formatNaira(report.financialControls?.discountTotal ?? 0)}</span></div>
                <div className="flex justify-between"><span className="text-slate-600">Refunds &amp; Voids</span><span className="font-semibold text-rose-700">{formatNaira(report.financialControls?.refundTotal ?? 0)}</span></div>
                <div className="flex justify-between"><span className="text-slate-600">Outstanding Balances</span><span className="font-semibold text-amber-800">{formatNaira(report.financialControls?.outstandingTotal ?? 0)}</span></div>
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <h2 className="text-sm font-bold text-slate-900">Collections by Payment Method</h2>
              <div className="space-y-1.5 text-sm">
                {(report.paymentMethodBreakdown ?? []).map((p) => (
                  <div key={p.method} className="flex justify-between">
                    <span className="text-slate-600">{p.method.replace(/_/g, ' ')}</span>
                    <span className="font-semibold text-slate-900">{formatNaira(p.amount)}</span>
                  </div>
                ))}
                {(report.paymentMethodBreakdown ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No payments recorded in this window.</p>
                )}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <h2 className="text-sm font-bold text-slate-900">Sales by Cashier</h2>
              <div className="space-y-1.5 text-sm">
                {(report.salesByCashier ?? []).map((c) => (
                  <div key={c.cashier} className="flex justify-between">
                    <span className="text-slate-600">{c.cashier} ({c.orders})</span>
                    <span className="font-semibold text-slate-900">{formatNaira(c.revenue)}</span>
                  </div>
                ))}
                {(report.salesByCashier ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No cashier transactions yet.</p>
                )}
              </div>
            </div>
          </div>

          {/* Best-Performing Services & Products */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Best-Performing Treatments &amp; Services</h2>
              <div className="space-y-2">
                {(report.salesByService ?? []).slice(0, 10).map((s) => (
                  <div key={s.name} className="flex justify-between text-sm">
                    <span className="text-slate-700">{s.name} <span className="text-xs text-slate-400">({s.quantity}×)</span></span>
                    <span className="font-semibold text-slate-900">{formatNaira(s.revenue)}</span>
                  </div>
                ))}
                {(report.salesByService ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No service sales recorded in this window.</p>
                )}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Best-Selling Retail Products</h2>
              <div className="space-y-2">
                {(report.salesByProduct ?? []).slice(0, 10).map((p) => (
                  <div key={p.name} className="flex justify-between text-sm">
                    <span className="text-slate-700">{p.name} <span className="text-xs text-slate-400">({p.quantity}×)</span></span>
                    <span className="font-semibold text-slate-900">{formatNaira(p.revenue)}</span>
                  </div>
                ))}
                {(report.salesByProduct ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">No product sales recorded in this window.</p>
                )}
              </div>
            </div>
          </div>

          {/* Shift Variances */}
          {(report.shiftVariances ?? []).length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 overflow-x-auto">
              <h2 className="text-sm font-bold text-slate-900 mb-3">Cashier Shift Reconciliation &amp; Variances</h2>
              <table className="w-full text-xs text-left">
                <thead className="text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3 text-right">Opening</th>
                    <th className="py-2 pr-3 text-right">Cash Sales</th>
                    <th className="py-2 pr-3 text-right">Expected</th>
                    <th className="py-2 pr-3 text-right">Actual</th>
                    <th className="py-2 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.shiftVariances!.map((sh) => (
                    <tr key={sh.id}>
                      <td className="py-2 pr-3">{new Date(sh.openedAt).toLocaleString()}</td>
                      <td className="py-2 pr-3 font-medium">{sh.status}</td>
                      <td className="py-2 pr-3 text-right">{formatNaira(sh.openingCash)}</td>
                      <td className="py-2 pr-3 text-right">{formatNaira(sh.cashSales)}</td>
                      <td className="py-2 pr-3 text-right">{formatNaira(sh.expectedCash)}</td>
                      <td className="py-2 pr-3 text-right">{sh.actualCash != null ? formatNaira(sh.actualCash) : '—'}</td>
                      <td className={`py-2 text-right font-semibold ${!sh.variance || Math.abs(sh.variance) < 0.01 ? 'text-emerald-700' : sh.variance > 0 ? 'text-sky-700' : 'text-rose-700'}`}>
                        {sh.variance != null ? formatNaira(sh.variance) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
