'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { formatCurrency, cn } from '@/lib/utils';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  DatabaseZap,
  FileWarning,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Timer,
  WalletCards,
} from 'lucide-react';
import { format } from 'date-fns';
import {
  RequestResolutionModal,
  type TransactionExceptionItem,
} from '@/components/cash-management/request-resolution-modal';
import { ApproveResolutionModal } from '@/components/cash-management/approve-resolution-modal';
import {
  CashEmptyState,
  CashHeroHeader,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
} from '@/components/cash-management/cash-treasury-ui';

const statusLabel: Record<string, string> = {
  OPEN: 'Open',
  REJECTED: 'Returned',
  PENDING_APPROVAL: 'Awaiting Approval',
  APPROVED: 'Resolved',
};

export default function TransactionExceptionsPage() {
  const { propertyId } = useProperty();
  const { data: session } = useLodgeCoreSession();
  const userRole = String((session?.user as { role?: string } | undefined)?.role || '');
  const [activeTab, setActiveTab] = useState<'OPEN' | 'PENDING_APPROVAL' | 'APPROVED'>('OPEN');
  const [search, setSearch] = useState('');
  const [selectedException, setSelectedException] = useState<TransactionExceptionItem | null>(
    null
  );
  const [modal, setModal] = useState<'request' | 'approve' | null>(null);
  const [referenceNow] = useState(() => Date.now());
  const canApprove = ['MANAGER', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN'].includes(userRole);

  const { data, error, isLoading, isFetching, refetch } = useQuery<{
    data: TransactionExceptionItem[];
  }>({
    queryKey: ['transaction-exceptions', propertyId],
    queryFn: async () => {
      if (!propertyId) return { data: [] };
      const res = await fetch(
        `/api/v1/cash-management/transaction-exceptions?propertyId=${propertyId}`
      );
      if (!res.ok) throw new Error('Failed to fetch exceptions');
      return res.json();
    },
    enabled: !!propertyId,
  });

  const exceptions = useMemo(() => data?.data || [], [data]);
  const open = useMemo(
    () => exceptions.filter((e) => e.status === 'OPEN' || e.status === 'REJECTED'),
    [exceptions]
  );
  const pending = useMemo(
    () => exceptions.filter((e) => e.status === 'PENDING_APPROVAL'),
    [exceptions]
  );
  const resolved = useMemo(
    () => exceptions.filter((e) => e.status === 'APPROVED'),
    [exceptions]
  );

  const displayList = useMemo(() => {
    const base =
      activeTab === 'OPEN' ? open : activeTab === 'PENDING_APPROVAL' ? pending : resolved;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((exc) => {
      const tx = exc.payment || exc.posPayment;
      const haystack = `${exc.questionReason || ''} ${tx?.reference || ''} ${
        tx?.providerRef || ''
      } ${tx?.method || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [activeTab, open, pending, resolved, search]);

  if (!propertyId) return null;

  const exposure = exceptions
    .filter((e) => e.status !== 'APPROVED')
    .reduce((sum, e) => sum + Number((e.payment || e.posPayment)?.amount || 0), 0);

  const frontDeskCount = exceptions.filter((e) => Boolean(e.payment)).length;
  const posCount = exceptions.filter((e) => !e.payment).length;

  const ageing = {
    fresh: exceptions.filter(
      (e) => referenceNow - new Date(e.questionedAt).getTime() <= 86_400_000
    ).length,
    watch: exceptions.filter((e) => {
      const age = referenceNow - new Date(e.questionedAt).getTime();
      return age > 86_400_000 && age <= 3 * 86_400_000;
    }).length,
    overdue: exceptions.filter(
      (e) =>
        referenceNow - new Date(e.questionedAt).getTime() > 3 * 86_400_000 &&
        e.status !== 'APPROVED'
    ).length,
  };

  const openModal = (exception: TransactionExceptionItem, next: 'request' | 'approve') => {
    setSelectedException(exception);
    setModal(next);
  };
  const closeModal = () => {
    setModal(null);
    setSelectedException(null);
  };

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      <CashHeroHeader
        eyebrow="Audit Exception Control"
        title="Transaction Exceptions"
        description="Investigate Night Audit flags, attach supporting cashier explanations, and clear unresolved ledger exposure."
        pulseTone={open.length > 0 ? 'rose' : pending.length > 0 ? 'amber' : 'emerald'}
        statusBadge={
          <CashStatusBadge
            status={open.length > 0 ? 'EXCEPTION' : pending.length > 0 ? 'PENDING' : 'APPROVED'}
            label={
              open.length > 0
                ? `${open.length} Open Flag${open.length === 1 ? '' : 's'}`
                : pending.length > 0
                ? `${pending.length} Awaiting Approval`
                : 'Queue Clear'
            }
          />
        }
        actions={
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-xs font-semibold text-white transition hover:bg-white/[0.1] disabled:opacity-50"
          >
            <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
            Refresh Queue
          </button>
        }
      />

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <CashMetricTile
            label="Unresolved Exposure"
            value={formatCurrency(exposure, 'NGN')}
            helper={`${open.length + pending.length} open control item${open.length + pending.length === 1 ? '' : 's'}`}
            icon={<ShieldAlert className="h-5 w-5" />}
            tone="rose"
          />
          <CashMetricTile
            label="Needs Investigation"
            value={open.length}
            helper="Awaiting cashier resolution"
            icon={<FileWarning className="h-5 w-5" />}
            tone="amber"
          />
          <CashMetricTile
            label="Pending Sign-off"
            value={pending.length}
            helper="Submitted for manager approval"
            icon={<Clock3 className="h-5 w-5" />}
            tone="indigo"
          />
          <CashMetricTile
            label="Resolved Closed"
            value={resolved.length}
            helper="Verified & closed audit findings"
            icon={<CheckCircle2 className="h-5 w-5" />}
            tone="emerald"
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
          <CashPanel
            eyebrow="Risk Concentration"
            title="Exception Ageing & Backlog"
            subtitle="Prioritize aged audit questions before month-end close."
            icon={<Timer className="h-4 w-4" />}
            tone="rose"
            bodyClassName="p-5 sm:p-6 space-y-5"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] p-4">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                  <span>Fresh (&lt; 24h)</span>
                  <Timer className="h-3.5 w-3.5" />
                </div>
                <p className="mt-2 text-2xl font-black text-white tabular-nums">{ageing.fresh}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">Flagged today</p>
              </div>
              <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-4">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300">
                  <span>Watch (1–3d)</span>
                  <Clock3 className="h-3.5 w-3.5" />
                </div>
                <p className="mt-2 text-2xl font-black text-white tabular-nums">{ageing.watch}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">Follow-up needed</p>
              </div>
              <div className="rounded-xl border border-rose-400/25 bg-rose-500/[0.1] p-4">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.14em] text-rose-300">
                  <span>Overdue (&gt; 3d)</span>
                  <DatabaseZap className="h-3.5 w-3.5" />
                </div>
                <p className="mt-2 text-2xl font-black text-white tabular-nums">
                  {ageing.overdue}
                </p>
                <p className="mt-0.5 text-[11px] text-rose-200/80">Escalation risk</p>
              </div>
            </div>
          </CashPanel>

          <CashPanel
            eyebrow="Channel Split"
            title="Exception Origin"
            subtitle="Where audit flags originate across property channels."
            icon={<WalletCards className="h-4 w-4" />}
            tone="indigo"
            bodyClassName="p-5 sm:p-6"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  Front Desk
                </p>
                <p className="mt-2 text-2xl font-black text-white tabular-nums">
                  {frontDeskCount}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Guest folio payments</p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  POS Outlets
                </p>
                <p className="mt-2 text-2xl font-black text-white tabular-nums">{posCount}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">Bar & restaurant orders</p>
              </div>
            </div>
          </CashPanel>
        </div>

        <CashPanel
          eyebrow="Exception Workflow"
          title="Audit Investigation Queue"
          subtitle={`Showing ${displayList.length} of ${exceptions.length} audit records`}
          icon={<FileWarning className="h-4 w-4" />}
          tone="amber"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#070d1b] p-1">
                {(
                  [
                    { id: 'OPEN', label: 'Needs Resolution', count: open.length },
                    { id: 'PENDING_APPROVAL', label: 'Approval Queue', count: pending.length },
                    { id: 'APPROVED', label: 'Resolved', count: resolved.length },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                      activeTab === tab.id
                        ? 'bg-[#E5C17B] text-[#09090B] font-bold shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    )}
                  >
                    {tab.label}
                    <span
                      className={cn(
                        'rounded-full px-1.5 text-[10px] tabular-nums',
                        activeTab === tab.id
                          ? 'bg-white/20 text-white'
                          : 'bg-white/[0.07] text-slate-400'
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
                  placeholder="Search reference, reason…"
                  className="h-9 w-48 rounded-xl border border-white/[0.1] bg-[#09090B] pl-8 pr-3 text-xs text-[#F8F6F0] placeholder:text-zinc-500 focus:border-[#E5C17B]/55 focus:outline-none"
                />
              </div>
            </div>
          }
        >
          {isLoading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-[#E5C17B]" />
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-2 py-20 text-xs text-rose-300">
              <AlertCircle className="h-8 w-8 opacity-70" />
              Failed to load exceptions.
            </div>
          ) : displayList.length === 0 ? (
            <CashEmptyState
              icon={<CheckCircle2 className="h-6 w-6 text-emerald-400" />}
              title="This queue is clear"
              description="No transaction exceptions match the current workflow stage or search criteria."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/[0.07] bg-white/[0.02]">
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Questioned
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Transaction
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Source / Operator
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Reason
                    </th>
                    <th className="px-6 py-3.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Status
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {displayList.map((exc) => {
                    const tx = exc.payment || exc.posPayment;
                    const isPayment = Boolean(exc.payment);
                    const source = isPayment ? 'Front Desk' : 'POS';
                    const operator = isPayment
                      ? exc.payment?.frontdeskSession?.staff
                      : exc.posPayment?.session?.primaryOperator;
                    const operatorName = operator
                      ? `${operator.firstName || ''} ${operator.lastName || ''}`.trim()
                      : 'System review';

                    return (
                      <tr key={exc.id} className="transition-colors hover:bg-white/[0.03]">
                        <td className="whitespace-nowrap px-6 py-4">
                          <p className="text-xs font-semibold text-white">
                            {format(new Date(exc.questionedAt), 'MMM d, yyyy')}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                            {format(new Date(exc.questionedAt), 'HH:mm')}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4">
                          <p className="font-bold text-white tabular-nums">
                            {formatCurrency(Number(tx?.amount || 0), tx?.currency || 'NGN')}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-[#F3DDA8]/85">
                            {tx?.reference ||
                              tx?.providerRef ||
                              tx?.gatewayTransactionId ||
                              'No reference'}
                          </p>
                        </td>
                        <td className="px-6 py-4">
                          <p className="text-xs font-semibold text-slate-200">{source}</p>
                          <p className="mt-0.5 text-[11px] text-slate-400">{operatorName}</p>
                        </td>
                        <td className="max-w-[280px] px-6 py-4">
                          <p
                            className="truncate text-xs text-slate-200"
                            title={exc.questionReason || ''}
                          >
                            {exc.questionReason || 'Review requested by audit'}
                          </p>
                          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            {tx?.method ? tx.method.replace(/_/g, ' ') : 'Unknown method'}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-center">
                          <CashStatusBadge
                            status={
                              exc.status === 'PENDING_APPROVAL' ? 'PENDING' : exc.status
                            }
                            label={statusLabel[exc.status] || exc.status}
                          />
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-right">
                          {(exc.status === 'OPEN' || exc.status === 'REJECTED') && (
                            <button
                              type="button"
                              onClick={() => openModal(exc, 'request')}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 hover:text-white"
                            >
                              Resolve
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {exc.status === 'PENDING_APPROVAL' && canApprove && (
                            <button
                              type="button"
                              onClick={() => openModal(exc, 'approve')}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5C17B]/35 bg-[#E5C17B]/12 px-3 text-xs font-semibold text-[#F6DFB0] transition hover:bg-[#E5C17B]/20 hover:text-[#F8F6F0]"
                            >
                              Review
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {exc.status === 'PENDING_APPROVAL' && !canApprove && (
                            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                              <Clock3 className="h-3.5 w-3.5" />
                              Waiting approval
                            </span>
                          )}
                          {exc.status === 'APPROVED' && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Resolved
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CashPanel>
      </div>

      {selectedException && modal === 'request' && (
        <RequestResolutionModal
          exception={selectedException}
          isOpen
          onClose={closeModal}
          onSuccess={() => {
            closeModal();
            void refetch();
          }}
        />
      )}
      {selectedException && modal === 'approve' && (
        <ApproveResolutionModal
          exception={selectedException}
          isOpen
          onClose={closeModal}
          onSuccess={() => {
            closeModal();
            void refetch();
          }}
        />
      )}
    </div>
  );
}
