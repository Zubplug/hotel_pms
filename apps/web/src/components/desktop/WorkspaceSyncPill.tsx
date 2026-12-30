'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Loader2,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  getWorkspaceById,
  summarizeWorkspaceSync,
  type DesktopWorkspaceId,
  type WorkspaceSyncSummary,
} from '@/lib/desktop/workspaces';

const DEFAULT_SUMMARY: WorkspaceSyncSummary = {
  totalPending: 0,
  totalFailed: 0,
  totalConflict: 0,
  workspacePending: 0,
  workspaceFailed: 0,
  workspaceConflict: 0,
  state: 'SYNCED',
};

export function WorkspaceSyncPill({
  workspaceId,
  compact = false,
  className = '',
}: {
  workspaceId: DesktopWorkspaceId;
  compact?: boolean;
  className?: string;
}) {
  const { provider, isDesktopMode, isOnline, syncStatus } = useLodgeCoreProvider();
  const workspace = getWorkspaceById(workspaceId);
  const [summary, setSummary] = useState<WorkspaceSyncSummary>(DEFAULT_SUMMARY);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);

  const poll = useCallback(async () => {
    if (!isDesktopMode) {
      setSummary({
        ...DEFAULT_SUMMARY,
        state: isOnline ? 'SYNCED' : 'OFFLINE',
      });
      return;
    }

    try {
      const [healthRes, outboxRes] = await Promise.all([
        provider.system?.getSyncHealth?.().catch(() => null),
        provider.system?.getOutboxEvents?.().catch(() => null),
      ]);
      const health = healthRes?.data ?? healthRes ?? {};
      const outboxEvents = Array.isArray(outboxRes?.data)
        ? outboxRes.data
        : Array.isArray(outboxRes)
          ? outboxRes
          : [];
      const engineState = health?.sync ?? health?.Sync ?? syncStatus;
      setLastSyncAt(health?.lastSyncAt ?? health?.LastSyncAt ?? null);
      setLastError(health?.lastError ?? health?.LastError ?? null);
      setSummary(summarizeWorkspaceSync(outboxEvents, workspace, isOnline, engineState));
    } catch {
      setSummary({
        ...DEFAULT_SUMMARY,
        state: isOnline ? 'SYNCED' : 'OFFLINE',
      });
    }
  }, [isDesktopMode, isOnline, provider.system, syncStatus, workspace]);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), 10_000);
    return () => window.clearInterval(timer);
  }, [poll]);

  const handleForceSync = async () => {
    if (!isDesktopMode || !provider.system?.forceSync || syncingNow) return;
    setSyncingNow(true);
    try {
      await provider.system.forceSync();
      await poll();
    } catch {
      // handled in next poll
    } finally {
      setSyncingNow(false);
    }
  };

  const visual = (() => {
    switch (summary.state) {
      case 'CONFLICT':
        return {
          label: `${summary.workspaceConflict} conflict`,
          classes: 'bg-amber-500/15 border-amber-400/35 text-amber-200',
          icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-300 shrink-0" />,
        };
      case 'FAILED':
        return {
          label: summary.workspaceFailed > 0 ? `${summary.workspaceFailed} failed` : 'Sync error',
          classes: 'bg-rose-500/15 border-rose-400/35 text-rose-200',
          icon: <AlertTriangle className="h-3.5 w-3.5 text-rose-300 shrink-0" />,
        };
      case 'SYNCING':
        return {
          label: 'Syncing…',
          classes: 'bg-sky-500/15 border-sky-400/35 text-sky-200',
          icon: <Loader2 className="h-3.5 w-3.5 text-sky-300 animate-spin shrink-0" />,
        };
      case 'OFFLINE':
        return {
          label: summary.workspacePending > 0 ? `Offline · ${summary.workspacePending} saved` : 'Offline working',
          classes: 'bg-slate-700/60 border-white/15 text-slate-200',
          icon: <WifiOff className="h-3.5 w-3.5 text-amber-300 shrink-0" />,
        };
      case 'PENDING':
        return {
          label: `${summary.workspacePending} pending`,
          classes: 'bg-amber-500/15 border-amber-400/30 text-amber-200',
          icon: <CloudOff className="h-3.5 w-3.5 text-amber-300 shrink-0" />,
        };
      default:
        return {
          label: 'Synced',
          classes: 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200',
          icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300 shrink-0" />,
        };
    }
  })();

  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition hover:brightness-110 ${visual.classes}`}
        title={`${workspace.shortName} synchronization status`}
      >
        {visual.icon}
        {!compact && <span className="whitespace-nowrap">{visual.label}</span>}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-white/12 bg-[#0d1422] p-4 text-left shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                  {workspace.shortName} Sync Queue
                </p>
                <p className="mt-0.5 text-sm font-bold text-white">{visual.label}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${isOnline ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-200'}`}>
                {isOnline ? 'Online' : 'Offline'}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-white/8 bg-white/[0.03] px-2.5 py-2 text-center">
                <p className="text-base font-black text-white">{summary.workspacePending}</p>
                <p className="text-[10px] text-slate-400">Pending</p>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.03] px-2.5 py-2 text-center">
                <p className="text-base font-black text-rose-300">{summary.workspaceFailed}</p>
                <p className="text-[10px] text-slate-400">Failed</p>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.03] px-2.5 py-2 text-center">
                <p className="text-base font-black text-amber-300">{summary.workspaceConflict}</p>
                <p className="text-[10px] text-slate-400">Conflicts</p>
              </div>
            </div>

            <div className="mt-3 space-y-1 text-[11px] text-slate-400">
              <p>
                Isolated queue for <span className="text-slate-200 font-medium">{workspace.shortName}</span>.
                {isDesktopMode ? ` Device total pending: ${summary.totalPending}.` : ''}
              </p>
              {lastSyncAt && (
                <p>
                  Last synced: <span className="text-slate-300">{new Date(lastSyncAt).toLocaleString()}</span>
                </p>
              )}
              {lastError && (
                <p className="rounded-lg border border-rose-400/20 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-200 break-words">
                  {lastError}
                </p>
              )}
            </div>

            {isDesktopMode && (
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => void handleForceSync()}
                  disabled={!isOnline || syncingNow}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
                  {syncingNow ? 'Synchronizing…' : isOnline ? 'Sync Now' : 'Waiting for Internet'}
                </button>
                <a
                  href={
                    workspaceId === 'spa-pos' || workspaceId === 'spa-reception'
                      ? '/spa-pos/sync'
                      : '/frontdesk/sync'
                  }
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-teal-400/30 bg-teal-500/10 px-3 py-2 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/20"
                >
                  Open Full Sync Center
                </a>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
