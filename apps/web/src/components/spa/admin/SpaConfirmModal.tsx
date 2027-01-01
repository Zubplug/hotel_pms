'use client';

import React from 'react';
import { AlertTriangle, ShieldAlert, Info } from 'lucide-react';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { spaSecondaryBtnClass } from '@/components/spa/admin/SpaAdminPrimitives';

export type SpaConfirmTone = 'danger' | 'warning' | 'primary';

export function SpaConfirmModal({
  open,
  onOpenChange,
  title,
  description,
  eyebrow,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'warning',
  busy = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  eyebrow?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: SpaConfirmTone;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  const Icon = tone === 'danger' ? ShieldAlert : tone === 'warning' ? AlertTriangle : Info;
  const iconWrapClass =
    tone === 'danger'
      ? 'border-rose-400/35 bg-rose-500/15 text-rose-300'
      : tone === 'warning'
        ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
        : 'border-teal-400/35 bg-teal-500/15 text-teal-300';
  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-rose-500 text-white hover:bg-rose-400'
      : tone === 'warning'
        ? 'bg-amber-400 text-[#120d02] hover:bg-amber-300'
        : 'bg-gradient-to-r from-[#d894a3] to-[#c47a8b] text-[#15080d] hover:brightness-105';

  return (
    <SpaModal
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      eyebrow={eyebrow || (tone === 'danger' ? 'Confirm Critical Action' : 'Please Confirm')}
      title={title}
      maxWidth="max-w-md"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpenChange(false)}
            className={`${spaSecondaryBtnClass} w-full sm:w-auto`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={`inline-flex h-10 w-full items-center justify-center rounded-xl px-5 text-xs font-bold transition disabled:opacity-50 sm:w-auto ${confirmBtnClass}`}
          >
            {busy ? 'Processing…' : confirmLabel}
          </button>
        </div>
      }
    >
      <div className="flex items-start gap-3 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 text-xs leading-relaxed text-slate-300">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${iconWrapClass}`}>
          <Icon className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0 pt-0.5">{description}</div>
      </div>
    </SpaModal>
  );
}
