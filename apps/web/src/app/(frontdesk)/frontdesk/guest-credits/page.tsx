'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { goBack } from '@/lib/frontdesk-navigation';
import { ArrowLeft, Wallet, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { GuestCreditRefundDialog } from '@/components/accountant/GuestCreditRefundDialog';
import { GuestCreditApplicationDialog } from '@/components/frontdesk/GuestCreditApplicationDialog';
import { format } from 'date-fns';
import {
  FrontDeskHeroHeader,
  FrontDeskEmptyState,
} from '@/components/frontdesk/frontdesk-ui';

export default function FrontDeskGuestCreditsPage() {
  const { propertyId } = useProperty();
  const router = useRouter();
  const { provider, isOnline } = useLodgeCoreProvider();
  const [applicationCredit, setApplicationCredit] = React.useState<any>(null);

  const { data: creditsData, isLoading: creditsLoading } = useQuery({
    queryKey: ['frontdesk', 'guestCredits', propertyId],
    queryFn: async () => {
      return provider.guestCredits.list(propertyId);
    },
    enabled: !!propertyId,
    refetchInterval: 30_000,
  });

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] pb-24">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Guest Accounts"
          title="Guest Credits"
          description="Manage available guest credits, approved folio transfers, and guest refunds."
          pulseTone="emerald"
          statusBadge={isOnline ? 'Credits live' : 'Offline credit view'}
          actions={
            <button
              type="button"
              onClick={() => goBack(router, '/frontdesk')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/[0.08] hover:text-white"
              aria-label="Back to previous screen"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
          }
        />

        {creditsLoading ? (
          <div className="flex justify-center py-16">
            <div className="w-10 h-10 border-4 border-white/10 border-t-emerald-400 rounded-full animate-spin" />
          </div>
        ) : (() => {
          const credits: any[] = Array.isArray(creditsData) ? creditsData : ((creditsData as any)?.data ?? []);
          return credits.length === 0 ? (
            <FrontDeskEmptyState
              icon={<Wallet className="w-7 h-7 text-slate-400" />}
              title="No Guest Credits"
              description="No guests with available credit (Refund Owed) at this property."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {credits.map((credit: any) => (
                <div key={credit.guestId} className="relative group bg-[#111216] rounded-2xl p-6 border border-white/[0.08] hover:border-emerald-400/35 transition-all flex flex-col h-full shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_18px_40px_rgba(0,0,0,0.45)] overflow-hidden">
                  <div className="absolute top-0 left-0 w-full h-1 bg-emerald-400" />

                  <div className="flex justify-between items-start gap-3 mb-4 pt-1">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center font-bold text-emerald-300 text-base shrink-0">
                        {credit.guestName?.[0] ?? '?'}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-white truncate">{credit.guestName}</h3>
                        <p className="text-xs text-slate-400 truncate">{credit.guestPhone || 'No phone'}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Available</p>
                      <p className="text-lg font-extrabold text-emerald-300 tabular-nums">
                        {new Intl.NumberFormat('en-NG', { style: 'currency', currency: credit.currency || 'NGN', maximumFractionDigits: 0 }).format(credit.availableAmount)}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 mb-4">
                    Last activity: {credit.lastActivityAt ? format(new Date(credit.lastActivityAt), 'MMM d, yyyy') : '—'}
                  </p>

                  <div className="mt-auto pt-4 border-t border-white/[0.08] space-y-2.5">
                    {(credit.creditEntryIds?.[0] || credit.creditEntryId) && (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          type="button"
                          onClick={() => setApplicationCredit({ ...credit, availableAmount: Number(credit.creditEntries?.[0]?.availableAmount ?? credit.availableAmount), creditEntryId: credit.creditEntryIds?.[0] || credit.creditEntryId })}
                          variant="outline"
                          className="rounded-xl border-cyan-400/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 hover:text-white"
                        >
                          <Wallet className="mr-1.5 h-3.5 w-3.5" /> Apply to folio
                        </Button>
                        <GuestCreditRefundDialog
                          entryId={credit.creditEntryIds?.[0] || credit.creditEntryId}
                          guestId={credit.guestId}
                          propertyId={propertyId}
                          guestName={credit.guestName}
                          amount={Number(credit.availableAmount || 0)}
                          currency={credit.currency || 'NGN'}
                          entries={credit.creditEntries || []}
                        />
                      </div>
                    )}
                    <Button
                      onClick={() => router.push(`/frontdesk/reservations/walk-in?guestId=${encodeURIComponent(credit.guestId)}`)}
                      className="w-full rounded-xl h-10 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm disabled:opacity-50"
                    >
                      <UserPlus className="w-4 h-4 mr-2" />
                      Create New Reservation
                    </Button>
                    {!isOnline && <p className="text-xs text-amber-300 text-center">Offline: reservation and credit application will sync later</p>}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
      </div>
      {applicationCredit && <GuestCreditApplicationDialog open={!!applicationCredit} onOpenChange={(open) => { if (!open) setApplicationCredit(null); }} entry={applicationCredit} isOnline={isOnline} />}
    </div>
  );
}
