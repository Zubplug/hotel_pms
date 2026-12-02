'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { useProperty } from '@/components/PropertyProvider';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AddPaymentDialog } from '@/components/reservations/AddPaymentDialog';
import {
  CashEmptyState,
  CashHeroHeader,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
} from '@/components/cash-management/cash-treasury-ui';
import {
  CASH_SELECT_CONTENT_CLASS,
  CASH_SELECT_TRIGGER_CLASS,
} from '@/components/cash-management/cash-modal-shell';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Users,
  WalletCards,
} from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

interface ReceivableRecord {
  folioId: string;
  folioNumber: string;
  guest?: { name?: string | null; phone?: string | null } | null;
  reservation?: {
    id: string;
    status?: string | null;
    room?: string | null;
    checkIn: string;
    checkOut: string;
  } | null;
  aging: {
    status: string;
    daysOutstanding?: number | null;
    lastPaymentDate?: string | null;
  };
  financials: {
    balance: number | string;
    currency?: string | null;
  };
}

export default function ReceivablesReportPage({ readOnly = false }: { readOnly?: boolean }) {
  const { propertyId } = useProperty();
  const { data: session } = useSession();
  const router = useRouter();
  const isGeneralCashier = session?.user?.role === 'GENERAL_CASHIER';
  const [filter, setFilter] = useState('ALL');
  const [minBalance, setMinBalance] = useState('1');
  const [search, setSearch] = useState('');
  const [paymentFolio, setPaymentFolio] = useState<{
    id: string;
    balance: number;
    currency: string;
    reservationId?: string;
  } | null>(null);

  const fetchReceivables = async (): Promise<ReceivableRecord[]> => {
    if (!propertyId) return [];
    const res = await fetch(
      `/api/v1/reports/receivables?propertyId=${propertyId}&minBalance=${minBalance}`
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to fetch report');
    return data.data.receivables || [];
  };

  const {
    data: receivables,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ['receivables', propertyId, minBalance],
    queryFn: fetchReceivables,
    enabled: !!propertyId,
  });

  const money = (amount: number | string, currency = 'NGN') =>
    new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(
      Number(amount || 0)
    );

  let rows = receivables || [];
  if (filter === 'IN_HOUSE') rows = rows.filter((r) => r.reservation?.status === 'CHECKED_IN');
  if (filter === 'CHECKED_OUT') rows = rows.filter((r) => r.reservation?.status === 'CHECKED_OUT');
  if (filter === 'OVERDUE') rows = rows.filter((r) => r.aging.status === 'OVERDUE');
  if (search.trim()) {
    const q = search.trim().toLowerCase();
    rows = rows.filter(
      (r) =>
        (r.guest?.name || '').toLowerCase().includes(q) ||
        r.folioNumber.toLowerCase().includes(q) ||
        (r.reservation?.room || '').toLowerCase().includes(q)
    );
  }

  const totalOutstanding = rows.reduce((sum, r) => sum + Number(r.financials.balance || 0), 0);
  const inHouse = rows.filter((r) => r.reservation?.status === 'CHECKED_IN');
  const checkedOut = rows.filter((r) => r.reservation?.status === 'CHECKED_OUT');
  const overdue = rows.filter((r) => r.aging.status === 'OVERDUE');
  const overdueExposure = overdue.reduce((s, r) => s + Number(r.financials.balance || 0), 0);

  const buckets = ['0–30 days', '31–60 days', '61+ days'].map((label) => ({
    label,
    value: rows
      .filter((r) => {
        const days = Number(r.aging.daysOutstanding || 0);
        return label === '0–30 days'
          ? days <= 30
          : label === '31–60 days'
          ? days > 30 && days <= 60
          : days > 60;
      })
      .reduce((sum, r) => sum + Number(r.financials.balance || 0), 0),
  }));
  const maxBucket = Math.max(...buckets.map((b) => b.value), 1);

  const exportCsv = () => {
    const csv = [
      ['Guest', 'Folio', 'Room', 'Status', 'Days Outstanding', 'Balance', 'Currency'],
      ...rows.map((r) => [
        r.guest?.name || 'Unknown Guest',
        r.folioNumber,
        r.reservation?.room || '',
        r.aging.status,
        r.aging.daysOutstanding,
        r.financials.balance,
        r.financials.currency,
      ]),
    ]
      .map((row) =>
        row.map((value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')
      )
      .join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `receivables-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="min-h-full bg-[#060b16] text-slate-100">
      <CashHeroHeader
        eyebrow="Cash Collection Workspace"
        title="Receivables Control"
        description="Track outstanding guest folio balances, aging exposure, and priority follow-up accounts."
        pulseTone={overdue.length > 0 ? 'rose' : rows.length > 0 ? 'amber' : 'emerald'}
        statusBadge={
          <CashStatusBadge
            status={overdue.length > 0 ? 'EXCEPTION' : rows.length > 0 ? 'PENDING' : 'APPROVED'}
            label={
              readOnly
                ? 'Management Read-Only'
                : overdue.length > 0
                ? `${overdue.length} Overdue Folio${overdue.length === 1 ? '' : 's'}`
                : 'Receivables Current'
            }
          />
        }
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-xs font-semibold text-white transition hover:bg-white/[0.1] disabled:opacity-50"
            >
              <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
              Refresh
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-400/30 bg-violet-600/20 px-4 text-xs font-semibold text-violet-100 transition hover:bg-violet-600/35"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </button>
          </div>
        }
      />

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <CashMetricTile
            label="Displayed Exposure"
            value={money(totalOutstanding)}
            helper={`${rows.length} open folio${rows.length === 1 ? '' : 's'}`}
            icon={<WalletCards className="h-5 w-5" />}
            tone="violet"
          />
          <CashMetricTile
            label="Overdue Folios"
            value={overdue.length}
            helper={`${money(overdueExposure)} overdue exposure`}
            icon={<AlertCircle className="h-5 w-5" />}
            tone="rose"
          />
          <CashMetricTile
            label="In-House Folios"
            value={inHouse.length}
            helper="Settle prior to departure"
            icon={<Users className="h-5 w-5" />}
            tone="emerald"
          />
          <CashMetricTile
            label="Checked-Out Debt"
            value={checkedOut.length}
            helper="Post-checkout recovery required"
            icon={<Banknote className="h-5 w-5" />}
            tone="amber"
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
          <CashPanel
            eyebrow="Aging Analysis"
            title="Receivables Aging Distribution"
            subtitle="Sequence collection outreach based on folio balance age."
            icon={<CalendarClock className="h-4 w-4" />}
            tone="violet"
            bodyClassName="p-5 sm:p-6"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              {buckets.map((bucket) => (
                <div
                  key={bucket.label}
                  className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4"
                >
                  <div className="mb-2 flex items-end justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-400">{bucket.label}</span>
                    <span className="text-sm font-black text-white tabular-nums">
                      {money(bucket.value)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-violet-400"
                      style={{ width: `${(bucket.value / maxBucket) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </CashPanel>

          <CashPanel
            eyebrow="Collection Focus"
            title="Priority Actions"
            subtitle="Live breakdown by stay phase."
            icon={<Banknote className="h-4 w-4" />}
            tone="emerald"
            bodyClassName="p-5 sm:p-6 space-y-2.5"
          >
            <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] px-4 py-3 text-xs">
              <span className="text-emerald-200">Collect before departure</span>
              <strong className="text-sm font-black text-white tabular-nums">
                {inHouse.length}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-rose-400/20 bg-rose-500/[0.08] px-4 py-3 text-xs">
              <span className="text-rose-200">Escalate overdue accounts</span>
              <strong className="text-sm font-black text-white tabular-nums">
                {overdue.length}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-amber-400/20 bg-amber-500/[0.08] px-4 py-3 text-xs">
              <span className="text-amber-200">Post-checkout follow-up</span>
              <strong className="text-sm font-black text-white tabular-nums">
                {checkedOut.length}
              </strong>
            </div>
          </CashPanel>
        </div>

        <CashPanel
          eyebrow="Receivables Ledger"
          title="Open Folio Register"
          subtitle={`${rows.length} folio${rows.length === 1 ? '' : 's'} matching active filters · Queue total ${money(totalOutstanding)}`}
          icon={<Users className="h-4 w-4" />}
          tone="violet"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Guest, folio, room…"
                  className="h-10 w-44 rounded-xl border border-white/[0.1] bg-[#070d1b] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/50 focus:outline-none"
                />
              </div>
              <div className="w-40">
                <Select value={filter} onValueChange={(value) => setFilter(value ?? 'ALL')}>
                  <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                    <SelectValue placeholder="Portfolio" />
                  </SelectTrigger>
                  <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                    <SelectItem value="ALL" className="focus:bg-white/[0.08] focus:text-white">
                      All open folios
                    </SelectItem>
                    <SelectItem value="IN_HOUSE" className="focus:bg-white/[0.08] focus:text-white">
                      In-house guests
                    </SelectItem>
                    <SelectItem
                      value="CHECKED_OUT"
                      className="focus:bg-white/[0.08] focus:text-white"
                    >
                      Checked-out guests
                    </SelectItem>
                    <SelectItem value="OVERDUE" className="focus:bg-white/[0.08] focus:text-white">
                      Overdue only
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="w-36">
                <Select value={minBalance} onValueChange={(value) => setMinBalance(value ?? '1')}>
                  <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                    <SelectValue placeholder="Min balance" />
                  </SelectTrigger>
                  <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                    <SelectItem value="1" className="focus:bg-white/[0.08] focus:text-white">
                      Above ₦0
                    </SelectItem>
                    <SelectItem value="10000" className="focus:bg-white/[0.08] focus:text-white">
                      Above ₦10,000
                    </SelectItem>
                    <SelectItem value="50000" className="focus:bg-white/[0.08] focus:text-white">
                      Above ₦50,000
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          }
        >
          {isLoading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-7 w-7 animate-spin text-violet-400" />
            </div>
          ) : error ? (
            <div className="m-6 rounded-xl border border-rose-400/25 bg-rose-500/10 p-5 text-xs text-rose-200">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4 text-rose-300" />
                Unable to load receivables
              </div>
              <p className="mt-1">{(error as Error).message}</p>
            </div>
          ) : rows.length === 0 ? (
            <CashEmptyState
              icon={<CheckCircle2 className="h-6 w-6 text-emerald-400" />}
              title="No balances match this view"
              description="Try widening the portfolio status filter or lowering the minimum balance threshold."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/[0.07] bg-white/[0.02]">
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Guest / Folio
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Stay
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Aging
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Last Payment
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      Outstanding
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      {readOnly ? 'View' : 'Action'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {rows.map((r) => (
                    <tr key={r.folioId} className="transition-colors hover:bg-white/[0.03]">
                      <td className="px-6 py-4">
                        <p className="font-semibold text-white">
                          {r.guest?.name || 'Unknown guest'}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-violet-200/80">
                          {r.folioNumber}
                        </p>
                        {r.guest?.phone && (
                          <p className="mt-0.5 text-[11px] text-slate-400">{r.guest.phone}</p>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <p className="text-xs font-semibold text-slate-200">
                          Room {r.reservation?.room || '—'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {r.reservation
                            ? `${format(new Date(r.reservation.checkIn), 'MMM d')} – ${format(
                                new Date(r.reservation.checkOut),
                                'MMM d'
                              )}`
                            : 'No reservation'}
                        </p>
                      </td>
                      <td className="px-6 py-4">
                        <CashStatusBadge
                          status={
                            r.aging.status === 'OVERDUE'
                              ? 'EXCEPTION'
                              : r.aging.status === 'CHECKED_OUT'
                              ? 'PENDING'
                              : 'APPROVED'
                          }
                          label={
                            r.aging.status === 'OVERDUE'
                              ? 'Overdue'
                              : r.aging.status === 'CHECKED_OUT'
                              ? 'Checked Out'
                              : 'Current'
                          }
                        />
                        <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                          {r.aging.daysOutstanding || 0} days outstanding
                        </p>
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-400">
                        {r.aging.lastPaymentDate
                          ? format(new Date(r.aging.lastPaymentDate), 'MMM d, yyyy')
                          : 'No payment recorded'}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-right font-black text-rose-300 tabular-nums">
                        {money(r.financials.balance, r.financials.currency || 'NGN')}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-right">
                        {readOnly ? (
                          <span className="text-xs font-medium text-slate-500">Analysis only</span>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-2">
                            {!isGeneralCashier && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPaymentFolio({
                                    id: r.folioId,
                                    balance: Number(r.financials.balance || 0),
                                    currency: r.financials.currency || 'NGN',
                                    reservationId: r.reservation?.id,
                                  })
                                }
                                className="inline-flex h-8 items-center rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white transition hover:bg-violet-500"
                              >
                                Record Payment
                              </button>
                            )}
                            {r.reservation?.id && (
                              <button
                                type="button"
                                onClick={() => router.push(`/cashier/folios/${r.folioId}`)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1] hover:text-white"
                              >
                                Folio <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CashPanel>
      </div>

      {!readOnly && (
        <AddPaymentDialog
          open={Boolean(paymentFolio)}
          onOpenChange={(open) => {
            if (!open) {
              setPaymentFolio(null);
              void refetch();
            }
          }}
          folio={paymentFolio}
          collectionSource="RECEIVABLES"
        />
      )}
    </div>
  );
}
