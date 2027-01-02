'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  MessageCircle,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { resolveSpaWorkspaceAccess } from '@/lib/spa/workspace-access';
import { formatNaira, type SpaSnapshotPayload } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { PosWalkInGuestModal } from '@/components/spa/pos/PosWalkInGuestModal';
import { SpaQuickBookingModal } from '@/components/spa/SpaQuickBookingModal';
import {
  computeWaitMinutes,
  LiveRoomTimersStrip,
  useLiveMinuteTick,
  WaitTimeBadge,
} from '@/components/spa/workspaces/LiveRoomTimersStrip';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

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

function estimateApptTotal(a: any): number {
  const items = Array.isArray(a?.items) ? a.items : [];
  return items.reduce(
    (sum: number, it: any) =>
      sum + Number(it?.unitPrice ?? it?.price ?? it?.service?.price ?? 0),
    Number(a?.deliveryFee ?? 0),
  );
}

export default function SpaReceptionDashboardPage() {
  const { provider } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();
  const access = useMemo(
    () => resolveSpaWorkspaceAccess(session?.user as any),
    [session?.user],
  );

  const [loading, setLoading] = useState(true);
  const [branchName, setBranchName] = useState('Spa Reception');
  const [snapshot, setSnapshot] = useState<SpaSnapshotPayload | null>(null);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [therapists, setTherapists] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingSource, setBookingSource] = useState<'FRONT_DESK' | 'WALK_IN'>('FRONT_DESK');
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'EXPECTED' | 'WAITING'>('ALL');
  const [queueSearch, setQueueSearch] = useState('');
  const nowMs = useLiveMinuteTick(30_000);

  const loadSnapshot = useCallback(async (silent = false) => {
    const today = new Date().toISOString().slice(0, 10);
    const cacheKey = `spa_desk_snapshot_${today}`;
    const cached = !silent ? getSpaViewCache<SpaSnapshotPayload>(cacheKey) : null;
    if (cached) {
      setSnapshot(cached);
      if (cached.locations?.[0]?.name) setBranchName(cached.locations[0].name);
      setAppointments(Array.isArray(cached.appointments) ? cached.appointments : []);
      setTherapists(Array.isArray(cached.therapists) ? cached.therapists : []);
      setRooms(Array.isArray(cached.rooms) ? cached.rooms : []);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const res = await provider.spa.getSnapshot({ date: today });
      if (res.error) {
        if (!silent && !cached) toast.error(res.error);
        return;
      }
      const snap = (res.data ?? {}) as SpaSnapshotPayload;
      setSnapshot(res.data ? snap : null);
      if (snap.locations?.[0]?.name) setBranchName(snap.locations[0].name);
      setAppointments(Array.isArray(snap.appointments) ? snap.appointments : []);
      setTherapists(Array.isArray(snap.therapists) ? snap.therapists : []);
      setRooms(Array.isArray(snap.rooms) ? snap.rooms : []);
      if (res.data) {
        setSpaViewCache(cacheKey, snap);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [provider.spa]);

  useSpaPageLoading(loading && !snapshot);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const openBookingModal = (src: 'FRONT_DESK' | 'WALK_IN' = 'FRONT_DESK') => {
    setBookingSource(src);
    setBookingOpen(true);
  };

  const counts = useMemo(() => {
    let expected = 0;
    let checkedIn = 0;
    let inProgress = 0;
    let completed = 0;
    let checkoutReady = 0;
    let walkIns = 0;

    for (const a of appointments) {
      const st = String(a.status || '').toUpperCase();
      if (['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED'].includes(st)) expected++;
      else if (st === 'CHECKED_IN' || st === 'WAITING') checkedIn++;
      else if (st === 'IN_PROGRESS') inProgress++;
      else if (st === 'COMPLETED') {
        completed++;
        if (!a.posOrderId && String(a.posOrder?.paymentStatus || '').toUpperCase() !== 'PAID') {
          checkoutReady++;
        }
      }
      if (a.source === 'WALK_IN' || a.customerType === 'WALK_IN' || a.isWalkIn) walkIns++;
    }

    const availableRooms = rooms.filter(
      (r) => String(r.status || 'AVAILABLE').toUpperCase() === 'AVAILABLE',
    ).length;
    const activeTherapists = therapists.filter((t) => t.isActive !== false).length;

    return {
      total: appointments.length,
      expected,
      checkedIn,
      inProgress,
      completed,
      checkoutReady,
      walkIns,
      availableRooms,
      activeTherapists,
    };
  }, [appointments, rooms, therapists]);

  const arrivalsQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return appointments
      .filter((a) => {
        const st = String(a.status || '').toUpperCase();
        const isExpected = ['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED'].includes(st);
        const isWaiting = st === 'CHECKED_IN' || st === 'WAITING';
        if (!isExpected && !isWaiting) return false;
        if (queueFilter === 'EXPECTED' && !isExpected) return false;
        if (queueFilter === 'WAITING' && !isWaiting) return false;
        if (!q) return true;
        const name = String(a.customerName || '').toLowerCase();
        const num = String(a.appointmentNumber || '').toLowerCase();
        const services = Array.isArray(a.items)
          ? a.items.map((i: any) => i.serviceNameSnapshot || i.service?.name || '').join(' ').toLowerCase()
          : '';
        return name.includes(q) || num.includes(q) || services.includes(q);
      })
      .sort((a, b) => {
        const ta = a.scheduledStart ? new Date(a.scheduledStart).getTime() : 0;
        const tb = b.scheduledStart ? new Date(b.scheduledStart).getTime() : 0;
        return ta - tb;
      });
  }, [appointments, queueFilter, queueSearch]);

  const checkoutQueue = useMemo(
    () =>
      appointments.filter(
        (a) =>
          String(a.status || '').toUpperCase() === 'COMPLETED' &&
          String(a.posOrder?.paymentStatus || '').toUpperCase() !== 'PAID',
      ),
    [appointments],
  );

  const handleCheckIn = async (appointmentId: string) => {
    setBusyId(appointmentId);
    const res = await provider.spa.updateAppointmentStatus(appointmentId, 'CHECK_IN');
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Guest checked in and added to live queue');
    await loadSnapshot(true);
  };

  const pipelineStages = [
    { label: 'Expected', count: counts.expected, dot: 'bg-sky-400', bar: 'bg-sky-400' },
    { label: 'Waiting', count: counts.checkedIn, dot: 'bg-amber-400', bar: 'bg-amber-400' },
    { label: 'In Treatment', count: counts.inProgress, dot: 'bg-[#d894a3]', bar: 'bg-[#d894a3]' },
    { label: 'Checkout Ready', count: counts.checkoutReady, dot: 'bg-emerald-400', bar: 'bg-emerald-400' },
  ];
  const pipelineTotal = Math.max(
    1,
    pipelineStages.reduce((s, st) => s + st.count, 0),
  );

  if (loading && !snapshot) {
    return (
      <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Front Desk Operations"
        title={branchName}
        description="Book guests directly, coordinate arrivals & check-ins, assign specialists, and hand completed visits cleanly to checkout."
        badges={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            Live Desk
          </span>
        }
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => openBookingModal('WALK_IN')}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#d894a3]/35 bg-[#d894a3]/10 px-3.5 text-xs font-semibold text-[#f1c7d0] transition hover:bg-[#d894a3]/20"
            >
              <Zap className="h-3.5 w-3.5" />
              Express Walk-in
            </button>
            <button
              type="button"
              onClick={() => openBookingModal('FRONT_DESK')}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-bold text-[#15080d] shadow-lg shadow-[#d894a3]/15 transition hover:brightness-105 sm:flex-none"
            >
              <CalendarPlus className="h-4 w-4" />
              New Booking
            </button>
          </div>
        }
      />

      {/* Live Guest Journey Pipeline */}
      <div className="rounded-2xl border border-white/[0.07] bg-gradient-to-r from-[#0c1624] via-[#0e1a2c] to-[#0c1624] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#d894a3]" />
            <span className="text-xs font-semibold text-white">Today&apos;s Guest Flow Pipeline</span>
          </div>
          <span className="text-[11px] text-slate-400">
            {counts.total} total visit{counts.total === 1 ? '' : 's'} · {counts.walkIns} walk-in
          </span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
          {pipelineStages.map((st) =>
            st.count > 0 ? (
              <div
                key={st.label}
                className={`h-full transition-all duration-300 ${st.bar}`}
                style={{ width: `${(st.count / pipelineTotal) * 100}%` }}
                title={`${st.label}: ${st.count}`}
              />
            ) : null,
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {pipelineStages.map((st) => (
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
      <LiveRoomTimersStrip rooms={rooms} appointments={appointments} href="/spa-desk/live" />

      {/* Distinct Quick Action Dock */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <button
          type="button"
          onClick={() => setWalkInOpen(true)}
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#d894a3]/30 bg-[#d894a3]/[0.08] px-3 py-3 text-center text-xs font-semibold text-[#f1c7d0] transition hover:bg-[#d894a3]/15"
        >
          <UserPlus className="h-4 w-4 shrink-0" />
          <span className="truncate">Register Guest</span>
        </button>
        <Link
          href="/spa-desk/live"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-teal-400/30 bg-teal-500/[0.09] px-3 py-3 text-center text-xs font-semibold text-teal-200 transition hover:bg-teal-500/15"
        >
          <Activity className="h-4 w-4 shrink-0" />
          <span className="truncate">Live Floor Board</span>
        </Link>
        <Link
          href="/spa-desk/calendar"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.1] bg-[#0c1624] px-3 py-3 text-center text-xs font-semibold text-slate-100 transition hover:border-white/[0.2]"
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-[#e5aeb9]" />
          <span className="truncate">Full Calendar</span>
        </Link>
        <Link
          href="/spa-desk/consultations"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-sky-400/30 bg-sky-500/[0.09] px-3 py-3 text-center text-xs font-semibold text-sky-200 transition hover:bg-sky-500/15"
        >
          <MessageCircle className="h-4 w-4 shrink-0" />
          <span className="truncate">Consultations</span>
        </Link>
        <Link
          href="/spa-desk/customers"
          className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.1] bg-[#0c1624] px-3 py-3 text-center text-xs font-semibold text-slate-100 transition hover:border-white/[0.2]"
        >
          <Users className="h-4 w-4 shrink-0 text-slate-300" />
          <span className="truncate">Find Guest</span>
        </Link>
        {access.canAccessPos ? (
          <Link
            href="/spa-pos"
            className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-emerald-400/35 bg-emerald-500/[0.12] px-3 py-3 text-center text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            <CreditCard className="h-4 w-4 shrink-0" />
            <span className="truncate">Open POS</span>
          </Link>
        ) : (
          <Link
            href="/spa-desk/live"
            className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-amber-400/30 bg-amber-500/[0.09] px-3 py-3 text-center text-xs font-semibold text-amber-200 transition hover:bg-amber-500/15"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="truncate">Ready Queue</span>
          </Link>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Today's Appointments"
          value={loading ? '—' : counts.total}
          sublabel={`${counts.expected} expected · ${counts.walkIns} walk-in`}
          icon={CalendarDays}
          tone="rose"
          href="/spa-desk/calendar"
        />
        <SpaKpiCard
          label="Waiting / Checked-in"
          value={loading ? '—' : counts.checkedIn}
          sublabel={`${counts.inProgress} in progress now`}
          icon={Clock}
          tone="amber"
          href="/spa-desk/live"
        />
        <SpaKpiCard
          label="Ready for Checkout"
          value={loading ? '—' : counts.checkoutReady}
          sublabel={`${counts.completed} completed today`}
          icon={CheckCircle2}
          tone="teal"
          href={access.canAccessPos ? '/spa-pos' : '/spa-desk/live'}
        />
        <SpaKpiCard
          label="Rooms Available"
          value={loading ? '—' : `${counts.availableRooms}/${rooms.length}`}
          sublabel={`${counts.activeTherapists} specialist(s) on roster`}
          icon={DoorOpen}
          tone="sky"
        />
      </div>

      {/* Main Split: Arrivals & Right Operational Rail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SpaSectionCard
          title="Arrivals & Waiting Queue"
          subtitle="Search, filter, and check guests in directly — therapists see them live immediately."
          icon={Users}
          className="lg:col-span-2"
          action={
            <button
              type="button"
              onClick={() => openBookingModal('FRONT_DESK')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d894a3]/30 bg-[#d894a3]/10 px-2.5 py-1 text-[11px] font-semibold text-[#f1c7d0] hover:bg-[#d894a3]/20"
            >
              <CalendarPlus className="h-3 w-3" />
              Book
            </button>
          }
        >
          {/* Queue Filter & Search Toolbar */}
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex w-fit rounded-xl border border-white/[0.08] bg-[#08111e] p-1 text-[11px]">
              {([
                ['ALL', 'All'],
                ['EXPECTED', `Expected (${counts.expected})`],
                ['WAITING', `Waiting (${counts.checkedIn})`],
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
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="Search guest or service…"
                className="h-8 w-full rounded-xl border border-white/[0.08] bg-[#08111e] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
              />
            </div>
          </div>

          {arrivalsQueue.length === 0 ? (
            <SpaEmptyState
              compact
              icon={CalendarDays}
              title={queueSearch ? 'No matching guests in queue' : 'No guests currently waiting or expected'}
              description="Create a booking or express walk-in right here without leaving your desk."
              action={
                <button
                  type="button"
                  onClick={() => openBookingModal('FRONT_DESK')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-bold text-[#15080d]"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  New Booking
                </button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {arrivalsQueue.slice(0, 10).map((a) => {
                const st = String(a.status || '').toUpperCase();
                const isWaiting = st === 'CHECKED_IN' || st === 'WAITING';
                const firstItem = Array.isArray(a.items) ? a.items[0] : null;
                const specialistName = firstItem?.therapist?.displayName || firstItem?.therapistName || null;
                const roomLabel = firstItem?.room?.name || (a.roomNumber ? `Room ${a.roomNumber}` : null);
                return (
                  <div
                    key={a.id}
                    className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 transition hover:border-white/[0.14] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[11px] font-bold ${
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
                            ? a.items
                                .map((i: any) => i.serviceNameSnapshot || i.service?.name || 'Service')
                                .join(', ')
                            : 'Scheduled visit'}
                        </p>
                        {(specialistName || roomLabel) && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                            {specialistName && (
                              <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-slate-300">
                                {specialistName}
                              </span>
                            )}
                            {roomLabel && (
                              <span className="rounded-md border border-teal-400/20 bg-teal-500/[0.08] px-2 py-0.5 text-teal-200">
                                {roomLabel}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {!isWaiting ? (
                        <button
                          type="button"
                          disabled={busyId === a.id}
                          onClick={() => void handleCheckIn(a.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-50"
                        >
                          {busyId === a.id ? 'Checking in…' : 'Check In'}
                        </button>
                      ) : (
                        <Link
                          href="/spa-desk/live"
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
                        >
                          Assign &amp; Start
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SpaSectionCard>

        {/* Right Column: Checkout Handoff + Specialists Roster */}
        <div className="min-w-0 space-y-4">
          <SpaSectionCard
            title={`Checkout Handoff (${checkoutQueue.length})`}
            subtitle="Completed treatments awaiting settlement."
            icon={CreditCard}
          >
            {checkoutQueue.length === 0 ? (
              <p className="text-xs text-slate-400">
                All completed treatments are settled.
              </p>
            ) : (
              <div className="space-y-2">
                {checkoutQueue.slice(0, 5).map((a) => {
                  const est = estimateApptTotal(a);
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-white">
                          {a.customerName || 'Guest'}
                        </p>
                        <p className="truncate text-[10px] text-slate-400">
                          {Array.isArray(a.items) && a.items.length > 0
                            ? a.items.map((i: any) => i.serviceNameSnapshot || i.service?.name || 'Service').join(', ')
                            : a.appointmentNumber || String(a.id).slice(0, 8)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {est > 0 && (
                          <span className="font-bold tabular-nums text-[#e5c177]">
                            {formatNaira(est)}
                          </span>
                        )}
                        {access.canAccessPos ? (
                          <Link
                            href={`/spa-pos/register?appointmentId=${encodeURIComponent(a.id)}`}
                            className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-[#041410] hover:bg-emerald-400"
                          >
                            POS →
                          </Link>
                        ) : (
                          <span className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-200">
                            Cashier
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard title="Specialists On Roster" icon={UserCheck}>
            {therapists.length === 0 ? (
              <p className="text-xs text-slate-400">No specialists found.</p>
            ) : (
              <div className="space-y-2.5">
                {therapists.slice(0, 6).map((t) => {
                  const active = t.isActive !== false;
                  const name = t.displayName || t.name || 'Specialist';
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-white/[0.04] text-[10px] font-bold text-slate-200">
                          {initials(name)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-white">{name}</p>
                          {t.specialties?.[0] && (
                            <p className="truncate text-[10px] text-slate-400">{t.specialties[0]}</p>
                          )}
                        </div>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-white/[0.06] text-slate-400'
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                        {active ? 'Ready' : 'Off'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </SpaSectionCard>
        </div>
      </div>

      <SpaQuickBookingModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        onBooked={() => void loadSnapshot(true)}
        initialSource={bookingSource}
        canAccessPos={access.canAccessPos}
        snapshot={snapshot}
      />

      <PosWalkInGuestModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        onCreated={() => void loadSnapshot(true)}
      />
    </div>
  );
}
