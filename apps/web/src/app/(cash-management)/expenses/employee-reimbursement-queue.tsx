'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Landmark,
  Loader2,
  ReceiptText,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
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
  CASH_SELECT_CONTENT_CLASS,
  CASH_SELECT_TRIGGER_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import {
  CashEmptyState,
  CashPanel,
  formatTreasuryMoney,
} from '@/components/cash-management/cash-treasury-ui';
import { cn } from '@/lib/utils';

type Claim = {
  id: string;
  claimNumber: string;
  staffName: string;
  amount: number | null;
  currency: string;
  description: string;
  status: string;
  requestedPaymentMethod?: string;
};

type BankAccount = { id: string; name: string; balance: number };

export function EmployeeReimbursementQueue() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [busy, setBusy] = useState('');
  const [paymentClaim, setPaymentClaim] = useState<Claim | null>(null);
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH');
  const [bankId, setBankId] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');

  async function reloadClaims() {
    const response = await fetch('/api/hr/expense-reimbursements');
    if (!response.ok) return;
    const body = await response.json();
    setClaims(
      ((body.claims || []) as Claim[]).filter(
        (claim) => claim.status === 'APPROVED_FOR_PAYMENT'
      )
    );
    setBanks((body.bankAccounts || []) as BankAccount[]);
  }

  useEffect(() => {
    let active = true;
    fetch('/api/hr/expense-reimbursements')
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json();
      })
      .then((body) => {
        if (!active || !body) return;
        setClaims(
          ((body.claims || []) as Claim[]).filter(
            (claim) => claim.status === 'APPROVED_FOR_PAYMENT'
          )
        );
        setBanks((body.bankAccounts || []) as BankAccount[]);
      })
      .catch(() => {
        /* Handled silently on background load */
      });
    return () => {
      active = false;
    };
  }, []);

  async function pay() {
    if (!paymentClaim) return;
    setBusy(paymentClaim.id);
    setError('');
    try {
      const response = await fetch('/api/hr/expense-reimbursements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: paymentClaim.id,
          action: 'pay',
          method,
          bankAccountId: method === 'BANK_TRANSFER' ? bankId : undefined,
          paymentReference: reference || undefined,
        }),
      });
      if (!response.ok) {
        const errBody = await response.json();
        throw new Error(errBody.error || 'Unable to pay reimbursement');
      }
      setPaymentClaim(null);
      setReference('');
      setBankId('');
      await reloadClaims();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to pay reimbursement');
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <CashPanel
        eyebrow="Staff Payroll & Claims"
        title="Employee Reimbursements Awaiting Payout"
        subtitle="Cashier settlement queue for approved cash claims and manual bank transfer reimbursements."
        icon={<ReceiptText className="h-4 w-4" />}
        tone="cyan"
        action={
          <span className="rounded-full border border-cyan-400/20 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-bold text-cyan-200 tabular-nums">
            {claims.length} Queued
          </span>
        }
        bodyClassName={claims.length ? 'p-5 sm:p-6 space-y-2.5' : undefined}
      >
        {claims.length === 0 ? (
          <CashEmptyState
            icon={<ReceiptText className="h-6 w-6" />}
            title="No employee reimbursements awaiting payout"
            description="HR-approved employee expense claims requiring manual General Cashier settlement will appear here."
          />
        ) : (
          claims.map((claim) => (
            <div
              key={claim.id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 transition hover:bg-white/[0.05] sm:flex-row sm:items-center"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-cyan-200">
                    {claim.claimNumber}
                  </span>
                  <span className="text-sm font-semibold text-white">{claim.staffName}</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {claim.description} ·{' '}
                  <span className="text-slate-300">
                    {claim.requestedPaymentMethod === 'BANK_TRANSFER'
                      ? 'Bank transfer requested'
                      : 'Cash payout requested'}
                  </span>
                </p>
              </div>
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <strong className="text-base font-black text-cyan-200 tabular-nums">
                  {formatTreasuryMoney(claim.amount || 0, claim.currency)}
                </strong>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMethod(
                      claim.requestedPaymentMethod === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'CASH'
                    );
                    setBankId(banks[0]?.id || '');
                    setReference('');
                    setPaymentClaim(claim);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 text-xs font-semibold text-white shadow-[0_6px_18px_rgba(8,145,178,0.28)] transition hover:bg-cyan-500"
                >
                  <Banknote className="h-3.5 w-3.5" />
                  Disburse Claim
                </button>
              </div>
            </div>
          ))
        )}
      </CashPanel>

      <Dialog
        open={Boolean(paymentClaim)}
        onOpenChange={(open) => !open && !busy && setPaymentClaim(null)}
      >
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-md')}>
          {paymentClaim && (
            <>
              <CashModalHeader
                icon={<Banknote className="h-5 w-5" />}
                eyebrow="Reimbursement Settlement"
                title={`Pay ${paymentClaim.claimNumber}`}
                subtitle={`${paymentClaim.staffName} · ${formatTreasuryMoney(paymentClaim.amount || 0, paymentClaim.currency)}`}
                tone="indigo"
                onClose={() => !busy && setPaymentClaim(null)}
              />
              <div className="space-y-4 px-6 py-5">
                <CashModalField label="Settlement Channel" required>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setMethod('CASH')}
                      className={cn(
                        'flex items-start gap-2 rounded-xl border p-3 text-left transition',
                        method === 'CASH'
                          ? 'border-emerald-400/40 bg-emerald-500/12 text-white'
                          : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:border-white/[0.15]'
                      )}
                    >
                      <Banknote className="mt-0.5 h-4 w-4 text-emerald-300" />
                      <div>
                        <p className="text-xs font-bold">Cash</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">General Cashier safe</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMethod('BANK_TRANSFER')}
                      className={cn(
                        'flex items-start gap-2 rounded-xl border p-3 text-left transition',
                        method === 'BANK_TRANSFER'
                          ? 'border-[#E5C17B]/45 bg-[#E5C17B]/12 text-[#F8F6F0]'
                          : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:border-white/[0.15]'
                      )}
                    >
                      <Landmark className="mt-0.5 h-4 w-4 text-[#E5C17B]" />
                      <div>
                        <p className="text-xs font-bold">Bank Transfer</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">Manual bank payout</p>
                      </div>
                    </button>
                  </div>
                </CashModalField>

                {method === 'BANK_TRANSFER' && (
                  <>
                    <CashModalField label="Source Bank Account" required>
                      <Select value={bankId} onValueChange={(value) => setBankId(value ?? '')}>
                        <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                          <SelectValue placeholder="Select source bank account" />
                        </SelectTrigger>
                        <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                          {banks.map((bank) => (
                            <SelectItem
                              key={bank.id}
                              value={bank.id}
                              className="focus:bg-white/[0.08] focus:text-white"
                            >
                              {bank.name} · {formatTreasuryMoney(bank.balance)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </CashModalField>

                    <CashModalField label="Transfer Reference" required>
                      <Input
                        value={reference}
                        onChange={(event) => setReference(event.target.value)}
                        placeholder="Bank transfer reference ID"
                        className={CASH_FIELD_INPUT_CLASS}
                      />
                    </CashModalField>
                  </>
                )}

                {error && (
                  <CashModalCallout tone="danger" icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}>
                    {error}
                  </CashModalCallout>
                )}
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setPaymentClaim(null)}
                  disabled={Boolean(busy)}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    busy === paymentClaim.id ||
                    (method === 'BANK_TRANSFER' && (!bankId || !reference.trim()))
                  }
                  onClick={() => void pay()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {busy === paymentClaim.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Confirm Payment
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
