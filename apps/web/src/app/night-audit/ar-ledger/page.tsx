'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { Wallet, ChevronRight, FileText, CheckCircle2, Loader2, Search } from 'lucide-react';
import { getAccountsReceivable } from '@/lib/night-audit-actions';
import { formatCurrency } from '@/lib/utils';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { FolioDetailView } from '@/components/finance/FolioDetailView';

const PAGE_BG = { background: 'linear-gradient(160deg, #060b18 0%, #080e1f 60%, #0a0c22 100%)' };

interface ArFolioItem {
  id: string;
  folioNumber?: string;
  type?: string;
  balance?: number | string | { toString(): string };
  guest?: { firstName?: string; lastName?: string } | null;
  corporateAccount?: { name?: string } | null;
  reservation?: { reservationRooms?: Array<{ room?: { number?: string } }> } | null;
}

export default function AccountsReceivableLedgerPage() {
  const { propertyId } = useProperty();
  const [viewingFolioId, setViewingFolioId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['night-audit', 'ar-ledger', propertyId],
    queryFn: () => getAccountsReceivable(propertyId),
    enabled: !!propertyId,
    refetchInterval: 60000,
  });

  if (isLoading) return (
    <div className="flex min-h-[60vh] items-center justify-center" style={PAGE_BG}>
      <Loader2 className="h-8 w-8 animate-spin text-[#E5C17B]" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-full px-5 pb-12 pt-8" style={PAGE_BG}>
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] p-5 text-sm text-rose-300">
        Failed to load Accounts Receivable. Please try again.
      </div>
    </div>
  );

  const folios: ArFolioItem[] = (data?.folios || []) as unknown as ArFolioItem[];
  const currency = data?.currency || 'NGN';
  const totalOutstanding = folios.reduce((sum: number, f) => sum + Number(f.balance || 0), 0);
  const q = searchQuery.trim().toLowerCase();
  const filteredFolios = !q
    ? folios
    : folios.filter((folio) => {
        const name = folio.guest
          ? `${folio.guest.firstName} ${folio.guest.lastName}`
          : folio.corporateAccount?.name || 'Master Folio';
        const roomNumber = folio.reservation?.reservationRooms?.[0]?.room?.number || '';
        return (
          String(folio.folioNumber || '').toLowerCase().includes(q) ||
          name.toLowerCase().includes(q) ||
          String(roomNumber).toLowerCase().includes(q)
        );
      });

  return (
    <div className="min-h-full px-4 pb-16 pt-6 sm:px-6 sm:pt-8 md:px-8" style={PAGE_BG}>
      <div className="mx-auto max-w-[1540px] space-y-6">

        {/* ── Header ── */}
        <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E5C17B]" />
              Night Audit / Ledgers
            </div>
            <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              <span
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-amber-400/25"
                style={{ background: 'linear-gradient(135deg,rgba(245,158,11,0.2),rgba(217,119,6,0.12))', boxShadow: '0 0 24px rgba(245,158,11,0.15)' }}
              >
                <Wallet className="h-5 w-5 text-amber-300" />
              </span>
              Accounts Receivable
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              Outstanding guest folios only. City-ledger receivables are controlled separately.
            </p>
          </div>

          {/* Total hero */}
          <div className="flex flex-col items-end rounded-[20px] border border-amber-400/20 bg-amber-400/[0.07] px-6 py-4">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Total Outstanding</p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-amber-300">{formatCurrency(totalOutstanding, currency)}</p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {folios.length} open folio{folios.length !== 1 ? 's' : ''}
            </p>
          </div>
        </header>

        {/* ── Table card ── */}
        <div className="overflow-hidden rounded-[20px] border border-white/[0.06]" style={{ background: 'rgba(255,255,255,0.025)' }}>
          <div className="flex flex-col justify-between gap-3 border-b border-white/[0.06] px-5 py-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-bold text-white">
                {filteredFolios.length} Outstanding Folio{filteredFolios.length !== 1 ? 's' : ''}
              </h2>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search folio, guest, room..."
                className="w-full rounded-xl border border-white/[0.08] bg-[#14161D] py-2 pl-10 pr-4 text-xs text-[#F8F6F0] outline-none placeholder:text-zinc-500 focus:border-[#E5C17B]/55"
              />
            </div>
          </div>

          {filteredFolios.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-400">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h3 className="text-sm font-bold text-white">
                {folios.length === 0 ? 'No Outstanding Balances' : 'No Matching Folios'}
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {folios.length === 0 ? 'All guests have settled their accounts.' : `No receivable folios match "${searchQuery}".`}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr style={{ background: 'rgba(255,255,255,0.03)' }} className="border-b border-white/[0.06]">
                    {['Folio', 'Guest / Corporate', 'Room', 'Balance Due', ''].map((h, i) => (
                      <th
                        key={i}
                        className={`px-5 py-3 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500 ${i >= 3 ? 'text-right' : 'text-left'}`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredFolios.map((folio) => {
                    const name = folio.guest
                      ? `${folio.guest.firstName} ${folio.guest.lastName}`
                      : folio.corporateAccount?.name || 'Master Folio';
                    const roomNumber = folio.reservation?.reservationRooms?.[0]?.room?.number || 'N/A';
                    return (
                      <tr key={folio.id} className="group transition-colors hover:bg-white/[0.03]">
                        <td className="px-5 py-4">
                          <p className="text-sm font-bold text-white">{folio.folioNumber}</p>
                          <p className="mt-0.5 text-[10px] text-slate-500">{folio.type}</p>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white"
                              style={{ background: 'linear-gradient(135deg,#f59e0b,#d97706)' }}
                            >
                              {name.substring(0, 2).toUpperCase()}
                            </div>
                            <span className="text-sm font-semibold text-slate-200">{name}</span>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <span className="inline-flex items-center rounded-lg border border-white/[0.07] bg-white/[0.04] px-2 py-0.5 text-xs font-bold text-slate-300">
                            {roomNumber}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <span className="inline-flex items-center rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-sm font-bold tabular-nums text-amber-300">
                            {formatCurrency(Number(folio.balance), currency)}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setViewingFolioId(folio.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-[#E5C17B] transition-all hover:border-[#E5C17B]/40 hover:bg-[#E5C17B]/12 hover:text-[#F6DFB0]"
                          >
                            View Folio
                            <ChevronRight className="h-3 w-3" />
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
      </div>

      <Dialog open={!!viewingFolioId} onOpenChange={(open) => !open && setViewingFolioId(null)}>
        <DialogContent className="h-[90vh] w-[95vw] max-w-[1400px] overflow-y-auto rounded-2xl border-white/[0.08] bg-[#0D0E12] p-0 text-[#F8F6F0] shadow-[0_40px_120px_rgba(0,0,0,0.85)] sm:max-w-[1400px]">
          {viewingFolioId && <FolioDetailView folioId={viewingFolioId} onBack={() => setViewingFolioId(null)} readOnly={true} darkMode />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
