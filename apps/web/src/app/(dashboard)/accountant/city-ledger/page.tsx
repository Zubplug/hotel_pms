import React from 'react';
import Link from 'next/link';
import {
  AlertCircle, ArrowRight, ArrowUpRight,
  Building2, CreditCard, FileText, Link2, ShieldCheck, Wallet,
  Sparkles, Users,
} from 'lucide-react';
import { redirect } from 'next/navigation';

// City-ledger balances must reflect the latest posted subledger activity.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

import { auth } from '@/lib/auth';
import { prisma } from '@hotel-pms/db';
import { hasCommercialModuleAccess } from '@/lib/auth/module-access';
import { requireOrganizationContext } from '@/lib/organization-access';

type AgingKey = 'CURRENT' | '31_60' | '61_90' | 'OVER_90';
const agingMeta: Record<AgingKey, { label: string; range: string; color: string; lightColor: string; bar: string }> = {
  CURRENT: { label: 'Current', range: '0–30 days', color: 'text-emerald-300', lightColor: 'text-emerald-700', bar: 'bg-emerald-500' },
  '31_60': { label: 'Watch', range: '31–60 days', color: 'text-amber-300', lightColor: 'text-amber-700', bar: 'bg-amber-500' },
  '61_90': { label: 'At risk', range: '61–90 days', color: 'text-orange-300', lightColor: 'text-orange-700', bar: 'bg-orange-500' },
  OVER_90: { label: 'Critical', range: '90+ days', color: 'text-rose-300', lightColor: 'text-rose-700', bar: 'bg-rose-500' },
};

const date = (value: Date | null) => value ? new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(value) : '—';
const money = (value: number, currency: string, compact = false) => new Intl.NumberFormat('en-NG', { style: 'currency', currency, notation: compact && Math.abs(value) >= 1_000_000 ? 'compact' : 'standard', maximumFractionDigits: compact && Math.abs(value) >= 1_000_000 ? 1 : 0 }).format(value);
const age = (dueDate: Date, now: number) => Math.max(0, Math.floor((now - dueDate.getTime()) / 86_400_000));
const agingKey = (days: number): AgingKey => days <= 30 ? 'CURRENT' : days <= 60 ? '31_60' : days <= 90 ? '61_90' : 'OVER_90';

export default async function CityLedgerPage({ allowNightAudit = false }: { allowNightAudit?: boolean } = {}) {
  const light = allowNightAudit;
  const session = await auth();
  if (!session?.user) redirect('/login?callbackUrl=%2Faccountant%2Fcity-ledger');
  if (session.user.role === 'NIGHT_AUDITOR' && !allowNightAudit) redirect('/night-audit/city-ledger');
  const propertyId = session.user.propertyId;
  if (!propertyId) return <EmptyState light={light} title="No property assigned" message="Your user account is not assigned to a property." />;
  const ctx = await requireOrganizationContext(session.user.id);
  if (!allowNightAudit && !(await hasCommercialModuleAccess(ctx.organizationId, 'MODULE_CORPORATE', propertyId))) {
    redirect(allowNightAudit ? '/night-audit' : '/accountant');
  }

  const asAt = new Date();
  const now = asAt.getTime();
  const [property, accounts, invoices, payments, arControl, creditFolios, corporateAccounts, refundEntries] = await Promise.all([
    prisma.property.findUnique({ where: { id: propertyId }, select: { name: true, baseCurrency: true } }),
    prisma.cityLedgerAccount.findMany({ where: { propertyId, status: 'ACTIVE' }, orderBy: { name: 'asc' } }),
    prisma.cityLedgerInvoice.findMany({ where: { propertyId, issueDate: { lte: asAt }, status: { in: ['OPEN', 'PARTIALLY_PAID'] } }, include: { account: { select: { id: true, name: true, type: true, currency: true } } }, orderBy: [{ dueDate: 'asc' }, { issueDate: 'asc' }] }),
    prisma.cityLedgerEntry.findMany({ where: { propertyId, type: 'PAYMENT', status: { not: 'REVERSED' } }, include: { account: { select: { name: true, currency: true, type: true } }, allocations: { select: { amount: true } } }, orderBy: { createdAt: 'desc' } }),
    prisma.chartOfAccount.findFirst({ where: { propertyId, code: '1140', isActive: true }, select: { id: true, code: true, name: true } }),
    prisma.folio.findMany({ where: { propertyId, balance: { lt: 0 }, status: { not: 'VOID' }, type: { not: 'CITY_LEDGER' } }, select: { id: true, folioNumber: true, balance: true, currency: true, guest: { select: { firstName: true, lastName: true } } }, orderBy: { balance: 'asc' }, take: 10 }),
    prisma.corporateAccount.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true, code: true, cityLedgerAccountId: true } }),
    prisma.cityLedgerEntry.findMany({ where: { propertyId, type: 'REFUND_OWED', status: 'OPEN' }, include: { allocations: { select: { amount: true } } } }),
  ]);
  const currency = property?.baseCurrency || accounts[0]?.currency || 'NGN';
  const unappliedPayments = payments.filter(payment => Number(payment.amount) - payment.allocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0) > 0.01);
  const unappliedAmount = unappliedPayments.reduce((sum, payment) => sum + Number(payment.amount) - payment.allocations.reduce((allocationSum, allocation) => allocationSum + Number(allocation.amount), 0), 0);

  const unappliedByAccount = new Map<string, number>();
  for (const payment of unappliedPayments) {
    const amount = Number(payment.amount) - payment.allocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0);
    unappliedByAccount.set(payment.accountId, (unappliedByAccount.get(payment.accountId) || 0) + amount);
  }

  const refundBalanceByAccount = new Map<string, number>();
  for (const entry of refundEntries) {
    const remaining = Math.max(0, Number(entry.amount) - entry.allocations.reduce((allocated, allocation) => allocated + Number(allocation.amount), 0));
    refundBalanceByAccount.set(entry.accountId, (refundBalanceByAccount.get(entry.accountId) || 0) + remaining);
  }

  const getTrueBalance = (account: { id: string; type: string; balance: number | string | { toString(): string }; }) => {
    if (account.type === 'REFUND_PAYABLE') return -(refundBalanceByAccount.get(account.id) || 0);
    return Math.max(0, Number(account.balance)) - (unappliedByAccount.get(account.id) || 0);
  };

  const arAccounts = accounts.filter(account => account.type !== 'REFUND_PAYABLE');
  const refundPayableAccounts = accounts.filter(account => account.type === 'REFUND_PAYABLE');

  const debtorAccounts = arAccounts.filter(account => getTrueBalance(account) > 0.01);
  const totalOutstanding = debtorAccounts.reduce((sum, account) => sum + getTrueBalance(account), 0);
  const cityLedgerCreditAccounts = arAccounts.filter(account => getTrueBalance(account) < -0.01);
  const totalCredits = cityLedgerCreditAccounts.reduce((sum, account) => sum + Math.abs(getTrueBalance(account)), 0);

  const refundPayableTotal = refundEntries.reduce((sum, entry) => sum + Math.max(0, Number(entry.amount) - entry.allocations.reduce((allocated, allocation) => allocated + Number(allocation.amount), 0)), 0);
  const linkedCorporateAccounts = corporateAccounts.filter(account => account.cityLedgerAccountId).length;
  const unlinkedCorporateAccounts = corporateAccounts.filter(account => !account.cityLedgerAccountId);

  const openRows = invoices.map(invoice => ({ invoice, days: age(invoice.dueDate, now), overdue: invoice.dueDate.getTime() < now }));
  const aging = (Object.keys(agingMeta) as AgingKey[]).map(key => ({ key, ...agingMeta[key], amount: openRows.filter(row => agingKey(row.days) === key).reduce((sum, row) => sum + Number(row.invoice.outstandingAmount), 0), count: openRows.filter(row => agingKey(row.days) === key).length }));
  const overdueAmount = aging.filter(item => item.key !== 'CURRENT').reduce((sum, item) => sum + item.amount, 0);
  const dueNextSeven = openRows.filter(row => !row.overdue && row.invoice.dueDate.getTime() <= now + 7 * 86_400_000).reduce((sum, row) => sum + Number(row.invoice.outstandingAmount), 0);

  const corporateAdvanceByAccount = new Map<string, number>();
  for (const account of arAccounts.filter(a => a.type === 'CORPORATE')) {
    const bal = getTrueBalance(account);
    if (bal < -0.01) corporateAdvanceByAccount.set(account.id, Math.abs(bal));
  }
  const corporateAdvanceTotal = Array.from(corporateAdvanceByAccount.values()).reduce((sum, amount) => sum + amount, 0);
  const corporateAdvanceAccounts = corporateAdvanceByAccount.size;
  const collected90 = payments.filter(payment => payment.createdAt.getTime() >= now - 90 * 86_400_000).reduce((sum, payment) => sum + Number(payment.amount), 0);
  const lastPaymentByAccount = new Map<string, Date>();
  for (const payment of payments.slice().reverse()) if (!lastPaymentByAccount.has(payment.accountId)) lastPaymentByAccount.set(payment.accountId, payment.createdAt);
  const focusAccounts = debtorAccounts.slice().sort((a, b) => getTrueBalance(b) - getTrueBalance(a)).slice(0, 6);
  const accountDirectory = accounts.slice().sort((a, b) => a.name.localeCompare(b.name));
  const weekly = Array.from({ length: 8 }, (_, index) => {
    const end = now - (7 - index) * 7 * 86_400_000;
    const start = end - 7 * 86_400_000;
    return { label: new Intl.DateTimeFormat('en-NG', { month: 'short', day: 'numeric' }).format(new Date(end)), amount: payments.filter(payment => payment.createdAt.getTime() >= start && payment.createdAt.getTime() < end).reduce((sum, payment) => sum + Number(payment.amount), 0) };
  });
  const maxWeekly = Math.max(...weekly.map(item => item.amount), 1);
  const glLines = arControl ? await prisma.journalEntryLine.aggregate({ where: { accountId: arControl.id, entry: { propertyId, status: 'POSTED', isReversed: false } }, _sum: { debit: true, credit: true } }) : null;
  const glBalance = glLines ? Number(glLines._sum.debit || 0) - Number(glLines._sum.credit || 0) : null;
  const variance = glBalance === null ? null : glBalance - totalOutstanding;

  const clBase = allowNightAudit ? '/night-audit/city-ledger' : '/accountant/city-ledger';
  const guestCreditsHref = allowNightAudit ? '/night-audit/guest-credits' : '/accountant/guest-credits';
  const reportsHref = allowNightAudit ? '/night-audit/reports' : '/accountant/reports';

  const linkCls = light ? 'text-xs font-medium text-indigo-700 hover:text-indigo-900' : 'text-xs text-cyan-300 hover:text-cyan-200';
  const mutedLinkCls = light ? 'text-xs text-slate-500 hover:text-slate-900' : 'text-xs text-slate-400 hover:text-white';
  const rowDivide = light ? 'divide-y divide-slate-100' : 'divide-y divide-white/[.07]';
  const rowHover = light ? 'hover:bg-slate-50/70' : 'hover:bg-white/[.025]';
  const thText = light ? 'text-[10px] font-semibold uppercase tracking-wider text-slate-500' : 'text-[10px] uppercase tracking-wider text-slate-500';
  const subCard = light ? 'rounded-xl border border-slate-200 bg-slate-50/70' : 'rounded-2xl border border-white/10 bg-slate-950/50';
  const trackBg = light ? 'bg-slate-100' : 'bg-slate-800';

  return (
    <main className={light ? 'min-h-screen bg-[#f6f7f9] p-5 text-slate-900 md:p-8' : 'min-h-screen bg-[#07111f] p-5 text-slate-100 md:p-8'}>
      <div className="mx-auto max-w-[1480px] space-y-6">
        <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className={`mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] ${light ? 'text-indigo-700' : 'text-cyan-300'}`}>
              <span className={`h-2 w-2 rounded-full ${light ? 'bg-indigo-600' : 'bg-cyan-300 shadow-[0_0_14px_#67e8f9]'}`} />
              City ledger command centre
            </div>
            <h1 className={`text-2xl font-bold tracking-tight md:text-3xl ${light ? 'text-slate-900' : 'text-white md:text-4xl'}`}>Corporate receivables, under control.</h1>
            <p className={`mt-2 max-w-3xl text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}>A decision-grade portfolio view of direct-bill exposure, invoice ageing, cash application, credit risk, and the controls required before close for {property?.name || 'this property'}.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className={`rounded-xl border px-4 py-2 text-xs ${light ? 'border-slate-200 bg-white text-slate-500 shadow-xs' : 'border-white/10 bg-white/[.04] text-slate-400'}`}>
              <span className="mr-2 text-slate-500">As at</span>
              <span className={`font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{date(asAt)}</span>
              <span className={`ml-2 font-semibold ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>Live</span>
            </div>
          </div>
        </header>
        <nav aria-label="City ledger workspaces" className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <WorkspaceLink light={light} href={`${clBase}/accounts`} icon={Building2} label="Account portfolio" detail="All city-ledger accounts" />
          <WorkspaceLink light={light} href={`${clBase}/credits`} icon={CreditCard} label="Credits & advances" detail="Guest credits and unapplied receipts" />
          <WorkspaceLink light={light} href={`${clBase}/invoices`} icon={FileText} label="Invoice register" detail="Open invoices and ageing" />
          <WorkspaceLink light={light} href={`${clBase}/payments`} icon={Link2} label="Payment register" detail="Allocate, unapply, transfer, reverse" />
        </nav>

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          <Metric light={light} title="Debit AR exposure" value={money(totalOutstanding, currency, true)} caption={`${debtorAccounts.length} debtor accounts`} icon={Building2} tone="cyan" href={`${clBase}/accounts`} />
          <Metric light={light} title="Overdue exposure" value={money(overdueAmount, currency, true)} caption={`${totalOutstanding ? Math.round(overdueAmount / Math.max(totalOutstanding, 1) * 100) : 0}% of portfolio`} icon={AlertCircle} tone="rose" href={`${clBase}/invoices`} />
          <Metric light={light} title="City-ledger credits" value={money(totalCredits, currency, true)} caption={`${cityLedgerCreditAccounts.length} account credit balances`} icon={CreditCard} tone="emerald" href={`${clBase}/credits`} />
          <Metric light={light} title="Corporate advances" value={money(corporateAdvanceTotal, currency, true)} caption={`${corporateAdvanceAccounts} corporate account${corporateAdvanceAccounts === 1 ? '' : 's'} · balances and unapplied receipts consolidated`} icon={CreditCard} tone="emerald" href={`${clBase}/credits`} />
          <Metric light={light} title="Guest refund liability" value={money(refundPayableTotal, currency, true)} caption={`${refundPayableAccounts.length} payable account${refundPayableAccounts.length === 1 ? '' : 's'}`} icon={Wallet} tone="violet" href={`${clBase}/credits`} />
          <Metric light={light} title="Unapplied cash" value={money(unappliedAmount, currency, true)} caption={`${unappliedPayments.length} item${unappliedPayments.length === 1 ? '' : 's'} needing allocation`} icon={Link2} tone="amber" href={`${clBase}/payments`} />
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.35fr_.65fr]" id="aging">
          <Panel light={light} title="Portfolio ageing" subtitle="Open invoices aged from contractual due date" action={<Link href={`${clBase}/invoices`} className={linkCls}>Review open invoices <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link>}>
            <div className="grid gap-6 lg:grid-cols-[1fr_230px]">
              <div className="space-y-4">
                {aging.map(item => (
                  <Link href={`${clBase}/invoices`} key={item.key} className="group block">
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className={`font-medium ${light ? item.lightColor : item.color}`}>{item.label} <span className="ml-1 text-xs text-slate-500">{item.range}</span></span>
                      <span className={`font-mono font-semibold tabular-nums ${light ? 'text-slate-900' : 'text-slate-200'}`}>{money(item.amount, currency)} <span className="ml-1 font-sans text-xs font-normal text-slate-500">{item.count} inv.</span></span>
                    </div>
                    <div className={`h-2 overflow-hidden rounded-full ${trackBg}`}><div className={`h-full rounded-full group-hover:brightness-110 ${item.bar}`} style={{ width: `${totalOutstanding ? Math.max(item.amount ? 3 : 0, item.amount / totalOutstanding * 100) : 0}%` }} /></div>
                  </Link>
                ))}
              </div>
              <div className={`${subCard} p-4`}>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Collection outlook</p>
                <p className={`mt-2 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-3xl font-semibold text-white'}`}>{money(dueNextSeven, currency, true)}</p>
                <p className="mt-1 text-xs text-slate-500">Due in the next 7 days</p>
                <div className={`mt-5 border-t pt-4 ${light ? 'border-slate-200' : 'border-white/10'}`}>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Credit balances</p>
                  <p className={`mt-1 font-mono text-lg font-semibold tabular-nums ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>{money(totalCredits, currency)} CR</p>
                </div>
              </div>
            </div>
          </Panel>
          <Panel light={light} title="Cash application" subtitle="Payments received by week" action={<Link href={`${clBase}/payments`} className={mutedLinkCls}>Activity <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link>}>
            <div className={`flex h-44 items-end gap-2 border-b border-l px-2 pt-6 ${light ? 'border-slate-200' : 'border-white/10'}`}>
              {weekly.map(item => (
                <div key={item.label} className="group flex h-full flex-1 flex-col justify-end">
                  <div className="relative flex-1"><div className={`absolute bottom-0 left-1/2 w-full -translate-x-1/2 rounded-t-md ${light ? 'bg-indigo-600/80 group-hover:bg-indigo-600' : 'bg-cyan-400/80 group-hover:bg-cyan-300'}`} style={{ height: `${Math.max(item.amount ? 5 : 0, item.amount / maxWeekly * 100)}%` }} /></div>
                  <span className="mt-2 text-center text-[10px] text-slate-500">{item.label}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between text-xs"><span className="text-slate-500">8-week collection trend</span><span className={`font-mono font-semibold tabular-nums ${light ? 'text-indigo-700' : 'text-cyan-300'}`}>{money(collected90, currency, true)} / 90d</span></div>
          </Panel>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.35fr_.65fr]">
          <Panel light={light} title="Control health" subtitle="AR subledger, GL control, and reconciliation signals">
            <div className="space-y-3">
              <ControlRow light={light} label="AR control account" value={arControl ? `${arControl.code} · ${arControl.name}` : 'Not configured'} status={arControl ? 'OK' : 'REVIEW'} />
              <ControlRow light={light} label="City-ledger subledger" value={money(totalOutstanding, currency)} status="OK" />
              <ControlRow light={light} label="Posted GL balance" value={glBalance === null ? 'Unavailable' : money(glBalance, currency)} status={glBalance === null ? 'REVIEW' : 'OK'} />
              <ControlRow light={light} label="Reconciliation variance" value={variance === null ? 'Not tested' : money(Math.abs(variance), currency)} status={variance === null || Math.abs(variance) < .01 ? 'OK' : 'REVIEW'} />
              <ControlRow light={light} label="Corporate ledger links" value={`${linkedCorporateAccounts} of ${corporateAccounts.length} active corporate accounts`} status={unlinkedCorporateAccounts.length ? 'REVIEW' : 'OK'} />
            </div>
            <div className={`mt-5 rounded-xl border p-3 text-xs leading-5 ${light ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-emerald-400/15 bg-emerald-400/[.06] text-emerald-200'}`}>
              <ShieldCheck className="mr-1 inline h-4 w-4" />Every collection and invoice action remains traceable through the city-ledger entry and invoice records.
            </div>
          </Panel>
          <Panel light={light} title="Next best actions" subtitle="Move from signal to controlled workflow">
            <Action light={light} href={`${clBase}/accounts`} icon={Users} title="Prioritise collection" detail={`${focusAccounts.length} highest-value accounts in the portfolio`} />
            <Action light={light} href={`${clBase}/invoices`} icon={FileText} title="Review ageing" detail={`${openRows.length} open invoices require monitoring`} />
            <Action light={light} href={`${clBase}/payments`} icon={Link2} title="Clear unapplied cash" detail={`${unappliedPayments.length} payment${unappliedPayments.length === 1 ? '' : 's'} not marked settled`} />
          </Panel>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.15fr_.85fr]" id="accounts">
          <Panel light={light} title="Collection queue" subtitle="Highest-value debtor accounts with direct drill-down">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className={thText}><tr><th className="pb-3 font-medium">Account</th><th className="pb-3 font-medium">Type</th><th className="pb-3 font-medium">Last payment</th><th className="pb-3 text-right font-medium">Balance</th><th className="pb-3 text-right font-medium">Settlement</th></tr></thead>
                <tbody className={rowDivide}>
                  {focusAccounts.length ? focusAccounts.map(account => (
                    <tr key={account.id} className={rowHover}>
                      <td className="py-4"><Link href={`${clBase}/${account.id}`} className={`font-medium ${light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200'}`}>{account.name}</Link><div className={`mt-1 font-mono text-[10px] ${light ? 'text-slate-400' : 'text-slate-600'}`}>{account.id.slice(0, 8)}</div></td>
                      <td className={`py-4 ${light ? 'text-slate-600' : 'text-slate-400'}`}>{account.type}</td>
                      <td className={`py-4 ${light ? 'text-slate-600' : 'text-slate-400'}`}>{date(lastPaymentByAccount.get(account.id) || null)}</td>
                      <td className={`py-4 text-right font-mono font-semibold tabular-nums ${light ? 'text-rose-700' : 'text-rose-300'}`}>{money(getTrueBalance(account), account.currency || currency)}</td>
                      <td className="py-4 text-right"><Link href={`${clBase}/${account.id}`} className={`text-xs font-medium ${light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200'}`}>Open invoices <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link></td>
                    </tr>
                  )) : <tr><td colSpan={5} className="py-10 text-center text-slate-500">No debtor accounts require collection action.</td></tr>}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel light={light} title="Portfolio mix" subtitle="Exposure by city-ledger account type">
            <div className="space-y-3">
              {Object.entries(focusAccounts.reduce<Record<string, number>>((result, account) => { result[account.type] = (result[account.type] || 0) + getTrueBalance(account); return result; }, {})).map(([type, amount]) => (
                <div key={type}>
                  <div className="mb-1 flex justify-between text-xs"><span className={light ? 'text-slate-600' : 'text-slate-400'}>{type}</span><span className={`font-mono font-medium tabular-nums ${light ? 'text-slate-900' : 'text-slate-200'}`}>{money(amount, currency)}</span></div>
                  <div className={`h-2 rounded-full ${trackBg}`}><div className={`h-full rounded-full ${light ? 'bg-violet-600' : 'bg-violet-400'}`} style={{ width: `${totalOutstanding ? amount / totalOutstanding * 100 : 0}%` }} /></div>
                </div>
              ))}
              {!focusAccounts.length && <p className="text-sm text-slate-500">No balance mix to display.</p>}
              <div className={`mt-5 rounded-xl border p-3 text-xs leading-5 ${light ? 'border-indigo-200 bg-indigo-50 text-indigo-900' : 'border-cyan-400/15 bg-cyan-400/[.05] text-cyan-100'}`}>
                <Sparkles className="mr-1 inline h-4 w-4" />Use account drill-down for statement review, invoice allocation, and payment history.
              </div>
            </div>
          </Panel>
        </section>

        <section>
          <Panel light={light} title="All city-ledger accounts" subtitle="Corporate, skipper, credit, zero-balance, and other accounts remain visible here">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className={thText}><tr><th className="pb-3 font-medium">Account</th><th className="pb-3 font-medium">Type</th><th className="pb-3 font-medium">Status</th><th className="pb-3 text-right font-medium">Balance classification</th><th className="pb-3 text-right font-medium">Balance</th><th className="pb-3 text-right font-medium">Open</th></tr></thead>
                <tbody className={rowDivide}>
                  {accountDirectory.length ? accountDirectory.map(account => {
                    const isLiability = account.type === 'REFUND_PAYABLE';
                    const balance = getTrueBalance(account);
                    const classification = balance > .01 ? (isLiability ? 'DEBIT · Liability reversal' : 'DEBIT · Owed to property') : balance < -.01 ? (isLiability ? 'CREDIT · Owed to guest' : 'CREDIT · Owed to account') : 'SETTLED · Zero balance';
                    return (
                      <tr key={account.id} className={rowHover}>
                        <td className="py-4"><Link href={`${clBase}/${account.id}`} className={`font-medium ${light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200'}`}>{account.name}</Link><div className={`mt-1 font-mono text-[10px] ${light ? 'text-slate-400' : 'text-slate-600'}`}>{account.id.slice(0, 8)}</div></td>
                        <td className={`py-4 ${light ? 'text-slate-600' : 'text-slate-400'}`}>{account.type}</td>
                        <td className={`py-4 ${light ? 'text-slate-600' : 'text-slate-400'}`}>{account.status}</td>
                        <td className={`py-4 text-right text-xs font-medium ${balance > .01 ? (light ? 'text-rose-700' : 'text-rose-300') : balance < -.01 ? (light ? 'text-emerald-700' : 'text-emerald-300') : 'text-slate-500'}`}>{classification}</td>
                        <td className={`py-4 text-right font-mono font-semibold tabular-nums ${light ? 'text-slate-900' : 'text-slate-200'}`}>{money(Math.abs(balance), account.currency || currency)}{balance > .01 ? ' DR' : balance < -.01 ? ' CR' : ''}</td>
                        <td className="py-4 text-right"><Link href={`${clBase}/${account.id}`} className={`text-xs font-medium ${light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200'}`}>View ledger <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link></td>
                      </tr>
                    );
                  }) : <tr><td colSpan={6} className="py-10 text-center text-slate-500">No city-ledger accounts configured.</td></tr>}
                </tbody>
              </table>
            </div>
            {unlinkedCorporateAccounts.length > 0 && (
              <div className={`mt-4 rounded-xl border p-3 text-xs leading-5 ${light ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-amber-400/20 bg-amber-400/[.06] text-amber-100'}`}>
                <AlertCircle className="mr-1 inline h-4 w-4" />{unlinkedCorporateAccounts.length} active corporate account{unlinkedCorporateAccounts.length === 1 ? '' : 's'} have no linked city-ledger account: {unlinkedCorporateAccounts.map(account => `${account.name} (${account.code})`).join(', ')}. Link them before direct-bill charges can appear here.
              </div>
            )}
          </Panel>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.2fr_.8fr]" id="invoices">
          <Panel light={light} title="Open invoice register" subtitle="Invoice-level ageing, due dates, and outstanding exposure" action={<Link href={reportsHref} className={mutedLinkCls}>Reports <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link>}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[730px] text-left text-sm">
                <thead className={thText}><tr><th className="pb-3 font-medium">Invoice</th><th className="pb-3 font-medium">Account</th><th className="pb-3 font-medium">Due</th><th className="pb-3 font-medium">Age</th><th className="pb-3 text-right font-medium">Outstanding</th></tr></thead>
                <tbody className={rowDivide}>
                  {openRows.slice(0, 8).map(row => (
                    <tr key={row.invoice.id} className={rowHover}>
                      <td className="py-4"><span className={`font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{row.invoice.invoiceNumber}</span><span className="mt-1 block text-xs text-slate-500">{row.invoice.description}</span></td>
                      <td className={`py-4 ${light ? 'text-slate-600' : 'text-slate-400'}`}>{row.invoice.account.name}</td>
                      <td className={`py-4 ${row.overdue ? (light ? 'font-medium text-rose-700' : 'text-rose-300') : (light ? 'text-slate-600' : 'text-slate-400')}`}>{date(row.invoice.dueDate)}</td>
                      <td className="py-4"><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${row.overdue ? (light ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-rose-400/20 bg-rose-400/10 text-rose-300') : (light ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300')}`}>{row.days}d</span></td>
                      <td className={`py-4 text-right font-mono font-semibold tabular-nums ${light ? 'text-slate-900' : 'text-slate-100'}`}>{money(Number(row.invoice.outstandingAmount), row.invoice.currency || currency)}</td>
                    </tr>
                  ))}
                  {!openRows.length && <tr><td colSpan={5} className="py-10 text-center text-slate-500">No open invoices.</td></tr>}
                </tbody>
              </table>
            </div>
            {openRows.length > 8 && <p className="mt-4 text-xs text-slate-500">Showing 8 of {openRows.length} open invoices. Use an account drill-down for the complete register.</p>}
          </Panel>
          <Panel light={light} title="Payment activity" subtitle="Latest city-ledger receipts and reconciliation state" id="payments">
            <div className="space-y-1">
              {payments.slice(0, 7).map(payment => (
                <div key={payment.id} className={`flex items-center justify-between gap-3 border-b py-3 last:border-0 ${light ? 'border-slate-100' : 'border-white/[.07]'}`}>
                  <div className="min-w-0">
                    <p className={`truncate text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{payment.reference || payment.id.slice(0, 8)}</p>
                    <p className="mt-1 text-xs text-slate-500">{payment.account.name} · {date(payment.createdAt)}</p>
                  </div>
                  <div className="text-right">
                    <p className={`font-mono font-semibold tabular-nums ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>{money(Number(payment.amount), payment.currency || currency)}</p>
                    <p className={`text-[10px] font-medium ${payment.status === 'SETTLED' ? (light ? 'text-emerald-700' : 'text-emerald-400') : (light ? 'text-amber-700' : 'text-amber-300')}`}>{payment.status === 'SETTLED' ? 'Applied' : 'Needs review'}</p>
                  </div>
                </div>
              ))}
              {!payments.length && <p className="py-8 text-sm text-slate-500">No payment activity recorded.</p>}
            </div>
          </Panel>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1fr_1fr]" id="credits">
          <Panel light={light} title="Credit control" subtitle="Balances owed to guests or available for future application">
            <div className={`mb-4 rounded-xl border p-3 text-xs leading-5 ${light ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-emerald-400/15 bg-emerald-400/[.05] text-emerald-100'}`}>
              <Wallet className="mr-1 inline h-4 w-4" />Negative balances are credits, not receivables. They should be refunded, applied to a future stay, or transferred through an approved credit workflow.
            </div>
            <div className="space-y-3">
              {cityLedgerCreditAccounts.map(account => (
                <Link href={`${clBase}/${account.id}`} key={account.id} className={`flex items-center justify-between rounded-xl border p-3 transition ${light ? 'border-slate-200 bg-slate-50/70 hover:bg-slate-100' : 'border-white/[.07] bg-slate-950/30 hover:bg-white/[.05]'}`}>
                  <span><span className={`block text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{account.name}</span><span className="mt-1 block text-xs text-slate-500">City-ledger account · {account.type}</span></span>
                  <span className={`font-mono font-semibold tabular-nums ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>{money(Math.abs(getTrueBalance(account)), account.currency || currency)} CR</span>
                </Link>
              ))}
              {!cityLedgerCreditAccounts.length && <p className="text-sm text-slate-500">No city-ledger credit balances.</p>}
            </div>
          </Panel>
          <Panel light={light} title="Guest folio credits" subtitle="Negative folio balances retained during checkout" action={<Link href={guestCreditsHref} className={linkCls}>Open guest credits <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link>}>
            <div className="space-y-3">
              {creditFolios.map(folio => (
                <div key={folio.id} className={`flex items-center justify-between rounded-xl border p-3 ${light ? 'border-slate-200 bg-slate-50/70' : 'border-white/[.07] bg-slate-950/30'}`}>
                  <div><p className={`text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{folio.guest ? `${folio.guest.firstName} ${folio.guest.lastName}`.trim() : 'Unassigned guest'}</p><p className="mt-1 text-xs text-slate-500">Folio {folio.folioNumber}</p></div>
                  <span className={`font-mono font-semibold tabular-nums ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>{money(Math.abs(Number(folio.balance)), folio.currency || currency)} CR</span>
                </div>
              ))}
              {!creditFolios.length && <p className="text-sm text-slate-500">No guest folio credits awaiting review.</p>}
            </div>
          </Panel>
        </section>
      </div>
    </main>
  );
}

function Metric({ light, title, value, caption, icon: Icon, tone, href }: { light: boolean; title: string; value: string; caption: string; icon: React.ElementType; tone: 'cyan' | 'rose' | 'emerald' | 'amber' | 'violet'; href: string }) {
  const darkTones = { cyan: 'text-cyan-300 border-cyan-300/15', rose: 'text-rose-300 border-rose-300/15', emerald: 'text-emerald-300 border-emerald-300/15', amber: 'text-amber-300 border-amber-300/15', violet: 'text-violet-300 border-violet-300/15' };
  const lightTones = { cyan: 'text-sky-700 border-slate-200 hover:border-sky-300', rose: 'text-rose-700 border-slate-200 hover:border-rose-300', emerald: 'text-emerald-700 border-slate-200 hover:border-emerald-300', amber: 'text-amber-700 border-slate-200 hover:border-amber-300', violet: 'text-violet-700 border-slate-200 hover:border-violet-300' };
  return (
    <Link href={href} className={`group rounded-2xl border p-5 transition hover:-translate-y-0.5 ${light ? `bg-white shadow-xs ${lightTones[tone]}` : `bg-white/[.035] hover:bg-white/[.06] ${darkTones[tone]}`}`}>
      <div className="flex items-start justify-between"><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p><Icon className="h-4 w-4 opacity-80" /></div>
      <p className={`mt-4 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{caption}<ArrowUpRight className="ml-1 inline h-3 w-3 opacity-0 transition group-hover:opacity-100" /></p>
    </Link>
  );
}

function Panel({ light, title, subtitle, action, children, id }: { light: boolean; title: string; subtitle: string; action?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className={`rounded-2xl border p-5 ${light ? 'border-slate-200 bg-white shadow-xs' : 'border-white/10 bg-white/[.035] shadow-[0_18px_50px_rgba(0,0,0,.12)]'}`}>
      <div className="mb-5 flex items-start justify-between gap-3">
        <div><h2 className={`font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h2><p className="mt-0.5 text-xs text-slate-500">{subtitle}</p></div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ControlRow({ light, label, value, status }: { light: boolean; label: string; value: string; status: 'OK' | 'REVIEW' }) {
  return (
    <div className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${light ? 'border-slate-200 bg-slate-50/70' : 'border-white/[.07] bg-slate-950/30'}`}>
      <div><p className="text-xs text-slate-500">{label}</p><p className={`mt-0.5 text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{value}</p></div>
      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${status === 'OK' ? (light ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-400/10 text-emerald-300') : (light ? 'bg-amber-100 text-amber-800' : 'bg-amber-400/10 text-amber-300')}`}>{status}</span>
    </div>
  );
}

function Action({ light, href, icon: Icon, title, detail }: { light: boolean; href: string; icon: React.ElementType; title: string; detail: string }) {
  return (
    <Link href={href} className={`group flex items-center gap-3 border-b py-3 last:border-0 ${light ? 'border-slate-100' : 'border-white/[.07]'}`}>
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${light ? 'bg-indigo-50 text-indigo-700' : 'bg-white/[.06] text-cyan-300'}`}><Icon className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1"><span className={`block text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{title}</span><span className="mt-0.5 block text-xs text-slate-500">{detail}</span></span>
      <ArrowRight className={`h-4 w-4 ${light ? 'text-slate-400 group-hover:text-indigo-700' : 'text-slate-600 group-hover:text-cyan-300'}`} />
    </Link>
  );
}

function WorkspaceLink({ light, href, icon: Icon, label, detail }: { light: boolean; href: string; icon: React.ElementType; label: string; detail: string }) {
  return (
    <Link href={href} className={`group flex items-center gap-3 rounded-xl border px-4 py-3 transition ${light ? 'border-slate-200 bg-white shadow-xs hover:border-indigo-300 hover:bg-indigo-50/40' : 'border-white/10 bg-white/[.035] hover:border-cyan-300/25 hover:bg-cyan-300/[.06]'}`}>
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${light ? 'bg-indigo-50 text-indigo-700' : 'bg-cyan-300/10 text-cyan-300'}`}><Icon className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1"><span className={`block text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{label}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{detail}</span></span>
      <ArrowRight className={`h-4 w-4 transition group-hover:translate-x-0.5 ${light ? 'text-slate-400 group-hover:text-indigo-700' : 'text-slate-600 group-hover:text-cyan-300'}`} />
    </Link>
  );
}

function EmptyState({ light, title, message }: { light: boolean; title: string; message: string }) {
  return (
    <div className={`flex min-h-screen items-center justify-center p-8 text-center ${light ? 'bg-[#f6f7f9] text-slate-600' : 'bg-[#07111f] text-slate-300'}`}>
      <div><FileText className="mx-auto mb-3 h-10 w-10 text-slate-400" /><h1 className={`text-xl font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h1><p className="mt-2 text-sm text-slate-500">{message}</p></div>
    </div>
  );
}

// Trigger vercel deployment
