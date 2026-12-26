'use client';

import React from 'react';
import { X } from 'lucide-react';
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export type AuditModalTone = 'gold' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'violet';

const TONE_MAP: Record<
  AuditModalTone,
  { iconBox: string; iconColor: string; kicker: string; callout: string; fieldValue: string }
> = {
  gold: {
    iconBox: 'border-amber-200 bg-amber-50',
    iconColor: '#b45309',
    kicker: 'text-amber-700',
    callout: 'border-amber-200 bg-amber-50 text-amber-900',
    fieldValue: 'text-amber-800',
  },
  indigo: {
    iconBox: 'border-indigo-200 bg-indigo-50',
    iconColor: '#4f46e5',
    kicker: 'text-indigo-700',
    callout: 'border-indigo-200 bg-indigo-50 text-indigo-900',
    fieldValue: 'text-indigo-700',
  },
  emerald: {
    iconBox: 'border-emerald-200 bg-emerald-50',
    iconColor: '#059669',
    kicker: 'text-emerald-700',
    callout: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    fieldValue: 'text-emerald-700',
  },
  amber: {
    iconBox: 'border-amber-200 bg-amber-50',
    iconColor: '#d97706',
    kicker: 'text-amber-700',
    callout: 'border-amber-200 bg-amber-50 text-amber-900',
    fieldValue: 'text-amber-800',
  },
  rose: {
    iconBox: 'border-rose-200 bg-rose-50',
    iconColor: '#e11d48',
    kicker: 'text-rose-700',
    callout: 'border-rose-200 bg-rose-50 text-rose-900',
    fieldValue: 'text-rose-700',
  },
  cyan: {
    iconBox: 'border-cyan-200 bg-cyan-50',
    iconColor: '#0891b2',
    kicker: 'text-cyan-700',
    callout: 'border-cyan-200 bg-cyan-50 text-cyan-900',
    fieldValue: 'text-cyan-700',
  },
  violet: {
    iconBox: 'border-violet-200 bg-violet-50',
    iconColor: '#7c3aed',
    kicker: 'text-violet-700',
    callout: 'border-violet-200 bg-violet-50 text-violet-900',
    fieldValue: 'text-violet-700',
  },
};

export function AuditModalHeader({
  icon: Icon,
  kicker,
  title,
  description,
  tone = 'indigo',
  badge,
  onClose,
}: {
  icon: React.ElementType;
  kicker: string;
  title: string;
  description?: React.ReactNode;
  tone?: AuditModalTone;
  badge?: React.ReactNode;
  onClose?: () => void;
}) {
  const t = TONE_MAP[tone];
  return (
    <div className="shrink-0 border-b border-slate-200/80 bg-slate-50/70 px-6 py-4">
      <DialogHeader className="text-left">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={cn(
                'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                t.iconBox,
              )}
            >
              <Icon className="h-5 w-5" style={{ color: t.iconColor }} />
            </span>
            <div className="min-w-0">
              <p className={cn('text-[10px] font-semibold uppercase tracking-[0.14em]', t.kicker)}>
                {kicker}
              </p>
              <DialogTitle className="mt-0.5 text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
                {title}
              </DialogTitle>
              {description && (
                <DialogDescription className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  {description}
                </DialogDescription>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {badge}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </DialogHeader>
    </div>
  );
}

export function AuditModalCallout({
  tone = 'indigo',
  children,
}: {
  tone?: AuditModalTone;
  children: React.ReactNode;
}) {
  const t = TONE_MAP[tone];
  return (
    <div className={cn('rounded-xl border px-4 py-3 text-xs leading-relaxed', t.callout)}>
      {children}
    </div>
  );
}

export function AuditModalField({
  label,
  value,
  mono = false,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  tone?: AuditModalTone;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        {label}
      </p>
      <p
        className={cn(
          'mt-1 text-sm font-semibold tabular-nums',
          mono && 'font-mono text-xs',
          tone ? TONE_MAP[tone].fieldValue : 'text-slate-900',
        )}
      >
        {value}
      </p>
    </div>
  );
}
