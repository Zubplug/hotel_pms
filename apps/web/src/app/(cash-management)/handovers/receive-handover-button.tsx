'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_TEXTAREA_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { cn } from '@/lib/utils';
import { AlertTriangle, CheckCircle2, Loader2, PackageCheck, ShieldAlert } from 'lucide-react';

export function ReceiveHandoverButton({
  handoverId,
  currentStatus,
  handoverReference,
  amountLabel,
}: {
  handoverId: string;
  currentStatus: string;
  handoverReference?: string;
  amountLabel?: string;
}) {
  const [isReceiving, setIsReceiving] = useState(false);
  const [notes, setNotes] = useState('');
  const [dialog, setDialog] = useState<'confirm' | 'success' | 'error' | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const router = useRouter();

  if (currentStatus !== 'PENDING') return null;

  const confirmReceive = async () => {
    setIsReceiving(true);
    try {
      const res = await fetch(
        `/api/v1/financial-control/handovers/${handoverId}/receive`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notes: notes.trim() || 'Received from UI' }),
        }
      );
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to receive handover');
      }
      setDialog('success');
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Failed to receive handover'
      );
      setDialog('error');
    } finally {
      setIsReceiving(false);
    }
  };

  return (
    <>
      <Button
        onClick={() => {
          setNotes('');
          setErrorMessage('');
          setDialog('confirm');
        }}
        disabled={isReceiving}
        size="sm"
        className="h-8 gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-200 shadow-none transition hover:bg-emerald-500/25 hover:text-white"
      >
        {isReceiving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <PackageCheck className="h-3.5 w-3.5" />
        )}
        {isReceiving ? 'Receiving…' : 'Receive Custody'}
      </Button>

      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => !open && !isReceiving && setDialog(null)}
      >
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-lg')}>
          {dialog === 'confirm' && (
            <>
              <CashModalHeader
                icon={<PackageCheck className="h-5 w-5" />}
                eyebrow="Custody Verification"
                title="Confirm Physical Receipt"
                subtitle="Accept custody of cash and supporting receipts into the General Cashier safe."
                tone="emerald"
                onClose={() => !isReceiving && setDialog(null)}
              />
              <div className="space-y-4 px-6 py-5">
                {(handoverReference || amountLabel) && (
                  <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        Handover Reference
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-semibold text-white">
                        {handoverReference || handoverId}
                      </p>
                    </div>
                    {amountLabel && (
                      <div className="text-right">
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                          Declared Total
                        </p>
                        <p className="mt-0.5 text-base font-black text-emerald-300 tabular-nums">
                          {amountLabel}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <CashModalCallout
                  tone="warning"
                  icon={<ShieldAlert className="h-4 w-4 text-amber-300" />}
                  title="Verification Checklist"
                >
                  Count physical cash notes, inspect tamper seals, and verify listed receipts. Once confirmed, this transfer posts irreversibly to the custody audit ledger.
                </CashModalCallout>

                <CashModalField label="Receipt Notes" hint="Optional">
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Seal condition, count confirmation, or handover notes"
                    disabled={isReceiving}
                    rows={2}
                    className={CASH_FIELD_TEXTAREA_CLASS}
                  />
                </CashModalField>
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  disabled={isReceiving}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmReceive}
                  disabled={isReceiving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {isReceiving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isReceiving ? 'Confirming…' : 'Confirm Physical Receipt'}
                </button>
              </div>
            </>
          )}

          {dialog === 'success' && (
            <>
              <CashModalHeader
                icon={<CheckCircle2 className="h-5 w-5" />}
                eyebrow="Custody Verified"
                title="Payment Handover Received"
                subtitle="Cash is now secured in General Cashier custody and staged for banking."
                tone="emerald"
                onClose={() => {
                  setDialog(null);
                  router.refresh();
                }}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}>
                  General Cashier safe ledger updated and a pending bank deposit batch has been created automatically.
                </CashModalCallout>
              </div>
              <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => {
                    setDialog(null);
                    router.refresh();
                  }}
                  className="inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                >
                  Continue
                </button>
              </div>
            </>
          )}

          {dialog === 'error' && (
            <>
              <CashModalHeader
                icon={<AlertTriangle className="h-5 w-5" />}
                eyebrow="Receipt Error"
                title="Unable to Receive Handover"
                subtitle="The handover custody confirmation did not complete."
                tone="rose"
                onClose={() => setDialog(null)}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="danger" icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}>
                  {errorMessage}
                </CashModalCallout>
              </div>
              <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
                >
                  Close
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
