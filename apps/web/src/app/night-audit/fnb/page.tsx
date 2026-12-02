'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useProperty } from '@/components/PropertyProvider';
import {
  AlertTriangle, CheckCircle2, Loader2, Utensils,
  Store, MonitorSmartphone, RefreshCw, Search
} from 'lucide-react';
import { format } from 'date-fns';

const PAGE_BG = { background: 'linear-gradient(160deg, #060b18 0%, #080e1f 60%, #0a0c22 100%)' };

const money = (value: number, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0));

import type { NightAuditData } from '@/types/night-audit';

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
        if (!cancelled) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load F&B audit data');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadedToken(refreshToken);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId, refreshToken]);

  if (loading && !data) return (
    <div className="flex min-h-[60vh] items-center justify-center" style={PAGE_BG}>
      <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
    </div>
  );

  if (error && !data) return (
    <div className="min-h-full px-5 pb-12 pt-8" style={PAGE_BG}>
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] p-5 text-sm text-rose-300">{error}</div>
    </div>
  );

  const fnb = data?.fnb;
  if (!fnb) return (
    <div className="min-h-full px-5 pb-12 pt-8 text-center text-slate-400" style={PAGE_BG}>
      No F&B data available.
    </div>
  );

  const currency = data?.property?.baseCurrency || 'NGN';
  const businessDate = data?.businessDate || new Date().toISOString();

  // Metrics
  const { metrics, exceptions, outlets, sessions } = fnb;

  const totalExceptions =
    exceptions.openOrders.length +
    exceptions.openSessions.length +
    exceptions.unreviewedVoids.length +
    exceptions.cashVarianceSessions.length;

  const q = searchQuery.trim().toLowerCase();
  const typedOutlets = outlets as FnbOutletRow[];
  const typedSessions = sessions as FnbSessionRow[];
  const filteredOutlets = !q
    ? typedOutlets
    : typedOutlets.filter((o) => String(o.name || '').toLowerCase().includes(q));
  const filteredSessions = !q
    ? typedSessions
    : typedSessions.filter(
        (s) =>
          String(s.cashier || '').toLowerCase().includes(q) ||
          String(s.outlet || '').toLowerCase().includes(q) ||
          String(s.terminal || '').toLowerCase().includes(q),
      );

  const exceptionCards = [
    {
      label: `${exceptions.openOrders.length} Open Orders`,
      count: exceptions.openOrders.length,
      cta: 'Resolve',
      activeCls: 'border-rose-400/25 bg-rose-400/[0.08] hover:border-rose-400/45',
      iconCls: 'text-rose-400',
      textCls: 'text-rose-200',
      ctaCls: 'text-rose-300',
    },
    {
      label: `${exceptions.openSessions.length} Open POS Session`,
      count: exceptions.openSessions.length,
      cta: 'Review',
      activeCls: 'border-amber-400/25 bg-amber-400/[0.08] hover:border-amber-400/45',
      iconCls: 'text-amber-400',
      textCls: 'text-amber-200',
      ctaCls: 'text-amber-300',
    },
    {
      label: `${exceptions.unreviewedVoids.length} Unreviewed Voids`,
      count: exceptions.unreviewedVoids.length,
      cta: 'Review',
      activeCls: 'border-amber-400/25 bg-amber-400/[0.08] hover:border-amber-400/45',
      iconCls: 'text-amber-400',
      textCls: 'text-amber-200',
      ctaCls: 'text-amber-300',
    },
    {
      label: `${exceptions.cashVarianceSessions.length} Cash Variance`,
      count: exceptions.cashVarianceSessions.length,
      cta: 'Review',
      activeCls: 'border-amber-400/25 bg-amber-400/[0.08] hover:border-amber-400/45',
      iconCls: 'text-amber-400',
      textCls: 'text-amber-200',
      ctaCls: 'text-amber-300',
    },
  ];

  return (
    <div className="min-h-full px-4 pb-16 pt-6 sm:px-6 sm:pt-8 md:px-8" style={PAGE_BG}>
      <div className="mx-auto max-w-[1540px] space-y-6">

        {/* ── Header ── */}
        <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-indigo-400/80">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
              Night Audit / Controls
            </div>
            <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-rose-400/25"
                style={{ background: 'linear-gradient(135deg,rgba(244,63,94,0.2),rgba(225,29,72,0.15))', boxShadow: '0 0 24px rgba(244,63,94,0.2)' }}>
                <Utensils className="h-5 w-5 text-rose-300" />
              </span>
              F&B Activity
            </h1>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-500">
              Business Date:
              <span className="font-mono font-bold text-slate-300">{format(new Date(businessDate), 'dd MMM yyyy')}</span>
            </p>
            <p className="mt-1 text-[11px] text-slate-600">POS control totals; folio-posted F&B is included in Revenue Reconciliation.</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => setRefreshToken((value) => value + 1)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 text-sm font-semibold text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-200"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <div className={`flex flex-col items-end rounded-[20px] border px-6 py-4 ${
              totalExceptions > 0 ? 'border-amber-400/25 bg-amber-400/[0.07]' : 'border-emerald-400/20 bg-emerald-400/[0.06]'
            }`}>
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">F&B Status</p>
              <p className={`mt-1 text-3xl font-bold tabular-nums ${totalExceptions > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                {totalExceptions} <span className="text-base font-semibold">exception{totalExceptions !== 1 ? 's' : ''}</span>
              </p>
            </div>
          </div>
        </header>

        {/* ── First-Class Metrics ── */}
        <section className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[
            { label: 'POS Net Revenue', value: money(metrics.netRevenue, currency), accent: 'border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-300' },
            { label: 'POS Gross Sales', value: money(metrics.grossSales, currency), accent: 'border-slate-600/40 bg-slate-600/10 text-slate-300' },
            { label: 'Payments', value: money(metrics.payments, currency), accent: 'border-indigo-400/20 bg-indigo-400/[0.07] text-indigo-300' },
            { label: 'Discounts', value: money(metrics.discounts, currency), accent: 'border-amber-400/20 bg-amber-400/[0.07] text-amber-300' },
            { label: 'Comps', value: money(metrics.comps, currency), accent: 'border-rose-400/20 bg-rose-400/[0.07] text-rose-300' },
            { label: 'Variance', value: money(metrics.variance, currency), accent: 'border-orange-400/20 bg-orange-400/[0.07] text-orange-300' },
          ].map(stat => (
            <div key={stat.label} className={`flex flex-col gap-3 rounded-[20px] border p-5 ${stat.accent}`}>
              <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">{stat.label}</p>
              <p className="text-2xl font-bold text-white tabular-nums">{stat.value}</p>
            </div>
          ))}
        </section>

        {/* ── Main Grid ── */}
        <section className="grid gap-5 xl:grid-cols-[320px_1fr]">

          {/* AUDIT EXCEPTIONS */}
          <div className="flex flex-col gap-4">
            <div className="rounded-[20px] border border-white/[0.06] p-5" style={{ background: 'rgba(255,255,255,0.025)' }}>
              <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.2em] text-white">Audit Exceptions</p>
              
              <div className="space-y-3">
                {exceptionCards.map((card) =>
                  card.count > 0 ? (
                    <Link
                      key={card.label}
                      href="/night-audit/attention"
                      className={`flex items-center justify-between rounded-xl border p-3 transition ${card.activeCls}`}
                    >
                      <div className="flex items-center gap-2.5">
                        <AlertTriangle className={`h-4 w-4 ${card.iconCls}`} />
                        <span className={`text-sm font-semibold ${card.textCls}`}>{card.label}</span>
                      </div>
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${card.ctaCls}`}>
                        {card.cta} &rarr;
                      </span>
                    </Link>
                  ) : (
                    <div
                      key={card.label}
                      className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-white/[0.02] p-3"
                    >
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-500/50" />
                        <span className="text-sm font-semibold text-slate-500">{card.label}</span>
                      </div>
                    </div>
                  ),
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Tables */}
          <div className="flex flex-col gap-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter outlets, cashiers, or POS terminals..."
                className="w-full rounded-2xl border border-white/[0.07] bg-[#04070f] py-2.5 pl-10 pr-4 text-xs text-white outline-none placeholder:text-slate-500 focus:border-indigo-400/50"
              />
            </div>

            {/* OUTLET RECONCILIATION */}
            <div className="overflow-hidden rounded-[20px] border border-white/[0.06]" style={{ background: 'rgba(255,255,255,0.025)' }}>
              <div className="border-b border-white/[0.06] px-5 py-4">
                <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Store className="h-4 w-4 text-indigo-400" />
                  Outlet Reconciliation
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr style={{ background: 'rgba(255,255,255,0.02)' }} className="border-b border-white/[0.06]">
                      {['Outlet', 'Orders', 'Gross', 'Disc.', 'Comps', 'Net', 'Payments', 'Variance'].map((h, i) => (
                        <th key={h} className={`px-4 py-3 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500 ${i > 1 ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {filteredOutlets.map((o, i: number) => (
                      <tr key={i} className="transition-colors hover:bg-white/[0.02]">
                        <td className="px-4 py-3 text-sm font-semibold text-slate-200">{o.name}</td>
                        <td className="px-4 py-3 text-sm tabular-nums text-slate-400">{o.orders}</td>
                        <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-300">{money(Number(o.gross || 0), currency)}</td>
                        <td className="px-4 py-3 text-right text-sm tabular-nums text-amber-400/80">{money(Number(o.discounts || 0), currency)}</td>
                        <td className="px-4 py-3 text-right text-sm tabular-nums text-rose-400/80">{money(Number(o.comps || 0), currency)}</td>
                        <td className="px-4 py-3 text-right text-sm font-bold tabular-nums text-white">{money(Number(o.net || 0), currency)}</td>
                        <td className="px-4 py-3 text-right text-sm tabular-nums text-emerald-400/80">{money(Number(o.payments || 0), currency)}</td>
                        <td className={`px-4 py-3 text-right text-sm font-bold tabular-nums ${Math.abs(Number(o.variance || 0)) > 0.01 ? 'text-rose-400' : 'text-slate-500'}`}>
                          {money(Number(o.variance || 0), currency)}
                        </td>
                      </tr>
                    ))}
                    {filteredOutlets.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-6 text-center text-sm text-slate-500">No matching outlet activity for this date.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* POS SESSIONS */}
            <div className="overflow-hidden rounded-[20px] border border-white/[0.06]" style={{ background: 'rgba(255,255,255,0.025)' }}>
              <div className="border-b border-white/[0.06] px-5 py-4">
                <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                  <MonitorSmartphone className="h-4 w-4 text-sky-400" />
                  POS Sessions
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr style={{ background: 'rgba(255,255,255,0.02)' }} className="border-b border-white/[0.06]">
                      {['Cashier', 'Outlet', 'Terminal', 'Opened', 'Closed', 'Expected', 'Actual', 'Variance', 'Status'].map((h) => (
                        <th key={h} className={`px-4 py-3 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500 ${['Expected', 'Actual', 'Variance'].includes(h) ? 'text-right' : 'text-left'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {filteredSessions.map((s) => (
                      <tr key={s.id} className="transition-colors hover:bg-white/[0.02]">
                        <td className="px-4 py-3 text-sm font-semibold text-slate-200">{s.cashier}</td>
                        <td className="px-4 py-3 text-xs text-slate-400">{s.outlet}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">{s.terminal}</td>
                        <td className="px-4 py-3 text-xs tabular-nums text-slate-400">{s.openedAt ? format(new Date(s.openedAt), 'HH:mm') : '—'}</td>
                        <td className="px-4 py-3 text-xs tabular-nums text-slate-400">{s.closedAt ? format(new Date(s.closedAt), 'HH:mm') : '—'}</td>
                        <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-300">{money(Number(s.expectedCash || 0), currency)}</td>
                        <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-300">{s.actualCash === null || s.actualCash === undefined ? '—' : money(Number(s.actualCash), currency)}</td>
                        <td className={`px-4 py-3 text-right text-sm font-bold tabular-nums ${Math.abs(Number(s.variance || 0)) > 0.01 ? 'text-rose-400' : 'text-slate-500'}`}>
                          {money(Number(s.variance || 0), currency)}
                        </td>
                        <td className="px-4 py-3 text-left">
                          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                            s.status === 'OPEN' ? 'border-amber-400/30 bg-amber-400/10 text-amber-300' :
                            s.status === 'CLOSED' ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' :
                            'border-slate-500/30 bg-slate-500/10 text-slate-400'
                          }`}>
                            {String(s.status || '').replace(/_/g, ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredSessions.length === 0 && (
                      <tr><td colSpan={9} className="px-4 py-6 text-center text-sm text-slate-500">No matching POS sessions for this date.</td></tr>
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
