'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert, Flag, Loader2 } from 'lucide-react';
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

const ALERT_LEVELS: Array<{ value: GuestAlertLevel; label: string; tone: string }> = [
  { value: 'NONE', label: 'No Alert', tone: 'border-white/10 bg-[#09090B] text-slate-300' },
  { value: 'INFO', label: 'Info Note', tone: 'border-sky-500/40 bg-sky-500/15 text-sky-200' },
  { value: 'CAUTION', label: 'Caution', tone: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
  { value: 'DO_NOT_RENT', label: 'Do Not Rent', tone: 'border-rose-500/60 bg-rose-500/20 text-rose-200' },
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
  const [saving, setSaving] = useState(false);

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
  }, [open, initialPriorities, initialAlert]);

  const toggleType = (type: ReservationPriorityTypeValue) => {
    setSelectedTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    );
  };

  const handleSave = async () => {
    if (guestId && alertLevel === 'DO_NOT_RENT' && alertReason.trim().length < 5) {
      toast.error('Please enter a clear reason (at least 5 characters) for Do-Not-Rent.');
      return;
    }
    if (guestId && alertLevel === 'CAUTION' && alertReason.trim().length < 3) {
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
      if (provider.reservations.updatePriorities) {
        const prioRes = await provider.reservations.updatePriorities(reservationId, prioritiesPayload);
        if (prioRes?.error) throw new Error(prioRes.error?.message || prioRes.error);
      } else {
        const prioRes = await fetch(`/api/v1/reservations/${reservationId}/priorities`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ priorities: prioritiesPayload }),
        });
        if (!prioRes.ok) {
          const b = await prioRes.json().catch(() => ({}));
          throw new Error(b?.error?.message || 'Failed to save reservation priorities.');
        }
      }

      if (guestId) {
        const alertPayload = {
          level: alertLevel,
          reason: alertLevel === 'NONE' ? '' : alertReason.trim(),
        };
        if (provider.guests.updateAlert) {
          const alertRes = await provider.guests.updateAlert(guestId, alertPayload);
          if (alertRes?.error) throw new Error(alertRes.error?.message || alertRes.error);
        } else {
          const alertRes = await fetch(`/api/v1/guests/${guestId}/alert`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(alertPayload),
          });
          if (!alertRes.ok) {
            const b = await alertRes.json().catch(() => ({}));
            throw new Error(b?.error?.message || 'Failed to save guest alert.');
          }
        }
      }

      toast.success('Priorities & guest alert updated (offline-ready)');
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
          <div className="space-y-2.5 border-t border-white/10 pt-4">
            <div className="flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 text-rose-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Guest Alert / Do-Not-Rent List
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  A <strong>Do Not Rent</strong> flag blocks check-in unless a manager overrides it with a reason.
                </p>
              </div>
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
                          'rounded-lg border px-2.5 py-2 text-[11px] font-semibold transition',
                          active ? opt.tone : 'border-white/10 bg-[#09090B] text-slate-400 hover:text-white',
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {alertLevel !== 'NONE' && (
                  <textarea
                    rows={2}
                    value={alertReason}
                    onChange={(e) => setAlertReason(e.target.value)}
                    placeholder={
                      alertLevel === 'DO_NOT_RENT'
                        ? 'Required reason for Do-Not-Rent (e.g., unpaid damages / security incident)'
                        : 'Alert details shown to receptionists at check-in…'
                    }
                    className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                  />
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Changes
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
