'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';

export interface ReviewStatPill {
  label: string;
  count: number;
  tone?: 'rose' | 'amber' | 'emerald' | 'cyan';
}

const TONE_CLS: Record<NonNullable<ReviewStatPill['tone']>, string> = {
  rose: 'border-rose-400/25 bg-rose-400/10 text-rose-200',
  amber: 'border-amber-400/25 bg-amber-400/10 text-amber-200',
  emerald: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200',
  cyan: 'border-cyan-400/25 bg-cyan-400/10 text-cyan-200',
};

export function ReviewSummaryStrip({
  blockers,
  notices = 0,
  pills,
}: {
  blockers: number;
  notices?: number;
  pills: ReviewStatPill[];
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {blockers > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-400/12 px-2.5 py-1 text-[11px] font-bold text-rose-200">
            <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
            {blockers} Blocker{blockers === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Zero Blockers
          </span>
        )}
        {notices > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            {notices} Notice{notices === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {pills
          .filter((p) => p.count > 0)
          .map((pill) => (
            <span
              key={pill.label}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                TONE_CLS[pill.tone || 'cyan']
              }`}
            >
              <span className="font-mono font-bold tabular-nums">{pill.count}</span>
              <span>{pill.label}</span>
            </span>
          ))}
      </div>
    </div>
  );
}
