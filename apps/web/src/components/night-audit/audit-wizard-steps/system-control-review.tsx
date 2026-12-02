import React from 'react';
import { NightAuditData } from '@/types/night-audit';
import { CheckCircle2, ClipboardList, Clock3, Info, ShieldCheck } from 'lucide-react';
import { ResolutionAction } from '../resolution-manager';
import { ReviewSummaryStrip } from './review-step-header';

interface SystemControlReviewProps {
  data: NightAuditData;
  onResolve: (action: NonNullable<ResolutionAction>['type'], item: unknown) => void;
}

export function SystemControlReview({ data, onResolve }: SystemControlReviewProps) {
  const { openPosSessions, openFrontdeskSessions, shiftReviews = [], financialSyncConflicts, openPosOrders } = data.system;
  const systemOrderIds = new Set((openPosOrders || []).map((order) => order.id));
  const systemSessionIds = new Set((openPosSessions || []).map((session) => session.id));
  const fnbOpenOrders = (data.fnb?.exceptions?.openOrders || []).filter((order) => !systemOrderIds.has(order.id));
  const fnbOpenSessions = (data.fnb?.exceptions?.openSessions || []).filter((session) => !systemSessionIds.has(session.id));
  const openPosCount = (openPosSessions?.length || 0) + fnbOpenSessions.length;
  const openOrderCount = (openPosOrders?.length || 0) + fnbOpenOrders.length;
  const openFdCount = openFrontdeskSessions?.length || 0;
  const shiftReviewCount = shiftReviews.length;
  const syncConflictCount = financialSyncConflicts?.length || 0;
  const totalBlockers = openPosCount + openOrderCount + openFdCount + shiftReviewCount + syncConflictCount;
  const hasIssues = totalBlockers > 0;

  if (!hasIssues) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.07] p-5 text-sm text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.05)]">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-400/20 text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
        </span>
        <span className="font-medium">All systems and integrations are healthy.</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ReviewSummaryStrip
        blockers={totalBlockers}
        pills={[
          { label: 'Open Orders', count: openOrderCount, tone: 'rose' },
          { label: 'POS Sessions', count: openPosCount, tone: 'rose' },
          { label: 'Front Desk Shifts', count: openFdCount, tone: 'rose' },
          { label: 'Shift Reviews', count: shiftReviewCount, tone: 'amber' },
          { label: 'Sync Conflicts', count: syncConflictCount, tone: 'rose' },
        ]}
      />

      {/* ── Open POS Orders (Waiter Action Required) ───────────────────── */}
      {openPosOrders?.length > 0 && (
        <div>
          <div className="mb-3">
            <h4 className="text-sm font-bold text-rose-300">
              Open POS Orders — Waiter Action Required ({openPosOrders.length})
            </h4>
            <p className="mt-0.5 text-xs text-rose-400/70">
              These orders have not been settled or voided. Notify the responsible waiter to resolve them on their POS terminal.
            </p>
          </div>

          <div className="mb-4 flex items-start gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.05] p-4">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-400/20 bg-rose-400/10 text-rose-300">
              <Info className="h-4 w-4" />
            </span>
            <p className="mt-1 text-[13px] text-rose-200">
              The waiter must log back into their POS terminal, then settle or void each order before the business day can close.
            </p>
          </div>

          <div className="space-y-2">
            {openPosOrders.map((order) => (
              <div
                key={order.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.04] p-4 text-sm shadow-sm transition-colors hover:border-rose-400/30 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-400/10 text-rose-300">
                    <ClipboardList className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-slate-200">
                      #{order.orderNumber}
                      {order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {order.outletName} · <span className="capitalize">{order.orderType?.replace('_', ' ')}</span>
                    </p>
                    <p className="mt-1 text-xs font-semibold text-rose-300/90">
                      Waiter: {order.waiterName}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <p className="text-base font-bold tabular-nums text-white">
                    ₦{Number(order.total || 0).toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                  </p>
                  <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] ${
                    order.paymentStatus === 'UNPAID'
                      ? 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                      : 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                  }`}>
                    {order.paymentStatus}
                  </span>
                  <button
                    type="button"
                    onClick={() => onResolve('POS_ORDER', order)}
                    className="mt-1 rounded-lg border border-rose-300/30 bg-rose-300/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-rose-200 transition hover:bg-rose-300/20"
                  >
                    Void after investigation
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── F&B Open Orders ────────────────────────────────────────────── */}
      {fnbOpenOrders.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-bold text-rose-300">F&amp;B Open Orders (Blocker)</h4>
            <p className="mt-0.5 text-xs text-rose-400/70">Food and beverage orders must be settled or voided by the responsible waiter before close.</p>
          </div>
          <div className="space-y-2">
            {fnbOpenOrders.map((order) => (
              <div key={order.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.04] p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-bold text-rose-200">Order #{order.orderNumber || order.id}</p>
                  <p className="mt-0.5 text-xs text-rose-300/80">
                    {order.outlet?.name || 'F&amp;B outlet'} · Waiter: {order.serverStaff ? `${order.serverStaff.firstName} ${order.serverStaff.lastName}` : 'Assigned waiter'}
                  </p>
                </div>
                <span className="rounded-md border border-rose-400/30 bg-rose-400/10 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-rose-300">Waiter action</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── F&B Open Sessions ──────────────────────────────────────────── */}
      {fnbOpenSessions.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-bold text-rose-300">F&amp;B Open Sessions (Blocker)</h4>
            <p className="mt-0.5 text-xs text-rose-400/70">F&amp;B cashier sessions must be closed and reconciled before the business day can end.</p>
          </div>
          <div className="space-y-2">
            {fnbOpenSessions.map((session) => (
              <div key={session.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.04] p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-bold text-rose-200">{session.outlet?.name || session.outlet || 'F&amp;B outlet'}</p>
                  <p className="mt-0.5 text-xs text-rose-300/80">Opened by {session.primaryOperator ? `${session.primaryOperator.firstName} ${session.primaryOperator.lastName}` : 'Assigned cashier'}</p>
                </div>
                <span className="rounded-md border border-rose-400/30 bg-rose-400/10 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-rose-300">Cashier action</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Submitted shifts awaiting independent review ───────────────── */}
      {shiftReviews.length > 0 && (
        <div className="pt-2">
          <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h4 className="text-sm font-bold text-rose-300">Cashier Shifts Awaiting Review — Blocker ({shiftReviews.length})</h4>
              <p className="mt-0.5 text-xs text-rose-400/70">Review the cashier’s declaration and variance. Approval releases the shift for Night Audit; it does not close the shift.</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-300/25 bg-rose-300/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.12em] text-rose-200">
              <Clock3 className="h-3.5 w-3.5" /> Approval required
            </span>
          </div>
          <div className="space-y-3">
            {shiftReviews.map((shift) => {
              const variance = Number(shift.variance || 0);
              const hasVariance = Math.abs(variance) > 0.01;
              return (
                <div key={`${shift.type}-${shift.id}`} className="rounded-2xl border border-rose-300/20 bg-gradient-to-br from-rose-400/[.08] to-indigo-400/[.03] p-4 shadow-sm">
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-300/20 bg-rose-300/10 text-rose-200"><ShieldCheck className="h-5 w-5" /></span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2"><p className="font-bold text-white">{shift.displayName}</p><span className="rounded-md border border-white/10 bg-white/[.05] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">{shift.controlStatus.replaceAll('_', ' ')}</span></div>
                        <p className="mt-1 text-xs text-slate-400">Submitted by <span className="font-semibold text-slate-200">{shift.operatorName}</span>{shift.submittedAt ? ` · ${new Date(shift.submittedAt).toLocaleString()}` : ''}</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-right text-xs sm:min-w-[290px]">
                      <div className="rounded-xl border border-white/[.08] bg-black/10 px-3 py-2"><p className="text-slate-500">Expected</p><p className="mt-1 font-bold text-slate-200">₦{shift.expectedCash.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</p></div>
                      <div className="rounded-xl border border-white/[.08] bg-black/10 px-3 py-2"><p className="text-slate-500">Declared</p><p className="mt-1 font-bold text-slate-200">₦{shift.declaredCash.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</p></div>
                      <div className={`rounded-xl border px-3 py-2 ${hasVariance ? 'border-amber-300/20 bg-amber-300/[.08]' : 'border-emerald-300/20 bg-emerald-300/[.08]'}`}><p className={hasVariance ? 'text-amber-300/70' : 'text-emerald-300/70'}>Variance</p><p className={`mt-1 font-bold ${hasVariance ? 'text-amber-200' : 'text-emerald-200'}`}>₦{variance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</p></div>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col justify-between gap-3 border-t border-white/[.07] pt-3 sm:flex-row sm:items-center">
                    <p className="text-xs leading-5 text-slate-500">The cashier remains responsible for the submitted record. Any variance must include an approval reason.</p>
                    <button type="button" onClick={() => onResolve('SHIFT_REVIEW', shift)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-rose-300 sm:w-auto"><ShieldCheck className="h-4 w-4" /> Open review</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Open POS Sessions ──────────────────────────────────────────── */}
      {openPosSessions?.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-bold text-rose-300">Open POS Sessions (Blocker)</h4>
            <p className="mt-0.5 text-xs text-rose-400/70">Each open session must be closed and reconciled before the business day can end.</p>
          </div>
          <div className="space-y-2">
            {openPosSessions.map((pos) => (
              <div key={pos.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.04] p-4 text-sm transition-all hover:bg-rose-400/[0.06] sm:flex-row sm:items-center">
                <div>
                  <p className="font-bold text-rose-200">{pos.outlet?.name || 'Register'}</p>
                  <p className="mt-0.5 text-xs text-rose-300/80">Opened by <span className="font-semibold text-rose-200">{pos.openedByName || 'Unknown operator'}</span></p>
                  <p className="mt-1 text-[11px] text-rose-300/70">
                    {pos.openedAt ? `Opened ${new Date(pos.openedAt).toLocaleString()}` : 'Opening time unavailable'}
                    {pos.device?.name ? ` · ${pos.device.name}` : ''}
                    {` · ${pos.status || 'OPEN'}`}
                  </p>
                  <p className="mt-2 text-xs font-semibold text-amber-200">
                    Ask {pos.openedByName || 'the responsible waiter or waitress'} to close and reconcile this shift on the POS terminal.
                  </p>
                </div>
                <span className="w-full shrink-0 rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-2 text-center text-xs font-bold text-rose-300 sm:w-auto">
                  Waiter / waitress action required
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Open Front Desk Shifts ─────────────────────────────────────── */}
      {openFrontdeskSessions?.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-bold text-rose-300">Open Front Desk Shifts (Blocker)</h4>
            <p className="mt-0.5 text-xs text-rose-400/70">The Front Desk operator who opened each shift must close and reconcile it to prevent cross-day posting conflicts.</p>
          </div>
          <div className="space-y-2">
            {openFrontdeskSessions.map((fd) => (
              <div key={fd.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.04] p-4 text-sm transition-all hover:bg-rose-400/[0.06] sm:flex-row sm:items-center">
                <div>
                  <p className="font-bold text-rose-200">Shift Reference: {fd.shiftReference}</p>
                  <p className="mt-1 text-xs font-semibold text-amber-200">Opened by {fd.staff ? `${fd.staff.firstName} ${fd.staff.lastName}`.trim() : 'the responsible Front Desk operator'}</p>
                  <p className="mt-0.5 text-xs text-rose-300/80">Status: <span className="capitalize text-rose-200">{fd.status.toLowerCase()}</span></p>
                  <p className="mt-2 text-xs font-semibold text-amber-200">Ask the named Front Desk operator to close and reconcile this shift.</p>
                </div>
                <span className="w-full shrink-0 rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-2 text-center text-xs font-bold text-rose-300 sm:w-auto">
                  Front Desk operator action required
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Financial Sync Conflicts ───────────────────────────────────── */}
      {financialSyncConflicts?.length > 0 && (
        <div className="pt-2">
          <div className="mb-3">
            <h4 className="text-sm font-bold text-rose-300">Financial Sync Conflicts (Night Audit Blocker)</h4>
            <p className="mt-0.5 text-xs text-rose-400/70">Payments or charges failed to sync. The Night Auditor must review them; this does not stop offline Front Desk work or shift submission.</p>
          </div>
          <div className="space-y-2">
            {financialSyncConflicts.map((sc) => (
              <div key={sc.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.04] p-4 text-sm transition-all hover:bg-rose-400/[0.06] sm:flex-row sm:items-center">
                <div>
                  <p className="font-bold text-rose-200">Type: <span className="capitalize">{sc.aggregateType.toLowerCase()}</span></p>
                  <p className="mt-0.5 text-xs text-rose-300/80">Event: {sc.hotelEvent?.eventType || 'Unknown'}</p>
                </div>
                <button
                  onClick={() => onResolve('SYNC_CONFLICT', sc)}
                  className="w-full shrink-0 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-2 text-xs font-bold text-rose-300 transition-all hover:bg-rose-400/20 sm:w-auto text-center"
                >
                  Resolve
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}
