'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useProperty } from '@/components/PropertyProvider';
import { NightAuditData } from '@/types/night-audit';
import {
  Activity, ArrowLeft, AlertCircle, AlertTriangle, Info, CheckCircle2,
  MonitorDot, Banknote, Users, ShieldAlert, CalendarClock,
  Search, ChevronRight, Loader2, MoonStar, Sun, Sunset, Moon,
} from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

const SEV_META = {
  CRITICAL: { icon: AlertCircle,   badge: 'border-rose-200 bg-rose-50 text-rose-700',       border: 'border-l-rose-500',    iconBg: 'border-rose-200 bg-rose-50 text-rose-600',       label: 'Critical' },
  WARNING:  { icon: AlertTriangle, badge: 'border-amber-200 bg-amber-50 text-amber-800',    border: 'border-l-amber-500',   iconBg: 'border-amber-200 bg-amber-50 text-amber-600',    label: 'Warning' },
  INFO:     { icon: Info,          badge: 'border-slate-200 bg-slate-100 text-slate-700',   border: 'border-l-slate-400',   iconBg: 'border-slate-200 bg-slate-50 text-slate-500',    label: 'Info' },
  SUCCESS:  { icon: CheckCircle2,  badge: 'border-emerald-200 bg-emerald-50 text-emerald-700', border: 'border-l-emerald-500', iconBg: 'border-emerald-200 bg-emerald-50 text-emerald-600', label: 'Success' },
};

const CAT_META: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  FINANCIAL:   { label: 'Financial',   color: '#b45309', icon: Banknote },
  SECURITY:    { label: 'Security',    color: '#e11d48', icon: ShieldAlert },
  FRONT_DESK:  { label: 'Front Desk',  color: '#4f46e5', icon: Users },
  NIGHT_AUDIT: { label: 'Night Audit', color: '#7c3aed', icon: CalendarClock },
  SYSTEM:      { label: 'System',      color: '#0284c7', icon: MonitorDot },
};

function relTime(d: string) {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function getShift(dateStr: string) {
  const h = new Date(dateStr).getHours();
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'night';
}

type SevKey = 'CRITICAL' | 'WARNING' | 'INFO' | 'SUCCESS';
type SevFilter = 'ALL' | SevKey;

function StatTile({ label, count, icon: Icon, iconClass }: { label: string; count: number; icon: React.ElementType; iconClass: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
        <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg border', iconClass)}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <p className="font-mono text-2xl font-bold leading-none tabular-nums text-slate-900">{count}</p>
    </div>
  );
}

function EventCard({ event }: { event: any }) {
  const sev = (SEV_META as any)[event.severity] || SEV_META.INFO;
  const cat = CAT_META[event.category] || { label: event.category || 'System', color: '#64748b', icon: MonitorDot };
  const SevIcon = sev.icon;
  const CatIcon = cat.icon;

  return (
    <div className={cn('flex items-start gap-3 rounded-2xl border border-slate-200/85 border-l-4 bg-white p-3.5 shadow-xs transition-colors hover:bg-slate-50/50', sev.border)}>
      <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border', sev.iconBg)}>
        <SevIcon className="h-4 w-4" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-snug text-slate-900">{event.title}</p>
            {event.description && <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{event.description}</p>}
          </div>
          <div className="shrink-0 text-right">
            <p className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
              {new Date(event.occurredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </p>
            <p className="text-[10px] text-slate-400">{relTime(event.occurredAt)}</p>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide', sev.badge)}>
            {sev.label}
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            style={{ borderColor: `${cat.color}30`, background: `${cat.color}10`, color: cat.color }}
          >
            <CatIcon className="h-2.5 w-2.5" />
            {cat.label}
          </span>
          {event.actorName && <span className="text-[11px] text-slate-500">· {event.actorName}</span>}
          {event.amount != null && event.currency && (
            <span className="ml-auto font-mono text-xs font-bold tabular-nums text-slate-900">
              {new Intl.NumberFormat('en', { style: 'currency', currency: event.currency }).format(event.amount)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function ActivityClient() {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const [data, setData] = useState<NightAuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sevFilter, setSevFilter] = useState<SevFilter>('ALL');
  const [catFilter, setCatFilter] = useState<string>('ALL');

  const load = useCallback(async () => {
    if (!propertyId) {
      if (!propertyLoading) {
        setLoadError('No property is selected for this terminal. Select a property and try again.');
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    setLoadError(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30_000);

    try {
      const res = await fetch(`/api/v1/night-audit/status?propertyId=${propertyId}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || json?.error || `Unable to load activity (${res.status})`);
      if (!json?.data) throw new Error('The activity response was empty.');
      setData(json.data);
    } catch (error: any) {
      setLoadError(
        error?.name === 'AbortError'
          ? 'The activity request timed out. Please try again.'
          : error?.message || 'Unable to load Night Audit activity.'
      );
    } finally {
      window.clearTimeout(timeout);
      controller.abort();
      setLoading(false);
    }
  }, [propertyId, propertyLoading]);

  useEffect(() => { load(); }, [load]);

  const events: any[] = data?.activityFeed || [];
  const businessDate = data?.businessDate ? new Date(data.businessDate) : new Date();

  const sevCounts = useMemo(() => ({
    CRITICAL: events.filter((e) => e.severity === 'CRITICAL').length,
    WARNING:  events.filter((e) => e.severity === 'WARNING').length,
    INFO:     events.filter((e) => e.severity === 'INFO').length,
    SUCCESS:  events.filter((e) => e.severity === 'SUCCESS').length,
  }), [events]);

  const staffActivity = useMemo(() => {
    const map: Record<string, number> = {};
    events.forEach((e) => {
      const name = e.actorName || 'System';
      map[name] = (map[name] || 0) + 1;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [events]);

  const maxStaffCount = staffActivity[0]?.[1] || 1;

  const filtered = useMemo(() => events.filter((e) => {
    const matchSev = sevFilter === 'ALL' || e.severity === sevFilter;
    const matchCat = catFilter === 'ALL' || e.category === catFilter;
    const q = search.toLowerCase();
    const matchSearch = !q || e.title?.toLowerCase().includes(q) || e.description?.toLowerCase().includes(q) || e.actorName?.toLowerCase().includes(q);
    return matchSev && matchCat && matchSearch;
  }).reverse(), [events, sevFilter, catFilter, search]);

  const groups = useMemo(() => {
    const g: Record<string, any[]> = { morning: [], afternoon: [], night: [] };
    filtered.forEach((e) => g[getShift(e.occurredAt)]?.push(e));
    return g;
  }, [filtered]);

  const shiftMeta = {
    morning:   { label: 'Morning Shift',   time: '00:00–12:00', Icon: Sun,    iconClass: 'border-amber-200 bg-amber-50 text-amber-600' },
    afternoon: { label: 'Afternoon Shift', time: '12:00–18:00', Icon: Sunset, iconClass: 'border-sky-200 bg-sky-50 text-sky-600' },
    night:     { label: 'Night Shift',     time: '18:00–24:00', Icon: Moon,   iconClass: 'border-indigo-200 bg-indigo-50 text-indigo-600' },
  };

  const uniqueCats = Array.from(new Set(events.map((e) => e.category).filter(Boolean)));

  if (propertyLoading || loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-[#f6f7f9]">
        <div className="flex flex-col items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-xs">
            <MoonStar className="h-5 w-5 text-indigo-600" />
          </span>
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            Loading activity…
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-[#f6f7f9] px-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-xs">
          <AlertCircle className="mx-auto h-8 w-8 text-rose-600" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">Unable to load audit activity</h2>
          <p className="mt-1.5 text-sm text-slate-500">{loadError}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-5 rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1400px] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Link
              href="/night-audit"
              className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-xs transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="mb-1 flex items-center gap-1.5 text-xs text-slate-500">
                <Link href="/night-audit" className="hover:text-slate-900">Night Audit</Link>
                <ChevronRight className="h-3 w-3 text-slate-300" />
                <span className="font-medium text-slate-700">Event Timeline</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600">
                  <Activity className="h-5 w-5" />
                </span>
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                    Audit Activity Intelligence
                  </h1>
                  <p className="mt-0.5 text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">{format(businessDate, 'EEEE, dd MMM yyyy')}</span>
                    {data?.property.name && <> · {data.property.name}</>}
                    {' '}· {events.length} total events
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Total Events"    count={events.length}      icon={Activity}      iconClass="border-indigo-200 bg-indigo-50 text-indigo-600" />
          <StatTile label="Critical Events" count={sevCounts.CRITICAL} icon={AlertCircle}   iconClass="border-rose-200 bg-rose-50 text-rose-600" />
          <StatTile label="Warnings"        count={sevCounts.WARNING}  icon={AlertTriangle} iconClass="border-amber-200 bg-amber-50 text-amber-600" />
          <StatTile label="Info Events"     count={sevCounts.INFO}     icon={Info}          iconClass="border-slate-200 bg-slate-50 text-slate-600" />
        </div>

        {staffActivity.length > 0 && (
          <div className="rounded-2xl border border-slate-200/85 bg-white p-5 shadow-xs">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 text-violet-600">
                <Users className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">Activity by Staff</p>
                <p className="text-xs text-slate-500">Events logged per team member this business date</p>
              </div>
            </div>
            <div className="space-y-3">
              {staffActivity.map(([name, count]) => (
                <div key={name} className="flex items-center gap-3">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 font-mono text-[11px] font-bold text-indigo-700">
                    {name[0]?.toUpperCase() ?? '?'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="truncate text-xs font-medium text-slate-800">{name}</span>
                      <span className="ml-2 font-mono text-xs font-bold tabular-nums text-slate-900">{count}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-indigo-600 transition-all duration-500" style={{ width: `${(count / maxStaffCount) * 100}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 shadow-xs focus-within:border-slate-900 focus-within:ring-2 focus-within:ring-slate-900/10">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="text"
              placeholder="Search events…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
            {(['ALL', 'CRITICAL', 'WARNING', 'INFO'] as const).map((sev) => {
              const active = sevFilter === sev;
              return (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSevFilter(sev)}
                  className={cn(
                    'rounded-lg px-3 py-1 text-xs font-semibold transition-all',
                    active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800',
                  )}
                >
                  {sev === 'ALL' ? 'All' : (SEV_META as any)[sev]?.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', ...uniqueCats]).map((cat) => {
              const m = cat !== 'ALL' ? CAT_META[cat] : null;
              const active = catFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFilter(cat)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors',
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                  )}
                >
                  {m && <m.icon className="h-3.5 w-3.5" />}
                  {cat === 'ALL' ? 'All categories' : m?.label ?? cat}
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Showing <span className="font-semibold text-slate-900">{filtered.length}</span> of {events.length} events
        </p>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white py-16 text-center shadow-xs">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50">
              <Activity className="h-5 w-5 text-slate-400" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-800">No events match your filters</p>
              <button
                type="button"
                onClick={() => { setSearch(''); setSevFilter('ALL'); setCatFilter('ALL'); }}
                className="mt-2 text-xs font-semibold text-indigo-700 hover:text-indigo-800"
              >
                Clear all filters
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {(['morning', 'afternoon', 'night'] as const).map((shift) => {
              const shiftEvents = groups[shift];
              if (!shiftEvents || shiftEvents.length === 0) return null;
              const meta = shiftMeta[shift];
              const ShiftIcon = meta.Icon;
              return (
                <div key={shift}>
                  <div className="mb-3 flex items-center gap-3">
                    <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg border', meta.iconClass)}>
                      <ShiftIcon className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{meta.label}</p>
                      <p className="text-[11px] text-slate-500">{meta.time} · {shiftEvents.length} events</p>
                    </div>
                    <div className="ml-2 h-px flex-1 bg-slate-200" />
                  </div>
                  <div className="space-y-2">
                    {shiftEvents.map((event: any) => <EventCard key={event.id} event={event} />)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ActivityPage() {
  return <ActivityClient />;
}
