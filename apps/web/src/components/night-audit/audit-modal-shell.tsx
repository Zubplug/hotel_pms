'use client';

import React from 'react';
import { X } from 'lucide-react';
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export type AuditModalTone = 'gold' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'cyan' | 'violet';

const TONE_MAP: Record<
  AuditModalTone,
  { hex: string; border: string; bg: string; glow: string; kicker: string }
> = {
  gold: {
    hex: '#E5C17B',
    border: 'rgba(229,193,123,0.3)',
    bg: 'rgba(229,193,123,0.12)',
    glow: 'rgba(229,193,123,0.16)',
    kicker: 'text-[#E5C17B]',
  },
  indigo: {
    hex: '#E5C17B',
    border: 'rgba(229,193,123,0.28)',
    bg: 'rgba(229,193,123,0.1)',
    glow: 'rgba(229,193,123,0.14)',
    kicker: 'text-[#E5C17B]',
  },
  emerald: {
    hex: '#34d399',
    border: 'rgba(52,211,153,0.28)',
    bg: 'rgba(52,211,153,0.12)',
    glow: 'rgba(16,185,129,0.18)',
    kicker: 'text-emerald-300/80',
  },
  amber: {
    hex: '#fbbf24',
    border: 'rgba(251,191,36,0.28)',
    bg: 'rgba(251,191,36,0.12)',
    glow: 'rgba(245,158,11,0.18)',
    kicker: 'text-amber-300/80',
  },
  rose: {
    hex: '#fb7185',
    border: 'rgba(251,113,133,0.28)',
    bg: 'rgba(251,113,133,0.12)',
    glow: 'rgba(244,63,94,0.18)',
    kicker: 'text-rose-300/80',
  },
  cyan: {
    hex: '#22d3ee',
    border: 'rgba(34,211,238,0.28)',
    bg: 'rgba(34,211,238,0.12)',
    glow: 'rgba(6,182,212,0.18)',
    kicker: 'text-cyan-300/80',
  },
  violet: {
    hex: '#a78bfa',
    border: 'rgba(167,139,250,0.28)',
    bg: 'rgba(167,139,250,0.12)',
    glow: 'rgba(139,92,246,0.18)',
    kicker: 'text-violet-300/80',
  },
};

export function AuditModalHeader({
  icon: Icon,
  kicker,
  title,
  description,
  tone = 'gold',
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
    <div
      className="relative shrink-0 overflow-hidden border-b border-white/[0.08] px-6 py-5"
      style={{
        background: `linear-gradient(135deg, ${t.glow} 0%, rgba(17,18,22,0.98) 72%)`,
      }}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#E5C17B]/45 to-transparent" />
      <div
        className="pointer-events-none absolute -right-14 -top-14 h-40 w-40 rounded-full blur-3xl"
        style={{ background: t.glow }}
      />
      <DialogHeader className="relative text-left">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                borderColor: t.border,
                background: t.bg,
                boxShadow: `0 0 24px -6px ${t.glow}`,
              }}
            >
              <Icon className="h-5 w-5" style={{ color: t.hex }} />
            </span>
            <div className="min-w-0">
              <p className={`text-[10px] font-bold uppercase tracking-[0.2em] ${t.kicker}`}>
                {kicker}
              </p>
              <DialogTitle className="mt-1 text-lg font-bold tracking-tight text-white">
                {title}
              </DialogTitle>
              {description && (
                <DialogDescription className="mt-1 text-xs leading-relaxed text-slate-400">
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
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400 transition hover:bg-white/[0.09] hover:text-white"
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
    <div
      className="rounded-xl border px-4 py-3 text-xs leading-relaxed text-slate-200"
      style={{ borderColor: t.border, background: t.bg }}
    >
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
    <div className="rounded-xl border border-white/[0.08] bg-[#14161D] px-3.5 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">
        {label}
      </p>
      <p
        className={`mt-1 text-sm font-semibold ${mono ? 'font-mono text-xs' : ''} ${
          !tone ? 'text-white' : ''
        }`}
        style={tone ? { color: TONE_MAP[tone].hex } : undefined}
      >
        {value}
      </p>
    </div>
  );
}
