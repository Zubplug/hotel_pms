'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertOctagon,
  ArrowUpDown,
  BarChart3,
  BedDouble,
  BookOpen,
  Calendar,
  CreditCard,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Scale,
  Search,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useProperty } from '@/components/PropertyProvider';

const PAGE_BG = {
  background: 'linear-gradient(160deg, #060b18 0%, #080e1f 60%, #0a0c22 100%)',
};

type ReportCategory = 'ALL' | 'FINANCIAL' | 'OPERATIONS' | 'EXCEPTIONS';

type ReportDef = {
  title: string;
  slug: string;
  desc: string;
  category: Exclude<ReportCategory, 'ALL'>;
  Icon: React.ElementType;
  accent: string;
  glow: string;
  iconBg: string;
  borderHex: string;
  iconHex: string;
};

const REPORTS: ReportDef[] = [
  {
    title: "Manager's Flash Report",
    slug: 'managers-flash',
    desc: 'Revenue, occupancy, ADR and RevPAR overview for the business date.',
    category: 'FINANCIAL',
    Icon: BarChart3,
    accent: 'border-indigo-400/25',
    glow: 'rgba(99,102,241,0.14)',
    iconBg: 'rgba(99,102,241,0.15)',
    borderHex: 'rgba(129,140,248,0.32)',
    iconHex: '#a5b4fc',
  },
  {
    title: 'Detailed Revenue Report',
    slug: 'detailed-revenue',
    desc: 'Breakdown of revenue by department, charge code and room type.',
    category: 'FINANCIAL',
    Icon: FileSpreadsheet,
    accent: 'border-emerald-400/25',
    glow: 'rgba(16,185,129,0.12)',
    iconBg: 'rgba(16,185,129,0.15)',
    borderHex: 'rgba(52,211,153,0.32)',
    iconHex: '#6ee7b7',
  },
  {
    title: 'Trial Balance',
    slug: 'trial-balance',
    desc: 'Accounting trial balance: debits, credits and ledger integrity check.',
    category: 'FINANCIAL',
    Icon: Scale,
    accent: 'border-violet-400/25',
    glow: 'rgba(139,92,246,0.12)',
    iconBg: 'rgba(139,92,246,0.15)',
    borderHex: 'rgba(167,139,250,0.32)',
    iconHex: '#c4b5fd',
  },
  {
    title: 'Cashier Shift Summary',
    slug: 'cashier-summary',
    desc: 'Consolidated view of all shift drops, settlements and cash variances.',
    category: 'EXCEPTIONS',
    Icon: CreditCard,
    accent: 'border-amber-400/25',
    glow: 'rgba(245,158,11,0.12)',
    iconBg: 'rgba(245,158,11,0.15)',
    borderHex: 'rgba(251,191,36,0.32)',
    iconHex: '#fcd34d',
  },
  {
    title: 'In-House Guest List',
    slug: 'in-house-guests',
    desc: 'Full roster of all guests currently checked in with folio balances.',
    category: 'OPERATIONS',
    Icon: Users,
    accent: 'border-rose-400/25',
    glow: 'rgba(244,63,94,0.12)',
    iconBg: 'rgba(244,63,94,0.15)',
    borderHex: 'rgba(251,113,133,0.32)',
    iconHex: '#fda4af',
  },
  {
    title: 'Departures & Arrivals',
    slug: 'departures-arrivals',
    desc: 'Expected check-outs and check-ins for the upcoming business day.',
    category: 'OPERATIONS',
    Icon: ArrowUpDown,
    accent: 'border-purple-400/25',
    glow: 'rgba(168,85,247,0.12)',
    iconBg: 'rgba(168,85,247,0.15)',
    borderHex: 'rgba(192,132,252,0.32)',
    iconHex: '#d8b4fe',
  },
  {
    title: 'Payment Reconciliation',
    slug: 'payment-reconciliation',
    desc: 'All payments and refunds grouped by method for the business date.',
    category: 'FINANCIAL',
    Icon: CreditCard,
    accent: 'border-teal-400/25',
    glow: 'rgba(20,184,166,0.12)',
    iconBg: 'rgba(20,184,166,0.15)',
    borderHex: 'rgba(45,212,191,0.32)',
    iconHex: '#5eead4',
  },
  {
    title: 'Transaction Journal',
    slug: 'transaction-journal',
    desc: 'Chronological ledger of all charge postings and financial entries.',
    category: 'FINANCIAL',
    Icon: BookOpen,
    accent: 'border-sky-400/25',
    glow: 'rgba(14,165,233,0.12)',
    iconBg: 'rgba(14,165,233,0.15)',
    borderHex: 'rgba(56,189,248,0.32)',
    iconHex: '#7dd3fc',
  },
  {
    title: 'Exceptions Report',
    slug: 'exceptions-report',
    desc: 'Voids, manual refunds, complimentaries and rate discounts.',
    category: 'EXCEPTIONS',
    Icon: AlertOctagon,
    accent: 'border-red-400/25',
    glow: 'rgba(239,68,68,0.12)',
    iconBg: 'rgba(239,68,68,0.15)',
    borderHex: 'rgba(248,113,113,0.32)',
    iconHex: '#fca5a5',
  },
  {
    title: 'POS Reconciliation',
    slug: 'pos-reconciliation',
    desc: 'Point-of-sale totals, variances and room-charge transfer summary.',
    category: 'EXCEPTIONS',
    Icon: ShoppingBag,
    accent: 'border-orange-400/25',
    glow: 'rgba(249,115,22,0.12)',
    iconBg: 'rgba(249,115,22,0.15)',
    borderHex: 'rgba(251,146,60,0.32)',
    iconHex: '#fdba74',
  },
  {
    title: 'Guest Folio Postings',
    slug: 'room-charge-detail',
    desc: 'All ancillary charges posted to guest folios from POS and services.',
    category: 'OPERATIONS',
    Icon: BedDouble,
    accent: 'border-cyan-400/25',
    glow: 'rgba(6,182,212,0.12)',
    iconBg: 'rgba(6,182,212,0.15)',
    borderHex: 'rgba(34,211,238,0.32)',
    iconHex: '#67e8f9',
  },
];

const CATEGORIES: { id: ReportCategory; label: string }[] = [
  { id: 'ALL', label: 'All Reports' },
  { id: 'FINANCIAL', label: 'Financial' },
  { id: 'OPERATIONS', label: 'Operations' },
  { id: 'EXCEPTIONS', label: 'Exceptions & Control' },
];

export default function ReportsGeneratorPage({ managerMode = false }: { managerMode?: boolean }) {
  const { propertyId } = useProperty();
  const pathname = usePathname();
  const router = useRouter();
  const [businessDate, setBusinessDate] = useState<string>('');
  const [activeBusinessDate, setActiveBusinessDate] = useState<string>('');
  const [dateError, setDateError] = useState<string | null>(null);
  const [category, setCategory] = useState<ReportCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);

  useEffect(() => {
    if (!propertyId) return;
    fetch(`/api/v1/night-audit/status?propertyId=${propertyId}`)
      .then((r) => r.json())
      .then((res) => {
        const trend = res.data?.analytics?.trend;
        const resolved =
          Array.isArray(trend) && trend.length > 0
            ? String(trend[trend.length - 1].businessDate).slice(0, 10)
            : res.data?.businessDate
              ? String(res.data.businessDate).slice(0, 10)
              : new Date().toISOString().slice(0, 10);
        setBusinessDate(resolved);
        setActiveBusinessDate(resolved);
      })
      .catch(() => {
        const fallback = new Date().toISOString().slice(0, 10);
        setBusinessDate(fallback);
        setActiveBusinessDate(fallback);
      });
  }, [propertyId]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return REPORTS.filter((report) => {
      if (category !== 'ALL' && report.category !== category) return false;
      if (!q) return true;
      return (
        report.title.toLowerCase().includes(q) ||
        report.desc.toLowerCase().includes(q) ||
        report.slug.toLowerCase().includes(q)
      );
    });
  }, [category, searchQuery]);

  const openReport = (slug: string) => {
    if (!businessDate) {
      const msg = 'Select a business date before opening a printable audit report.';
      setDateError(msg);
      toast.error(msg);
      return;
    }
    setDateError(null);
    const base = pathname.includes('/cash-management')
      ? '/cash-management/night-audit/reports/print'
      : managerMode
        ? '/management/night-audit/reports/print'
        : '/night-audit/reports/print';
    router.push(`${base}/${slug}?propertyId=${propertyId}&businessDate=${businessDate}`);
  };

  const reconciliationHref = managerMode
    ? '/management/night-audit/reconciliation'
    : '/night-audit/reconciliation';

  return (
    <div className="min-h-full px-4 pb-16 pt-6 sm:px-6 sm:pt-8 md:px-8" style={PAGE_BG}>
      <div className="mx-auto max-w-[1540px] space-y-6">
        {/* ── Header ── */}
        <header className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-indigo-400/80">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
              Night Audit / Insights
            </div>
            <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              <span
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-indigo-400/25"
                style={{
                  background: 'linear-gradient(135deg,rgba(99,102,241,0.2),rgba(124,58,237,0.15))',
                  boxShadow: '0 0 24px rgba(99,102,241,0.2)',
                }}
              >
                <FileText className="h-5 w-5 text-indigo-300" />
              </span>
              Audit Reports
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              Generate, view and print the standardized night-audit report pack for any business date.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeBusinessDate && businessDate !== activeBusinessDate && (
              <button
                type="button"
                onClick={() => {
                  setBusinessDate(activeBusinessDate);
                  setDateError(null);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
              >
                <Calendar className="h-3.5 w-3.5 text-indigo-400" />
                Active Date ({activeBusinessDate})
              </button>
            )}
            <input
              type="date"
              value={businessDate}
              onChange={(e) => {
                setBusinessDate(e.target.value);
                setDateError(null);
              }}
              className="h-10 rounded-xl border border-white/[0.08] bg-[#0b1326] px-3 text-sm font-medium text-slate-200 outline-none focus:border-indigo-400/50"
            />
            {!pathname.includes('/cash-management') && (
              <Link
                href={reconciliationHref}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-indigo-400/30 bg-indigo-400/10 px-4 text-sm font-semibold text-indigo-300 transition-all hover:bg-indigo-400/20 hover:text-indigo-200"
              >
                <Scale className="h-4 w-4" />
                Reconciliation
              </Link>
            )}
          </div>
        </header>

        {dateError && (
          <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200">
            {dateError}
          </div>
        )}

        {/* ── Filter & Info Strip ── */}
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'border border-indigo-400/30 bg-indigo-500/15 text-indigo-200'
                      : 'border border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search report packs..."
              className="w-full rounded-xl border border-white/[0.08] bg-[#04070f] py-2 pl-10 pr-4 text-xs text-white outline-none placeholder:text-slate-500 focus:border-indigo-400/50"
            />
          </div>
        </div>

        {/* ── Info banner ── */}
        <div
          className="flex items-start gap-3 rounded-2xl border border-indigo-400/15 px-5 py-3.5 text-xs sm:text-sm"
          style={{ background: 'rgba(99,102,241,0.06)' }}
        >
          <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400/80" />
          <div>
            <p className="font-semibold text-indigo-200">Night audit printable report pack</p>
            <p className="mt-0.5 text-slate-400">
              Select any card below to inspect and print the verified snapshot for{' '}
              <span className="font-mono text-indigo-300">{businessDate || 'selected date'}</span>.
            </p>
          </div>
        </div>

        {/* ── Report cards grid ── */}
        {filteredReports.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-6 py-12 text-center text-sm text-slate-400">
            No audit reports match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredReports.map((report) => {
              const { Icon } = report;
              const isHovered = hoveredSlug === report.slug;
              return (
                <button
                  key={report.slug}
                  type="button"
                  className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-[20px] border text-left transition-all duration-200 ${report.accent} ${
                    isHovered ? '-translate-y-0.5 shadow-2xl ring-1 ring-white/[0.12]' : ''
                  }`}
                  style={{
                    background: isHovered ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.025)',
                    boxShadow: isHovered ? `0 8px 40px ${report.glow}` : 'none',
                  }}
                  onMouseEnter={() => setHoveredSlug(report.slug)}
                  onMouseLeave={() => setHoveredSlug(null)}
                  onClick={() => openReport(report.slug)}
                >
                  <div className="flex items-start justify-between px-5 pt-5">
                    <span
                      className="flex h-11 w-11 items-center justify-center rounded-2xl border transition-all duration-200"
                      style={{
                        background: report.iconBg,
                        borderColor: report.borderHex,
                        boxShadow: isHovered ? `0 0 20px ${report.glow}` : 'none',
                      }}
                    >
                      <Icon className="h-5 w-5" style={{ color: report.iconHex }} />
                    </span>
                    <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      {report.category}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
                    <h3 className="text-sm font-bold text-white">{report.title}</h3>
                    <p className="mt-1.5 flex-1 text-xs leading-relaxed text-slate-400">
                      {report.desc}
                    </p>
                  </div>

                  <div className="flex w-full items-center justify-between border-t border-white/[0.05] px-5 py-3">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                      {businessDate || '—'}
                    </span>
                    <span className="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition-all group-hover:border-indigo-400/30 group-hover:bg-indigo-400/10 group-hover:text-indigo-200">
                      <FileText className="h-3 w-3" /> View
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
