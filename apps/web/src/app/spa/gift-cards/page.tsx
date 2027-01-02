'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  CreditCard,
  Gift,
  Printer,
  RefreshCw,
  Search,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { printSpaGiftCardVoucher } from '@/lib/spa/terminal-print';
import { SpaConfirmModal } from '@/components/spa/admin/SpaConfirmModal';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type GiftCardsCache = {
  giftCards: GiftCardRow[];
  summary: Summary;
};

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
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [cards, setCards] = useState<GiftCardRow[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [filter, setFilter] = useState<'ALL' | GiftCardRow['status']>('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [pendingVoidCard, setPendingVoidCard] = useState<GiftCardRow | null>(null);

  // Walk-In Redemption Modal state
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemTarget, setRedeemTarget] = useState<GiftCardRow | null>(null);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeemAmount, setRedeemAmount] = useState('');
  const [redeemRef, setRedeemRef] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  useSpaPageLoading(loading && cards.length === 0);

  const loadCards = useCallback(async (silent = false) => {
    const cacheKey = 'spa_gift_cards';
    const cached = getSpaViewCache<GiftCardsCache>(cacheKey);
    if (cached && !silent) {
      setCards(cached.giftCards);
      setSummary(cached.summary);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const res = await provider.spa.getGiftCards();
      if (res.error) {
        if (!silent && !cached) {
          toast.error(res.error || 'Could not load E-Gift Cards');
        }
        return;
      }
      const data = res.data ?? {};
      const nextCards: GiftCardRow[] = data.giftCards ?? [];
      const nextSummary: Summary = data.summary ?? EMPTY_SUMMARY;
      setCards(nextCards);
      setSummary(nextSummary);
      setSpaViewCache<GiftCardsCache>(cacheKey, { giftCards: nextCards, summary: nextSummary });
    } finally {
      setLoading(false);
    }
  }, [provider]);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  useEffect(() => {
    if (!redeemOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRedeemOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [redeemOpen]);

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

  function openRedeemModal(card?: GiftCardRow) {
    setRedeemTarget(card ?? null);
    setRedeemCode(card?.code ?? '');
    setRedeemAmount(card ? String(card.remainingBalance) : '');
    setRedeemRef('');
    setRedeemOpen(true);
  }

  async function submitRedeem(e: React.FormEvent) {
    e.preventDefault();
    const code = redeemCode.trim().toUpperCase();
    if (!code) {
      toast.error('Enter the gift card code.');
      return;
    }
    const parsedAmount = redeemAmount.trim() ? Number(redeemAmount) : undefined;
    if (parsedAmount !== undefined && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
      toast.error('Enter a valid amount to redeem.');
      return;
    }
    setRedeeming(true);
    try {
      const res = await provider.spa.redeemGiftCard({
        spaLocationId: redeemTarget?.spaLocationId,
        code,
        amount: parsedAmount,
        ref: redeemRef.trim() || null,
      });
      if (res.error) {
        toast.error(res.error || 'Could not redeem gift card');
        return;
      }
      const applied = Number(res.data?.appliedAmount ?? parsedAmount ?? 0);
      const remaining = Number(res.data?.remainingBalance ?? res.data?.giftCard?.remainingBalance ?? 0);
      toast.success(
        isDesktopMode
          ? `Redeemed ${fmtMoney(applied)} offline · Remaining: ${fmtMoney(remaining)} (will sync automatically)`
          : `Redeemed ${fmtMoney(applied)} · Remaining: ${fmtMoney(remaining)}`,
      );
      setRedeemOpen(false);
      setRedeemTarget(null);
      setRedeemCode('');
      setRedeemAmount('');
      setRedeemRef('');
      await loadCards();
    } finally {
      setRedeeming(false);
    }
  }

  async function updateCard(card: GiftCardRow, action: 'ACTIVATE' | 'VOID', skipConfirm = false) {
    if (isDesktopMode) {
      toast.error('Activating or voiding gift cards requires an online connection.');
      return;
    }
    if (action === 'VOID' && !skipConfirm) {
      setPendingVoidCard(card);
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
      setPendingVoidCard(null);
      await loadCards();
    } finally {
      setBusyCode(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 text-slate-100 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
              <CreditCard className="h-5 w-5 text-amber-300" />
              E-Gift Cards
            </h1>
            {isDesktopMode && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-200">
                <WifiOff className="h-3 w-3" /> Offline-Ready
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Manage and redeem walk-in or online gift cards — works for Hotel PMS Spa, Standalone Spa, Mobile Spa, and Offline Desktop.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <button
            type="button"
            onClick={() => openRedeemModal()}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 sm:min-h-[36px]"
          >
            <Gift className="h-3.5 w-3.5" /> Redeem Code
          </button>
        </div>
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
      {loading && cards.length === 0 ? (
        <SpaContentSkeleton variant="cards" rows={4} />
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
                  <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                    {gc.status === 'ACTIVE' && gc.remainingBalance > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openRedeemModal(gc)}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 sm:h-8 sm:min-h-0 sm:flex-none"
                      >
                        <Gift className="h-3.5 w-3.5" /> Redeem
                      </button>
                    )}
                    {gc.status === 'PENDING_PAYMENT' && !isDesktopMode && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateCard(gc, 'ACTIVATE')}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 sm:h-8 sm:min-h-0 sm:flex-none"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Mark Paid
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void printSpaGiftCardVoucher(gc, { isDesktopMode })
                      }
                      className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 text-xs font-semibold text-slate-200 hover:bg-white/[0.1] disabled:opacity-50 sm:h-8 sm:min-h-0"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print Voucher
                    </button>
                    {(gc.status === 'ACTIVE' || gc.status === 'PENDING_PAYMENT') && !isDesktopMode && (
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

      {/* Walk-In Redemption Modal (Bottom Sheet on Mobile) */}
      {redeemOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setRedeemOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Redeem E-Gift Card"
        >
          <form
            onSubmit={submitRedeem}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto overscroll-contain rounded-t-3xl border border-white/10 bg-[#0d192c] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:pb-5"
          >
            <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Gift className="h-4 w-4 text-amber-300" />
                  Redeem Walk-In E-Gift Card
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {isDesktopMode
                    ? 'Deducts locally right away and syncs to the cloud automatically when online.'
                    : 'Deduct full or partial balance for a walk-in treatment, massage, barber, or retail bill.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRedeemOpen(false)}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {redeemTarget && (
              <div className="rounded-xl border border-amber-400/30 bg-[#121614] p-3 text-xs text-amber-100">
                <div className="font-mono font-bold text-amber-300">{redeemTarget.code}</div>
                <div className="mt-0.5 text-[11px] text-slate-300">
                  {redeemTarget.recipientName} · Available:{' '}
                  <strong>{fmtMoney(redeemTarget.remainingBalance, redeemTarget.currency)}</strong>
                </div>
              </div>
            )}

            <label className="block text-xs">
              <span className="text-slate-300">Gift Card Code</span>
              <input
                required
                value={redeemCode}
                onChange={(e) => setRedeemCode(e.target.value.toUpperCase())}
                placeholder="GIFT-XXXXXX-XXXX"
                className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 font-mono text-xs uppercase tracking-wider text-white outline-none focus:border-amber-400 sm:h-10"
              />
            </label>

            <label className="block text-xs">
              <span className="text-slate-300">Amount to Deduct (blank = full balance)</span>
              <input
                type="number"
                min={1}
                step="0.01"
                value={redeemAmount}
                onChange={(e) => setRedeemAmount(e.target.value)}
                placeholder="e.g. 25000"
                className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-amber-400 sm:h-10"
              />
            </label>

            <label className="block text-xs">
              <span className="text-slate-300">Receipt / Appointment # (optional)</span>
              <input
                value={redeemRef}
                onChange={(e) => setRedeemRef(e.target.value)}
                placeholder="e.g. SPA-20261230-1234"
                className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-amber-400 sm:h-10"
              />
            </label>

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setRedeemOpen(false)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 sm:min-h-0 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={redeeming}
                className="min-h-[42px] w-full rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 sm:min-h-0 sm:w-auto"
              >
                {redeeming ? 'Redeeming…' : 'Confirm Redemption'}
              </button>
            </div>
          </form>
        </div>
      )}

      <SpaConfirmModal
        open={Boolean(pendingVoidCard)}
        onOpenChange={(open) => {
          if (!open) setPendingVoidCard(null);
        }}
        tone="danger"
        eyebrow="E-Gift Card Action"
        title={`Void gift card ${pendingVoidCard?.code ?? ''}?`}
        description={
          <span>
            This permanently invalidates{' '}
            <strong className="text-white">{pendingVoidCard?.code}</strong>
            {pendingVoidCard?.recipientName ? (
              <>
                {' '}
                issued to <strong className="text-white">{pendingVoidCard.recipientName}</strong>
              </>
            ) : null}
            . Any remaining balance ({pendingVoidCard ? fmtMoney(pendingVoidCard.remainingBalance, pendingVoidCard.currency) : ''}) will no longer be redeemable.
          </span>
        }
        confirmLabel="Void Gift Card"
        busy={Boolean(pendingVoidCard && busyCode === pendingVoidCard.code)}
        onConfirm={() => {
          if (pendingVoidCard) void updateCard(pendingVoidCard, 'VOID', true);
        }}
      />
    </div>
  );
}
