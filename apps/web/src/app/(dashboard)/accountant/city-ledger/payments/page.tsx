import React from 'react';
import NextLink from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Link2, Receipt } from 'lucide-react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@hotel-pms/db';
import { CityLedgerPaymentActions } from '@/components/accountant/CityLedgerPaymentActions';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const money = (value: number, currency: string) => new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
const date = (value: Date) => new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(value);

export default async function CityLedgerPaymentsPage({
  basePath = '/accountant/city-ledger',
  allowNightAudit = false,
}: { basePath?: string; allowNightAudit?: boolean } = {}) {
  const light = allowNightAudit || basePath.startsWith('/night-audit');
  const session = await auth();
  if (!session?.user) redirect('/login?callbackUrl=%2Faccountant%2Fcity-ledger%2Fpayments');
  const propertyId = session.user.propertyId;
  if (!propertyId) return <EmptyState light={light} title="No property assigned" />;
  const canManagerCorrect = ['MANAGER', 'HOTEL_MANAGER', 'FINANCE_MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(String(session.user.role || '').toUpperCase());
  const [property, payments, accounts, invoices] = await Promise.all([
    prisma.property.findUnique({ where: { id: propertyId }, select: { name: true, baseCurrency: true } }),
    prisma.cityLedgerEntry.findMany({ where: { propertyId, type: 'PAYMENT', status: { not: 'REVERSED' } }, include: { account: { select: { id: true, name: true, type: true } }, allocations: { include: { invoice: { select: { invoiceNumber: true } } } } }, orderBy: { createdAt: 'desc' } }),
    prisma.cityLedgerAccount.findMany({ where: { propertyId, status: 'ACTIVE' }, select: { id: true, name: true, type: true }, orderBy: { name: 'asc' } }),
    prisma.cityLedgerInvoice.findMany({ where: { propertyId, issueDate: { lte: new Date() }, status: { in: ['OPEN', 'PARTIALLY_PAID'] }, outstandingAmount: { gt: 0 } }, select: { id: true, accountId: true, invoiceNumber: true, outstandingAmount: true, currency: true }, orderBy: [{ dueDate: 'asc' }, { issueDate: 'asc' }] }),
  ]);
  const currency = property?.baseCurrency || payments[0]?.currency || 'NGN';
  const unapplied = payments.map(payment => ({ payment, unappliedAmount: Math.max(0, Number(payment.amount) - payment.allocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0)) })).filter(item => item.unappliedAmount > 0.01);
  const total = payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
  const unappliedTotal = unapplied.reduce((sum, item) => sum + item.unappliedAmount, 0);
  const Link = ({ href, ...props }: React.ComponentProps<typeof NextLink>) => <NextLink {...props} href={typeof href === 'string' && href.startsWith('/accountant/city-ledger') ? `${basePath}${href.slice('/accountant/city-ledger'.length)}` : href} />;
  const linkCls = light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200';

  return (
    <main className={light ? 'min-h-screen bg-[#f6f7f9] p-5 text-slate-900 md:p-8' : 'min-h-screen bg-[#07111f] p-5 text-slate-100 md:p-8'}>
      <div className="mx-auto max-w-[1500px] space-y-6">
        <Link href="/accountant/city-ledger" className={`inline-flex items-center gap-2 text-xs font-medium ${linkCls}`}>
          <ArrowLeft className="h-3.5 w-3.5" />Back to city ledger
        </Link>
        <div>
          <div className={`mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] ${light ? 'text-indigo-700' : 'text-cyan-300'}`}><Link2 className="h-4 w-4" />Payment activity</div>
          <h1 className={`text-2xl font-bold tracking-tight md:text-3xl ${light ? 'text-slate-900' : 'font-semibold text-white'}`}>Cash application register</h1>
          <p className={`mt-2 text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}>Review corporate receipts that need allocation for {property?.name || 'this property'}.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat light={light} title="Payments received" value={money(total, currency)} detail={`${payments.length} receipts`} />
          <Stat light={light} title="Unapplied amount" value={money(unappliedTotal, currency)} detail={`${unapplied.length} needs review`} tone="amber" />
          <Stat light={light} title="Applied receipts" value={money(total - unappliedTotal, currency)} detail={`${payments.length - unapplied.length} fully applied`} tone="emerald" />
        </div>
        <section className={`overflow-hidden rounded-2xl border ${light ? 'border-slate-200 bg-white shadow-xs' : 'border-white/10 bg-white/[.035]'}`}>
          <div className={`border-b p-5 ${light ? 'border-slate-200' : 'border-white/10'}`}>
            <h2 className={`font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>Payment register</h2>
            <p className="mt-1 text-xs text-slate-500">Corporate allocation and correction controls are restricted by role; walkout receipts are audit-only here.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1150px] text-left text-sm">
              <thead className={`text-[10px] font-semibold uppercase tracking-wider text-slate-500 ${light ? 'border-b border-slate-200 bg-slate-50' : 'bg-slate-950/40'}`}>
                <tr><th className="px-5 py-3">Reference</th><th className="px-5 py-3">Account</th><th className="px-5 py-3">Received</th><th className="px-5 py-3 text-right">Amount</th><th className="px-5 py-3 text-right">State</th><th className="px-5 py-3 text-right">Controls</th></tr>
              </thead>
              <tbody className={light ? 'divide-y divide-slate-100' : 'divide-y divide-white/[.07]'}>
                {payments.map(payment => (
                  <tr key={payment.id} className={light ? 'hover:bg-slate-50/70' : 'hover:bg-white/[.025]'}>
                    <td className="px-5 py-4"><span className={`font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{payment.reference || payment.id.slice(0, 8)}</span><span className="mt-1 block text-xs text-slate-500">{payment.reason || 'City-ledger payment'}</span></td>
                    <td className="px-5 py-4"><Link href={`/accountant/city-ledger/${payment.account.id}`} className={`font-medium ${linkCls}`}>{payment.account.name}</Link><span className="mt-1 block text-xs text-slate-500">{payment.account.type}</span></td>
                    <td className={`px-5 py-4 ${light ? 'text-slate-600' : 'text-slate-400'}`}>{date(payment.createdAt)}</td>
                    <td className={`px-5 py-4 text-right font-mono font-semibold tabular-nums ${light ? 'text-slate-900' : 'text-slate-100'}`}>{money(Number(payment.amount), payment.currency || currency)}</td>
                    <td className="px-5 py-4 text-right"><span className={`inline-flex items-center gap-1 text-xs font-medium ${payment.status === 'SETTLED' ? (light ? 'text-emerald-700' : 'text-emerald-300') : payment.status === 'REVERSED' ? (light ? 'text-rose-700' : 'text-rose-300') : (light ? 'text-amber-700' : 'text-amber-300')}`}>{payment.status === 'SETTLED' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}{payment.status === 'SETTLED' ? 'Applied' : payment.status === 'REVERSED' ? 'Reversed' : 'Needs review'}</span></td>
                    <td className="px-5 py-4 text-right">{payment.account.type === 'CORPORATE' ? <CityLedgerPaymentActions light={light} accountId={payment.account.id} paymentId={payment.id} amount={Number(payment.amount)} currency={payment.currency || currency} status={payment.status} accountType={payment.account.type} canManagerCorrect={canManagerCorrect} allocations={payment.allocations.map(allocation => ({ id: allocation.id, amount: Number(allocation.amount), invoice: allocation.invoice }))} invoices={invoices.filter(invoice => invoice.accountId === payment.account.id).map(invoice => ({ ...invoice, outstandingAmount: Number(invoice.outstandingAmount) }))} accounts={accounts} /> : <span className="text-xs text-slate-500">Audit only</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!payments.length && <p className="p-12 text-center text-sm text-slate-500">No city-ledger payments recorded.</p>}
          </div>
        </section>
      </div>
    </main>
  );
}

function Stat({ light, title, value, detail, tone = 'cyan' }: { light: boolean; title: string; value: string; detail: string; tone?: 'cyan' | 'amber' | 'emerald' }) {
  const color = tone === 'amber' ? 'border-amber-300/15 text-amber-300' : tone === 'emerald' ? 'border-emerald-300/15 text-emerald-300' : 'border-cyan-300/15 text-cyan-300';
  return (
    <div className={`rounded-2xl border p-5 ${light ? 'border-slate-200 bg-white shadow-xs' : `bg-white/[.035] ${color}`}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p>
      <p className={`mt-4 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function EmptyState({ light, title }: { light: boolean; title: string }) {
  return (
    <div className={`flex min-h-screen items-center justify-center ${light ? 'bg-[#f6f7f9] text-slate-600' : 'bg-[#07111f] text-slate-300'}`}>
      <div><Receipt className="mx-auto mb-3 h-10 w-10 text-slate-400" /><h1 className={`text-xl font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h1></div>
    </div>
  );
}
