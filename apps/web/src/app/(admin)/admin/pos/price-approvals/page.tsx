'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertCircle, ArrowUpRight, CheckCircle2, DollarSign, FileCheck2, Loader2, PackageSearch, RefreshCw, ShieldCheck, Utensils } from 'lucide-react';

const stages: Record<string, string> = { GENERAL_CASHIER_REVIEW: 'General Cashier', ACCOUNTANT_REVIEW: 'Finance review', MANAGER_REVIEW: 'Final approval' };
const types: Record<string, string> = { POS_PRICE_CHANGE: 'Selling price change', POS_MENU_CREATE: 'New menu item', POS_MODIFIER_CREATE: 'New modifier', POS_MODIFIER_UPDATE: 'Modifier update' };

export default function PriceApprovalsPage() {
  const { data: session } = useSession();
  const role = String((session?.user as any)?.role || '').toUpperCase();
  const [requests, setRequests] = useState<any[]>([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | 'ACTION' | 'WORKFLOW' | 'COMPLETE'>('ALL');
  const [selected, setSelected] = useState<any>(null);
  const [acting, setActing] = useState(false);
  const generalCashier = role === 'GENERAL_CASHIER';
  const accountant = ['ACCOUNTANT', 'FINANCE_MANAGER'].includes(role);
  const manager = ['GENERAL_MANAGER', 'HOTEL_MANAGER', 'ADMIN', 'CEO', 'SUPER_ADMIN'].includes(role);
  const canApprove = (request: any) => (request.details?.stage === 'GENERAL_CASHIER_REVIEW' && generalCashier) || (request.details?.stage === 'ACCOUNTANT_REVIEW' && accountant) || (request.details?.stage === 'MANAGER_REVIEW' && manager);
  const actionName = (request: any) => request.details?.stage === 'GENERAL_CASHIER_REVIEW' ? 'Approve as General Cashier' : request.details?.stage === 'ACCOUNTANT_REVIEW' ? 'Approve as Finance' : 'Approve & publish';
  const money = (value: number) => `₦${Number(value || 0).toLocaleString()}`;

  const load = async () => { setLoading(true); setMessage(''); try { const response = await fetch('/api/v1/pos/price-approvals'); const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Unable to load requests'); setRequests(body.data || []); } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to load requests'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, []);

  const actionable = requests.filter(canApprove);
  const pending = requests.filter((request) => request.status === 'PENDING');
  const complete = requests.filter((request) => request.status !== 'PENDING');
  const visible = useMemo(() => requests.filter((request) => filter === 'ALL' || (filter === 'ACTION' && canApprove(request)) || (filter === 'WORKFLOW' && !canApprove(request) && request.status === 'PENDING') || (filter === 'COMPLETE' && request.status !== 'PENDING')), [requests, filter, role]);
  const netMovement = requests.reduce((total, request) => total + Number(request.details?.newPrice ?? request.details?.price ?? 0) - Number(request.details?.oldPrice ?? 0), 0);

  const approve = async (request: any) => {
    const stage = request.details?.stage;
    const action = stage === 'GENERAL_CASHIER_REVIEW' ? 'cashier' : stage === 'ACCOUNTANT_REVIEW' ? 'accountant' : 'manager';
    const url = action === 'cashier' ? `/api/v1/pos/price-approvals/${request.id}/cashier` : action === 'accountant' ? `/api/v1/pos/price-approvals/${request.id}/accountant` : `/api/manager/approvals/${request.id}/approve`;
    setActing(true);
    try { const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Approval failed'); setSelected(null); setMessage('Approval recorded successfully.'); await load(); } catch (error) { setMessage(error instanceof Error ? error.message : 'Approval failed'); } finally { setActing(false); }
  };

  return (
    <main className="min-h-full bg-[#f6f7f9] text-slate-900">
      <header className="border-b border-slate-200/80 bg-white px-6 py-6 sm:px-8">
        <div className="mx-auto max-w-[1440px]">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                F&amp;B control workflow
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Price approvals</h1>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Review menu, modifier, and selling-price requests submitted by F&amp;B through controlled cashier, finance, and management review.</p>
            </div>
            <Button variant="outline" onClick={() => void load()} className="w-fit gap-2 border-slate-200 bg-white text-slate-700 hover:bg-slate-50"><RefreshCw className="h-4 w-4" />Refresh queue</Button>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[['Needs my action', actionable.length, 'Priority approval queue'], ['In workflow', pending.length, 'Awaiting next control stage'], ['Completed', complete.length, 'Approved or closed requests'], ['Net price movement', `${netMovement >= 0 ? '+' : ''}${money(netMovement)}`, 'Across loaded requests']].map(([label, value, detail]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"><p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{label}</p><p className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">{value}</p><p className="mt-0.5 text-xs text-slate-500">{detail}</p></div>)}</div>
        </div>
      </header>
      <div className="mx-auto max-w-[1440px] space-y-6 px-5 py-6 sm:px-8">
        {message && <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800"><AlertCircle className="h-4 w-4" />{message}</div>}
        <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-start justify-between"><div><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-orange-700"><ShieldCheck className="h-4 w-4" />Approval funnel</div><h2 className="mt-1 text-lg font-semibold text-slate-900">Control stages</h2><p className="mt-1 text-sm text-slate-500">Each request moves through the stage assigned to the current reviewer.</p></div><FileCheck2 className="h-5 w-5 text-orange-500" /></div><div className="mt-6 grid gap-3 sm:grid-cols-3">{Object.entries(stages).map(([stage, label], index) => { const count = pending.filter((request) => request.details?.stage === stage).length; return <div key={stage} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-center justify-between"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">{index + 1}</span><span className="text-xl font-semibold text-slate-900 tabular-nums">{count}</span></div><p className="mt-3 text-xs font-semibold text-slate-700">{label}</p><p className="mt-1 text-xs text-slate-500">{count ? 'Requests waiting' : 'Queue clear'}</p></div>; })}</div></section>
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-slate-500"><PackageSearch className="h-4 w-4 text-orange-600" />Reviewer guidance</div><h2 className="mt-1 text-lg font-semibold text-slate-900">What to verify</h2><div className="mt-5 space-y-3 text-sm text-slate-600"><div className="flex gap-3"><DollarSign className="mt-0.5 h-4 w-4 text-emerald-600" /><span>Confirm the requested price is commercially justified.</span></div><div className="flex gap-3"><Utensils className="mt-0.5 h-4 w-4 text-orange-600" /><span>Confirm the F&amp;B item and change type are correct.</span></div><div className="flex gap-3"><ShieldCheck className="mt-0.5 h-4 w-4 text-indigo-600" /><span>Approve only the stage assigned to your role.</span></div></div></section>
        </div>
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold text-slate-900">Approval queue</h2><p className="mt-1 text-xs text-slate-500">{visible.length} request{visible.length === 1 ? '' : 's'} in this view</p></div><div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">{([['ALL', 'All'], ['ACTION', 'My action'], ['WORKFLOW', 'In workflow'], ['COMPLETE', 'Completed']] as const).map(([value, label]) => <button key={value} onClick={() => setFilter(value)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${filter === value ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>{label}</button>)}</div></div>{loading ? <div className="flex justify-center py-20"><Loader2 className="h-7 w-7 animate-spin text-orange-500" /></div> : visible.length === 0 ? <div className="flex flex-col items-center gap-2 py-20 text-center"><CheckCircle2 className="h-10 w-10 text-emerald-500" /><p className="font-semibold text-slate-800">No approval requests here</p><p className="text-sm text-slate-500">The F&amp;B team has no requests matching this workflow view.</p></div> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="border-b border-slate-100 bg-slate-50/80"><tr>{['F&B request', 'Current price', 'Requested price', 'Control stage', ''].map((heading) => <th key={heading} className="whitespace-nowrap px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{visible.map((request) => { const details = request.details || {}; const current = details.oldPrice ?? null; const requested = details.newPrice ?? details.price ?? 0; const stage = details.stage || 'ACCOUNTANT_REVIEW'; return <tr key={request.id} className="transition-colors hover:bg-slate-50/70"><td className="px-5 py-4"><div className="flex items-start gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-orange-600"><Utensils className="h-4 w-4" /></div><div><p className="font-semibold text-slate-900">{details.productName || details.name || 'Unnamed item'}</p><p className="mt-1 text-xs text-slate-500">{types[request.type] || request.type}</p></div></div></td><td className="px-5 py-4 text-slate-500">{current == null ? '—' : money(current)}</td><td className="px-5 py-4 font-bold text-slate-900">{money(requested)}</td><td className="px-5 py-4"><Badge variant="outline" className={stage === 'GENERAL_CASHIER_REVIEW' ? 'border-amber-200 bg-amber-50 text-amber-700' : stage === 'ACCOUNTANT_REVIEW' ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-violet-200 bg-violet-50 text-violet-700'}>{stages[stage] || stage.replace(/_/g, ' ')}</Badge><p className="mt-1 text-xs text-slate-400">{request.status === 'PENDING' ? 'Pending decision' : request.status}</p></td><td className="px-5 py-4 text-right"><Button size="sm" variant="outline" onClick={() => setSelected(request)} className="gap-1.5">Review <ArrowUpRight className="h-3.5 w-3.5" /></Button></td></tr>; })}</tbody></table></div>}</section>
      </div>
      {selected && <Dialog open onOpenChange={(open) => !open && setSelected(null)}><DialogContent className="rounded-2xl border-slate-200 sm:max-w-lg"><DialogHeader><DialogTitle className="flex items-center gap-2 text-lg"><FileCheck2 className="h-5 w-5 text-orange-600" />Review F&amp;B price request</DialogTitle><DialogDescription>Validate the requested change before recording your approval at the current control stage.</DialogDescription></DialogHeader><div className="space-y-4 py-2"><div className="rounded-xl border border-orange-100 bg-orange-50 p-4"><p className="text-xs font-semibold uppercase tracking-wider text-orange-700">{types[selected.type] || selected.type}</p><p className="mt-1 text-xl font-bold text-slate-950">{selected.details?.productName || selected.details?.name || 'Unnamed item'}</p><p className="mt-1 text-sm text-orange-900">Submitted by F&amp;B for controlled review.</p></div><div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Current price</p><p className="mt-1 font-bold text-slate-900">{selected.details?.oldPrice == null ? 'New item' : money(selected.details.oldPrice)}</p></div><div><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Requested price</p><p className="mt-1 font-bold text-slate-900">{money(selected.details?.newPrice ?? selected.details?.price)}</p></div></div><div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-sm"><span className="text-slate-500">Approval stage</span><Badge variant="outline">{stages[selected.details?.stage] || selected.details?.stage?.replace(/_/g, ' ')}</Badge></div></div><DialogFooter><Button variant="outline" onClick={() => setSelected(null)} disabled={acting}>Close</Button>{canApprove(selected) && <Button onClick={() => void approve(selected)} disabled={acting} className="gap-2 bg-emerald-600 hover:bg-emerald-700">{acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{acting ? 'Recording…' : actionName(selected)}</Button>}</DialogFooter></DialogContent></Dialog>}
    </main>
  );
}
