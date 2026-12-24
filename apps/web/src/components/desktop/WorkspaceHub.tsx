'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CreditCard,
  Flower2,
  Hotel,
  LayoutGrid,
  RefreshCw,
  ShieldCheck,
  Shirt,
  Sparkles,
  Waves,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  DESKTOP_WORKSPACES,
  isRoleAuthorizedForWorkspace,
  summarizeWorkspaceSync,
  type DesktopWorkspaceDefinition,
  type DesktopWorkspaceId,
} from '@/lib/desktop/workspaces';

function renderWorkspaceIcon(id: DesktopWorkspaceId, className: string) {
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

export function WorkspaceHub({
  terminalName,
  terminalMode,
  propertyName,
  enabledModules = [],
  activeUserRole,
}: {
  terminalName?: string;
  terminalMode?: string;
  propertyName?: string;
  enabledModules?: string[];
  activeUserRole?: string | null;
}) {
  const { provider, isDesktopMode, isOnline, syncStatus } = useLodgeCoreProvider();
  const [outboxEvents, setOutboxEvents] = useState<any[]>([]);
  const [staffRoles, setStaffRoles] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadLocalMeta = async () => {
    setRefreshing(true);
    try {
      const [outboxRes, staffRes] = await Promise.all([
        isDesktopMode ? provider.system?.getOutboxEvents?.().catch(() => null) : Promise.resolve(null),
        isDesktopMode ? provider.auth.getActiveStaff().catch(() => null) : Promise.resolve(null),
      ]);
      const list = Array.isArray(outboxRes?.data)
        ? outboxRes.data
        : Array.isArray(outboxRes)
          ? outboxRes
          : [];
      setOutboxEvents(list);
      const staffList = Array.isArray(staffRes?.data) ? staffRes.data : [];
      setStaffRoles(
        Array.from(
          new Set(
            staffList
              .map((s: any) => String(s?.role ?? s?.Role ?? s?.position ?? '').toUpperCase())
              .filter(Boolean),
          ),
        ),
      );
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadLocalMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktopMode]);

  const authorizedWorkspaces = useMemo(() => {
    const modSet = new Set(enabledModules.map((m) => m.toUpperCase()));
    return DESKTOP_WORKSPACES.filter((ws) => {
      // Module check (if terminal reports explicit modules)
      if (ws.requiredModules.length > 0 && modSet.size > 0) {
        const hasMod = ws.requiredModules.some((m) => modSet.has(m.toUpperCase()));
        if (!hasMod) return false;
      }
      // If an active user is already signed in, restrict switcher to their authorized workspaces
      if (activeUserRole) {
        return isRoleAuthorizedForWorkspace(activeUserRole, ws);
      }
      // Otherwise (terminal hub before sign-in), show all primary workspaces + any secondary workspaces with authorized local staff
      if (ws.primary) return true;
      if (staffRoles.length === 0) return true;
      return staffRoles.some((r) => isRoleAuthorizedForWorkspace(r, ws));
    });
  }, [enabledModules, activeUserRole, staffRoles]);

  const primary = authorizedWorkspaces.filter((w) => w.primary);
  const secondary = authorizedWorkspaces.filter((w) => !w.primary);

  const renderCard = (ws: DesktopWorkspaceDefinition, featured = false) => {
    const sync = summarizeWorkspaceSync(outboxEvents, ws, isOnline, syncStatus);
    const isProvisionedMatch = Boolean(terminalMode && ws.terminalModes.includes(terminalMode.toUpperCase()));
    const hasLocalStaff =
      staffRoles.length === 0 || staffRoles.some((r) => isRoleAuthorizedForWorkspace(r, ws));

    return (
      <Link
        key={ws.id}
        href={ws.loginRoute}
        className={`group relative flex flex-col overflow-hidden rounded-3xl border bg-[#0b1220]/90 p-6 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-2xl ${ws.theme.borderClass} ${
          featured ? 'min-h-[240px]' : 'min-h-[168px]'
        }`}
      >
        <div
          className={`pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-gradient-to-br ${ws.theme.glowClass} opacity-70 blur-2xl transition-opacity group-hover:opacity-100`}
          aria-hidden="true"
        />

        <div className="relative flex items-start justify-between gap-3">
          <div className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${ws.theme.iconBgClass}`}>
            {renderWorkspaceIcon(ws.id, 'h-6 w-6')}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {isProvisionedMatch && (
              <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${ws.theme.badgeClass}`}>
                Default
              </span>
            )}
            {sync.workspaceFailed > 0 ? (
              <span className="rounded-full border border-rose-400/35 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-200">
                {sync.workspaceFailed} failed
              </span>
            ) : sync.workspacePending > 0 ? (
              <span className="rounded-full border border-amber-400/30 bg-amber-500/12 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
                {sync.workspacePending} pending
              </span>
            ) : (
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
                Offline Ready
              </span>
            )}
          </div>
        </div>

        <div className="relative mt-5 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            {ws.subtitle}
          </p>
          <h3 className="mt-1 text-xl font-black tracking-tight text-white">
            {ws.name}
          </h3>
          <p className="mt-2 text-xs leading-5 text-slate-400">{ws.description}</p>
        </div>

        <div className="relative mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4">
          <span className="text-[11px] font-medium text-slate-400">
            {hasLocalStaff ? 'PIN Sign-In Required' : 'Role-Restricted'}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white transition group-hover:translate-x-0.5">
            Open Workspace
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </Link>
    );
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-[#060b14] text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] bg-[#080f1b]/90 px-6 py-4 backdrop-blur-xl">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E5C17B] via-indigo-500 to-sky-400 p-[1px]">
            <div className="flex h-full w-full items-center justify-center rounded-[15px] bg-[#080f1b]">
              <LayoutGrid className="h-5 w-5 text-white" />
            </div>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
              LodgeCore Desktop · Independent Workspaces
            </p>
            <h1 className="text-base font-black tracking-tight text-white">
              {propertyName || terminalName || 'Select Operational Workspace'}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              isOnline
                ? 'border-emerald-400/25 bg-emerald-500/12 text-emerald-200'
                : 'border-amber-400/30 bg-amber-500/12 text-amber-200'
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {isOnline ? 'Online · Background Sync Active' : 'Offline Mode · Local SQLite Active'}
          </span>
          <button
            type="button"
            onClick={() => void loadLocalMeta()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              Separate PIN Auth &amp; Isolated Sync Queues
            </span>
            <h2 className="mt-3 text-3xl font-black tracking-tight text-white">
              Choose Your Department Workspace
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-400">
              Each workspace launches with its own branded interface, dashboard, operational tools, and normal offline staff PIN authentication — zero live API dependency required.
            </p>
          </div>
          {activeUserRole && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs text-slate-300">
              Showing workspaces authorized for{' '}
              <span className="font-bold text-white">{activeUserRole.replace(/_/g, ' ')}</span>
            </div>
          )}
        </div>

        {/* Primary 4 independent operational workspaces */}
        <section>
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">
            Primary Operational Workspaces
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {primary.map((ws) => renderCard(ws, true))}
          </div>
        </section>

        {/* Secondary offline operational workspaces */}
        {secondary.length > 0 && (
          <section className="mt-8">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">
              Additional Offline Workspaces
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {secondary.map((ws) => renderCard(ws, false))}
            </div>
          </section>
        )}

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-5 text-xs text-slate-500">
          <span>LodgeCore Desktop · All transactions persist safely in local storage / SQLite before sync.</span>
          {terminalName && <span>Terminal: {terminalName}</span>}
        </footer>
      </main>
    </div>
  );
}
