'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Grid3X3, X, Home, Lock, ArrowUpRight } from 'lucide-react';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { useLock } from '@/components/auth/LockProvider';
import { filterWorkspaceTiles } from '@/lib/auth/workspace-tiles';
import { NavigationLoadingLink } from '@/components/navigation/NavigationLoadingLink';
import { LodgeCoreMark } from '@/components/auth/LodgeCoreMark';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const TILE_DESCRIPTIONS: Record<string, string> = {
  frontdesk: 'Arrivals, stays & folios',
  pos: 'Orders & outlet billing',
  pool: 'Poolside sales & access',
  housekeeping: 'Rooms & turnover tasks',
  'cash-management': 'Shifts, drops & deposits',
  accountant: 'GL, AR & financial close',
  inventory: 'Stock & procurement',
  maintenance: 'Assets & work orders',
  management: 'Operations & oversight',
  reports: 'Analytics & exports',
  hr: 'People, leave & payroll',
  'night-audit': 'Close & business date',
  spa: 'Bookings & treatments',
  'sync-center': 'Offline sync status',
};

const LIGHT_ICON_TONES: Record<string, string> = {
  frontdesk: 'border-indigo-200/80 bg-indigo-50 text-indigo-700',
  pos: 'border-emerald-200/80 bg-emerald-50 text-emerald-700',
  pool: 'border-sky-200/80 bg-sky-50 text-sky-700',
  housekeeping: 'border-cyan-200/80 bg-cyan-50 text-cyan-700',
  'cash-management': 'border-emerald-200/80 bg-emerald-50 text-emerald-700',
  accountant: 'border-teal-200/80 bg-teal-50 text-teal-700',
  inventory: 'border-amber-200/80 bg-amber-50 text-amber-700',
  maintenance: 'border-orange-200/80 bg-orange-50 text-orange-700',
  management: 'border-slate-200 bg-slate-100 text-slate-700',
  reports: 'border-indigo-200/80 bg-indigo-50 text-indigo-700',
  hr: 'border-teal-200/80 bg-teal-50 text-teal-700',
  'night-audit': 'border-violet-200/80 bg-violet-50 text-violet-700',
  spa: 'border-rose-200/80 bg-rose-50 text-rose-700',
  'sync-center': 'border-blue-200/80 bg-blue-50 text-blue-700',
};

const DARK_ICON_TONES: Record<string, string> = {
  frontdesk: 'border-indigo-400/20 bg-indigo-500/15 text-indigo-300',
  pos: 'border-emerald-400/20 bg-emerald-500/15 text-emerald-300',
  pool: 'border-sky-400/20 bg-sky-500/15 text-sky-300',
  housekeeping: 'border-cyan-400/20 bg-cyan-500/15 text-cyan-300',
  'cash-management': 'border-emerald-400/20 bg-emerald-500/15 text-emerald-300',
  accountant: 'border-teal-400/20 bg-teal-500/15 text-teal-300',
  inventory: 'border-amber-400/20 bg-amber-500/15 text-amber-300',
  maintenance: 'border-orange-400/20 bg-orange-500/15 text-orange-300',
  management: 'border-white/10 bg-white/[0.08] text-slate-200',
  reports: 'border-indigo-400/20 bg-indigo-500/15 text-indigo-300',
  hr: 'border-teal-400/20 bg-teal-500/15 text-teal-300',
  'night-audit': 'border-violet-400/20 bg-violet-500/15 text-violet-300',
  spa: 'border-rose-400/20 bg-rose-500/15 text-rose-300',
  'sync-center': 'border-blue-400/20 bg-blue-500/15 text-blue-300',
};

function isTileActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppSwitcher({
  hideOperations,
  enabledModules = [],
  variant = 'dark',
}: {
  hideOperations?: boolean;
  enabledModules?: readonly string[];
  variant?: 'light' | 'dark';
}) {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const { data: session } = useLodgeCoreSession();
  const { lock } = useLock();

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  const user = session?.user as
    | { capabilities?: string[]; role?: string; isSuperAdmin?: boolean }
    | undefined;
  const capabilities = user?.capabilities || [];
  const role = user?.role;
  const isSuperAdmin = Boolean(user?.isSuperAdmin);

  const availableTiles = filterWorkspaceTiles({
    surface: 'switcher',
    role,
    capabilities,
    isSuperAdmin,
    enabledModules,
    hideOperations,
  });

  const isLight = variant === 'light';
  const hubActive = pathname === '/hub';

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label="Switch workspace"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        title="Switch Workspace"
        className={cn(
          'inline-flex h-9 items-center justify-center gap-2 rounded-xl border px-2.5 text-xs font-medium transition-colors sm:px-3',
          isLight
            ? 'border-slate-200 bg-white text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
            : 'border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.09] hover:text-white',
        )}
      >
        <Grid3X3 className="h-4 w-4 shrink-0" />
        <span className="hidden md:inline">Switch</span>
      </button>

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          showCloseButton={false}
          className={cn(
            'flex max-h-[88vh] w-[calc(100vw-1.5rem)] max-w-xl flex-col gap-0 overflow-hidden rounded-2xl border p-0 shadow-2xl sm:w-full',
            isLight
              ? 'border-slate-200 bg-white text-slate-900'
              : 'border-white/10 bg-[#0f172a] text-slate-100',
          )}
        >
          {/* Header */}
          <div
            className={cn(
              'shrink-0 border-b px-5 py-4 sm:px-6',
              isLight ? 'border-slate-200/80 bg-slate-50/70' : 'border-white/10 bg-white/[0.02]',
            )}
          >
            <DialogHeader className="text-left">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-xs',
                      isLight ? 'bg-slate-900 text-white' : 'bg-white/10 text-white',
                    )}
                  >
                    <LodgeCoreMark className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <p
                      className={cn(
                        'text-[10px] font-semibold uppercase tracking-[0.16em]',
                        isLight ? 'text-slate-500' : 'text-slate-400',
                      )}
                    >
                      LodgeCore
                    </p>
                    <DialogTitle
                      className={cn(
                        'mt-0.5 text-base font-semibold tracking-tight',
                        isLight ? 'text-slate-900' : 'text-white',
                      )}
                    >
                      Switch workspace
                    </DialogTitle>
                    <DialogDescription
                      className={cn(
                        'mt-0.5 text-xs',
                        isLight ? 'text-slate-500' : 'text-slate-400',
                      )}
                    >
                      Select an authorized module to continue.
                    </DialogDescription>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close workspace switcher"
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                    isLight
                      ? 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                      : 'border-white/10 bg-white/[0.04] text-slate-400 hover:bg-white/[0.09] hover:text-white',
                  )}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </DialogHeader>
          </div>

          {/* Workspace grid */}
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
              {/* Hub Home anchor */}
              <NavigationLoadingLink
                href="/hub?pick=1"
                loadingLabel="Opening Hub…"
                variant={variant}
                onClick={(event) => {
                  if (hubActive) {
                    event.preventDefault();
                    setIsOpen(false);
                  }
                }}
                className={cn(
                  'group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all',
                  isLight
                    ? hubActive
                      ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900/10'
                      : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50 hover:shadow-xs'
                    : hubActive
                      ? 'border-white/30 bg-white/[0.08]'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.07]',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                      isLight
                        ? 'border-slate-200 bg-slate-900 text-white'
                        : 'border-white/15 bg-white/10 text-white',
                    )}
                  >
                    <Home className="h-4 w-4" />
                  </span>
                  {hubActive ? (
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        isLight ? 'bg-slate-900 text-white' : 'bg-white/15 text-white',
                      )}
                    >
                      Current
                    </span>
                  ) : (
                    <ArrowUpRight
                      className={cn(
                        'h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100',
                        isLight ? 'text-slate-400' : 'text-slate-500',
                      )}
                    />
                  )}
                </div>
                <div className="mt-3">
                  <p
                    className={cn(
                      'text-[13px] font-semibold leading-snug',
                      isLight ? 'text-slate-900' : 'text-white',
                    )}
                  >
                    Hub Home
                  </p>
                  <p
                    className={cn(
                      'mt-0.5 text-[11px] leading-snug',
                      isLight ? 'text-slate-500' : 'text-slate-400',
                    )}
                  >
                    All workspaces
                  </p>
                </div>
              </NavigationLoadingLink>

              {availableTiles.map((tile) => {
                const active = isTileActive(pathname, tile.href);
                const iconTone = isLight
                  ? LIGHT_ICON_TONES[tile.id] || 'border-slate-200 bg-slate-100 text-slate-700'
                  : DARK_ICON_TONES[tile.id] || 'border-white/10 bg-white/[0.08] text-slate-200';
                const description = TILE_DESCRIPTIONS[tile.id] || 'Open workspace';

                return (
                  <NavigationLoadingLink
                    key={tile.href}
                    href={tile.href}
                    loadingLabel={`Opening ${tile.label}…`}
                    variant={variant}
                    onClick={(event) => {
                      if (active) {
                        event.preventDefault();
                        setIsOpen(false);
                      }
                    }}
                    className={cn(
                      'group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all',
                      isLight
                        ? active
                          ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900/10'
                          : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50 hover:shadow-xs'
                        : active
                          ? 'border-indigo-400/50 bg-indigo-500/10'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.07]',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                          iconTone,
                        )}
                      >
                        <tile.icon className="h-4 w-4" />
                      </span>
                      {active ? (
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                            isLight
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-emerald-500/20 text-emerald-300',
                          )}
                        >
                          Current
                        </span>
                      ) : (
                        <ArrowUpRight
                          className={cn(
                            'h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100',
                            isLight ? 'text-slate-400' : 'text-slate-500',
                          )}
                        />
                      )}
                    </div>
                    <div className="mt-3">
                      <p
                        className={cn(
                          'text-[13px] font-semibold leading-snug',
                          isLight ? 'text-slate-900' : 'text-white',
                        )}
                      >
                        {tile.label}
                      </p>
                      <p
                        className={cn(
                          'mt-0.5 text-[11px] leading-snug',
                          isLight ? 'text-slate-500' : 'text-slate-400',
                        )}
                      >
                        {description}
                      </p>
                    </div>
                  </NavigationLoadingLink>
                );
              })}
            </div>
          </div>

          {/* Footer */}
          <div
            className={cn(
              'flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3 sm:px-6',
              isLight ? 'border-slate-200/80 bg-slate-50/70' : 'border-white/10 bg-white/[0.02]',
            )}
          >
            <span
              className={cn(
                'hidden text-[11px] sm:inline',
                isLight ? 'text-slate-400' : 'text-slate-500',
              )}
            >
              Press Esc to close
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                lock();
              }}
              className={cn(
                'ml-auto inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors',
                isLight
                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  : 'border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.09] hover:text-white',
              )}
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Workstation
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
