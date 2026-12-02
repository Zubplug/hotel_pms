'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_INPUT_CLASS,
  CASH_FIELD_TEXTAREA_CLASS,
  CASH_SELECT_CONTENT_CLASS,
  CASH_SELECT_TRIGGER_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { formatTreasuryMoney } from '@/components/cash-management/cash-treasury-ui';
import { cn } from '@/lib/utils';
import { AlertTriangle, Banknote, CheckCircle2, Loader2, Upload } from 'lucide-react';

type BankAccount = {
  id: string;
  name: string;
  bankName?: string | null;
  accountNumber?: string | null;
};

export function SubmitAvailableCashButton({
  propertyId,
  availableAmount,
}: {
  propertyId: string;
  availableAmount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [bankAccountId, setBankAccountId] = useState('');
  const [amount, setAmount] = useState(availableAmount.toFixed(2));
  const [bankReference, setBankReference] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `available-cash-${crypto.randomUUID()}`
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch(`/api/v1/financial-control/bank-accounts?propertyId=${encodeURIComponent(propertyId)}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Unable to load bank accounts');
        if (!active) return;
        const rows = (body.data || []) as BankAccount[];
        setAccounts(rows);
        setBankAccountId((prev) => prev || rows[0]?.id || '');
      })
      .catch((reason) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : 'Unable to load bank accounts');
      });
    return () => {
      active = false;
    };
  }, [open, propertyId]);

  const openModal = () => {
    setAmount(availableAmount.toFixed(2));
    setBankReference('');
    setReceiptUrl('');
    setNotes('');
    setError('');
    setSuccess(false);
    setIdempotencyKey(`available-cash-${crypto.randomUUID()}`);
    setOpen(true);
  };

  const submit = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || value > availableAmount + 0.005) {
      setError(
        `Enter an amount between ₦0.01 and ${formatTreasuryMoney(availableAmount)}.`
      );
      return;
    }
    if (!bankAccountId) {
      setError('Select the receiving bank account.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/v1/financial-control/deposits/submit-available', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          amount,
          bankAccountId,
          idempotencyKey,
          bankReference: bankReference.trim() || undefined,
          bankReceiptUrl: receiptUrl.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Unable to submit cash');
      setSuccess(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to submit cash');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        onClick={openModal}
        className="h-10 gap-2 rounded-xl border border-emerald-400/30 bg-emerald-600 px-4 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(16,185,129,0.28)] transition hover:bg-emerald-500"
      >
        <Upload className="h-4 w-4" />
        Submit Available Cash
      </Button>

      <Dialog open={open} onOpenChange={(next) => !loading && setOpen(next)}>
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-lg')}>
          {success ? (
            <>
              <CashModalHeader
                icon={<CheckCircle2 className="h-5 w-5" />}
                eyebrow="Banking Submission"
                title="Cash Submitted to Bank"
                subtitle="Tracked bank deposit created without altering closed shift ledgers."
                tone="emerald"
                onClose={() => {
                  setOpen(false);
                  router.refresh();
                }}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}>
                  The submitted amount is recorded in the bank reconciliation queue for confirmation.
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
                  Done
                </button>
              </div>
            </>
          ) : (
            <>
              <CashModalHeader
                icon={<Banknote className="h-5 w-5" />}
                eyebrow="Direct Treasury Lodgement"
                title="Submit Cash to Bank"
                subtitle="Transfer available safe/transit funds to a configured bank account."
                tone="emerald"
                onClose={() => !loading && setOpen(false)}
              />
              <div className="space-y-4 px-6 py-5">
                <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] p-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                      Available Cashier Funds
                    </p>
                    <p className="mt-1 text-2xl font-black text-white tabular-nums">
                      {formatTreasuryMoney(availableAmount)}
                    </p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-500/15 text-emerald-300">
                    <Banknote className="h-5 w-5" />
                  </div>
                </div>

                <CashModalField label="Amount to Submit" required>
                  <AmountInput
                    min="0.01"
                    max={availableAmount}
                    value={amount}
                    onValueChange={setAmount}
                    className={cn(CASH_FIELD_INPUT_CLASS, 'text-base font-bold tabular-nums')}
                  />
                </CashModalField>

                <CashModalField label="Receiving Bank Account" required>
                  <Select
                    value={bankAccountId}
                    onValueChange={(value) => setBankAccountId(value ?? '')}
                  >
                    <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="Select configured bank account" />
                    </SelectTrigger>
                    <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                      {accounts.map((account) => (
                        <SelectItem
                          key={account.id}
                          value={account.id}
                          className="focus:bg-white/[0.08] focus:text-white"
                        >
                          {account.name} · {account.bankName || 'Bank'}
                          {account.accountNumber ? ` · ${account.accountNumber}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CashModalField>

                <div className="grid gap-3 sm:grid-cols-2">
                  <CashModalField label="Bank Slip Reference" hint="Optional">
                    <Input
                      value={bankReference}
                      onChange={(e) => setBankReference(e.target.value)}
                      placeholder="Teller / transfer ID"
                      className={CASH_FIELD_INPUT_CLASS}
                    />
                  </CashModalField>
                  <CashModalField label="Receipt Evidence URL" hint="Optional">
                    <Input
                      value={receiptUrl}
                      onChange={(e) => setReceiptUrl(e.target.value)}
                      placeholder="https://…"
                      className={CASH_FIELD_INPUT_CLASS}
                    />
                  </CashModalField>
                </div>

                <CashModalField label="Submission Notes" hint="Optional">
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add context or denomination breakdown for finance verification"
                    rows={2}
                    className={CASH_FIELD_TEXTAREA_CLASS}
                  />
                </CashModalField>

                {error && (
                  <CashModalCallout tone="danger" icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}>
                    {error}
                  </CashModalCallout>
                )}
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={loading}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submit}
                  disabled={loading || !bankAccountId}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  {loading ? 'Submitting…' : 'Confirm Bank Submission'}
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
