'use client';

import { useState } from 'react';
import { AlertTriangle, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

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
      <DialogContent className="sm:max-w-[460px] rounded-2xl border-slate-200 bg-white p-0 shadow-2xl" showCloseButton={false}>
        <DialogHeader className="border-b border-slate-100 p-6">
          <div className="flex items-start gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isDanger ? 'bg-rose-100 text-rose-600' : isWarning ? 'bg-amber-100 text-amber-600' : 'bg-indigo-100 text-indigo-600'}`}>
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <DialogTitle className="text-lg font-bold text-slate-900">{title}</DialogTitle>
              <DialogDescription className="whitespace-pre-line text-sm leading-6 text-slate-600">{description}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogFooter className="bg-slate-50 p-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}> {cancelLabel} </Button>
          <Button
            onClick={() => void handleConfirm()}
            disabled={submitting}
            className={isDanger ? 'bg-rose-600 text-white hover:bg-rose-700' : isWarning ? 'bg-amber-600 text-white hover:bg-amber-700' : 'bg-indigo-600 text-white hover:bg-indigo-700'}
          >
            {submitting ? 'Processing…' : confirmLabel}
          </Button>
        </DialogFooter>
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
      <DialogContent className="sm:max-w-[500px] rounded-2xl border-slate-200 bg-white p-0 shadow-2xl" showCloseButton={false}>
        <DialogHeader className="border-b border-slate-100 p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
              <FileText className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <DialogTitle className="text-lg font-bold text-slate-900">{title}</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-slate-600">{description}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="space-y-2 p-6">
          <label htmlFor="frontdesk-action-reason" className="text-sm font-semibold text-slate-700">{label}</label>
          <Textarea
            id="frontdesk-action-reason"
            value={value}
            onChange={(event) => { setValue(event.target.value); setValidationError(''); }}
            placeholder={placeholder}
            rows={4}
            autoFocus
            disabled={submitting}
            className="resize-none rounded-xl border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus-visible:ring-indigo-500"
          />
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{minLength > 0 ? `Minimum ${minLength} characters` : 'Provide enough detail for the audit trail.'}</span>
            <span>{value.trim().length}</span>
          </div>
          {validationError && <p className="text-sm font-medium text-rose-600">{validationError}</p>}
        </div>
        <DialogFooter className="bg-slate-50 p-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>Cancel</Button>
          <Button onClick={() => void handleConfirm()} disabled={submitting || value.trim().length < minLength} className="bg-indigo-600 text-white hover:bg-indigo-700">
            {submitting ? 'Submitting…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
