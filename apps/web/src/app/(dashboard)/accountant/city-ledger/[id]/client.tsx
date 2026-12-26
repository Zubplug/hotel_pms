'use client';

import { useMemo } from 'react';
import { format } from 'date-fns';
import NextLink from 'next/link';
import { AlertCircle, ArrowLeft, Building2, CheckCircle2, CreditCard, FileText, ShieldCheck, Wallet } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

type Account = { id: string; name: string; type: string; status: string; currency: string; balance: number | string; CorporateAccount?: Array<{ name: string }> };
type Invoice = { id: string; invoiceNumber: string; description: string; issueDate: string | Date; dueDate: string | Date; outstandingAmount: number | string; status: string };
type Entry = { id: string; type: string; status?: string; reference?: string | null; reason?: string | null; createdAt: string | Date; amount: number | string; allocations?: Array<{ amount: number | string }>; audit?: { settledBy: string; shiftReference: string | null; settledAt: string | Date } | null };

export function CityLedgerDetailClient({
  account,
  openInvoices,
  recentEntries,
  totalOutstanding,
  asAt,
  workspaceBasePath = '/accountant/city-ledger',
  light = false,
}: {
  account: Account;
  openInvoices: Invoice[];
  recentEntries: Entry[];
  totalOutstanding: number;
  asAt: number;
  workspaceBasePath?: string;
  light?: boolean;
}) {
  const isSkipper = account.type === 'SKIPPER';
  const isRefundPayable = account.type === 'REFUND_PAYABLE';
  const currency = account.currency || 'NGN';
  const balance = Number(account.balance);

  const formatCurrency = (amount: number | string) => new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(amount));
  const formatBalance = (amount: number) => amount > .01 ? `${formatCurrency(amount)} DR` : amount < -.01 ? `${formatCurrency(Math.abs(amount))} CR` : formatCurrency(0);
  const overdueInvoices = useMemo(() => openInvoices.filter(invoice => new Date(invoice.dueDate).getTime() < asAt), [openInvoices, asAt]);
  const overdueAmount = overdueInvoices.reduce((sum, invoice) => sum + Number(invoice.outstandingAmount), 0);
  const currentAmount = Math.max(0, totalOutstanding - overdueAmount);

  const debitExposure = Math.max(balance, 0);
  const creditExposure = Math.max(-balance, 0);
  const Link = ({ href, ...props }: React.ComponentProps<typeof NextLink>) => <NextLink {...props} href={typeof href === 'string' && href.startsWith('/accountant/city-ledger') ? `${workspaceBasePath}${href.slice('/accountant/city-ledger'.length)}` : href} />;
  const linkCls = light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200';

  return (
    <main className="space-y-6 pb-10">
      <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div>
          <Link href="/accountant/city-ledger" className={`mb-4 inline-flex items-center gap-2 text-xs font-medium ${linkCls}`}>
            <ArrowLeft className="h-3.5 w-3.5" />Back to city ledger
          </Link>
          <div className={`mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] ${light ? 'text-indigo-700' : 'text-cyan-300'}`}><Building2 className="h-4 w-4" />Account detail</div>
          <h1 className={`text-2xl font-bold tracking-tight md:text-3xl ${light ? 'text-slate-900' : 'font-semibold text-white md:text-4xl'}`}>{isSkipper ? 'Skippers & Walk-Outs' : (account.CorporateAccount?.[0]?.name || account.name || 'Corporate account')}</h1>
          <p className={`mt-2 text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}>{isSkipper ? 'Individual invoice settlement for walk-out and skipper exposure.' : 'Corporate city-ledger account with controlled invoice allocation and payment history.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/accountant/billing/statements/${account.id}`} className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${light ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100' : 'border-cyan-300/20 bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/15'}`}>Consolidated statement</Link>
          <Badge className={light ? 'border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-700' : 'border border-emerald-300/20 bg-emerald-300/10 px-3 py-1.5 text-emerald-300'}>{account.status}</Badge>
          <span className={`rounded-lg border px-3 py-2 text-xs font-medium ${light ? 'border-slate-200 bg-white text-slate-600' : 'border-white/10 bg-white/[.04] text-slate-400'}`}>{account.type}</span>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric light={light} title="Ledger posture" value={formatBalance(balance)} detail={isRefundPayable ? 'Refund liability owed by hotel' : creditExposure > 0 ? 'Credit available to account' : balance > 0 ? 'Debit owed to property' : 'Account is settled'} icon={creditExposure > 0 ? Wallet : CreditCard} tone={creditExposure > 0 ? 'emerald' : debitExposure > 0 ? 'rose' : 'cyan'} />
        <Metric light={light} title="Available advance" value={formatCurrency(creditExposure)} detail={'Credit balance on ledger account'} icon={Wallet} tone="emerald" />
        <Metric light={light} title="Open invoice exposure" value={formatCurrency(totalOutstanding)} detail={`${openInvoices.length} active invoice${openInvoices.length === 1 ? '' : 's'}`} icon={FileText} tone="cyan" />
        <Metric light={light} title="Past due" value={formatCurrency(overdueAmount)} detail={`${overdueInvoices.length} invoice${overdueInvoices.length === 1 ? '' : 's'} overdue`} icon={AlertCircle} tone="amber" />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.25fr_.75fr]">
        <Panel light={light} title="Exposure profile" subtitle="Debit and credit are intentionally shown as separate accounting positions">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className={`rounded-2xl border p-4 ${light ? 'border-rose-200 bg-rose-50/70' : 'border-rose-300/15 bg-rose-300/[.05]'}`}>
              <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${light ? 'text-rose-700' : 'text-rose-300'}`}><CreditCard className="h-4 w-4" />Debit exposure</div>
              <p className={`mt-3 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{formatCurrency(debitExposure)}</p>
              <p className="mt-1 text-xs text-slate-500">{isRefundPayable ? 'Unexpected debit against hotel refund liability' : 'Amount owed to the property'}</p>
            </div>
            <div className={`rounded-2xl border p-4 ${light ? 'border-emerald-200 bg-emerald-50/70' : 'border-emerald-300/15 bg-emerald-300/[.05]'}`}>
              <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${light ? 'text-emerald-700' : 'text-emerald-300'}`}><Wallet className="h-4 w-4" />{isRefundPayable ? 'Refund liability' : 'Credit position'}</div>
              <p className={`mt-3 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{formatCurrency(creditExposure)}</p>
              <p className="mt-1 text-xs text-slate-500">{isRefundPayable ? 'Credit owed by the hotel to the guest' : 'Credit owed to or available for the account'}</p>
            </div>
          </div>
          <div className="mt-5">
            <div className="mb-2 flex justify-between text-xs"><span className="text-slate-500">Current invoice exposure</span><span className={`font-mono font-medium tabular-nums ${light ? 'text-slate-900' : 'text-slate-300'}`}>{formatCurrency(currentAmount)}</span></div>
            <div className={`h-2 overflow-hidden rounded-full ${light ? 'bg-slate-100' : 'bg-slate-800'}`}><div className={`h-full ${light ? 'bg-indigo-600' : 'bg-cyan-400'}`} style={{ width: `${totalOutstanding ? currentAmount / totalOutstanding * 100 : 0}%` }} /></div>
            <div className="mt-2 flex justify-between text-xs"><span className={light ? 'font-medium text-amber-700' : 'text-amber-300'}>Past due {formatCurrency(overdueAmount)}</span><span className="text-slate-500">{totalOutstanding ? Math.round(overdueAmount / totalOutstanding * 100) : 0}% aged</span></div>
          </div>
        </Panel>
        <Panel light={light} title="Settlement workflow" subtitle="Read-only Accountant view">
          {isRefundPayable ? (
            <div className={`rounded-xl border p-4 text-sm leading-6 ${light ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-amber-300/15 bg-amber-300/[.05] text-amber-100'}`}><Wallet className={`mr-2 inline h-5 w-5 ${light ? 'text-amber-700' : 'text-amber-300'}`} />This is a hotel liability. Refund or apply the guest credit through the approved guest-credit workflow; it is not a collection account.</div>
          ) : (
            <div className={`rounded-xl border p-4 text-sm leading-6 ${light ? 'border-indigo-200 bg-indigo-50 text-indigo-900' : 'border-cyan-300/15 bg-cyan-300/[.05] text-cyan-100'}`}><ShieldCheck className={`mr-2 inline h-5 w-5 ${light ? 'text-indigo-700' : 'text-cyan-300'}`} />Invoice settlement is performed by Front Desk. This page is for exposure review and payment audit only.</div>
          )}
          <div className={`mt-4 rounded-xl border p-4 text-xs leading-5 ${light ? 'border-slate-200 bg-slate-50/70 text-slate-600' : 'border-white/[.07] bg-slate-950/30 text-slate-400'}`}><ShieldCheck className={`mr-1 inline h-4 w-4 ${light ? 'text-emerald-600' : 'text-emerald-300'}`} />Payments require a reference and remain visible here with the operator and Front Desk shift that posted them.</div>
        </Panel>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.15fr_.85fr]">
        <Panel light={light} title="Open invoice register" subtitle="Read-only invoice balances; settlement is performed by Front Desk">
          <div className="space-y-3">
            {openInvoices.length ? openInvoices.map(invoice => {
              const overdue = new Date(invoice.dueDate).getTime() < asAt;
              return (
                <div key={invoice.id} className={`rounded-xl border p-4 ${light ? 'border-slate-200 bg-slate-50/60' : 'border-white/[.08] bg-white/[.025]'}`}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`font-semibold ${light ? 'text-slate-900' : 'text-slate-100'}`}>{invoice.invoiceNumber}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${overdue ? (light ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-rose-300/20 bg-rose-300/10 text-rose-300') : (light ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-emerald-300/20 bg-emerald-300/10 text-emerald-300')}`}>{overdue ? 'OVERDUE' : invoice.status}</span>
                      </div>
                      <p className={`mt-2 text-sm ${light ? 'text-slate-600' : 'text-slate-400'}`}>{invoice.description}</p>
                      <p className="mt-2 text-xs text-slate-500">Issued {format(new Date(invoice.issueDate), 'dd MMM yyyy')} · Due {format(new Date(invoice.dueDate), 'dd MMM yyyy')}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Outstanding</p>
                      <p className={`mt-1 font-mono text-lg font-bold tabular-nums ${light ? 'text-rose-700' : 'text-rose-300'}`}>{formatCurrency(invoice.outstandingAmount)}</p>
                    </div>
                  </div>
                </div>
              );
            }) : (
              <div className={`rounded-xl border border-dashed p-12 text-center ${light ? 'border-slate-200 bg-slate-50/50' : 'border-white/10 bg-white/[.025]'}`}>
                <CheckCircle2 className={`mx-auto mb-3 h-9 w-9 ${light ? 'text-emerald-600' : 'text-emerald-300'}`} />
                <p className={`font-medium ${light ? 'text-slate-700' : 'text-slate-300'}`}>All invoices are settled</p>
              </div>
            )}
          </div>
        </Panel>
        <Panel light={light} title="Settlement audit" subtitle="Who posted each payment and under which Front Desk shift">
          <div className="space-y-1">
            {recentEntries.length ? recentEntries.map(entry => (
              <div key={entry.id} className={`border-b py-3 last:border-0 ${light ? 'border-slate-100' : 'border-white/[.07]'}`}>
                <div className="flex items-center justify-between gap-3">
                  <p className={`truncate text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{entry.type === 'TRANSFER_IN' ? 'Invoice transfer' : entry.type === 'PAYMENT' ? 'AR payment' : entry.type}</p>
                  <span className={`shrink-0 font-mono font-semibold tabular-nums ${entry.type === 'TRANSFER_IN' ? (light ? 'text-rose-700' : 'text-rose-300') : (light ? 'text-emerald-700' : 'text-emerald-300')}`}>{entry.type === 'TRANSFER_IN' ? '+' : '-'}{formatCurrency(entry.amount)}</span>
                </div>
                <p className="mt-1 truncate text-xs text-slate-500">{entry.reference || entry.reason || 'Ledger entry'} · {format(new Date(entry.createdAt), 'dd MMM, HH:mm')}</p>
                {entry.type === 'PAYMENT' && <p className={`mt-1 text-xs font-medium ${light ? 'text-indigo-700' : 'text-cyan-300'}`}>Settled by {entry.audit?.settledBy || 'Recorded operator'}{entry.audit?.shiftReference ? ` · Shift ${entry.audit.shiftReference}` : ''}</p>}
              </div>
            )) : <p className="py-8 text-sm text-slate-500">No recent activity.</p>}
          </div>
        </Panel>
      </section>
    </main>
  );
}

function Metric({ light, title, value, detail, icon: Icon, tone }: { light: boolean; title: string; value: string; detail: string; icon: React.ElementType; tone: 'cyan' | 'rose' | 'amber' | 'emerald' }) {
  const darkColors = { cyan: 'border-cyan-300/15 text-cyan-300', rose: 'border-rose-300/15 text-rose-300', amber: 'border-amber-300/15 text-amber-300', emerald: 'border-emerald-300/15 text-emerald-300' };
  const lightIcons = { cyan: 'text-indigo-600', rose: 'text-rose-600', amber: 'text-amber-600', emerald: 'text-emerald-600' };
  return (
    <div className={`rounded-2xl border p-5 ${light ? 'border-slate-200 bg-white shadow-xs' : `bg-white/[.035] ${darkColors[tone]}`}`}>
      <div className="flex items-start justify-between"><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p><Icon className={`h-5 w-5 ${light ? lightIcons[tone] : ''}`} /></div>
      <p className={`mt-4 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function Panel({ light, title, subtitle, children }: { light: boolean; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border p-5 ${light ? 'border-slate-200 bg-white shadow-xs' : 'border-white/10 bg-white/[.035] shadow-[0_18px_50px_rgba(0,0,0,.12)]'}`}>
      <div className="mb-5"><h2 className={`font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p></div>
      {children}
    </section>
  );
}
