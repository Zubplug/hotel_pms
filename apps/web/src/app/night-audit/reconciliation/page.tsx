'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useProperty } from '@/components/PropertyProvider';
import {
  AlertTriangle, BarChart3, Calendar, CheckCircle2, ClipboardCheck,
  Download, FileText, Loader2, RefreshCw, Scale, WalletCards,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface ReconciliationPaymentRow { method: string; count: number; amount: number; }
interface ReconciliationProofRow {
  ledgerType: string;
  accountKey: string;
  resolution?: string;
  openingBalance: number;
  activityDebit: number;
  activityCredit: number;
  expectedClosing: number;
  actualClosing: number | null;
  variance: number | null;
  status: string;
}

interface ReconciliationPayload {
  property?: { name?: string; baseCurrency?: string };
  audit?: { status?: string };
  coverage?: { folioItems?: number; paidPosOrders?: number };
  sourceTotals?: Record<string, number>;
  snapshot?: Record<string, number> | null;
  variance?: { status?: string };
  ledger?: { status?: string; debit?: number; credit?: number; entryCount?: number };
  payments?: ReconciliationPaymentRow[];
  balanceProof?: ReconciliationProofRow[];
  guestAmenity?: {
    transactionCount?: number;
    fulfillmentCount?: number;
    issuedQuantity?: number;
    requiredQuantity?: number;
    shortageQuantity?: number;
    cost?: number;
  };
}

type Reconciliation = ReconciliationPayload | null;

const money = (value: number | undefined | null, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0));

function StatCard({ label, value, detail, valueCls = 'text-slate-900' }: { label: string; value: string; detail: string; valueCls?: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
      <p className={cn('font-mono text-lg font-bold tabular-nums', valueCls)}>{value}</p>
      <p className="text-[11px] text-slate-500">{detail}</p>
    </div>
  );
}

function VarianceBadge({ variance, currency }: { variance: number | null; currency: string }) {
  if (variance === null) return <span className="text-slate-400">—</span>;
  const ok = Math.abs(variance) < 0.01;
  return (
    <span className={cn(
      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums',
      ok ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700',
    )}>
      {ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
      {money(variance, currency)}
    </span>
  );
}

export default function ReconciliationPage() {
  const { propertyId } = useProperty();
  const pathname = usePathname();
  const [date, setDate] = useState('');
  const [activeBusinessDate, setActiveBusinessDate] = useState('');
  const [data, setData] = useState<Reconciliation>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const activeKey = propertyId && date ? `${propertyId}:${date}:${refreshToken}` : '';
  const loading = Boolean(activeKey) && loadedKey !== activeKey;

  useEffect(() => {
    if (!propertyId) return;
    fetch(`/api/v1/night-audit/status?propertyId=${propertyId}`)
      .then((res) => res.json())
      .then((res) => {
        const bd = String(res.data?.businessDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
        setDate(bd);
        setActiveBusinessDate(bd);
      })
      .catch(() => {
        const fallback = new Date().toISOString().slice(0, 10);
        setDate(fallback);
        setActiveBusinessDate(fallback);
      });
  }, [propertyId]);

  useEffect(() => {
    if (!activeKey) return;
    let cancelled = false;
    fetch(`/api/v1/night-audit/reconciliation?propertyId=${propertyId}&businessDate=${date}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error?.message || 'Unable to load reconciliation');
        return body.data as ReconciliationPayload;
      })
      .then((payload) => { if (!cancelled) { setData(payload); setError(null); } })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load reconciliation'); })
      .finally(() => { if (!cancelled) setLoadedKey(activeKey); });
    return () => { cancelled = true; };
  }, [activeKey, propertyId, date]);

  const currency = data?.property?.baseCurrency || 'NGN';
  const source = data?.sourceTotals;
  const snapshot = data?.snapshot;
  const proofRows = useMemo(() => data?.balanceProof || [], [data]);
  const isBalanced = data?.variance?.status === 'BALANCED'
    && data?.ledger?.status === 'BALANCED'
    && proofRows.length > 0
    && proofRows.every((row) => row.status === 'PROVEN');
  const paymentTotal = useMemo(() => (data?.payments || []).reduce((sum, item) => sum + Number(item.amount || 0), 0), [data]);

  if (loading && !data) return (
    <div className="flex min-h-[60vh] items-center justify-center bg-[#f6f7f9]">
      <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
    </div>
  );

  if (error && !data) return (
    <div className="min-h-full bg-[#f6f7f9] px-5 pb-12 pt-8">
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{error}</div>
    </div>
  );

  const TABLE_ROWS: [string, string][] = [
    ['Room Revenue', 'roomRevenue'],
    ['Guest Amenity COGS', 'guestAmenityCost'],
    ['Net Room Contribution', 'netRoomContribution'],
    ['F&B / POS', 'fnbRevenue'],
    ['Pool Revenue', 'poolRevenue'],
    ['Other Revenue', 'otherRevenue'],
    ['Taxes', 'taxes'],
    ['Discounts', 'discounts'],
    ['Refunds', 'refunds'],
    ['Gross Revenue', 'grossRevenue'],
    ['Net Revenue', 'netRevenue'],
  ];

  const printBase = pathname.includes('/management')
    ? '/management/night-audit/reports/print'
    : '/night-audit/reports/print';

  const exportCsv = () => {
    if (!data) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines: string[][] = [
      ['Section', 'Control / Ledger', 'Source / Opening', 'Snapshot / Expected', 'Actual Closing', 'Variance', 'Status'],
    ];
    for (const [label, key] of TABLE_ROWS) {
      const sVal = Number(source?.[key] || 0);
      const snapVal = snapshot ? Number(snapshot?.[key] || 0) : '';
      const diff = snapshot ? sVal - Number(snapshot?.[key] || 0) : '';
      lines.push(['Source vs Snapshot', label, String(sVal), String(snapVal), '', String(diff), snapshot ? 'SNAPSHOT' : 'PENDING']);
    }
    for (const row of proofRows) {
      lines.push([
        'Subledger Balance Proof',
        String(row.accountKey || '').replace(/_/g, ' '),
        String(row.openingBalance ?? 0),
        String(row.expectedClosing ?? 0),
        String(row.actualClosing ?? ''),
        String(row.variance ?? ''),
        String(row.status || ''),
      ]);
    }
    const csv = lines.map((r) => r.map(esc).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `night-audit-reconciliation-${date || 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-6">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Night Audit · Controls</p>
            <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600">
                <Scale className="h-5 w-5" />
              </span>
              Revenue Reconciliation
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-500">
              Validate posted revenue, payments, and ledger integrity before the business date is closed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeBusinessDate && date !== activeBusinessDate && (
              <button
                type="button"
                onClick={() => setDate(activeBusinessDate)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
              >
                <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                Business Date
              </button>
            )}
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 shadow-xs outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
            {propertyId && date && (
              <>
                <Link
                  href={`${printBase}/trial-balance?propertyId=${propertyId}&businessDate=${date}`}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
                >
                  <FileText className="h-3.5 w-3.5 text-violet-600" />
                  Trial Balance
                </Link>
                <Link
                  href={`${printBase}/payment-reconciliation?propertyId=${propertyId}&businessDate=${date}`}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
                >
                  <FileText className="h-3.5 w-3.5 text-emerald-600" />
                  Payment Proof
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={exportCsv}
              disabled={!data}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => setRefreshToken((v) => v + 1)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Refresh
            </button>
          </div>
        </header>

        <section className="rounded-2xl border border-slate-200/85 bg-white p-6 shadow-xs">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700">Close Control</p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                {data?.property?.name || 'Property'}
                <span className="mx-2 text-slate-300">·</span>
                <span className="font-mono text-indigo-700">{date}</span>
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {data?.audit?.status || 'PENDING'} audit snapshot
                <span className="mx-1.5 text-slate-300">·</span>
                {data?.coverage?.folioItems || 0} folio records
                <span className="mx-1.5 text-slate-300">·</span>
                {data?.coverage?.paidPosOrders || 0} paid POS orders
              </p>
            </div>
            <span className={cn(
              'inline-flex items-center gap-2 self-start rounded-full border px-4 py-1.5 text-xs font-semibold',
              isBalanced ? 'border-emerald-200 bg-emerald-50 text-emerald-700' :
              data?.variance?.status === 'NOT_RUN' ? 'border-amber-200 bg-amber-50 text-amber-800' :
              'border-rose-200 bg-rose-50 text-rose-700',
            )}>
              {isBalanced ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              {isBalanced ? 'Financially Reconciled' : data?.variance?.status === 'NOT_RUN' ? 'Snapshot not available' : 'Review required'}
            </span>
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Room Revenue" value={money(source?.roomRevenue, currency)} detail="Posted accommodation charges" valueCls="text-indigo-700" />
          <StatCard label="Amenity COGS" value={money(source?.guestAmenityCost, currency)} detail={`${data?.guestAmenity?.transactionCount || 0} stock issues · GL5000`} valueCls="text-rose-700" />
          <StatCard label="Room Contribution" value={money(source?.netRoomContribution, currency)} detail="Room revenue less amenity COGS" valueCls="text-emerald-700" />
          <StatCard label="F&B / POS" value={money(source?.fnbRevenue, currency)} detail="Includes direct paid POS orders" valueCls="text-emerald-700" />
          <StatCard label="Pool Revenue" value={money(source?.poolRevenue, currency)} detail="Pool passes and recreation" valueCls="text-cyan-700" />
          <StatCard label="Other Revenue" value={money(source?.otherRevenue, currency)} detail="Ancillary and miscellaneous" />
          <StatCard label="Gross Revenue" value={money(source?.grossRevenue, currency)} detail="Before discounts and refunds" valueCls="text-violet-700" />
          <StatCard label="Payments Captured" value={money(paymentTotal, currency)} detail={`${data?.payments?.length || 0} payment methods`} valueCls="text-amber-800" />
        </section>

        <section className="grid gap-5 xl:grid-cols-[1.4fr_0.6fr]">
          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/50 px-5 py-4">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ClipboardCheck className="h-4 w-4 text-indigo-600" />
                  Source vs Snapshot
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">Live source vs completed audit snapshot.</p>
              </div>
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                {snapshot ? 'Snapshot available' : 'Pending close'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70">
                    {['Control', 'Source', 'Snapshot', 'Variance'].map((h, i) => (
                      <th key={h} className={`px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${i > 0 ? 'text-right' : 'text-left'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {TABLE_ROWS.map(([label, key]) => {
                    const variance = snapshot ? Number(source?.[key] || 0) - Number(snapshot?.[key] || 0) : null;
                    return (
                      <tr key={key} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3 text-sm font-medium text-slate-700">{label}</td>
                        <td className="px-5 py-3 text-right font-mono text-sm font-semibold tabular-nums text-slate-900">{money(source?.[key], currency)}</td>
                        <td className="px-5 py-3 text-right font-mono text-sm tabular-nums text-slate-500">{snapshot ? money(snapshot[key], currency) : '—'}</td>
                        <td className="px-5 py-3 text-right"><VarianceBadge variance={variance} currency={currency} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="rounded-2xl border border-slate-200/85 bg-white p-5 shadow-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <WalletCards className="h-4 w-4 text-indigo-600" />
                Payment Mix
              </h3>
              <div className="mt-3.5 space-y-2">
                {(data?.payments || []).length ? data?.payments?.map((p) => (
                  <div key={p.method} className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{p.method.replace(/_/g, ' ')}</p>
                      <p className="text-[10.5px] text-slate-500">{p.count} transaction{p.count === 1 ? '' : 's'}</p>
                    </div>
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900">{money(p.amount, currency)}</span>
                  </div>
                )) : <p className="text-xs text-slate-500">No captured payments for this date.</p>}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/85 bg-white p-5 shadow-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <BarChart3 className="h-4 w-4 text-indigo-600" />
                Ledger Control
              </h3>
              <div className="mt-3.5 grid grid-cols-2 gap-3">
                {[['Debits', data?.ledger?.debit], ['Credits', data?.ledger?.credit]].map(([lbl, val]) => (
                  <div key={String(lbl)} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{String(lbl)}</p>
                    <p className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">{money(Number(val), currency)}</p>
                  </div>
                ))}
              </div>
              <div className={cn(
                'mt-3 flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold',
                data?.ledger?.status === 'BALANCED'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800',
              )}>
                <span>Ledger status</span>
                <span>{data?.ledger?.status || 'NOT RUN'}</span>
              </div>
              <p className="mt-2.5 text-[11px] text-slate-500">{data?.ledger?.entryCount || 0} posted journal entries included.</p>
            </div>

            <div className="rounded-2xl border border-slate-200/85 bg-white p-5 shadow-xs">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <WalletCards className="h-4 w-4 text-rose-600" />
                Guest Amenity COGS
              </h3>
              <div className="mt-3.5 space-y-2.5 text-xs">
                <div className="flex justify-between gap-3"><span className="text-slate-500">Amenity lines</span><span className="font-mono font-semibold text-slate-900">{data?.guestAmenity?.fulfillmentCount || 0}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-500">Issued / required</span><span className="font-mono font-semibold text-slate-900">{data?.guestAmenity?.issuedQuantity || 0} / {data?.guestAmenity?.requiredQuantity || 0}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-500">Short quantity</span><span className={cn('font-mono font-semibold', (data?.guestAmenity?.shortageQuantity || 0) > 0 ? 'text-amber-800' : 'text-emerald-700')}>{data?.guestAmenity?.shortageQuantity || 0}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-500">Inventory credit</span><span className="font-mono font-semibold text-rose-700">{money(data?.guestAmenity?.cost, currency)} · GL1300</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-500">COGS debit</span><span className="font-mono font-semibold text-rose-700">{money(data?.guestAmenity?.cost, currency)} · GL5000</span></div>
                <div className="border-t border-slate-100 pt-2.5 text-[11px] leading-relaxed text-slate-500">
                  This cost is not a guest folio charge. It reduces room contribution for management reporting. Shortages are operational exceptions and do not block Night Audit.
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
          <div className="border-b border-slate-200/80 bg-slate-50/50 px-5 py-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Scale className="h-4 w-4 text-indigo-600" />
              Subledger Balance Proof
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">Opening balance + daily activity = expected closing balance.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  {['Ledger', 'Opening', 'Activity', 'Expected', 'Actual', 'Variance', 'Status'].map((h, i) => (
                    <th key={h} className={`px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${i > 0 ? 'text-right' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.balanceProof?.length ? data.balanceProof.map((row) => {
                  const isProven = row.status === 'PROVEN';
                  const isUnavail = row.status === 'UNAVAILABLE';
                  return (
                    <tr key={`${row.ledgerType}-${row.accountKey}`} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <p className="text-sm font-semibold text-slate-900">{row.accountKey.replace(/_/g, ' ')}</p>
                        <p className="mt-0.5 max-w-xs text-[11px] leading-relaxed text-slate-500">{row.resolution}</p>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-sm tabular-nums text-slate-600">{money(row.openingBalance, currency)}</td>
                      <td className="px-5 py-3.5 text-right">
                        {row.activityDebit > 0 && <p className="font-mono text-xs tabular-nums text-slate-700">+{money(row.activityDebit, currency)} DR</p>}
                        {row.activityCredit > 0 && <p className="font-mono text-xs tabular-nums text-slate-700">-{money(row.activityCredit, currency)} CR</p>}
                        {row.activityDebit === 0 && row.activityCredit === 0 && <span className="text-slate-400">—</span>}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-sm tabular-nums text-slate-600">{money(row.expectedClosing, currency)}</td>
                      <td className="px-5 py-3.5 text-right font-mono text-sm font-semibold tabular-nums text-slate-900">{row.actualClosing !== null ? money(row.actualClosing, currency) : '—'}</td>
                      <td className="px-5 py-3.5 text-right"><VarianceBadge variance={row.variance} currency={currency} /></td>
                      <td className="px-5 py-3.5 text-right">
                        <span className={cn(
                          'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                          isProven ? 'border-emerald-200 bg-emerald-50 text-emerald-700' :
                          isUnavail ? 'border-slate-200 bg-slate-100 text-slate-600' :
                          'border-rose-200 bg-rose-50 text-rose-700',
                        )}>
                          {row.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                    </tr>
                  );
                }) : (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-sm text-slate-500">
                      No balance proof data available. Ensure the audit is completed under the enterprise engine.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
