import React, { useEffect, useState } from 'react';
import { format } from 'date-fns';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Building2, SlidersHorizontal, FileCheck2, Banknote, ShieldCheck,
  Check, MoonStar, AlertTriangle, ChevronLeft, ChevronRight, Zap,
  Loader2,
} from 'lucide-react';
import { NightAuditData } from '@/types/night-audit';
import { ResolutionManager, ResolutionAction } from '@/components/night-audit/resolution-manager';
import { OperationsReview } from './audit-wizard-steps/operations-review';
import { SystemControlReview } from './audit-wizard-steps/system-control-review';
import { FinancialReview } from './audit-wizard-steps/financial-review';
import { CashControlReview } from './audit-wizard-steps/cash-control-review';

const STEPS = [
  { title: 'Operations',      desc: 'Arrivals, departures and room status',  Icon: Building2,        accent: 'from-sky-500/20 to-blue-500/10',    iconColor: 'text-sky-300',    iconBorder: 'border-sky-400/25',    iconBg: 'rgba(14,165,233,0.14)' },
  { title: 'System Control',  desc: 'POS sessions and financial sync',       Icon: SlidersHorizontal, accent: 'from-violet-500/20 to-purple-500/10', iconColor: 'text-violet-300', iconBorder: 'border-violet-400/25', iconBg: 'rgba(139,92,246,0.14)' },
  { title: 'Financial Review', desc: 'Folios, balances and rate checks',      Icon: FileCheck2,       accent: 'from-emerald-500/20 to-teal-500/10', iconColor: 'text-emerald-300', iconBorder: 'border-emerald-400/25', iconBg: 'rgba(16,185,129,0.14)' },
  { title: 'Cash Control',    desc: 'Handovers and bank deposits',           Icon: Banknote,         accent: 'from-amber-500/20 to-yellow-500/10', iconColor: 'text-amber-300',  iconBorder: 'border-amber-400/25',  iconBg: 'rgba(245,158,11,0.14)' },
  { title: 'Final Sign-off',  desc: 'Confirm readiness and roll the date',   Icon: ShieldCheck,      accent: 'from-indigo-500/20 to-violet-500/10', iconColor: 'text-indigo-300', iconBorder: 'border-indigo-400/25', iconBg: 'rgba(99,102,241,0.14)' },
];

const EXECUTION_STAGES = [
  { title: 'Preparing the audit', detail: 'Locking the business date and verifying the final control snapshot.', icon: ShieldCheck },
  { title: 'Posting room charges', detail: 'Applying eligible room, tax, discount, and folio postings exactly once.', icon: FileCheck2 },
  { title: 'Reconciling operations', detail: 'Finalizing POS, Front Desk, payments, journals, and operational exceptions.', icon: SlidersHorizontal },
  { title: 'Rolling the business date', detail: 'Advancing the property calendar after all postings are committed.', icon: MoonStar },
  { title: 'Finalizing the close package', detail: 'Saving the audit result and preparing the completion report.', icon: Check },
];

interface AuditWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: NightAuditData;
  onExecute: () => void;
  executing: boolean;
  onRefresh: () => void | Promise<void>;
}

export function AuditWizard({ open, onOpenChange, data, onExecute, executing, onRefresh }: AuditWizardProps) {
  const [step, setStep] = useState(0);
  const [resolutionAction, setResolutionAction] = useState<ResolutionAction>(null);
  const [confirmExecution, setConfirmExecution] = useState(false);
  const [executionStage, setExecutionStage] = useState(0);

  useEffect(() => {
    if (!executing) {
      setExecutionStage(0);
      return;
    }

    // The API remains authoritative; this gives the operator useful progress
    // feedback while the single server transaction completes. The final
    // stage intentionally remains visible until the API resolves.
    const timer = window.setInterval(() => {
      setExecutionStage((current) => Math.min(current + 1, EXECUTION_STAGES.length - 1));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [executing]);

  useEffect(() => {
    if (!executing) return;

    // Large properties may take longer than a normal request window. Keep
    // refreshing the authoritative audit status while the execute request is
    // still completing so the operator is never left with a stale screen.
    const poller = window.setInterval(() => {
      void Promise.resolve(onRefresh()).catch(() => {
        // A single refresh failure must not interrupt the audit execution.
        // The execute response remains authoritative.
      });
    }, 5000);

    return () => window.clearInterval(poller);
  }, [executing, onRefresh]);

  const businessDate = data.businessDate ? new Date(data.businessDate) : new Date();
  const blockers = data.summary?.blockers || 0;
  const auditIsRunning = data.auditState === 'IN_PROGRESS' || data.auditState === 'POSTING';
  const recoveryAvailable = Boolean(data.auditRecoveryAvailable);
  const systemOrderIds = new Set((data.system.openPosOrders || []).map((order: any) => order.id));
  const systemSessionIds = new Set((data.system.openPosSessions || []).map((session: any) => session.id));
  const additionalFnbOpenOrders = (data.fnb?.exceptions?.openOrders || []).filter((order: any) => !systemOrderIds.has(order.id));
  const additionalFnbOpenSessions = (data.fnb?.exceptions?.openSessions || []).filter((session: any) => !systemSessionIds.has(session.id));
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
  const proposedCharges = data.financial?.pendingNightAuditPostings || [];
  const currency = data.property.baseCurrency || 'NGN';
  const formatMoney = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
  const proposedGross = proposedCharges.reduce((sum: number, item: any) => sum + Number(item.grossAmount || item.amount || 0), 0);
  const proposedDiscount = proposedCharges.reduce((sum: number, item: any) => sum + Number(item.discountAmount || 0), 0);
  const proposedNet = proposedCharges.reduce((sum: number, item: any) => sum + Number(item.netAmount ?? (Number(item.amount || 0) - Number(item.discountAmount || 0))), 0);
  const amenityPerGuestCost = Number(data.financial.guestAmenity?.perGuestCost || 0);
  const proposedAmenityCost = proposedCharges.reduce((sum: number, item: any) => sum + (Number(item.guestCount || 1) * amenityPerGuestCost), 0);

  const handleResolve = (actionType: string, item: any) => {
    setResolutionAction({ type: actionType as any, item });
  };
  const handleResolutionSuccess = async () => {
    setResolutionAction(null);
    await onRefresh();
  };

  const renderStepContent = () => {
    switch (step) {
      case 0: return <OperationsReview data={data} onResolve={handleResolve} />;
      case 1: return <SystemControlReview data={data} onResolve={handleResolve} />;
      case 2: return <FinancialReview data={data} onResolve={handleResolve} />;
      case 3: return <CashControlReview data={data} onResolve={handleResolve} />;
      case 4: return (
        <div className="flex flex-col items-center py-10 text-center">
          {/* Glow icon */}
          <div
            className="mb-8 flex h-24 w-24 items-center justify-center rounded-[28px] border border-indigo-400/25"
            style={{ background: 'linear-gradient(135deg,rgba(99,102,241,0.20),rgba(124,58,237,0.14))', boxShadow: '0 0 48px rgba(99,102,241,0.25)' }}
          >
            <ShieldCheck className="h-11 w-11 text-indigo-300" />
          </div>
          <h3 className="text-3xl font-bold tracking-tight text-white">{confirmExecution ? 'Confirm Room Charges Before Posting' : 'Ready to Close Business Day'}</h3>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-500">
            {confirmExecution
              ? 'Review the complete proposal below. No room charge has been posted yet.'
              : <>You are about to close the business date for <span className="font-semibold text-indigo-300">{format(businessDate, 'dd MMM yyyy')}</span>. This will post room charges and roll the system date forward.</>}
          </p>

          {blockers > 0 ? (
            <div className="mt-8 flex w-full max-w-lg items-start gap-4 rounded-2xl border border-rose-400/25 bg-rose-400/[0.07] p-5 text-left">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
              <div>
                <h4 className="font-bold text-rose-200">Cannot Execute Audit</h4>
                <p className="mt-1 text-sm text-rose-300/80">
                  There are <strong>{blockers}</strong> unresolved blocking controls. Resolve them in the previous steps before continuing.
                </p>
                {blockerLabels.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-rose-200/80">
                    {blockerLabels.map((label) => <li key={label}>• {label}</li>)}
                  </ul>
                )}
              </div>
            </div>
          ) : confirmExecution ? (
            <div className="mt-8 w-full max-w-5xl text-left">
              <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-white/[.08] bg-white/[.03] p-4"><p className="text-[10px] uppercase tracking-wider text-slate-500">Gross room charges</p><p className="mt-1 text-xl font-bold text-white">{formatMoney(proposedGross)}</p></div>
                <div className="rounded-xl border border-amber-400/20 bg-amber-400/[.06] p-4"><p className="text-[10px] uppercase tracking-wider text-amber-300/70">Discounts / concessions</p><p className="mt-1 text-xl font-bold text-amber-200">-{formatMoney(proposedDiscount)}</p></div>
                <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[.06] p-4"><p className="text-[10px] uppercase tracking-wider text-emerald-300/70">Net to post</p><p className="mt-1 text-xl font-bold text-emerald-200">{formatMoney(proposedNet)}</p></div>
                <div className="rounded-xl border border-rose-400/20 bg-rose-400/[.06] p-4"><p className="text-[10px] uppercase tracking-wider text-rose-300/70">Estimated amenity COGS</p><p className="mt-1 text-xl font-bold text-rose-200">{formatMoney(proposedAmenityCost)}</p></div>
              </div>
              <div className="max-h-[40vh] overflow-auto rounded-xl border border-white/[.08]">
                <table className="w-full min-w-[960px] text-left text-xs">
                  <thead className="sticky top-0 bg-[#10182b] text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-3">Room / Guest</th>
                      <th className="px-3 py-3">Confirmation</th>
                      <th className="px-3 py-3 text-right">Gross</th>
                      <th className="px-3 py-3 text-right">Discount</th>
                      <th className="px-3 py-3 text-right">Net Folio</th>
                      <th className="px-3 py-3 text-right text-indigo-300">Net Accom (4050)</th>
                      <th className="px-3 py-3 text-right text-indigo-300">VAT (2200)</th>
                      <th className="px-3 py-3 text-right text-indigo-300">SC (2210)</th>
                      <th className="px-3 py-3 text-right text-amber-300">Food Alloc (4250)</th>
                      <th className="px-3 py-3 text-right text-rose-300">Amenity COGS</th>
                      <th className="px-3 py-3 text-right text-emerald-300">Contribution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[.06]">
                    {proposedCharges.map((item: any) => {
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
                                <span className="text-slate-500 text-[10px]">{rb.suppressionReason ? 'Suppressed' : 'Excluded'}</span>
                              )
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-medium text-rose-200 tabular-nums">
                            {formatMoney(Number(item.guestCount || 1) * amenityPerGuestCost)}
                          </td>
                          <td className="px-3 py-3 text-right font-semibold text-emerald-200 tabular-nums">
                            {rb ? formatMoney(Number(rb.netAccommodation || 0) - (Number(item.guestCount || 1) * amenityPerGuestCost)) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t border-white/10 bg-white/[.03] font-semibold">
                    <tr>
                      <td className="px-3 py-3 text-slate-200" colSpan={2}>Totals</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i: any) => s + Number(i.grossAmount || i.amount || 0), 0))}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-amber-300">-{formatMoney(proposedCharges.reduce((s: number, i: any) => s + Number(i.discountAmount || 0), 0))}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-emerald-300">{formatMoney(proposedNet)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i: any) => s + Number(i.rateBreakdown?.netAccommodation || 0), 0))}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i: any) => s + Number(i.rateBreakdown?.vat || 0), 0))}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatMoney(proposedCharges.reduce((s: number, i: any) => s + Number(i.rateBreakdown?.serviceCharge || 0), 0))}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-amber-300">{formatMoney(proposedCharges.reduce((s: number, i: any) => s + Number(i.rateBreakdown?.complimentaryFoodAllocation || 0), 0))}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-rose-200">{formatMoney(proposedAmenityCost)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-emerald-200">{formatMoney(proposedCharges.reduce((s: number, i: any) => s + Number(i.rateBreakdown?.netAccommodation || 0) - (Number(i.guestCount || 1) * amenityPerGuestCost), 0))}</td>
                    </tr>
                  </tfoot>
                </table>
                {!proposedCharges.length && <p className="p-8 text-center text-sm text-slate-500">No new room charges are proposed. The audit will still complete its other close controls.</p>}
              </div>
              <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><button onClick={() => setConfirmExecution(false)} disabled={executing} className="rounded-xl border border-white/10 px-5 py-3 text-sm font-semibold text-slate-300 hover:bg-white/[.05]">Back to review</button><button onClick={onExecute} disabled={executing || (auditIsRunning && !recoveryAvailable)} className="rounded-xl bg-emerald-500 px-6 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60">{executing ? 'Posting and closing…' : recoveryAvailable ? 'Recover and Retry Audit' : 'Confirm and Execute Night Audit'}</button></div>
              <p className="mt-3 text-center text-[11px] text-slate-600">By confirming, you approve the listed gross charges, discounts, and net folio postings.</p>
            </div>
          ) : (
            <div className="mt-8 w-full max-w-sm">
              <button
                onClick={() => setConfirmExecution(true)}
                disabled={executing || (auditIsRunning && !recoveryAvailable)}
                className="relative flex w-full items-center justify-center gap-2.5 overflow-hidden rounded-2xl px-8 py-4 text-base font-bold text-white transition-all hover:opacity-90 disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 50%, #6366f1 100%)', boxShadow: '0 0 32px rgba(99,102,241,0.35)' }}
              >
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white/10 via-transparent to-transparent" />
                <Zap className="h-5 w-5" />
                Review Charges & Continue
              </button>
              <p className="mt-3 text-center text-[11px] text-slate-600">
                {auditIsRunning && !recoveryAvailable
                  ? 'This audit is still running. You can monitor it here; retry becomes available automatically if the run becomes stale.'
                  : 'This action is logged against your auditor session and cannot be undone.'}
              </p>
            </div>
          )}
        </div>
      );
      default: return null;
    }
  };

  const currentStep = STEPS[step];

  return (
    <>
      <Dialog open={open} onOpenChange={(nextOpen) => { if (!executing) onOpenChange(nextOpen); }}>
        <DialogContent
          className="!fixed !top-2 !right-2 !bottom-2 !left-2 !flex !h-auto !max-h-none !min-h-0 !w-auto !max-w-none !translate-x-0 !translate-y-0 data-open:animate-none data-closed:animate-none flex-col !gap-0 overflow-hidden rounded-3xl border-white/[0.08] p-0 shadow-[0_40px_120px_rgba(0,0,0,0.8)]"
          style={{
            background: '#060b18',
            transform: 'none',
          }}
        >
          {/* ── Header ── */}
          <div
            className="relative shrink-0 overflow-hidden px-4 py-4 sm:px-7 sm:py-6"
            style={{ background: '#07090f', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
          >
            {/* Ambient glow */}
            <div className="pointer-events-none absolute -left-10 -top-10 h-48 w-48 rounded-full bg-indigo-500/10 blur-3xl" />
            <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-violet-600/10 blur-2xl" />

            <DialogHeader className="relative">
              <div className="flex items-center justify-between gap-5">
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/25"
                    style={{ background: 'linear-gradient(135deg,rgba(99,102,241,0.22),rgba(124,58,237,0.16))', boxShadow: '0 0 28px rgba(99,102,241,0.28)' }}
                  >
                    <MoonStar className="h-5 w-5 text-indigo-300" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-indigo-400/70">
                      <span>Night Audit</span>
                      <span className="text-slate-700">/</span>
                      <span>Control Flow</span>
                    </div>
                    <DialogTitle className="mt-0.5 text-xl font-bold text-white">Close Business Day</DialogTitle>
                    <DialogDescription className="mt-0.5 hidden text-sm text-slate-500 sm:block">
                      Complete each control before posting charges and rolling the date.
                    </DialogDescription>
                  </div>
                </div>
                <div className="hidden rounded-2xl border border-white/[0.07] bg-white/[0.03] px-5 py-3 text-right sm:block">
                  <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-600">Business Date</p>
                  <p className="mt-1 font-mono text-sm font-bold text-indigo-300">{format(businessDate, 'dd MMM yyyy')}</p>
                </div>
              </div>
            </DialogHeader>

            {/* Progress bar */}
            <div className="relative mt-5 flex items-center gap-3">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="h-full rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progress}%`, background: 'linear-gradient(90deg,#6366f1,#a78bfa)' }}
                />
              </div>
              <span className="w-10 text-right text-[11px] font-bold tabular-nums text-slate-500">
                {step + 1} / {STEPS.length}
              </span>
            </div>
          </div>

          {executing && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#060b18]/95 px-5 backdrop-blur-md sm:px-10" role="dialog" aria-modal="true" aria-labelledby="night-audit-execution-title" aria-describedby="night-audit-execution-description">
              <div className="w-full max-w-2xl rounded-3xl border border-indigo-400/20 bg-[#0b1222] p-6 shadow-[0_24px_90px_rgba(0,0,0,0.6)] ring-1 ring-white/[0.04] sm:p-9">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/15 text-indigo-300">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-indigo-300/70">Night Audit in progress</p>
                    <h3 id="night-audit-execution-title" className="mt-1 text-2xl font-bold tracking-tight text-white">Night Audit is being completed</h3>
                    <p id="night-audit-execution-description" className="mt-2 text-sm leading-relaxed text-slate-400">The audit is being processed securely. Keep this window open until the final result is returned.</p>
                  </div>
                </div>

                <div className="mt-8 space-y-3">
                  {EXECUTION_STAGES.map((stage, index) => {
                    const Icon = stage.icon;
                    const complete = index < executionStage;
                    const active = index === executionStage;
                    return (
                      <div key={stage.title} className={`flex items-center gap-3 rounded-2xl border px-4 py-3 transition-colors ${active ? 'border-indigo-400/30 bg-indigo-400/[0.08]' : complete ? 'border-emerald-400/15 bg-emerald-400/[0.04]' : 'border-white/[0.06] bg-white/[0.02]'}`} aria-current={active ? 'step' : undefined} aria-live={active ? 'polite' : undefined}>
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${complete ? 'bg-emerald-400/15 text-emerald-300' : active ? 'bg-indigo-400/15 text-indigo-300' : 'bg-white/[0.04] text-slate-600'}`}>
                          {complete ? <Check className="h-4 w-4" /> : active ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-semibold ${active ? 'text-white' : complete ? 'text-emerald-200' : 'text-slate-500'}`}>{stage.title}</p>
                          {active && <p className="mt-0.5 text-xs text-slate-400">{stage.detail}</p>}
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-600">{complete ? 'Done' : active ? 'Working' : 'Queued'}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-white/[0.07]" role="progressbar" aria-label="Night Audit execution progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={((executionStage + 1) / EXECUTION_STAGES.length) * 100}>
                  <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-400 transition-all duration-700" style={{ width: `${((executionStage + 1) / EXECUTION_STAGES.length) * 100}%` }} />
                </div>
                <p className="mt-3 text-center text-[11px] text-slate-600">Business date: {format(businessDate, 'dd MMM yyyy')} · Your audit result will appear automatically.</p>
              </div>
            </div>
          )}

          {/* ── Main layout ── */}
          <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[280px_1fr]">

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
                    const isCompleted = step > idx;
                    return (
                      <button
                        key={item.title}
                        onClick={() => setStep(idx)}
                        className={`group relative flex w-full items-center gap-3 overflow-hidden rounded-2xl px-4 py-3.5 text-left text-sm transition-all duration-200 ${
                          isActive
                            ? 'text-white shadow-lg'
                            : 'text-slate-500 hover:bg-white/[0.04] hover:text-slate-300'
                        }`}
                        style={isActive ? {
                          background: `linear-gradient(135deg, ${item.accent.replace('from-', '').replace(' to-', ', ')})`,
                          border: `1px solid ${item.iconBorder.replace('border-', '').replace('/25', '')}26`,
                        } : { border: '1px solid transparent' }}
                      >
                        {/* Active glow line */}
                        {isActive && (
                          <span
                            className="absolute inset-y-[12px] left-0 w-[3px] rounded-full"
                            style={{ background: 'linear-gradient(180deg,#818cf8,#a78bfa)', boxShadow: '0 0 8px rgba(129,140,248,0.8)' }}
                          />
                        )}

                        {/* Icon badge */}
                        <span
                          className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-all duration-200 ${
                            isCompleted
                              ? 'border-emerald-400/25 bg-emerald-400/15 text-emerald-300'
                              : isActive
                              ? `${item.iconBorder} ${item.iconColor}`
                              : 'border-white/[0.06] bg-white/[0.03] text-slate-600 group-hover:text-slate-400'
                          }`}
                          style={isActive ? { background: item.iconBg } : undefined}
                        >
                          {isCompleted
                            ? <Check className="h-3.5 w-3.5" />
                            : <Icon className="h-3.5 w-3.5" />
                          }
                        </span>

                        <span className="relative z-10 min-w-0 flex-1">
                          <b className="block truncate text-[13px]">{idx + 1}. {item.title}</b>
                          <small className="mt-0.5 block truncate text-[10px] leading-relaxed opacity-70">{item.desc}</small>
                        </span>

                        {isActive && <ChevronRight className="relative z-10 h-3.5 w-3.5 shrink-0 opacity-60" />}
                      </button>
                    );
                  })}
                </div>

                {/* Audit protocol note */}
                <div
                  className="mt-5 rounded-2xl border border-indigo-400/15 p-4"
                  style={{ background: 'rgba(99,102,241,0.06)' }}
                >
                  <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-indigo-400/70">Audit Protocol</p>
                  <p className="mt-2 text-[11px] leading-relaxed text-indigo-300/60">
                    Every close is recorded against the active auditor and business date for full accountability and compliance.
                  </p>
                </div>
              </div>
            </div>

            {/* ── Content area ── */}
            <div className="flex min-w-0 flex-col overflow-hidden" style={{ background: '#060b18' }}>
              {/* Step header */}
              <div
                className="shrink-0 border-b border-white/[0.05] px-4 py-4 sm:px-8 sm:py-6"
                style={{ background: 'rgba(255,255,255,0.015)' }}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] ${currentStep.iconColor} ${currentStep.iconBorder}`}
                    style={{ background: currentStep.iconBg }}
                  >
                    Step {String(step + 1).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-600">Control Review</span>
                </div>
                <h3 className="mt-3 text-2xl font-bold tracking-tight text-white">{currentStep.title}</h3>
                <p className="mt-1 text-sm text-slate-500">{currentStep.desc}</p>
              </div>

              {/* Step content */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pb-10 sm:p-7 sm:pb-12 md:p-8">
                <div
                  className="min-h-full rounded-2xl border border-white/[0.06] p-4 sm:p-6 md:p-8"
                  style={{ background: 'rgba(255,255,255,0.02)' }}
                >
                  {renderStepContent()}
                </div>
              </div>

              {/* Footer navigation */}
              <div
                className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.05] px-4 py-4 sm:px-8 sm:py-5"
                style={{ background: 'rgba(255,255,255,0.015)' }}
              >
                <button
                  onClick={() => setStep(s => Math.max(0, s - 1))}
                  disabled={step === 0}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-semibold text-slate-400 transition-all hover:bg-white/[0.07] hover:text-slate-200 disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>

                {!isLastStep && (
                  <button
                    onClick={() => setStep(s => Math.min(STEPS.length - 1, s + 1))}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-indigo-400/30 px-5 text-sm font-bold text-white transition-all hover:opacity-90"
                    style={{ background: 'linear-gradient(135deg,#6366f1,#7c3aed)' }}
                  >
                    Continue <ChevronRight className="h-4 w-4" />
                  </button>
                )}
              </div>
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
