'use client';

import React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type FrontDeskModalTone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'violet';

const HEADER_TONES: Record<FrontDeskModalTone, { iconBox: string; glow: string; eyebrow: string }> = {
  indigo: {
    iconBox: 'border-indigo-400/25 bg-indigo-500/15 text-indigo-300',
    glow: 'from-indigo-500/15 via-transparent to-transparent',
    eyebrow: 'text-indigo-300',
  },
  emerald: {
    iconBox: 'border-emerald-400/25 bg-emerald-500/15 text-emerald-300',
    glow: 'from-emerald-500/15 via-transparent to-transparent',
    eyebrow: 'text-emerald-300',
  },
  amber: {
    iconBox: 'border-amber-400/25 bg-amber-500/15 text-amber-300',
    glow: 'from-amber-500/15 via-transparent to-transparent',
    eyebrow: 'text-amber-300',
  },
  rose: {
    iconBox: 'border-rose-400/25 bg-rose-500/15 text-rose-300',
    glow: 'from-rose-500/15 via-transparent to-transparent',
    eyebrow: 'text-rose-300',
  },
  cyan: {
    iconBox: 'border-cyan-400/25 bg-cyan-500/15 text-cyan-300',
    glow: 'from-cyan-500/15 via-transparent to-transparent',
    eyebrow: 'text-cyan-300',
  },
  violet: {
    iconBox: 'border-violet-400/25 bg-violet-500/15 text-violet-300',
    glow: 'from-violet-500/15 via-transparent to-transparent',
    eyebrow: 'text-violet-300',
  },
};

export type FrontDeskCalloutTone =
  | 'info'
  | 'warning'
  | 'danger'
  | 'success'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'cyan';

const CALLOUT_TONES: Record<FrontDeskCalloutTone, string> = {
  info: 'border-indigo-400/20 bg-indigo-500/10 text-indigo-200',
  indigo: 'border-indigo-400/20 bg-indigo-500/10 text-indigo-200',
  cyan: 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200',
  warning: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  amber: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  danger: 'border-rose-400/25 bg-rose-500/10 text-rose-200',
  rose: 'border-rose-400/25 bg-rose-500/10 text-rose-200',
  success: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  emerald: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
};

export const FRONTDESK_DIALOG_CLASS =
  'border border-white/[0.1] bg-[#070b14] p-0 text-slate-100 shadow-[0_32px_90px_rgba(2,6,23,0.85)] overflow-hidden sm:rounded-2xl';

export const FRONTDESK_INPUT_CLASS =
  'h-10 w-full rounded-xl border border-white/[0.12] bg-[#0d1628] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/20';

export const FRONTDESK_TEXTAREA_CLASS =
  'w-full rounded-xl border border-white/[0.12] bg-[#0d1628] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-400/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/20';

export const FRONTDESK_SELECT_TRIGGER_CLASS =
  'h-10 w-full rounded-xl border border-white/[0.12] bg-[#0d1628] px-3 text-sm text-white focus:border-indigo-400/60 focus:ring-indigo-500/20';

export const FRONTDESK_SELECT_CONTENT_CLASS =
  'border border-white/[0.12] bg-[#0b1324] text-slate-100 shadow-2xl';

export function FrontDeskModalHeader({
  icon,
  eyebrow,
  title,
  subtitle,
  tone = 'indigo',
  badge,
  onClose,
}: {
  icon: React.ReactNode;
  eyebrow: string;
  title: string;
  subtitle?: string;
  tone?: FrontDeskModalTone;
  badge?: React.ReactNode;
  onClose: () => void;
}) {
  const t = HEADER_TONES[tone];
  return (
    <div className="relative overflow-hidden border-b border-white/[0.08] bg-[#0b1120] px-6 py-5">
      <div className={cn('pointer-events-none absolute inset-0 bg-gradient-to-br', t.glow)} />
      <div className="relative flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <div
            className={cn(
              'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
              t.iconBox
            )}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className={cn('text-[10px] font-bold uppercase tracking-[0.18em]', t.eyebrow)}>
                {eyebrow}
              </p>
              {badge}
            </div>
            <h2 className="mt-1 text-lg font-bold tracking-tight text-white">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{subtitle}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-400 transition hover:bg-white/[0.1] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function FrontDeskModalCallout({
  tone = 'info',
  icon,
  title,
  children,
  className,
}: {
  tone?: FrontDeskCalloutTone;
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

export function FrontDeskModalField({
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
        <label className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-300">
          {label}
          {required && <span className="ml-1 text-rose-400">*</span>}
        </label>
        {hint && <span className="text-[11px] text-slate-500">{hint}</span>}
      </div>
      {children}
    </div>
  );
}
