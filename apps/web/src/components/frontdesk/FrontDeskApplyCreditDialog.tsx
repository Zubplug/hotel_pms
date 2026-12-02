'use client';

import { useEffect, useState } from 'react';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogClose } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { AmountInput } from '@/components/ui/amount-input';
import { Label } from '@/components/ui/label';
import { Loader2, Wallet, CheckCircle2, AlertCircle, AlertTriangle, WifiOff } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useProperty } from '@/components/PropertyProvider';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';

export function FrontDeskApplyCreditDialog({
  open,
  onOpenChange,
  folio,
  guestId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folio: any;
  guestId: string;
}) {
  const [amount, setAmount] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const queryClient = useQueryClient();
  const { provider, isOnline } = useLodgeCoreProvider();
  const { propertyId } = useProperty();

  // ── Fetch latest credit availability (works both online and offline) ────────
  const { data: creditsData, isLoading: isLoadingCredits } = useQuery({
    queryKey: ['guest-credits-detail', guestId, propertyId],
    queryFn: async () => {
      const res = await provider.guestCredits.list(propertyId);
      const all: any[] = Array.isArray(res) ? res : ((res as any)?.data ?? []);
      return all.find((c: any) => c.guestId === guestId) ?? null;
    },
    enabled: open && !!guestId,
    refetchOnMount: 'always',
  });

  const availableAmount = Number(creditsData?.availableAmount ?? 0);
  const conflictedAllocations: any[] = creditsData?.conflictedAllocations ?? [];
  const hasConflicts = conflictedAllocations.length > 0;

  useEffect(() => {
    if (open) {
      setAmount('');
      setError(null);
      setSuccess(false);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) {
        throw new Error('Amount must be greater than zero');
      }
      if (numAmount > availableAmount) {
        throw new Error('Amount cannot exceed available credit');
      }

      // Use the provider — handles both online (REST) and offline (IPC) paths.
      const result: any = await provider.guestCredits.apply({
        guestId,
        folioId: folio.id,
        amount: numAmount,
      });

      if (!result?.success && result?.error) {
        if (result.error === 'INSUFFICIENT_CREDIT') {
          throw new Error(
            "The guest's available credit changed while you were applying it. Please refresh and try again."
          );
        }
        throw new Error(result.error || 'Failed to apply credit');
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['guest-credits-detail', guestId, propertyId] }),
        queryClient.invalidateQueries({ queryKey: ['frontdesk', 'guestCredits', propertyId] }),
        queryClient.invalidateQueries({ queryKey: ['reservation', folio.reservationId] }),
      ]);

      setSuccess(true);
    } catch (err: any) {
      setError(err.message || 'Failed to apply credit');
    } finally {
      setIsSubmitting(false);
    }
  };

  const remainingCredit = Math.max(0, availableAmount - (Number(amount) || 0));
  const currency = folio?.currency || creditsData?.currency || 'NGN';

  const fmt = (n: number) =>
    new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(n);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-[500px] flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<Wallet className="w-5 h-5" />}
          eyebrow="Guest Credit Wallet"
          title="Apply Guest Credit"
          subtitle={`Apply credit to Folio #${folio?.id?.slice(0, 8)?.toUpperCase() || ''}`}
          tone="cyan"
          onClose={() => onOpenChange(false)}
        />

        <div className="px-6 py-6 relative overflow-y-auto flex-1 space-y-4">
          {!isOnline && (
            <FrontDeskModalCallout tone="amber" icon={<WifiOff className="w-4 h-4" />}>
              You are <strong>offline</strong>. The credit application will be queued and synced when connectivity returns. Conflicted credits will require manager review.
            </FrontDeskModalCallout>
          )}

          {hasConflicts && (
            <FrontDeskModalCallout tone="rose" icon={<AlertTriangle className="w-4 h-4" />} title="Credit Conflict Detected">
              A previous offline application ({conflictedAllocations.length} allocation
              {conflictedAllocations.length > 1 ? 's' : ''}) was rejected because the credit had already been used elsewhere. Review with a manager before applying again.
            </FrontDeskModalCallout>
          )}

          {error && (
            <FrontDeskModalCallout tone="rose" icon={<AlertCircle className="w-4 h-4" />}>
              {error}
            </FrontDeskModalCallout>
          )}

          {!success ? (
            isLoadingCredits ? (
              <div className="py-10 flex flex-col items-center justify-center text-slate-400">
                <Loader2 className="w-8 h-8 animate-spin mb-3 text-cyan-400" />
                <p className="text-sm">Loading available credit...</p>
              </div>
            ) : availableAmount <= 0 && !hasConflicts ? (
              <div className="py-10 text-center text-slate-400">
                <Wallet className="w-10 h-10 text-slate-500 mx-auto mb-3" />
                <p className="font-semibold text-white">No credit available for this guest.</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#060b16] p-4 rounded-xl border border-white/[0.08]">
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Available credit</p>
                    <p className="text-lg font-bold text-cyan-300 tabular-nums">{fmt(availableAmount)}</p>
                  </div>
                  <div className="bg-[#060b16] p-4 rounded-xl border border-white/[0.08]">
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Remaining after</p>
                    <p className="text-lg font-bold text-white tabular-nums">{fmt(remainingCredit)}</p>
                  </div>
                </div>

                {/* Amount input */}
                <div className="space-y-2.5 bg-[#060b16] p-5 rounded-2xl border border-white/[0.08]">
                  <Label className="text-xs font-bold uppercase tracking-wider text-slate-300">Amount to apply ({currency})</Label>
                  <AmountInput
                    decimals={2}
                    currency={currency === 'NGN' ? '₦' : currency}
                    min={1}
                    max={availableAmount}
                    value={amount}
                    onValueChange={setAmount}
                    disabled={isSubmitting || availableAmount <= 0}
                    required
                    className={`${FRONTDESK_INPUT_CLASS} h-14 text-xl font-bold tabular-nums`}
                  />
                </div>

                <div className="pt-4 border-t border-white/[0.08] flex justify-end gap-3">
                  <DialogClose
                    render={
                      <Button type="button" variant="outline" className="h-11 px-5 rounded-xl font-semibold border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white" disabled={isSubmitting}>
                        Cancel
                      </Button>
                    }
                  />
                  <Button
                    type="submit"
                    disabled={isSubmitting || !amount || Number(amount) <= 0 || Number(amount) > availableAmount || availableAmount <= 0}
                    className="h-11 px-6 rounded-xl font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <Wallet className="w-4 h-4 mr-2" />
                    )}
                    {isOnline ? 'Apply Credit' : 'Queue Credit (Offline)'}
                  </Button>
                </div>
              </form>
            )
          ) : (
            <div className="flex flex-col items-center justify-center py-8 text-center space-y-5">
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white tracking-tight">
                  {isOnline ? 'Credit Applied' : 'Credit Queued'}
                </h3>
                <p className="text-slate-400 mt-2 text-sm max-w-[280px] mx-auto">
                  {fmt(Number(amount))} has been {isOnline ? 'applied to the folio.' : 'queued and will sync when online.'}
                </p>
              </div>
              <Button
                onClick={() => { setSuccess(false); onOpenChange(false); }}
                className="w-full max-w-sm h-11 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                Return to Reservation
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
