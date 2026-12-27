'use client';

import * as React from 'react';
import { format } from 'date-fns';
import { Calendar as CalendarIcon, Clock, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FRONTDESK_SELECT_CONTENT_CLASS } from '@/components/frontdesk/frontdesk-modal-shell';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const BASE_MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

function parseYmd(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(year, month, day);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function parseHHMM(value?: string | null): { hour: string; minute: string } {
  const m = /^(\d{1,2}):(\d{2})/.exec((value || '').trim());
  if (!m) return { hour: '12', minute: '00' };
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return {
    hour: String(h).padStart(2, '0'),
    minute: String(min).padStart(2, '0'),
  };
}

function minuteOptionsFor(current: string): string[] {
  if (BASE_MINUTES.includes(current)) return BASE_MINUTES;
  return [...BASE_MINUTES, current].sort();
}

const FRONTDESK_CALENDAR_CLASS =
  'dark bg-[#111216] text-[#F8F6F0] p-3 [--cell-size:--spacing(8)]';

const FRONTDESK_POPOVER_CLASS =
  'dark w-auto border border-white/[0.12] bg-[#111216] p-0 text-[#F8F6F0] shadow-[0_24px_64px_rgba(0,0,0,0.85)]';

interface FrontDeskDatePickerProps {
  value: string;
  onChange: (ymd: string) => void;
  minDate?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function FrontDeskDatePicker({
  value,
  onChange,
  minDate,
  placeholder = 'Select date',
  disabled,
  className,
}: FrontDeskDatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selected = React.useMemo(() => parseYmd(value), [value]);
  const min = React.useMemo(() => parseYmd(minDate), [minDate]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            disabled={disabled}
            className={cn(
              'flex h-9 w-full items-center gap-2 rounded-xl border border-white/10 bg-[#09090B] px-3 text-left text-xs text-white transition-colors hover:border-white/20 focus:border-[#E5C17B]/60 focus:outline-none focus:ring-2 focus:ring-[#E5C17B]/20 disabled:cursor-not-allowed disabled:opacity-50',
              !selected && 'text-slate-500',
              className,
            )}
          />
        }
      >
        <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-[#E5C17B]/80" />
        <span className="truncate font-medium">
          {selected ? format(selected, 'dd MMM yyyy') : placeholder}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className={FRONTDESK_POPOVER_CLASS}>
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected ?? min}
          onSelect={(date) => {
            if (date) {
              onChange(format(date, 'yyyy-MM-dd'));
              setOpen(false);
            }
          }}
          disabled={min ? (date) => date < min : undefined}
          className={FRONTDESK_CALENDAR_CLASS}
        />
      </PopoverContent>
    </Popover>
  );
}

interface FrontDeskTimePickerProps {
  value: string;
  onChange: (hhmm: string) => void;
  disabled?: boolean;
  className?: string;
}

export function FrontDeskTimePicker({
  value,
  onChange,
  disabled,
  className,
}: FrontDeskTimePickerProps) {
  const { hour, minute } = React.useMemo(() => parseHHMM(value), [value]);
  const minutes = React.useMemo(() => minuteOptionsFor(minute), [minute]);

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1 rounded-xl border border-white/15 bg-[#111216] px-2 py-1',
        disabled && 'opacity-50',
        className,
      )}
    >
      <Clock className="mr-0.5 h-3.5 w-3.5 shrink-0 text-[#E5C17B]/80" />
      <Select
        value={hour}
        disabled={disabled}
        onValueChange={(v) => {
          if (v) onChange(`${v}:${minute}`);
        }}
      >
        <SelectTrigger className="h-7 w-[54px] border-0 bg-transparent px-1.5 text-xs font-mono font-semibold text-white shadow-none focus:ring-1 focus:ring-[#E5C17B]/40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className={cn(FRONTDESK_SELECT_CONTENT_CLASS, 'max-h-56 min-w-[68px]')}>
          {HOURS.map((h) => (
            <SelectItem key={h} value={h} className="font-mono text-xs">
              {h}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="font-mono text-xs font-bold text-slate-400">:</span>
      <Select
        value={minute}
        disabled={disabled}
        onValueChange={(v) => {
          if (v) onChange(`${hour}:${v}`);
        }}
      >
        <SelectTrigger className="h-7 w-[54px] border-0 bg-transparent px-1.5 text-xs font-mono font-semibold text-white shadow-none focus:ring-1 focus:ring-[#E5C17B]/40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className={cn(FRONTDESK_SELECT_CONTENT_CLASS, 'max-h-56 min-w-[68px]')}>
          {minutes.map((m) => (
            <SelectItem key={m} value={m} className="font-mono text-xs">
              {m}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface FrontDeskDateTimePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
}

export function FrontDeskDateTimePicker({
  value,
  onChange,
  placeholder = 'Select date & time',
  disabled,
  clearable = true,
  className,
}: FrontDeskDateTimePickerProps) {
  const [open, setOpen] = React.useState(false);

  const [datePart, timePart] = React.useMemo(() => {
    if (!value) return ['', '09:00'] as const;
    const [d = '', t = '09:00'] = value.split('T');
    return [d, t.slice(0, 5) || '09:00'] as const;
  }, [value]);

  const selectedDate = React.useMemo(() => parseYmd(datePart), [datePart]);
  const { hour, minute } = React.useMemo(() => parseHHMM(timePart), [timePart]);
  const minutes = React.useMemo(() => minuteOptionsFor(minute), [minute]);

  const updateDateTime = (nextDate: Date | undefined, nextHour: string, nextMinute: string) => {
    if (!nextDate) {
      onChange('');
      return;
    }
    onChange(`${format(nextDate, 'yyyy-MM-dd')}T${nextHour}:${nextMinute}`);
  };

  const displayLabel = selectedDate
    ? `${format(selectedDate, 'dd MMM yyyy')} · ${hour}:${minute}`
    : placeholder;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative">
        <PopoverTrigger
          render={
            <button
              type="button"
              disabled={disabled}
              className={cn(
                'flex h-9 w-full items-center gap-2 rounded-xl border border-white/10 bg-[#09090B] px-3 text-left text-xs text-white transition-colors hover:border-white/20 focus:border-[#E5C17B]/60 focus:outline-none focus:ring-2 focus:ring-[#E5C17B]/20 disabled:cursor-not-allowed disabled:opacity-50',
                clearable && selectedDate && 'pr-8',
                !selectedDate && 'text-slate-500',
                className,
              )}
            />
          }
        >
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-[#E5C17B]/80" />
          <span className="truncate font-medium tabular-nums">{displayLabel}</span>
        </PopoverTrigger>
        {clearable && selectedDate && !disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            aria-label="Clear date and time"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-500 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
      <PopoverContent align="start" className={FRONTDESK_POPOVER_CLASS}>
        <Calendar
          mode="single"
          selected={selectedDate}
          defaultMonth={selectedDate}
          onSelect={(date) => {
            if (date) {
              updateDateTime(date, hour, minute);
            }
          }}
          className={FRONTDESK_CALENDAR_CLASS}
        />
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0D0E12] px-3 py-2.5">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
            <Clock className="h-3.5 w-3.5 text-[#E5C17B]/80" />
            Time
          </span>
          <div className="flex items-center gap-1">
            <Select
              value={hour}
              onValueChange={(v) => {
                if (v) updateDateTime(selectedDate ?? new Date(), v, minute);
              }}
            >
              <SelectTrigger className="h-7 w-[58px] border border-white/10 bg-[#14161D] px-2 text-xs font-mono font-semibold text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={cn(FRONTDESK_SELECT_CONTENT_CLASS, 'max-h-56 min-w-[68px]')}>
                {HOURS.map((h) => (
                  <SelectItem key={h} value={h} className="font-mono text-xs">
                    {h}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="font-mono text-xs font-bold text-slate-400">:</span>
            <Select
              value={minute}
              onValueChange={(v) => {
                if (v) updateDateTime(selectedDate ?? new Date(), hour, v);
              }}
            >
              <SelectTrigger className="h-7 w-[58px] border border-white/10 bg-[#14161D] px-2 text-xs font-mono font-semibold text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={cn(FRONTDESK_SELECT_CONTENT_CLASS, 'max-h-56 min-w-[68px]')}>
                {minutes.map((m) => (
                  <SelectItem key={m} value={m} className="font-mono text-xs">
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg bg-[#E5C17B] px-2.5 py-1 text-[11px] font-bold text-[#09090B] hover:bg-[#f0cf8c]"
          >
            Done
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
