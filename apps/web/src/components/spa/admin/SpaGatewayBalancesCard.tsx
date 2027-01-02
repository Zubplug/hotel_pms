'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Clock3, Landmark } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type GatewayAccount = {
  provider: 'FLUTTERWAVE' | 'PAYSTACK';
  label: string;
  target: string;
  currency: string;
  availableBalance: number | null;
  ledgerBalance: number | null;
  pendingSettlement: number | null;
  error: string | null;
};

type GatewayBalancesPayload = {
  configured: boolean;
  cached: boolean;
  fetchedAt: string;
  accounts: GatewayAccount[];
};

const CACHE_KEY = 'spa_gateway_balances';

export function SpaGatewayBalancesCard({
  variant = 'card',
  propertyId,
  className = '',
}: {
  variant?: 'card' | 'pill';
  propertyId?: string | null;
  className?: string;
}) {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [data, setData] = useState<GatewayBalancesPayload | null>(() =>
    getSpaViewCache<GatewayBalancesPayload>(CACHE_KEY),
  );

  const loadBalances = useCallback(async () => {
    if (isDesktopMode) return;
    const res = await provider.spa.getGatewayBalances({ propertyId: propertyId ?? null, refresh: false });
    if (res.error || !res.data) return;
    const payload = res.data as GatewayBalancesPayload;
    setData(payload);
    setSpaViewCache(CACHE_KEY, payload);
  }, [provider, isDesktopMode, propertyId]);

  useEffect(() => {
    void loadBalances();
  }, [loadBalances]);

  // Never render on offline desktop or when property has no own CUSTOMER gateway configured
  if (isDesktopMode || !data?.configured || data.accounts.length === 0) {
    return null;
  }

  if (variant === 'pill') {
    const flw = data.accounts.find((a) => a.provider === 'FLUTTERWAVE' && a.availableBalance != null) ?? data.accounts[0];
    if (!flw || flw.availableBalance == null) return null;
    const shortName = flw.provider === 'FLUTTERWAVE' ? 'FLW' : 'Paystack';
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-teal-400/25 bg-teal-500/10 px-3 py-1 text-[11px] font-semibold text-teal-200 tabular-nums ${className}`}
        title={
          flw.pendingSettlement != null && flw.pendingSettlement > 0
            ? `Available: ${formatNaira(flw.availableBalance)} · Pending settlement: ${formatNaira(flw.pendingSettlement)}`
            : `${flw.label} available balance`
        }
      >
        <Landmark className="h-3 w-3 shrink-0" />
        {shortName} Avail: {formatNaira(flw.availableBalance)}
        {flw.pendingSettlement != null && flw.pendingSettlement > 0 && (
          <span className="text-teal-300/75">
            (+{formatNaira(flw.pendingSettlement)} pending)
          </span>
        )}
      </span>
    );
  }

  const updatedLabel = data.fetchedAt
    ? new Date(data.fetchedAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <section
      className={`rounded-2xl border border-white/[0.08] bg-[#0c1624] p-4 sm:p-5 ${className}`}
    >
      {/* Compact Header — no wrapping button clutter */}
      <div className="mb-3.5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-teal-400/25 bg-teal-500/10 text-teal-300">
            <Landmark className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-white">Gateway Balances</h3>
            <p className="truncate text-[11px] text-slate-400">
              Connected payout &amp; settlement account{data.accounts.length > 1 ? 's' : ''}
            </p>
          </div>
        </div>
        {updatedLabel && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 tabular-nums">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            {updatedLabel}
          </span>
        )}
      </div>

      {/* Account Tiles — balanced mobile-first hierarchy */}
      <div className={`grid gap-3 ${data.accounts.length > 1 ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
        {data.accounts.map((acc) => {
          const isFlw = acc.provider === 'FLUTTERWAVE';
          const effectiveLedger =
            acc.availableBalance != null
              ? Math.max(acc.availableBalance, acc.ledgerBalance ?? 0)
              : acc.ledgerBalance;

          return (
            <div
              key={`${acc.provider}-${acc.target}`}
              className="rounded-xl border border-white/[0.07] bg-[#08111e] p-4"
            >
              {/* Provider Row */}
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <span
                    className={`h-2 w-2 rounded-full ${isFlw ? 'bg-amber-400' : 'bg-sky-400'}`}
                    aria-hidden="true"
                  />
                  {acc.label}
                </span>
                <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-slate-300">
                  {acc.currency}
                </span>
              </div>

              {acc.error ? (
                <p className="mt-3 text-xs text-amber-300/90">{acc.error}</p>
              ) : (
                <>
                  {/* Hero Available Balance */}
                  <div className="mt-3">
                    <div className="text-[11px] font-medium text-slate-400">Available balance</div>
                    <div className="mt-0.5 text-2xl font-bold tracking-tight text-teal-300 tabular-nums">
                      {acc.availableBalance != null ? formatNaira(acc.availableBalance) : '—'}
                    </div>
                  </div>

                  {/* Balanced 2-column Sub-metrics — zero orphan row on mobile */}
                  <div className="mt-3.5 grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-[11px] text-slate-400">
                        <Clock3 className="h-3 w-3 shrink-0 text-amber-300/80" />
                        <span className="truncate">Pending</span>
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-amber-200 tabular-nums">
                        {acc.pendingSettlement != null ? formatNaira(acc.pendingSettlement) : '—'}
                      </div>
                    </div>
                    <div className="min-w-0 border-l border-white/[0.06] pl-3">
                      <div className="truncate text-[11px] text-slate-400">Total ledger</div>
                      <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                        {effectiveLedger != null ? formatNaira(effectiveLedger) : '—'}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
