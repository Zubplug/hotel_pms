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

const PAGE_BG = { background: 'linear-gradient(160deg, #060b18 0%, #080e1f 60%, #0a0c22 100%)' };

function EmptyState({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-400">
        <CheckCircle2 className="h-6 w-6" />
      </div>
      <p className="text-sm font-bold text-white">{title}</p>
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
    <div className="flex min-h-[60vh] items-center justify-center" style={PAGE_BG}>
      <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-full px-5 pb-12 pt-8" style={PAGE_BG}>
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] p-5 text-sm text-rose-300">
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
    <div className="min-h-full px-4 pb-16 pt-6 sm:px-6 sm:pt-8 md:px-8" style={PAGE_BG}>
      <div className="mx-auto max-w-[1540px] space-y-6">

        {/* ── Header ── */}
        <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-indigo-400/80">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
              Night Audit / Ledgers
            </div>
            <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              <span
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-violet-400/25"
                style={{ background: 'linear-gradient(135deg,rgba(139,92,246,0.2),rgba(124,58,237,0.12))', boxShadow: '0 0 24px rgba(139,92,246,0.15)' }}
              >
                <Banknote className="h-5 w-5 text-violet-300" />
              </span>
              Accounts Payable & Credits
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              Property liabilities: overpayments, refunds owed, and advance deposits.
            </p>
          </div>

          {/* Total liability hero */}
          <div className="flex flex-col items-end rounded-[20px] border border-violet-400/20 bg-violet-400/[0.07] px-6 py-4">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Total Liability</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-violet-300">{formatCurrency(totalLiability, currency)}</p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {negativeFolios.length} credit folio{negativeFolios.length !== 1 ? 's' : ''} · {credits.length + corporateAdvances.length} deposit{credits.length + corporateAdvances.length !== 1 ? 's' : ''}
            </p>
          </div>
        </header>

        {/* ── Sub-stat strip ── */}
        <div className="grid grid-cols-2 gap-4">
          <div className="flex items-center gap-4 rounded-[20px] border border-emerald-400/20 bg-emerald-400/[0.06] px-5 py-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-400">
              <FileText className="h-[18px] w-[18px]" />
            </span>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Folio Credit Balances</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-white">{formatCurrency(totalRefundsOwed, currency)}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 rounded-[20px] border border-sky-400/20 bg-sky-400/[0.06] px-5 py-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-400/10 text-sky-400">
              <CreditCard className="h-[18px] w-[18px]" />
            </span>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Unapplied Deposits</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-white">{formatCurrency(totalUnappliedCredits, currency)}</p>
            </div>
          </div>
        </div>

        <div className="rounded-[20px] border border-sky-400/20 bg-sky-400/[0.05] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">Gateway Refunds in Progress</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Original-payment refunds are sent through the gateway automatically. Bank details are not required.
                These requests are shown as a control queue and are not added again to Total Liability because the underlying folio credit is already represented above.
              </p>
            </div>
            <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-1 text-[10px] font-bold text-sky-300">
              {gatewayRefunds.length} pending
            </span>
          </div>
          {gatewayRefunds.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-white/[0.06]">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-white/[0.06] bg-white/[0.03]">
                    {['Guest', 'Provider', 'Amount', 'Status', 'Requested'].map((heading) => (
                      <th key={heading} className="px-4 py-3 text-left text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {gatewayRefunds.map((refund) => (
                    <tr key={refund.id}>
                      <td className="px-4 py-3 text-sm font-semibold text-slate-200">
                        {refund.reservation?.primaryGuest ? `${refund.reservation.primaryGuest.firstName} ${refund.reservation.primaryGuest.lastName}` : 'Guest refund'}
                      </td>
                      <td className="px-4 py-3 text-xs uppercase text-slate-400">{refund.payment?.provider || 'Gateway'}</td>
                      <td className="px-4 py-3 text-sm font-bold tabular-nums text-sky-200">{formatCurrency(Number(refund.requestedAmount), refund.currency || currency)}</td>
                      <td className="px-4 py-3 text-xs font-bold uppercase text-amber-300">{String(refund.status).replaceAll('_', ' ')}</td>
                      <td className="px-4 py-3 text-xs tabular-nums text-slate-500">{format(new Date(refund.createdAt), 'dd MMM yyyy')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search folio credit, guest, corporate account, or payment method..."
            className="w-full rounded-2xl border border-white/[0.07] bg-[#04070f] py-2.5 pl-10 pr-4 text-xs text-white outline-none placeholder:text-slate-500 focus:border-indigo-400/50"
          />
        </div>

        {/* ── Two-panel grid ── */}
        <div className="grid gap-5 lg:grid-cols-2">

          {/* Folio Credit Balances */}
          <div className="overflow-hidden rounded-[20px] border border-white/[0.06]" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-slate-500" />
                <h2 className="text-sm font-bold text-white">Folio Credit Balances</h2>
              </div>
              <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                {formatCurrency(totalRefundsOwed, currency)}
              </span>
            </div>

            {filteredNegativeFolios.length === 0 ? (
              <EmptyState title="No Credit Folios" sub={negativeFolios.length === 0 ? 'No folios have negative balances.' : `No credit folios match "${searchQuery}".`} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr style={{ background: 'rgba(255,255,255,0.03)' }} className="border-b border-white/[0.06]">
                      {['Folio', 'Guest', 'Credit Balance', ''].map((h, i) => (
                        <th key={i} className={`px-5 py-3 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500 ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {filteredNegativeFolios.map((folio) => {
                      const name = folio.guest
                        ? `${folio.guest.firstName} ${folio.guest.lastName}`
                        : folio.corporateAccount?.name || 'Master Folio';
                      return (
                        <tr key={folio.id} className="group transition-colors hover:bg-white/[0.03]">
                          <td className="px-5 py-3.5 text-sm font-bold text-white">{folio.folioNumber}</td>
                          <td className="px-5 py-3.5 text-sm font-semibold text-slate-300">{name}</td>
                          <td className="px-5 py-3.5 text-right text-sm font-bold tabular-nums text-emerald-300">
                            {formatCurrency(Math.abs(Number(folio.balance)), currency)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setViewingFolioId(folio.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-indigo-300 transition-all hover:border-indigo-400/40 hover:bg-indigo-400/15 hover:text-indigo-200"
                            >
                              View <ChevronRight className="h-3 w-3" />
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

          {/* Unapplied Advance Deposits */}
          <div className="overflow-hidden rounded-[20px] border border-white/[0.06]" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
              <div className="flex items-center gap-2">
                <Banknote className="h-4 w-4 text-slate-500" />
                <h2 className="text-sm font-bold text-white">Unapplied Advance Deposits</h2>
              </div>
              <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-0.5 text-[10px] font-bold text-sky-300">
                {formatCurrency(totalUnappliedCredits, currency)}
              </span>
            </div>

            {filteredCredits.length === 0 && filteredAdvances.length === 0 ? (
              <EmptyState title="No Unused Deposits" sub={credits.length === 0 && corporateAdvances.length === 0 ? 'All deposits have been applied to folios.' : `No advance deposits match "${searchQuery}".`} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr style={{ background: 'rgba(255,255,255,0.03)' }} className="border-b border-white/[0.06]">
                      {['Method', 'Guest', 'Unapplied Amt', ''].map((h, i) => (
                        <th key={i} className={`px-5 py-3 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500 ${i >= 2 ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {filteredCredits.map((credit) => {
                      const name = credit.folio?.guest
                        ? `${credit.folio.guest.firstName} ${credit.folio.guest.lastName}`
                        : credit.folio?.corporateAccount?.name || 'Master Folio';
                      const folioId = credit.folio?.id;
                      return (
                        <tr key={credit.id} className="group transition-colors hover:bg-white/[0.03]">
                          <td className="px-5 py-3.5">
                            <p className="text-sm font-bold text-white">{credit.method}</p>
                            <p className="text-[10px] text-slate-500">{format(new Date(credit.businessDate), 'dd MMM yyyy')}</p>
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="text-sm font-semibold text-slate-300">{name}</p>
                            <p className="text-[10px] text-slate-500">{credit.folio?.folioNumber}</p>
                          </td>
                          <td className="px-5 py-3.5 text-right text-sm font-bold tabular-nums text-emerald-300">
                            {formatCurrency(Number(credit.remainingAmount), currency)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {folioId ? (
                              <button
                                type="button"
                                onClick={() => setViewingFolioId(folioId)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-indigo-300 transition-all hover:border-indigo-400/40 hover:bg-indigo-400/15 hover:text-indigo-200"
                              >
                                View Folio <ChevronRight className="h-3 w-3" />
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredAdvances.map((advance) => (
                      <tr key={advance.id} className="group transition-colors hover:bg-white/[0.03]">
                        <td className="px-5 py-3.5">
                          <p className="text-sm font-bold text-white">Corporate advance</p>
                          <p className="text-[10px] text-slate-500">{format(new Date(advance.createdAt), 'dd MMM yyyy')}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="text-sm font-semibold text-slate-300">{advance.account.name}</p>
                          <p className="text-[10px] text-slate-500">{advance.reference || advance.reason || 'Unapplied corporate advance'}</p>
                        </td>
                        <td className="px-5 py-3.5 text-right text-sm font-bold tabular-nums text-emerald-300">
                          {formatCurrency(Number(advance.remainingAmount), advance.account.currency || 'NGN')}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Link
                            href={`/night-audit/city-ledger/${advance.account.id}`}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-indigo-300 transition-all hover:border-indigo-400/40 hover:bg-indigo-400/15 hover:text-indigo-200"
                          >
                            View Ledger <ChevronRight className="h-3 w-3" />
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
        <DialogContent className="h-[90vh] w-[95vw] max-w-[1400px] overflow-y-auto rounded-2xl border-white/[0.08] bg-[#070b14] p-0 text-white shadow-[0_40px_120px_rgba(0,0,0,0.85)] sm:max-w-[1400px]">
          {viewingFolioId && <FolioDetailView folioId={viewingFolioId} onBack={() => setViewingFolioId(null)} readOnly={true} darkMode />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
