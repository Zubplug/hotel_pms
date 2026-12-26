'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { Wallet, ChevronRight, FileText, CheckCircle2, Loader2, Search } from 'lucide-react';
import { getAccountsReceivable } from '@/lib/night-audit-actions';
import { formatCurrency } from '@/lib/utils';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { FolioDetailView } from '@/components/finance/FolioDetailView';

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
    <div className="flex min-h-[60vh] items-center justify-center bg-[#f6f7f9]">
      <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
    </div>
  );

  if (error || !data) return (
    <div className="min-h-full bg-[#f6f7f9] px-5 pb-12 pt-8">
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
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
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-6">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Night Audit · Ledgers
            </p>
            <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                <Wallet className="h-5 w-5" />
              </span>
              Accounts Receivable
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Outstanding guest folios only. City-ledger receivables are controlled separately.
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-6 py-4 text-left lg:text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-800">Total Outstanding</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-900">{formatCurrency(totalOutstanding, currency)}</p>
            <p className="mt-0.5 text-xs text-amber-800/80">
              {folios.length} open folio{folios.length !== 1 ? 's' : ''}
            </p>
          </div>
        </header>

        <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-200/80 bg-slate-50/50 px-5 py-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-slate-900">
                {filteredFolios.length} Outstanding Folio{filteredFolios.length !== 1 ? 's' : ''}
              </h2>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search folio, guest, room..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-4 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          {filteredFolios.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">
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
                  <tr className="border-b border-slate-200 bg-slate-50/70">
                    {['Folio', 'Guest / Corporate', 'Room', 'Balance Due', ''].map((h, i) => (
                      <th
                        key={i}
                        className={`px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${i >= 3 ? 'text-right' : 'text-left'}`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFolios.map((folio) => {
                    const name = folio.guest
                      ? `${folio.guest.firstName} ${folio.guest.lastName}`
                      : folio.corporateAccount?.name || 'Master Folio';
                    const roomNumber = folio.reservation?.reservationRooms?.[0]?.room?.number || 'N/A';
                    return (
                      <tr key={folio.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3.5">
                          <p className="font-mono text-sm font-semibold text-slate-900">{folio.folioNumber}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{folio.type}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-[11px] font-bold text-amber-800">
                              {name.substring(0, 2).toUpperCase()}
                            </div>
                            <span className="text-sm font-medium text-slate-800">{name}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700">
                            {roomNumber}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono text-sm font-bold tabular-nums text-amber-900">
                            {formatCurrency(Number(folio.balance), currency)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => setViewingFolioId(folio.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 hover:text-slate-900"
                          >
                            View Folio
                            <ChevronRight className="h-3.5 w-3.5" />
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
        <DialogContent className="h-[90dvh] w-[95vw] max-w-[1400px] overflow-y-auto rounded-2xl border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-w-[1400px]">
          {viewingFolioId && <FolioDetailView folioId={viewingFolioId} onBack={() => setViewingFolioId(null)} readOnly={true} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
