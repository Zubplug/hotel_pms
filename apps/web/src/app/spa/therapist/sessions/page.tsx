'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, AlertCircle, ArrowRight, Clock, DoorOpen, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  computeElapsedSeconds,
  formatClock,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const SESSIONS_ACTIVE_CACHE_KEY = 'spa_therapist_sessions_active';

type ActiveSessionRow = {
  appointmentItemId: string;
  appointmentId: string;
  appointmentNumber: string;
  sessionId: string | null;
  sessionStatus: string;
  startedAt: string | null;
  pausedAt: string | null;
  totalPausedSeconds: number;
  customerName: string;
  serviceName: string;
  durationMinutes: number;
  roomName: string | null;
  stepsTotal: number;
  stepsCompleted: number;
};

export default function SpaTherapistSessionsPage() {
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useSpaPageLoading(loading && sessions.length === 0);

  const loadActive = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<ActiveSessionRow[]>(SESSIONS_ACTIVE_CACHE_KEY) : null;
    if (cached) {
      setSessions(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch('/api/v1/spa/therapist/sessions?filter=active', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) setError(body?.error || 'Unable to load active sessions.');
      } else {
        const next: ActiveSessionRow[] = body.sessions || [];
        setSessions(next);
        setSpaViewCache(SESSIONS_ACTIVE_CACHE_KEY, next);
      }
    } catch {
      if (!silent && !cached) setError('Network error while loading active sessions.');
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadActive();
    const poll = setInterval(() => void loadActive(true), 15_000);
    return () => clearInterval(poll);
  }, [loadActive]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Live Execution
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Active Sessions</h1>
          <p className="mt-1 text-sm text-slate-400">
            In-progress and paused treatment sessions with persistent timers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadActive()}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      {loading && sessions.length === 0 ? (
        <SpaContentSkeleton variant="cards" rows={4} />
      ) : error ? (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-rose-300" />
          {error}
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <Activity className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">No active sessions right now</p>
          <p className="mt-1 text-xs text-slate-400">Start an assigned treatment from Today&apos;s Treatments.</p>
          <Link
            href="/spa/therapist/treatments"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#d894a3]/15 px-4 py-2 text-xs font-semibold text-[#f2c8d1] hover:bg-[#d894a3]/25"
          >
            Go to Today&apos;s Treatments <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => {
            const elapsed = computeElapsedSeconds(s.startedAt, s.pausedAt, s.totalPausedSeconds, nowMs);
            return (
              <div key={s.appointmentItemId} className="rounded-2xl border border-teal-400/30 bg-[#0c1624] p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[#e2aeb9]">{s.appointmentNumber}</span>
                      <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold', therapistStatusBadge(s.sessionStatus))}>
                        {therapistStatusLabel(s.sessionStatus)}
                      </span>
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-white">{s.serviceName}</h2>
                    <p className="text-xs text-slate-400">{s.customerName}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <DoorOpen className="h-3.5 w-3.5" /> {s.roomName || 'Room pending'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> Expected {s.durationMinutes} min
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-start gap-3 sm:items-end">
                    <div className="rounded-xl border border-teal-400/30 bg-teal-500/10 px-4 py-2 font-mono text-xl font-bold text-teal-200">
                      {formatClock(elapsed)}
                    </div>
                    {s.sessionId && (
                      <Link
                        href={`/spa/therapist/sessions/${s.sessionId}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400"
                      >
                        Continue Session <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
