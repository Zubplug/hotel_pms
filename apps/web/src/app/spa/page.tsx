'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  Gift,
  Monitor,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  computeSessionElapsedSeconds,
  formatDurationClock,
  formatNaira,
  formatTimeShort,
  SpaRoomLite,
  statusBadgeClass,
} from '@/lib/spa/phase2-types';
import type { CommandCenterState } from '@/lib/spa/scheduler-engine';

type CommandCenterPayload = {
  operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
  propertyId: string;
  defaultLocationId: string;
  offlineSnapshot?: boolean;
  locations: Array<{
    id: string;
    name: string;
    code: string;
    timezone: string;
    defaultTurnaroundMinutes: number;
    allowOnlineBooking: boolean;
    posOutlet: { id: string; name: string; type: string; posType: string; desktopTerminalEnabled: boolean } | null;
    warehouse: { id: string; name: string; isActive: boolean } | null;
  }>;
  rooms: SpaRoomLite[];
  setupCounts: {
    services: number;
    therapists: number;
    rooms: number;
    equipment: number;
  };
  kpis: {
    todayServiceRevenue: number;
    todayRetailRevenue: number;
    membershipRedemptionsToday: number;
    outstandingCommissionLiability: number;
    lowStockCount: number;
    expiringBatchesCount: number;
    posConversionPct: number;
  };
  opsBoard: CommandCenterState;
};

export default function SpaCommandCenterPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [data, setData] = useState<CommandCenterPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showSetup, setShowSetup] = useState(false);

  const loadCommandCenter = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await provider.spa.getCommandCenter();
      if (res.error) {
        setError(res.error);
      } else if (res.data) {
        setError('');
        setData(res.data as CommandCenterPayload);
      }
      if (!silent) setLoading(false);
    },
    [provider],
  );

  useEffect(() => {
    void loadCommandCenter();
    const poll = setInterval(() => void loadCommandCenter(true), 20_000);
    return () => clearInterval(poll);
  }, [loadCommandCenter]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function handleQuickCheckIn(appointmentId: string) {
    setBusyId(appointmentId);
    const res = await provider.spa.updateAppointmentStatus(appointmentId, 'CHECK_IN');
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Guest checked in');
    await loadCommandCenter(true);
  }

  async function handleMarkRoomReady(roomId: string) {
    setBusyId(roomId);
    const res = await provider.spa.updateRoomStatus(roomId, 'AVAILABLE');
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Treatment room marked Available');
    await loadCommandCenter(true);
  }

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        Loading Live Spa Command Center…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const primaryLocation = data.locations[0];
  const { opsBoard, kpis, setupCounts } = data;
  const { counts } = opsBoard;

  const setupChecklist = [
    {
      label: 'Spa Location, Outlet & Store provisioned',
      done: Boolean(primaryLocation?.posOutlet && primaryLocation?.warehouse),
      href: '/spa/settings',
    },
    {
      label: `Treatments & Services configured (${setupCounts.services} active)`,
      done: setupCounts.services > 0,
      href: '/spa/services',
    },
    {
      label: `Therapists & Specialties added (${setupCounts.therapists} active)`,
      done: setupCounts.therapists > 0,
      href: '/spa/therapists',
    },
    {
      label: `Treatment Rooms configured (${setupCounts.rooms} active)`,
      done: setupCounts.rooms > 0,
      href: '/spa/rooms',
    },
  ];
  const completedSteps = setupChecklist.filter((step) => step.done).length;
  const setupIncomplete = completedSteps < setupChecklist.length;

  return (
    <div className="space-y-6 max-w-7xl">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-teal-400" />
            <h1 className="text-2xl font-bold tracking-tight text-white">
              {primaryLocation?.name || 'Spa Command Center'}
            </h1>
            {isDesktopMode && (
              <span className="rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                Offline-Ready
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {data.operatingMode === 'HOTEL_INTEGRATED'
              ? 'Hotel PMS + Spa live operational board, revenue pulse, therapist load, and room turnaround.'
              : 'Standalone Spa live operational board — appointments, active treatments, POS & stock control.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200">
            <Building2 className="h-3.5 w-3.5" />
            {data.operatingMode === 'HOTEL_INTEGRATED' ? 'Hotel PMS + Spa' : 'Standalone Spa'}
          </span>
          <Link
            href="/spa/calendar"
            className="rounded-xl bg-teal-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 transition"
          >
            + Quick Booking
          </Link>
          <Link
            href="/spa/pos"
            className="rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/[0.1] transition"
          >
            Open Spa POS
          </Link>
          <button
            type="button"
            onClick={() => void loadCommandCenter()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0e192b] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Delayed Appointments Alert Banner */}
      {opsBoard.delayedQueue.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              Delayed Arrivals ({opsBoard.delayedQueue.length})
            </div>
            <Link href="/spa/calendar" className="text-xs font-semibold text-amber-200 underline">
              Manage on Calendar
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {opsBoard.delayedQueue.map(({ appointment, item, delayMinutes }) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-[#091220] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">{appointment.customerName}</div>
                  <div className="truncate text-[11px] text-amber-300">
                    {delayMinutes}m overdue • {item.service?.name || 'Treatment'} ({formatTimeShort(appointment.scheduledStart)})
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === appointment.id}
                  onClick={() => void handleQuickCheckIn(appointment.id)}
                  className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                >
                  Check In
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Commercial & Financial Pulse Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/spa/reports"
          className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 hover:border-teal-400/40 transition"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Today&apos;s Service Revenue</span>
            <Sparkles className="h-4 w-4 text-teal-300" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-white">
            {data.offlineSnapshot ? 'Offline' : formatNaira(kpis.todayServiceRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-400">GL 4150 • {kpis.posConversionPct}% POS conversion (30d)</p>
        </Link>

        <Link
          href="/spa/reports"
          className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 hover:border-indigo-400/40 transition"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Today&apos;s Retail Sales</span>
            <ShoppingBag className="h-4 w-4 text-indigo-300" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-white">
            {data.offlineSnapshot ? 'Offline' : formatNaira(kpis.todayRetailRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-400">GL 4160 • Separate retail P&amp;L</p>
        </Link>

        <Link
          href="/spa/memberships"
          className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 hover:border-rose-400/40 transition"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Membership Redemptions</span>
            <Gift className="h-4 w-4 text-rose-300" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-white">{kpis.membershipRedemptionsToday}</p>
          <p className="mt-1 text-xs text-slate-400">Prepaid credits redeemed today</p>
        </Link>

        <Link
          href="/spa/commissions"
          className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 hover:border-amber-400/40 transition"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Commission Liability (30d)</span>
            <Wallet className="h-4 w-4 text-amber-300" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-white">
            {data.offlineSnapshot ? 'Offline' : formatNaira(kpis.outstandingCommissionLiability)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Low stock: {kpis.lowStockCount} • Expiring lots: {kpis.expiringBatchesCount}
          </p>
        </Link>
      </div>

      {/* Live Floor Operational Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-white/[0.06] bg-[#091220] p-3.5">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Appointments Today</div>
          <div className="mt-1 text-xl font-bold text-white">{counts.appointmentsToday}</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-[#091220] p-3.5">
          <div className="text-[11px] font-semibold uppercase text-amber-400">Waiting Guests</div>
          <div className="mt-1 text-xl font-bold text-amber-300">{counts.waitingGuests}</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-[#091220] p-3.5">
          <div className="text-[11px] font-semibold uppercase text-emerald-400">Active Sessions</div>
          <div className="mt-1 text-xl font-bold text-emerald-300">{counts.activeTreatments}</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-[#091220] p-3.5">
          <div className="text-[11px] font-semibold uppercase text-cyan-400">Available Therapists</div>
          <div className="mt-1 text-xl font-bold text-cyan-300">
            {counts.availableTherapists}/{counts.availableTherapists + counts.workingTherapists}
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-[#091220] p-3.5">
          <div className="text-[11px] font-semibold uppercase text-teal-400">Room Utilization</div>
          <div className="mt-1 text-xl font-bold text-teal-300">{counts.roomUtilizationPct}%</div>
        </div>
      </div>

      {/* Live Operational Board: Active Sessions, Upcoming/Waiting, Awaiting Checkout */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Column 1: Active Treatments */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Clock className="h-4 w-4 text-emerald-400" />
              Active Treatments ({opsBoard.activeSessions.length})
            </h2>
            <Link href="/spa/live" className="text-xs text-teal-300 hover:underline">
              Live Floor →
            </Link>
          </div>
          {opsBoard.activeSessions.length === 0 ? (
            <p className="rounded-xl border border-white/[0.05] bg-[#091220] p-5 text-center text-xs text-slate-500">
              No treatment sessions are currently running.
            </p>
          ) : (
            <div className="space-y-2.5">
              {opsBoard.activeSessions.map(({ appointment, item }) => {
                const elapsed = computeSessionElapsedSeconds(item.session, nowMs);
                const targetMins = item.service?.durationMinutes ?? 60;
                return (
                  <div key={item.id} className="rounded-xl border border-emerald-500/25 bg-[#091220] p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">{appointment.customerName}</span>
                      <span className="font-mono font-bold text-emerald-300">
                        {formatDurationClock(elapsed)} / {targetMins}m
                      </span>
                    </div>
                    <div className="text-slate-300">{item.service?.name || 'Treatment'}</div>
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>{item.therapist?.displayName || 'Therapist'}</span>
                      <span>{item.room?.name || 'Room'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Column 2: Waiting + Upcoming */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-sky-400" />
              Waiting &amp; Upcoming ({opsBoard.waitingQueue.length + opsBoard.upcomingQueue.length})
            </h2>
            <Link href="/spa/calendar" className="text-xs text-teal-300 hover:underline">
              Calendar →
            </Link>
          </div>
          {opsBoard.waitingQueue.length === 0 && opsBoard.upcomingQueue.length === 0 ? (
            <p className="rounded-xl border border-white/[0.05] bg-[#091220] p-5 text-center text-xs text-slate-500">
              No waiting or upcoming appointments left today.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {opsBoard.waitingQueue.map(({ appointment, item }) => (
                <div key={item.id} className="rounded-xl border border-amber-500/30 bg-[#091220] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{appointment.customerName}</span>
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      WAITING
                    </span>
                  </div>
                  <div className="text-slate-300">{item.service?.name || 'Treatment'}</div>
                  <div className="text-[11px] text-slate-400">
                    {item.therapist?.displayName || 'Unassigned'} • {item.room?.name || 'No room'}
                  </div>
                </div>
              ))}
              {opsBoard.upcomingQueue.slice(0, 6).map((app) => (
                <div key={app.id} className="rounded-xl border border-white/[0.06] bg-[#091220] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{app.customerName}</span>
                    <span className="font-mono text-sky-300">{formatTimeShort(app.scheduledStart)}</span>
                  </div>
                  <div className="text-slate-400">
                    {app.items.map((i) => i.service?.name || 'Treatment').join(', ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Column 3: Completed Awaiting Checkout */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-teal-400" />
              Awaiting POS Checkout ({opsBoard.awaitingCheckout.length})
            </h2>
            <Link href="/spa/pos" className="text-xs text-teal-300 hover:underline">
              Spa POS →
            </Link>
          </div>
          {opsBoard.awaitingCheckout.length === 0 ? (
            <p className="rounded-xl border border-white/[0.05] bg-[#091220] p-5 text-center text-xs text-slate-500">
              All completed treatments have been settled.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {opsBoard.awaitingCheckout.map((app) => (
                <div
                  key={app.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-teal-500/25 bg-[#091220] p-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-white">{app.customerName}</div>
                    <div className="truncate text-[11px] text-slate-400">
                      {app.items.map((i) => i.service?.name || 'Treatment').join(', ')}
                    </div>
                  </div>
                  <Link
                    href={`/spa/pos?appointmentId=${encodeURIComponent(app.id)}`}
                    className="shrink-0 rounded-lg bg-teal-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-teal-400"
                  >
                    Checkout
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Treatment Rooms & Therapist Live Capacity */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <DoorOpen className="h-4 w-4 text-cyan-300" />
              Treatment Rooms ({counts.availableRooms} Ready / {counts.occupiedRooms} Occupied / {counts.cleaningRooms} Cleaning)
            </h2>
            <Link href="/spa/rooms" className="text-xs text-teal-300 hover:underline">
              Manage Rooms
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {data.rooms.map((rm) => (
              <div key={rm.id} className="rounded-xl border border-white/[0.06] bg-[#091220] p-3 text-xs space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-semibold text-white">{rm.name}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(rm.status)}`}>
                    {rm.status}
                  </span>
                </div>
                {rm.status === 'CLEANING' && (
                  <button
                    type="button"
                    disabled={busyId === rm.id}
                    onClick={() => void handleMarkRoomReady(rm.id)}
                    className="w-full rounded-lg bg-emerald-500/20 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                  >
                    Mark Ready
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-300" />
              Therapist Floor Availability
            </h2>
            <Link href="/spa/therapists" className="text-xs text-teal-300 hover:underline">
              Therapists
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {opsBoard.therapistStatuses.map((th) => (
              <div
                key={th.id}
                className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#091220] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">{th.displayName}</div>
                  <div className="truncate text-[11px] text-slate-400">
                    {th.currentService ? `In: ${th.currentService}` : `${th.bookingsToday} booking(s) today`}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    th.status === 'IN_SESSION'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {th.status === 'IN_SESSION' ? 'Busy' : 'Free'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Collapsible Foundation Checklist & Desktop Provisioning */}
      <div className="grid gap-6 lg:grid-cols-[1.35fr_0.95fr]">
        <section className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Spa Setup Checklist</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {completedSteps}/{setupChecklist.length} core foundation items configured
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSetup((v) => !v)}
              className="rounded-lg border border-white/10 px-3 py-1 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              {showSetup || setupIncomplete ? 'Hide Steps' : 'Show Steps'}
            </button>
          </div>

          {(showSetup || setupIncomplete) && (
            <div className="mt-4 space-y-2">
              {setupChecklist.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#091220] px-4 py-2.5 hover:border-rose-400/35 transition"
                >
                  <div className="flex items-center gap-3">
                    <CheckCircle2
                      className={`h-4 w-4 shrink-0 ${item.done ? 'text-emerald-400' : 'text-slate-600'}`}
                    />
                    <span className={`text-xs ${item.done ? 'text-slate-200' : 'text-slate-300 font-medium'}`}>
                      {item.label}
                    </span>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-500" />
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-cyan-300" />
            <h2 className="text-sm font-semibold text-white">Outlet, Store &amp; Offline Terminals</h2>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#091220] p-3 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-400">POS Outlet</span>
              <span className="text-slate-200 font-medium">{primaryLocation?.posOutlet?.name || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Linked Store</span>
              <span className="text-slate-200">{primaryLocation?.warehouse?.name || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Low Stock / Expiring</span>
              <span className="text-amber-300 font-medium">
                {kpis.lowStockCount} low • {kpis.expiringBatchesCount} expiring
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/spa/settings"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-white hover:bg-white/[0.1]"
            >
              <Package className="h-3.5 w-3.5" />
              Locations &amp; Online Booking Link
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
