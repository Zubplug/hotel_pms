'use client';

import React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type CashModalTone = 'gold' | 'emerald' | 'indigo' | 'amber' | 'rose' | 'violet';

const HEADER_TONES: Record<CashModalTone, { iconBox: string; eyebrow: string }> = {
  gold: {
    iconBox: 'border-amber-200 bg-amber-50 text-amber-700',
    eyebrow: 'text-amber-700',
  },
  emerald: {
    iconBox: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    eyebrow: 'text-emerald-700',
  },
  indigo: {
    iconBox: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    eyebrow: 'text-indigo-700',
  },
  amber: {
    iconBox: 'border-amber-200 bg-amber-50 text-amber-700',
    eyebrow: 'text-amber-700',
  },
  rose: {
    iconBox: 'border-rose-200 bg-rose-50 text-rose-700',
    eyebrow: 'text-rose-700',
  },
  violet: {
    iconBox: 'border-violet-200 bg-violet-50 text-violet-700',
    eyebrow: 'text-violet-700',
  },
};

const CALLOUT_TONES: Record<'info' | 'warning' | 'danger' | 'success', string> = {
  info: 'border-slate-200 bg-slate-50 text-slate-700',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
  danger: 'border-rose-200 bg-rose-50 text-rose-900',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
};

export const CASH_DIALOG_CLASS =
  'rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-[0_24px_64px_rgba(15,23,42,0.16)] max-h-[90dvh] overflow-y-auto';

export const CASH_FIELD_INPUT_CLASS =
  'h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10';

export const CASH_FIELD_TEXTAREA_CLASS =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10';

export const CASH_SELECT_TRIGGER_CLASS =
  'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';

export const CASH_SELECT_CONTENT_CLASS =
  'border border-slate-200 bg-white text-slate-900 shadow-[0_16px_40px_rgba(15,23,42,0.12)]';

export function CashModalHeader({
  icon,
  eyebrow,
  title,
  subtitle,
  tone = 'indigo',
  onClose,
}: {
  icon: React.ReactNode;
  eyebrow: string;
  title: string;
  subtitle?: string;
  tone?: CashModalTone;
  onClose: () => void;
}) {
  const t = HEADER_TONES[tone];
  return (
    <div className="border-b border-slate-200/80 bg-slate-50/70 px-4 py-3.5 sm:px-6 sm:py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className={cn(
              'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
              t.iconBox
            )}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <p className={cn('text-[10px] font-semibold uppercase tracking-[0.14em]', t.eyebrow)}>
              {eyebrow}
            </p>
            <h2 className="mt-0.5 text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{subtitle}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function CashModalCallout({
  tone = 'info',
  icon,
  title,
  children,
  className,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  icon?: React.ReactNode;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-xl border px-3.5 py-3 text-xs leading-relaxed',
        CALLOUT_TONES[tone],
        className
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">
        {title && <p className="mb-0.5 font-semibold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function CashModalField({
  label,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-slate-700">
          {label}
          {required && <span className="ml-1 text-rose-500">*</span>}
        </label>
        {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
      </div>
      {children}
    </div>
  );
}
