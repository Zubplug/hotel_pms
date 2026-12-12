'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
  FRONTDESK_TEXTAREA_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';

const methods = [
  ['CASH', 'Cash'],
  ['POS', 'POS terminal'],
  ['BANK_TRANSFER', 'Bank transfer'],
  ['CARD', 'Card'],
] as const;

export function PaymentCorrectionDialog({ open, onOpenChange, payment, onSubmitted }: { open: boolean; onOpenChange: (open: boolean) => void; payment: any; onSubmitted?: () => void }) {
  const [method, setMethod] = useState('');
  const [amount, setAmount] = useState(() => String(payment?.amount ?? ''));
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const { data: correctionStatus, isLoading: loadingExisting } = useQuery({
    queryKey: ['payment-correction', payment?.id],
    queryFn: async () => {
      const response = await fetch(`/api/v1/frontdesk/payments/${payment.id}/correction`);
      if (!response.ok) throw new Error('Unable to load correction status');
      const result = await response.json();
      return result?.data || result;
    },
    enabled: open && !!payment?.id && !isDesktopMode,
  });
  const existing = correctionStatus?.correction || null;
  const canApprove = Boolean(correctionStatus?.canApprove);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const correctedAmount = Number(amount);
    if (!Number.isFinite(correctedAmount) || correctedAmount <= 0 || reason.trim().length < 10) return;
    setSubmitting(true);
    try {
      const payload = { correctedMethod: method || payment.method, correctedAmount, reason: reason.trim(), supportingReference: reference.trim() || undefined, idempotencyKey: `PAYMENT_CORRECTION_REQUEST:${payment.id}` };
      const result = isDesktopMode
        ? await provider.folios.requestPaymentCorrection?.(payment.id, payload)
        : await (async () => {
            const response = await fetch(`/api/v1/frontdesk/payments/${payment.id}/correction`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
            return { ok: response.ok, ...(await response.json()) };
          })();
      if (!result || result.ok === false || result.success === false) throw new Error(result?.error?.message || result?.error || 'Unable to request correction');
      toast.success('Correction request submitted for manager approval.');
      onSubmitted?.();
      onOpenChange(false);
    } catch (error: any) {
      toast.error(error.message || 'Unable to request correction');
    } finally {
      setSubmitting(false);
    }
  };

  const decide = async (decision: 'APPROVE' | 'REJECT') => {
    if (!existing?.id) return;
    const rejectionReason = decision === 'REJECT' ? reason.trim() : '';
    if (decision === 'REJECT' && rejectionReason.length < 10) return;
    setSubmitting(true);
    try {
      const response = await fetch(`/api/v1/frontdesk/payments/${payment.id}/correction`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reason: rejectionReason }),
      });
      const result = await response.json();
      if (!response.ok || result.success === false) throw new Error(result.error?.message || result.error || 'Unable to update correction');
      toast.success(decision === 'APPROVE' ? 'Payment method corrected and posted.' : 'Correction request rejected.');
      onSubmitted?.();
      onOpenChange(false);
    } catch (error: any) {
      toast.error(error.message || 'Unable to update correction');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} max-w-lg`}>
        <FrontDeskModalHeader
          icon={<AlertTriangle className="h-5 w-5" />}
          eyebrow="Payment Audit Control"
          title="Correct advance deposit"
          subtitle="Only an unused deposit from the current business date can be corrected. Manager approval required."
          tone="amber"
          onClose={() => onOpenChange(false)}
        />
        <div className="p-6">
          {loadingExisting ? (
            <div className="py-8 text-center text-sm text-slate-400">Checking correction status...</div>
          ) : existing ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-4 text-sm space-y-1.5">
                <p className="font-semibold text-white">Correction request: {existing.status.replaceAll('_', ' ')}</p>
                <p className="text-slate-300">Requested method: {existing.originalMethod} -&gt; {existing.correctedMethod}</p>
                <p className="text-slate-300 tabular-nums">Requested amount: {existing.amount} {existing.currency} -&gt; {existing.correctedAmount} {existing.currency}</p>
                <p className="text-slate-400">Reason: {existing.reason}</p>
              </div>
              {canApprove && existing.status === 'REQUESTED' && (
                <>
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Rejection reason <span className="text-slate-500 font-normal normal-case">(required only to reject)</span>
                    </Label>
                    <Textarea
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      minLength={10}
                      placeholder="Explain why this correction should not be posted."
                      className={FRONTDESK_TEXTAREA_CLASS}
                    />
                  </div>
                  <div className="flex gap-3">
                    <Button type="button" className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold" disabled={submitting} onClick={() => decide('APPROVE')}>
                      {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Approve and post
                    </Button>
                    <Button type="button" variant="outline" className="flex-1 h-10 rounded-xl border-rose-400/30 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 font-semibold" disabled={submitting || reason.trim().length < 10} onClick={() => decide('REJECT')}>
                      Reject
                    </Button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <FrontDeskModalCallout tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
                {payment.amount} {payment.currency} recorded as <strong>{payment.method}</strong>.
              </FrontDeskModalCallout>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Correct amount</Label>
                <Input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required className={`${FRONTDESK_INPUT_CLASS} tabular-nums`} />
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#14161D] p-3 text-sm">
                <span className="font-mono font-semibold text-slate-200 shrink-0">{payment.method}</span>
                <ArrowRight className="h-4 w-4 text-slate-500 shrink-0" />
                <Select value={method || '__KEEP__'} onValueChange={(val) => setMethod(!val || val === '__KEEP__' ? '' : val)}>
                  <SelectTrigger className={`${FRONTDESK_SELECT_TRIGGER_CLASS} h-9 flex-1`}>
                    <SelectValue placeholder="Keep current method">{(value) => value === '__KEEP__' ? 'Keep current method' : methods.find(([methodValue]) => methodValue === value)?.[1] || 'Keep current method'}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                    <SelectItem value="__KEEP__" className="focus:bg-white/[0.08] focus:text-white">Keep current method</SelectItem>
                    {methods.filter(([value]) => value !== payment.method).map(([value, label]) => (
                      <SelectItem key={value} value={value} className="focus:bg-white/[0.08] focus:text-white">{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Reason</Label>
                <Textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} placeholder="Explain why the original payment method was incorrect." required className={FRONTDESK_TEXTAREA_CLASS} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Supporting reference <span className="text-slate-500 font-normal normal-case">(optional)</span>
                </Label>
                <Input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="POS approval code or bank transfer reference" className={FRONTDESK_INPUT_CLASS} />
              </div>
              <Button
                type="submit"
                className="w-full h-11 rounded-xl bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] font-bold"
                disabled={submitting || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || (!method && Math.abs(Number(amount) - Number(payment.amount)) < 0.005) || reason.trim().length < 10}
              >
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Submit deposit correction
              </Button>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
