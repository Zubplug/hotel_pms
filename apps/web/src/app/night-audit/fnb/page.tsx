'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useProperty } from '@/components/PropertyProvider';
import {
  AlertTriangle, CheckCircle2, Loader2, Utensils,
  Store, MonitorSmartphone, RefreshCw, Search,
} from 'lucide-react';
import { format } from 'date-fns';
import type { NightAuditData } from '@/types/night-audit';
import { cn } from '@/lib/utils';

const money = (value: number, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0));

interface FnbOutletRow {
  name?: string;
  orders?: number;
  gross?: number;
  discounts?: number;
  comps?: number;
  net?: number;
  payments?: number;
  variance?: number;
}

interface FnbSessionRow {
  id: string;
  cashier?: string;
  outlet?: string;
  terminal?: string;
  openedAt?: string | null;
  closedAt?: string | null;
  expectedCash?: number;
  actualCash?: number | null;
  variance?: number;
  status?: string;
}

export default function FnbControlPage() {
  const { propertyId } = useProperty();
  const [data, setData] = useState<NightAuditData | null>(null);
  const [loadedToken, setLoadedToken] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const loading = Boolean(propertyId) && loadedToken !== refreshToken;

  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    fetch(`/api/v1/night-audit/status?propertyId=${propertyId}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error?.message || 'Unable to load F&B audit data');
        return body.data as NightAuditData;
      })
      .then((payload) => {
        if (!cancelled) { setData(payload); setError(null); }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load F&B audit data');
      })
      .finally(() => {
        if (!cancelled) setLoadedToken(refreshToken);
      });
    return () => { cancelled = true; };
  }, [propertyId, refreshToken]);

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

  const fnb = data?.fnb;
  if (!fnb) return (
    <div className="min-h-full bg-[#f6f7f9] px-5 pb-12 pt-8 text-center text-sm text-slate-500">
      No F&amp;B data available.
    </div>
  );

  const currency = data?.property?.baseCurrency || 'NGN';
  const businessDate = data?.businessDate || new Date().toISOString();
  const { metrics, exceptions, outlets, sessions } = fnb;

  const totalExceptions =
    exceptions.openOrders.length +
    exceptions.openSessions.length +
    exceptions.unreviewedVoids.length +
    exceptions.cashVarianceSessions.length;

  const q = searchQuery.trim().toLowerCase();
  const typedOutlets = outlets as FnbOutletRow[];
  const typedSessions = sessions as FnbSessionRow[];
  const filteredOutlets = !q ? typedOutlets : typedOutlets.filter((o) => String(o.name || '').toLowerCase().includes(q));
  const filteredSessions = !q
    ? typedSessions
    : typedSessions.filter((s) =>
        String(s.cashier || '').toLowerCase().includes(q) ||
        String(s.outlet || '').toLowerCase().includes(q) ||
        String(s.terminal || '').toLowerCase().includes(q),
      );

  const exceptionCards = [
    { label: `${exceptions.openOrders.length} Open Orders`, count: exceptions.openOrders.length, cta: 'Resolve', severe: true },
    { label: `${exceptions.openSessions.length} Open POS Session`, count: exceptions.openSessions.length, cta: 'Review', severe: false },
    { label: `${exceptions.unreviewedVoids.length} Unreviewed Voids`, count: exceptions.unreviewedVoids.length, cta: 'Review', severe: false },
    { label: `${exceptions.cashVarianceSessions.length} Cash Variance`, count: exceptions.cashVarianceSessions.length, cta: 'Review', severe: false },
  ];

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-6">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Night Audit · Controls
            </p>
            <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
                <Utensils className="h-5 w-5" />
              </span>
              F&amp;B Activity
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Business Date: <span className="font-mono font-semibold text-slate-900">{format(new Date(businessDate), 'dd MMM yyyy')}</span>
            </p>
            <p className="mt-0.5 text-xs text-slate-400">POS control totals; folio-posted F&amp;B is included in Revenue Reconciliation.</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setRefreshToken((value) => value + 1)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Refresh
            </button>
            <div className={cn('rounded-2xl border px-5 py-3 text-right', totalExceptions > 0 ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50')}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">F&amp;B Status</p>
              <p className={cn('mt-0.5 font-mono text-xl font-bold tabular-nums', totalExceptions > 0 ? 'text-amber-800' : 'text-emerald-700')}>
                {totalExceptions} <span className="text-xs font-semibold">exception{totalExceptions !== 1 ? 's' : ''}</span>
              </p>
            </div>
          </div>
        </header>

        <section className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[
            { label: 'POS Net Revenue', value: money(metrics.netRevenue, currency), cls: 'text-emerald-700' },
            { label: 'POS Gross Sales', value: money(metrics.grossSales, currency), cls: 'text-slate-900' },
            { label: 'Payments', value: money(metrics.payments, currency), cls: 'text-indigo-700' },
            { label: 'Discounts', value: money(metrics.discounts, currency), cls: 'text-amber-700' },
            { label: 'Comps', value: money(metrics.comps, currency), cls: 'text-rose-700' },
            { label: 'Variance', value: money(metrics.variance, currency), cls: Math.abs(metrics.variance || 0) > 0.01 ? 'text-rose-700' : 'text-slate-900' },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{stat.label}</p>
              <p className={cn('mt-2 font-mono text-lg font-bold tabular-nums', stat.cls)}>{stat.value}</p>
            </div>
          ))}
        </section>

        <section className="grid gap-5 xl:grid-cols-[310px_1fr]">
          <div className="h-fit rounded-2xl border border-slate-200/85 bg-white p-5 shadow-xs">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Audit Exceptions</p>
            <div className="space-y-2.5">
              {exceptionCards.map((card) =>
                card.count > 0 ? (
                  <Link
                    key={card.label}
                    href="/night-audit/attention"
                    className={cn(
                      'flex items-center justify-between rounded-xl border p-3 transition',
                      card.severe
                        ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                        : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span className="text-xs font-semibold">{card.label}</span>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider">{card.cta} →</span>
                  </Link>
                ) : (
                  <div key={card.label} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-slate-500">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span className="text-xs font-medium">{card.label}</span>
                  </div>
                ),
              )}
            </div>
          </div>

          <div className="flex flex-col gap-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter outlets, cashiers, or POS terminals..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-xs outline-none placeholder:text-slate-400 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
              <div className="border-b border-slate-200/80 bg-slate-50/50 px-5 py-3.5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Store className="h-4 w-4 text-indigo-600" />
                  Outlet Reconciliation
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70">
                      {['Outlet', 'Orders', 'Gross', 'Disc.', 'Comps', 'Net', 'Payments', 'Variance'].map((h, i) => (
                        <th key={h} className={`px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${i > 1 ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOutlets.map((o, i) => (
                      <tr key={i} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-4 py-3 text-sm font-medium text-slate-900">{o.name}</td>
                        <td className="px-4 py-3 font-mono text-sm tabular-nums text-slate-600">{o.orders}</td>
                        <td className="px-4 py-3 text-right font-mono text-sm tabular-nums text-slate-700">{money(Number(o.gross || 0), currency)}</td>
                        <td className="px-4 py-3 text-right font-mono text-sm tabular-nums text-amber-700">{money(Number(o.discounts || 0), currency)}</td>
                        <td className="px-4 py-3 text-right font-mono text-sm tabular-nums text-rose-700">{money(Number(o.comps || 0), currency)}</td>
                        <td className="px-4 py-3 text-right font-mono text-sm font-bold tabular-nums text-slate-900">{money(Number(o.net || 0), currency)}</td>
                        <td className="px-4 py-3 text-right font-mono text-sm tabular-nums text-emerald-700">{money(Number(o.payments || 0), currency)}</td>
                        <td className={cn('px-4 py-3 text-right font-mono text-sm font-bold tabular-nums', Math.abs(Number(o.variance || 0)) > 0.01 ? 'text-rose-700' : 'text-slate-500')}>
                          {money(Number(o.variance || 0), currency)}
                        </td>
                      </tr>
                    ))}
                    {filteredOutlets.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-slate-500">No matching outlet activity for this date.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
              <div className="border-b border-slate-200/80 bg-slate-50/50 px-5 py-3.5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <MonitorSmartphone className="h-4 w-4 text-sky-600" />
                  POS Sessions
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70">
                      {['Cashier', 'Outlet', 'Terminal', 'Opened', 'Closed', 'Expected', 'Actual', 'Variance', 'Status'].map((h) => (
                        <th key={h} className={`px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${['Expected', 'Actual', 'Variance'].includes(h) ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSessions.map((s) => (
                      <tr key={s.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-4 py-3 text-sm font-medium text-slate-900">{s.cashier}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">{s.outlet}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">{s.terminal}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600">{s.openedAt ? format(new Date(s.openedAt), 'HH:mm') : '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600">{s.closedAt ? format(new Date(s.closedAt), 'HH:mm') : '—'}</td>
                        <td className="px-4 py-3 text-right font-mono text-sm tabular-nums text-slate-700">{money(Number(s.expectedCash || 0), currency)}</td>
                        <td className="px-4 py-3 text-right font-mono text-sm tabular-nums text-slate-700">{s.actualCash === null || s.actualCash === undefined ? '—' : money(Number(s.actualCash), currency)}</td>
                        <td className={cn('px-4 py-3 text-right font-mono text-sm font-bold tabular-nums', Math.abs(Number(s.variance || 0)) > 0.01 ? 'text-rose-700' : 'text-slate-500')}>
                          {money(Number(s.variance || 0), currency)}
                        </td>
                        <td className="px-4 py-3">
                          <span className={cn(
                            'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                            s.status === 'OPEN' ? 'border-amber-200 bg-amber-50 text-amber-800' :
                            s.status === 'CLOSED' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' :
                            'border-slate-200 bg-slate-100 text-slate-600',
                          )}>
                            {String(s.status || '').replace(/_/g, ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredSessions.length === 0 && (
                      <tr><td colSpan={9} className="px-4 py-8 text-center text-sm text-slate-500">No matching POS sessions for this date.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
