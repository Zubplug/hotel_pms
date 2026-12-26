'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Activity, AlertTriangle, ArrowRight, Check, CheckCircle, Clock, FileText, Home } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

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
        className="!max-w-lg overflow-hidden rounded-2xl border border-slate-200 !bg-white !p-0 text-slate-900 shadow-2xl"
      >
        <div className="px-7 pb-7 pt-8 text-center">
          <div
            className={cn(
              'mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border',
              hasExceptions ? 'border-amber-200 bg-amber-50 text-amber-600' : 'border-emerald-200 bg-emerald-50 text-emerald-600',
            )}
          >
            {hasExceptions ? <AlertTriangle className="h-8 w-8" /> : <CheckCircle className="h-8 w-8" />}
          </div>

          <p className={cn('text-[10px] font-semibold uppercase tracking-[0.16em]', hasExceptions ? 'text-amber-700' : 'text-emerald-700')}>
            {hasExceptions ? 'Close Package Complete · Review Required' : 'Business Day Closed'}
          </p>
          <DialogTitle className="mt-1.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {hasExceptions ? 'Audit Closed with Exceptions' : 'Audit Successful'}
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm leading-relaxed text-slate-500">
            {hasExceptions
              ? 'The business date rolled over, but the close package recorded exceptions for management review.'
              : 'All room charges, ledgers, and reports have been committed and the calendar rolled forward.'}
          </DialogDescription>

          <div className="mt-6 grid grid-cols-2 gap-3 text-left">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Room Charges
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {result.roomChargesPosted || 0}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Posted atomically</div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <Activity className="h-3.5 w-3.5 text-indigo-600" />
                Housekeeping
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {result.tasksCreated || 0}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Tasks scheduled</div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-5 py-3.5">
            <div className="flex flex-col text-left">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Closed date</span>
              <span className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                {parsedDate ? format(parsedDate, 'MMM d, yyyy') : '—'}
              </span>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white">
              <ArrowRight className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="flex flex-col text-right">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700">Active date</span>
              <span className="mt-0.5 font-mono text-sm font-bold text-indigo-700">
                {nextDate ? format(nextDate, 'MMM d, yyyy') : '—'}
              </span>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Home className="h-4 w-4" />
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => { onOpenChange(false); router.push('/night-audit/history'); }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 py-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Clock className="h-4 w-4" />
              Audit History
            </button>
            <button
              type="button"
              onClick={() => { onOpenChange(false); router.push('/night-audit/reports'); }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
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
