'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  Banknote,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  Landmark,
  PauseCircle,
  Printer,
  Receipt,
  RefreshCw,
  ScanBarcode,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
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

export function CombinedTerminalDashboard() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [loading, setLoading] = useState(true);
  const [locationId, setLocationId] = useState('');
  const [locationName, setLocationName] = useState('Spa Terminal');
  const [property, setProperty] = useState<PosPropertyInfo | null>(null);
  const [snapshotAppts, setSnapshotAppts] = useState<any[]>([]);
  const [checkoutAppts, setCheckoutAppts] = useState<UnpaidAppointmentRow[]>([]);
  const [therapists, setTherapists] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrderRow[]>([]);
  const [activeShift, setActiveShift] = useState<ActiveShiftInfo | null>(null);
  const [heldCount, setHeldCount] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<RecentOrderRow | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const [wsRes, snapRes] = await Promise.all([
        provider.spa.getPosWorkspace({}).catch(() => ({ data: null, error: null })),
        provider.spa.getSnapshot({ date: today }).catch(() => ({ data: null, error: null })),
      ]);

      const ws = wsRes?.data ?? {};
      const snap = snapRes?.data ?? {};
      const locId = ws.location?.id || snap.defaultLocationId || '';
      setLocationId(locId);
      setLocationName(ws.location?.name || snap.locations?.[0]?.name || 'Spa Terminal');
      setProperty(ws.property ?? null);
      setCheckoutAppts(Array.isArray(ws.appointments) ? ws.appointments : []);
      setRecentOrders(Array.isArray(ws.recentOrders) ? ws.recentOrders : []);
      setSnapshotAppts(Array.isArray(snap.appointments) ? snap.appointments : []);
      setTherapists(Array.isArray(snap.therapists) ? snap.therapists : []);
      setRooms(Array.isArray(snap.rooms) ? snap.rooms : []);
      setHeldCount(readHeldCartsCount(locId));

      const shiftRes = await provider.spa
        .getShiftOverview({ spaLocationId: locId || null })
        .catch(() => ({ data: null, error: null }));
      setActiveShift(shiftRes?.data?.activeShift ?? null);
    } finally {
      setLoading(false);
    }
  }, [provider.spa]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const shiftOpen = Boolean(activeShift && String(activeShift.status || '').toUpperCase() === 'OPEN');

  const deskCounts = useMemo(() => {
    let expected = 0;
    let waiting = 0;
    let inProgress = 0;
    for (const a of snapshotAppts) {
      const st = String(a.status || '').toUpperCase();
      if (['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED'].includes(st)) expected++;
      else if (st === 'CHECKED_IN' || st === 'WAITING') waiting++;
      else if (st === 'IN_PROGRESS') inProgress++;
    }
    const availableRooms = rooms.filter(
      (r) => String(r.status || 'AVAILABLE').toUpperCase() === 'AVAILABLE',
    ).length;
    const activeTherapists = therapists.filter((t) => t.isActive !== false).length;
    return {
      total: snapshotAppts.length,
      expected,
      waiting,
      inProgress,
      availableRooms,
      activeTherapists,
    };
  }, [snapshotAppts, rooms, therapists]);

  const salesMetrics = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const active = recentOrders.filter((o) => String(o.status || '').toUpperCase() !== 'VOIDED');
    const todayOrders = active.filter((o) => String(o.createdAt || '').slice(0, 10) === todayKey);

    let todaySales = 0;
    let cashTotal = 0;
    let cardTotal = 0;
    let transferTotal = 0;
    let outstanding = 0;
    let unpaidCount = 0;

    for (const o of todayOrders) {
      const total = Number(o.total || 0);
      todaySales += total;
      const confirmed = (o.payments ?? []).filter((p) =>
        ['CONFIRMED', 'PAID'].includes(String(p.status || '').toUpperCase()),
      );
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
      }
    }
    return {
      todaySales,
      cashTotal,
      cardTotal,
      transferTotal,
      outstanding,
      unpaidCount,
      todayOrderCount: todayOrders.length,
    };
  }, [recentOrders]);

  const arrivalsQueue = useMemo(
    () =>
      snapshotAppts.filter((a) =>
        ['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED', 'CHECKED_IN', 'WAITING'].includes(
          String(a.status || '').toUpperCase(),
        ),
      ),
    [snapshotAppts],
  );

  const handleCheckIn = async (appointmentId: string) => {
    setBusyId(appointmentId);
    const res = await provider.spa.updateAppointmentStatus(appointmentId, 'CHECK_IN');
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Guest checked in and ready for therapist assignment');
    await loadAll();
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Combined Reception & Cashier Terminal"
        title={locationName}
        description="Manage arrivals, check-ins, live treatments, and checkout from one unified terminal."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.11] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.09] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setWalkInOpen(true)}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#d894a3]/35 bg-[#d894a3]/10 px-3.5 text-xs font-semibold text-[#f1c7d0] hover:bg-[#d894a3]/20"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Walk-in</span>
            </button>
            <Link
              href={shiftOpen ? '/spa-pos/register' : '/spa-pos/shift'}
              className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold shadow-lg transition sm:flex-none ${
                shiftOpen
                  ? 'bg-gradient-to-r from-emerald-400 to-teal-500 text-[#041410]'
                  : 'bg-amber-500 text-slate-950'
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
                  <span>Open Shift for POS</span>
                </>
              )}
            </Link>
          </div>
        }
      />

      {/* Shift Control Notice when closed — reception tasks remain fully available */}
      {!shiftOpen && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/[0.09] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-200">
              Cashier shift is closed — Reception tools remain active
            </p>
            <p className="mt-0.5 text-xs text-amber-100/75">
              You can still register walk-ins, create bookings, check guests in, and monitor live treatments. Open your shift before collecting payments.
            </p>
          </div>
          <Link
            href="/spa-pos/shift"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            <Wallet className="h-3.5 w-3.5" />
            Open Shift
          </Link>
        </div>
      )}

      {/* Unified Quick Action Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
        {[
          {
            label: 'Register Walk-in',
            onClick: () => setWalkInOpen(true),
            icon: UserPlus,
            cls: 'border-[#d894a3]/30 bg-[#d894a3]/[0.09] text-[#f1c7d0] hover:bg-[#d894a3]/20',
          },
          {
            label: 'New Appointment',
            href: '/spa-pos/appointments',
            icon: CalendarPlus,
            cls: 'border-[#d894a3]/25 bg-[#0c1624] text-slate-100 hover:border-[#d894a3]/45',
          },
          {
            label: 'Live Treatments',
            href: '/spa-pos/live',
            icon: Activity,
            cls: 'border-teal-400/25 bg-teal-500/[0.08] text-teal-200 hover:bg-teal-500/15',
          },
          {
            label: 'Consultations',
            href: '/spa-pos/consultations',
            icon: Users,
            cls: 'border-sky-400/25 bg-sky-500/[0.08] text-sky-200 hover:bg-sky-500/15',
          },
          {
            label: 'POS Register',
            href: '/spa-pos/register',
            icon: ScanBarcode,
            cls: 'border-emerald-400/35 bg-emerald-500/[0.11] text-emerald-200 hover:bg-emerald-500/20',
          },
          {
            label: heldCount > 0 ? `Resume (${heldCount})` : 'Held Carts',
            href: '/spa-pos/orders?tab=HELD',
            icon: PauseCircle,
            cls: 'border-amber-400/25 bg-amber-500/[0.08] text-amber-200 hover:bg-amber-500/15',
          },
          {
            label: 'Orders & Bills',
            href: '/spa-pos/orders',
            icon: Receipt,
            cls: 'border-white/[0.1] bg-[#0c1624] text-slate-100 hover:border-white/[0.2]',
          },
          {
            label: shiftOpen ? 'Manage Shift' : 'Open Shift',
            href: '/spa-pos/shift',
            icon: Wallet,
            cls: shiftOpen
              ? 'border-white/[0.1] bg-[#0c1624] text-slate-100 hover:border-white/[0.2]'
              : 'border-rose-400/35 bg-rose-500/[0.1] text-rose-200 hover:bg-rose-500/20',
          },
        ].map((item) => {
          const Icon = item.icon;
          const classes = `flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-2.5 text-center text-[11px] font-semibold transition ${item.cls}`;
          if ('onClick' in item && item.onClick) {
            return (
              <button key={item.label} type="button" onClick={item.onClick} className={classes}>
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          }
          return (
            <Link key={item.label} href={item.href!} className={classes}>
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>

      {/* Combined Reception + Cashier KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Arrivals & Waiting"
          value={loading ? '—' : deskCounts.waiting}
          sublabel={`${deskCounts.expected} expected · ${deskCounts.inProgress} active`}
          icon={CalendarDays}
          tone="rose"
          href="/spa-pos/appointments"
        />
        <SpaKpiCard
          label="Ready for Checkout"
          value={loading ? '—' : checkoutAppts.length}
          sublabel={`${salesMetrics.unpaidCount} unpaid bill(s)`}
          icon={CheckCircle2}
          tone="amber"
          href={shiftOpen ? '/spa-pos/register' : '/spa-pos/shift'}
        />
        <SpaKpiCard
          label="Today's Sales"
          value={loading ? '—' : formatNaira(salesMetrics.todaySales)}
          sublabel={`${salesMetrics.todayOrderCount} order(s) · ${heldCount} held`}
          icon={TrendingUp}
          tone="teal"
          href="/spa-pos/orders"
        />
        <SpaKpiCard
          label="Cash / Shift Status"
          value={loading ? '—' : formatNaira(salesMetrics.cashTotal)}
          sublabel={shiftOpen ? 'Shift open' : 'Shift closed'}
          icon={Banknote}
          tone="gold"
          href="/spa-pos/shift"
        />
      </div>

      {/* Unified Guest Journey Queues */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          {/* Arrivals & Check-In */}
          <SpaSectionCard
            title={`Arrivals & Waiting (${arrivalsQueue.length})`}
            subtitle="Step 1–4: Check in guests and hand off to therapists."
            icon={Users}
            action={
              <Link href="/spa-pos/live" className="text-xs font-semibold text-[#e5aeb9] hover:underline">
                Live Floor →
              </Link>
            }
          >
            {arrivalsQueue.length === 0 ? (
              <SpaEmptyState
                compact
                icon={CalendarDays}
                title="No guests waiting right now"
                description="Register a walk-in or schedule a new appointment above."
              />
            ) : (
              <div className="space-y-2">
                {arrivalsQueue.slice(0, 6).map((a) => {
                  const st = String(a.status || '').toUpperCase();
                  const isWaiting = st === 'CHECKED_IN' || st === 'WAITING';
                  return (
                    <div
                      key={a.id}
                      className="flex min-w-0 flex-col gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-white">
                            {a.customerName || 'Guest'}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                              isWaiting
                                ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                                : 'border-sky-400/30 bg-sky-500/10 text-sky-200'
                            }`}
                          >
                            {st.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          {Array.isArray(a.items) && a.items.length > 0
                            ? a.items.map((i: any) => i.serviceNameSnapshot || i.service?.name || 'Service').join(', ')
                            : 'Scheduled visit'}
                        </p>
                      </div>
                      {!isWaiting ? (
                        <button
                          type="button"
                          disabled={busyId === a.id}
                          onClick={() => void handleCheckIn(a.id)}
                          className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-teal-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                        >
                          {busyId === a.id ? 'Checking in…' : 'Check In'}
                        </button>
                      ) : (
                        <Link
                          href="/spa-pos/live"
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-200"
                        >
                          Assign & Start
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SpaSectionCard>

          {/* Completed Treatments Ready for Checkout */}
          <SpaSectionCard
            title={`Completed Treatments Ready for Checkout (${checkoutAppts.length})`}
            subtitle="Step 7–10: Load appointment details directly into POS Register to prevent duplicate charges."
            icon={CreditCard}
            action={
              <Link href="/spa-pos/register" className="text-xs font-semibold text-emerald-300 hover:underline">
                Register →
              </Link>
            }
          >
            {checkoutAppts.length === 0 ? (
              <SpaEmptyState
                compact
                icon={ScanBarcode}
                title="No completed visits awaiting payment"
                description="All completed treatments are settled."
              />
            ) : (
              <div className="space-y-2">
                {checkoutAppts.slice(0, 6).map((app) => {
                  const total = app.items.reduce(
                    (sum, it) => sum + Number(it.unitPrice ?? it.price ?? it.service?.price ?? 0),
                    Number(app.deliveryFee ?? 0),
                  );
                  return (
                    <div
                      key={app.id}
                      className="flex min-w-0 flex-col gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-white">
                            {app.customerName || 'Guest'}
                          </span>
                          {app.appointmentNumber && (
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                              {app.appointmentNumber}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          {app.items.map((i) => i.serviceNameSnapshot || i.service?.name || 'Service').join(', ')}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                        <span className="text-sm font-bold tabular-nums text-[#e5c176]">
                          {formatNaira(total)}
                        </span>
                        {shiftOpen ? (
                          <Link
                            href={`/spa-pos/register?appointmentId=${encodeURIComponent(app.id)}`}
                            className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-[#041410] hover:bg-emerald-400"
                          >
                            Checkout
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        ) : (
                          <Link
                            href="/spa-pos/shift"
                            className="inline-flex h-9 items-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200"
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
        </div>

        {/* Right Operational Rail */}
        <div className="min-w-0 space-y-4">
          <SpaSectionCard title="Active Shift Drawer" icon={Wallet}>
            {shiftOpen && activeShift ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                    Open
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">{activeShift.businessDate}</span>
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
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/spa-pos/shift"
                    className="inline-flex h-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] font-semibold text-slate-200"
                  >
                    Cash In / Out
                  </Link>
                  <Link
                    href="/spa-pos/shift"
                    className="inline-flex h-9 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/15 font-semibold text-amber-200"
                  >
                    Close Shift
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <p className="text-slate-400">
                  No shift open. Open your drawer before accepting payments.
                </p>
                <Link
                  href="/spa-pos/shift"
                  className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-amber-500 text-xs font-bold text-slate-950"
                >
                  Open Cashier Shift
                </Link>
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard title="Tenders Today" icon={Landmark}>
            <div className="space-y-2 text-xs">
              {[
                { label: 'Cash', val: salesMetrics.cashTotal, color: 'bg-emerald-400' },
                { label: 'Card / POS', val: salesMetrics.cardTotal, color: 'bg-sky-400' },
                { label: 'Transfer', val: salesMetrics.transferTotal, color: 'bg-[#d4a853]' },
              ].map((t) => {
                const pct =
                  salesMetrics.todaySales > 0
                    ? Math.min(100, Math.round((t.val / salesMetrics.todaySales) * 100))
                    : 0;
                return (
                  <div key={t.label} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-300">{t.label}</span>
                      <span className="font-semibold tabular-nums text-white">{formatNaira(t.val)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className={`h-full rounded-full ${t.color}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </SpaSectionCard>

          <SpaSectionCard
            title="Rooms & Specialists"
            subtitle={`${deskCounts.availableRooms}/${rooms.length} rooms open · ${deskCounts.activeTherapists} staff active`}
            icon={UserCheck}
          >
            <div className="space-y-1.5 text-xs">
              {therapists.slice(0, 5).map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-200">{t.displayName || t.name || 'Specialist'}</span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      t.isActive === false ? 'bg-white/[0.06] text-slate-400' : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {t.isActive === false ? 'Off' : 'Ready'}
                  </span>
                </div>
              ))}
              {therapists.length === 0 && (
                <p className="text-slate-500">No specialists loaded yet.</p>
              )}
              <div className="flex items-center gap-1.5 border-t border-white/[0.06] pt-2 text-[11px] text-slate-400">
                <DoorOpen className="h-3.5 w-3.5 text-sky-300" />
                {deskCounts.availableRooms} treatment room(s) available
              </div>
            </div>
          </SpaSectionCard>
        </div>
      </div>

      {/* Recent Receipts */}
      <SpaSectionCard
        title="Recent Receipts & Transactions"
        icon={Receipt}
        action={
          <Link href="/spa-pos/orders" className="text-xs font-semibold text-emerald-300 hover:underline">
            All Orders →
          </Link>
        }
      >
        {recentOrders.length === 0 ? (
          <SpaEmptyState compact icon={Receipt} title="No transactions yet today" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="pb-2 pr-3">Receipt</th>
                  <th className="pb-2 pr-3">Customer</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2 pr-3 text-right">Total</th>
                  <th className="pb-2 text-right">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {recentOrders.slice(0, 8).map((o) => (
                  <tr key={o.id} className="hover:bg-white/[0.025]">
                    <td className="py-2 pr-3 font-mono font-semibold text-white">{o.orderNumber}</td>
                    <td className="max-w-[160px] truncate py-2 pr-3 text-slate-300">
                      {o.displayName || 'Walk-In Guest'}
                    </td>
                    <td className="py-2 pr-3">
                      <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200">
                        {String(o.paymentStatus || o.status || 'PAID').replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right font-bold tabular-nums text-white">
                      {formatNaira(Number(o.total || 0))}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setReceiptOrder(o)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-300 hover:text-white"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SpaSectionCard>

      <PosWalkInGuestModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        onCreated={() => void loadAll()}
      />

      <PosReceiptModal
        order={receiptOrder}
        property={property}
        locationName={locationName}
        isDesktopMode={isDesktopMode}
        onClose={() => setReceiptOrder(null)}
      />

      <div className="flex items-center justify-end px-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" />
          {isDesktopMode ? 'Offline SQLite outbox active' : 'Live cloud sync active'}
        </span>
      </div>
    </div>
  );
}
