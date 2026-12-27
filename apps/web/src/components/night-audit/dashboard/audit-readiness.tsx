'use client';
import React from 'react';
import { NightAuditData } from '@/types/night-audit';
import { Building2, SlidersHorizontal, FileCheck2, Banknote, CheckCircle2, XCircle, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Panel, PanelHeader, CircularProgress, TONE_HEX } from './ui';

export function AuditReadiness({ data }: { data: NightAuditData }) {
  const isCompleted = data.auditState === 'COMPLETED';
  const isCompletedWithExceptions = data.auditState === 'COMPLETED_WITH_EXCEPTIONS';

  const operationalCount =
    (data.operational.arrivals?.length || 0) +
    (data.operational.departures?.length || 0) +
    (data.operational.roomReconciliation?.filter((r: any) => r.issue).length || 0);
  const systemCount =
    (data.system.openPosSessions?.length || 0) +
    (data.system.openFrontdeskSessions?.length || 0) +
    (data.system.financialSyncConflicts?.length || 0) +
    (data.system.openPosOrders?.length || 0);
  const financialCount =
    (data.financial.highBalances?.length || 0) +
    (data.financial.unverifiedComplimentary?.length || 0) +
    (data.financial.pendingCheckInBypasses?.length || 0) +
    (data.financial.pendingReinstatementApprovals?.length || 0) +
    (data.financial.pendingStayTimingConcessions?.length || 0) +
    (data.financial.pendingGuestServiceConcessions?.length || 0) +
    (data.financial.pendingDiscounts?.length || 0) +
    (data.financial.rateVariances?.length || 0) +
    (data.financial.guestAmenity?.blockers?.length || 0) +
    (data.accounting?.transactionExceptions || 0);
  const cashCount =
    (data.cash.cashHandovers?.length || 0) +
    (data.cash.unverifiedTransactions?.length || 0) +
    (data.cash.bankDeposits?.length || 0);

  const sections = [
    { key: 'system', title: 'System & Sync', icon: SlidersHorizontal, count: systemCount, blocker: systemCount > 0 },
    {
      key: 'financial', title: 'Financial', icon: FileCheck2, count: financialCount,
      blocker: (data.financial.pendingCheckInBypasses?.length || 0) > 0 ||
               (data.financial.pendingReinstatementApprovals?.length || 0) > 0 ||
               (data.financial.unverifiedComplimentary?.length || 0) > 0 ||
               (data.accounting?.transactionExceptions || 0) > 0,
    },
    { key: 'cash', title: 'Cash', icon: Banknote, count: cashCount, blocker: (data.cash.unverifiedTransactions?.length || 0) > 0 },
    {
      key: 'operational', title: 'Operations', icon: Building2, count: operationalCount,
      blocker: (data.operational.arrivals?.length || 0) > 0 || (data.operational.departures?.length || 0) > 0,
    },
  ];

  const clearCount = sections.filter((s) => s.count === 0).length;
  const pct = Math.round((clearCount / sections.length) * 100);

  const ringColor =
    isCompleted ? TONE_HEX.emerald :
    isCompletedWithExceptions ? TONE_HEX.amber :
    data.summary.blockers > 0 ? TONE_HEX.rose :
    clearCount === sections.length ? TONE_HEX.emerald : TONE_HEX.amber;

  const overallTone =
    isCompletedWithExceptions ? 'amber' :
    data.summary.blockers > 0 ? 'rose' :
    clearCount === sections.length ? 'emerald' : 'amber';

  const statusLabel =
    isCompleted ? 'Closed' :
    isCompletedWithExceptions ? 'Closed w/ exceptions' :
    data.summary.blockers > 0 ? `${data.summary.blockers} blockers` :
    clearCount === sections.length ? 'Ready' : 'Review needed';

  return (
    <Panel className="h-full">
      <PanelHeader
        icon={ShieldCheck}
        title="Audit Readiness"
        subtitle={`${clearCount} of ${sections.length} areas clear`}
        tone={overallTone as any}
        actions={<span className="text-xs font-semibold" style={{ color: ringColor }}>{statusLabel}</span>}
      />

      <div className="flex items-center justify-center py-5">
        <CircularProgress
          value={clearCount}
          max={sections.length}
          size={132}
          strokeWidth={11}
          color={ringColor}
          label={`${pct}%`}
          sublabel="READINESS"
        />
      </div>

      <ul className="flex-1 divide-y divide-slate-100 border-t border-slate-100">
        {sections.map((s) => {
          const Icon = s.icon;
          const clear = s.count === 0;
          const color = clear ? TONE_HEX.emerald : s.blocker ? TONE_HEX.rose : TONE_HEX.amber;
          const StatusIcon = clear ? CheckCircle2 : s.blocker ? XCircle : AlertTriangle;

          return (
            <li key={s.key} className="flex items-center gap-3 px-4 py-2.5">
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                style={{ borderColor: `${color}30`, background: `${color}12`, color }}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900">{s.title}</p>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: clear ? '100%' : '20%', background: color }}
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <StatusIcon className="h-3.5 w-3.5" style={{ color }} />
                <span className="font-mono text-xs font-semibold tabular-nums" style={{ color }}>
                  {clear ? 'Clear' : s.count}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      {clearCount === sections.length && !isCompletedWithExceptions && (
        <div className="flex items-center gap-2 border-t border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          All pre-close checks passed. Ready to run audit.
        </div>
      )}
      {data.summary.blockers > 0 && (
        <div className="flex items-center gap-2 border-t border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          {data.summary.blockers} blocker{data.summary.blockers > 1 ? 's' : ''} must be resolved before audit close.
        </div>
      )}
    </Panel>
  );
}
