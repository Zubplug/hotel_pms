'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_INPUT_CLASS,
  CASH_FIELD_TEXTAREA_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { cn } from '@/lib/utils';
import { AlertTriangle, ArrowLeftRight, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';

export function CreateHandoverButton({
  propertyId,
  posSessionIds,
  frontdeskSessionIds,
}: {
  propertyId: string;
  posSessionIds: string[];
  frontdeskSessionIds: string[];
}) {
  const [open, setOpen] = useState(false);
  const [safeReference, setSafeReference] = useState('');
  const [notes, setNotes] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [error, setError] = useState('');
  const router = useRouter();

  const totalSessions = posSessionIds.length + frontdeskSessionIds.length;

  const openModal = () => {
    setError('');
    setState('idle');
    setOpen(true);
  };

  const create = async () => {
    setState('loading');
    setError('');
    try {
      const res = await fetch('/api/v1/financial-control/handovers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          propertyId,
          posSessionIds,
          frontdeskSessionIds,
          safeReference: safeReference.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Unable to create handover');
      setState('success');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create handover');
      setState('error');
    }
  };

  return (
    <>
      <Button
        size="sm"
        onClick={openModal}
        className="h-9 gap-2 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800"
      >
        <ArrowLeftRight className="h-3.5 w-3.5" />
        Create Handover
        {totalSessions > 0 && (
          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white/20 px-1.5 text-[10px] font-bold text-white tabular-nums">
            {totalSessions}
          </span>
        )}
      </Button>

      <Dialog open={open} onOpenChange={(v) => (state !== 'loading' ? setOpen(v) : undefined)}>
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-lg')}>
          {(state === 'idle' || state === 'loading') && (
            <>
              <CashModalHeader
                icon={<ArrowLeftRight className="h-5 w-5" />}
                eyebrow="Custody Transfer"
                title="Create Payment Handover"
                subtitle="Move approved shift collections into General Cashier custody."
                tone="indigo"
                onClose={() => state !== 'loading' && setOpen(false)}
              />
              <div className="space-y-4 px-6 py-5">
                <CashModalCallout
                  tone="info"
                  icon={<ShieldCheck className="h-4 w-4 text-indigo-600" />}
                  title={`${totalSessions} approved shift${totalSessions === 1 ? '' : 's'} queued for custody transfer`}
                >
                  <p className="text-slate-600">
                    POS shifts: <strong className="text-slate-900 tabular-nums">{posSessionIds.length}</strong> · Front Desk shifts:{' '}
                    <strong className="text-slate-900 tabular-nums">{frontdeskSessionIds.length}</strong>. Physical receipt confirmation will be required.
                  </p>
                </CashModalCallout>

                <CashModalField label="Safe Bag / Seal Reference" hint="Optional">
                  <Input
                    value={safeReference}
                    onChange={(e) => setSafeReference(e.target.value)}
                    placeholder="e.g. BAG-2026-041 or tamper seal ID"
                    disabled={state === 'loading'}
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>

                <CashModalField label="Custody Notes" hint="Optional">
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add handover observations, denomination split, or seal details"
                    disabled={state === 'loading'}
                    rows={3}
                    className={CASH_FIELD_TEXTAREA_CLASS}
                  />
                </CashModalField>
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={state === 'loading'}
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={create}
                  disabled={state === 'loading'}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {state === 'loading' && <Loader2 className="h-4 w-4 animate-spin" />}
                  {state === 'loading' ? 'Creating Handover…' : 'Confirm Handover'}
                </button>
              </div>
            </>
          )}

          {state === 'success' && (
            <>
              <CashModalHeader
                icon={<CheckCircle2 className="h-5 w-5" />}
                eyebrow="Custody Transfer"
                title="Handover Created"
                subtitle="The selected shifts are now pending General Cashier physical receipt."
                tone="emerald"
                onClose={() => {
                  setOpen(false);
                  router.refresh();
                }}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}>
                  Custody transfer record generated and logged to the General Cashier queue.
                </CashModalCallout>
              </div>
              <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-6 py-4">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    router.refresh();
                  }}
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-emerald-600 px-5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                >
                  Done
                </button>
              </div>
            </>
          )}

          {state === 'error' && (
            <>
              <CashModalHeader
                icon={<AlertTriangle className="h-5 w-5" />}
                eyebrow="Transfer Error"
                title="Unable to Create Handover"
                subtitle="Review the validation response below and retry."
                tone="rose"
                onClose={() => setOpen(false)}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="danger" icon={<AlertTriangle className="h-4 w-4 text-rose-600" />}>
                  {error || 'An unexpected error occurred while creating this handover.'}
                </CashModalCallout>
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => setState('idle')}
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Try Again
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
