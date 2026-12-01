'use client';

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Clock, Search, Download, CheckCircle2, XCircle, Loader2,
  Calendar, User, BedDouble, Banknote, FileText, Coffee, Package,
  CalendarClock, TrendingUp, ShieldCheck, TimerReset, BarChart3,
  ListTree, AlertTriangle, FileCheck2, X, ChevronRight, MoonStar,
  Zap, ArrowLeft, SlidersHorizontal, ChevronDown,
} from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { getNightAuditHistory } from '@/lib/night-audit-actions';
import { RoomChargesDialog } from '@/components/night-audit/history/room-charges-dialog';
import Link from 'next/link';

/* ─────────────────────────────────────────────────────────────────
 * Helpers
 * ───────────────────────────────────────────────────────────────── */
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

/* ─────────────────────────────────────────────────────────────────
 * Status badge
 * ───────────────────────────────────────────────────────────────── */
const STATUS_CFG: Record<string, { label: string; icon: React.ReactNode; color: string; border: string; bg: string }> = {
  COMPLETED:   { label: 'Completed',   icon: <CheckCircle2 className="h-3 w-3" />, color: '#6ee7b7', border: 'rgba(16,185,129,0.25)', bg: 'rgba(16,185,129,0.09)' },
  FAILED:      { label: 'Failed',      icon: <XCircle      className="h-3 w-3" />, color: '#fda4af', border: 'rgba(244,63,94,0.25)',  bg: 'rgba(244,63,94,0.09)'  },
  IN_PROGRESS: { label: 'In Progress', icon: <Loader2      className="h-3 w-3 animate-spin" />, color: '#a5b4fc', border: 'rgba(99,102,241,0.25)', bg: 'rgba(99,102,241,0.09)' },
  POSTING:     { label: 'Posting',     icon: <Loader2      className="h-3 w-3 animate-spin" />, color: '#a5b4fc', border: 'rgba(99,102,241,0.25)', bg: 'rgba(99,102,241,0.09)' },
};

function StatusBadge({ status }: { status: string }) {
  const c = STATUS_CFG[status] ?? { label: status || 'Unknown', icon: <Clock className="h-3 w-3" />, color: '#94a3b8', border: 'rgba(100,116,139,0.25)', bg: 'rgba(100,116,139,0.09)' };
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em]"
      style={{ color: c.color, borderColor: c.border, background: c.bg }}
    >
      {c.icon}{c.label}
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────────
 * Sparkbar (mini revenue bar chart for the history table)
 * ───────────────────────────────────────────────────────────────── */
function Sparkbar({ value, max, color = '#6366f1' }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="relative h-1 w-full overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.05)' }}>
      <div className="absolute inset-y-0 left-0 rounded-full transition-all" style={{ width: `${pct}%`, background: color, boxShadow: `0 0 8px ${color}50` }} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────
 * Insight card
 * ───────────────────────────────────────────────────────────────── */
function InsightCard({ label, value, sub, icon: Icon, accentHex, bar }: {
  label: string; value: string; sub: string;
  icon: React.ElementType; accentHex: string; bar?: number | null;
}) {
  return (
    <div
      className="relative overflow-hidden rounded-2xl border p-5 flex flex-col gap-4"
      style={{ borderColor: `${accentHex}22`, background: `linear-gradient(135deg, ${accentHex}09, rgba(5,10,20,0.95))`, boxShadow: `0 0 40px -16px ${accentHex}30` }}
    >
      {/* ambient glow */}
      <div className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full blur-2xl" style={{ background: `${accentHex}18` }} />
      <div className="relative flex items-start justify-between">
        <span className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-slate-500">{label}</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ background: `${accentHex}18` }}>
          <Icon className="h-4 w-4" style={{ color: accentHex }} />
        </span>
      </div>
      <div className="relative">
        <p className="font-mono text-2xl font-bold leading-none tabular-nums text-white">{value}</p>
        <p className="mt-1.5 text-[11px] text-slate-500">{sub}</p>
        {bar != null && (
          <div className="mt-3">
            <Sparkbar value={bar} max={100} color={accentHex} />
          </div>
        )}
      </div>
      <div className="pointer-events-none absolute bottom-0 inset-x-0 h-[2px]" style={{ background: `linear-gradient(90deg, ${accentHex}50, transparent)` }} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────
 * Loading skeleton
 * ───────────────────────────────────────────────────────────────── */
function LoadingSkeleton() {
  return (
    <div className="min-h-full px-4 pb-16 pt-8 sm:px-6 md:px-8 lg:px-10 animate-pulse">
      <div className="mx-auto max-w-[1540px] space-y-6">
        <div className="h-10 w-64 rounded-xl bg-white/[0.04]" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {[...Array(5)].map((_, i) => <div key={i} className="h-32 rounded-2xl bg-white/[0.03]" />)}
        </div>
        <div className="h-12 rounded-xl bg-white/[0.03]" />
        <div className="space-y-2">
          {[...Array(8)].map((_, i) => <div key={i} className="h-14 rounded-2xl bg-white/[0.03]" />)}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────
 * Main page
 * ───────────────────────────────────────────────────────────────── */
export default function AuditHistoryPage() {
  const { propertyId } = useProperty();
  const [history,              setHistory]              = useState<any[]>([]);
  const [searchQuery,          setSearchQuery]          = useState('');
  const [showFilter,           setShowFilter]           = useState(false);
  const [dateRange,            setDateRange]            = useState({ from: '', to: '' });
  const [statusFilter,         setStatusFilter]         = useState('ALL');
  const [selectedAudit,        setSelectedAudit]        = useState<any>(null);
  const [selectedChargesAudit, setSelectedChargesAudit] = useState<any>(null);
  const [loading,              setLoading]              = useState(true);
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (propertyId) {
      setLoading(true);
      getNightAuditHistory(propertyId).then(data => { setHistory(data); setLoading(false); });
    }
  }, [propertyId]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setShowFilter(false);
    };
    if (showFilter) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showFilter]);

  const filteredHistory = useMemo(() => history.filter(audit => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const auditor = (audit.auditorName || 'SYSTEM').toLowerCase();
      const date = new Date(audit.businessDate).toLocaleDateString().toLowerCase();
      if (!auditor.includes(q) && !date.includes(q)) return false;
    }
    if (dateRange.from && new Date(audit.businessDate) < new Date(dateRange.from)) return false;
    if (dateRange.to   && new Date(audit.businessDate) > new Date(dateRange.to))   return false;
    if (statusFilter !== 'ALL' && audit.status !== statusFilter) return false;
    return true;
  }), [history, searchQuery, dateRange, statusFilter]);

  const latestAudit = history[0];
  const currency    = latestAudit?.currency || 'NGN';

  const insights = useMemo(() => {
    const completed = history.filter(a => a.status === 'COMPLETED');
    const durations = completed
      .map(a => (!a.startedAt || !a.completedAt) ? 0 : Math.max(0, new Date(a.completedAt).getTime() - new Date(a.startedAt).getTime()))
      .filter(Boolean);
    const avgMs = durations.length ? durations.reduce((s, d) => s + d, 0) / durations.length : 0;
    return {
      completed:         completed.length,
      total:             history.length,
      successRate:       history.length ? Math.round((completed.length / history.length) * 100) : 0,
      totalRevenue:      completed.reduce((s, a) => s + Number(a.totalRevenue || 0), 0),
      totalAmenityCost:  completed.reduce((s, a) => s + Number(a.guestAmenityCost || 0), 0),
      avgDuration:       avgMs ? fmtDuration(new Date(0).toISOString(), new Date(avgMs).toISOString()) : '—',
      latestRevenue:     Number(completed[0]?.totalRevenue || 0),
      latestContribution: Number(completed[0]?.netRoomContribution || 0),
    };
  }, [history]);

  const maxRevenue = useMemo(() => Math.max(...history.map(a => Number(a.totalRevenue || 0)), 1), [history]);

  const exportCsv = useCallback(() => {
    const header = ['Date', 'Auditor', 'Status', 'Duration', 'Rooms Charged', 'Total Revenue', 'Amenity COGS', 'Net Contribution'];
    const rows = filteredHistory.map(a => [
      new Date(a.businessDate).toLocaleDateString(),
      a.auditorName, a.status,
      fmtDuration(a.startedAt, a.completedAt),
      a.roomChargesPosted || 0, a.totalRevenue || 0, a.guestAmenityCost || 0, a.netRoomContribution || 0,
    ]);
    const csv = [header, ...rows].map(r => r.join(',')).join('\n');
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

  /* ── Detail modal revenue rows ── */
  const detailRevenueRows = useMemo(() => {
    if (!selectedAudit) return [];
    const reconciliation = selectedAudit.closePackage?.controlSummary?.departmentReconciliation;
    const departments = Array.isArray(reconciliation) && reconciliation.length > 0
      ? reconciliation.filter((r: any) => r.department !== 'Taxes' && Number(r.source || 0) > 0)
          .map((r: any) => ({ label: String(r.department), val: Number(r.source || 0), accentHex: r.department === 'Rooms' ? '#6366f1' : r.department === 'F&B/POS' ? '#f59e0b' : '#0ea5e9' }))
      : [
          { label: 'Rooms',     val: selectedAudit.financialSnapshot?.roomRevenue ?? selectedAudit.totalRoomRevenue ?? 0, accentHex: '#6366f1' },
          { label: 'F&B / POS', val: selectedAudit.financialSnapshot?.fnbRevenue ?? 0, accentHex: '#f59e0b' },
          { label: 'Other',     val: selectedAudit.financialSnapshot?.otherRevenue ?? 0, accentHex: '#0ea5e9' },
        ];
    return [
      ...departments,
      { label: 'Amenity COGS',      val: selectedAudit.guestAmenityCost || selectedAudit.financialSnapshot?.guestAmenityCost || 0, accentHex: '#f43f5e' },
      { label: 'Room Contribution', val: selectedAudit.netRoomContribution || (Number(selectedAudit.financialSnapshot?.roomRevenue || selectedAudit.totalRoomRevenue || 0) - Number(selectedAudit.guestAmenityCost || selectedAudit.financialSnapshot?.guestAmenityCost || 0)), accentHex: '#10b981' },
    ];
  }, [selectedAudit]);

  if (loading) return <LoadingSkeleton />;

  /* ── insight cards config ── */
  const CARDS = [
    { label: 'Completion Rate', value: `${insights.successRate}%`,                sub: `${insights.completed} of ${insights.total} runs`, icon: ShieldCheck, accentHex: '#10b981', bar: insights.successRate },
    { label: 'Avg Close Time',  value: insights.avgDuration,                       sub: 'Across completed audits',                        icon: TimerReset,  accentHex: '#6366f1', bar: null },
    { label: 'Audited Revenue', value: fmtCompact(insights.totalRevenue, currency), sub: 'Cumulative recorded revenue',                    icon: TrendingUp,  accentHex: '#f59e0b', bar: null },
    { label: 'Latest Revenue',  value: fmtCompact(insights.latestRevenue, currency),sub: 'Most recent completed date',                    icon: BarChart3,   accentHex: '#8b5cf6', bar: null },
    { label: 'Amenity COGS',    value: fmtCompact(insights.totalAmenityCost, currency), sub: 'Housekeeping/laundry cost',                 icon: Package,     accentHex: '#f43f5e', bar: null },
  ];

  return (
    <div className="min-h-full px-4 pb-20 pt-8 sm:px-6 md:px-8 lg:px-10">
      <div className="mx-auto max-w-[1540px] space-y-8">

        {/* ── Header ─────────────────────────────────────────────── */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Link
              href="/night-audit"
              className="mb-4 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 text-[11px] font-semibold text-slate-500 transition-all hover:border-white/[0.1] hover:bg-white/[0.05] hover:text-slate-200"
            >
              <ArrowLeft className="h-3 w-3" /> Night Audit Overview
            </Link>

            <div className="flex items-center gap-4">
              <div
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
                style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.18), rgba(139,92,246,0.12))', border: '1px solid rgba(99,102,241,0.25)', boxShadow: '0 0 32px -8px rgba(99,102,241,0.35)' }}
              >
                <CalendarClock className="h-6 w-6 text-indigo-300" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-indigo-400/60">Night Audit · Records</p>
                <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-white">Audit History</h1>
                <p className="mt-1 text-sm text-slate-500">Review close accountability, exceptions and financial performance before sign-off.</p>
              </div>
            </div>
          </div>

          {/* Export */}
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] px-5 py-2.5 text-xs font-semibold text-slate-300 transition-all hover:bg-white/[0.07] hover:text-white"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          {latestAudit?.businessDate && (
            <button
              onClick={() => openManagerAuditReport(latestAudit)}
              className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/25 bg-indigo-400/10 px-5 py-2.5 text-xs font-semibold text-indigo-200 transition-all hover:bg-indigo-400/20"
            >
              <FileText className="h-3.5 w-3.5" /> Latest manager PDF
            </button>
          )}
        </div>

        <div
          className="flex flex-col gap-3 rounded-2xl border border-indigo-400/15 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          style={{ background: 'linear-gradient(110deg, rgba(99,102,241,0.09), rgba(255,255,255,0.02))' }}
        >
          <div className="flex items-start gap-3">
            <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-200">Manager review pack</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">Open any completed audit as a formatted A4 report. From the report view, choose Download PDF in the browser print dialog.</p>
            </div>
          </div>
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-300/70">A4 · PDF-ready</span>
        </div>

        {/* ── Insight cards ───────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {CARDS.map(c => <InsightCard key={c.label} {...c} />)}
        </div>

        {/* ── Filter bar ──────────────────────────────────────────── */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by auditor or date…"
              className="w-full rounded-xl border border-white/[0.08] bg-white/[0.03] py-2.5 pl-9 pr-4 text-sm text-slate-200 placeholder-slate-600 outline-none transition-all focus:border-indigo-500/40 focus:bg-white/[0.05] focus:ring-1 focus:ring-indigo-500/20"
            />
          </div>

          {/* Status filter */}
          <div className="flex gap-1.5">
            {(['ALL', 'COMPLETED', 'FAILED', 'IN_PROGRESS'] as const).map(s => {
              const cfg = s === 'ALL' ? { color: '#94a3b8', border: 'rgba(100,116,139,0.25)', bg: 'rgba(100,116,139,0.08)', label: 'All' } : STATUS_CFG[s] ?? { color: '#94a3b8', border: 'rgba(100,116,139,0.25)', bg: 'rgba(100,116,139,0.08)', label: s };
              const active = statusFilter === s;
              return (
                <button key={s} onClick={() => setStatusFilter(s)}
                  className="rounded-lg border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide transition-all"
                  style={{ borderColor: active ? cfg.border : 'rgba(255,255,255,0.07)', background: active ? cfg.bg : 'rgba(255,255,255,0.03)', color: active ? cfg.color : '#475569' }}
                >
                  {s === 'ALL' ? 'All' : s === 'IN_PROGRESS' ? 'In Progress' : s.charAt(0) + s.slice(1).toLowerCase()}
                </button>
              );
            })}
          </div>

          {/* Date range */}
          <div className="relative" ref={filterRef}>
            <button
              onClick={() => setShowFilter(f => !f)}
              className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-xs font-semibold text-slate-400 transition-all hover:bg-white/[0.06] hover:text-slate-200"
            >
              <Calendar className="h-3.5 w-3.5" />
              {dateRange.from || dateRange.to ? `${dateRange.from || '…'} → ${dateRange.to || '…'}` : 'Date range'}
              <ChevronDown className="h-3 w-3" />
            </button>
            {showFilter && (
              <div
                className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-white/[0.1] p-5 shadow-2xl"
                style={{ background: 'rgba(8,14,28,0.98)', backdropFilter: 'blur(20px)' }}
              >
                <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Date Range</p>
                <div className="space-y-2.5">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-600">From</label>
                    <input type="date" value={dateRange.from} onChange={e => setDateRange(r => ({ ...r, from: e.target.value }))}
                      className="w-full rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-500/40" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-600">To</label>
                    <input type="date" value={dateRange.to} onChange={e => setDateRange(r => ({ ...r, to: e.target.value }))}
                      className="w-full rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs text-slate-200 outline-none focus:border-indigo-500/40" />
                  </div>
                  <button onClick={() => { setDateRange({ from: '', to: '' }); setShowFilter(false); }}
                    className="w-full rounded-xl border border-white/[0.07] bg-white/[0.04] py-2 text-[11px] font-semibold text-slate-400 transition-all hover:bg-white/[0.07] hover:text-slate-200">
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── History table ───────────────────────────────────────── */}
        {filteredHistory.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] py-20 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03]">
              <CalendarClock className="h-6 w-6 text-slate-600" />
            </div>
            <p className="text-sm font-semibold text-slate-400">No records match your filters</p>
            <button onClick={() => { setSearchQuery(''); setDateRange({ from: '', to: '' }); setStatusFilter('ALL'); }}
              className="rounded-xl border border-white/[0.08] bg-white/[0.04] px-5 py-2 text-xs font-semibold text-slate-400 transition-all hover:bg-white/[0.07] hover:text-slate-200">
              Clear filters
            </button>
          </div>
        ) : (
          <div
            className="overflow-hidden rounded-2xl border border-white/[0.07]"
            style={{ background: 'rgba(5,10,20,0.85)', backdropFilter: 'blur(20px)' }}
          >
            {/* Table head */}
            <div
              className="grid gap-4 border-b border-white/[0.06] px-5 py-3 text-[9.5px] font-bold uppercase tracking-[0.16em] text-slate-600"
              style={{ gridTemplateColumns: '1.4fr 1fr 0.8fr 0.9fr 0.9fr 0.9fr 1fr' }}
            >
              <span>Business Date</span>
              <span>Auditor</span>
              <span>Status</span>
              <span>Duration</span>
              <span>Revenue</span>
              <span>Rooms</span>
              <span className="text-right">Actions</span>
            </div>

            {/* Table rows */}
            <div className="divide-y divide-white/[0.04]">
              {filteredHistory.map((audit, idx) => {
                const isLatest = idx === 0;
                const statusCfg = STATUS_CFG[audit.status] ?? STATUS_CFG.FAILED;
                return (
                  <div
                    key={audit.id}
                    className="group grid gap-4 items-center px-5 py-3.5 transition-all hover:bg-white/[0.025]"
                    style={{ gridTemplateColumns: '1.4fr 1fr 0.8fr 0.9fr 0.9fr 0.9fr 1fr' }}
                  >
                    {/* Date */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isLatest && (
                        <span className="shrink-0 inline-flex items-center gap-1 rounded-md border border-indigo-400/25 bg-indigo-400/10 px-1.5 py-px text-[8px] font-bold uppercase tracking-wide text-indigo-300">
                          Latest
                        </span>
                      )}
                      <div>
                        <p className="text-sm font-semibold text-white leading-tight">
                          {new Date(audit.businessDate).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-600">
                          {audit.startedAt ? new Date(audit.startedAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </p>
                      </div>
                    </div>

                    {/* Auditor */}
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                        style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}>
                        {(audit.auditorName || 'S').charAt(0).toUpperCase()}
                      </div>
                      <span className="truncate text-xs font-medium text-slate-300">{audit.auditorName || 'SYSTEM'}</span>
                    </div>

                    {/* Status */}
                    <StatusBadge status={audit.status} />

                    {/* Duration */}
                    <span className="font-mono text-xs text-slate-400">{fmtDuration(audit.startedAt, audit.completedAt)}</span>

                    {/* Revenue */}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">{fmtCompact(Number(audit.totalRevenue || 0), currency)}</p>
                      <div className="mt-1">
                        <Sparkbar value={Number(audit.totalRevenue || 0)} max={maxRevenue} color={statusCfg.color} />
                      </div>
                    </div>

                    {/* Rooms */}
                    <div className="flex items-center gap-1 text-xs text-slate-400">
                      <BedDouble className="h-3 w-3 text-slate-600" />
                      {audit.roomChargesPosted ?? '—'}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => setSelectedAudit(audit)}
                        className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 transition-all hover:bg-white/[0.07] hover:text-slate-200"
                      >
                        Details
                      </button>
                      {audit.closePackage && (
                        <button
                          onClick={() => setSelectedChargesAudit(audit)}
                          className="rounded-lg border border-indigo-400/20 bg-indigo-400/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-indigo-300 transition-all hover:bg-indigo-400/[0.1]"
                        >
                          <ListTree className="h-3 w-3" />
                        </button>
                      )}
                      {audit.closePackage && (
                        <button
                          onClick={() => openManagerAuditReport(audit)}
                          title="Open manager audit report and download as PDF"
                          aria-label="Open manager audit report and download as PDF"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/20 bg-indigo-400/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-indigo-300 transition-all hover:bg-indigo-400/[0.12]"
                        >
                          <FileText className="h-3 w-3" /> PDF
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer count */}
            <div className="border-t border-white/[0.05] px-5 py-3">
              <span className="text-[11px] text-slate-600">{filteredHistory.length} of {history.length} records</span>
            </div>
          </div>
        )}
      </div>

      {/* ── Detail modal ─────────────────────────────────────────── */}
      <Dialog open={!!selectedAudit} onOpenChange={o => !o && setSelectedAudit(null)}>
        <DialogContent
          className="max-h-[90vh] overflow-y-auto border-white/[0.08] p-0 shadow-2xl sm:max-w-2xl"
          style={{ background: 'rgba(5,10,20,0.98)', backdropFilter: 'blur(28px)' }}
        >
          {selectedAudit && (
            <div className="flex flex-col">
              {/* Modal header */}
              <div
                className="relative overflow-hidden border-b border-white/[0.07] p-6"
                style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.09), rgba(5,10,20,0.95))' }}
              >
                <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full blur-3xl" style={{ background: 'rgba(99,102,241,0.15)' }} />
                <div className="relative">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl"
                        style={{ background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.25)' }}>
                        <CalendarClock className="h-5 w-5 text-indigo-300" />
                      </div>
                      <div>
                        <p className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-indigo-400/60">Audit Summary</p>
                        <h2 className="text-lg font-bold text-white">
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
                    ].map(item => (
                      <div key={item.label} className="flex items-center gap-1.5">
                        <item.icon className="h-3 w-3 text-slate-600" />
                        <span className="text-[10px] text-slate-500">{item.label}:</span>
                        <span className="text-[10px] font-semibold text-slate-300">{item.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Modal body */}
              <div className="space-y-5 p-6">
                {/* Revenue breakdown */}
                {detailRevenueRows.length > 0 && (
                  <div className="rounded-2xl border border-white/[0.07] p-5" style={{ background: 'rgba(255,255,255,0.025)' }}>
                    <div className="mb-4 flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-amber-400" />
                      <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Revenue Breakdown</h3>
                    </div>
                    <div className="space-y-3">
                      {detailRevenueRows.map(row => (
                        <div key={row.label} className="flex items-center gap-3">
                          <div className="w-32 shrink-0 text-xs font-medium text-slate-400">{row.label}</div>
                          <div className="flex-1">
                            <Sparkbar value={row.val} max={Math.max(...detailRevenueRows.map(r => r.val), 1)} color={row.accentHex} />
                          </div>
                          <div className="w-32 text-right font-mono text-xs font-semibold text-white">
                            {fmtCurrency(row.val, currency)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* KPIs */}
                {(selectedAudit.occupancy != null || selectedAudit.adr != null || selectedAudit.revpar != null) && (
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: 'Occupancy', value: selectedAudit.occupancy != null ? `${Number(selectedAudit.occupancy).toFixed(1)}%` : '—', accentHex: '#6366f1' },
                      { label: 'ADR',       value: selectedAudit.adr      != null ? fmtCurrency(Number(selectedAudit.adr), currency)      : '—', accentHex: '#f59e0b' },
                      { label: 'RevPAR',    value: selectedAudit.revpar   != null ? fmtCurrency(Number(selectedAudit.revpar), currency)    : '—', accentHex: '#10b981' },
                    ].map(kpi => (
                      <div key={kpi.label} className="rounded-2xl border p-4 text-center"
                        style={{ borderColor: `${kpi.accentHex}22`, background: `${kpi.accentHex}09` }}>
                        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">{kpi.label}</p>
                        <p className="mt-2 font-mono text-lg font-bold text-white">{kpi.value}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Exceptions */}
                {((selectedAudit.financialSnapshot?.latePostingCount || 0) > 0 || (Array.isArray(selectedAudit.exceptions) && selectedAudit.exceptions.length > 0)) && (
                  <div className="rounded-2xl border border-amber-400/15 p-5" style={{ background: 'rgba(245,158,11,0.05)' }}>
                    <div className="mb-4 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                      <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-400/70">Exceptions</h3>
                    </div>
                    <div className="space-y-3">
                      {selectedAudit.financialSnapshot?.latePostingCount > 0 && (
                        <div className="flex items-start gap-3 rounded-xl border border-amber-400/15 bg-amber-400/[0.05] p-3">
                          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                          <div>
                            <p className="text-sm font-semibold text-amber-200">{selectedAudit.financialSnapshot.latePostingCount} late postings</p>
                            <p className="mt-0.5 text-xs text-amber-400/70">Items posted to this date after the audit closed.</p>
                          </div>
                        </div>
                      )}
                      {Array.isArray(selectedAudit.exceptions) && selectedAudit.exceptions.map((ex: any, i: number) => (
                        <div key={i} className="flex items-start gap-3 rounded-xl border border-amber-400/15 bg-amber-400/[0.05] p-3">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                          <div>
                            <p className="text-sm font-semibold text-amber-200">{ex.type || 'Exception'}</p>
                            <p className="mt-0.5 text-xs text-amber-400/70">{ex.message || JSON.stringify(ex)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Acknowledgements */}
                {selectedAudit.acknowledgements?.length > 0 && (
                  <div className="rounded-2xl border border-white/[0.07] p-5" style={{ background: 'rgba(255,255,255,0.025)' }}>
                    <div className="mb-4 flex items-center gap-2">
                      <FileCheck2 className="h-4 w-4 text-indigo-400" />
                      <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Override Acknowledgements</h3>
                    </div>
                    <div className="relative ml-3 space-y-5 border-l border-white/[0.07] pb-2 pl-5">
                      {selectedAudit.acknowledgements.map((ack: any) => (
                        <div key={ack.id} className="relative">
                          <div className="absolute -left-[29px] top-1 h-3.5 w-3.5 rounded-full border-2 bg-indigo-500" style={{ borderColor: '#050a14' }} />
                          <p className="text-sm font-semibold text-white">{ack.warningType.replace(/_/g, ' ')} overridden</p>
                          <p className="mt-1.5 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-xs italic leading-relaxed text-slate-400">
                            &ldquo;{ack.reason}&rdquo;{ack.comment ? ` — ${ack.comment}` : ''}
                          </p>
                          <p className="mt-2 flex items-center gap-1 text-[10px] text-slate-600">
                            <User className="h-3 w-3" /> Acknowledged by auditor
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Footer */}
                <div className="flex justify-end gap-2 pt-2">
                  {selectedAudit.closePackage && (
                    <button
                      onClick={() => openManagerAuditReport(selectedAudit)}
                      className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/25 bg-indigo-400/10 px-5 py-2.5 text-xs font-semibold text-indigo-200 transition-all hover:bg-indigo-400/20"
                    >
                      <FileText className="h-3.5 w-3.5" /> Open manager PDF
                    </button>
                  )}
                  <button
                    onClick={() => setSelectedAudit(null)}
                    className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white transition-all hover:opacity-90 active:scale-[0.98]"
                    style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)', boxShadow: '0 0 20px rgba(99,102,241,0.3)' }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Room charges dialog ──────────────────────────────────── */}
      {selectedChargesAudit && (
        <RoomChargesDialog
          businessDate={selectedChargesAudit.businessDate}
          auditId={selectedChargesAudit.id}
          currency={selectedChargesAudit.currency || currency}
          open
          showTrigger={false}
          onOpenChange={o => { if (!o) setSelectedChargesAudit(null); }}
        />
      )}
    </div>
  );
}
