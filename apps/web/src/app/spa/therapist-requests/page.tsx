'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { SpaEmptyState, SpaPageHeader, spaSecondaryBtnClass } from '@/components/spa/admin/SpaAdminPrimitives';
import { cn } from '@/lib/utils';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type TherapistRequestsCache = {
  leaves: LeaveItem[];
  incidents: IncidentItem[];
  operationalRequests: OperationalItem[];
};

type TabId = 'leaves' | 'incidents' | 'operations';

type LeaveItem = {
  id: string;
  therapistId: string;
  therapistName: string;
  locationName: string | null;
  leaveType: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  status: string;
  createdAt: string;
};

type IncidentItem = {
  id: string;
  appointmentId: string;
  appointmentNumber: string;
  customerName: string;
  label: string;
  severity: string;
  category: string;
  description: string;
  actionTaken: string | null;
  reportedBy: string;
  recordedAt: string;
};

type OperationalItem = {
  id: string;
  type: 'REASSIGNMENT' | 'ISSUE';
  label: string;
  detail: string;
  appointmentId: string;
  appointmentNumber: string;
  appointmentStatus: string;
  customerName: string;
  scheduledStart: string;
  recordedAt: string;
};

export default function SpaAdminTherapistRequestsPage() {
  const [tab, setTab] = useState<TabId>('leaves');
  const [leaves, setLeaves] = useState<LeaveItem[]>([]);
  const [incidents, setIncidents] = useState<IncidentItem[]>([]);
  const [ops, setOps] = useState<OperationalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const hasData = leaves.length > 0 || incidents.length > 0 || ops.length > 0;
  useSpaPageLoading(loading && !hasData);

  const load = useCallback(async (silent = false) => {
    const cacheKey = 'spa_therapist_requests';
    const cached = getSpaViewCache<TherapistRequestsCache>(cacheKey);
    if (cached && !silent) {
      setLeaves(cached.leaves);
      setIncidents(cached.incidents);
      setOps(cached.operationalRequests);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch('/api/v1/spa/therapists/requests', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) {
          setError(body?.error || 'Unable to load therapist requests.');
        }
      } else {
        const nextLeaves: LeaveItem[] = body.leaves || [];
        const nextIncidents: IncidentItem[] = body.incidents || [];
        const nextOps: OperationalItem[] = body.operationalRequests || [];
        setLeaves(nextLeaves);
        setIncidents(nextIncidents);
        setOps(nextOps);
        setSpaViewCache<TherapistRequestsCache>(cacheKey, {
          leaves: nextLeaves,
          incidents: nextIncidents,
          operationalRequests: nextOps,
        });
      }
    } catch {
      if (!silent && !cached) {
        setError('Network error while loading therapist requests.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function reviewLeave(leaveId: string, decision: 'APPROVE' | 'REJECT') {
    setBusyId(leaveId);
    try {
      const res = await fetch('/api/v1/spa/therapists/schedules', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leaveId, decision }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || 'Unable to review leave request.');
      } else {
        toast.success(`Leave request ${decision === 'APPROVE' ? 'approved' : 'rejected'}. Practitioner notified.`);
        await load();
      }
    } catch {
      toast.error('Network error while reviewing leave request.');
    } finally {
      setBusyId(null);
    }
  }

  const pendingLeaves = leaves.filter((l) => l.status === 'PENDING').length;

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Practitioner Oversight"
        title="Therapist Requests & Alerts"
        description="Review pending time-off requests, practitioner incident reports, and reassignment/issue alerts from the Therapist workspace."
      />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'leaves', label: 'Leave Requests', count: pendingLeaves, icon: CalendarClock },
            { id: 'incidents', label: 'Incident Reports', count: incidents.length, icon: AlertTriangle },
            { id: 'operations', label: 'Reassignments & Issues', count: ops.length, icon: ClipboardCheck },
          ] as Array<{ id: TabId; label: string; count: number; icon: React.ComponentType<{ className?: string }> }>
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition',
                active
                  ? 'border-[#d894a3]/40 bg-[#d894a3]/15 text-[#f2c8d1]'
                  : 'border-white/[0.08] bg-[#0c1624] text-slate-400 hover:text-white',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px]">
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 p-4 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {loading && !hasData ? (
        <SpaContentSkeleton variant="cards" rows={3} />
      ) : tab === 'leaves' ? (
        leaves.length === 0 ? (
          <SpaEmptyState
            icon={CalendarClock}
            title="No leave requests"
            description="Time-off requests submitted from the Therapist workspace will appear here for approval."
          />
        ) : (
          <div className="space-y-3">
            {leaves.map((l) => (
              <div
                key={l.id}
                className={cn(
                  'flex flex-col gap-3 rounded-2xl border bg-[#0c1624] p-4 sm:flex-row sm:items-center sm:justify-between',
                  l.status === 'PENDING' ? 'border-amber-400/35' : 'border-white/[0.07]',
                )}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">{l.therapistName}</span>
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                      {l.leaveType}
                    </span>
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                        l.status === 'PENDING'
                          ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                          : l.status === 'APPROVED'
                            ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-rose-400/30 bg-rose-500/10 text-rose-300',
                      )}
                    >
                      {l.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    {new Date(l.startsAt).toLocaleString()} → {new Date(l.endsAt).toLocaleString()}
                    {l.locationName ? ` · ${l.locationName}` : ''}
                  </p>
                  {l.reason && <p className="text-xs text-slate-400">{l.reason}</p>}
                </div>
                {l.status === 'PENDING' && (
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      disabled={busyId === l.id}
                      onClick={() => void reviewLeave(l.id, 'APPROVE')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === l.id}
                      onClick={() => void reviewLeave(l.id, 'REJECT')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-60"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : tab === 'incidents' ? (
        incidents.length === 0 ? (
          <SpaEmptyState
            icon={AlertTriangle}
            title="No incident reports"
            description="Practitioner incident reports filed during or after treatment sessions appear here."
          />
        ) : (
          <div className="space-y-3">
            {incidents.map((inc) => (
              <div key={inc.id} className="rounded-2xl border border-rose-400/25 bg-[#0c1624] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#e2aeb9]">{inc.appointmentNumber}</span>
                    <span className="text-sm font-bold text-white">{inc.category}</span>
                    <span className="rounded-full border border-rose-400/35 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                      {inc.severity}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">{new Date(inc.recordedAt).toLocaleString()}</span>
                </div>
                <p className="mt-2 text-xs text-slate-200">{inc.description}</p>
                {inc.actionTaken && (
                  <p className="mt-1 text-xs text-emerald-300">Action taken: {inc.actionTaken}</p>
                )}
                <p className="mt-2 text-[11px] text-slate-400">
                  Client: {inc.customerName} · Reported by: {inc.reportedBy}
                </p>
              </div>
            ))}
          </div>
        )
      ) : ops.length === 0 ? (
        <SpaEmptyState
          icon={ClipboardCheck}
          title="No operational alerts"
          description="Reassignment requests and operational issues submitted by practitioners appear here."
        />
      ) : (
        <div className="space-y-3">
          {ops.map((item) => (
            <div key={item.id} className="flex flex-col gap-3 rounded-2xl border border-amber-400/25 bg-[#0c1624] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#e2aeb9]">{item.appointmentNumber}</span>
                  <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    {item.label}
                  </span>
                </div>
                <p className="text-xs text-slate-200">{item.detail}</p>
                <p className="text-[11px] text-slate-400">
                  Client: {item.customerName} · Scheduled: {new Date(item.scheduledStart).toLocaleString()}
                </p>
              </div>
              <Link
                href="/spa/calendar"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
              >
                Open Calendar <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
