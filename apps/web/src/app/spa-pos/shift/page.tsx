'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  Printer,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import type { ShiftOverviewPayload } from '@/components/spa/pos/types';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

export default function SpaPosShiftPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [data, setData] = useState<ShiftOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Forms
  const [openingCash, setOpeningCash] = useState('0');
  const [openNotes, setOpenNotes] = useState('');
  const [moveDir, setMoveDir] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [moveAmount, setMoveAmount] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [actualCash, setActualCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  const loadShift = useCallback(async (silent = false) => {
    const cacheKey = 'spa_pos_shift';
    const cached = !silent ? getSpaViewCache<ShiftOverviewPayload>(cacheKey) : null;
    if (cached) {
      setData(cached);
      if (cached.activeShift) {
        setActualCash((prev) => (prev === '' ? String(cached.activeShift!.expectedCash ?? 0) : prev));
      }
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const res = await provider.spa.getShiftOverview({});
      if (res.error) throw new Error(res.error);
      const json = (res.data ?? {}) as ShiftOverviewPayload;
      setData(json);
      setSpaViewCache(cacheKey, json);
      if (json.activeShift) {
        setActualCash((prev) => (prev === '' ? String(json.activeShift!.expectedCash ?? 0) : prev));
      }
    } catch (err: any) {
      if (!silent && !cached) toast.error(err?.message || 'Unable to load shift data');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [provider.spa]);

  useSpaPageLoading(loading && !data);

  useEffect(() => {
    void loadShift();
  }, [loadShift]);

  const active = data?.activeShift ?? null;
  const expectedCash = active?.expectedCash ?? 0;
  const parsedActual = actualCash === '' ? expectedCash : Number(actualCash);
  const variance = Math.round((parsedActual - expectedCash) * 100) / 100;

  const runAction = async (payload: Record<string, any>, successMsg: string) => {
    setBusy(true);
    try {
      const res = await provider.spa.manageShift(payload);
      if (res.error) throw new Error(res.error);
      toast.success(isDesktopMode ? `${successMsg} (saved locally)` : successMsg);
      await loadShift(true);
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Shift action failed');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const breakdownEntries = Object.entries(data?.breakdown ?? {}).sort((a, b) => b[1] - a[1]);

  const handlePrintXReading = async () => {
    const cashSales = Number(data?.breakdown?.CASH ?? 0);
    const cardSales = Number(data?.breakdown?.CARD ?? data?.breakdown?.POS ?? 0);
    const bankTransferSales = Number(data?.breakdown?.TRANSFER ?? data?.breakdown?.BANK_TRANSFER ?? 0);
    const roomCharges = Number(data?.breakdown?.ROOM_CHARGE ?? 0);
    const grossSales = Object.values(data?.breakdown ?? {}).reduce((s, v) => s + Number(v || 0), 0);

    if (isDesktopMode) {
      if (!HardwareBridge.isAvailable()) {
        toast.error('Terminal thermal printer bridge is unavailable. Check Hardware Settings.');
        return;
      }
      try {
        await HardwareBridge.printShiftReport({
          staffName: active?.cashierName ?? 'Spa Cashier',
          ordersCount: (active as any)?.transactionCount ?? 0,
          grossSales,
          netSales: grossSales,
          cashSales,
          cardSales,
          bankTransferSales,
          roomCharges,
          totalDiscounts: 0,
          currency: 'NGN',
          printedAt: new Date().toISOString(),
          shiftReference: active?.businessDate ?? null,
          expectedCash: active?.expectedCash ?? 0,
          declaredCash: actualCash === '' ? null : parsedActual,
          variance: active ? variance : null,
          reportTitle: active ? 'SPA X-READING (OPEN SHIFT)' : 'SPA SHIFT SUMMARY',
          paymentSummary: breakdownEntries.map(([method, amount]) => ({
            method,
            amount,
          })),
        });
        toast.success('Sent X-Reading slip to thermal printer');
      } catch (err: any) {
        toast.error(err?.message || 'Failed to print X-Reading on terminal thermal printer');
      }
      return;
    }
    window.print();
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Cashier Accountability"
        title="Shift & Cash Drawer"
        description="Open your drawer float, record cash drops or additions, review live X-Reading totals, and close your shift with variance reconciliation."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePrintXReading()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#d4a853]/30 bg-[#d4a853]/10 px-3.5 text-xs font-semibold text-[#e5c177] hover:bg-[#d4a853]/20 print:hidden"
            >
              <Printer className="h-3.5 w-3.5" />
              Print X-Reading
            </button>
          </div>
        }
      />

      {loading && !data ? (
        <SpaContentSkeleton variant="dashboard" />
      ) : !active ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.1fr]">
          <SpaSectionCard
            title="Open Cashier Shift"
            subtitle="Record your starting cash drawer balance before taking cash payments."
            icon={Wallet}
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  {
                    action: 'OPEN_SHIFT',
                    openingCash: Number(openingCash || 0),
                    notes: openNotes.trim() || undefined,
                  },
                  'Cashier shift opened',
                );
                if (ok) {
                  setOpeningCash('0');
                  setOpenNotes('');
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Opening Cash Float (₦)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="h-11 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-base font-bold text-white outline-none focus:border-emerald-400/60"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Notes (Optional)
                </label>
                <input
                  value={openNotes}
                  onChange={(e) => setOpenNotes(e.target.value)}
                  placeholder="Float handed over from previous shift…"
                  className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="h-11 w-full rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 text-sm font-bold text-[#041410] transition hover:brightness-105 disabled:opacity-50"
              >
                {busy ? 'Opening Shift…' : 'Open Shift'}
              </button>
            </form>
          </SpaSectionCard>

          <SpaSectionCard title="Recent Shift History" icon={Clock}>
            {(!data?.recentShifts || data.recentShifts.length === 0) ? (
              <SpaEmptyState compact icon={Clock} title="No closed shifts recorded yet" />
            ) : (
              <div className="space-y-2">
                {data.recentShifts.slice(0, 6).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">{s.cashierName}</p>
                      <p className="text-[11px] text-slate-400">{s.businessDate}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tabular-nums text-white">
                        {formatNaira(s.actualCash ?? s.expectedCash)}
                      </p>
                      <p
                        className={`text-[10px] font-semibold ${
                          (s.variance ?? 0) === 0
                            ? 'text-emerald-300'
                            : (s.variance ?? 0) > 0
                              ? 'text-sky-300'
                              : 'text-rose-300'
                        }`}
                      >
                        Var: {formatNaira(s.variance ?? 0)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        </div>
      ) : (
        <>
          {/* Live Shift KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <SpaKpiCard
              label="Opening Float"
              value={formatNaira(active.openingCash)}
              sublabel={`Opened ${new Date(active.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
              icon={Wallet}
              tone="neutral"
            />
            <SpaKpiCard
              label="Total Sales"
              value={formatNaira(active.totalSales)}
              sublabel={`Cash sales: ${formatNaira(active.cashSales)}`}
              icon={CheckCircle2}
              tone="teal"
            />
            <SpaKpiCard
              label="Cash Movements"
              value={formatNaira(active.cashIn - active.cashOut)}
              sublabel={`In ${formatNaira(active.cashIn)} · Out ${formatNaira(active.cashOut)}`}
              icon={ArrowUpCircle}
              tone="sky"
            />
            <SpaKpiCard
              label="Expected Cash"
              value={formatNaira(active.expectedCash)}
              sublabel={`Refunds: ${formatNaira(active.cashRefunds)}`}
              icon={Clock}
              tone="gold"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Cash In / Cash Out */}
            <SpaSectionCard
              title="Cash In / Cash Out"
              subtitle="Record safe drops, petty cash, or added change float."
              icon={ArrowUpCircle}
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const amt = Number(moveAmount);
                  if (!Number.isFinite(amt) || amt <= 0) {
                    toast.error('Enter a positive amount');
                    return;
                  }
                  if (moveReason.trim().length < 3) {
                    toast.error('Enter a reason for this cash movement');
                    return;
                  }
                  const ok = await runAction(
                    {
                      action: 'CASH_MOVEMENT',
                      sessionId: active.id,
                      direction: moveDir,
                      amount: amt,
                      reason: moveReason.trim(),
                    },
                    moveDir === 'CASH_IN' ? 'Cash addition recorded' : 'Cash withdrawal recorded',
                  );
                  if (ok) {
                    setMoveAmount('');
                    setMoveReason('');
                  }
                }}
                className="space-y-3.5"
              >
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMoveDir('CASH_IN')}
                    className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                      moveDir === 'CASH_IN'
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-white/[0.08] bg-[#08111e] text-slate-400'
                    }`}
                  >
                    <ArrowUpCircle className="h-4 w-4" />
                    Cash In
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveDir('CASH_OUT')}
                    className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                      moveDir === 'CASH_OUT'
                        ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                        : 'border-white/[0.08] bg-[#08111e] text-slate-400'
                    }`}
                  >
                    <ArrowDownCircle className="h-4 w-4" />
                    Cash Out
                  </button>
                </div>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={moveAmount}
                  onChange={(e) => setMoveAmount(e.target.value)}
                  placeholder="Amount (₦)"
                  className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
                />
                <input
                  required
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                  placeholder="Reason (e.g. Safe drop, float top-up…)"
                  className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl border border-white/[0.12] bg-white/[0.08] text-xs font-bold text-white hover:bg-white/[0.14] disabled:opacity-50"
                >
                  Record {moveDir === 'CASH_IN' ? 'Cash In' : 'Cash Out'}
                </button>
              </form>
            </SpaSectionCard>

            {/* Close Shift / Z-Reading */}
            <SpaSectionCard
              title="Close Shift (Z-Reading)"
              subtitle="Count physical cash in drawer and declare closing variance."
              icon={CheckCircle2}
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (actualCash.trim() === '' || !Number.isFinite(Number(actualCash)) || Number(actualCash) < 0) {
                    toast.error('Please enter the actual counted cash amount');
                    return;
                  }
                  const ok = await runAction(
                    {
                      action: 'CLOSE_SHIFT',
                      sessionId: active.id,
                      actualCash: Number(actualCash),
                      declarationNotes: closeNotes.trim() || undefined,
                    },
                    'Shift closed and reconciled',
                  );
                  if (ok) {
                    setActualCash('');
                    setCloseNotes('');
                  }
                }}
                className="space-y-3.5"
              >
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Actual Counted Cash (₦)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                    className="h-11 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-base font-bold text-white outline-none focus:border-amber-400/60"
                  />
                </div>
                <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#08111e] px-3.5 py-2.5 text-xs">
                  <span className="text-slate-400">Cash Variance</span>
                  <span
                    className={`font-bold tabular-nums ${
                      variance === 0
                        ? 'text-emerald-300'
                        : variance > 0
                          ? 'text-sky-300'
                          : 'text-rose-300'
                    }`}
                  >
                    {variance > 0 ? '+' : ''}
                    {formatNaira(variance)}
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="Closing declaration / variance note…"
                  className="w-full rounded-xl border border-white/[0.11] bg-[#08111e] p-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400/60"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-11 w-full rounded-xl bg-amber-500 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {busy ? 'Closing Shift…' : 'Close Shift & Submit Declaration'}
                </button>
              </form>
            </SpaSectionCard>
          </div>

          {/* Payment Method Breakdown */}
          <SpaSectionCard title="Payment Method Breakdown (X-Reading)" icon={Wallet}>
            {breakdownEntries.length === 0 ? (
              <p className="text-xs text-slate-400">No payments recorded in this shift yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {breakdownEntries.map(([method, amount]) => (
                  <div
                    key={method}
                    className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3"
                  >
                    <p className="text-[10px] uppercase tracking-wider text-slate-400">
                      {method.replace(/_/g, ' ')}
                    </p>
                    <p className="mt-1 text-base font-bold tabular-nums text-white">
                      {formatNaira(amount)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        </>
      )}
    </div>
  );
}
