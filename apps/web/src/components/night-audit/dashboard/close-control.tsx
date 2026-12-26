'use client';
import React from 'react';
import { AlertTriangle, BookOpenCheck, CheckCircle2, CircleDollarSign, FileWarning, LockKeyhole, Zap, ShieldCheck } from 'lucide-react';
import { NightAuditData } from '@/types/night-audit';
import { Panel, PanelHeader, Badge, TONE_HEX, money } from './ui';
import { cn } from '@/lib/utils';

const STATUS_DEF: Record<string, { label: string; tone: 'emerald' | 'amber' | 'rose' | 'indigo' | 'sky' }> = {
  READY:                     { label: 'Ready',                tone: 'indigo' },
  BLOCKED:                   { label: 'Blocked',              tone: 'rose' },
  CANNOT_CLOSE:              { label: 'Cannot close',         tone: 'rose' },
  HAS_VARIANCE:              { label: 'Variance',             tone: 'amber' },
  HAS_UNRESOLVED_EXCEPTIONS: { label: 'Exceptions',           tone: 'amber' },
  IN_PROGRESS:               { label: 'In progress',          tone: 'sky' },
  COMPLETED:                 { label: 'Completed',            tone: 'emerald' },
  COMPLETED_WITH_EXCEPTIONS: { label: 'Closed w/ exceptions', tone: 'amber' },
  FAILED:                    { label: 'Failed',               tone: 'rose' },
};

interface Row { label: string; value: string; sub: string; ok: boolean; icon: React.ElementType }

export function CloseControl({ data }: { data: NightAuditData }) {
  const close = data.closeControl;
  const journal = data.accounting?.journal;
  const insights = data.insights || [];
  const cur = data.property.baseCurrency;
  const statusDef = STATUS_DEF[close?.status || 'READY'] || STATUS_DEF.READY;

  const rows: Row[] = [
    { label: 'GL Control', icon: BookOpenCheck, value: journal?.status || 'NOT RUN', sub: `${journal?.postedEntryCount ?? 0} entries posted`, ok: journal?.status === 'BALANCED' },
    { label: 'Open Exceptions', icon: FileWarning, value: String(data.accounting?.transactionExceptions ?? 0), sub: 'Payment exceptions', ok: !data.accounting?.transactionExceptions },
    { label: 'Acctg Period', icon: BookOpenCheck, value: data.accounting?.period?.status || 'NOT SET', sub: data.accounting?.period?.name || 'No active period', ok: data.accounting?.period?.status === 'OPEN' },
    { label: 'Balance Proof', icon: CircleDollarSign, value: close?.hasOpeningClosingBalance ? 'Available' : 'Pending', sub: close?.hasOpeningClosingBalance ? 'Ledger reconciled' : 'Review required', ok: !!close?.hasOpeningClosingBalance },
  ];

  const journal_debit = Number(journal?.debit ?? 0);
  const journal_credit = Number(journal?.credit ?? 0);
  const journal_diff = Number(journal?.difference ?? 0);
  const postedEntries = journal?.postedEntryCount || 0;
  const expectedEntries = Math.max(postedEntries, Number((journal as any)?.expectedEntryCount || 0));
  const isBalanced = Math.abs(journal_diff) < 1;

  return (
    <div className="space-y-3">
      <Panel>
        <PanelHeader
          icon={LockKeyhole}
          title="Financial Close Control"
          subtitle="Controller view · current business-date close"
          tone="indigo"
          actions={<Badge tone={statusDef.tone}>{statusDef.label}</Badge>}
        />

        {(journal_debit > 0 || journal_credit > 0) && (
          <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/60">
            {[
              { label: 'Debit', value: money(journal_debit, cur, true), color: TONE_HEX.indigo },
              { label: 'Credit', value: money(journal_credit, cur, true), color: TONE_HEX.emerald },
              { label: 'Diff', value: money(Math.abs(journal_diff), cur, true), color: isBalanced ? TONE_HEX.emerald : TONE_HEX.rose },
            ].map((col) => (
              <div key={col.label} className="min-w-0 px-2 py-2.5 text-center sm:px-3 sm:py-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500 sm:tracking-[0.12em]">{col.label}</p>
                <p className="mt-1 truncate font-mono text-xs font-bold tabular-nums sm:text-[15px]" style={{ color: col.color }}>{col.value}</p>
              </div>
            ))}
          </div>
        )}

        <ul className="divide-y divide-slate-100">
          {rows.map((r) => {
            const Icon = r.icon;
            const color = r.ok ? TONE_HEX.emerald : TONE_HEX.amber;
            const StatusIcon = r.ok ? CheckCircle2 : AlertTriangle;
            return (
              <li
                key={r.label}
                className="flex flex-wrap items-center gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-slate-50 sm:flex-nowrap sm:gap-3 sm:px-4"
                style={{ borderLeft: `3px solid ${color}` }}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
                  <Icon className="h-3.5 w-3.5 text-slate-500" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-slate-500">{r.label}</p>
                  <p className="truncate text-xs font-semibold text-slate-900">{r.value}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1 text-[11px] sm:gap-1.5">
                  <StatusIcon className="h-3.5 w-3.5" style={{ color }} />
                  <span className="text-slate-500">{r.sub}</span>
                </div>
              </li>
            );
          })}
        </ul>

        {expectedEntries > 0 && (
          <div className="border-t border-slate-100 px-4 py-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-500">GL journal coverage</span>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-800">
                {postedEntries} / {expectedEntries}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-cyan-600 transition-all duration-500"
                style={{ width: `${Math.min(100, (postedEntries / expectedEntries) * 100)}%` }}
              />
            </div>
          </div>
        )}

        <div
          className={cn(
            'flex items-center gap-2 border-t px-4 py-2.5 text-xs font-medium',
            close?.hasOpeningClosingBalance
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-amber-200 bg-amber-50 text-amber-900',
          )}
        >
          {close?.hasOpeningClosingBalance
            ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            : <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />}
          <span>
            {close?.hasOpeningClosingBalance
              ? 'Opening, activity, and closing balances agree for all dated ledgers.'
              : 'Balance proof incomplete. Review before closing the business date.'}
          </span>
        </div>
      </Panel>

      <Panel>
        <PanelHeader icon={Zap} title="Audit Intelligence" subtitle="Smart signals · deterministic insights" tone="violet" />
        <div className="space-y-2 p-3">
          {insights.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              No abnormal signals detected — all systems nominal.
            </div>
          ) : (
            insights.map((ins: any) => {
              const isHigh = ins.severity === 'HIGH';
              return (
                <div
                  key={`${ins.title}-${ins.metric}`}
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl border border-l-[3px] px-3 py-2.5',
                    isHigh ? 'border-rose-200 border-l-rose-500 bg-rose-50/70' : 'border-amber-200 border-l-amber-500 bg-amber-50/70',
                  )}
                >
                  {isHigh
                    ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                    : <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />}
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{ins.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">{ins.detail}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Panel>
    </div>
  );
}
