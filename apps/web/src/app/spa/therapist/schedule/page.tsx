'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  DoorOpen,
  RefreshCw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TherapistScheduleItem } from '@/lib/spa/therapist-portal-service';
import {
  DAY_NAMES,
  formatDateShort,
  formatTimeLabel,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type ViewMode = 'day' | 'week' | 'month' | 'agenda';

type WorkingHour = {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isWorking: boolean;
};

type LeaveRow = {
  id: string;
  leaveType: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  status: string;
};

type SchedulePayload = {
  linked: boolean;
  items: TherapistScheduleItem[];
  workingHours: WorkingHour[];
  leaves: LeaveRow[];
};

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function getRangeForView(anchor: Date, view: ViewMode): { from: Date; to: Date } {
  if (view === 'day') {
    return { from: startOfDay(anchor), to: endOfDay(anchor) };
  }
  if (view === 'week') {
    const start = startOfDay(anchor);
    const diff = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - diff);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { from: start, to: endOfDay(end) };
  }
  if (view === 'month') {
    const from = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const to = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 23, 59, 59, 999);
    return { from, to };
  }
  const from = startOfDay(anchor);
  const to = new Date(from);
  to.setDate(to.getDate() + 30);
  return { from, to: endOfDay(to) };
}

function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function SpaTherapistSchedulePage() {
  const [view, setView] = useState<ViewMode>('week');
  const [anchor, setAnchor] = useState<Date>(() => new Date());
  const [data, setData] = useState<SchedulePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => getRangeForView(anchor, view), [anchor, view]);

  useSpaPageLoading(loading && !data);

  const loadSchedule = useCallback(async (silent = false) => {
    const cacheKey = `spa_therapist_schedule_${view}_${dateKey(range.from)}_${dateKey(range.to)}`;
    const cached = !silent ? getSpaViewCache<SchedulePayload>(cacheKey) : null;
    if (cached) {
      setData(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const qs = new URLSearchParams({
        from: range.from.toISOString(),
        to: range.to.toISOString(),
      });
      const res = await fetch(`/api/v1/spa/therapist/schedule?${qs.toString()}`, {
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) {
          setError(body?.error || 'Unable to load schedule.');
          setData(null);
        }
      } else {
        const next = body as SchedulePayload;
        setData(next);
        setSpaViewCache(cacheKey, next);
      }
    } catch {
      if (!silent && !cached) {
        setError('Network error while loading your schedule.');
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [range.from, range.to, view]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  function shiftPeriod(dir: -1 | 1) {
    setAnchor((prev) => {
      const next = new Date(prev);
      if (view === 'day') next.setDate(next.getDate() + dir);
      else if (view === 'week') next.setDate(next.getDate() + dir * 7);
      else next.setMonth(next.getMonth() + dir);
      return next;
    });
  }

  const itemsByDay = useMemo(() => {
    const map = new Map<string, TherapistScheduleItem[]>();
    for (const item of data?.items ?? []) {
      const key = dateKey(new Date(item.scheduledStart));
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [data?.items]);

  const periodLabel = useMemo(() => {
    if (view === 'day') return formatDateShort(anchor.toISOString());
    if (view === 'week') return `${formatDateShort(range.from.toISOString())} – ${formatDateShort(range.to.toISOString())}`;
    if (view === 'month') return anchor.toLocaleDateString('en-NG', { month: 'long', year: 'numeric' });
    return `Next 30 days from ${formatDateShort(anchor.toISOString())}`;
  }, [anchor, range.from, range.to, view]);

  const weekDays = useMemo(() => {
    const list: Date[] = [];
    const cur = new Date(range.from);
    for (let i = 0; i < 7; i += 1) {
      list.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return list;
  }, [range.from]);

  const monthCells = useMemo(() => {
    if (view !== 'month') return [];
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const startOffset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
    const cells: Array<Date | null> = [];
    for (let i = 0; i < startOffset; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push(new Date(anchor.getFullYear(), anchor.getMonth(), d));
    }
    return cells;
  }, [anchor, view]);

  const todayKey = dateKey(new Date());

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Personal Calendar
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">My Schedule</h1>
          <p className="mt-1 text-sm text-slate-400">{periodLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-white/[0.09] bg-[#0c1624] p-0.5">
            {(['day', 'week', 'month', 'agenda'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setView(mode)}
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-xs font-semibold capitalize transition',
                  view === mode
                    ? 'bg-[#d894a3]/20 text-[#f2c8d1]'
                    : 'text-slate-400 hover:text-white',
                )}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.09] bg-[#0c1624] p-0.5">
            <button
              type="button"
              onClick={() => shiftPeriod(-1)}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/[0.06]"
              aria-label="Previous period"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchor(new Date())}
              className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/[0.06]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => shiftPeriod(1)}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/[0.06]"
              aria-label="Next period"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadSchedule()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Working Hours & Leave Strip */}
      {data && (data.workingHours.length > 0 || data.leaves.length > 0) && (
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data.workingHours.length > 0 && (
            <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                Working Hours
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {data.workingHours.map((w) => (
                  <span
                    key={w.id}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-[11px] font-medium',
                      w.isWorking
                        ? 'border-emerald-400/20 bg-emerald-500/10 text-emerald-200'
                        : 'border-white/[0.07] bg-white/[0.03] text-slate-500',
                    )}
                  >
                    {DAY_NAMES[w.dayOfWeek]}: {w.isWorking ? `${w.startTime}–${w.endTime}` : 'Off'}
                  </span>
                ))}
              </div>
            </div>
          )}
          {data.leaves.length > 0 && (
            <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300">
                Time Off / Leave in Range
              </p>
              <div className="mt-2 space-y-1.5 text-xs text-amber-100">
                {data.leaves.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{l.leaveType}</strong> · {formatDateShort(l.startsAt)} – {formatDateShort(l.endsAt)}
                    </span>
                    <span className="rounded-full border border-amber-400/30 px-2 py-0.5 text-[10px] font-semibold">
                      {l.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {loading && !data ? (
        <SpaContentSkeleton variant="calendar" />
      ) : error ? (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-rose-300" />
          {error}
        </div>
      ) : !data?.items.length ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#0c1624] p-10 text-center">
          <CalendarDays className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 text-sm font-semibold text-white">No appointments in this period</p>
          <p className="mt-1 text-xs text-slate-400">Try switching dates or viewing the Agenda.</p>
        </div>
      ) : view === 'day' || view === 'agenda' ? (
        <section className="space-y-2.5">
          {data.items.map((item) => (
            <Link
              key={item.id}
              href={`/spa/therapist/appointments/${item.appointmentId}`}
              className={cn(
                'flex flex-col gap-2 rounded-2xl border bg-[#0c1624] p-4 transition hover:border-[#d894a3]/35 sm:flex-row sm:items-center sm:justify-between',
                ['CANCELLED', 'NO_SHOW'].includes(item.appointmentStatus)
                  ? 'border-rose-400/20 opacity-75'
                  : 'border-white/[0.07]',
              )}
            >
              <div className="flex min-w-0 items-start gap-3">
                <div className="w-24 shrink-0 text-xs">
                  <p className="font-semibold text-[#e8b4bf]">{formatDateShort(item.scheduledStart)}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-slate-400">
                    <Clock className="h-3 w-3" /> {formatTimeLabel(item.scheduledStart)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{item.serviceName}</p>
                  <p className="truncate text-xs text-slate-400">
                    {item.customerName} · {item.appointmentNumber} · {item.durationMinutes} min
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                    <DoorOpen className="h-3 w-3" /> {item.roomName || 'Room pending'}
                  </p>
                </div>
              </div>
              <span className={cn('self-start shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold sm:self-center', therapistStatusBadge(item.sessionStatus || item.appointmentStatus))}>
                {therapistStatusLabel(item.sessionStatus || item.appointmentStatus)}
              </span>
            </Link>
          ))}
        </section>
      ) : view === 'week' ? (
        <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-7">
          {weekDays.map((day) => {
            const key = dateKey(day);
            const list = itemsByDay.get(key) ?? [];
            const isToday = key === todayKey;
            const work = data.workingHours.find((w) => w.dayOfWeek === day.getDay());
            return (
              <div
                key={key}
                className={cn(
                  'rounded-2xl border p-3',
                  isToday ? 'border-[#d894a3]/40 bg-[#d894a3]/[0.05]' : 'border-white/[0.07] bg-[#0c1624]',
                )}
              >
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                      {DAY_NAMES[day.getDay()]}
                    </p>
                    <p className={cn('text-sm font-bold', isToday ? 'text-[#f2c8d1]' : 'text-white')}>
                      {day.getDate()}
                    </p>
                  </div>
                  {work && (
                    <span className="text-[9px] text-slate-500">
                      {work.isWorking ? `${work.startTime}` : 'Off'}
                    </span>
                  )}
                </div>
                <div className="mt-2 space-y-1.5">
                  {list.length === 0 ? (
                    <p className="py-3 text-center text-[11px] text-slate-600">—</p>
                  ) : (
                    list.map((item) => (
                      <Link
                        key={item.id}
                        href={`/spa/therapist/appointments/${item.appointmentId}`}
                        className="block rounded-xl border border-white/[0.06] bg-[#08111e] p-2 text-[11px] transition hover:border-[#d894a3]/35"
                      >
                        <p className="font-semibold text-[#e2aeb9]">{formatTimeLabel(item.scheduledStart)}</p>
                        <p className="truncate font-medium text-white">{item.serviceName}</p>
                        <p className="truncate text-[10px] text-slate-400">{item.customerName}</p>
                        <p className="mt-0.5 truncate text-[10px] text-slate-500">{item.roomName || 'Room TBD'}</p>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-3 sm:p-4">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1.5">
            {monthCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-16 sm:h-24" />;
              const key = dateKey(cell);
              const list = itemsByDay.get(key) ?? [];
              const isToday = key === todayKey;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setAnchor(cell);
                    setView('day');
                  }}
                  className={cn(
                    'flex h-16 flex-col items-start justify-between rounded-xl border p-1.5 text-left transition hover:border-[#d894a3]/40 sm:h-24 sm:p-2',
                    isToday ? 'border-[#d894a3]/45 bg-[#d894a3]/[0.07]' : 'border-white/[0.06] bg-[#08111e]',
                  )}
                >
                  <span className={cn('text-xs font-bold', isToday ? 'text-[#f2c8d1]' : 'text-slate-300')}>
                    {cell.getDate()}
                  </span>
                  {list.length > 0 && (
                    <span className="inline-flex rounded-full bg-[#d894a3]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f2c8d1]">
                      {list.length} <span className="hidden sm:inline">&nbsp;appt{list.length === 1 ? '' : 's'}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
