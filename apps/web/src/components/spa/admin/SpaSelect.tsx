'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SpaSelectOption = {
  value: string;
  label: string;
  description?: string;
  sublabel?: string;
  badge?: string;
  badgeColor?: string;
  imageUrl?: string | null;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
};

export interface SpaSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SpaSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  loading?: boolean;
  emptyMessage?: string;
  className?: string;
  panelClassName?: string;
  minPanelWidth?: number;
  size?: 'xs' | 'sm' | 'default';
  'aria-label'?: string;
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
 * Portal-based Spa dropdown mirroring FrontDeskDropdown's architecture and polish:
 * - Smart anchored floating panel on desktop (flips above near viewport bottom, never clipped)
 * - Touch-friendly bottom sheet on mobile (<640px)
 * - Optional search bar for long option lists (7+ items by default)
 * - Bordered icon chips, badges, descriptions, and smooth animations
 */
export function SpaSelect({
  value,
  onValueChange,
  options,
  placeholder = 'Select…',
  searchPlaceholder = 'Filter options…',
  searchable,
  disabled = false,
  loading = false,
  emptyMessage = 'No matching options',
  className,
  panelClassName,
  minPanelWidth,
  size = 'default',
  'aria-label': ariaLabel,
}: SpaSelectProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable ?? options.length >= 7;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!showSearch || !trimmed) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(trimmed) ||
        opt.value.toLowerCase().includes(trimmed) ||
        (opt.description?.toLowerCase().includes(trimmed) ?? false) ||
        (opt.sublabel?.toLowerCase().includes(trimmed) ?? false),
    );
  }, [options, query, showSearch]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  const reposition = useCallback(() => {
    if (!triggerRef.current || isMobile) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const searchAllowance = showSearch ? 52 : 0;
    const estHeight = Math.min(320, Math.max(96, filteredOptions.length * 46 + 16 + searchAllowance));
    const openAbove = spaceBelow < estHeight + 8 && rect.top > estHeight + 8;
    const width = Math.max(rect.width, minPanelWidth ?? 0, showSearch ? 220 : 180);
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
  }, [filteredOptions.length, minPanelWidth, isMobile, showSearch]);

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
        closeMenu();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu();
        triggerRef.current?.focus();
      }
    };
    const prevOverflow = isMobile ? document.body.style.overflow : '';
    if (isMobile) document.body.style.overflow = 'hidden';

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    if (showSearch && !isMobile) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    return () => {
      if (isMobile) document.body.style.overflow = prevOverflow;
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, isMobile, showSearch, closeMenu]);

  const heightClass =
    size === 'xs'
      ? 'h-7 rounded-lg px-2 text-xs gap-1.5'
      : size === 'sm'
        ? 'h-10 sm:h-9 rounded-xl px-3 text-xs gap-2'
        : 'h-10 rounded-xl px-3.5 text-sm gap-2.5';

  const SelectedIcon = selectedOption?.icon;

  const optionsList = (
    <>
      {showSearch && (
        <div className="border-b border-white/[0.08] bg-black/25 p-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder={searchPlaceholder}
              className="h-8 w-full rounded-lg border border-white/[0.09] bg-[#09090B] pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#d894a3]/55"
            />
          </div>
        </div>
      )}
      <div
        className={cn(
          'overflow-y-auto overscroll-contain p-1.5',
          isMobile ? 'max-h-[60dvh] p-2 space-y-0.5' : 'max-h-64 space-y-0.5',
        )}
      >
        {filteredOptions.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-slate-400">{emptyMessage}</p>
        ) : (
          filteredOptions.map((opt) => {
            const Icon = opt.icon;
            const isSel = opt.value === value;
            const subText = opt.sublabel ?? opt.description;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={opt.disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (!opt.disabled) {
                    onValueChange(opt.value);
                    closeMenu();
                  }
                }}
                className={cn(
                  'group flex w-full items-center gap-2.5 rounded-xl border text-left transition-all duration-100',
                  isMobile ? 'px-3 py-3' : 'px-2.5 py-2',
                  isSel
                    ? 'border-[#d894a3]/35 bg-[#d894a3]/[0.12]'
                    : 'border-transparent hover:bg-white/[0.05]',
                  opt.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
                )}
              >
                {opt.imageUrl ? (
                  <img
                    src={opt.imageUrl}
                    alt={opt.label}
                    className={cn(
                      'shrink-0 rounded-lg border border-white/[0.12] object-cover',
                      isMobile ? 'h-9 w-9' : 'h-8 w-8',
                    )}
                  />
                ) : Icon ? (
                  <span
                    className={cn(
                      'flex shrink-0 items-center justify-center rounded-lg border transition-colors',
                      isMobile ? 'h-8 w-8' : 'h-7 w-7',
                      isSel
                        ? 'border-[#d894a3]/45 bg-[#d894a3]/20 text-[#f2c8d1]'
                        : 'border-white/[0.08] bg-white/[0.04] text-slate-400 group-hover:bg-[#d894a3]/12 group-hover:text-[#f2c8d1]',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                ) : null}
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block truncate font-semibold',
                      size === 'default' || isMobile ? 'text-sm' : 'text-xs',
                      isSel ? 'text-[#f2c8d1]' : 'text-[#F8F6F0]',
                    )}
                  >
                    {opt.label}
                  </span>
                  {subText && (
                    <span className="block truncate text-[11px] text-slate-400">{subText}</span>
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
                {isSel && (
                  <Check
                    className={cn(
                      'shrink-0 text-[#d894a3]',
                      isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5',
                    )}
                  />
                )}
              </button>
            );
          })
        )}
      </div>
    </>
  );

  const panel =
    open && typeof window !== 'undefined' ? (
      isMobile ? (
        <div
          className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/70 backdrop-blur-xs"
          style={{ animation: 'spaDdFade 0.14s ease-out both' }}
          onClick={closeMenu}
        >
          <style>{`@keyframes spaDdFade{from{opacity:0}to{opacity:1}}@keyframes spaDdSheet{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}`}</style>
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel || placeholder}
            onClick={(e) => e.stopPropagation()}
            style={{ animation: 'spaDdSheet 0.2s cubic-bezier(0.16,1,0.3,1) both' }}
            className={cn(
              'w-full max-w-md overflow-hidden rounded-t-3xl border-t border-x border-white/[0.12] bg-[#0e141f] text-[#F8F6F0] shadow-[0_-20px_60px_rgba(0,0,0,0.85)] pb-[max(0.75rem,env(safe-area-inset-bottom))]',
              panelClassName,
            )}
          >
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-white/20" />
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 pt-1 pb-2.5">
              <span className="truncate text-xs font-bold uppercase tracking-[0.14em] text-slate-300">
                {ariaLabel || placeholder}
              </span>
              <button
                type="button"
                onClick={closeMenu}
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
          role="listbox"
          aria-label={ariaLabel || placeholder}
          style={{
            ...panelStyle,
            animation: 'spaDropIn 0.16s cubic-bezier(0.16,1,0.3,1) both',
          }}
          className={cn(
            'pointer-events-auto overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0e141f] text-[#F8F6F0] shadow-2xl shadow-black/80 backdrop-blur-xl',
            panelClassName,
          )}
        >
          <style>{`@keyframes spaDropIn{from{opacity:0;transform:translateY(-6px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}`}</style>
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
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((p) => !p);
        }}
        className={cn(
          'flex w-full min-w-0 items-center justify-between border text-left font-medium transition-all duration-200 select-none',
          heightClass,
          open
            ? 'border-[#d894a3]/60 bg-[#0e141f] text-[#F8F6F0] ring-2 ring-[#d894a3]/20 shadow-lg'
            : 'border-white/[0.11] bg-[#08111e] text-[#F8F6F0] hover:border-white/[0.2] hover:bg-[#0e1a2b]',
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
          className,
        )}
      >
        {loading ? (
          <span className="flex items-center gap-2 text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
          </span>
        ) : selectedOption ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {selectedOption.imageUrl ? (
              <img
                src={selectedOption.imageUrl}
                alt={selectedOption.label}
                className={cn(
                  'shrink-0 rounded-md border border-white/[0.12] object-cover',
                  size === 'xs' ? 'h-4 w-4' : 'h-5 w-5',
                )}
              />
            ) : SelectedIcon ? (
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[#d894a3]">
                <SelectedIcon className="h-3 w-3" />
              </span>
            ) : null}
            <span className="min-w-0 truncate font-semibold text-[#F8F6F0]">
              {selectedOption.label}
            </span>
            {selectedOption.badge && (
              <span
                className={cn(
                  'shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide',
                  selectedOption.badgeColor ?? 'bg-[#d894a3]/15 text-[#f2c8d1]',
                )}
              >
                {selectedOption.badge}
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
            open && 'rotate-180 text-[#d894a3]',
          )}
        />
      </button>
      {panel && createPortal(panel, document.body)}
    </>
  );
}
