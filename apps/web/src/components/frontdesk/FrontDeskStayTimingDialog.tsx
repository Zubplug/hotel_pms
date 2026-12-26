'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DEFAULT_STAY_TIMING_POLICY,
  calculateStayTimingFee,
  getCurrentHHMM,
  type StayTimingPolicyConfig,
} from '@/lib/stay-timing-policy';

interface FrontDeskStayTimingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservation: any;
  onSuccess?: () => void;
}

export function FrontDeskStayTimingDialog({
  open,
  onOpenChange,
  reservation,
  onSuccess,
}: FrontDeskStayTimingDialogProps) {
  const { provider } = useLodgeCoreProvider();
  const [earlyCheckIn, setEarlyCheckIn] = useState(false);
  const [lateCheckOut, setLateCheckOut] = useState(false);
  const [earlyTime, setEarlyTime] = useState('11:00');
  const [lateTime, setLateTime] = useState('14:00');
  const [earlyCharge, setEarlyCharge] = useState('');
  const [lateCharge, setLateCharge] = useState('');
  const [postToFolio, setPostToFolio] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [policy, setPolicy] = useState<StayTimingPolicyConfig>(DEFAULT_STAY_TIMING_POLICY);
  const [stdCheckIn, setStdCheckIn] = useState('14:00');
  const [stdCheckOut, setStdCheckOut] = useState('12:00');
  const [currency, setCurrency] = useState('NGN');

  const nightlyRate = useMemo(() => {
    const raw =
      reservation?.ratePlanSnapshot?.nightlyRate ??
      reservation?.reservationRooms?.[0]?.nightlyRate ??
      reservation?.reservationRooms?.[0]?.room?.roomType?.baseRate ??
      null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [reservation]);

  useEffect(() => {
    if (!open || !reservation) return;
    setEarlyCheckIn(Boolean(reservation.earlyCheckIn));
    setLateCheckOut(Boolean(reservation.lateCheckOut));
    setEarlyCharge(reservation.earlyCheckInCharge != null ? String(reservation.earlyCheckInCharge) : '');
    setLateCharge(reservation.lateCheckOutCharge != null ? String(reservation.lateCheckOutCharge) : '');
    setPostToFolio(true);
    setNotes('');

    const now = getCurrentHHMM('Africa/Lagos');
    setEarlyTime(now);
    setLateTime(now);

    const propId = reservation.propertyId || reservation.property?.id;
    if (propId && provider.reservations.getStayTimingPolicy) {
      provider.reservations
        .getStayTimingPolicy(propId)
        .then((res: any) => {
          const d = res?.data ?? res;
          if (d?.policy) setPolicy(d.policy);
          if (d?.checkInTime) setStdCheckIn(d.checkInTime);
          if (d?.checkOutTime) setStdCheckOut(d.checkOutTime);
          if (d?.baseCurrency) setCurrency(d.baseCurrency);
          if (d?.timezone) {
            const localNow = getCurrentHHMM(d.timezone);
            setEarlyTime(localNow);
            setLateTime(localNow);
          }
        })
        .catch(() => {});
    }
  }, [open, reservation, provider]);

  const earlyCalc = useMemo(
    () =>
      calculateStayTimingFee({
        kind: 'EARLY_CHECK_IN',
        timeHHMM: earlyTime,
        standardTimeHHMM: stdCheckIn,
        nightlyRate,
        policy,
      }),
    [earlyTime, stdCheckIn, nightlyRate, policy],
  );

  const lateCalc = useMemo(
    () =>
      calculateStayTimingFee({
        kind: 'LATE_CHECK_OUT',
        timeHHMM: lateTime,
        standardTimeHHMM: stdCheckOut,
        nightlyRate,
        policy,
      }),
    [lateTime, stdCheckOut, nightlyRate, policy],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservation?.id || !provider.reservations.updateStayTiming) return;

    const earlyFinal = earlyCharge.trim() ? Number(earlyCharge) : 0;
    const lateFinal = lateCharge.trim() ? Number(lateCharge) : 0;

    let concession:
      | {
          kind: 'EARLY_CHECK_IN' | 'LATE_CHECK_OUT';
          concessionType: 'WAIVER' | 'DISCOUNT';
          calculatedFee: number;
          finalFee: number;
          reason: string;
          timeHHMM?: string;
        }
      | undefined;

    if (earlyCheckIn && earlyCalc.applies && earlyFinal < earlyCalc.suggestedAmount) {
      if (!notes.trim()) {
        toast.error('Enter a reason below to request a waiver or discount on the early check-in fee.');
        return;
      }
      concession = {
        kind: 'EARLY_CHECK_IN',
        concessionType: earlyFinal <= 0 ? 'WAIVER' : 'DISCOUNT',
        calculatedFee: earlyCalc.suggestedAmount,
        finalFee: Math.max(0, earlyFinal),
        reason: notes.trim(),
        timeHHMM: earlyTime,
      };
    } else if (lateCheckOut && lateCalc.applies && lateFinal < lateCalc.suggestedAmount) {
      if (!notes.trim()) {
        toast.error('Enter a reason below to request a waiver or discount on the late check-out fee.');
        return;
      }
      concession = {
        kind: 'LATE_CHECK_OUT',
        concessionType: lateFinal <= 0 ? 'WAIVER' : 'DISCOUNT',
        calculatedFee: lateCalc.suggestedAmount,
        finalFee: Math.max(0, lateFinal),
        reason: notes.trim(),
        timeHHMM: lateTime,
      };
    }

    setSaving(true);
    try {
      const res = await provider.reservations.updateStayTiming(reservation.id, {
        earlyCheckIn,
        lateCheckOut,
        earlyCheckInCharge: concession ? null : earlyCharge.trim() ? Number(earlyCharge) : null,
        lateCheckOutCharge: concession ? null : lateCharge.trim() ? Number(lateCharge) : null,
        postChargeToFolio: concession ? false : postToFolio,
        notes: notes.trim() || undefined,
        concession,
      });
      if (res?.error) throw new Error(res.error);
      toast.success(
        concession
          ? `${concession.concessionType === 'WAIVER' ? 'Waiver' : 'Discount'} sent to Management Approval Center & Night Audit blocker`
          : 'Early check-in / late check-out updated',
      );
      onOpenChange(false);
      onSuccess?.();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to update stay timing');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#111115] border border-white/10 text-white max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Clock className="h-4 w-4 text-[#E5C17B]" />
            Early Check-In / Late Check-Out
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4 mt-2">
          <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3 space-y-2.5">
            <label className="flex items-center justify-between gap-2 text-xs font-semibold text-white cursor-pointer">
              <span>Early Check-In <span className="text-slate-500 font-normal">(std {stdCheckIn})</span></span>
              <input
                type="checkbox"
                checked={earlyCheckIn}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setEarlyCheckIn(checked);
                  if (checked && !earlyCharge && earlyCalc.applies) {
                    setEarlyCharge(String(earlyCalc.suggestedAmount));
                  }
                }}
                className="rounded border-white/20"
              />
            </label>
            {earlyCheckIn && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={earlyTime}
                    onChange={(e) => setEarlyTime(e.target.value)}
                    className="rounded-lg border border-white/10 bg-[#111115] px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setEarlyCharge(earlyCalc.applies ? String(earlyCalc.suggestedAmount) : '')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5C17B]/30 bg-[#E5C17B]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#E5C17B] hover:bg-[#E5C17B]/20"
                  >
                    <Sparkles className="h-3 w-3" /> Use suggested ({currency} {earlyCalc.suggestedAmount.toLocaleString()})
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">{earlyCalc.explanation}</p>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={earlyCharge}
                  onChange={(e) => setEarlyCharge(e.target.value)}
                  placeholder="Fee amount (leave blank for complimentary)"
                  className="w-full rounded-lg border border-white/10 bg-[#111115] px-3 py-2 text-xs text-white"
                />
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-3 space-y-2.5">
            <label className="flex items-center justify-between gap-2 text-xs font-semibold text-white cursor-pointer">
              <span>Late Check-Out <span className="text-slate-500 font-normal">(std {stdCheckOut})</span></span>
              <input
                type="checkbox"
                checked={lateCheckOut}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setLateCheckOut(checked);
                  if (checked && !lateCharge && lateCalc.applies) {
                    setLateCharge(String(lateCalc.suggestedAmount));
                  }
                }}
                className="rounded border-white/20"
              />
            </label>
            {lateCheckOut && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={lateTime}
                    onChange={(e) => setLateTime(e.target.value)}
                    className="rounded-lg border border-white/10 bg-[#111115] px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setLateCharge(lateCalc.applies ? String(lateCalc.suggestedAmount) : '')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5C17B]/30 bg-[#E5C17B]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#E5C17B] hover:bg-[#E5C17B]/20"
                  >
                    <Sparkles className="h-3 w-3" /> Use suggested ({currency} {lateCalc.suggestedAmount.toLocaleString()})
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">{lateCalc.explanation}</p>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={lateCharge}
                  onChange={(e) => setLateCharge(e.target.value)}
                  placeholder="Fee amount (leave blank for complimentary)"
                  className="w-full rounded-lg border border-white/10 bg-[#111115] px-3 py-2 text-xs text-white"
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={postToFolio}
              onChange={(e) => setPostToFolio(e.target.checked)}
              className="rounded border-white/20"
            />
            Post non-zero fee(s) to the open guest folio immediately
          </label>
          <p className="text-[11px] text-slate-400 -mt-2">
            Fees are tax-inclusive and automatically split into <strong className="text-slate-200">Net Room Fee + VAT + Service Charge</strong> using the property&apos;s tax rules. Leave blank for complimentary.
          </p>

          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Reason / note (required if waiving or overriding policy)"
            className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
          />

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#f0cf8c] disabled:opacity-50">
              {saving ? 'Saving…' : 'Save & Apply'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
