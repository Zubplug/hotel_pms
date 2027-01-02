'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Clock3, Landmark, RefreshCw } from 'lucide-react';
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
  const [refreshing, setRefreshing] = useState(false);

  const loadBalances = useCallback(
    async (refresh = false) => {
      if (isDesktopMode) return;
      if (refresh) setRefreshing(true);
      try {
        const res = await provider.spa.getGatewayBalances({ propertyId: propertyId ?? null, refresh });
        if (res.error || !res.data) return;
        const payload = res.data as GatewayBalancesPayload;
        setData(payload);
        setSpaViewCache(CACHE_KEY, payload);
      } finally {
        if (refresh) setRefreshing(false);
      }
    },
    [provider, isDesktopMode, propertyId],
  );

  useEffect(() => {
    void loadBalances(false);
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

  return (
    <div
      className={`rounded-2xl border border-white/[0.08] bg-[#0b1526]/85 p-4 sm:p-5 ${className}`}
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-teal-400/25 bg-teal-500/10 text-teal-300">
            <Landmark className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-white">Gateway Balances &amp; Settlements</h3>
            <p className="text-[11px] text-slate-400">
              Live funds from your connected payment account(s)
              {data.fetchedAt && (
                <>
                  {' · '}
                  <span className="tabular-nums">
                    Updated {new Date(data.fetchedAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadBalances(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className={`grid gap-3 ${data.accounts.length > 1 ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
        {data.accounts.map((acc) => {
          const isFlw = acc.provider === 'FLUTTERWAVE';
          return (
            <div
              key={`${acc.provider}-${acc.target}`}
              className="rounded-xl border border-white/[0.07] bg-[#08111e] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-white">
                  <span
                    className={`h-2 w-2 rounded-full ${isFlw ? 'bg-amber-400' : 'bg-sky-400'}`}
                    aria-hidden="true"
                  />
                  {acc.label}
                </span>
                <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                  {acc.currency}
                </span>
              </div>

              {acc.error ? (
                <p className="mt-3 text-xs text-amber-300/90">{acc.error}</p>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <div className="text-[11px] text-slate-400">Available</div>
                    <div className="mt-0.5 text-lg font-semibold text-teal-300 tabular-nums">
                      {acc.availableBalance != null ? formatNaira(acc.availableBalance) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock3 className="h-3 w-3 text-amber-300/80" />
                      Pending Settlement
                    </div>
                    <div className="mt-0.5 text-lg font-semibold text-amber-200 tabular-nums">
                      {acc.pendingSettlement != null ? formatNaira(acc.pendingSettlement) : '—'}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <div className="text-[11px] text-slate-400">Total Ledger</div>
                    <div className="mt-0.5 text-lg font-semibold text-white tabular-nums">
                      {acc.ledgerBalance != null ? formatNaira(acc.ledgerBalance) : '—'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
