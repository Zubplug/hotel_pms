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
  MessageCircle,
  PauseCircle,
  Printer,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Search,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira, type SpaSnapshotPayload } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { PosReceiptModal } from '@/components/spa/pos/PosReceiptModal';
import { PosWalkInGuestModal } from '@/components/spa/pos/PosWalkInGuestModal';
import { SpaQuickBookingModal } from '@/components/spa/SpaQuickBookingModal';
import {
  computeWaitMinutes,
  LiveRoomTimersStrip,
  useLiveMinuteTick,
  WaitTimeBadge,
} from '@/components/spa/workspaces/LiveRoomTimersStrip';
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

function initials(name?: string | null): string {
  if (!name) return '?';
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export function CombinedTerminalDashboard() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [loading, setLoading] = useState(true);
  const [locationId, setLocationId] = useState('');
  const [locationName, setLocationName] = useState('Spa Terminal');
  const [property, setProperty] = useState<PosPropertyInfo | null>(null);
  const [snapshot, setSnapshot] = useState<SpaSnapshotPayload | null>(null);
  const [snapshotAppts, setSnapshotAppts] = useState<any[]>([]);
  const [checkoutAppts, setCheckoutAppts] = useState<UnpaidAppointmentRow[]>([]);
  const [therapists, setTherapists] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrderRow[]>([]);
  const [activeShift, setActiveShift] = useState<ActiveShiftInfo | null>(null);
  const [shiftLoaded, setShiftLoaded] = useState(false);
  const [heldCount, setHeldCount] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingSource, setBookingSource] = useState<'FRONT_DESK' | 'WALK_IN'>('FRONT_DESK');
  const [receiptOrder, setReceiptOrder] = useState<RecentOrderRow | null>(null);
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'EXPECTED' | 'WAITING'>('ALL');
  const [queueSearch, setQueueSearch] = useState('');
  const nowMs = useLiveMinuteTick(30_000);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const [wsRes, snapRes, shiftRes] = await Promise.all([
        provider.spa.getPosWorkspace({}).catch(() => ({ data: null, error: null })),
        provider.spa.getSnapshot({ date: today }).catch(() => ({ data: null, error: null })),
        provider.spa
          .getShiftOverview({})
          .catch(() => ({ data: null, error: null })),
      ]);

      const ws = wsRes?.data ?? {};
      const snap = (snapRes?.data ?? {}) as SpaSnapshotPayload;
      setSnapshot(snapRes?.data ? snap : null);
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

      if (shiftRes?.data && !shiftRes.error) {
        setActiveShift(shiftRes.data.activeShift ?? null);
      } else {
        setActiveShift(null);
      }
    } finally {
      setShiftLoaded(true);
      setLoading(false);
    }
  }, [provider.spa]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openBooking = (src: 'FRONT_DESK' | 'WALK_IN' = 'FRONT_DESK') => {
    setBookingSource(src);
    setBookingOpen(true);
  };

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
    let paidCount = 0;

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
      } else {
        paidCount++;
      }
    }
    return {
      todaySales,
      cashTotal,
      cardTotal,
      transferTotal,
      outstanding,
      unpaidCount,
      paidCount,
      todayOrderCount: todayOrders.length,
    };
  }, [recentOrders]);

  const arrivalsQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return snapshotAppts
      .filter((a) => {
        const st = String(a.status || '').toUpperCase();
        const isExpected = ['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED'].includes(st);
        const isWaiting = st === 'CHECKED_IN' || st === 'WAITING';
        if (!isExpected && !isWaiting) return false;
        if (queueFilter === 'EXPECTED' && !isExpected) return false;
        if (queueFilter === 'WAITING' && !isWaiting) return false;
        if (!q) return true;
        const name = String(a.customerName || '').toLowerCase();
        const services = Array.isArray(a.items)
          ? a.items.map((i: any) => i.serviceNameSnapshot || i.service?.name || '').join(' ').toLowerCase()
          : '';
        return name.includes(q) || services.includes(q);
      })
      .sort((a, b) => {
        const ta = a.scheduledStart ? new Date(a.scheduledStart).getTime() : 0;
        const tb = b.scheduledStart ? new Date(b.scheduledStart).getTime() : 0;
        return ta - tb;
      });
  }, [snapshotAppts, queueFilter, queueSearch]);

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

  const journeyStages = [
    { label: 'Expected', count: deskCounts.expected, dot: 'bg-sky-400', bar: 'bg-sky-400' },
    { label: 'Waiting', count: deskCounts.waiting, dot: 'bg-amber-400', bar: 'bg-amber-400' },
    { label: 'In Treatment', count: deskCounts.inProgress, dot: 'bg-[#d894a3]', bar: 'bg-[#d894a3]' },
    { label: 'Checkout', count: checkoutAppts.length, dot: 'bg-teal-400', bar: 'bg-teal-400' },
    { label: 'Paid Today', count: salesMetrics.paidCount, dot: 'bg-emerald-400', bar: 'bg-emerald-400' },
  ];
  const journeyTotal = Math.max(1, journeyStages.reduce((s, st) => s + st.count, 0));

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Combined Reception & Cashier Terminal"
        title={locationName}
        description="Unified desk & till — book guests, check arrivals in, coordinate live treatments, and collect payments from one screen."
        badges={
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              !shiftLoaded
                ? 'border-white/[0.12] bg-white/[0.05] text-slate-300'
                : shiftOpen
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                !shiftLoaded
                  ? 'animate-pulse bg-slate-400'
                  : shiftOpen
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
              }`}
            />
            {!shiftLoaded ? 'Checking Shift…' : shiftOpen ? 'Shift Open' : 'Shift Closed'}
          </span>
        }
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.11] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => openBooking('FRONT_DESK')}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-bold text-[#15080d] shadow-lg shadow-[#d894a3]/15 transition hover:brightness-105"
            >
              <CalendarPlus className="h-4 w-4" />
              <span>New Booking</span>
            </button>
            {!shiftLoaded ? (
              <span className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 sm:flex-none">
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400" />
                <span>Checking Shift…</span>
              </span>
            ) : (
              <Link
                href={shiftOpen ? '/spa-pos/register' : '/spa-pos/shift'}
                className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold shadow-lg transition sm:flex-none ${
                  shiftOpen
                    ? 'bg-gradient-to-r from-emerald-400 to-teal-500 text-[#041410] hover:brightness-105'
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
            )}
          </div>
        }
      />

      {/* Shift Control Notice when confirmed closed — reception tasks remain fully active */}
      {shiftLoaded && !shiftOpen && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/[0.09] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-200">
              Cashier shift is closed — Reception Desk stays active
            </p>
            <p className="mt-0.5 text-xs text-amber-100/75">
              You can book appointments, register walk-ins, check guests in, and monitor live treatments. Open your shift before collecting payments.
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

      {/* Guest-to-Receipt Pipeline */}
      <div className="rounded-2xl border border-white/[0.07] bg-gradient-to-r from-[#0c1624] via-[#0e1a2c] to-[#0c1624] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">End-to-End Guest &amp; Checkout Pipeline</span>
          <span className="text-[11px] text-slate-400">
            {deskCounts.total} visit(s) · {salesMetrics.todayOrderCount} order(s) today
          </span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
          {journeyStages.map((st) =>
            st.count > 0 ? (
              <div
                key={st.label}
                className={`h-full transition-all duration-300 ${st.bar}`}
                style={{ width: `${(st.count / journeyTotal) * 100}%` }}
                title={`${st.label}: ${st.count}`}
              />
            ) : null,
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {journeyStages.map((st) => (
            <div key={st.label} className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-[#08111e]/80 px-3 py-2 text-xs">
              <span className="flex min-w-0 items-center gap-1.5 text-slate-400">
                <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                <span className="truncate">{st.label}</span>
              </span>
              <span className="font-bold tabular-nums text-white">{loading ? '—' : st.count}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Live Room Timers Strip */}
      <LiveRoomTimersStrip rooms={rooms} appointments={snapshotAppts} href="/spa-pos/live" />

      {/* Grouped 2-Cluster Quick Action Dock (Reception | Cashier) */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#d894a3]/20 bg-[#0c1624] p-3">
          <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#e5aeb9]">
            Reception Actions
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => openBooking('WALK_IN')}
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/[0.09] px-2 py-2.5 text-center text-[11px] font-semibold text-[#f1c7d0] transition hover:bg-[#d894a3]/20"
            >
              <CalendarPlus className="h-4 w-4 shrink-0" />
              <span className="truncate">Walk-in Book</span>
            </button>
            <button
              type="button"
              onClick={() => setWalkInOpen(true)}
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#08111e] px-2 py-2.5 text-center text-[11px] font-semibold text-slate-100 transition hover:border-white/[0.2]"
            >
              <UserPlus className="h-4 w-4 shrink-0 text-[#e5aeb9]" />
              <span className="truncate">Add Guest</span>
            </button>
            <Link
              href="/spa-pos/live"
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border border-teal-400/25 bg-teal-500/[0.08] px-2 py-2.5 text-center text-[11px] font-semibold text-teal-200 transition hover:bg-teal-500/15"
            >
              <Activity className="h-4 w-4 shrink-0" />
              <span className="truncate">Live Floor</span>
            </Link>
            <Link
              href="/spa-pos/consultations"
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-sky-500/[0.08] px-2 py-2.5 text-center text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/15"
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              <span className="truncate">Consults</span>
            </Link>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-400/20 bg-[#0c1624] p-3">
          <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-300">
            Cashier POS Actions
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Link
              href="/spa-pos/register"
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/[0.11] px-2 py-2.5 text-center text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <ScanBarcode className="h-4 w-4 shrink-0" />
              <span className="truncate">POS Register</span>
            </Link>
            <Link
              href="/spa-pos/orders?tab=HELD"
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/[0.08] px-2 py-2.5 text-center text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/15"
            >
              <PauseCircle className="h-4 w-4 shrink-0" />
              <span className="truncate">{heldCount > 0 ? `Held (${heldCount})` : 'Held Carts'}</span>
            </Link>
            <Link
              href="/spa-pos/orders"
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#08111e] px-2 py-2.5 text-center text-[11px] font-semibold text-slate-100 transition hover:border-white/[0.2]"
            >
              <Receipt className="h-4 w-4 shrink-0 text-slate-300" />
              <span className="truncate">Orders &amp; Bills</span>
            </Link>
            <Link
              href={shiftOpen ? '/spa-pos/shift?action=close' : '/spa-pos/shift'}
              className={`flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center text-[11px] font-semibold transition ${
                shiftOpen
                  ? 'border-white/[0.08] bg-[#08111e] text-slate-100 hover:border-amber-400/40'
                  : 'border-rose-400/35 bg-rose-500/[0.1] text-rose-200 hover:bg-rose-500/20'
              }`}
            >
              <Wallet className="h-4 w-4 shrink-0" />
              <span className="truncate">{shiftOpen ? 'Close Shift' : 'Open Shift'}</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Combined KPI Strip */}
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
          label="Cash Collected"
          value={loading ? '—' : formatNaira(salesMetrics.cashTotal)}
          sublabel={shiftOpen ? 'Tracked in open drawer' : 'Shift closed'}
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
            subtitle="Check in guests on arrival and assign therapists without leaving the terminal."
            icon={Users}
            action={
              <button
                type="button"
                onClick={() => openBooking('FRONT_DESK')}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d894a3]/30 bg-[#d894a3]/10 px-2.5 py-1 text-[11px] font-semibold text-[#f1c7d0] hover:bg-[#d894a3]/20"
              >
                <CalendarPlus className="h-3 w-3" />
                Book
              </button>
            }
          >
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex w-fit rounded-xl border border-white/[0.08] bg-[#08111e] p-1 text-[11px]">
                {([
                  ['ALL', 'All'],
                  ['EXPECTED', `Expected (${deskCounts.expected})`],
                  ['WAITING', `Waiting (${deskCounts.waiting})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setQueueFilter(key)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      queueFilter === key
                        ? 'bg-[#d894a3]/20 text-[#f1c7d0]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                  placeholder="Search guest…"
                  className="h-8 w-full rounded-xl border border-white/[0.08] bg-[#08111e] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
                />
              </div>
            </div>

            {arrivalsQueue.length === 0 ? (
              <SpaEmptyState
                compact
                icon={CalendarDays}
                title="No guests waiting right now"
                description="Create a booking or express walk-in right here."
                action={
                  <button
                    type="button"
                    onClick={() => openBooking('FRONT_DESK')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-bold text-[#15080d]"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    New Booking
                  </button>
                }
              />
            ) : (
              <div className="space-y-2">
                {arrivalsQueue.slice(0, 6).map((a) => {
                  const st = String(a.status || '').toUpperCase();
                  const isWaiting = st === 'CHECKED_IN' || st === 'WAITING';
                  const firstItem = Array.isArray(a.items) ? a.items[0] : null;
                  const specialistName = firstItem?.therapist?.displayName || firstItem?.therapistName || null;
                  return (
                    <div
                      key={a.id}
                      className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 transition hover:border-white/[0.14] sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border text-[10px] font-bold ${
                            isWaiting
                              ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                              : 'border-[#d894a3]/30 bg-[#d894a3]/10 text-[#f1c7d0]'
                          }`}
                        >
                          {initials(a.customerName)}
                        </span>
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
                            {(() => {
                              const waitMins = computeWaitMinutes(a, nowMs);
                              return waitMins !== null ? <WaitTimeBadge minutes={waitMins} /> : null;
                            })()}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-slate-400">
                            {a.scheduledStart
                              ? new Date(a.scheduledStart).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'Walk-in'}{' '}
                            ·{' '}
                            {Array.isArray(a.items) && a.items.length > 0
                              ? a.items.map((i: any) => i.serviceNameSnapshot || i.service?.name || 'Service').join(', ')
                              : 'Scheduled visit'}
                            {specialistName ? ` · ${specialistName}` : ''}
                          </p>
                        </div>
                      </div>
                      {!isWaiting ? (
                        <button
                          type="button"
                          disabled={busyId === a.id}
                          onClick={() => void handleCheckIn(a.id)}
                          className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-teal-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-50"
                        >
                          {busyId === a.id ? 'Checking in…' : 'Check In'}
                        </button>
                      ) : (
                        <Link
                          href="/spa-pos/live"
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                        >
                          Assign &amp; Start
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
            subtitle="Load appointment details directly into POS Register — zero duplicate bookings."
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
        </div>

        {/* Right Operational Rail */}
        <div className="min-w-0 space-y-4">
          <SpaSectionCard title="Active Shift Drawer" icon={Wallet}>
            {shiftOpen && activeShift ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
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
                <p className="truncate text-[11px] text-slate-400">
                  Cashier: <strong className="text-slate-200">{activeShift.cashierName}</strong>
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/spa-pos/shift"
                    className="inline-flex h-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] font-semibold text-slate-200 hover:bg-white/[0.09]"
                  >
                    Cash In / Out
                  </Link>
                  <Link
                    href="/spa-pos/shift?action=close"
                    className="inline-flex h-9 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/15 font-semibold text-amber-200 hover:bg-amber-500/25"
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
                  Open your drawer before accepting payments.
                </p>
                <Link
                  href="/spa-pos/shift"
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  Open Cashier Shift
                </Link>
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard title="Tenders Today" icon={Landmark}>
            <div className="space-y-2.5 text-xs">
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-300">{t.label}</span>
                      <span className="font-semibold tabular-nums text-white">
                        {formatNaira(t.val)}{' '}
                        <span className="text-[10px] font-normal text-slate-500">({pct}%)</span>
                      </span>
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
            subtitle={`${deskCounts.availableRooms}/${rooms.length} rooms open · ${deskCounts.activeTherapists} active`}
            icon={UserCheck}
          >
            <div className="space-y-2 text-xs">
              {therapists.slice(0, 5).map((t) => {
                const name = t.displayName || t.name || 'Specialist';
                const active = t.isActive !== false;
                return (
                  <div key={t.id} className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-[9px] font-bold text-slate-200">
                        {initials(name)}
                      </span>
                      <span className="truncate text-slate-200">{name}</span>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/[0.06] text-slate-400'
                      }`}
                    >
                      {active ? 'Ready' : 'Off'}
                    </span>
                  </div>
                );
              })}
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
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="pb-2 pr-3">Order #</th>
                  <th className="pb-2 pr-3">Customer</th>
                  <th className="pb-2 pr-3">Time</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2 pr-3 text-right">Total</th>
                  <th className="pb-2 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {recentOrders.slice(0, 8).map((o) => {
                  const ps = String(o.paymentStatus || o.status || 'PAID').toUpperCase();
                  const badgeTone =
                    ps === 'PAID'
                      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                      : ps === 'REFUNDED' || ps === 'VOIDED'
                        ? 'border-rose-400/30 bg-rose-500/10 text-rose-300'
                        : 'border-amber-400/30 bg-amber-500/10 text-amber-200';
                  return (
                    <tr key={o.id} className="hover:bg-white/[0.025]">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-white">{o.orderNumber}</td>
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
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeTone}`}>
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
                          aria-label={`View receipt ${o.orderNumber}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-300 hover:bg-white/[0.1] hover:text-white"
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

      <SpaQuickBookingModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        onBooked={() => void loadAll()}
        initialSource={bookingSource}
        canAccessPos={true}
        snapshot={snapshot}
      />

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
