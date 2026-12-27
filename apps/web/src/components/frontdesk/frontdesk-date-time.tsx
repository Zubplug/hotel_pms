'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { addDays, format, isSameDay } from 'date-fns';
import {
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  Clock,
  Sparkles,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const BASE_MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

const DATE_TIME_PRESETS = [
  { label: '6:00 AM', hour: '06', minute: '00' },
  { label: '7:00 AM', hour: '07', minute: '00' },
  { label: '9:00 AM', hour: '09', minute: '00' },
  { label: '12:00 PM', hour: '12', minute: '00' },
  { label: '2:00 PM', hour: '14', minute: '00' },
  { label: '6:00 PM', hour: '18', minute: '00' },
  { label: '9:00 PM', hour: '21', minute: '00' },
];

const TIME_ONLY_PRESETS = [
  { label: '10:00', hour: '10', minute: '00' },
  { label: '12:00', hour: '12', minute: '00' },
  { label: '13:00', hour: '13', minute: '00' },
  { label: '14:00', hour: '14', minute: '00' },
  { label: '16:00', hour: '16', minute: '00' },
  { label: '18:00', hour: '18', minute: '00' },
  { label: '20:00', hour: '20', minute: '00' },
];

function useIsMobile(breakpoint = 639): boolean {
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [breakpoint]);

  return isMobile;
}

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

function format12Hour(hour: string, minute: string): string {
  const h = Number(hour);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${minute} ${period}`;
}

function minuteOptionsFor(current: string): string[] {
  return BASE_MINUTES.includes(current) ? BASE_MINUTES : [...BASE_MINUTES, current].sort();
}

const FRONTDESK_CALENDAR_CLASS =
  'dark bg-transparent text-[#F8F6F0] p-3 [--cell-size:--spacing(9)] sm:[--cell-size:--spacing(8)]';

const FRONTDESK_POPOVER_CLASS =
  'dark w-auto overflow-hidden rounded-2xl border border-white/[0.12] bg-[#111216] p-0 text-[#F8F6F0] shadow-[0_28px_72px_rgba(0,0,0,0.88)] backdrop-blur-xl';

const PICKER_ANIM_CSS = `
@keyframes fdStepInRight {
  from { opacity: 0; transform: translateX(10px); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes fdStepInLeft {
  from { opacity: 0; transform: translateX(-10px); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes fdSheetUp {
  from { opacity: 0; transform: translateY(24px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes fdFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}
`;

/** Bottom-sheet container used on mobile (<640px) so pickers never clip off-screen. */
function MobilePickerSheet({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open || typeof window === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/70 backdrop-blur-xs"
      style={{ animation: 'fdFadeIn 0.14s ease-out both' }}
      onClick={onClose}
    >
      <style>{PICKER_ANIM_CSS}</style>
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: 'fdSheetUp 0.2s cubic-bezier(0.16,1,0.3,1) both' }}
        className="dark w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-t-3xl border-t border-x border-white/[0.12] bg-[#111216] text-[#F8F6F0] shadow-[0_-20px_60px_rgba(0,0,0,0.85)] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex justify-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-white/20" />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Dual-column tactile Hour / Minute selector used by both Time and DateTime pickers. */
function TimeDialColumns({
  hour,
  minute,
  onSelectHour,
  onSelectMinute,
  presets,
  showNowPreset = false,
}: {
  hour: string;
  minute: string;
  onSelectHour: (h: string) => void;
  onSelectMinute: (m: string) => void;
  presets: Array<{ label: string; hour: string; minute: string }>;
  showNowPreset?: boolean;
}) {
  const minutes = React.useMemo(() => minuteOptionsFor(minute), [minute]);
  const hourListRef = React.useRef<HTMLDivElement>(null);
  const minListRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const activeHour = hourListRef.current?.querySelector<HTMLButtonElement>('[data-active="true"]');
    activeHour?.scrollIntoView({ block: 'center' });
    const activeMin = minListRef.current?.querySelector<HTMLButtonElement>('[data-active="true"]');
    activeMin?.scrollIntoView({ block: 'center' });
  }, []);

  const handleSetNow = () => {
    const now = new Date();
    onSelectHour(String(now.getHours()).padStart(2, '0'));
    const snapped = Math.round(now.getMinutes() / 5) * 5;
    onSelectMinute(String(snapped === 60 ? 55 : snapped).padStart(2, '0'));
  };

  return (
    <div className="space-y-3">
      {/* Live digital readout */}
      <div className="flex items-center justify-between rounded-xl border border-[#E5C17B]/25 bg-gradient-to-r from-[#E5C17B]/[0.08] via-[#E5C17B]/[0.04] to-transparent px-3.5 py-2.5">
        <div className="flex items-baseline gap-1 font-mono">
          <span className="text-2xl font-bold tracking-tight text-[#F3DDA8] tabular-nums">{hour}</span>
          <span className="text-xl font-bold text-[#E5C17B]/60">:</span>
          <span className="text-2xl font-bold tracking-tight text-[#F3DDA8] tabular-nums">{minute}</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#09090B]/80 px-2.5 py-1 text-[11px] font-semibold text-slate-300 tabular-nums">
          <Clock className="h-3 w-3 text-[#E5C17B]" />
          {format12Hour(hour, minute)}
        </span>
      </div>

      {/* Quick hospitality presets */}
      <div className="flex flex-wrap gap-1.5">
        {showNowPreset && (
          <button
            type="button"
            onClick={handleSetNow}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E5C17B]/35 bg-[#E5C17B]/10 px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-[10px] font-bold text-[#F3DDA8] transition hover:bg-[#E5C17B]/20"
          >
            <Sparkles className="h-3 w-3 sm:h-2.5 sm:w-2.5" />
            Now
          </button>
        )}
        {presets.map((p) => {
          const active = p.hour === hour && p.minute === minute;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                onSelectHour(p.hour);
                onSelectMinute(p.minute);
              }}
              className={cn(
                'rounded-lg border px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-[10px] font-semibold tabular-nums transition',
                active
                  ? 'border-[#E5C17B]/60 bg-[#E5C17B]/20 text-[#F3DDA8]'
                  : 'border-white/[0.08] bg-[#09090B] text-slate-400 hover:border-white/20 hover:text-white',
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Dual scrollable Hour / Minute columns */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <p className="px-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Hour (24h)</p>
          <div
            ref={hourListRef}
            className="h-52 sm:h-44 overflow-y-auto overscroll-contain rounded-xl border border-white/[0.08] bg-[#09090B] p-1 space-y-0.5"
          >
            {HOURS.map((h) => {
              const active = h === hour;
              return (
                <button
                  key={h}
                  type="button"
                  data-active={active}
                  onClick={() => onSelectHour(h)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-3 py-2.5 sm:px-2.5 sm:py-1.5 text-sm sm:text-xs font-mono tabular-nums transition',
                    active
                      ? 'bg-[#E5C17B] font-bold text-[#09090B] shadow-sm'
                      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white',
                  )}
                >
                  <span>{h}</span>
                  <span className={cn('text-[10px] sm:text-[9px]', active ? 'text-[#09090B]/70' : 'text-slate-500')}>
                    {Number(h) === 0 ? '12a' : Number(h) < 12 ? `${Number(h)}a` : Number(h) === 12 ? '12p' : `${Number(h) - 12}p`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="space-y-1">
          <p className="px-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Minute</p>
          <div
            ref={minListRef}
            className="h-52 sm:h-44 overflow-y-auto overscroll-contain rounded-xl border border-white/[0.08] bg-[#09090B] p-1 space-y-0.5"
          >
            {minutes.map((m) => {
              const active = m === minute;
              return (
                <button
                  key={m}
                  type="button"
                  data-active={active}
                  onClick={() => onSelectMinute(m)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-3 py-2.5 sm:px-2.5 sm:py-1.5 text-sm sm:text-xs font-mono tabular-nums transition',
                    active
                      ? 'bg-[#E5C17B] font-bold text-[#09090B] shadow-sm'
                      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white',
                  )}
                >
                  <span>:{m}</span>
                  {active && <Check className="h-3.5 w-3.5 sm:h-3 sm:w-3" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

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
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  const selected = React.useMemo(() => parseYmd(value), [value]);
  const min = React.useMemo(() => parseYmd(minDate), [minDate]);
  const today = React.useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);

  const quickDates = React.useMemo(
    () =>
      [
        { label: 'Today', date: today },
        { label: 'Tomorrow', date: addDays(today, 1) },
        { label: '+3 Days', date: addDays(today, 3) },
        { label: '+7 Days', date: addDays(today, 7) },
      ].filter((q) => !min || q.date >= min),
    [today, min],
  );

  const triggerButton = (
    <button
      type="button"
      disabled={disabled}
      onClick={isMobile ? () => { if (!disabled) setOpen(true); } : undefined}
      className={cn(
        'flex h-10 sm:h-9 w-full items-center gap-2 rounded-xl border border-white/10 bg-[#09090B] px-3 text-left text-xs text-white transition-all hover:border-white/20 hover:bg-[#14161D] focus:border-[#E5C17B]/60 focus:outline-none focus:ring-2 focus:ring-[#E5C17B]/20 disabled:cursor-not-allowed disabled:opacity-50',
        open && 'border-[#E5C17B]/60 bg-[#111216] ring-2 ring-[#E5C17B]/20',
        !selected && 'text-slate-500',
        className,
      )}
    >
      <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-[#E5C17B]" />
      <span className="truncate font-semibold tabular-nums">
        {selected ? format(selected, 'dd MMM yyyy') : placeholder}
      </span>
    </button>
  );

  const panelBody = (
    <>
      {isMobile && (
        <div className="flex items-center justify-between px-4 pt-1 pb-2 border-b border-white/[0.08]">
          <span className="text-xs font-bold uppercase tracking-[0.14em] text-slate-300">Select Date</span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            aria-label="Close date picker"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {quickDates.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-white/[0.08] bg-[#0D0E12] px-3.5 py-2.5">
          {quickDates.map((q) => {
            const active = selected ? isSameDay(selected, q.date) : false;
            return (
              <button
                key={q.label}
                type="button"
                onClick={() => {
                  onChange(format(q.date, 'yyyy-MM-dd'));
                  setOpen(false);
                }}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-[10px] font-semibold transition',
                  active
                    ? 'border-[#E5C17B]/60 bg-[#E5C17B]/20 text-[#F3DDA8]'
                    : 'border-white/[0.08] bg-[#14161D] text-slate-300 hover:border-[#E5C17B]/40 hover:text-white',
                )}
              >
                {q.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex justify-center">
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
      </div>
    </>
  );

  if (isMobile) {
    return (
      <>
        {triggerButton}
        <MobilePickerSheet open={open} onClose={() => setOpen(false)}>
          {panelBody}
        </MobilePickerSheet>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={triggerButton} />
      <PopoverContent align="start" className={FRONTDESK_POPOVER_CLASS}>
        {panelBody}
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
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  const parsed = React.useMemo(() => parseHHMM(value), [value]);
  const [draftHour, setDraftHour] = React.useState(parsed.hour);
  const [draftMinute, setDraftMinute] = React.useState(parsed.minute);

  React.useEffect(() => {
    if (open) {
      setDraftHour(parsed.hour);
      setDraftMinute(parsed.minute);
    }
  }, [open, parsed.hour, parsed.minute]);

  const applyTime = () => {
    onChange(`${draftHour}:${draftMinute}`);
    setOpen(false);
  };

  const triggerButton = (
    <button
      type="button"
      disabled={disabled}
      onClick={isMobile ? () => { if (!disabled) setOpen(true); } : undefined}
      className={cn(
        'inline-flex h-10 sm:h-9 items-center gap-2 rounded-xl border border-white/15 bg-[#09090B] px-3 text-xs font-mono font-semibold text-[#F8F6F0] transition-all hover:border-white/25 hover:bg-[#14161D] focus:border-[#E5C17B]/60 focus:outline-none focus:ring-2 focus:ring-[#E5C17B]/20 disabled:cursor-not-allowed disabled:opacity-50',
        open && 'border-[#E5C17B]/60 bg-[#111216] ring-2 ring-[#E5C17B]/20',
        className,
      )}
    >
      <Clock className="h-3.5 w-3.5 shrink-0 text-[#E5C17B]" />
      <span className="tabular-nums">{`${parsed.hour}:${parsed.minute}`}</span>
      <span className="text-[10px] font-sans font-medium text-slate-400">
        {format12Hour(parsed.hour, parsed.minute)}
      </span>
    </button>
  );

  const panelBody = (
    <div className="p-4 sm:p-3.5 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
          Select Time
        </span>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            aria-label="Close time picker"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <span className="text-[10px] text-slate-500">24-hour clock</span>
        )}
      </div>
      <TimeDialColumns
        hour={draftHour}
        minute={draftMinute}
        onSelectHour={setDraftHour}
        onSelectMinute={setDraftMinute}
        presets={TIME_ONLY_PRESETS}
        showNowPreset
      />
      <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] pt-3">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-xl border border-white/10 px-4 py-2 sm:px-3 sm:py-1.5 text-xs sm:text-[11px] font-medium text-slate-300 hover:bg-white/[0.05]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={applyTime}
          className="inline-flex items-center gap-1 rounded-xl bg-[#E5C17B] px-4 py-2 sm:px-3.5 sm:py-1.5 text-xs sm:text-[11px] font-bold text-[#09090B] hover:bg-[#f0cf8c]"
        >
          <Check className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
          Apply Time
        </button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <>
        {triggerButton}
        <MobilePickerSheet open={open} onClose={() => setOpen(false)}>
          {panelBody}
        </MobilePickerSheet>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={triggerButton} />
      <PopoverContent align="end" className={cn(FRONTDESK_POPOVER_CLASS, 'w-[280px]')}>
        {panelBody}
      </PopoverContent>
    </Popover>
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

/**
 * Progressive two-step Date → Time picker:
 * Desktop: anchored dark/champagne popover.
 * Mobile (<640px): full-width bottom sheet with generous touch targets.
 */
export function FrontDeskDateTimePicker({
  value,
  onChange,
  placeholder = 'Select date & time',
  disabled,
  clearable = true,
  className,
}: FrontDeskDateTimePickerProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState<'date' | 'time'>('date');

  const [datePart, timePart] = React.useMemo(() => {
    if (!value) return ['', '09:00'] as const;
    const [d = '', t = '09:00'] = value.split('T');
    return [d, t.slice(0, 5) || '09:00'] as const;
  }, [value]);

  const parsedDate = React.useMemo(() => parseYmd(datePart), [datePart]);
  const parsedTime = React.useMemo(() => parseHHMM(timePart), [timePart]);

  const [draftDate, setDraftDate] = React.useState<Date | undefined>(parsedDate);
  const [draftHour, setDraftHour] = React.useState(parsedTime.hour);
  const [draftMinute, setDraftMinute] = React.useState(parsedTime.minute);

  const today = React.useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);

  React.useEffect(() => {
    if (open) {
      setDraftDate(parsedDate);
      setDraftHour(parsedTime.hour);
      setDraftMinute(parsedTime.minute);
      setStep('date');
    }
  }, [open, parsedDate, parsedTime.hour, parsedTime.minute]);

  const handleDatePicked = (date: Date) => {
    setDraftDate(date);
    setStep('time');
  };

  const handleConfirm = () => {
    const finalDate = draftDate ?? today;
    onChange(`${format(finalDate, 'yyyy-MM-dd')}T${draftHour}:${draftMinute}`);
    setOpen(false);
  };

  const displayLabel = parsedDate
    ? `${format(parsedDate, 'dd MMM yyyy')} · ${format12Hour(parsedTime.hour, parsedTime.minute)}`
    : placeholder;

  const quickDates = React.useMemo(
    () => [
      { label: 'Today', date: today },
      { label: 'Tomorrow', date: addDays(today, 1) },
      { label: '+2 Days', date: addDays(today, 2) },
      { label: '+7 Days', date: addDays(today, 7) },
    ],
    [today],
  );

  const triggerButton = (
    <button
      type="button"
      disabled={disabled}
      onClick={isMobile ? () => { if (!disabled) setOpen(true); } : undefined}
      className={cn(
        'flex h-10 sm:h-9 w-full items-center gap-2 rounded-xl border border-white/10 bg-[#09090B] px-3 text-left text-xs text-white transition-all hover:border-white/20 hover:bg-[#14161D] focus:border-[#E5C17B]/60 focus:outline-none focus:ring-2 focus:ring-[#E5C17B]/20 disabled:cursor-not-allowed disabled:opacity-50',
        open && 'border-[#E5C17B]/60 bg-[#111216] ring-2 ring-[#E5C17B]/20',
        clearable && parsedDate && 'pr-8',
        !parsedDate && 'text-slate-500',
        className,
      )}
    >
      <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-[#E5C17B]" />
      <span className="truncate font-semibold tabular-nums">{displayLabel}</span>
    </button>
  );

  const panelBody = (
    <>
      <style>{PICKER_ANIM_CSS}</style>

      {/* Progressive two-step header bar */}
      <div className="flex items-center gap-1.5 border-b border-white/[0.08] bg-[#0D0E12] px-3 py-2.5">
        <button
          type="button"
          onClick={() => setStep('date')}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 sm:py-1.5 text-xs sm:text-[11px] font-semibold transition',
            step === 'date'
              ? 'border-[#E5C17B]/50 bg-[#E5C17B]/15 text-[#F3DDA8]'
              : 'border-white/[0.06] bg-white/[0.02] text-slate-300 hover:border-white/15 hover:text-white',
          )}
        >
          {draftDate && step === 'time' ? (
            <Check className="h-3 w-3 text-emerald-400" />
          ) : (
            <CalendarIcon className="h-3 w-3" />
          )}
          <span className="truncate tabular-nums">
            {draftDate ? format(draftDate, 'dd MMM') : '1. Date'}
          </span>
        </button>

        <ArrowRight className="h-3 w-3 shrink-0 text-slate-600" />

        <button
          type="button"
          onClick={() => {
            if (!draftDate) setDraftDate(today);
            setStep('time');
          }}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 sm:py-1.5 text-xs sm:text-[11px] font-semibold transition',
            step === 'time'
              ? 'border-[#E5C17B]/50 bg-[#E5C17B]/15 text-[#F3DDA8]'
              : 'border-white/[0.06] bg-white/[0.02] text-slate-400 hover:border-white/15 hover:text-white',
          )}
        >
          <Clock className="h-3 w-3" />
          <span className="truncate tabular-nums">
            {step === 'time' || parsedDate ? `${draftHour}:${draftMinute}` : '2. Time'}
          </span>
        </button>

        {isMobile && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="ml-0.5 rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            aria-label="Close date and time picker"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Step 1: Date Selection */}
      {step === 'date' ? (
        <div style={{ animation: 'fdStepInLeft 0.16s ease-out both' }}>
          <div className="flex flex-wrap gap-1.5 border-b border-white/[0.06] px-3.5 pt-3 sm:pt-2.5 pb-2.5 sm:pb-2">
            {quickDates.map((q) => {
              const active = draftDate ? isSameDay(draftDate, q.date) : false;
              return (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => handleDatePicked(q.date)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-[10px] font-semibold transition',
                    active
                      ? 'border-[#E5C17B]/60 bg-[#E5C17B]/20 text-[#F3DDA8]'
                      : 'border-white/[0.08] bg-[#09090B] text-slate-300 hover:border-[#E5C17B]/40 hover:text-white',
                  )}
                >
                  {q.label}
                </button>
              );
            })}
          </div>
          <div className="flex justify-center">
            <Calendar
              mode="single"
              selected={draftDate}
              defaultMonth={draftDate ?? today}
              onSelect={(date) => {
                if (date) handleDatePicked(date);
              }}
              className={FRONTDESK_CALENDAR_CLASS}
            />
          </div>
          <div className="flex items-center justify-between border-t border-white/[0.08] bg-[#0D0E12] px-3.5 py-2.5 sm:py-2">
            <span className="text-[11px] sm:text-[10px] text-slate-500">Pick a date to choose time</span>
            <button
              type="button"
              onClick={() => {
                if (!draftDate) setDraftDate(today);
                setStep('time');
              }}
              className="inline-flex items-center gap-1 text-xs sm:text-[11px] font-semibold text-[#E5C17B] hover:text-[#f0cf8c]"
            >
              Next: Time
              <ArrowRight className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
            </button>
          </div>
        </div>
      ) : (
        /* Step 2: Time Selection (slides in after date is picked) */
        <div
          style={{ animation: 'fdStepInRight 0.18s ease-out both' }}
          className="p-4 sm:p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('date')}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 sm:px-2 sm:py-1 text-[11px] sm:text-[10px] font-semibold text-slate-300 hover:border-white/20 hover:text-white"
            >
              <ArrowLeft className="h-3 w-3" />
              Change date
            </button>
            <span className="text-xs sm:text-[11px] font-semibold text-slate-200 tabular-nums">
              {format(draftDate ?? today, 'EEE, dd MMM yyyy')}
            </span>
          </div>

          <TimeDialColumns
            hour={draftHour}
            minute={draftMinute}
            onSelectHour={setDraftHour}
            onSelectMinute={setDraftMinute}
            presets={DATE_TIME_PRESETS}
            showNowPreset
          />

          <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
            <span className="truncate text-[11px] sm:text-[10px] text-slate-400 tabular-nums">
              {format(draftDate ?? today, 'dd MMM')} · {format12Hour(draftHour, draftMinute)}
            </span>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#E5C17B] px-4 py-2 sm:px-3.5 sm:py-1.5 text-xs sm:text-[11px] font-bold text-[#09090B] shadow-sm transition hover:bg-[#f0cf8c]"
            >
              <Check className="h-3.5 w-3.5" />
              Confirm
            </button>
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="relative">
      {isMobile ? (
        <>
          {triggerButton}
          <MobilePickerSheet open={open} onClose={() => setOpen(false)}>
            {panelBody}
          </MobilePickerSheet>
        </>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={triggerButton} />
          <PopoverContent align="start" className={cn(FRONTDESK_POPOVER_CLASS, 'w-[304px]')}>
            {panelBody}
          </PopoverContent>
        </Popover>
      )}
      {clearable && parsedDate && !disabled && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange('');
          }}
          aria-label="Clear date and time"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
        </button>
      )}
    </div>
  );
}
