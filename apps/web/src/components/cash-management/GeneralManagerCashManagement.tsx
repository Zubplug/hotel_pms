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
  const styles = { slate: 'border-white/10 bg-white/[0.04] text-slate-400', green: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300', amber: 'border-amber-400/20 bg-amber-400/10 text-amber-300', red: 'border-rose-400/20 bg-rose-400/10 text-rose-300', indigo: 'border-indigo-400/20 bg-indigo-400/10 text-indigo-300' };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.13em] ${styles[tone]}`}>{children}</span>;
}

function MetricCard({ label, value, detail, icon: Icon, tone = 'indigo', trend }: { label: string; value: string; detail: string; icon: LucideIcon; tone?: 'indigo' | 'green' | 'amber' | 'red'; trend?: 'up' | 'down' }) {
  const styles = { indigo: 'border-indigo-400/15 bg-indigo-400/[0.06] text-indigo-300', green: 'border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300', amber: 'border-amber-400/15 bg-amber-400/[0.06] text-amber-300', red: 'border-rose-400/15 bg-rose-400/[0.06] text-rose-300' };
  return <div className={`rounded-2xl border p-4 transition-colors hover:bg-white/[0.06] ${styles[tone]}`}><div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">{label}</span><Icon className="h-4 w-4" /></div><div className="mt-3 flex items-end justify-between gap-2"><span className="text-2xl font-bold tracking-tight text-white">{value}</span>{trend && <span className="flex items-center gap-1 text-[10px] font-semibold text-slate-400">{trend === 'up' ? <ArrowUpRight className="h-3 w-3 text-emerald-400" /> : <ArrowDownRight className="h-3 w-3 text-rose-400" />}{trend === 'up' ? 'Healthy' : 'Review'}</span>}</div><p className="mt-1 text-[11px] text-slate-500">{detail}</p></div>;
}

function Panel({ title, detail, icon: Icon, action, children, className = '' }: { title: string; detail: string; icon: LucideIcon; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={`overflow-hidden rounded-[24px] border border-white/[0.08] bg-[#111216] shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_20px_60px_rgba(0,0,0,0.45)] ${className}`}><div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4 sm:px-6"><div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]"><Icon className="h-4 w-4" /></span><div><h2 className="text-sm font-bold text-[#F8F6F0]">{title}</h2><p className="mt-0.5 text-xs text-zinc-500">{detail}</p></div></div>{action}</div><div className="p-5 sm:p-6">{children}</div></section>;
}

function TrendChart({ trend }: { trend: CashAnalytics['trend'] }) {
  const max = Math.max(...trend.map((item) => Number(item.revenue || 0)), 1);
  return <div className="flex h-48 items-end gap-2">{trend.length ? trend.map((item) => <div key={item.date} className="group flex h-full flex-1 flex-col items-center justify-end gap-2"><div className="relative flex h-full w-full items-end justify-center"><span className="absolute bottom-full mb-2 hidden whitespace-nowrap rounded-lg border border-white/10 bg-[#07101e] px-2 py-1 text-[10px] text-white shadow-xl group-hover:block">{money(item.revenue)}</span><div className="w-full rounded-t-lg bg-gradient-to-t from-emerald-500/80 to-cyan-300/70 transition group-hover:from-cyan-300 group-hover:to-emerald-300" style={{ height: `${Math.max((Number(item.revenue || 0) / max) * 100, item.revenue ? 8 : 3)}%` }} /></div><span className="text-[9px] font-semibold uppercase text-slate-600">{new Date(item.date).toLocaleDateString('en-NG', { weekday: 'short' }).slice(0, 3)}</span></div>) : <p className="self-center text-xs text-slate-600">No revenue trend available.</p>}</div>;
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
      { key: 'shifts', label: 'Cashier shifts', value: String(cashier.pendingHandovers), detail: `${money(cashier.pendingHandoverValue)} awaiting custody receipt`, count: cashier.pendingHandovers, tone: cashier.pendingHandovers ? 'warn' : 'good', icon: WalletCards, href: '/management/cash-management/cashier-shifts' },
      { key: 'deposits', label: 'Bank deposits', value: String(cashier.pendingDeposits), detail: `${money(cashier.pendingDepositValue)} in deposit workflow`, count: cashier.pendingDeposits, tone: cashier.pendingDeposits ? 'warn' : 'good', icon: Landmark, href: '/management/cash-management' },
      { key: 'settlements', label: 'Front desk settlements', value: String(frontdesk.reviewSessions), detail: `${frontdesk.openSessions} sessions still open`, count: frontdesk.reviewSessions + frontdesk.openSessions, tone: frontdesk.reviewSessions || frontdesk.openSessions ? 'warn' : 'good', icon: ArrowLeftRight, href: '/management/cash-management/frontdesk-settlement' },
      { key: 'receivables', label: 'Receivables exposure', value: money(data.kpis.receivables), detail: `${data.kpis.receivablesCount} open folios require collection`, count: data.kpis.receivablesCount, tone: data.kpis.receivables ? 'bad' : 'good', icon: CircleDollarSign, href: '/management/cash-management/receivables' },
      { key: 'exceptions', label: 'Payment exceptions', value: String(frontdesk.exceptions), detail: 'Open reconciliation exceptions', count: frontdesk.exceptions, tone: frontdesk.exceptions ? 'bad' : 'good', icon: TriangleAlert, href: '/management/cash-management/frontdesk-settlement' },
      { key: 'approvals', label: 'Management approvals', value: String(data.kpis.pendingApprovals), detail: 'Decisions waiting for ownership', count: data.kpis.pendingApprovals, tone: data.kpis.pendingApprovals ? 'warn' : 'good', icon: FileCheck2, href: '/management/approvals' },
    ];
  }, [data]);

  if (sessionStatus === 'loading' || propertyLoading || loading) return <div className="flex min-h-[70vh] items-center justify-center bg-[#060c18]"><Loader2 className="h-7 w-7 animate-spin text-emerald-400" /></div>;
  if (error || !data) return <div className="min-h-[70vh] bg-[#060c18] p-8"><div className="mx-auto max-w-3xl rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-5 text-sm text-rose-300">{error || 'Cash management data is unavailable.'}</div></div>;

  const cashier = data.departments.cashier;
  const frontdesk = data.departments.frontdesk;
  const openControls = controls.reduce((sum, control) => sum + control.count, 0);
  const criticalControls = controls.filter((control) => control.tone === 'bad').length;
  const coverage = Math.max(0, Math.min(100, 100 - (criticalControls * 18) - (controls.filter((control) => control.tone === 'warn').length * 7)));

  return <main className="min-h-full bg-[radial-gradient(circle_at_80%_0%,#123b3c_0%,transparent_30%),radial-gradient(circle_at_0%_40%,#101d35_0%,transparent_25%),#070d19] px-3 pb-16 pt-4 sm:px-6 sm:pt-6 lg:px-8"><div className="mx-auto max-w-[1580px] space-y-4 sm:space-y-5">
    <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end"><div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-300"><WalletCards className="h-3.5 w-3.5" /> General manager / Cash management</div><h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">Cash, custody, and control.</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">A live management view from collection to cashier custody, bank deposit, settlement, and receivables recovery.</p></div><div className="flex w-full flex-col gap-2 min-[420px]:flex-row lg:w-auto"><div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-2 text-xs text-slate-500">Data refreshed <strong className="ml-1 text-slate-200">{dateLabel(data.generatedAt)}</strong></div><button onClick={() => load(true)} disabled={refreshing} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.1] disabled:opacity-50 lg:flex-none"><RefreshCcw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh data</button></div></header>

    <section className="relative overflow-hidden rounded-[24px] border border-emerald-400/20 bg-gradient-to-br from-emerald-500/[0.14] via-[#102a32] to-[#0e1528] p-4 shadow-[0_24px_80px_rgba(16,110,94,0.16)] sm:rounded-[28px] sm:p-8"><div className="pointer-events-none absolute -right-28 -top-40 hidden h-[28rem] w-[28rem] rounded-full bg-emerald-500/20 blur-3xl sm:block" /><div className="relative grid gap-6 xl:grid-cols-[1fr_390px] xl:items-center"><div><div className="flex flex-wrap items-center gap-3"><Pill tone={openControls ? criticalControls ? 'red' : 'amber' : 'green'}>{openControls ? `${openControls} control signals` : 'All controls clear'}</Pill><span className="text-xs text-slate-500">Live property cash position</span></div><h2 className="mt-4 max-w-2xl text-xl font-bold tracking-tight text-white sm:text-3xl">{openControls ? 'The cash chain has items that need ownership.' : 'The cash chain is reconciled and calm.'}</h2><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Monitor every handoff across front desk, POS, General Cashier, bank deposit, and city ledger without losing the audit trail.</p><div className="mt-5 grid gap-2 min-[420px]:flex min-[420px]:flex-wrap"><Link href="/management/cash-management/cashier-shifts" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400">Review cashier shifts <ChevronRight className="h-4 w-4" /></Link><Link href="/management/cash-management/frontdesk-settlement" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-white/[0.1]"><ArrowLeftRight className="h-4 w-4" /> Settlement view</Link></div></div><div className="grid grid-cols-2 gap-2 sm:gap-3"><div className="rounded-2xl border border-white/[0.09] bg-black/20 p-3 sm:p-4"><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">Coverage</p><p className="mt-2 text-2xl font-bold text-white sm:text-3xl">{coverage}%</p><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-300" style={{ width: `${coverage}%` }} /></div></div><div className="rounded-2xl border border-white/[0.09] bg-black/20 p-3 sm:p-4"><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">Safe balance</p><p className="mt-2 text-lg font-bold text-white sm:text-xl">{money(cashier.safeBalance)}</p><p className="mt-1 text-[11px] text-slate-500">General Cashier safe</p></div><div className="rounded-2xl border border-white/[0.09] bg-black/20 p-3 sm:p-4"><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">Collections</p><p className="mt-2 text-lg font-bold text-white sm:text-xl">{money(frontdesk.collections)}</p><p className="mt-1 text-[11px] text-slate-500">{frontdesk.paymentCount} payments</p></div><div className="rounded-2xl border border-white/[0.09] bg-black/20 p-3 sm:p-4"><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">Approvals</p><p className="mt-2 text-2xl font-bold text-white sm:text-3xl">{data.kpis.pendingApprovals}</p><p className="mt-1 text-[11px] text-slate-500">Awaiting decision</p></div></div></div></section>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><MetricCard label="Safe balance" value={money(cashier.safeBalance)} detail="Current custody account" icon={WalletCards} tone="green" trend="up" /><MetricCard label="Pending handovers" value={money(cashier.pendingHandoverValue)} detail={`${cashier.pendingHandovers} custody records`} icon={ArrowLeftRight} tone={cashier.pendingHandovers ? 'amber' : 'green'} trend={cashier.pendingHandovers ? 'down' : 'up'} /><MetricCard label="Pending deposits" value={money(cashier.pendingDepositValue)} detail={`${cashier.pendingDeposits} bank submissions`} icon={Landmark} tone={cashier.pendingDeposits ? 'amber' : 'green'} /><MetricCard label="Receivables exposure" value={money(data.kpis.receivables)} detail={`${data.kpis.receivablesCount} open folios`} icon={CircleDollarSign} tone={data.kpis.receivables ? 'red' : 'green'} trend={data.kpis.receivables ? 'down' : 'up'} /><MetricCard label="Payment exceptions" value={String(frontdesk.exceptions)} detail="Unresolved reconciliation items" icon={TriangleAlert} tone={frontdesk.exceptions ? 'red' : 'green'} /></div>

    <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]"><Panel title="Collection velocity" detail="Daily revenue posted across the current control scope" icon={BarChart3} action={<Link href="/management/cash-management/frontdesk-settlement" className="text-xs font-semibold text-emerald-300 hover:text-emerald-200">Open settlements <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></Link>}><div className="flex items-center justify-between"><div><p className="text-2xl font-bold text-white">{money(frontdesk.collections)}</p><p className="mt-1 text-xs text-slate-500">Current business-date front desk collections</p></div><Pill tone="green">Live payments</Pill></div><div className="mt-6"><TrendChart trend={data.trend} /></div></Panel><Panel title="Custody chain" detail="Control checkpoints from drawer to bank" icon={ScanLine}><div className="space-y-2">{[['Front desk / POS', frontdesk.openSessions, 'Active sessions', '/management/cash-management/frontdesk-settlement'], ['Shift review', frontdesk.reviewSessions, 'Awaiting review', '/management/cash-management/cashier-shifts'], ['General Cashier', cashier.pendingHandovers, 'Awaiting receipt', '/management/cash-management/cashier-shifts'], ['Bank deposit', cashier.pendingDeposits, 'In submission workflow', '/management/cash-management'], ['City ledger', data.kpis.receivablesCount, 'Open folios', '/management/cash-management/receivables']].map(([label, value, detail, href]) => <Link href={String(href)} key={String(label)} className="group flex items-center justify-between rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 transition hover:border-emerald-400/20 hover:bg-emerald-400/[0.05]"><span><span className="block text-xs font-semibold text-slate-300">{label}</span><span className="mt-1 block text-[11px] text-slate-600">{detail}</span></span><span className="flex items-center gap-2"><span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${Number(value) ? 'bg-amber-400/10 text-amber-300' : 'bg-emerald-400/10 text-emerald-300'}`}>{value}</span><ChevronRight className="h-4 w-4 text-slate-600" /></span></Link>)}</div></Panel></div>

    <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]"><Panel title="Management control queue" detail="Every live signal with a direct operational next step" icon={ShieldCheck} action={<span className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-600">{controls.length} domains</span>}><div className="grid gap-2 sm:grid-cols-2">{controls.map((control) => <Link key={control.key} href={control.href} className="group flex items-start gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 text-left transition hover:border-emerald-400/20 hover:bg-white/[0.05]"><span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${control.tone === 'bad' ? 'bg-rose-400/10 text-rose-300' : control.tone === 'warn' ? 'bg-amber-400/10 text-amber-300' : 'bg-emerald-400/10 text-emerald-300'}`}><control.icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-white">{control.label}</span><span className="text-sm font-bold text-slate-300">{control.value}</span></span><span className="mt-1 block text-[11px] leading-5 text-slate-500">{control.detail}</span></span><ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-600 transition group-hover:text-emerald-300" /></Link>)}</div></Panel><Panel title="Executive actions" detail="Jump into the accountable workflow" icon={Sparkles}><div className="space-y-2">{[{ label: 'Review cashier shift control room', detail: 'Approve, return, and inspect expected vs actual', href: '/management/cash-management/cashier-shifts', icon: WalletCards }, { label: 'Manage receivables exposure', detail: 'Sequence collection by balance and aging', href: '/management/cash-management/receivables', icon: CircleDollarSign }, { label: 'Reconcile front desk settlements', detail: 'Trace payments, cash movements, and variances', href: '/management/cash-management/frontdesk-settlement', icon: ArrowLeftRight }, { label: 'Review night audit close', detail: 'Confirm business-date financial evidence', href: '/management/night-audit', icon: Clock3 }].map((action) => <Link href={action.href} key={action.href} className="group flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5 transition hover:border-emerald-400/20 hover:bg-emerald-400/[0.05]"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/[0.05] text-slate-400 group-hover:text-emerald-300"><action.icon className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-slate-200">{action.label}</span><span className="mt-1 block truncate text-[11px] text-slate-600">{action.detail}</span></span><ArrowUpRight className="h-4 w-4 text-slate-600" /></Link>)}</div><div className="mt-5 flex items-start gap-3 rounded-2xl border border-[#E5C17B]/20 bg-[#E5C17B]/[0.06] p-4"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#E5C17B]" /><p className="text-xs leading-5 text-zinc-400">Use the custody chain as the daily operating rhythm: settle the shift, receive the handover, submit the deposit, then clear exceptions and receivables.</p></div></Panel></div>

    <div className="grid gap-5 md:grid-cols-3"><Panel title="Cashier posture" detail="Custody and handover health" icon={WalletCards}><div className="space-y-3"><div className="flex items-center justify-between text-sm"><span className="text-slate-400">Safe balance</span><span className="font-bold text-emerald-300">{money(cashier.safeBalance)}</span></div><div className="flex items-center justify-between text-sm"><span className="text-slate-400">Awaiting receipt</span><span className="font-bold text-amber-300">{cashier.pendingHandovers}</span></div><Link href="/management/cash-management/cashier-shifts" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">Open shifts <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></Panel><Panel title="Settlement posture" detail="Front desk collection integrity" icon={ArrowLeftRight}><div className="space-y-3"><div className="flex items-center justify-between text-sm"><span className="text-slate-400">Collections</span><span className="font-bold text-white">{money(frontdesk.collections)}</span></div><div className="flex items-center justify-between text-sm"><span className="text-slate-400">Open sessions</span><span className={`font-bold ${frontdesk.openSessions ? 'text-amber-300' : 'text-emerald-300'}`}>{frontdesk.openSessions}</span></div><Link href="/management/cash-management/frontdesk-settlement" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">Open settlement view <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></Panel><Panel title="Receivables posture" detail="Cash flow still outside the bank" icon={CircleDollarSign}><div className="space-y-3"><div className="flex items-center justify-between text-sm"><span className="text-slate-400">Outstanding</span><span className="font-bold text-rose-300">{money(data.kpis.receivables)}</span></div><div className="flex items-center justify-between text-sm"><span className="text-slate-400">Open folios</span><span className="font-bold text-white">{data.kpis.receivablesCount}</span></div><Link href="/management/cash-management/receivables" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">Open receivables <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></Panel></div>
  </div></main>;
}
