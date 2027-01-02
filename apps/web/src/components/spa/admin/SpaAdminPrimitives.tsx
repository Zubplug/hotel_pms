'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export function SpaPageHeader({
  eyebrow,
  title,
  description,
  badges,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 flex-1 space-y-1">
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d894a3] break-words">
            {eyebrow}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="break-words text-xl font-semibold tracking-tight text-white sm:text-2xl">
            {title}
          </h1>
          {badges}
        </div>
        {description && (
          <p className="max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-[13px]">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}

export type SpaKpiTone = 'neutral' | 'teal' | 'rose' | 'gold' | 'sky' | 'amber';

const KPI_TONE: Record<SpaKpiTone, { iconBg: string; iconText: string; hoverBorder: string; dot: string }> = {
  neutral: {
    iconBg: 'bg-white/[0.05] border-white/[0.08]',
    iconText: 'text-slate-200',
    hoverBorder: 'hover:border-white/[0.16]',
    dot: 'bg-slate-400',
  },
  teal: {
    iconBg: 'bg-teal-500/10 border-teal-400/20',
    iconText: 'text-teal-300',
    hoverBorder: 'hover:border-teal-400/35',
    dot: 'bg-teal-400',
  },
  rose: {
    iconBg: 'bg-[#d894a3]/10 border-[#d894a3]/25',
    iconText: 'text-[#e5aeb9]',
    hoverBorder: 'hover:border-[#d894a3]/40',
    dot: 'bg-[#d894a3]',
  },
  gold: {
    iconBg: 'bg-[#d4a853]/10 border-[#d4a853]/25',
    iconText: 'text-[#e5c177]',
    hoverBorder: 'hover:border-[#d4a853]/40',
    dot: 'bg-[#d4a853]',
  },
  sky: {
    iconBg: 'bg-sky-500/10 border-sky-400/20',
    iconText: 'text-sky-300',
    hoverBorder: 'hover:border-sky-400/35',
    dot: 'bg-sky-400',
  },
  amber: {
    iconBg: 'bg-amber-500/10 border-amber-400/20',
    iconText: 'text-amber-300',
    hoverBorder: 'hover:border-amber-400/35',
    dot: 'bg-amber-400',
  },
};

export function SpaKpiCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = 'neutral',
  href,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: SpaKpiTone;
  href?: string;
}) {
  const styles = KPI_TONE[tone];
  const content = (
    <div
      className={cn(
        'group relative flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 transition-all duration-200 sm:p-5',
        href && [styles.hoverBorder, 'hover:bg-[#0f1b2d] hover:-translate-y-[1px]'],
      )}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <span className="min-w-0 break-words text-[11px] font-medium tracking-wide text-slate-400">
          {label}
        </span>
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border',
            styles.iconBg,
            styles.iconText,
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-3 min-w-0">
        <div className="flex min-w-0 items-baseline justify-between gap-2">
          <p className="min-w-0 break-words text-xl font-semibold tracking-tight text-white tabular-nums sm:text-2xl">
            {value}
          </p>
          {href && (
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-600 transition group-hover:text-slate-300" />
          )}
        </div>
        {sublabel && (
          <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-slate-400">
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', styles.dot)} />
            <span className="min-w-0 truncate">{sublabel}</span>
          </p>
        )}
      </div>
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d894a3]/50 rounded-2xl">
        {content}
      </Link>
    );
  }
  return content;
}

export function SpaSectionCard({
  title,
  subtitle,
  icon: Icon,
  action,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 sm:p-5',
        className,
      )}
    >
      <div className="mb-4 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-white">
            {Icon && <Icon className="h-4 w-4 shrink-0 text-[#d894a3]" />}
            <span className="min-w-0 break-words">{title}</span>
          </h2>
          {subtitle && (
            <p className="mt-1 break-words text-xs text-slate-400 sm:mt-0.5 sm:text-[11px]">{subtitle}</p>
          )}
        </div>
        {action && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end">{action}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function SpaEmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-[#08111e]/70 text-center',
        compact ? 'px-4 py-6' : 'px-6 py-10',
      )}
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.04] text-slate-400">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-2.5 text-xs font-semibold text-slate-200">{title}</p>
      {description && (
        <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-slate-500">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function SpaDashboardSkeleton() {
  return (
    <div data-spa-loading="true" aria-busy="true" className="space-y-6 animate-pulse">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="h-3 w-28 rounded bg-white/[0.06]" />
          <div className="h-7 w-64 rounded-lg bg-white/[0.08]" />
          <div className="h-3.5 w-80 max-w-full rounded bg-white/[0.05]" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-28 rounded-xl bg-white/[0.07]" />
          <div className="h-9 w-28 rounded-xl bg-white/[0.07]" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-28 rounded-2xl border border-white/[0.06] bg-[#0c1624] p-4">
            <div className="flex justify-between">
              <div className="h-3 w-24 rounded bg-white/[0.06]" />
              <div className="h-8 w-8 rounded-xl bg-white/[0.06]" />
            </div>
            <div className="mt-4 h-7 w-28 rounded bg-white/[0.08]" />
            <div className="mt-2 h-2.5 w-32 rounded bg-white/[0.05]" />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-72 rounded-2xl border border-white/[0.06] bg-[#0c1624] lg:col-span-2" />
        <div className="h-72 rounded-2xl border border-white/[0.06] bg-[#0c1624]" />
      </div>
    </div>
  );
}

/** Shared design-system tokens for secondary Spa Admin sub-pages. */
export const spaInputClass =
  'w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 transition focus:border-[#d894a3]/50 focus:outline-none focus:ring-1 focus:ring-[#d894a3]/30 sm:text-sm';

export const spaSelectClass =
  'rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-xs text-slate-100 transition focus:border-[#d894a3]/50 focus:outline-none focus:ring-1 focus:ring-[#d894a3]/30 sm:text-sm';

export const spaPrimaryBtnClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-3.5 py-2 text-xs font-semibold text-[#15080d] shadow-sm transition hover:brightness-105 disabled:opacity-50 sm:text-sm';

export const spaSecondaryBtnClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-white/[0.18] hover:bg-white/[0.08] disabled:opacity-50 sm:text-sm';

export const spaGoldBtnClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#d4a853] px-3.5 py-2 text-xs font-semibold text-[#140f05] transition hover:bg-[#e0b96a] disabled:opacity-50 sm:text-sm';

export const spaTableWrapClass =
  'overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#0c1624]';

export const spaTableHeadClass =
  'border-b border-white/[0.07] bg-[#08111e]/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400';

export const spaCardClass =
  'min-w-0 rounded-2xl border border-white/[0.07] bg-[#0c1624]';
