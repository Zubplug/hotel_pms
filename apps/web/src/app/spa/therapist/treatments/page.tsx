'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  DoorOpen,
  Play,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  computeElapsedSeconds,
  formatClock,
  formatTimeLabel,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const TREATMENTS_TODAY_CACHE_KEY = 'spa_therapist_treatments_today';

type TreatmentsCachePayload = {
  sessions: SessionQueueItem[];
  linked: boolean;
};

type SessionQueueItem = {
  appointmentItemId: string;
  appointmentId: string;
  appointmentNumber: string;
  appointmentStatus: string;
  sessionId: string | null;
  sessionStatus: string;
  startedAt: string | null;
  pausedAt: string | null;
  totalPausedSeconds: number;
  completedAt: string | null;
  customerName: string;
  customerType: string;
  roomNumberSnapshot: string | null;
  serviceName: string;
  serviceCategory: string | null;
  variantName: string | null;
  allowPause: boolean;
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  roomName: string | null;
  hasConsentSigned: boolean;
  stepsTotal: number;
  stepsCompleted: number;
};

export default function SpaTherapistTreatmentsPage() {
  const [sessions, setSessions] = useState<SessionQueueItem[]>([]);
  const [linked, setLinked] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useSpaPageLoading(loading && sessions.length === 0);

  const loadQueue = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<TreatmentsCachePayload>(TREATMENTS_TODAY_CACHE_KEY) : null;
    if (cached) {
      setSessions(cached.sessions);
      setLinked(cached.linked);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch('/api/v1/spa/therapist/sessions?filter=today', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) {
          setError(body?.error || "Unable to load today's treatments.");
        }
      } else {
        const next: TreatmentsCachePayload = {
          sessions: body.sessions || [],
          linked: body.linked !== false,
        };
        setSessions(next.sessions);
        setLinked(next.linked);
        setSpaViewCache(TREATMENTS_TODAY_CACHE_KEY, next);
      }
    } catch {
      if (!silent && !cached) {
        setError("Network error while loading today's treatments.");
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
    const poll = setInterval(() => void loadQueue(true), 20_000);
    return () => clearInterval(poll);
  }, [loadQueue]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function startSession(sessionId: string) {
    setBusyId(sessionId);
    try {
      const res = await fetch(`/api/v1/spa/sessions/${encodeURIComponent(sessionId)}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'START', operationId: crypto.randomUUID() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || 'Could not start treatment.');
      } else {
        toast.success('Treatment session started.');
        await loadQueue(true);
      }
    } catch {
      toast.error('Network error while starting treatment.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Treatment Queue
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Today&apos;s Treatments</h1>
          <p className="mt-1 text-sm text-slate-400">
            Start assigned treatments, monitor timers, and open each session execution workspace.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadQueue()}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      {!linked && (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-sm text-amber-100">
          No active <code className="rounded bg-black/20 px-1">SpaTherapist</code> profile is linked to your account.
        </div>
      )}

      {loading && sessions.length === 0 ? (
        <SpaContentSkeleton variant="cards" rows={4} />
      ) : error ? (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-rose-300" />
          {error}
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">No treatments queued for today</p>
          <p className="mt-1 text-xs text-slate-400">Assigned treatments for today will appear here automatically.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {sessions.map((s) => {
            const elapsed = computeElapsedSeconds(s.startedAt, s.pausedAt, s.totalPausedSeconds, nowMs);
            const isActive = s.sessionStatus === 'IN_PROGRESS' || s.sessionStatus === 'PAUSED';
            const canStart = s.sessionId && s.sessionStatus === 'READY';
            return (
              <div
                key={s.appointmentItemId}
                className={cn(
                  'rounded-2xl border bg-[#0c1624] p-5',
                  isActive ? 'border-teal-400/35' : 'border-white/[0.07]',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#e2aeb9]">
                        {s.appointmentNumber}
                      </span>
                      <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold', therapistStatusBadge(s.sessionStatus))}>
                        {therapistStatusLabel(s.sessionStatus)}
                      </span>
                    </div>
                    <h2 className="mt-1.5 truncate text-base font-bold text-white">{s.serviceName}</h2>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-300">
                      <User className="h-3.5 w-3.5 text-slate-500" />
                      {s.customerName}
                      {s.variantName && <span className="text-slate-500">· {s.variantName}</span>}
                    </p>
                  </div>

                  {isActive && (
                    <div className="shrink-0 rounded-xl border border-teal-400/25 bg-teal-500/10 px-2.5 py-1 font-mono text-sm font-bold text-teal-200">
                      {formatClock(elapsed)}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {formatTimeLabel(s.scheduledStart)} ({s.durationMinutes} min)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <DoorOpen className="h-3.5 w-3.5" />
                    {s.roomName || 'Room pending'}
                  </span>
                  {s.stepsTotal > 0 && (
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      {s.stepsCompleted}/{s.stepsTotal} steps
                    </span>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                  {canStart && (
                    <button
                      type="button"
                      disabled={busyId === s.sessionId}
                      onClick={() => void startSession(s.sessionId!)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {busyId === s.sessionId ? 'Starting…' : 'Start Treatment'}
                    </button>
                  )}
                  {s.sessionId ? (
                    <Link
                      href={`/spa/therapist/sessions/${s.sessionId}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/10 px-3.5 py-2 text-xs font-semibold text-[#f2c8d1] hover:bg-[#d894a3]/20"
                    >
                      {isActive ? <Activity className="h-3.5 w-3.5" /> : null}
                      {isActive ? 'Continue Session' : 'Open Session'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <Link
                      href={`/spa/therapist/appointments/${s.appointmentId}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
                    >
                      View Appointment
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
