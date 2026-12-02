'use client';

import { useState } from 'react';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { formatCurrency, cn } from '@/lib/utils';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, FileCheck2, Loader2, XCircle } from 'lucide-react';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_TEXTAREA_CLASS,
  CashModalCallout,
  CashModalField,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import type { TransactionExceptionItem } from './request-resolution-modal';

interface ApproveResolutionModalProps {
  exception: TransactionExceptionItem;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function ApproveResolutionModal({
  exception,
  isOpen,
  onClose,
  onSuccess,
}: ApproveResolutionModalProps) {
  const { data: session } = useLodgeCoreSession();
  const userId = session?.user?.id;
  const [rejectionNotes, setRejectionNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const tx = exception.payment || exception.posPayment;
  const amount = Number(tx?.amount || 0);
  const currency = tx?.currency || 'NGN';
  const source = exception.payment ? 'Front Desk' : 'POS';

  const handleAction = async (action: 'approve' | 'reject') => {
    if (action === 'reject' && !rejectionNotes.trim()) {
      toast.error('Please provide a reason for rejecting the resolution request.');
      return;
    }

    setIsSubmitting(true);
    try {
      const endpoint =
        action === 'approve'
          ? `/api/v1/cash-management/transaction-exceptions/${exception.id}/approve`
          : `/api/v1/cash-management/transaction-exceptions/${exception.id}/reject`;

      const body =
        action === 'approve'
          ? { approvedById: userId }
          : { rejectedById: userId, rejectionReason: rejectionNotes };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) throw new Error(`Failed to ${action} resolution`);

      toast.success(`Resolution request ${action}d successfully`);
      onSuccess();
    } catch (error) {
      console.error(error);
      toast.error(`Failed to ${action} request`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-2xl')}>
        <CashModalHeader
          icon={<FileCheck2 className="h-5 w-5" />}
          eyebrow="Exception Authorization"
          title="Review Resolution Request"
          subtitle="Validate transaction evidence and cashier explanation before closing or returning."
          tone="indigo"
          onClose={() => !isSubmitting && onClose()}
        />

        <div className="max-h-[65vh] space-y-5 overflow-y-auto px-6 py-5">
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">
              Transaction Context
            </p>
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs sm:grid-cols-4">
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Amount
                </span>
                <span className="mt-1 block text-sm font-black text-white tabular-nums">
                  {formatCurrency(amount, currency)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Source
                </span>
                <span className="mt-1 block font-semibold text-slate-200">{source}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Method
                </span>
                <span className="mt-1 block font-semibold text-slate-200">
                  {tx?.method ? tx.method.replace(/_/g, ' ') : '—'}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Reference
                </span>
                <span
                  className="mt-1 block truncate font-mono font-semibold text-indigo-200"
                  title={tx?.reference || ''}
                >
                  {tx?.reference || tx?.providerRef || '—'}
                </span>
              </div>
            </div>
          </div>

          <CashModalCallout
            tone="danger"
            icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}
            title="Night Audit Flag"
          >
            {exception.questionReason || 'Questioned during Night Audit reconciliation.'}
          </CashModalCallout>

          <CashModalCallout
            tone="info"
            icon={<FileCheck2 className="h-4 w-4 text-indigo-300" />}
            title={`Proposed Treatment: ${exception.proposedResolution?.replace(/_/g, ' ') || 'Unassigned'}`}
          >
            {exception.resolutionNotes || 'No additional cashier notes provided.'}
          </CashModalCallout>

          <CashModalField
            label="Rejection Feedback"
            hint="Required only if returning"
          >
            <Textarea
              value={rejectionNotes}
              onChange={(e) => setRejectionNotes(e.target.value)}
              placeholder="Explain why this resolution is insufficient or requires further verification..."
              rows={3}
              className={CASH_FIELD_TEXTAREA_CLASS}
            />
          </CashModalField>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
          >
            Cancel
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleAction('reject')}
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/15 px-4 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 hover:text-white disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              Return / Reject
            </button>
            <button
              type="button"
              onClick={() => handleAction('approve')}
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Approve Resolution
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
