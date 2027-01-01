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
        <div className="border-b border-[color:var(--line,rgba(22,36,30,0.08))] bg-[var(--canvas,#faf7f2)] p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted,#65756d)]" />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-9 w-full rounded-xl border border-[color:var(--line-strong,rgba(22,36,30,0.14))] bg-[var(--surface,#ffffff)] pl-8.5 pr-8 text-xs text-[var(--ink,#16241e)] placeholder:text-[var(--muted-light,#8d9b94)] focus:border-[var(--brand,#1e6b5c)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-line,rgba(30,107,92,0.2))]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted,#65756d)] hover:text-[var(--ink,#16241e)]"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
      <div className={`overflow-y-auto overscroll-contain p-1.5 ${isMobile ? 'max-h-[58dvh] space-y-1 p-2' : 'max-h-[280px] space-y-0.5'}`}>
        {filteredOptions.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-[var(--muted,#65756d)]">{emptyMessage}</div>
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
                  isMobile ? 'px-3 py-2.5' : 'px-2.5 py-2'
                } ${
                  isSel
                    ? 'border-[color:var(--brand-line,rgba(30,107,92,0.26))] bg-[var(--brand-soft,#edf5f3)]'
                    : 'border-transparent hover:bg-[var(--canvas-warm,#f2ece1)]/75'
                } ${opt.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
              >
                {opt.imageUrl ? (
                  <img
                    src={opt.imageUrl}
                    alt={opt.label}
                    className={`shrink-0 rounded-lg border border-[color:var(--line,rgba(22,36,30,0.08))] bg-[var(--canvas-warm,#f2ece1)] object-cover ${
                      isMobile ? 'h-10 w-10' : 'h-8 w-8'
                    }`}
                  />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate font-semibold ${
                      size === 'default' || isMobile ? 'text-sm' : 'text-xs'
                    } ${isSel ? 'text-[var(--brand-text,#18564a)]' : 'text-[var(--ink,#16241e)]'}`}
                  >
                    {opt.label}
                  </span>
                  {opt.description && (
                    <span className="block truncate text-[11px] text-[var(--muted,#65756d)]">
                      {opt.description}
                    </span>
                  )}
                </span>
                {opt.badge && (
                  <span className="shrink-0 rounded-full border border-[color:var(--line,rgba(22,36,30,0.08))] bg-[var(--canvas,#faf7f2)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-2,#35473f)]">
                    {opt.badge}
                  </span>
                )}
                {isSel && (
                  <Check
                    className={`shrink-0 text-[var(--brand,#1e6b5c)] ${isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5'}`}
                  />
                )}
              </button>
            );
          })
        )}
      </div>
    </>
  );

  const portalTarget =
    typeof window !== 'undefined'
      ? (triggerRef.current?.closest('.spa-portal') as HTMLElement | null) ?? document.body
      : null;

  const panel =
    open && portalTarget ? (
      isMobile ? (
        <div
          className="fixed inset-0 z-[10000] flex items-end justify-center bg-[#16241e]/45 backdrop-blur-[2px]"
          onClick={closeMenu}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel || placeholder}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md overflow-hidden rounded-t-3xl border-t border-x border-[color:var(--line-strong,rgba(22,36,30,0.14))] bg-[var(--surface,#ffffff)] text-[var(--ink,#16241e)] shadow-[0_-18px_48px_rgba(22,36,30,0.22)] pb-[max(0.75rem,env(safe-area-inset-bottom))] ${panelClassName}`}
          >
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-[var(--line-strong,rgba(22,36,30,0.18))]" />
            </div>
            <div className="flex items-center justify-between border-b border-[color:var(--line,rgba(22,36,30,0.08))] px-4 pt-1 pb-2.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--ink-2,#35473f)]">
                {ariaLabel || placeholder}
              </span>
              <button
                type="button"
                onClick={closeMenu}
                aria-label="Close"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-[color:var(--line,rgba(22,36,30,0.1))] bg-[var(--canvas,#faf7f2)] text-[var(--ink-2,#35473f)] hover:bg-[var(--canvas-warm,#f2ece1)]"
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
          className={`overflow-hidden rounded-2xl border border-[color:var(--line-strong,rgba(22,36,30,0.14))] bg-[var(--surface,#ffffff)] text-[var(--ink,#16241e)] shadow-[0_20px_48px_-16px_rgba(22,36,30,0.28)] ${panelClassName}`}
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
        className={`flex w-full items-center justify-between gap-2 border border-[color:var(--line-strong,rgba(22,36,30,0.14))] bg-[var(--surface,#ffffff)] text-left text-[var(--ink,#16241e)] shadow-[0_1px_2px_rgba(22,36,30,0.04)] transition hover:border-[color:var(--brand-line,rgba(30,107,92,0.35))] focus:border-[var(--brand,#1e6b5c)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-line,rgba(30,107,92,0.2))] disabled:cursor-not-allowed disabled:opacity-50 ${heightClass} ${
          open
            ? 'border-[var(--brand,#1e6b5c)] ring-2 ring-[var(--brand-line,rgba(30,107,92,0.2))]'
            : ''
        } ${className}`}
      >
        {selectedOption ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {selectedOption.imageUrl && (
              <img
                src={selectedOption.imageUrl}
                alt={selectedOption.label}
                className={`shrink-0 rounded-md border border-[color:var(--line,rgba(22,36,30,0.1))] bg-[var(--canvas-warm,#f2ece1)] object-cover ${
                  size === 'xs' ? 'h-4 w-4' : 'h-6 w-6'
                }`}
              />
            )}
            <span className="min-w-0 truncate font-semibold text-[var(--ink,#16241e)]">
              {selectedOption.label}
            </span>
          </span>
        ) : (
          <span className="truncate font-normal text-[var(--muted,#65756d)]">{placeholder}</span>
        )}
        <ChevronDown
          className={`shrink-0 text-[var(--muted,#65756d)] transition-transform duration-200 ${
            size === 'xs' ? 'h-3 w-3' : 'h-4 w-4'
          } ${open ? 'rotate-180 text-[var(--brand,#1e6b5c)]' : ''}`}
        />
      </button>
      {panel && portalTarget && createPortal(panel, portalTarget)}
    </>
  );
}
