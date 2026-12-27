import React, { useState } from 'react';
import { NightAuditData } from '@/types/night-audit';
import {
  CheckCircle2,
  ChevronRight,
  FilePlus2,
  FileText,
  Loader2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { ResolutionAction } from '../resolution-manager';
import { ReviewSummaryStrip } from './review-step-header';
import { runNightAuditEventInvoiceAction } from '../event-invoice-action-modal';

interface EventInvoiceLine {
  id: string;
  description?: string;
  category?: string;
  quantity?: number;
  unitPrice?: number;
  discountAmount?: number;
  taxAmount?: number;
  totalPrice?: number;
}

interface EventInvoiceRecord {
  id?: string;
  currency?: string;
  workflowStatus?: string;
  status?: string;
  isRevenuePosted?: boolean;
  isRecurring?: boolean;
  bookingsOnDateCount?: number;
  hallNamesOnDate?: string[];
  submittedAt?: string;
  approvedAt?: string;
  issuedAt?: string;
  subTotal?: number;
  totalDiscount?: number;
  totalTax?: number;
  totalAmount?: number;
  paidAmount?: number;
  event?: {
    name?: string;
    startDate?: string;
    contactName?: string;
    corporateAccount?: { name?: string };
    guest?: { firstName?: string; lastName?: string };
  };
  leaseBillingSchedule?: { dueDate?: string; leaseContract?: { contactName?: string; corporateAccount?: { name?: string }; hall?: { name?: string } } };
  items?: EventInvoiceLine[];
}

interface FinancialReviewProps {
  data: NightAuditData;
  onResolve: (action: NonNullable<ResolutionAction>['type'], item: unknown) => void;
  onRefresh?: () => void | Promise<void>;
}

const formatMoney = (amount: number, currency: string = 'NGN') => {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: currency,
    maximumFractionDigits: 0
  }).format(amount);
};

export function FinancialReview({ data, onResolve, onRefresh }: FinancialReviewProps) {
  const { pendingNightAuditPostings = [], unverifiedComplimentary, pendingDiscounts, pendingCheckInBypasses, pendingCityLedgerApprovals = [], pendingGuestFolioTransfers = [], pendingGuestCreditApplications = [], pendingReinstatementApprovals = [], pendingStayTimingConcessions = [], pendingGuestServiceConcessions = [], paymentCorrections = [], emergencyFrontdeskOperations = [], eventHall, guestAmenity } = data.financial;
  const [stayTimingBusyId, setStayTimingBusyId] = useState<string | null>(null);
  const decideStayTimingConcession = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    const notes = decision === 'REJECT' ? window.prompt('Reason for rejecting this waiver/discount request:')?.trim() : '';
    if (decision === 'REJECT' && !notes) return;
    setStayTimingBusyId(id);
    try {
      const res = await fetch(`/api/v1/approval-center/stay-timing/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reviewNotes: notes || undefined }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(b?.error?.message || 'Unable to process approval');
      }
      onRefresh?.();
    } catch (e: any) {
      window.alert(e?.message || 'Unable to process approval');
    } finally {
      setStayTimingBusyId(null);
    }
  };
  const decideGuestServiceConcession = async (id: string, decision: 'APPROVE' | 'REJECT') => {
    const notes = decision === 'REJECT' ? window.prompt('Reason for rejecting this guest service waiver/discount request:')?.trim() : '';
    if (decision === 'REJECT' && !notes) return;
    setStayTimingBusyId(id);
    try {
      const res = await fetch(`/api/v1/approval-center/guest-service/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reviewNotes: notes || undefined }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(b?.error?.message || 'Unable to process approval');
      }
      onRefresh?.();
    } catch (e: any) {
      window.alert(e?.message || 'Unable to process approval');
    } finally {
      setStayTimingBusyId(null);
    }
  };
  const [busyItemKey, setBusyItemKey] = useState<string | null>(null);
  const propertyId = data.property.id;
  const businessDateStr = data.businessDate ? String(data.businessDate).slice(0, 10) : '';
  const currency = data.property.baseCurrency || 'NGN';
  const unverifiedCompl = unverifiedComplimentary?.filter((c) => c.status === 'PENDING_NIGHT_AUDIT') || [];

  const eventUnbilled = eventHall?.unbilledEvents || [];
  const eventPendingSchedules = eventHall?.pendingBillingPeriods || [];
  const eventReviewInvoices = (eventHall?.reviewInvoices || []) as EventInvoiceRecord[];
  const hasEventActivity =
    eventPendingSchedules.length > 0 ||
    eventUnbilled.length > 0 ||
    eventReviewInvoices.length > 0 ||
    (eventHall?.postedCount || 0) > 0 ||
    (eventHall?.rejectedCount || 0) > 0;

  const hasIssues = (pendingNightAuditPostings?.length || 0) > 0 || unverifiedCompl.length > 0 || pendingCityLedgerApprovals.length > 0 || pendingGuestFolioTransfers.length > 0 || pendingGuestCreditApplications.length > 0 || pendingReinstatementApprovals.length > 0 || pendingStayTimingConcessions.length > 0 || pendingGuestServiceConcessions.length > 0 || paymentCorrections.length > 0 || emergencyFrontdeskOperations.length > 0 || (pendingDiscounts?.length || 0) > 0 || (pendingCheckInBypasses?.length || 0) > 0 || (eventHall?.warnings || 0) > 0 || (eventHall?.blockers || 0) > 0 || hasEventActivity || (guestAmenity?.blockers?.length || 0) > 0 || (guestAmenity?.zeroCostItems?.length || 0) > 0;

  const triggerQuickEventAction = async (key: string, payload: Record<string, unknown>, successText: string) => {
    setBusyItemKey(key);
    try {
      await runNightAuditEventInvoiceAction({
        propertyId,
        businessDate: businessDateStr || undefined,
        ...payload,
      });
      toast.success(successText);
      await onRefresh?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to process event invoice action.');
    } finally {
      setBusyItemKey(null);
    }
  };

  const guestAmenityPanel = guestAmenity?.enabled ? (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <h4 className={`text-sm font-semibold ${guestAmenity.blockers.length ? 'text-rose-800' : 'text-emerald-800'}`}>Complimentary Guest Amenities &amp; Inventory</h4>
          <p className="mt-0.5 text-xs text-slate-500">Free to the guest; issued from the selected housekeeping/laundry warehouse and posted to amenity COGS at inventory cost.</p>
        </div>
        <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${guestAmenity.blockers.length ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
          {guestAmenity.enabled ? (guestAmenity.blockers.length ? `${guestAmenity.blockers.length} blocker(s)` : 'Ready') : 'Disabled'}
        </span>
      </div>
      {guestAmenity.enabled && (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Warehouse</p><p className="mt-1 text-sm font-semibold text-slate-900">{guestAmenity.warehouse?.name || 'Not configured'}</p></div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Guests / pack cost</p><p className="mt-1 text-sm font-semibold tabular-nums text-slate-900">{guestAmenity.guestCount} · {formatMoney(guestAmenity.perGuestCost, currency)}</p></div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-rose-700">Estimated amenity COGS</p><p className="mt-1 text-sm font-semibold tabular-nums text-rose-800">{formatMoney(guestAmenity.estimatedCost, currency)}</p></div>
          </div>
          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500"><tr><th className="px-3 py-2.5">Amenity</th><th className="px-3 py-2.5">Mapped stock</th><th className="px-3 py-2.5 text-right">Qty required</th><th className="px-3 py-2.5 text-right">On hand</th><th className="px-3 py-2.5 text-right">Cost</th><th className="px-3 py-2.5">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{guestAmenity.items.map((item) => <tr key={item.name} className="hover:bg-slate-50/60"><td className="px-3 py-2.5 font-medium text-slate-900">{item.name}</td><td className="px-3 py-2.5 text-slate-600">{item.stockItemName || 'Not mapped'}</td><td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{item.required} {item.unit || ''}</td><td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{item.available}</td><td className="px-3 py-2.5 text-right font-mono font-medium tabular-nums text-rose-700">{formatMoney(item.estimatedCost, currency)}</td><td className="px-3 py-2.5"><span className={`font-semibold ${item.status === 'READY' ? 'text-emerald-700' : item.status === 'REFERENCE_COST' ? 'text-amber-700' : 'text-rose-700'}`}>{item.status === 'REFERENCE_COST' ? 'Reference cost' : item.status.replace('_', ' ')}</span></td></tr>)}</tbody>
            </table>
          </div>
          {guestAmenity.blockers.length > 0 && <div className="mt-3 space-y-1 text-xs text-rose-700">{guestAmenity.blockers.map((blocker) => <p key={blocker}>• {blocker}</p>)}</div>}
          {guestAmenity.zeroCostItems.length > 0 && <p className="mt-3 text-xs text-amber-800">Reference cost will be used for zero-cost inventory: {guestAmenity.zeroCostItems.join(', ')}.</p>}
        </>
      )}
    </div>
  ) : null;

  if (!hasIssues) {
    return (
      <div className="space-y-4">
        {guestAmenityPanel}
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-600"><CheckCircle2 className="h-4 w-4" /></span>
          <span className="font-medium">All financial controls, room charges, event revenue, and amenity inventory are verified.</span>
        </div>
      </div>
    );
  }

  const financialBlockers =
    unverifiedCompl.length +
    pendingCityLedgerApprovals.length +
    pendingGuestFolioTransfers.length +
    pendingGuestCreditApplications.length +
    pendingReinstatementApprovals.length +
    pendingStayTimingConcessions.length +
    pendingGuestServiceConcessions.length +
    paymentCorrections.length +
    emergencyFrontdeskOperations.length +
    (pendingCheckInBypasses?.length || 0) +
    (eventHall?.blockers || 0) +
    (guestAmenity?.blockers?.length || 0);
  const financialNotices =
    (pendingDiscounts?.length || 0) +
    (eventHall?.warnings || 0) +
    (guestAmenity?.zeroCostItems?.length || 0);

  return (
    <div className="space-y-6">
      <ReviewSummaryStrip
        blockers={financialBlockers}
        notices={financialNotices}
        pills={[
          { label: 'Payment Corrections', count: paymentCorrections.length, tone: 'rose' },
          { label: 'Approvals & Transfers', count: pendingCityLedgerApprovals.length + pendingGuestFolioTransfers.length + pendingGuestCreditApplications.length + pendingReinstatementApprovals.length + pendingStayTimingConcessions.length + pendingGuestServiceConcessions.length, tone: 'rose' },
          { label: 'Events & Halls', count: eventHall?.blockers || 0, tone: (eventHall?.blockers || 0) > 0 ? 'rose' : 'emerald' },
          { label: 'Complimentary & Bypasses', count: unverifiedCompl.length + (pendingCheckInBypasses?.length || 0) + emergencyFrontdeskOperations.length, tone: 'amber' },
          { label: 'Discounts', count: pendingDiscounts?.length || 0, tone: 'amber' },
        ]}
      />

      {guestAmenityPanel}

      {paymentCorrections.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-800">Payment Corrections — Blocker ({paymentCorrections.length})</h4>
            <p className="mt-0.5 text-xs text-rose-600">A payment method or amount correction is awaiting independent approval. Review it here before posting the audit.</p>
          </div>
          <div className="space-y-2">
            {paymentCorrections.map((correction) => {
              const guest = correction.originalPayment?.reservation?.primaryGuest;
              const guestName = `${guest?.firstName || ''} ${guest?.lastName || ''}`.trim() || 'Guest';
              const room = correction.originalPayment?.reservation?.reservationRooms?.[0]?.room?.number || '—';
              return <div key={correction.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{guestName} · Room {room}</p>
                  <p className="mt-1 text-xs text-slate-600">{correction.originalMethod} → {correction.correctedMethod} · {correction.originalPayment?.reference || 'Payment receipt'}</p>
                  <p className="mt-1 text-xs text-slate-500">{correction.reason}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <div className="text-right"><p className="text-[11px] text-slate-500">Amount</p><p className="font-mono font-semibold tabular-nums text-slate-900">{formatMoney(Number(correction.correctedAmount || 0), correction.currency || currency)}</p></div>
                  <button type="button" onClick={() => onResolve('PAYMENT_CORRECTION', correction)} className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100">Review</button>
                </div>
              </div>;
            })}
          </div>
        </div>
      )}

      {pendingCityLedgerApprovals.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-rose-800">City Ledger Approval Required (Blocker)</h4>
              <p className="mt-0.5 text-xs text-rose-600">Review and post every unpaid emergency checkout before closing the business date.</p>
            </div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{pendingCityLedgerApprovals.length} pending</span>
          </div>
          <div className="space-y-2">
            {pendingCityLedgerApprovals.map((approval) => {
              const details = approval.details || {};
              return <div key={approval.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">{details.guestName || 'Guest'} · {details.confirmationNumber || 'Reservation'}</p>
                  <p className="mt-1 text-xs text-slate-600">{details.roomNumbers?.length ? `Room ${details.roomNumbers.join(', ')}` : 'Room not recorded'} · <span className="font-mono font-medium tabular-nums">{formatMoney(Number(approval.amount || details.requestedBalance || 0), approval.currency || currency)}</span></p>
                  <p className="mt-1 text-xs text-slate-500">{approval.reason}</p>
                </div>
                <button type="button" onClick={() => onResolve('CITY_LEDGER_APPROVAL', { ...approval, propertyId })} className="shrink-0 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100">Review &amp; approve</button>
              </div>;
            })}
          </div>
        </div>
      )}

      {pendingGuestFolioTransfers.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><h4 className="text-sm font-semibold text-rose-800">Guest Folio Transfer Approval (Blocker)</h4><p className="mt-0.5 text-xs text-rose-600">Review the source credit and target folio before the business date can close.</p></div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{pendingGuestFolioTransfers.length} pending</span>
          </div>
          <div className="space-y-2">{pendingGuestFolioTransfers.map((approval) => { const details = approval.details || {}; return <div key={approval.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center"><div><p className="font-semibold text-slate-900">{details.sourceGuestName || 'Source guest'} → {details.targetGuestName || 'Target guest'}</p><p className="mt-1 text-xs text-slate-600"><span className="font-mono font-medium tabular-nums">{formatMoney(Number(approval.amount || 0), approval.currency || currency)}</span> · {details.sourceConfirmationNumber || details.sourceFolioId || 'Source folio'} → {details.targetConfirmationNumber || details.targetFolioId || 'Target folio'}</p><p className="mt-1 text-xs text-slate-500">{approval.reason}</p></div><button type="button" onClick={() => onResolve('GUEST_FOLIO_TRANSFER_APPROVAL', { ...approval, propertyId })} className="shrink-0 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100">Review &amp; approve</button></div>; })}</div>
        </div>
      )}

      {pendingGuestCreditApplications.length > 0 && <div className="pt-2"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-semibold text-rose-800">Guest-Credit Application Approval (Blocker)</h4><p className="mt-0.5 text-xs text-rose-600">Review before Night Audit can close; approval applies the existing credit atomically.</p></div><span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{pendingGuestCreditApplications.length} pending</span></div><div className="space-y-2">{pendingGuestCreditApplications.map((approval) => <div key={approval.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center"><div><p className="font-semibold text-slate-900">Guest credit → receiving folio</p><p className="mt-1 text-xs text-slate-600"><span className="font-mono font-medium tabular-nums">{formatMoney(Number(approval.amount || 0), approval.currency || currency)}</span> · {approval.details?.targetFolioId || 'Folio'}</p><p className="mt-1 text-xs text-slate-500">{approval.reason}</p></div><button type="button" onClick={() => onResolve('GUEST_CREDIT_APPLICATION_APPROVAL', { ...approval, propertyId })} className="shrink-0 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100">Review &amp; approve</button></div>)}</div></div>}

      {pendingReinstatementApprovals.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><h4 className="text-sm font-semibold text-rose-800">Reservation Reinstatement Approval Required (Blocker)</h4><p className="mt-0.5 text-xs text-rose-600">A Manager, General Cashier, or Accountant must review these requests before Night Audit can close.</p></div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{pendingReinstatementApprovals.length} pending</span>
          </div>
          <div className="space-y-2">{pendingReinstatementApprovals.map((approval) => { const details = approval.details || {}; return <div key={approval.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center"><div><p className="font-semibold text-slate-900">{details.guestName || 'Guest'} · {details.confirmationNumber || 'Reservation'}</p><p className="mt-1 text-xs text-slate-600">New arrival {details.newCheckIn || '—'} · submitted {approval.createdAt ? new Date(approval.createdAt).toLocaleDateString() : '—'}</p><p className="mt-1 text-xs text-slate-500">{approval.reason}</p></div><button type="button" onClick={() => onResolve('REINSTATEMENT_APPROVAL', { ...approval, propertyId })} className="shrink-0 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100">Review &amp; approve</button></div>; })}</div>
        </div>
      )}

      {pendingStayTimingConcessions.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-rose-800">Early Check-In / Late Check-Out Fee Waivers &amp; Discounts (Blocker)</h4>
              <p className="mt-0.5 text-xs text-rose-600">Approve or reject before Night Audit can close. Approving posts any discounted fee as Net + VAT + Service Charge.</p>
            </div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{pendingStayTimingConcessions.length} pending</span>
          </div>
          <div className="space-y-2">
            {pendingStayTimingConcessions.map((approval: any) => {
              const d = approval.details || {};
              const curr = d.currency || currency;
              const kindLabel = d.kind === 'LATE_CHECK_OUT' ? 'Late Check-Out' : 'Early Check-In';
              return (
                <div key={approval.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {d.guestName || 'Guest'} · Room {d.roomNumber || '—'} · {kindLabel} {d.concessionType || 'WAIVER'}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Policy {formatMoney(Number(d.calculatedFee || 0), curr)} → Final {formatMoney(Number(d.finalFee || 0), curr)} (Discount {formatMoney(Number(d.discountAmount || 0), curr)})
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{approval.reason}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={stayTimingBusyId === approval.id}
                      onClick={() => void decideStayTimingConcession(approval.id, 'APPROVE')}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={stayTimingBusyId === approval.id}
                      onClick={() => void decideStayTimingConcession(approval.id, 'REJECT')}
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {pendingGuestServiceConcessions.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-rose-800">Guest Service Fee Waivers &amp; Discounts (Blocker)</h4>
              <p className="mt-0.5 text-xs text-rose-600">Approve or reject before Night Audit can close. Approving posts any discounted fee as Net + VAT + Service Charge.</p>
            </div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{pendingGuestServiceConcessions.length} pending</span>
          </div>
          <div className="space-y-2">
            {pendingGuestServiceConcessions.map((approval: any) => {
              const d = approval.details || {};
              const curr = d.currency || currency;
              return (
                <div key={approval.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {d.guestName || 'Guest'} · Room {d.roomNumber || '—'} · {d.serviceName || d.serviceType || 'Guest Service'} ({d.concessionType || 'WAIVER'})
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Catalog {formatMoney(Number(d.catalogPrice || 0), curr)} → Final {formatMoney(Number(d.finalFee || 0), curr)} (Discount {formatMoney(Number(d.discountAmount || 0), curr)})
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{approval.reason}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={stayTimingBusyId === approval.id}
                      onClick={() => void decideGuestServiceConcession(approval.id, 'APPROVE')}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={stayTimingBusyId === approval.id}
                      onClick={() => void decideGuestServiceConcession(approval.id, 'REJECT')}
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {eventHall && hasEventActivity && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className={`text-sm font-semibold ${eventHall.blockers > 0 ? 'text-amber-800' : 'text-emerald-800'}`}>
                Event &amp; Hall Revenue Control {eventHall.blockers > 0 ? `(${eventHall.blockers} Pending)` : ''}
              </h4>
              <p className="mt-0.5 text-xs text-slate-500">
                Generate, approve, and issue event invoices directly during Night Audit to capture business-day revenue, or reject to cancel today&apos;s occurrence.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              {eventPendingSchedules.length + eventUnbilled.length > 0 && (
                <button
                  type="button"
                  disabled={busyItemKey !== null}
                  onClick={() =>
                    void triggerQuickEventAction(
                      'bulk-generate-issue',
                      { action: 'bulk_generate_and_issue' },
                      `Generated and issued ${eventPendingSchedules.length + eventUnbilled.length} due event/lease invoice(s).`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {busyItemKey === 'bulk-generate-issue' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Generate &amp; Issue All Due ({eventPendingSchedules.length + eventUnbilled.length})
                </button>
              )}
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-700">
                {eventHall.postedCount} captured
              </span>
              {(eventHall.rejectedCount || 0) > 0 && (
                <span className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-slate-700">
                  {eventHall.rejectedCount} cancelled today
                </span>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs">
            {eventPendingSchedules.length > 0 && (
              <div className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-amber-800">
                  Due Recurring Lease Billing ({eventPendingSchedules.length})
                </p>
                {eventPendingSchedules.map((period) => {
                  const busy = busyItemKey === `sched-${period.id}`;
                  return (
                    <div
                      key={period.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {period.customer || 'Recurring corporate lease'} · {period.hallName || 'Hall'}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Due {period.dueDate ? new Date(period.dueDate).toLocaleDateString('en-NG') : '—'} ·{' '}
                          {period.usageCount || 1} use(s) ·{' '}
                          <span className="font-mono font-semibold tabular-nums text-amber-800">
                            {formatMoney(Number(period.amount || 0), currency)}
                          </span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void triggerQuickEventAction(
                              `sched-${period.id}`,
                              { action: 'generate_and_issue', scheduleId: period.id },
                              'Recurring lease invoice generated, approved, and issued.',
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                        >
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                          Generate &amp; Issue
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onResolve('EVENT_INVOICE_REVIEW', {
                              propertyId,
                              businessDate: businessDateStr,
                              currency,
                              kind: 'SCHEDULE',
                              record: period,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject / Options
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {eventUnbilled.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 pt-4 first:border-t-0 first:pt-0">
                <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-amber-800">
                  Unbilled Active Events Today ({eventUnbilled.length})
                </p>
                {eventUnbilled.map((ev) => {
                  const busy = busyItemKey === `event-${ev.id}`;
                  return (
                    <div
                      key={ev.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {ev.name || ev.customer || 'Event'} · {ev.hallNames || 'Event Hall'}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {ev.customer} · {ev.occurrenceCountOnDate || 1} booking(s) today · Est.{' '}
                          <span className="font-mono font-semibold tabular-nums text-amber-800">
                            {formatMoney(Number(ev.estimatedAmount || 0), currency)}
                          </span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void triggerQuickEventAction(
                              `event-${ev.id}`,
                              { action: 'generate_and_issue', eventId: ev.id },
                              'Event invoice generated, approved, and issued.',
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                        >
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FilePlus2 className="h-3.5 w-3.5" />}
                          Generate &amp; Issue
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onResolve('EVENT_INVOICE_REVIEW', {
                              propertyId,
                              businessDate: businessDateStr,
                              currency,
                              kind: 'EVENT',
                              record: ev,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject / Options
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {eventReviewInvoices.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 pt-4 first:border-t-0 first:pt-0">
                <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-slate-500">
                  Business-Day Event &amp; Lease Invoices ({eventReviewInvoices.length})
                </p>
                {eventReviewInvoices.map((invoice) => {
                  const invId = invoice.id || '';
                  const busy = busyItemKey === `inv-${invId}`;
                  const wf = String(invoice.workflowStatus || 'DRAFT').toUpperCase();
                  const st = String(invoice.status || 'UNPAID').toUpperCase();
                  const needsApproveAndIssue =
                    ['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'REJECTED'].includes(wf) &&
                    !['ISSUED', 'PARTIAL', 'PAID', 'VOID'].includes(st);
                  const needsIssueOnly = wf === 'APPROVED' && ['DRAFT', 'UNPAID'].includes(st);
                  const needsRevenuePost =
                    ['ISSUED', 'PARTIAL', 'PAID'].includes(st) && !invoice.isRevenuePosted;
                  const title =
                    invoice.event?.name ||
                    invoice.leaseBillingSchedule?.leaseContract?.corporateAccount?.name ||
                    invoice.leaseBillingSchedule?.leaseContract?.contactName ||
                    invoice.event?.corporateAccount?.name ||
                    'Event invoice';

                  return (
                    <div
                      key={invId}
                      className={`flex flex-col justify-between gap-3 rounded-xl border bg-white p-3.5 sm:flex-row sm:items-center ${
                        needsApproveAndIssue || needsIssueOnly || needsRevenuePost
                          ? 'border-amber-200'
                          : 'border-emerald-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-slate-900">{title}</p>
                          {invoice.isRecurring && (
                            <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-600">
                              Recurring
                            </span>
                          )}
                          {invoice.isRevenuePosted && (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-700">
                              Revenue Captured
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {wf.replaceAll('_', ' ')} · {st} ·{' '}
                          <span className="font-mono font-semibold tabular-nums text-slate-900">
                            {formatMoney(Number(invoice.totalAmount || 0), invoice.currency || currency)}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {needsApproveAndIssue && invId && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void triggerQuickEventAction(
                                `inv-${invId}`,
                                { action: 'approve_and_issue', invoiceId: invId },
                                'Event invoice approved, issued, and revenue captured.',
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                          >
                            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                            Approve &amp; Issue
                          </button>
                        )}
                        {needsIssueOnly && invId && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void triggerQuickEventAction(
                                `inv-${invId}`,
                                { action: 'issue', invoiceId: invId },
                                'Event invoice issued and revenue captured.',
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                          >
                            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                            Issue Invoice
                          </button>
                        )}
                        {needsRevenuePost && invId && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void triggerQuickEventAction(
                                `inv-${invId}`,
                                { action: 'post_revenue', invoiceId: invId },
                                'Event revenue journal posted.',
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                            Post Revenue
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onResolve('EVENT_INVOICE_REVIEW', {
                              propertyId,
                              businessDate: businessDateStr,
                              currency,
                              kind: 'INVOICE',
                              record: invoice,
                            })
                          }
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {needsApproveAndIssue || needsIssueOnly ? 'Review / Reject' : 'Details'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Complimentary Verifications ─────────────────────────────────── */}
      {unverifiedCompl.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-amber-800">Complimentary Pending Approval (Blocker)</h4>
            <p className="mt-0.5 text-xs text-amber-700">Comped items or rooms must be verified and explained before closing the day.</p>
          </div>
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 transition-colors hover:border-amber-300 sm:flex-row sm:items-center">
            <div>
              <p className="font-semibold text-slate-900">{unverifiedCompl.length} Comped items pending review</p>
              <p className="mt-0.5 text-xs text-amber-800">
                Total value: <span className="font-mono font-semibold tabular-nums text-slate-900">{formatMoney(unverifiedCompl.reduce((acc: number, c) => acc + Number(c.complAmount || 0), 0), currency)}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onResolve('COMPLIMENTARY_VERIFICATION', { propertyId, records: unverifiedCompl })}
              className="group flex shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white px-4 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
            >
              Verify all
              <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      )}

      {/* ── Check-In Bypass Reviews ─────────────────────────────────────── */}
      {pendingCheckInBypasses?.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-rose-800">Check-In Bypass Pending Approval (Blocker)</h4>
              <p className="mt-0.5 text-xs text-rose-600">Guests checked in without the required deposit must be reviewed before closing the day.</p>
            </div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              {pendingCheckInBypasses.length} pending
            </span>
          </div>
          <div className="space-y-2">
            {pendingCheckInBypasses.map((bypass) => (
              <div key={bypass.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm transition-colors hover:border-rose-300 sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">
                    {bypass.reservation?.primaryGuest?.firstName} {bypass.reservation?.primaryGuest?.lastName}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Confirmation: <span className="font-mono font-medium text-slate-800">{bypass.reservation?.confirmationNumber || 'Unavailable'}</span>
                    {bypass.reason ? ` · ${bypass.reason}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onResolve('CHECKIN_BYPASS', { ...bypass, propertyId })}
                  className="w-full shrink-0 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 sm:w-auto"
                >
                  Review
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {emergencyFrontdeskOperations.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-rose-800">Emergency Front Desk Operations (Blocker)</h4>
              <p className="mt-0.5 text-xs text-rose-600">Review the cloud check-in or checkout, then authorise or reject the pending physical card action.</p>
            </div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{emergencyFrontdeskOperations.length} pending</span>
          </div>
          <div className="space-y-2">
            {emergencyFrontdeskOperations.map((operation) => (
              <div key={operation.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">Emergency {operation.operationType === 'CHECK_IN' ? 'check-in' : 'checkout'}</p>
                  <p className="mt-1 text-xs text-slate-600">Reservation {String(operation.reservationId).slice(0, 8)} · {operation.reason}</p>
                </div>
                <button type="button" onClick={() => onResolve('EMERGENCY_FRONTDESK_OPERATION', { ...operation, propertyId })} className="shrink-0 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100">Review</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Pending Discounts ───────────────────────────────────────────── */}
      {pendingDiscounts?.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-amber-800">Discount Pending Approval</h4>
            <p className="mt-0.5 text-xs text-amber-700">Discounts awaiting management approval.</p>
          </div>
          <div className="space-y-2">
            {pendingDiscounts.map((disc) => (
              <div key={disc.id} className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm transition-colors hover:border-amber-300 sm:flex-row sm:items-center">
                <div>
                  <p className="font-mono font-semibold tabular-nums text-slate-900">
                    {formatMoney(disc.amount, currency)} <span className="font-sans text-amber-700">({disc.percentage}%)</span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">Reason: <span className="font-medium text-slate-800">{disc.reason}</span></p>
                </div>
                <button
                  type="button"
                  onClick={() => onResolve('DISCOUNT_APPROVAL', disc)}
                  className="w-full shrink-0 rounded-lg border border-amber-300 bg-white px-4 py-2 text-center text-xs font-semibold text-amber-800 transition hover:bg-amber-100 sm:w-auto"
                >
                  Review
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}
