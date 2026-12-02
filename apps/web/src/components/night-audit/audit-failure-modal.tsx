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
        className="!max-w-lg overflow-hidden rounded-[24px] border border-white/[0.09] !bg-[#0D0E12] !p-0 shadow-[0_32px_96px_rgba(0,0,0,0.85)]"
      >
        <div className="pointer-events-none absolute left-1/2 top-0 h-[250px] w-[250px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500/20 blur-[80px]" />

        <div className="relative px-8 pb-8 pt-9 text-center">
          <div className="relative mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-[24px] border border-rose-400/35 bg-rose-400/10 shadow-[0_0_40px_rgba(251,113,133,0.2)]">
            <AlertTriangle className="h-10 w-10 text-rose-400 drop-shadow-[0_0_10px_rgba(251,113,133,0.5)]" />
          </div>

          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-rose-300">
            Execution Halted · Calendar Unchanged
          </p>
          <DialogTitle className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Audit Failed
          </DialogTitle>
          <DialogDescription className="mt-2.5 text-sm leading-relaxed text-slate-400">
            The Night Audit transaction rolled back safely. Resolve the failure below and retry.
          </DialogDescription>

          <div className="mt-7 rounded-2xl border border-rose-400/25 bg-rose-400/[0.06] p-4 text-left">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300/80">
                Failure diagnostic
              </p>
              <button
                type="button"
                onClick={() => void copyDiagnostic()}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/25 bg-black/20 px-2 py-1 text-[10px] font-semibold text-rose-200 transition hover:bg-rose-400/15"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-2 break-words font-mono text-xs leading-relaxed text-rose-100">
              {errorText}
            </p>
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
                router.push('/night-audit/attention');
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 py-3 text-xs font-bold text-amber-200 transition hover:bg-amber-400/20"
            >
              <ShieldAlert className="h-4 w-4" />
              Attention Queue
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onRetry();
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-500 py-3 text-xs font-bold text-white transition hover:bg-rose-400"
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
