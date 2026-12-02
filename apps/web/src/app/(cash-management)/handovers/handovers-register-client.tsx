'use client';

import { useMemo, useState } from 'react';
import {
  CashEmptyState,
  CashPanel,
  CashStatusBadge,
  formatTreasuryMoney,
} from '@/components/cash-management/cash-treasury-ui';
import { ReceiveHandoverButton } from './receive-handover-button';
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  Eye,
  Search,
  UserCheck,
  WalletCards,
} from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  CASH_DIALOG_CLASS,
  CashModalCallout,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { cn } from '@/lib/utils';

export type HandoverRowItem = {
  id: string;
  handoverReference: string;
  propertyName: string;
  amount: number;
  status: string;
  handedOverBy: string;
  receivedBy: string | null;
  handedOverAt: string;
  posSessionCount: number;
  frontdeskSessionCount: number;
  paymentBreakdown: Record<string, { amount?: number; count?: number }>;
};

export function HandoversRegisterClient({
  handovers,
}: {
  handovers: HandoverRowItem[];
}) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'COMPLETED'>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<HandoverRowItem | null>(null);

  const counts = useMemo(() => {
    const pending = handovers.filter((h) => h.status === 'PENDING').length;
    const completed = handovers.filter((h) => h.status === 'COMPLETED').length;
    return { all: handovers.length, pending, completed };
  }, [handovers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return handovers.filter((h) => {
      if (statusFilter !== 'ALL' && h.status !== statusFilter) return false;
      if (!q) return true;
      return (
        h.handoverReference.toLowerCase().includes(q) ||
        h.propertyName.toLowerCase().includes(q) ||
        h.handedOverBy.toLowerCase().includes(q) ||
        (h.receivedBy && h.receivedBy.toLowerCase().includes(q))
      );
    });
  }, [handovers, statusFilter, search]);

  return (
    <>
      <CashPanel
        eyebrow="Custody Ledger"
        title="Custody Transfer Register"
        subtitle="Audit every POS and Front Desk cash transfer moving into General Cashier safe custody."
        icon={<ArrowLeftRight className="h-4 w-4" />}
        tone="indigo"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#070d1b] p-1">
              {(
                [
                  { id: 'ALL', label: 'All', count: counts.all },
                  { id: 'PENDING', label: 'Pending', count: counts.pending },
                  { id: 'COMPLETED', label: 'Completed', count: counts.completed },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                    statusFilter === tab.id
                      ? 'bg-[#E5C17B] text-[#09090B] font-bold shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.2 text-[10px] tabular-nums',
                      statusFilter === tab.id ? 'bg-white/20 text-white' : 'bg-white/[0.07] text-slate-400'
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search reference, staff…"
                className="h-9 w-52 rounded-xl border border-white/[0.1] bg-[#09090B] pl-8 pr-3 text-xs text-[#F8F6F0] placeholder:text-zinc-500 focus:border-[#E5C17B]/55 focus:outline-none"
              />
            </div>
          </div>
        }
      >
        {filtered.length === 0 ? (
          <CashEmptyState
            icon={<ArrowLeftRight className="h-6 w-6" />}
            title={handovers.length === 0 ? 'No handovers recorded yet' : 'No matching handovers'}
            description={
              handovers.length === 0
                ? 'Approved POS and Front Desk shifts transferred to the General Cashier will appear here.'
                : 'Adjust your status filter or search query to inspect other custody records.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] bg-white/[0.02]">
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Reference
                  </th>
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Property
                  </th>
                  <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Cash & Breakdown
                  </th>
                  <th className="px-6 py-3.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Status
                  </th>
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Handed Over By
                  </th>
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Received By
                  </th>
                  <th className="px-6 py-3.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Shifts
                  </th>
                  <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Date
                  </th>
                  <th className="sticky right-0 border-l border-white/[0.07] bg-[#111216] px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-400">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filtered.map((h) => {
                  const totalSessions = h.posSessionCount + h.frontdeskSessionCount;
                  return (
                    <tr
                      key={h.id}
                      className="group transition-colors hover:bg-white/[0.03]"
                    >
                      <td className="px-6 py-4">
                        <span className="font-mono text-xs font-semibold text-[#F3DDA8]">
                          {h.handoverReference}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-300">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
                          <Building2 className="h-3.5 w-3.5 text-slate-500" />
                          {h.propertyName}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <p className="font-bold text-white tabular-nums">
                          {formatTreasuryMoney(h.amount)}
                        </p>
                        {Object.keys(h.paymentBreakdown).length > 0 && (
                          <div className="mt-1.5 flex flex-wrap justify-end gap-1">
                            {Object.entries(h.paymentBreakdown).map(([method, val]) => (
                              <span
                                key={method}
                                className="rounded-md border border-white/[0.07] bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-slate-400 tabular-nums"
                              >
                                {method.replace(/_/g, ' ')} {formatTreasuryMoney(val.amount || 0, 'NGN', 0)}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <CashStatusBadge status={h.status === 'PENDING' ? 'PENDING_RECEIPT' : h.status} />
                      </td>
                      <td className="px-6 py-4 text-xs font-medium text-slate-200">
                        {h.handedOverBy}
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-300">
                        {h.receivedBy ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-300">
                            <UserCheck className="h-3.5 w-3.5" />
                            {h.receivedBy}
                          </span>
                        ) : (
                          <span className="text-slate-500">Awaiting custody</span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] px-2 text-xs font-bold text-slate-200 tabular-nums">
                          {totalSessions}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right text-xs text-slate-400 whitespace-nowrap tabular-nums">
                        {new Date(h.handedOverAt).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="sticky right-0 border-l border-white/[0.07] bg-[#111216] px-6 py-4 text-right shadow-[-6px_0_14px_rgba(0,0,0,0.45)] group-hover:bg-[#171922]">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setSelected(h)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.1] hover:text-white"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </button>
                          <ReceiveHandoverButton
                            handoverId={h.id}
                            currentStatus={h.status}
                            handoverReference={h.handoverReference}
                            amountLabel={formatTreasuryMoney(h.amount)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CashPanel>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-lg')}>
          {selected && (
            <>
              <CashModalHeader
                icon={<Banknote className="h-5 w-5" />}
                eyebrow="Custody Record"
                title={selected.handoverReference}
                subtitle={`${selected.propertyName} · ${new Date(selected.handedOverAt).toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`}
                tone={selected.status === 'COMPLETED' ? 'emerald' : 'amber'}
                onClose={() => setSelected(null)}
              />
              <div className="space-y-4 px-6 py-5">
                <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      Custody Amount
                    </p>
                    <p className="mt-1 text-2xl font-black text-white tabular-nums">
                      {formatTreasuryMoney(selected.amount)}
                    </p>
                  </div>
                  <CashStatusBadge status={selected.status === 'PENDING' ? 'PENDING_RECEIPT' : selected.status} />
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Handed Over By
                    </p>
                    <p className="mt-1 font-semibold text-white">{selected.handedOverBy}</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Received By
                    </p>
                    <p className="mt-1 font-semibold text-white">
                      {selected.receivedBy || 'Awaiting confirmation'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      POS Sessions
                    </p>
                    <p className="mt-1 font-semibold text-white tabular-nums">
                      {selected.posSessionCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Front Desk Sessions
                    </p>
                    <p className="mt-1 font-semibold text-white tabular-nums">
                      {selected.frontdeskSessionCount}
                    </p>
                  </div>
                </div>

                {Object.keys(selected.paymentBreakdown).length > 0 && (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
                    <div className="mb-2.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E5C17B]">
                      <WalletCards className="h-3.5 w-3.5" />
                      Tender Breakdown
                    </div>
                    <div className="space-y-2">
                      {Object.entries(selected.paymentBreakdown).map(([method, val]) => (
                        <div key={method} className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">{method.replace(/_/g, ' ')}</span>
                          <span className="font-semibold text-white tabular-nums">
                            {formatTreasuryMoney(val.amount || 0)}
                            {typeof val.count === 'number' ? ` (${val.count})` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selected.status === 'PENDING' && (
                  <CashModalCallout tone="warning">
                    This handover is still awaiting General Cashier physical count & custody sign-off.
                  </CashModalCallout>
                )}
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white"
                >
                  Close
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
