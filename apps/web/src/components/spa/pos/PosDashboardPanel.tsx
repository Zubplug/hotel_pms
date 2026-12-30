'use client';

import React from 'react';
import Link from 'next/link';
import {
  BarChart3,
  CalendarCheck2,
  CreditCard,
  Package,
  Receipt,
  Sparkles,
  TrendingUp,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { formatNaira } from '@/lib/spa/phase2-types';
import { useSpaShellRoutes } from '@/lib/spa/useSpaShellRoutes';
import type { ActiveShiftInfo, PosMetrics } from './types';

export function PosDashboardPanel({
  metrics,
  activeShift,
  appointmentsCount,
  onOpenShift,
  onGoToOrders,
}: {
  metrics: PosMetrics;
  activeShift: ActiveShiftInfo | null;
  appointmentsCount: number;
  onOpenShift: () => void;
  onGoToOrders: () => void;
}) {
  const { isAdminShell } = useSpaShellRoutes();
  const breakdownEntries = Object.entries(metrics.paymentMethodBreakdown || {}).sort(
    (a, b) => b[1] - a[1],
  );
  const maxMethodVal = breakdownEntries.length > 0 ? Math.max(...breakdownEntries.map((e) => e[1])) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-white">Today&apos;s Spa POS Overview</h2>
          <p className="text-xs text-slate-400">Live figures calculated directly from authorized Spa orders.</p>
        </div>
        {isAdminShell && (
          <Link
            href="/spa/reports"
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-400/35 bg-teal-500/10 px-3.5 py-2 text-xs font-semibold text-teal-200 hover:bg-teal-500/20"
          >
            <BarChart3 className="h-3.5 w-3.5" /> Full Analytics &amp; Reports
          </Link>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-teal-500/30 bg-gradient-to-br from-teal-500/15 to-[#0c1726] p-4">
          <div className="flex items-center justify-between text-xs text-teal-200">
            <span>Today&apos;s Sales</span>
            <TrendingUp className="h-4 w-4" />
          </div>
          <div className="mt-2 text-xl font-bold text-white">{formatNaira(metrics.todaySales)}</div>
          <div className="mt-1 text-[11px] text-teal-200/80">{metrics.transactionCount} transaction(s)</div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#0c1726] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Avg Transaction</span>
            <Receipt className="h-4 w-4 text-[#d4a853]" />
          </div>
          <div className="mt-2 text-xl font-bold text-[#e5c176]">{formatNaira(metrics.avgTicket)}</div>
          <div className="mt-1 text-[11px] text-slate-400">
            {metrics.walkInCount} walk-in · {metrics.appointmentCount} booked
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#0c1726] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Services / Products</span>
            <Sparkles className="h-4 w-4 text-teal-300" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold text-white">{metrics.servicesSold}</span>
            <span className="text-xs text-slate-500">/</span>
            <span className="text-xl font-bold text-indigo-300">{metrics.productsSold}</span>
          </div>
          <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400">
            <Package className="h-3 w-3" /> Treatments vs Retail units
          </div>
        </div>

        <button
          type="button"
          onClick={onGoToOrders}
          className="rounded-2xl border border-amber-500/25 bg-[#0c1726] p-4 text-left hover:border-amber-400/50 transition"
        >
          <div className="flex items-center justify-between text-xs text-amber-200">
            <span>Outstanding</span>
            <Wallet className="h-4 w-4" />
          </div>
          <div className="mt-2 text-xl font-bold text-amber-300">{formatNaira(metrics.outstandingBalances)}</div>
          <div className="mt-1 text-[11px] text-slate-400">
            {metrics.unpaidCount} unpaid/partial order(s)
          </div>
        </button>
      </div>

      {/* Shift & Payment Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-white/[0.08] bg-[#0c1726] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <UserCheck className="h-4 w-4 text-teal-400" /> Active Shift Status
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                activeShift
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                  : 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
              }`}
            >
              {activeShift ? 'SHIFT OPEN' : 'NO ACTIVE SHIFT'}
            </span>
          </div>

          {activeShift ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-[#060d17] p-3">
                <div className="text-slate-400">Cashier</div>
                <div className="mt-0.5 font-semibold text-white">{activeShift.cashierName}</div>
              </div>
              <div className="rounded-xl bg-[#060d17] p-3">
                <div className="text-slate-400">Expected Cash</div>
                <div className="mt-0.5 font-bold text-teal-300">{formatNaira(activeShift.expectedCash)}</div>
              </div>
              <div className="rounded-xl bg-[#060d17] p-3">
                <div className="text-slate-400">Opening Float</div>
                <div className="mt-0.5 font-semibold text-white">{formatNaira(activeShift.openingCash)}</div>
              </div>
              <div className="rounded-xl bg-[#060d17] p-3">
                <div className="text-slate-400">Unbilled Appointments</div>
                <div className="mt-0.5 inline-flex items-center gap-1 font-semibold text-amber-300">
                  <CalendarCheck2 className="h-3.5 w-3.5" /> {appointmentsCount}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Open a cashier shift to declare your starting float and track cash drawer reconciliation.
            </p>
          )}

          <button
            type="button"
            onClick={onOpenShift}
            className="w-full rounded-xl border border-teal-400/35 bg-teal-500/15 py-2.5 text-xs font-bold text-teal-200 hover:bg-teal-500/25"
          >
            {activeShift ? 'Manage Drawer / Close Shift' : 'Open Cashier Shift'}
          </button>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#0c1726] p-5 space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <CreditCard className="h-4 w-4 text-[#d4a853]" /> Payment Method Breakdown
          </h3>
          {breakdownEntries.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No completed payments recorded today yet.
            </div>
          ) : (
            <div className="space-y-3">
              {breakdownEntries.map(([method, amt]) => {
                const pct = Math.max(4, Math.round((amt / maxMethodVal) * 100));
                return (
                  <div key={method} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">{method.replace(/_/g, ' ')}</span>
                      <span className="font-bold text-white">{formatNaira(amt)}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#060d17]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-teal-500 to-[#d4a853]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
