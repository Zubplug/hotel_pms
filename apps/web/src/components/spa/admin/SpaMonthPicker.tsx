'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export type SpaPeriodBadgeStatus = 'PAID' | 'PENDING' | 'PROCESSING' | 'FAILED';

function parsePeriod(key: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  const now = new Date();
  if (!m) return { year: now.getFullYear(), month: now.getMonth() };
  return {
    year: Number(m[1]),
    month: Math.min(11, Math.max(0, Number(m[2]) - 1)),
  };
}

function formatKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

export function SpaMonthPicker({
  value,
  onChange,
  periodStatuses,
  disabled = false,
}: {
  value: string;
  onChange: (nextPeriodKey: string) => void;
  periodStatuses?: Record<string, SpaPeriodBadgeStatus>;
  disabled?: boolean;
}) {
  const parsed = useMemo(() => parsePeriod(value), [value]);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(parsed.year);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setViewYear(parsed.year);
  }, [parsed.year, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const now = useMemo(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  }, []);

  const currentStatus = periodStatuses?.[value];

  const stepMonth = (delta: number) => {
    const d = new Date(Date.UTC(parsed.year, parsed.month + delta, 1));
    onChange(formatKey(d.getUTCFullYear(), d.getUTCMonth()));
  };

  return (
    <div ref={wrapRef} className="relative w-full sm:w-auto">
      <div className="flex h-10 w-full items-center rounded-xl border border-white/[0.1] bg-[#08111e] p-1 sm:h-9 sm:w-auto">
        <button
          type="button"
          disabled={disabled}
          onClick={() => stepMonth(-1)}
          aria-label="Previous month"
          className="flex h-full w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/[0.06] disabled:opacity-50 sm:min-w-[168px]"
        >
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#d4a853]" />
          <span className="truncate">
            {MONTH_LONG[parsed.month]} {parsed.year}
          </span>
          {currentStatus === 'PAID' && (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" title="Paid" />
          )}
          {(currentStatus === 'PENDING' || currentStatus === 'PROCESSING' || currentStatus === 'FAILED') && (
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                currentStatus === 'FAILED'
                  ? 'bg-rose-400'
                  : currentStatus === 'PROCESSING'
                    ? 'bg-sky-400'
                    : 'bg-amber-400'
              }`}
              title={currentStatus}
            />
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => stepMonth(1)}
          aria-label="Next month"
          className="flex h-full w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Select payroll month"
          className="absolute left-0 top-[calc(100%+8px)] z-50 w-full min-w-[264px] rounded-2xl border border-white/[0.12] bg-[#0b1523] p-3.5 shadow-2xl shadow-black/60 backdrop-blur-xl sm:w-[276px]"
        >
          {/* Year switcher */}
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setViewYear((y) => y - 1)}
              aria-label="Previous year"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold tracking-wide text-white tabular-nums">{viewYear}</span>
            <button
              type="button"
              onClick={() => setViewYear((y) => y + 1)}
              aria-label="Next year"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* 4x3 Month Grid */}
          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_SHORT.map((label, idx) => {
              const key = formatKey(viewYear, idx);
              const isSelected = key === value;
              const isCurrent = viewYear === now.year && idx === now.month;
              const status = periodStatuses?.[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                  className={`relative flex h-10 flex-col items-center justify-center rounded-xl text-xs font-semibold transition ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#d894a3] to-[#c47a8b] text-[#15080d] shadow-sm'
                      : isCurrent
                        ? 'border border-[#d4a853]/40 bg-[#d4a853]/10 text-[#f3d99b] hover:bg-[#d4a853]/20'
                        : 'border border-white/[0.05] bg-[#08111e] text-slate-200 hover:border-white/[0.15] hover:bg-white/[0.05]'
                  }`}
                >
                  <span>{label}</span>
                  {status && (
                    <span
                      className={`mt-0.5 h-1 w-3 rounded-full ${
                        isSelected
                          ? 'bg-[#15080d]/50'
                          : status === 'PAID'
                            ? 'bg-emerald-400'
                            : status === 'FAILED'
                              ? 'bg-rose-400'
                              : status === 'PROCESSING'
                                ? 'bg-sky-400'
                                : 'bg-amber-400'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Footer legend + shortcut */}
          <div className="mt-3 flex items-center justify-between border-t border-white/[0.07] pt-2.5 text-[10px] text-slate-400">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Pending
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Paid
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onChange(formatKey(now.year, now.month));
                setOpen(false);
              }}
              className="font-semibold text-[#f0c0ca] transition hover:text-white"
            >
              This month
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
