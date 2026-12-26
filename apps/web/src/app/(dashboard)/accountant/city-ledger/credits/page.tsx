import React from 'react';
import NextLink from 'next/link';
import { ArrowLeft, ArrowRight, CreditCard, FileText, Wallet } from 'lucide-react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@hotel-pms/db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const money = (value: number, currency: string) => new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);

export default async function CityLedgerCreditsPage({
  allowNightAudit = false,
  basePath = allowNightAudit ? '/night-audit/city-ledger' : '/accountant/city-ledger',
}: { allowNightAudit?: boolean; basePath?: string } = {}) {
  const light = allowNightAudit || basePath.startsWith('/night-audit');
  const session = await auth();
  if (!session?.user) redirect('/login?callbackUrl=%2Faccountant%2Fcity-ledger%2Fcredits');
  const propertyId = session.user.propertyId;
  if (!propertyId) return <EmptyState light={light} title="No property assigned" />;
  const [property, accounts, folios, paymentEntries] = await Promise.all([
    prisma.property.findUnique({ where: { id: propertyId }, select: { name: true, baseCurrency: true } }),
    prisma.cityLedgerAccount.findMany({ where: { propertyId, status: 'ACTIVE', OR: [{ balance: { lt: 0 }, type: { not: 'REFUND_PAYABLE' } }, { type: 'REFUND_PAYABLE' }] }, orderBy: { balance: 'asc' } }),
    prisma.folio.findMany({ where: { propertyId, balance: { lt: 0 }, status: { not: 'VOID' }, type: { not: 'CITY_LEDGER' } }, select: { id: true, folioNumber: true, balance: true, currency: true, guest: { select: { firstName: true, lastName: true } } }, orderBy: { balance: 'asc' } }),
    prisma.cityLedgerEntry.findMany({ where: { propertyId, type: 'PAYMENT', status: { not: 'REVERSED' }, account: { type: 'CORPORATE' } }, include: { account: { select: { id: true, name: true, type: true, currency: true } }, allocations: { select: { amount: true } } }, orderBy: { createdAt: 'desc' } }),
  ]);
  const unappliedPayments = paymentEntries.map(payment => ({ payment, amount: Math.max(0, Number(payment.amount) - payment.allocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0)) })).filter(item => item.amount > 0.01);
  const currency = property?.baseCurrency || accounts[0]?.currency || folios[0]?.currency || 'NGN';
  const creditAccounts = accounts.filter(account => account.type !== 'REFUND_PAYABLE');
  const refundAccounts = accounts.filter(account => account.type === 'REFUND_PAYABLE');
  const accountTotal = creditAccounts.reduce((sum, account) => sum + Math.abs(Number(account.balance)), 0);
  const refundEntries = await prisma.cityLedgerEntry.findMany({ where: { propertyId, type: 'REFUND_OWED', status: 'OPEN' }, include: { allocations: { select: { amount: true } } } });
  const refundTotal = refundEntries.reduce((sum, entry) => sum + Math.max(0, Number(entry.amount) - entry.allocations.reduce((allocated, allocation) => allocated + Number(allocation.amount), 0)), 0);
  const folioTotal = folios.reduce((sum, folio) => sum + Math.abs(Number(folio.balance)), 0);
  const unappliedTotal = unappliedPayments.reduce((sum, item) => sum + item.amount, 0);
  const Link = ({ href, ...props }: React.ComponentProps<typeof NextLink>) => <NextLink {...props} href={typeof href === 'string' && href.startsWith('/accountant/city-ledger') ? `${basePath}${href.slice('/accountant/city-ledger'.length)}` : href} />;

  const rowCls = light ? 'border-b border-slate-100 py-4 last:border-0 hover:bg-slate-50/70' : 'border-b border-white/[.07] py-4 last:border-0 hover:bg-white/[.03]';
  const linkCls = light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200';

  return (
    <main className={light ? 'min-h-screen bg-[#f6f7f9] p-5 text-slate-900 md:p-8' : 'min-h-screen bg-[#07111f] p-5 text-slate-100 md:p-8'}>
      <div className="mx-auto max-w-[1200px] space-y-6">
        <Link href="/accountant/city-ledger" className={`inline-flex items-center gap-2 text-xs font-medium ${linkCls}`}>
          <ArrowLeft className="h-3.5 w-3.5" />Back to city ledger
        </Link>
        <div>
          <div className={`mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] ${light ? 'text-emerald-700' : 'text-emerald-300'}`}><CreditCard className="h-4 w-4" />Credit control</div>
          <h1 className={`text-2xl font-bold tracking-tight md:text-3xl ${light ? 'text-slate-900' : 'font-semibold text-white'}`}>Credits and advances</h1>
          <p className={`mt-2 text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}>Balances owed to city-ledger accounts, guests, and the hotel’s refund obligations, kept separate from debit receivables.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat light={light} title="City-ledger credits" value={money(accountTotal, currency)} detail={`${creditAccounts.length} AR credit accounts`} />
          <Stat light={light} title="Guest refund liability" value={money(refundTotal, currency)} detail={`${refundAccounts.length} payable account${refundAccounts.length === 1 ? '' : 's'}`} tone="amber" />
          <Stat light={light} title="Guest folio credits" value={money(folioTotal, currency)} detail={`${folios.length} folios with credit`} tone="emerald" />
          <Stat light={light} title="Unapplied corporate receipts" value={money(unappliedTotal, currency)} detail={`${unappliedPayments.length} receipts awaiting allocation`} tone="amber" />
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <Panel light={light} title="City-ledger credit balances" subtitle="Legacy credit balances on AR accounts">
            {creditAccounts.length ? creditAccounts.map(account => (
              <Link key={account.id} href={`/accountant/city-ledger/${account.id}`} className={`flex items-center justify-between ${rowCls}`}>
                <span><span className={`block text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{account.name}</span><span className="mt-1 block text-xs text-slate-500">{account.type}</span></span>
                <span className={`font-mono font-semibold tabular-nums ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>{money(Math.abs(Number(account.balance)), account.currency || currency)} CR <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></span>
              </Link>
            )) : <p className="py-8 text-sm text-slate-500">No city-ledger credit balances.</p>}
          </Panel>
          <Panel light={light} title="Guest refund liabilities" subtitle="Credits owed by the hotel, not debts due from guests">
            {refundAccounts.length ? refundAccounts.map(account => (
              <Link key={account.id} href={`/accountant/city-ledger/${account.id}`} className={`flex items-center justify-between ${rowCls}`}>
                <span><span className={`block text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{account.name}</span><span className="mt-1 block text-xs text-slate-500">{account.type} · hotel payable</span></span>
                <span className={`font-mono font-semibold tabular-nums ${light ? 'text-amber-700' : 'text-amber-300'}`}>{money(refundTotal, account.currency || currency)} CR <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></span>
              </Link>
            )) : <p className="py-8 text-sm text-slate-500">No pending guest refund liabilities.</p>}
          </Panel>
          <Panel light={light} title="Unapplied corporate advances" subtitle="Receipts posted to liability account 2300 until allocated">
            <div className={`mb-3 rounded-xl border p-3 text-xs leading-5 ${light ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-amber-400/15 bg-amber-400/[.05] text-amber-100'}`}>These receipts are not AR debit balances. Allocate them from the payment register when the customer invoice is identified.</div>
            {unappliedPayments.length ? unappliedPayments.map(({ payment, amount }) => (
              <div key={payment.id} className={`flex items-center justify-between border-b py-4 last:border-0 ${light ? 'border-slate-100' : 'border-white/[.07]'}`}>
                <span className="min-w-0">
                  <Link href={`/accountant/city-ledger/${payment.account.id}`} className={`block truncate text-sm font-medium ${linkCls}`}>{payment.account.name}</Link>
                  <span className="mt-1 block truncate text-xs text-slate-500">{payment.reference || payment.id.slice(0, 8)} · {payment.reason || 'Unapplied receipt'}</span>
                </span>
                <span className={`shrink-0 font-mono font-semibold tabular-nums ${light ? 'text-amber-700' : 'text-amber-300'}`}>{money(amount, payment.currency || currency)}<Link href="/accountant/city-ledger/payments" className={`ml-2 font-sans text-xs font-medium ${linkCls}`}>Review</Link></span>
              </div>
            )) : <p className="py-8 text-sm text-slate-500">No unapplied corporate advances.</p>}
          </Panel>
          <Panel light={light} title="Guest folio credits" subtitle="Negative folio balances retained during checkout">
            <div className={`mb-3 rounded-xl border p-3 text-xs leading-5 ${light ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-emerald-400/15 bg-emerald-400/[.05] text-emerald-100'}`}><Wallet className="mr-1 inline h-4 w-4" />Review, refund, or apply these credits according to the approved guest-credit workflow.</div>
            {folios.length ? folios.map(folio => (
              <div key={folio.id} className={`flex items-center justify-between ${rowCls}`}>
                <span><span className={`block text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{folio.guest ? `${folio.guest.firstName} ${folio.guest.lastName}`.trim() : 'Unassigned guest'}</span><span className="mt-1 block text-xs text-slate-500">Folio {folio.folioNumber}</span></span>
                <span className={`font-mono font-semibold tabular-nums ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>{money(Math.abs(Number(folio.balance)), folio.currency || currency)} CR</span>
              </div>
            )) : <p className="py-8 text-sm text-slate-500">No guest folio credits.</p>}
          </Panel>
        </div>
      </div>
    </main>
  );
}

function Panel({ light, title, subtitle, children }: { light: boolean; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border p-5 ${light ? 'border-slate-200 bg-white shadow-xs' : 'border-white/10 bg-white/[.035]'}`}>
      <h2 className={`font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h2>
      <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Stat({ light, title, value, detail, tone = 'cyan' }: { light: boolean; title: string; value: string; detail: string; tone?: 'cyan' | 'emerald' | 'amber' }) {
  const darkCls = tone === 'emerald' ? 'border-emerald-300/15 text-emerald-300' : tone === 'amber' ? 'border-amber-300/15 text-amber-300' : 'border-cyan-300/15 text-cyan-300';
  return (
    <div className={`rounded-2xl border p-5 ${light ? 'border-slate-200 bg-white shadow-xs' : `bg-white/[.035] ${darkCls}`}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p>
      <p className={`mt-4 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function EmptyState({ light, title }: { light: boolean; title: string }) {
  return (
    <div className={`flex min-h-screen items-center justify-center ${light ? 'bg-[#f6f7f9] text-slate-600' : 'bg-[#07111f] text-slate-300'}`}>
      <div><FileText className="mx-auto mb-3 h-10 w-10 text-slate-400" /><h1 className={`text-xl font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h1></div>
    </div>
  );
}
