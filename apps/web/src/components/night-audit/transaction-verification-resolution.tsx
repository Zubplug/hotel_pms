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
  order?: {
    id?: string;
    receiptNumber?: string;
    outlet?: { name?: string };
  };
  session?: {
    shiftReference?: string;
    operator?: { firstName?: string; lastName?: string };
  };
  frontdeskSession?: {
    shiftReference?: string;
    staff?: { firstName?: string; lastName?: string };
  };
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
  open,
  onOpenChange,
  transactions,
  propertyId,
  onSuccess,
  embedded = false,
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
    setNotes('');
    setError(null);
    setMode('VIEW');
    setSuccessType(null);
    setCurrentIndex(0);
    setResolvedIds(new Set());
    onOpenChange(false);
  };

  const handleContinue = () => {
    setNotes('');
    setError(null);
    setSuccessType(null);
    setMode('VIEW');
    setCurrentIndex(0);
    if (unverifiedTransactions.length === 0) {
      onSuccess?.();
      handleClose();
    }
  };

  const transaction = unverifiedTransactions[currentIndex];
  const isPos = !!transaction?.order;
  const transactionType = isPos ? 'POS_PAYMENT' : 'PAYMENT';
  const methodLabel = transaction?.method === 'BANK_TRANSFER' ? 'Bank Transfer' : transaction?.method || 'POS';
  const reference = transaction?.reference || transaction?.providerRef || transaction?.providerTransactionId || 'N/A';

  const cashierName = isPos
    ? transaction?.session?.operator?.firstName
      ? `${transaction.session.operator.firstName} ${transaction.session.operator.lastName}`
      : 'System'
    : transaction?.frontdeskSession?.staff?.firstName
    ? `${transaction.frontdeskSession.staff.firstName} ${transaction.frontdeskSession.staff.lastName}`
    : 'System';

  const shiftRef = isPos ? transaction?.session?.shiftReference : transaction?.frontdeskSession?.shiftReference;
  const folioOrOrder = isPos
    ? `Order: ${transaction?.order?.receiptNumber || transaction?.order?.id?.slice(-6)}`
    : `Folio: ${transaction?.folio?.folioNumber}`;
  const location = isPos ? transaction?.order?.outlet?.name : 'Front Desk';
  const guestName =
    !isPos && transaction?.folio?.reservation?.primaryGuest
      ? `${transaction.folio.reservation.primaryGuest.firstName} ${transaction.folio.reservation.primaryGuest.lastName}`
      : 'N/A';
  const reservation = transaction?.folio?.reservation;
  const roomNumber =
    reservation?.reservationRooms?.[0]?.room?.number ||
    reservation?.roomNumber ||
    transaction?.folio?.roomNumber ||
    'N/A';

  const formatCurrency = (amount: number, currency: string = 'NGN') =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(amount);

  const handleVerify = async (status: 'VERIFIED' | 'QUESTIONED') => {
    if (status === 'QUESTIONED' && !notes.trim()) {
      setError('Please provide a clear observation before questioning this transaction.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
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
    <div className="flex flex-col overflow-hidden bg-[#0D0E12] text-[#F8F6F0]">
      {unverifiedTransactions.length === 0 && mode !== 'SUCCESS' ? (
        <>
          <AuditModalHeader
            icon={CheckCircle}
            kicker="Cash & Payment Control"
            title="All Transactions Verified"
            description="No pending receipts require verification."
            tone="emerald"
            onClose={handleClose}
          />
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-400/10">
              <CheckCircle className="h-8 w-8 text-emerald-400" />
            </div>
            <p className="text-sm text-slate-300">All unverified receipts have been processed for this business date.</p>
            <button
              onClick={handleClose}
              className="mt-6 rounded-xl border border-white/[0.1] bg-white/[0.05] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-white/[0.1]"
            >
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
            badge={
              unverifiedTransactions.length > 0 ? (
                <span className="rounded-full border border-[#E5C17B]/35 bg-[#E5C17B]/12 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[#F3DDA8]">
                  {unverifiedTransactions.length} remaining
                </span>
              ) : null
            }
            onClose={handleClose}
          />

          {/* Batch progress bar */}
          {totalCount > 0 && (
            <div className="border-b border-white/[0.06] bg-black/20 px-6 py-2.5">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
                <span>Queue progress</span>
                <span>{completedCount} / {totalCount} reviewed</span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.round((completedCount / totalCount) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {mode === 'VIEW' && transaction ? (
            <div className="space-y-5 p-6">
              <div className="flex items-center justify-between rounded-2xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] px-5 py-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E5C17B]">
                    Receipt Amount · {methodLabel}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
                    {formatCurrency(Number(transaction.amount), transaction.currency)}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-400/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-rose-300">
                  <Receipt className="h-3.5 w-3.5" /> Action required
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <AuditModalField label="Reference" value={reference} mono />
                <AuditModalField
                  label="Date / Time"
                  value={transaction.createdAt ? new Date(transaction.createdAt).toLocaleString() : '—'}
                />
                <AuditModalField label="Location" value={location || '—'} />
                <AuditModalField label="Cashier" value={cashierName} />
                <AuditModalField label="Shift Ref" value={shiftRef || 'N/A'} mono />
                <AuditModalField label="Record" value={folioOrOrder} />
                <AuditModalField label="Guest / Account" value={guestName} />
                <AuditModalField label="Room" value={roomNumber} />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('QUESTION');
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-sm font-bold text-amber-300 transition hover:bg-amber-400/20"
                >
                  <HelpCircle className="h-4 w-4" />
                  Question
                </button>
                <button
                  type="button"
                  onClick={() => handleVerify('VERIFIED')}
                  disabled={isSubmitting}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                  Verify Receipt
                </button>
              </div>
            </div>
          ) : mode === 'SUCCESS' ? (
            <div className="flex flex-col items-center justify-center space-y-5 px-6 py-10 text-center">
              <div
                className={`flex h-16 w-16 items-center justify-center rounded-2xl border ${
                  successType === 'VERIFIED'
                    ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-400'
                    : 'border-amber-400/30 bg-amber-400/10 text-amber-400'
                }`}
              >
                <CheckCircle className="h-8 w-8" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl font-bold text-white">
                  {successType === 'VERIFIED' ? 'Transaction Verified' : 'Transaction Questioned'}
                </h3>
                <p className="mx-auto max-w-sm text-sm text-slate-400">
                  {successType === 'VERIFIED'
                    ? 'This receipt has been verified and reconciled for Night Audit.'
                    : 'This receipt has been flagged for Finance & Management follow-up.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleContinue}
                className="w-full max-w-xs rounded-xl bg-[#E5C17B] px-6 py-3 text-sm font-bold text-[#09090B] transition hover:bg-[#F3DDA8]"
              >
                {unverifiedTransactions.length > 0
                  ? `Continue to Next (${unverifiedTransactions.length} left)`
                  : 'Complete Verification'}
              </button>
            </div>
          ) : (
            <div className="space-y-4 p-6">
              <AuditModalCallout tone="amber">
                Questioning this receipt flags it as an outstanding financial exception for Finance &amp; Management review.
              </AuditModalCallout>

              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Reason / Observation (Required)
                </Label>
                <Textarea
                  placeholder="e.g., Bank reference does not match receipt, settlement amount differs..."
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    if (error) setError(null);
                  }}
                  rows={4}
                  className="resize-none border-white/[0.1] bg-black/30 text-white focus-visible:ring-amber-400/30"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-3 border-t border-white/[0.06] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('VIEW');
                  }}
                  disabled={isSubmitting}
                  className="flex-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/[0.1]"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => handleVerify('QUESTIONED')}
                  disabled={isSubmitting || !notes.trim()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Submit Question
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
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden border-white/[0.08] p-0 shadow-[0_40px_120px_rgba(0,0,0,0.8)] sm:max-w-[640px]"
        style={{ background: '#0D0E12', color: '#F8F6F0' }}
      >
        {content}
      </DialogContent>
    </Dialog>
  );
}
