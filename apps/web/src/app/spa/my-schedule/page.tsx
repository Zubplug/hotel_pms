'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, Pause, Play, RefreshCw, RotateCcw, Sparkles, UserCheck, Video } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import {
  computeSessionElapsedSeconds,
  formatDurationClock,
  formatTimeShort,
  SpaAppointmentItemLite,
  SpaAppointmentLite,
  checkSpaPatchTestWarning,
  SpaSnapshotPayload,
  spaAppointmentItemDisplayName,
  statusBadgeClass,
} from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaPageHeader,
  spaInputClass,
  spaSecondaryBtnClass,
  spaSelectClass,
} from '@/components/spa/admin/SpaAdminPrimitives';

type SessionEntry = {
  appointment: SpaAppointmentLite;
  item: SpaAppointmentItemLite;
};

type ConsultRow = {
  id: string;
  status: string;
  channel: string;
  scheduledStart: string;
  appointment?: { customerName?: string | null; appointmentNumber?: string | null } | null;
};

export default function SpaMySchedulePage() {
  const { provider, isDesktopMode: isDesktop } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();
  const userRole = String((session?.user as { role?: string } | undefined)?.role || '').toUpperCase();
  const userCaps = ((session?.user as { capabilities?: string[] } | undefined)?.capabilities ?? []);
  const canSwitchTherapist =
    Boolean((session?.user as { isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean } | undefined)?.isSuperAdmin) ||
    Boolean((session?.user as { isSuperAdmin?: boolean; isLodgeCoreAdmin?: boolean } | undefined)?.isLodgeCoreAdmin) ||
    ['CEO', 'SUPER_ADMIN', 'GENERAL_MANAGER', 'MANAGER', 'ADMIN', 'DIRECTOR', 'SPA_MANAGER', 'SPA_SUPERVISOR'].includes(userRole) ||
    userCaps.includes('spa.therapists.manage') ||
    userCaps.includes('spa.appointments.manage');
  const [snapshot, setSnapshot] = useState<SpaSnapshotPayload | null>(null);
  const [consultations, setConsultations] = useState<ConsultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTherapistId, setSelectedTherapistId] = useState<string>('');
  const [notesBySession, setNotesBySession] = useState<Record<string, { therapistNotes: string; recommendedProductNote: string }>>({});
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const loadSnapshot = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await provider.spa.getSnapshot({ date: todayStr });
      if (res.error) {
        toast.error(res.error);
      } else if (res.data) {
        const payload = res.data as SpaSnapshotPayload;
        setSnapshot(payload);
        if (!selectedTherapistId && payload.therapists.length > 0) {
          const userId = session?.user?.id;
          const staffId = (session?.user as { staffId?: string } | undefined)?.staffId;
          const matched = payload.therapists.find(
            (t) =>
              (userId && (t.userId === userId || t.user?.id === userId)) ||
              (staffId && t.staffId === staffId),
          );
          if (matched) {
            setSelectedTherapistId(matched.id);
          } else if (canSwitchTherapist) {
            setSelectedTherapistId(payload.therapists[0].id);
          }
        }
      }
      if (!silent) setLoading(false);
    },
    [provider, todayStr, selectedTherapistId, session, canSwitchTherapist],
  );

  const loadConsultations = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (selectedTherapistId) qs.set('consultantId', selectedTherapistId);
      const res = await provider.spa.mutateSetup(`consultations${qs.toString() ? `?${qs.toString()}` : ''}`, 'GET');
      if (!res.error && res.data) {
        const rows = (res.data.rooms || []) as ConsultRow[];
        setConsultations(rows.filter((r) => ['WAITING', 'ACTIVE', 'SCHEDULED'].includes(r.status)).slice(0, 6));
      }
    } catch {
      // non-fatal
    }
  }, [provider, selectedTherapistId]);

  useEffect(() => {
    void loadSnapshot();
    const timer = setInterval(() => void loadSnapshot(true), 20_000);
    return () => clearInterval(timer);
  }, [loadSnapshot]);

  useEffect(() => {
    void loadConsultations();
    const timer = setInterval(() => void loadConsultations(), 20_000);
    return () => clearInterval(timer);
  }, [loadConsultations]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const myQueue = useMemo<SessionEntry[]>(() => {
    if (!snapshot) return [];
    const list: SessionEntry[] = [];
    for (const app of snapshot.appointments ?? []) {
      if (app.status === 'CANCELLED' || app.status === 'NO_SHOW') continue;
      for (const item of app.items ?? []) {
        if (!selectedTherapistId || item.therapistId === selectedTherapistId) {
          list.push({ appointment: app, item });
        }
      }
    }
    return list;
  }, [snapshot, selectedTherapistId]);

  async function handleAction(sessionId: string, action: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE' | 'STEP_COMPLETE') {
    const draft = notesBySession[sessionId];
    setBusySessionId(sessionId);
    const res = await provider.spa.transitionSession(sessionId, action, {
      therapistNotes: draft?.therapistNotes?.trim() || undefined,
      recommendedProductNote: draft?.recommendedProductNote?.trim() || undefined,
    });
    setBusySessionId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Session ${action.toLowerCase()} saved`);
    await loadSnapshot(true);
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Specialist Workspace"
        title="My Schedule & Treatment Execution"
        description="View assigned treatments for today, run pause-aware session timers, check patch-test alerts, and log product recommendations."
        badges={
          isDesktop ? (
            <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
              Offline-Ready
            </span>
          ) : undefined
        }
        actions={
          <>
            {canSwitchTherapist && snapshot && snapshot.therapists.length > 0 && (
              <select
                value={selectedTherapistId}
                onChange={(e) => setSelectedTherapistId(e.target.value)}
                className={spaSelectClass}
                aria-label="Select therapist"
              >
                {snapshot.therapists.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName}
                  </option>
                ))}
              </select>
            )}
            <button type="button" onClick={() => void loadSnapshot()} className={spaSecondaryBtnClass}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </>
        }
      />

      {consultations.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-teal-400/20 bg-[#0c1624] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-teal-200">
              <Video className="h-4 w-4" /> My Virtual Consultations ({consultations.length})
            </h2>
            <Link href="/spa/consultations" className="text-xs font-medium text-teal-300 hover:underline">
              Open Console →
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {consultations.map((c) => (
              <div
                key={c.id}
                className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                  c.status === 'WAITING'
                    ? 'border-amber-400/45 bg-amber-500/10'
                    : 'border-white/[0.07] bg-[#08111e]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-white">
                      {c.appointment?.customerName || 'Client'}
                    </span>
                    {c.status === 'WAITING' && (
                      <span className="animate-pulse rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold text-slate-950">
                        WAITING
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {c.channel} · {new Date(c.scheduledStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <Link
                  href={`/spa/consultations/${c.id}/room`}
                  className="shrink-0 rounded-lg bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-2.5 py-1 text-[11px] font-semibold text-[#15080d] transition hover:brightness-105"
                >
                  Join
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 animate-pulse">
          {[1, 2].map((i) => (
            <div key={i} className="h-60 rounded-2xl border border-white/[0.06] bg-[#0c1624]" />
          ))}
        </div>
      ) : myQueue.length === 0 ? (
        <SpaEmptyState
          icon={UserCheck}
          title="No treatments scheduled today"
          description={`No assigned treatments found for this specialist on ${todayStr}.`}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {myQueue.map(({ appointment, item }) => {
            const sess = item.session;
            const sessId = sess?.id || item.id;
            const sessStatus = sess?.status || item.status;
            const elapsed = computeSessionElapsedSeconds(sess, nowMs);
            const draft = notesBySession[sessId] ?? {
              therapistNotes: sess?.therapistNotes ?? '',
              recommendedProductNote: sess?.recommendedProductNote ?? '',
            };

            return (
              <div key={item.id} className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-white">{spaAppointmentItemDisplayName(item)}</div>
                    <div className="mt-0.5 text-xs text-slate-300">
                      Guest: <span className="font-semibold text-white">{appointment.customerName}</span>
                      {appointment.customerType === 'HOTEL_GUEST' && (appointment.roomNumberSnapshot || appointment.roomNumber)
                        ? ` (Hotel Rm ${appointment.roomNumberSnapshot || appointment.roomNumber})`
                        : ''}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      {formatTimeShort(item.scheduledStart)} – {formatTimeShort(item.scheduledEnd)} •{' '}
                      {item.room?.name || 'Room TBA'}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${statusBadgeClass(sessStatus)}`}>
                      {sessStatus}
                    </span>
                    <span className="text-[10px] text-slate-500">Appt: {appointment.status}</span>
                  </div>
                </div>

                {item.steps && item.steps.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Processing Timeline</div>
                    {item.steps.map((step) => (
                      <div key={step.id} className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={
                            step.status === 'IN_PROGRESS'
                              ? 'font-semibold text-teal-300'
                              : step.status === 'COMPLETED'
                                ? 'text-slate-500 line-through'
                                : 'text-slate-300'
                          }
                        >
                          {step.sequence}. {step.nameSnapshot} ({step.durationMinutes}m)
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {formatTimeShort(step.scheduledStart)}–{formatTimeShort(step.scheduledEnd)} • {step.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {(() => {
                  const svcMeta = snapshot?.services.find((s) => s.id === item.spaServiceId);
                  const variantId = item.variantId ?? null;
                  const patchHours = variantId
                    ? svcMeta?.variants?.find((variant) => variant.id === variantId)?.patchTestRequiredHours ??
                      svcMeta?.patchTestRequiredHours
                    : svcMeta?.patchTestRequiredHours;
                  const warning = checkSpaPatchTestWarning({
                    patchTestRequiredHours: patchHours,
                    patchTestDate: (appointment.intakes ?? []).find((row) => row.fieldKey === 'patch_test_date')?.value ?? null,
                  });
                  if (!warning.message && !(appointment.consents ?? []).length) return null;
                  return (
                    <div className="space-y-1.5">
                      {warning.message && (
                        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                          {warning.message}
                        </div>
                      )}
                      {(appointment.consents ?? []).length > 0 && (
                        <div className="rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2 text-xs text-slate-300">
                          Consents:{' '}
                          {(appointment.consents ?? [])
                            .map((consent) => `${consent.titleSnapshot} ${consent.signedName ? '(signed)' : '(unsigned)'}`)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {appointment.notes && (
                  <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    Reception Note: {appointment.notes}
                  </div>
                )}

                {sess && (sess.startedAt || sessStatus === 'IN_PROGRESS' || sessStatus === 'PAUSED') && (
                  <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#08111e] px-4 py-2.5">
                    <span className="flex items-center gap-2 font-mono text-base font-semibold text-teal-300 tabular-nums">
                      <Clock className="h-4 w-4" />
                      {formatDurationClock(elapsed)}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      Target: {item.durationMinutes ?? item.service?.durationMinutes ?? 60} mins
                    </span>
                  </div>
                )}

                {sessStatus !== 'COMPLETED' && sess && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Therapist Session Notes</label>
                      <input
                        type="text"
                        value={draft.therapistNotes}
                        onChange={(e) =>
                          setNotesBySession((prev) => ({
                            ...prev,
                            [sessId]: { ...draft, therapistNotes: e.target.value },
                          }))
                        }
                        placeholder="Pressure level, focus areas…"
                        className={spaInputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 flex items-center gap-1 text-[11px] text-[#e5aeb9]">
                        <Sparkles className="h-3 w-3" /> Recommended Retail Product
                      </label>
                      {(() => {
                        const svcMeta = snapshot?.services.find((s) => s.id === item.spaServiceId);
                        const recs = svcMeta?.productRecommendations ?? [];
                        if (recs.length === 0) return null;
                        return (
                          <div className="mb-1.5 flex flex-wrap gap-1">
                            {recs.map((rec) => {
                              const label = rec.posProduct?.name || 'Retail Product';
                              return (
                                <button
                                  key={rec.posProductId}
                                  type="button"
                                  onClick={() =>
                                    setNotesBySession((prev) => ({
                                      ...prev,
                                      [sessId]: {
                                        ...draft,
                                        recommendedProductNote: rec.reasonNote ? `${label} — ${rec.reasonNote}` : label,
                                      },
                                    }))
                                  }
                                  className="rounded-lg border border-teal-400/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-medium text-teal-200 transition hover:bg-teal-500/20"
                                >
                                  + {label}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}
                      <input
                        type="text"
                        value={draft.recommendedProductNote}
                        onChange={(e) =>
                          setNotesBySession((prev) => ({
                            ...prev,
                            [sessId]: { ...draft, recommendedProductNote: e.target.value },
                          }))
                        }
                        placeholder="e.g. Muscle Recovery Balm"
                        className={spaInputClass}
                      />
                    </div>
                  </div>
                )}

                {sess && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {sessStatus === 'READY' && (
                      <button
                        type="button"
                        disabled={busySessionId === sess.id}
                        onClick={() => void handleAction(sess.id, 'START')}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-400 py-2.5 text-xs font-semibold text-[#041b17] transition hover:bg-teal-300 disabled:opacity-50"
                      >
                        <Play className="h-4 w-4" /> Start Treatment
                      </button>
                    )}
                    {sessStatus === 'IN_PROGRESS' && (
                      <>
                        {item.steps && item.steps.some((step) => step.status === 'PENDING') && (
                          <button
                            type="button"
                            disabled={busySessionId === sess.id}
                            onClick={() => void handleAction(sess.id, 'STEP_COMPLETE')}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 py-2.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" /> Complete Step
                          </button>
                        )}
                        {item.service?.allowPause !== false && (
                          <button
                            type="button"
                            disabled={busySessionId === sess.id}
                            onClick={() => void handleAction(sess.id, 'PAUSE')}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 py-2.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                          >
                            <Pause className="h-4 w-4" /> Pause
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busySessionId === sess.id}
                          onClick={() => void handleAction(sess.id, 'COMPLETE')}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] py-2.5 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Complete Session
                        </button>
                      </>
                    )}
                    {sessStatus === 'PAUSED' && (
                      <>
                        <button
                          type="button"
                          disabled={busySessionId === sess.id}
                          onClick={() => void handleAction(sess.id, 'RESUME')}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-400 py-2.5 text-xs font-semibold text-[#041b17] transition hover:bg-teal-300 disabled:opacity-50"
                        >
                          <RotateCcw className="h-4 w-4" /> Resume
                        </button>
                        <button
                          type="button"
                          disabled={busySessionId === sess.id}
                          onClick={() => void handleAction(sess.id, 'COMPLETE')}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] py-2.5 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Complete
                        </button>
                      </>
                    )}
                    {sessStatus === 'COMPLETED' && (
                      <div className="w-full rounded-xl border border-teal-400/25 bg-teal-500/10 px-3 py-2 text-xs text-teal-200">
                        Completed {sess.recommendedProductNote ? `• Recommended: ${sess.recommendedProductNote}` : ''}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
