'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { goBack } from '@/lib/frontdesk-navigation';
import { ArrowLeft, Landmark } from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { FrontDeskCityLedgerPaymentDialog } from '@/components/frontdesk/FrontDeskCityLedgerPaymentDialog';
import { GuestCreditRefundDialog } from '@/components/accountant/GuestCreditRefundDialog';
import {
  FrontDeskHeroHeader,
  FrontDeskPanel,
  FrontDeskEmptyState,
} from '@/components/frontdesk/frontdesk-ui';

export default function FrontDeskCityLedgerPage() {
  const { propertyId } = useProperty();
  const router = useRouter();
  const { provider, isOnline } = useLodgeCoreProvider();

  const { data: cityLedgerData, isLoading: cityLedgerLoading, refetch: refetchCityLedger } = useQuery({
    queryKey: ['frontdesk', 'cityLedger', propertyId],
    queryFn: () => provider.cityLedger.list(propertyId),
    enabled: !!propertyId,
    refetchInterval: isOnline ? 30000 : false,
  });

  return (
    <div className="min-h-screen bg-[#060b16] text-slate-100 pb-24">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Accounts Receivable"
          title="City Ledger"
          description="Manage offline Skipper/Walkout balances, corporate advances, and open organizational ledgers."
          pulseTone={isOnline ? 'emerald' : 'amber'}
          statusBadge={isOnline ? 'Ledger live synced' : 'Offline queue ready'}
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

        {cityLedgerLoading ? (
          <div className="flex justify-center py-16">
            <div className="w-10 h-10 border-4 border-white/10 border-t-indigo-400 rounded-full animate-spin" />
          </div>
        ) : (() => {
          const rawEntries: any[] = Array.isArray(cityLedgerData) ? cityLedgerData : ((cityLedgerData as any)?.data ?? []);
          const entries = Object.values(rawEntries.reduce((groups: Record<string, any>, entry: any) => {
            if (entry.accountType !== 'CORPORATE') {
              groups[`walkout:${entry.entryId}`] = entry;
              return groups;
            }
            // Keep one professional row per corporate account. The row can
            // still carry both actions: invoice payment and new advance.
            const key = `corporate:${entry.accountId}`;
            const isAdvance = entry.entryKind === 'CORPORATE_ADVANCE';
            const current = groups[key];
            if (!current) {
              groups[key] = {
                ...entry,
                entryKind: 'CORPORATE_ACCOUNT',
                invoiceNumber: 'Account balance',
                ledgerEntry: isAdvance ? null : entry,
                advanceEntry: isAdvance ? entry : null,
                ledgerAmount: isAdvance ? 0 : Number(entry.amount || 0),
                ledgerOutstandingAmount: isAdvance ? 0 : Number(entry.outstandingAmount || 0),
                advanceAmount: isAdvance ? Number(entry.amount || 0) : 0,
                advanceOutstandingAmount: isAdvance ? Number(entry.outstandingAmount || 0) : 0,
                advanceEntries: isAdvance && entry.entryId ? [{ id: entry.entryId, availableAmount: Number(entry.outstandingAmount || 0) }] : [],
              };
              return groups;
            }
            current.amount = Number(current.amount || 0) + Number(entry.amount || 0);
            current.paidAmount = Number(current.paidAmount || 0) + Number(entry.paidAmount || 0);
            current.status = current.status === 'PENDING_SETTLEMENT' || entry.status === 'PENDING_SETTLEMENT' ? 'PENDING_SETTLEMENT' : current.status;
            if (isAdvance) {
              current.advanceEntry = current.advanceEntry?.entryId ? current.advanceEntry : entry;
              current.advanceAmount += Number(entry.amount || 0);
              current.advanceOutstandingAmount += Number(entry.outstandingAmount || 0);
              if (entry.entryId) {
                current.advanceEntries = [...(current.advanceEntries || []), { id: entry.entryId, availableAmount: Number(entry.outstandingAmount || 0) }];
              }
            } else {
              current.ledgerEntry = current.ledgerEntry || entry;
              current.ledgerAmount += Number(entry.amount || 0);
              current.ledgerOutstandingAmount += Number(entry.outstandingAmount || 0);
            }
            current.outstandingAmount = current.ledgerOutstandingAmount || current.advanceOutstandingAmount;
            return groups;
          }, {}));
          return entries.length === 0 ? (
            <FrontDeskEmptyState
              icon={<Landmark className="w-7 h-7 text-slate-400" />}
              title="No open city-ledger balances"
              description="Skipper/walkout invoices, corporate balances, and unapplied corporate advances will appear here."
            />
          ) : (
            <FrontDeskPanel
              eyebrow="Receivables Ledger"
              title="Open Ledgers & Advances"
              subtitle={`${entries.length} active account${entries.length === 1 ? '' : 's'}`}
              icon={<Landmark className="w-4 h-4" />}
              tone="cyan"
              bodyClassName="p-0"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-white/[0.08] bg-[#060b16] text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-5 py-3.5">Ledger</th>
                      <th className="px-5 py-3.5">Guest / organisation</th>
                      <th className="px-5 py-3.5">Reference</th>
                      <th className="px-5 py-3.5 text-right">Outstanding</th>
                      <th className="px-5 py-3.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {entries.map((entry: any) => {
                      const isCorporate = entry.accountType === 'CORPORATE';
                      const ledgerEntry = isCorporate && entry.ledgerEntry
                        ? { ...entry.ledgerEntry, amount: entry.ledgerAmount, outstandingAmount: entry.ledgerOutstandingAmount }
                        : null;
                      const advanceEntry = isCorporate && entry.advanceEntry
                        ? { ...entry.advanceEntry, amount: entry.advanceAmount, outstandingAmount: entry.advanceOutstandingAmount }
                        : null;
                      return (
                        <tr key={isCorporate ? `corporate:${entry.accountId}` : entry.entryId} className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-5 py-4">
                            <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${isCorporate ? 'border-cyan-400/30 bg-cyan-500/15 text-cyan-200' : 'border-rose-400/30 bg-rose-500/15 text-rose-200'}`}>
                              {isCorporate ? 'Corporate account' : 'Skipper / Walkout'}
                            </span>
                            <div className="mt-2 text-xs text-slate-400">{entry.accountName}</div>
                          </td>
                          <td className="px-5 py-4 font-semibold text-white">
                            {isCorporate ? entry.accountName : (entry.guestName || '—')}
                          </td>
                          <td className="px-5 py-4 font-mono text-xs text-slate-400">
                            {entry.invoiceNumber || entry.entryId?.slice(0, 8)}
                          </td>
                          <td className="px-5 py-4 text-right font-extrabold text-white tabular-nums">
                            {isCorporate && ledgerEntry && advanceEntry && Number(advanceEntry.outstandingAmount) > 0 ? (
                              <div>
                                <div>{new Intl.NumberFormat('en-NG', { style: 'currency', currency: entry.currency || 'NGN', maximumFractionDigits: 0 }).format(Number(ledgerEntry.outstandingAmount))}</div>
                                <div className="mt-1 text-xs font-semibold text-emerald-300">Advance: {new Intl.NumberFormat('en-NG', { style: 'currency', currency: entry.currency || 'NGN', maximumFractionDigits: 0 }).format(Number(advanceEntry.outstandingAmount))}</div>
                              </div>
                            ) : new Intl.NumberFormat('en-NG', { style: 'currency', currency: entry.currency || 'NGN', maximumFractionDigits: 0 }).format(Number(entry.outstandingAmount))}
                          </td>
                          <td className="px-5 py-4">
                            <div className="flex flex-wrap gap-2">
                              {isCorporate && ledgerEntry && <FrontDeskCityLedgerPaymentDialog entry={ledgerEntry} onComplete={refetchCityLedger} />}
                              {isCorporate && advanceEntry && <FrontDeskCityLedgerPaymentDialog entry={advanceEntry} onComplete={refetchCityLedger} />}
                              {isCorporate && advanceEntry?.entryId && Number(advanceEntry.outstandingAmount) > 0 && <GuestCreditRefundDialog entryId={advanceEntry.entryId} guestName={entry.accountName} amount={Number(advanceEntry.outstandingAmount)} currency={entry.currency || 'NGN'} propertyId={propertyId} accountType="CORPORATE_ADVANCE" entries={entry.advanceEntries || []} />}
                              {!isCorporate && <FrontDeskCityLedgerPaymentDialog entry={entry} onComplete={refetchCityLedger} />}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </FrontDeskPanel>
          );
        })()}
      </div>
    </div>
  );
}
