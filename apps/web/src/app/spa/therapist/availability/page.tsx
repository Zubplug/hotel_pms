'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarDays, Clock, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { DAY_NAMES, formatDateShort } from '@/components/spa/therapist/therapist-ui';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

const AVAILABILITY_CACHE_KEY = 'spa_therapist_availability';

type AvailabilityCachePayload = {
  workingHours: WorkingHour[];
  leaves: LeaveRow[];
};

type WorkingHour = { id: string; dayOfWeek: number; startTime: string; endTime: string; isWorking: boolean };
type LeaveRow = { id: string; leaveType: string; startsAt: string; endsAt: string; reason: string | null; status: string; createdAt: string };

export default function SpaTherapistAvailabilityPage() {
  const [hours, setHours] = useState<WorkingHour[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [leaveType, setLeaveType] = useState<'ANNUAL' | 'SICK' | 'OFF' | 'TRAINING'>('OFF');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useSpaPageLoading(loading && hours.length === 0 && leaves.length === 0);

  const loadAvailability = useCallback(async (silent = false) => {
    const cached = !silent ? getSpaViewCache<AvailabilityCachePayload>(AVAILABILITY_CACHE_KEY) : null;
    if (cached) {
      setHours(cached.workingHours);
      setLeaves(cached.leaves);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch('/api/v1/spa/therapist/availability', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) setError(body?.error || 'Unable to load availability.');
      } else {
        const next: AvailabilityCachePayload = {
          workingHours: body.workingHours || [],
          leaves: body.leaves || [],
        };
        setHours(next.workingHours);
        setLeaves(next.leaves);
        setSpaViewCache(AVAILABILITY_CACHE_KEY, next);
      }
    } catch {
      if (!silent && !cached) setError('Network error while loading availability.');
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  async function submitLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!startsAt || !endsAt) {
      toast.error('Please select start and end dates/times.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leaveType, startsAt, endsAt, reason: reason.trim() || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || 'Could not submit request.');
      } else {
        const msg =
          body.conflictCount > 0
            ? `Request submitted (PENDING approval). Note: ${body.conflictCount} booking(s) overlap.`
            : 'Time-off request submitted for manager approval.';
        toast.success(msg);
        setStartsAt('');
        setEndsAt('');
        setReason('');
        await loadAvailability(true);
      }
    } catch {
      toast.error('Network error while submitting request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#e2aeb9]">
            Schedule &amp; Time Off
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">My Availability</h1>
          <p className="mt-1 text-sm text-slate-400">
            View assigned working hours and submit leave/time-off requests for manager approval.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAvailability()}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>

      {error && (
        <div className="rounded-2xl border border-rose-400/25 bg-rose-500/10 p-4 text-sm text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4" /> {error}
        </div>
      )}

      {/* Working Hours */}
      <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Clock className="h-4 w-4 text-emerald-300" /> Assigned Working Hours
        </h2>
        {loading && hours.length === 0 ? (
          <div className="mt-3">
            <SpaContentSkeleton variant="cards" rows={3} />
          </div>
        ) : hours.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">No weekly roster has been configured for your profile yet.</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
            {hours.map((h) => (
              <div
                key={h.id}
                className={cn(
                  'rounded-xl border p-3 text-xs',
                  h.isWorking
                    ? 'border-emerald-400/20 bg-emerald-500/[0.06]'
                    : 'border-white/[0.06] bg-[#08111e] opacity-65',
                )}
              >
                <p className="font-bold text-white">{DAY_NAMES[h.dayOfWeek]}</p>
                <p className="mt-1 text-slate-300">{h.isWorking ? `${h.startTime}–${h.endTime}` : 'Off'}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Request Form */}
        <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Plus className="h-4 w-4 text-[#e8b4bf]" /> Request Time Off
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Requests stay <strong className="text-amber-300">PENDING</strong> until approved by your Spa Manager and never override existing bookings automatically.
          </p>
          <form className="mt-4 space-y-3" onSubmit={submitLeave}>
            <div className="block text-xs">
              <span className="mb-1 block font-medium text-slate-300">Leave Type</span>
              <SpaSelect
                value={leaveType}
                onValueChange={(v) => setLeaveType(v as any)}
                searchable={false}
                aria-label="Leave type"
                options={[
                  { value: 'OFF', label: 'Day Off / Personal' },
                  { value: 'ANNUAL', label: 'Annual Leave' },
                  { value: 'SICK', label: 'Sick Leave' },
                  { value: 'TRAINING', label: 'Training' },
                ]}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="font-medium text-slate-300">From</span>
                <input
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs">
                <span className="font-medium text-slate-300">To</span>
                <input
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white"
                />
              </label>
            </div>
            <label className="block text-xs">
              <span className="font-medium text-slate-300">Reason (optional)</span>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Brief context for your manager"
                className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500"
              />
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-60"
            >
              {submitting ? 'Submitting…' : 'Submit Request'}
            </button>
          </form>
        </section>

        {/* Leave History */}
        <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <CalendarDays className="h-4 w-4 text-[#d4a853]" /> Leave &amp; Approval Tracking
          </h2>
          {leaves.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">No leave requests submitted yet.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {leaves.map((l) => (
                <div key={l.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{l.leaveType}</span>
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                        l.status === 'APPROVED'
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                          : l.status === 'PENDING'
                            ? 'border-amber-400/30 bg-amber-500/10 text-amber-300'
                            : 'border-rose-400/30 bg-rose-500/10 text-rose-300',
                      )}
                    >
                      {l.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-300">
                    {formatDateShort(l.startsAt)} – {formatDateShort(l.endsAt)}
                  </p>
                  {l.reason && <p className="mt-1 text-slate-400">{l.reason}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
