'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock, Lock, RefreshCw, Video } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  formatDateShort,
  formatTimeLabel,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const CONSULTATIONS_CACHE_KEY = 'spa_therapist_consultations';

type ConsultationsCachePayload = {
  rooms: ConsultationRow[];
  forbidden: boolean;
};

type ConsultationRow = {
  id: string;
  status: string;
  channel: string;
  scheduledStart: string;
  scheduledEnd: string;
  appointmentId: string | null;
  appointmentNumber: string | null;
  customerName: string;
  serviceName: string;
  durationMinutes: number | null;
};

export default function SpaTherapistConsultationsPage() {
  const [rooms, setRooms] = useState<ConsultationRow[]>([]);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useSpaPageLoading(loading && rooms.length === 0 && !forbidden);

  const load = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<ConsultationsCachePayload>(CONSULTATIONS_CACHE_KEY) : null;
    if (cached) {
      setRooms(cached.rooms);
      setForbidden(cached.forbidden);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    if (!cached) setForbidden(false);
    try {
      const res = await fetch('/api/v1/spa/therapist/consultations', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) {
        const next: ConsultationsCachePayload = { rooms: [], forbidden: true };
        setForbidden(true);
        setRooms([]);
        setSpaViewCache(CONSULTATIONS_CACHE_KEY, next);
      } else if (!res.ok) {
        if (!silent && !cached) setError(body?.error || 'Unable to load consultations.');
      } else {
        const next: ConsultationsCachePayload = { rooms: body.rooms || [], forbidden: false };
        setForbidden(false);
        setRooms(next.rooms);
        setSpaViewCache(CONSULTATIONS_CACHE_KEY, next);
      }
    } catch {
      if (!silent && !cached) setError('Network error while loading consultations.');
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (forbidden) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-amber-400/25 bg-amber-500/10 p-6 text-center">
        <Lock className="mx-auto h-8 w-8 text-amber-300" />
        <h1 className="mt-3 text-lg font-bold text-white">Consultant access not enabled</h1>
        <p className="mt-1.5 text-sm text-amber-100/80">
          Virtual consultations require explicit consultant opt-in on your practitioner profile and the{' '}
          <code className="rounded bg-black/20 px-1">spa.therapist.consultations.access</code> permission.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Virtual Care
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white">My Consultations</h1>
          <p className="mt-1 text-sm text-slate-400">
            Strictly consultations assigned to you as the authorized consultant.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      {loading && rooms.length === 0 ? (
        <SpaContentSkeleton variant="cards" rows={4} />
      ) : error ? (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-5 text-sm text-rose-200">{error}</div>
      ) : rooms.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <Video className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">No consultations assigned</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rooms.map((r) => (
            <div key={r.id} className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-[#e2aeb9]">{r.appointmentNumber || 'Consultation'}</span>
                    <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold', therapistStatusBadge(r.status))}>
                      {therapistStatusLabel(r.status)}
                    </span>
                  </div>
                  <h2 className="mt-1.5 truncate text-base font-bold text-white">{r.customerName}</h2>
                  <p className="text-xs text-slate-400">{r.serviceName} · {r.channel}</p>
                </div>
              </div>
              <p className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-400">
                <Clock className="h-3.5 w-3.5" />
                {formatDateShort(r.scheduledStart)} · {formatTimeLabel(r.scheduledStart)}
                {r.durationMinutes ? ` (${r.durationMinutes} min)` : ''}
              </p>
              <div className="mt-4">
                <Link
                  href={`/spa/consultations/${r.id}/room`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400"
                >
                  <Video className="h-3.5 w-3.5" /> Open Consultation Room
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
