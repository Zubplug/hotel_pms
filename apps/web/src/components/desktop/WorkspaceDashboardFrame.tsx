'use client';

import React from 'react';
import Link from 'next/link';
import {
  CreditCard,
  Flower2,
  Hotel,
  LayoutGrid,
  Lock,
  Shirt,
  Sparkles,
  Waves,
} from 'lucide-react';
import { getWorkspaceById, type DesktopWorkspaceId } from '@/lib/desktop/workspaces';
import { WorkspaceSyncPill } from './WorkspaceSyncPill';

function Icon({ id, className }: { id: DesktopWorkspaceId; className?: string }) {
  switch (id) {
    case 'front-desk':
      return <Hotel className={className} />;
    case 'pms-pos':
      return <CreditCard className={className} />;
    case 'spa-pos':
      return <Flower2 className={className} />;
    case 'pool-pos':
      return <Waves className={className} />;
    case 'spa-reception':
      return <Sparkles className={className} />;
    case 'laundry':
      return <Shirt className={className} />;
    default:
      return <LayoutGrid className={className} />;
  }
}

export function WorkspaceDashboardFrame({
  workspaceId,
  operatorName,
  operatorRole,
  activeNav,
  navItems,
  onLock,
  headerExtra,
  children,
}: {
  workspaceId: DesktopWorkspaceId;
  operatorName: string;
  operatorRole?: string;
  activeNav?: string;
  navItems?: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    href?: string;
    onClick?: () => void;
    badge?: number | string;
  }>;
  onLock: () => void;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
}) {
  const ws = getWorkspaceById(workspaceId);
  const initials = operatorName
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'LC';

  return (
    <div className={`flex h-screen w-full overflow-hidden bg-gradient-to-br ${ws.theme.surfaceGradient} text-slate-100`}>
      {/* Dedicated Workspace Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-white/[0.08] bg-black/30 backdrop-blur-xl md:flex">
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-4">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${ws.theme.iconBgClass}`}>
            <Icon id={workspaceId} className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-black tracking-tight text-white">{ws.name}</p>
            <p className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              {ws.subtitle}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems?.map((item) => {
            const ItemIcon = item.icon;
            const active = activeNav === item.id;
            const cls = `flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
              active
                ? `${ws.theme.badgeClass} border`
                : 'border border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`;
            const content = (
              <>
                <span className="flex items-center gap-2.5 truncate">
                  <ItemIcon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge != null && item.badge !== 0 && (
                  <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
              </>
            );
            if (item.href) {
              return (
                <Link key={item.id} href={item.href} className={cls}>
                  {content}
                </Link>
              );
            }
            return (
              <button key={item.id} type="button" onClick={item.onClick} className={cls}>
                {content}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-white/[0.08] p-3">
          <Link
            href="/desktop/workspaces"
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09]"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Switch Workspace
          </Link>

          <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-[11px] font-black ${ws.theme.iconBgClass}`}>
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-white">{operatorName}</p>
              <p className="truncate text-[10px] uppercase tracking-wider text-slate-400">
                {(operatorRole || 'Staff').replace(/_/g, ' ')}
              </p>
            </div>
            <button
              type="button"
              onClick={onLock}
              title="Lock & switch operator"
              className="rounded-lg border border-white/10 p-1.5 text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-200"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Content area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-black/25 px-5 py-3 backdrop-blur-xl">
          <div className="flex items-center gap-2.5">
            <div className={`flex h-8 w-8 items-center justify-center rounded-lg border md:hidden ${ws.theme.iconBgClass}`}>
              <Icon id={workspaceId} className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                {ws.subtitle}
              </p>
              <h1 className="text-sm font-black tracking-tight text-white">{ws.name}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {headerExtra}
            <WorkspaceSyncPill workspaceId={workspaceId} />
            <Link
              href="/desktop/workspaces"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.09] md:hidden"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Hub
            </Link>
            <button
              type="button"
              onClick={onLock}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-rose-500/20 hover:text-rose-200 md:hidden"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
