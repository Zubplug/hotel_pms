'use client';

import { useState } from 'react';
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
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  Upload,
} from 'lucide-react';

type DialogState = 'submit' | 'verify' | 'success' | 'error' | null;

export function DepositActionButton({
  depositId,
  propertyId,
  currentStatus,
  allowSubmit = false,
  depositReference,
  expectedAmount,
}: {
  depositId: string;
  propertyId: string;
  currentStatus: string;
  allowSubmit?: boolean;
  depositReference?: string;
  expectedAmount?: number;
}) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [bankReference, setBankReference] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [bankAccounts, setBankAccounts] = useState<
    Array<{ id: string; name: string; bankName?: string | null; accountNumber?: string | null }>
  >([]);
  const [bankReceiptUrl, setBankReceiptUrl] = useState('');
  const [confirmedAmount, setConfirmedAmount] = useState(
    expectedAmount !== undefined ? expectedAmount.toFixed(2) : ''
  );
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const openSubmit = async () => {
    setMessage('');
    setDialog('submit');
    try {
      const response = await fetch(
        `/api/v1/financial-control/bank-accounts?propertyId=${encodeURIComponent(propertyId)}`
      );
      const body = await response.json();
      if (response.ok) {
        const list = (body.data || []) as Array<{
          id: string;
          name: string;
          bankName?: string | null;
          accountNumber?: string | null;
        }>;
        setBankAccounts(list);
        setBankAccountId(list[0]?.id || '');
      }
    } catch {
      /* Handled by validation button disabled state if no account is available */
    }
  };

  const openVerify = () => {
    setMessage('');
    setNotes('');
    setConfirmedAmount(expectedAmount !== undefined ? expectedAmount.toFixed(2) : '');
    setDialog('verify');
  };

  if (currentStatus === 'PENDING_HANDOVER' && !allowSubmit) return null;
  if (!['PENDING_HANDOVER', 'DEPOSITED'].includes(currentStatus)) return null;

  const submit = async () => {
    setLoading(true);
    try {
      const response =
        currentStatus === 'PENDING_HANDOVER'
          ? await fetch(`/api/v1/financial-control/deposits/${depositId}/submit`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                bankReference: bankReference.trim() || undefined,
                bankAccountId: bankAccountId || undefined,
                bankReceiptUrl: bankReceiptUrl.trim() || undefined,
              }),
            })
          : await (async () => {
              const start = await fetch(
                `/api/v1/financial-control/deposits/${depositId}/verify`,
                { method: 'POST' }
              );
              if (!start.ok) return start;
              return fetch(`/api/v1/financial-control/deposits/${depositId}/verify`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  bankConfirmedAmount: Number(confirmedAmount),
                  notes: notes.trim() || undefined,
                }),
              });
            })();

      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Unable to complete deposit action');
      setDialog('success');
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Unable to complete deposit action'
      );
      setDialog('error');
    } finally {
      setLoading(false);
    }
  };

  const isSubmit = currentStatus === 'PENDING_HANDOVER';
  const parsedConfirmed = confirmedAmount === '' ? null : Number(confirmedAmount);
  const liveVariance =
    expectedAmount !== undefined && parsedConfirmed !== null && Number.isFinite(parsedConfirmed)
      ? parsedConfirmed - expectedAmount
      : null;

  return (
    <>
      <Button
        size="sm"
        disabled={loading}
        onClick={() => (isSubmit ? openSubmit() : openVerify())}
        className={
          isSubmit
            ? 'h-8 gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-200 shadow-none transition hover:bg-cyan-500/25 hover:text-white'
            : 'h-8 gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-200 shadow-none transition hover:bg-emerald-500/25 hover:text-white'
        }
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : isSubmit ? (
          <Upload className="h-3.5 w-3.5" />
        ) : (
          <BadgeCheck className="h-3.5 w-3.5" />
        )}
        {isSubmit ? 'Submit to Bank' : 'Reconcile'}
      </Button>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && !loading && setDialog(null)}>
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-lg')}>
          {dialog === 'submit' && (
            <>
              <CashModalHeader
                icon={<Upload className="h-5 w-5" />}
                eyebrow="Bank Lodgement"
                title="Submit Deposit to Bank"
                subtitle={
                  depositReference
                    ? `Batch ${depositReference}${expectedAmount !== undefined ? ` · ${formatTreasuryMoney(expectedAmount)}` : ''}`
                    : 'Select receiving bank account and record teller evidence.'
                }
                tone="indigo"
                onClose={() => !loading && setDialog(null)}
              />
              <div className="space-y-4 px-6 py-5">
                <CashModalCallout tone="info" icon={<Upload className="h-4 w-4 text-indigo-300" />}>
                  Confirm physical bank lodgement details before moving this batch into{' '}
                  <strong className="text-white">Deposited</strong> status.
                </CashModalCallout>

                <CashModalField label="Receiving Bank Account" required>
                  <Select
                    value={bankAccountId}
                    onValueChange={(value) => setBankAccountId(value ?? '')}
                  >
                    <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="Select configured bank account" />
                    </SelectTrigger>
                    <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                      {bankAccounts.map((account) => (
                        <SelectItem
                          key={account.id}
                          value={account.id}
                          className="focus:bg-white/[0.08] focus:text-white"
                        >
                          {account.name}
                          {account.bankName ? ` · ${account.bankName}` : ''}
                          {account.accountNumber ? ` · ${account.accountNumber}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CashModalField>

                <CashModalField label="Bank / Teller Reference">
                  <Input
                    value={bankReference}
                    onChange={(e) => setBankReference(e.target.value)}
                    placeholder="Bank slip or transfer reference number"
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>

                <CashModalField label="Receipt Evidence URL" hint="Optional">
                  <Input
                    value={bankReceiptUrl}
                    onChange={(e) => setBankReceiptUrl(e.target.value)}
                    placeholder="Secure bank receipt link"
                    className={CASH_FIELD_INPUT_CLASS}
                  />
                </CashModalField>
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  disabled={loading}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submit}
                  disabled={loading || !bankAccountId}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(79,70,229,0.3)] transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  {loading ? 'Submitting…' : 'Confirm Submission'}
                </button>
              </div>
            </>
          )}

          {dialog === 'verify' && (
            <>
              <CashModalHeader
                icon={<BadgeCheck className="h-5 w-5" />}
                eyebrow="Bank Reconciliation"
                title="Reconcile Bank Deposit"
                subtitle={
                  depositReference
                    ? `Verify statement credit for ${depositReference}.`
                    : 'Match bank-confirmed amount against expected deposit value.'
                }
                tone="emerald"
                onClose={() => !loading && setDialog(null)}
              />
              <div className="space-y-4 px-6 py-5">
                {expectedAmount !== undefined && (
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5 text-xs">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                        Expected Amount
                      </p>
                      <p className="mt-1 text-base font-black text-white tabular-nums">
                        {formatTreasuryMoney(expectedAmount)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                        Live Variance
                      </p>
                      <p
                        className={cn(
                          'mt-1 text-base font-black tabular-nums',
                          liveVariance === null || Math.abs(liveVariance) < 0.01
                            ? 'text-emerald-300'
                            : liveVariance < 0
                            ? 'text-rose-300'
                            : 'text-amber-300'
                        )}
                      >
                        {liveVariance === null ? '—' : formatTreasuryMoney(liveVariance)}
                      </p>
                    </div>
                  </div>
                )}

                <CashModalCallout
                  tone="warning"
                  icon={<ShieldAlert className="h-4 w-4 text-amber-300" />}
                >
                  Any variance between expected cash and bank statement credit flags this batch as an exception for audit investigation.
                </CashModalCallout>

                <CashModalField label="Bank-Confirmed Amount" required>
                  <AmountInput
                    min="0"
                    value={confirmedAmount}
                    onValueChange={setConfirmedAmount}
                    placeholder="0.00"
                    className={cn(CASH_FIELD_INPUT_CLASS, 'text-base font-bold tabular-nums')}
                  />
                </CashModalField>

                <CashModalField label="Reconciliation Notes" hint="Optional">
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Document bank fee, short/over note, or statement confirmation ID"
                    rows={3}
                    className={CASH_FIELD_TEXTAREA_CLASS}
                  />
                </CashModalField>
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  disabled={loading}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submit}
                  disabled={
                    loading ||
                    confirmedAmount === '' ||
                    Number.isNaN(Number(confirmedAmount))
                  }
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  {loading ? 'Reconciling…' : 'Confirm Reconciliation'}
                </button>
              </div>
            </>
          )}

          {dialog === 'success' && (
            <>
              <CashModalHeader
                icon={<CheckCircle2 className="h-5 w-5" />}
                eyebrow="Banking Ledger"
                title="Deposit Action Completed"
                subtitle={
                  isSubmit
                    ? 'Deposit status transitioned to Deposited.'
                    : 'Reconciliation recorded cleanly.'
                }
                tone="emerald"
                onClose={() => {
                  setDialog(null);
                  router.refresh();
                }}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}>
                  {isSubmit
                    ? 'The deposit is now marked as deposited with the bank and queued for statement reconciliation.'
                    : 'The bank deposit has been reconciled and posted to the treasury ledger.'}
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
                eyebrow="Action Error"
                title="Unable to Complete Action"
                subtitle="Please inspect the error detail below."
                tone="rose"
                onClose={() => setDialog(null)}
              />
              <div className="px-6 py-5">
                <CashModalCallout tone="danger" icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}>
                  {message}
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
