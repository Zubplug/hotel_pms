'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, RefreshCw, Search, Users } from 'lucide-react';
import { formatDateShort } from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type ClientsCachePayload = {
  clients: ClientSummary[];
  linked: boolean;
};

type ClientSummary = {
  clientKey: string;
  guestId: string | null;
  name: string;
  customerType: string;
  phone: string | null;
  email: string | null;
  vipLevel: string | null;
  visitCount: number;
  completedCount: number;
  lastVisitAt: string;
  lastService: string;
};

export default function SpaTherapistClientsPage() {
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [search, setSearch] = useState('');
  const [linked, setLinked] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useSpaPageLoading(loading && clients.length === 0);

  const loadClients = useCallback(async (silent = false) => {
    const cacheKey = `spa_therapist_clients_${search.trim().toLowerCase()}`;
    const cached = !silent ? getSpaViewCache<ClientsCachePayload>(cacheKey) : null;
    if (cached) {
      setClients(cached.clients);
      setLinked(cached.linked);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await fetch(`/api/v1/spa/therapist/clients${qs}`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) setError(body?.error || 'Unable to load clients.');
      } else {
        const next: ClientsCachePayload = {
          clients: body.clients || [],
          linked: body.linked !== false,
        };
        setClients(next.clients);
        setLinked(next.linked);
        setSpaViewCache(cacheKey, next);
      }
    } catch {
      if (!silent && !cached) setError('Network error while loading clients.');
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => void loadClients(), 180);
    return () => clearTimeout(timer);
  }, [loadClients]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Assigned Clients
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">My Clients</h1>
          <p className="mt-1 text-sm text-slate-400">
            Strictly clients linked to your assigned appointments and treatment history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadClients()}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, phone, or treatment..."
          className="w-full rounded-xl border border-white/[0.09] bg-[#0c1624] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
        />
      </div>

      {!linked && (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-sm text-amber-100">
          No active <code className="rounded bg-black/20 px-1">SpaTherapist</code> profile is linked to your account.
        </div>
      )}

      {loading && clients.length === 0 ? (
        <SpaContentSkeleton variant="cards" rows={6} />
      ) : error ? (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-rose-300" />
          {error}
        </div>
      ) : clients.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <Users className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">No clients found</p>
          <p className="mt-1 text-xs text-slate-400">Clients appear here once assigned to your appointments.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {clients.map((c) => (
            <Link
              key={c.clientKey}
              href={`/spa/therapist/clients/${encodeURIComponent(c.clientKey)}`}
              className="group rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 transition hover:border-[#d894a3]/35"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-white">{c.name}</p>
                  <p className="truncate text-xs text-slate-400">{c.lastService}</p>
                </div>
                {c.vipLevel && (
                  <span className="shrink-0 rounded-full border border-[#d4a853]/35 bg-[#d4a853]/10 px-2 py-0.5 text-[10px] font-semibold text-[#f0d28d]">
                    VIP
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
                <span>{c.visitCount} visit{c.visitCount === 1 ? '' : 's'} · {c.completedCount} done</span>
                <span>{formatDateShort(c.lastVisitAt)}</span>
              </div>
              <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#e2aeb9] transition group-hover:translate-x-0.5">
                View Profile <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
