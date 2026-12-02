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
    return () => {
      cancelled = true;
    };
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
    const csv = rows
      .map((r) => r.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `room-charges-${new Date(businessDate).toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summaryStats = [
    {
      label: 'Rooms Billed',
      value: loading ? '—' : String(roomCount),
      sub: 'Unique occupied rooms',
      icon: BedDouble,
      accent: 'border-indigo-400/25 bg-indigo-400/10 text-indigo-300',
      iconBg: 'border-indigo-400/20 bg-indigo-400/10 text-indigo-400',
    },
    {
      label: 'Average Charge',
      value: loading ? '—' : formatCurrency(averageCharge, currency),
      sub: 'Per posted entry',
      icon: TrendingUp,
      accent: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
      iconBg: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-400',
    },
    {
      label: 'Total Billed',
      value: loading ? '—' : formatCurrency(totalAmount, currency),
      sub: `Highest: ${loading ? '—' : formatCurrency(highestCharge, currency)}`,
      icon: ReceiptText,
      accent: 'border-violet-400/25 bg-violet-400/10 text-violet-300',
      iconBg: 'border-violet-400/20 bg-violet-400/10 text-violet-400',
    },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {showTrigger && (
        <DialogTrigger className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs font-bold text-indigo-300 transition-all hover:border-indigo-400/30 hover:bg-indigo-400/10">
          <ListTree className="h-3 w-3" />
          View Analysis
        </DialogTrigger>
      )}

      <DialogContent
        showCloseButton={false}
        className="!h-[90vh] !w-[calc(100vw-2rem)] !max-w-5xl overflow-hidden border-white/[0.08] p-0 shadow-2xl"
        style={{ background: '#07090f', borderRadius: '24px' }}
      >
        <div className="flex h-full flex-col overflow-hidden">
          <div
            className="relative shrink-0 overflow-hidden px-6 py-5 sm:px-8"
            style={{
              background: 'linear-gradient(135deg, rgba(99,102,241,0.14) 0%, rgba(124,58,237,0.08) 100%)',
              borderBottom: '1px solid rgba(255,255,255,0.07)',
            }}
          >
            <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-indigo-500/15 blur-3xl" />

            <DialogHeader className="relative">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-2xl border border-indigo-400/25 text-indigo-300"
                    style={{ background: 'rgba(99,102,241,0.12)', boxShadow: '0 0 24px rgba(99,102,241,0.2)' }}
                  >
                    <ReceiptText className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-indigo-400/70">Audit Analysis</p>
                    <DialogTitle className="mt-0.5 text-xl font-bold tracking-tight text-white">
                      Room Charges Billed
                    </DialogTitle>
                    <p className="mt-0.5 text-sm text-slate-400">
                      {new Date(businessDate).toLocaleDateString(undefined, { dateStyle: 'full' })}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={exportCsv}
                    disabled={loading || !filteredCharges.length}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09] disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close room charges dialog"
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="grid shrink-0 grid-cols-1 gap-3 px-6 py-4 sm:grid-cols-3 sm:px-8" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            {summaryStats.map(({ label, value, sub, icon: Icon, accent, iconBg }) => (
              <div key={label} className={`flex items-start gap-3 rounded-2xl border p-4 ${accent}`}>
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${iconBg}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-400">{label}</p>
                  <p className="mt-0.5 text-base font-bold text-white tabular-nums">{value}</p>
                  <p className="mt-0.5 truncate text-[10px] text-slate-400">{sub}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 px-6 pt-3 sm:px-8">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search room, guest, or description…"
                className="h-9 w-full rounded-xl border border-white/[0.08] bg-white/[0.03] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-indigo-400/50"
              />
            </div>
            <span className="text-xs text-slate-500">
              {filteredCharges.length} of {charges.length} entries
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pb-5 pt-3 sm:px-8">
            <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-white/[0.07]" style={{ background: 'rgba(255,255,255,0.025)' }}>
              <Table>
                <TableHeader>
                  <TableRow className="border-white/[0.07] hover:bg-transparent" style={{ background: 'rgba(255,255,255,0.04)' }}>
                    <TableHead className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Room</TableHead>
                    <TableHead className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Guest</TableHead>
                    <TableHead className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Description</TableHead>
                    <TableHead className="text-right text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow className="border-white/[0.05] hover:bg-white/[0.02]">
                      <TableCell colSpan={4} className="h-32 text-center">
                        <Loader2 className="mx-auto h-6 w-6 animate-spin text-indigo-400" />
                      </TableCell>
                    </TableRow>
                  ) : filteredCharges.length === 0 ? (
                    <TableRow className="border-white/[0.05] hover:bg-white/[0.02]">
                      <TableCell colSpan={4} className="h-32 text-center text-sm text-slate-500">
                        {charges.length ? 'No entries match your search.' : 'No room charges found for this audit.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredCharges.map((charge) => (
                      <TableRow key={charge.id} className="border-white/[0.05] transition-colors hover:bg-white/[0.03]">
                        <TableCell>
                          <span className="inline-flex items-center rounded-lg border border-indigo-400/20 bg-indigo-400/10 px-2 py-0.5 text-xs font-bold text-indigo-300">
                            {charge.roomNumber}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm font-medium text-slate-200">{charge.guestName}</TableCell>
                        <TableCell className="text-sm text-slate-400">{charge.description}</TableCell>
                        <TableCell className="text-right text-sm font-bold text-white tabular-nums">
                          {formatCurrency(Number(charge.amount || 0), currency)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
                {!loading && filteredCharges.length > 0 && (
                  <TableFooter>
                    <TableRow className="border-white/[0.07]" style={{ background: 'rgba(99,102,241,0.08)' }}>
                      <TableCell colSpan={3} className="text-right text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300">
                        {search ? 'Filtered Total' : 'Total Billed'}
                      </TableCell>
                      <TableCell className="text-right text-base font-bold text-white tabular-nums">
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
