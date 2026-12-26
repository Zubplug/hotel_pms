'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle, HelpCircle, Loader2, Receipt, ShieldCheck } from 'lucide-react';
import { AuditModalCallout, AuditModalField, AuditModalHeader } from './audit-modal-shell';

interface TransactionRecord {
  id: string;
  verificationStatus?: string;
  amount?: number | string;
  currency?: string;
  createdAt?: string | Date;
  method?: string;
  reference?: string;
  providerRef?: string;
  providerTransactionId?: string;
  order?: { id?: string; receiptNumber?: string; outlet?: { name?: string } };
  session?: { shiftReference?: string; operator?: { firstName?: string; lastName?: string } };
  frontdeskSession?: { shiftReference?: string; staff?: { firstName?: string; lastName?: string } };
  folio?: {
    folioNumber?: string;
    roomNumber?: string;
    reservation?: {
      roomNumber?: string;
      primaryGuest?: { firstName?: string; lastName?: string };
      reservationRooms?: Array<{ room?: { number?: string } }>;
    };
  };
}

interface TransactionVerificationResolutionProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transactions: TransactionRecord[];
  propertyId: string;
  onSuccess?: () => void;
  embedded?: boolean;
}

export function TransactionVerificationResolution({
  open, onOpenChange, transactions, propertyId, onSuccess, embedded = false,
}: TransactionVerificationResolutionProps) {
  const router = useRouter();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'VIEW' | 'QUESTION' | 'SUCCESS'>('VIEW');
  const [successType, setSuccessType] = useState<'VERIFIED' | 'QUESTIONED' | null>(null);
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set());

  const unverifiedTransactions =
    transactions?.filter((t) => t.verificationStatus === 'UNVERIFIED' && !resolvedIds.has(t.id)) || [];

  const handleClose = () => {
    setNotes(''); setError(null); setMode('VIEW'); setSuccessType(null); setCurrentIndex(0); setResolvedIds(new Set());
    onOpenChange(false);
  };

  const handleContinue = () => {
    setNotes(''); setError(null); setSuccessType(null); setMode('VIEW'); setCurrentIndex(0);
    if (unverifiedTransactions.length === 0) { onSuccess?.(); handleClose(); }
  };

  const transaction = unverifiedTransactions[currentIndex];
  const isPos = !!transaction?.order;
  const transactionType = isPos ? 'POS_PAYMENT' : 'PAYMENT';
  const methodLabel = transaction?.method === 'BANK_TRANSFER' ? 'Bank Transfer' : transaction?.method || 'POS';
  const reference = transaction?.reference || transaction?.providerRef || transaction?.providerTransactionId || 'N/A';

  const cashierName = isPos
    ? transaction?.session?.operator?.firstName ? `${transaction.session.operator.firstName} ${transaction.session.operator.lastName}` : 'System'
    : transaction?.frontdeskSession?.staff?.firstName ? `${transaction.frontdeskSession.staff.firstName} ${transaction.frontdeskSession.staff.lastName}` : 'System';

  const shiftRef = isPos ? transaction?.session?.shiftReference : transaction?.frontdeskSession?.shiftReference;
  const folioOrOrder = isPos ? `Order: ${transaction?.order?.receiptNumber || transaction?.order?.id?.slice(-6)}` : `Folio: ${transaction?.folio?.folioNumber}`;
  const location = isPos ? transaction?.order?.outlet?.name : 'Front Desk';
  const guestName = !isPos && transaction?.folio?.reservation?.primaryGuest ? `${transaction.folio.reservation.primaryGuest.firstName} ${transaction.folio.reservation.primaryGuest.lastName}` : 'N/A';
  const reservation = transaction?.folio?.reservation;
  const roomNumber = reservation?.reservationRooms?.[0]?.room?.number || reservation?.roomNumber || transaction?.folio?.roomNumber || 'N/A';

  const formatCurrency = (amount: number, currency: string = 'NGN') =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(amount);

  const handleVerify = async (status: 'VERIFIED' | 'QUESTIONED') => {
    if (status === 'QUESTIONED' && !notes.trim()) {
      setError('Please provide a clear observation before questioning this transaction.');
      return;
    }
    setIsSubmitting(true); setError(null);
    try {
      const response = await fetch('/api/v1/night-audit/resolve/verify-transaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          transactionId: transaction.id,
          type: transactionType,
          status,
          notes: status === 'QUESTIONED' ? notes.trim() : undefined,
          idempotencyKey: `verify-${transaction.id}-${crypto.randomUUID()}`,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error?.message || body.message || 'Failed to verify transaction');
      }
      setResolvedIds((current) => new Set(current).add(transaction.id));
      setSuccessType(status);
      setMode('SUCCESS');
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to verify transaction');
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalCount = resolvedIds.size + unverifiedTransactions.length;
  const completedCount = resolvedIds.size;

  const content = (
    <div className="flex flex-col overflow-hidden bg-white text-slate-900">
      {unverifiedTransactions.length === 0 && mode !== 'SUCCESS' ? (
        <>
          <AuditModalHeader icon={CheckCircle} kicker="Cash & Payment Control" title="All Transactions Verified" description="No pending receipts require verification." tone="emerald" onClose={handleClose} />
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-600">
              <CheckCircle className="h-7 w-7" />
            </div>
            <p className="text-sm text-slate-600">All unverified receipts have been processed for this business date.</p>
            <button type="button" onClick={handleClose} className="mt-5 rounded-xl bg-slate-900 px-6 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800">
              Done
            </button>
          </div>
        </>
      ) : (
        <>
          <AuditModalHeader
            icon={ShieldCheck}
            kicker="Cash & Payment Control"
            title="Transaction Verification"
            description="Review and confirm each payment receipt before closing the business date."
            tone="indigo"
            badge={unverifiedTransactions.length > 0 ? (
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-indigo-700">
                {unverifiedTransactions.length} remaining
              </span>
            ) : null}
            onClose={handleClose}
          />

          {totalCount > 0 && (
            <div className="border-b border-slate-200 bg-slate-50/70 px-6 py-2.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-slate-500">
                <span>Queue progress</span>
                <span>{completedCount} / {totalCount} reviewed</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-emerald-600 transition-all duration-300" style={{ width: `${Math.round((completedCount / totalCount) * 100)}%` }} />
              </div>
            </div>
          )}

          {mode === 'VIEW' && transaction ? (
            <div className="space-y-5 p-6">
              <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/70 px-5 py-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700">Receipt Amount · {methodLabel}</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">{formatCurrency(Number(transaction.amount), transaction.currency)}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                  <Receipt className="h-3.5 w-3.5" /> Action required
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <AuditModalField label="Reference" value={reference} mono />
                <AuditModalField label="Date / Time" value={transaction.createdAt ? new Date(transaction.createdAt).toLocaleString() : '—'} />
                <AuditModalField label="Location" value={location || '—'} />
                <AuditModalField label="Cashier" value={cashierName} />
                <AuditModalField label="Shift Ref" value={shiftRef || 'N/A'} mono />
                <AuditModalField label="Record" value={folioOrOrder} />
                <AuditModalField label="Guest / Account" value={guestName} />
                <AuditModalField label="Room" value={roomNumber} />
              </div>

              {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">{error}</div>}

              <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <button type="button" onClick={() => { setError(null); setMode('QUESTION'); }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 transition hover:bg-amber-100">
                  <HelpCircle className="h-4 w-4" /> Question
                </button>
                <button type="button" onClick={() => handleVerify('VERIFIED')} disabled={isSubmitting}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50">
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />} Verify Receipt
                </button>
              </div>
            </div>
          ) : mode === 'SUCCESS' ? (
            <div className="flex flex-col items-center justify-center space-y-5 px-6 py-10 text-center">
              <div className={`flex h-14 w-14 items-center justify-center rounded-2xl border ${successType === 'VERIFIED' ? 'border-emerald-200 bg-emerald-50 text-emerald-600' : 'border-amber-200 bg-amber-50 text-amber-600'}`}>
                <CheckCircle className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-semibold text-slate-900">{successType === 'VERIFIED' ? 'Transaction Verified' : 'Transaction Questioned'}</h3>
                <p className="mx-auto max-w-sm text-sm text-slate-500">
                  {successType === 'VERIFIED' ? 'This receipt has been verified and reconciled for Night Audit.' : 'This receipt has been flagged for Finance & Management follow-up.'}
                </p>
              </div>
              <button type="button" onClick={handleContinue} className="w-full max-w-xs rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800">
                {unverifiedTransactions.length > 0 ? `Continue to Next (${unverifiedTransactions.length} left)` : 'Complete Verification'}
              </button>
            </div>
          ) : (
            <div className="space-y-4 p-6">
              <AuditModalCallout tone="amber">
                Questioning this receipt flags it as an outstanding financial exception for Finance &amp; Management review.
              </AuditModalCallout>
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-slate-600">Reason / Observation (Required)</Label>
                <Textarea
                  placeholder="e.g., Bank reference does not match receipt, settlement amount differs..."
                  value={notes}
                  onChange={(e) => { setNotes(e.target.value); if (error) setError(null); }}
                  rows={4}
                  className="resize-none border-slate-200 bg-white text-slate-900 focus-visible:ring-amber-500/20"
                />
              </div>
              {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">{error}</div>}
              <div className="flex items-center gap-3 border-t border-slate-200 pt-4">
                <button type="button" onClick={() => { setError(null); setMode('VIEW'); }} disabled={isSubmitting}
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
                  Back
                </button>
                <button type="button" onClick={() => handleVerify('QUESTIONED')} disabled={isSubmitting || !notes.trim()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50">
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />} Submit Question
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent showCloseButton={false} className="overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-w-[640px]">
        {content}
      </DialogContent>
    </Dialog>
  );
}
