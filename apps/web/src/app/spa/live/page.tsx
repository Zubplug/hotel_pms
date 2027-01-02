'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Video,
  Wrench,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useSpaShellRoutes } from '@/lib/spa/useSpaShellRoutes';
import { resolveSpaWorkspaceAccess } from '@/lib/spa/workspace-access';
import {
  computeSessionElapsedSeconds,
  formatDurationClock,
  formatNaira,
  formatTimeShort,
  SpaAppointmentItemLite,
  SpaAppointmentLite,
  SpaSnapshotPayload,
  statusBadgeClass,
} from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
} from '@/components/spa/admin/SpaAdminPrimitives';

type FlattenedSessionRow = {
  appointment: SpaAppointmentLite;
  item: SpaAppointmentItemLite;
};

type LiveConsultRow = {
  id: string;
  status: string;
  channel: string;
  scheduledStart: string;
  consultant?: { displayName?: string | null } | null;
  appointment?: { customerName?: string | null } | null;
};

export default function SpaLiveOperationsPage() {
  const pathname = usePathname() || '/spa/live';
  const { data: session } = useLodgeCoreSession();
  const { provider, isDesktopMode: isDesktop } = useLodgeCoreProvider();
  const showPosHandoff = useMemo(() => {
    if (!pathname.startsWith('/spa-desk') && !pathname.startsWith('/spa-pos')) return false;
    return resolveSpaWorkspaceAccess(session?.user as any).canAccessPos;
  }, [pathname, session?.user]);
  const [snapshot, setSnapshot] = useState<SpaSnapshotPayload | null>(null);
  const { isAdminShell, calendarHref, consultationsHref } = useSpaShellRoutes();
  const [liveConsults, setLiveConsults] = useState<LiveConsultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const loadSnapshot = useCallback(
    async (silent = false) => {
      const cacheKey = `spa_live:${todayStr}`;
      const cached = !silent
        ? getSpaViewCache<{ snapshot: SpaSnapshotPayload; liveConsults: LiveConsultRow[] }>(cacheKey)
        : null;
      if (cached) {
        setSnapshot(cached.snapshot);
        setLiveConsults(cached.liveConsults);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      let nextSnap: SpaSnapshotPayload | null = cached?.snapshot ?? null;
      let nextConsults: LiveConsultRow[] = cached?.liveConsults ?? [];
      const res = await provider.spa.getSnapshot({ date: todayStr });
      if (res.error) {
        if (!cached) toast.error(res.error);
      } else if (res.data) {
        nextSnap = res.data as SpaSnapshotPayload;
        setSnapshot(nextSnap);
      }
      if (!isDesktop) {
        try {
          const cRes = await provider.spa.mutateSetup('consultations', 'GET');
          if (!cRes.error && cRes.data) {
            nextConsults = ((cRes.data.rooms || []) as LiveConsultRow[]).filter(
              (r) => r.status === 'WAITING' || r.status === 'ACTIVE',
            );
            setLiveConsults(nextConsults);
          }
        } catch {
          // non-fatal
        }
      }
      if (nextSnap) {
        setSpaViewCache(cacheKey, { snapshot: nextSnap, liveConsults: nextConsults });
      }
      if (!silent) setLoading(false);
    },
    [provider, todayStr, isDesktop],
  );

  useSpaPageLoading(loading && !snapshot);

  useEffect(() => {
    void loadSnapshot();
    const poll = setInterval(() => void loadSnapshot(true), 15_000);
    return () => clearInterval(poll);
  }, [loadSnapshot]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function handleSessionAction(sessionId: string, action: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE') {
    setBusyId(sessionId);
    const res = await provider.spa.transitionSession(sessionId, action);
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Session ${action.toLowerCase()} recorded`);
    await loadSnapshot(true);
  }

  async function handleRoomStatus(roomId: string, status: 'AVAILABLE' | 'CLEANING' | 'MAINTENANCE') {
    setBusyId(roomId);
    const res = await provider.spa.updateRoomStatus(roomId, status);
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Room marked ${status}`);
    await loadSnapshot(true);
  }

  const appointments = snapshot?.appointments ?? [];

  const { waitingRows, activeRows, completedApps } = useMemo(() => {
    const waiting: FlattenedSessionRow[] = [];
    const active: FlattenedSessionRow[] = [];
    const completed: SpaAppointmentLite[] = [];

    for (const app of appointments) {
      if (app.status === 'CANCELLED' || app.status === 'NO_SHOW') continue;
      if (app.status === 'COMPLETED') {
        completed.push(app);
        continue;
      }
      for (const item of app.items ?? []) {
        const st = item.session?.status || item.status;
        if (st === 'IN_PROGRESS' || st === 'PAUSED') {
          active.push({ appointment: app, item });
        } else if (app.status === 'CHECKED_IN' && st === 'READY') {
          waiting.push({ appointment: app, item });
        }
      }
    }
    return { waitingRows: waiting, activeRows: active, completedApps: completed };
  }, [appointments]);

  const rooms = snapshot?.rooms ?? [];
  const availableRoomsCount = useMemo(() => rooms.filter((r) => r.status === 'AVAILABLE').length, [rooms]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Real-Time Floor Operations"
        title="Live Spa Floor"
        description="Waiting lounge, pause-aware active treatment timers, turnaround cleaning rooms, and completed sessions ready for POS checkout."
        badges={
          isDesktop ? (
            <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
              Offline-Ready
            </span>
          ) : undefined
        }
        actions={
          <>
            <Link
              href={consultationsHref}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 sm:text-sm"
            >
              <Video className="h-3.5 w-3.5" />
              Consultations{liveConsults.length > 0 ? ` (${liveConsults.length})` : ''}
            </Link>
            <Link href={calendarHref} className={spaSecondaryBtnClass}>
              Open Calendar
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard label="Waiting Lounge" value={waitingRows.length} sublabel="Checked-in & ready" icon={Clock} tone="amber" />
        <SpaKpiCard label="Active Treatments" value={activeRows.length} sublabel="Live timers running" icon={Activity} tone="teal" />
        <SpaKpiCard
          label="Rooms Available"
          value={`${availableRoomsCount}/${rooms.length}`}
          sublabel="Ready for seating"
          icon={DoorOpen}
          tone="sky"
          href={isAdminShell ? '/spa/rooms' : undefined}
        />
        <SpaKpiCard
          label="Pending Settlement"
          value={completedApps.length}
          sublabel="Awaiting cashier"
          icon={CreditCard}
          tone="gold"
        />
      </div>

      {liveConsults.length > 0 && (
        <section className="space-y-2.5 rounded-2xl border border-amber-400/30 bg-amber-500/[0.06] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
              <Video className="h-4 w-4" />
              Active &amp; Waiting Virtual Consultations ({liveConsults.length})
            </h2>
            <Link href={consultationsHref} className="text-xs font-medium text-amber-200 hover:underline">
              Manage all →
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {liveConsults.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#08111e] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-white">
                      {c.appointment?.customerName || 'Client'}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                        c.status === 'WAITING'
                          ? 'animate-pulse bg-amber-400 text-slate-950'
                          : 'bg-teal-500/20 text-teal-200'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                  <div className="truncate text-[11px] text-slate-400">
                    {c.channel} · {c.consultant?.displayName || 'Specialist'}
                  </div>
                </div>
                <Link
                  href={isAdminShell ? `/spa/consultations/${c.id}/room` : consultationsHref}
                  className="shrink-0 rounded-lg bg-[#d894a3] px-2.5 py-1 text-[11px] font-semibold text-[#15080d] transition hover:brightness-105"
                >
                  Open
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading && !snapshot ? (
        <SpaContentSkeleton variant="cards" rows={3} />
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          {/* Column 1: Waiting / Checked-In */}
          <SpaSectionCard
            title={`Waiting Lounge (${waitingRows.length})`}
            subtitle="Checked-in & ready to begin"
            icon={Clock}
          >
            {waitingRows.length === 0 ? (
              <SpaEmptyState icon={Clock} title="No guests waiting" description="Checked-in guests ready for treatment appear here." compact />
            ) : (
              <div className="space-y-3">
                {waitingRows.map(({ appointment, item }) => (
                  <div key={item.id} className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-white">{appointment.customerName}</div>
                        <div className="text-[11px] text-slate-400">
                          {item.service?.name || 'Treatment'} • {formatTimeShort(item.scheduledStart)}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass('CHECKED_IN')}`}>
                        WAITING
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                      <span className="truncate">Therapist: {item.therapist?.displayName || 'Unassigned'}</span>
                      <span className="shrink-0">Room: {item.room?.name || 'TBA'}</span>
                    </div>
                    {item.session && (
                      <button
                        type="button"
                        disabled={busyId === item.session.id}
                        onClick={() => void handleSessionAction(item.session!.id, 'START')}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-400 py-2 text-xs font-semibold text-[#041b17] transition hover:bg-teal-300 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" /> Start Treatment Session
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>

          {/* Column 2: Active Treatments */}
          <SpaSectionCard
            title={`Active Treatments (${activeRows.length})`}
            subtitle="Pause-aware session timers"
            icon={Activity}
          >
            {activeRows.length === 0 ? (
              <SpaEmptyState icon={Activity} title="Floor is clear" description="No active treatments are running right now." compact />
            ) : (
              <div className="space-y-3">
                {activeRows.map(({ appointment, item }) => {
                  const sess = item.session!;
                  const elapsedSec = computeSessionElapsedSeconds(sess, nowMs);
                  const expectedSec = (item.service?.durationMinutes ?? item.durationMinutes ?? 60) * 60;
                  const delayed = elapsedSec > expectedSec;

                  return (
                    <div
                      key={sess.id}
                      className={`space-y-2.5 rounded-xl border bg-[#08111e] p-3.5 ${
                        delayed ? 'border-[#d894a3]/50' : 'border-teal-400/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-white">{appointment.customerName}</div>
                          <div className="text-[11px] text-teal-300">{item.service?.name || 'Treatment'}</div>
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(sess.status)}`}>
                          {sess.status}
                        </span>
                      </div>

                      <div className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#0c1624] px-3 py-2">
                        <div className="flex items-center gap-1.5 font-mono text-sm font-semibold text-white tabular-nums">
                          <Clock className={`h-4 w-4 ${delayed ? 'text-[#e5aeb9]' : 'text-teal-300'}`} />
                          {formatDurationClock(elapsedSec)}
                          <span className="text-[11px] font-normal text-slate-400">/ {Math.round(expectedSec / 60)}m</span>
                        </div>
                        {delayed && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#e5aeb9]">
                            <AlertTriangle className="h-3.5 w-3.5" /> Overrun
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>{item.therapist?.displayName || 'Therapist'}</span>
                        <span>{item.room?.name || 'Room'}</span>
                      </div>

                      {!isAdminShell && (
                        <div className="flex gap-2">
                          {sess.status === 'IN_PROGRESS' ? (
                            <button
                              type="button"
                              disabled={busyId === sess.id}
                              onClick={() => void handleSessionAction(sess.id, 'PAUSE')}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-amber-400/30 bg-amber-500/10 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                            >
                              <Pause className="h-3.5 w-3.5" /> Pause
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === sess.id}
                              onClick={() => void handleSessionAction(sess.id, 'RESUME')}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-teal-400/30 bg-teal-500/10 py-1.5 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/20 disabled:opacity-50"
                            >
                              <RotateCcw className="h-3.5 w-3.5" /> Resume
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === sess.id}
                            onClick={() => void handleSessionAction(sess.id, 'COMPLETE')}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-teal-400 py-1.5 text-xs font-semibold text-[#041b17] transition hover:bg-teal-300 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SpaSectionCard>

          {/* Column 3: Rooms Turnaround + Awaiting Checkout */}
          <div className="space-y-5">
            <SpaSectionCard title={`Treatment Room Board (${rooms.length})`} subtitle="Live housekeeping & maintenance" icon={DoorOpen}>
              {rooms.length === 0 ? (
                <SpaEmptyState icon={DoorOpen} title="No treatment rooms configured" compact />
              ) : (
                <div className="space-y-2">
                  {rooms.map((rm) => (
                    <div
                      key={rm.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">{rm.name}</div>
                        <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(rm.status)}`}>
                          {rm.status}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {rm.status === 'CLEANING' && (
                          <button
                            type="button"
                            disabled={busyId === rm.id}
                            onClick={() => void handleRoomStatus(rm.id, 'AVAILABLE')}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-400 px-2.5 py-1 text-[11px] font-semibold text-[#041b17] transition hover:bg-teal-300"
                          >
                            <Sparkles className="h-3 w-3" /> Mark Ready
                          </button>
                        )}
                        {rm.status === 'AVAILABLE' && (
                          <button
                            type="button"
                            disabled={busyId === rm.id}
                            onClick={() => void handleRoomStatus(rm.id, 'MAINTENANCE')}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1 text-[11px] text-slate-300 transition hover:bg-white/[0.08]"
                            title="Put room under maintenance"
                          >
                            <Wrench className="h-3 w-3" />
                          </button>
                        )}
                        {rm.status === 'MAINTENANCE' && (
                          <button
                            type="button"
                            disabled={busyId === rm.id}
                            onClick={() => void handleRoomStatus(rm.id, 'AVAILABLE')}
                            className="rounded-lg border border-teal-400/30 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200 transition hover:bg-teal-500/25"
                          >
                            Reopen
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SpaSectionCard>

            <SpaSectionCard title={`Ready for POS (${completedApps.length})`} subtitle="Completed treatments awaiting checkout" icon={CreditCard}>
              {completedApps.length === 0 ? (
                <SpaEmptyState icon={CreditCard} title="No pending checkouts" compact />
              ) : (
                <div className="space-y-2.5">
                  {completedApps.map((app) => {
                    const total = (app.items ?? []).reduce((acc, it) => acc + Number(it.unitPrice ?? it.price ?? 0), 0);
                    return (
                      <div key={app.id} className="space-y-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-white">{app.customerName}</div>
                            <div className="truncate text-[11px] text-slate-400">
                              {app.items.map((i) => i.service?.name || 'Treatment').join(', ')}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs font-semibold text-[#e5c177] tabular-nums">
                            {formatNaira(total)}
                          </span>
                        </div>
                        {showPosHandoff ? (
                          <Link
                            href={`/spa-pos/register?appointmentId=${encodeURIComponent(app.id)}`}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] py-1.5 text-xs font-semibold text-[#15080d] transition hover:brightness-105"
                          >
                            <CreditCard className="h-3.5 w-3.5" /> Checkout in Spa POS
                          </Link>
                        ) : (
                          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 py-1.5 text-center text-[11px] font-semibold text-amber-200">
                            Pending Cashier Settlement
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </SpaSectionCard>
          </div>
        </div>
      )}
    </div>
  );
}
