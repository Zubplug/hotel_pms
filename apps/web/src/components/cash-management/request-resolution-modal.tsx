'use client';

import { useState } from 'react';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency, cn } from '@/lib/utils';
import { toast } from 'sonner';
import { AlertTriangle, FileText, Loader2, Send } from 'lucide-react';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_TEXTAREA_CLASS,
  CASH_SELECT_CONTENT_CLASS,
  CASH_SELECT_TRIGGER_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';

export interface ExceptionTransactionSummary {
  amount?: number | string | null;
  currency?: string | null;
  method?: string | null;
  reference?: string | null;
  providerRef?: string | null;
  gatewayTransactionId?: string | null;
  frontdeskSession?: {
    staff?: { firstName?: string | null; lastName?: string | null } | null;
  } | null;
  session?: {
    primaryOperator?: { firstName?: string | null; lastName?: string | null } | null;
  } | null;
}

export interface TransactionExceptionItem {
  id: string;
  status: string;
  questionedAt: string;
  questionReason?: string | null;
  proposedResolution?: string | null;
  resolutionNotes?: string | null;
  payment?: ExceptionTransactionSummary | null;
  posPayment?: ExceptionTransactionSummary | null;
}

interface RequestResolutionModalProps {
  exception: TransactionExceptionItem;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const REASON_CODES = [
  { value: 'BANK_DELAY', label: 'Bank Delay / Pending Transfer' },
  { value: 'BANK_TRANSFER_CONFIRMED', label: 'Bank Transfer Confirmed' },
  { value: 'STAFF_DEDUCTION', label: 'Staff Deduction (Propose)' },
  { value: 'STAFF_REIMBURSEMENT', label: 'Staff Reimbursement' },
  { value: 'CASHIER_ACCOUNTABILITY', label: 'Cashier Accountability' },
  { value: 'DUPLICATE_TRANSACTION', label: 'Duplicate Transaction' },
  { value: 'WRONG_AMOUNT', label: 'Wrong Amount' },
  { value: 'WRONG_ACCOUNT', label: 'Wrong Account' },
  { value: 'WRONG_PAYMENT_METHOD', label: 'Wrong Payment Method' },
  { value: 'TRANSACTION_CORRECTION', label: 'Transaction Correction' },
  { value: 'OTHER', label: 'Other' },
];

export function RequestResolutionModal({
  exception,
  isOpen,
  onClose,
  onSuccess,
}: RequestResolutionModalProps) {
  const { data: session } = useLodgeCoreSession();
  const userId = session?.user?.id;
  const [reason, setReason] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const tx = exception.payment || exception.posPayment;
  const amount = Number(tx?.amount || 0);
  const currency = tx?.currency || 'NGN';

  const handleSubmit = async () => {
    if (!reason) {
      toast.error('Please select a resolution reason');
      return;
    }

    if (reason === 'OTHER' && !notes.trim()) {
      toast.error('Notes are required when selecting "Other"');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(
        `/api/v1/cash-management/transaction-exceptions/${exception.id}/request-resolution`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            proposedResolution: reason,
            resolutionNotes: notes,
            requestedById: userId,
          }),
        }
      );

      if (!res.ok) throw new Error('Failed to submit resolution');

      toast.success('Resolution request submitted successfully');
      onSuccess();
    } catch (error) {
      console.error(error);
      toast.error('Failed to submit request');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-lg')}>
        <CashModalHeader
          icon={<Send className="h-5 w-5" />}
          eyebrow="Exception Investigation"
          title="Submit Resolution Request"
          subtitle="Document audit evidence and route the proposed accounting treatment for sign-off."
          tone="rose"
          onClose={() => !isSubmitting && onClose()}
        />

        <div className="space-y-4 px-6 py-5">
          <CashModalCallout
            tone="danger"
            icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}
            title="Night Audit Question"
          >
            {exception.questionReason || 'Flagged for General Cashier review'}
          </CashModalCallout>

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs">
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Flagged Amount
              </span>
              <span className="mt-1 block text-base font-black text-white tabular-nums">
                {formatCurrency(amount, currency)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Payment Method
              </span>
              <span className="mt-1 block text-sm font-semibold text-slate-200">
                {tx?.method ? tx.method.replace(/_/g, ' ') : 'Not recorded'}
              </span>
            </div>
          </div>

          <CashModalField label="Proposed Resolution Code" required>
            <Select value={reason} onValueChange={(val) => setReason(val || '')}>
              <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                <SelectValue placeholder="Select a reason code..." />
              </SelectTrigger>
              <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                {REASON_CODES.map((r) => (
                  <SelectItem
                    key={r.value}
                    value={r.value}
                    className="focus:bg-white/[0.08] focus:text-white"
                  >
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CashModalField>

          <CashModalField
            label="Notes & Supporting Evidence"
            hint={reason === 'OTHER' ? 'Required for Other' : 'Recommended'}
            required={reason === 'OTHER'}
          >
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Provide bank references, folio context, or verification notes..."
              rows={4}
              className={CASH_FIELD_TEXTAREA_CLASS}
            />
          </CashModalField>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || !reason}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_8px_22px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8] disabled:opacity-50"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            {isSubmitting ? 'Submitting…' : 'Submit Request'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
