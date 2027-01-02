'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  DoorOpen,
  FileCheck2,
  History,
  Mail,
  Phone,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  formatDateLong,
  formatDateShort,
  formatTimeLabel,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { MobileDispatchCard } from '@/components/spa/therapist/MobileDispatchCard';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type ActionType = 'CONFIRM_ASSIGNMENT' | 'MARK_READY' | 'REPORT_ISSUE' | 'REQUEST_REASSIGNMENT';

type AppointmentDetail = {
  id: string;
  appointmentNumber: string;
  status: string;
  source: string;
  deliveryMode: string;
  deliveryAddress: string | null;
  roomNumberSnapshot: string | null;
  scheduledStart: string;
  scheduledEnd: string;
  checkedInAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  notes: string | null;
  locationName: string | null;
  isConsultation: boolean;
  consultationChannel: string | null;
  customer: {
    name: string;
    type: string;
    phone: string | null;
    email: string | null;
    vipLevel: string | null;
    preferences: unknown;
    guestNotes: string | null;
  };
  items: Array<{
    id: string;
    status: string;
    serviceName: string;
    serviceDescription: string | null;
    serviceCategory: string | null;
    variantName: string | null;
    scheduledStart: string;
    scheduledEnd: string;
    durationMinutes: number;
    bufferMinutes: number;
    roomName: string | null;
    consultationNotes: string | null;
    session: {
      id: string;
      status: string;
      startedAt: string | null;
      pausedAt: string | null;
      totalPausedSeconds: number;
      completedAt: string | null;
      therapistNotes: string | null;
      recommendedProductNote: string | null;
    } | null;
    steps: Array<{
      id: string;
      sequence: number;
      name: string;
      status: string;
      durationMinutes: number | null;
    }>;
  }>;
  allergiesAndContraindications: Array<{
    id: string;
    label: string;
    value: string | null;
    capturedAt: string;
  }>;
  intakes: Array<{
    id: string;
    fieldKey: string;
    label: string;
    value: string | null;
    capturedAt: string;
  }>;
  consents: Array<{
    id: string;
    title: string;
    version: string;
    signedName: string | null;
    signedAt: string | null;
  }>;
  history: Array<{
    id: string;
    action: string;
    detail: string | null;
    recordedAt: string;
  }>;
};

const ACTION_META: Record<ActionType, { label: string; title: string; placeholder: string; requireNote: boolean }> = {
  CONFIRM_ASSIGNMENT: {
    label: 'Confirm Assignment',
    title: 'Confirm Assignment',
    placeholder: 'Optional note for reception (e.g. Room prepared)',
    requireNote: false,
  },
  MARK_READY: {
    label: 'Mark Ready',
    title: 'Mark Ready for Treatment',
    placeholder: 'Optional readiness note',
    requireNote: false,
  },
  REPORT_ISSUE: {
    label: 'Report Issue',
    title: 'Report Operational Issue',
    placeholder: 'Describe the issue (equipment, delay, room readiness, etc.)',
    requireNote: true,
  },
  REQUEST_REASSIGNMENT: {
    label: 'Request Reassignment',
    title: 'Request Reassignment',
    placeholder: 'Explain why this appointment needs reassignment',
    requireNote: true,
  },
};

function renderPreferences(prefs: unknown): string | null {
  if (!prefs) return null;
  if (typeof prefs === 'string') return prefs;
  if (typeof prefs === 'object') {
    const entries = Object.entries(prefs as Record<string, unknown>).filter(
      ([, v]) => v !== null && v !== undefined && String(v).trim() !== '',
    );
    if (entries.length === 0) return null;
    return entries.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v)}`).join(' · ');
  }
  return null;
}

export default function SpaTherapistAppointmentDetailPage() {
  const params = useParams<{ id: string }>();
  const appointmentId = params?.id;

  const [detail, setDetail] = useState<AppointmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogAction, setDialogAction] = useState<ActionType | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useSpaPageLoading(loading && !detail);

  const loadDetail = useCallback(async (silent = false) => {
    if (!appointmentId) return;
    const cacheKey = `spa_therapist_appointment_${appointmentId}`;
    const cached = !silent ? getSpaViewCache<AppointmentDetail>(cacheKey) : null;
    if (cached) {
      setDetail(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch(`/api/v1/spa/therapist/appointments/${encodeURIComponent(appointmentId)}`, {
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) {
          setError(body?.error || 'Appointment not found or not assigned to you.');
          setDetail(null);
        }
      } else {
        const next = body.appointment as AppointmentDetail;
        setDetail(next);
        setSpaViewCache(cacheKey, next);
      }
    } catch {
      if (!silent && !cached) {
        setError('Network error while loading appointment details.');
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [appointmentId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function submitAction(e: React.FormEvent) {
    e.preventDefault();
    if (!dialogAction || !appointmentId) return;
    const meta = ACTION_META[dialogAction];
    if (meta.requireNote && !actionNote.trim()) {
      toast.error('Please add a brief explanation before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/spa/therapist/appointments/${encodeURIComponent(appointmentId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: dialogAction, note: actionNote.trim() || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || 'Action could not be saved.');
      } else {
        toast.success(`${meta.label} recorded.`);
        setDialogAction(null);
        setActionNote('');
        await loadDetail(true);
      }
    } catch {
      toast.error('Network error while saving action.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !detail) {
    return (
      <div className="mx-auto max-w-5xl">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-300" />
        <h1 className="mt-3 text-lg font-semibold text-white">Appointment unavailable</h1>
        <p className="mt-1 text-sm text-rose-200/80">{error || 'Unable to load this record.'}</p>
        <Link
          href="/spa/therapist/appointments"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Appointments
        </Link>
      </div>
    );
  }

  const prefText = renderPreferences(detail.customer.preferences);
  const canAct = !['CANCELLED', 'NO_SHOW', 'COMPLETED'].includes(detail.status);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/spa/therapist/appointments"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Appointments
        </Link>
        <button
          type="button"
          onClick={() => void loadDetail()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <MobileDispatchCard appointmentId={detail.id} />

      {/* Summary Banner */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0c1624] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[#e2aeb9]">
                {detail.appointmentNumber}
              </span>
              <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-semibold', therapistStatusBadge(detail.status))}>
                {therapistStatusLabel(detail.status)}
              </span>
              {detail.customer.vipLevel && (
                <span className="rounded-full border border-[#d4a853]/35 bg-[#d4a853]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#f0d28d]">
                  VIP · {detail.customer.vipLevel}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-white">
              {detail.customer.name}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                {formatDateLong(detail.scheduledStart)} · {formatTimeLabel(detail.scheduledStart)}–{formatTimeLabel(detail.scheduledEnd)}
              </span>
              {detail.locationName && <span>{detail.locationName}</span>}
              <span>{detail.deliveryMode.replace(/_/g, ' ')}</span>
            </p>
          </div>
        </div>

        {/* Permitted Practitioner Actions (Non-destructive, no POS/payments) */}
        {canAct && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-white/[0.07] pt-4">
            {(['CONFIRM_ASSIGNMENT', 'MARK_READY', 'REPORT_ISSUE', 'REQUEST_REASSIGNMENT'] as ActionType[]).map((action) => (
              <button
                key={action}
                type="button"
                onClick={() => {
                  setActionNote('');
                  setDialogAction(action);
                }}
                className={cn(
                  'rounded-xl border px-3.5 py-2 text-xs font-semibold transition',
                  action === 'REPORT_ISSUE' || action === 'REQUEST_REASSIGNMENT'
                    ? 'border-amber-400/25 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                    : 'border-[#d894a3]/30 bg-[#d894a3]/10 text-[#f2c8d1] hover:bg-[#d894a3]/20',
                )}
              >
                {ACTION_META[action].label}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Allergy & Contraindication Alert */}
      {detail.allergiesAndContraindications.length > 0 && (
        <section className="rounded-2xl border border-rose-400/35 bg-rose-500/10 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-rose-200">
            <ShieldAlert className="h-4 w-4 text-rose-300" />
            Allergies &amp; Contraindications
          </h2>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {detail.allergiesAndContraindications.map((entry) => (
              <div key={entry.id} className="rounded-xl border border-rose-400/20 bg-black/20 px-3 py-2 text-xs">
                <p className="font-semibold text-rose-100">{entry.label}</p>
                <p className="mt-0.5 text-rose-200/80">{entry.value || 'Noted'}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Main Column */}
        <div className="space-y-5 lg:col-span-2">
          {/* Assigned Treatments */}
          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-[#e8b4bf]" />
              Assigned Treatment{detail.items.length === 1 ? '' : 's'}
            </h2>
            <div className="mt-4 space-y-4">
              {detail.items.map((item) => (
                <div key={item.id} className="rounded-xl border border-white/[0.07] bg-[#08111e] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-bold text-white">{item.serviceName}</p>
                      <p className="text-xs text-slate-400">
                        {[item.serviceCategory, item.variantName].filter(Boolean).join(' · ') || 'Standard treatment'}
                      </p>
                    </div>
                    <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-semibold', therapistStatusBadge(item.session?.status || item.status))}>
                      {therapistStatusLabel(item.session?.status || item.status)}
                    </span>
                  </div>
                  {item.serviceDescription && (
                    <p className="mt-2 text-xs leading-relaxed text-slate-300">{item.serviceDescription}</p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
                    <div className="flex flex-wrap gap-3">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {item.durationMinutes} min (+{item.bufferMinutes}m buffer)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <DoorOpen className="h-3.5 w-3.5" />
                        {item.roomName || 'Room pending'}
                      </span>
                    </div>
                    {item.session?.id && (
                      <Link
                        href={`/spa/therapist/sessions/${item.session.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
                      >
                        Open Session Workspace →
                      </Link>
                    )}
                  </div>
                  {item.steps.length > 0 && (
                    <div className="mt-3 border-t border-white/[0.06] pt-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                        Treatment Steps
                      </p>
                      <ol className="mt-1.5 space-y-1 text-xs text-slate-300">
                        {item.steps.map((s) => (
                          <li key={s.id} className="flex items-center justify-between gap-2">
                            <span>
                              {s.sequence}. {s.name}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {s.durationMinutes ? `${s.durationMinutes}m · ` : ''}{s.status}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Intake & Consent */}
          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <FileCheck2 className="h-4 w-4 text-teal-300" />
              Intake &amp; Consent Records
            </h2>
            {detail.consents.length === 0 && detail.intakes.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">No intake or consent forms recorded for this appointment.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {detail.consents.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#08111e] px-3.5 py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-white">{c.title} <span className="text-slate-500">v{c.version}</span></p>
                      <p className="text-slate-400">
                        {c.signedAt ? `Signed by ${c.signedName || 'Client'} on ${formatDateShort(c.signedAt)}` : 'Pending signature'}
                      </p>
                    </div>
                    {c.signedAt ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                    )}
                  </div>
                ))}
                {detail.intakes.map((entry) => (
                  <div key={entry.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] px-3.5 py-2.5 text-xs">
                    <p className="font-semibold text-slate-200">{entry.label}</p>
                    <p className="mt-0.5 text-slate-400">{entry.value || '—'}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Sidebar Column */}
        <div className="space-y-5">
          {/* Customer Information */}
          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <User className="h-4 w-4 text-[#e8b4bf]" />
              Customer Information
            </h2>
            <div className="mt-3 space-y-2.5 text-xs">
              <div>
                <p className="text-slate-500">Client Type</p>
                <p className="font-medium text-white">
                  {detail.customer.type === 'HOTEL_GUEST'
                    ? `In-House Guest${detail.roomNumberSnapshot ? ` (Room ${detail.roomNumberSnapshot})` : ''}`
                    : 'External Client'}
                </p>
              </div>
              {detail.customer.phone && (
                <div className="flex items-center gap-2 text-slate-300">
                  <Phone className="h-3.5 w-3.5 text-slate-500" />
                  <span>{detail.customer.phone}</span>
                </div>
              )}
              {detail.customer.email && (
                <div className="flex items-center gap-2 text-slate-300">
                  <Mail className="h-3.5 w-3.5 text-slate-500" />
                  <span className="truncate">{detail.customer.email}</span>
                </div>
              )}
              {prefText && (
                <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    Preferences
                  </p>
                  <p className="mt-1 text-slate-300">{prefText}</p>
                </div>
              )}
              {detail.notes && (
                <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    Booking Instructions
                  </p>
                  <p className="mt-1 text-slate-300">{detail.notes}</p>
                </div>
              )}
              {detail.cancelReason && (
                <div className="rounded-xl border border-rose-400/20 bg-rose-500/10 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-rose-300">
                    Cancel Reason
                  </p>
                  <p className="mt-1 text-rose-100">{detail.cancelReason}</p>
                </div>
              )}
            </div>
          </section>

          {/* Assignment & Activity History */}
          <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <History className="h-4 w-4 text-[#d4a853]" />
              Appointment History
            </h2>
            {detail.history.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">No practitioner actions logged yet.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {detail.history.map((h) => (
                  <li key={h.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2">
                    <p className="font-semibold text-white">{h.action}</p>
                    {h.detail && <p className="mt-0.5 text-slate-400">{h.detail}</p>}
                    <p className="mt-1 text-[10px] text-slate-500">
                      {formatDateShort(h.recordedAt)} · {formatTimeLabel(h.recordedAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Practitioner Action Dialog */}
      {dialogAction && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={submitAction}
            className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0c1624] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white">{ACTION_META[dialogAction].title}</h3>
              <button
                type="button"
                onClick={() => setDialogAction(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              value={actionNote}
              onChange={(e) => setActionNote(e.target.value)}
              rows={3}
              required={ACTION_META[dialogAction].requireNote}
              placeholder={ACTION_META[dialogAction].placeholder}
              className="mt-4 w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDialogAction(null)}
                className="rounded-xl border border-white/[0.1] px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-60"
              >
                {submitting ? 'Saving…' : 'Submit'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
