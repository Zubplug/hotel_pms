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

  if (totalBlockers === 0) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-600">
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

      {openPosOrders?.length > 0 && (
        <div>
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-900">Open POS Orders — Waiter Action Required ({openPosOrders.length})</h4>
            <p className="mt-0.5 text-xs text-slate-500">These orders have not been settled or voided. Notify the responsible waiter to resolve them on their POS terminal.</p>
          </div>

          <div className="mb-3 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <p className="text-xs leading-relaxed text-rose-900">
              The waiter must log back into their POS terminal, then settle or void each order before the business day can close.
            </p>
          </div>

          <div className="space-y-2">
            {openPosOrders.map((order) => (
              <div key={order.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-white p-4 text-sm sm:flex-row sm:items-center">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600">
                    <ClipboardList className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      #{order.orderNumber}{order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {order.outletName} · <span className="capitalize">{order.orderType?.replace('_', ' ')}</span>
                    </p>
                    <p className="mt-1 text-xs font-medium text-rose-700">Waiter: {order.waiterName}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <p className="font-mono text-base font-bold tabular-nums text-slate-900">
                    ₦{Number(order.total || 0).toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                  </p>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    order.paymentStatus === 'UNPAID' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}>
                    {order.paymentStatus}
                  </span>
                  <button
                    type="button"
                    onClick={() => onResolve('POS_ORDER', order)}
                    className="mt-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
                  >
                    Void after investigation
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {fnbOpenOrders.length > 0 && (
        <div className="pt-1">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-900">F&amp;B Open Orders (Blocker)</h4>
            <p className="mt-0.5 text-xs text-slate-500">Food and beverage orders must be settled or voided by the responsible waiter before close.</p>
          </div>
          <div className="space-y-2">
            {fnbOpenOrders.map((order) => (
              <div key={order.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-white p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">Order #{order.orderNumber || order.id}</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {order.outlet?.name || 'F&B outlet'} · Waiter: {order.serverStaff ? `${order.serverStaff.firstName} ${order.serverStaff.lastName}` : 'Assigned waiter'}
                  </p>
                </div>
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase text-rose-700">Waiter action</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {fnbOpenSessions.length > 0 && (
        <div className="pt-1">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-900">F&amp;B Open Sessions (Blocker)</h4>
            <p className="mt-0.5 text-xs text-slate-500">F&amp;B cashier sessions must be closed and reconciled before the business day can end.</p>
          </div>
          <div className="space-y-2">
            {fnbOpenSessions.map((session) => (
              <div key={session.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-white p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">{session.outlet?.name || session.outlet || 'F&B outlet'}</p>
                  <p className="mt-0.5 text-xs text-slate-600">Opened by {session.primaryOperator ? `${session.primaryOperator.firstName} ${session.primaryOperator.lastName}` : 'Assigned cashier'}</p>
                </div>
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase text-rose-700">Cashier action</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {shiftReviews.length > 0 && (
        <div className="pt-1">
          <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h4 className="text-sm font-semibold text-rose-900">Cashier Shifts Awaiting Review — Blocker ({shiftReviews.length})</h4>
              <p className="mt-0.5 text-xs text-slate-500">Review the cashier’s declaration and variance. Approval releases the shift for Night Audit; it does not close the shift.</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-0.5 text-[10.5px] font-semibold uppercase text-rose-700">
              <Clock3 className="h-3.5 w-3.5" /> Approval required
            </span>
          </div>
          <div className="space-y-3">
            {shiftReviews.map((shift) => {
              const variance = Number(shift.variance || 0);
              const hasVariance = Math.abs(variance) > 0.01;
              return (
                <div key={`${shift.type}-${shift.id}`} className="rounded-xl border border-rose-200 bg-white p-4 shadow-xs">
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600"><ShieldCheck className="h-5 w-5" /></span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-slate-900">{shift.displayName}</p>
                          <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">{shift.controlStatus.replaceAll('_', ' ')}</span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">Submitted by <span className="font-semibold text-slate-800">{shift.operatorName}</span>{shift.submittedAt ? ` · ${new Date(shift.submittedAt).toLocaleString()}` : ''}</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-right text-xs sm:min-w-[290px]">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"><p className="text-slate-500">Expected</p><p className="mt-0.5 font-mono font-bold text-slate-900">₦{shift.expectedCash.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</p></div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"><p className="text-slate-500">Declared</p><p className="mt-0.5 font-mono font-bold text-slate-900">₦{shift.declaredCash.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</p></div>
                      <div className={`rounded-lg border px-3 py-2 ${hasVariance ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}><p className={hasVariance ? 'text-amber-700' : 'text-emerald-700'}>Variance</p><p className={`mt-0.5 font-mono font-bold ${hasVariance ? 'text-amber-900' : 'text-emerald-800'}`}>₦{variance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</p></div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-col justify-between gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center">
                    <p className="text-xs text-slate-500">The cashier remains responsible for the submitted record. Any variance must include an approval reason.</p>
                    <button type="button" onClick={() => onResolve('SHIFT_REVIEW', shift)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-700 sm:w-auto"><ShieldCheck className="h-4 w-4" /> Open review</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {openPosSessions?.length > 0 && (
        <div className="pt-1">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-900">Open POS Sessions (Blocker)</h4>
            <p className="mt-0.5 text-xs text-slate-500">Each open session must be closed and reconciled before the business day can end.</p>
          </div>
          <div className="space-y-2">
            {openPosSessions.map((pos) => (
              <div key={pos.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-white p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">{pos.outlet?.name || 'Register'}</p>
                  <p className="mt-0.5 text-xs text-slate-600">Opened by <span className="font-semibold text-slate-900">{pos.openedByName || 'Unknown operator'}</span></p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {pos.openedAt ? `Opened ${new Date(pos.openedAt).toLocaleString()}` : 'Opening time unavailable'}
                    {pos.device?.name ? ` · ${pos.device.name}` : ''}
                    {` · ${pos.status || 'OPEN'}`}
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-amber-800">
                    Ask {pos.openedByName || 'the responsible waiter or waitress'} to close and reconcile this shift on the POS terminal.
                  </p>
                </div>
                <span className="w-full shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-center text-xs font-semibold text-rose-700 sm:w-auto">
                  Waiter / waitress action required
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {openFrontdeskSessions?.length > 0 && (
        <div className="pt-1">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-900">Open Front Desk Shifts (Blocker)</h4>
            <p className="mt-0.5 text-xs text-slate-500">The Front Desk operator who opened each shift must close and reconcile it to prevent cross-day posting conflicts.</p>
          </div>
          <div className="space-y-2">
            {openFrontdeskSessions.map((fd) => (
              <div key={fd.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-white p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">Shift Reference: {fd.shiftReference}</p>
                  <p className="mt-0.5 text-xs font-medium text-amber-800">Opened by {fd.staff ? `${fd.staff.firstName} ${fd.staff.lastName}`.trim() : 'the responsible Front Desk operator'}</p>
                  <p className="mt-0.5 text-xs text-slate-500">Status: <span className="capitalize text-slate-800">{fd.status.toLowerCase()}</span></p>
                  <p className="mt-1 text-xs font-medium text-amber-800">Ask the named Front Desk operator to close and reconcile this shift.</p>
                </div>
                <span className="w-full shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-center text-xs font-semibold text-rose-700 sm:w-auto">
                  Front Desk operator action required
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {financialSyncConflicts?.length > 0 && (
        <div className="pt-1">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-rose-900">Financial Sync Conflicts (Night Audit Blocker)</h4>
            <p className="mt-0.5 text-xs text-slate-500">Payments or charges failed to sync. The Night Auditor must review them; this does not stop offline Front Desk work or shift submission.</p>
          </div>
          <div className="space-y-2">
            {financialSyncConflicts.map((sc) => (
              <div key={sc.id} className="flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-white p-4 text-sm sm:flex-row sm:items-center">
                <div>
                  <p className="font-semibold text-slate-900">Type: <span className="capitalize">{sc.aggregateType.toLowerCase()}</span></p>
                  <p className="mt-0.5 text-xs text-slate-500">Event: {sc.hotelEvent?.eventType || 'Unknown'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onResolve('SYNC_CONFLICT', sc)}
                  className="w-full shrink-0 rounded-xl bg-rose-600 px-4 py-2 text-center text-xs font-semibold text-white transition hover:bg-rose-700 sm:w-auto"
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
