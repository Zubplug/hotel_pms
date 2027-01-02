'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Clock, History, Lock, RefreshCw, Search, Star } from 'lucide-react';
import { formatDateShort, formatDurationHuman } from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type HistoryRecord = {
  id: string;
  sessionId: string | null;
  appointmentId: string;
  appointmentNumber: string;
  customerName: string;
  serviceName: string;
  category: string | null;
  roomName: string | null;
  scheduledStart: string;
  completedAt: string | null;
  durationMinutes: number;
  actualDurationSeconds: number | null;
  productsUsed: string[];
  aftercare: string[];
  rating: { rating: number; review: string | null; tags: string[] } | null;
  immutable: boolean;
};

export default function SpaTherapistHistoryPage() {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useSpaPageLoading(loading && records.length === 0);

  const loadHistory = useCallback(async (silent = false) => {
    const cacheKey = `spa_therapist_history_${from}_${to}_${search.trim().toLowerCase()}`;
    const cached = !silent ? getSpaViewCache<HistoryRecord[]>(cacheKey) : null;
    if (cached) {
      setRecords(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const res = await fetch(`/api/v1/spa/therapist/history?${qs.toString()}`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) setError(body?.error || 'Unable to load treatment history.');
      } else {
        const next: HistoryRecord[] = body.records || [];
        setRecords(next);
        setSpaViewCache(cacheKey, next);
      }
    } catch {
      if (!silent && !cached) setError('Network error while loading treatment history.');
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [search, from, to]);

  useEffect(() => {
    const timer = setTimeout(() => void loadHistory(), 180);
    return () => clearTimeout(timer);
  }, [loadHistory]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Finalized Records
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Treatment History</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-400">
            <Lock className="h-3.5 w-3.5 text-slate-500" />
            Completed treatment records are read-only and audit-preserved.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client, service, or booking ref..."
            className="w-full rounded-xl border border-white/[0.09] bg-[#0c1624] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
          />
        </div>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border border-white/[0.09] bg-[#0c1624] px-3 py-2.5 text-sm text-white" aria-label="From date" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-xl border border-white/[0.09] bg-[#0c1624] px-3 py-2.5 text-sm text-white" aria-label="To date" />
      </div>

      {loading && records.length === 0 ? (
        <SpaContentSkeleton variant="table" rows={5} />
      ) : error ? (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-rose-300" />
          {error}
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <History className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">No completed treatments found</p>
        </div>
      ) : (
        <div className="space-y-3">
          {records.map((r) => (
            <div key={r.id} className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/spa/therapist/appointments/${r.appointmentId}`} className="font-mono text-xs font-semibold text-[#e2aeb9] hover:underline">
                      {r.appointmentNumber}
                    </Link>
                    {r.category && (
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-300">
                        {r.category}
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1 text-base font-bold text-white">{r.serviceName}</h2>
                  <p className="text-xs text-slate-400">
                    {r.customerName} · {formatDateShort(r.scheduledStart)}{r.roomName ? ` · ${r.roomName}` : ''}
                  </p>
                </div>
                <div className="text-right text-xs text-slate-400">
                  <p className="inline-flex items-center gap-1 font-semibold text-white">
                    <Clock className="h-3.5 w-3.5 text-teal-300" />
                    {r.actualDurationSeconds
                      ? formatDurationHuman(Math.round(r.actualDurationSeconds / 60))
                      : `${r.durationMinutes}m`}
                  </p>
                  {r.rating && (
                    <p className="mt-1 inline-flex items-center gap-1 text-amber-300">
                      <Star className="h-3.5 w-3.5 fill-amber-300" /> {r.rating.rating}/5
                    </p>
                  )}
                </div>
              </div>
              {(r.productsUsed.length > 0 || r.aftercare.length > 0 || r.rating?.review) && (
                <div className="mt-3 grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-3 text-xs sm:grid-cols-2">
                  {r.productsUsed.length > 0 && (
                    <p className="text-slate-300">
                      <strong className="text-slate-400">Products:</strong> {r.productsUsed.join(', ')}
                    </p>
                  )}
                  {r.aftercare.length > 0 && (
                    <p className="text-slate-300">
                      <strong className="text-slate-400">Aftercare:</strong> {r.aftercare[0]}
                    </p>
                  )}
                  {r.rating?.review && (
                    <p className="text-amber-200/80 sm:col-span-2">
                      <strong>Feedback:</strong> &ldquo;{r.rating.review}&rdquo;
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
