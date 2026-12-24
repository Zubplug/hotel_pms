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
import type {
  ActiveShiftInfo,
  HeldTransaction,
  PosPropertyInfo,
  RecentOrderRow,
  UnpaidAppointmentRow,
} from '@/components/spa/pos/types';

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

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const wsRes = await provider.spa.getPosWorkspace({});
      if (wsRes.error) {
        toast.error(wsRes.error);
      }
      const ws = wsRes.data ?? {};
      const locId = ws.location?.id || '';
      setLocationId(locId);
      setLocationName(ws.location?.name || 'Spa Terminal');
      setProperty(ws.property ?? null);
      setAppointments(Array.isArray(ws.appointments) ? ws.appointments : []);
      setRecentOrders(Array.isArray(ws.recentOrders) ? ws.recentOrders : []);
      setHeldCount(readHeldCartsCount(locId));

      const shiftRes = await provider.spa.getShiftOverview({ spaLocationId: locId || null });
      setActiveShift(shiftRes?.data?.activeShift ?? null);
    } finally {
      setLoading(false);
    }
  }, [provider.spa]);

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

    // Also include unpaid balances from earlier visible orders so cashier never misses them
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

  const shiftOpen = Boolean(activeShift && String(activeShift.status || '').toUpperCase() === 'OPEN');

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Cashier Workspace"
        title={locationName}
        description="Process treatment & retail sales, manage cash drawer shifts, resume held carts, and collect pending balances."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.11] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.09] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <Link
              href="/spa-pos/register"
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-5 text-xs font-bold text-[#041410] shadow-lg shadow-emerald-500/20 transition hover:brightness-105 sm:flex-none"
            >
              <ScanBarcode className="h-4 w-4 shrink-0" />
              <span>Open Register</span>
            </Link>
          </div>
        }
      />

      {/* Quick Cashier Actions */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: 'Open Register',
            href: '/spa-pos/register',
            icon: ScanBarcode,
            accent: 'border-emerald-400/35 bg-emerald-500/[0.11] text-emerald-200 hover:bg-emerald-500/20',
          },
          {
            label: heldCount > 0 ? `Resume Cart (${heldCount})` : 'Held Carts',
            href: '/spa-pos/orders?tab=HELD',
            icon: PauseCircle,
            accent: 'border-amber-400/30 bg-amber-500/[0.09] text-amber-200 hover:bg-amber-500/15',
          },
          {
            label: 'View Orders',
            href: '/spa-pos/orders',
            icon: Receipt,
            accent: 'border-white/[0.1] bg-[#0c1624] text-slate-100 hover:border-white/[0.2]',
          },
          {
            label: shiftOpen ? 'Manage Drawer' : 'Open Shift',
            href: '/spa-pos/shift',
            icon: Wallet,
            accent: shiftOpen
              ? 'border-teal-400/30 bg-teal-500/[0.09] text-teal-200 hover:bg-teal-500/15'
              : 'border-rose-400/30 bg-rose-500/[0.09] text-rose-200 hover:bg-rose-500/15',
          },
          {
            label: 'Close Shift',
            href: '/spa-pos/shift?action=close',
            icon: Clock,
            accent: 'border-white/[0.1] bg-[#0c1624] text-slate-100 hover:border-white/[0.2]',
          },
          {
            label: 'Find Customer',
            href: '/spa-pos/customers',
            icon: Search,
            accent: 'border-sky-400/30 bg-sky-500/[0.09] text-sky-200 hover:bg-sky-500/15',
          },
        ].map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.label}
              href={action.href}
              className={`flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-center text-xs font-semibold transition ${action.accent}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{action.label}</span>
            </Link>
          );
        })}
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

      {/* Payment Channel Strip + Shift Card */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Completed Treatments Awaiting Checkout */}
        <SpaSectionCard
          title={`Ready for Checkout (${appointments.length})`}
          subtitle="Appointments handed over from Reception — tap Checkout to load directly into the register."
          icon={CalendarCheckIcon}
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
          {appointments.length === 0 ? (
            <SpaEmptyState
              compact
              icon={ScanBarcode}
              title="No pending appointments awaiting checkout"
              description="Walk-in treatments, retail products, packages, and memberships can be sold directly from the Register."
              action={
                <Link
                  href="/spa-pos/register"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-[#041410]"
                >
                  Start Walk-in Sale
                </Link>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {appointments.slice(0, 8).map((app) => {
                const total = app.items.reduce(
                  (sum, it) => sum + Number(it.unitPrice ?? it.price ?? it.service?.price ?? 0),
                  Number(app.deliveryFee ?? 0),
                );
                return (
                  <div
                    key={app.id}
                    className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 sm:flex-row sm:items-center sm:justify-between"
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
                      <Link
                        href={`/spa-pos/register?appointmentId=${encodeURIComponent(app.id)}`}
                        className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-[#041410] transition hover:bg-emerald-400"
                      >
                        Checkout
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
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
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 text-xs font-bold text-[#041410]"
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
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">{row.label}</span>
                      <span className="font-semibold tabular-nums text-white">
                        {formatNaira(row.value)}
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
        subtitle="Tap any receipt icon to view, print, or share a customer receipt."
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
                  <th className="pb-2.5 pr-3">Receipt</th>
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

      <PosReceiptModal
        order={receiptOrder}
        property={property}
        locationName={locationName}
        isDesktopMode={isDesktopMode}
        onClose={() => setReceiptOrder(null)}
      />

      {/* Quick hint row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" />
          Need to register a new walk-in client?{' '}
          <Link href="/spa-pos/customers" className="text-emerald-300 hover:underline">
            Go to Customers
          </Link>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <UserPlus className="h-3.5 w-3.5" />
          {isDesktopMode ? 'Offline SQLite outbox enabled' : 'Live cloud sync active'}
        </span>
      </div>
    </div>
  );
}

function CalendarCheckIcon({ className }: { className?: string }) {
  return <Clock className={className} />;
}
