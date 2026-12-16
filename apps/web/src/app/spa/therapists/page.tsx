'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Plus, Trash2, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

type ShiftRow = {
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
  reason?: string | null;
  status: string;
};

type TherapistItem = {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  specialties: string[];
  compensationType?: 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION' | string;
  monthlySalary?: string | number;
  defaultCommissionPercent?: string | number | null;
  acceptingWalkIns: boolean;
  isActive: boolean;
  qualifiedServices: Array<{ service: { id: string; name: string; code: string } }>;
  schedules?: ShiftRow[];
  leaves?: LeaveRow[];
};

const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type ServiceOption = { id: string; name: string; code: string };

export default function SpaTherapistsPage() {
  const { provider } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState('');
  const [therapists, setTherapists] = useState<TherapistItem[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [scheduleTherapist, setScheduleTherapist] = useState<TherapistItem | null>(null);
  const [shiftDraft, setShiftDraft] = useState<ShiftRow[]>([]);
  const [leaveForm, setLeaveForm] = useState({
    leaveType: 'OFF' as 'ANNUAL' | 'SICK' | 'OFF' | 'TRAINING',
    startsAt: '',
    endsAt: '',
    reason: '',
  });

  const [form, setForm] = useState({
    displayName: '',
    email: '',
    phone: '',
    specialtiesText: 'Deep Tissue, Swedish, Aromatherapy',
    compensationType: 'COMMISSION_ONLY' as 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION',
    monthlySalary: 0,
    defaultCommissionPercent: 20,
    acceptingWalkIns: true,
    qualifiedServiceIds: [] as string[],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await provider.spa.getCatalogAndResources();
    if (res.error) {
      toast.error(res.error);
    } else if (res.data) {
      setLocationId(res.data.defaultLocationId || '');
      setTherapists(res.data.therapists ?? []);
      setServices(res.data.services ?? []);
    }
    setLoading(false);
  }, [provider]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function toggleQualifiedService(serviceId: string) {
    setForm((prev) => ({
      ...prev,
      qualifiedServiceIds: prev.qualifiedServiceIds.includes(serviceId)
        ? prev.qualifiedServiceIds.filter((id) => id !== serviceId)
        : [...prev.qualifiedServiceIds, serviceId],
    }));
  }

  async function handleCreateTherapist(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setSaving(true);
    const specialties = form.specialtiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await provider.spa.mutateSetup('therapists', 'POST', {
      spaLocationId: locationId,
      displayName: form.displayName,
      email: form.email || null,
      phone: form.phone || null,
      specialties,
      compensationType: form.compensationType,
      monthlySalary: form.compensationType === 'COMMISSION_ONLY' ? 0 : Number(form.monthlySalary || 0),
      defaultCommissionPercent:
        form.compensationType === 'SALARY_ONLY'
          ? null
          : form.defaultCommissionPercent > 0
            ? Number(form.defaultCommissionPercent)
            : null,
      qualifiedServiceIds: form.qualifiedServiceIds,
      acceptingWalkIns: form.acceptingWalkIns,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Therapist added');
    setForm({
      displayName: '',
      email: '',
      phone: '',
      specialtiesText: 'Deep Tissue, Swedish',
      compensationType: 'COMMISSION_ONLY',
      monthlySalary: 0,
      defaultCommissionPercent: 20,
      acceptingWalkIns: true,
      qualifiedServiceIds: [],
    });
    await loadData();
  }

  async function toggleWalkIns(therapist: TherapistItem) {
    const res = await provider.spa.mutateSetup('therapists', 'PATCH', {
      id: therapist.id,
      acceptingWalkIns: !therapist.acceptingWalkIns,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    await loadData();
  }

  function openScheduleModal(th: TherapistItem) {
    const baseShifts: ShiftRow[] = WEEKDAY_LABELS.map((_, day) => {
      const existing = th.schedules?.find((s) => s.dayOfWeek === day);
      return existing
        ? { ...existing }
        : { dayOfWeek: day, startTime: '09:00', endTime: '18:00', isWorking: day !== 0 };
    });
    setShiftDraft(baseShifts);
    setScheduleTherapist(th);
  }

  async function saveTherapistShifts(e: React.FormEvent) {
    e.preventDefault();
    if (!scheduleTherapist) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('therapists/schedules', 'POST', {
      therapistId: scheduleTherapist.id,
      shifts: shiftDraft,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Weekly shift roster updated for ${scheduleTherapist.displayName}`);
    await loadData();
    setScheduleTherapist(null);
  }

  async function addTherapistLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!scheduleTherapist || !leaveForm.startsAt || !leaveForm.endsAt) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('therapists/schedules', 'PUT', {
      therapistId: scheduleTherapist.id,
      leaveType: leaveForm.leaveType,
      startsAt: new Date(leaveForm.startsAt).toISOString(),
      endsAt: new Date(leaveForm.endsAt).toISOString(),
      reason: leaveForm.reason || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Leave block recorded');
    setLeaveForm({ leaveType: 'OFF', startsAt: '', endsAt: '', reason: '' });
    await loadData();
  }

  async function cancelLeave(leaveId: string) {
    const res = await provider.spa.mutateSetup(
      `therapists/schedules?id=${encodeURIComponent(leaveId)}`,
      'DELETE',
    );
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Leave block cancelled');
    await loadData();
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="text-2xl font-bold text-white">Therapists &amp; Practitioners</h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure therapist specialties and qualified treatments for intelligent appointment matching.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.45fr]">
        <form
          onSubmit={handleCreateTherapist}
          className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-4 self-start"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Plus className="h-4 w-4 text-rose-300" />
            Add Therapist
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Full Name</label>
            <input
              required
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              placeholder="Amaka Okafor"
              className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Email (optional)</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="amaka@spa.com"
                className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Phone (optional)</label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="0800 000 0000"
                className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Specialties (comma-separated)</label>
            <input
              value={form.specialtiesText}
              onChange={(e) => setForm({ ...form, specialtiesText: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#08101c] p-3">
            <label className="block text-xs font-semibold text-slate-300">Compensation Structure</label>
            <select
              value={form.compensationType}
              onChange={(e) =>
                setForm({
                  ...form,
                  compensationType: e.target.value as 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION',
                })
              }
              className="w-full rounded-xl border border-white/10 bg-[#0e192b] px-3 py-2 text-xs text-white"
            >
              <option value="COMMISSION_ONLY">Commission Only (Per Completed Session)</option>
              <option value="SALARY_ONLY">Fixed Monthly Salary Only</option>
              <option value="SALARY_PLUS_COMMISSION">Monthly Salary + Commission</option>
            </select>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {form.compensationType !== 'COMMISSION_ONLY' && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Monthly Base Salary (₦)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.monthlySalary}
                    onChange={(e) => setForm({ ...form, monthlySalary: Number(e.target.value) })}
                    className="w-full rounded-xl border border-white/10 bg-[#0e192b] px-3 py-1.5 text-xs text-white"
                  />
                </div>
              )}
              {form.compensationType !== 'SALARY_ONLY' && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Default Commission (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={form.defaultCommissionPercent}
                    onChange={(e) => setForm({ ...form, defaultCommissionPercent: Number(e.target.value) })}
                    className="w-full rounded-xl border border-white/10 bg-[#0e192b] px-3 py-1.5 text-xs text-white"
                  />
                </div>
              )}
            </div>
          </div>

          {services.length > 0 && (
            <div>
              <label className="block text-xs text-slate-400 mb-2">Qualified Treatments</label>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {services.map((svc) => {
                  const selected = form.qualifiedServiceIds.includes(svc.id);
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => toggleQualifiedService(svc.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                        selected
                          ? 'border-rose-400/50 bg-rose-500/15 text-rose-200'
                          : 'border-white/10 bg-[#08101c] text-slate-400 hover:text-white'
                      }`}
                    >
                      {svc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={form.acceptingWalkIns}
              onChange={(e) => setForm({ ...form, acceptingWalkIns: e.target.checked })}
              className="accent-rose-500"
            />
            Accepting walk-in appointments
          </label>

          <button
            type="submit"
            disabled={saving || !locationId}
            className="w-full rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-400 disabled:opacity-50 transition"
          >
            {saving ? 'Saving…' : 'Save Therapist'}
          </button>
        </form>

        <div className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5">
          <h2 className="text-base font-semibold text-white flex items-center gap-2 mb-4">
            <UserCheck className="h-4 w-4 text-emerald-300" />
            Spa Team ({therapists.length})
          </h2>

          {loading ? (
            <p className="text-sm text-slate-400 py-8 text-center">Loading therapists…</p>
          ) : therapists.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">No therapists configured yet.</p>
          ) : (
            <div className="space-y-3">
              {therapists.map((th) => (
                <div
                  key={th.id}
                  className="rounded-xl border border-white/[0.06] bg-[#08101c] p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-white text-sm">{th.displayName}</p>
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                        {th.compensationType === 'SALARY_ONLY'
                          ? `Salary ₦${Number(th.monthlySalary ?? 0).toLocaleString()}/mo`
                          : th.compensationType === 'SALARY_PLUS_COMMISSION'
                            ? `₦${Number(th.monthlySalary ?? 0).toLocaleString()}/mo + ${th.defaultCommissionPercent ?? 'Rule'}%`
                            : `${th.defaultCommissionPercent != null ? `${th.defaultCommissionPercent}% ` : ''}Commission`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {th.specialties.length ? th.specialties.join(' · ') : 'General Wellness'}
                    </p>
                    {th.qualifiedServices.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {th.qualifiedServices.map((qs) => (
                          <span
                            key={qs.service.id}
                            className="rounded bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-300"
                          >
                            {qs.service.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-start">
                    <button
                      type="button"
                      onClick={() => openScheduleModal(th)}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Shifts &amp; Leave
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleWalkIns(th)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        th.acceptingWalkIns
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                      }`}
                    >
                      {th.acceptingWalkIns ? 'Walk-ins Open' : 'By Appointment'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {scheduleTherapist && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0b1525] p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">Shifts &amp; Leave — {scheduleTherapist.displayName}</h2>
                <p className="text-xs text-slate-400">Enforced automatically by the Intelligent Appointment Scheduler.</p>
              </div>
              <button type="button" onClick={() => setScheduleTherapist(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={saveTherapistShifts} className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Weekly Work Roster</h3>
              <div className="space-y-2">
                {shiftDraft.map((row) => (
                  <div key={row.dayOfWeek} className="grid grid-cols-[110px_90px_1fr_1fr] items-center gap-2 rounded-xl border border-slate-800 bg-[#08101c] px-3 py-2 text-xs">
                    <span className="font-medium text-white">{WEEKDAY_LABELS[row.dayOfWeek]}</span>
                    <label className="flex items-center gap-1.5 text-slate-300">
                      <input
                        type="checkbox"
                        checked={row.isWorking}
                        onChange={(e) =>
                          setShiftDraft((prev) =>
                            prev.map((s) => (s.dayOfWeek === row.dayOfWeek ? { ...s, isWorking: e.target.checked } : s)),
                          )
                        }
                        className="accent-teal-400"
                      />
                      On Shift
                    </label>
                    <input
                      type="time"
                      disabled={!row.isWorking}
                      value={row.startTime}
                      onChange={(e) =>
                        setShiftDraft((prev) =>
                          prev.map((s) => (s.dayOfWeek === row.dayOfWeek ? { ...s, startTime: e.target.value } : s)),
                        )
                      }
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 disabled:opacity-40"
                    />
                    <input
                      type="time"
                      disabled={!row.isWorking}
                      value={row.endTime}
                      onChange={(e) =>
                        setShiftDraft((prev) =>
                          prev.map((s) => (s.dayOfWeek === row.dayOfWeek ? { ...s, endTime: e.target.value } : s)),
                        )
                      }
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 disabled:opacity-40"
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save Weekly Shifts'}
                </button>
              </div>
            </form>

            <form onSubmit={addTherapistLeave} className="space-y-3 border-t border-slate-800 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Schedule Leave / Time Off</h3>
              <div className="grid gap-2 sm:grid-cols-4 text-xs">
                <select
                  value={leaveForm.leaveType}
                  onChange={(e) => setLeaveForm((f) => ({ ...f, leaveType: e.target.value as any }))}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-white"
                >
                  <option value="OFF">Day Off</option>
                  <option value="ANNUAL">Annual Leave</option>
                  <option value="SICK">Sick Leave</option>
                  <option value="TRAINING">Training</option>
                </select>
                <input
                  type="datetime-local"
                  required
                  value={leaveForm.startsAt}
                  onChange={(e) => setLeaveForm((f) => ({ ...f, startsAt: e.target.value }))}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-white"
                />
                <input
                  type="datetime-local"
                  required
                  value={leaveForm.endsAt}
                  onChange={(e) => setLeaveForm((f) => ({ ...f, endsAt: e.target.value }))}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-white"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-rose-500 px-3 py-2 font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                >
                  Add Leave
                </button>
              </div>

              {(scheduleTherapist.leaves ?? []).filter((l) => l.status === 'APPROVED').length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {(scheduleTherapist.leaves ?? [])
                    .filter((l) => l.status === 'APPROVED')
                    .map((lv) => (
                      <div key={lv.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#08101c] px-3 py-2 text-xs">
                        <span className="text-slate-200">
                          <strong>{lv.leaveType}</strong>: {new Date(lv.startsAt).toLocaleString()} → {new Date(lv.endsAt).toLocaleString()}
                        </span>
                        <button
                          type="button"
                          onClick={() => void cancelLeave(lv.id)}
                          className="text-rose-400 hover:text-rose-300"
                          title="Cancel leave"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
