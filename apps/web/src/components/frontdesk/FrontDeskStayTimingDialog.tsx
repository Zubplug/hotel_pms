'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, Lock, ShieldAlert, Sunrise, Sunset } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { AmountInput } from '@/components/ui/amount-input';
import { FrontDeskTimePicker } from '@/components/frontdesk/frontdesk-date-time';
import {
  DEFAULT_STAY_TIMING_POLICY,
  calculateStayTimingFee,
  getCurrentHHMM,
  type StayTimingPolicyConfig,
} from '@/lib/stay-timing-policy';
import { cn } from '@/lib/utils';

export type StayTimingMode = 'EARLY_CHECK_IN' | 'LATE_CHECK_OUT';
type ActionChoice = 'CHARGE' | 'DISCOUNT' | 'WAIVER';

interface BaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservation: any;
  onSuccess?: () => void;
}

interface FrontDeskStayTimingDialogProps extends BaseDialogProps {
  mode: StayTimingMode;
}

export function FrontDeskEarlyCheckInDialog(props: BaseDialogProps) {
  return <FrontDeskStayTimingDialog {...props} mode="EARLY_CHECK_IN" />;
}

export function FrontDeskLateCheckOutDialog(props: BaseDialogProps) {
  return <FrontDeskStayTimingDialog {...props} mode="LATE_CHECK_OUT" />;
}

export function FrontDeskStayTimingDialog({
  open,
  onOpenChange,
  reservation,
  mode,
  onSuccess,
}: FrontDeskStayTimingDialogProps) {
  const isEarly = mode === 'EARLY_CHECK_IN';
  const { provider } = useLodgeCoreProvider();

  const [policy, setPolicy] = useState<StayTimingPolicyConfig>(DEFAULT_STAY_TIMING_POLICY);
  const [standardTime, setStandardTime] = useState(isEarly ? '14:00' : '12:00');
  const [currency, setCurrency] = useState('NGN');
  const [plannedTime, setPlannedTime] = useState(isEarly ? '11:00' : '14:00');
  const [choice, setChoice] = useState<ActionChoice>('CHARGE');
  const [amountInput, setAmountInput] = useState('');
  const [postToFolio, setPostToFolio] = useState(true);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const guestName = useMemo(() => {
    const g = reservation?.primaryGuest || reservation?.guest;
    return g ? `${g.firstName || ''} ${g.lastName || ''}`.trim() : 'Guest';
  }, [reservation]);

  const roomNumber = useMemo(() => {
    return (
      reservation?.reservationRooms?.[0]?.room?.number ||
      reservation?.roomNumber ||
      'Unassigned'
    );
  }, [reservation]);

  const nightlyRate = useMemo(() => {
    const raw =
      reservation?.ratePlanSnapshot?.nightlyRate ??
      reservation?.reservationRooms?.[0]?.nightlyRate ??
      reservation?.reservationRooms?.[0]?.room?.roomType?.baseRate ??
      null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [reservation]);

  const existingApplied = isEarly ? Boolean(reservation?.earlyCheckIn) : Boolean(reservation?.lateCheckOut);
  const existingCharge = isEarly ? reservation?.earlyCheckInCharge : reservation?.lateCheckOutCharge;

  useEffect(() => {
    if (!open || !reservation) return;
    setChoice('CHARGE');
    setPostToFolio(true);
    setReason('');
    setAmountInput(existingCharge != null && Number(existingCharge) > 0 ? String(existingCharge) : '');

    const defaultNow = getCurrentHHMM('Africa/Lagos');
    setPlannedTime(defaultNow);

    const propId = reservation.propertyId || reservation.property?.id;
    if (propId && provider.reservations.getStayTimingPolicy) {
      provider.reservations
        .getStayTimingPolicy(propId)
        .then((res: any) => {
          const d = res?.data ?? res;
          if (d?.policy) setPolicy(d.policy);
          if (isEarly && d?.checkInTime) setStandardTime(d.checkInTime);
          if (!isEarly && d?.checkOutTime) setStandardTime(d.checkOutTime);
          if (d?.baseCurrency) setCurrency(d.baseCurrency);
          if (d?.timezone) setPlannedTime(getCurrentHHMM(d.timezone));
        })
        .catch(() => {});
    }
  }, [open, reservation, isEarly, existingCharge, provider]);

  const calc = useMemo(
    () =>
      calculateStayTimingFee({
        kind: mode,
        timeHHMM: plannedTime,
        standardTimeHHMM: standardTime,
        nightlyRate,
        policy,
      }),
    [mode, plannedTime, standardTime, nightlyRate, policy],
  );

  // Auto-populate suggested fee when opening/recalculating in CHARGE mode if input is blank
  useEffect(() => {
    if (!open || choice !== 'CHARGE') return;
    if (!amountInput && calc.applies && calc.suggestedAmount > 0) {
      setAmountInput(String(calc.suggestedAmount));
    }
  }, [open, choice, calc.applies, calc.suggestedAmount, amountInput]);

  const accent = isEarly
    ? {
        badge: 'border-[#E5C17B]/35 bg-[#E5C17B]/10 text-[#E5C17B]',
        ring: 'border-[#E5C17B]/45 bg-[#E5C17B]/10 text-[#F8F6F0]',
        cta: 'bg-[#E5C17B] text-[#09090B] hover:bg-[#f0cf8c]',
        iconBg: 'bg-[#E5C17B]/15 text-[#E5C17B] border-[#E5C17B]/30',
        Icon: Sunrise,
        title: 'Early Check-In',
        timeLabel: 'Planned / actual arrival time',
        stdLabel: 'Standard check-in',
      }
    : {
        badge: 'border-sky-400/35 bg-sky-500/10 text-sky-300',
        ring: 'border-sky-400/45 bg-sky-500/10 text-white',
        cta: 'bg-sky-500 text-slate-950 hover:bg-sky-400',
        iconBg: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
        Icon: Sunset,
        title: 'Late Check-Out',
        timeLabel: 'Planned / actual departure time',
        stdLabel: 'Standard check-out',
      };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservation?.id || !provider.reservations.updateStayTiming) return;

    const isFullPriceMode = choice === 'CHARGE';
    const enteredAmount = isFullPriceMode
      ? calc.applies && calc.suggestedAmount > 0
        ? calc.suggestedAmount
        : 0
      : amountInput.trim()
        ? Number(amountInput)
        : 0;

    if (choice === 'DISCOUNT') {
      if (!Number.isFinite(enteredAmount) || enteredAmount <= 0 || (calc.applies && enteredAmount >= calc.suggestedAmount)) {
        toast.error(
          calc.applies
            ? `Discounted final fee must be between 1 and ${(calc.suggestedAmount - 1).toLocaleString()}.`
            : 'Enter a valid discounted fee greater than 0.',
        );
        return;
      }
      if (!reason.trim()) {
        toast.error('A reason is required to request a fee discount.');
        return;
      }
    }

    if (choice === 'WAIVER' && !reason.trim()) {
      toast.error('A reason is required to request a fee waiver.');
      return;
    }

    const isConcession = choice === 'DISCOUNT' || choice === 'WAIVER';
    const concession = isConcession
      ? {
          kind: mode,
          concessionType: choice as 'WAIVER' | 'DISCOUNT',
          calculatedFee: calc.applies ? calc.suggestedAmount : enteredAmount,
          finalFee: choice === 'WAIVER' ? 0 : enteredAmount,
          reason: reason.trim(),
          timeHHMM: plannedTime,
        }
      : undefined;

    setSaving(true);
    try {
      const payload = isEarly
        ? {
            earlyCheckIn: true,
            earlyCheckInCharge: isConcession ? null : enteredAmount > 0 ? enteredAmount : null,
            postChargeToFolio: isConcession ? false : postToFolio && enteredAmount > 0,
            notes: reason.trim() || undefined,
            concession,
          }
        : {
            lateCheckOut: true,
            lateCheckOutCharge: isConcession ? null : enteredAmount > 0 ? enteredAmount : null,
            postChargeToFolio: isConcession ? false : postToFolio && enteredAmount > 0,
            notes: reason.trim() || undefined,
            concession,
          };

      const res = await provider.reservations.updateStayTiming(reservation.id, payload);
      if (res?.error) throw new Error(res.error);

      toast.success(
        isConcession
          ? `${accent.title} ${choice.toLowerCase()} sent to Management Approval Center & Night Audit blocker`
          : enteredAmount > 0
          ? `${accent.title} applied (${currency} ${enteredAmount.toLocaleString()}, Net + VAT + SC)`
          : `${accent.title} recorded`,
      );
      onOpenChange(false);
      onSuccess?.();
    } catch (err: any) {
      toast.error(err?.message || `Failed to save ${accent.title.toLowerCase()}`);
    } finally {
      setSaving(false);
    }
  };

  const Icon = accent.Icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[#111216] border border-white/[0.12] text-white max-w-md p-0 overflow-hidden shadow-2xl">
        <div className="border-b border-white/[0.08] bg-white/[0.02] px-6 py-5">
          <DialogHeader className="text-left">
            <div className="flex items-start gap-3">
              <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border', accent.iconBg)}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="flex flex-wrap items-center gap-2 text-base font-bold text-white">
                  {accent.title}
                  {existingApplied && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="h-2.5 w-2.5" /> Already flagged
                    </span>
                  )}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs text-slate-400">
                  {guestName} · Room {roomNumber} · {accent.stdLabel} {standardTime}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          {/* Planned time + live calculation */}
          <div className="rounded-xl border border-white/[0.08] bg-[#09090B] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {accent.timeLabel}
              </label>
              <FrontDeskTimePicker
                value={plannedTime}
                onChange={setPlannedTime}
              />
            </div>

            <div className={cn('rounded-lg border px-3 py-2.5 text-xs flex items-center justify-between gap-2', calc.applies ? accent.badge : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200')}>
              <div className="min-w-0">
                <p className="font-semibold">
                  {calc.applies
                    ? `Policy fee: ${currency} ${calc.suggestedAmount.toLocaleString()}`
                    : 'No fee required'}
                </p>
                <p className="text-[11px] opacity-85 mt-0.5">{calc.explanation}</p>
              </div>
              {calc.applies && choice === 'CHARGE' && (
                <span className="shrink-0 inline-flex items-center gap-1 rounded-md border border-current/25 bg-black/20 px-2 py-1 text-[10px] font-bold">
                  <Lock className="h-2.5 w-2.5" /> Locked
                </span>
              )}
            </div>
          </div>

          {/* Action choice segmented control */}
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Decision</p>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.08] bg-[#09090B] p-1">
              {(
                [
                  { id: 'CHARGE', label: 'Full Price' },
                  { id: 'DISCOUNT', label: 'Discount' },
                  ...(policy.allowComplimentaryWaiver ? [{ id: 'WAIVER', label: 'Waive (Comp)' }] : []),
                ] as Array<{ id: ActionChoice; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setChoice(opt.id);
                    if (opt.id === 'CHARGE' && calc.applies) setAmountInput(String(calc.suggestedAmount));
                    if (opt.id === 'WAIVER') setAmountInput('0');
                    if (opt.id === 'DISCOUNT') setAmountInput('');
                  }}
                  className={cn(
                    'rounded-lg px-2 py-2 text-[11px] font-semibold transition border',
                    choice === opt.id
                      ? accent.ring
                      : 'border-transparent text-slate-400 hover:text-white',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Full Price locked readout OR editable Discount input */}
          {choice === 'CHARGE' ? (
            calc.applies && calc.suggestedAmount > 0 ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-4 py-3">
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    <Lock className="h-3 w-3" />
                    Full Price · Tax-Inclusive
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Select Discount or Waive above to request a change.
                  </p>
                </div>
                <p className="shrink-0 font-mono text-lg font-bold text-emerald-200 tabular-nums">
                  {currency === 'NGN' ? '₦' : `${currency} `}
                  {calc.suggestedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#09090B] px-4 py-3">
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                    <Lock className="h-3 w-3 text-slate-400" />
                    Full Price · No Fee
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Within standard window — no fee applies.
                  </p>
                </div>
                <p className="shrink-0 font-mono text-lg font-bold text-slate-200 tabular-nums">
                  {currency === 'NGN' ? '₦' : `${currency} `}0.00
                </p>
              </div>
            )
          ) : choice === 'DISCOUNT' ? (
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300">
                Discounted final fee ({currency}, tax-inclusive)
              </label>
              <AmountInput
                value={amountInput}
                onValueChange={setAmountInput}
                decimals={2}
                currency={currency === 'NGN' ? '₦' : currency}
                placeholder={`Less than ${calc.suggestedAmount.toLocaleString()}`}
                className="h-10 rounded-xl border-white/10 bg-[#09090B] pr-3 text-sm font-mono text-white placeholder:text-slate-500"
              />
            </div>
          ) : null}

          {/* Post to folio checkbox or Approval warning */}
          {choice === 'CHARGE' ? (
            calc.applies && calc.suggestedAmount > 0 ? (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={postToFolio}
                    onChange={(e) => setPostToFolio(e.target.checked)}
                    className="rounded border-white/20"
                  />
                  Post fee to open guest folio immediately
                </label>
                <p className="text-[11px] text-slate-500">
                  Automatically split into <strong className="text-slate-300">Net Room Fee + VAT + Service Charge</strong> using property tax rules.
                </p>
              </div>
            ) : null
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
              <p>
                Creates a pending request in the <strong>Management Approval Center</strong> and appears as a <strong>Night Audit blocker</strong> until reviewed. No charge is posted until approved.
              </p>
            </div>
          )}

          {/* Reason / Note */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-300">
              {choice === 'CHARGE' ? 'Optional note' : 'Reason (required for Management & Auditor)'}
            </label>
            <textarea
              rows={2}
              required={choice !== 'CHARGE'}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                choice === 'CHARGE'
                  ? `e.g., Guest ${isEarly ? 'arriving early from Lagos flight' : 'staying until 2 PM'}`
                  : 'e.g., VIP Gold loyalty courtesy, flight delayed'
              }
              className="w-full resize-none rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.05]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className={cn('rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50', accent.cta)}
            >
              {saving
                ? 'Saving…'
                : choice === 'CHARGE'
                ? `Apply ${accent.title}`
                : choice === 'DISCOUNT'
                ? 'Request Discount Approval'
                : 'Request Waiver Approval'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
