'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import {
  ArrowDownRight, ArrowLeftRight, ArrowUpRight,
  BarChart3, ChevronRight, CircleDollarSign, Clock3,
  FileCheck2, Landmark, Loader2, RefreshCcw, ScanLine, ShieldCheck,
  Sparkles, TriangleAlert, WalletCards,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type CashAnalytics = {
  generatedAt: string;
  kpis: { receivables: number; receivablesCount: number; pendingApprovals: number };
  departments: {
    cashier: { safeBalance: number; pendingHandovers: number; pendingHandoverValue: number; pendingDeposits: number; pendingDepositValue: number };
    frontdesk: { collections: number; paymentCount: number; openSessions: number; reviewSessions: number; exceptions: number };
  };
  trend: Array<{ date: string; revenue: number }>;
};

type Control = { key: string; label: string; value: string; detail: string; count: number; tone: 'good' | 'warn' | 'bad'; icon: LucideIcon; href: string };

const money = (value: unknown) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(Number(value || 0));
const dateLabel = (value: string | Date) => new Intl.DateTimeFormat('en-NG', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value));

function Pill({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' | 'indigo' }) {
  const styles = {
    slate: 'border-slate-200 bg-slate-100 text-slate-700',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    red: 'border-rose-200 bg-rose-50 text-rose-800',
    indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${styles[tone]}`}>{children}</span>;
}

function MetricCard({ label, value, detail, icon: Icon, tone = 'indigo', trend }: { label: string; value: string; detail: string; icon: LucideIcon; tone?: 'indigo' | 'green' | 'amber' | 'red'; trend?: 'up' | 'down' }) {
  const styles = {
    indigo: 'border-slate-200 bg-white text-indigo-600',
    green: 'border-slate-200 bg-white text-emerald-600',
    amber: 'border-slate-200 bg-white text-amber-600',
    red: 'border-slate-200 bg-white text-rose-600',
  };
  return <div className={`rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-slate-300 ${styles[tone]}`}><div className="flex items-center justify-between"><span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</span><Icon className="h-4 w-4" /></div><div className="mt-3 flex items-end justify-between gap-2"><span className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{value}</span>{trend && <span className="flex items-center gap-1 text-[10px] font-medium text-slate-500">{trend === 'up' ? <ArrowUpRight className="h-3 w-3 text-emerald-600" /> : <ArrowDownRight className="h-3 w-3 text-rose-600" />}{trend === 'up' ? 'Healthy' : 'Review'}</span>}</div><p className="mt-1 text-[11px] text-slate-500">{detail}</p></div>;
}

function Panel({ title, detail, icon: Icon, action, children, className = '' }: { title: string; detail: string; icon: LucideIcon; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={`overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${className}`}><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6"><div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"><Icon className="h-4 w-4" /></span><div><h2 className="text-sm font-semibold text-slate-900">{title}</h2><p className="mt-0.5 text-xs text-slate-500">{detail}</p></div></div>{action}</div><div className="p-5 sm:p-6">{children}</div></section>;
}

function TrendChart({ trend }: { trend: CashAnalytics['trend'] }) {
  const max = Math.max(...trend.map((item) => Number(item.revenue || 0)), 1);
  return <div className="flex h-48 items-end gap-2">{trend.length ? trend.map((item) => <div key={item.date} className="group flex h-full flex-1 flex-col items-center justify-end gap-2"><div className="relative flex h-full w-full items-end justify-center"><span className="absolute bottom-full mb-2 hidden whitespace-nowrap rounded-lg border border-slate-200 bg-slate-900 px-2 py-1 text-[10px] text-white shadow-lg tabular-nums group-hover:block">{money(item.revenue)}</span><div className="w-full rounded-t-md bg-indigo-600/85 transition group-hover:bg-indigo-600" style={{ height: `${Math.max((Number(item.revenue || 0) / max) * 100, item.revenue ? 8 : 3)}%` }} /></div><span className="text-[9px] font-semibold uppercase text-slate-500">{new Date(item.date).toLocaleDateString('en-NG', { weekday: 'short' }).slice(0, 3)}</span></div>) : <p className="self-center text-xs text-slate-500">No revenue trend available.</p>}</div>;
}

export default function GeneralManagerCashManagement() {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const { status: sessionStatus } = useLodgeCoreSession();
  const [data, setData] = useState<CashAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (quiet = false) => {
    if (!propertyId) return;
    if (quiet) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const response = await fetch(`/api/v1/dashboard/analytics?propertyId=${encodeURIComponent(propertyId)}`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || 'Unable to load cash management analytics');
      setData(body.data);
    } catch (cause: unknown) { setError(cause instanceof Error ? cause.message : 'Unable to load cash management analytics'); }
    finally { setLoading(false); setRefreshing(false); }
  };

  useEffect(() => {
    if (sessionStatus !== 'authenticated' || propertyLoading || !propertyId) return;
    let active = true;
    fetch(`/api/v1/dashboard/analytics?propertyId=${encodeURIComponent(propertyId)}`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || 'Unable to load cash management analytics');
        return body.data;
      })
      .then((nextData) => {
        if (!active) return;
        setData(nextData);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : 'Unable to load cash management analytics');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [propertyId, propertyLoading, sessionStatus]);

  const controls = useMemo<Control[]>(() => {
    if (!data) return [];
    const cashier = data.departments.cashier;
    const frontdesk = data.departments.frontdesk;
    return [
      { key: 'shifts', label: 'Cashier shifts', value: String(cashier.pendingHandovers), detail: `${money(cashier.pendingHandoverValue)} awaiting custody receipt`, count: cashier.pendingHandovers, tone: cashier.pendingHandovers ? 'warn' : 'good', icon: WalletCards, href: '/cash-management/shifts' },
      { key: 'deposits', label: 'Bank deposits', value: String(cashier.pendingDeposits), detail: `${money(cashier.pendingDepositValue)} in deposit workflow`, count: cashier.pendingDeposits, tone: cashier.pendingDeposits ? 'warn' : 'good', icon: Landmark, href: '/deposits' },
      { key: 'settlements', label: 'Front desk settlements', value: String(frontdesk.reviewSessions), detail: `${frontdesk.openSessions} sessions still open`, count: frontdesk.reviewSessions + frontdesk.openSessions, tone: frontdesk.reviewSessions || frontdesk.openSessions ? 'warn' : 'good', icon: ArrowLeftRight, href: '/cash-management/frontdesk-settlement' },
      { key: 'receivables', label: 'Receivables exposure', value: money(data.kpis.receivables), detail: `${data.kpis.receivablesCount} open folios require collection`, count: data.kpis.receivablesCount, tone: data.kpis.receivables ? 'bad' : 'good', icon: CircleDollarSign, href: '/cash-management/receivables' },
      { key: 'exceptions', label: 'Payment exceptions', value: String(frontdesk.exceptions), detail: 'Open reconciliation exceptions', count: frontdesk.exceptions, tone: frontdesk.exceptions ? 'bad' : 'good', icon: TriangleAlert, href: '/cash-management/frontdesk-settlement' },
      { key: 'approvals', label: 'Management approvals', value: String(data.kpis.pendingApprovals), detail: 'Decisions waiting for ownership', count: data.kpis.pendingApprovals, tone: data.kpis.pendingApprovals ? 'warn' : 'good', icon: FileCheck2, href: '/management/approvals' },
    ];
  }, [data]);

  if (sessionStatus === 'loading' || propertyLoading || loading) return <div className="flex min-h-[70vh] items-center justify-center bg-[#f6f7f9]"><Loader2 className="h-7 w-7 animate-spin text-slate-500" /></div>;
  if (error || !data) return <div className="min-h-[70vh] bg-[#f6f7f9] p-8"><div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{error || 'Cash management data is unavailable.'}</div></div>;

  const cashier = data.departments.cashier;
  const frontdesk = data.departments.frontdesk;

  return <main className="min-h-full bg-[#f6f7f9] px-3 pb-16 pt-4 text-slate-900 sm:px-6 sm:pt-6 lg:px-8"><div className="mx-auto max-w-[1440px] space-y-5">
    <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end"><div><div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"><WalletCards className="h-3.5 w-3.5" /> General manager / Cash management</div><h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Cash, custody, and control.</h1><p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">A live management view from collection to cashier custody, bank deposit, settlement, and receivables recovery.</p></div><div className="flex w-full flex-col gap-2 min-[420px]:flex-row lg:w-auto"><div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">Data refreshed <strong className="ml-1 text-slate-900">{dateLabel(data.generatedAt)}</strong></div><button onClick={() => load(true)} disabled={refreshing} className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50 lg:flex-none"><RefreshCcw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh data</button></div></header>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><MetricCard label="Safe balance" value={money(cashier.safeBalance)} detail="Current custody account" icon={WalletCards} tone="green" trend="up" /><MetricCard label="Pending handovers" value={money(cashier.pendingHandoverValue)} detail={`${cashier.pendingHandovers} custody records`} icon={ArrowLeftRight} tone={cashier.pendingHandovers ? 'amber' : 'green'} trend={cashier.pendingHandovers ? 'down' : 'up'} /><MetricCard label="Pending deposits" value={money(cashier.pendingDepositValue)} detail={`${cashier.pendingDeposits} bank submissions`} icon={Landmark} tone={cashier.pendingDeposits ? 'amber' : 'green'} /><MetricCard label="Receivables exposure" value={money(data.kpis.receivables)} detail={`${data.kpis.receivablesCount} open folios`} icon={CircleDollarSign} tone={data.kpis.receivables ? 'red' : 'green'} trend={data.kpis.receivables ? 'down' : 'up'} /><MetricCard label="Payment exceptions" value={String(frontdesk.exceptions)} detail="Unresolved reconciliation items" icon={TriangleAlert} tone={frontdesk.exceptions ? 'red' : 'green'} /></div>

    <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]"><Panel title="Collection velocity" detail="Daily revenue posted across the current control scope" icon={BarChart3} action={<Link href="/cash-management/frontdesk-settlement" className="text-xs font-semibold text-indigo-700 hover:text-indigo-800">Open settlements <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></Link>}><div className="flex items-center justify-between"><div><p className="text-2xl font-semibold text-slate-900 tabular-nums">{money(frontdesk.collections)}</p><p className="mt-1 text-xs text-slate-500">Current business-date front desk collections</p></div><Pill tone="green">Live payments</Pill></div><div className="mt-6"><TrendChart trend={data.trend} /></div></Panel><Panel title="Custody chain" detail="Control checkpoints from drawer to bank" icon={ScanLine}><div className="space-y-2">{[['Front desk / POS', frontdesk.openSessions, 'Active sessions', '/cash-management/frontdesk-settlement'], ['Shift review', frontdesk.reviewSessions, 'Awaiting review', '/cash-management/shifts'], ['General Cashier', cashier.pendingHandovers, 'Awaiting receipt', '/cash-management/shifts'], ['Bank deposit', cashier.pendingDeposits, 'In submission workflow', '/deposits'], ['City ledger', data.kpis.receivablesCount, 'Open folios', '/cash-management/receivables']].map(([label, value, detail, href]) => <Link href={String(href)} key={String(label)} className="group flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 transition hover:border-slate-300 hover:bg-white"><span><span className="block text-xs font-semibold text-slate-800">{label}</span><span className="mt-0.5 block text-[11px] text-slate-500">{detail}</span></span><span className="flex items-center gap-2"><span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold tabular-nums ${Number(value) ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>{value}</span><ChevronRight className="h-4 w-4 text-slate-400" /></span></Link>)}</div></Panel></div>

    <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]"><Panel title="Management control queue" detail="Every live signal with a direct operational next step" icon={ShieldCheck} action={<span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{controls.length} domains</span>}><div className="grid gap-2 sm:grid-cols-2">{controls.map((control) => <Link key={control.key} href={control.href} className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-left transition hover:border-slate-300 hover:bg-white"><span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${control.tone === 'bad' ? 'border-rose-200 bg-rose-50 text-rose-600' : control.tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-600' : 'border-emerald-200 bg-emerald-50 text-emerald-600'}`}><control.icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-900">{control.label}</span><span className="text-sm font-semibold text-slate-700 tabular-nums">{control.value}</span></span><span className="mt-1 block text-[11px] leading-5 text-slate-500">{control.detail}</span></span><ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-slate-700" /></Link>)}</div></Panel><Panel title="Executive actions" detail="Jump into the accountable workflow" icon={Sparkles}><div className="space-y-2">{[{ label: 'Review cashier shift control room', detail: 'Approve, return, and inspect expected vs actual', href: '/management/cash-management/cashier-shifts', icon: WalletCards }, { label: 'Manage receivables exposure', detail: 'Sequence collection by balance and aging', href: '/management/cash-management/receivables', icon: CircleDollarSign }, { label: 'Reconcile front desk settlements', detail: 'Trace payments, cash movements, and variances', href: '/management/cash-management/frontdesk-settlement', icon: ArrowLeftRight }, { label: 'Review night audit close', detail: 'Confirm business-date financial evidence', href: '/management/night-audit', icon: Clock3 }].map((action) => <Link href={action.href} key={action.href} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition hover:border-slate-300 hover:bg-white"><span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 group-hover:text-slate-900"><action.icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-slate-900">{action.label}</span><span className="mt-0.5 block truncate text-[11px] text-slate-500">{action.detail}</span></span><ArrowUpRight className="h-4 w-4 text-slate-400" /></Link>)}</div><div className="mt-5 flex items-start gap-3 rounded-xl border border-indigo-200/80 bg-indigo-50 p-4"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" /><p className="text-xs leading-5 text-slate-700">Use the custody chain as the daily operating rhythm: settle the shift, receive the handover, submit the deposit, then clear exceptions and receivables.</p></div></Panel></div>

    <div className="grid gap-5 md:grid-cols-3"><Panel title="Cashier posture" detail="Custody and handover health" icon={WalletCards}><div className="space-y-3"><div className="flex items-center justify-between text-sm"><span className="text-slate-500">Safe balance</span><span className="font-semibold text-emerald-700 tabular-nums">{money(cashier.safeBalance)}</span></div><div className="flex items-center justify-between text-sm"><span className="text-slate-500">Awaiting receipt</span><span className="font-semibold text-amber-700 tabular-nums">{cashier.pendingHandovers}</span></div><Link href="/management/cash-management/cashier-shifts" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-800">Open shifts <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></Panel><Panel title="Settlement posture" detail="Front desk collection integrity" icon={ArrowLeftRight}><div className="space-y-3"><div className="flex items-center justify-between text-sm"><span className="text-slate-500">Collections</span><span className="font-semibold text-slate-900 tabular-nums">{money(frontdesk.collections)}</span></div><div className="flex items-center justify-between text-sm"><span className="text-slate-500">Open sessions</span><span className={`font-semibold tabular-nums ${frontdesk.openSessions ? 'text-amber-700' : 'text-emerald-700'}`}>{frontdesk.openSessions}</span></div><Link href="/management/cash-management/frontdesk-settlement" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-800">Open settlement view <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></Panel><Panel title="Receivables posture" detail="Cash flow still outside the bank" icon={CircleDollarSign}><div className="space-y-3"><div className="flex items-center justify-between text-sm"><span className="text-slate-500">Outstanding</span><span className="font-semibold text-rose-700 tabular-nums">{money(data.kpis.receivables)}</span></div><div className="flex items-center justify-between text-sm"><span className="text-slate-500">Open folios</span><span className="font-semibold text-slate-900 tabular-nums">{data.kpis.receivablesCount}</span></div><Link href="/management/cash-management/receivables" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-800">Open receivables <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></Panel></div>
  </div></main>;
}
