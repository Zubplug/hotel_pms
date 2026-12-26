'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { BedDouble, Download, ListTree, Loader2, ReceiptText, Search, TrendingUp, X } from 'lucide-react';
import { getNightAuditRoomCharges } from '@/lib/night-audit-actions';
import { formatCurrency } from '@/lib/utils';
import { useProperty } from '@/components/PropertyProvider';

interface RoomChargesDialogProps {
  businessDate: string | Date;
  auditId: string;
  currency?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showTrigger?: boolean;
}

interface RoomChargeItem {
  id?: string;
  roomNumber?: string;
  guestName?: string;
  description?: string;
  amount?: number | string;
}

export function RoomChargesDialog({
  businessDate,
  auditId,
  currency = 'NGN',
  open: controlledOpen,
  onOpenChange,
  showTrigger = true,
}: RoomChargesDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [charges, setCharges] = useState<RoomChargeItem[]>([]);
  const [search, setSearch] = useState('');
  const { propertyId } = useProperty();
  const activeKey = open && propertyId && auditId ? `${propertyId}:${auditId}` : null;
  const loading = Boolean(activeKey) && loadedKey !== activeKey;

  useEffect(() => {
    if (!activeKey || !propertyId) return;
    let cancelled = false;
    getNightAuditRoomCharges(propertyId, auditId)
      .then((rows) => {
        if (!cancelled) {
          setCharges(rows as RoomChargeItem[]);
          setSearch('');
        }
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setLoadedKey(activeKey);
      });
    return () => { cancelled = true; };
  }, [activeKey, propertyId, auditId]);

  const filteredCharges = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return charges;
    return charges.filter(
      (c) =>
        String(c.roomNumber || '').toLowerCase().includes(q) ||
        String(c.guestName || '').toLowerCase().includes(q) ||
        String(c.description || '').toLowerCase().includes(q)
    );
  }, [charges, search]);

  const totalAmount = charges.reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0);
  const filteredTotal = filteredCharges.reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0);
  const roomCount = new Set(charges.map((charge) => charge.roomNumber).filter(Boolean)).size;
  const averageCharge = charges.length ? totalAmount / charges.length : 0;
  const highestCharge = charges.reduce((highest, charge) => Math.max(highest, Number(charge.amount) || 0), 0);

  const setOpen = (nextOpen: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  const exportCsv = () => {
    if (!filteredCharges.length) return;
    const rows = [
      ['Room', 'Guest', 'Description', `Amount (${currency})`],
      ...filteredCharges.map((c) => [
        String(c.roomNumber || ''),
        String(c.guestName || ''),
        String(c.description || ''),
        String(Number(c.amount || 0).toFixed(2)),
      ]),
    ];
    const csv = rows.map((r) => r.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `room-charges-${new Date(businessDate).toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summaryStats = [
    { label: 'Rooms Billed', value: loading ? '—' : String(roomCount), sub: 'Unique occupied rooms', icon: BedDouble, iconBg: 'border-indigo-200 bg-indigo-50 text-indigo-600' },
    { label: 'Average Charge', value: loading ? '—' : formatCurrency(averageCharge, currency), sub: 'Per posted entry', icon: TrendingUp, iconBg: 'border-emerald-200 bg-emerald-50 text-emerald-600' },
    { label: 'Total Billed', value: loading ? '—' : formatCurrency(totalAmount, currency), sub: `Highest: ${loading ? '—' : formatCurrency(highestCharge, currency)}`, icon: ReceiptText, iconBg: 'border-violet-200 bg-violet-50 text-violet-600' },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {showTrigger && (
        <DialogTrigger className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50">
          <ListTree className="h-3.5 w-3.5" />
          View Analysis
        </DialogTrigger>
      )}

      <DialogContent
        showCloseButton={false}
        className="!h-[90dvh] !w-[calc(100vw-1rem)] !max-w-5xl overflow-hidden rounded-2xl border border-slate-200 !bg-white !p-0 text-slate-900 shadow-2xl sm:!w-[calc(100vw-2rem)]"
      >
        <div className="flex h-full flex-col overflow-hidden">
          <div className="shrink-0 border-b border-slate-200 bg-slate-50/70 px-6 py-4 sm:px-7">
            <DialogHeader>
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600">
                    <ReceiptText className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700">Audit Analysis</p>
                    <DialogTitle className="text-lg font-semibold tracking-tight text-slate-900">
                      Room Charges Billed
                    </DialogTitle>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {new Date(businessDate).toLocaleDateString(undefined, { dateStyle: 'full' })}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={exportCsv}
                    disabled={loading || !filteredCharges.length}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close room charges dialog"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-slate-200 px-6 py-4 sm:grid-cols-3 sm:px-7">
            {summaryStats.map(({ label, value, sub, icon: Icon, iconBg }) => (
              <div key={label} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${iconBg}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
                  <p className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900">{value}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">{sub}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 px-6 pt-3 sm:px-7">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search room, guest, or description…"
                className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-slate-900"
              />
            </div>
            <span className="text-xs text-slate-500">
              {filteredCharges.length} of {charges.length} entries
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pb-5 pt-3 sm:px-7">
            <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white">
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200 bg-slate-50 hover:bg-slate-50">
                    <TableHead className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Room</TableHead>
                    <TableHead className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Guest</TableHead>
                    <TableHead className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Description</TableHead>
                    <TableHead className="text-right text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={4} className="h-32 text-center">
                        <Loader2 className="mx-auto h-6 w-6 animate-spin text-indigo-600" />
                      </TableCell>
                    </TableRow>
                  ) : filteredCharges.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="h-32 text-center text-sm text-slate-500">
                        {charges.length ? 'No entries match your search.' : 'No room charges found for this audit.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredCharges.map((charge) => (
                      <TableRow key={charge.id} className="border-slate-100 hover:bg-slate-50/80">
                        <TableCell>
                          <span className="inline-flex items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                            {charge.roomNumber}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm font-medium text-slate-800">{charge.guestName}</TableCell>
                        <TableCell className="text-sm text-slate-600">{charge.description}</TableCell>
                        <TableCell className="text-right font-mono text-sm font-bold tabular-nums text-slate-900">
                          {formatCurrency(Number(charge.amount || 0), currency)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
                {!loading && filteredCharges.length > 0 && (
                  <TableFooter>
                    <TableRow className="border-slate-200 bg-indigo-50/60">
                      <TableCell colSpan={3} className="text-right text-[10.5px] font-semibold uppercase tracking-[0.14em] text-indigo-800">
                        {search ? 'Filtered Total' : 'Total Billed'}
                      </TableCell>
                      <TableCell className="text-right font-mono text-base font-bold tabular-nums text-slate-900">
                        {formatCurrency(filteredTotal, currency)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
