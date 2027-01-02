'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Award, CheckCircle2, Clock, RefreshCw, Repeat, Star, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDateShort, formatDurationHuman } from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const PERFORMANCE_CACHE_KEY = 'spa_therapist_performance';

type PerformancePayload = {
  linked: boolean;
  metrics: {
    totalAssigned: number;
    completedCount: number;
    cancelledOrNoShowCount: number;
    totalTreatmentMinutes: number;
    avgDurationMinutes: number;
    completionRate: number;
    uniqueClients: number;
    repeatClients: number;
    repeatClientRate: number;
    ratingAvg: number | null;
    ratingCount: number;
  } | null;
  categories: Array<{ category: string; count: number; minutes: number }>;
  recentRatings: Array<{ rating: number; review: string | null; tags: string[]; createdAt: string }>;
  commissions: {
    accrued: number;
    approved: number;
    paid: number;
    total: number;
    recent: Array<{ id: string; serviceName: string; amount: number; status: string; earnedAt: string }>;
  } | null;
};

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export default function SpaTherapistPerformancePage() {
  const [data, setData] = useState<PerformancePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useSpaPageLoading(loading && !data);

  const loadPerformance = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<PerformancePayload>(PERFORMANCE_CACHE_KEY) : null;
    if (cached) {
      setData(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch('/api/v1/spa/therapist/performance', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) setError(body?.error || 'Unable to load performance metrics.');
      } else {
        const next = body as PerformancePayload;
        setData(next);
        setSpaViewCache(PERFORMANCE_CACHE_KEY, next);
      }
    } catch {
      if (!silent && !cached) setError('Network error while loading performance.');
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPerformance();
  }, [loadPerformance]);

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-[1440px]">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
        <AlertCircle className="mx-auto mb-2 h-6 w-6 text-rose-300" />
        {error || 'Unexpected error.'}
      </div>
    );
  }

  const m = data.metrics;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Personal Insights
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">My Performance</h1>
          <p className="mt-1 text-sm text-slate-400">
            Strictly your own treatment statistics, client feedback, and authorized commission earnings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadPerformance()}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      {!data.linked || !m ? (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-5 text-sm text-amber-100">
          No active <code className="rounded bg-black/20 px-1">SpaTherapist</code> profile is linked to your account yet.
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {[
              { label: 'Completed Treatments', value: m.completedCount, icon: CheckCircle2, accent: 'text-emerald-300' },
              { label: 'Total Treatment Hours', value: formatDurationHuman(m.totalTreatmentMinutes), icon: Clock, accent: 'text-teal-300' },
              { label: 'Completion Rate', value: `${m.completionRate}%`, icon: Award, accent: 'text-[#e8b4bf]' },
              { label: 'Avg Duration', value: `${m.avgDurationMinutes} min`, icon: Clock, accent: 'text-sky-300' },
              { label: 'Client Rating', value: m.ratingAvg !== null ? `${m.ratingAvg} / 5 (${m.ratingCount})` : 'No ratings', icon: Star, accent: 'text-amber-300' },
              { label: 'Repeat Client Rate', value: `${m.repeatClientRate}%`, icon: Repeat, accent: 'text-[#d4a853]' },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-400">{card.label}</span>
                    <Icon className={cn('h-4 w-4 shrink-0', card.accent)} />
                  </div>
                  <p className="mt-2 text-2xl font-bold tracking-tight text-white">{card.value}</p>
                </div>
              );
            })}
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Personal Commission Summary */}
            <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Wallet className="h-4 w-4 text-[#d4a853]" /> Personal Commission Summary
              </h2>
              <p className="mt-1 text-[11px] text-slate-500">
                Shows only your own calculated commissions. Business revenue and peer earnings are excluded.
              </p>
              {data.commissions && (
                <>
                  <div className="mt-4 grid grid-cols-3 gap-2.5 text-xs">
                    <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] p-3">
                      <p className="text-amber-200/80">Accrued</p>
                      <p className="mt-1 text-base font-bold text-white">{formatNaira(data.commissions.accrued)}</p>
                    </div>
                    <div className="rounded-xl border border-sky-400/20 bg-sky-500/[0.06] p-3">
                      <p className="text-sky-200/80">Approved</p>
                      <p className="mt-1 text-base font-bold text-white">{formatNaira(data.commissions.approved)}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3">
                      <p className="text-emerald-200/80">Paid</p>
                      <p className="mt-1 text-base font-bold text-white">{formatNaira(data.commissions.paid)}</p>
                    </div>
                  </div>
                  <div className="mt-4 space-y-1.5 text-xs">
                    {data.commissions.recent.length === 0 ? (
                      <p className="text-slate-400">No commissions accrued yet.</p>
                    ) : (
                      data.commissions.recent.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">{c.serviceName}</p>
                            <p className="text-[10px] text-slate-500">{formatDateShort(c.earnedAt)} · {c.status}</p>
                          </div>
                          <span className="shrink-0 font-bold text-[#e2aeb9]">{formatNaira(c.amount)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Category Breakdown & Feedback */}
            <div className="space-y-5">
              <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
                <h2 className="text-sm font-semibold text-white">Treatment Category Breakdown</h2>
                {data.categories.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No completed treatments recorded yet.</p>
                ) : (
                  <div className="mt-3 space-y-2 text-xs">
                    {data.categories.map((cat) => (
                      <div key={cat.category} className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2.5">
                        <span className="font-medium text-white">{cat.category}</span>
                        <span className="text-slate-400">{cat.count} sessions · {formatDurationHuman(cat.minutes)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
                <h2 className="text-sm font-semibold text-white">Recent Client Feedback</h2>
                {data.recentRatings.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No client ratings received yet.</p>
                ) : (
                  <div className="mt-3 space-y-2 text-xs">
                    {data.recentRatings.slice(0, 6).map((r, idx) => (
                      <div key={idx} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                            <Star className="h-3.5 w-3.5 fill-amber-300" /> {r.rating}/5
                          </span>
                          <span className="text-[10px] text-slate-500">{formatDateShort(r.createdAt)}</span>
                        </div>
                        {r.review && <p className="mt-1 text-slate-300">{r.review}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
