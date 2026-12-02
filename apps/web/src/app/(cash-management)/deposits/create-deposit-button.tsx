'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_INPUT_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { cn } from '@/lib/utils';
import { AlertTriangle, CheckCircle2, Landmark, Loader2, Plus } from 'lucide-react';

export function CreateDepositButton({
  propertyId,
  posSessionIds,
  frontdeskSessionIds,
}: {
  propertyId: string;
  posSessionIds: string[];
  frontdeskSessionIds: string[];
}) {
  const [open, setOpen] = useState(false);
  const [bankName, setBankName] = useState('');
  const [bankAccount, setBankAccount] = useState('');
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
      const res = await fetch('/api/v1/financial-control/deposits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          posSessionIds,
          frontdeskSessionIds,
          bankName: bankName.trim() || undefined,
          bankAccount: bankAccount.trim() || undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Unable to create deposit');
      setState('success');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create deposit');
      setState('error');
    }
  };

  return (
    <>
      <Button
        size="sm"
        onClick={openModal}
        className="h-10 gap-2 rounded-xl border border-indigo-400/30 bg-indigo-600 px-4 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.3)] transition hover:bg-indigo-500"
      >
        <Plus className="h-4 w-4" />
        Create Bank Deposit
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
                icon={<Landmark className="h-5 w-5" />}
                eyebrow="Banking Batch"
                title="Create Bank Deposit"
                subtitle="Bundle received handovers into a traceable bank submission record."
                tone="indigo"
                onClose={() => state !== 'loading' && setOpen(false)}
              />
              <div className="space-y-4 px-6 py-5">
                <CashModalCallout
                  tone="info"
                  icon={<Landmark className="h-4 w-4 text-indigo-300" />}
                  title={`${totalSessions} received handover${totalSessions === 1 ? '' : 's'} selected`}
                >
                  Creates a controlled bank batch awaiting slip reference and reconciliation sign-off.
                </CashModalCallout>

                <CashModalField label="Destination Bank Name" hint="Optional">
                  <Input
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. Zenith Bank, GTBank, Access Bank"
                    disabled={state === 'loading'}
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>

                <CashModalField label="Destination Account Number" hint="Optional">
                  <Input
                    value={bankAccount}
                    onChange={(e) => setBankAccount(e.target.value)}
                    placeholder="Enter destination NUBAN / account number"
                    disabled={state === 'loading'}
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={state === 'loading'}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={create}
                  disabled={state === 'loading'}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(79,70,229,0.3)] transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {state === 'loading' && <Loader2 className="h-4 w-4 animate-spin" />}
                  {state === 'loading' ? 'Creating Batch…' : 'Create Deposit Batch'}
                </button>
              </div>
            </>
          )}

          {state === 'success' && (
            <>
              <CashModalHeader
                icon={<CheckCircle2 className="h-5 w-5" />}
                eyebrow="Banking Batch"
                title="Deposit Batch Created"
                subtitle="Ready for bank lodgement and slip submission."
                tone="emerald"
                onClose={() => {
                  setOpen(false);
                  router.refresh();
                }}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}>
                  The selected handovers are now grouped into a pending bank deposit ready for submission.
                </CashModalCallout>
              </div>
              <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    router.refresh();
                  }}
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                >
                  Continue
                </button>
              </div>
            </>
          )}

          {state === 'error' && (
            <>
              <CashModalHeader
                icon={<AlertTriangle className="h-5 w-5" />}
                eyebrow="Deposit Error"
                title="Unable to Create Deposit"
                subtitle="Review the response message below and retry."
                tone="rose"
                onClose={() => setOpen(false)}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="danger" icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}>
                  {error}
                </CashModalCallout>
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => setState('idle')}
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-500"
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
