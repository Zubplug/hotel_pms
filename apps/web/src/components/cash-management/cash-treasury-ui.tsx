import React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export type TreasuryTone = 'gold' | 'emerald' | 'indigo' | 'amber' | 'rose' | 'violet' | 'cyan' | 'slate';

const TONE_ICON_STYLES: Record<TreasuryTone, string> = {
  gold: 'border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#F3DDA8]',
  emerald: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
  indigo: 'border-[#E5C17B]/25 bg-[#E5C17B]/10 text-[#E5C17B]',
  amber: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
  rose: 'border-rose-400/25 bg-rose-500/10 text-rose-300',
  violet: 'border-violet-400/25 bg-violet-500/10 text-violet-300',
  cyan: 'border-sky-400/25 bg-sky-500/10 text-sky-300',
  slate: 'border-white/12 bg-white/[0.05] text-zinc-300',
};

const TONE_GLOW_STYLES: Record<TreasuryTone, string> = {
  gold: 'from-[#E5C17B]/75 via-[#E5C17B]/20 to-transparent',
  emerald: 'from-emerald-400/65 via-emerald-400/15 to-transparent',
  indigo: 'from-[#E5C17B]/65 via-[#E5C17B]/15 to-transparent',
  amber: 'from-amber-400/65 via-amber-400/15 to-transparent',
  rose: 'from-rose-400/65 via-rose-400/15 to-transparent',
  violet: 'from-violet-400/65 via-violet-400/15 to-transparent',
  cyan: 'from-sky-400/65 via-sky-400/15 to-transparent',
  slate: 'from-white/30 via-white/10 to-transparent',
};

const STATUS_META: Record<string, { label: string; dot: string; classes: string }> = {
  PENDING: {
    label: 'Pending',
    dot: 'bg-amber-400',
    classes: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  },
  PENDING_RECEIPT: {
    label: 'Pending Receipt',
    dot: 'bg-amber-400',
    classes: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  },
  IN_TRANSIT: {
    label: 'In Transit',
    dot: 'bg-sky-400',
    classes: 'border-sky-400/25 bg-sky-500/10 text-sky-200',
  },
  SUBMITTED: {
    label: 'Submitted',
    dot: 'bg-sky-400',
    classes: 'border-sky-400/25 bg-sky-500/10 text-sky-200',
  },
  UNDER_REVIEW: {
    label: 'Under Review',
    dot: 'bg-violet-400',
    classes: 'border-violet-400/25 bg-violet-500/10 text-violet-200',
  },
  COMPLETED: {
    label: 'Completed',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  RECEIVED: {
    label: 'Received',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  VERIFIED: {
    label: 'Verified',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  DEPOSITED: {
    label: 'Deposited',
    dot: 'bg-[#E5C17B]',
    classes: 'border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#F3DDA8]',
  },
  APPROVED: {
    label: 'Approved',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  APPROVED_WITH_VARIANCE: {
    label: 'Approved w/ Variance',
    dot: 'bg-amber-400',
    classes: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  },
  PAID: {
    label: 'Paid',
    dot: 'bg-emerald-400',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  },
  EXCEPTION: {
    label: 'Exception',
    dot: 'bg-rose-400',
    classes: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  RETURNED: {
    label: 'Returned',
    dot: 'bg-rose-400',
    classes: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  REJECTED: {
    label: 'Rejected',
    dot: 'bg-rose-400',
    classes: 'border-rose-400/30 bg-rose-500/15 text-rose-200',
  },
  OPEN: {
    label: 'Open',
    dot: 'bg-[#E5C17B]',
    classes: 'border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#F3DDA8]',
  },
  VOID: {
    label: 'Voided',
    dot: 'bg-slate-400',
    classes: 'border-white/10 bg-white/[0.05] text-slate-400',
  },
};

export function formatTreasuryMoney(
  value: number | string | null | undefined,
  currency = 'NGN',
  fractionDigits = 2
): string {
  const numeric = Number(value || 0);
  if (currency === 'NGN') {
    return `₦${numeric.toLocaleString('en-NG', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    })}`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(numeric);
}

export function CashHeroHeader({
  eyebrow,
  title,
  description,
  pulseTone = 'emerald',
  statusBadge,
  metaStrip,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  pulseTone?: TreasuryTone;
  statusBadge?: React.ReactNode;
  metaStrip?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const pulseDot =
    pulseTone === 'amber'
      ? 'bg-amber-400 shadow-[0_0_0_4px_rgba(251,191,36,0.14)]'
      : pulseTone === 'rose'
      ? 'bg-rose-400 shadow-[0_0_0_4px_rgba(251,113,133,0.14)]'
      : pulseTone === 'indigo' || pulseTone === 'gold'
      ? 'bg-[#E5C17B] shadow-[0_0_0_4px_rgba(229,193,123,0.16)]'
      : 'bg-emerald-400 shadow-[0_0_0_4px_rgba(52,211,153,0.14)]';

  return (
    <header className="relative overflow-hidden border-b border-white/[0.08] bg-[#09090B]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_0%,rgba(229,193,123,0.12),transparent_38%),radial-gradient(circle_at_12%_0%,rgba(52,211,153,0.08),transparent_36%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#E5C17B]/45 to-transparent" />
      <div className="relative mx-auto flex max-w-[1520px] flex-col gap-5 px-4 py-6 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">
              <span className={cn('h-1.5 w-1.5 rounded-full', pulseDot)} />
              {eyebrow}
            </span>
            {statusBadge}
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[#F8F6F0] sm:text-[32px] sm:leading-tight">
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">{description}</p>
          {metaStrip && <div className="mt-4 flex flex-wrap items-center gap-2.5">{metaStrip}</div>}
        </div>
        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>
        )}
      </div>
    </header>
  );
}

export function CashMetricTile({
  label,
  value,
  helper,
  icon,
  tone = 'gold',
  badge,
  href,
}: {
  label: string;
  value: React.ReactNode;
  helper?: string;
  icon: React.ReactNode;
  tone?: TreasuryTone;
  badge?: React.ReactNode;
  href?: string;
}) {
  const card = (
    <div
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_40px_rgba(0,0,0,0.45)] transition duration-200',
        href && 'hover:-translate-y-0.5 hover:border-[#E5C17B]/30 hover:bg-[#15171D]'
      )}
    >
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r',
          TONE_GLOW_STYLES[tone]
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
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
          {label}
        </p>
        <p className="mt-1.5 text-2xl font-bold tracking-tight text-[#F8F6F0] tabular-nums">
          {value}
        </p>
        {helper && <p className="mt-1.5 truncate text-xs text-zinc-500">{helper}</p>}
      </div>
    </div>
  );

  return href ? <Link href={href} className="block">{card}</Link> : card;
}

export function CashPanel({
  title,
  subtitle,
  eyebrow,
  icon,
  tone = 'gold',
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  icon?: React.ReactNode;
  tone?: TreasuryTone;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_22px_50px_rgba(0,0,0,0.48)]',
        className
      )}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.015] px-5 py-4 sm:px-6">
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
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E5C17B]">
                  {eyebrow}
                </p>
              )}
              {title && (
                <h2 className="truncate text-sm font-semibold tracking-tight text-[#F8F6F0] sm:text-base">
                  {title}
                </h2>
              )}
              {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
            </div>
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function CashStatusBadge({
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

export function CashEmptyState({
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
