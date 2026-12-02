'use client';

import { useMemo, useState } from 'react';
import {
  CashEmptyState,
  CashPanel,
  CashStatusBadge,
  formatTreasuryMoney,
} from '@/components/cash-management/cash-treasury-ui';
import { DepositActionButton } from './deposit-action-button';
import {
  AlertTriangle,
  Building2,
  Eye,
  Landmark,
  Search,
} from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  CASH_DIALOG_CLASS,
  CashModalCallout,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { cn } from '@/lib/utils';

export type DepositRowItem = {
  id: string;
  depositReference: string;
  propertyId: string;
  propertyName: string;
  bankName: string | null;
  bankAccount: string | null;
  expectedAmount: number;
  difference: number | null;
  status: string;
  allocationCount: number;
  createdAt: string;
};

type FilterKey = 'ALL' | 'PENDING_HANDOVER' | 'DEPOSITED' | 'RECONCILED' | 'EXCEPTION';

export function DepositsRegisterClient({
  deposits,
}: {
  deposits: DepositRowItem[];
}) {
  const [statusFilter, setStatusFilter] = useState<FilterKey>('ALL');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<DepositRowItem | null>(null);

  const counts = useMemo(
    () => ({
      ALL: deposits.length,
      PENDING_HANDOVER: deposits.filter((d) => d.status === 'PENDING_HANDOVER').length,
      DEPOSITED: deposits.filter((d) => d.status === 'DEPOSITED').length,
      RECONCILED: deposits.filter((d) => d.status === 'RECONCILED').length,
      EXCEPTION: deposits.filter((d) => d.status === 'EXCEPTION').length,
    }),
    [deposits]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deposits.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.depositReference.toLowerCase().includes(q) ||
        d.propertyName.toLowerCase().includes(q) ||
        (d.bankName && d.bankName.toLowerCase().includes(q)) ||
        (d.bankAccount && d.bankAccount.toLowerCase().includes(q))
      );
    });
  }, [deposits, statusFilter, search]);

  return (
    <>
      <CashPanel
        eyebrow="Banking Ledger"
        title="Bank Deposit Register"
        subtitle="Track bank submission batches, statement confirmations, and variance exceptions."
        icon={<Landmark className="h-4 w-4" />}
        tone="emerald"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap rounded-xl border border-white/[0.08] bg-[#070d1b] p-1">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'PENDING_HANDOVER', label: 'Awaiting Bank' },
                  { id: 'DEPOSITED', label: 'Deposited' },
                  { id: 'RECONCILED', label: 'Reconciled' },
                  { id: 'EXCEPTION', label: 'Exceptions' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                    statusFilter === tab.id
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[10px] tabular-nums',
                      statusFilter === tab.id
                        ? 'bg-white/20 text-white'
                        : 'bg-white/[0.07] text-slate-400'
                    )}
                  >
                    {counts[tab.id]}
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
                placeholder="Search reference, bank…"
                className="h-9 w-52 rounded-xl border border-white/[0.1] bg-[#070d1b] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/50 focus:outline-none"
              />
            </div>
          </div>
        }
      >
        {filtered.length === 0 ? (
          <CashEmptyState
            icon={<Landmark className="h-6 w-6" />}
            title={deposits.length === 0 ? 'No bank deposits yet' : 'No matching deposits'}
            description={
              deposits.length === 0
                ? 'Received cash handovers automatically stage pending bank deposit batches here.'
                : 'Change your status tab or search term to inspect other deposit batches.'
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
                  <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Destination Bank
                  </th>
                  <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Expected
                  </th>
                  <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Variance
                  </th>
                  <th className="px-6 py-3.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Status
                  </th>
                  <th className="px-6 py-3.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Shifts
                  </th>
                  <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Created
                  </th>
                  <th className="sticky right-0 border-l border-white/[0.07] bg-[#0b1324] px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filtered.map((d) => {
                  const diff = d.difference;
                  return (
                    <tr key={d.id} className="group transition-colors hover:bg-white/[0.03]">
                      <td className="px-6 py-4 font-mono text-xs font-semibold text-emerald-200">
                        {d.depositReference}
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
                          <Building2 className="h-3.5 w-3.5 text-slate-500" />
                          {d.propertyName}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-300">
                        {d.bankName || d.bankAccount ? (
                          <span>
                            <strong className="text-white">{d.bankName || 'Bank'}</strong>
                            <span className="text-slate-500"> · </span>
                            <span className="font-mono text-slate-300">
                              {d.bankAccount || 'Account pending'}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                            Assign on submission
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right font-bold text-white tabular-nums">
                        {formatTreasuryMoney(d.expectedAmount)}
                      </td>
                      <td
                        className={cn(
                          'px-6 py-4 text-right font-semibold tabular-nums',
                          diff === null
                            ? 'text-slate-500'
                            : diff < 0
                            ? 'text-rose-300'
                            : diff > 0
                            ? 'text-cyan-300'
                            : 'text-emerald-300'
                        )}
                      >
                        {diff !== null ? formatTreasuryMoney(diff) : '—'}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <CashStatusBadge
                          status={d.status}
                          label={
                            d.status === 'PENDING_HANDOVER'
                              ? 'Awaiting Submission'
                              : undefined
                          }
                        />
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] px-2 text-xs font-bold text-slate-200 tabular-nums">
                          {d.allocationCount}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right text-xs text-slate-400 whitespace-nowrap tabular-nums">
                        {new Date(d.createdAt).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="sticky right-0 border-l border-white/[0.07] bg-[#0b1324] px-6 py-4 text-right shadow-[-6px_0_14px_rgba(2,6,23,0.45)] group-hover:bg-[#0f192d]">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setSelected(d)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.1] hover:text-white"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </button>
                          <DepositActionButton
                            depositId={d.id}
                            propertyId={d.propertyId}
                            currentStatus={d.status}
                            depositReference={d.depositReference}
                            expectedAmount={d.expectedAmount}
                            allowSubmit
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
                icon={<Landmark className="h-5 w-5" />}
                eyebrow="Deposit Batch Record"
                title={selected.depositReference}
                subtitle={`${selected.propertyName} · Created ${new Date(selected.createdAt).toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`}
                tone={
                  selected.status === 'EXCEPTION'
                    ? 'rose'
                    : selected.status === 'RECONCILED'
                    ? 'emerald'
                    : 'indigo'
                }
                onClose={() => setSelected(null)}
              />
              <div className="space-y-4 px-6 py-5">
                <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      Expected Deposit Value
                    </p>
                    <p className="mt-1 text-2xl font-black text-white tabular-nums">
                      {formatTreasuryMoney(selected.expectedAmount)}
                    </p>
                  </div>
                  <CashStatusBadge
                    status={selected.status}
                    label={
                      selected.status === 'PENDING_HANDOVER'
                        ? 'Awaiting Submission'
                        : undefined
                    }
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Bank & Account
                    </p>
                    <p className="mt-1 font-semibold text-white">
                      {selected.bankName || 'Unassigned'}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {selected.bankAccount || 'Assigned at submission'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Reconciliation Difference
                    </p>
                    <p
                      className={cn(
                        'mt-1 text-base font-bold tabular-nums',
                        selected.difference === null
                          ? 'text-slate-400'
                          : selected.difference < 0
                          ? 'text-rose-300'
                          : selected.difference > 0
                          ? 'text-cyan-300'
                          : 'text-emerald-300'
                      )}
                    >
                      {selected.difference !== null
                        ? formatTreasuryMoney(selected.difference)
                        : 'Pending bank statement'}
                    </p>
                  </div>
                </div>

                {selected.status === 'EXCEPTION' && (
                  <CashModalCallout
                    tone="danger"
                    icon={<AlertTriangle className="h-4 w-4 text-rose-300" />}
                    title="Reconciliation Exception Active"
                  >
                    Bank-confirmed amount differs from expected cash total. Audit review is required before exception clearance.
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
