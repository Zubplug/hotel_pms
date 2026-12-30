'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  CreditCard,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';

type GiftCardRow = {
  code: string;
  amount: number;
  remainingBalance: number;
  currency: string;
  status: 'PENDING_PAYMENT' | 'ACTIVE' | 'REDEEMED' | 'VOIDED';
  recipientName: string;
  recipientEmail: string;
  senderName: string;
  senderEmail: string;
  message?: string | null;
  providerRef?: string | null;
  createdAt: string;
  activatedAt?: string | null;
  redemptions?: Array<{ amount: number; ref: string; redeemedAt: string }>;
  spaLocationId: string;
  locationName: string;
};

type Summary = {
  totalCount: number;
  activeCount: number;
  pendingCount: number;
  redeemedCount: number;
  voidedCount: number;
  totalSold: number;
  outstandingBalance: number;
};

const EMPTY_SUMMARY: Summary = {
  totalCount: 0,
  activeCount: 0,
  pendingCount: 0,
  redeemedCount: 0,
  voidedCount: 0,
  totalSold: 0,
  outstandingBalance: 0,
};

const STATUS_STYLE: Record<GiftCardRow['status'], string> = {
  ACTIVE: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
  PENDING_PAYMENT: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
  REDEEMED: 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30',
  VOIDED: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
};

function fmtMoney(amount: number, currency = 'NGN'): string {
  const code = (currency || 'NGN').toUpperCase();
  const num = Number(amount || 0);
  if (code === 'NGN') return `₦${num.toLocaleString('en-NG')}`;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${code} ${num.toLocaleString('en-US')}`;
  }
}

export default function SpaGiftCardsAdminPage() {
  const [cards, setCards] = useState<GiftCardRow[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [filter, setFilter] = useState<'ALL' | GiftCardRow['status']>('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/spa/gift-cards', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not load E-Gift Cards');
        return;
      }
      setCards(json.giftCards ?? []);
      setSummary(json.summary ?? EMPTY_SUMMARY);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((c) => {
      if (filter !== 'ALL' && c.status !== filter) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.recipientName.toLowerCase().includes(q) ||
        c.recipientEmail.toLowerCase().includes(q) ||
        c.senderName.toLowerCase().includes(q) ||
        c.senderEmail.toLowerCase().includes(q)
      );
    });
  }, [cards, filter, query]);

  async function updateCard(card: GiftCardRow, action: 'ACTIVATE' | 'VOID') {
    if (
      action === 'VOID' &&
      !window.confirm(`Void E-Gift Card ${card.code}? Its remaining balance will be set to 0.`)
    ) {
      return;
    }
    setBusyCode(card.code);
    try {
      const res = await fetch('/api/v1/spa/gift-cards', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spaLocationId: card.spaLocationId,
          code: card.code,
          action,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not update gift card');
        return;
      }
      toast.success(
        action === 'ACTIVATE'
          ? `Gift card ${card.code} activated and ready to redeem`
          : `Gift card ${card.code} voided`,
      );
      await loadCards();
    } finally {
      setBusyCode(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 text-slate-100 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
            <CreditCard className="h-5 w-5 text-amber-300" />
            E-Gift Cards
          </h1>
          <p className="text-xs text-slate-400">
            Manage digital gift cards sold on your online portal — works for Hotel PMS Spa, Standalone Spa, and Mobile Spa.
          </p>
        </div>
        <button
          type="button"
          onClick={loadCards}
          className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold hover:bg-white/10 sm:min-h-[36px] sm:w-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
          <div className="text-[11px] text-slate-400">Total Sold</div>
          <div className="mt-1 text-lg font-bold text-amber-300">{fmtMoney(summary.totalSold)}</div>
          <div className="text-[10px] text-slate-500">{summary.totalCount} card(s) issued</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
          <div className="text-[11px] text-slate-400">Outstanding Balance</div>
          <div className="mt-1 text-lg font-bold text-emerald-300">
            {fmtMoney(summary.outstandingBalance)}
          </div>
          <div className="text-[10px] text-slate-500">{summary.activeCount} active card(s)</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
          <div className="text-[11px] text-slate-400">Pending Payment</div>
          <div className="mt-1 text-lg font-bold text-amber-200">{summary.pendingCount}</div>
          <div className="text-[10px] text-slate-500">Awaiting transfer/POS</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
          <div className="text-[11px] text-slate-400">Fully Redeemed</div>
          <div className="mt-1 text-lg font-bold text-cyan-300">{summary.redeemedCount}</div>
          <div className="text-[10px] text-slate-500">{summary.voidedCount} voided</div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', 'All'],
              ['ACTIVE', 'Active'],
              ['PENDING_PAYMENT', 'Pending'],
              ['REDEEMED', 'Redeemed'],
              ['VOIDED', 'Voided'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`min-h-[36px] rounded-full border px-3.5 py-1.5 text-[11px] font-semibold transition sm:min-h-0 sm:px-3 sm:py-1 ${
                filter === value
                  ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search code, recipient, sender…"
            className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#0b1727] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400 sm:h-9 sm:min-h-0"
          />
        </div>
      </div>

      {/* Cards List */}
      {loading ? (
        <p className="text-sm text-slate-400">Loading E-Gift Cards…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-xs text-slate-400">
          No E-Gift Cards match your current filter. Customers can purchase digital gift cards directly from your online spa portal homepage.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((gc) => {
            const busy = busyCode === gc.code;
            const redemptionsCount = gc.redemptions?.length ?? 0;
            return (
              <div
                key={`${gc.spaLocationId}-${gc.code}`}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1727] p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded-lg border border-amber-400/35 bg-[#121614] px-2.5 py-1 text-xs font-bold tracking-wider text-amber-200">
                      {gc.code}
                    </code>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_STYLE[gc.status]}`}
                    >
                      {gc.status.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] text-slate-400">{gc.locationName}</span>
                  </div>
                  <div className="text-xs text-slate-200">
                    <strong>For:</strong> {gc.recipientName} ({gc.recipientEmail}) ·{' '}
                    <strong>From:</strong> {gc.senderName} ({gc.senderEmail})
                  </div>
                  {gc.message && (
                    <p className="text-[11px] italic text-slate-400">“{gc.message}”</p>
                  )}
                  <div className="text-[10px] text-slate-500">
                    Created {new Date(gc.createdAt).toLocaleString()}
                    {redemptionsCount > 0 ? ` · ${redemptionsCount} redemption(s)` : ''}
                  </div>
                </div>

                <div className="flex flex-col gap-2.5 sm:items-end">
                  <div className="sm:text-right">
                    <div className="text-sm font-bold text-amber-300">
                      {fmtMoney(gc.remainingBalance, gc.currency)}
                      <span className="ml-1 text-[10px] font-normal text-slate-400">
                        / {fmtMoney(gc.amount, gc.currency)}
                      </span>
                    </div>
                  </div>
                  <div className="flex w-full gap-2 sm:w-auto">
                    {gc.status === 'PENDING_PAYMENT' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateCard(gc, 'ACTIVATE')}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 sm:h-8 sm:min-h-0 sm:flex-none"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Mark Paid
                      </button>
                    )}
                    {(gc.status === 'ACTIVE' || gc.status === 'PENDING_PAYMENT') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateCard(gc, 'VOID')}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 sm:h-8 sm:min-h-0"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Void
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
