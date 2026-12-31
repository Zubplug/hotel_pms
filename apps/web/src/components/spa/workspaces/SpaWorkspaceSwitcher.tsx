'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  ArrowLeftRight,
  CalendarHeart,
  Check,
  ChevronDown,
  CreditCard,
  LayoutDashboard,
  Sparkles,
  X,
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
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const reposition = useCallback(() => {
    if (!triggerRef.current || isMobile) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.min(288, Math.max(240, window.innerWidth - 16));
    const spaceBelow = window.innerHeight - rect.bottom;
    const estHeight = Math.min(340, workspaces.length * 64 + 44);
    const openAbove = spaceBelow < estHeight + 8 && rect.top > estHeight + 8;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));

    setPanelStyle({
      position: 'fixed',
      left,
      width,
      ...(openAbove
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
      zIndex: 9999,
    });
  }, [isMobile, workspaces.length]);

  useEffect(() => {
    if (!open || isMobile) return;
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, isMobile, reposition]);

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
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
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

  if (isMobileOnly || workspaces.length <= 1) return null;

  const active = workspaces.find((w) => w.id === current) ?? workspaces[0];
  const ActiveIcon = WORKSPACE_ICON[active.id];

  const itemsList = (
    <div className={cn('space-y-1', isMobile ? 'p-2.5' : 'p-1.5')}>
      {!isMobile && (
        <p className="px-2.5 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
          Switch Workspace
        </p>
      )}
      {workspaces.map((ws) => {
        const Icon = WORKSPACE_ICON[ws.id];
        const isActive = ws.id === current;
        return (
          <Link
            key={ws.id}
            href={ws.href}
            onClick={() => setOpen(false)}
            className={cn(
              'group flex items-center gap-2.5 rounded-xl border text-left transition-all duration-100',
              isMobile ? 'px-3 py-3' : 'px-2.5 py-2',
              isActive
                ? WORKSPACE_ACCENT[ws.id]
                : 'border-transparent text-slate-200 hover:bg-white/[0.05]',
            )}
          >
            <span
              className={cn(
                'flex shrink-0 items-center justify-center rounded-lg border transition-colors',
                isMobile ? 'h-8 w-8' : 'h-7 w-7',
                isActive
                  ? 'border-current/30 bg-black/20 text-current'
                  : 'border-white/[0.08] bg-white/[0.04] text-slate-400 group-hover:text-white',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className={cn('truncate font-semibold', isMobile ? 'text-sm' : 'text-xs')}>
                  {ws.label}
                </span>
                {isActive && <Check className={cn('shrink-0', isMobile ? 'h-4 w-4' : 'h-3.5 w-3.5')} />}
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-400">
                {ws.description}
              </p>
            </div>
          </Link>
        );
      })}
    </div>
  );

  const panel =
    open && typeof window !== 'undefined' ? (
      isMobile ? (
        <div
          className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/70 backdrop-blur-xs"
          style={{ animation: 'spaSwFade 0.14s ease-out both' }}
          onClick={() => setOpen(false)}
        >
          <style>{`@keyframes spaSwFade{from{opacity:0}to{opacity:1}}@keyframes spaSwSheet{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:translateY(0)}}`}</style>
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Switch Spa workspace"
            onClick={(e) => e.stopPropagation()}
            style={{ animation: 'spaSwSheet 0.2s cubic-bezier(0.16,1,0.3,1) both' }}
            className="w-full max-w-md overflow-hidden rounded-t-3xl border-t border-x border-white/[0.12] bg-[#0e141f] text-[#F8F6F0] shadow-[0_-20px_60px_rgba(0,0,0,0.85)] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-white/20" />
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 pt-1 pb-2.5">
              <span className="truncate text-xs font-bold uppercase tracking-[0.14em] text-slate-300">
                Switch Workspace
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="Close workspace switcher"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {itemsList}
          </div>
        </div>
      ) : (
        <div
          ref={panelRef}
          style={{
            ...panelStyle,
            animation: 'spaSwDropIn 0.16s cubic-bezier(0.16,1,0.3,1) both',
          }}
          className="pointer-events-auto overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0e141f] text-[#F8F6F0] shadow-2xl shadow-black/80 backdrop-blur-xl"
        >
          <style>{`@keyframes spaSwDropIn{from{opacity:0;transform:translateY(-6px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}`}</style>
          {itemsList}
        </div>
      )
    ) : null;

  return (
    <div className={cn('relative shrink-0', className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Switch Spa workspace"
        className={cn(
          'inline-flex h-9 items-center gap-2 rounded-xl border text-xs font-semibold text-slate-100 transition-all duration-200',
          open
            ? 'border-[#d894a3]/60 bg-[#0e141f] ring-2 ring-[#d894a3]/20 shadow-lg'
            : 'border-white/[0.11] bg-white/[0.04] hover:border-white/[0.2] hover:bg-white/[0.08]',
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
            'hidden h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 sm:block',
            open && 'rotate-180 text-[#d894a3]',
          )}
        />
      </button>

      {panel && createPortal(panel, document.body)}
    </div>
  );
}
