'use client';

import { useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle, HelpCircle, Loader2, Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { AuditModalCallout, AuditModalField, AuditModalHeader } from './audit-modal-shell';

interface ComplimentaryRecord {
  id?: string;
  reservationRoomId?: string;
  status?: string;
  isMissingApproval?: boolean;
  complType?: string;
  sourceModule?: string;
  complAmount?: number | string;
  grossAmount?: number | string;
  reference?: string;
  reason?: string;
  beneficiaryType?: string;
  guestId?: string;
  settlementType?: string;
  operator?: { firstName?: string; lastName?: string };
  staff?: { firstName?: string; lastName?: string };
  guest?: { firstName?: string; lastName?: string };
  acknowledgedBy?: { firstName?: string; lastName?: string };
  reservationRoom?: {
    room?: { number?: string };
    reservation?: { confirmationNumber?: string };
  };
}

interface ComplimentaryVerificationResolutionProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  records: ComplimentaryRecord[];
  propertyId: string;
  onSuccess: () => void;
  embedded?: boolean;
}

export function ComplimentaryVerificationResolution({
  open,
  onOpenChange,
  records,
  propertyId,
  onSuccess,
  embedded = false,
}: ComplimentaryVerificationResolutionProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'VIEW' | 'QUESTION' | 'SUCCESS'>('VIEW');
  const [successType, setSuccessType] = useState<'VERIFIED' | 'REVERSED' | null>(null);
  const [resolvedKeys, setResolvedKeys] = useState<Set<string>>(new Set());

  const getRecordKey = (item: ComplimentaryRecord) =>
    item.id || item.reservationRoomId || item.reference || '';

  const unverifiedRecords =
    records?.filter(
      (t) =>
        (t.status === 'PENDING_NIGHT_AUDIT' || t.status === 'UNRESOLVED') &&
        !resolvedKeys.has(getRecordKey(t)),
    ) || [];

  const handleClose = () => {
    setNotes('');
    setError(null);
    setMode('VIEW');
    setSuccessType(null);
    setCurrentIndex(0);
    onOpenChange(false);
  };

  const handleContinue = () => {
    setNotes('');
    setError(null);
    setSuccessType(null);
    setMode('VIEW');
    setCurrentIndex(0);
    if (unverifiedRecords.length === 0) {
      handleClose();
      onSuccess();
    }
  };

  const record = unverifiedRecords[currentIndex];

  const formatCurrency = (amount: number, currency: string = 'NGN') =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(amount);

  const handleVerify = async (status: 'VERIFIED' | 'REVERSED') => {
    if (!record) return;
    if (status === 'REVERSED' && !notes.trim()) {
      setError('Please provide a reason for rejecting this complimentary transaction.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const isMissingApproval = Boolean(record.isMissingApproval);
      const response = await fetch(
        isMissingApproval
          ? '/api/v1/financial-control/complimentary/reconcile'
          : '/api/v1/financial-control/complimentary',
        {
          method: isMissingApproval ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: isMissingApproval
            ? JSON.stringify({
                propertyId,
                reservationRoomId: record.reservationRoomId,
                decision: status === 'VERIFIED' ? 'APPROVE' : 'REJECT',
                rejectionReason: status === 'REVERSED' ? notes.trim() : undefined,
              })
            : JSON.stringify({
                propertyId,
                id: record.id,
                status,
                rejectionReason: status === 'REVERSED' ? notes.trim() : undefined,
              }),
        }
      );

      if (!response.ok) {
        const txt = await response.text();
        throw new Error(txt || 'Failed to update complimentary verification');
      }

      const key = getRecordKey(record);
      if (key) {
        setResolvedKeys((prev) => new Set(prev).add(key));
      }
      setSuccessType(status);
      setMode('SUCCESS');
      toast.success(
        status === 'VERIFIED'
          ? 'Complimentary record verified'
          : 'Complimentary record rejected and voided'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setIsSubmitting(false);
    }
  };

  const content = (
    <div className="flex flex-col overflow-hidden bg-[#0D0E12] text-[#F8F6F0]">
      {unverifiedRecords.length === 0 && mode === 'VIEW' ? (
        <>
          <AuditModalHeader
            icon={CheckCircle}
            kicker="Financial Controls"
            title="All Complimentary Records Verified"
            description="No pending complimentary approvals remain."
            tone="emerald"
            onClose={handleClose}
          />
          <div className="flex flex-col items-center justify-center space-y-4 px-6 py-10 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-400/10">
              <CheckCircle className="h-7 w-7 text-emerald-400" />
            </div>
            <p className="text-sm text-slate-300">All complimentary transactions have been audited.</p>
            <button
              type="button"
              onClick={() => {
                handleClose();
                onSuccess();
              }}
              className="rounded-xl border border-white/[0.1] bg-white/[0.05] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/[0.1]"
            >
              Return to Audit
            </button>
          </div>
        </>
      ) : (
        <>
          <AuditModalHeader
            icon={Receipt}
            kicker="Financial Controls"
            title="Verify Complimentary Record"
            description="Confirm authorization and beneficiary evidence before closing the business date."
            tone="indigo"
            badge={
              unverifiedRecords.length > 0 ? (
                <span className="rounded-full border border-[#E5C17B]/35 bg-[#E5C17B]/12 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[#F3DDA8]">
                  {currentIndex + 1} of {unverifiedRecords.length + currentIndex}
                </span>
              ) : null
            }
            onClose={handleClose}
          />

          <div className="p-6">
            {mode === 'SUCCESS' ? (
              <div className="flex flex-col items-center justify-center space-y-4 py-6 text-center">
                <div
                  className={`flex h-16 w-16 items-center justify-center rounded-2xl border ${
                    successType === 'VERIFIED'
                      ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-400'
                      : 'border-amber-400/30 bg-amber-400/10 text-amber-400'
                  }`}
                >
                  {successType === 'VERIFIED' ? (
                    <CheckCircle className="h-8 w-8" />
                  ) : (
                    <HelpCircle className="h-8 w-8" />
                  )}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    {successType === 'VERIFIED' ? 'Verified Successfully' : 'Rejected and Voided'}
                  </h3>
                  <p className="mt-1 text-sm text-slate-400">
                    {unverifiedRecords.length > 0
                      ? `${unverifiedRecords.length} remaining to review`
                      : 'All complimentary records processed'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleContinue}
                  className="mt-2 w-full max-w-xs rounded-xl bg-[#E5C17B] px-5 py-2.5 text-sm font-bold text-[#09090B] transition hover:bg-[#F3DDA8]"
                >
                  {unverifiedRecords.length > 0 ? 'Review Next Record' : 'Return to Audit'}
                </button>
              </div>
            ) : (
              record && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] px-5 py-4">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E5C17B]">
                        {record.complType} · {record.sourceModule}
                      </p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
                        {formatCurrency(Number(record.complAmount))}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-wider text-slate-500">Reference</p>
                      <p className="mt-0.5 font-mono text-xs text-slate-200">{record.reference}</p>
                    </div>
                  </div>

                  {record.isMissingApproval && (
                    <AuditModalCallout tone="rose">
                      This reservation is marked complimentary, but its original approval record is missing. Approving creates the missing audit record; rejecting restores the normal room charge.
                    </AuditModalCallout>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    {record.reservationRoom?.room?.number && (
                      <AuditModalField
                        label="Room / Confirmation"
                        value={`${record.reservationRoom.room.number} · ${record.reservationRoom.reservation?.confirmationNumber || '—'}`}
                      />
                    )}
                    <AuditModalField label="Gross Amount" value={formatCurrency(Number(record.grossAmount))} mono />
                    <AuditModalField label="Reason" value={record.reason || '—'} />
                    <AuditModalField
                      label="Operator"
                      value={record.operator?.firstName ? `${record.operator.firstName} ${record.operator.lastName}` : 'Unknown'}
                    />
                    <AuditModalField
                      label="Beneficiary"
                      value={
                        record.beneficiaryType === 'STAFF'
                          ? record.staff?.firstName
                            ? `${record.staff.firstName} ${record.staff.lastName} · Staff`
                            : 'Unknown staff beneficiary'
                          : record.guest?.firstName
                          ? `${record.guest.firstName} ${record.guest.lastName} · Guest`
                          : record.guestId
                          ? `Guest · ${record.guestId}`
                          : 'Guest beneficiary'
                      }
                    />
                    <AuditModalField
                      label="Acknowledged By"
                      value={
                        record.acknowledgedBy?.firstName
                          ? `${record.acknowledgedBy.firstName} ${record.acknowledgedBy.lastName}`
                          : 'Not recorded'
                      }
                    />
                    <AuditModalField
                      label="Settlement"
                      value={
                        record.settlementType === 'STAFF_PAY_LATER'
                          ? 'Staff receivable · Pay later'
                          : 'Duty Manager · Free benefit'
                      }
                    />
                  </div>

                  {error && (
                    <div className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-xs text-rose-200">
                      {error}
                    </div>
                  )}

                  {mode === 'VIEW' ? (
                    <div className="flex gap-3 border-t border-white/[0.06] pt-4">
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setMode('QUESTION');
                        }}
                        className="flex-1 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-2.5 text-sm font-bold text-rose-300 transition hover:bg-rose-400/20"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerify('VERIFIED')}
                        disabled={isSubmitting}
                        className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                      >
                        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                        Verify Record
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4 border-t border-white/[0.08] pt-4">
                      <div className="space-y-2">
                        <Label htmlFor="comp-notes" className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-300">
                          <HelpCircle className="h-3.5 w-3.5" />
                          Reason for Rejection
                        </Label>
                        <Textarea
                          id="comp-notes"
                          placeholder="Explain why this complimentary transaction is being rejected..."
                          value={notes}
                          onChange={(e) => {
                            setNotes(e.target.value);
                            if (error) setError(null);
                          }}
                          className="resize-none border-rose-400/25 bg-rose-400/[0.03] text-white focus-visible:ring-rose-400/30"
                          rows={3}
                          autoFocus
                        />
                        <p className="text-[11px] text-slate-400">
                          {record.isMissingApproval
                            ? 'This restores the normal room charge and records the rejection for audit.'
                            : 'This rejects the request and voids any linked pending POS order without creating accounting postings.'}
                        </p>
                      </div>
                      <div className="flex gap-3">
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
                          onClick={() => handleVerify('REVERSED')}
                          disabled={isSubmitting || !notes.trim()}
                          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-rose-400 disabled:opacity-50"
                        >
                          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                          Reject Record
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <Dialog open={open} onOpenChange={(val) => !val && handleClose()}>
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden border-white/[0.08] p-0 shadow-[0_40px_120px_rgba(0,0,0,0.8)] sm:max-w-[540px]"
        style={{ background: '#0D0E12', color: '#F8F6F0' }}
      >
        {content}
      </DialogContent>
    </Dialog>
  );
}
