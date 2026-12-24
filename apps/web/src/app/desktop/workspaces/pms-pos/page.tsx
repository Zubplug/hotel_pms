'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Banknote,
  ChefHat,
  Clock,
  CreditCard,
  LayoutDashboard,
  Loader2,
  Printer,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { WorkspacePinLogin } from '@/components/desktop/WorkspacePinLogin';
import { WorkspaceDashboardFrame } from '@/components/desktop/WorkspaceDashboardFrame';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { formatCurrency } from '@/lib/utils';
import { rememberActiveWorkspace } from '@/lib/desktop/workspaces';

export default function PmsPosWorkspacePage() {
  const router = useRouter();
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();

  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [outletName, setOutletName] = useState('Hotel POS Outlet');
  const [outletId, setOutletId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [orders, setOrders] = useState<any[]>([]);
  const [activeOrders, setActiveOrders] = useState<any[]>([]);
  const [salesSummary, setSalesSummary] = useState<any>(null);
  const [shiftInfo, setShiftInfo] = useState<any>(null);
  const [outlets, setOutlets] = useState<any[]>([]);

  // Check if a local desktop operator session is already valid
  useEffect(() => {
    if (sessionStatus === 'authenticated' && session?.user) {
      rememberActiveWorkspace('pms-pos');
      setAuthenticated(true);
    }
  }, [sessionStatus, session]);

  const loadDashboard = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    try {
      const term = await provider.system?.getTerminalStatus?.().catch(() => null);
      const pid = (term as any)?.propertyId || (session?.user as any)?.propertyId || '';
      const oid = (term as any)?.outletId || '';
      const devId = (term as any)?.terminalId || '';
      setPropertyId(pid);
      setOutletId(oid);

      const sessionId =
        typeof window !== 'undefined' ? localStorage.getItem('lodgecore_pos_session_id') || '' : '';

      const [outletsRes, activeRes, ordersRes, salesRes, sessionCtxRes] = await Promise.all([
        pid ? provider.pos.getAuthorizedOutlets(pid, devId).catch(() => null) : Promise.resolve(null),
        provider.pos.getActiveOrders(sessionId, '', 'all', 1, 50).catch(() => null),
        provider.pos.getServerOrders('today', 'all', sessionId || undefined).catch(() => null),
        provider.pos.getServerSales('today', sessionId || undefined).catch(() => null),
        sessionId ? provider.pos.getSessionContext(sessionId).catch(() => null) : Promise.resolve(null),
      ]);

      const authOutlets = outletsRes?.data?.outlets ?? [];
      setOutlets(authOutlets);
      const currentOutlet = authOutlets.find((o: any) => o.id === oid) ?? authOutlets[0];
      if (currentOutlet?.name) setOutletName(currentOutlet.name);

      setActiveOrders(Array.isArray(activeRes?.data) ? activeRes.data : []);
      setOrders(Array.isArray(ordersRes?.data) ? ordersRes.data : []);
      setSalesSummary(salesRes?.data ?? null);
      setShiftInfo(sessionCtxRes?.data ?? null);
    } finally {
      setLoading(false);
    }
  }, [authenticated, provider, session]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const todaySalesFromOrders = orders.reduce((s, o) => {
      const st = String(o?.status || '').toUpperCase();
      if (st === 'VOIDED' || st === 'CANCELLED') return s;
      return s + Number(o?.total ?? o?.totalAmount ?? 0);
    }, 0);
    const totalSales = Number(salesSummary?.totalSales ?? todaySalesFromOrders ?? 0);
    const txCount = Number(salesSummary?.orderCount ?? orders.length ?? 0);
    const unpaidCount = orders.filter((o) => {
      const ps = String(o?.paymentStatus || o?.status || '').toUpperCase();
      return ps === 'UNPAID' || ps === 'OPEN' || ps === 'SUBMITTED' || ps === 'PARTIALLY_PAID';
    }).length;
    const avgTicket = txCount > 0 ? totalSales / txCount : 0;

    const paymentBreakdown: Record<string, number> = {};
    if (salesSummary?.byMethod && typeof salesSummary.byMethod === 'object') {
      for (const [k, v] of Object.entries(salesSummary.byMethod)) {
        paymentBreakdown[k] = Number(v || 0);
      }
    } else {
      for (const o of orders) {
        const payments = Array.isArray(o?.payments) ? o.payments : [];
        for (const p of payments) {
          const m = String(p?.method || 'CASH').toUpperCase();
          paymentBreakdown[m] = (paymentBreakdown[m] || 0) + Number(p?.amount || 0);
        }
      }
    }

    return { totalSales, txCount, unpaidCount, avgTicket, paymentBreakdown };
  }, [orders, salesSummary]);

  const handleLock = async () => {
    try {
      await provider.auth.lock?.();
    } catch {
      // ignore
    }
    setAuthenticated(false);
  };

  if (!authenticated) {
    return (
      <WorkspacePinLogin
        workspaceId="pms-pos"
        onAuthenticated={() => {
          rememberActiveWorkspace('pms-pos');
          setAuthenticated(true);
        }}
      />
    );
  }

  const operatorName = (session?.user as any)?.name || 'POS Operator';
  const operatorRole = (session?.user as any)?.role || 'CASHIER';

  return (
    <WorkspaceDashboardFrame
      workspaceId="pms-pos"
      operatorName={operatorName}
      operatorRole={operatorRole}
      activeNav="dashboard"
      onLock={handleLock}
      navItems={[
        { id: 'dashboard', label: 'POS Dashboard', icon: LayoutDashboard, href: '/desktop/workspaces/pms-pos' },
        { id: 'terminal', label: 'Open POS Terminal', icon: ShoppingBag, href: '/desktop/pos' },
        { id: 'kds', label: 'Kitchen Display', icon: ChefHat, href: '/pos/kds' },
        { id: 'shift', label: 'Shift & Till', icon: Clock, href: '/pos/start-shift' },
        { id: 'settlement', label: 'Settlement', icon: Wallet, href: '/settlement' },
        { id: 'printers', label: 'Printer Settings', icon: Printer, href: '/pos/printer-settings' },
      ]}
      headerExtra={
        <Link
          href="/desktop/pos"
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110"
        >
          <CreditCard className="h-3.5 w-3.5" />
          Launch POS Sales
        </Link>
      }
    >
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        {/* Hero strip */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-indigo-400/25 bg-gradient-to-r from-indigo-500/15 via-violet-500/10 to-transparent p-6">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-300">
              Hotel Point of Sale · Offline Command View
            </p>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white">
              {outletName}
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              {isDesktopMode
                ? 'Reading live local SQLite orders, shifts, and outlet data. Zero internet required.'
                : 'Connected to LodgeCore POS operations.'}
              {propertyId ? ` · Property ${propertyId.slice(0, 8)}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.1]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && localStorage.getItem('lodgecore_pos_session_id')) {
                  localStorage.setItem('lodgecore_pos_return_preserve_operator', '1');
                }
                router.push('/desktop/pos');
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-indigo-500/30 hover:brightness-110"
            >
              Open Full POS Terminal
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* KPI Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Today's Sales", value: formatCurrency(metrics.totalSales), icon: TrendingUp, color: 'text-emerald-300', sub: `${metrics.txCount} transactions` },
            { label: 'Active Orders', value: String(activeOrders.length), icon: Receipt, color: 'text-indigo-300', sub: 'Open tables & checks' },
            { label: 'Unpaid / Open Bills', value: String(metrics.unpaidCount), icon: Banknote, color: 'text-amber-300', sub: 'Pending settlement' },
            { label: 'Average Ticket', value: formatCurrency(metrics.avgTicket), icon: Wallet, color: 'text-violet-300', sub: shiftInfo ? 'Shift open' : 'No active shift' },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 backdrop-blur-sm"
              >
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {kpi.label}
                  </p>
                  <Icon className={`h-4 w-4 ${kpi.color}`} />
                </div>
                <p className="mt-3 text-2xl font-black tracking-tight text-white">{kpi.value}</p>
                <p className="mt-1 text-[11px] text-slate-400">{kpi.sub}</p>
              </div>
            );
          })}
        </section>

        {/* Outlets + Payment Summary + Shift */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Store className="h-4 w-4 text-indigo-300" />
              Authorized Outlets
            </div>
            <div className="mt-4 space-y-2">
              {outlets.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Using provisioned outlet: <span className="font-semibold text-white">{outletName}</span>
                </p>
              ) : (
                outlets.map((o: any) => (
                  <div
                    key={o.id}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs ${
                      o.id === outletId
                        ? 'border-indigo-400/40 bg-indigo-500/12 text-white'
                        : 'border-white/[0.07] bg-white/[0.02] text-slate-300'
                    }`}
                  >
                    <span className="font-semibold">{o.name}</span>
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">{o.type || 'POS'}</span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <CreditCard className="h-4 w-4 text-emerald-300" />
              Payment Summaries
            </div>
            <div className="mt-4 space-y-2.5">
              {Object.keys(metrics.paymentBreakdown).length === 0 ? (
                <p className="text-xs text-slate-400">No settled payments recorded yet today.</p>
              ) : (
                Object.entries(metrics.paymentBreakdown).map(([method, amount]) => (
                  <div key={method} className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2 text-xs">
                    <span className="font-semibold text-slate-300">{method.replace(/_/g, ' ')}</span>
                    <span className="font-bold text-white">{formatCurrency(amount)}</span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              <Clock className="h-4 w-4 text-amber-300" />
              Cashier Shift
            </div>
            {shiftInfo ? (
              <div className="mt-4 space-y-2 text-xs">
                <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  Open Shift
                </p>
                <p className="text-slate-300">
                  Operator: <span className="font-bold text-white">{shiftInfo?.staff?.firstName || operatorName}</span>
                </p>
                <p className="text-slate-400">
                  Outlet: <span className="text-slate-200">{shiftInfo?.outlet?.name || outletName}</span>
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-slate-400">
                  No active cashier shift attached to this terminal yet. Open a shift inside the POS terminal before processing cash orders.
                </p>
                <Link
                  href="/pos/start-shift"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/35 bg-indigo-500/15 px-3 py-2 text-xs font-bold text-indigo-200 hover:bg-indigo-500/25"
                >
                  Open Cashier Shift
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </section>
        </div>

        {/* Recent Transactions */}
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Recent Local Transactions
            </h3>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-indigo-300" />}
          </div>
          {orders.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-400">
              No transactions recorded yet today. Launch the POS terminal to start selling offline.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.06] bg-black/20 text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Order</th>
                    <th className="px-4 py-2.5">Guest / Table</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {orders.slice(0, 12).map((o: any) => (
                    <tr key={o.id} className="hover:bg-white/[0.03]">
                      <td className="px-4 py-2.5 font-mono font-semibold text-white">
                        {o.orderNumber || String(o.id).slice(0, 8)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">
                        {o.tableName || o.displayName || o.guestName || 'Walk-In'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200">
                          {o.paymentStatus || o.status || 'OPEN'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-white">
                        {formatCurrency(Number(o.total ?? o.totalAmount ?? 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </WorkspaceDashboardFrame>
  );
}
