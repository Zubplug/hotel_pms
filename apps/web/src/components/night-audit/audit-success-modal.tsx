'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Activity, AlertTriangle, ArrowRight, Check, CheckCircle, Clock, FileText, Home, Sparkles } from 'lucide-react';
import { format } from 'date-fns';

export interface AuditSuccessModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: {
    errors?: number;
    completedWithExceptions?: boolean;
    roomChargesPosted?: number;
    tasksCreated?: number;
  } | null;
  businessDate: string;
}

export function AuditSuccessModal({ open, onOpenChange, result, businessDate }: AuditSuccessModalProps) {
  const router = useRouter();
  if (!result) return null;
  const hasExceptions = Number(result.errors || 0) > 0 || result.completedWithExceptions;
  const parsedDate = businessDate ? new Date(businessDate) : null;
  const nextDate = parsedDate ? new Date(parsedDate.getTime() + 86400000) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="!max-w-lg overflow-hidden rounded-[24px] border border-white/[0.08] !bg-[#070b14] !p-0 shadow-[0_32px_96px_rgba(0,0,0,0.75)]"
      >
        <div
          className={`pointer-events-none absolute left-1/2 top-0 h-[260px] w-[260px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[90px] ${
            hasExceptions ? 'bg-amber-500/20' : 'bg-emerald-500/20'
          }`}
        />

        <div className="relative px-8 pb-8 pt-9 text-center">
          <div
            className={`relative mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-[24px] border ${
              hasExceptions
                ? 'border-amber-400/35 bg-amber-400/10 shadow-[0_0_40px_rgba(251,191,36,0.2)]'
                : 'border-emerald-400/35 bg-emerald-400/10 shadow-[0_0_40px_rgba(52,211,153,0.2)]'
            }`}
          >
            <Sparkles className={`absolute right-2 top-2 h-4 w-4 opacity-60 ${hasExceptions ? 'text-amber-300' : 'text-emerald-300'}`} />
            {hasExceptions ? (
              <AlertTriangle className="h-10 w-10 text-amber-400" />
            ) : (
              <CheckCircle className="h-10 w-10 text-emerald-400 drop-shadow-[0_0_10px_rgba(52,211,153,0.5)]" />
            )}
          </div>

          <p className={`text-[10px] font-bold uppercase tracking-[0.2em] ${hasExceptions ? 'text-amber-300' : 'text-emerald-300'}`}>
            {hasExceptions ? 'Close Package Complete · Review Required' : 'Business Day Closed'}
          </p>
          <DialogTitle className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {hasExceptions ? 'Audit Closed with Exceptions' : 'Audit Successful'}
          </DialogTitle>
          <DialogDescription className="mt-2.5 text-sm leading-relaxed text-slate-400">
            {hasExceptions
              ? 'The business date rolled over, but the close package recorded exceptions for management review.'
              : 'All room charges, ledgers, and reports have been committed and the calendar rolled forward.'}
          </DialogDescription>

          <div className="mt-7 grid grid-cols-2 gap-3 text-left">
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
              <div className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Room Charges
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-white">
                {result.roomChargesPosted || 0}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Posted atomically</div>
            </div>

            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
              <div className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Activity className="h-3.5 w-3.5 text-indigo-400" />
                Housekeeping
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-white">
                {result.tasksCreated || 0}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Tasks scheduled</div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.025] px-5 py-4">
            <div className="flex flex-col text-left">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Closed date</span>
              <span className="mt-1 font-mono text-sm font-semibold text-white">
                {parsedDate ? format(parsedDate, 'MMM d, yyyy') : '—'}
              </span>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04]">
              <ArrowRight className="h-4 w-4 text-indigo-300" />
            </div>
            <div className="flex flex-col text-right">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400">Active date</span>
              <span className="mt-1 font-mono text-sm font-bold text-indigo-300">
                {nextDate ? format(nextDate, 'MMM d, yyyy') : '—'}
              </span>
            </div>
          </div>

          <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] py-3 text-xs font-bold text-slate-200 transition hover:bg-white/[0.08]"
            >
              <Home className="h-4 w-4" />
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                router.push('/night-audit/history');
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-indigo-400/25 bg-indigo-400/10 py-3 text-xs font-bold text-indigo-200 transition hover:bg-indigo-400/20"
            >
              <Clock className="h-4 w-4" />
              Audit History
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                router.push('/night-audit/reports');
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              <FileText className="h-4 w-4" />
              View Reports
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
