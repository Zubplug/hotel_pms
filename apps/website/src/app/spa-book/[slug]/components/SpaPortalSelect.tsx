'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

function Check({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ChevronDown({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function Search({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function X({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export type SpaPortalSelectOption = {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  imageUrl?: string | null;
  disabled?: boolean;
};

export interface SpaPortalSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SpaPortalSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  emptyMessage?: string;
  className?: string;
  panelClassName?: string;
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

export function SpaPortalSelect({
  value,
  onValueChange,
  options,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  searchable,
  disabled = false,
  emptyMessage = 'No matching options',
  className = '',
  panelClassName = '',
  size = 'default',
  'aria-label': ariaLabel,
}: SpaPortalSelectProps) {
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
        (opt.description?.toLowerCase().includes(trimmed) ?? false),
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
    const width = Math.max(rect.width, showSearch ? 220 : 180);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(rect.left, maxLeft);

    setPanelStyle({
      position: 'fixed',
      left,
      width,
      zIndex: 10000,
      ...(openAbove ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
    });
  }, [isMobile, showSearch, filteredOptions.length]);

  useEffect(() => {
    if (!open) return;
    reposition();
    if (showSearch) {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      closeMenu();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    const handleResizeOrScroll = () => reposition();
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleResizeOrScroll);
    window.addEventListener('scroll', handleResizeOrScroll, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleResizeOrScroll);
      window.removeEventListener('scroll', handleResizeOrScroll, true);
    };
  }, [open, reposition, showSearch, closeMenu]);

  const heightClass =
    size === 'xs'
      ? 'h-8 px-2.5 text-[11px] rounded-lg'
      : size === 'sm'
        ? 'h-9 px-3 text-xs rounded-xl'
        : 'h-10 px-3.5 text-sm rounded-xl';

  const listBody = (
    <>
      {showSearch && (
        <div className="border-b border-white/[0.08] p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] pl-8 pr-7 text-xs text-white placeholder:text-slate-500 focus:border-[#d894a3]/60 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
      <div className={`overflow-y-auto p-1.5 ${isMobile ? 'max-h-[55vh]' : 'max-h-[260px]'}`}>
        {filteredOptions.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-500">{emptyMessage}</div>
        ) : (
          filteredOptions.map((opt) => {
            const isSel = opt.value === value;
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
                className={`group flex w-full items-center gap-2.5 rounded-xl border text-left transition ${
                  isMobile ? 'px-3 py-3' : 'px-2.5 py-2'
                } ${
                  isSel
                    ? 'border-[#d894a3]/40 bg-[#d894a3]/[0.14]'
                    : 'border-transparent hover:bg-white/[0.06]'
                } ${opt.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
              >
                {opt.imageUrl ? (
                  <img
                    src={opt.imageUrl}
                    alt={opt.label}
                    className={`shrink-0 rounded-lg border border-white/[0.12] object-cover ${
                      isMobile ? 'h-9 w-9' : 'h-8 w-8'
                    }`}
                  />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate font-semibold ${
                      size === 'default' || isMobile ? 'text-sm' : 'text-xs'
                    } ${isSel ? 'text-[#f2c8d1]' : 'text-[#F8F6F0]'}`}
                  >
                    {opt.label}
                  </span>
                  {opt.description && (
                    <span className="block truncate text-[11px] text-slate-400">{opt.description}</span>
                  )}
                </span>
                {opt.badge && (
                  <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                    {opt.badge}
                  </span>
                )}
                {isSel && (
                  <Check className={`shrink-0 text-[#d894a3] ${isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'}`} />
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
          onClick={closeMenu}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel || placeholder}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md overflow-hidden rounded-t-3xl border-t border-x border-white/[0.12] bg-[#0e141f] text-[#F8F6F0] shadow-[0_-20px_60px_rgba(0,0,0,0.85)] pb-[max(0.75rem,env(safe-area-inset-bottom))] ${panelClassName}`}
          >
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-white/20" />
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 pt-1 pb-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                {ariaLabel || placeholder}
              </span>
              <button
                type="button"
                onClick={closeMenu}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] text-slate-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {listBody}
          </div>
        </div>
      ) : (
        <div
          ref={panelRef}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          style={panelStyle}
          className={`overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0e141f] text-[#F8F6F0] shadow-2xl shadow-black/70 ${panelClassName}`}
        >
          {listBody}
        </div>
      )
    ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        className={`flex w-full items-center justify-between gap-2 border border-white/[0.12] bg-[#08111e] text-left text-[#F8F6F0] transition hover:border-white/[0.2] focus:border-[#d894a3]/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${heightClass} ${
          open ? 'border-[#d894a3]/60 ring-2 ring-[#d894a3]/15' : ''
        } ${className}`}
      >
        {selectedOption ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {selectedOption.imageUrl && (
              <img
                src={selectedOption.imageUrl}
                alt={selectedOption.label}
                className={`shrink-0 rounded-md border border-white/[0.12] object-cover ${
                  size === 'xs' ? 'h-4 w-4' : 'h-5 w-5'
                }`}
              />
            )}
            <span className="min-w-0 truncate font-semibold text-[#F8F6F0]">
              {selectedOption.label}
            </span>
          </span>
        ) : (
          <span className="truncate font-normal text-slate-400">{placeholder}</span>
        )}
        <ChevronDown
          className={`shrink-0 text-slate-400 transition-transform duration-200 ${
            size === 'xs' ? 'h-3 w-3' : 'h-4 w-4'
          } ${open ? 'rotate-180 text-[#d894a3]' : ''}`}
        />
      </button>
      {panel && createPortal(panel, document.body)}
    </>
  );
}
