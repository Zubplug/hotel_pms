'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  Landmark,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { printSpaShiftZReading } from '@/lib/spa/terminal-print';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  spaCardClass,
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaTableHeadClass,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type ShiftsCache = {
  locations: Array<{ id: string; name: string }>;
  summary: ShiftSummary;
  canApprove: boolean;
  shifts: SpaShiftRow[];
};

const VARIANCE_REASONS = [
  { value: 'CASH_COUNTING_ERROR', label: 'Cash Counting Error' },
  { value: 'WRONG_CHANGE', label: 'Wrong Change Given' },
  { value: 'MISSING_RECEIPT', label: 'Missing Receipt' },
  { value: 'CASH_DROP_ERROR', label: 'Cash Drop Error' },
  { value: 'TRANSFER_ERROR', label: 'Transfer / POS Slip Mismatch' },
  { value: 'REFUND_ERROR', label: 'Refund Recording Error' },
  { value: 'UNAUTHORIZED_PAYOUT', label: 'Unauthorized Payout' },
  { value: 'CUSTOMER_DISPUTE', label: 'Customer Dispute' },
  { value: 'SYSTEM_ERROR', label: 'System / Sync Error' },
  { value: 'UNKNOWN', label: 'Unknown' },
  { value: 'OTHER', label: 'Other' },
] as const;

type ShiftAuditRow = {
  id: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  performedByName: string;
  reason: string | null;
  createdAt: string;
};

type SpaShiftRow = {
  id: string;
  spaLocationId: string | null;
  locationName: string;
  outletName: string;
  businessDate: string;
  status: string;
  controlStatus: string;
  varianceStatus: string | null;
  approvalDecision: string | null;
  approvalNotes: string | null;
  reasonCode: string | null;
  reasonNotes: string | null;
  cashierName: string;
  openedByName: string;
  closedByName: string | null;
  approvedByName: string | null;
  openedAt: string;
  closedAt: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  depositedAt: string | null;
  openingCash: number;
  cashSales: number;
  cashRefunds: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  actualCash: number | null;
  variance: number | null;
  totalSales: number;
  totalRefunds: number;
  orderCount: number;
  voidCount: number;
  paymentBreakdown: Record<string, number>;
  isCashless: boolean;
  audits: ShiftAuditRow[];
};

type ShiftSummary = {
  openCount: number;
  pendingReviewCount: number;
  varianceCount: number;
  approvedCount: number;
  reconciledCount: number;
  totalCashExpected: number;
  totalNetVariance: number;
};

type StatusTab = 'PENDING_REVIEW' | 'WITH_VARIANCE' | 'APPROVED' | 'RECONCILED' | 'OPEN' | 'ALL';

const STATUS_BADGE: Record<string, string> = {
  OPEN: 'border-sky-400/30 bg-sky-500/15 text-sky-200',
  SUBMITTED: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
  UNDER_REVIEW: 'border-indigo-400/30 bg-indigo-500/15 text-indigo-200',
  APPROVED: 'border-teal-400/30 bg-teal-500/15 text-teal-200',
  APPROVED_WITH_VARIANCE: 'border-orange-400/30 bg-orange-500/15 text-orange-200',
  RECONCILED: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
  RETURNED: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
};

function formatStatusLabel(status: string) {
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function SpaShiftsReviewPage() {
  const { isDesktopMode } = useLodgeCoreProvider();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [canApprove, setCanApprove] = useState(false);
  const [locations, setLocations] = useState<Array<{ id: string; name: string }>>([]);
  const [locationId, setLocationId] = useState('');
  const [tab, setTab] = useState<StatusTab>('PENDING_REVIEW');
  const [search, setSearch] = useState('');
  const [summary, setSummary] = useState<ShiftSummary>({
    openCount: 0,
    pendingReviewCount: 0,
    varianceCount: 0,
    approvedCount: 0,
    reconciledCount: 0,
    totalCashExpected: 0,
    totalNetVariance: 0,
  });
  const [shifts, setShifts] = useState<SpaShiftRow[]>([]);
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);

  // Review action state
  const [actionMode, setActionMode] = useState<'APPROVE' | 'VARIANCE' | 'RETURN' | 'RECONCILE' | null>(null);
  const [reasonCode, setReasonCode] = useState<string>('CASH_COUNTING_ERROR');
  const [notes, setNotes] = useState('');
  const [depositReference, setDepositReference] = useState('');

  useSpaPageLoading(loading && shifts.length === 0);

  const loadShifts = useCallback(async (silent = false) => {
    const cacheKey = `spa_shifts_${tab}_${locationId || 'all'}`;
    const cached = getSpaViewCache<ShiftsCache>(cacheKey);
    if (cached && !silent) {
      setLocations(cached.locations);
      setSummary(cached.summary);
      setCanApprove(cached.canApprove);
      setShifts(cached.shifts);
      setSelectedShiftId((prev) =>
        prev && cached.shifts.some((r) => r.id === prev) ? prev : null,
      );
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    try {
      const qs = new URLSearchParams();
      qs.set('status', tab);
      if (locationId) qs.set('spaLocationId', locationId);
      const res = await fetch(`/api/v1/spa/shifts?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Unable to load Spa shifts');
      const nextLocations: Array<{ id: string; name: string }> = Array.isArray(json.locations)
        ? json.locations
        : [];
      const nextSummary: ShiftSummary = json.summary ?? {
        openCount: 0,
        pendingReviewCount: 0,
        varianceCount: 0,
        approvedCount: 0,
        reconciledCount: 0,
        totalCashExpected: 0,
        totalNetVariance: 0,
      };
      const nextCanApprove = Boolean(json.canApprove);
      const rows = Array.isArray(json.shifts) ? (json.shifts as SpaShiftRow[]) : [];
      setLocations(nextLocations);
      if (json.summary) setSummary(nextSummary);
      setCanApprove(nextCanApprove);
      setShifts(rows);
      setSelectedShiftId((prev) => (prev && rows.some((r) => r.id === prev) ? prev : null));
      setSpaViewCache<ShiftsCache>(cacheKey, {
        locations: nextLocations,
        summary: nextSummary,
        canApprove: nextCanApprove,
        shifts: rows,
      });
    } catch (err: any) {
      if (!silent && !cached) {
        toast.error(err?.message || 'Unable to load Spa shifts');
      }
    } finally {
      setLoading(false);
    }
  }, [tab, locationId]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const filteredShifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return shifts;
    return shifts.filter((s) =>
      `${s.cashierName} ${s.locationName} ${s.businessDate} ${s.controlStatus}`.toLowerCase().includes(q),
    );
  }, [shifts, search]);

  const selectedShift = useMemo(
    () => shifts.find((s) => s.id === selectedShiftId) ?? null,
    [shifts, selectedShiftId],
  );

  const openReviewDrawer = (shift: SpaShiftRow) => {
    setSelectedShiftId(shift.id);
    setActionMode(null);
    setNotes('');
    setDepositReference('');
    setReasonCode(shift.reasonCode || 'CASH_COUNTING_ERROR');
  };

  const runReviewAction = async (payload: Record<string, any>, successMessage: string) => {
    if (!selectedShift) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/spa/shifts/${selectedShift.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Action failed');
      toast.success(successMessage);
      setActionMode(null);
      setNotes('');
      setDepositReference('');
      await loadShifts();
    } catch (err: any) {
      toast.error(err?.message || 'Unable to complete shift action');
    } finally {
      setBusy(false);
    }
  };

  const hasVariance = selectedShift?.variance != null && Math.abs(selectedShift.variance) > 0.01;
  const isPending =
    selectedShift?.controlStatus === 'SUBMITTED' || selectedShift?.controlStatus === 'UNDER_REVIEW';
  const isApproved =
    selectedShift?.controlStatus === 'APPROVED' ||
    selectedShift?.controlStatus === 'APPROVED_WITH_VARIANCE';

  const tabs: Array<{ id: StatusTab; label: string; count?: number }> = [
    { id: 'PENDING_REVIEW', label: 'Pending Review', count: summary.pendingReviewCount },
    { id: 'WITH_VARIANCE', label: 'Variances', count: summary.varianceCount },
    { id: 'APPROVED', label: 'Approved', count: summary.approvedCount },
    { id: 'RECONCILED', label: 'Reconciled', count: summary.reconciledCount },
    { id: 'OPEN', label: 'Open Shifts', count: summary.openCount },
    { id: 'ALL', label: 'All' },
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Finance & Cash Control"
        title="Shift Reviews & Approval"
        description="Review closed Spa POS cashier shifts, verify cash drawer counts and payment totals, acknowledge variances, return shifts for correction, or mark cash banked."
      />

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Pending Review"
          value={String(summary.pendingReviewCount)}
          sublabel="Closed shifts awaiting sign-off"
          icon={ClipboardCheck}
          tone={summary.pendingReviewCount > 0 ? 'gold' : 'neutral'}
        />
        <SpaKpiCard
          label="Expected Cash (Pending)"
          value={formatNaira(summary.totalCashExpected)}
          sublabel={`${summary.openCount} shift${summary.openCount === 1 ? '' : 's'} currently open`}
          icon={Wallet}
          tone="teal"
        />
        <SpaKpiCard
          label="Shifts with Variance"
          value={String(summary.varianceCount)}
          sublabel={`Net: ${summary.totalNetVariance > 0 ? '+' : ''}${formatNaira(summary.totalNetVariance)}`}
          icon={AlertTriangle}
          tone={summary.varianceCount > 0 ? 'rose' : 'neutral'}
        />
        <SpaKpiCard
          label="Reconciled / Banked"
          value={String(summary.reconciledCount)}
          sublabel={`${summary.approvedCount} approved awaiting bank`}
          icon={ShieldCheck}
          tone="sky"
        />
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/[0.08] bg-[#0b1525] p-1.5">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                tab === item.id
                  ? 'bg-gradient-to-r from-[#d4a853]/25 to-[#d4a853]/10 text-[#f0d08a] border border-[#d4a853]/30'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    tab === item.id ? 'bg-[#d4a853]/20 text-[#f0d08a]' : 'bg-white/[0.06] text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {locations.length > 1 && (
            <div className="min-w-[180px]">
              <SpaSelect
                size="sm"
                value={locationId}
                onValueChange={setLocationId}
                searchable={locations.length >= 7}
                aria-label="Filter shifts by Spa branch"
                options={[
                  { value: '', label: 'All Spa Branches' },
                  ...locations.map((loc) => ({ value: loc.id, label: loc.name })),
                ]}
              />
            </div>
          )}
          <div className="relative min-w-[210px] flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search cashier or branch…"
              className={`${spaInputClass} h-9 pl-8 text-xs`}
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className={`${spaCardClass} overflow-hidden`}>
        {loading && shifts.length === 0 ? (
          <div className="p-4">
            <SpaContentSkeleton variant="table" rows={6} />
          </div>
        ) : filteredShifts.length === 0 ? (
          <SpaEmptyState
            icon={ClipboardCheck}
            title={
              tab === 'PENDING_REVIEW'
                ? 'No shifts awaiting approval'
                : 'No shifts match this filter'
            }
            description={
              tab === 'PENDING_REVIEW'
                ? 'Closed shifts from Spa POS terminals (online or synced from offline Desktop) will appear here for manager sign-off.'
                : 'Try switching tabs or clearing your branch/search filter.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className={spaTableHeadClass}>
                <tr>
                  <th className="px-4 py-3">Cashier & Branch</th>
                  <th className="px-4 py-3">Business Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total Sales</th>
                  <th className="px-4 py-3 text-right">Expected Cash</th>
                  <th className="px-4 py-3 text-right">Counted Cash</th>
                  <th className="px-4 py-3 text-right">Variance</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredShifts.map((shift) => {
                  const badgeClass =
                    STATUS_BADGE[shift.controlStatus] ?? 'border-white/[0.1] bg-white/[0.05] text-slate-200';
                  const varianceVal = shift.variance;
                  return (
                    <tr
                      key={shift.id}
                      onClick={() => openReviewDrawer(shift)}
                      className="cursor-pointer transition hover:bg-white/[0.03]"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{shift.cashierName}</p>
                        <p className="text-[11px] text-slate-400">{shift.locationName}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        <p>{shift.businessDate.slice(0, 10)}</p>
                        <p className="text-[11px] text-slate-500">
                          {shift.closedAt ? `Closed ${formatDateTime(shift.closedAt)}` : `Opened ${formatDateTime(shift.openedAt)}`}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
                          {formatStatusLabel(shift.controlStatus)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-white">
                        {formatNaira(shift.totalSales)}
                        <p className="text-[10px] text-slate-500">{shift.orderCount} orders</p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-200">
                        {formatNaira(shift.expectedCash)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-200">
                        {shift.actualCash != null ? formatNaira(shift.actualCash) : '—'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          varianceVal == null
                            ? 'text-slate-500'
                            : Math.abs(varianceVal) <= 0.01
                              ? 'text-emerald-300'
                              : varianceVal > 0
                                ? 'text-sky-300'
                                : 'text-rose-300'
                        }`}
                      >
                        {varianceVal != null
                          ? `${varianceVal > 0 ? '+' : ''}${formatNaira(varianceVal)}`
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openReviewDrawer(shift);
                          }}
                          className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#d4a853]/40 hover:bg-[#d4a853]/10 hover:text-[#f0d08a]"
                        >
                          {shift.controlStatus === 'SUBMITTED' || shift.controlStatus === 'UNDER_REVIEW'
                            ? 'Review'
                            : 'Details'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Slide-over Review Drawer */}
      {selectedShift && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
          <div
            className="flex h-full w-full max-w-xl flex-col border-l border-white/[0.1] bg-[#0a1322] text-slate-100 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Shift review details"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      STATUS_BADGE[selectedShift.controlStatus] ?? 'border-white/10 bg-white/5 text-slate-200'
                    }`}
                  >
                    {formatStatusLabel(selectedShift.controlStatus)}
                  </span>
                  <span className="text-xs text-slate-400">{selectedShift.businessDate.slice(0, 10)}</span>
                </div>
                <h2 className="mt-1.5 text-lg font-bold text-white">{selectedShift.cashierName}</h2>
                <p className="text-xs text-slate-400">{selectedShift.locationName}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedShiftId(null)}
                aria-label="Close drawer"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
              {/* Cash Reconciliation Summary */}
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/[0.08] bg-[#08111e] p-4 text-xs">
                <div>
                  <p className="text-slate-500">Opening Float</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-white">
                    {formatNaira(selectedShift.openingCash)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Cash Sales</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-white">
                    {formatNaira(selectedShift.cashSales)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Cash In / Cash Out</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-200">
                    +{formatNaira(selectedShift.cashIn)} / -{formatNaira(selectedShift.cashOut)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Cash Refunds</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-200">
                    -{formatNaira(selectedShift.cashRefunds)}
                  </p>
                </div>
                <div className="border-t border-white/[0.07] pt-3">
                  <p className="text-slate-400">Expected Cash</p>
                  <p className="mt-0.5 text-base font-bold tabular-nums text-white">
                    {formatNaira(selectedShift.expectedCash)}
                  </p>
                </div>
                <div className="border-t border-white/[0.07] pt-3">
                  <p className="text-slate-400">Counted Cash</p>
                  <p className="mt-0.5 text-base font-bold tabular-nums text-white">
                    {selectedShift.actualCash != null ? formatNaira(selectedShift.actualCash) : '—'}
                  </p>
                </div>
                <div className="col-span-2 flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
                  <span className="font-medium text-slate-300">Drawer Variance</span>
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      selectedShift.variance == null
                        ? 'text-slate-400'
                        : Math.abs(selectedShift.variance) <= 0.01
                          ? 'text-emerald-300'
                          : selectedShift.variance > 0
                            ? 'text-sky-300'
                            : 'text-rose-300'
                    }`}
                  >
                    {selectedShift.variance != null
                      ? `${selectedShift.variance > 0 ? '+' : ''}${formatNaira(selectedShift.variance)}`
                      : 'Shift still open'}
                  </span>
                </div>
              </div>

              {/* Payment Breakdown */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <Banknote className="h-3.5 w-3.5" />
                  Payment Method Totals
                </h3>
                {Object.keys(selectedShift.paymentBreakdown).length === 0 ? (
                  <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-3 text-xs text-slate-500">
                    No confirmed payments recorded during this shift.
                  </p>
                ) : (
                  <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#08111e] p-3 text-xs">
                    {Object.entries(selectedShift.paymentBreakdown).map(([method, amount]) => (
                      <div key={method} className="flex items-center justify-between">
                        <span className="text-slate-400">{method.replace(/_/g, ' ')}</span>
                        <span className="font-semibold tabular-nums text-white">{formatNaira(amount)}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between border-t border-white/[0.06] pt-2 text-slate-300">
                      <span>Total Sales ({selectedShift.orderCount} orders · {selectedShift.voidCount} voids)</span>
                      <span className="font-bold tabular-nums text-white">{formatNaira(selectedShift.totalSales)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Cashier & Manager Notes */}
              {(selectedShift.reasonNotes || selectedShift.approvalNotes || selectedShift.reasonCode) && (
                <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#08111e] p-3.5 text-xs">
                  {selectedShift.reasonNotes && (
                    <div>
                      <p className="font-semibold text-slate-400">Cashier Declaration Note</p>
                      <p className="mt-0.5 text-slate-200">{selectedShift.reasonNotes}</p>
                    </div>
                  )}
                  {selectedShift.reasonCode && (
                    <div>
                      <p className="font-semibold text-amber-300">Variance Reason</p>
                      <p className="mt-0.5 text-slate-200">{formatStatusLabel(selectedShift.reasonCode)}</p>
                    </div>
                  )}
                  {selectedShift.approvalNotes && (
                    <div>
                      <p className="font-semibold text-teal-300">Reviewer / Bank Note</p>
                      <p className="mt-0.5 text-slate-200">{selectedShift.approvalNotes}</p>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void printSpaShiftZReading(
                      {
                        id: selectedShift.id,
                        cashierName: selectedShift.cashierName,
                        businessDate: selectedShift.businessDate,
                        status: selectedShift.controlStatus || selectedShift.status,
                        ordersCount: selectedShift.orderCount,
                        grossSales: selectedShift.totalSales,
                        netSales: Math.max(0, selectedShift.totalSales - selectedShift.totalRefunds),
                        cashSales: selectedShift.cashSales,
                        cardSales: Number(selectedShift.paymentBreakdown?.CARD ?? selectedShift.paymentBreakdown?.POS ?? 0),
                        bankTransferSales: Number(selectedShift.paymentBreakdown?.TRANSFER ?? selectedShift.paymentBreakdown?.BANK_TRANSFER ?? 0),
                        roomCharges: Number(selectedShift.paymentBreakdown?.ROOM_CHARGE ?? 0),
                        expectedCash: selectedShift.expectedCash,
                        actualCash: selectedShift.actualCash,
                        variance: selectedShift.variance,
                        paymentSummary: Object.entries(selectedShift.paymentBreakdown ?? {}).map(
                          ([method, amount]) => ({ method, amount }),
                        ),
                      },
                      {
                        isDesktopMode,
                        reportTitle: isApproved
                          ? 'SPA Z-READING (MANAGER APPROVED)'
                          : 'SPA Z-READING / SHIFT SUMMARY',
                      },
                    )
                  }
                  className={spaSecondaryBtnClass}
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Z-Reading Slip
                </button>
              </div>

              {/* Manager Approval Actions */}
              {canApprove && (isPending || isApproved) && (
                <div className="space-y-3 rounded-2xl border border-[#d4a853]/25 bg-[#d4a853]/[0.05] p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#e5c177]">
                    Manager Actions
                  </p>

                  {!actionMode && (
                    <div className="flex flex-wrap gap-2">
                      {selectedShift.controlStatus === 'SUBMITTED' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runReviewAction({ action: 'START_REVIEW' }, 'Marked shift under review')
                          }
                          className={spaSecondaryBtnClass}
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Start Review
                        </button>
                      )}

                      {isPending && !hasVariance && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode('APPROVE')}
                          className={spaPrimaryBtnClass}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {selectedShift.isCashless ? 'Approve & Reconcile' : 'Approve Shift'}
                        </button>
                      )}

                      {isPending && hasVariance && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode('VARIANCE')}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Approve with Variance
                        </button>
                      )}

                      {isPending && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode('RETURN')}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Return for Correction
                        </button>
                      )}

                      {isApproved && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode('RECONCILE')}
                          className={spaPrimaryBtnClass}
                        >
                          <Landmark className="h-3.5 w-3.5" />
                          Mark Banked / Reconciled
                        </button>
                      )}
                    </div>
                  )}

                  {actionMode === 'APPROVE' && (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-300">
                        {selectedShift.isCashless
                          ? 'This shift has ₦0 expected and ₦0 counted cash. Approving will immediately mark it Reconciled.'
                          : 'Expected and counted cash match. Add an optional note and confirm approval.'}
                      </p>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Optional approval note…"
                        className={`${spaInputClass} h-auto py-2 text-xs`}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runReviewAction(
                              { action: 'APPROVE', notes: notes.trim() || undefined },
                              selectedShift.isCashless ? 'Cashless shift reconciled' : 'Shift approved',
                            )
                          }
                          className={spaPrimaryBtnClass}
                        >
                          {busy ? 'Saving…' : 'Confirm Approval'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode(null)}
                          className={spaSecondaryBtnClass}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {actionMode === 'VARIANCE' && (
                    <div className="space-y-3">
                      <p className="text-xs text-amber-200">
                        Acknowledge variance of{' '}
                        <strong>
                          {(selectedShift.variance ?? 0) > 0 ? '+' : ''}
                          {formatNaira(selectedShift.variance ?? 0)}
                        </strong>
                        . Reason code and note are required for audit.
                      </p>
                      <SpaSelect
                        size="sm"
                        value={reasonCode}
                        onValueChange={setReasonCode}
                        searchable={VARIANCE_REASONS.length >= 7}
                        aria-label="Variance reason code"
                        options={VARIANCE_REASONS.map((r) => ({ value: r.value, label: r.label }))}
                      />
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Explain the variance investigation outcome…"
                        className={`${spaInputClass} h-auto py-2 text-xs`}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy || notes.trim().length < 3}
                          onClick={() =>
                            void runReviewAction(
                              {
                                action: 'APPROVE_WITH_VARIANCE',
                                reasonCode,
                                notes: notes.trim(),
                              },
                              'Shift approved with variance',
                            )
                          }
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                        >
                          {busy ? 'Saving…' : 'Confirm Variance Approval'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode(null)}
                          className={spaSecondaryBtnClass}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {actionMode === 'RETURN' && (
                    <div className="space-y-3">
                      <p className="text-xs text-rose-200">
                        Returning reopens the shift so the cashier can recount or record missed cash movements and close again.
                      </p>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Explain what the cashier must correct…"
                        className={`${spaInputClass} h-auto py-2 text-xs`}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy || notes.trim().length < 3}
                          onClick={() =>
                            void runReviewAction(
                              { action: 'RETURN', notes: notes.trim() },
                              'Shift returned and reopened for correction',
                            )
                          }
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          {busy ? 'Saving…' : 'Confirm Return'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode(null)}
                          className={spaSecondaryBtnClass}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {actionMode === 'RECONCILE' && (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-300">
                        Confirm the physical cash from this shift has been received, safe-dropped, or deposited at the bank.
                      </p>
                      <input
                        value={depositReference}
                        onChange={(e) => setDepositReference(e.target.value)}
                        placeholder="Bank slip / safe drop reference (optional)"
                        className={`${spaInputClass} text-xs`}
                      />
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Optional reconciliation note…"
                        className={`${spaInputClass} h-auto py-2 text-xs`}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runReviewAction(
                              {
                                action: 'RECONCILE',
                                depositReference: depositReference.trim() || undefined,
                                notes: notes.trim() || undefined,
                              },
                              'Shift marked reconciled',
                            )
                          }
                          className={spaPrimaryBtnClass}
                        >
                          {busy ? 'Saving…' : 'Confirm Reconciled'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setActionMode(null)}
                          className={spaSecondaryBtnClass}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Audit Trail */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <History className="h-3.5 w-3.5" />
                  Audit Trail ({selectedShift.audits.length})
                </h3>
                {selectedShift.audits.length === 0 ? (
                  <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-3 text-xs text-slate-500">
                    No audit entries recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedShift.audits.map((audit) => (
                      <div
                        key={audit.id}
                        className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">
                            {formatStatusLabel(audit.action)}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {formatDateTime(audit.createdAt)}
                          </span>
                        </div>
                        {audit.reason && (
                          <p className="mt-1 text-slate-300">{audit.reason}</p>
                        )}
                        <p className="mt-1 text-[10px] text-slate-500">
                          By {audit.performedByName}
                          {audit.fromStatus && audit.toStatus
                            ? ` · ${formatStatusLabel(audit.fromStatus)} → ${formatStatusLabel(audit.toStatus)}`
                            : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
