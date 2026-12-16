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
    iconColor: 'text-sky-300',
    iconBorder: 'border-sky-400/30',
    iconBg: 'rgba(14,165,233,0.16)',
    activeBg: 'linear-gradient(135deg, rgba(14,165,233,0.16), rgba(37,99,235,0.08))',
    activeBorder: 'rgba(56,189,248,0.32)',
    barColor: '#38bdf8',
  },
  {
    title: 'System Control',
    desc: 'POS sessions and financial sync',
    Icon: SlidersHorizontal,
    iconColor: 'text-violet-300',
    iconBorder: 'border-violet-400/30',
    iconBg: 'rgba(139,92,246,0.16)',
    activeBg: 'linear-gradient(135deg, rgba(139,92,246,0.16), rgba(109,40,217,0.08))',
    activeBorder: 'rgba(167,139,250,0.32)',
    barColor: '#a78bfa',
  },
  {
    title: 'Financial Review',
    desc: 'Folios, balances and rate checks',
    Icon: FileCheck2,
    iconColor: 'text-emerald-300',
    iconBorder: 'border-emerald-400/30',
    iconBg: 'rgba(16,185,129,0.16)',
    activeBg: 'linear-gradient(135deg, rgba(16,185,129,0.16), rgba(13,148,136,0.08))',
    activeBorder: 'rgba(52,211,153,0.32)',
    barColor: '#34d399',
  },
  {
    title: 'Cash Control',
    desc: 'Handovers and bank deposits',
    Icon: Banknote,
    iconColor: 'text-amber-300',
    iconBorder: 'border-amber-400/30',
    iconBg: 'rgba(245,158,11,0.16)',
    activeBg: 'linear-gradient(135deg, rgba(245,158,11,0.16), rgba(217,119,6,0.08))',
    activeBorder: 'rgba(251,191,36,0.32)',
    barColor: '#fbbf24',
  },
  {
    title: 'Final Sign-off',
    desc: 'Confirm readiness and roll the date',
    Icon: ShieldCheck,
    iconColor: 'text-[#E5C17B]',
    iconBorder: 'border-[#E5C17B]/35',
    iconBg: 'rgba(99,102,241,0.16)',
    activeBg: 'linear-gradient(135deg, rgba(99,102,241,0.18), rgba(124,58,237,0.1))',
    activeBorder: 'rgba(129,140,248,0.34)',
    barColor: '#818cf8',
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
            <div
              className="mb-6 flex h-20 w-20 items-center justify-center rounded-[24px] border border-[#E5C17B]/35"
              style={{
                background: 'linear-gradient(135deg,rgba(99,102,241,0.22),rgba(124,58,237,0.14))',
                boxShadow: '0 0 48px rgba(99,102,241,0.28)',
              }}
            >
              <ShieldCheck className="h-10 w-10 text-[#E5C17B]" />
            </div>

            <h3 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {confirmExecution ? 'Confirm Room Charges Before Posting' : 'Ready to Close Business Day'}
            </h3>
            <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-slate-400">
              {confirmExecution
                ? 'Review the complete posting proposal below. No room charge has been posted yet.'
                : <>You are closing <span className="font-semibold text-[#E5C17B]">{format(businessDate, 'dd MMM yyyy')}</span> for <span className="font-semibold text-[#F8F6F0]">{data.property.name}</span>. This posts nightly room charges and advances the business calendar.</>}
            </p>

            {blockers > 0 ? (
              <div className="mt-7 w-full max-w-xl rounded-2xl border border-rose-400/25 bg-rose-400/[0.07] p-5 text-left">
                <div className="flex items-start gap-3.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-rose-200">Cannot Execute Audit</h4>
                      {nextBlockerStep >= 0 && (
                        <button
                          type="button"
                          onClick={() => setStep(nextBlockerStep)}
                          className="rounded-lg border border-rose-300/30 bg-rose-400/15 px-3 py-1 text-xs font-bold text-rose-200 transition hover:bg-rose-400/25"
                        >
                          Jump to {STEPS[nextBlockerStep].title} →
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-rose-300/80">
                      Resolve <strong>{blockers}</strong> blocking control{blockers === 1 ? '' : 's'} before posting the close package.
                    </p>
                    {blockerLabels.length > 0 && (
                      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 text-xs text-rose-200/85">
                        {blockerLabels.map((label) => (
                          <li key={label} className="rounded-lg border border-rose-400/15 bg-black/20 px-2.5 py-1.5">
                            • {label}
                          </li>
                        ))}
                      </ul>
                    )}
                    {forceCloseShifts.length > 0 && (
                      <div className="mt-5 border-t border-rose-400/15 pt-4">
                        <p className="text-[11px] leading-relaxed text-amber-200/80">
                          Use the exception control only after asking Front Desk and each waiter/cashier to close and reconcile their own shift. A force close can interrupt pending offline work or cloud synchronization and leaves the shift unreconciled.
                        </p>
                        <button
                          type="button"
                          onClick={() => { setForceCloseError(''); setForceCloseOpen(true); }}
                          disabled={executing || auditIsRunning}
                          className="mt-3 inline-flex items-center gap-2 rounded-xl border border-amber-300/35 bg-amber-400/10 px-3.5 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-400/20 disabled:cursor-not-allowed disabled:opacity-50"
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
                  <div className="rounded-xl border border-white/[.08] bg-white/[.03] p-4">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Gross room charges</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-white">{formatMoney(proposedGross)}</p>
                  </div>
                  <div className="rounded-xl border border-amber-400/20 bg-amber-400/[.06] p-4">
                    <p className="text-[10px] uppercase tracking-wider text-amber-300/70">Discounts / concessions</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-amber-200">-{formatMoney(proposedDiscount)}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[.06] p-4">
                    <p className="text-[10px] uppercase tracking-wider text-emerald-300/70">Net to post ({proposedCharges.length} rooms)</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-emerald-200">{formatMoney(proposedNet)}</p>
                  </div>
                  <div className="rounded-xl border border-rose-400/20 bg-rose-400/[.06] p-4">
                    <p className="text-[10px] uppercase tracking-wider text-rose-300/70">Estimated amenity COGS</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-rose-200">{formatMoney(proposedAmenityCost)}</p>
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
                            ? 'border-[#E5C17B]/45 bg-[#E5C17B]/15 text-[#F6DFB0]'
                            : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      value={chargeSearch}
                      onChange={(e) => setChargeSearch(e.target.value)}
                      placeholder="Filter room, guest, conf…"
                      className="h-9 w-full rounded-xl border border-white/[0.09] bg-[#14161D] pl-9 pr-3 text-xs text-[#F8F6F0] placeholder:text-zinc-500 outline-none focus:border-[#E5C17B]/55"
                    />
                  </div>
                </div>

                <div className="max-h-[42vh] overflow-auto rounded-xl border border-white/[.08]">
                  <table className="w-full min-w-[960px] text-left text-xs">
                    <thead className="sticky top-0 bg-[#10182b] text-[10px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="px-3 py-3">Room / Guest</th>
                        <th className="px-3 py-3">Confirmation</th>
                        <th className="px-3 py-3 text-right">Gross</th>
                        <th className="px-3 py-3 text-right">Discount</th>
                        <th className="px-3 py-3 text-right">Net Folio</th>
                        <th className="px-3 py-3 text-right text-[#E5C17B]">Net Accom (4050)</th>
                        <th className="px-3 py-3 text-right text-[#E5C17B]">VAT (2200)</th>
                        <th className="px-3 py-3 text-right text-[#E5C17B]">SC (2210)</th>
                        <th className="px-3 py-3 text-right text-amber-300">Food Alloc (4250)</th>
                        <th className="px-3 py-3 text-right text-rose-300">Amenity COGS</th>
                        <th className="px-3 py-3 text-right text-emerald-300">Contribution</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[.06]">
                      {filteredCharges.map((item) => {
                        const rb = item.rateBreakdown;
                        const policyBadge = rb?.corporateOverrideApplied
                          ? (rb.complimentaryFoodAllocation > 0 ? 'Food Included (Corporate Rate)' : 'Food Excluded (Corporate Rate)')
                          : (rb?.foodAllocationSuppressed ? 'Food Suppressed (Discounted)' : null);
                        return (
                          <tr key={item.operationId || item.id} className="hover:bg-white/[.02]">
                            <td className="px-3 py-3 text-slate-200">
                              <span className="font-semibold text-white">Room {item.roomNumber}</span>
                              <span className="ml-2 text-slate-400">{item.guestName}</span>
                              {rb?.corporateOverrideApplied && (
                                <span className="ml-1.5 rounded bg-sky-500/20 px-1 py-0.5 text-[9px] font-medium text-sky-300">Corporate</span>
                              )}
                              {policyBadge && <span className="ml-1.5 rounded bg-white/[.06] px-1 py-0.5 text-[9px] font-medium text-slate-300">{policyBadge}</span>}
                            </td>
                            <td className="px-3 py-3 text-slate-500">{item.confirmationNumber || '—'}</td>
                            <td className="px-3 py-3 text-right text-slate-300 tabular-nums">
                              {formatMoney(Number(item.grossAmount || item.amount || 0))}
                            </td>
                            <td className="px-3 py-3 text-right text-amber-300 tabular-nums">
                              {Number(item.discountAmount || 0) > 0 ? (
                                <span>-{formatMoney(Number(item.discountAmount))}</span>
                              ) : (
                                '—'
                              )}
                              {item.discountReason ? <span className="block text-[9px] text-slate-500">{item.discountReason}</span> : null}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-emerald-300 tabular-nums">
                              {formatMoney(Number(item.netAmount ?? item.amount ?? 0))}
                            </td>
                            <td className="px-3 py-3 text-right text-slate-300 tabular-nums">
                              {rb ? formatMoney(rb.netAccommodation) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right text-slate-300 tabular-nums">
                              {rb ? formatMoney(rb.vat) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right text-slate-300 tabular-nums">
                              {rb ? formatMoney(rb.serviceCharge) : '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-medium text-amber-300 tabular-nums">
                              {rb ? (
                                rb.complimentaryFoodAllocation > 0 ? (
                                  formatMoney(rb.complimentaryFoodAllocation)
                                ) : (
                                  <span className="text-[10px] text-slate-500">{rb.suppressionReason ? 'Suppressed' : 'Excluded'}</span>
                                )
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-medium text-rose-200 tabular-nums">
                              {formatMoney(Number(item.guestCount || 1) * amenityPerGuestCost)}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-emerald-200 tabular-nums">
                              {rb ? formatMoney(Number(rb.netAccommodation || 0) - Number(item.guestCount || 1) * amenityPerGuestCost) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="border-t border-white/10 bg-white/[.03] font-semibold">
                      <tr>
                        <td className="px-3 py-3 text-slate-200" colSpan={2}>Totals</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedGross)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-amber-300">-{formatMoney(proposedDiscount)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-emerald-300">{formatMoney(proposedNet)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.netAccommodation || 0), 0))}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.vat || 0), 0))}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.serviceCharge || 0), 0))}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-amber-300">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.complimentaryFoodAllocation || 0), 0))}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-rose-200">{formatMoney(proposedAmenityCost)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-emerald-200">{formatMoney(proposedCharges.reduce((s: number, i) => s + Number(i.rateBreakdown?.netAccommodation || 0) - Number(i.guestCount || 1) * amenityPerGuestCost, 0))}</td>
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
                    onClick={() => setConfirmExecution(false)}
                    disabled={executing}
                    className="rounded-xl border border-white/10 px-5 py-3 text-sm font-semibold text-slate-300 hover:bg-white/[.05]"
                  >
                    Back to summary
                  </button>
                  <button
                    onClick={onExecute}
                    disabled={executing || (auditIsRunning && !recoveryAvailable)}
                    className="rounded-xl bg-emerald-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-[0_8px_28px_rgba(16,185,129,0.28)] hover:bg-emerald-400 disabled:opacity-60"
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
                        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-left transition hover:border-white/20 hover:bg-white/[0.05]"
                      >
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{s.title}</p>
                        <p className={`mt-1.5 text-xs font-bold ${clear ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {clear ? '✓ Clear' : `${count.warnings} notice${count.warnings === 1 ? '' : 's'}`}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Proposed Posting Snapshot */}
                <div className="grid grid-cols-3 gap-3 rounded-2xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.06] p-4 text-left">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#E5C17B]/80">Rooms to post</p>
                    <p className="mt-1 font-mono text-lg font-bold text-[#F8F6F0]">{proposedCharges.length}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#E5C17B]/80">Net folio posting</p>
                    <p className="mt-1 font-mono text-lg font-bold text-emerald-300">{formatMoney(proposedNet)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#E5C17B]/80">Discounts applied</p>
                    <p className="mt-1 font-mono text-lg font-bold text-amber-300">-{formatMoney(proposedDiscount)}</p>
                  </div>
                </div>

                <div className="mx-auto max-w-sm">
                  <button
                    onClick={() => setConfirmExecution(true)}
                    disabled={executing || (auditIsRunning && !recoveryAvailable)}
                    className="relative flex w-full items-center justify-center gap-2.5 overflow-hidden rounded-2xl px-8 py-4 text-base font-bold text-white transition-all hover:opacity-90 disabled:opacity-60"
                    style={{
                      background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 50%, #6366f1 100%)',
                      boxShadow: '0 0 32px rgba(99,102,241,0.35)',
                    }}
                  >
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white/10 via-transparent to-transparent" />
                    <Zap className="h-5 w-5" />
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
          className="!fixed !top-2 !right-2 !bottom-2 !left-2 !flex !h-auto !max-h-none !min-h-0 !w-auto !max-w-none !translate-x-0 !translate-y-0 data-open:animate-none data-closed:animate-none flex-col !gap-0 overflow-hidden rounded-3xl border-white/[0.08] p-0 shadow-[0_40px_120px_rgba(0,0,0,0.8)]"
          style={{
            background: '#060b18',
            transform: 'none',
          }}
        >
          {/* ── Header ── */}
          <div
            className="relative shrink-0 overflow-hidden px-4 py-4 sm:px-7 sm:py-5"
            style={{ background: '#07090f', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
          >
            <div className="pointer-events-none absolute -left-10 -top-10 h-48 w-48 rounded-full bg-[#E5C17B]/10 blur-3xl" />
            <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-violet-600/10 blur-2xl" />

            <DialogHeader className="relative">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#E5C17B]/30"
                    style={{
                      background: 'linear-gradient(135deg,rgba(99,102,241,0.22),rgba(124,58,237,0.16))',
                      boxShadow: '0 0 28px rgba(99,102,241,0.28)',
                    }}
                  >
                    <MoonStar className="h-5 w-5 text-[#E5C17B]" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">
                      <span>Night Audit</span>
                      <span className="text-slate-700">/</span>
                      <span>Control Flow</span>
                    </div>
                    <DialogTitle className="mt-0.5 text-xl font-bold text-white">Close Business Day</DialogTitle>
                    <DialogDescription className="mt-0.5 hidden text-xs text-slate-400 sm:block">
                      Verify operational, system, financial, and cash controls before posting charges.
                    </DialogDescription>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  {nextBlockerStep >= 0 && step !== nextBlockerStep && (
                    <button
                      type="button"
                      onClick={() => setStep(nextBlockerStep)}
                      className="hidden items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-400/20 sm:inline-flex"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                      Next blocker ({STEPS[nextBlockerStep].title})
                    </button>
                  )}
                  <div className="hidden rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-2 text-right sm:block">
                    <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Business Date</p>
                    <p className="mt-0.5 font-mono text-xs font-bold text-[#E5C17B]">{format(businessDate, 'dd MMM yyyy')}</p>
                  </div>
                  <button
                    type="button"
                    disabled={executing}
                    onClick={() => onOpenChange(false)}
                    aria-label="Close audit wizard"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </DialogHeader>

            {/* Progress bar */}
            <div className="relative mt-4 flex items-center gap-3">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="h-full rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progress}%`, background: `linear-gradient(90deg, ${currentStep.barColor}, #a78bfa)` }}
                />
              </div>
              <span className="w-12 text-right font-mono text-[11px] font-bold tabular-nums text-slate-400">
                {step + 1} / {STEPS.length}
              </span>
            </div>
          </div>

          {executing && (
            <div
              className="absolute inset-0 z-30 flex items-center justify-center bg-[#09090B]/95 px-5 backdrop-blur-md sm:px-10"
              role="dialog"
              aria-modal="true"
              aria-labelledby="night-audit-execution-title"
              aria-describedby="night-audit-execution-description"
            >
              <div className="w-full max-w-2xl rounded-3xl border border-[#E5C17B]/25 bg-[#111216] p-6 shadow-[0_24px_90px_rgba(0,0,0,0.75)] ring-1 ring-white/[0.04] sm:p-9">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]">
                      <Loader2 className="h-6 w-6 animate-spin" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">
                          Night Audit in progress
                        </p>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5C17B]/25 bg-[#E5C17B]/10 px-2.5 py-0.5 text-[10px] font-medium text-[#E5C17B]">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#E5C17B]" />
                          {activePhaseLabel}
                        </span>
                      </div>
                      <h3 id="night-audit-execution-title" className="mt-1.5 text-2xl font-bold tracking-tight text-white">Night Audit is being completed</h3>
                      <p id="night-audit-execution-description" className="mt-1.5 text-sm leading-relaxed text-slate-400">
                        The close transaction is running atomically and status is being monitored live. Keep this window open until finished.
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-xs font-bold text-[#E5C17B]">
                    {String(Math.floor(executionElapsed / 60)).padStart(2, '0')}:{String(executionElapsed % 60).padStart(2, '0')}
                  </span>
                </div>

                <div className="mt-7 space-y-3">
                  {EXECUTION_STAGES.map((stage, index) => {
                    const Icon = stage.icon;
                    const complete = index < displayedExecutionStage;
                    const active = index === displayedExecutionStage;
                    return (
                      <div
                        key={stage.title}
                        className={`flex items-center gap-3 rounded-2xl border px-4 py-3 transition-colors ${
                          active
                            ? 'border-[#E5C17B]/35 bg-[#E5C17B]/[0.08]'
                            : complete
                            ? 'border-emerald-400/15 bg-emerald-400/[0.04]'
                            : 'border-white/[0.06] bg-white/[0.02]'
                        }`}
                        aria-current={active ? 'step' : undefined}
                        aria-live={active ? 'polite' : undefined}
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                            complete
                              ? 'bg-emerald-400/15 text-emerald-300'
                              : active
                              ? 'bg-[#E5C17B]/15 text-[#E5C17B]'
                              : 'bg-white/[0.04] text-slate-600'
                          }`}
                        >
                          {complete ? <Check className="h-4 w-4" /> : active ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-semibold ${active ? 'text-white' : complete ? 'text-emerald-200' : 'text-slate-500'}`}>{stage.title}</p>
                          {active && <p className="mt-0.5 text-xs text-slate-400">{stage.detail}</p>}
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">
                          {complete ? 'Done' : active ? 'Working' : 'Queued'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="mt-6 h-1.5 overflow-hidden rounded-full bg-white/[0.07]"
                  role="progressbar"
                  aria-label="Night Audit execution progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(((displayedExecutionStage + 1) / EXECUTION_STAGES.length) * 100)}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#E5C17B] via-amber-300 to-emerald-400 transition-all duration-700"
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
          <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[290px_1fr]">
            {/* ── Sidebar ── */}
            <div
              className="flex min-h-0 flex-col overflow-hidden border-r border-white/[0.06]"
              style={{ background: '#07090f' }}
            >
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-12 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <div className="space-y-1.5">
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
                        onClick={() => setStep(idx)}
                        className={`group relative flex w-full items-center gap-3 overflow-hidden rounded-2xl px-3.5 py-3 text-left text-sm transition-all duration-200 ${
                          isActive
                            ? 'text-white shadow-lg'
                            : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                        }`}
                        style={
                          isActive
                            ? {
                                background: item.activeBg,
                                border: `1px solid ${item.activeBorder}`,
                              }
                            : { border: '1px solid transparent' }
                        }
                      >
                        {isActive && (
                          <span
                            className="absolute inset-y-[10px] left-0 w-[3px] rounded-full"
                            style={{ background: item.barColor, boxShadow: `0 0 8px ${item.barColor}` }}
                          />
                        )}

                        <span
                          className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-all duration-200 ${
                            isStepClear
                              ? 'border-emerald-400/25 bg-emerald-400/15 text-emerald-300'
                              : isActive
                              ? `${item.iconBorder} ${item.iconColor}`
                              : 'border-white/[0.06] bg-white/[0.03] text-slate-500 group-hover:text-slate-300'
                          }`}
                          style={isActive && !isStepClear ? { background: item.iconBg } : undefined}
                        >
                          {isStepClear ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                        </span>

                        <span className="relative z-10 min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <b className="block truncate text-[13px]">{idx + 1}. {item.title}</b>
                            {idx < 4 && (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                  hasBlockers
                                    ? 'bg-rose-400/15 text-rose-300'
                                    : hasWarnings
                                    ? 'bg-amber-400/15 text-amber-300'
                                    : 'bg-emerald-400/15 text-emerald-300'
                                }`}
                              >
                                {hasBlockers ? counts.blockers : hasWarnings ? counts.warnings : 'OK'}
                              </span>
                            )}
                          </span>
                          <small className="mt-0.5 block truncate text-[10px] leading-relaxed opacity-70">{item.desc}</small>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Readiness Summary Card */}
                <div
                  className="mt-5 rounded-2xl border p-4"
                  style={{
                    borderColor: blockers > 0 ? 'rgba(244,63,94,0.2)' : 'rgba(52,211,153,0.2)',
                    background: blockers > 0 ? 'rgba(244,63,94,0.06)' : 'rgba(52,211,153,0.06)',
                  }}
                >
                  <p className={`text-[9px] font-bold uppercase tracking-[0.2em] ${blockers > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                    {blockers > 0 ? `${blockers} Blocking Controls` : 'All Blockers Cleared'}
                  </p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                    {blockers > 0
                      ? 'Resolve highlighted controls in each step before executing the business-date close.'
                      : 'Every close control is verified. Proceed to Final Sign-off to review and post charges.'}
                  </p>
                </div>
              </div>
            </div>

            {/* ── Content area ── */}
            <div className="flex min-w-0 flex-col overflow-hidden" style={{ background: '#060b18' }}>
              <div
                className="shrink-0 border-b border-white/[0.05] px-4 py-4 sm:px-8 sm:py-5"
                style={{ background: 'rgba(255,255,255,0.015)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] ${currentStep.iconColor} ${currentStep.iconBorder}`}
                        style={{ background: currentStep.iconBg }}
                      >
                        Step {String(step + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Control Review</span>
                    </div>
                    <h3 className="mt-2.5 text-2xl font-bold tracking-tight text-white">{currentStep.title}</h3>
                    <p className="mt-0.5 text-sm text-slate-400">{currentStep.desc}</p>
                  </div>

                  {step < 4 && (
                    <div className="flex items-center gap-2">
                      {stepCounts[step].blockers > 0 ? (
                        <span className="rounded-full border border-rose-400/25 bg-rose-400/10 px-3 py-1 text-xs font-bold text-rose-300">
                          {stepCounts[step].blockers} blocker{stepCounts[step].blockers === 1 ? '' : 's'}
                        </span>
                      ) : stepCounts[step].warnings > 0 ? (
                        <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-3 py-1 text-xs font-bold text-amber-300">
                          {stepCounts[step].warnings} notice{stepCounts[step].warnings === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 text-xs font-bold text-emerald-300">
                          ✓ Step clear
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pb-10 sm:p-7 sm:pb-12 md:p-8">
                <div
                  className="min-h-full rounded-2xl border border-white/[0.06] p-4 sm:p-6 md:p-8"
                  style={{ background: 'rgba(255,255,255,0.02)' }}
                >
                  {renderStepContent()}
                </div>
              </div>

              <div
                className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.05] px-4 py-4 sm:px-8"
                style={{ background: 'rgba(255,255,255,0.015)' }}
              >
                <button
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  disabled={step === 0}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-semibold text-slate-300 transition-all hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>

                <div className="flex items-center gap-2">
                  {!isLastStep && step < STEPS.length - 1 && (
                    <button
                      onClick={() => setStep(STEPS.length - 1)}
                      className="hidden h-10 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 text-xs font-semibold text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-200 sm:inline-flex"
                    >
                      Skip to Final Sign-off
                    </button>
                  )}
                  {!isLastStep && (
                    <button
                      onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E5C17B]/40 px-5 text-sm font-bold text-[#09090B] bg-[#E5C17B] transition-all hover:bg-[#F3DDA8]"
                      style={{ background: 'linear-gradient(135deg,#6366f1,#7c3aed)' }}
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
        <DialogContent className="max-w-2xl border-amber-400/25 bg-[#11151f] text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-200">
              <AlertTriangle className="h-5 w-5" /> Force close shifts — exception only
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              This closes and submits the listed POS and Front Desk sessions without a physical cash declaration. The existing shift review and approval process remains required.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-xl border border-rose-400/25 bg-rose-400/[0.08] p-4 text-sm leading-relaxed text-rose-100">
              <strong className="text-rose-200">Before continuing:</strong> coordinate with the Front Desk operator and every waiter/cashier. They should close and reconcile their own shifts first. Forcing closure may interrupt unsynchronized offline activity, cause later sync conflicts, and leave cash unverified.
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Shifts that will be locked</p>
              <div className="max-h-44 space-y-2 overflow-auto">
                {forceCloseShifts.map((shift) => (
                  <div key={`${shift.type}-${shift.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] px-3 py-2 text-xs">
                    <div><span className="font-semibold text-white">{shift.name}</span><span className="ml-2 text-slate-500">{shift.type} · {shift.owner}</span><span className="block text-[10px] text-slate-500">Expected {formatMoney(shift.expectedCash)}</span></div>
                    <label className="shrink-0 text-right text-[10px] text-slate-500">Declared cash
                      <input type="number" min="0" step="0.01" value={declaredCashByShift[shift.id] || ''} onChange={(event) => setDeclaredCashByShift((current) => ({ ...current, [shift.id]: event.target.value }))} placeholder={shift.expectedCash > 0 ? 'Required' : '0'} className="mt-1 block w-28 rounded-lg border border-white/[0.1] bg-black/20 px-2 py-1.5 text-right text-xs text-white outline-none focus:border-amber-300/50" />
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 text-xs text-slate-300">
              <input type="checkbox" checked={forceCloseAcknowledged} onChange={(event) => setForceCloseAcknowledged(event.target.checked)} className="mt-0.5 accent-amber-400" />
              <span>I have coordinated with the responsible Front Desk and POS teams, or this is a documented emergency requiring Night Audit intervention.</span>
            </label>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300" htmlFor="force-close-reason">Reason for exception</label>
              <textarea id="force-close-reason" value={forceCloseReason} onChange={(event) => setForceCloseReason(event.target.value)} rows={3} placeholder="Document who was contacted and why Night Audit must intervene…" className="w-full resize-none rounded-xl border border-white/[0.1] bg-black/20 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-amber-300/50" />
            </div>
            {forceCloseError && <p className="rounded-lg border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-200">{forceCloseError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setForceCloseOpen(false)} disabled={forceClosing} className="rounded-xl border border-white/[0.1] px-4 py-2.5 text-sm font-semibold text-slate-300 hover:bg-white/[0.05]">Cancel</button>
              <button type="button" onClick={handleForceClose} disabled={forceClosing || !forceCloseAcknowledged || forceCloseReason.trim().length < 10 || !forceCloseCashReady} className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50">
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
