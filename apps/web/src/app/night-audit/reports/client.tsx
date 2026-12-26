'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertOctagon, ArrowUpDown, BarChart3, BedDouble, BookOpen, Calendar,
  CreditCard, FileSpreadsheet, FileText, RefreshCw, Scale, Search,
  ShoppingBag, Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useProperty } from '@/components/PropertyProvider';
import { cn } from '@/lib/utils';

type ReportCategory = 'ALL' | 'FINANCIAL' | 'OPERATIONS' | 'EXCEPTIONS';

type ReportDef = {
  title: string;
  slug: string;
  desc: string;
  category: Exclude<ReportCategory, 'ALL'>;
  Icon: React.ElementType;
  iconClass: string;
};

const REPORTS: ReportDef[] = [
  { title: "Manager's Flash Report", slug: 'managers-flash', desc: 'Revenue, occupancy, ADR and RevPAR overview for the business date.', category: 'FINANCIAL', Icon: BarChart3, iconClass: 'border-indigo-200 bg-indigo-50 text-indigo-600' },
  { title: 'Detailed Revenue Report', slug: 'detailed-revenue', desc: 'Breakdown of revenue by department, charge code and room type.', category: 'FINANCIAL', Icon: FileSpreadsheet, iconClass: 'border-emerald-200 bg-emerald-50 text-emerald-600' },
  { title: 'Trial Balance', slug: 'trial-balance', desc: 'Accounting trial balance: debits, credits and ledger integrity check.', category: 'FINANCIAL', Icon: Scale, iconClass: 'border-violet-200 bg-violet-50 text-violet-600' },
  { title: 'Cashier Shift Summary', slug: 'cashier-summary', desc: 'Consolidated view of all shift drops, settlements and cash variances.', category: 'EXCEPTIONS', Icon: CreditCard, iconClass: 'border-amber-200 bg-amber-50 text-amber-700' },
  { title: 'In-House Guest List', slug: 'in-house-guests', desc: 'Full roster of all guests currently checked in with folio balances.', category: 'OPERATIONS', Icon: Users, iconClass: 'border-rose-200 bg-rose-50 text-rose-600' },
  { title: 'Departures & Arrivals', slug: 'departures-arrivals', desc: 'Expected check-outs and check-ins for the upcoming business day.', category: 'OPERATIONS', Icon: ArrowUpDown, iconClass: 'border-purple-200 bg-purple-50 text-purple-600' },
  { title: 'Payment Reconciliation', slug: 'payment-reconciliation', desc: 'All payments and refunds grouped by method for the business date.', category: 'FINANCIAL', Icon: CreditCard, iconClass: 'border-teal-200 bg-teal-50 text-teal-700' },
  { title: 'Transaction Journal', slug: 'transaction-journal', desc: 'Chronological ledger of all charge postings and financial entries.', category: 'FINANCIAL', Icon: BookOpen, iconClass: 'border-sky-200 bg-sky-50 text-sky-600' },
  { title: 'Exceptions Report', slug: 'exceptions-report', desc: 'Voids, manual refunds, complimentaries and rate discounts.', category: 'EXCEPTIONS', Icon: AlertOctagon, iconClass: 'border-red-200 bg-red-50 text-red-600' },
  { title: 'POS Reconciliation', slug: 'pos-reconciliation', desc: 'Point-of-sale totals, variances and room-charge transfer summary.', category: 'EXCEPTIONS', Icon: ShoppingBag, iconClass: 'border-orange-200 bg-orange-50 text-orange-600' },
  { title: 'Guest Folio Postings', slug: 'room-charge-detail', desc: 'All ancillary charges posted to guest folios from POS and services.', category: 'OPERATIONS', Icon: BedDouble, iconClass: 'border-cyan-200 bg-cyan-50 text-cyan-700' },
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
    const base = managerMode ? '/management/night-audit/reports/print' : '/night-audit/reports/print';
    router.push(`${base}/${slug}?propertyId=${propertyId}&businessDate=${businessDate}`);
  };

  const reconciliationHref = managerMode ? '/management/night-audit/reconciliation' : '/night-audit/reconciliation';

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 pb-16 pt-6 sm:px-6 md:px-8">
      <div className="mx-auto max-w-[1480px] space-y-5">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              Night Audit · Insights
            </p>
            <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600">
                <FileText className="h-5 w-5" />
              </span>
              Audit Reports
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-500">
              Generate, review and print the standardized night-audit report pack for any business date.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeBusinessDate && businessDate !== activeBusinessDate && (
              <button
                type="button"
                onClick={() => { setBusinessDate(activeBusinessDate); setDateError(null); }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
              >
                <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                Active Date ({activeBusinessDate})
              </button>
            )}
            <input
              type="date"
              value={businessDate}
              onChange={(e) => { setBusinessDate(e.target.value); setDateError(null); }}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 shadow-xs outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
            {!pathname.includes('/cash-management') && (
              <Link
                href={reconciliationHref}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
              >
                <Scale className="h-4 w-4" />
                Reconciliation
              </Link>
            )}
          </div>
        </header>

        {dateError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            {dateError}
          </div>
        )}

        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-xs lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={cn(
                    'rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors',
                    active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                  )}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search report packs..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-4 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 px-4 py-3 text-xs">
          <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
          <div>
            <p className="font-semibold text-indigo-950">Night audit printable report pack</p>
            <p className="mt-0.5 text-indigo-900/80">
              Select any card below to inspect and print the verified snapshot for{' '}
              <span className="font-mono font-semibold">{businessDate || 'selected date'}</span>.
            </p>
          </div>
        </div>

        {filteredReports.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500 shadow-xs">
            No audit reports match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredReports.map((report) => {
              const { Icon } = report;
              return (
                <button
                  key={report.slug}
                  type="button"
                  onClick={() => openReport(report.slug)}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/85 bg-white text-left shadow-xs transition-all hover:border-slate-300 hover:shadow-md"
                >
                  <div className="flex items-start justify-between px-5 pt-5">
                    <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl border', report.iconClass)}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">
                      {report.category}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col px-5 pb-4 pt-4">
                    <h3 className="text-sm font-semibold text-slate-900">{report.title}</h3>
                    <p className="mt-1.5 flex-1 text-xs leading-relaxed text-slate-500">{report.desc}</p>
                  </div>

                  <div className="flex w-full items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-3">
                    <span className="font-mono text-[10.5px] font-medium tabular-nums text-slate-500">
                      {businessDate || '—'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors group-hover:border-slate-900 group-hover:bg-slate-900 group-hover:text-white">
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
