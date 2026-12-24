'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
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
  const { provider, isDesktopMode: isDesktop } = useLodgeCoreProvider();
  const [snapshot, setSnapshot] = useState<SpaSnapshotPayload | null>(null);
  const [liveConsults, setLiveConsults] = useState<LiveConsultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const loadSnapshot = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await provider.spa.getSnapshot({ date: todayStr });
      if (res.error) {
        toast.error(res.error);
      } else if (res.data) {
        setSnapshot(res.data as SpaSnapshotPayload);
      }
      try {
        const cRes = await provider.spa.mutateSetup('consultations', 'GET');
        if (!cRes.error && cRes.data) {
          setLiveConsults(
            ((cRes.data.rooms || []) as LiveConsultRow[]).filter(
              (r) => r.status === 'WAITING' || r.status === 'ACTIVE',
            ),
          );
        }
      } catch {
        // non-fatal
      }
      if (!silent) setLoading(false);
    },
    [provider, todayStr],
  );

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-teal-400" />
            <h1 className="text-xl font-bold text-white">Live Spa Floor Operations</h1>
            {isDesktop && (
              <span className="rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                Offline-Ready
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Real-time waiting lounge, active treatment timers, turnaround cleaning rooms, and completed sessions ready for Spa POS checkout.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/spa/consultations"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
          >
            <Video className="h-3.5 w-3.5" />
            Consultations{liveConsults.length > 0 ? ` (${liveConsults.length})` : ''}
          </Link>
          <Link
            href="/spa/calendar"
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            Open Calendar
          </Link>
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Floor
          </button>
        </div>
      </div>

      {liveConsults.length > 0 && (
        <section className="rounded-2xl border border-amber-400/35 bg-amber-500/[0.06] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
              <Video className="h-4 w-4" />
              Active &amp; Waiting Virtual Consultations ({liveConsults.length})
            </h2>
            <Link href="/spa/consultations" className="text-xs text-amber-200 hover:underline">
              Manage all →
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {liveConsults.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#08101c]/90 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-white">
                      {c.appointment?.customerName || 'Client'}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                        c.status === 'WAITING'
                          ? 'bg-amber-400 text-slate-950 animate-pulse'
                          : 'bg-emerald-500/20 text-emerald-200'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {c.channel} · {c.consultant?.displayName || 'Specialist'}
                  </div>
                </div>
                <Link
                  href={`/spa/consultations/${c.id}/room`}
                  className="shrink-0 rounded-lg bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-teal-400"
                >
                  Open
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/40 text-sm text-slate-400">
          Loading live spa floor…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          {/* Column 1: Waiting / Checked-In */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-amber-300">Waiting Lounge ({waitingRows.length})</h2>
              <span className="text-[11px] text-slate-400">Checked-in &amp; ready</span>
            </div>

            {waitingRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 py-10 text-center text-xs text-slate-500">
                No guests currently waiting.
              </div>
            ) : (
              waitingRows.map(({ appointment, item }) => (
                <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-sm font-semibold text-white">{appointment.customerName}</div>
                      <div className="text-[11px] text-slate-400">
                        {item.service?.name || 'Treatment'} • {formatTimeShort(item.scheduledStart)}
                      </div>
                    </div>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass('CHECKED_IN')}`}>
                      WAITING
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span>Therapist: {item.therapist?.displayName || 'Unassigned'}</span>
                    <span>Room: {item.room?.name || 'TBA'}</span>
                  </div>
                  {item.session && (
                    <button
                      type="button"
                      disabled={busyId === item.session.id}
                      onClick={() => void handleSessionAction(item.session!.id, 'START')}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" /> Start Treatment Session
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Column 2: Active Treatments */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-emerald-300">Active Treatments ({activeRows.length})</h2>
              <span className="text-[11px] text-slate-400">Pause-aware timers</span>
            </div>

            {activeRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 py-10 text-center text-xs text-slate-500">
                No active treatments on the floor.
              </div>
            ) : (
              activeRows.map(({ appointment, item }) => {
                const sess = item.session!;
                const elapsedSec = computeSessionElapsedSeconds(sess, nowMs);
                const expectedSec = (item.service?.durationMinutes ?? item.durationMinutes ?? 60) * 60;
                const delayed = elapsedSec > expectedSec;

                return (
                  <div
                    key={sess.id}
                    className={`rounded-xl border bg-slate-950 p-3.5 space-y-2.5 ${
                      delayed ? 'border-rose-500/50' : 'border-emerald-500/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-white">{appointment.customerName}</div>
                        <div className="text-[11px] text-teal-300">{item.service?.name || 'Treatment'}</div>
                      </div>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(sess.status)}`}>
                        {sess.status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-2">
                      <div className="flex items-center gap-1.5 font-mono text-sm font-bold text-white">
                        <Clock className={`h-4 w-4 ${delayed ? 'text-rose-400' : 'text-emerald-400'}`} />
                        {formatDurationClock(elapsedSec)}
                        <span className="text-[11px] font-normal text-slate-400">
                          / {Math.round(expectedSec / 60)}m
                        </span>
                      </div>
                      {delayed && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400">
                          <AlertTriangle className="h-3.5 w-3.5" /> Overrun
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{item.therapist?.displayName || 'Therapist'}</span>
                      <span>{item.room?.name || 'Room'}</span>
                    </div>

                    <div className="flex gap-2">
                      {sess.status === 'IN_PROGRESS' ? (
                        <button
                          type="button"
                          disabled={busyId === sess.id}
                          onClick={() => void handleSessionAction(sess.id, 'PAUSE')}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
                        >
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === sess.id}
                          onClick={() => void handleSessionAction(sess.id, 'RESUME')}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Resume
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === sess.id}
                        onClick={() => void handleSessionAction(sess.id, 'COMPLETE')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-teal-500 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-400"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Column 3: Rooms Turnaround + Awaiting Checkout */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-cyan-300">Treatment Room Board ({rooms.length})</h2>
                <DoorOpen className="h-4 w-4 text-cyan-400" />
              </div>

              {rooms.length === 0 ? (
                <div className="text-xs text-slate-500">No treatment rooms configured.</div>
              ) : (
                <div className="space-y-2">
                  {rooms.map((rm) => (
                    <div
                      key={rm.id}
                      className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5"
                    >
                      <div>
                        <div className="text-xs font-semibold text-white">{rm.name}</div>
                        <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(rm.status)}`}>
                          {rm.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {rm.status === 'CLEANING' && (
                          <button
                            type="button"
                            disabled={busyId === rm.id}
                            onClick={() => void handleRoomStatus(rm.id, 'AVAILABLE')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                          >
                            <Sparkles className="h-3 w-3" /> Mark Ready
                          </button>
                        )}
                        {rm.status === 'AVAILABLE' && (
                          <button
                            type="button"
                            disabled={busyId === rm.id}
                            onClick={() => void handleRoomStatus(rm.id, 'MAINTENANCE')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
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
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                          >
                            Reopen
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <h2 className="text-sm font-bold text-teal-300">Completed / Ready for POS ({completedApps.length})</h2>
              {completedApps.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
                  No completed treatments pending checkout.
                </div>
              ) : (
                completedApps.map((app) => {
                  const total = (app.items ?? []).reduce((acc, it) => acc + Number(it.unitPrice ?? it.price ?? 0), 0);
                  return (
                    <div key={app.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-xs font-semibold text-white">{app.customerName}</div>
                          <div className="text-[11px] text-slate-400">
                            {app.items.map((i) => i.service?.name || 'Treatment').join(', ')}
                          </div>
                        </div>
                        <span className="text-xs font-bold text-teal-300">{formatNaira(total)}</span>
                      </div>
                      <Link
                        href={`/spa/pos?appointmentId=${encodeURIComponent(app.id)}`}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-500 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-400"
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Checkout in Spa POS
                      </Link>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
