'use client';

import React, { useMemo, useState } from 'react';
import { Select as SelectPrimitive } from '@base-ui/react/select';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SpaSelectOption = {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
};

const EMPTY_SENTINEL = '__SPA_SELECT_EMPTY__';

function toInternal(val: string): string {
  return val === '' ? EMPTY_SENTINEL : val;
}

function fromInternal(val: string | null): string {
  if (!val || val === EMPTY_SENTINEL) return '';
  return val;
}

export function SpaSelect({
  value,
  onValueChange,
  options,
  placeholder = 'Select an option…',
  searchPlaceholder = 'Filter options…',
  searchable,
  disabled = false,
  className,
  size = 'default',
  'aria-label': ariaLabel,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: SpaSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'default';
  'aria-label'?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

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

  const SelectedIcon = selectedOption?.icon;

  return (
    <SelectPrimitive.Root
      value={toInternal(value)}
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery('');
      }}
      onValueChange={(nextVal) => {
        onValueChange(fromInternal(typeof nextVal === 'string' ? nextVal : null));
      }}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(
          'group flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-white/[0.11] bg-[#08111e] text-left text-slate-100 outline-none transition-all select-none',
          'hover:border-white/[0.2] hover:bg-[#0b1728]',
          'focus-visible:border-[#d894a3]/60 focus-visible:ring-2 focus-visible:ring-[#d894a3]/20',
          'data-[popup-open]:border-[#d894a3]/60 data-[popup-open]:ring-2 data-[popup-open]:ring-[#d894a3]/20',
          'disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm' ? 'h-9 px-2.5 text-xs' : 'h-10 px-3 text-sm',
          className,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
          {SelectedIcon && (
            <SelectedIcon className="h-3.5 w-3.5 shrink-0 text-[#d894a3]" />
          )}
          <span
            className={cn(
              'truncate',
              selectedOption ? 'font-medium text-white' : 'text-slate-500',
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="shrink-0 rounded-md border border-white/[0.09] bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
              {selectedOption.badge}
            </span>
          )}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-data-[popup-open]:rotate-180 group-data-[popup-open]:text-[#d894a3]" />
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          side="bottom"
          sideOffset={6}
          align="start"
          alignItemWithTrigger={false}
          className="isolate z-[1100]"
        >
          <SelectPrimitive.Popup
            className={cn(
              'relative z-[1100] w-(--anchor-width) min-w-[200px] max-w-[min(92vw,420px)] overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0c1624] text-slate-100 shadow-2xl shadow-black/60 ring-1 ring-white/[0.05]',
              'origin-(--transform-origin) duration-150',
              'data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95',
              'data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
            )}
          >
            {showSearch && (
              <div className="border-b border-white/[0.07] bg-[#08111e]/80 p-2">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      // Keep typing inside the search field without triggering Base UI typeahead navigation.
                      e.stopPropagation();
                    }}
                    placeholder={searchPlaceholder}
                    className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#0c1624] pl-8 pr-2.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/50"
                  />
                </div>
              </div>
            )}

            <SelectPrimitive.List className="max-h-64 overflow-y-auto overscroll-contain p-1.5 space-y-0.5">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-slate-500">
                  No matching options
                </div>
              ) : (
                filteredOptions.map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <SelectPrimitive.Item
                      key={toInternal(opt.value)}
                      value={toInternal(opt.value)}
                      disabled={opt.disabled}
                      className={cn(
                        'relative flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs outline-none transition-colors select-none',
                        'hover:bg-white/[0.06] data-[highlighted]:bg-white/[0.07]',
                        'data-[selected]:bg-[#d894a3]/[0.14] data-[selected]:text-white',
                        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
                      )}
                    >
                      {Icon && (
                        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d894a3]" />
                      )}
                      <div className="min-w-0 flex-1 pr-6">
                        <div className="flex items-center gap-1.5">
                          <SelectPrimitive.ItemText className="truncate font-medium text-slate-100">
                            {opt.label}
                          </SelectPrimitive.ItemText>
                          {opt.badge && (
                            <span className="shrink-0 rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium text-slate-300">
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        {opt.description && (
                          <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-400">
                            {opt.description}
                          </p>
                        )}
                      </div>
                      <SelectPrimitive.ItemIndicator
                        render={
                          <span className="pointer-events-none absolute right-2.5 top-2.5 flex h-4 w-4 items-center justify-center text-[#d894a3]" />
                        }
                      >
                        <Check className="h-3.5 w-3.5" />
                      </SelectPrimitive.ItemIndicator>
                    </SelectPrimitive.Item>
                  );
                })
              )}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
