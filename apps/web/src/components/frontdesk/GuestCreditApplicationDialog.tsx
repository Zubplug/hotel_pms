'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Search, ShieldCheck, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { Label } from '@/components/ui/label';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

export function GuestCreditApplicationDialog({ open, onOpenChange, entry, isOnline }: { open: boolean; onOpenChange: (open: boolean) => void; entry: any; isOnline: boolean }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [target, setTarget] = useState<any>(null);
  const [amount, setAmount] = useState(String(Number(entry?.availableAmount || 0)));
  const [reason, setReason] = useState('Apply available guest credit to the selected guest folio');
  const [busy, setBusy] = useState(false);
  const { provider } = useLodgeCoreProvider();
  useEffect(() => { if (open) { setQuery(''); setResults([]); setTarget(null); setAmount(String(Number(entry?.availableAmount || 0))); } }, [open, entry]);
  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return; }
    const timer = window.setTimeout(async () => {
      if (!isOnline) {
        const local = await provider.reservations.list('', {});
        const rows = Array.isArray(local) ? local : (local?.data || []);
        const needle = query.trim().toLowerCase();
        setResults(rows.filter((row: any) => JSON.stringify(row).toLowerCase().includes(needle)).slice(0, 20).flatMap((row: any) => (row.folios || row.Folios || []).filter((folio: any) => folio.status === 'OPEN').map((folio: any) => ({ folioId: folio.id || folio.folioId, reservationId: row.id, guest: row.guest || row.primaryGuest, confirmationNumber: row.confirmationNumber, roomNumbers: row.roomNumbers || [], balance: Number(folio.balance || 0), currency: folio.currency || 'NGN' }))));
        return;
      }
      const response = await fetch(`/api/v1/frontdesk/folios/search?q=${encodeURIComponent(query.trim())}`);
      const body = await response.json().catch(() => ({}));
      setResults(Array.isArray(body?.data) ? body.data : []);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, isOnline, provider]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!target) return toast.error('Select the receiving guest folio.');
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > Number(entry.availableAmount) + 0.01) return toast.error('Enter a valid amount within the available credit.');
    setBusy(true);
    try {
      const result: any = await provider.guestCredits.requestApplication({ creditEntryId: entry.creditEntryId, sourceGuestId: entry.guestId, targetFolioId: target.folioId, amount: numericAmount, reason });
      if (result?.success === false || result?.error) throw new Error(result?.error?.message || result?.error || 'Unable to submit application');
      toast.success(isOnline ? 'Guest-credit application submitted for approval.' : 'Application queued offline and will sync for approval.'); onOpenChange(false);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Unable to submit application'); } finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl border-slate-200 bg-slate-50 p-0 text-slate-900 shadow-2xl sm:max-w-xl"><form onSubmit={submit}>
    <DialogHeader className="border-b border-slate-200 bg-white px-6 pb-5 pt-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700"><Wallet className="h-5 w-5" /></div><div><DialogTitle className="text-xl">Apply guest credit to a folio</DialogTitle><DialogDescription className="mt-1">Select the receiving guest. This creates an approval request; no payment is recorded until approval.</DialogDescription></div></div></DialogHeader>
    <div className="space-y-5 px-6 py-5">
      {!isOnline && <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Offline mode: this request will be queued locally. The credit remains untouched until cloud approval.</div>}
      <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3"><div><p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Available credit</p><p className="text-sm font-semibold">{entry.guestName}</p></div><p className="text-lg font-extrabold text-emerald-700">{entry.currency || 'NGN'} {Number(entry.availableAmount || 0).toLocaleString()}</p></div>
      <div className="space-y-2"><Label>Receiving guest folio</Label><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><Input value={query} onChange={e => { setQuery(e.target.value); setTarget(null); }} placeholder="Search name, phone, email, confirmation, or folio ID" className="h-11 bg-white pl-9" /></div>{results.length > 0 && <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white">{results.map(result => <button type="button" key={result.folioId} onClick={() => { setTarget(result); setQuery(`${result.guest?.firstName || ''} ${result.guest?.lastName || ''}`.trim()); setResults([]); }} className="flex w-full items-center justify-between border-b border-slate-100 px-4 py-3 text-left last:border-0 hover:bg-emerald-50"><span><span className="block font-semibold">{result.guest?.firstName} {result.guest?.lastName}</span><span className="text-xs text-slate-500">{result.guest?.phone || result.guest?.email || result.confirmationNumber} · Folio {result.folioId.slice(0, 8).toUpperCase()}</span></span><span className="text-xs text-slate-500">Balance {Number(result.balance).toLocaleString()} {result.currency}</span></button>)}</div>}{target && <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"><p className="font-bold">{target.guest?.firstName} {target.guest?.lastName}</p><p className="text-xs">Folio {target.folioId.slice(0, 8).toUpperCase()} · Room {(target.roomNumbers || []).join(', ') || 'Unassigned'} · Current balance {Number(target.balance).toLocaleString()} {target.currency}</p></div>}</div>
      <div className="grid gap-2"><Label>Amount to apply</Label><AmountInput value={amount} onValueChange={setAmount} max={Number(entry.availableAmount)} min="0.01" required className="h-12 bg-white text-lg font-bold" /></div>
      <div className="grid gap-2"><Label>Reason</Label><Input value={reason} onChange={e => setReason(e.target.value)} required className="h-11 bg-white" /></div>
      <div className="flex gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" /><p><b>Approval controlled.</b> The credit stays available until an authorised manager, accountant, general cashier, or Night Auditor approves it.</p></div>
    </div><DialogFooter className="border-t border-slate-200 bg-white px-6 py-4"><Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl">Cancel</Button><Button type="submit" disabled={busy || !target} className="rounded-xl bg-emerald-600 font-bold text-white hover:bg-emerald-700">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}Submit for approval</Button></DialogFooter>
  </form></DialogContent></Dialog>;
}
