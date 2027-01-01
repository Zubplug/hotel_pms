'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import type { ShiftOverviewPayload } from './types';

export function PosShiftModal({
  open,
  locationId,
  onClose,
  onShiftChanged,
}: {
  open: boolean;
  locationId: string;
  onClose: () => void;
  onShiftChanged: () => void;
}) {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [data, setData] = useState<ShiftOverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'LIVE' | 'CLOSE' | 'HISTORY'>('LIVE');

  // Forms
  const [openingCash, setOpeningCash] = useState('0');
  const [openNotes, setOpenNotes] = useState('');
  const [moveDir, setMoveDir] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [moveAmount, setMoveAmount] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [actualCash, setActualCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await provider.spa.getShiftOverview({ spaLocationId: locationId || null });
      if (res.error) throw new Error(res.error);
      const json = (res.data || {}) as ShiftOverviewPayload;
      setData(json);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to load shift overview');
    } finally {
      setLoading(false);
    }
  }, [provider, locationId]);

  useEffect(() => {
    if (open) void load();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const active = data?.activeShift ?? null;
  const pendingApprovalShift = data?.pendingApprovalShift ?? null;
  const expectedCash = active?.expectedCash ?? 0;
  const cashTouched = Boolean(
    active &&
      (Number(active.openingCash || 0) > 0 ||
        Number(active.cashSales || 0) > 0 ||
        Number(active.cashIn || 0) > 0 ||
        Number(active.cashOut || 0) > 0 ||
        Number(active.cashRefunds || 0) > 0),
  );
  const isCashlessShift = Boolean(active) && !cashTouched && Math.abs(expectedCash) < 0.005;
  const normalizedActualCash = actualCash.trim();
  const parsedActualInput = normalizedActualCash === '' ? null : Number(normalizedActualCash);
  const actualCashReady =
    isCashlessShift ||
    (parsedActualInput !== null && Number.isFinite(parsedActualInput) && parsedActualInput >= 0);
  const parsedActual = isCashlessShift && parsedActualInput === null ? 0 : (parsedActualInput ?? 0);
  const liveVariance = Math.round((parsedActual - expectedCash) * 100) / 100;

  const postAction = async (payload: Record<string, any>, successMsg: string) => {
    setBusy(true);
    try {
      const res = await provider.spa.manageShift({
        ...payload,
        spaLocationId: locationId || null,
      });
      if (res.error) throw new Error(res.error);
      toast.success(isDesktopMode ? `${successMsg} (saved to SQLite & queued for sync)` : successMsg);
      await load();
      onShiftChanged();
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Shift operation failed');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#0b1523] shadow-2xl text-xs">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#08101c] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300 border border-teal-400/25">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Cashier Shift &amp; Drawer Control</h2>
              <p className="text-[11px] text-slate-400">
                {active
                  ? `Open since ${new Date(active.openedAt).toLocaleString()} · ${active.cashierName}`
                  : pendingApprovalShift
                    ? 'Previous submitted shift is awaiting manager approval.'
                    : 'No active cashier shift is open for this Spa branch.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 p-2 text-slate-300 hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex gap-1.5 border-b border-white/[0.08] px-6 py-2.5 bg-[#08101c]/50">
          {(['LIVE', 'CLOSE', 'HISTORY'] as const).map((k) => (
            <button
              key={k}
              type="button"
              disabled={k === 'CLOSE' && !active}
              onClick={() => setTab(k)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${
                tab === k
                  ? 'bg-teal-500/20 text-teal-200 border border-teal-400/30'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              {k === 'LIVE' ? (active ? 'Live Drawer' : 'Open Shift') : k === 'CLOSE' ? 'Close & Reconcile' : 'Shift History'}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {tab === 'HISTORY' ? (
            <div className="space-y-2.5">
              {(data?.recentShifts ?? []).length === 0 ? (
                <p className="py-10 text-center text-slate-400">No closed shifts recorded yet.</p>
              ) : (
                data!.recentShifts.map((s) => {
                  const ctrl = (s.controlStatus || '').toUpperCase();
                  const awaitingApproval =
                    ctrl === 'SUBMITTED' ||
                    ctrl === 'UNDER_REVIEW' ||
                    ctrl === 'RETURNED' ||
                    ctrl === 'HANDOVER_PENDING';
                  return (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">{s.cashierName}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            awaitingApproval
                              ? 'border border-amber-400/35 bg-amber-500/15 text-amber-200'
                              : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {awaitingApproval ? 'Awaiting Approval' : ctrl || s.status}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {new Date(s.openedAt).toLocaleString()} →{' '}
                        {s.closedAt ? new Date(s.closedAt).toLocaleTimeString() : '—'}
                      </div>
                      {s.reasonNotes && <div className="mt-1 text-[11px] text-slate-300/80 italic">“{s.reasonNotes}”</div>}
                    </div>
                    <div className="flex flex-wrap gap-4 text-right">
                      <div>
                        <div className="text-[10px] text-slate-500">Expected</div>
                        <div className="font-semibold text-slate-200">{formatNaira(s.expectedCash)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">Counted</div>
                        <div className="font-semibold text-white">{s.actualCash != null ? formatNaira(s.actualCash) : '—'}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500">Variance</div>
                        <div
                          className={`font-bold ${
                            !s.variance || Math.abs(s.variance) < 0.01
                              ? 'text-emerald-300'
                              : s.variance > 0
                                ? 'text-sky-300'
                                : 'text-rose-300'
                          }`}
                        >
                          {s.variance != null ? formatNaira(s.variance) : '—'}
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          ) : !active && pendingApprovalShift ? (
            /* Locked until manager approves the last submitted shift */
            <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-amber-400/35 bg-amber-500/[0.07] p-6">
              <div className="text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
                  <Lock className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-base font-bold text-white">Previous Shift Awaiting Approval</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-amber-100/90">
                  Your last submitted shift has not been approved yet. Please align with your manager to approve it before opening a new Spa POS shift.
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.09] bg-[#060d17] p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{pendingApprovalShift.cashierName}</span>
                  <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
                    {pendingApprovalShift.controlStatus || 'SUBMITTED'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Closed {pendingApprovalShift.closedAt ? new Date(pendingApprovalShift.closedAt).toLocaleString() : pendingApprovalShift.businessDate}
                </div>
                <div className="grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-2 text-center">
                  <div>
                    <div className="text-[10px] text-slate-500">Expected</div>
                    <div className="font-semibold text-slate-200">{formatNaira(pendingApprovalShift.expectedCash)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Counted</div>
                    <div className="font-semibold text-white">
                      {pendingApprovalShift.actualCash != null ? formatNaira(pendingApprovalShift.actualCash) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Variance</div>
                    <div
                      className={`font-bold ${
                        !pendingApprovalShift.variance || Math.abs(pendingApprovalShift.variance) < 0.01
                          ? 'text-emerald-300'
                          : pendingApprovalShift.variance > 0
                            ? 'text-sky-300'
                            : 'text-rose-300'
                      }`}
                    >
                      {pendingApprovalShift.variance != null ? formatNaira(pendingApprovalShift.variance) : '—'}
                    </div>
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void load()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Checking Approval Status…' : 'Check Approval Status'}
              </button>
              <p className="text-center text-[10px] text-slate-400">
                Once your manager approves the shift and the terminal syncs, you can open a new shift here immediately.
              </p>
            </div>
          ) : !active ? (
            /* Open Shift Form */
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await postAction(
                  {
                    action: 'OPEN_SHIFT',
                    spaLocationId: locationId || undefined,
                    openingCash: Number(openingCash || 0),
                    notes: openNotes.trim() || null,
                  },
                  'Cashier shift opened',
                );
                setOpenNotes('');
              }}
              className="mx-auto max-w-md space-y-4 rounded-2xl border border-teal-500/25 bg-[#060d17] p-6"
            >
              <div className="text-center">
                <Clock className="mx-auto h-8 w-8 text-teal-400" />
                <h3 className="mt-2 text-base font-bold text-white">Open Spa Cashier Shift</h3>
                <p className="mt-1 text-xs text-slate-400">Count and declare your opening cash float before taking sales.</p>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Opening Cash Float (₦)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#0c1726] px-3.5 py-2.5 text-base font-bold text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Opening Note (optional)</label>
                <input
                  value={openNotes}
                  onChange={(e) => setOpenNotes(e.target.value)}
                  placeholder="Float verified by supervisor…"
                  className="w-full rounded-xl border border-white/10 bg-[#0c1726] px-3 py-2 text-white"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-teal-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
              >
                {busy ? 'Opening…' : 'Open Shift'}
              </button>
            </form>
          ) : tab === 'CLOSE' ? (
            /* Close Shift Form */
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postAction(
                  {
                    action: 'CLOSE_SHIFT',
                    sessionId: active.id,
                    actualCash: Number(actualCash || 0),
                    declarationNotes: closeNotes.trim() || null,
                  },
                  'Shift closed & submitted for reconciliation',
                );
                if (ok) {
                  setTab('HISTORY');
                  setCloseNotes('');
                  setActualCash('');
                }
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-white/[0.08] bg-[#060d17] p-3">
                  <div className="text-[10px] text-slate-400">Opening Float</div>
                  <div className="mt-0.5 text-sm font-bold text-white">{formatNaira(active.openingCash)}</div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#060d17] p-3">
                  <div className="text-[10px] text-slate-400">Cash Sales</div>
                  <div className="mt-0.5 text-sm font-bold text-emerald-300">{formatNaira(active.cashSales)}</div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#060d17] p-3">
                  <div className="text-[10px] text-slate-400">In / Out / Refund</div>
                  <div className="mt-0.5 text-[11px] font-semibold text-slate-200">
                    +{formatNaira(active.cashIn)} / -{formatNaira(active.cashOut + active.cashRefunds)}
                  </div>
                </div>
                <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3">
                  <div className="text-[10px] text-teal-200">Expected Cash</div>
                  <div className="mt-0.5 text-sm font-bold text-teal-200">{formatNaira(expectedCash)}</div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-5 space-y-4">
                {isCashlessShift ? (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
                    <strong className="text-white">Cashless Shift Confirmed:</strong> No cash float, cash sales, refunds, or drawer movements occurred during this shift.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-300">
                        Actual Counted Cash in Drawer (₦)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        required
                        placeholder="Enter physical cash counted"
                        value={actualCash}
                        onChange={(e) => setActualCash(e.target.value)}
                        className="w-full rounded-xl border border-white/15 bg-[#0c1726] px-3.5 py-2.5 text-lg font-bold text-white placeholder:text-sm placeholder:font-normal placeholder:text-slate-500"
                      />
                    </div>
                    <div className="rounded-xl border border-white/[0.08] bg-[#0c1726] p-3">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">Live Cash Variance</div>
                      <div
                        className={`mt-0.5 text-xl font-bold ${
                          !actualCashReady
                            ? 'text-slate-500'
                            : Math.abs(liveVariance) < 0.01
                              ? 'text-emerald-300'
                              : liveVariance > 0
                                ? 'text-sky-300'
                                : 'text-rose-300'
                        }`}
                      >
                        {!actualCashReady
                          ? '—'
                          : `${liveVariance > 0 ? '+' : ''}${formatNaira(liveVariance)}`}
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Cashier Closing Declaration / Notes</label>
                  <textarea
                    rows={3}
                    value={closeNotes}
                    onChange={(e) => setCloseNotes(e.target.value)}
                    placeholder="Confirm drawer count accuracy and explain any overage/shortage…"
                    className="w-full rounded-xl border border-white/10 bg-[#0c1726] p-3 text-white"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy || !actualCashReady}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-6 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                  >
                    <Lock className="h-4 w-4" />
                    {busy ? 'Closing Shift…' : isCashlessShift ? 'Submit Cashless Shift' : 'Submit & Close Shift'}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            /* Live Drawer View */
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-teal-500/30 bg-teal-500/10 p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-teal-200">Expected Drawer</div>
                  <div className="mt-1 text-lg font-bold text-white">{formatNaira(active.expectedCash)}</div>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Shift Total Sales</div>
                  <div className="mt-1 text-lg font-bold text-[#e5c176]">{formatNaira(active.totalSales)}</div>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Refunds / Voids</div>
                  <div className="mt-1 text-lg font-bold text-rose-300">
                    {formatNaira(active.totalRefunds)} ({data?.voidCount ?? 0})
                  </div>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Outstanding Orders</div>
                  <div className="mt-1 text-lg font-bold text-amber-300">{data?.outstandingCount ?? 0}</div>
                </div>
              </div>

              {/* Payment Method Breakdown */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-4 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Sales by Payment Method
                </div>
                {Object.keys(data?.breakdown ?? {}).length === 0 ? (
                  <p className="text-slate-500">No payments recorded in this shift yet.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.entries(data!.breakdown).map(([method, amt]) => (
                      <div key={method} className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0c1726] px-3 py-2">
                        <span className="text-slate-400">{method}</span>
                        <span className="font-bold text-white">{formatNaira(amt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Cash In / Cash Out Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await postAction(
                    {
                      action: 'CASH_MOVEMENT',
                      sessionId: active.id,
                      direction: moveDir,
                      amount: Number(moveAmount),
                      reason: moveReason.trim(),
                    },
                    `${moveDir === 'CASH_IN' ? 'Cash addition' : 'Cash withdrawal'} recorded`,
                  );
                  if (ok) {
                    setMoveAmount('');
                    setMoveReason('');
                  }
                }}
                className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-4 space-y-3"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Record Cash Movement (Float Addition / Payout)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-[140px_140px_1fr_auto] gap-2">
                  <SpaSelect
                    size="sm"
                    value={moveDir}
                    onValueChange={(val) => setMoveDir(val as 'CASH_IN' | 'CASH_OUT')}
                    searchable={false}
                    aria-label="Cash movement direction"
                    options={[
                      { value: 'CASH_IN', label: 'Cash In (+)', icon: ArrowDownCircle },
                      { value: 'CASH_OUT', label: 'Cash Out (-)', icon: ArrowUpCircle },
                    ]}
                  />
                  <input
                    type="number"
                    min={1}
                    required
                    value={moveAmount}
                    onChange={(e) => setMoveAmount(e.target.value)}
                    placeholder="Amount (₦)"
                    className="rounded-xl border border-white/10 bg-[#0c1726] px-3 py-2 text-white"
                  />
                  <input
                    required
                    value={moveReason}
                    onChange={(e) => setMoveReason(e.target.value)}
                    placeholder="Reason (e.g. Change top-up / Supplier payout)"
                    className="rounded-xl border border-white/10 bg-[#0c1726] px-3 py-2 text-white"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                  >
                    {moveDir === 'CASH_IN' ? <ArrowDownCircle className="h-3.5 w-3.5" /> : <ArrowUpCircle className="h-3.5 w-3.5" />}
                    Record
                  </button>
                </div>
              </form>

              {(data?.auditTrail ?? []).length > 0 && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#060d17] p-4 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Shift Audit Log
                  </div>
                  <div className="max-h-32 space-y-1.5 overflow-y-auto">
                    {data!.auditTrail.map((a) => (
                      <div key={a.id} className="flex items-center justify-between gap-3 text-[11px] border-b border-white/[0.04] pb-1 last:border-0">
                        <span className="inline-flex items-center gap-1.5 text-slate-300">
                          <CheckCircle2 className="h-3 w-3 text-teal-400 shrink-0" />
                          <strong className="text-white">{a.action}</strong> — {a.reason}
                        </span>
                        <span className="text-slate-500 shrink-0">
                          {new Date(a.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
