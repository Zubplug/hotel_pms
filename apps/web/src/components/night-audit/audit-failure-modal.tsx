'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AlertTriangle, Check, Copy, Home, RefreshCcw, ShieldAlert } from 'lucide-react';

interface AuditFailureModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  message: string;
  onRetry: () => void;
}

export function AuditFailureModal({ open, onOpenChange, message, onRetry }: AuditFailureModalProps) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);

  const errorText = message || 'The audit could not be completed.';

  const copyDiagnostic = async () => {
    try {
      await navigator.clipboard.writeText(errorText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="!max-w-lg overflow-hidden rounded-2xl border border-slate-200 !bg-white !p-0 text-slate-900 shadow-2xl"
      >
        <div className="px-7 pb-7 pt-8 text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600">
            <AlertTriangle className="h-8 w-8" />
          </div>

          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-rose-700">
            Execution Halted · Calendar Unchanged
          </p>
          <DialogTitle className="mt-1.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            Audit Failed
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm leading-relaxed text-slate-500">
            The Night Audit transaction rolled back safely. Resolve the failure below and retry.
          </DialogDescription>

          <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-left">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-800">
                Failure diagnostic
              </p>
              <button
                type="button"
                onClick={() => void copyDiagnostic()}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-rose-700 transition hover:bg-rose-50"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-2 break-words font-mono text-xs leading-relaxed text-rose-900">
              {errorText}
            </p>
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
              onClick={() => { onOpenChange(false); router.push('/night-audit/attention'); }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 py-2.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
            >
              <ShieldAlert className="h-4 w-4" />
              Attention Queue
            </button>
            <button
              type="button"
              onClick={() => { onOpenChange(false); onRetry(); }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700"
            >
              <RefreshCcw className="h-4 w-4" />
              Retry Audit
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
