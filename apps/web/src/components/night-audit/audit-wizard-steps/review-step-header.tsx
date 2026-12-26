'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';

export interface ReviewStatPill {
  label: string;
  count: number;
  tone?: 'rose' | 'amber' | 'emerald' | 'cyan';
}

const TONE_CLS: Record<NonNullable<ReviewStatPill['tone']>, string> = {
  rose: 'border-rose-200 bg-rose-50 text-rose-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  cyan: 'border-cyan-200 bg-cyan-50 text-cyan-700',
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
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {blockers > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
            <ShieldAlert className="h-3.5 w-3.5" />
            {blockers} Blocker{blockers === 1 ? '' : 's'}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Zero Blockers
          </span>
        )}
        {notices > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5" />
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
