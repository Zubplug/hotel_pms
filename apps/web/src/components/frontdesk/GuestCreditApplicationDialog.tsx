'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Search, ShieldCheck, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/ui/amount-input';
import { Label } from '@/components/ui/label';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} max-h-[90vh] overflow-y-auto sm:max-w-xl`}>
        <form onSubmit={submit}>
          <FrontDeskModalHeader
            icon={<Wallet className="h-5 w-5" />}
            eyebrow="Credit Transfer Request"
            title="Apply guest credit to a folio"
            subtitle="Select the receiving guest folio. No payment posts until approved."
            tone="emerald"
            onClose={() => onOpenChange(false)}
          />
          <div className="space-y-4 px-6 py-5">
            {!isOnline && (
              <FrontDeskModalCallout tone="amber">
                Offline mode: this request will be queued locally. The credit remains untouched until cloud approval.
              </FrontDeskModalCallout>
            )}
            <div className="flex items-center justify-between rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">Available credit</p>
                <p className="text-sm font-semibold text-white">{entry.guestName}</p>
              </div>
              <p className="text-lg font-extrabold text-emerald-300 tabular-nums">
                {entry.currency || 'NGN'} {Number(entry.availableAmount || 0).toLocaleString()}
              </p>
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Receiving guest folio</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <Input
                  value={query}
                  onChange={e => { setQuery(e.target.value); setTarget(null); }}
                  placeholder="Search name, phone, email, confirmation, or folio ID"
                  className={`${FRONTDESK_INPUT_CLASS} h-11 pl-10`}
                />
              </div>
              {results.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-xl border border-white/[0.12] bg-[#060b16] divide-y divide-white/[0.06]">
                  {results.map(result => (
                    <button
                      type="button"
                      key={result.folioId}
                      onClick={() => { setTarget(result); setQuery(`${result.guest?.firstName || ''} ${result.guest?.lastName || ''}`.trim()); setResults([]); }}
                      className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-emerald-500/15 transition-colors"
                    >
                      <span>
                        <span className="block font-semibold text-sm text-white">{result.guest?.firstName} {result.guest?.lastName}</span>
                        <span className="text-xs text-slate-400">{result.guest?.phone || result.guest?.email || result.confirmationNumber} · Folio {result.folioId.slice(0, 8).toUpperCase()}</span>
                      </span>
                      <span className="text-xs text-slate-300 tabular-nums">Balance {Number(result.balance).toLocaleString()} {result.currency}</span>
                    </button>
                  ))}
                </div>
              )}
              {target && (
                <FrontDeskModalCallout tone="cyan" title={`${target.guest?.firstName || ''} ${target.guest?.lastName || ''}`}>
                  Folio {target.folioId.slice(0, 8).toUpperCase()} · Room {(target.roomNumbers || []).join(', ') || 'Unassigned'} · Current balance {Number(target.balance).toLocaleString()} {target.currency}
                </FrontDeskModalCallout>
              )}
            </div>
            <div className="grid gap-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Amount to apply</Label>
              <AmountInput value={amount} onValueChange={setAmount} max={Number(entry.availableAmount)} min="0.01" required className={`${FRONTDESK_INPUT_CLASS} h-12 text-lg font-bold tabular-nums`} />
            </div>
            <div className="grid gap-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Reason</Label>
              <Input value={reason} onChange={e => setReason(e.target.value)} required className={FRONTDESK_INPUT_CLASS} />
            </div>
            <FrontDeskModalCallout tone="indigo" icon={<ShieldCheck className="h-4 w-4" />}>
              <b>Approval controlled.</b> The credit stays available until an authorised manager, accountant, general cashier, or Night Auditor approves it.
            </FrontDeskModalCallout>
          </div>
          <DialogFooter className="border-t border-white/[0.08] bg-[#080e1c] px-6 py-4 gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="h-10 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white">Cancel</Button>
            <Button type="submit" disabled={busy || !target} className="h-10 rounded-xl bg-emerald-600 font-bold text-white hover:bg-emerald-500">
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}Submit for approval
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
