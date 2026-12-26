import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import type { NightAuditExecutionPhase } from '@/lib/night-audit-execution';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertTriangle,
  Banknote,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  Loader2,
  MoonStar,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import { NightAuditData } from '@/types/night-audit';
import { ResolutionManager, ResolutionAction } from '@/components/night-audit/resolution-manager';
import { OperationsReview } from './audit-wizard-steps/operations-review';
import { SystemControlReview } from './audit-wizard-steps/system-control-review';
import { FinancialReview } from './audit-wizard-steps/financial-review';
import { CashControlReview } from './audit-wizard-steps/cash-control-review';

const STEPS = [
  {
    title: 'Operations',
    desc: 'Arrivals, departures and room status',
    Icon: Building2,
    iconClass: 'border-sky-200 bg-sky-50 text-sky-700',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
    activeClass: 'border-slate-300 bg-white text-slate-900 shadow-sm',
    barColor: '#0284c7',
  },
  {
    title: 'System Control',
    desc: 'POS sessions and financial sync',
    Icon: SlidersHorizontal,
    iconClass: 'border-violet-200 bg-violet-50 text-violet-700',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-700',
    activeClass: 'border-slate-300 bg-white text-slate-900 shadow-sm',
    barColor: '#7c3aed',
  },
  {
    title: 'Financial Review',
    desc: 'Folios, balances and rate checks',
    Icon: FileCheck2,
    iconClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    activeClass: 'border-slate-300 bg-white text-slate-900 shadow-sm',
    barColor: '#059669',
  },
  {
    title: 'Cash Control',
    desc: 'Handovers and bank deposits',
    Icon: Banknote,
    iconClass: 'border-amber-200 bg-amber-50 text-amber-700',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    activeClass: 'border-slate-300 bg-white text-slate-900 shadow-sm',
    barColor: '#d97706',
  },
  {
    title: 'Final Sign-off',
    desc: 'Confirm readiness and roll the date',
    Icon: ShieldCheck,
    iconClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    activeClass: 'border-slate-300 bg-white text-slate-900 shadow-sm',
    barColor: '#4f46e5',
  },
];

const EXECUTION_STAGES = [
  { title: 'Preparing the audit', detail: 'Locking the business date and verifying the final control snapshot.', icon: ShieldCheck },
  { title: 'Posting room charges', detail: 'Applying eligible room, tax, discount, and folio postings exactly once.', icon: FileCheck2 },
  { title: 'Reconciling operations', detail: 'Finalizing POS, Front Desk, payments, journals, and operational exceptions.', icon: SlidersHorizontal },
  { title: 'Rolling the business date', detail: 'Advancing the property calendar after all postings are committed.', icon: MoonStar },
  { title: 'Finalizing the close package', detail: 'Saving the audit result and preparing the completion report.', icon: Check },
];

const EXECUTION_PHASE_LABELS: Record<NightAuditExecutionPhase, string> = {
  STARTING: 'Locking business date',
  IN_PROGRESS: 'Executing close snapshot',
  POSTING: 'Posting charges & journals',
  FINALIZING: 'Finalizing close package',
  COMPLETED: 'Completed',
  COMPLETED_WITH_EXCEPTIONS: 'Completed with exceptions',
  FAILED: 'Execution failed',
};

function getPhaseFloor(phase?: NightAuditExecutionPhase | null): number {
  switch (phase) {
    case 'IN_PROGRESS':
      return 1;
    case 'POSTING':
      return 2;
    case 'FINALIZING':
      return 3;
    case 'COMPLETED':
    case 'COMPLETED_WITH_EXCEPTIONS':
      return EXECUTION_STAGES.length - 1;
    default:
      return 0;
  }
}

interface AuditWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: NightAuditData;
  onExecute: () => void;
  executing: boolean;
  executionPhase?: NightAuditExecutionPhase | null;
  onRefresh: () => void | Promise<void>;
}

export function AuditWizard({
  open,
  onOpenChange,
  data,
  onExecute,
  executing,
  executionPhase,
  onRefresh,
}: AuditWizardProps) {
  const [step, setStep] = useState(0);
  const [resolutionAction, setResolutionAction] = useState<ResolutionAction>(null);
  const [confirmExecution, setConfirmExecution] = useState(false);
  const [executionStage, setExecutionStage] = useState(0);
  const [executionElapsed, setExecutionElapsed] = useState(0);
  const [chargeSearch, setChargeSearch] = useState('');
  const [chargeFilter, setChargeFilter] = useState<'all' | 'discounted' | 'corporate'>('all');
  const [forceCloseOpen, setForceCloseOpen] = useState(false);
  const [forceCloseAcknowledged, setForceCloseAcknowledged] = useState(false);
  const [forceCloseReason, setForceCloseReason] = useState('');
  const [forceClosing, setForceClosing] = useState(false);
  const [forceCloseError, setForceCloseError] = useState('');
  const [declaredCashByShift, setDeclaredCashByShift] = useState<Record<string, string>>({});

  const forceCloseShifts = [...(data.system.openPosSessions || []).map((session: unknown) => {
    const item = session as Record<string, unknown>;
    const outlet = item.outlet as Record<string, unknown> | undefined;
    return {
    id: String(item.id),
    type: 'POS',
    name: String(outlet?.name || 'POS register'),
    owner: String(item.openedByName || 'Assigned POS operator'),
    expectedCash: Number(item.expectedCash || 0),
  }; }), ...(data.system.openFrontdeskSessions || []).map((session: unknown) => {
    const item = session as Record<string, unknown>;
    return {
    id: String(item.id),
    type: 'FRONT DESK',
    name: String(item.shiftReference || 'Front Desk shift'),
    owner: String(item.staffName || 'Assigned Front Desk operator'),
    expectedCash: Number(item.expectedCash || 0),
  }; })];
  const forceCloseCashReady = forceCloseShifts.every((shift) =>
    shift.expectedCash <= 0 || (declaredCashByShift[shift.id] !== undefined && declaredCashByShift[shift.id] !== ''),
  );

  const handleForceClose = async () => {
    if (!forceCloseAcknowledged || forceCloseReason.trim().length < 10 || forceClosing) return;
    setForceClosing(true);
    setForceCloseError('');
    try {
      const response = await fetch('/api/v1/night-audit/force-close-shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: data.property.id,
          shiftIds: forceCloseShifts.map((shift) => shift.id),
          reason: forceCloseReason.trim(),
          acknowledged: forceCloseAcknowledged,
          declaredCashByShift: Object.fromEntries(forceCloseShifts.map((shift) => [shift.id, declaredCashByShift[shift.id]]).filter(([, value]) => value !== undefined && value !== '')),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error?.message || payload?.message || 'The shifts could not be force-closed.');
      setForceCloseOpen(false);
      setForceCloseAcknowledged(false);
      setForceCloseReason('');
      setDeclaredCashByShift({});
      await onRefresh();
    } catch (error) {
      setForceCloseError(error instanceof Error ? error.message : 'The shifts could not be force-closed.');
    } finally {
      setForceClosing(false);
    }
  };

  useEffect(() => {
    if (!executing) {
      const resetTimer = window.setTimeout(() => {
        setExecutionStage(0);
        setExecutionElapsed(0);
      }, 0);
      return () => window.clearTimeout(resetTimer);
    }

    const timer = window.setInterval(() => {
      // Advance visual preparation/reconciliation smoothly up to stage 3, holding
      // the final close-package step until the server actually reports completion.
      setExecutionStage((current) => Math.min(current + 1, EXECUTION_STAGES.length - 2));
    }, 2400);
    const clock = window.setInterval(() => {
      setExecutionElapsed((s) => s + 1);
    }, 1000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(clock);
    };
  }, [executing]);

  const displayedExecutionStage = Math.min(
    EXECUTION_STAGES.length - 1,
    Math.max(executionStage, getPhaseFloor(executionPhase)),
  );
  const activePhaseLabel =
    (executionPhase && EXECUTION_PHASE_LABELS[executionPhase]) || 'Monitoring server progress';

  const businessDate = data.businessDate ? new Date(data.businessDate) : new Date();
  const blockers = data.summary?.blockers || 0;
  const auditIsRunning = data.auditState === 'IN_PROGRESS' || data.auditState === 'POSTING';
  const recoveryAvailable = Boolean(data.auditRecoveryAvailable);

  const systemOrderIds = new Set((data.system.openPosOrders || []).map((order) => order.id));
  const systemSessionIds = new Set((data.system.openPosSessions || []).map((session) => session.id));
  const additionalFnbOpenOrders = (data.fnb?.exceptions?.openOrders || []).filter((order) => !systemOrderIds.has(order.id));
  const additionalFnbOpenSessions = (data.fnb?.exceptions?.openSessions || []).filter((session) => !systemSessionIds.has(session.id));

  const stepCounts = useMemo(() => {
    const opsBlockers = (data.operational.arrivals?.length || 0) + (data.operational.departures?.length || 0);
    const opsWarnings = data.operational.roomReconciliation?.filter((r) => r.issue).length || 0;

    const sysBlockers =
      (data.system.openPosSessions?.length || 0) +
      (data.system.openFrontdeskSessions?.length || 0) +
      (data.system.shiftReviews?.length || 0) +
      (data.system.financialSyncConflicts?.length || 0) +
      (data.system.openPosOrders?.length || 0) +
      additionalFnbOpenOrders.length +
      additionalFnbOpenSessions.length;

    const finBlockers =
      (data.financial.unverifiedComplimentary?.filter((c) => c.status === 'PENDING_NIGHT_AUDIT').length || 0) +
      (data.financial.pendingCheckInBypasses?.length || 0) +
      (data.financial.pendingCityLedgerApprovals?.length || 0) +
      (data.financial.pendingReinstatementApprovals?.length || 0) +
      (data.financial.emergencyFrontdeskOperations?.length || 0) +
      (data.financial.paymentCorrections?.length || 0) +
      (data.financial.eventHall?.blockers || 0) +
      (data.financial.guestAmenity?.blockers?.length || 0);

    const finWarnings =
      (data.financial.pendingDiscounts?.length || 0) +
      (data.financial.pendingGuestFolioTransfers?.length || 0) +
      (data.financial.pendingGuestCreditApplications?.length || 0) +
      (data.financial.eventHall?.warnings || 0) +
      (data.financial.guestAmenity?.zeroCostItems?.length || 0);

    const cashBlockers = (data.cash.unverifiedTransactions?.filter((t) => t.verificationStatus === 'UNVERIFIED').length || 0);
    const cashWarnings = (data.cash.cashHandovers?.length || 0) + (data.cash.pendingCashDrops?.length || 0);

    return [
      { blockers: opsBlockers, warnings: opsWarnings },
      { blockers: sysBlockers, warnings: 0 },
      { blockers: finBlockers, warnings: finWarnings },
      { blockers: cashBlockers, warnings: cashWarnings },
      { blockers, warnings: data.summary?.warnings || 0 },
    ];
  }, [data, additionalFnbOpenOrders.length, additionalFnbOpenSessions.length, blockers]);

  const nextBlockerStep = stepCounts.slice(0, 4).findIndex((s) => s.blockers > 0);

  const blockerLabels = [
    data.operational.arrivals?.length ? `Pending check-ins (${data.operational.arrivals.length})` : null,
    data.operational.departures?.length ? `Pending check-outs (${data.operational.departures.length})` : null,
    data.system.openPosSessions?.length ? `Open POS sessions (${data.system.openPosSessions.length})` : null,
    data.system.openFrontdeskSessions?.length ? `Open Front Desk shifts (${data.system.openFrontdeskSessions.length})` : null,
    data.system.shiftReviews?.length ? `Cashier shifts awaiting review (${data.system.shiftReviews.length})` : null,
    data.system.financialSyncConflicts?.length ? `Financial sync conflicts (${data.system.financialSyncConflicts.length})` : null,
    data.system.openPosOrders?.length ? `Open POS orders (${data.system.openPosOrders.length})` : null,
    data.financial.unverifiedComplimentary?.length ? `Unverified complimentary records (${data.financial.unverifiedComplimentary.length})` : null,
    data.financial.pendingCheckInBypasses?.length ? `Pending check-in bypasses (${data.financial.pendingCheckInBypasses.length})` : null,
    data.financial.pendingCityLedgerApprovals?.length ? `City Ledger approvals (${data.financial.pendingCityLedgerApprovals.length})` : null,
    data.financial.pendingReinstatementApprovals?.length ? `Reservation reinstatement approvals (${data.financial.pendingReinstatementApprovals.length})` : null,
    data.financial.emergencyFrontdeskOperations?.length ? `Emergency front-desk operations (${data.financial.emergencyFrontdeskOperations.length})` : null,
    data.financial.paymentCorrections?.length ? `Payment corrections awaiting review (${data.financial.paymentCorrections.length})` : null,
    data.financial.eventHall?.blockers ? `Event/hall revenue postings missing (${data.financial.eventHall.blockers})` : null,
    data.cash.unverifiedTransactions?.length ? `Unverified transactions (${data.cash.unverifiedTransactions.length})` : null,
    additionalFnbOpenOrders.length ? `Additional F&B open orders (${additionalFnbOpenOrders.length})` : null,
    additionalFnbOpenSessions.length ? `Additional F&B open sessions (${additionalFnbOpenSessions.length})` : null,
  ].filter(Boolean) as string[];

  const isLastStep = step === STEPS.length - 1;
  const progress = ((step + 1) / STEPS.length) * 100;
  const proposedCharges = useMemo(() => data.financial.pendingNightAuditPostings || [], [data.financial.pendingNightAuditPostings]);
  const currency = data.property.baseCurrency || 'NGN';
  const formatMoney = (value: number) =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);

  const proposedGross = proposedCharges.reduce((sum: number, item) => sum + Number(item.grossAmount || item.amount || 0), 0);
  const proposedDiscount = proposedCharges.reduce((sum: number, item) => sum + Number(item.discountAmount || 0), 0);
  const proposedNet = proposedCharges.reduce(
    (sum: number, item) => sum + Number(item.netAmount ?? Number(item.amount || 0) - Number(item.discountAmount || 0)),
    0,
  );
  const amenityPerGuestCost = Number(data.financial.guestAmenity?.perGuestCost || 0);
  const proposedAmenityCost = proposedCharges.reduce(
    (sum: number, item) => sum + Number(item.guestCount || 1) * amenityPerGuestCost,
    0,
  );

  const filteredCharges = useMemo(() => {
    const q = chargeSearch.trim().toLowerCase();
    return proposedCharges.filter((item) => {
      if (chargeFilter === 'discounted' && !(Number(item.discountAmount || 0) > 0)) return false;
      if (chargeFilter === 'corporate' && !item.rateBreakdown?.corporateOverrideApplied) return false;
      if (!q) return true;
      return (
        String(item.roomNumber || '').toLowerCase().includes(q) ||
        String(item.guestName || '').toLowerCase().includes(q) ||
        String(item.confirmationNumber || '').toLowerCase().includes(q)
      );
    });
  }, [proposedCharges, chargeSearch, chargeFilter]);

  const handleResolve = (actionType: NonNullable<ResolutionAction>['type'], item: unknown) => {
    setResolutionAction({ type: actionType, item } as ResolutionAction);
  };
  const handleResolutionSuccess = async () => {
    setResolutionAction(null);
    await onRefresh();
  };

  const renderStepContent = () => {
    switch (step) {
      case 0:
        return <OperationsReview data={data} onResolve={handleResolve} />;
      case 1:
        return <SystemControlReview data={data} onResolve={handleResolve} />;
      case 2:
        return <FinancialReview data={data} onResolve={handleResolve} onRefresh={onRefresh} />;
      case 3:
        return <CashControlReview data={data} onResolve={handleResolve} />;
      case 4:
        return (
          <div className="flex flex-col items-center py-6 text-center">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-200 bg-indigo-50 text-indigo-700 shadow-xs">
              <ShieldCheck className="h-8 w-8" />
            </div>

            <h3 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {confirmExecution ? 'Confirm Room Charges Before Posting' : 'Ready to Close Business Day'}
            </h3>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-500">
              {confirmExecution
                ? 'Review the complete posting proposal below. No room charge has been posted yet.'
                : <>You are closing <span className="font-mono font-semibold text-slate-900">{format(businessDate, 'dd MMM yyyy')}</span> for <span className="font-semibold text-slate-900">{data.property.name}</span>. This posts nightly room charges and advances the business calendar.</>}
            </p>

            {blockers > 0 ? (
              <div className="mt-7 w-full max-w-xl rounded-2xl border border-rose-200 bg-rose-50/60 p-5 text-left">
                <div className="flex items-start gap-3.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold text-rose-900">Cannot Execute Audit</h4>
                      {nextBlockerStep >= 0 && (
                        <button
                          type="button"
                          onClick={() => setStep(nextBlockerStep)}
                          className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                        >
                          Jump to {STEPS[nextBlockerStep].title} →
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-rose-700">
                      Resolve <strong>{blockers}</strong> blocking control{blockers === 1 ? '' : 's'} before posting the close package.
                    </p>
                    {blockerLabels.length > 0 && (
                      <ul className="mt-3 grid gap-1.5 text-xs text-rose-800 sm:grid-cols-2">
                        {blockerLabels.map((label) => (
                          <li key={label} className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5">
                            • {label}
                          </li>
                        ))}
                      </ul>
                    )}
                    {forceCloseShifts.length > 0 && (
                      <div className="mt-5 border-t border-rose-200 pt-4">
                        <p className="text-[11px] leading-relaxed text-amber-800">
                          Use the exception control only after asking Front Desk and each waiter/cashier to close and reconcile their own shift. A force close can interrupt pending offline work or cloud synchronization and leaves the shift unreconciled.
                        </p>
                        <button
                          type="button"
                          onClick={() => { setForceCloseError(''); setForceCloseOpen(true); }}
                          disabled={executing || auditIsRunning}
                          className="mt-3 inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <AlertTriangle className="h-4 w-4" /> Force close open shifts
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : confirmExecution ? (
              <div className="mt-7 w-full max-w-5xl text-left">
                <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Gross room charges</p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">{formatMoney(proposedGross)}</p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">Discounts / concessions</p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-800">-{formatMoney(proposedDiscount)}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">Net to post ({proposedCharges.length} rooms)</p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-800">{formatMoney(proposedNet)}</p>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-700">Estimated amenity COGS</p>
                    <p className="mt-1 font-mono text-xl font-bold tabular-nums text-rose-800">{formatMoney(proposedAmenityCost)}</p>
                  </div>
                </div>

                {/* Search & Filter Toolbar */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    {([
                      { key: 'all', label: `All (${proposedCharges.length})` },
                      { key: 'discounted', label: 'Discounted' },
                      { key: 'corporate', label: 'Corporate' },
                    ] as const).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setChargeFilter(tab.key)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                          chargeFilter === tab.key
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={chargeSearch}
                      onChange={(e) => setChargeSearch(e.target.value)}
                      placeholder="Filter room, guest, conf…"
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-900/5"
                    />
                  </div>
                </div>

                <div className="max-h-[42vh] overflow-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full min-w-[960px] text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-3">Room / Guest</th>
                        <th className="px-3 py-3">Confirmation</th>
                        <th className="px-3 py-3 text-right">Gross</th>
                        <th className="px-3 py-3 text-right">Discount</th>
                        <th className="px-3 py-3 text-right">Net Folio</th>
                        <th className="px-3 py-3 text-right text-indigo-700">Net Accom (4050)</th>
                        <th className="px-3 py-3 text-right text-indigo-700">VAT (2200)</th>
                        <th className="px-3 py-3 text-right text-indigo-700">SC (2210)</th>
                        <th className="px-3 py-3 text-right text-amber-700">Food Alloc (4250)</th>
                        <th className="px-3 py-3 text-right text-rose-700">Amenity COGS</th>
                        <th className="px-3 py-3 text-right text-emerald-700">Contribution</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCharges.map((item) => {
                        const rb = item.rateBreakdown;
                        const policyBadge = rb?.corporateOverrideApplied
                          ? (rb.complimentaryFoodAllocation > 0 ? 'Food Included (Corporate Rate)' : 'Food Excluded (Corporate Rate)')
                          : (rb?.foodAllocationSuppressed ? 'Food Suppressed (Discounted)' : null);
                        return (
                          <tr key={item.operationId || item.id} className="hover:bg-slate-50/70">
                            <td className="px-3 py-3 text-slate-700">
                              <span className="font-semibold text-slate-900">Room {item.roomNumber}</span>
                              <span className="ml-2 text-slate-500">{item.guestName}</span>
                              {rb?.corporateOverrideApplied && (
                                <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-200">Corporate</span>
                              )}
                              {policyBadge && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-600">{policyBadge}</span>}
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-500">{item.confirmationNumber || '—'}</td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                              {formatMoney(Number(item.grossAmount || item.amount || 0))}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-700">
                              {Number(item.discountAmount || 0) > 0 ? (
                                <span>-{formatMoney(Number(item.discountAmount))}</span>
                              ) : (
                                '—'
                              )}
                              {item.discountReason ? <span className="block font-sans text-[9px] text-slate-500">{item.discountReason}</span> : null}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-emerald-700">
                              {formatMoney(Number(item.netAmount ?? item.amount ?? 0))}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                              {rb ? formatMoney(rb.netAccommodation) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                              {rb ? formatMoney(rb.vat) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                              {rb ? formatMoney(rb.serviceCharge) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-amber-700">
                              {rb ? (
                                rb.complimentaryFoodAllocation > 0 ? (
                                  formatMoney(rb.complimentaryFoodAllocation)
                                ) : (
                                  <span className="font-sans text-[10px] text-slate-400">{rb.suppressionReason ? 'Suppressed' : 'Excluded'}</span>
                                )
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-medium tabular-nums text-rose-700">
                              {formatMoney(Number(item.guestCount || 1) * amenityPerGuestCost)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-emerald-700">
                              {rb ? formatMoney(Number(rb.netAccommodation || 0) - Number(item.guestCount || 1) * amenityPerGuestCost) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                      <tr>
                        <td className="px-3 py-3" colSpan={2}>Totals</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">{formatMoney(proposedGross)}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-700">-{formatMoney(proposedDiscount)}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-700">{formatMoney(proposedNet)}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.netAccommodation || 0), 0))}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.vat || 0), 0))}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.serviceCharge || 0), 0))}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-700">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.complimentaryFoodAllocation || 0), 0))}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-rose-700">{formatMoney(proposedAmenityCost)}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-700">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.netAccommodation || 0) - Number(i.guestCount || 1) * amenityPerGuestCost, 0))}</td>
                      </tr>
                    </tfoot>
                  </table>
                  {!filteredCharges.length && (
                    <p className="p-8 text-center text-sm text-slate-500">
                      {proposedCharges.length ? 'No proposed charges match the active filter.' : 'No new room charges are proposed. The audit will still complete its other close controls.'}
                    </p>
                  )}
                </div>

                <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setConfirmExecution(false)}
                    disabled={executing}
                    className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Back to summary
                  </button>
                  <button
                    type="button"
                    onClick={onExecute}
                    disabled={executing || (auditIsRunning && !recoveryAvailable)}
                    className="rounded-lg bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {executing ? 'Posting and closing…' : recoveryAvailable ? 'Recover and Retry Audit' : 'Confirm and Execute Night Audit'}
                  </button>
                </div>
                <p className="mt-3 text-center text-[11px] text-slate-500">
                  By confirming, you approve the listed gross charges, discounts, and net folio postings.
                </p>
              </div>
            ) : (
              <div className="mt-7 w-full max-w-2xl space-y-6">
                {/* 4-Area Readiness Summary */}
                <div className="grid grid-cols-2 gap-3 text-left sm:grid-cols-4">
                  {STEPS.slice(0, 4).map((s, idx) => {
                    const count = stepCounts[idx];
                    const clear = count.blockers === 0 && count.warnings === 0;
                    return (
                      <button
                        key={s.title}
                        type="button"
                        onClick={() => setStep(idx)}
                        className="rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-slate-300 hover:bg-slate-50"
                      >
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{s.title}</p>
                        <p className={`mt-1.5 text-xs font-semibold ${clear ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {clear ? '✓ Clear' : `${count.warnings} notice${count.warnings === 1 ? '' : 's'}`}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Proposed Posting Snapshot */}
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left sm:grid-cols-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Rooms to post</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">{proposedCharges.length}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Net folio posting</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700">{formatMoney(proposedNet)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Discounts applied</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-700">-{formatMoney(proposedDiscount)}</p>
                  </div>
                </div>

                <div className="mx-auto max-w-sm">
                  <button
                    type="button"
                    onClick={() => setConfirmExecution(true)}
                    disabled={executing || (auditIsRunning && !recoveryAvailable)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-8 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
                  >
                    <Zap className="h-4 w-4" />
                    Review Charges &amp; Continue
                  </button>
                  <p className="mt-3 text-center text-[11px] text-slate-500">
                    {auditIsRunning && !recoveryAvailable
                      ? 'This audit is still running. Retry becomes available automatically if the run becomes stale.'
                      : 'This action is logged against your auditor session and cannot be undone.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        );
      default:
        return null;
    }
  };

  const currentStep = STEPS[step];

  return (
    <>
      <Dialog open={open} onOpenChange={(nextOpen) => { if (!executing) onOpenChange(nextOpen); }}>
        <DialogContent
          showCloseButton={false}
          className="!fixed !top-0 !right-0 !bottom-0 !left-0 !flex !h-dvh !max-h-none !min-h-0 !w-auto !max-w-none !translate-x-0 !translate-y-0 data-open:animate-none data-closed:animate-none flex-col !gap-0 overflow-hidden rounded-none border-0 bg-[#f6f7f9] p-0 text-slate-900 shadow-2xl sm:!top-2 sm:!right-2 sm:!bottom-2 sm:!left-2 sm:!h-auto sm:rounded-2xl sm:border sm:border-slate-200"
          style={{ transform: 'none' }}
        >
          {/* ── Header ── */}
          <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-4 sm:px-7 sm:py-5">
            <DialogHeader className="text-left">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-900 text-white">
                    <MoonStar className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      <span>Night Audit</span>
                      <span className="text-slate-300">/</span>
                      <span>Control Flow</span>
                    </div>
                    <DialogTitle className="mt-0.5 text-lg font-bold text-slate-900 sm:text-xl">Close Business Day</DialogTitle>
                    <DialogDescription className="mt-0.5 hidden text-xs text-slate-500 sm:block">
                      Verify operational, system, financial, and cash controls before posting charges.
                    </DialogDescription>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  {nextBlockerStep >= 0 && step !== nextBlockerStep && (
                    <button
                      type="button"
                      onClick={() => setStep(nextBlockerStep)}
                      className="hidden items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 sm:inline-flex"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Next blocker ({STEPS[nextBlockerStep].title})
                    </button>
                  )}
                  <div className="hidden rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-right sm:block">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-500">Business Date</p>
                    <p className="mt-0.5 font-mono text-xs font-bold tabular-nums text-slate-900">{format(businessDate, 'dd MMM yyyy')}</p>
                  </div>
                  <button
                    type="button"
                    disabled={executing}
                    onClick={() => onOpenChange(false)}
                    aria-label="Close audit wizard"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </DialogHeader>

            {/* Progress bar */}
            <div className="mt-4 flex items-center gap-3">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progress}%`, backgroundColor: currentStep.barColor }}
                />
              </div>
              <span className="w-12 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-500">
                {step + 1} / {STEPS.length}
              </span>
            </div>
          </div>

          {executing && (
            <div
              className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/40 px-5 backdrop-blur-sm sm:px-10"
              role="dialog"
              aria-modal="true"
              aria-labelledby="night-audit-execution-title"
              aria-describedby="night-audit-execution-description"
            >
              <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-700">
                          Night Audit in progress
                        </p>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-medium text-indigo-700">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-600" />
                          {activePhaseLabel}
                        </span>
                      </div>
                      <h3 id="night-audit-execution-title" className="mt-1.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Night Audit is being completed</h3>
                      <p id="night-audit-execution-description" className="mt-1 text-sm leading-relaxed text-slate-500">
                        The close transaction is running atomically and status is being monitored live. Keep this window open until finished.
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-bold tabular-nums text-slate-900">
                    {String(Math.floor(executionElapsed / 60)).padStart(2, '0')}:{String(executionElapsed % 60).padStart(2, '0')}
                  </span>
                </div>

                <div className="mt-6 space-y-2.5">
                  {EXECUTION_STAGES.map((stage, index) => {
                    const Icon = stage.icon;
                    const complete = index < displayedExecutionStage;
                    const active = index === displayedExecutionStage;
                    return (
                      <div
                        key={stage.title}
                        className={`flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors ${
                          active
                            ? 'border-indigo-200 bg-indigo-50/70'
                            : complete
                            ? 'border-emerald-200 bg-emerald-50/50'
                            : 'border-slate-200 bg-slate-50/50'
                        }`}
                        aria-current={active ? 'step' : undefined}
                        aria-live={active ? 'polite' : undefined}
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                            complete
                              ? 'border-emerald-200 bg-white text-emerald-600'
                              : active
                              ? 'border-indigo-200 bg-white text-indigo-600'
                              : 'border-slate-200 bg-white text-slate-400'
                          }`}
                        >
                          {complete ? <Check className="h-4 w-4" /> : active ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-semibold ${active ? 'text-slate-900' : complete ? 'text-emerald-800' : 'text-slate-500'}`}>{stage.title}</p>
                          {active && <p className="mt-0.5 text-xs text-slate-600">{stage.detail}</p>}
                        </div>
                        <span className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${complete ? 'text-emerald-700' : active ? 'text-indigo-700' : 'text-slate-400'}`}>
                          {complete ? 'Done' : active ? 'Working' : 'Queued'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="mt-6 h-1.5 overflow-hidden rounded-full bg-slate-100"
                  role="progressbar"
                  aria-label="Night Audit execution progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(((displayedExecutionStage + 1) / EXECUTION_STAGES.length) * 100)}
                >
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-700"
                    style={{ width: `${((displayedExecutionStage + 1) / EXECUTION_STAGES.length) * 100}%` }}
                  />
                </div>
                <p className="mt-3 text-center text-[11px] text-slate-500">
                  Business date: {format(businessDate, 'dd MMM yyyy')} · Completion summary will appear automatically.
                </p>
              </div>
            </div>
          )}

          {/* ── Main layout ── */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:grid md:grid-cols-[280px_1fr]">
            {/* ── Sidebar (horizontal step strip on mobile, vertical rail on desktop) ── */}
            <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 md:flex md:min-h-0 md:flex-col md:overflow-hidden md:border-r md:border-b-0">
              <div className="overflow-x-auto overscroll-contain p-2.5 [scrollbar-width:none] md:min-h-0 md:flex-1 md:overflow-y-auto md:p-3.5 md:pb-12 [&::-webkit-scrollbar]:hidden">
                <div className="flex gap-1.5 md:flex-col md:space-y-1.5 md:gap-0">
                  {STEPS.map((item, idx) => {
                    const { Icon } = item;
                    const isActive = step === idx;
                    const counts = stepCounts[idx];
                    const hasBlockers = counts.blockers > 0;
                    const hasWarnings = counts.warnings > 0;
                    const isStepClear = idx < 4 && !hasBlockers && !hasWarnings;

                    return (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => setStep(idx)}
                        className={`group relative flex shrink-0 items-center gap-2 overflow-hidden rounded-xl border px-2.5 py-2 text-left text-xs transition-all md:w-full md:gap-3 md:px-3 md:py-2.5 md:text-sm ${
                          isActive
                            ? item.activeClass
                            : 'border-slate-200/70 bg-white/60 text-slate-600 hover:bg-white hover:text-slate-900 md:border-transparent md:bg-transparent md:hover:bg-white/70'
                        }`}
                      >
                        {isActive && (
                          <span
                            className="absolute inset-x-2.5 bottom-0 h-[2.5px] rounded-full md:inset-x-auto md:inset-y-2.5 md:left-0 md:h-auto md:w-[3px]"
                            style={{ backgroundColor: item.barColor }}
                          />
                        )}

                        <span
                          className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors md:h-8 md:w-8 md:rounded-lg ${
                            isStepClear
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : isActive
                              ? item.iconClass
                              : 'border-slate-200 bg-white text-slate-500 group-hover:text-slate-700'
                          }`}
                        >
                          {isStepClear ? <Check className="h-3 w-3 md:h-3.5 md:w-3.5" /> : <Icon className="h-3 w-3 md:h-3.5 md:w-3.5" />}
                        </span>

                        <span className="relative z-10 min-w-0 md:flex-1">
                          <span className="flex items-center justify-between gap-1.5 md:gap-2">
                            <b className="block whitespace-nowrap text-xs font-semibold md:truncate md:text-[13px]">{idx + 1}. {item.title}</b>
                            {idx < 4 && (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                  hasBlockers
                                    ? 'bg-rose-100 text-rose-700'
                                    : hasWarnings
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-700'
                                }`}
                              >
                                {hasBlockers ? counts.blockers : hasWarnings ? counts.warnings : 'OK'}
                              </span>
                            )}
                          </span>
                          <small className="mt-0.5 hidden truncate text-[10px] leading-relaxed text-slate-500 md:block">{item.desc}</small>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Readiness Summary Card (desktop sidebar) */}
                <div
                  className={`mt-5 hidden rounded-xl border p-3.5 md:block ${
                    blockers > 0
                      ? 'border-rose-200 bg-rose-50/70'
                      : 'border-emerald-200 bg-emerald-50/70'
                  }`}
                >
                  <p className={`text-[10px] font-semibold uppercase tracking-[0.16em] ${blockers > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {blockers > 0 ? `${blockers} Blocking Control${blockers === 1 ? '' : 's'}` : 'All Blockers Cleared'}
                  </p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                    {blockers > 0
                      ? 'Resolve highlighted controls in each step before executing the business-date close.'
                      : 'Every close control is verified. Proceed to Final Sign-off to review and post charges.'}
                  </p>
                </div>
              </div>
            </div>

            {/* ── Content area ── */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#f6f7f9]">
              <div className="shrink-0 border-b border-slate-200 bg-white/80 px-4 py-4 sm:px-8 sm:py-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${currentStep.badgeClass}`}>
                        Step {String(step + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Control Review</span>
                    </div>
                    <h3 className="mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{currentStep.title}</h3>
                    <p className="mt-0.5 text-sm text-slate-500">{currentStep.desc}</p>
                  </div>

                  {step < 4 && (
                    <div className="flex items-center gap-2">
                      {stepCounts[step].blockers > 0 ? (
                        <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
                          {stepCounts[step].blockers} blocker{stepCounts[step].blockers === 1 ? '' : 's'}
                        </span>
                      ) : stepCounts[step].warnings > 0 ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                          {stepCounts[step].warnings} notice{stepCounts[step].warnings === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                          ✓ Step clear
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pb-10 sm:p-6 sm:pb-12 md:p-8">
                <div className="min-h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6 md:p-8">
                  {renderStepContent()}
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3.5 sm:px-8">
                <button
                  type="button"
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  disabled={step === 0}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>

                <div className="flex items-center gap-2">
                  {!isLastStep && step < STEPS.length - 1 && (
                    <button
                      type="button"
                      onClick={() => setStep(STEPS.length - 1)}
                      className="hidden h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 sm:inline-flex"
                    >
                      Skip to Final Sign-off
                    </button>
                  )}
                  {!isLastStep && (
                    <button
                      type="button"
                      onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-800"
                    >
                      Continue <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={forceCloseOpen} onOpenChange={(next) => !forceClosing && setForceCloseOpen(next)}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto border-slate-200 bg-white text-slate-900 shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-800">
              <AlertTriangle className="h-5 w-5 text-amber-600" /> Force close shifts — exception only
            </DialogTitle>
            <DialogDescription className="text-slate-500">
              This closes and submits the listed POS and Front Desk sessions without a physical cash declaration. The existing shift review and approval process remains required.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-relaxed text-rose-900">
              <strong className="text-rose-950">Before continuing:</strong> coordinate with the Front Desk operator and every waiter/cashier. They should close and reconcile their own shifts first. Forcing closure may interrupt unsynchronized offline activity, cause later sync conflicts, and leave cash unverified.
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Shifts that will be locked</p>
              <div className="max-h-44 space-y-2 overflow-auto">
                {forceCloseShifts.map((shift) => (
                  <div key={`${shift.type}-${shift.id}`} className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <div className="min-w-0"><span className="font-semibold text-slate-900">{shift.name}</span><span className="ml-2 text-slate-500">{shift.type} · {shift.owner}</span><span className="block font-mono text-[10px] tabular-nums text-slate-500">Expected {formatMoney(shift.expectedCash)}</span></div>
                    <label className="shrink-0 text-left text-[10px] font-medium text-slate-500 sm:text-right">Declared cash
                      <input type="number" min="0" step="0.01" value={declaredCashByShift[shift.id] || ''} onChange={(event) => setDeclaredCashByShift((current) => ({ ...current, [shift.id]: event.target.value }))} placeholder={shift.expectedCash > 0 ? 'Required' : '0'} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15 sm:w-28" />
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700">
              <input type="checkbox" checked={forceCloseAcknowledged} onChange={(event) => setForceCloseAcknowledged(event.target.checked)} className="mt-0.5 accent-amber-600" />
              <span>I have coordinated with the responsible Front Desk and POS teams, or this is a documented emergency requiring Night Audit intervention.</span>
            </label>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="force-close-reason">Reason for exception</label>
              <textarea id="force-close-reason" value={forceCloseReason} onChange={(event) => setForceCloseReason(event.target.value)} rows={3} placeholder="Document who was contacted and why Night Audit must intervene…" className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15" />
            </div>
            {forceCloseError && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{forceCloseError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setForceCloseOpen(false)} disabled={forceClosing} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" onClick={handleForceClose} disabled={forceClosing || !forceCloseAcknowledged || forceCloseReason.trim().length < 10 || !forceCloseCashReady} className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50">
                {forceClosing && <Loader2 className="h-4 w-4 animate-spin" />} {forceClosing ? 'Closing shifts…' : 'Force close & submit for review'}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ResolutionManager
        action={resolutionAction}
        onClose={() => setResolutionAction(null)}
        onSuccess={handleResolutionSuccess}
      />
    </>
  );
}
