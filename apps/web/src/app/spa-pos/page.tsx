'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Banknote,
  Clock,
  CreditCard,
  Landmark,
  PauseCircle,
  Printer,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Search,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { resolveSpaWorkspaceAccess } from '@/lib/spa/workspace-access';
import { CombinedTerminalDashboard } from '@/components/spa/workspaces/CombinedTerminalDashboard';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { PosReceiptModal } from '@/components/spa/pos/PosReceiptModal';
import { PosWalkInGuestModal } from '@/components/spa/pos/PosWalkInGuestModal';
import type {
  ActiveShiftInfo,
  HeldTransaction,
  PosPropertyInfo,
  RecentOrderRow,
  UnpaidAppointmentRow,
} from '@/components/spa/pos/types';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

function readHeldCartsCount(locationId: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(`lodgecore_spa_pos_held_${locationId || 'default'}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as HeldTransaction[];
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export default function SpaPosEntryPage() {
  const { data: session } = useLodgeCoreSession();
  const access = useMemo(
    () => resolveSpaWorkspaceAccess(session?.user as any),
    [session?.user],
  );
  if (access.isCombinedDeskAndPos) {
    return <CombinedTerminalDashboard />;
  }
  return <SpaPosCashierDashboardView />;
}

function SpaPosCashierDashboardView() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [loading, setLoading] = useState(true);
  const [locationId, setLocationId] = useState('');
  const [locationName, setLocationName] = useState('Spa Terminal');
  const [property, setProperty] = useState<PosPropertyInfo | null>(null);
  const [appointments, setAppointments] = useState<UnpaidAppointmentRow[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrderRow[]>([]);
  const [activeShift, setActiveShift] = useState<ActiveShiftInfo | null>(null);
  const [heldCount, setHeldCount] = useState(0);
  const [receiptOrder, setReceiptOrder] = useState<RecentOrderRow | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [checkoutSearch, setCheckoutSearch] = useState('');

  const [hasLoaded, setHasLoaded] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    const cacheKey = 'spa_pos_dashboard';
    type DashboardCache = {
      locationId: string;
      locationName: string;
      property: PosPropertyInfo | null;
      appointments: UnpaidAppointmentRow[];
      recentOrders: RecentOrderRow[];
      activeShift: ActiveShiftInfo | null;
    };
    const cached = !silent ? getSpaViewCache<DashboardCache>(cacheKey) : null;
    if (cached) {
      setLocationId(cached.locationId);
      setLocationName(cached.locationName);
      setProperty(cached.property);
      setAppointments(cached.appointments);
      setRecentOrders(cached.recentOrders);
      setActiveShift(cached.activeShift);
      setHeldCount(readHeldCartsCount(cached.locationId));
      setHasLoaded(true);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const [wsRes, shiftRes] = await Promise.all([
        provider.spa.getPosWorkspace({}),
        provider.spa.getShiftOverview({}).catch(() => ({ data: null, error: null })),
      ]);
      if (wsRes.error) {
        if (!silent && !cached) toast.error(wsRes.error);
        return;
      }
      const ws = wsRes.data ?? {};
      const locId = ws.location?.id || '';
      const locName = ws.location?.name || 'Spa Terminal';
      const prop = ws.property ?? null;
      const appts = Array.isArray(ws.appointments) ? ws.appointments : [];
      const orders = Array.isArray(ws.recentOrders) ? ws.recentOrders : [];
      const nextShift =
        shiftRes?.data && !shiftRes.error ? (shiftRes.data.activeShift ?? null) : null;

      setLocationId(locId);
      setLocationName(locName);
      setProperty(prop);
      setAppointments(appts);
      setRecentOrders(orders);
      setHeldCount(readHeldCartsCount(locId));
      if (shiftRes?.data && !shiftRes.error) {
        setActiveShift(nextShift);
      }
      setHasLoaded(true);
      setSpaViewCache<DashboardCache>(cacheKey, {
        locationId: locId,
        locationName: locName,
        property: prop,
        appointments: appts,
        recentOrders: orders,
        activeShift: shiftRes?.data && !shiftRes.error ? nextShift : (cached?.activeShift ?? null),
      });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [provider.spa]);

  useSpaPageLoading(loading && !hasLoaded);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const active = recentOrders.filter((o) => String(o.status || '').toUpperCase() !== 'VOIDED');
    const todayOrders = active.filter((o) => String(o.createdAt || '').slice(0, 10) === todayKey);

    let todaySales = 0;
    let cashTotal = 0;
    let cardTotal = 0;
    let transferTotal = 0;
    let completedCount = 0;
    let unpaidCount = 0;
    let outstanding = 0;

    for (const o of todayOrders) {
      const total = Number(o.total || 0);
      todaySales += total;
      const confirmed = (o.payments ?? []).filter((p) => {
        const st = String(p.status || '').toUpperCase();
        return st === 'CONFIRMED' || st === 'PAID';
      });
      let paid = 0;
      for (const p of confirmed) {
        const amt = Number(p.amount || 0);
        paid += amt;
        const m = String(p.method || '').toUpperCase();
        if (m === 'CASH') cashTotal += amt;
        else if (m === 'BANK_TRANSFER' || m === 'TRANSFER') transferTotal += amt;
        else if (m === 'POS' || m === 'CARD' || m === 'MOBILE_PAYMENT') cardTotal += amt;
      }
      const due = Math.max(0, total - paid);
      if (due > 0.5 || ['UNPAID', 'PARTIALLY_PAID'].includes(String(o.paymentStatus || '').toUpperCase())) {
        unpaidCount++;
        outstanding += due;
      } else {
        completedCount++;
      }
    }

    const allUnpaid = active.filter((o) =>
      ['UNPAID', 'PARTIALLY_PAID'].includes(String(o.paymentStatus || '').toUpperCase()),
    );

    return {
      todaySales,
      cashTotal,
      cardTotal,
      transferTotal,
      completedCount,
      unpaidCount: Math.max(unpaidCount, allUnpaid.length),
      outstanding,
      todayOrderCount: todayOrders.length,
    };
  }, [recentOrders]);

  const filteredAppointments = useMemo(() => {
    const q = checkoutSearch.trim().toLowerCase();
    if (!q) return appointments;
    return appointments.filter((app) => {
      const name = String(app.customerName || '').toLowerCase();
      const num = String(app.appointmentNumber || '').toLowerCase();
      const items = (app.items ?? []).map((i) => i.serviceNameSnapshot || i.service?.name || '').join(' ').toLowerCase();
      return name.includes(q) || num.includes(q) || items.includes(q);
    });
  }, [appointments, checkoutSearch]);

  const shiftOpen = Boolean(activeShift && String(activeShift.status || '').toUpperCase() === 'OPEN');

  if (loading && !hasLoaded) {
    return (
      <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Cashier Workspace"
        title={locationName}
        description="Process treatment & retail sales, manage cash drawer shifts, resume held carts, and collect pending balances."
        badges={
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              shiftOpen
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${shiftOpen ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {shiftOpen ? 'Shift Open' : 'Shift Closed'}
          </span>
        }
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => setWalkInOpen(true)}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.11] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-100 transition hover:bg-white/[0.09]"
            >
              <UserPlus className="h-3.5 w-3.5 text-emerald-300" />
              <span>Add Guest</span>
            </button>
            <Link
              href={shiftOpen ? '/spa-pos/register' : '/spa-pos/shift'}
              className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-5 text-xs font-bold shadow-lg transition sm:flex-none ${
                shiftOpen
                  ? 'bg-gradient-to-r from-emerald-400 to-teal-500 text-[#041410] shadow-emerald-500/20 hover:brightness-105'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              }`}
            >
              {shiftOpen ? (
                <>
                  <ScanBarcode className="h-4 w-4 shrink-0" />
                  <span>Open Register</span>
                </>
              ) : (
                <>
                  <Wallet className="h-4 w-4 shrink-0" />
                  <span>Open Shift</span>
                </>
              )}
            </Link>
          </div>
        }
      />

      {/* Shift Control Banner */}
      {!shiftOpen && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/[0.09] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-200">
              No active cashier shift — checkout is paused
            </p>
            <p className="mt-0.5 text-xs text-amber-100/75">
              Open your drawer with your starting float to begin processing payments, split tenders, and printing new receipts.
            </p>
          </div>
          <Link
            href="/spa-pos/shift"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            <Wallet className="h-3.5 w-3.5" />
            Open Cashier Shift
          </Link>
        </div>
      )}

      {/* Quick Cashier Actions — dynamically adapts to shift state */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <Link
          href="/spa-pos/register"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/[0.11] px-3 py-3 text-center text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
        >
          <ScanBarcode className="h-4 w-4 shrink-0" />
          <span className="truncate">Open Register</span>
        </Link>
        <Link
          href="/spa-pos/orders?tab=HELD"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-amber-400/30 bg-amber-500/[0.09] px-3 py-3 text-center text-xs font-semibold text-amber-200 transition hover:bg-amber-500/15"
        >
          <PauseCircle className="h-4 w-4 shrink-0" />
          <span className="truncate">{heldCount > 0 ? `Resume Cart (${heldCount})` : 'Held Carts'}</span>
        </Link>
        <Link
          href="/spa-pos/orders"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.1] bg-[#0c1624] px-3 py-3 text-center text-xs font-semibold text-slate-100 transition hover:border-white/[0.2]"
        >
          <Receipt className="h-4 w-4 shrink-0" />
          <span className="truncate">Orders &amp; Bills</span>
        </Link>
        <Link
          href="/spa-pos/customers"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-sky-400/30 bg-sky-500/[0.09] px-3 py-3 text-center text-xs font-semibold text-sky-200 transition hover:bg-sky-500/15"
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="truncate">Find Customer</span>
        </Link>
        <button
          type="button"
          onClick={() => setWalkInOpen(true)}
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.1] bg-[#0c1624] px-3 py-3 text-center text-xs font-semibold text-slate-100 transition hover:border-white/[0.2]"
        >
          <UserPlus className="h-4 w-4 shrink-0 text-teal-300" />
          <span className="truncate">Register Guest</span>
        </button>
        {shiftOpen ? (
          <Link
            href="/spa-pos/shift?action=close"
            className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-amber-400/35 bg-amber-500/[0.1] px-3 py-3 text-center text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
          >
            <Clock className="h-4 w-4 shrink-0" />
            <span className="truncate">Close Shift</span>
          </Link>
        ) : (
          <Link
            href="/spa-pos/shift"
            className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-rose-400/35 bg-rose-500/[0.1] px-3 py-3 text-center text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
          >
            <Wallet className="h-4 w-4 shrink-0" />
            <span className="truncate">Open Shift</span>
          </Link>
        )}
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Today's Sales"
          value={loading ? '—' : formatNaira(metrics.todaySales)}
          sublabel={`${metrics.todayOrderCount} order(s) · ${metrics.completedCount} paid`}
          icon={TrendingUp}
          tone="teal"
          href="/spa-pos/orders"
        />
        <SpaKpiCard
          label="Cash Collected"
          value={loading ? '—' : formatNaira(metrics.cashTotal)}
          sublabel={shiftOpen ? 'Synced to open drawer' : 'No shift open'}
          icon={Banknote}
          tone="gold"
          href="/spa-pos/shift"
        />
        <SpaKpiCard
          label="Card / POS Terminal"
          value={loading ? '—' : formatNaira(metrics.cardTotal)}
          sublabel={`Transfers: ${formatNaira(metrics.transferTotal)}`}
          icon={CreditCard}
          tone="sky"
        />
        <SpaKpiCard
          label="Outstanding"
          value={loading ? '—' : formatNaira(metrics.outstanding)}
          sublabel={`${metrics.unpaidCount} unpaid · ${heldCount} held`}
          icon={Wallet}
          tone="amber"
          href="/spa-pos/orders?tab=UNPAID"
        />
      </div>

      {/* Checkout Queue + Shift Drawer */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SpaSectionCard
          title={`Ready for Checkout (${filteredAppointments.length})`}
          subtitle="Appointments handed over from Reception — load straight into the register with zero duplicate charges."
          icon={Clock}
          className="lg:col-span-2"
          action={
            <Link
              href="/spa-pos/register"
              className="text-xs font-semibold text-emerald-300 hover:underline"
            >
              Open Register →
            </Link>
          }
        >
          {appointments.length > 0 && (
            <div className="relative mb-3 w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={checkoutSearch}
                onChange={(e) => setCheckoutSearch(e.target.value)}
                placeholder="Search guest, order #, or service…"
                className="h-8 w-full rounded-xl border border-white/[0.08] bg-[#08111e] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none"
              />
            </div>
          )}

          {filteredAppointments.length === 0 ? (
            <SpaEmptyState
              compact
              icon={ScanBarcode}
              title={checkoutSearch ? 'No matching appointments' : 'No pending appointments awaiting checkout'}
              description="Walk-in treatments, retail products, packages, and memberships can be sold directly from the Register."
              action={
                <Link
                  href={shiftOpen ? '/spa-pos/register' : '/spa-pos/shift'}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                    shiftOpen
                      ? 'bg-emerald-500 text-[#041410] hover:bg-emerald-400'
                      : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  }`}
                >
                  {shiftOpen ? 'Start Walk-in Sale' : 'Open Shift First'}
                </Link>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {filteredAppointments.slice(0, 8).map((app) => {
                const total = app.items.reduce(
                  (sum, it) => sum + Number(it.unitPrice ?? it.price ?? it.service?.price ?? 0),
                  Number(app.deliveryFee ?? 0),
                );
                return (
                  <div
                    key={app.id}
                    className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 transition hover:border-white/[0.14] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="min-w-0 truncate text-sm font-semibold text-white">
                          {app.customerName || 'Guest'}
                        </p>
                        {app.appointmentNumber && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                            {app.appointmentNumber}
                          </span>
                        )}
                        <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
                          {app.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-400">
                        {app.items
                          .map((i) => i.serviceNameSnapshot || i.service?.name || 'Service')
                          .join(', ')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                      <span className="text-sm font-bold tabular-nums text-[#e5c176]">
                        {formatNaira(total)}
                      </span>
                      {shiftOpen ? (
                        <Link
                          href={`/spa-pos/register?appointmentId=${encodeURIComponent(app.id)}`}
                          className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-[#041410] transition hover:bg-emerald-400"
                        >
                          Checkout
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      ) : (
                        <Link
                          href="/spa-pos/shift"
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                        >
                          Open Shift
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SpaSectionCard>

        {/* Right Column: Active Shift + Tender Summary */}
        <div className="min-w-0 space-y-4">
          <SpaSectionCard
            title="Active Shift Drawer"
            icon={Wallet}
            action={
              <Link
                href="/spa-pos/shift"
                className="text-xs font-semibold text-teal-300 hover:underline"
              >
                Open →
              </Link>
            }
          >
            {shiftOpen && activeShift ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Shift Open
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {activeShift.businessDate}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                  <div>
                    <p className="text-[10px] text-slate-500">Opening Float</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-white">
                      {formatNaira(activeShift.openingCash)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">Expected Cash</p>
                    <p className="mt-0.5 font-bold tabular-nums text-emerald-300">
                      {formatNaira(activeShift.expectedCash)}
                    </p>
                  </div>
                </div>
                <p className="truncate text-[11px] text-slate-400">
                  Cashier: <strong className="text-slate-200">{activeShift.cashierName}</strong>
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/spa-pos/shift"
                    className="inline-flex h-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] text-xs font-semibold text-slate-200 hover:bg-white/[0.09]"
                  >
                    Cash In / Out
                  </Link>
                  <Link
                    href="/spa-pos/shift?action=close"
                    className="inline-flex h-9 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    Close Shift
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                  No Open Shift
                </span>
                <p className="text-slate-400">
                  Open a cashier shift to record your starting float and track cash drawer variance accurately.
                </p>
                <Link
                  href="/spa-pos/shift"
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  Open Cashier Shift
                </Link>
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard title="Payment Tenders Today" icon={Landmark}>
            <div className="space-y-2.5 text-xs">
              {[
                { label: 'Cash', value: metrics.cashTotal, color: 'bg-emerald-400' },
                { label: 'Card / POS', value: metrics.cardTotal, color: 'bg-sky-400' },
                { label: 'Bank Transfer', value: metrics.transferTotal, color: 'bg-[#d4a853]' },
              ].map((row) => {
                const pct =
                  metrics.todaySales > 0
                    ? Math.min(100, Math.round((row.value / metrics.todaySales) * 100))
                    : 0;
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-300">{row.label}</span>
                      <span className="font-semibold tabular-nums text-white">
                        {formatNaira(row.value)}{' '}
                        <span className="text-[10px] font-normal text-slate-500">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className={`h-full rounded-full ${row.color}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </SpaSectionCard>
        </div>
      </div>

      {/* Recent Transactions */}
      <SpaSectionCard
        title="Recent Transactions"
        subtitle="Tap any printer icon to view, print, or share a customer receipt."
        icon={Receipt}
        action={
          <Link
            href="/spa-pos/orders"
            className="text-xs font-semibold text-emerald-300 hover:underline"
          >
            All Orders →
          </Link>
        }
      >
        {recentOrders.length === 0 ? (
          <SpaEmptyState
            compact
            icon={Receipt}
            title="No transactions yet today"
            description="Completed sales will appear here automatically."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="pb-2.5 pr-3">Order #</th>
                  <th className="pb-2.5 pr-3">Customer</th>
                  <th className="pb-2.5 pr-3">Time</th>
                  <th className="pb-2.5 pr-3">Status</th>
                  <th className="pb-2.5 pr-3 text-right">Total</th>
                  <th className="pb-2.5 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {recentOrders.slice(0, 10).map((o) => {
                  const ps = String(o.paymentStatus || o.status || 'PAID').toUpperCase();
                  const badgeTone =
                    ps === 'PAID'
                      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                      : ps === 'REFUNDED' || ps === 'VOIDED'
                        ? 'border-rose-400/30 bg-rose-500/10 text-rose-300'
                        : 'border-amber-400/30 bg-amber-500/10 text-amber-200';
                  return (
                    <tr key={o.id} className="hover:bg-white/[0.025]">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-white">
                        {o.orderNumber}
                      </td>
                      <td className="max-w-[160px] truncate py-2.5 pr-3 text-slate-300">
                        {o.displayName || 'Walk-In Guest'}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-400">
                        {new Date(o.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeTone}`}
                        >
                          {ps.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-bold tabular-nums text-white">
                        {formatNaira(Number(o.total || 0))}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setReceiptOrder(o)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-300 hover:bg-white/[0.1] hover:text-white"
                          title="Print / View Receipt"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SpaSectionCard>

      <PosWalkInGuestModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        onCreated={() => void loadData(true)}
      />

      <PosReceiptModal
        order={receiptOrder}
        property={property}
        locationName={locationName}
        isDesktopMode={isDesktopMode}
        onClose={() => setReceiptOrder(null)}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" />
          Need full client profiles or loyalty history?{' '}
          <Link href="/spa-pos/customers" className="text-emerald-300 hover:underline">
            Go to Customers
          </Link>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" />
          {isDesktopMode ? 'Offline SQLite outbox enabled' : 'Live cloud sync active'}
        </span>
      </div>
    </div>
  );
}
