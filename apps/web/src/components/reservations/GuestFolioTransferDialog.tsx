'use client';

import { useEffect, useState } from 'react';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

export function GuestFolioTransferDialog({ open, onOpenChange, sourceFolioId, availableCredit, currency, onSubmitted }: { open: boolean; onOpenChange: (open: boolean) => void; sourceFolioId: string; availableCredit: number; currency: string; onSubmitted?: () => void }) {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<any>(null);
  const [targetFolioId, setTargetFolioId] = useState('');
  const [amount, setAmount] = useState(String(availableCredit));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || search.trim().length < 2) { setMatches([]); return; }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        if (isDesktopMode) {
          const response = await provider.reservations.list('', {});
          const rows = Array.isArray(response) ? response : response?.data || [];
          const term = search.trim().toLowerCase();
          setMatches(rows.filter((row: any) => row.folio?.id !== sourceFolioId && [row.confirmationNumber, row.folio?.id, row.primaryGuest?.firstName, row.primaryGuest?.lastName, row.primaryGuest?.phone, row.primaryGuest?.email].some((value) => String(value || '').toLowerCase().includes(term))).map((row: any) => ({ folioId: row.folio?.id, reservationId: row.id, confirmationNumber: row.confirmationNumber, status: row.status, guest: row.primaryGuest, balance: Number(row.folio?.balance || 0), currency: row.folio?.currency || 'NGN', roomNumbers: row.reservationRooms?.map((item: any) => item.room?.number).filter(Boolean) })));
        } else {
          const response = await fetch(`/api/v1/frontdesk/folios/search?q=${encodeURIComponent(search.trim())}`);
          const body = await response.json();
          setMatches(body.data || []);
        }
      } catch { setMatches([]); } finally { setSearching(false); }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, search, isDesktopMode, provider, sourceFolioId]);

  const submit = async () => {
    setError('');
    const value = Number(amount);
    if (!selectedTarget?.folioId) return setError('Search for and select the target guest folio first.');
    if (!Number.isFinite(value) || value <= 0 || value > availableCredit + 0.01) return setError(`Enter an amount up to ${availableCredit.toLocaleString()} ${currency}.`);
    if (reason.trim().length < 10) return setError('Provide a clear reason of at least 10 characters.');
    setBusy(true);
    try {
      const result = await provider.folios.requestGuestFolioTransfer?.({ sourceFolioId, targetFolioId: selectedTarget.folioId, amount: value, reason: reason.trim() });
      if (result?.success === false || result?.error) throw new Error(result.error || 'Transfer request failed.');
      setTargetFolioId(''); setSearch(''); setMatches([]); setSelectedTarget(null); setReason(''); onOpenChange(false); onSubmitted?.();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Transfer request failed.');
    } finally { setBusy(false); }
  };

  return <Dialog open={open} onOpenChange={(value) => !busy && onOpenChange(value)}><DialogContent className="border-white/10 bg-[#101a2d] text-slate-100 sm:max-w-lg"><DialogHeader><DialogTitle className="flex items-center gap-2 text-white"><ArrowRightLeft className="h-5 w-5 text-cyan-300" /> Request guest folio transfer</DialogTitle><DialogDescription className="text-slate-400">Search and select the receiving guest folio. A Manager, Accountant, or General Cashier must approve before either folio changes.</DialogDescription></DialogHeader><div className="space-y-4"><div className="rounded-xl border border-cyan-300/20 bg-cyan-300/[.06] p-4 text-sm"><p className="text-xs uppercase tracking-wider text-cyan-200">Available source credit</p><p className="mt-1 text-2xl font-bold text-white">{currency} {availableCredit.toLocaleString()}</p><p className="mt-1 text-xs text-slate-400">No cash or cashier balance moves during approval.</p></div><label className="block text-sm text-slate-300">Search receiving guest<input value={search} onChange={(event) => { setSearch(event.target.value); setSelectedTarget(null); setTargetFolioId(''); }} className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-white/[.05] px-3 text-white outline-none" placeholder="Name, phone, email, confirmation or folio ID" /></label>{searching && <p className="text-xs text-slate-400">Searching guest folios…</p>}{matches.length > 0 && !selectedTarget && <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border border-white/10 bg-white/[.03] p-2">{matches.map((match) => <button type="button" key={match.folioId} onClick={() => { setSelectedTarget(match); setTargetFolioId(match.folioId); }} className="w-full rounded-lg border border-transparent p-3 text-left hover:border-cyan-300/30 hover:bg-cyan-300/10"><p className="font-semibold text-white">{match.guest?.firstName} {match.guest?.lastName}</p><p className="mt-1 text-xs text-slate-400">{match.guest?.phone || match.guest?.email || 'Guest'} · Confirmation {match.confirmationNumber || '—'} · Folio {match.folioId?.slice(0, 8)}…</p></button>)}</div>}{selectedTarget && <div className="rounded-xl border border-emerald-300/25 bg-emerald-300/[.07] p-4"><p className="text-xs font-bold uppercase tracking-wider text-emerald-200">Receiving guest confirmed</p><p className="mt-1 font-semibold text-white">{selectedTarget.guest?.firstName} {selectedTarget.guest?.lastName}</p><p className="mt-1 text-xs text-slate-300">{selectedTarget.guest?.phone || selectedTarget.guest?.email || 'Guest'} · Folio {selectedTarget.folioId}</p><button type="button" onClick={() => { setSelectedTarget(null); setTargetFolioId(''); }} className="mt-2 text-xs font-semibold text-cyan-200">Change guest</button></div>}<label className="block text-sm text-slate-300">Amount<input type="number" min="0.01" max={availableCredit} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-white/[.05] px-3 text-white outline-none" /></label><label className="block text-sm text-slate-300">Business reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-white/10 bg-white/[.05] p-3 text-white outline-none" placeholder="Why is this guest credit being transferred?" /></label>{error && <p className="rounded-lg border border-rose-300/20 bg-rose-300/10 p-3 text-sm text-rose-200">{error}</p>}</div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy} className="border-white/10 bg-transparent text-slate-200">Cancel</Button><Button onClick={() => void submit()} disabled={busy || !selectedTarget} className="bg-cyan-500 text-slate-950 hover:bg-cyan-400">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Submit for approval</Button></DialogFooter></DialogContent></Dialog>;
}
