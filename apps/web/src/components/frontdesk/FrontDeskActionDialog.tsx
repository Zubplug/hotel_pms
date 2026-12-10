'use client';

import { useState } from 'react';
import { AlertTriangle, FileText, Loader2, ShieldCheck } from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_TEXTAREA_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
  type FrontDeskModalTone,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { cn } from '@/lib/utils';

export interface FrontDeskReviewItem {
  label: string;
  value: string;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
}

interface FrontDeskReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  items: FrontDeskReviewItem[];
  note?: string;
  confirmLabel?: string;
  tone?: 'default' | 'warning' | 'danger';
  onConfirm: () => void | Promise<void>;
}

/** Final, read-only review gate for consequential front-desk actions. */
export function FrontDeskReviewDialog({
  open,
  onOpenChange,
  title,
  subtitle = 'Review the details carefully before this action is recorded.',
  items,
  note,
  confirmLabel = 'Confirm action',
  tone = 'default',
  onConfirm,
}: FrontDeskReviewDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const accent: FrontDeskModalTone = tone === 'danger' ? 'rose' : tone === 'warning' ? 'amber' : 'indigo';

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !submitting && onOpenChange(nextOpen)}>
      <DialogContent className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-[520px]')} showCloseButton={false}>
        <FrontDeskModalHeader
          icon={<ShieldCheck className="h-5 w-5" />}
          eyebrow="Final review"
          title={title}
          subtitle={subtitle}
          tone={accent}
          onClose={() => !submitting && onOpenChange(false)}
        />
        <div className="space-y-4 px-6 py-5">
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#14161D]">
            {items.map((item, index) => (
              <div key={`${item.label}-${index}`} className="flex items-start justify-between gap-5 border-b border-white/[0.06] px-4 py-3.5 last:border-b-0">
                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{item.label}</span>
                <span className={cn(
                  'max-w-[62%] text-right text-sm font-semibold',
                  item.tone === 'positive' && 'text-emerald-300',
                  item.tone === 'warning' && 'text-amber-300',
                  item.tone === 'danger' && 'text-rose-300',
                  (!item.tone || item.tone === 'default') && 'text-white',
                )}>{item.value}</span>
              </div>
            ))}
          </div>
          {note && <FrontDeskModalCallout tone={tone === 'danger' ? 'danger' : tone === 'warning' ? 'warning' : 'info'}>{note}</FrontDeskModalCallout>}
        </div>
        <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
          <button type="button" onClick={() => onOpenChange(false)} disabled={submitting} className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50">Review again</button>
          <button type="button" onClick={() => void handleConfirm()} disabled={submitting} className={cn('inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition disabled:opacity-50', tone === 'danger' ? 'bg-rose-600 text-white hover:bg-rose-500' : tone === 'warning' ? 'bg-amber-500 text-[#09090B] hover:bg-amber-400' : 'bg-[#E5C17B] text-[#09090B] hover:bg-[#F3DDA8]')}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface FrontDeskConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void | Promise<void>;
  tone?: 'default' | 'warning' | 'danger';
}

export function FrontDeskConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Continue',
  cancelLabel = 'Cancel',
  onConfirm,
  tone = 'default',
}: FrontDeskConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const isDanger = tone === 'danger';
  const isWarning = tone === 'warning';

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !submitting && onOpenChange(nextOpen)}>
      <DialogContent
        className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-[460px]')}
        showCloseButton={false}
      >
        <FrontDeskModalHeader
          icon={<AlertTriangle className="h-5 w-5" />}
          eyebrow={isDanger ? 'Critical Action' : isWarning ? 'Verification Required' : 'Confirm Operation'}
          title={title}
          tone={isDanger ? 'rose' : isWarning ? 'amber' : 'indigo'}
          onClose={() => !submitting && onOpenChange(false)}
        />
        <div className="px-6 py-5">
          <FrontDeskModalCallout
            tone={isDanger ? 'danger' : isWarning ? 'warning' : 'info'}
          >
            <p className="whitespace-pre-line">{description}</p>
          </FrontDeskModalCallout>
        </div>
        <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting}
            className={cn(
              'inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-white transition disabled:opacity-50',
              isDanger
                ? 'bg-rose-600 shadow-[0_8px_20px_rgba(225,29,72,0.3)] hover:bg-rose-500'
                : isWarning
                ? 'bg-amber-600 shadow-[0_8px_20px_rgba(217,119,6,0.3)] hover:bg-amber-500'
                : 'bg-[#E5C17B] text-[#09090B] shadow-[0_8px_22px_rgba(229,193,123,0.28)] hover:bg-[#F3DDA8]'
            )}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface FrontDeskPromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  label?: string;
  placeholder?: string;
  initialValue?: string;
  minLength?: number;
  confirmLabel?: string;
  onConfirm: (value: string) => void | Promise<void>;
}

export function FrontDeskPromptDialog({
  open,
  onOpenChange,
  title,
  description,
  label = 'Reason',
  placeholder = 'Enter a clear reason…',
  initialValue = '',
  minLength = 0,
  confirmLabel = 'Submit',
  onConfirm,
}: FrontDeskPromptDialogProps) {
  const [value, setValue] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState('');

  const handleConfirm = async () => {
    const trimmedValue = value.trim();
    if (trimmedValue.length < minLength) {
      setValidationError(`Please enter at least ${minLength} characters.`);
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(trimmedValue);
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !submitting && onOpenChange(nextOpen)}>
      <DialogContent
        className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-[500px]')}
        showCloseButton={false}
      >
        <FrontDeskModalHeader
          icon={<FileText className="h-5 w-5" />}
          eyebrow="Audit Annotation"
          title={title}
          subtitle={description}
          tone="indigo"
          onClose={() => !submitting && onOpenChange(false)}
        />
        <div className="space-y-3 px-6 py-5">
          <label
            htmlFor="frontdesk-action-reason"
            className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-300"
          >
            {label}
            {minLength > 0 && <span className="ml-1 text-rose-400">*</span>}
          </label>
          <Textarea
            id="frontdesk-action-reason"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setValidationError('');
            }}
            placeholder={placeholder}
            rows={4}
            autoFocus
            disabled={submitting}
            className={cn(FRONTDESK_TEXTAREA_CLASS, 'resize-none')}
          />
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {minLength > 0
                ? `Minimum ${minLength} characters required`
                : 'Provide clear context for the operational audit trail.'}
            </span>
            <span className="tabular-nums">{value.trim().length}</span>
          </div>
          {validationError && (
            <FrontDeskModalCallout tone="danger">{validationError}</FrontDeskModalCallout>
          )}
        </div>
        <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting || value.trim().length < minLength}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_8px_22px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8] disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? 'Submitting…' : confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
