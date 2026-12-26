import React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export type TreasuryTone = 'gold' | 'emerald' | 'indigo' | 'amber' | 'rose' | 'violet' | 'cyan' | 'slate';

const TONE_ICON_STYLES: Record<TreasuryTone, string> = {
  gold: 'border-amber-200/80 bg-amber-50 text-amber-700',
  emerald: 'border-emerald-200/80 bg-emerald-50 text-emerald-700',
  indigo: 'border-indigo-200/80 bg-indigo-50 text-indigo-700',
  amber: 'border-amber-200/80 bg-amber-50 text-amber-700',
  rose: 'border-rose-200/80 bg-rose-50 text-rose-700',
  violet: 'border-violet-200/80 bg-violet-50 text-violet-700',
  cyan: 'border-sky-200/80 bg-sky-50 text-sky-700',
  slate: 'border-slate-200 bg-slate-100 text-slate-600',
};

const TONE_BAR_STYLES: Record<TreasuryTone, string> = {
  gold: 'bg-amber-500',
  emerald: 'bg-emerald-500',
  indigo: 'bg-indigo-600',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  violet: 'bg-violet-500',
  cyan: 'bg-sky-500',
  slate: 'bg-slate-400',
};

const STATUS_META: Record<string, { label: string; dot: string; classes: string }> = {
  PENDING: {
    label: 'Pending',
    dot: 'bg-amber-500',
    classes: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  PENDING_RECEIPT: {
    label: 'Pending Receipt',
    dot: 'bg-amber-500',
    classes: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  IN_TRANSIT: {
    label: 'In Transit',
    dot: 'bg-sky-500',
    classes: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  SUBMITTED: {
    label: 'Submitted',
    dot: 'bg-sky-500',
    classes: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  UNDER_REVIEW: {
    label: 'Under Review',
    dot: 'bg-violet-500',
    classes: 'border-violet-200 bg-violet-50 text-violet-800',
  },
  COMPLETED: {
    label: 'Completed',
    dot: 'bg-emerald-500',
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  RECEIVED: {
    label: 'Received',
    dot: 'bg-emerald-500',
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  VERIFIED: {
    label: 'Verified',
    dot: 'bg-emerald-500',
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  DEPOSITED: {
    label: 'Deposited',
    dot: 'bg-indigo-500',
    classes: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  },
  APPROVED: {
    label: 'Approved',
    dot: 'bg-emerald-500',
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  APPROVED_WITH_VARIANCE: {
    label: 'Approved w/ Variance',
    dot: 'bg-amber-500',
    classes: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  PAID: {
    label: 'Paid',
    dot: 'bg-emerald-500',
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  EXCEPTION: {
    label: 'Exception',
    dot: 'bg-rose-500',
    classes: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  RETURNED: {
    label: 'Returned',
    dot: 'bg-rose-500',
    classes: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  REJECTED: {
    label: 'Rejected',
    dot: 'bg-rose-500',
    classes: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  OPEN: {
    label: 'Open',
    dot: 'bg-indigo-500',
    classes: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  },
  VOID: {
    label: 'Voided',
    dot: 'bg-slate-400',
    classes: 'border-slate-200 bg-slate-100 text-slate-600',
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
      ? 'bg-amber-500'
      : pulseTone === 'rose'
        ? 'bg-rose-500'
        : pulseTone === 'indigo' || pulseTone === 'gold'
          ? 'bg-slate-900'
          : 'bg-emerald-500';

  return (
    <header className="border-b border-slate-200/80 bg-white">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 px-4 py-6 sm:px-6 lg:flex-row lg:items-end lg:justify-between lg:px-8">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              <span className={cn('h-1.5 w-1.5 rounded-full', pulseDot)} />
              {eyebrow}
            </span>
            {statusBadge}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px] sm:leading-tight">
            {title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">{description}</p>
          {metaStrip && <div className="mt-3 flex flex-wrap items-center gap-2">{metaStrip}</div>}
        </div>
        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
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
  tone = 'slate',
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
        'group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150',
        href && 'hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_8px_24px_rgba(15,23,42,0.06)]'
      )}
    >
      <div className={cn('pointer-events-none absolute inset-x-0 top-0 h-0.5 opacity-80', TONE_BAR_STYLES[tone])} />
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
            TONE_ICON_STYLES[tone]
          )}
        >
          {icon}
        </span>
        {badge}
      </div>
      <div className="mt-4 min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          {label}
        </p>
        <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
          {value}
        </p>
        {helper && <p className="mt-1 truncate text-xs text-slate-500">{helper}</p>}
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
  tone = 'slate',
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
        'overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]',
        className
      )}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6">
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
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  {eyebrow}
                </p>
              )}
              {title && (
                <h2 className="truncate text-sm font-semibold tracking-tight text-slate-900 sm:text-base">
                  {title}
                </h2>
              )}
              {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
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
    classes: 'border-slate-200 bg-slate-100 text-slate-700',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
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
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-400">
        {icon}
      </div>
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
