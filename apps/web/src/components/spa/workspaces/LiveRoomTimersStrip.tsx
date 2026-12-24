'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Clock, DoorOpen, Sparkles } from 'lucide-react';

export function useLiveMinuteTick(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function computeWaitMinutes(appt: any, nowMs: number): number | null {
  const st = String(appt?.status || '').toUpperCase();
  if (st !== 'CHECKED_IN' && st !== 'WAITING') return null;
  const raw = appt?.checkedInAt || appt?.arrivedAt || appt?.updatedAt || appt?.scheduledStart;
  if (!raw) return null;
  const ts = new Date(raw).getTime();
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.floor((nowMs - ts) / 60_000));
}

export function WaitTimeBadge({ minutes }: { minutes: number }) {
  const cls =
    minutes >= 20
      ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
      : minutes >= 10
        ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
        : 'border-teal-400/30 bg-teal-500/10 text-teal-200';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${cls}`}
      title="Elapsed waiting time since check-in"
    >
      <Clock className="h-2.5 w-2.5" />
      Waiting {minutes}m
    </span>
  );
}

export function LiveRoomTimersStrip({
  rooms,
  appointments,
  href,
}: {
  rooms: any[];
  appointments: any[];
  href: string;
}) {
  const nowMs = useLiveMinuteTick(30_000);

  const roomCards = useMemo(() => {
    return rooms.slice(0, 8).map((rm) => {
      const statusUpper = String(rm?.status || 'AVAILABLE').toUpperCase();
      // Find any active IN_PROGRESS appointment item assigned to this room
      let activeItem: any = null;
      let activeAppt: any = null;
      for (const appt of appointments) {
        const st = String(appt?.status || '').toUpperCase();
        if (st !== 'IN_PROGRESS') continue;
        const items = Array.isArray(appt?.items) ? appt.items : [];
        const matched = items.find(
          (it: any) => it?.roomId === rm.id || it?.room?.id === rm.id,
        );
        if (matched) {
          activeItem = matched;
          activeAppt = appt;
          break;
        }
      }

      if (activeItem && activeAppt) {
        const startRaw = activeItem.startedAt || activeAppt.actualStart || activeAppt.scheduledStart;
        const startMs = startRaw ? new Date(startRaw).getTime() : nowMs;
        const durMin = Number(activeItem.durationMinutes ?? activeItem.service?.durationMinutes ?? 60);
        const endMs = activeAppt.scheduledEnd
          ? new Date(activeAppt.scheduledEnd).getTime()
          : startMs + durMin * 60_000;
        const diffMin = Math.round((endMs - nowMs) / 60_000);
        return {
          id: rm.id,
          name: rm.name || 'Room',
          state: 'BUSY' as const,
          label: diffMin >= 0 ? `Busy · ${diffMin}m left` : `Overrun +${Math.abs(diffMin)}m`,
          sublabel: activeAppt.customerName || 'In treatment',
          overrun: diffMin < 0,
        };
      }

      if (['DIRTY', 'TURNOVER', 'CLEANING', 'NEEDS_TURNOVER'].includes(statusUpper)) {
        return {
          id: rm.id,
          name: rm.name || 'Room',
          state: 'TURNOVER' as const,
          label: 'Turnover · Cleaning',
          sublabel: 'Awaiting ready check',
          overrun: false,
        };
      }

      if (statusUpper === 'MAINTENANCE' || statusUpper === 'OUT_OF_ORDER') {
        return {
          id: rm.id,
          name: rm.name || 'Room',
          state: 'OFF' as const,
          label: 'Maintenance',
          sublabel: 'Unavailable',
          overrun: false,
        };
      }

      if (statusUpper === 'OCCUPIED') {
        return {
          id: rm.id,
          name: rm.name || 'Room',
          state: 'BUSY' as const,
          label: 'Occupied',
          sublabel: 'Check Live Board',
          overrun: false,
        };
      }

      return {
        id: rm.id,
        name: rm.name || 'Room',
        state: 'FREE' as const,
        label: 'Available now',
        sublabel: rm.type ? String(rm.type).replace(/_/g, ' ') : 'Ready',
        overrun: false,
      };
    });
  }, [rooms, appointments, nowMs]);

  if (roomCards.length === 0) return null;

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-3.5 sm:p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <DoorOpen className="h-4 w-4 text-teal-300" />
          <span className="text-xs font-semibold text-white">Live Room Timers</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-slate-400">
            <Sparkles className="h-2.5 w-2.5 text-[#d894a3]" />
            Auto-updates
          </span>
        </div>
        <Link href={href} className="text-[11px] font-semibold text-teal-300 hover:underline">
          Live Floor →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {roomCards.map((rc) => {
          const style =
            rc.state === 'FREE'
              ? 'border-emerald-400/25 bg-emerald-500/[0.08] text-emerald-200'
              : rc.state === 'BUSY'
                ? rc.overrun
                  ? 'border-rose-400/40 bg-rose-500/[0.12] text-rose-200'
                  : 'border-[#d894a3]/30 bg-[#d894a3]/[0.09] text-[#f1c7d0]'
                : rc.state === 'TURNOVER'
                  ? 'border-amber-400/35 bg-amber-500/[0.1] text-amber-200'
                  : 'border-white/[0.08] bg-white/[0.03] text-slate-400';
          return (
            <Link
              key={rc.id}
              href={href}
              className={`min-w-0 rounded-xl border px-3 py-2.5 transition hover:brightness-110 ${style}`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-xs font-semibold text-white">{rc.name}</span>
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    rc.state === 'FREE'
                      ? 'bg-emerald-400'
                      : rc.state === 'BUSY'
                        ? rc.overrun
                          ? 'bg-rose-400 animate-pulse'
                          : 'bg-[#d894a3]'
                        : rc.state === 'TURNOVER'
                          ? 'bg-amber-400'
                          : 'bg-slate-500'
                  }`}
                />
              </div>
              <p className="mt-0.5 truncate text-[11px] font-semibold tabular-nums">{rc.label}</p>
              <p className="truncate text-[10px] opacity-75">{rc.sublabel}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
