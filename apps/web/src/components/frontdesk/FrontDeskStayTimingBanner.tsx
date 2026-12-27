'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { AmountInput } from '@/components/ui/amount-input';
import {
  DEFAULT_STAY_TIMING_POLICY,
  calculateStayTimingFee,
  getCurrentHHMM,
  type StayTimingPolicyConfig,
} from '@/lib/stay-timing-policy';

interface FrontDeskStayTimingBannerProps {
  kind: 'EARLY_CHECK_IN' | 'LATE_CHECK_OUT';
  propertyId?: string | null;
  reservationId?: string | null;
  nightlyRate?: number | null;
  alreadyApplied?: boolean;
  onDecisionPendingChange?: (pending: boolean) => void;
}

export function FrontDeskStayTimingBanner({
  kind,
  propertyId,
  reservationId,
  nightlyRate,
  alreadyApplied,
  onDecisionPendingChange,
}: FrontDeskStayTimingBannerProps) {
  const { provider } = useLodgeCoreProvider();
  const [policy, setPolicy] = useState<StayTimingPolicyConfig>(DEFAULT_STAY_TIMING_POLICY);
  const [standardTime, setStandardTime] = useState(kind === 'EARLY_CHECK_IN' ? '14:00' : '12:00');
  const [timezone, setTimezone] = useState('Africa/Lagos');
  const [currency, setCurrency] = useState('NGN');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resolved, setResolved] = useState<'APPLIED' | 'WAIVER_SENT' | 'DISCOUNT_SENT' | null>(null);
  const [mode, setMode] = useState<'NONE' | 'WAIVER' | 'DISCOUNT'>('NONE');
  const [discountFinalFee, setDiscountFinalFee] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!propertyId || !provider.reservations.getStayTimingPolicy) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    provider.reservations
      .getStayTimingPolicy(propertyId)
      .then((res: any) => {
        if (cancelled) return;
        const d = res?.data ?? res;
        if (d?.policy) setPolicy(d.policy);
        if (kind === 'EARLY_CHECK_IN' && d?.checkInTime) setStandardTime(d.checkInTime);
        if (kind === 'LATE_CHECK_OUT' && d?.checkOutTime) setStandardTime(d.checkOutTime);
        if (d?.timezone) setTimezone(d.timezone);
        if (d?.baseCurrency) setCurrency(d.baseCurrency);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId, kind, provider]);

  const currentHHMM = useMemo(() => getCurrentHHMM(timezone), [timezone]);

  const calc = useMemo(() => {
    if (!loaded) return null;
    return calculateStayTimingFee({
      kind,
      timeHHMM: currentHHMM,
      standardTimeHHMM: standardTime,
      nightlyRate,
      policy,
    });
  }, [loaded, kind, currentHHMM, standardTime, nightlyRate, policy]);

  const isDecisionPending = Boolean(
    loaded && !alreadyApplied && reservationId && !resolved && calc?.applies && calc.suggestedAmount > 0,
  );

  useEffect(() => {
    onDecisionPendingChange?.(isDecisionPending);
    return () => {
      onDecisionPendingChange?.(false);
    };
  }, [isDecisionPending, onDecisionPendingChange]);

  if (!loaded || alreadyApplied || !reservationId) return null;
  if (resolved) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        {resolved === 'APPLIED'
          ? `${kind === 'EARLY_CHECK_IN' ? 'Early check-in' : 'Late check-out'} fee posted (${currency} ${calc?.suggestedAmount.toLocaleString() ?? ''}, Net + VAT + SC).`
          : `${resolved === 'DISCOUNT_SENT' ? 'Discount' : 'Waiver'} request sent to Management Approval Center & Night Audit queue.`}
      </div>
    );
  }
  if (!calc?.applies || calc.suggestedAmount <= 0) return null;

  const applyFullFee = async () => {
    if (!provider.reservations.updateStayTiming) return;
    setBusy(true);
    try {
      const payload =
        kind === 'EARLY_CHECK_IN'
          ? {
              earlyCheckIn: true,
              earlyCheckInCharge: calc.suggestedAmount,
              postChargeToFolio: true,
              notes: `Auto-calculated early check-in fee: ${calc.explanation}`,
            }
          : {
              lateCheckOut: true,
              lateCheckOutCharge: calc.suggestedAmount,
              postChargeToFolio: true,
              notes: `Auto-calculated late check-out fee: ${calc.explanation}`,
            };
      const res = await provider.reservations.updateStayTiming(reservationId, payload);
      if (res?.error) throw new Error(res.error);
      setResolved('APPLIED');
      toast.success('Full fee posted to guest folio (Net + VAT + SC)');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to apply fee');
    } finally {
      setBusy(false);
    }
  };

  const submitConcession = async (concessionType: 'WAIVER' | 'DISCOUNT') => {
    if (!provider.reservations.updateStayTiming) return;
    if (!reason.trim()) {
      toast.error('Please enter a reason for Management & Night Audit.');
      return;
    }
    const finalFee = concessionType === 'WAIVER' ? 0 : Number(discountFinalFee);
    if (concessionType === 'DISCOUNT') {
      if (!Number.isFinite(finalFee) || finalFee <= 0 || finalFee >= calc.suggestedAmount) {
        toast.error(`Discounted fee must be between 1 and ${calc.suggestedAmount - 1}.`);
        return;
      }
    }
    setBusy(true);
    try {
      const res = await provider.reservations.updateStayTiming(reservationId, {
        ...(kind === 'EARLY_CHECK_IN' ? { earlyCheckIn: true } : { lateCheckOut: true }),
        postChargeToFolio: false,
        concession: {
          kind,
          concessionType,
          calculatedFee: calc.suggestedAmount,
          finalFee,
          reason: reason.trim(),
          timeHHMM: currentHHMM,
        },
      });
      if (res?.error) throw new Error(res.error);
      setResolved(concessionType === 'DISCOUNT' ? 'DISCOUNT_SENT' : 'WAIVER_SENT');
      setMode('NONE');
      toast.success('Approval request sent to Management & Night Audit');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to submit approval request');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2.5 text-left">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 min-w-0">
          <Clock className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-amber-200">
              {kind === 'EARLY_CHECK_IN' ? 'Early Arrival Detected' : 'Late Departure Detected'} · {currency} {calc.suggestedAmount.toLocaleString()}
            </p>
            <p className="text-[11px] text-amber-100/80 mt-0.5">{calc.explanation} (tax-inclusive)</p>
          </div>
        </div>
      </div>

      {mode === 'NONE' ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void applyFullFee()}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-amber-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {busy ? 'Posting…' : `Add ${currency} ${calc.suggestedAmount.toLocaleString()} to Folio`}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => { setMode('DISCOUNT'); setDiscountFinalFee(''); setReason(''); }}
            className="rounded-lg border border-sky-400/35 px-3 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/10 disabled:opacity-50"
          >
            Request Discount
          </button>
          {policy.allowComplimentaryWaiver && (
            <button
              type="button"
              disabled={busy}
              onClick={() => { setMode('WAIVER'); setReason(''); }}
              className="rounded-lg border border-amber-400/35 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/10 disabled:opacity-50"
            >
              Request Waiver (Comp)
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {mode === 'DISCOUNT' && (
            <AmountInput
              value={discountFinalFee}
              onValueChange={setDiscountFinalFee}
              decimals={2}
              currency={currency === 'NGN' ? '₦' : currency}
              placeholder={`Discounted final fee (< ${calc.suggestedAmount.toLocaleString()})`}
              className="h-8 rounded-lg border-white/15 bg-[#09090B] pr-2.5 text-[11px] font-mono text-white placeholder:text-slate-500"
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={`Reason for ${mode === 'DISCOUNT' ? 'discount' : 'waiver'} (required — sent to Management & Auditor)`}
              className="flex-1 min-w-[180px] rounded-lg border border-white/15 bg-[#09090B] px-2.5 py-1.5 text-[11px] text-white"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void submitConcession(mode)}
              className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-emerald-950 disabled:opacity-50"
            >
              {busy ? 'Sending…' : 'Send Approval Request'}
            </button>
            <button
              type="button"
              onClick={() => setMode('NONE')}
              className="text-[11px] text-slate-300 hover:text-white px-1.5"
            >
              Cancel
            </button>
          </div>
          <p className="text-[10px] text-amber-200/80">
            Creates an approval request in the Management Approval Center and appears as a blocker in the Night Audit Wizard until reviewed.
          </p>
        </div>
      )}
    </div>
  );
}
