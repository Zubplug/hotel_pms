'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert, Flag, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  ALL_PRIORITY_TYPES,
  PRIORITY_META,
  type GuestAlertInfo,
  type GuestAlertLevel,
  type ReservationPriorityTypeValue,
} from '@/lib/guest-alerts';

interface FrontDeskPrioritiesAlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservationId: string;
  guestId?: string | null;
  guestName: string;
  initialPriorities?: Array<{ type: string; level?: number; reason?: string | null }> | null;
  initialAlert: GuestAlertInfo;
  onSaved?: () => void;
}

const ALERT_LEVELS: Array<{ value: GuestAlertLevel; label: string; sub?: string; tone: string }> = [
  { value: 'NONE', label: 'No Alert', tone: 'border-white/15 bg-white/[0.06] text-white' },
  { value: 'INFO', label: 'Info Note', tone: 'border-sky-500/40 bg-sky-500/15 text-sky-200' },
  { value: 'CAUTION', label: 'Caution', tone: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
  {
    value: 'DO_NOT_RENT',
    label: 'Do Not Rent',
    sub: 'Approval req.',
    tone: 'border-rose-500/60 bg-rose-500/20 text-rose-200',
  },
];

export function FrontDeskPrioritiesAlertDialog({
  open,
  onOpenChange,
  reservationId,
  guestId,
  guestName,
  initialPriorities,
  initialAlert,
  onSaved,
}: FrontDeskPrioritiesAlertDialogProps) {
  const { provider } = useLodgeCoreProvider();
  const [selectedTypes, setSelectedTypes] = useState<ReservationPriorityTypeValue[]>([]);
  const [priorityReason, setPriorityReason] = useState('');
  const [alertLevel, setAlertLevel] = useState<GuestAlertLevel>('NONE');
  const [alertReason, setAlertReason] = useState('');
  const [alertReference, setAlertReference] = useState('');
  const [saving, setSaving] = useState(false);

  const currentLevel = (initialAlert.level || 'NONE') as GuestAlertLevel;
  const alertChanged =
    alertLevel !== currentLevel ||
    (alertLevel !== 'NONE' && alertReason.trim() !== (initialAlert.reason || '').trim());
  const requiresDnrApproval = Boolean(
    guestId && alertChanged && (alertLevel === 'DO_NOT_RENT' || currentLevel === 'DO_NOT_RENT'),
  );

  useEffect(() => {
    if (!open) return;
    const active = (initialPriorities || [])
      .map((p) => p.type as ReservationPriorityTypeValue)
      .filter((t) => Boolean(PRIORITY_META[t]));
    setSelectedTypes(Array.from(new Set(active)));
    const firstReason = (initialPriorities || []).find((p) => p.reason)?.reason || '';
    setPriorityReason(firstReason);
    setAlertLevel(initialAlert.level || 'NONE');
    setAlertReason(initialAlert.reason || '');
    setAlertReference('');
  }, [open, initialPriorities, initialAlert]);

  const toggleType = (type: ReservationPriorityTypeValue) => {
    setSelectedTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    );
  };

  const handleSave = async () => {
    if (requiresDnrApproval && alertReason.trim().length < 10) {
      toast.error('Please enter a clear reason (at least 10 characters) for Management & Night Audit approval.');
      return;
    }
    if (guestId && !requiresDnrApproval && alertLevel === 'CAUTION' && alertReason.trim().length < 3) {
      toast.error('Please enter a short caution note.');
      return;
    }

    setSaving(true);
    try {
      const prioritiesPayload = selectedTypes.map((type) => ({
        type,
        level: 1,
        reason: priorityReason.trim() || null,
      }));
      if (!provider.reservations.updatePriorities) {
        throw new Error('Reservation priorities provider is unavailable on this terminal.');
      }
      const prioRes = await provider.reservations.updatePriorities(reservationId, prioritiesPayload);
      if (prioRes?.error) throw new Error(prioRes.error?.message || prioRes.error);

      let approvalSubmitted = false;
      if (guestId && alertChanged) {
        const alertPayload: { level: GuestAlertLevel; reason: string; reference?: string } = {
          level: alertLevel,
          reason: alertReason.trim(),
          ...(alertReference.trim() ? { reference: alertReference.trim() } : {}),
        };
        if (!provider.guests.updateAlert) {
          throw new Error('Guest alert provider is unavailable on this terminal.');
        }
        const alertRes = await provider.guests.updateAlert(guestId, alertPayload as any);
        if (alertRes?.error) throw new Error(alertRes.error?.message || alertRes.error);
        approvalSubmitted = Boolean(alertRes?.data?.approvalRequired || requiresDnrApproval);
      }

      toast.success(
        approvalSubmitted
          ? 'Do-Not-Rent change submitted to Management Approval Center & Night Audit blocker'
          : 'Priorities & guest alert updated (offline-ready)',
      );
      onSaved?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || 'Unable to save changes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#111216] border border-white/10 text-white max-w-lg rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
            <Flag className="h-4 w-4 text-[#E5C17B]" />
            Priorities &amp; Guest Alert — {guestName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 mt-2">
          {/* Reservation Priorities */}
          <div className="space-y-2.5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Reservation Priority Flags
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Flagged arrivals are automatically surfaced at the top of the Front Desk dashboard.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {ALL_PRIORITY_TYPES.map((type) => {
                const meta = PRIORITY_META[type];
                const active = selectedTypes.includes(type);
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => toggleType(type)}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-[11px] font-semibold transition',
                      active
                        ? meta.className
                        : 'border-white/10 bg-[#09090B] text-slate-400 hover:text-white',
                    )}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
            {selectedTypes.length > 0 && (
              <input
                value={priorityReason}
                onChange={(e) => setPriorityReason(e.target.value)}
                placeholder="Optional briefing note (e.g., wheelchair accessible floor, repeat VIP)"
                className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
            )}
          </div>

          {/* Guest Alert / Do-Not-Rent */}
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 text-rose-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Guest Alert / Do-Not-Rent List
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Adding, changing, or clearing a <strong>Do Not Rent</strong> flag requires{' '}
                    <strong className="text-slate-300">Management &amp; Night Audit approval</strong>.
                  </p>
                </div>
              </div>
              {currentLevel === 'DO_NOT_RENT' && (
                <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-rose-500/45 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                  <Lock className="h-2.5 w-2.5" /> Active DNR
                </span>
              )}
            </div>

            {!guestId ? (
              <p className="text-xs text-slate-500">Guest record ID unavailable for this reservation.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {ALERT_LEVELS.map((opt) => {
                    const active = alertLevel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setAlertLevel(opt.value)}
                        className={cn(
                          'rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition flex flex-col items-center justify-center',
                          active ? opt.tone : 'border-white/10 bg-[#09090B] text-slate-400 hover:text-white',
                        )}
                      >
                        <span>{opt.label}</span>
                        {opt.sub && (
                          <span className="text-[9px] font-bold uppercase tracking-wide opacity-75 mt-0.5">
                            {opt.sub}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {requiresDnrApproval && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[11px] text-amber-200/95 leading-relaxed space-y-1">
                    <p className="font-bold flex items-center gap-1.5 text-amber-200">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      Management Approval &amp; Night Audit Review Required
                    </p>
                    <p className="text-amber-100/80">
                      {currentLevel === 'DO_NOT_RENT' && alertLevel !== 'DO_NOT_RENT'
                        ? 'This request will NOT remove the Do-Not-Rent flag until approved in the Management Approval Center. It will also appear as a Night Audit blocker.'
                        : 'This guest will NOT be flagged as Do-Not-Rent until approved in the Management Approval Center. It will also appear as a Night Audit blocker.'}
                    </p>
                  </div>
                )}

                {(alertLevel !== 'NONE' || requiresDnrApproval) && (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={alertReason}
                      onChange={(e) => setAlertReason(e.target.value)}
                      placeholder={
                        requiresDnrApproval
                          ? 'Required reason for Management & Night Audit (min. 10 characters — e.g., unpaid damages, security incident, or justification to clear DNR)'
                          : 'Alert details shown to receptionists at check-in…'
                      }
                      className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                    />
                    {requiresDnrApproval && (
                      <input
                        value={alertReference}
                        onChange={(e) => setAlertReference(e.target.value)}
                        placeholder="Optional reference / evidence (e.g., Incident #14, Folio ref, Police report)"
                        className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50',
                requiresDnrApproval
                  ? 'bg-rose-500 text-white hover:bg-rose-400'
                  : 'bg-[#E5C17B] text-[#09090B] hover:bg-[#f0cf8c]',
              )}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : requiresDnrApproval ? <ShieldAlert className="h-3.5 w-3.5" /> : null}
              {requiresDnrApproval ? 'Submit for Approval' : 'Save Changes'}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
