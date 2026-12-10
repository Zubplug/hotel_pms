'use client';

import { useEffect, useState } from 'react';
import { Landmark, Loader2, ReceiptText } from 'lucide-react';
import { toast } from 'sonner';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';
import { FrontDeskReviewDialog } from './FrontDeskActionDialog';

export function FrontDeskCityLedgerPaymentDialog({ entry, onComplete, requireActualAmount = false }: { entry: any; onComplete: () => Promise<any> | void; requireActualAmount?: boolean }) {
  const { provider, isOnline } = useLodgeCoreProvider();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [amount, setAmount] = useState(requireActualAmount ? '' : String(Number(entry.outstandingAmount || 0)));
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const isCorporate = entry.accountType === 'CORPORATE';
  const isAdvance = entry.entryKind === 'CORPORATE_ADVANCE' || entry.entryKind === 'CORPORATE_ACCOUNT';

  useEffect(() => {
    if (open) setAmount(requireActualAmount ? '' : String(Number(entry.outstandingAmount || 0)));
  }, [open, entry.outstandingAmount, requireActualAmount]);

  async function submit(event?: React.FormEvent, approved = false) {
    event?.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || (!isAdvance && numericAmount > Number(entry.outstandingAmount) + 0.01)) {
      toast.error(isAdvance ? 'Enter a positive advance amount.' : 'Enter an amount within the outstanding balance.');
      return;
    }
    if (!reference.trim()) {
      toast.error('Payment reference is required.');
      return;
    }
    if (!approved) {
      setReviewOpen(true);
      return;
    }
    setBusy(true);
    try {
      const result = isAdvance
        ? await provider.cityLedger.advance({ accountId: entry.accountId, amount: numericAmount, method, reference: reference.trim() })
        : await provider.cityLedger.settle({ entryId: entry.entryId, accountId: entry.accountId, invoiceId: isCorporate ? undefined : entry.invoiceId, accountType: entry.accountType, amount: numericAmount, method, reference: reference.trim() });
      const queuedOffline = (result as any)?.pendingSync || !isOnline;
      showActionSuccess({
        title: queuedOffline ? 'Payment queued for sync' : 'City ledger payment posted',
        description: `${entry.currency || 'NGN'} ${numericAmount.toLocaleString()} · ${queuedOffline ? 'The payment will sync when the connection returns.' : 'The ledger and invoice have been updated.'}`,
      });
      setOpen(false);
      await onComplete();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to post city ledger payment');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" className={isCorporate ? 'rounded-xl bg-sky-600 font-bold text-white hover:bg-sky-500' : 'rounded-xl bg-[#E5C17B] font-bold text-[#09090B] hover:bg-[#F3DDA8]'} />}>
        <ReceiptText className="mr-1.5 h-4 w-4" />{isAdvance ? 'Receive corporate advance' : isCorporate ? 'Post corporate payment' : 'Settle invoice'}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} max-h-[90vh] overflow-y-auto sm:max-w-lg`}>
        <form onSubmit={submit}>
          <FrontDeskModalHeader
            icon={<Landmark className="h-5 w-5" />}
            eyebrow={isCorporate ? 'Corporate City Ledger' : 'Walk-Out Settlement'}
            title={isAdvance ? 'Receive corporate advance' : isCorporate ? 'Post corporate account payment' : 'Settle walk-out invoice'}
            subtitle={isAdvance ? 'Receive unapplied corporate advance funds for future allocation.' : isCorporate ? 'Record payment allocated FIFO against open corporate invoices.' : 'Record an individual settlement payment against this walk-out invoice.'}
            tone={isCorporate ? 'cyan' : 'indigo'}
            onClose={() => setOpen(false)}
          />
          <div className="space-y-4 px-6 py-5">
            <div className="flex items-center justify-between rounded-2xl border border-white/[0.08] bg-[#14161D] px-4 py-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{isCorporate ? 'Corporate account' : 'Invoice reference'}</p>
                <p className="mt-1 font-semibold text-white">{isCorporate ? entry.accountName : (entry.invoiceNumber || String(entry.entryId || '').slice(0, 8) || 'Unreferenced invoice')}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{isAdvance ? 'Current balance' : 'Outstanding'}</p>
                <p className={`mt-1 text-lg font-extrabold tabular-nums ${isCorporate ? 'text-sky-300' : 'text-[#F3DDA8]'}`}>{entry.currency || 'NGN'} {Number(entry.outstandingAmount).toLocaleString()}</p>
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                {isAdvance ? 'Advance amount' : 'Payment amount'} ({entry.currency || 'NGN'}){requireActualAmount ? ' — enter actual amount' : ''}
              </Label>
              <AmountInput min="0.01" max={isAdvance ? undefined : entry.outstandingAmount} value={amount} onValueChange={setAmount} required className={`${FRONTDESK_INPUT_CLASS} h-11 font-bold tabular-nums`} />
            </div>

            <div className="grid gap-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Payment method</Label>
              <Select value={method} onValueChange={(val) => setMethod(val || 'BANK_TRANSFER')}>
                <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                  <SelectValue>{(value) => ({ BANK_TRANSFER: 'Bank transfer', CASH: 'Cash office', POS: 'POS', CARD: 'Card', CHEQUE: 'Cheque', OTHER: 'Other' } as Record<string, string>)[value] || 'Select payment method'}</SelectValue>
                </SelectTrigger>
                <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                  <SelectItem value="BANK_TRANSFER" className="focus:bg-white/[0.08] focus:text-white">Bank transfer</SelectItem>
                  <SelectItem value="CASH" className="focus:bg-white/[0.08] focus:text-white">Cash office</SelectItem>
                  <SelectItem value="POS" className="focus:bg-white/[0.08] focus:text-white">POS</SelectItem>
                  <SelectItem value="CARD" className="focus:bg-white/[0.08] focus:text-white">Card</SelectItem>
                  <SelectItem value="CHEQUE" className="focus:bg-white/[0.08] focus:text-white">Cheque</SelectItem>
                  <SelectItem value="OTHER" className="focus:bg-white/[0.08] focus:text-white">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Receipt / payment reference</Label>
              <Input value={reference} onChange={event => setReference(event.target.value)} placeholder="Enter receipt or transfer reference" required className={FRONTDESK_INPUT_CLASS} />
            </div>

            <FrontDeskModalCallout tone="amber">
              This payment is recorded against the active Front Desk shift. {isCorporate ? 'Corporate payments are automatically allocated to the oldest open invoices first.' : 'This payment settles only the selected invoice.'}
            </FrontDeskModalCallout>
          </div>
          <DialogFooter className="border-t border-white/[0.08] bg-[#080e1c] px-6 py-4 gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} className="h-10 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white">Cancel</Button>
            <Button type="submit" disabled={busy} className={isCorporate ? 'h-10 rounded-xl bg-sky-600 font-bold text-white hover:bg-sky-500' : 'h-10 rounded-xl bg-[#E5C17B] font-bold text-[#09090B] hover:bg-[#F3DDA8]'}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Post payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <FrontDeskReviewDialog
      open={reviewOpen}
      onOpenChange={setReviewOpen}
      title={isAdvance ? 'Review corporate advance' : 'Review city ledger payment'}
      subtitle="Confirm the account, amount, method, and reference before posting."
      items={[
        { label: isCorporate ? 'Corporate account' : 'Invoice', value: isCorporate ? entry.accountName : entry.invoiceNumber || String(entry.entryId || '').slice(0, 8) || 'Unreferenced invoice' },
        { label: 'Amount', value: `${entry.currency || 'NGN'} ${numericReviewAmount(amount)}`, tone: 'positive' },
        { label: 'Method', value: ({ BANK_TRANSFER: 'Bank transfer', CASH: 'Cash office', POS: 'POS', CARD: 'Card', CHEQUE: 'Cheque', OTHER: 'Other' } as Record<string, string>)[method] || method },
        { label: 'Reference', value: reference.trim() },
      ]}
      note="This posts to the city ledger and active Front Desk shift. Corporate payments may be allocated FIFO across open invoices."
      confirmLabel="Post payment"
      tone="warning"
      onConfirm={async () => { await submit(undefined, true); }}
    />
    </>
  );
}

function numericReviewAmount(value: string) {
  return (Number(value) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 });
}
