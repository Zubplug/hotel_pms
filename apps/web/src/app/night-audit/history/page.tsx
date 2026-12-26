'use client';

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  Clock, Search, Download, CheckCircle2, XCircle, Loader2,
  Calendar, User, BedDouble, Banknote, FileText, Package,
  CalendarClock, TrendingUp, ShieldCheck, TimerReset, BarChart3,
  ListTree, AlertTriangle, FileCheck2, ArrowLeft, ChevronDown,
} from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { getNightAuditHistory } from '@/lib/night-audit-actions';
import { RoomChargesDialog } from '@/components/night-audit/history/room-charges-dialog';
import Link from 'next/link';
import { cn } from '@/lib/utils';

const fmtDuration = (start: string | null, end: string | null) => {
  if (!start || !end) return '—';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 0) return '—';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
};

const fmtCurrency = (amount: number, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);

const fmtCompact = (amount: number, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(amount);

const STATUS_CFG: Record<string, { label: string; icon: React.ReactNode; badgeCls: string; barHex: string }> = {
  COMPLETED:   { label: 'Completed',   icon: <CheckCircle2 className="h-3 w-3" />, badgeCls: 'border-emerald-200 bg-emerald-50 text-emerald-700', barHex: '#059669' },
  COMPLETED_WITH_EXCEPTIONS: { label: 'With exceptions', icon: <AlertTriangle className="h-3 w-3" />, badgeCls: 'border-amber-200 bg-amber-50 text-amber-800', barHex: '#d97706' },
  FAILED:      { label: 'Failed',      icon: <XCircle className="h-3 w-3" />, badgeCls: 'border-rose-200 bg-rose-50 text-rose-700', barHex: '#e11d48' },
  IN_PROGRESS: { label: 'In Progress', icon: <Loader2 className="h-3 w-3 animate-spin" />, badgeCls: 'border-indigo-200 bg-indigo-50 text-indigo-700', barHex: '#4f46e5' },
  POSTING:     { label: 'Posting',     icon: <Loader2 className="h-3 w-3 animate-spin" />, badgeCls: 'border-indigo-200 bg-indigo-50 text-indigo-700', barHex: '#4f46e5' },
};

function StatusBadge({ status }: { status: string }) {
  const c = STATUS_CFG[status] ?? {
    label: status || 'Unknown',
    icon: <Clock className="h-3 w-3" />,
    badgeCls: 'border-slate-200 bg-slate-100 text-slate-700',
    barHex: '#64748b',
  };
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', c.badgeCls)}>
      {c.icon}{c.label}
    </span>
  );
}

function Sparkbar({ value, max, color = '#4f46e5' }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className="absolute inset-y-0 left-0 rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

function InsightCard({ label, value, sub, icon: Icon, accentHex, bar }: {
  label: string; value: string; sub: string;
  icon: React.ElementType; accentHex: string; bar?: number | null;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border" style={{ background: `${accentHex}12`, borderColor: `${accentHex}28` }}>
          <Icon className="h-4 w-4" style={{ color: accentHex }} />
        </span>
      </div>
      <div>
        <p className="font-mono text-2xl font-bold leading-none tabular-nums text-slate-900">{value}</p>
        <p className="mt-1.5 text-[11px] text-slate-500">{sub}</p>
        {bar != null && <div className="mt-2.5"><Sparkbar value={bar} max={100} color={accentHex} /></div>}
      </div>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="min-h-full animate-pulse bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-5">
        <div className="h-10 w-64 rounded-xl bg-slate-200" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {[...Array(5)].map((_, i) => <div key={i} className="h-28 rounded-2xl bg-slate-200/80" />)}
        </div>
        <div className="h-12 rounded-xl bg-slate-200/80" />
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => <div key={i} className="h-14 rounded-2xl bg-slate-200/80" />)}
        </div>
      </div>
    </div>
  );
}

export default function AuditHistoryPage() {
  const { propertyId } = useProperty();
  const [history, setHistory] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedAudit, setSelectedAudit] = useState<any>(null);
  const [selectedChargesAudit, setSelectedChargesAudit] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (propertyId) {
      setLoading(true);
      getNightAuditHistory(propertyId).then((data) => { setHistory(data); setLoading(false); });
    }
  }, [propertyId]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setShowFilter(false);
    };
    if (showFilter) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showFilter]);

  const filteredHistory = useMemo(() => history.filter((audit) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const auditor = (audit.auditorName || 'SYSTEM').toLowerCase();
      const date = new Date(audit.businessDate).toLocaleDateString().toLowerCase();
      if (!auditor.includes(q) && !date.includes(q)) return false;
    }
    if (dateRange.from && new Date(audit.businessDate) < new Date(dateRange.from)) return false;
    if (dateRange.to && new Date(audit.businessDate) > new Date(dateRange.to)) return false;
    if (statusFilter !== 'ALL' && audit.status !== statusFilter) return false;
    return true;
  }), [history, searchQuery, dateRange, statusFilter]);

  const latestAudit = history[0];
  const currency = latestAudit?.currency || 'NGN';

  const insights = useMemo(() => {
    const completed = history.filter((a) => a.status === 'COMPLETED');
    const durations = completed
      .map((a) => (!a.startedAt || !a.completedAt ? 0 : Math.max(0, new Date(a.completedAt).getTime() - new Date(a.startedAt).getTime())))
      .filter(Boolean);
    const avgMs = durations.length ? durations.reduce((s, d) => s + d, 0) / durations.length : 0;
    return {
      completed: completed.length,
      total: history.length,
      successRate: history.length ? Math.round((completed.length / history.length) * 100) : 0,
      totalRevenue: completed.reduce((s, a) => s + Number(a.totalRevenue || 0), 0),
      totalAmenityCost: completed.reduce((s, a) => s + Number(a.guestAmenityCost || 0), 0),
      avgDuration: avgMs ? fmtDuration(new Date(0).toISOString(), new Date(avgMs).toISOString()) : '—',
      latestRevenue: Number(completed[0]?.totalRevenue || 0),
    };
  }, [history]);

  const maxRevenue = useMemo(() => Math.max(...history.map((a) => Number(a.totalRevenue || 0)), 1), [history]);

  const exportCsv = useCallback(() => {
    const header = ['Date', 'Auditor', 'Status', 'Duration', 'Rooms Charged', 'Total Revenue', 'Amenity COGS', 'Net Contribution'];
    const rows = filteredHistory.map((a) => [
      new Date(a.businessDate).toLocaleDateString(),
      a.auditorName, a.status,
      fmtDuration(a.startedAt, a.completedAt),
      a.roomChargesPosted || 0, a.totalRevenue || 0, a.guestAmenityCost || 0, a.netRoomContribution || 0,
    ]);
    const csv = [header, ...rows].map((r) => r.join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url;
    a.download = `audit_history_${new Date().toISOString().split('T')[0]}.csv`; a.click();
    URL.revokeObjectURL(url);
  }, [filteredHistory]);

  const openManagerAuditReport = useCallback((audit: any) => {
    if (!propertyId || !audit?.businessDate) return;
    const businessDate = new Date(audit.businessDate).toISOString().slice(0, 10);
    const url = `/night-audit/reports/print/managers-flash?propertyId=${encodeURIComponent(propertyId)}&businessDate=${encodeURIComponent(businessDate)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }, [propertyId]);

  const detailRevenueRows = useMemo(() => {
    if (!selectedAudit) return [];
    const reconciliation = selectedAudit.closePackage?.controlSummary?.departmentReconciliation;
    const departments = Array.isArray(reconciliation) && reconciliation.length > 0
      ? reconciliation.filter((r: any) => r.department !== 'Taxes' && Number(r.source || 0) > 0)
          .map((r: any) => ({ label: String(r.department), val: Number(r.source || 0), accentHex: r.department === 'Rooms' ? '#4f46e5' : r.department === 'F&B/POS' ? '#d97706' : '#0284c7' }))
      : [
          { label: 'Rooms', val: selectedAudit.financialSnapshot?.roomRevenue ?? selectedAudit.totalRoomRevenue ?? 0, accentHex: '#4f46e5' },
          { label: 'F&B / POS', val: selectedAudit.financialSnapshot?.fnbRevenue ?? 0, accentHex: '#d97706' },
          { label: 'Other', val: selectedAudit.financialSnapshot?.otherRevenue ?? 0, accentHex: '#0284c7' },
        ];
    return [
      ...departments,
      { label: 'Amenity COGS', val: selectedAudit.guestAmenityCost || selectedAudit.financialSnapshot?.guestAmenityCost || 0, accentHex: '#e11d48' },
      { label: 'Room Contribution', val: selectedAudit.netRoomContribution || (Number(selectedAudit.financialSnapshot?.roomRevenue || selectedAudit.totalRoomRevenue || 0) - Number(selectedAudit.guestAmenityCost || selectedAudit.financialSnapshot?.guestAmenityCost || 0)), accentHex: '#059669' },
    ];
  }, [selectedAudit]);

  if (loading) return <LoadingSkeleton />;

  const CARDS = [
    { label: 'Completion Rate', value: `${insights.successRate}%`, sub: `${insights.completed} of ${insights.total} runs`, icon: ShieldCheck, accentHex: '#059669', bar: insights.successRate },
    { label: 'Avg Close Time', value: insights.avgDuration, sub: 'Across completed audits', icon: TimerReset, accentHex: '#4f46e5', bar: null },
    { label: 'Audited Revenue', value: fmtCompact(insights.totalRevenue, currency), sub: 'Cumulative recorded revenue', icon: TrendingUp, accentHex: '#d97706', bar: null },
    { label: 'Latest Revenue', value: fmtCompact(insights.latestRevenue, currency), sub: 'Most recent completed date', icon: BarChart3, accentHex: '#7c3aed', bar: null },
    { label: 'Amenity COGS', value: fmtCompact(insights.totalAmenityCost, currency), sub: 'Housekeeping/laundry cost', icon: Package, accentHex: '#e11d48', bar: null },
  ];

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Link
              href="/night-audit"
              className="mb-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Night Audit Overview
            </Link>
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600">
                <CalendarClock className="h-6 w-6" />
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Night Audit · Records</p>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Audit History</h1>
                <p className="mt-0.5 text-sm text-slate-500">Review close accountability, exceptions and financial performance before sign-off.</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            {latestAudit?.businessDate && (
              <button
                type="button"
                onClick={() => openManagerAuditReport(latestAudit)}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5" /> Latest manager PDF
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-indigo-900">Manager review pack</p>
              <p className="mt-0.5 text-xs text-indigo-900/80">Open any completed audit as a formatted A4 report. From the report view, choose Download PDF in the browser print dialog.</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-700">A4 · PDF-ready</span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {CARDS.map((c) => <InsightCard key={c.label} {...c} />)}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by auditor or date…"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'COMPLETED', 'FAILED', 'IN_PROGRESS'] as const).map((s) => {
              const active = statusFilter === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-xs font-semibold transition-colors',
                    active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                  )}
                >
                  {s === 'ALL' ? 'All' : s === 'IN_PROGRESS' ? 'In Progress' : s.charAt(0) + s.slice(1).toLowerCase()}
                </button>
              );
            })}
          </div>

          <div className="relative" ref={filterRef}>
            <button
              type="button"
              onClick={() => setShowFilter((f) => !f)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              {dateRange.from || dateRange.to ? `${dateRange.from || '…'} → ${dateRange.to || '…'}` : 'Date range'}
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>
            {showFilter && (
              <div className="absolute left-0 top-full z-50 mt-2 w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:left-auto sm:right-0">
                <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Date Range</p>
                <div className="space-y-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">From</label>
                    <input type="date" value={dateRange.from} onChange={(e) => setDateRange((r) => ({ ...r, from: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">To</label>
                    <input type="date" value={dateRange.to} onChange={(e) => setDateRange((r) => ({ ...r, to: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900" />
                  </div>
                  <button type="button" onClick={() => { setDateRange({ from: '', to: '' }); setShowFilter(false); }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white py-20 text-center shadow-xs">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50">
              <CalendarClock className="h-5 w-5 text-slate-400" />
            </div>
            <p className="text-sm font-semibold text-slate-800">No records match your filters</p>
            <button
              type="button"
              onClick={() => { setSearchQuery(''); setDateRange({ from: '', to: '' }); setStatusFilter('ALL'); }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70">
                    {['Business Date', 'Auditor', 'Status', 'Duration', 'Revenue', 'Rooms', 'Actions'].map((h, i) => (
                      <th key={h} className={cn('px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500', i === 6 ? 'text-right' : 'text-left')}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistory.map((audit, idx) => {
                    const isLatest = idx === 0;
                    const statusCfg = STATUS_CFG[audit.status] ?? STATUS_CFG.FAILED;
                    return (
                      <tr key={audit.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            {isLatest && (
                              <span className="shrink-0 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-indigo-700">
                                Latest
                              </span>
                            )}
                            <div>
                              <p className="text-sm font-semibold leading-tight text-slate-900">
                                {new Date(audit.businessDate).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                              </p>
                              <p className="mt-0.5 font-mono text-[10.5px] text-slate-500">
                                {audit.startedAt ? new Date(audit.startedAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' }) : '—'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-indigo-200 bg-indigo-50 text-[10px] font-bold text-indigo-700">
                              {(audit.auditorName || 'S').charAt(0).toUpperCase()}
                            </div>
                            <span className="truncate text-xs font-medium text-slate-800">{audit.auditorName || 'SYSTEM'}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5"><StatusBadge status={audit.status} /></td>
                        <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-slate-600">{fmtDuration(audit.startedAt, audit.completedAt)}</td>
                        <td className="px-5 py-3.5">
                          <div className="w-28">
                            <p className="font-mono text-xs font-semibold tabular-nums text-slate-900">{fmtCompact(Number(audit.totalRevenue || 0), currency)}</p>
                            <div className="mt-1"><Sparkbar value={Number(audit.totalRevenue || 0)} max={maxRevenue} color={statusCfg.barHex} /></div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1.5 font-mono text-xs text-slate-700">
                            <BedDouble className="h-3.5 w-3.5 text-slate-400" />
                            {audit.roomChargesPosted ?? '—'}
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedAudit(audit)}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
                            >
                              Details
                            </button>
                            {audit.closePackage && (
                              <button
                                type="button"
                                onClick={() => setSelectedChargesAudit(audit)}
                                title="Room charges posted"
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
                              >
                                <ListTree className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {audit.closePackage && (
                              <button
                                type="button"
                                onClick={() => openManagerAuditReport(audit)}
                                title="Open manager audit report and download as PDF"
                                aria-label="Open manager audit report and download as PDF"
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                              >
                                <FileText className="h-3.5 w-3.5" /> PDF
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100 bg-slate-50/40 px-5 py-3">
              <span className="text-xs text-slate-500">{filteredHistory.length} of {history.length} records</span>
            </div>
          </div>
        )}
      </div>

      <Dialog open={!!selectedAudit} onOpenChange={(o) => !o && setSelectedAudit(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl border-slate-200 bg-white p-0 text-slate-900 shadow-2xl sm:max-w-2xl">
          {selectedAudit && (
            <div className="flex flex-col">
              <div className="border-b border-slate-200 bg-slate-50/70 p-4 sm:p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600">
                      <CalendarClock className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-700">Audit Summary</p>
                      <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
                        {new Date(selectedAudit.businessDate).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                      </h2>
                    </div>
                  </div>
                  <StatusBadge status={selectedAudit.status} />
                </div>

                <div className="mt-4 flex flex-wrap gap-4">
                  {[
                    { label: 'Auditor', value: selectedAudit.auditorName || 'SYSTEM', icon: User },
                    { label: 'Duration', value: fmtDuration(selectedAudit.startedAt, selectedAudit.completedAt), icon: TimerReset },
                    { label: 'Rooms charged', value: selectedAudit.roomChargesPosted ?? '—', icon: BedDouble },
                    { label: 'Transactions', value: selectedAudit.financialSnapshot?.totalTransactions ?? '—', icon: Banknote },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center gap-1.5 text-xs">
                      <item.icon className="h-3.5 w-3.5 text-slate-400" />
                      <span className="text-slate-500">{item.label}:</span>
                      <span className="font-semibold text-slate-900">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-5 p-4 sm:p-6">
                {detailRevenueRows.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-amber-600" />
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">Revenue Breakdown</h3>
                    </div>
                    <div className="space-y-2.5">
                      {detailRevenueRows.map((row) => (
                        <div key={row.label} className="flex items-center gap-2 sm:gap-3">
                          <div className="w-24 shrink-0 truncate text-xs font-medium text-slate-600 sm:w-32">{row.label}</div>
                          <div className="min-w-0 flex-1"><Sparkbar value={row.val} max={Math.max(...detailRevenueRows.map((r) => r.val), 1)} color={row.accentHex} /></div>
                          <div className="w-24 shrink-0 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-900 sm:w-28 sm:text-xs">{fmtCurrency(row.val, currency)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(selectedAudit.occupancy != null || selectedAudit.adr != null || selectedAudit.revpar != null) && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
                    {[
                      { label: 'Occupancy', value: selectedAudit.occupancy != null ? `${Number(selectedAudit.occupancy).toFixed(1)}%` : '—' },
                      { label: 'ADR', value: selectedAudit.adr != null ? fmtCurrency(Number(selectedAudit.adr), currency) : '—' },
                      { label: 'RevPAR', value: selectedAudit.revpar != null ? fmtCurrency(Number(selectedAudit.revpar), currency) : '—' },
                    ].map((kpi) => (
                      <div key={kpi.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-center">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{kpi.label}</p>
                        <p className="mt-1.5 font-mono text-base font-bold tabular-nums text-slate-900">{kpi.value}</p>
                      </div>
                    ))}
                  </div>
                )}

                {((selectedAudit.financialSnapshot?.latePostingCount || 0) > 0 || (Array.isArray(selectedAudit.exceptions) && selectedAudit.exceptions.length > 0)) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-800">Exceptions</h3>
                    </div>
                    <div className="space-y-2.5">
                      {selectedAudit.financialSnapshot?.latePostingCount > 0 && (
                        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-white p-3">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                          <div>
                            <p className="text-xs font-semibold text-amber-950">{selectedAudit.financialSnapshot.latePostingCount} late postings</p>
                            <p className="mt-0.5 text-[11px] text-amber-800">Items posted to this date after the audit closed.</p>
                          </div>
                        </div>
                      )}
                      {Array.isArray(selectedAudit.exceptions) && selectedAudit.exceptions.map((ex: any, i: number) => (
                        <div key={i} className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-white p-3">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                          <div>
                            <p className="text-xs font-semibold text-amber-950">{ex.type || 'Exception'}</p>
                            <p className="mt-0.5 text-[11px] text-amber-800">{ex.message || JSON.stringify(ex)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedAudit.acknowledgements?.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <FileCheck2 className="h-4 w-4 text-indigo-600" />
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">Override Acknowledgements</h3>
                    </div>
                    <div className="relative ml-2 space-y-4 border-l border-slate-200 pl-4">
                      {selectedAudit.acknowledgements.map((ack: any) => (
                        <div key={ack.id} className="relative">
                          <div className="absolute -left-[22px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-indigo-600" />
                          <p className="text-xs font-semibold text-slate-900">{ack.warningType.replace(/_/g, ' ')} overridden</p>
                          <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs italic text-slate-600">
                            &ldquo;{ack.reason}&rdquo;{ack.comment ? ` — ${ack.comment}` : ''}
                          </p>
                          <p className="mt-1 flex items-center gap-1 text-[10.5px] text-slate-500">
                            <User className="h-3 w-3" /> Acknowledged by auditor
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                  {selectedAudit.closePackage && (
                    <button
                      type="button"
                      onClick={() => openManagerAuditReport(selectedAudit)}
                      className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                    >
                      <FileText className="h-3.5 w-3.5" /> Open manager PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedAudit(null)}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {selectedChargesAudit && (
        <RoomChargesDialog
          businessDate={selectedChargesAudit.businessDate}
          auditId={selectedChargesAudit.id}
          currency={selectedChargesAudit.currency || currency}
          open
          showTrigger={false}
          onOpenChange={(o) => { if (!o) setSelectedChargesAudit(null); }}
        />
      )}
    </div>
  );
}
