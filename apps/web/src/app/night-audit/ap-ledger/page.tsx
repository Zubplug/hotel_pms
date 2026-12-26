'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { Banknote, ChevronRight, FileText, CheckCircle2, Loader2, CreditCard, Search } from 'lucide-react';
import { getAccountsPayable } from '@/lib/night-audit-actions';
import { formatCurrency } from '@/lib/utils';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { FolioDetailView } from '@/components/finance/FolioDetailView';
import { format } from 'date-fns';

function EmptyState({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-600">
        <CheckCircle2 className="h-6 w-6" />
      </div>
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
}

type DecimalLike = number | string | { toString(): string };

interface ApNegativeFolio {
  id: string;
  folioNumber?: string;
  balance?: DecimalLike;
  guest?: { firstName?: string; lastName?: string } | null;
  corporateAccount?: { name?: string } | null;
}

interface ApCreditItem {
  id: string;
  method?: string;
  businessDate: string | Date;
  remainingAmount?: DecimalLike;
  folio?: {
    id?: string;
    folioNumber?: string;
    guest?: { firstName?: string; lastName?: string } | null;
    corporateAccount?: { name?: string } | null;
  } | null;
}

interface ApCorporateAdvance {
  id: string;
  createdAt: string | Date;
  remainingAmount?: DecimalLike;
  reference?: string | null;
  reason?: string | null;
  account: { id: string; name: string; currency?: string };
}

interface ApGatewayRefund {
  id: string;
  requestedAmount?: DecimalLike;
  currency?: string;
  status?: string;
  createdAt: string | Date;
  reservation?: { primaryGuest?: { firstName?: string; lastName?: string } | null } | null;
  payment?: { provider?: string } | null;
}

interface ApLedgerPayload {
  negativeFolios?: ApNegativeFolio[];
  credits?: ApCreditItem[];
  corporateAdvances?: ApCorporateAdvance[];
  gatewayRefunds?: ApGatewayRefund[];
  currency?: string;
}

export default function AccountsPayableLedgerPage() {
  const { propertyId } = useProperty();
  const [viewingFolioId, setViewingFolioId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['night-audit', 'ap-ledger', propertyId],
    queryFn: () => getAccountsPayable(propertyId),
    enabled: !!propertyId,
    refetchInterval: 60000,
  });

  if (isLoading) return (
    <div className="flex min-h-[60vh] items-center justify-center bg-[#f6f7f9]">
      <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-full bg-[#f6f7f9] px-5 pb-12 pt-8">
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
        Failed to load Accounts Payable. Please try again.
      </div>
    </div>
  );

  const { negativeFolios = [], credits = [], corporateAdvances = [], gatewayRefunds = [], currency = 'NGN' } = data as unknown as ApLedgerPayload;
  const totalRefundsOwed = negativeFolios.reduce((sum: number, f) => sum + Math.abs(Number(f.balance || 0)), 0);
  const totalUnappliedCredits = credits.reduce((sum: number, c) => sum + Number(c.remainingAmount || 0), 0)
    + corporateAdvances.reduce((sum: number, c) => sum + Number(c.remainingAmount || 0), 0);
  const totalLiability = totalRefundsOwed + totalUnappliedCredits;
  const q = searchQuery.trim().toLowerCase();
  const filteredNegativeFolios = !q
    ? negativeFolios
    : negativeFolios.filter((folio) => {
        const name = folio.guest
          ? `${folio.guest.firstName} ${folio.guest.lastName}`
          : folio.corporateAccount?.name || 'Master Folio';
        return String(folio.folioNumber || '').toLowerCase().includes(q) || name.toLowerCase().includes(q);
      });
  const filteredCredits = !q
    ? credits
    : credits.filter((credit) => {
        const name = credit.folio?.guest
          ? `${credit.folio.guest.firstName} ${credit.folio.guest.lastName}`
          : credit.folio?.corporateAccount?.name || 'Master Folio';
        return (
          String(credit.method || '').toLowerCase().includes(q) ||
          String(credit.folio?.folioNumber || '').toLowerCase().includes(q) ||
          name.toLowerCase().includes(q)
        );
      });
  const filteredAdvances = !q
    ? corporateAdvances
    : corporateAdvances.filter((adv) =>
        String(adv.account?.name || '').toLowerCase().includes(q) ||
        String(adv.reference || adv.reason || '').toLowerCase().includes(q),
      );

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-6">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Night Audit · Ledgers
            </p>
            <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet-200 bg-violet-50 text-violet-700">
                <Banknote className="h-5 w-5" />
              </span>
              Accounts Payable &amp; Credits
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Property liabilities: overpayments, refunds owed, and advance deposits.
            </p>
          </div>

          <div className="rounded-2xl border border-violet-200 bg-violet-50/70 px-6 py-4 text-left lg:text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-violet-800">Total Liability</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-violet-950">{formatCurrency(totalLiability, currency)}</p>
            <p className="mt-0.5 text-xs text-violet-800/80">
              {negativeFolios.length} credit folio{negativeFolios.length !== 1 ? 's' : ''} · {credits.length + corporateAdvances.length} deposit{credits.length + corporateAdvances.length !== 1 ? 's' : ''}
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200/85 bg-white px-5 py-4 shadow-xs">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600">
              <FileText className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Folio Credit Balances</p>
              <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900">{formatCurrency(totalRefundsOwed, currency)}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200/85 bg-white px-5 py-4 shadow-xs">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-600">
              <CreditCard className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Unapplied Deposits</p>
              <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900">{formatCurrency(totalUnappliedCredits, currency)}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-sky-950">Gateway Refunds in Progress</h2>
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-sky-900/80">
                Original-payment refunds are sent through the gateway automatically. Bank details are not required.
                These requests are shown as a control queue and are not added again to Total Liability because the underlying folio credit is already represented above.
              </p>
            </div>
            <span className="rounded-full border border-sky-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
              {gatewayRefunds.length} pending
            </span>
          </div>
          {gatewayRefunds.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-sky-200/80 bg-white">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70">
                    {['Guest', 'Provider', 'Amount', 'Status', 'Requested'].map((heading) => (
                      <th key={heading} className="px-4 py-2.5 text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gatewayRefunds.map((refund) => (
                    <tr key={refund.id}>
                      <td className="px-4 py-3 text-sm font-medium text-slate-900">
                        {refund.reservation?.primaryGuest ? `${refund.reservation.primaryGuest.firstName} ${refund.reservation.primaryGuest.lastName}` : 'Guest refund'}
                      </td>
                      <td className="px-4 py-3 text-xs uppercase text-slate-500">{refund.payment?.provider || 'Gateway'}</td>
                      <td className="px-4 py-3 font-mono text-sm font-bold tabular-nums text-sky-700">{formatCurrency(Number(refund.requestedAmount), refund.currency || currency)}</td>
                      <td className="px-4 py-3 text-xs font-semibold uppercase text-amber-700">{String(refund.status).replaceAll('_', ' ')}</td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500">{format(new Date(refund.createdAt), 'dd MMM yyyy')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search folio credit, guest, corporate account, or payment method..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-xs outline-none placeholder:text-slate-400 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/50 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900">Folio Credit Balances</h2>
              </div>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-700">
                {formatCurrency(totalRefundsOwed, currency)}
              </span>
            </div>

            {filteredNegativeFolios.length === 0 ? (
              <EmptyState title="No Credit Folios" sub={negativeFolios.length === 0 ? 'No folios have negative balances.' : `No credit folios match "${searchQuery}".`} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70">
                      {['Folio', 'Guest', 'Credit Balance', ''].map((h, i) => (
                        <th key={i} className={`px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredNegativeFolios.map((folio) => {
                      const name = folio.guest
                        ? `${folio.guest.firstName} ${folio.guest.lastName}`
                        : folio.corporateAccount?.name || 'Master Folio';
                      return (
                        <tr key={folio.id} className="transition-colors hover:bg-slate-50/80">
                          <td className="px-5 py-3.5 font-mono text-sm font-semibold text-slate-900">{folio.folioNumber}</td>
                          <td className="px-5 py-3.5 text-sm font-medium text-slate-700">{name}</td>
                          <td className="px-5 py-3.5 text-right font-mono text-sm font-bold tabular-nums text-emerald-700">
                            {formatCurrency(Math.abs(Number(folio.balance)), currency)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setViewingFolioId(folio.id)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"
                            >
                              View <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/50 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Banknote className="h-4 w-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900">Unapplied Advance Deposits</h2>
              </div>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-sky-700">
                {formatCurrency(totalUnappliedCredits, currency)}
              </span>
            </div>

            {filteredCredits.length === 0 && filteredAdvances.length === 0 ? (
              <EmptyState title="No Unused Deposits" sub={credits.length === 0 && corporateAdvances.length === 0 ? 'All deposits have been applied to folios.' : `No advance deposits match "${searchQuery}".`} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70">
                      {['Method', 'Guest', 'Unapplied Amt', ''].map((h, i) => (
                        <th key={i} className={`px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCredits.map((credit) => {
                      const name = credit.folio?.guest
                        ? `${credit.folio.guest.firstName} ${credit.folio.guest.lastName}`
                        : credit.folio?.corporateAccount?.name || 'Master Folio';
                      const folioId = credit.folio?.id;
                      return (
                        <tr key={credit.id} className="transition-colors hover:bg-slate-50/80">
                          <td className="px-5 py-3.5">
                            <p className="text-sm font-semibold text-slate-900">{credit.method}</p>
                            <p className="text-[11px] text-slate-500">{format(new Date(credit.businessDate), 'dd MMM yyyy')}</p>
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="text-sm font-medium text-slate-700">{name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{credit.folio?.folioNumber}</p>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono text-sm font-bold tabular-nums text-emerald-700">
                            {formatCurrency(Number(credit.remainingAmount), currency)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {folioId ? (
                              <button
                                type="button"
                                onClick={() => setViewingFolioId(folioId)}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"
                              >
                                View Folio <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredAdvances.map((advance) => (
                      <tr key={advance.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3.5">
                          <p className="text-sm font-semibold text-slate-900">Corporate advance</p>
                          <p className="text-[11px] text-slate-500">{format(new Date(advance.createdAt), 'dd MMM yyyy')}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="text-sm font-medium text-slate-700">{advance.account.name}</p>
                          <p className="text-[11px] text-slate-500">{advance.reference || advance.reason || 'Unapplied corporate advance'}</p>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-sm font-bold tabular-nums text-emerald-700">
                          {formatCurrency(Number(advance.remainingAmount), advance.account.currency || 'NGN')}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link
                            href={`/night-audit/city-ledger/${advance.account.id}`}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"
                          >
                            View Ledger <ChevronRight className="h-3.5 w-3.5" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      <Dialog open={!!viewingFolioId} onOpenChange={(open) => !open && setViewingFolioId(null)}>
        <DialogContent className="h-[90dvh] w-[95vw] max-w-[1400px] overflow-y-auto rounded-2xl border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-w-[1400px]">
          {viewingFolioId && <FolioDetailView folioId={viewingFolioId} onBack={() => setViewingFolioId(null)} readOnly={true} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
