'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DoorOpen,
  Lock,
  MessageSquare,
  Package,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { cn } from '@/lib/utils';
import type { AssessmentTemplate } from '@/lib/spa/therapist-assessments';
import {
  computeElapsedSeconds,
  formatClock,
  formatDateShort,
  formatTimeLabel,
  therapistStatusBadge,
  therapistStatusLabel,
} from '@/components/spa/therapist/therapist-ui';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type SessionCachePayload = {
  session: SessionDetail;
  availableProducts: StockOption[];
};

type DocTab = 'assessment' | 'internal' | 'customer' | 'aftercare' | 'products' | 'incidents';

type SessionDetail = {
  id: string;
  status: string;
  startedAt: string | null;
  pausedAt: string | null;
  totalPausedSeconds: number;
  completedAt: string | null;
  therapistNotes: string | null;
  recommendedProductNote: string | null;
  appointmentId: string;
  appointmentNumber: string;
  appointmentStatus: string;
  customerName: string;
  customerType: string;
  vipLevel: string | null;
  roomName: string | null;
  locationName: string;
  hasWarehouse: boolean;
  serviceName: string;
  serviceCategory: string | null;
  serviceDescription: string | null;
  variantName: string | null;
  durationMinutes: number;
  allowPause: boolean;
  scheduledStart: string;
  scheduledEnd: string;
  steps: Array<{ id: string; sequence: number; name: string; status: string; durationMinutes: number | null }>;
  allergies: Array<{ id: string; label: string; value: string | null }>;
  consents: Array<{ id: string; title: string; version: string; signedName: string | null; signedAt: string | null }>;
  assessmentTemplate: AssessmentTemplate;
  assessment: { answers: Record<string, string>; updatedAt: string | null };
  internalNotes: Array<any>;
  customerNotes: Array<any>;
  aftercare: Array<any>;
  incidents: Array<any>;
  productUsage: Array<any>;
};

type StockOption = {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  quantityOnHand: number;
};

export default function SpaTherapistSessionWorkspacePage() {
  const params = useParams<{ id: string }>();
  const sessionId = params?.id;

  const [session, setSession] = useState<SessionDetail | null>(null);
  const [products, setProducts] = useState<StockOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DocTab>('assessment');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [completeSummary, setCompleteSummary] = useState('');
  const [completeAftercare, setCompleteAftercare] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Form drafts
  const [assessmentDraft, setAssessmentDraft] = useState<Record<string, string>>({});
  const [internalNoteText, setInternalNoteText] = useState('');
  const [customerNoteText, setCustomerNoteText] = useState('');
  const [aftercareText, setAftercareText] = useState('');
  const [aftercareProduct, setAftercareProduct] = useState('');
  const [usageItemId, setUsageItemId] = useState('');
  const [usageQty, setUsageQty] = useState('1');
  const [usageNote, setUsageNote] = useState('');
  const [incidentSeverity, setIncidentSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM');
  const [incidentCategory, setIncidentCategory] = useState('Client Discomfort');
  const [incidentDesc, setIncidentDesc] = useState('');
  const [incidentAction, setIncidentAction] = useState('');

  useSpaPageLoading(loading && !session);

  const loadSession = useCallback(async (silent = false) => {
    if (!sessionId) return;
    const cacheKey = `spa_therapist_session_${sessionId}`;
    const cached = !silent ? getSpaViewCache<SessionCachePayload>(cacheKey) : null;
    if (cached) {
      setSession(cached.session);
      setProducts(cached.availableProducts);
      setAssessmentDraft(cached.session?.assessment?.answers || {});
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch(`/api/v1/spa/therapist/sessions/${encodeURIComponent(sessionId)}`, {
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!silent && !cached) {
          setError(body?.error || 'Unable to load treatment session.');
          setSession(null);
        }
      } else {
        const next: SessionCachePayload = {
          session: body.session as SessionDetail,
          availableProducts: body.availableProducts || [],
        };
        setSession(next.session);
        setProducts(next.availableProducts);
        setAssessmentDraft(next.session?.assessment?.answers || {});
        setSpaViewCache(cacheKey, next);
      }
    } catch {
      if (!silent && !cached) {
        setError('Network error while loading session.');
      }
    } finally {
      if (!silent && !cached) setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function transition(
    action: 'START' | 'PAUSE' | 'RESUME' | 'STEP_COMPLETE' | 'COMPLETE',
    extra?: { therapistNotes?: string; recommendedProductNote?: string },
  ) {
    if (!sessionId) return;
    setBusyAction(action);
    try {
      const res = await fetch(`/api/v1/spa/sessions/${encodeURIComponent(sessionId)}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          operationId: crypto.randomUUID(),
          ...extra,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || `Could not perform ${action}.`);
        return false;
      }
      toast.success(
        action === 'COMPLETE'
          ? 'Treatment completed. Reception/Cashier notified for checkout.'
          : `Session ${action.toLowerCase().replace('_', ' ')} saved.`,
      );
      await loadSession(true);
      return true;
    } catch {
      toast.error('Network error while updating session.');
      return false;
    } finally {
      setBusyAction(null);
    }
  }

  async function submitDoc(payload: Record<string, unknown>, onDone: () => void) {
    if (!sessionId) return;
    setBusyAction(String(payload.kind));
    try {
      const res = await fetch(`/api/v1/spa/therapist/sessions/${encodeURIComponent(sessionId)}/docs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || 'Could not save record.');
      } else {
        toast.success('Saved.');
        onDone();
        await loadSession(true);
      }
    } catch {
      toast.error('Network error while saving record.');
    } finally {
      setBusyAction(null);
    }
  }

  async function submitProductUsage(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionId || !usageItemId) {
      toast.error('Select a product or consumable first.');
      return;
    }
    const qty = Number(usageQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error('Enter a valid positive quantity.');
      return;
    }
    setBusyAction('PRODUCT');
    try {
      const res = await fetch(`/api/v1/spa/therapist/sessions/${encodeURIComponent(sessionId)}/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stockItemId: usageItemId,
          quantity: qty,
          note: usageNote.trim() || undefined,
          operationId: crypto.randomUUID(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.error || 'Could not record usage.');
      } else {
        toast.success('Product usage recorded and stock updated.');
        setUsageItemId('');
        setUsageQty('1');
        setUsageNote('');
        await loadSession(true);
      }
    } catch {
      toast.error('Network error while recording product usage.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCompleteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (completeAftercare.trim()) {
      await submitDoc(
        { kind: 'AFTERCARE', text: completeAftercare.trim() },
        () => setCompleteAftercare(''),
      );
    }
    const ok = await transition('COMPLETE', {
      therapistNotes: completeSummary.trim() || undefined,
    });
    if (ok) {
      setCompleteOpen(false);
      setCompleteSummary('');
    }
  }

  if (loading && !session) {
    return (
      <div className="mx-auto max-w-5xl">
        <SpaContentSkeleton variant="dashboard" />
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-400/25 bg-rose-500/10 p-6 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-300" />
        <h1 className="mt-3 text-lg font-semibold text-white">Session unavailable</h1>
        <p className="mt-1 text-sm text-rose-200/80">{error || 'Session not found.'}</p>
        <Link
          href="/spa/therapist/treatments"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Today&apos;s Treatments
        </Link>
      </div>
    );
  }

  const elapsed = computeElapsedSeconds(session.startedAt, session.pausedAt, session.totalPausedSeconds, nowMs);
  const canStart = session.status === 'READY';
  const canPause = session.status === 'IN_PROGRESS' && session.allowPause;
  const canResume = session.status === 'PAUSED';
  const canComplete = session.status === 'IN_PROGRESS' || session.status === 'PAUSED';
  const isCompleted = session.status === 'COMPLETED';

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/spa/therapist/treatments"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Today&apos;s Treatments
        </Link>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Header + Persistent Timer + Controls */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0c1624] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[#e2aeb9]">
                {session.appointmentNumber}
              </span>
              <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-semibold', therapistStatusBadge(session.status))}>
                {therapistStatusLabel(session.status)}
              </span>
              {session.vipLevel && (
                <span className="rounded-full border border-[#d4a853]/35 bg-[#d4a853]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#f0d28d]">
                  VIP · {session.vipLevel}
                </span>
              )}
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">{session.serviceName}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1">
                <User className="h-3.5 w-3.5" /> {session.customerName}
              </span>
              <span className="inline-flex items-center gap-1">
                <DoorOpen className="h-3.5 w-3.5" /> {session.roomName || 'Room pending'}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> Expected {session.durationMinutes} min
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-teal-400/30 bg-teal-500/10 px-5 py-3 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-300">
              {isCompleted ? 'Actual Duration' : session.status === 'PAUSED' ? 'Paused At' : 'Elapsed Time'}
            </p>
            <p className="mt-0.5 font-mono text-2xl font-bold text-teal-100">{formatClock(elapsed)}</p>
          </div>
        </div>

        {/* Session Lifecycle Controls (NO POS / NO payment collection) */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-white/[0.07] pt-4">
          {canStart && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void transition('START')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" /> Start Treatment
            </button>
          )}
          {canPause && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void transition('PAUSE')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-60"
            >
              <Pause className="h-3.5 w-3.5" /> Pause
            </button>
          )}
          {canResume && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void transition('RESUME')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" /> Resume
            </button>
          )}
          {session.status === 'IN_PROGRESS' && session.steps.some((s) => s.status !== 'COMPLETED') && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void transition('STEP_COMPLETE')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.1] disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Complete Next Step
            </button>
          )}
          {canComplete && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => setCompleteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Complete Treatment
            </button>
          )}
          {isCompleted && (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Completed — Reception/Cashier handles checkout
            </span>
          )}
        </div>

        {/* Treatment Steps */}
        {session.steps.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {session.steps.map((step) => (
              <div
                key={step.id}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs',
                  step.status === 'COMPLETED'
                    ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                    : step.status === 'IN_PROGRESS'
                      ? 'border-teal-400/35 bg-teal-500/10 text-teal-100'
                      : 'border-white/[0.06] bg-[#08111e] text-slate-400',
                )}
              >
                <span className="truncate">{step.sequence}. {step.name}</span>
                <span className="shrink-0 text-[10px] font-semibold">{step.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Allergy Alert */}
      {session.allergies.length > 0 && (
        <section className="rounded-2xl border border-rose-400/35 bg-rose-500/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-rose-200">
            <ShieldAlert className="h-4 w-4 text-rose-300" /> Allergies &amp; Contraindications
          </h2>
          <div className="mt-2 flex flex-wrap gap-2 text-xs text-rose-100">
            {session.allergies.map((a) => (
              <span key={a.id} className="rounded-lg border border-rose-400/25 bg-black/20 px-2.5 py-1">
                <strong>{a.label}:</strong> {a.value || 'Noted'}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Documentation Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'assessment', label: 'Assessment', icon: ClipboardCheck },
            { id: 'internal', label: 'Internal Notes', icon: Lock },
            { id: 'customer', label: 'Customer Notes', icon: MessageSquare },
            { id: 'aftercare', label: 'Aftercare', icon: Sparkles },
            { id: 'products', label: 'Products Used', icon: Package },
            { id: 'incidents', label: 'Incidents', icon: AlertTriangle },
          ] as Array<{ id: DocTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition',
                tab === t.id
                  ? 'border-[#d894a3]/40 bg-[#d894a3]/15 text-[#f2c8d1]'
                  : 'border-white/[0.08] bg-[#0c1624] text-slate-400 hover:text-white',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Active Documentation Panel */}
      <section className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
        {tab === 'assessment' && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitDoc(
                { kind: 'ASSESSMENT', category: session.assessmentTemplate.category, answers: assessmentDraft },
                () => {},
              );
            }}
          >
            <div>
              <h2 className="text-sm font-semibold text-white">{session.assessmentTemplate.title}</h2>
              <p className="text-xs text-slate-400">{session.assessmentTemplate.description}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {session.assessmentTemplate.fields.map((field) => (
                <label key={field.key} className={cn('block text-xs', field.type === 'textarea' && 'sm:col-span-2')}>
                  <span className="font-medium text-slate-300">{field.label}</span>
                  {field.type === 'select' ? (
                    <div className="mt-1">
                      <SpaSelect
                        value={assessmentDraft[field.key] || ''}
                        onValueChange={(v) => setAssessmentDraft((p) => ({ ...p, [field.key]: v }))}
                        searchable={(field.options?.length ?? 0) >= 7}
                        placeholder="Select…"
                        aria-label={field.label}
                        options={[
                          { value: '', label: 'Select…' },
                          ...(field.options?.map((opt) => ({ value: opt, label: opt })) ?? []),
                        ]}
                      />
                    </div>
                  ) : field.type === 'textarea' ? (
                    <textarea
                      rows={3}
                      value={assessmentDraft[field.key] || ''}
                      placeholder={field.placeholder}
                      onChange={(e) => setAssessmentDraft((p) => ({ ...p, [field.key]: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
                    />
                  ) : (
                    <input
                      type="text"
                      value={assessmentDraft[field.key] || ''}
                      placeholder={field.placeholder}
                      onChange={(e) => setAssessmentDraft((p) => ({ ...p, [field.key]: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
                    />
                  )}
                </label>
              ))}
            </div>
            <button
              type="submit"
              disabled={busyAction !== null}
              className="rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-60"
            >
              {busyAction === 'ASSESSMENT' ? 'Saving…' : 'Save Assessment'}
            </button>
          </form>
        )}

        {tab === 'internal' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              Internal practitioner notes are strictly private and never exposed through customer-facing APIs.
            </div>
            <form
              className="space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!internalNoteText.trim()) return;
                void submitDoc({ kind: 'INTERNAL_NOTE', text: internalNoteText.trim() }, () => setInternalNoteText(''));
              }}
            >
              <textarea
                rows={3}
                value={internalNoteText}
                onChange={(e) => setInternalNoteText(e.target.value)}
                placeholder="Add private clinical/service observations..."
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-60"
              >
                Add Internal Note
              </button>
            </form>
            <div className="space-y-2">
              {session.internalNotes.map((n) => (
                <div key={n.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs">
                  <p className="text-slate-200">{n.text}</p>
                  <p className="mt-1 text-[10px] text-slate-500">{n.author || 'Practitioner'} · {formatDateShort(n.recordedAt)} {formatTimeLabel(n.recordedAt)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'customer' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-teal-400/25 bg-teal-500/10 px-3 py-2 text-xs text-teal-200">
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              Customer-visible notes are separated from internal observations and safe to share with the client.
            </div>
            <form
              className="space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!customerNoteText.trim()) return;
                void submitDoc({ kind: 'CUSTOMER_NOTE', text: customerNoteText.trim() }, () => setCustomerNoteText(''));
              }}
            >
              <textarea
                rows={3}
                value={customerNoteText}
                onChange={(e) => setCustomerNoteText(e.target.value)}
                placeholder="Write a helpful treatment summary for the client..."
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="rounded-xl bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-60"
              >
                Save Customer Note
              </button>
            </form>
            <div className="space-y-2">
              {session.customerNotes.map((n) => (
                <div key={n.id} className="rounded-xl border border-teal-400/15 bg-[#08111e] p-3 text-xs">
                  <p className="text-slate-200">{n.text}</p>
                  <p className="mt-1 text-[10px] text-slate-500">{n.author || 'Practitioner'} · {formatDateShort(n.recordedAt)} {formatTimeLabel(n.recordedAt)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'aftercare' && (
          <div className="space-y-4">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!aftercareText.trim()) return;
                void submitDoc(
                  {
                    kind: 'AFTERCARE',
                    text: aftercareText.trim(),
                    recommendedProductNote: aftercareProduct.trim() || undefined,
                  },
                  () => {
                    setAftercareText('');
                    setAftercareProduct('');
                  },
                );
              }}
            >
              <textarea
                rows={3}
                value={aftercareText}
                onChange={(e) => setAftercareText(e.target.value)}
                placeholder="Enter post-treatment aftercare instructions for the client..."
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
              />
              <input
                type="text"
                value={aftercareProduct}
                onChange={(e) => setAftercareProduct(e.target.value)}
                placeholder="Optional retail product recommendation (e.g. Hydrating Hyaluronic Serum)"
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-60"
              >
                Save Aftercare
              </button>
            </form>
            <div className="space-y-2">
              {session.aftercare.map((a) => (
                <div key={a.id} className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs">
                  <p className="text-slate-200">{a.text}</p>
                  {a.recommendedProductNote && (
                    <p className="mt-1 text-teal-300">Recommended: {a.recommendedProductNote}</p>
                  )}
                  <p className="mt-1 text-[10px] text-slate-500">{formatDateShort(a.recordedAt)} {formatTimeLabel(a.recordedAt)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'products' && (
          <div className="space-y-4">
            {!session.hasWarehouse ? (
              <p className="text-xs text-slate-400">
                No Spa warehouse is linked to this branch yet. Ask your Spa Manager to link inventory storage in Spa Settings.
              </p>
            ) : (
              <form className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_110px_1fr_auto]" onSubmit={submitProductUsage}>
                <SpaSelect
                  value={usageItemId}
                  onValueChange={setUsageItemId}
                  placeholder="Select consumable / product…"
                  searchPlaceholder="Search products…"
                  aria-label="Select consumable or product"
                  options={[
                    { value: '', label: 'Select consumable / product…' },
                    ...products.map((p) => ({
                      value: p.id,
                      label: p.name,
                      description: `${p.quantityOnHand} ${p.unit} left`,
                    })),
                  ]}
                />
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={usageQty}
                  onChange={(e) => setUsageQty(e.target.value)}
                  className="rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white focus:border-[#d894a3]/50 focus:outline-none"
                />
                <input
                  type="text"
                  value={usageNote}
                  onChange={(e) => setUsageNote(e.target.value)}
                  placeholder="Optional note"
                  className="rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'PRODUCT'}
                  className="rounded-xl bg-[#d894a3] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-60"
                >
                  Record Usage
                </button>
              </form>
            )}
            <div className="space-y-2">
              {session.productUsage.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2 text-xs">
                  <div>
                    <p className="font-semibold text-white">{u.productName || u.label}</p>
                    {u.note && <p className="text-slate-400">{u.note}</p>}
                  </div>
                  <span className="shrink-0 font-semibold text-[#e2aeb9]">
                    {u.quantity} {u.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'incidents' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Incident reports are audit-preserved separately from treatment notes and immediately notify Spa Management.
            </div>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!incidentDesc.trim()) return;
                void submitDoc(
                  {
                    kind: 'INCIDENT',
                    severity: incidentSeverity,
                    category: incidentCategory,
                    description: incidentDesc.trim(),
                    actionTaken: incidentAction.trim() || undefined,
                  },
                  () => {
                    setIncidentDesc('');
                    setIncidentAction('');
                  },
                );
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SpaSelect
                  value={incidentSeverity}
                  searchable={false}
                  onValueChange={(v) => setIncidentSeverity(v as any)}
                  aria-label="Incident severity"
                  options={[
                    { value: 'LOW', label: 'Low Severity' },
                    { value: 'MEDIUM', label: 'Medium Severity' },
                    { value: 'HIGH', label: 'High Severity' },
                    { value: 'CRITICAL', label: 'Critical Severity' },
                  ]}
                />
                <input
                  type="text"
                  value={incidentCategory}
                  onChange={(e) => setIncidentCategory(e.target.value)}
                  placeholder="Category (e.g. Skin Reaction, Equipment Fault)"
                  className="rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white focus:border-[#d894a3]/50 focus:outline-none"
                />
              </div>
              <textarea
                rows={3}
                required
                value={incidentDesc}
                onChange={(e) => setIncidentDesc(e.target.value)}
                placeholder="Describe what occurred factually..."
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
              />
              <input
                type="text"
                value={incidentAction}
                onChange={(e) => setIncidentAction(e.target.value)}
                placeholder="Immediate action taken (optional)"
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-60"
              >
                Submit Incident Report
              </button>
            </form>
            <div className="space-y-2">
              {session.incidents.map((inc) => (
                <div key={inc.id} className="rounded-xl border border-rose-400/20 bg-rose-500/[0.06] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-rose-100">{inc.category || inc.label}</span>
                    <span className="rounded-full border border-rose-400/30 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                      {inc.severity}
                    </span>
                  </div>
                  <p className="mt-1 text-rose-100/85">{inc.description}</p>
                  {inc.actionTaken && <p className="mt-1 text-rose-200/75">Action: {inc.actionTaken}</p>}
                  <p className="mt-1 text-[10px] text-rose-200/60">{inc.reportedBy || 'Practitioner'} · {formatDateShort(inc.recordedAt)} {formatTimeLabel(inc.recordedAt)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Complete Treatment Confirmation Dialog */}
      {completeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCompleteSubmit}
            className="w-full max-w-md space-y-4 rounded-2xl border border-white/[0.1] bg-[#0c1624] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white">Complete Treatment</h3>
              <button
                type="button"
                onClick={() => setCompleteOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Actual duration: <strong className="text-teal-200">{formatClock(elapsed)}</strong>. Completing this session notifies Reception/Cashier that the client is ready for checkout. Payment status is not changed.
            </p>
            <textarea
              rows={2}
              value={completeSummary}
              onChange={(e) => setCompleteSummary(e.target.value)}
              placeholder="Optional final internal summary note"
              className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
            />
            <textarea
              rows={2}
              value={completeAftercare}
              onChange={(e) => setCompleteAftercare(e.target.value)}
              placeholder="Optional customer-visible aftercare instructions"
              className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] p-3 text-sm text-white placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompleteOpen(false)}
                className="rounded-xl border border-white/[0.1] px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {busyAction ? 'Completing…' : 'Confirm Completion'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
