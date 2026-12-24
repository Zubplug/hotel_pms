'use client';

import React from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export function SpaModal({
  open,
  onOpenChange,
  title,
  subtitle,
  eyebrow,
  maxWidth = 'max-w-2xl',
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  eyebrow?: string;
  maxWidth?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          className={cn(
            'fixed left-1/2 top-1/2 z-[1010] flex max-h-[92dvh] w-[calc(100%-1.25rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[#08111e] text-slate-100 shadow-2xl shadow-black/70 outline-none sm:w-[calc(100%-2rem)]',
            'duration-150 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
            maxWidth,
          )}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.08] bg-[#0c1624] px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              {eyebrow && (
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
                  {eyebrow}
                </p>
              )}
              <DialogPrimitive.Title className="mt-0.5 break-words text-base font-semibold text-white sm:text-lg">
                {title}
              </DialogPrimitive.Title>
              {subtitle && (
                <p className="mt-0.5 break-words text-xs text-slate-400">{subtitle}</p>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label="Close modal"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-slate-400 transition hover:bg-white/[0.09] hover:text-white"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-4 sm:p-6">
            {children}
          </div>

          {footer && (
            <div className="shrink-0 border-t border-white/[0.08] bg-[#0c1624] px-4 py-3 sm:px-6 sm:py-3.5">
              {footer}
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
