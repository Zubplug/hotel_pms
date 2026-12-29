'use client';

import React, { useEffect, useState } from 'react';
import { formatSpaMoney } from '@hotel-pms/types';

type CurrencyInfo = {
  enableMultiCurrency: boolean;
  baseCurrency: string;
  displayCurrency: string;
  displayRateFromBase: number;
  estimatedLocalCurrency: string | null;
  estimatedLocalRateFromBase: number | null;
};

const cache = new Map<string, Promise<CurrencyInfo | null>>();

function fetchCurrencyInfo(slug: string): Promise<CurrencyInfo | null> {
  const existing = cache.get(slug);
  if (existing) return existing;
  const promise = fetch(`/api/public/spa/${encodeURIComponent(slug)}/currency`)
    .then(async (res) => (res.ok ? ((await res.json()) as CurrencyInfo) : null))
    .catch(() => null);
  cache.set(slug, promise);
  return promise;
}

function formatLocalEstimate(amount: number, currencyCode: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
      currencyDisplay: 'code',
      maximumFractionDigits: amount >= 1000 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${currencyCode} ${Math.round(amount).toLocaleString('en-US')}`;
  }
}

/**
 * Displays a concise live-FX note under checkout totals for Mobile Spa properties
 * with Multi-Currency enabled. Shows e.g. `≈ ARS 15,000 · charged as $10.00 USD`
 * when a visitor's local currency falls back to USD for Flutterwave.
 */
export function CurrencyEstimateNote({
  slug,
  baseAmount,
}: {
  slug: string;
  baseAmount: number;
}) {
  const [info, setInfo] = useState<CurrencyInfo | null>(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    fetchCurrencyInfo(slug).then((data) => {
      if (active) setInfo(data);
    });
    return () => {
      active = false;
    };
  }, [slug]);

  if (!info || !info.enableMultiCurrency || baseAmount <= 0) return null;
  if (info.displayCurrency === info.baseCurrency && !info.estimatedLocalCurrency) return null;

  const chargedAmount = baseAmount * (info.displayRateFromBase || 1);
  const chargedLabel = `${formatSpaMoney(chargedAmount, info.displayCurrency)} ${info.displayCurrency}`;

  if (info.estimatedLocalCurrency && info.estimatedLocalRateFromBase) {
    const localAmount = baseAmount * info.estimatedLocalRateFromBase;
    const localLabel = formatLocalEstimate(localAmount, info.estimatedLocalCurrency);
    return (
      <p className="mt-1 text-right text-[11px] font-medium text-[color:var(--muted)]">
        ≈ {localLabel} · charged as <span className="font-semibold text-[color:var(--ink-2)]">{chargedLabel}</span>
      </p>
    );
  }

  return (
    <p className="mt-1 text-right text-[11px] font-medium text-[color:var(--muted)]">
      Charged as <span className="font-semibold text-[color:var(--ink-2)]">{chargedLabel}</span>
    </p>
  );
}
