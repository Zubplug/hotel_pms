'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  Clock,
  DoorOpen,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type {
  TherapistAppointmentFilter,
  TherapistScheduleItem,
} from '@/lib/spa/therapist-portal-service';
import {
  formatDateShort,
  formatTimeLabel,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type AppointmentsCachePayload = {
  items: TherapistScheduleItem[];
  counts: Record<string, number>;
  linked: boolean;
};

const FILTER_TABS: Array<{ id: TherapistAppointmentFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'checked_in', label: 'Checked In' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'no_show', label: 'No Show' },
];

export default function SpaTherapistAppointmentsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1440px]">
          <SpaContentSkeleton variant="table" rows={5} />
        </div>
      }
    >
      <AppointmentsListInner />
    </Suspense>
  );
}

function AppointmentsListInner() {
  const searchParams = useSearchParams();
  const initialFilter = (searchParams.get('filter') || 'all') as TherapistAppointmentFilter;

  const [filter, setFilter] = useState<TherapistAppointmentFilter>(initialFilter);
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [items, setItems] = useState<TherapistScheduleItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [linked, setLinked] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useSpaPageLoading(loading && items.length === 0);

  const loadAppointments = useCallback(async (silent = false) => {
    const cacheKey = `spa_therapist_appointments_${filter}_${dateFilter}_${search.trim().toLowerCase()}`;
    const cached = !silent ? getSpaViewCache<AppointmentsCachePayload>(cacheKey) : null;
    if (cached) {
      setItems(cached.items);
      setCounts(cached.counts);
      setLinked(cached.linked);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const qs = new URLSearchParams({ filter });
      if (search.trim()) qs.set('search', search.trim());
      if (dateFilter) qs.set('date', dateFilter);
      const res = await fetch(`/api/v1/spa/therapist/appointments?${qs.toString()}`, {
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) {
          setError(body?.error || 'Unable to load appointments.');
        }
      } else {
        const next: AppointmentsCachePayload = {
          items: body.items || [],
          counts: body.counts || {},
          linked: body.linked !== false,
        };
        setItems(next.items);
        setCounts(next.counts);
        setLinked(next.linked);
        setSpaViewCache(cacheKey, next);
      }
    } catch {
      if (!silent && !cached) {
        setError('Network error while loading appointments.');
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [filter, search, dateFilter]);

  useEffect(() => {
    const timer = setTimeout(() => void loadAppointments(), 150);
    return () => clearTimeout(timer);
  }, [loadAppointments]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Assigned Bookings
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">My Appointments</h1>
          <p className="mt-1 text-sm text-slate-400">
            Strictly scoped to appointments assigned to you.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAppointments()}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      {/* Filter Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.id;
          const count = counts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setDateFilter('');
                setFilter(tab.id);
              }}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
                active
                  ? 'border-[#d894a3]/40 bg-[#d894a3]/15 text-[#f2c8d1]'
                  : 'border-white/[0.08] bg-[#0c1624] text-slate-400 hover:text-white',
              )}
            >
              <span>{tab.label}</span>
              {typeof count === 'number' && (
                <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px]">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search & Date Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client, booking ref, or treatment..."
            className="w-full rounded-xl border border-white/[0.09] bg-[#0c1624] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
          />
        </div>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          aria-label="Filter by date"
          className="rounded-xl border border-white/[0.09] bg-[#0c1624] px-3 py-2.5 text-sm text-white focus:border-[#d894a3]/50 focus:outline-none"
        />
        {(search || dateFilter) && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setDateFilter('');
            }}
            className="rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/[0.08]"
          >
            Clear
          </button>
        )}
      </div>

      {!linked && (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-sm text-amber-100">
          No active <code className="rounded bg-black/20 px-1">SpaTherapist</code> profile is linked to your account in this property yet.
        </div>
      )}

      {loading && items.length === 0 ? (
        <SpaContentSkeleton variant="table" rows={5} />
      ) : error ? (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-rose-300" />
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <CalendarDays className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">No appointments match this view</p>
          <p className="mt-1 text-xs text-slate-400">Adjust your filter, search query, or selected date.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <Link
              key={item.id}
              href={`/spa/therapist/appointments/${item.appointmentId}`}
              className="group flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 transition hover:border-[#d894a3]/35 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-white">{item.serviceName}</p>
                  {item.variantName && (
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-slate-300">
                      {item.variantName}
                    </span>
                  )}
                  <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-semibold', therapistStatusBadge(item.sessionStatus || item.appointmentStatus))}>
                    {therapistStatusLabel(item.sessionStatus || item.appointmentStatus)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <User className="h-3.5 w-3.5 text-slate-500" />
                    {item.customerName}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-500" />
                    {formatDateShort(item.scheduledStart)} · {formatTimeLabel(item.scheduledStart)} ({item.durationMinutes} min)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <DoorOpen className="h-3.5 w-3.5 text-slate-500" />
                    {item.roomName || 'Room pending'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">{item.appointmentNumber}</span>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#e2aeb9] transition group-hover:translate-x-0.5">
                Details <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
