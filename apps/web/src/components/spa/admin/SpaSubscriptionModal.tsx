'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  CreditCard,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

type SpaPlanOption = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  currency: string;
  monthlyAmount: number | null;
  monthlyPriceIds: string[];
  yearlyAmount: number | null;
  yearlyPriceIds: string[];
  discountPercentage: number;
  rank: number;
  isCurrent: boolean;
  isUpgrade: boolean;
  isDowngrade: boolean;
  features: string[];
};

type SubscriptionPlansPayload = {
  checkoutConfigured: boolean;
  billingPortalUrl: string;
  current: {
    id: string;
    planId: string | null;
    planCode: string | null;
    planName: string;
    status: string;
    periodStart: string;
    periodEnd: string;
    daysRemaining: number;
    cancelAtPeriodEnd: boolean;
    interval: 'month' | 'year';
    upgradeCreditMonth: number;
    upgradeCreditYear: number;
  } | null;
  plans: SpaPlanOption[];
};

function formatCurrency(amountMinor: number, currency = 'NGN') {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: currency.toUpperCase(),
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}

function addIntervalToDate(baseIso: string | null | undefined, interval: 'month' | 'year'): Date {
  const now = new Date();
  const base = baseIso ? new Date(baseIso) : now;
  const start = base > now ? new Date(base) : new Date(now);
  if (interval === 'year') {
    start.setFullYear(start.getFullYear() + 1);
  } else {
    start.setMonth(start.getMonth() + 1);
  }
  return start;
}

export function SpaSubscriptionModal({
  open,
  onClose,
  propertyId,
}: {
  open: boolean;
  onClose: () => void;
  propertyId?: string | null;
}) {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<SubscriptionPlansPayload | null>(null);
  const [mode, setMode] = useState<'renew' | 'change'>('renew');
  const [interval, setInterval] = useState<'month' | 'year'>('year');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await provider.spa.getSubscriptionPlans({ propertyId: propertyId ?? null });
    setLoading(false);
    if (res.error || !res.data) {
      setError(res.error || 'Unable to load available plans right now.');
      return;
    }
    const data = res.data as SubscriptionPlansPayload;
    setPayload(data);

    const cur = data.current;
    const needsRenewal =
      !cur || cur.status === 'PAST_DUE' || cur.status === 'TRIALING' || cur.daysRemaining <= 14;
    const nextMode: 'renew' | 'change' = cur && needsRenewal ? 'renew' : cur ? 'change' : 'change';
    setMode(nextMode);
    setInterval(cur?.interval ?? 'year');

    if (nextMode === 'renew' && cur?.planId) {
      setSelectedPlanId(cur.planId);
    } else {
      const firstUpgrade = data.plans.find((p) => p.isUpgrade);
      const fallbackPlan = data.plans.find((p) => !p.isDowngrade) ?? data.plans[0];
      setSelectedPlanId(firstUpgrade?.id ?? cur?.planId ?? fallbackPlan?.id ?? null);
    }
  }, [provider, propertyId]);

  useEffect(() => {
    if (!open) return;
    void loadPlans();
  }, [open, loadPlans]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  const currentPlan = useMemo(
    () => payload?.plans.find((p) => p.id === payload.current?.planId) ?? null,
    [payload],
  );

  const selectedPlan = useMemo(() => {
    if (!payload) return null;
    if (mode === 'renew') return currentPlan;
    return payload.plans.find((p) => p.id === selectedPlanId) ?? null;
  }, [payload, mode, currentPlan, selectedPlanId]);

  const pricing = useMemo(() => {
    if (!selectedPlan) return null;
    const gross = interval === 'year' ? selectedPlan.yearlyAmount : selectedPlan.monthlyAmount;
    const priceIds = interval === 'year' ? selectedPlan.yearlyPriceIds : selectedPlan.monthlyPriceIds;
    if (gross == null || priceIds.length === 0) return null;

    const isUpgradeProrated = Boolean(
      mode === 'change' &&
        selectedPlan.isUpgrade &&
        payload?.current &&
        payload.current.status !== 'TRIALING',
    );
    const credit = isUpgradeProrated
      ? interval === 'year'
        ? payload?.current?.upgradeCreditYear ?? 0
        : payload?.current?.upgradeCreditMonth ?? 0
      : 0;
    const afterCredit = isUpgradeProrated ? Math.max(100, gross - Math.min(gross, credit)) : gross;
    const discountAmount = Math.round((afterCredit * selectedPlan.discountPercentage) / 100);
    const total = Math.max(0, afterCredit - discountAmount);

    const newExpiry =
      mode === 'renew'
        ? addIntervalToDate(payload?.current?.periodEnd, interval)
        : addIntervalToDate(null, interval);

    return {
      gross,
      credit: isUpgradeProrated ? Math.min(gross, credit) : 0,
      discountAmount,
      total,
      priceIds,
      currency: selectedPlan.currency || 'NGN',
      newExpiry,
    };
  }, [selectedPlan, interval, mode, payload]);

  const handleCheckout = async () => {
    if (!selectedPlan || !pricing) return;
    setSubmitting(true);
    setError(null);
    const res = await provider.spa.createSubscriptionCheckout({
      propertyId: propertyId ?? null,
      planId: selectedPlan.id,
      priceIds: pricing.priceIds,
    });
    if (res.error || !res.data?.url) {
      setSubmitting(false);
      setError(res.error || 'Unable to start Flutterwave checkout.');
      return;
    }
    window.location.assign(res.data.url as string);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spa-sub-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/[0.1] bg-[#0c1624] shadow-2xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-teal-400/25 bg-teal-500/10 text-teal-300">
              <CreditCard className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 id="spa-sub-modal-title" className="truncate text-base font-semibold text-white">
                Renew or Change Plan
              </h2>
              <p className="truncate text-xs text-slate-400">
                Instant checkout via Flutterwave
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-teal-300" />
              <span className="text-xs">Loading plans &amp; pricing…</span>
            </div>
          ) : isDesktopMode ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-100">
              Connect to the internet on your browser or online terminal to renew or change your LodgeCore plan.
            </div>
          ) : (
            <div className="space-y-4">
              {error && (
                <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                  {error}
                </div>
              )}

              {/* Mode Toggle */}
              {payload?.current && (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('renew');
                      if (payload.current?.planId) setSelectedPlanId(payload.current.planId);
                    }}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      mode === 'renew'
                        ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Renew Current
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('change');
                      const firstUpgrade = payload.plans.find((p) => p.isUpgrade);
                      if (firstUpgrade) setSelectedPlanId(firstUpgrade.id);
                    }}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      mode === 'change'
                        ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-400/35'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Change / Upgrade
                  </button>
                </div>
              )}

              {/* Billing Cycle Toggle */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2">
                <span className="text-xs font-medium text-slate-300">Billing cycle</span>
                <div className="inline-flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5">
                  <button
                    type="button"
                    onClick={() => setInterval('month')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      interval === 'month' ? 'bg-white text-slate-900' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setInterval('year')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      interval === 'year' ? 'bg-white text-slate-900' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Annual
                    <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-700">
                      -17%
                    </span>
                  </button>
                </div>
              </div>

              {/* Renew View */}
              {mode === 'renew' && currentPlan && (
                <div className="rounded-xl border border-teal-400/30 bg-teal-500/[0.06] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/30 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                        <Check className="h-3 w-3" /> Current Plan
                      </span>
                      <div className="mt-2 text-base font-semibold text-white">{currentPlan.name}</div>
                      {payload?.current && (
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                          <CalendarClock className="h-3.5 w-3.5 text-teal-300" />
                          Expires{' '}
                          {new Date(payload.current.periodEnd).toLocaleDateString('en-GB', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}{' '}
                          <span className="text-teal-300">({payload.current.daysRemaining}d left)</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                    Renewing stacks directly onto your existing expiry date — you never lose remaining days.
                  </p>
                </div>
              )}

              {/* Change / Upgrade Plan Selector */}
              {mode === 'change' && payload && (
                <div className="space-y-2.5">
                  {payload.plans.map((plan) => {
                    const price = interval === 'year' ? plan.yearlyAmount : plan.monthlyAmount;
                    const selected = selectedPlanId === plan.id;
                    const disabled = plan.isDowngrade || price == null;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSelectedPlanId(plan.id)}
                        className={`w-full rounded-xl border p-3.5 text-left transition ${
                          selected
                            ? 'border-teal-400/60 bg-teal-500/10 ring-1 ring-teal-400/30'
                            : disabled
                              ? 'cursor-not-allowed border-white/[0.05] bg-[#08111e]/60 opacity-55'
                              : 'border-white/[0.08] bg-[#08111e] hover:border-white/[0.18]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-white">{plan.name}</span>
                              {plan.isCurrent && (
                                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                                  Current
                                </span>
                              )}
                              {plan.isUpgrade && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  <Sparkles className="h-2.5 w-2.5" /> Upgrade
                                </span>
                              )}
                              {plan.isDowngrade && (
                                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-slate-400">
                                  Via support
                                </span>
                              )}
                            </div>
                            {plan.description && (
                              <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                                {plan.description}
                              </p>
                            )}
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-sm font-bold text-white tabular-nums">
                              {price != null ? formatCurrency(price, plan.currency) : '—'}
                            </div>
                            <div className="text-[10px] text-slate-400">/{interval === 'year' ? 'yr' : 'mo'}</div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Summary Breakdown */}
              {selectedPlan && pricing && (
                <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#08111e] p-4 text-xs">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>
                      {selectedPlan.name} ({interval === 'year' ? 'Annual' : 'Monthly'})
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatCurrency(pricing.gross, pricing.currency)}
                    </span>
                  </div>
                  {pricing.credit > 0 && (
                    <div className="flex items-center justify-between text-emerald-300">
                      <span>Unused time credit</span>
                      <span className="font-medium tabular-nums">
                        −{formatCurrency(pricing.credit, pricing.currency)}
                      </span>
                    </div>
                  )}
                  {pricing.discountAmount > 0 && (
                    <div className="flex items-center justify-between text-emerald-300">
                      <span>Organisation discount ({selectedPlan.discountPercentage}%)</span>
                      <span className="font-medium tabular-nums">
                        −{formatCurrency(pricing.discountAmount, pricing.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-white/[0.07] pt-2 text-slate-300">
                    <span>New expiry date</span>
                    <span className="font-semibold text-white">
                      {pricing.newExpiry.toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/[0.07] pt-2.5 text-sm">
                    <span className="font-semibold text-white">Total due today</span>
                    <span className="text-base font-bold text-teal-300 tabular-nums">
                      {formatCurrency(pricing.total, pricing.currency)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer CTA */}
        <div className="space-y-2.5 border-t border-white/[0.07] bg-[#0a1320] px-5 py-4">
          {!loading && !isDesktopMode && payload?.checkoutConfigured && selectedPlan && pricing ? (
            <button
              type="button"
              disabled={submitting || selectedPlan.isDowngrade}
              onClick={() => void handleCheckout()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2dd4bf] to-[#14b8a6] px-4 text-sm font-semibold text-[#041d1a] transition hover:brightness-105 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Opening secure checkout…
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Pay {formatCurrency(pricing.total, pricing.currency)} via Flutterwave
                </>
              )}
            </button>
          ) : !loading && !isDesktopMode && payload && !payload.checkoutConfigured ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-center text-xs text-amber-200">
              Online checkout is temporarily unavailable. Please contact support to renew.
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-400" />
              Encrypted billing
            </span>
            {payload?.billingPortalUrl && (
              <a
                href={payload.billingPortalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-slate-300 transition hover:text-teal-300"
              >
                Invoices &amp; PDF receipts
                <ArrowUpRight className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
