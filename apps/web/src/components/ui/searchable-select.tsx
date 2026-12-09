'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SearchableSelectOption = { value: string; label: string; searchText?: string };

type SearchableSelectProps = {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  emptyMessage?: string;
  dark?: boolean;
};

export function SearchableSelect({
  value: controlledValue,
  defaultValue = '',
  onChange,
  options,
  placeholder = 'Select an option',
  searchPlaceholder = 'Search options…',
  name,
  required,
  disabled,
  className,
  inputClassName,
  emptyMessage = 'No matching options',
  dark = false,
}: SearchableSelectProps) {
  const [internalValue, setInternalValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const value = controlledValue ?? internalValue;
  const selected = options.find((option) => option.value === value);
  const filteredOptions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return options;
    return options.filter((option) => `${option.label} ${option.searchText || ''}`.toLowerCase().includes(normalizedQuery));
  }, [options, query]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root) return;
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (!root.contains(event.target as Node) && !path.includes(root)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  useEffect(() => {
    if (open) window.requestAnimationFrame(() => searchRef.current?.focus());
    if (!open) setActiveIndex(0);
  }, [open]);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(filteredOptions.length - 1, 0)));
  }, [filteredOptions.length]);

  const choose = (nextValue: string) => {
    setInternalValue(nextValue);
    onChange?.(nextValue);
    setQuery('');
    setOpen(false);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, filteredOptions.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(filteredOptions.length - 1, 0));
    } else if (event.key === 'Enter' && filteredOptions[activeIndex]) {
      event.preventDefault();
      choose(filteredOptions[activeIndex].value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      {name && <input type="hidden" name={name} value={value} required={required} />}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-3 rounded-lg border px-3 text-left text-sm shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50',
          dark
            ? 'border-white/[0.1] bg-[#14161D] text-[#F8F6F0] hover:border-[#E5C17B]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5C17B]/20'
            : 'border-input bg-background hover:border-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/30',
          inputClassName,
        )}
      >
        <span className={cn('truncate', !selected && (dark ? 'text-zinc-500' : 'text-muted-foreground'))}>{selected?.label || placeholder}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', dark ? 'text-zinc-400' : 'text-muted-foreground', open && 'rotate-180')} />
      </button>
      {open && (
        <div className={cn(
          'absolute left-0 right-0 top-[calc(100%+0.35rem)] z-[100] overflow-hidden rounded-xl border p-1.5 shadow-2xl',
          dark
            ? 'border-white/[0.1] bg-[#111216] text-[#F8F6F0] shadow-[0_24px_64px_rgba(0,0,0,0.85)]'
            : 'border-border/70 bg-popover text-popover-foreground ring-1 ring-black/10',
        )}>
          <div className={cn('flex items-center gap-2 rounded-lg border px-2.5', dark ? 'border-white/[0.08] bg-[#0D0E12]' : 'border-border/70')}>
            <Search className={cn('h-4 w-4 shrink-0', dark ? 'text-zinc-400' : 'text-muted-foreground')} />
            <input
              ref={searchRef}
              value={query}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
              onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchPlaceholder}
              className={cn('h-9 min-w-0 flex-1 bg-transparent text-sm outline-none', dark ? 'text-[#F8F6F0] placeholder:text-zinc-500' : 'placeholder:text-muted-foreground')}
            />
          </div>
          <div role="listbox" className="mt-1 max-h-56 overflow-y-auto">
            {filteredOptions.length ? filteredOptions.map((option, index) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                data-active={index === activeIndex ? 'true' : undefined}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(option.value)}
                className={cn(
                  'flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition focus:outline-none',
                  dark
                    ? 'text-zinc-200 hover:bg-[#E5C17B]/12 focus:bg-[#E5C17B]/12 data-[active=true]:bg-[#E5C17B]/12 hover:text-[#F8F6F0]'
                    : 'hover:bg-orange-50 focus:bg-orange-50 data-[active=true]:bg-orange-50',
                )}
              >
                <span className="truncate">{option.label}</span>
                {option.value === value && <Check className={cn('h-4 w-4 shrink-0', dark ? 'text-[#E5C17B]' : 'text-orange-600')} />}
              </button>
            )) : <p className={cn('px-3 py-4 text-center text-xs', dark ? 'text-zinc-500' : 'text-muted-foreground')}>{emptyMessage}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
