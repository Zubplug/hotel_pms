'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type FrontDeskDropdownOption = {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  badgeColor?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
};

export interface FrontDeskDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: FrontDeskDropdownOption[];
  placeholder?: string;
  disabled?: boolean;
  emptyMessage?: string;
  loading?: boolean;
  size?: 'xs' | 'sm' | 'default';
  className?: string;
  panelClassName?: string;
  minPanelWidth?: number;
}

function useIsMobile(breakpoint = 639): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [breakpoint]);

  return isMobile;
}

/**
 * Portal-based dark/champagne dropdown matching Create Reservation's PremiumDropdown.
 * Uses an anchored floating panel on desktop and a touch-friendly bottom sheet on mobile (<640px).
 */
export function FrontDeskDropdown({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  disabled = false,
  emptyMessage = 'No options available',
  loading = false,
  size = 'sm',
  className,
  panelClassName,
  minPanelWidth,
}: FrontDeskDropdownProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  const reposition = useCallback(() => {
    if (!triggerRef.current || isMobile) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estHeight = Math.min(272, Math.max(88, options.length * 46 + 16));
    const openAbove = spaceBelow < estHeight + 8 && rect.top > estHeight + 8;
    const width = Math.max(rect.width, minPanelWidth ?? 0);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(rect.left, maxLeft);

    setPanelStyle({
      position: 'fixed',
      left,
      width,
      ...(openAbove
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
      zIndex: 9999,
    });
  }, [options.length, minPanelWidth, isMobile]);

  useEffect(() => {
    if (!open || isMobile) return;
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, reposition, isMobile]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (isMobile) return;
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        panelRef.current &&
        !panelRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const prevOverflow = isMobile ? document.body.style.overflow : '';
    if (isMobile) document.body.style.overflow = 'hidden';

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      if (isMobile) document.body.style.overflow = prevOverflow;
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, isMobile]);

  const heightClass =
    size === 'xs'
      ? 'h-7 rounded-lg px-2 text-xs gap-1.5'
      : size === 'sm'
        ? 'h-10 sm:h-9 rounded-xl px-3 text-xs gap-2'
        : 'h-12 rounded-xl px-4 text-sm gap-3';

  const optionsList = (
    <div className={cn('overflow-y-auto overscroll-contain p-1.5', isMobile ? 'max-h-[60dvh] p-2 space-y-0.5' : 'max-h-64')}>
      {options.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-slate-400">{emptyMessage}</p>
      ) : (
        options.map((opt) => {
          const isSel = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              disabled={opt.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!opt.disabled) {
                  onChange(opt.value);
                  setOpen(false);
                }
              }}
              className={cn(
                'group flex w-full items-center gap-2.5 rounded-xl border text-left transition-all duration-100',
                isMobile ? 'px-3 py-3' : 'px-2.5 py-2',
                isSel
                  ? 'bg-[#E5C17B]/12 border-[#E5C17B]/30'
                  : 'border-transparent hover:bg-white/[0.04]',
                opt.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
              )}
            >
              {opt.icon && (
                <span
                  className={cn(
                    'flex shrink-0 items-center justify-center rounded-lg border transition-colors',
                    isMobile ? 'h-8 w-8' : 'h-7 w-7',
                    isSel
                      ? 'bg-[#E5C17B]/20 border-[#E5C17B]/40 text-[#F3DDA8]'
                      : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 group-hover:bg-[#E5C17B]/12 group-hover:text-[#F3DDA8]',
                  )}
                >
                  {opt.icon}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    'block truncate font-semibold',
                    size === 'default' || isMobile ? 'text-sm' : 'text-xs',
                    isSel ? 'text-[#F3DDA8]' : 'text-[#F8F6F0]',
                  )}
                >
                  {opt.label}
                </span>
                {opt.sublabel && (
                  <span className="block truncate text-[11px] text-slate-400">{opt.sublabel}</span>
                )}
              </span>
              {opt.badge && (
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                    opt.badgeColor ?? 'bg-white/[0.06] text-slate-300',
                  )}
                >
                  {opt.badge}
                </span>
              )}
              {isSel && <Check className={cn('shrink-0 text-[#E5C17B]', isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5')} />}
            </button>
          );
        })
      )}
    </div>
  );

  const panel =
    open && typeof window !== 'undefined' ? (
      isMobile ? (
        <div
          className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/70 backdrop-blur-xs"
          style={{ animation: 'fdDdFade 0.14s ease-out both' }}
          onClick={() => setOpen(false)}
        >
          <style>{`@keyframes fdDdFade{from{opacity:0}to{opacity:1}}@keyframes fdDdSheet{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}`}</style>
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            style={{ animation: 'fdDdSheet 0.2s cubic-bezier(0.16,1,0.3,1) both' }}
            className={cn(
              'w-full max-w-md overflow-hidden rounded-t-3xl border-t border-x border-white/[0.12] bg-[#111216] text-[#F8F6F0] shadow-[0_-20px_60px_rgba(0,0,0,0.85)] pb-[max(0.75rem,env(safe-area-inset-bottom))]',
              panelClassName,
            )}
          >
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-white/20" />
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 pt-1 pb-2.5">
              <span className="truncate text-xs font-bold uppercase tracking-[0.14em] text-slate-300">
                {placeholder}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="Close options"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {optionsList}
          </div>
        </div>
      ) : (
        <div
          ref={panelRef}
          style={{
            ...panelStyle,
            animation: 'fdDropIn 0.16s cubic-bezier(0.16,1,0.3,1) both',
          }}
          className={cn(
            'pointer-events-auto overflow-hidden rounded-2xl border border-white/[0.12] bg-[#111216] text-[#F8F6F0] shadow-2xl shadow-black/80 backdrop-blur-xl',
            panelClassName,
          )}
        >
          <style>{`@keyframes fdDropIn{from{opacity:0;transform:translateY(-6px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}`}</style>
          {optionsList}
        </div>
      )
    ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((p) => !p);
        }}
        className={cn(
          'flex w-full items-center justify-between border text-left font-medium transition-all duration-200',
          heightClass,
          open
            ? 'border-[#E5C17B]/60 bg-[#111216] text-[#F8F6F0] ring-2 ring-[#E5C17B]/20 shadow-lg'
            : 'border-white/[0.1] bg-[#09090B] text-[#F8F6F0] hover:border-white/[0.2] hover:bg-[#14161D]',
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
          className,
        )}
      >
        {loading ? (
          <span className="flex items-center gap-2 text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
          </span>
        ) : selected ? (
          <span className="flex min-w-0 items-center gap-2">
            {selected.icon && (
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[#E5C17B]">
                {selected.icon}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate font-semibold text-[#F8F6F0]">{selected.label}</span>
              {selected.sublabel && size === 'default' && (
                <span className="block truncate text-xs text-slate-400">{selected.sublabel}</span>
              )}
            </span>
            {selected.badge && (
              <span
                className={cn(
                  'shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide',
                  selected.badgeColor ?? 'bg-[#E5C17B]/15 text-[#E5C17B]',
                )}
              >
                {selected.badge}
              </span>
            )}
          </span>
        ) : (
          <span className="truncate font-normal text-slate-500">{placeholder}</span>
        )}
        <ChevronDown
          className={cn(
            'shrink-0 text-slate-500 transition-transform duration-200',
            size === 'xs' ? 'h-3 w-3' : 'h-4 w-4',
            open && 'rotate-180 text-[#E5C17B]',
          )}
        />
      </button>
      {panel && createPortal(panel, document.body)}
    </>
  );
}
