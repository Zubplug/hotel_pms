'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CalendarDays,
  Clock,
  CreditCard,
  Flower2,
  Gift,
  LayoutDashboard,
  Loader2,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import { WorkspacePinLogin } from '@/components/desktop/WorkspacePinLogin';
import { WorkspaceDashboardFrame } from '@/components/desktop/WorkspaceDashboardFrame';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { formatCurrency } from '@/lib/utils';
import { rememberActiveWorkspace } from '@/lib/desktop/workspaces';
import {
  extractDesktopCapabilities,
  resolveSpaDesktopPostLoginRoute,
} from '@/lib/spa/workspace-access';

export default function SpaPosWorkspacePage() {
  const router = useRouter();
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: session, status: sessionStatus } = useLodgeCoreSession();

  const [authenticated, setAuthenticated] = useState(false);
  const [nextRoute, setNextRoute] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [locationId, setLocationId] = useState('');
  const [locationName, setLocationName] = useState('Spa & Wellness Desk');
  const [operatingMode, setOperatingMode] = useState<'STANDALONE' | 'HOTEL_INTEGRATED'>('STANDALONE');
  const [services, setServices] = useState<any[]>([]);
  const [retailProducts, setRetailProducts] = useState<any[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [therapists, setTherapists] = useState<any[]>([]);
  const [activeShift, setActiveShift] = useState<{ status: string; cashierName: string; openingCash: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && next.startsWith('/')) {
      setNextRoute(next);
    }
  }, []);

  useEffect(() => {
    if (sessionStatus === 'authenticated' && session?.user) {
      const targetDesk = nextRoute?.startsWith('/spa-desk') || nextRoute?.startsWith('/spa/calendar');
      rememberActiveWorkspace(targetDesk ? 'spa-reception' : 'spa-pos');
      if (nextRoute) {
        router.push(nextRoute);
      } else {
        setAuthenticated(true);
      }
    }
  }, [sessionStatus, session, nextRoute, router]);

  const loadDashboard = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    try {
      const [wsRes, snapRes] = await Promise.all([
        provider.spa.getPosWorkspace({}).catch(() => null),
        provider.spa.getSnapshot({}).catch(() => null),
      ]);
      const ws = wsRes?.data ?? {};
      const snap = snapRes?.data ?? {};
      const locId = ws?.location?.id || snap?.defaultLocationId || '';
      setLocationId(locId);
      setLocationName(ws?.location?.name || snap?.locations?.[0]?.name || 'Spa & Wellness Desk');
      setOperatingMode(ws?.operatingMode || snap?.operatingMode || 'STANDALONE');
      setServices(Array.isArray(ws?.services) ? ws.services : []);
      setRetailProducts(Array.isArray(ws?.retailProducts) ? ws.retailProducts : []);
      setAppointments(Array.isArray(ws?.appointments) ? ws.appointments : Array.isArray(snap?.appointments) ? snap.appointments : []);
      setRecentOrders(Array.isArray(ws?.recentOrders) ? ws.recentOrders : []);
      setTherapists(Array.isArray(snap?.therapists) ? snap.therapists : []);
      const shiftRes = await provider.spa.getShiftOverview({ spaLocationId: locId || null }).catch(() => null);
      setActiveShift(shiftRes?.data?.activeShift ?? null);
    } finally {
      setLoading(false);
    }
  }, [authenticated, provider.spa]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const activeOrders = recentOrders.filter((o) => String(o?.status || '').toUpperCase() !== 'VOIDED');
    const todayOrders = activeOrders.filter((o) => String(o?.createdAt || '').slice(0, 10) === todayKey);
    const source = todayOrders.length > 0 ? todayOrders : activeOrders.slice(0, 20);

    let spaSales = 0;
    let treatmentsSold = 0;
    let productsSold = 0;
    let walkIns = 0;

    for (const o of source) {
      spaSales += Number(o?.total ?? 0);
      if (!o?.appointmentId) walkIns++;
      for (const item of Array.isArray(o?.items) ? o.items : []) {
        const qty = Number(item?.quantity ?? 1);
        if (String(item?.kind || '').toUpperCase() === 'RETAIL') {
          productsSold += qty;
        } else {
          treatmentsSold += qty;
        }
      }
    }

    const openTx = activeOrders.filter((o) => {
      const ps = String(o?.paymentStatus || '').toUpperCase();
      return ps === 'UNPAID' || ps === 'PARTIALLY_PAID';
    }).length;

    return {
      spaSales,
      treatmentsSold,
      productsSold,
      walkIns,
      openTx,
      todayOrderCount: todayOrders.length,
    };
  }, [recentOrders]);

  const handleLock = async () => {
    try {
      await provider.auth.lock?.();
    } catch {
      // ignore
    }
    setAuthenticated(false);
  };

  if (!authenticated) {
    const isReceptionPin = Boolean(
      nextRoute?.startsWith('/spa-desk') || nextRoute?.startsWith('/spa/calendar'),
    );
    return (
      <WorkspacePinLogin
        workspaceId={isReceptionPin ? 'spa-reception' : 'spa-pos'}
        onAuthenticated={async (staff) => {
          if (nextRoute) {
            rememberActiveWorkspace(isReceptionPin ? 'spa-reception' : 'spa-pos');
            router.push(nextRoute);
            return;
          }
          let rawSession: unknown = null;
          try {
            const sessionRes = await provider.auth.getSession();
            const parsed =
              typeof sessionRes === 'string' ? JSON.parse(sessionRes) : sessionRes;
            rawSession = parsed?.data || parsed;
          } catch {
            rawSession = null;
          }
          const s = (rawSession && typeof rawSession === 'object'
            ? (rawSession as Record<string, unknown>)
            : {}) as Record<string, unknown>;
          const role = String(
            s.role || s.Role || staff?.role || staff?.position || '',
          );
          const capabilities = extractDesktopCapabilities(rawSession);
          const target = resolveSpaDesktopPostLoginRoute({
            role,
            capabilities,
            terminalWorkspace: isReceptionPin ? 'spa-reception' : 'spa-pos',
          });
          rememberActiveWorkspace(target.workspaceId);
          router.push(target.href);
        }}
      />
    );
  }

  const operatorName = (session?.user as any)?.name || 'Spa Cashier';
  const operatorRole = (session?.user as any)?.role || 'SPA_CASHIER';

  return (
    <WorkspaceDashboardFrame
      workspaceId="spa-pos"
      operatorName={operatorName}
      operatorRole={operatorRole}
      activeNav="dashboard"
      onLock={handleLock}
      navItems={[
        { id: 'dashboard', label: 'Spa POS Dashboard', icon: LayoutDashboard, href: '/desktop/workspaces/spa-pos' },
        { id: 'pos', label: 'Open Spa POS', icon: CreditCard, href: '/spa-pos' },
        { id: 'register', label: 'POS Register', icon: ShoppingBag, href: '/spa-pos/register' },
        { id: 'desk', label: 'Reception Desk', icon: CalendarDays, href: '/spa-desk' },
        { id: 'services', label: 'Treatments', icon: Sparkles, href: '/spa/services' },
        { id: 'inventory', label: 'Retail & Stock', icon: Package, href: '/spa/inventory' },
        { id: 'loyalty', label: 'Rewards & Loyalty', icon: Gift, href: '/spa/loyalty' },
        { id: 'customers', label: 'Customers', icon: Users, href: '/spa-pos/customers' },
      ]}
      headerExtra={
        <Link
          href="/spa-pos/register"
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg shadow-rose-500/25 transition hover:brightness-110"
        >
          <Flower2 className="h-3.5 w-3.5" />
          Launch Spa POS
        </Link>
      }
    >
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        {/* Luxury Spa Header */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-rose-400/25 bg-gradient-to-r from-rose-500/15 via-amber-500/8 to-transparent p-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200">
                <WifiOff className="h-3 w-3" />
                Independent Offline Engine
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                {operatingMode === 'HOTEL_INTEGRATED' ? 'Hotel + Spa Mode' : 'Standalone Spa Mode'}
              </span>
            </div>
            <h2 className="mt-2 text-2xl font-black tracking-tight text-white">
              {locationName}
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              Local catalog loaded: {services.length} services · {retailProducts.length} retail items · {therapists.length} specialists.
              {isDesktopMode ? ' All sales persist locally via SQLite outbox.' : ''}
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
              onClick={() => router.push('/spa-pos/register')}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-rose-500/30 hover:brightness-110"
            >
              Open Spa POS Terminal
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* Spa KPI Row */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Spa Sales', value: formatCurrency(metrics.spaSales), icon: TrendingUp, color: 'text-rose-300', sub: `${metrics.todayOrderCount} orders today` },
            { label: 'Treatments Sold', value: String(metrics.treatmentsSold), icon: Sparkles, color: 'text-amber-300', sub: `${services.length} catalog services` },
            { label: 'Retail Products Sold', value: String(metrics.productsSold), icon: Package, color: 'text-emerald-300', sub: `${retailProducts.length} stock SKUs` },
            { label: "Today's Appointments", value: String(appointments.length), icon: CalendarDays, color: 'text-fuchsia-300', sub: `${metrics.walkIns} walk-ins · ${metrics.openTx} unpaid` },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div key={kpi.label} className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{kpi.label}</p>
                  <Icon className={`h-4 w-4 ${kpi.color}`} />
                </div>
                <p className="mt-3 text-2xl font-black tracking-tight text-white">{kpi.value}</p>
                <p className="mt-1 text-[11px] text-slate-400">{kpi.sub}</p>
              </div>
            );
          })}
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Unpaid / Today's appointments queue */}
          <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 lg:col-span-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <CalendarDays className="h-4 w-4 text-rose-300" />
                Appointments Ready for Checkout
              </div>
              <Link href="/spa-pos/register" className="text-[11px] font-bold text-rose-300 hover:underline">
                Open POS →
              </Link>
            </div>
            <div className="mt-4 space-y-2">
              {appointments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-slate-400">
                  No pending appointments awaiting checkout in the local snapshot. Walk-in sales can be processed immediately in Spa POS.
                </p>
              ) : (
                appointments.slice(0, 6).map((a: any) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-4 py-2.5 text-xs">
                    <div>
                      <p className="font-bold text-white">{a.customerName || 'Guest'}</p>
                      <p className="text-[11px] text-slate-400">
                        {a.bookingRef || String(a.id).slice(0, 8)} · {a.status}
                      </p>
                    </div>
                    <Link
                      href={`/spa-pos/register?appointmentId=${encodeURIComponent(a.id)}`}
                      className="rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/25"
                    >
                      Checkout
                    </Link>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Therapist Activity + Local Cashier Shift */}
          <div className="space-y-4">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <Clock className="h-4 w-4 text-amber-300" />
                Cashier Shift
              </div>
              {activeShift && activeShift.status === 'OPEN' ? (
                <div className="mt-3 space-y-1.5 text-xs">
                  <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                    Open Shift (SQLite)
                  </span>
                  <p className="text-slate-300">
                    Cashier: <span className="font-bold text-white">{activeShift.cashierName}</span>
                  </p>
                  <p className="text-slate-400">
                    Opening Cash: <span className="text-slate-200">{formatCurrency(activeShift.openingCash)}</span>
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-400">
                  No Spa shift open yet{locationId ? ` for ${locationName}` : ''}. Open a shift directly inside Spa POS.
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <UserCheck className="h-4 w-4 text-fuchsia-300" />
                Therapists &amp; Specialists
              </div>
              <div className="mt-3 space-y-2">
                {therapists.length === 0 ? (
                  <p className="text-xs text-slate-400">No specialists cached locally yet.</p>
                ) : (
                  therapists.slice(0, 5).map((t: any) => (
                    <div key={t.id} className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">{t.displayName || t.name || 'Specialist'}</span>
                      <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-300">
                        {t.isActive === false ? 'Off' : 'Active'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>

        {/* Recent local orders */}
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Recent Spa Transactions (Local Cache)
            </h3>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-rose-300" />}
          </div>
          {recentOrders.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-400">
              No Spa sales recorded locally yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.06] bg-black/20 text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Receipt</th>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {recentOrders.slice(0, 10).map((o: any) => (
                    <tr key={o.id} className="hover:bg-white/[0.03]">
                      <td className="px-4 py-2.5 font-mono font-semibold text-white">
                        {o.orderNumber || String(o.id).slice(0, 8)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{o.displayName || 'Walk-In Guest'}</td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200">
                          {o.paymentStatus || o.status || 'CLOSED'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-white">
                        {formatCurrency(Number(o.total ?? 0))}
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
