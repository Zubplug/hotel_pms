'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bell,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Clock,
  DoorOpen,
  RefreshCw,
  Sparkles,
  User,
  Video,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TherapistScheduleItem } from '@/lib/spa/therapist-portal-service';
import {
  computeElapsedSeconds,
  formatClock,
  formatDateShort,
  formatDurationHuman,
  formatTimeLabel,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const DASHBOARD_CACHE_KEY = 'spa_therapist_dashboard';

type DashboardPayload = {
  linked: boolean;
  canAccessConsultations: boolean;
  practitioner: {
    id: string;
    displayName: string;
    spaLocationName: string | null;
    specialties: string[];
    isConsultant: boolean;
  } | null;
  kpis: {
    todayAppointments: number;
    upcomingTreatments: number;
    completedToday: number;
    activeSessions: number;
    pendingTreatments: number;
    cancelledOrNoShow: number;
    todayTreatmentMinutes: number;
    weekCompletedCount: number;
    weekTreatmentMinutes: number;
    monthCompletedCount: number;
    monthTreatmentMinutes: number;
  };
  nextAppointment: TherapistScheduleItem | null;
  activeSession: TherapistScheduleItem | null;
  todaySchedule: TherapistScheduleItem[];
  upcomingAppointments: TherapistScheduleItem[];
  notifications: Array<{
    id: string;
    subject: string | null;
    body: string;
    priority: string | null;
    category: string | null;
    readAt: string | null;
    action: string | null;
    createdAt: string;
  }>;
};

export default function SpaTherapistDashboardPage() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useSpaPageLoading(loading && !data);

  const loadDashboard = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<DashboardPayload>(DASHBOARD_CACHE_KEY) : null;
    if (cached) {
      setData(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch('/api/v1/spa/therapist/dashboard', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) {
          setError(body?.error || 'Unable to load dashboard.');
          setData(null);
        }
      } else {
        const payload = body as DashboardPayload;
        setData(payload);
        setSpaViewCache(DASHBOARD_CACHE_KEY, payload);
      }
    } catch {
      if (!silent && !cached) {
        setError('Network error while loading your dashboard.');
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
    const poll = setInterval(() => void loadDashboard(true), 30_000);
    return () => clearInterval(poll);
  }, [loadDashboard]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  if (loading && !data) {
    return (
      <div className="mx-auto w-full max-w-[1440px]">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-300" />
        <h1 className="mt-3 text-lg font-semibold text-white">Unable to load dashboard</h1>
        <p className="mt-1 text-sm text-rose-200/80">{error || 'Unexpected response.'}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </button>
      </div>
    );
  }

  const active = data.activeSession;
  const elapsed = active
    ? computeElapsedSeconds(
        active.sessionStartedAt,
        active.sessionPausedAt,
        active.sessionTotalPausedSeconds,
        nowMs,
      )
    : 0;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Practitioner Dashboard
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {data.practitioner ? `Welcome back, ${data.practitioner.displayName}` : 'My Workspace'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {data.practitioner?.spaLocationName || 'Assigned Spa branch'} · Live personal queue and daily schedule.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/spa/therapist/schedule"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08]"
          >
            <CalendarDays className="h-3.5 w-3.5 text-[#d894a3]" />
            My Schedule
          </Link>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </header>

      {!data.linked && (
        <section className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-sm text-amber-100">
          <p className="font-semibold text-amber-200">Practitioner profile link required</p>
          <p className="mt-1 text-amber-100/80">
            Your account is not linked to an active <code className="rounded bg-black/20 px-1">SpaTherapist</code>{' '}
            record in this property yet. Ask your Spa Manager to link your profile so your assigned appointments appear here.
          </p>
        </section>
      )}

      {/* Real KPI Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Today's Appointments", value: data.kpis.todayAppointments, icon: CalendarDays, accent: 'text-[#e8b4bf]' },
          { label: 'Upcoming (14d)', value: data.kpis.upcomingTreatments, icon: CalendarCheck2, accent: 'text-sky-300' },
          { label: 'Completed Today', value: data.kpis.completedToday, icon: CheckCircle2, accent: 'text-emerald-300' },
          { label: 'Active Sessions', value: data.kpis.activeSessions, icon: Activity, accent: 'text-teal-300' },
          { label: 'Pending Today', value: data.kpis.pendingTreatments, icon: Clock, accent: 'text-amber-300' },
          { label: 'Cancelled / No-Show', value: data.kpis.cancelledOrNoShow, icon: AlertCircle, accent: 'text-rose-300' },
          { label: 'Scheduled Hours Today', value: formatDurationHuman(data.kpis.todayTreatmentMinutes), icon: Sparkles, accent: 'text-[#d4a853]' },
          { label: 'Completed This Month', value: data.kpis.monthCompletedCount, icon: CheckCircle2, accent: 'text-emerald-300' },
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

      {/* Active Treatment & Next Appointment Highlights */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-teal-400/20 bg-[#0c1624] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Activity className="h-4 w-4 text-teal-300" />
              Active Treatment
            </h2>
            {active && (
              <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-semibold', therapistStatusBadge(active.sessionStatus || active.itemStatus))}>
                {therapistStatusLabel(active.sessionStatus || active.itemStatus)}
              </span>
            )}
          </div>
          {active ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-lg font-bold text-white">{active.serviceName}</p>
                  <p className="mt-0.5 text-sm text-slate-300">
                    {active.customerName} · <span className="text-slate-400">{active.appointmentNumber}</span>
                  </p>
                </div>
                <div className="shrink-0 rounded-xl border border-teal-400/25 bg-teal-500/10 px-3 py-1.5 font-mono text-base font-bold text-teal-200">
                  {formatClock(elapsed)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <DoorOpen className="h-3.5 w-3.5" />
                  {active.roomName || 'Unassigned room'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  Expected {active.durationMinutes} min
                </span>
              </div>
              <div className="pt-1">
                <Link
                  href={`/spa/therapist/appointments/${active.appointmentId}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500/15 px-3.5 py-2 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/25"
                >
                  Open Appointment Details
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-400">
              No treatment session is currently in progress.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-[#d894a3]/20 bg-[#0c1624] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-[#e8b4bf]" />
              Next Appointment
            </h2>
            {data.nextAppointment && (
              <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-semibold', therapistStatusBadge(data.nextAppointment.appointmentStatus))}>
                {therapistStatusLabel(data.nextAppointment.appointmentStatus)}
              </span>
            )}
          </div>
          {data.nextAppointment ? (
            <div className="mt-4 space-y-3">
              <div>
                <p className="text-lg font-bold text-white">{data.nextAppointment.serviceName}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-300">
                  <User className="h-3.5 w-3.5 text-slate-400" />
                  {data.nextAppointment.customerName}
                  <span className="text-slate-500">·</span>
                  <span className="text-xs text-slate-400">{data.nextAppointment.appointmentNumber}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDateShort(data.nextAppointment.scheduledStart)} · {formatTimeLabel(data.nextAppointment.scheduledStart)} ({data.nextAppointment.durationMinutes} min)
                </span>
                <span className="inline-flex items-center gap-1">
                  <DoorOpen className="h-3.5 w-3.5" />
                  {data.nextAppointment.roomName || 'Room pending'}
                </span>
                {data.nextAppointment.isConsultation && data.canAccessConsultations && (
                  <span className="inline-flex items-center gap-1 text-teal-300">
                    <Video className="h-3.5 w-3.5" /> Consultation
                  </span>
                )}
              </div>
              <div className="pt-1">
                <Link
                  href={`/spa/therapist/appointments/${data.nextAppointment.appointmentId}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#d894a3]/15 px-3.5 py-2 text-xs font-semibold text-[#ecc0ca] transition hover:bg-[#d894a3]/25"
                >
                  View Appointment
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-400">
              No upcoming appointments assigned right now.
            </p>
          )}
        </div>
      </section>

      {/* Today's Schedule + Work Summary & Notifications */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Today&apos;s Schedule</h2>
            <Link href="/spa/therapist/appointments?filter=today" className="text-xs font-medium text-[#e2aeb9] hover:underline">
              View all →
            </Link>
          </div>
          {data.todaySchedule.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-400">
              No treatments scheduled for you today.
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {data.todaySchedule.map((item) => (
                <Link
                  key={item.id}
                  href={`/spa/therapist/appointments/${item.appointmentId}`}
                  className="flex flex-col gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 transition hover:border-[#d894a3]/30 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="w-16 shrink-0 text-xs font-semibold text-[#e2aeb9]">
                      <p>{formatTimeLabel(item.scheduledStart)}</p>
                      <p className="text-[10px] font-normal text-slate-500">{item.durationMinutes} min</p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{item.serviceName}</p>
                      <p className="truncate text-xs text-slate-400">
                        {item.customerName} · {item.roomName || 'Room pending'} · {item.appointmentNumber}
                      </p>
                      {item.notes && (
                        <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">{item.notes}</p>
                      )}
                    </div>
                  </div>
                  <span className={cn('self-start shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold sm:self-center', therapistStatusBadge(item.sessionStatus || item.appointmentStatus))}>
                    {therapistStatusLabel(item.sessionStatus || item.appointmentStatus)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-5">
          {/* Personal Work Summary */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="text-sm font-semibold text-white">Work Summary</h2>
            <div className="mt-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2.5">
                <span className="text-slate-400">Today</span>
                <span className="font-semibold text-white">
                  {data.kpis.completedToday} done · {formatDurationHuman(data.kpis.todayTreatmentMinutes)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2.5">
                <span className="text-slate-400">This week</span>
                <span className="font-semibold text-white">
                  {data.kpis.weekCompletedCount} done · {formatDurationHuman(data.kpis.weekTreatmentMinutes)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2.5">
                <span className="text-slate-400">This month</span>
                <span className="font-semibold text-white">
                  {data.kpis.monthCompletedCount} done · {formatDurationHuman(data.kpis.monthTreatmentMinutes)}
                </span>
              </div>
            </div>
          </div>

          {/* Notifications */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Bell className="h-4 w-4 text-[#d4a853]" />
              Recent Notifications
            </h2>
            {data.notifications.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">No recent updates.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {data.notifications.slice(0, 5).map((n) => (
                  <div
                    key={n.id}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-xs',
                      n.readAt
                        ? 'border-white/[0.05] bg-[#08111e] text-slate-400'
                        : 'border-[#d4a853]/25 bg-[#d4a853]/[0.06] text-slate-200',
                    )}
                  >
                    {n.subject && <p className="font-semibold text-white">{n.subject}</p>}
                    <p className="mt-0.5 line-clamp-2">{n.body}</p>
                    <p className="mt-1 text-[10px] text-slate-500">
                      {formatDateShort(n.createdAt)} · {formatTimeLabel(n.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
