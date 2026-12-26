import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Clock3, FileText, ShieldCheck, Wallet } from 'lucide-react';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@hotel-pms/db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const money = (amount: number, currency: string) => new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
const date = (value: Date) => new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(value);

async function loadGuestCreditsData(propertyId: string) {
  const [property, entries] = await Promise.all([
    prisma.property.findUnique({ where: { id: propertyId }, select: { name: true, baseCurrency: true } }),
    prisma.cityLedgerEntry.findMany({ where: { propertyId, type: 'REFUND_OWED', status: 'OPEN', account: { type: 'REFUND_PAYABLE', status: 'ACTIVE' } }, include: { guest: { select: { firstName: true, lastName: true, phone: true, email: true } }, account: { select: { name: true, type: true } }, allocations: { select: { amount: true } }, refundRequests: { where: { status: { in: ['PENDING_APPROVAL', 'APPROVED', 'PROCESSING'] } }, select: { status: true, requestedAmount: true } } }, orderBy: { createdAt: 'asc' } }),
  ]);
  const currency = property?.baseCurrency || entries[0]?.currency || 'NGN';
  const now = Date.now();
  const rows = entries.map(entry => { const allocated = entry.allocations.reduce((sum, allocation) => sum + Number(allocation.amount), 0); const pending = entry.refundRequests.reduce((sum, request) => sum + Number(request.requestedAmount), 0); return { entry, available: Math.max(0, Number(entry.amount) - allocated - pending), pending, age: Math.max(0, Math.floor((now - entry.createdAt.getTime()) / 86400000)) }; }).filter(row => row.available > 0.01 || row.pending > 0.01);
  return { property, currency, rows };
}

export default async function GuestCreditsPage({ allowNightAudit = false }: { allowNightAudit?: boolean } = {}) {
  const light = allowNightAudit;
  const session = await auth();
  if (!session?.user) redirect('/login?callbackUrl=%2Faccountant%2Fguest-credits');
  if (session.user.role === 'NIGHT_AUDITOR' && !allowNightAudit) redirect('/night-audit/guest-credits');
  const propertyId = session.user.propertyId;
  if (!propertyId) return <EmptyState light={light} title="No property assigned" />;
  const { property, currency, rows } = await loadGuestCreditsData(propertyId);
  const openRows = rows.filter(row => row.available > 0.01);
  const totalAvailable = openRows.reduce((sum, row) => sum + row.available, 0);
  const totalPending = rows.reduce((sum, row) => sum + row.pending, 0);
  const oldest = openRows.filter(row => row.age > 30).reduce((sum, row) => sum + row.available, 0);
  const buckets = [
    { label: '0–30 days', amount: openRows.filter(row => row.age <= 30).reduce((sum, row) => sum + row.available, 0), tone: 'bg-emerald-500' },
    { label: '31–60 days', amount: openRows.filter(row => row.age > 30 && row.age <= 60).reduce((sum, row) => sum + row.available, 0), tone: 'bg-amber-500' },
    { label: '61–90 days', amount: openRows.filter(row => row.age > 60 && row.age <= 90).reduce((sum, row) => sum + row.available, 0), tone: 'bg-orange-500' },
    { label: '90+ days', amount: openRows.filter(row => row.age > 90).reduce((sum, row) => sum + row.available, 0), tone: 'bg-rose-500' },
  ];
  const maxBucket = Math.max(...buckets.map(bucket => bucket.amount), 1);

  const clBase = allowNightAudit ? '/night-audit/city-ledger' : '/accountant/city-ledger';
  const refundCenterHref = allowNightAudit ? '/night-audit/ap-ledger' : '/accountant/refunds';
  const refundCenterLabel = allowNightAudit ? 'Open AP & refunds' : 'Open refund approvals';

  return (
    <main className={light ? 'min-h-screen bg-[#f6f7f9] p-5 text-slate-900 md:p-8' : 'min-h-screen bg-[#07111f] p-5 text-slate-100 md:p-8'}>
      <div className="mx-auto max-w-[1480px] space-y-6">
        <Link href={clBase} className={`inline-flex items-center gap-2 text-xs font-medium ${light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200'}`}>
          <ArrowLeft className="h-3.5 w-3.5" />Back to city ledger
        </Link>
        <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className={`mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] ${light ? 'text-emerald-700' : 'text-emerald-300'}`}><Wallet className="h-4 w-4" />Guest credit control</div>
            <h1 className={`text-2xl font-bold tracking-tight md:text-3xl ${light ? 'text-slate-900' : 'text-white md:text-4xl'}`}>Refund liabilities, under control.</h1>
            <p className={`mt-2 max-w-3xl text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}>A decision-grade view of guest credits transferred out of closed folios, approval exposure, ageing, and the controlled refund workflow for {property?.name || 'this property'}.</p>
          </div>
          <div className={`rounded-xl border px-4 py-2 text-xs ${light ? 'border-slate-200 bg-white text-slate-500 shadow-xs' : 'border-white/10 bg-white/[.04] text-slate-400'}`}>
            As at <span className={`ml-1 font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{date(new Date())}</span>
            <span className={`ml-2 font-semibold ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>Live</span>
          </div>
        </header>
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Metric light={light} title="Available guest credits" value={money(totalAvailable, currency)} detail={`${openRows.length} credits awaiting guest decision`} tone="emerald" />
          <Metric light={light} title="Pending approval" value={money(totalPending, currency)} detail={`${rows.filter(row => row.pending > 0).length} refund requests in flight`} tone="amber" />
          <Metric light={light} title="Ageing over 30 days" value={money(oldest, currency)} detail="Liability requiring follow-up" tone="rose" />
          <Metric light={light} title="Control state" value="Liability mapped" detail="2160 Guest Refunds Payable" tone="cyan" />
        </section>
        <section className="grid gap-6 xl:grid-cols-[1.2fr_.8fr]">
          <Panel light={light} title="Liability ageing" subtitle="Available credit by the date it became payable">
            <div className="space-y-4">
              {buckets.map(bucket => (
                <div key={bucket.label}>
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className={light ? 'text-slate-700' : 'text-slate-300'}>{bucket.label}</span>
                    <span className={`font-mono font-semibold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{money(bucket.amount, currency)}</span>
                  </div>
                  <div className={`h-2 overflow-hidden rounded-full ${light ? 'bg-slate-100' : 'bg-slate-800'}`}><div className={`h-full rounded-full ${bucket.tone}`} style={{ width: `${bucket.amount / maxBucket * 100}%` }} /></div>
                </div>
              ))}
            </div>
          </Panel>
          <Panel light={light} title="Refund control posture" subtitle="What needs an accountant’s attention">
            <Insight light={light} icon={ShieldCheck} title="Accounting treatment" text="On settlement, Dr 2160 Guest Refunds Payable and Cr the selected cash, bank, or original-payment clearing account." />
            <Insight light={light} icon={Clock3} title="Follow-up signal" text={oldest ? `${money(oldest, currency)} of open guest credit is older than 30 days.` : 'No guest credit is older than 30 days.'} />
            <Insight light={light} icon={FileText} title="Approval trail" text="Every request requires reason, method, approval, settlement evidence, and an immutable audit record." />
          </Panel>
        </section>
        <section className={`overflow-hidden rounded-2xl border ${light ? 'border-slate-200 bg-white shadow-xs' : 'border-white/10 bg-white/[.035]'}`}>
          <div className={`flex flex-col justify-between gap-3 border-b p-5 md:flex-row md:items-center ${light ? 'border-slate-200' : 'border-white/10'}`}>
            <div>
              <h2 className={`font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>Active guest credit register</h2>
              <p className="mt-1 text-xs text-slate-500">Front Desk submits refund requests. This register is read-only for Accountant review.</p>
            </div>
            <Link href={refundCenterHref} className={`text-xs font-medium ${light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200'}`}>{refundCenterLabel} <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className={`text-[10px] font-semibold uppercase tracking-wider text-slate-500 ${light ? 'border-b border-slate-200 bg-slate-50' : 'bg-slate-950/40'}`}>
                <tr><th className="px-5 py-3">Guest</th><th className="px-5 py-3">Credit entry</th><th className="px-5 py-3">Age</th><th className="px-5 py-3 text-right">Available</th><th className="px-5 py-3">Workflow</th></tr>
              </thead>
              <tbody className={light ? 'divide-y divide-slate-100' : 'divide-y divide-white/[.07]'}>
                {rows.map(row => {
                  const guestName = row.entry.guest ? `${row.entry.guest.firstName} ${row.entry.guest.lastName}`.trim() : 'Unknown guest';
                  const requestStatus = row.entry.refundRequests[0]?.status;
                  return (
                    <tr key={row.entry.id} className={light ? 'hover:bg-slate-50/70' : 'hover:bg-white/[.025]'}>
                      <td className="px-5 py-4"><div className={`font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{guestName}</div><div className="mt-1 text-xs text-slate-500">{row.entry.guest?.email || row.entry.guest?.phone || 'No contact recorded'}</div></td>
                      <td className="px-5 py-4"><Link href={`${clBase}/${row.entry.accountId}`} className={`font-mono text-xs font-medium ${light ? 'text-indigo-700 hover:text-indigo-900' : 'text-cyan-300 hover:text-cyan-200'}`}>{row.entry.id.slice(0, 8)}</Link><div className="mt-1 text-xs text-slate-500">{row.entry.reference || 'REFUND_OWED'} · {date(row.entry.createdAt)}</div></td>
                      <td className={`px-5 py-4 ${light ? 'text-slate-600' : 'text-slate-400'}`}>{row.age}d</td>
                      <td className={`px-5 py-4 text-right font-mono font-semibold tabular-nums ${light ? 'text-emerald-700' : 'text-emerald-300'}`}>{money(row.available, row.entry.currency || currency)}</td>
                      <td className="px-5 py-4">{requestStatus ? <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${light ? 'bg-amber-100 text-amber-800' : 'bg-amber-400/10 text-amber-300'}`}>{requestStatus.replaceAll('_', ' ')}</span> : <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${light ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-400/10 text-emerald-300'}`}>OPEN LIABILITY</span>}</td>
                    </tr>
                  );
                })}
                {!rows.length && <tr><td colSpan={5} className="p-14 text-center text-slate-500">No active guest credits.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

function Metric({ light, title, value, detail, tone }: { light: boolean; title: string; value: string; detail: string; tone: 'cyan' | 'emerald' | 'amber' | 'rose' }) {
  const colors = { cyan: 'border-cyan-300/15 text-cyan-300', emerald: 'border-emerald-300/15 text-emerald-300', amber: 'border-amber-300/15 text-amber-300', rose: 'border-rose-300/15 text-rose-300' };
  const lightBorder = { cyan: 'border-slate-200', emerald: 'border-slate-200', amber: 'border-slate-200', rose: 'border-slate-200' };
  return (
    <div className={`rounded-2xl border p-5 ${light ? `bg-white shadow-xs ${lightBorder[tone]}` : `bg-white/[.035] ${colors[tone]}`}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p>
      <p className={`mt-4 font-mono text-2xl font-bold tabular-nums ${light ? 'text-slate-900' : 'text-white'}`}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function Panel({ light, title, subtitle, children }: { light: boolean; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border p-5 ${light ? 'border-slate-200 bg-white shadow-xs' : 'border-white/10 bg-white/[.035] shadow-[0_18px_50px_rgba(0,0,0,.12)]'}`}>
      <h2 className={`font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h2>
      <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Insight({ light, icon: Icon, title, text }: { light: boolean; icon: React.ElementType; title: string; text: string }) {
  return (
    <div className={`flex gap-3 border-b py-3 last:border-0 ${light ? 'border-slate-100' : 'border-white/[.07]'}`}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${light ? 'text-indigo-700' : 'text-cyan-300'}`} />
      <div><p className={`text-sm font-medium ${light ? 'text-slate-900' : 'text-slate-200'}`}>{title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{text}</p></div>
    </div>
  );
}

function EmptyState({ light, title }: { light: boolean; title: string }) {
  return (
    <div className={`flex min-h-screen items-center justify-center ${light ? 'bg-[#f6f7f9] text-slate-600' : 'bg-[#07111f] text-slate-300'}`}>
      <div><Wallet className="mx-auto mb-3 h-10 w-10 text-slate-400" /><h1 className={`text-xl font-semibold ${light ? 'text-slate-900' : 'text-white'}`}>{title}</h1></div>
    </div>
  );
}
