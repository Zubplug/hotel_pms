'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FilePlus2,
  Loader2,
  Receipt,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { AuditModalCallout, AuditModalField, AuditModalHeader } from './audit-modal-shell';

type DataRecord = Record<string, unknown>;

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

function formatMoney(value: unknown, currency = 'NGN'): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: currency || 'NGN',
    maximumFractionDigits: 2,
  }).format(num(value, 0));
}

export async function runNightAuditEventInvoiceAction(payload: Record<string, unknown>) {
  const response = await fetch('/api/v1/night-audit/event-invoices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    data?: Record<string, unknown>;
    error?: { message?: string } | string;
  };
  if (!response.ok || body.success === false) {
    const errMsg =
      typeof body.error === 'string'
        ? body.error
        : body.error?.message || 'Unable to process Night Audit event invoice action.';
    throw new Error(errMsg);
  }
  return body.data || {};
}

interface EventInvoiceActionPanelProps {
  item: DataRecord;
  onSuccess: () => void | Promise<void>;
  onClose: () => void;
}

export function EventInvoiceActionPanel({
  item,
  onSuccess,
  onClose,
}: EventInvoiceActionPanelProps) {
  const propertyId = str(item.propertyId);
  const businessDate = str(item.businessDate);
  const currencyFallback = str(item.currency, 'NGN');
  const kind = str(item.kind, 'INVOICE') as 'SCHEDULE' | 'EVENT' | 'INVOICE';
  const payloadRecord = Object.keys(rec(item.record)).length > 0 ? rec(item.record) : item;

  const isSchedule = kind === 'SCHEDULE';
  const isUnbilledEvent = kind === 'EVENT';

  const eventObj = rec(payloadRecord.event);
  const corpFromEvent = rec(eventObj.corporateAccount);
  const guestFromEvent = rec(eventObj.guest);
  const leaseSchedule = rec(payloadRecord.leaseBillingSchedule);
  const leaseContract = rec(leaseSchedule.leaseContract);
  const corpFromLease = rec(leaseContract.corporateAccount);

  const invoiceId = str(payloadRecord.id);
  const currency = str(payloadRecord.currency, currencyFallback);
  const workflowStatus = str(payloadRecord.workflowStatus, 'DRAFT').toUpperCase();
  const financialStatus = str(payloadRecord.status, 'UNPAID').toUpperCase();
  const isRevenuePosted = Boolean(payloadRecord.isRevenuePosted);
  const isRecurring = Boolean(
    payloadRecord.isRecurring ||
      leaseSchedule.id ||
      eventObj.recurrenceRule ||
      isSchedule,
  );

  const lines = arr(payloadRecord.items);
  const grossTotal = useMemo(
    () =>
      lines.reduce(
        (sum, line) => sum + num(line.grossAmount || line.totalPrice, 0),
        0,
      ),
    [lines],
  );

  const [discountInput, setDiscountInput] = useState(
    String(num(payloadRecord.requestedDiscount ?? payloadRecord.totalDiscount, 0)),
  );
  const [discountReason, setDiscountReason] = useState(
    str(payloadRecord.discountReason),
  );
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const customerName = isSchedule
    ? str(payloadRecord.customer, 'Recurring corporate client')
    : isUnbilledEvent
      ? str(payloadRecord.customer, 'Event client')
      : str(eventObj.name) ||
        str(corpFromEvent.name) ||
        `${str(guestFromEvent.firstName)} ${str(guestFromEvent.lastName)}`.trim() ||
        str(corpFromLease.name) ||
        str(leaseContract.contactName) ||
        str(eventObj.contactName) ||
        'Event / Hall Client';

  const canApprove =
    !isSchedule &&
    !isUnbilledEvent &&
    ['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'REJECTED'].includes(workflowStatus) &&
    !['ISSUED', 'PARTIAL', 'PAID', 'VOID'].includes(financialStatus);

  const canIssueOnly =
    !isSchedule &&
    !isUnbilledEvent &&
    workflowStatus === 'APPROVED' &&
    ['DRAFT', 'UNPAID'].includes(financialStatus);

  const canPostRevenue =
    !isSchedule &&
    !isUnbilledEvent &&
    ['ISSUED', 'PARTIAL', 'PAID'].includes(financialStatus) &&
    !isRevenuePosted;

  const canReject =
    isSchedule ||
    isUnbilledEvent ||
    (!['ISSUED', 'PARTIAL', 'PAID', 'VOID'].includes(financialStatus) &&
      workflowStatus !== 'ISSUED');

  const executeAction = async (
    action:
      | 'generate'
      | 'generate_and_issue'
      | 'approve'
      | 'issue'
      | 'approve_and_issue'
      | 'post_revenue'
      | 'reject',
  ) => {
    if (action === 'reject' && rejectReason.trim().length < 5) {
      setError('Enter a clear rejection reason (at least 5 characters) to cancel for this day.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const requestBody: Record<string, unknown> = {
        propertyId,
        businessDate: businessDate ? businessDate.slice(0, 10) : undefined,
        action,
      };

      if (isSchedule) {
        requestBody.scheduleId = str(payloadRecord.id);
      } else if (isUnbilledEvent) {
        requestBody.eventId = str(payloadRecord.id);
      } else {
        requestBody.invoiceId = invoiceId;
      }

      if (action === 'approve' || action === 'approve_and_issue') {
        const parsedDiscount = Number(discountInput || 0);
        if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0 || (grossTotal > 0 && parsedDiscount > grossTotal)) {
          throw new Error('Discount must be between 0 and the gross invoice total.');
        }
        requestBody.discountAmount = parsedDiscount;
        if (discountReason.trim()) requestBody.discountReason = discountReason.trim();
      }

      if (action === 'reject') {
        requestBody.reason = rejectReason.trim();
      }

      await runNightAuditEventInvoiceAction(requestBody);

      const toastLabels: Record<typeof action, string> = {
        generate: 'Event invoice generated and queued.',
        generate_and_issue: 'Event invoice generated, approved, issued, and revenue captured.',
        approve: 'Event invoice approved.',
        issue: 'Event invoice issued and revenue captured for business day.',
        approve_and_issue: 'Event invoice approved, issued, and revenue captured.',
        post_revenue: 'Event revenue journal posted to the business day.',
        reject: 'Invoice rejected and event cancelled for this business day.',
      };
      toast.success(toastLabels[action]);
      await onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action could not be completed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <AuditModalHeader
        icon={isSchedule || isUnbilledEvent ? FilePlus2 : CreditCard}
        tone={rejectMode ? 'rose' : canApprove || isSchedule || isUnbilledEvent ? 'amber' : 'cyan'}
        kicker={
          isRecurring
            ? 'Night Audit Event & Hall Control · Recurring Series'
            : 'Night Audit Event & Hall Control'
        }
        title={
          isSchedule
            ? 'Generate or Reject Lease Invoice'
            : isUnbilledEvent
              ? 'Generate or Cancel Unbilled Event'
              : 'Approve, Issue, or Reject Event Invoice'
        }
        description="Night Audit can immediately generate, approve, and issue event invoices to capture revenue on this business day, or reject issuance to cancel the invoice and event for today."
        onClose={onClose}
      />

      <div className="space-y-4 p-6 text-sm text-slate-300">
        {error && (
          <AuditModalCallout tone="rose">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </span>
          </AuditModalCallout>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <AuditModalField label="Client / Event" value={customerName} />
          {isSchedule ? (
            <>
              <AuditModalField
                label="Hall & Usage"
                value={`${str(payloadRecord.hallName, 'Hall')} · ${num(payloadRecord.usageCount, 1)} use(s)`}
                tone="cyan"
              />
              <AuditModalField
                label="Billing Period"
                value={`${payloadRecord.periodStart ? new Date(str(payloadRecord.periodStart)).toLocaleDateString('en-NG') : '—'} → ${payloadRecord.periodEnd ? new Date(str(payloadRecord.periodEnd)).toLocaleDateString('en-NG') : '—'}`}
              />
              <AuditModalField
                label="Scheduled Amount"
                value={formatMoney(payloadRecord.amount, currency)}
                tone="amber"
              />
            </>
          ) : isUnbilledEvent ? (
            <>
              <AuditModalField
                label="Hall(s) Today"
                value={str(payloadRecord.hallNames, 'Event Hall')}
                tone="cyan"
              />
              <AuditModalField
                label="Occurrences on Business Day"
                value={`${num(payloadRecord.occurrenceCountOnDate, 1)} booking(s)`}
              />
              <AuditModalField
                label="Estimated Subtotal"
                value={formatMoney(payloadRecord.estimatedAmount, currency)}
                tone="amber"
              />
            </>
          ) : (
            <>
              <AuditModalField
                label="Workflow Status"
                value={workflowStatus.replaceAll('_', ' ')}
                tone={workflowStatus === 'ISSUED' ? 'emerald' : 'amber'}
              />
              <AuditModalField
                label="Financial Status"
                value={financialStatus.replaceAll('_', ' ')}
                tone={financialStatus === 'ISSUED' || financialStatus === 'PAID' ? 'emerald' : 'cyan'}
              />
              <AuditModalField
                label="Invoice Total"
                value={formatMoney(payloadRecord.totalAmount, currency)}
                tone="amber"
              />
              <AuditModalField
                label="Discount / Tax"
                value={`${formatMoney(payloadRecord.totalDiscount, currency)} · Tax ${formatMoney(payloadRecord.totalTax, currency)}`}
              />
              <AuditModalField
                label="Paid / Ledger Status"
                value={`${formatMoney(payloadRecord.paidAmount, currency)} · ${isRevenuePosted ? 'Revenue Captured' : 'Awaiting Recognition'}`}
                tone={isRevenuePosted ? 'emerald' : 'amber'}
              />
            </>
          )}
        </div>

        {lines.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#14161D]">
            <div className="border-b border-white/[0.08] px-4 py-2.5 flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Invoice Line Items ({lines.length})
              </p>
              <span className="text-[11px] text-slate-400">
                Gross {formatMoney(grossTotal, currency)}
              </span>
            </div>
            <div className="max-h-48 divide-y divide-white/[0.06] overflow-y-auto">
              {lines.map((line, index) => (
                <div
                  key={str(line.id, String(index))}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-white">{str(line.description, 'Service line')}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {str(line.category, 'OTHER')} · {num(line.quantity, 1)} × {formatMoney(line.unitPrice, currency)}
                    </p>
                  </div>
                  <p className="font-mono font-semibold text-white">
                    {formatMoney(line.totalPrice, currency)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {canApprove && !rejectMode && (
          <div className="rounded-xl border border-white/[0.08] bg-[#14161D] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#E5C17B]">
                Discount Review Before Approval
              </p>
              <span className="text-[11px] text-slate-400">
                Gross cap: {formatMoney(grossTotal, currency)}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="text-slate-400">Approved Discount ({currency})</span>
                <input
                  type="number"
                  min={0}
                  max={grossTotal || undefined}
                  step="0.01"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0D0E12] px-3 py-2 text-sm text-white outline-none focus:border-[#E5C17B]/50"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-slate-400">Approval / Discount Note (Optional)</span>
                <input
                  type="text"
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  placeholder="Agreed rate or night audit note"
                  className="w-full rounded-lg border border-white/10 bg-[#0D0E12] px-3 py-2 text-sm text-white outline-none focus:border-[#E5C17B]/50"
                />
              </label>
            </div>
          </div>
        )}

        {rejectMode && canReject && (
          <div className="rounded-xl border border-rose-400/25 bg-rose-400/[0.06] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <div className="text-xs leading-relaxed text-rose-200">
                <p className="font-bold">Reject Issuance &amp; Cancel Event for Business Day</p>
                <p className="mt-1 text-rose-300/80">
                  This voids the invoice / billing period and cancels today&apos;s hall booking(s).
                  {isRecurring
                    ? ' Future occurrences in this recurring series will remain active.'
                    : ' If no other dates remain, the event itself will be marked cancelled.'}
                </p>
              </div>
            </div>
            <textarea
              rows={2}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain why this invoice & event day are being rejected (min 5 characters)..."
              className="w-full rounded-lg border border-rose-400/30 bg-[#0D0E12] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-rose-400"
            />
          </div>
        )}

        {!isSchedule && !isUnbilledEvent && isRevenuePosted && (
          <AuditModalCallout tone="emerald">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>This invoice has been issued and its revenue is captured in the Night Audit ledger.</span>
            </span>
          </AuditModalCallout>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
          <div className="flex items-center gap-2">
            {canReject && !rejectMode && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setRejectMode(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-400/20 disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject &amp; Cancel Day
              </button>
            )}
            {rejectMode && (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setRejectMode(false);
                    setError(null);
                  }}
                  className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-white/[0.08]"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void executeAction('reject')}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-400 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Confirm Reject &amp; Cancel
                </button>
              </>
            )}
          </div>

          {!rejectMode && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/[0.08]"
              >
                Close
              </button>

              {(isSchedule || isUnbilledEvent) && (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void executeAction('generate')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/[0.1] disabled:opacity-50"
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    Generate Draft
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void executeAction('generate_and_issue')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] transition hover:bg-[#edd096] disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Generate &amp; Issue
                  </button>
                </>
              )}

              {canApprove && (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void executeAction('approve')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
                  >
                    Approve Only
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void executeAction('approve_and_issue')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] transition hover:bg-[#edd096] disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Approve &amp; Issue
                  </button>
                </>
              )}

              {canIssueOnly && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void executeAction('issue')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] transition hover:bg-[#edd096] disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CalendarClock className="h-3.5 w-3.5" />
                  )}
                  Issue Invoice &amp; Capture Revenue
                </button>
              )}

              {canPostRevenue && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void executeAction('post_revenue')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Post Revenue to Ledger
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
