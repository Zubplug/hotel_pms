"use client";

import React, { useMemo, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  BedDouble,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  KeyRound,
  Loader2,
  Percent,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { FolioDetailView } from '@/components/finance/FolioDetailView';
import {
  AuditModalCallout,
  AuditModalField,
  AuditModalHeader,
} from './audit-modal-shell';
import { TransactionVerificationResolution } from './transaction-verification-resolution';
import { ComplimentaryVerificationResolution } from './complimentary-verification-resolution';

type DataRecord = Record<string, unknown>;

export type ResolutionAction =
  | { type: 'ARRIVALS'; item: unknown }
  | { type: 'DEPARTURES'; item: unknown }
  | { type: 'ROOM_DISCREPANCY'; item: unknown }
  | { type: 'POS_SESSION'; item: unknown }
  | { type: 'SHIFT_REVIEW'; item: unknown }
  | { type: 'POS_ORDER'; item: unknown }
  | { type: 'FRONTDESK_SHIFT'; item: unknown }
  | { type: 'FOLIO_PREVIEW'; item: unknown }
  | { type: 'ROOM_CHARGES_PREVIEW'; item: unknown }
  | { type: 'SYNC_CONFLICT'; item: unknown }
  | { type: 'TRANSACTION_VERIFICATION'; item: unknown }
  | { type: 'DISCOUNT_APPROVAL'; item: unknown }
  | { type: 'COMPLIMENTARY_VERIFICATION'; item: unknown }
  | { type: 'CHECKIN_BYPASS'; item: unknown }
  | { type: 'CASH_HANDOVER'; item: unknown }
  | { type: 'CASH_DROP'; item: unknown }
  | { type: 'PAYMENT_CORRECTION'; item: unknown }
  | { type: 'CITY_LEDGER_APPROVAL'; item: unknown }
  | { type: 'GUEST_FOLIO_TRANSFER_APPROVAL'; item: unknown }
  | { type: 'GUEST_CREDIT_APPLICATION_APPROVAL'; item: unknown }
  | { type: 'REINSTATEMENT_APPROVAL'; item: unknown }
  | { type: 'EMERGENCY_FRONTDESK_OPERATION'; item: unknown }
  | { type: 'EVENT_INVOICE_REVIEW'; item: unknown }
  | null;

interface Props {
  action: ResolutionAction;
  onClose: () => void;
  onSuccess: () => void;
}

interface SubModalProps {
  item: DataRecord;
  onSuccess: () => void;
  onClose: () => void;
}

function rec(value: unknown): DataRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as DataRecord)
    : {};
}

function arr(value: unknown): DataRecord[] {
  return Array.isArray(value) ? value.map(rec) : [];
}

function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function formatMoney(value: unknown, currency = 'NGN', maximumFractionDigits = 2): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: currency || 'NGN',
    maximumFractionDigits,
  }).format(num(value, 0));
}

function extractError(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (cause && typeof cause === 'object' && 'message' in cause) {
    const msg = (cause as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}

function extractApiError(body: unknown, fallback: string): string {
  const obj = rec(body);
  const nested = rec(obj.error);
  if (typeof nested.message === 'string' && nested.message) return nested.message;
  if (typeof obj.error === 'string' && obj.error) return obj.error;
  if (typeof obj.message === 'string' && obj.message) return obj.message;
  return fallback;
}

function ModalErrorBanner({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
      <span>{error}</span>
    </div>
  );
}

function ModalNoteInput({
  label,
  hint,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="block space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        <span>{label}</span>
        {hint && <span className="font-normal normal-case tracking-normal text-slate-500">{hint}</span>}
      </div>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-24 w-full rounded-xl border border-white/[0.1] bg-[#04070f] p-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/15"
        placeholder={placeholder}
      />
    </label>
  );
}

function ModalFooterBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-white/[0.08] bg-white/[0.02] px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
      {children}
    </div>
  );
}

export function ResolutionManager({ action, onClose, onSuccess }: Props) {
  if (!action) return null;

  const isWidePreview = action.type === 'FOLIO_PREVIEW' || action.type === 'ROOM_CHARGES_PREVIEW';
  const isVerification =
    action.type === 'TRANSACTION_VERIFICATION' || action.type === 'COMPLIMENTARY_VERIFICATION';
  const item = rec(action.item);

  const dialogClass =
    action.type === 'FOLIO_PREVIEW'
      ? 'sm:max-w-4xl max-h-[90vh] overflow-y-auto p-0 border-0 bg-transparent shadow-none'
      : action.type === 'ROOM_CHARGES_PREVIEW'
        ? 'sm:max-w-5xl max-h-[90vh] flex flex-col overflow-hidden p-0 border-white/[0.09] bg-[#0D0E12] text-[#F8F6F0] shadow-[0_40px_120px_rgba(0,0,0,0.85)] rounded-2xl'
        : isVerification
          ? 'sm:max-w-[600px] max-h-[90vh] flex flex-col overflow-hidden p-0 border-white/[0.09] bg-[#0D0E12] text-[#F8F6F0] shadow-[0_40px_120px_rgba(0,0,0,0.85)] rounded-2xl'
          : 'sm:max-w-[540px] max-h-[90vh] flex flex-col overflow-hidden p-0 border-white/[0.09] bg-[#0D0E12] text-[#F8F6F0] shadow-[0_40px_120px_rgba(0,0,0,0.85)] rounded-2xl';

  return (
    <Dialog open={!!action} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={dialogClass} showCloseButton={false}>
        <div className={isWidePreview ? undefined : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>
          {action.type === 'ARRIVALS' && <ArrivalResolution item={item} onClose={onClose} />}
          {action.type === 'DEPARTURES' && <DepartureResolution item={item} onClose={onClose} />}
          {action.type === 'ROOM_DISCREPANCY' && (
            <RoomDiscrepancyResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'POS_SESSION' && <CashierShiftActionNotice type="POS" onClose={onClose} />}
          {action.type === 'SHIFT_REVIEW' && (
            <ShiftReviewResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'POS_ORDER' && (
            <PosOrderVoidResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'FRONTDESK_SHIFT' && (
            <CashierShiftActionNotice type="FRONT_DESK" onClose={onClose} />
          )}
          {action.type === 'FOLIO_PREVIEW' && <FolioPreview item={item} onClose={onClose} />}
          {action.type === 'ROOM_CHARGES_PREVIEW' && (
            <RoomChargesPreview item={item} onClose={onClose} />
          )}
          {action.type === 'SYNC_CONFLICT' && (
            <FinancialSyncResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'TRANSACTION_VERIFICATION' && (
            <TransactionVerificationResolution
              embedded
              propertyId={str(item.propertyId)}
              transactions={
                (Array.isArray(item.unverifiedTransactions)
                  ? item.unverifiedTransactions
                  : []) as React.ComponentProps<
                  typeof TransactionVerificationResolution
                >['transactions']
              }
              onOpenChange={(open) => !open && onClose()}
              onSuccess={onSuccess}
              open={true}
            />
          )}
          {action.type === 'DISCOUNT_APPROVAL' && (
            <DiscountApprovalResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'COMPLIMENTARY_VERIFICATION' && (
            <ComplimentaryVerificationResolution
              embedded
              propertyId={str(item.propertyId)}
              records={
                (Array.isArray(item.records) ? item.records : []) as React.ComponentProps<
                  typeof ComplimentaryVerificationResolution
                >['records']
              }
              onOpenChange={(open) => !open && onClose()}
              open={true}
              onSuccess={onSuccess}
            />
          )}
          {action.type === 'CHECKIN_BYPASS' && (
            <CheckinBypassResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'CASH_HANDOVER' && (
            <CashHandoverResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'CASH_DROP' && <CashDropNotice item={item} onClose={onClose} />}
          {action.type === 'PAYMENT_CORRECTION' && (
            <PaymentCorrectionResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'CITY_LEDGER_APPROVAL' && (
            <CityLedgerApprovalResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'GUEST_FOLIO_TRANSFER_APPROVAL' && (
            <GuestFolioTransferApprovalResolution
              item={item}
              onSuccess={onSuccess}
              onClose={onClose}
            />
          )}
          {action.type === 'GUEST_CREDIT_APPLICATION_APPROVAL' && (
            <GuestCreditApplicationApprovalResolution
              item={item}
              onSuccess={onSuccess}
              onClose={onClose}
            />
          )}
          {action.type === 'REINSTATEMENT_APPROVAL' && (
            <ReinstatementApprovalResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'EMERGENCY_FRONTDESK_OPERATION' && (
            <EmergencyFrontdeskResolution item={item} onSuccess={onSuccess} onClose={onClose} />
          )}
          {action.type === 'EVENT_INVOICE_REVIEW' && (
            <EventInvoiceReview item={item} onClose={onClose} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EmergencyFrontdeskResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opType = str(item.operationType);
  const status = str(item.status);

  const decide = async (
    decision: 'APPROVE' | 'REJECT' | 'CONFIRM_CHECKOUT' | 'REQUEST_REOPEN' | 'AUTHORIZE_REOPEN',
  ) => {
    if (['REJECT', 'REQUEST_REOPEN'].includes(decision) && reason.trim().length < 10) {
      setError('Enter a rejection reason of at least 10 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/v1/night-audit/emergency-frontdesk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: str(item.propertyId),
          operationId: str(item.id),
          decision,
          reason: reason.trim(),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractApiError(body, 'Unable to record decision'));
      toast.success(
        decision === 'APPROVE' || decision === 'CONFIRM_CHECKOUT'
          ? 'Physical card action released'
          : decision === 'REQUEST_REOPEN'
            ? 'Reopen request sent for authorised correction'
            : decision === 'AUTHORIZE_REOPEN'
              ? 'Reservation reopened; financial correction remains with Finance'
              : 'Emergency operation rejected and recorded',
      );
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to record decision'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={KeyRound}
        tone="amber"
        kicker="Emergency Override Control"
        title={`Review Emergency ${opType === 'CHECK_IN' ? 'Check-in' : 'Checkout'}`}
        description="The cloud operation is recorded. Decide whether the physical key card action may proceed."
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="grid grid-cols-2 gap-3">
          <AuditModalField
            label="Operation ID"
            value={str(item.id, '—').slice(0, 8)}
            mono
            tone="amber"
          />
          <AuditModalField
            label="Status"
            value={status ? status.replaceAll('_', ' ') : 'PENDING'}
          />
        </div>
        <AuditModalCallout tone={opType === 'CHECK_OUT' ? 'amber' : 'indigo'}>
          <p className="font-semibold text-white">Operator Reason</p>
          <p className="mt-1 text-slate-300">{str(item.reason, 'No reason recorded.')}</p>
          {opType === 'CHECK_OUT' && (
            <p className="mt-2 border-t border-amber-400/20 pt-2 text-amber-200">
              Posted folio and accounting entries remain immutable. Confirm checkout or request an
              authorised reopen for correction.
            </p>
          )}
        </AuditModalCallout>
        <ModalNoteInput
          label="Decision notes"
          hint="Required when rejecting"
          value={reason}
          onChange={setReason}
          placeholder="Document your operational verification and decision..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        {status === 'REOPEN_REQUESTED' ? (
          <span className="text-xs text-slate-400">
            Reopen requested — awaiting Accounting Approval Center.
          </span>
        ) : status === 'REJECTED_MANUAL_REVIEW' ? (
          <>
            <Button
              variant="outline"
              className="border-amber-400/30 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20"
              onClick={() => void decide('REQUEST_REOPEN')}
              disabled={loading}
            >
              Request authorised reopen
            </Button>
            <Button
              className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              onClick={() => void decide('CONFIRM_CHECKOUT')}
              disabled={loading}
            >
              Confirm checkout &amp; release revocation
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
              onClick={() => void decide('REJECT')}
              disabled={loading}
            >
              Reject
            </Button>
            <Button
              className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              onClick={() => void decide('APPROVE')}
              disabled={loading}
            >
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Approve &amp; release
            </Button>
          </>
        )}
      </ModalFooterBar>
    </>
  );
}

function GuestCreditApplicationApprovalResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const details = rec(item.details);
  const currency = str(item.currency, 'NGN');

  const decide = async (decision: 'approve' | 'reject') => {
    if (decision === 'reject' && comment.trim().length < 10) {
      setError('Enter a rejection reason of at least 10 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/manager/approvals/${str(item.id)}/${decision}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comment: comment.trim() || 'Approved during Night Audit financial review.',
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractApiError(body, 'Unable to record decision'));
      toast.success(
        decision === 'approve'
          ? 'Guest credit applied to folio'
          : 'Guest-credit application rejected',
      );
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to record decision'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={Receipt}
        tone="rose"
        kicker="Guest Refunds Payable"
        title="Review Guest-Credit Application"
        description="Approval allocates the selected credit to the receiving folio and posts the balanced AR journal atomically."
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField
            label="Source Guest"
            value={str(details.sourceGuestId, 'Guest credit')}
          />
          <AuditModalField
            label="Receiving Folio"
            value={str(details.targetFolioId, '—')}
            mono
          />
          <AuditModalField
            label="Credit Amount"
            value={formatMoney(item.amount, currency)}
            tone="rose"
          />
          <AuditModalField label="Reason" value={str(item.reason, '—')} />
        </div>
        <AuditModalCallout tone="indigo">
          Rejecting leaves the credit untouched. Approving does not create a cashier payment or
          refund; it applies the existing property credit to the selected folio.
        </AuditModalCallout>
        <ModalNoteInput
          label="Decision note"
          hint="Required when rejecting (min 10 chars)"
          value={comment}
          onChange={setComment}
          placeholder="Optional approval note; required when rejecting..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Leave unresolved
        </Button>
        <Button
          variant="outline"
          onClick={() => void decide('reject')}
          disabled={loading || comment.trim().length < 10}
          className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
        >
          Reject
        </Button>
        <Button
          onClick={() => void decide('approve')}
          disabled={loading}
          className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Approve &amp; apply
        </Button>
      </ModalFooterBar>
    </>
  );
}

function EventInvoiceReview({ item, onClose }: { item: DataRecord; onClose: () => void }) {
  const eventObj = rec(item.event);
  const corpFromEvent = rec(eventObj.corporateAccount);
  const leaseSchedule = rec(item.leaseBillingSchedule);
  const leaseContract = rec(leaseSchedule.leaseContract);
  const corpFromLease = rec(leaseContract.corporateAccount);
  const eventName =
    str(eventObj.name) ||
    str(corpFromEvent.name) ||
    str(corpFromLease.name) ||
    'Event/Hall invoice';
  const currency = str(item.currency, 'NGN');
  const lines = arr(item.items);

  return (
    <>
      <AuditModalHeader
        icon={CreditCard}
        tone="cyan"
        kicker="Read-Only Audit Evidence"
        title="Event / Hall Invoice Review"
        description="Read-only invoice evidence for Night Audit review. Approval and issuance remain in the event billing workflow."
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm text-slate-300">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField label="Event / Customer" value={eventName} />
          <AuditModalField
            label="Workflow Status"
            value={str(item.workflowStatus, 'DRAFT').replaceAll('_', ' ')}
          />
          <AuditModalField
            label="Invoice Status"
            value={str(item.status, 'UNPAID').replaceAll('_', ' ')}
            tone="cyan"
          />
          <AuditModalField
            label="Service Date"
            value={
              eventObj.startDate
                ? new Date(str(eventObj.startDate)).toLocaleDateString('en-NG')
                : leaseSchedule.dueDate
                  ? new Date(str(leaseSchedule.dueDate)).toLocaleDateString('en-NG')
                  : '—'
            }
          />
          <AuditModalField label="Invoice Total" value={formatMoney(item.totalAmount, currency)} />
          <AuditModalField
            label="Paid Amount"
            value={formatMoney(item.paidAmount, currency)}
            tone="emerald"
          />
        </div>
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.025]">
          <div className="border-b border-white/[0.08] px-4 py-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Invoice Line Items ({lines.length})
            </p>
          </div>
          <div className="max-h-56 divide-y divide-white/[0.06] overflow-y-auto">
            {lines.map((line) => (
              <div
                key={str(line.id, str(line.description))}
                className="flex items-start justify-between gap-4 px-4 py-3"
              >
                <div>
                  <p className="font-medium text-slate-200">
                    {str(line.description, 'Invoice item')}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {str(line.category, 'OTHER')} · {num(line.quantity, 1)} ×{' '}
                    {formatMoney(line.unitPrice, currency)}
                  </p>
                </div>
                <p className="font-semibold tabular-nums text-white">
                  {formatMoney(line.totalPrice, currency)}
                </p>
              </div>
            ))}
            {!lines.length && (
              <p className="px-4 py-5 text-center text-xs text-slate-500">
                No invoice line items recorded.
              </p>
            )}
          </div>
        </div>
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Close review
        </Button>
      </ModalFooterBar>
    </>
  );
}

function CashierShiftActionNotice({
  type,
  onClose,
}: {
  type: 'POS' | 'FRONT_DESK';
  onClose: () => void;
}) {
  const label = type === 'POS' ? 'POS session' : 'Front Desk shift';
  return (
    <>
      <AuditModalHeader
        icon={ShieldAlert}
        tone="rose"
        kicker="Separation of Duties"
        title="Cashier Action Required"
        description={`${label} is still open and has not been submitted for independent review.`}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <AuditModalCallout tone="rose">
          <p className="font-semibold text-white">
            Night Audit cannot close this {type === 'POS' ? 'session' : 'shift'}.
          </p>
          <p className="mt-1.5 text-rose-100/80">
            The responsible cashier must complete operational work, close the{' '}
            {type === 'POS' ? 'POS session' : 'Front Desk shift'}, and submit it. Once submitted, it
            appears here for independent review and approval.
          </p>
        </AuditModalCallout>
        <AuditModalCallout tone="cyan">
          After submission, Night Audit reviews the cash declaration and variance, returns it for
          correction if needed, or approves it. Approval never alters cashier operations.
        </AuditModalCallout>
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Close review
        </Button>
      </ModalFooterBar>
    </>
  );
}

function ReinstatementApprovalResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const details = rec(item.details);

  const decide = async (decision: 'approve' | 'reject') => {
    if (decision === 'reject' && comment.trim().length < 10) {
      setError('Enter a rejection reason of at least 10 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/manager/approvals/${str(item.id)}/${decision}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment: comment.trim() }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(extractApiError(body, 'Unable to record reinstatement decision'));
      }
      toast.success(
        decision === 'approve'
          ? 'Reservation reinstated and approval applied.'
          : 'Reinstatement request rejected.',
      );
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to record reinstatement decision'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={CalendarClock}
        tone="cyan"
        kicker="No-Show Reinstatement"
        title="Review Reservation Reinstatement"
        description="Approve to apply the updated arrival date, or reject to keep the reservation as NO_SHOW. No room charge is posted automatically."
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField label="Guest" value={str(details.guestName, 'Guest')} />
          <AuditModalField
            label="Confirmation"
            value={str(details.confirmationNumber, 'Reservation')}
            mono
            tone="cyan"
          />
          <AuditModalField
            label="Original Arrival"
            value={
              details.oldCheckIn ? format(new Date(str(details.oldCheckIn)), 'dd MMM yyyy') : '—'
            }
          />
          <AuditModalField label="New Arrival" value={str(details.newCheckIn, '—')} />
          <AuditModalField
            label="New Departure"
            value={
              details.newCheckOut ? format(new Date(str(details.newCheckOut)), 'dd MMM yyyy') : '—'
            }
          />
          <AuditModalField label="Request Reason" value={str(item.reason, 'No reason provided.')} />
        </div>
        <ModalNoteInput
          label="Decision note"
          hint="Optional on approve · min 10 chars on reject"
          value={comment}
          onChange={setComment}
          placeholder="Optional approval note; required when rejecting..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          variant="outline"
          className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
          onClick={() => void decide('reject')}
          disabled={loading}
        >
          Reject
        </Button>
        <Button
          className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
          onClick={() => void decide('approve')}
          disabled={loading}
        >
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Applying…
            </>
          ) : (
            'Approve & reinstate'
          )}
        </Button>
      </ModalFooterBar>
    </>
  );
}

function CityLedgerApprovalResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const details = rec(item.details);
  const currency = str(item.currency, 'NGN');
  const amount = formatMoney(item.amount ?? details.requestedBalance, currency);
  const roomNumbers = Array.isArray(details.roomNumbers) ? details.roomNumbers : [];

  const approveAndPost = async () => {
    setLoading(true);
    setError(null);
    try {
      let approvalId = str(item.id);
      if (str(item.status) === 'PENDING') {
        const approvalResponse = await fetch(`/api/manager/approvals/${approvalId}/approve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            comment: comment.trim() || 'Approved during Night Audit financial review.',
          }),
        });
        const approvalBody = await approvalResponse.json().catch(() => ({}));
        if (!approvalResponse.ok) {
          throw new Error(extractApiError(approvalBody, 'Unable to approve City Ledger request'));
        }
        const approvedObj = rec(rec(approvalBody.data).approval);
        approvalId = str(approvedObj.id, approvalId);
      }

      const reservationId = str(details.reservationId);
      if (!reservationId) throw new Error('The approval is missing its reservation reference.');
      const executeResponse = await fetch(`/api/v1/reservations/${reservationId}/skipper`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approvalId,
          reason: str(item.reason, 'Approved during Night Audit financial review.'),
        }),
      });
      const executeBody = await executeResponse.json().catch(() => ({}));
      if (!executeResponse.ok) {
        throw new Error(extractApiError(executeBody, 'Unable to post City Ledger transfer'));
      }
      toast.success('City Ledger transfer approved and posted');
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to complete City Ledger approval'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={Building2}
        tone="rose"
        kicker="Accounts Receivable Release"
        title="Review City Ledger Checkout"
        description="This unresolved transfer blocks Night Audit close. Approval posts the outstanding folio to Skipper City Ledger."
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField label="Guest" value={str(details.guestName, 'Guest')} />
          <AuditModalField label="Transfer Amount" value={amount} tone="rose" />
          <AuditModalField
            label="Reservation"
            value={str(details.confirmationNumber) || str(details.reservationId, '—')}
            mono
          />
          <AuditModalField
            label="Rooms"
            value={roomNumbers.length ? `Room ${roomNumbers.join(', ')}` : 'Not recorded'}
          />
        </div>
        <AuditModalCallout tone="rose">
          <span className="font-semibold text-white">Reason:</span>{' '}
          {str(item.reason, 'No reason recorded')}
        </AuditModalCallout>
        <ModalNoteInput
          label="Review note"
          hint="Optional approval comment"
          value={comment}
          onChange={setComment}
          placeholder="Optional approval note..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Leave unresolved
        </Button>
        <Button
          onClick={() => void approveAndPost()}
          disabled={loading}
          className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          {loading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="mr-2 h-4 w-4" />
          )}
          Approve &amp; post City Ledger
        </Button>
      </ModalFooterBar>
    </>
  );
}

function GuestFolioTransferApprovalResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const details = rec(item.details);
  const amount = formatMoney(item.amount, str(item.currency, 'NGN'));

  const decide = async (decision: 'approve' | 'reject') => {
    if (decision === 'reject' && comment.trim().length < 10) {
      setError('Enter a rejection reason of at least 10 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/manager/approvals/${str(item.id)}/${decision}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comment: comment.trim() || 'Approved during Night Audit financial review.',
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(extractApiError(body, 'Unable to record folio transfer decision'));
      }
      toast.success(
        decision === 'approve' ? 'Folio transfer approved and posted' : 'Folio transfer rejected',
      );
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to record decision'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={ArrowLeftRight}
        tone="rose"
        kicker="Inter-Folio Journal Control"
        title="Review Guest Folio Transfer"
        description="Approval posts both folio sides atomically and records a balanced internal AR journal. It does not move cash."
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField
            label="Source Guest"
            value={
              str(details.sourceGuestName) ||
              str(details.sourceConfirmationNumber) ||
              str(details.sourceFolioId, '—')
            }
          />
          <AuditModalField
            label="Target Guest"
            value={
              str(details.targetGuestName) ||
              str(details.targetConfirmationNumber) ||
              str(details.targetFolioId, '—')
            }
          />
          <AuditModalField label="Transfer Amount" value={amount} tone="rose" />
          <AuditModalField label="Reason" value={str(item.reason, '—')} />
        </div>
        <AuditModalCallout tone="indigo">
          The source credit reduces by {amount}; the target folio receives the same amount as an
          internal folio payment. Cashier totals and external payment balances remain unchanged.
        </AuditModalCallout>
        <ModalNoteInput
          label="Decision note"
          hint="Required when rejecting (min 10 chars)"
          value={comment}
          onChange={setComment}
          placeholder="Required when rejecting..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Leave unresolved
        </Button>
        <Button
          variant="outline"
          onClick={() => void decide('reject')}
          disabled={loading || comment.trim().length < 10}
          className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
        >
          Reject
        </Button>
        <Button
          onClick={() => void decide('approve')}
          disabled={loading}
          className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          {loading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="mr-2 h-4 w-4" />
          )}
          Approve &amp; post
        </Button>
      </ModalFooterBar>
    </>
  );
}

function PaymentCorrectionResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [decisionNote, setDecisionNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const originalPayment = rec(item.originalPayment);
  const reservation = rec(originalPayment.reservation);
  const guest = rec(reservation.primaryGuest);
  const guestName =
    `${str(guest.firstName)} ${str(guest.lastName)}`.trim() || 'Guest';
  const resRooms = arr(reservation.reservationRooms);
  const room = str(rec(resRooms[0]?.room).number, '—');
  const currency = str(item.currency, 'NGN');

  const decide = async (decision: 'APPROVE' | 'REJECT') => {
    if (decision === 'REJECT' && decisionNote.trim().length < 10) {
      setError('Enter a rejection reason of at least 10 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // The correction endpoint resolves the PATCH target by correction ID;
      // the original payment ID is retained in the payload for audit context.
      const response = await fetch(`/api/v1/frontdesk/payments/${str(item.id)}/correction`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reason: decisionNote.trim() }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(extractApiError(body, 'Unable to record payment correction decision'));
      }
      toast.success(
        decision === 'APPROVE'
          ? 'Payment correction approved and posted'
          : 'Payment correction rejected',
      );
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to record payment correction decision'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={CreditCard}
        tone="rose"
        kicker="Independent Tender Review"
        title="Payment Correction Review"
        description="This correction is blocking Night Audit until an independent reviewer records a decision."
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm text-slate-300">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <AuditModalField label="Guest" value={guestName} />
          <AuditModalField label="Room" value={room} />
          <AuditModalField label="Original" value={formatMoney(item.amount, currency)} />
          <AuditModalField
            label="Corrected"
            value={formatMoney(item.correctedAmount, currency)}
            tone="rose"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField
            label="Method Change"
            value={`${str(item.originalMethod, '—').replaceAll('_', ' ')} → ${str(item.correctedMethod, '—').replaceAll('_', ' ')}`}
            tone="rose"
          />
          <AuditModalField
            label="Receipt / Conf"
            value={
              str(originalPayment.reference) ||
              str(reservation.confirmationNumber) ||
              '—'
            }
            mono
          />
        </div>
        <AuditModalCallout tone="rose">
          <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300/80">
            Requester&apos;s Reason
          </p>
          <p className="mt-1 whitespace-pre-wrap text-slate-100">{str(item.reason, '—')}</p>
        </AuditModalCallout>
        <ModalNoteInput
          label="Decision note"
          hint="Required when rejecting (min 10 chars)"
          value={decisionNote}
          onChange={setDecisionNote}
          placeholder="Record your approval note or explain the rejection..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          onClick={() => void decide('REJECT')}
          disabled={loading || decisionNote.trim().length < 10}
          variant="outline"
          className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
        >
          Reject correction
        </Button>
        <Button
          onClick={() => void decide('APPROVE')}
          disabled={loading}
          className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          {loading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="mr-2 h-4 w-4" />
          )}
          Approve &amp; post correction
        </Button>
      </ModalFooterBar>
    </>
  );
}

function PosOrderVoidResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const voidOrder = async () => {
    if (!confirmed) {
      setError('Confirm that you investigated the order before voiding it.');
      return;
    }
    if (reason.trim().length < 5) {
      setError('Enter a reason of at least 5 characters.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/night-audit/resolve/void-pos-order/${str(item.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: str(item.propertyId),
          reason: reason.trim(),
          investigationConfirmed: true,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractApiError(body, 'Unable to void order'));
      toast.success(`Order #${str(item.orderNumber)} voided and recorded`);
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to void order'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={ShieldAlert}
        tone="amber"
        kicker="POS Exception Control"
        title="Investigate Before Voiding"
        description={`Order #${str(item.orderNumber, '—')} · ${str(item.outletName, 'POS order')}`}
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm text-slate-300">
        <AuditModalCallout tone="amber">
          Verify the table, guest, waiter, items, payment status, and physical check before voiding.
          Voiding removes the order from the close blocker and is permanently logged.
        </AuditModalCallout>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5 text-xs leading-5 transition hover:border-amber-400/30">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-amber-400"
          />
          <span className="text-slate-200">
            I investigated this order and confirm that voiding it is appropriate.
          </span>
        </label>
        <ModalNoteInput
          label="Investigation findings & void reason"
          hint="Min 5 characters"
          value={reason}
          onChange={setReason}
          placeholder="Describe your outlet verification and why this open order should be voided..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          onClick={() => void voidOrder()}
          disabled={loading || !confirmed || reason.trim().length < 5}
          className="bg-amber-500 text-slate-950 hover:bg-amber-400"
        >
          {loading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <AlertTriangle className="mr-2 h-4 w-4" />
          )}
          {loading ? 'Voiding…' : 'Confirm void'}
        </Button>
      </ModalFooterBar>
    </>
  );
}

function ShiftReviewResolution({ item, onSuccess, onClose }: SubModalProps) {
  const variance = num(item.variance, 0);
  const hasVariance = Math.abs(variance) > 0.01;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [reasonCode, setReasonCode] = useState('CASH_COUNTING_ERROR');
  const [showVariance, setShowVariance] = useState(hasVariance);
  const isInReview = str(item.controlStatus) === 'UNDER_REVIEW';

  const postDecision = async (decision: 'APPROVED' | 'APPROVED_WITH_VARIANCE' | 'REJECTED') => {
    if (decision === 'APPROVED_WITH_VARIANCE' && notes.trim().length < 5) {
      setError('Enter a clear reason before approving a variance.');
      return;
    }
    if (decision === 'REJECTED' && notes.trim().length < 5) {
      setError('Explain what the cashier must correct before returning this shift.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const shiftId = str(item.id);
      if (!isInReview) {
        const start = await fetch(`/api/v1/financial-control/shifts/${shiftId}/start-review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: item.type }),
        });
        const startBody = await start.json().catch(() => ({}));
        if (!start.ok) throw new Error(extractApiError(startBody, 'Unable to start shift review'));
      }
      const response = await fetch(`/api/v1/reports/shift/${shiftId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          notes: notes.trim(),
          reasonCode: decision === 'APPROVED_WITH_VARIANCE' ? reasonCode : undefined,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractApiError(body, 'Unable to record shift decision'));
      toast.success(
        decision === 'REJECTED'
          ? 'Shift returned to cashier'
          : decision === 'APPROVED_WITH_VARIANCE'
            ? 'Shift approved with variance'
            : 'Shift approved',
      );
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to record shift decision'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={ShieldAlert}
        tone="violet"
        kicker="Cashier Accountability"
        title="Independent Shift Review"
        description={`${str(item.displayName, 'Shift')} · submitted by ${str(item.operatorName, 'Operator')}`}
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm text-slate-300">
        <div className="grid grid-cols-3 gap-2.5">
          <AuditModalField
            label="Expected"
            value={formatMoney(item.expectedCash)}
            mono
          />
          <AuditModalField
            label="Declared"
            value={formatMoney(item.declaredCash)}
            mono
          />
          <AuditModalField
            label="Variance"
            value={formatMoney(variance)}
            mono
            tone={hasVariance ? 'amber' : 'emerald'}
          />
        </div>
        <AuditModalCallout tone="cyan">
          Approval records your independent review and releases the shift for Night Audit. It does
          not close, reopen, or alter the cashier&apos;s operational shift.
        </AuditModalCallout>
        {hasVariance && (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-3.5 py-2.5 text-xs text-amber-200">
            <input
              type="checkbox"
              checked={showVariance}
              onChange={(event) => setShowVariance(event.target.checked)}
              className="h-4 w-4 accent-amber-400"
            />
            <span>I have reviewed the variance and want to record an approved variance decision.</span>
          </label>
        )}
        {showVariance && hasVariance && (
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Variance Reason Code
            </label>
            <select
              value={reasonCode}
              onChange={(event) => setReasonCode(event.target.value)}
              className="h-11 w-full rounded-xl border border-white/10 bg-[#0b1326] px-3 text-sm text-slate-100 outline-none focus:border-violet-400/50"
            >
              <option value="CASH_COUNTING_ERROR" className="bg-[#0b1326] text-slate-100">
                Cash counting error
              </option>
              <option value="MISSING_RECEIPT" className="bg-[#0b1326] text-slate-100">
                Missing receipt
              </option>
              <option value="WRONG_CHANGE" className="bg-[#0b1326] text-slate-100">
                Wrong change
              </option>
              <option value="CASH_DROP_ERROR" className="bg-[#0b1326] text-slate-100">
                Cash drop error
              </option>
              <option value="SYSTEM_ERROR" className="bg-[#0b1326] text-slate-100">
                System error
              </option>
              <option value="OTHER" className="bg-[#0b1326] text-slate-100">
                Other
              </option>
            </select>
          </div>
        )}
        <ModalNoteInput
          label="Review notes or correction instructions"
          hint="Min 5 chars for variance or return"
          value={notes}
          onChange={setNotes}
          placeholder="Document cash count verification or explain what the cashier must correct..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          onClick={() => void postDecision('REJECTED')}
          disabled={loading || notes.trim().length < 5}
          variant="outline"
          className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
        >
          Return to cashier
        </Button>
        {hasVariance ? (
          <Button
            onClick={() => void postDecision('APPROVED_WITH_VARIANCE')}
            disabled={loading || !showVariance || notes.trim().length < 5}
            className="bg-amber-400 text-slate-950 hover:bg-amber-300"
          >
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Approve with variance
          </Button>
        ) : (
          <Button
            onClick={() => void postDecision('APPROVED')}
            disabled={loading}
            className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
          >
            {loading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="mr-2 h-4 w-4" />
            )}
            Approve shift
          </Button>
        )}
      </ModalFooterBar>
    </>
  );
}

function CashHandoverResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const receive = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/financial-control/handovers/${str(item.id)}/receive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: 'Received from Night Audit wizard' }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(extractApiError(body, 'Unable to receive handover'));
      toast.success('Cash handover received into General Cashier custody');
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Unable to receive handover'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={Banknote}
        tone="amber"
        kicker="General Cashier Custody"
        title="Receive Cash Handover"
        description="Confirm physical receipt of this approved handover. Custody transfer and GL posting record atomically."
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm text-slate-300">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField
            label="Drawer / Location"
            value={str(item.drawerName) || str(item.location, 'Cash drawer')}
          />
          <AuditModalField
            label="Handover Reference"
            value={str(item.handoverReference) || str(item.id, '—')}
            mono
          />
        </div>
        {item.amount !== undefined && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.08] px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300/80">
              Physical Cash Count
            </p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
              {formatMoney(item.amount)}
            </p>
          </div>
        )}
        <AuditModalCallout tone="amber">
          Count the sealed envelope or physical notes and match the handover reference before
          confirming custody. This action cannot be undone from the audit wizard.
        </AuditModalCallout>
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          onClick={() => void receive()}
          disabled={loading}
          className="bg-amber-500 text-slate-950 hover:bg-amber-400"
        >
          {loading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="mr-2 h-4 w-4" />
          )}
          {loading ? 'Receiving…' : 'Confirm receipt'}
        </Button>
      </ModalFooterBar>
    </>
  );
}

function CashDropNotice({ item, onClose }: { item: DataRecord; onClose: () => void }) {
  return (
    <>
      <AuditModalHeader
        icon={Banknote}
        tone="amber"
        kicker="Cashier Custody Control"
        title="Unverified Cash Drop Notice"
        description="Cash drops from POS or Front Desk shifts should be physically confirmed by the General Cashier."
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="grid grid-cols-2 gap-3">
          <AuditModalField label="Drop Amount" value={formatMoney(item.amount)} mono tone="amber" />
          <AuditModalField label="Location" value={str(item.location, 'POS / Front Desk')} />
          <AuditModalField label="Dropped By" value={str(item.cashierName, 'Assigned cashier')} />
          <AuditModalField label="Reference" value={str(item.id, '—').slice(0, 12)} mono />
        </div>
        <AuditModalCallout tone="amber">
          Confirm the sealed drop envelope in the Cash &amp; Bank custody register with the General
          Cashier. This notice does not block Night Audit execution.
        </AuditModalCallout>
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Close notice
        </Button>
      </ModalFooterBar>
    </>
  );
}

function ArrivalResolution({ item, onClose }: { item: DataRecord; onClose: () => void }) {
  const guest = rec(item.primaryGuest);
  const folios = arr(item.folios);
  const totalBalance = folios.reduce((acc, f) => acc + num(f.balance, 0), 0);
  const isPaid = totalBalance < 0;

  return (
    <>
      <AuditModalHeader
        icon={ShieldAlert}
        tone="rose"
        kicker="Front Desk Exception"
        title="Front Desk Action Required"
        description={`${str(guest.firstName)} ${str(guest.lastName)} · Conf ${str(item.confirmationNumber, '—')}`}
        badge={
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              isPaid
                ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
                : 'border-amber-400/25 bg-amber-400/10 text-amber-300'
            }`}
          >
            {isPaid ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
            {isPaid ? `Pre-paid ${formatMoney(Math.abs(totalBalance))}` : 'No prepayment'}
          </span>
        }
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <AuditModalCallout tone="rose">
          <p className="font-semibold text-white">Do not resolve this arrival from Night Audit.</p>
          <p className="mt-1.5 text-rose-100/80">
            Coordinate with Front Desk to check in the guest, record a late arrival, cancel the
            reservation, or complete the no-show process. Night Audit refreshes once Front Desk
            syncs the decision.
          </p>
        </AuditModalCallout>
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Close review
        </Button>
      </ModalFooterBar>
    </>
  );
}

function DepartureResolution({ item, onClose }: { item: DataRecord; onClose: () => void }) {
  const guest = rec(item.primaryGuest);
  const folios = arr(item.folios);
  const balance = folios.reduce((acc, f) => acc + num(f.balance, 0), 0);

  return (
    <>
      <AuditModalHeader
        icon={ShieldAlert}
        tone="rose"
        kicker="Front Desk Exception"
        title="Front Desk Action Required"
        description={`${str(guest.firstName)} ${str(guest.lastName)} · Conf ${str(item.confirmationNumber, '—')}`}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <AuditModalField
          label="Current Folio Balance"
          value={formatMoney(balance)}
          mono
          tone={balance > 0 ? 'rose' : 'emerald'}
        />
        <AuditModalCallout tone="rose">
          <p className="font-semibold text-white">Do not resolve this departure from Night Audit.</p>
          <p className="mt-1.5 text-rose-100/80">
            Coordinate with Front Desk to complete checkout, collect payment, extend the stay, or
            submit the appropriate City Ledger or refund workflow. Night Audit refreshes once Front
            Desk syncs the decision.
          </p>
        </AuditModalCallout>
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Close review
        </Button>
      </ModalFooterBar>
    </>
  );
}

function RoomDiscrepancyResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFix = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/housekeeping/tasks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          roomId: item.roomId,
          action: 'RECONCILE',
          pmsStatus: item.expected,
          targetStatus: str(item.expected) === 'OCCUPIED' ? 'PENDING' : 'CLEAN',
        }),
      });
      if (!res.ok) throw new Error('Failed to reconcile room status');
      toast.success('Room status reconciled');
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Failed to reconcile room status'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={BedDouble}
        tone="amber"
        kicker="Housekeeping Reconciliation"
        title="Room Discrepancy"
        description={`Room ${str(item.roomNumber, '—')} status mismatch between PMS and Housekeeping`}
        onClose={onClose}
      />
      <div className="space-y-4 p-6">
        <div className="grid grid-cols-2 gap-3">
          <AuditModalField label="PMS Status" value={str(item.pmsStatus, '—')} />
          <AuditModalField label="Expected PMS" value={str(item.expected, '—')} tone="indigo" />
        </div>
        <AuditModalField label="Housekeeping Reported" value={str(item.hkStatus, '—')} tone="amber" />
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          className="bg-[#E5C17B] font-bold text-[#09090B] hover:bg-[#F3DDA8]"
          onClick={() => void handleFix()}
          disabled={loading}
        >
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Reconcile Status
        </Button>
      </ModalFooterBar>
    </>
  );
}

function FinancialSyncResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [loading, setLoading] = useState<'FORCE_EDGE_EVENT' | 'REJECT_EDGE_EVENT' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [decisionNote, setDecisionNote] = useState('');

  const hotelEvent = rec(item.hotelEvent);
  const payload = rec(hotelEvent.payload);
  const errorDetails = rec(item.errorDetails);

  const handleResolve = async (action: 'FORCE_EDGE_EVENT' | 'REJECT_EDGE_EVENT') => {
    if (decisionNote.trim().length < 10) {
      setError('Record at least 10 characters explaining the evidence and decision.');
      return;
    }
    setLoading(action);
    setError(null);
    try {
      const res = await fetch(`/api/v1/sync/conflicts/${str(item.id)}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ action, resolutionComment: decisionNote.trim() }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(extractApiError(body, 'Failed to resolve conflict'));
      }
      toast.success('Sync conflict resolved');
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, 'Failed to resolve conflict'));
    } finally {
      setLoading(null);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={RefreshCw}
        tone="rose"
        kicker="Edge Synchronization Conflict"
        title="Financial Sync Conflict"
        description="A POS or offline terminal attempted to sync financial data that conflicts with cloud PMS state."
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <AuditModalField label="Aggregate" value={str(item.aggregateType, '—')} />
          <AuditModalField label="Event" value={str(hotelEvent.eventType, 'Unknown')} />
          <AuditModalField label="Device" value={str(hotelEvent.deviceId, 'Unknown')} mono />
        </div>

        {Object.keys(payload).length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {payload.amount !== undefined && (
              <AuditModalField
                label="Payload Amount"
                value={formatMoney(payload.amount, str(payload.currency, 'NGN'))}
                mono
                tone="indigo"
              />
            )}
            {Boolean(payload.method) && (
              <AuditModalField label="Method" value={str(payload.method)} />
            )}
            {Boolean(payload.description) && (
              <AuditModalField label="Description" value={str(payload.description)} />
            )}
          </div>
        )}

        <AuditModalCallout tone="amber">
          <p className="font-semibold text-white">
            {str(item.conflictReason) || str(errorDetails.message) || 'Version mismatch detected.'}
          </p>
          <p className="mt-1 text-[11px] text-amber-200/80">
            Occurred:{' '}
            {hotelEvent.occurredAt
              ? format(new Date(str(hotelEvent.occurredAt)), 'dd MMM yyyy HH:mm')
              : 'Unknown'}{' '}
            · Cloud v{str(item.expectedVersion, '—')} vs Offline v
            {str(item.receivedVersion, '—')}
          </p>
        </AuditModalCallout>

        <ModalNoteInput
          label="Decision evidence"
          hint="Required (min 10 chars)"
          value={decisionNote}
          onChange={setDecisionNote}
          placeholder="State what you reviewed, which source is authoritative, and why you accepted or rejected the event..."
        />
        <ModalErrorBanner error={error} />
      </div>
      <div className="grid grid-cols-1 gap-2.5 border-t border-white/[0.08] bg-white/[0.02] px-6 py-4 sm:grid-cols-2">
        <Button
          variant="outline"
          className="h-auto flex-col items-start gap-0.5 whitespace-normal border-white/[0.1] bg-white/[0.03] px-4 py-3 text-left text-white hover:bg-white/[0.07]"
          onClick={() => void handleResolve('REJECT_EDGE_EVENT')}
          disabled={!!loading || decisionNote.trim().length < 10}
        >
          <span className="flex w-full items-center justify-between text-sm font-semibold">
            Reject Edge Event
            {loading === 'REJECT_EDGE_EVENT' && <Loader2 className="h-4 w-4 animate-spin" />}
          </span>
          <span className="text-[11px] font-normal text-slate-400">
            Discard POS change — cloud PMS state wins.
          </span>
        </Button>

        <Button
          className="h-auto flex-col items-start gap-0.5 whitespace-normal border-none bg-rose-600 px-4 py-3 text-left text-white hover:bg-rose-500"
          onClick={() => void handleResolve('FORCE_EDGE_EVENT')}
          disabled={!!loading || decisionNote.trim().length < 10}
        >
          <span className="flex w-full items-center justify-between text-sm font-semibold">
            Force Edge Sync
            {loading === 'FORCE_EDGE_EVENT' && <Loader2 className="h-4 w-4 animate-spin" />}
          </span>
          <span className="text-[11px] font-normal text-rose-100/80">
            Apply the offline POS charge/payment forcibly.
          </span>
        </Button>
      </div>
    </>
  );
}

function FolioPreview({ item, onClose }: { item: DataRecord; onClose: () => void }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#07090f] shadow-[0_40px_120px_rgba(0,0,0,0.8)]">
      <div className="max-h-[90vh] overflow-y-auto p-6">
        <FolioDetailView folioId={str(item.id)} onBack={onClose} readOnly={true} darkMode />
      </div>
    </div>
  );
}

function RoomChargesPreview({ item, onClose }: { item: DataRecord; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const allItems = arr(item.items);
  const currency = str(item.currency, 'NGN');

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (c) =>
        str(c.roomNumber).toLowerCase().includes(q) ||
        str(c.guestName).toLowerCase().includes(q) ||
        str(c.confirmationNumber).toLowerCase().includes(q),
    );
  }, [allItems, query]);

  const gross = allItems.reduce(
    (sum, c) => sum + num(c.grossAmount ?? c.amount, 0),
    0,
  );
  const discount = allItems.reduce((sum, c) => sum + num(c.discountAmount, 0), 0);
  const net = allItems.reduce(
    (sum, c) => sum + num(c.netAmount ?? num(c.amount, 0) - num(c.discountAmount, 0), 0),
    0,
  );
  const totalNetAccommodation = allItems.reduce(
    (sum, c) => sum + num(rec(c.rateBreakdown).netAccommodation, 0),
    0,
  );
  const totalVat = allItems.reduce((sum, c) => sum + num(rec(c.rateBreakdown).vat, 0), 0);
  const totalServiceCharge = allItems.reduce(
    (sum, c) => sum + num(rec(c.rateBreakdown).serviceCharge, 0),
    0,
  );
  const totalFoodAllocation = allItems.reduce(
    (sum, c) => sum + num(rec(c.rateBreakdown).complimentaryFoodAllocation, 0),
    0,
  );

  return (
    <>
      <AuditModalHeader
        icon={FileText}
        tone="emerald"
        kicker="Nightly Rate Decomposition"
        title="Room Charges & Rate Breakdown"
        description="Verify nightly postings before audit execution. Rate decomposition reconciles Net Room (4050), VAT (2200), Service Charge (2210), and Breakfast Allocation (4250)."
        badge={
          <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
            {allItems.length} rooms
          </span>
        }
        onClose={onClose}
      />

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <AuditModalField
            label="Gross Room Charges"
            value={formatMoney(gross, currency, 0)}
            mono
          />
          <AuditModalField
            label="Discounts Applied"
            value={formatMoney(discount, currency, 0)}
            mono
            tone="amber"
          />
          <AuditModalField
            label="Net to Post"
            value={formatMoney(net, currency, 0)}
            mono
            tone="emerald"
          />
        </div>

        {totalNetAccommodation > 0 && (
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.06] p-3.5 text-xs sm:grid-cols-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#E5C17B]/80">
                Net Accom (GL 4050)
              </p>
              <p className="mt-1 font-mono font-semibold text-[#F8F6F0] tabular-nums">
                {formatMoney(totalNetAccommodation, currency, 0)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#E5C17B]/80">
                VAT 7.5% (GL 2200)
              </p>
              <p className="mt-1 font-mono font-semibold text-[#F8F6F0] tabular-nums">
                {formatMoney(totalVat, currency, 0)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#E5C17B]/80">
                Service Chg 10% (2210)
              </p>
              <p className="mt-1 font-mono font-semibold text-[#F8F6F0] tabular-nums">
                {formatMoney(totalServiceCharge, currency, 0)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">
                Food Alloc (GL 4250)
              </p>
              <p className="mt-1 font-mono font-semibold text-amber-200 tabular-nums">
                {formatMoney(totalFoodAllocation, currency, 0)}
              </p>
            </div>
          </div>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by room number, guest name, or confirmation..."
            className="w-full rounded-xl border border-white/[0.1] bg-[#14161D] py-2 pl-10 pr-4 text-xs text-[#F8F6F0] outline-none placeholder:text-zinc-500 focus:border-[#E5C17B]/55"
          />
        </div>

        <div className="max-h-[44vh] overflow-auto rounded-xl border border-white/[0.08]">
          <table className="w-full min-w-[940px] text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#0e1526] text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-3 py-3">Room / Guest</th>
                <th className="px-3 py-3">Confirmation</th>
                <th className="px-3 py-3 text-right">Gross</th>
                <th className="px-3 py-3 text-right">Discount</th>
                <th className="px-3 py-3 text-right">Net Folio</th>
                <th className="px-3 py-3 text-right text-[#E5C17B]">Net Accom</th>
                <th className="px-3 py-3 text-right text-[#E5C17B]">VAT</th>
                <th className="px-3 py-3 text-right text-[#E5C17B]">Service</th>
                <th className="px-3 py-3 text-right text-amber-300">Food Alloc</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filteredItems.map((charge) => {
                const breakdown = charge.rateBreakdown ? rec(charge.rateBreakdown) : null;
                const foodAlloc = breakdown ? num(breakdown.complimentaryFoodAllocation, 0) : 0;
                const policyBadge = breakdown?.corporateOverrideApplied
                  ? foodAlloc > 0
                    ? 'Food Included (Corporate)'
                    : 'Food Excluded (Corporate)'
                  : breakdown?.foodAllocationSuppressed
                    ? 'Food Suppressed (Discounted)'
                    : null;

                return (
                  <tr
                    key={str(charge.operationId) || str(charge.id) || str(charge.roomNumber)}
                    className="hover:bg-white/[0.025]"
                  >
                    <td className="px-3 py-3 text-slate-200">
                      <span className="font-semibold text-white">
                        Room {str(charge.roomNumber, '—')}
                      </span>
                      <span className="ml-2 text-slate-400">{str(charge.guestName, 'Guest')}</span>
                      {Boolean(breakdown?.corporateOverrideApplied) && (
                        <span className="ml-1.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300">
                          Corporate
                        </span>
                      )}
                      {policyBadge && (
                        <span className="ml-1.5 rounded bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-medium text-slate-300">
                          {policyBadge}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-slate-400">
                      {str(charge.confirmationNumber, 'Unavailable')}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-300">
                      {formatMoney(charge.grossAmount ?? charge.amount, currency, 0)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-amber-300">
                      {num(charge.discountAmount, 0) > 0
                        ? `-${formatMoney(charge.discountAmount, currency, 0)}`
                        : '—'}
                      {Boolean(breakdown?.suppressionReason) && (
                        <span className="block text-[9px] text-slate-500">
                          {str(breakdown?.suppressionReason)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-emerald-300">
                      {formatMoney(
                        charge.netAmount ?? charge.amount ?? charge.grossAmount,
                        currency,
                        0,
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-300">
                      {breakdown ? formatMoney(breakdown.netAccommodation, currency, 0) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-300">
                      {breakdown ? formatMoney(breakdown.vat, currency, 0) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-300">
                      {breakdown ? formatMoney(breakdown.serviceCharge, currency, 0) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums text-amber-300">
                      {breakdown ? (
                        foodAlloc > 0 ? (
                          formatMoney(foodAlloc, currency, 0)
                        ) : (
                          <span className="text-[10px] text-slate-500">
                            {breakdown.suppressionReason ? 'Suppressed' : 'Excluded'}
                          </span>
                        )
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-white/10 bg-white/[0.03] font-semibold">
              <tr>
                <td className="px-3 py-3 text-slate-200" colSpan={2}>
                  Totals ({allItems.length} rooms)
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {formatMoney(gross, currency, 0)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-amber-300">
                  -{formatMoney(discount, currency, 0)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-emerald-300">
                  {formatMoney(net, currency, 0)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {formatMoney(totalNetAccommodation, currency, 0)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {formatMoney(totalVat, currency, 0)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {formatMoney(totalServiceCharge, currency, 0)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-amber-300">
                  {formatMoney(totalFoodAllocation, currency, 0)}
                </td>
              </tr>
            </tfoot>
          </table>
          {!filteredItems.length && (
            <p className="p-8 text-center text-sm text-slate-500">
              {allItems.length
                ? 'No proposed room charges match your filter.'
                : 'No room charges proposed.'}
            </p>
          )}
        </div>
      </div>

      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Back to audit
        </Button>
      </ModalFooterBar>
    </>
  );
}

function DiscountApprovalResolution({ item, onSuccess, onClose }: SubModalProps) {
  const [loading, setLoading] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAction = async (action: 'approve' | 'reject') => {
    setLoading(action);
    setError(null);
    try {
      const res = await fetch(`/api/manager/approvals/${str(item.id)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(extractApiError(body, `Failed to ${action} discount`));
      }
      toast.success(`Discount ${action}d successfully`);
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, `Failed to ${action} discount`));
    } finally {
      setLoading(null);
    }
  };

  const d = rec(item.details);
  const resRoom = rec(item.reservationRoom);
  const reservation = rec(resRoom.reservation);
  const primaryGuest = rec(reservation.primaryGuest);
  const room = rec(resRoom.room);
  const roomType = rec(room.roomType);
  const corp = rec(reservation.corporateAccount);
  const guestLabel = primaryGuest.firstName
    ? `${str(primaryGuest.firstName)} ${str(primaryGuest.lastName)}`
    : 'Unavailable';

  return (
    <>
      <AuditModalHeader
        icon={Percent}
        tone="indigo"
        kicker="Rate Override Control"
        title="Review Rate Discount"
        description="Pending discounts require Night Audit approval before nightly room charges can be posted."
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField
            label="Discount Value"
            value={
              d.discountAmount
                ? formatMoney(d.discountAmount)
                : d.discountPercent
                  ? `${str(d.discountPercent)}%`
                  : 'Variable'
            }
            mono
            tone="indigo"
          />
          <AuditModalField label="Target Type" value={str(d.targetType, 'RESERVATION_ROOM')} />
          <AuditModalField
            label="Requested By"
            value={str(item.requestedByName) || str(item.requestedBy, '—')}
          />
          <AuditModalField
            label="Acknowledged By"
            value={str(item.acknowledgedByName, 'Not acknowledged')}
          />
          <AuditModalField label="Guest" value={guestLabel} />
          <AuditModalField
            label="Confirmation"
            value={str(reservation.confirmationNumber, 'Unavailable')}
            mono
          />
        </div>

        <AuditModalCallout tone="indigo">
          <p className="font-semibold text-white">
            Room {str(room.number, 'Waiting for room sync')}
            {roomType.name ? ` (${str(roomType.name)})` : ''}
          </p>
          {Boolean(corp.name) && (
            <p className="mt-1 text-slate-300">
              Corporate: {str(corp.name)} ({str(corp.code)})
            </p>
          )}
          {Boolean(resRoom.checkIn && resRoom.checkOut) && (
            <p className="mt-1 text-slate-300">
              Stay: {format(new Date(str(resRoom.checkIn)), 'MMM d, yyyy')} –{' '}
              {format(new Date(str(resRoom.checkOut)), 'MMM d, yyyy')}
            </p>
          )}
          <p className="mt-2 border-t border-[#E5C17B]/20 pt-2 text-zinc-200">
            Reason: {str(item.reason) || str(d.reason, 'No reason provided')}
          </p>
        </AuditModalCallout>

        {str(item.roomStatus) !== 'READY' && (
          <AuditModalCallout tone="amber">
            Room charge posting readiness is currently{' '}
            <span className="font-semibold text-white">{str(item.roomStatus, 'PENDING')}</span>.
            Approval unlocks once room sync is READY.
          </AuditModalCallout>
        )}

        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={!!loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          variant="outline"
          className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
          onClick={() => void handleAction('reject')}
          disabled={!!loading}
        >
          {loading === 'reject' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Reject Discount
        </Button>
        <Button
          className="bg-[#E5C17B] font-bold text-[#09090B] hover:bg-[#F3DDA8]"
          onClick={() => void handleAction('approve')}
          disabled={!!loading || str(item.roomStatus) !== 'READY'}
        >
          {loading === 'approve' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Approve Discount
        </Button>
      </ModalFooterBar>
    </>
  );
}

export function CheckinBypassResolution({
  item,
  onSuccess,
  onClose,
}: {
  item: unknown;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const row = rec(item);
  const [loading, setLoading] = useState<'VERIFY' | 'REJECT' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState('Reviewed during night audit');

  const reservation = rec(row.reservation);
  const guest = rec(reservation.primaryGuest);
  const operator = rec(row.operator);
  const acknowledgedBy = rec(row.acknowledgedBy);
  const folios = arr(reservation.folios);
  const folioBalance = num(folios[0]?.balance, 0);

  const handleAction = async (action: 'VERIFY' | 'REJECT') => {
    setLoading(action);
    setError(null);
    try {
      const res = await fetch('/api/v1/night-audit/verify-checkin-bypass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bypassId: str(row.id),
          action,
          notes,
          propertyId: str(row.propertyId),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(extractApiError(body, `Failed to ${action.toLowerCase()} bypass`));
      }
      toast.success(`Check-in bypass ${action === 'VERIFY' ? 'verified' : 'rejected'} successfully`);
      onSuccess();
    } catch (cause: unknown) {
      setError(extractError(cause, `Failed to ${action.toLowerCase()} bypass`));
    } finally {
      setLoading(null);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={KeyRound}
        tone="amber"
        kicker="Deposit & Credit Policy Bypass"
        title="Check-In Bypass Review"
        description={`Conf ${str(reservation.confirmationNumber, '—')} · ${str(guest.firstName)} ${str(guest.lastName)}`}
        onClose={onClose}
      />
      <div className="space-y-4 p-6 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuditModalField
            label="Operator"
            value={`${str(operator.firstName)} ${str(operator.lastName)}`.trim() || '—'}
          />
          <AuditModalField
            label="Acknowledged By"
            value={`${str(acknowledgedBy.firstName)} ${str(acknowledgedBy.lastName)}`.trim() || '—'}
          />
          <AuditModalField label="Folio Balance" value={formatMoney(folioBalance)} mono tone="rose" />
          <AuditModalField label="Bypass Reason" value={str(row.reason, '—')} />
        </div>
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Review Notes
          </label>
          <input
            type="text"
            className="w-full rounded-xl border border-white/[0.1] bg-[#14161D] px-3.5 py-2.5 text-sm text-[#F8F6F0] outline-none placeholder:text-zinc-600 focus:border-[#E5C17B]/55"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Add audit verification notes..."
          />
        </div>
        <ModalErrorBanner error={error} />
      </div>
      <ModalFooterBar>
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={!!loading}
          className="text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          Cancel
        </Button>
        <Button
          variant="outline"
          className="border-rose-400/30 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
          onClick={() => void handleAction('REJECT')}
          disabled={!!loading}
        >
          {loading === 'REJECT' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Reject
        </Button>
        <Button
          className="bg-emerald-500 text-slate-950 hover:bg-emerald-400"
          onClick={() => void handleAction('VERIFY')}
          disabled={!!loading}
        >
          {loading === 'VERIFY' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Verify
        </Button>
      </ModalFooterBar>
    </>
  );
}
