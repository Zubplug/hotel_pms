'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  CalendarHeart,
  Check,
  ChevronDown,
  CreditCard,
  LayoutDashboard,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { SpaWorkspaceId, SpaWorkspaceOption } from '@/lib/spa/workspace-access';

const WORKSPACE_ICON: Record<SpaWorkspaceId, React.ComponentType<{ className?: string }>> = {
  desk: CalendarHeart,
  pos: CreditCard,
  therapist: Sparkles,
  admin: LayoutDashboard,
};

const WORKSPACE_ACCENT: Record<SpaWorkspaceId, string> = {
  desk: 'border-[#d894a3]/35 bg-[#d894a3]/[0.12] text-[#f2c8d1]',
  pos: 'border-emerald-400/35 bg-emerald-500/[0.12] text-emerald-200',
  therapist: 'border-teal-400/35 bg-teal-500/[0.12] text-teal-200',
  admin: 'border-[#d4a853]/35 bg-[#d4a853]/[0.12] text-[#f0d28d]',
};

export function SpaWorkspaceSwitcher({
  current,
  workspaces,
  compact = false,
  isMobileOnly = false,
  className,
}: {
  current: SpaWorkspaceId;
  workspaces: SpaWorkspaceOption[];
  compact?: boolean;
  isMobileOnly?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  if (workspaces.length <= 1) return null;

  const displayWorkspaces = isMobileOnly
    ? workspaces.map((ws) =>
        ws.id === 'desk'
          ? {
              ...ws,
              label: 'Dispatch Desk',
              shortLabel: 'Dispatch',
              description: 'Bookings, zone dispatch, live tracking & client care',
            }
          : ws,
      )
    : workspaces;

  const active = displayWorkspaces.find((w) => w.id === current) ?? displayWorkspaces[0];
  const ActiveIcon = WORKSPACE_ICON[active.id];

  return (
    <div className={cn('relative shrink-0', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Switch Spa workspace"
        className={cn(
          'inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.11] bg-white/[0.04] text-xs font-semibold text-slate-100 transition hover:border-white/[0.2] hover:bg-white/[0.08]',
          compact ? 'px-2.5' : 'px-3',
        )}
      >
        <ActiveIcon className="h-3.5 w-3.5 shrink-0 text-[#d894a3]" />
        <span className={compact ? 'hidden sm:inline' : 'inline'}>
          {active.shortLabel}
        </span>
        <ArrowLeftRight className="h-3 w-3 shrink-0 text-slate-400 sm:hidden" />
        <ChevronDown
          className={cn(
            'hidden h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform sm:block',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0b1524] p-2 shadow-2xl shadow-black/70">
            <p className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              Switch Workspace
            </p>
            <div className="space-y-1">
              {displayWorkspaces.map((ws) => {
                const Icon = WORKSPACE_ICON[ws.id];
                const isActive = ws.id === current;
                return (
                  <Link
                    key={ws.id}
                    href={ws.href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      'flex items-start gap-2.5 rounded-xl border px-2.5 py-2.5 text-left transition',
                      isActive
                        ? WORKSPACE_ACCENT[ws.id]
                        : 'border-transparent text-slate-200 hover:border-white/[0.08] hover:bg-white/[0.05]',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-black/20',
                        isActive ? 'text-current' : 'text-slate-300',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold">{ws.label}</span>
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </div>
                      <p className="mt-0.5 text-[10px] leading-snug text-slate-400">
                        {ws.description}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
