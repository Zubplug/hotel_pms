'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { AuditModalField, AuditModalHeader } from './audit-modal-shell';
import type { NightAuditData } from '@/types/night-audit';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, BedDouble,
  Banknote, CheckCircle2, ChevronRight, CircleDollarSign, Clock3, FileCheck2,
  FileText, Loader2, MoonStar, RefreshCcw, ScanLine, ShieldCheck, Sparkles,
  TriangleAlert, WalletCards,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const money = (value: unknown, currency = 'NGN') => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency, maximumFractionDigits: 0,
}).format(Number(value || 0));

const dateLabel = (value: string | Date | null | undefined, options?: Intl.DateTimeFormatOptions) => value
  ? new Intl.DateTimeFormat('en-NG', options || { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value))
  : '—';

const percent = (value: number) => `${Math.round(value)}%`;

function Pill({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' | 'indigo' }) {
  const styles = {
    slate: 'border-slate-200 bg-slate-100 text-slate-700',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    red: 'border-rose-200 bg-rose-50 text-rose-700',
    indigo: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${styles[tone]}`}>{children}</span>;
}

function MetricCard({ label, value, detail, icon: Icon, tone = 'indigo', trend }: { label: string; value: string; detail: string; icon: LucideIcon; tone?: 'indigo' | 'green' | 'amber' | 'red'; trend?: 'up' | 'down' }) {
  const styles = {
    indigo: 'border-indigo-200 bg-indigo-50 text-indigo-600',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-600',
    amber: 'border-amber-200 bg-amber-50 text-amber-600',
    red: 'border-rose-200 bg-rose-50 text-rose-600',
  };
  return (
    <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
        <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg border', styles[tone])}><Icon className="h-3.5 w-3.5" /></span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <span className="font-mono text-xl font-bold tracking-tight tabular-nums text-slate-900">{value}</span>
        {trend && (
          <span className={cn('flex items-center gap-0.5 text-[10.5px] font-semibold', trend === 'up' ? 'text-emerald-700' : 'text-rose-700')}>
            {trend === 'up' ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {trend === 'up' ? 'On track' : 'Review'}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function Panel({ title, detail, icon: Icon, action, children, className = '' }: { title: string; detail: string; icon: LucideIcon; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-slate-50/50 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600"><Icon className="h-4 w-4" /></span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{detail}</p>
          </div>
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Sparkline({ points }: { points: Array<{ value: number }> }) {
  if (!points.length) return <div className="flex h-28 items-center justify-center text-xs text-slate-400">No completed audit trend available.</div>;
  const max = Math.max(...points.map((point) => point.value), 1);
  const min = Math.min(...points.map((point) => point.value), 0);
  const range = Math.max(max - min, 1);
  const path = points.map((point, index) => `${(index / Math.max(points.length - 1, 1)) * 100},${90 - ((point.value - min) / range) * 72}`).join(' ');
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-28 w-full overflow-visible">
      <defs>
        <linearGradient id="auditChartFillLight" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#4f46e5" stopOpacity=".18" />
          <stop offset="1" stopColor="#4f46e5" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,100 ${path} 100,100`} fill="url(#auditChartFillLight)" />
      <polyline points={path} fill="none" stroke="#4f46e5" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function GeneralManagerNightAudit() {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const [data, setData] = useState<NightAuditData | null>(null);
  const [flash, setFlash] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedInsight, setSelectedInsight] = useState<{ severity: string; title: string; detail: string; metric: number } | null>(null);

  const fetchAuditBundle = useCallback(async (pid: string) => {
    const response = await fetch(`/api/v1/night-audit/status?propertyId=${pid}`, { cache: 'no-store' });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message || 'Unable to load night audit controls');
    let nextFlash: Record<string, unknown> | null = null;
    if (body.data.currentAudit) {
      const flashResponse = await fetch(`/api/v1/night-audit/reports/managers-flash?propertyId=${pid}&businessDate=${body.data.businessDate}`, { cache: 'no-store' });
      if (flashResponse.ok) nextFlash = (await flashResponse.json()).data as Record<string, unknown>;
    }
    return { audit: body.data as NightAuditData, flashData: nextFlash };
  }, []);

  const load = async (quiet = false) => {
    if (!propertyId) return;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const { audit, flashData } = await fetchAuditBundle(propertyId);
      setData(audit);
      setFlash(flashData);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Unable to load night audit controls');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    fetchAuditBundle(propertyId)
      .then(({ audit, flashData }) => {
        if (!cancelled) {
          setData(audit);
          setFlash(flashData);
          setError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : 'Unable to load night audit controls');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [propertyId, fetchAuditBundle]);

  const currency = data?.property.baseCurrency || 'NGN';
  const rooms = data?.analytics.rooms ?? { total: 0, occupied: 0, available: 0, outOfOrder: 0 };
  const occupancy = rooms.total ? (rooms.occupied / rooms.total) * 100 : 0;
  const trend = data?.analytics.trend || [];
  const currentRevenue = Number(data?.analytics.revenue || 0);
  const revenue = useMemo(() => ({
    room: Number(flash?.roomRevenue ?? data?.financialSnapshot?.roomRevenue ?? 0),
    fnb: Number(flash?.fbRevenue ?? data?.financialSnapshot?.fnbRevenue ?? 0),
    other: Number(flash?.otherRevenue ?? data?.financialSnapshot?.otherRevenue ?? 0),
  }), [data, flash]);
  const revenueTotal = revenue.room + revenue.fnb + revenue.other;
  const openItems = (data?.summary.blockers || 0) + (data?.summary.warnings || 0);
  const systemCount = (data?.system.openPosSessions?.length || 0) + (data?.system.openFrontdeskSessions?.length || 0) + (data?.system.financialSyncConflicts?.length || 0) + (data?.system.openPosOrders?.length || 0);
  const financialCount = (data?.financial.highBalances?.length || 0) + (data?.financial.pendingDiscounts?.length || 0) + (data?.financial.rateVariances?.length || 0) + (data?.accounting?.transactionExceptions || 0);
  const cashCount = (data?.cash.cashHandovers?.length || 0) + (data?.cash.unverifiedTransactions?.length || 0) + (data?.cash.bankDeposits?.length || 0);
  const fnbCount = (data?.fnb?.exceptions.openOrders?.length || 0) + (data?.fnb?.exceptions.openSessions?.length || 0) + (data?.fnb?.exceptions.unreviewedVoids?.length || 0);
  const readiness = Math.max(0, Math.min(100, 100 - ((data?.summary.blockers || 0) * 18) - ((data?.summary.warnings || 0) * 7)));

  if (propertyLoading || loading) return <div className="flex min-h-[70vh] items-center justify-center bg-[#f6f7f9]"><Loader2 className="h-7 w-7 animate-spin text-indigo-600" /></div>;
  if (!propertyId) return <div className="flex min-h-[70vh] items-center justify-center bg-[#f6f7f9] text-sm text-slate-500">Select an assigned property to view Night Audit.</div>;
  if (error || !data) return <div className="min-h-[70vh] bg-[#f6f7f9] p-8"><div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{error || 'Night Audit data is unavailable.'}</div></div>;

  const statusTone = data.auditState === 'COMPLETED' ? 'green' : data.summary.blockers ? 'red' : data.summary.warnings ? 'amber' : 'indigo';
  const statusLabel = data.auditState.replaceAll('_', ' ');
  const controlMap: Array<{ label: string; count: number; icon: LucideIcon; href: string }> = [
    { label: 'System & integrations', count: systemCount, icon: ScanLine, href: '/management/night-audit/reconciliation' },
    { label: 'Financial integrity', count: financialCount, icon: CircleDollarSign, href: '/management/night-audit/reports' },
    { label: 'Cash & settlements', count: cashCount, icon: Banknote, href: '/cash-management' },
    { label: 'F&B / outlet close', count: fnbCount, icon: WalletCards, href: '/management/fnb' },
  ];

  return (
    <main className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-5 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1580px] space-y-5">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700">
              <MoonStar className="h-3.5 w-3.5" /> General Manager · Night Audit
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Close with confidence.</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              Live oversight for financial integrity, operational continuity, and the next business day.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 shadow-xs">
              Business date <strong className="ml-1 text-slate-900">{dateLabel(data.businessDate)}</strong>
            </div>
            <button
              type="button"
              onClick={() => load(true)}
              disabled={refreshing}
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCcw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh data
            </button>
          </div>
        </header>

        <section className="rounded-2xl border border-slate-200/85 bg-white p-6 shadow-xs sm:p-7">
          <div className="grid gap-8 xl:grid-cols-[1fr_390px] xl:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <Pill tone={statusTone}>{statusLabel}</Pill>
                <span className="text-xs text-slate-500">{data.property.name} · {data.property.timezone}</span>
              </div>
              <h2 className="mt-3 max-w-2xl text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                {data.auditState === 'COMPLETED' ? 'The business date is closed and evidenced.' : openItems ? 'Your close needs management attention.' : 'The property is ready for close review.'}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                {data.auditState === 'COMPLETED'
                  ? 'Review the evidence trail, revenue movement, and unresolved exceptions before handing over to the day team.'
                  : 'Resolve blockers first, then validate revenue, cash, outlet, and ledger controls in sequence.'}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link href="/management/night-audit/reconciliation" className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800">
                  Open reconciliation <ChevronRight className="h-4 w-4" />
                </Link>
                <Link href="/management/night-audit/reports" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50">
                  <FileText className="h-4 w-4" /> View reports
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Readiness</p>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-900">{readiness}%</p>
                <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${readiness}%` }} />
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Open controls</p>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-900">{openItems}</p>
                <p className="mt-1 text-[11px] text-slate-500">{data.summary.blockers} blockers · {data.summary.warnings} warnings</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Last completed</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">{dateLabel(data.lastCompletedAudit?.businessDate)}</p>
                <p className="mt-1 text-[11px] text-slate-500">{dateLabel(data.lastCompletedAudit?.completedAt, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' })}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">In-house guests</p>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-900">{data.analytics.inHouseGuests}</p>
                <p className="mt-1 text-[11px] text-slate-500">Live occupancy base</p>
              </div>
            </div>
          </div>
        </section>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard label="Revenue posted" value={money(currentRevenue, currency)} detail="All folio charges today" icon={CircleDollarSign} tone="green" trend="up" />
          <MetricCard label="Occupancy" value={percent(occupancy)} detail={`${rooms.occupied} of ${rooms.total} rooms occupied`} icon={BedDouble} tone="indigo" />
          <MetricCard label="ADR / RevPAR" value={`${money(flash?.adr ?? data.lastCompletedAudit?.adr, currency)} / ${money(flash?.revPar ?? data.lastCompletedAudit?.revpar, currency)}`} detail="Last completed business date" icon={BarChart3} />
          <MetricCard label="Cash variance" value={money(data.analytics.cashVariance, currency)} detail="POS expected vs declared" icon={WalletCards} tone={data.analytics.cashVariance ? 'red' : 'green'} trend={data.analytics.cashVariance ? 'down' : 'up'} />
          <MetricCard label="Late postings" value={String(data.analytics.latePostings)} detail="Requires management awareness" icon={Clock3} tone={data.analytics.latePostings ? 'amber' : 'green'} />
        </div>

        <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
          <Panel title="Revenue intelligence" detail="Seven-day completed audit trend and today's mix" icon={CircleDollarSign} action={<Link href="/management/night-audit/reports" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-800">Open manager flash <ArrowUpRight className="h-3.5 w-3.5" /></Link>}>
            <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
              <div>
                <div className="mb-4 flex items-start justify-between">
                  <div>
                    <p className="font-mono text-2xl font-bold tabular-nums text-slate-900">{money(revenueTotal || currentRevenue, currency)}</p>
                    <p className="mt-0.5 text-xs text-slate-500">Revenue mix from the current financial snapshot</p>
                  </div>
                  <Pill tone="green">Live folio</Pill>
                </div>
                <div className="space-y-4">
                  {[['Rooms', revenue.room, 'bg-indigo-600'], ['F&B', revenue.fnb, 'bg-emerald-600'], ['Other', revenue.other, 'bg-violet-600']].map(([label, amount, color]) => {
                    const value = Number(amount);
                    const share = revenueTotal ? (value / revenueTotal) * 100 : 0;
                    return (
                      <div key={String(label)}>
                        <div className="mb-1.5 flex justify-between text-xs">
                          <span className="font-medium text-slate-600">{label}</span>
                          <span className="font-mono font-semibold tabular-nums text-slate-900">{money(value, currency)} <span className="ml-1 text-slate-400">{percent(share)}</span></span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                          <div className={`h-full rounded-full ${color}`} style={{ width: `${value ? Math.max(share, 3) : 0}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">Revenue trajectory</span>
                  <span className="text-[11px] text-slate-500">Last {trend.length || 0} closes</span>
                </div>
                <div className="mt-4"><Sparkline points={trend.map((point) => ({ value: Number(point.totalRevenue || 0) }))} /></div>
                <div className="mt-2 flex justify-between text-[11px] text-slate-500">
                  <span>{trend[0] ? dateLabel(trend[0].businessDate, { day: '2-digit', month: 'short' }) : '—'}</span>
                  <span>{trend.at(-1) ? dateLabel(trend.at(-1)?.businessDate, { day: '2-digit', month: 'short' }) : '—'}</span>
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="Close control map" detail="Ownership by operating domain" icon={ShieldCheck}>
            <div className="space-y-2">
              {controlMap.map((control) => (
                <Link href={control.href} key={control.label} className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-3 transition hover:border-indigo-200 hover:bg-indigo-50/40">
                  <span className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 group-hover:border-indigo-200 group-hover:bg-white group-hover:text-indigo-600"><control.icon className="h-4 w-4" /></span>
                    <span className="text-xs font-semibold text-slate-800">{control.label}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums', control.count ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-700')}>{control.count}</span>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </span>
                </Link>
              ))}
            </div>
            <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
              <div className="flex gap-2.5">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <p className="text-xs leading-5 text-indigo-900/80">Resolve blockers in system and financial controls first. Cash handovers and operational movement remain visible without hiding the critical path.</p>
              </div>
            </div>
          </Panel>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
          <Panel title="Operating pulse" detail="Rooms, movement, and service continuity for this business date" icon={BedDouble}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricCard label="Occupied" value={String(rooms.occupied)} detail={`of ${rooms.total} rooms`} icon={BedDouble} />
              <MetricCard label="Available" value={String(rooms.available)} detail="Sellable inventory" icon={CheckCircle2} tone="green" />
              <MetricCard label="Arrivals" value={String(data.operational.arrivals.length)} detail="Expected today" icon={ArrowDownRight} tone="amber" />
              <MetricCard label="Departures" value={String(data.operational.departures.length)} detail="Expected today" icon={ArrowUpRight} tone="amber" />
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Out of order</p><p className="mt-1.5 font-mono text-xl font-bold text-slate-900">{rooms.outOfOrder}</p></div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Room checks</p><p className="mt-1.5 font-mono text-xl font-bold text-slate-900">{data.operational.roomReconciliation.length}</p></div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Open POS orders</p><p className="mt-1.5 font-mono text-xl font-bold text-slate-900">{data.system.openPosOrders.length}</p></div>
            </div>
          </Panel>

          <Panel title="Evidence & ledger integrity" detail="Proof that the close can be trusted" icon={FileCheck2}>
            <div className="divide-y divide-slate-100">
              {[
                ['Close package', data.closeControl?.package ? 'Available' : 'Pending', Boolean(data.closeControl?.package)],
                ['Journal control', data.accounting?.journal?.status || 'Not run', data.accounting?.journal?.status === 'BALANCED'],
                ['Balance proof', data.closeControl?.balanceProofStatus || 'Pending', Boolean(data.closeControl?.hasOpeningClosingBalance)],
                ['Accounting period', data.accounting?.period?.status || 'Not configured', data.accounting?.period?.status === 'OPEN'],
              ].map(([label, value, ok]) => (
                <div key={String(label)} className="flex items-center justify-between py-3 text-sm">
                  <span className="text-slate-600">{label}</span>
                  <span className={cn('flex items-center gap-1.5 font-semibold', ok ? 'text-emerald-700' : 'text-amber-700')}>
                    {ok ? <CheckCircle2 className="h-4 w-4" /> : <TriangleAlert className="h-4 w-4" />}{value}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/management/night-audit/history" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Audit history <ArrowUpRight className="h-3.5 w-3.5" /></Link>
              <Link href="/management/accounting" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Open accounting <ArrowUpRight className="h-3.5 w-3.5" /></Link>
            </div>
          </Panel>
        </div>

        <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
          <Panel title="Management insights" detail="Prioritised signals generated from the live audit controls" icon={Sparkles} action={<span className="text-[11px] font-medium text-slate-500">{data.insights?.length || 0} signals</span>}>
            <div className="space-y-2">
              {data.insights?.length ? data.insights.map((insight) => (
                <button
                  type="button"
                  key={`${insight.title}-${insight.metric}`}
                  onClick={() => setSelectedInsight(insight)}
                  className="flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-indigo-200 hover:bg-slate-50"
                >
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border', insight.severity === 'HIGH' ? 'border-rose-200 bg-rose-50 text-rose-600' : 'border-amber-200 bg-amber-50 text-amber-600')}>
                    {insight.severity === 'HIGH' ? <TriangleAlert className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{insight.title}</span>
                      <Pill tone={insight.severity === 'HIGH' ? 'red' : 'amber'}>{insight.severity}</Pill>
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-slate-500">{insight.detail}</span>
                  </span>
                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
                </button>
              )) : (
                <div className="flex min-h-36 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center">
                  <CheckCircle2 className="h-7 w-7 text-emerald-600" />
                  <p className="mt-2 text-sm font-semibold text-slate-900">No priority signals</p>
                  <p className="mt-1 text-xs text-slate-500">Live control checks are clear for this business date.</p>
                </div>
              )}
            </div>
          </Panel>

          <Panel title="Activity stream" detail="Latest operational events and control evidence" icon={Activity} action={<Link href="/management/night-audit/history" className="text-xs font-semibold text-indigo-700 hover:text-indigo-800">View history</Link>}>
            <div className="divide-y divide-slate-100">
              {data.activityFeed?.slice(0, 6).map((event) => (
                <div key={event.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', event.severity === 'CRITICAL' ? 'bg-rose-500' : event.severity === 'WARNING' ? 'bg-amber-500' : 'bg-slate-400')} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-900">{event.title}</p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{event.description || event.actorName || 'System event'}</p>
                  </div>
                  <time className="shrink-0 font-mono text-[10.5px] text-slate-400">{dateLabel(event.occurredAt, { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
              ))}
              {!data.activityFeed?.length && <div className="flex min-h-36 items-center justify-center text-xs text-slate-400">No significant events recorded.</div>}
            </div>
          </Panel>
        </div>
      </div>

      <Dialog open={!!selectedInsight} onOpenChange={(open) => !open && setSelectedInsight(null)}>
        <DialogContent
          showCloseButton={false}
          className="overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-w-lg"
        >
          {selectedInsight && (
            <>
              <AuditModalHeader
                icon={TriangleAlert}
                tone={selectedInsight.severity === 'HIGH' ? 'rose' : 'amber'}
                kicker={`${selectedInsight.severity} PRIORITY SIGNAL`}
                title={selectedInsight.title}
                onClose={() => setSelectedInsight(null)}
              />
              <div className="space-y-4 p-6">
                <p className="text-sm leading-6 text-slate-600">{selectedInsight.detail}</p>
                <AuditModalField
                  label="Recorded Metric"
                  value={selectedInsight.metric}
                  mono
                  tone={selectedInsight.severity === 'HIGH' ? 'rose' : 'amber'}
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setSelectedInsight(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Close
                </button>
                <Link
                  href="/management/night-audit/reconciliation"
                  onClick={() => setSelectedInsight(null)}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  Open control center <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
