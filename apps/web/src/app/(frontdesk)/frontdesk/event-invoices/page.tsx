'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { goBack } from '@/lib/frontdesk-navigation';
import { ArrowLeft, CreditCard, ReceiptText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { FrontDeskCityLedgerPaymentDialog } from '@/components/frontdesk/FrontDeskCityLedgerPaymentDialog';
import { FrontDeskAddPaymentDialog } from '@/components/frontdesk/FrontDeskAddPaymentDialog';
import {
  FrontDeskHeroHeader,
  FrontDeskPanel,
  FrontDeskEmptyState,
} from '@/components/frontdesk/frontdesk-ui';

function EventInvoicePaymentAction({ invoice, folioId, outstanding, onPaymentSuccess }: { invoice: any; folioId: string; outstanding: number; onPaymentSuccess: () => void }) {
  const [open, setOpen] = useState(false);
  const folio = {
    id: folioId,
    balance: outstanding,
    currency: invoice.currency || 'NGN',
    reservationId: invoice.reservationId,
    reservation: invoice.event?.guest ? { primaryGuest: invoice.event.guest } : undefined,
  };

  return (
    <>
      <Button onClick={() => setOpen(true)} className="inline-flex items-center gap-2 rounded-full bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#F3DDA8]">
        <CreditCard className="h-3.5 w-3.5" /> Receive payment
      </Button>
      <FrontDeskAddPaymentDialog
        open={open}
        onOpenChange={setOpen}
        folio={folio}
        initialAmount={outstanding}
        eventInvoiceId={invoice.id}
        requireActualAmount
        onPaymentSuccess={onPaymentSuccess}
      />
    </>
  );
}

export default function FrontDeskEventInvoicesPage() {
  const { propertyId } = useProperty();
  const router = useRouter();
  const { provider, isOnline } = useLodgeCoreProvider();

  const { data: eventInvoicesData, isLoading: eventInvoicesLoading, refetch: refetchEventInvoices } = useQuery({
    queryKey: ['frontdesk', 'eventInvoices', propertyId, ''],
    queryFn: () => provider.eventInvoices.list(propertyId, ''),
    enabled: !!propertyId,
    refetchInterval: isOnline ? 30000 : false,
  });

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0] pb-24">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Billing & Events"
          title="Event Invoices"
          description="Track and settle outstanding hall rentals, catering charges, and event client invoices."
          pulseTone="cyan"
          statusBadge={isOnline ? 'Invoices synced' : 'Offline ledger'}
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

        {eventInvoicesLoading ? (
          <div className="flex justify-center py-16">
            <div className="w-10 h-10 border-4 border-white/10 border-t-cyan-400 rounded-full animate-spin" />
          </div>
        ) : (() => {
          const rawInvoices: any[] = Array.isArray(eventInvoicesData) ? eventInvoicesData : ((eventInvoicesData as any)?.data ?? []);
          // Keep the screen focused on invoices that can actually receive
          // money. This client-side guard applies equally to the online API
          // provider and the offline local provider, including stale records
          // whose status was not updated after the final payment.
          const invoices = rawInvoices.filter((invoice) =>
            Number(invoice.totalAmount || 0) - Number(invoice.paidAmount || 0) > 0.01
          );
          return invoices.length === 0 ? (
            <FrontDeskEmptyState
              icon={<ReceiptText className="w-7 h-7 text-slate-400" />}
              title="No event invoices"
              description="Issued event invoices with outstanding balances for this property will appear here."
            />
          ) : (
            <FrontDeskPanel
              eyebrow="Open Receivables"
              title="Outstanding Event Invoices"
              subtitle={`${invoices.length} invoice${invoices.length === 1 ? '' : 's'} awaiting settlement`}
              icon={<ReceiptText className="w-4 h-4" />}
              tone="cyan"
              bodyClassName="p-0"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-white/[0.08] bg-[#09090B] text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="px-5 py-3.5">Client</th>
                      <th className="px-5 py-3.5">Event</th>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5 text-right">Outstanding</th>
                      <th className="px-5 py-3.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {invoices.map((invoice: any) => {
                      const outstanding = Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.paidAmount || 0));
                      const folioId = invoice.folioId || invoice.folio?.id;
                      const clientName = invoice.clientName || (invoice.event?.guest ? `${invoice.event.guest.firstName || ''} ${invoice.event.guest.lastName || ''}`.trim() : invoice.event?.corporateAccount?.name || invoice.event?.contactName || '—');
                      const ledgerEntry = invoice.cityLedgerEntryId ? { entryId: invoice.cityLedgerEntryId, accountId: invoice.cityLedgerAccountId, accountType: 'CORPORATE', accountName: clientName, invoiceId: invoice.cityLedgerInvoiceId, outstandingAmount: outstanding, currency: invoice.currency } : null;
                      return (
                        <tr key={invoice.id} className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-5 py-4 font-semibold text-white">{clientName}</td>
                          <td className="px-5 py-4 text-slate-300">{invoice.eventName || invoice.event?.name || 'Event'}</td>
                          <td className="px-5 py-4">
                            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                              invoice.status === 'PAID'
                                ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                                : invoice.status === 'PARTIAL'
                                  ? 'border-amber-400/30 bg-amber-500/15 text-amber-200'
                                  : 'border-cyan-400/30 bg-cyan-500/15 text-cyan-200'
                            }`}>
                              {invoice.status}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-right font-extrabold text-white tabular-nums">
                            {invoice.currency || 'NGN'} {outstanding.toLocaleString()}
                          </td>
                          <td className="px-5 py-4">
                            {folioId && outstanding > 0 ? (
                              <EventInvoicePaymentAction invoice={invoice} folioId={folioId} outstanding={outstanding} onPaymentSuccess={() => { void refetchEventInvoices(); }} />
                            ) : ledgerEntry && outstanding > 0 ? (
                              <FrontDeskCityLedgerPaymentDialog entry={ledgerEntry} requireActualAmount onComplete={() => Promise.resolve(refetchEventInvoices())} />
                            ) : (
                              <span className="text-xs text-slate-400">{outstanding <= 0 ? 'Settled' : 'Payment route unavailable'}</span>
                            )}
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
