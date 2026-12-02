import React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export type FrontDeskTone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'violet' | 'slate';

const TONE_ICON_STYLES: Record<FrontDeskTone, string> = {
  indigo: 'border-indigo-400/25 bg-indigo-500/12 text-indigo-300',
  emerald: 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300',
  amber: 'border-amber-400/25 bg-amber-500/12 text-amber-300',
  rose: 'border-rose-400/25 bg-rose-500/12 text-rose-300',
  cyan: 'border-cyan-400/25 bg-cyan-500/12 text-cyan-300',
  violet: 'border-violet-400/25 bg-violet-500/12 text-violet-300',
  slate: 'border-white/10 bg-white/[0.06] text-slate-300',
};

const TONE_TOP_GLOW: Record<FrontDeskTone, string> = {
  indigo: 'from-indigo-400/55 via-indigo-400/10 to-transparent',
  emerald: 'from-emerald-400/55 via-emerald-400/10 to-transparent',
  amber: 'from-amber-400/55 via-amber-400/10 to-transparent',
  rose: 'from-rose-400/55 via-rose-400/10 to-transparent',
  cyan: 'from-cyan-400/55 via-cyan-400/10 to-transparent',
  violet: 'from-violet-400/55 via-violet-400/10 to-transparent',
  slate: 'from-white/25 via-white/5 to-transparent',
};

const STATUS_META: Record<string, { label: string; dot: string; classes: string }> = {
  AVAILABLE: {
    label: 'Available',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  READY: {
    label: 'Ready',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  CLEAN: {
    label: 'Clean',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  INSPECTED: {
    label: 'Inspected',
    dot: 'bg-cyan-400',
    classes: 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200',
  },
  OCCUPIED: {
    label: 'Occupied',
    dot: 'bg-indigo-400',
    classes: 'border-indigo-400/25 bg-indigo-500/10 text-indigo-200',
  },
  CHECKED_IN: {
    label: 'Checked In',
    dot: 'bg-indigo-400',
    classes: 'border-indigo-400/25 bg-indigo-500/10 text-indigo-200',
  },
  CONFIRMED: {
    label: 'Confirmed',
    dot: 'bg-sky-400',
    classes: 'border-sky-400/25 bg-sky-500/10 text-sky-200',
  },
  RESERVED: {
    label: 'Reserved',
    dot: 'bg-violet-400',
    classes: 'border-violet-400/25 bg-violet-500/10 text-violet-200',
  },
  CHECKED_OUT: {
    label: 'Checked Out',
    dot: 'bg-slate-400',
    classes: 'border-white/15 bg-white/[0.06] text-slate-300',
  },
  DIRTY: {
    label: 'Dirty',
    dot: 'bg-amber-400',
    classes: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  },
  CLEANING: {
    label: 'Cleaning',
    dot: 'bg-sky-400',
    classes: 'border-sky-400/25 bg-sky-500/10 text-sky-200',
  },
  PENDING: {
    label: 'Pending',
    dot: 'bg-amber-400',
    classes: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  },
  OUT_OF_ORDER: {
    label: 'Out of Order',
    dot: 'bg-rose-400',
    classes: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  MAINTENANCE: {
    label: 'Maintenance',
    dot: 'bg-rose-400',
    classes: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  CANCELLED: {
    label: 'Cancelled',
    dot: 'bg-rose-400',
    classes: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  NO_SHOW: {
    label: 'No Show',
    dot: 'bg-rose-400',
    classes: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  PAID: {
    label: 'Paid',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  OPEN: {
    label: 'Open',
    dot: 'bg-indigo-400',
    classes: 'border-indigo-400/25 bg-indigo-500/10 text-indigo-200',
  },
  CLOSED: {
    label: 'Closed',
    dot: 'bg-slate-400',
    classes: 'border-white/15 bg-white/[0.06] text-slate-300',
  },
};

export function FrontDeskHeroHeader({
  eyebrow,
  title,
  description,
  pulseTone = 'indigo',
  statusBadge,
  metaStrip,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  pulseTone?: FrontDeskTone;
  statusBadge?: React.ReactNode;
  metaStrip?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const pulseDot =
    pulseTone === 'emerald'
      ? 'bg-emerald-400 shadow-[0_0_0_4px_rgba(52,211,153,0.14)]'
      : pulseTone === 'amber'
      ? 'bg-amber-400 shadow-[0_0_0_4px_rgba(251,191,36,0.14)]'
      : pulseTone === 'rose'
      ? 'bg-rose-400 shadow-[0_0_0_4px_rgba(251,113,133,0.14)]'
      : pulseTone === 'cyan'
      ? 'bg-cyan-400 shadow-[0_0_0_4px_rgba(34,211,238,0.14)]'
      : 'bg-indigo-400 shadow-[0_0_0_4px_rgba(129,140,248,0.14)]';

  return (
    <header className="relative overflow-hidden border-b border-white/[0.07] bg-[#070c1a]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_0%,rgba(99,102,241,0.16),transparent_36%),radial-gradient(circle_at_10%_0%,rgba(16,185,129,0.12),transparent_34%)]" />
      <div className="relative mx-auto flex max-w-[1520px] flex-col gap-5 px-4 py-6 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-300">
              <span className={cn('h-1.5 w-1.5 rounded-full', pulseDot)} />
              {eyebrow}
            </span>
            {statusBadge}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-[32px] sm:leading-tight">
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">{description}</p>
          {metaStrip && <div className="mt-4 flex flex-wrap items-center gap-2.5">{metaStrip}</div>}
        </div>
        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>
        )}
      </div>
    </header>
  );
}

export function FrontDeskMetricTile({
  label,
  value,
  helper,
  icon,
  tone = 'indigo',
  badge,
  href,
}: {
  label: string;
  value: React.ReactNode;
  helper?: string;
  icon: React.ReactNode;
  tone?: FrontDeskTone;
  badge?: React.ReactNode;
  href?: string;
}) {
  const card = (
    <div
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c1426]/90 p-5 shadow-[0_14px_34px_rgba(2,6,23,0.4)] transition duration-200',
        href && 'hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-[#101a30]'
      )}
    >
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r',
          TONE_TOP_GLOW[tone]
        )}
      />
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
            TONE_ICON_STYLES[tone]
          )}
        >
          {icon}
        </span>
        {badge}
      </div>
      <div className="mt-4 min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
          {label}
        </p>
        <p className="mt-1.5 text-2xl font-black tracking-tight text-white tabular-nums">
          {value}
        </p>
        {helper && <p className="mt-1.5 truncate text-xs text-slate-500">{helper}</p>}
      </div>
    </div>
  );

  return href ? <Link href={href} className="block">{card}</Link> : card;
}

export function FrontDeskPanel({
  title,
  subtitle,
  eyebrow,
  icon,
  tone = 'indigo',
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  icon?: React.ReactNode;
  tone?: FrontDeskTone;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b1324]/92 shadow-[0_18px_46px_rgba(2,6,23,0.42)]',
        className
      )}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.02] px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {icon && (
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                  TONE_ICON_STYLES[tone]
                )}
              >
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {eyebrow && (
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-300">
                  {eyebrow}
                </p>
              )}
              {title && (
                <h2 className="truncate text-sm font-semibold text-white sm:text-base">
                  {title}
                </h2>
              )}
              {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
            </div>
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function FrontDeskStatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  const normalized = status.toUpperCase();
  const meta = STATUS_META[normalized] ?? {
    label: status.replace(/_/g, ' '),
    dot: 'bg-slate-400',
    classes: 'border-white/10 bg-white/[0.06] text-slate-300',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide',
        meta.classes,
        className
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} />
      {label ?? meta.label}
    </span>
  );
}

export function FrontDeskEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] text-slate-400">
        {icon}
      </div>
      <p className="text-sm font-semibold text-slate-200">{title}</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
